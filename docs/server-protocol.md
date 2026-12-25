# Mélodie server: protocol v1

This page is the contract between the server and its clients. What the server already answers is in
`server/openapi.json`, generated from its code; the rest is to come.

**Step** 1 is the server, the web and the computer (milestones 2.0 to 2.7), 2 is the Android application, 3 is
comfort, 4 is speakers and sharing. What is not marked belongs to step 1. Within a step, the milestones say the order.

## Goal

One account has **one shared session**: a queue, a current track, a position, and at most one
device that makes the sound. Every connected device sees it, can control it, and can take it over
where it was.

Not in v1: two devices playing in sync, several shared sessions per account, sharing with someone
else, lending a device to another account.

## Offline first

**Every feature works with no server**, except what is about another device. The interface reads and
writes only the device's own database; the network is a background job that brings the databases
together. There is no "offline mode" with its own code path: online is the same path, synchronised
sooner.

Needs the server, by nature: the first login, playing a track that is not downloaded, seeing or
controlling another device, transferring.

**Streaming is the normal way to play; downloading is never required.** The local copy holds
information (titles, playlists, history), not the music. For each track, the player takes the
downloaded file if there is one, else streams it, without asking. With the server reachable, every
track plays on a device that has downloaded nothing.

**The first copy never blocks.** Until it is complete, search and pages the device does not have yet
are asked of the server, and music plays from the first minute.

## Who owns what

| Thing | Owner |
|---|---|
| Queue, active device, `epoch` | the server |
| Position, playing or paused, entry being played | the active device, which reports it |
| Volume | each device, for itself |
| Tracks, albums, artists, covers | the server, from the files; each device holds a full copy |
| Playlists, likes, ratings, plays | every device writes its own copy; the server merges |

Sound goes from the server to the active device, never from one device to another.

### `epoch`: who is allowed to speak

`epoch` is an integer, raised each time the active device changes. Reports from the active device
carry it. **The server refuses a report with an old `epoch`.** A device that comes back late can
therefore never overwrite what has been playing elsewhere since.

## Transport

- Behind TLS, on one host. HTTP for the library, the audio and the covers; one WebSocket,
  `GET /v1/connect`, for the session. One JSON object per text frame.
- `Authorization: Bearer <key of the device>` everywhere for the applications, WebSocket and audio
  included. The web pages use a cookie instead (see "Login and devices"). **No secret is ever in a
  URL.**
- The HTTP API is described in OpenAPI 3.1, the WebSocket in AsyncAPI. Both files are generated from
  the code and checked in CI. Errors are `application/problem+json` (RFC 9457).
- Unknown fields and message types are ignored. A breaking change is `/v2`.
- Times are integers in milliseconds. Ids are UUIDv7. The server makes those of the
  library; a device makes those of what it creates (a playlist, an operation), so creating needs no
  network.

### Versions

`GET /v1/info` needs no login: `{version, api, min_client, history, login: {issuer, client_id}}`. A
person types only the address of the server; the rest comes from there. `login` is null while no provider is
configured.

- The server is updated first. It keeps answering the applications of the last six months.
- An application older than `min_client` says "update me" and keeps working on its own copy.
- `api` is `major.minor`. A new field, message or operation raises the minor.

### Errors and limits

Every error has a stable `code`: `unauthorized`, `not_allowed`, `not_found`, `cursor_expired`,
`history_changed`, `device_offline`, `transfer_failed`, `client_too_old`, `too_many_requests`,
`too_large`, `read_only`, `invalid`, `unavailable`, `internal`.
The text beside it is for a person and may change.

- `invalid`, 400: the request cannot be read (malformed JSON, a parameter of the wrong type).
- `unavailable`, 503: the server runs and cannot answer now, for instance when its database does not.
- `internal`, 500: the server failed. The cause is in its log only.

Limits: 1 MB per message and per request, 500 operations per batch, 10,000 entries in a queue, 5 MB for an
image, 20 connections per account.

## Login and devices

**Mélodie writes no login.** Accounts, passkeys, the login page and the tokens belong to an OpenID
Connect provider, a separate and maintained program (Rauthy by default, written in Rust
and audited; any standard provider is accepted). `melodie-server` stores no password and issues no OAuth token.
It gives each device a key of its own, and the provider is not asked again: the provider says who somebody is, the server which
devices get in.

| Part | Work |
|---|---|
| OpenID Connect provider | accounts, passkeys, login page, the tokens of a sign-in |
| `melodie-core` | authorization code with PKCE (`S256`), through the `openidconnect` crate; registers the device, then drops the tokens |
| daemon | the only process of a computer that holds its key; the window and the command line ask it through its socket |
| Android application | opens the page (Custom Tab), encrypts the key of the device with a Keystore key |
| `melodie-server` | checks the token of a sign-in with a maintained library (signature, issuer, audience, expiry), maps `sub` to an account, gives the devices their keys, keeps their list, checks each request |

- Applications are one public client: return to a loopback address with a free port on a computer
  (RFC 8252), to a private scheme on Android, distinct from the `melodie:` addresses. The key of the device is in the keyring (Secret Service, Keystore).
- The web pages: `GET /v1/sign-in` sends the browser to the provider, which sends it back to
  `/v1/sign-in/return`; the server does the exchange (PKCE, `state`, `nonce`), reads who came and drops the tokens.
  The browser only holds a session cookie (`HttpOnly`, `Secure`, `SameSite=Strict`), held by `tower-sessions` in the
  server's database, for 7 days from the sign-in, whatever is done since. `POST /v1/sign-out` ends the session, not the
  one of the provider. Requests that change something, and the WebSocket, also check `Origin`.
- **The limit of it**: the server does not ask the provider again during these 7 days. Somebody disabled at the provider
  keeps the web pages until then, 7 days at most. To cut them before, take their address out of `MELODIE_ACCOUNTS` and restart the server.
- During the sign-in, a second cookie holds the `state`, for 10 minutes. It is `SameSite=Lax`: a browser keeps a strict
  one to itself when it comes back from another site.
