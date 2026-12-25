-- An account exists from its first sign-in, which links the address of the configuration to a person of the
-- provider. That person is then known by `subject` alone.
create table accounts (
    id uuid primary key,
    email text not null unique,
    issuer text not null,
    subject text not null,
    created_at timestamptz not null default now(),
    unique (issuer, subject)
);

-- Those of the web pages. `id` is the SHA-256 of what the cookie holds: a copy of the database opens none.
create table sessions (
    id bytea primary key,
    account uuid not null references accounts on delete cascade,
    expires_at timestamptz not null
);
create index sessions_expire on sessions (expires_at);

-- The sign-ins sent to the provider and not back yet, `state` by its SHA-256 too.
create table sign_ins_begun (
    state bytea primary key,
    nonce text not null,
    verifier text not null,
    at timestamptz not null default now()
);
create index sign_ins_begun_at on sign_ins_begun (at);

-- What is shown of the last 90 days. `refused`: why, null when the person got in.
create table sign_ins (
    id bigint generated always as identity primary key,
    at timestamptz not null default now(),
    account uuid references accounts on delete set null,
    email text,
    refused text
);
create index sign_ins_at on sign_ins (at);
