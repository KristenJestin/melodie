//! The background jobs: how a part declares one (`Job`), how it asks for one (`push`, or `Kind::every` on a
//! schedule), and what an `admin` sees of them. The queue is apalis's, in the server's database, in the schema `apalis`.

mod declare;
mod finished;
mod runner;
mod schedule;

use std::time::Duration;

use axum::Json;
use axum::extract::{Path, State};
use axum::http::StatusCode;
use serde::Serialize;
use sqlx::Row;
use sqlx::postgres::PgRow;
use ulid::Ulid;
use utoipa::ToSchema;
use utoipa_axum::router::OpenApiRouter;
use utoipa_axum::routes;
use uuid::Uuid;

use super::{App, Part};
use crate::database::migration;
use crate::problem::Problem;

pub use declare::{Batch, Failure, Job, Kind, Queue, push};
pub(crate) use runner::Runner;

const DAY: Duration = Duration::from_secs(24 * 60 * 60);

pub fn part() -> Part {
    Part {
        routes: OpenApiRouter::new()
            .routes(routes!(list))
            .routes(routes!(retry))
            .routes(routes!(cancel)),
        migrations: vec![migration(
            20261224230000,
            "job_notes",
            include_str!("migrations/20261224230000_job_notes.sql"),
        )],
        jobs: vec![Kind::every(DAY, &finished::DeleteFinished::default())],
        ..Part::default()
    }
}

#[derive(Serialize, ToSchema)]
#[serde(rename_all = "snake_case")]
enum JobState {
    Running,
    /// For its turn, or for its next try.
    Waiting,
    /// It failed for good, or as many times as it may: it waits for a person.
    GivenUp,
}

#[derive(Serialize, ToSchema)]
struct ListedJob {
    id: Uuid,
    name: String,
    queue: String,
    state: JobState,
    /// How far it is, counted in what the job works on.
    done: i64,
    /// Null when the job does not know.
    total: Option<i64>,
    /// How many times it was started, the present one left out.
    attempts: i32,
    /// Why it failed the last time, in a sentence for a person.
    reason: Option<String>,
    /// When it is tried again, in milliseconds since 1970. Null when it does not wait for a time.
    next_try: Option<i64>,
}

impl ListedJob {
    fn read(row: PgRow) -> Result<ListedJob, sqlx::Error> {
        let id: String = row.try_get("id")?;
        let id = Ulid::from_string(&id).map_err(|error| sqlx::Error::Decode(Box::new(error)))?;
        Ok(ListedJob {
            id: Uuid::from_u128(id.0),
            name: row.try_get("name")?,
            queue: row.try_get("queue")?,
            state: match row.try_get("state")? {
                "running" => JobState::Running,
                "waiting" => JobState::Waiting,
                _ => JobState::GivenUp,
            },
            done: row.try_get("done")?,
            total: row.try_get("total")?,
            attempts: row.try_get("attempts")?,
            reason: row.try_get("reason")?,
            next_try: row.try_get("next_try")?,
        })
    }
}

/// `Killed` is what apalis calls a job not to be tried again: given up, or cancelled. The tries are one
/// under zero while a stop is under way, see `runner::announce`.
const LIST: &str = "
    select *, case when state = 'waiting' and run_at > now()
                   then (extract(epoch from run_at) * 1000)::bigint end as next_try
    from (
        select jobs.id, jobs.job_type as queue, greatest(jobs.attempts, 0) as attempts, jobs.run_at,
               convert_from(jobs.job, 'UTF8')::jsonb ->> 'name' as name,
               coalesce(notes.done, 0) as done, notes.total, notes.reason,
               case when jobs.status in ('Queued', 'Running') then 'running'
                    when jobs.status = 'Killed' then 'given_up'
                    else 'waiting' end as state
        from apalis.jobs jobs left join job_notes notes on notes.job = jobs.id
        where jobs.status <> 'Done'
          and not (jobs.status = 'Killed' and coalesce(notes.cancelled, false))
    ) listed
    order by array_position(array['running', 'given_up', 'waiting'], state), run_at, id";

fn unavailable(error: sqlx::Error) -> Problem {
    tracing::warn!(%error, "the jobs cannot be read or changed");
    Problem::UNAVAILABLE
}

/// The jobs that run, wait or were given up.
#[utoipa::path(
    get,
    path = "/v1/admin/jobs",
    security(("account" = ["admin"])),
    responses((status = 200, description = "The jobs", body = Vec<ListedJob>))
)]
async fn list(State(app): State<App>) -> Result<Json<Vec<ListedJob>>, Problem> {
    let rows = sqlx::query(LIST)
        .fetch_all(&app.database)
        .await
        .map_err(unavailable)?;
    let jobs = rows
        .into_iter()
        .map(ListedJob::read)
        .collect::<Result<_, _>>();
    jobs.map(Json).map_err(unavailable)
}

/// Tries a job again now, with all its tries: one given up, or one that waits.
#[utoipa::path(
    post,
    path = "/v1/admin/jobs/{id}/retry",
    security(("account" = ["admin"])),
    params(("id" = Uuid, Path)),
    responses(
        (status = 204, description = "It is tried again"),
        (status = 404, description = "No job with this id is given up or waits", body = Problem, content_type = "application/problem+json"),
    )
)]
async fn retry(State(app): State<App>, Path(id): Path<Uuid>) -> Result<StatusCode, Problem> {
    let again = sqlx::query(
        "with again as (
             update apalis.jobs jobs
             set status = 'Pending', attempts = 0, run_at = now(), lock_by = null, lock_at = null, done_at = null
             where id = $1 and status in ('Pending', 'Failed', 'Killed')
               and not exists (select from job_notes where job = jobs.id and cancelled)
             returning id
         ), forgotten as (
             update job_notes set reason = null where job in (select id from again)
         )
         select id from again",
    )
    .bind(Ulid(id.as_u128()).to_string())
    .fetch_optional(&app.database)
    .await
    .map_err(unavailable)?;
    match again {
        Some(_) => Ok(StatusCode::NO_CONTENT),
        None => Err(Problem::NOT_FOUND),
    }
}

/// Cancels a job: at once when it waits, after its current batch when it runs. One given up leaves the
/// list.
#[utoipa::path(
    post,
    path = "/v1/admin/jobs/{id}/cancel",
    security(("account" = ["admin"])),
    params(("id" = Uuid, Path)),
    responses(
        (status = 204, description = "It is cancelled, or will be after its current batch"),
        (status = 404, description = "No job with this id runs, waits or is given up", body = Problem, content_type = "application/problem+json"),
    )
)]
async fn cancel(State(app): State<App>, Path(id): Path<Uuid>) -> Result<StatusCode, Problem> {
    let id = Ulid(id.as_u128()).to_string();
    let cancelled = async {
        let mut change = app.database.begin().await?;
        let known = sqlx::query(
            "insert into job_notes (job, cancelled)
             select id, true from apalis.jobs where id = $1 and status <> 'Done' for update
             on conflict (job) do update set cancelled = true",
        )
        .bind(&id)
        .execute(&mut *change)
        .await?;
        sqlx::query(
            "update apalis.jobs set status = 'Killed', done_at = now()
             where id = $1 and status in ('Pending', 'Failed', 'Killed')",
        )
        .bind(&id)
        .execute(&mut *change)
        .await?;
        change.commit().await?;
        Ok(known.rows_affected() > 0)
    };
    match cancelled.await.map_err(unavailable)? {
        true => Ok(StatusCode::NO_CONTENT),
        false => Err(Problem::NOT_FOUND),
    }
}