- **An application registers its device once**, right after the sign-in: `POST /v1/devices` with the access token of the
  provider and `{name, kind}`, `kind` being `computer` or `phone`. The answer is `{id, key}`. The token has to say what it is
  (`at+jwt` in its header, or `typ: Bearer` in its claims); it opens no other route, and registers one device, once. An id
  token opens nothing. The application then drops all the tokens of the provider.
- **The key** is 256 random bits, shown once. The server keeps its SHA-256 only. The application sends it with each request,
  and never renews it. It is refused (401) once the device is revoked, once it was not used for 90 days, or once the address
  of the account left the configuration.
- **Why no renewal**: with Rauthy, a refresh token serves once. When the network cuts and the answer is lost, the device has
  neither the old one nor the new one, and the person has to sign in again. Its grace time does not change it (tried with
  Rauthy 0.38.5).
- **The limit of it**: somebody disabled at the provider only keeps their applications, until their devices are revoked or
  their address leaves `MELODIE_ACCOUNTS`. A stolen key works until then too.
- **Another limit**: while a browser has a session open at the provider, a program on that computer can ask for a sign-in
  as if it were Mélodie, and have it with no gesture of the person. So can an application of a phone that declares the same
  scheme. PKCE does not prevent it: who asks chooses the challenge. It then registers a device, with a key and the role of the
  account. That device is in the list, under the name it chose, and is revoked there. The consent page of Rauthy 0.38.5
  does not close this: once given to Mélodie, a consent covers whoever asks under its name.
- When the answer of the registration is lost, the person signs in again. The device left behind has a key nobody knows: it
  stays in the list, never used (`last_used_at` null), until somebody revokes it or 90 days pass.
- Only the accounts allowed in the server's configuration get in, named there by their e-mail address. The first one is
  the `admin`. The address counts at the first sign-in only, and only if the provider says it is verified; the account
  then belongs to that `sub` of that provider, whatever its address becomes. An account taken out of the configuration
  is refused at the first request after the restart that reads it, whatever the device.
- **A browser is a device too** (`web`), registered by its sign-in and named after what it says it is (`Firefox, Linux`). It
  has its session and no key. It leaves the list when the session ends: signed out, signed in again, or after 7 days.
  The server notes the session when the sign-in begins, on `/v1/sign-in`, and ends it when the new one succeeds. A browser
  that sends no session there (its cookies were deleted, or a link of another site opened that address) is a new device:
  the old one stays in the list until its 7 days are over or somebody revokes it.
- An account sees and changes its own devices only, an `admin` too. The device of another account answers as one that does
  not exist (404). A revoked device is refused from its next request on, and a browser loses its session.
- The last use of a device is written once an hour at most.
- An open WebSocket is closed when its device is revoked.
- If the provider is down, nobody new signs in; the devices keep working.
- The three connection states stay: `no-login`, `auth-refused` (401), `unreachable`.
- Tests use a fake provider: wrong signature, issuer or audience, expired token, account not allowed,
  revoked device, also during playback. The returns to an application and its registration are tried with a real Rauthy in CI.

## HTTP

| Request | Answer |
|---|---|
| `GET /v1/info`, `/healthz`, `/readyz` | version and login address; alive; able to answer. No login |
| `GET /v1/sign-in`, `GET /v1/sign-in/return`, `POST /v1/sign-out` | the sign-in of the web pages, see "Login and devices". A browser refused there gets a page, a program the error |
| `GET /v1/account` | who is signed in: `{email, role}`, `role` being `admin` or `listener` |
| `POST /v1/devices` | registers the device of an application, with an access token of the provider: `{id, key}` |
| `GET /v1/devices`, `PATCH`, `DELETE /v1/devices/{id}` | the devices of the account: `[{id, name, kind, created_at, last_used_at, current}]`, `current` being the one that asks; rename one, `{name}`; revoke one |
| `GET /v1/export` | everything that belongs to the person: likes, ratings, playlists, plays, tags, notes, in documented JSON |
| `GET /v1/admin/problems`, `POST /v1/admin/scan/confirm` | the state of the music folder, the missing and unreadable files, the probable duplicates; accept that files are gone. See "The scan" |
| `GET /v1/changes?since=<cursor>` | a page of what was added, changed or removed: tracks, albums, artists, playlists, likes, ratings, plays, and the next cursor. No cursor: everything. An expired cursor: 410, start again |
| `GET /v1/tracks/{id}/audio?quality=original` | the audio, with `Range`. `quality`: `original`; `opus-128` comes with step 2 |
| `GET /v1/covers/{id}?size=600` | the cover |
| `GET /v1/waveforms?ids=` | the waveforms of up to 100 tracks, 400 bytes each, see "Waveforms" |
| `POST /v1/ops` | a batch of operations made on this device, see "Offline" |
| `GET /v1/search?q=`, `/v1/albums/{id}`, `/v1/artists/{id}`, `/v1/playlists/{id}` | used until the first copy is complete |
| `POST /v1/hooks/import` | receives Music Manager's webhook, checks its signature, and scans what changed |

Search, the home page and the statistics are computed on the device, from its copy. The mixes are made at
night by the server and are part of that copy, see "Mixes".

### Changes: nothing may be missed

Each object that changes gets the next number of one counter, and only its latest number is kept.
`cursor` is the last number read, so a full copy is simply `since=0`: an object that changes during
the copy moves to the end and is read then.

- **The number is given under one lock, held until the transaction ends.** With a plain sequence, a
  transaction that commits late appears behind a cursor already read, and that change is lost for ever
  on that device.
- A removed object leaves a marker for a year. An older cursor gets `cursor_expired`: copy again.
- A device applies a page and its cursor in one transaction.
- Pages hold up to 1,000 objects and are compressed.

### A restored backup

After a restore, the server is **behind** its devices: it has forgotten operations it had confirmed.

- A device keeps its confirmed operations for 60 days.
- `history` is an id of the server's past. The restore command changes it. A device that sees another
  `history`, or whose cursor is ahead of the server, copies again and sends those 60 days again.
  The ids make the repeats harmless.
- The ids of the operations received are kept for ever on the server.

## Where the music comes from

