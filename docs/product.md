# The product

Mélodie is becoming a whole music product: its own server, a web application, a desktop application and an
Android one, in place of a Subsonic server and its clients. This page says what it is and what it refuses. The
order is in the milestones, the contract between the parts in [server-protocol.md](server-protocol.md), the
look in [design-system.md](design-system.md).

## The idea

- **One shared listen.** Each account has one queue and at most one device that makes the sound. Every device
  sees it, commands it, and takes it over where it was.
- **Streaming and offline, both.** With a network, everything plays without downloading anything. Without one,
  everything still works with what is on the device: search, mixes, playlists, likes. What was done offline is
  merged at the return.
- **The files hold the facts, Mélodie holds what is personal.** The server never writes a music file. Tags are
  written by the program that imports the music.

## The parts

| Part | What it does |
|---|---|
| Server | reads the files, serves them, merges what each device did, says who plays what, makes the mixes at night |
| Web | the way into the server: the music, and the administration in the account menu. Online only |
| Desktop | a daemon that plays and a window, for Linux |
| Android | the same music on the phone, in the car, on a plane |
| Core | what the desktop and Android share: local copy, search, mixes, merging, shared session |

- **Only the web has an administration.** The desktop and Android applications have a link that opens it,
  nothing else.
- **An administrator sees the cost of a listen, never what somebody else listens to.**
- **Importing music is an extension**, a separate program behind a small documented API. Mélodie works
  without it, and an import that fails never cuts the music.

## What it does not do

- No radio, and no endless playback when the queue ends.
- No podcasts, videos or audiobooks.
- No Subsonic API. The desktop application of 2.0 to 2.6 is still a client of an existing Subsonic server; it
  joins Mélodie's server in 2.7.
- No sign-in code of its own: an OpenID Connect provider does it.
- No exposure to the Internet: the server is made for a private network.
- No generic plugin system.

## Rules that hold everywhere

- An empty field is not shown. An error never makes the whole queue go by.
- French and English in every new screen, from the language of the system.
- Motion is part of a screen, not a finish: see [design-system.md](design-system.md).
- Everything personal can be exported in a documented format.
<!-- trial -->
