//! Deletes the finished jobs: nothing else does, and each is a row.

use serde::{Deserialize, Serialize};

use super::{Batch, Failure, Job, Queue};
use crate::parts::App;

const AT_ONCE: u32 = 500;

/// Deletes the jobs done or cancelled more than 7 days ago, with their notes. One given up stays until an
/// `admin` retries or cancels it.
#[derive(Default, Serialize, Deserialize)]
pub(super) struct DeleteFinished {
    #[serde(skip)]
    deleted: u32,
}

impl Job for DeleteFinished {
    const NAME: &'static str = "delete-finished-jobs";
    const QUEUE: Queue = Queue::Upkeep;

    async fn batch(&mut self, app: &App) -> Result<Batch, Failure> {
        // `done_at` is the end of the last try: a job that waits has one too. Locked first, in the order of
        // a cancellation: the job, then its notes.
        let deleted: i64 = sqlx::query_scalar(
            "with old as materialized (
                 select id from apalis.jobs jobs
                 where done_at < now() - interval '7 days'
                   and (status = 'Done' or status = 'Killed'
                        and exists (select from job_notes where job = jobs.id and cancelled))
                 limit $1 for update
             ), notes as (
                 delete from job_notes where job in (select id from old)
             ), jobs as (
                 delete from apalis.jobs where id in (select id from old)
             )
             select count(*) from old",
        )
        .bind(i64::from(AT_ONCE))
        .fetch_one(&app.database)
        .await?;
        self.deleted += deleted as u32;
        Ok(if deleted < i64::from(AT_ONCE) {
            Batch::Done
        } else {
            Batch::More {
                done: self.deleted,
                total: None,
            }
        })
    }
}