The server reads the music folder itself, **read only**. There is no Subsonic and no Navidrome
behind it.

- Tags come from the files. Music Manager stays the only program that writes them.
- It scans at start, when Music Manager asks for it, and every hour. It does not rely on file
  watching, which is not guaranteed on every file system. A failed scan keeps the previous
  library.
- **A scan is cheap when nothing changed**: it lists the files and compares size and date with the
  last scan; only new or changed files are opened. Folders starting with one dot are ignored (Music
  Manager prepares its files in one, then moves them in place at once); `...And Then` is a title and is read.
- **A track keeps its id when its file is renamed, moved or retagged.** Otherwise a retag would empty
  the playlists.
  - Same path: same track, unless both the audio hash and the MusicBrainz ids differ, which makes it
    another track: the first one is then missing.
  - New path: if a known file is gone, now or since an earlier scan, and has the same MusicBrainz
    release-track id, else the same audio hash, it is that track, moved. If the known file is still
    there, it is a second copy, so a second track.
  - The recording id alone is not enough: the same recording is on the album and on the best-of.
  - Two files gone that it could be, or two new files that could be the one gone: none is chosen. It
    is a new track, and it is listed in the problems.
  - A file moved before its hash was computed, and without a MusicBrainz id, cannot be recognised: it
    is a new track, and the old one is missing.
- **A missing file deletes nothing.** The track is marked missing, keeps its plays, likes and place in
  playlists, and comes back with its file. Only a person removes it for good.
- **A scan that finds the folder absent or empty, or more than 20 % of the files gone, changes
  nothing** and raises an alert: the disk is probably not mounted. A person can confirm it.
- An unreadable file is listed with its reason and never stops the scan.
- Albums are grouped by MusicBrainz release id, else by album artist, title and folder. The cover is
  the one in the folder, else the one in the file.
- `original` is the file as it is. In step 2, `opus-128` is made by ffmpeg and kept in a bounded cache.
- Playlists, likes, ratings, play counts and dates are imported from **a copy of Navidrome's database file**, by a
  command that can be run again until the switch. Tracks are matched by path. Recent versions also keep each
  listen (table `scrobbles`, since December 2025): they become plays; older ones are only a count. What it cannot
  match is listed, never dropped in silence.
- Lyrics are read from the file or from a `.lrc` beside it. Tags are read with `lofty`. The audio hash is the one of
  the packets, without the tags (`ffmpeg -c copy -f hash`).

Navidrome may keep running beside it on the same folder, for other applications. The two do not
talk: a like or a playlist edit made in one does not reach the other.

### The scan

- **What is read**: `flac`, `mp3`, `m4a`, `aac`, `ogg`, `oga`, `opus`, `wav`, `aif`, `aiff`, `wv`. Other music (`ape`, `dsf`,
  `wma`…) is listed as `unsupported`; the rest is ignored.
- **Links are not followed.** What a link leads to inside the folder is read at its own place; one that leaves the folder,
  or leads nowhere, is listed.
- **An unreadable file** is listed with its reason: `damaged`, `too_large`, `refused`, `unsupported`, `link`, or `folder`, one
  that cannot be listed, whose files are not taken for gone. A file that read badly is opened again once it changes. One
  the system refused is tried at each scan: its rights can change without it.
- **No file can stop the server.** The tags are read by a process of its own, the same program, that serves one file after
  the other within 512 MB of memory and 10 s of computing for a file. One that passes them, or kills this process, is
  `too_large`, and is read again only once it changes. It is `refused`, and tried again at each scan, when the disk does not
  give it in 30 s, or when the system kills this process, which it does when the memory of the machine is missing.
- **Every tag is kept**, known or not, within limits: 64 KB for a value, 256 KB and 1,000 tags for a file, 500 characters
  for a name or a title. Of what is not text, only the name is kept. The name is the one the file gives, except the old ones
  that became others: the frames of ID3v2.2 and 2.3 are under their name of ID3v2.4 (`TYER`, `TDAT` and `TIME` make one
  `TDRC`), and the `gnre` of MP4 is `©gen`.
- **FLAC in an Ogg file is not read**, nor is Speex: `unsupported`.
- **People are credited one by one, without guessing**: the values of `ARTISTS` if the file has them, else each value of
  `ARTIST`, cut at `;` alone. `/`, `&` and `feat.` are also in names. Their MusicBrainz ids are used when there are as many
  as names.
- **The files are recognised all at once**, before anything is written: the tags of the new and changed files are read
  first, and their sound when it is needed. Two files that exchanged their names keep their ids. What was read is kept, so
  that a scan that is cut does not read it again. While a file is gone, a new one is therefore seen once they are all read.
- **MusicBrainz ids that are absent, on one side or on both, do not differ**: a known path is strong evidence, and a file is
  more often replaced by a better copy than by another song. The limit: an unrelated song written over the same name, without
  ids, inherits the likes and plays. Ids that have one in common, recording or release track, do not differ either.
- **At a known path, ids that differ make another track when the sounds cannot be compared**: the file changed before its
  hash was computed, or its sound cannot be hashed. A file whose ids are corrected then becomes a new track.
- **A sound refused for the moment decides nothing.** When it would tell which track a new or changed file is, the file waits
  for the next scan, listed as `refused`; the others do not wait for it. After 10 sounds refused, a scan
  tries no other: the files that need theirs wait too. The next one begins with those that were not waiting.
- **A file still at its path is never found elsewhere**, even when it changed and cannot be read this time. While it is
  refused for the moment, a file that has the id or the sound of its track waits too, listed as `refused`: it may be the one
  that was there, moved. When it is `damaged` or `too_large`, that wait would have no end: the other file is a new track, and
  stays one.
- **One exception at a known path**: without ids to compare, when the new sound is the one of exactly one known file that is
  gone or whose path has another sound, it is that track, moved. The track that was at this path is then missing, unless it
  is recognised elsewhere.
- **The audio hash** is computed by the scan for a changed file, and for a new one that its id does not tell; else by a
  `heavy` job after the scan. `ffmpeg` takes the packets as they are, in a process of its own: 1 GB of memory, 60 s of
  computing for a file, and nothing else to read than this file. One that takes longer is `too_large`; one that takes more
  memory or has no sound is `damaged`, as `ffmpeg` does not say which. Its track is there all the same.
