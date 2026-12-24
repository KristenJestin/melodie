-- What the server knows of itself: a single row.
create table server (
    only_row boolean primary key default true check (only_row),
    -- The id of this server's past. A restore changes it.
    history uuid not null
);
