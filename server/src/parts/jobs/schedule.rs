//! Asks for the jobs that the server wants by itself, see `Kind::every`.

use sqlx::PgPool;

use super::declare::{Kind, Schedule};
use super::runner::LOOK;

/// Asks now, then at each interval, without end. What was missed while the server was stopped is not made
/// up for: the start asks once.
pub(super) async fn ask_regularly(kind: Kind, schedule: Schedule, database: PgPool) {
    loop {
        match ask(&kind, &schedule, &database).await {
            Ok(added) => {
                tracing::debug!(job = kind.name, added, "asked for on its schedule");
                tokio::time::sleep(schedule.interval).await;
            }
            Err(error) => {
                tracing::warn!(job = kind.name, %error, "a job on a schedule is not asked for");
                tokio::time::sleep(LOOK).await;
            }
        }
    }
}

/// Adds a job, unless one of this kind waits or runs. Says whether it did.
async fn ask(kind: &Kind, schedule: &Schedule, database: &PgPool) -> Result<bool, sqlx::Error> {
    let mut change = database.begin().await?;
    // Two servers on one database may ask at the same instant: the second waits here for the end of the
    // first one's transaction, and then sees its job.
    sqlx::query("select pg_advisory_xact_lock(hashtext('melodie job ' || $1))")
        .bind(kind.name)
        .execute(&mut *change)
        .await?;
    let present: bool = sqlx::query_scalar(
        "select exists (
             select from apalis.jobs
             where status not in ('Done', 'Killed') and convert_from(job, 'UTF8')::jsonb ->> 'name' = $1
         )",
    )
    .bind(kind.name)
    .fetch_one(&mut *change)
    .await?;
    if !present {
        kind.push(&mut change, schedule.job.clone()).await?;
    }
    change.commit().await?;
    Ok(!present)
}