- **The limits of the hash**: a file that is cut is `damaged` or has the hash of what is left, depending on its format. A few
  bytes too many after the sound can make it `damaged`, without a hash: a WavPack with an ID3v1 tag, some `.aac`. A tag at the
  end of a FLAC, which this format does not have, changes its hash.
- **A disk that fails gives no hash**, and the file is `refused`. As `ffmpeg` can take that for a damaged file, one that it
  says damaged is read again to its end. An error that is over by then is missed: the file is `damaged` until it changes.
- **The 20 %** is of the files known and not already missing. A file recognised at another path is not gone. One whose path
  has another file, and that is recognised nowhere, is. When they are gone, the folder is `incomplete`; it can also
  be `absent` or `empty`. The scans then change nothing at all, new files included, until it is over or an `admin` confirms
  the number of files gone. If more are gone by then, it has to be confirmed again.
- **A disk that fails is not music that is gone.** When the folder gives nothing that can be read, or goes away during the
  scan, it is `absent`. Files in a folder that cannot be listed are not counted as gone, and an alert is not over while some
  are: `incomplete`, even with 0 file gone. That folder is among the unreadable ones, and an `admin` who confirms goes on
  without it: its files are kept as they were.
- **Probable duplicates**: the same MusicBrainz release-track id, else the same title, artist, album, disc and number.

### Reading the audio on a device

The player never opens an address. It reads from `melodie-core`, which gives the downloaded file, else the
cache, else the server, by ranges. On a computer, mpv reads through a stream callback
(`mpv_stream_cb`); on Android, Media3 through its own `DataSource`.

- The key of the device never reaches the player.
- The next track is fetched as soon as the current one is complete.
- The network drops: the music goes on with what is buffered, then waits, showing it, and resumes by itself
  if the network is back within 5 minutes.
- **An error never runs through the queue.** A track that fails is skipped once, with a message; after
  three in a row, the player stops where it is.
- Formats read as they are: FLAC, MP3, AAC, ALAC, Vorbis, Opus, WAV, AIFF, WavPack. From step 2, a device
  that cannot play one asks for `opus-128` instead.

### Background jobs

The jobs run inside `melodie-server`, with **apalis** (`apalis`, `apalis-postgres`, `apalis-cron`): the
queue is in the server's PostgreSQL, so there is no Redis and no second container.

**What to do is read from the library, not from the queue.** A track records the size and date read
and, for each thing computed from it, the version of the method used. A job asks "which tracks lack
this?", works in batches and saves each batch. Killed at any moment, it starts again where it was, and
a better method is a version number to raise. The queue never holds one job per file.

| Queue | Jobs | At once |
|---|---|---|
| `scan` | list the files, read the tags of new and changed ones | 1 |
| `outside` | corrections sent to Music Manager, linked playlists, cover and biography lookups | 4 |
| `heavy` | audio hash, waveform, resized covers; step 2: loudness, Opus for downloads, audio analysis | 1, low priority |
| `night` | the mixes, one account after the other | 1, low priority |
| `upkeep` | expired cursors, sessions and cache, finished jobs | 1 |

- **A scan has three phases**: list everything and check the 20 % rule before writing anything; read the
  tags in batches of 200, each visible on the devices at once; mark the missing files last.
- Asking for a scan during a scan never starts a second one: it asks for one more pass at the end.
- A webhook writes its job and answers at once. A job born from a change is written in the same
  transaction as the change: neither exists without the other.
- Outside failures are retried after 1 min, 5 min, 30 min, 2 h, then 12 h, then shown as failed. A
  file that cannot be read is not retried until it changes.
- Heavy work is done by child processes (ffmpeg) at low CPU and disk priority, with a time limit: a
  broken file cannot take the server down. **Listening goes first**: a track asked for now is made at
  once, outside the queue, and `heavy` waits.
- A job whose server died is taken back after the heartbeat delay: 15 s after the last sign of life, a sign
  being given every 5 s. Every job can therefore run twice without harm, and that death counts as a try:
  a job that kills the server each time is given up after its last one.
- On stop, the server finishes the current batch of each job, for 7 s at most, and gives the job back: the
  next start goes on at once. A longer batch is cut, and done again. A stop never counts as a try, even when
  the server is killed before its end.
- The server asks for some jobs by itself, at each start and then at a fixed interval, never while one of the
  same name waits or runs: a stop longer than the interval leaves one job to do, not one for each missed.
- Once an hour, a job of `upkeep` deletes the sign-ins and refusals of more than 90 days, the sessions that ended and the
  sign-ins nobody came back from.
- Once a day, a job of `upkeep` deletes the jobs done or cancelled more than 7 days ago. One given up stays
  until an `admin` retries or cancels it.
- `GET /v1/admin/jobs` lists the jobs `running`, `waiting` (for their turn or their next try) and `given_up`,
  with their progress, their tries and the reason of the last failure: one sentence that says what to do.
  It is written in the program, so it holds no secret, address nor path; the cause is in the log.
- `POST /v1/admin/jobs/{id}/retry` tries again now a job given up or waiting, with all its tries.
  `POST /v1/admin/jobs/{id}/cancel` stops a job, after its current batch if it runs, and takes one given up
  out of the list. `not_found` when no job with this id can be. `POST /v1/admin/scan` asks for a scan.
- Progress is pushed on the WebSocket, at most once a second, to the web page only.
- Each job is an OpenTelemetry trace, with its duration, count and errors.

### Waveforms

The seek bar is drawn from the loudness of the track along its length: 400 levels from 0 to 255, the
loudest at 255. It is computed **once, on the server, right after the scan**, and never in a browser or on a phone.

- One decoding of the file (ffmpeg, mono, 8 kHz) gives the waveform and the audio hash. The calculation is the one
  Mélodie already has, moved to `melodie-proto` so that there is a single one.
