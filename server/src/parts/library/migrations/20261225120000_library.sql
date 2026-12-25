-- A file of the music folder, as the last scan that read it saw it. Never deleted: one that is gone is missing.
create table files (
    id uuid primary key,
    -- From the music folder, as the system names it: not always UTF-8.
    path bytea not null,
    size bigint not null,
    -- Nanoseconds since 1970, as the system gives it.
    modified bigint not null,
    -- The same for the `.lrc` beside it.
    lyrics_size bigint,
    lyrics_modified bigint,
    -- The version of the method that read it, see `tags::METHOD`.
    method integer not null,
    -- Why it cannot be read, see `problems::Reason`. Null when it was.
    problem text,
    found_at timestamptz not null default now(),
    missing_since timestamptz
);
-- By its hash: a path can be longer than what an index takes.
create unique index files_path on files (sha256(path));

create table artists (
    id uuid primary key,
    -- What makes it the same artist: its MusicBrainz id, else its name whatever its case.
    key text not null unique,
    mbid uuid,
    name text not null,
    sort_name text
);

-- What its files say, in the last one read.
create table albums (
    id uuid primary key,
    -- What makes it the same album: its MusicBrainz id, else its artist, its title and its folder.
    key text not null unique,
    release uuid,
    title text not null,
    sort_title text,
    -- As written. Null when no tag says it: the artists are then those of the tracks.
    artist text,
    date text
);

create table tracks (
    id uuid primary key,
    file uuid unique references files,
    album uuid references albums,
    title text not null,
    sort_title text,
    -- As written, the credits have them one by one.
    artist text,
    disc integer,
    number integer,
    date text,
    -- As the file writes them.
    genres text[] not null,
    lyrics text,
    -- The MusicBrainz ids of the recording, and of its place on this release.
    recording uuid,
    release_track uuid,
    format text not null,
    -- In milliseconds.
    duration integer not null,
    -- In kbit/s.
    bitrate integer,
    sample_rate integer,
    bit_depth integer,
    channels integer,
    added_at timestamptz not null default now()
);
create index tracks_album on tracks (album);

-- Who did what, on a track or on an album.
create table credits (
    track uuid references tracks on delete cascade,
    album uuid references albums on delete cascade,
    artist uuid not null references artists,
    role text not null,
    position integer not null,
    -- The instrument.
    detail text,
    check (num_nonnulls(track, album) = 1),
    unique (track, role, position),
    unique (album, role, position)
);
create index credits_artist on credits (artist);

-- Every tag of a file, known or not: `[[name, value], …]`, named as the file does. The value is null for what is
-- not text.
create table raw_tags (
    file uuid primary key references files on delete cascade,
    tags jsonb not null
);

-- What the last whole scan met and did not enter: a link, a folder it cannot list.
create table left_out (
    path bytea not null,
    reason text not null
);

-- When the folder was absent, empty, or too many of its files were gone: the scans then change nothing.
create table folder_alerts (
    id bigint generated always as identity primary key,
    -- `absent`, `empty` or `incomplete`.
    state text not null,
    -- Files gone, of how many known, at the last scan.
    gone integer not null,
    known integer not null,
    -- How many gone an `admin` accepts.
    confirmed integer,
    began_at timestamptz not null default now(),
    ended_at timestamptz
);
create unique index folder_alerts_one_open on folder_alerts ((true)) where ended_at is null;

-- One row. `asked`: the job of the scan somebody asked for, until a scan begins.
create table scan (
    one boolean primary key default true check (one),
    asked uuid
);
insert into scan default values;
