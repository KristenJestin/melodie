-- What apalis does not keep of a job: how far it is, why it failed, and whether somebody cancelled it.
-- `job` is the id of `apalis.jobs`. No foreign key: apalis has its own migrations.
create table job_notes (
    job text primary key,
    done bigint not null default 0,
    total bigint,
    reason text,
    cancelled boolean not null default false
);