- It follows the audio hash: a retag computes nothing again.
- It is made in the `heavy` queue, new tracks first; a track played before its turn goes first.
- A device asks for those of the current track and of the next ones, and keeps them with a download. While there is
  none, the bar shows even, minimal bars at the same place: nothing moves when the waveform arrives.

The devices have their own work (synchronisation, downloads): a table in their SQLite, run by the
daemon on a computer and by WorkManager on Android.

## Metadata

**The first scan keeps every tag**, known or not, so that showing one more later needs no new scan.

| Kind | Where it lives | Who changes it |
|---|---|---|
| Facts: titles, credits, dates, label, BPM, key, lyrics… | the file | Music Manager; Mélodie asks it |
| Personal: likes, ratings, tags, notes, hidden, start and end points | the server's database | the person, on any device, offline too |

A fact has one home. Mélodie never keeps its own corrected version beside the file: the two would
end up telling different things.

- **In every device's copy**: names and sort names, all the artists, credits
  `{person, role, detail}` (`detail`: the instrument), genres, moods, BPM, key, language, explicit;
  for an album, its type, original and edition dates, label, catalogue number, country, medium,
  disc titles and release group. A person is known by MusicBrainz id, else by name.
- **On demand, and with a download**: lyrics, the raw tags.
- **A correction** is an operation `{track or album, field, value}`. The device shows it at once,
  marked as waiting; the server passes it to Music Manager, which writes the file and locks the field;
  the next scan confirms it. Refused: the old value comes back, with the reason. Without Music
  Manager, facts are read only.

### Genres

The same genre is written ten ways, by different sources: `Hip-Hop`, `hip hop`, `Hip-Hop/Rap`. The scan links
every written form to **one genre**, and the devices only see that one. The files and the raw tag are not changed.

1. **Split and clean**: separators, case, accents, hyphens, `&` / `and` / `'n'`. `R&B` is not split.
2. **Look it up** in the genre list of MusicBrainz: names, aliases, and which genre is a subgenre of which. This core
   data is CC0; a small file made from its dump ships with the server, so nothing is asked of the network. The votes that
   link genres to artists are under a non-commercial licence: they are not shipped.
3. **What is not a genre** (a language, a decade, a country, "favourites") stays a tag and leaves the genre list.
4. **The rest is a question, never a guess.** The server proposes the closest genre with its reason: close spelling, or
   the genre the same artists already have. The person joins it or keeps it apart. The answer is kept for ever and wins
   over the list, also after a full scan.

- **A subgenre is never flattened.** Neo soul stays neo soul, and is found under Soul: a filter, a mix or an automatic
  playlist on a genre takes its subgenres too.
- A mistaken join is undone in one click: only the link is removed.
- Raising the version of the method or of the list links everything again, without opening a file.

Tables: `genres` (MusicBrainz id, name), `genre_parents`, `genre_forms` (written form, genre, decided by the list or by a
person).

## Mixes

**The server makes the mixes at night, for each account, and every device receives the same ones** with its copy: they are
there with the network cut, and take nothing from a phone's battery.

What it uses, that one device cannot:

- **Every listen, on every device**: finished, skipped and when, chosen or merely reached, at what time, on which kind of
  device. A recent listen weighs more than an old one. Private listening is never used.
- **What is played together**: tracks and artists that come in the same listening session (a session ends after 30 min of
  silence).
- **The sound itself** (step 2): a model turns each track into a vector, once; two tracks that sound alike are close. This finds
  what fits among the tracks never played, which no history can.
- Genres, BPM, key and year, to order a mix so that one track leads to the next.

Kept from today's mixes: the balance between favourites, familiar tracks and discovery, artists and albums spread out,
recently skipped tracks left out. Each mix says why it exists.

- **Instant mixes work offline.** The server also gives each track its 50 nearest tracks; the device starts from them.
- **Offline**, a mix plays its downloaded tracks. A new device, or a server that has made none yet, uses today's method on the
  device: it stays as the fallback.
- A mix does not change while it is played: the new one takes its place at the next start.
- **"Better" is measured.** A replay hides the last four weeks of listens and counts how many of the tracks then chosen
  each method would have proposed. A new method replaces the old one only if it does better, on data that never leaves the server.

**The audio model**: LAION's CLAP for music, whose card gives its weights under Apache 2.0, run with ONNX Runtime on the
processor. MERT, MuQ and Essentia's models are for non-commercial use only: a public repository does not ship them. To check first: the ONNX
export, the time and memory per track, and that its neighbours are convincing by ear. Neighbours are found by comparing
everything at night: with 40,000 tracks there is no need for a vector database. If the trial fails, the mixes still work from the
listens and the genres.

## External links

Optional, on a track, an album, an artist or a playlist: `{provider, url, origin}`.

- `origin`: `file` (read by the scan: `MUSICMANAGER_SOURCEURL`, MusicBrainz ids) or `person` (pasted
  by hand, sent as an operation like any other edit). A scan never touches the links of a person.
- `provider` is a plain name (`youtube`, `spotify`, `deezer`, `bandcamp`, `musicbrainz`…). An unknown
  one is still a link that opens: a new provider needs no change here.
- A link is information. Nothing depends on it: playback never uses it, and a dead link breaks
  nothing. The server never opens one by itself.
- Only `https` addresses are accepted.

## The session

```json
{"epoch": 12, "rev": 48, "active": "dev_pc", "state": "playing", "repeat": "off", "shuffled": false,
 "entry": "e7", "position": 83400, "age": 1200,
 "queue": [{"entry": "e6", "track": "t1"}, {"entry": "e7", "track": "t2"}]}
```

- `state`: `playing`, `paused` or `stopped`. `active` may be null.
- `entry` names one row of the queue: the same track queued twice gives two entries.
- `rev` is raised at every change of the queue.
- `repeat`: `off`, `all` or `one`. With `one`, `next` still goes to the next track.
- `shuffled`: what follows the current track was shuffled. Each entry remembers its first place, so
  turning it off puts the rest back in order.
- `age` is how long ago `position` was true when the server sent the message. While playing, a
  client shows `position + age + time since reception`, on its own monotonic clock: the clocks of
  the devices never need to agree.
