alter table files
    -- Of its sound: the SHA-256 of its packets without its tags, in hexadecimal.
    add audio_hash text,
    -- The version of the method that hashed it, or that could not, see `sound::METHOD`. Null: still to do.
    add hash_method integer,
    -- Why it cannot be hashed, see `problems::Reason`.
    add hash_problem text,
    -- Whether it is known which track it is: what it holds was read, and compared with the files that are gone.
    add identified boolean not null default false,
    -- Another file has its path since. It is missing, until it is recognised somewhere.
    add replaced boolean not null default false;
update files set identified = exists (select from tracks where file = files.id);

drop index files_path;
create unique index files_path on files (sha256(path)) where not replaced;

-- What the scan under way read of the files that it has to recognise, kept for the one that follows a cut or an
-- alert: it can take hours. Empty once they are recognised.
create table arrivals (
    path bytea not null,
    size bigint not null,
    modified bigint not null,
    -- See `tags::METHOD`.
    method integer not null,
    recording uuid,
    release_track uuid,
    -- As in `files`.
    audio_hash text,
    hash_method integer,
    hash_problem text
);
create unique index arrivals_path on arrivals (sha256(path));

-- The files gone that a new file could be, when nothing says which.
create table undecided (
    file uuid not null references files on delete cascade,
    candidate uuid not null references files on delete cascade,
    primary key (file, candidate)
);
