-- What an account signs in with. `key` is the SHA-256 of the one an application holds, null for a browser, which
-- has a session instead. A revoked device is kept 90 days, to say who was refused.
create table devices (
    id uuid primary key,
    account uuid not null references accounts on delete cascade,
    name text not null,
    kind text not null,
    key bytea unique,
    created_at timestamptz not null default now(),
    -- Written once an hour at most. Null: it registered and never came.
    last_used_at timestamptz,
    revoked_at timestamptz,
    check ((kind = 'web') = (key is null))
);
create index devices_account on devices (account);

-- A session belongs to a device, which belongs to an account. Those open have none: these browsers sign in again.
delete from sessions;
alter table sessions
    drop column account,
    add column device uuid not null unique references devices on delete cascade;

-- The device of the browser that began this sign-in, when it had a session: it ends if the sign-in succeeds.
alter table sign_ins_begun add column replaces uuid;

-- Those that can still get in, as far as they are concerned.
create view open_devices as
    select id, account, name, kind, created_at, last_used_at from devices
    where revoked_at is null and case
        when kind = 'web' then exists (select from sessions where device = devices.id and expires_at > now())
        else coalesce(last_used_at, created_at) > now() - interval '90 days'
    end;

-- The access tokens of the provider that registered a device, by the SHA-256 of what they say, until they expire:
-- each registers one.
create table tokens_used (
    token bytea primary key,
    expires_at timestamptz not null
);
create index tokens_used_expire on tokens_used (expires_at);