- The server writes the session to disk. It survives its restart and the restart of any device.

### Server to every device

| `type` | Content | When |
|---|---|---|
| `welcome` | `session`, `devices` | first message of a connection |
| `queue` | `rev`, `queue`, `entry` | the queue changed |
| `playback` | `epoch`, `active`, `state`, `entry`, `position`, `age` | playback changed, and every 5 s while playing |
| `devices` | `[{id, name, kind, online, volume}]` | the list changed |
| `library` | `cursor` | there are changes to fetch |
| `result` | `id`, `ok`, `error` | answer to a command |

As on today's local socket, an event carries the **new value**, never a difference. To measure
before it is frozen: a `queue` of 10,000 entries.

### Any device to the server: commands

`{"type":"command","id":"<uuid>","cmd":"…"}`. The `id` makes a repeat harmless.

- Playback: `play {tracks, start, shuffle}`, `pause`, `resume`, `next`, `prev`, `seek {position}`,
  `play_entry {entry}`.
- Queue: `queue_add {tracks, next}`, `queue_move {entry, before}`, `queue_remove {entry}`,
  `queue_clear_after`, `shuffle {on}`, `repeat {mode}`, `queue_restore`. They name entries, never indexes, so two devices
  editing at once cannot hit the wrong row.
- Devices: `transfer {to}`, `set_volume {device, volume}`.

`queue_restore` brings back the queue that the last `play` or `queue_clear_after` replaced, with its track and
position: a wrong click never loses a queue.

Queue commands are applied by the server. Playback commands are sent to the active device, which
applies them and reports; the server announces `playback` from the report.

**Where a `play` goes:** to the active device if it is online and playing; otherwise to the device
that asked. `resume` with no active device online plays on the device that asked.

### The active device to the server: reports

`{"type":"report","epoch":12,"state":"playing","entry":"e7","position":83400}` on every change and
every 5 s while playing.

The active device has the whole queue and moves to the next track by itself, so playback stays
gapless and survives a network cut. If the entry it starts has just been removed, it goes to the
one that follows.

## Transfer

The new device is made ready **before** the old one stops: a failed transfer leaves the music where
it was.

1. A device sends `transfer {to: B}`. A is active.
2. Server to B: `prepare {session}`. B buffers the current track at the expected position, silent,
   and answers `prepared`.
3. Server to A: `release {epoch}`. A pauses and answers `released {position}`.
4. The server raises `epoch`, makes B active and sends it `activate {epoch, state, entry, position}`
   with the exact position of A.
5. B plays (or stays paused if A was) and reports.

- B does not answer `prepared` within 5 s: the command fails, A never stopped.
- A does not answer `released` within 1 s, or is offline: the server uses the last known position,
  moved forward by the elapsed time if A was playing.
- The track changed between 2 and 4: B loads the one in `activate`.
- Two transfers at once: handled one after the other, the last one wins.
- B is lost after 4: same as any lost active device, below.

## Losing the network

The server pings every 10 s; a device silent for 25 s is offline.

- **The active device goes offline.** The session becomes `paused` at the last reported position;
  `active` and `epoch` do not change. The device itself keeps playing what it has.
- **The computer goes to sleep**: the daemon delays the sleep for a moment (logind), pauses and reports. On
  waking it connects again and stays paused.
- **It comes back and nobody took over** (same `epoch`): it reports, and the session follows it.
- **It comes back and another device took over** (`epoch` was raised):
  - nobody touched it while it was offline: it was only carrying the shared session on. **It
    stops**, and shows the shared session;
  - someone gave it a command while it was offline: that is now its own **local session**. It goes
    on, and offers to join the shared one. It never replaces it by itself.

## Offline

### Writing: operations

A like, a rating, a playlist edit or a play is applied to the local database at once, and
kept in the same transaction as an operation `{id: <uuid>, at, kind, …}`. Operations are sent in
order as soon as the server answers, and dropped only once it has confirmed them. The server ignores
an `id` it already has, so a repeated batch counts once.

There is one way to write, used online too. Nothing ever waits for the network or fails for lack
of it.

| `kind` | Content |
|---|---|
| `like` | `{what: track, album or artist, id, on}` |
| `rate` | `{track, stars}`, 0 to 5, 0 removes it |
| `playlist_create`, `playlist_rename`, `playlist_delete`, `playlist_restore` | `{playlist, name}`; a deleted playlist can be restored for 30 days |
| `playlist_add` | `{playlist, rows: [{row, track}], after}` |
| `playlist_move`, `playlist_remove` | `{playlist, rows, after}` |
| `play` | below |
| `forget_plays` | `{play_id}` or `{from, to}`: erases them everywhere |
| step 2 | `hide`, `tag`, `note`, `link`, `playlist_details` (description, image) |
| step 3 | `correct`, `trim`, `folder` |

An operation the server does not know is refused alone, and the device keeps it for a later version. An operation
on something that no longer exists is confirmed and does nothing. A refusal never blocks those that follow.

### What is recorded of a play

One `play` operation each time a track stops being the current one, whatever the reason:

`{id, play_id, track, started_at, utc_offset, listened, duration, end, end_position, from, chosen, shuffle, device, source}`

- `listened`: milliseconds really heard, pauses and jumps excluded.
- `end`: `finished`, `next`, `prev`, `replaced`, `stopped`, `transferred`, `error`.
- `from`: `{kind, id}`, `kind` being `album`, `playlist`, `artist`, `mix`, `likes`, `search`, `queue`.
- `chosen`: the person picked this very track, rather than letting the queue reach it.
- `source`: `stream` or `local`, with the quality.
- A transfer makes two records with the same `play_id`: they count as one play.

**The raw facts are kept, the counts are derived.** "Listened" (half the track or 4 minutes) and
"skipped" (before half the track, 30 s at most) are computed from them, so a rule can change without
losing the past. A private session records nothing. An `error` never counts as a skip.

### Merging

| Case | Result |
|---|---|
| The same track, album or artist liked here, unliked there | the latest action wins |
| A playlist renamed on two devices | the latest name wins |
| Tracks added on two devices | all are kept |
| A track added here, others moved there | both are kept: an operation names the row it goes after, never a rank |
| The same row moved here, removed there | it is removed |
| A playlist edited here, deleted there | it comes back, with the edit: work is never lost |
| A track whose file is gone | the row stays, greyed, and comes back if the file does |
| Plays | all are kept |

"Latest" uses the time of the action. A device also sends its current time, and the server corrects
a clock that is wrong. Same time: the greater operation id wins, so every device ends with the same
result.

### Downloads

- A device can keep: the whole library, the likes, a playlist, an album, an artist, the mixes. What
  is kept follows its source: a track added to a kept playlist is downloaded by itself.
- Settings per device: quality, space limit, Wi-Fi only. **Without
  asking anything**, a device also keeps the tracks just heard and the next ones of the queue, within
  a small space of their own: a cut does not stop the music, and offline is not empty. They are the
  first to go.
- A track is downloaded whole: audio, cover, lyrics, waveform, loudness. It counts as downloaded
  only once its size and hash are right. An interrupted download goes on where it stopped.
- A changed tag does not download the audio again: the hash is that of the audio alone.
- Offline, a track that is not downloaded is shown greyed. The queue skips it and says so.
- Offline, mixes play only their downloaded tracks.

### Login

A key that is refused never locks the device: everything local stays usable. The device was revoked, or not used for 90 days:
it stops synchronising, says that the person has to sign in again, and erases nothing by itself.

## Security

- The server is made for a private network. It is safe on the Internet only as far as its provider is; the
  documentation says so and does not encourage it.
- The music folder is mounted read only. A path always comes from the database, never from a request, and
  a link that leaves the folder is not followed.
- **Tags and images are untrusted input.** They are never put in a page as HTML. ffmpeg runs without
  network, with limits of time and memory.
- Web pages: strict `Content-Security-Policy`, no third-party script, no CORS. An answer that says nothing else allows
  nothing and is kept nowhere (`default-src 'none'`, `no-store`).
- The webhook is signed with its time; more than 5 minutes old, or seen before, it is refused.
- The server opens only the addresses of its configuration.
- Secrets are read from files. No token, key, address with a query or title played goes in a log.
- Logins, refusals and revocations are kept for 90 days and shown. The same refusal is kept once a minute.
- CI refuses a dependency with a known flaw (`cargo-deny`, `pnpm audit`); updates arrive as pull requests.
- Two roles: `admin` and `listener`. The first account is `admin`, and one `admin` always remains. What each may do is in
  "Administration".

## Administration

The web page is the front door of the server: it holds the player and, beside it, everything needed to run the server without
opening a terminal. The computer and phone applications have none of it: a link opens the web page. All of it is under `/v1/admin/` and refused to a `listener`.

**An `admin` runs the server, and does not read other people.** They see what a listen costs (device, original or converted,
bitrate), never its title, and never the plays, likes or playlists of another account. The same goes for the log.

| What | Read | Change |
|---|---|---|
| State | `GET /overview`: database, music folder, login provider, extension, alerts; what waits for a decision; plays per day; processor over 24 h | |
| Live | `GET /live`: listens, conversions, connected devices | stop a listen |
| Files | `GET /files?q=&missing=&after=`, `GET /files/{id}`: path, format, hash, volume, raw tags, history | read again, compute again |
| Metadata | `GET /coverage`: for each field, how many tracks have it | ask the extension for what is missing |
| Jobs | `GET /jobs`, `GET /schedule` | retry, cancel, run now, move the quiet hours |
| Accounts | `GET /accounts/{id}`: role, rights, devices, space downloaded | invite, role, rights, cut, delete |
| Devices | `GET /devices`: version, state of the copy, space | revoke |
| Services | `GET /services`: what is called, what leaves the server, last answer | on or off, one by one |
| Settings | `GET /settings`: those of the page, and those of the container, shown and locked | the first only |
| Storage | `GET /storage`: disks, cache by kind, tables by size | empty the cache, change its limit |
| Backups | `GET /backups` | make one, download it, try a restore on a separate database |
| Log | `GET /log?level=&from=&q=`, `GET /audit` | |
| Version | `GET /version`, `GET /diagnostic` | |

- **Accounts.** The provider keeps the identity; Mélodie keeps who may enter. An invitation is an e-mail address waiting for its
  first login, taken only if the provider says the address is verified. Cutting an account revokes its devices and keeps its data.
  Deleting it prepares its export, kept 30 days, then erases.
- **Rights** of an account: download, ask for music, correct tags, share, and the best quality away from home. Checked by the
  server, not only hidden by the page.
- **Settings**: what the page changes is in the database. What the container fixes (addresses, folders, secrets) is only shown; a
  secret is shown as "set", never its value.
- **Backups**: each night `pg_dump` writes to a mounted folder, then reads the file back. It keeps 7 days, 4 weeks and 6 months.
  Once a month the newest is restored in a separate database and its rows are counted. The restore itself is a command on the
  machine, server stopped: a page cannot replace the database it runs on. Copying the folder elsewhere is the maintainer's job, and
  the page says so.
- **Log**: the last 30 days, one line per event with its part and level, no title, token nor full address. `audit` keeps who changed
  what for one year.
- **Dangerous actions** (delete, cut, revoke all, empty) say what will happen and ask once. They are in `audit`.
- **Outside services** are off until turned on, except the check for a new version, which can be turned off. The server never updates
  itself.

## Running it

How to install it is in [server-install.md](server-install.md).

- One image: the server, its web pages, ffmpeg. It runs as an ordinary user. `/music` is read only; `/cache`
  can be deleted at any time.
- **Everything that cannot be computed again is in PostgreSQL**, images added by a person included, so one
  `pg_dump` is a whole backup. The server makes one each night, see "Administration".
- Configuration by environment variables, checked at start with a clear message: everything wrong at once, by
  the name of the variable, never its value. See "Variables".
- Migrations run at start, one server at a time. A server older than its database refuses to start.
- On stop: new requests refused, session saved, connections closed, within 10 s. The requests under way have
  8 s of them.
- **Alerts**: music folder missing, scan failed, job given up, cache disk nearly full. They are always on the web page.
  They are also sent, once when it starts and once when it is over, if the configuration gives an address (a plain
  `POST`, readable by ntfy; its token in a secret file). An `admin` turns each kind on or off, and sends a test, from the
  web page. Without an address, nothing leaves the server.
- A second server, for trials, runs beside the real one with its own database on the same read-only
  folder. **The maintainer's real data is never used for development.**

### Variables

| Variable | What | Without it |
|---|---|---|
| `MELODIE_DATABASE_URL` | the PostgreSQL database, `postgres://user@host/name`. Its parameters are `host`, `port`, `user`, `dbname` and `sslmode`, any other is refused, a password too. The connection is never encrypted: the database is on the same machine or a network of its own | the server does not start |
| `MELODIE_DATABASE_PASSWORD_FILE` | the file that holds the password of the database | no password is given |
| `MELODIE_LISTEN` | the address and the port to listen on, in plain HTTP, behind the reverse proxy | `127.0.0.1:8080`; in the image, `0.0.0.0:8080` |
| `MELODIE_MUSIC` | the whole path of the music folder, only ever read. It may be absent at the start: the scan says so | nothing is scanned |
| `MELODIE_LOG` | `error`, `warn`, `info`, `debug` or `trace`, for the server's own lines; its libraries stay at `warn` | `info` |
| `MELODIE_PUBLIC_URL` | the `https://` address people open this server at | nobody signs in |
| `MELODIE_LOGIN_ISSUER` | the `https://` address of the login provider, to the letter as its tokens name it (Rauthy: with the final `/`) | nobody signs in |
| `MELODIE_ACCOUNTS` | the e-mail addresses of who may get in, separated by commas; the first one is the `admin` | nobody signs in |
| `MELODIE_LOGIN_CLIENT_ID` | the name of Mélodie at the provider: a public client, with PKCE | `melodie` |
| `MELODIE_LOGIN_AUTHORITIES` | a folder: each `.crt` or `.pem` in it is an authority trusted for the provider, beside those of the system. Read each time the provider is asked | those of the system alone |
| `OTEL_EXPORTER_OTLP_ENDPOINT` | the `http://` address of an OpenTelemetry collector (OTLP over HTTP, without TLS) | no trace leaves the server |

The sign-in is configured whole (the three variables without which nobody signs in) or not at all.
An empty variable counts as absent. The variables of PostgreSQL programs (`PGHOST`, `PGPASSWORD`…) are refused: they would
win over the address without a word.

### Tables

`server` (one row: `history`), `melodie_migrations`; the schema `apalis` (the queue, with its own migrations), `job_notes`; `accounts`, `sign_ins`, `sign_ins_begun`, `tokens_used`, `devices`, `sessions`; `files`, `tracks`, `albums`, `artists`, `credits`, `raw_tags`, `left_out`, `arrivals`, `undecided`, `folder_alerts`, `scan` (one row), `covers`;
`waveforms`, `genres`, `genre_parents`, `genre_forms`; `mixes`, `mix_rows`, `neighbours`;
`playlists`, `playlist_rows`, `likes`, `ratings`, `plays`, `images`; `operations`, `changes`; `settings`, `log`, `audit`, `backups`. Each personal
table carries the account from the first day, even with a single one.

### Targets, to measure and correct

| What | Target |
|---|---|
| Search on the device | under 30 ms |
| First sound from the server, local network | under 500 ms |
| Transfer from one computer to another | under 1 s |
| Command sent to another device | under 200 ms |
| First copy, 40,000 tracks | under 1 min, usable from the first seconds |
| Scan, 40,000 files, nothing changed | under 30 s |
| The night's mixes, one account, 40,000 tracks | under 5 min, low priority |
| Server memory at rest | under 200 MB |

## What changes in Mélodie

- **The daemon becomes a client of the server.** Its local socket, `melodie … --json` and
  `melodie watch` keep their format: the launcher and the voice assistant see no break. `now` gains
  a `device` field.
- **The daemon stays running once logged in to a server.** Today it quits after ten minutes without
  music, and a device that is not running cannot be a target. It releases mpv when idle and keeps
  only its connection.
- **New in the player**: repeat, shuffle that can be undone, the previous queue brought back, pause before
  sleep. Repeat and shuffle are also in MPRIS (`LoopStatus`, `Shuffle`).
- **Subsonic goes away with 2.7.** Until then the server and the web are built beside the desktop application, which
  goes on playing from its Subsonic server.
- **The ids change.** `melodie:` addresses keep their grammar, with the new ids. What only the old copy knew
  (skips) is imported at the switch.
- **MPRIS follows the shared session**: the play/pause key acts on whatever is playing, phone
  included.
- Two new crates in this repository: `melodie-proto` (the messages, shared) and `melodie-server`.
- `melodie-server` uses axum, hence tokio. The "no tokio" rule stays for every other crate;
  `AGENTS.md` has to say so.

## Android

- The phone is a target while the app is open or playing. Android puts a sleeping app's connection
  to sleep, and waking it needs Google's push service: not in v1. Opening the app and pressing
  "listen here" always works.
- **`melodie-core` is the brain of the phone too**: database, search, mixes, merging, downloads, the connection to
  the server and the shared session. `melodie-desktop-player` is for Linux computers only; on the phone, a Media3
  service has its place. The
  screens are Kotlin (Compose), the sound is Media3, and UniFFI joins them. Written twice, the merge
  rules would end up different.
- Proven before any screen, on an emulator: `melodie-core` builds for Android and runs there
  ([android-trial.md](android-trial.md)). Its `secret-service` dependency is behind a feature, off there.

## Tests

- The same JSON examples are read by the tests of Rust, Kotlin and TypeScript: one format, three readers.
- Merging: operations applied in any order, on any number of devices, give the same result (`proptest`).
- The server runs against a real PostgreSQL started by the tests, never a shared one.
- One test runs a server and two devices, cuts the network at every step of a transfer, and checks that one device
  at most is playing.
- Each release starts on a copy of the database of the previous one.
- A restore is played in CI: dump, new server, devices ahead of it, nothing lost.
