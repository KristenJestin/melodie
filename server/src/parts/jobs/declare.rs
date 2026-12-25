//! What a part writes to have a job.

use std::fmt::Display;
use std::pin::Pin;
use std::time::Duration;

use apalis::prelude::{TaskBuilder, TaskId};
use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sqlx::PgConnection;
use ulid::Ulid;
use uuid::Uuid;

use crate::parts::App;

/// The queues of the protocol. Each does its own jobs, whatever the others do.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Queue {
    Scan,
    Outside,
    Heavy,
    Night,
    Upkeep,
}

impl Queue {
    pub(super) const ALL: [Queue; 5] = [
        Queue::Scan,
        Queue::Outside,
        Queue::Heavy,
        Queue::Night,
        Queue::Upkeep,
    ];

    pub(super) fn name(self) -> &'static str {
        match self {
            Queue::Scan => "scan",
            Queue::Outside => "outside",
            Queue::Heavy => "heavy",
            Queue::Night => "night",
            Queue::Upkeep => "upkeep",
        }
    }

    pub(super) fn at_once(self) -> u32 {
        match self {
            Queue::Outside => 4,
            _ => 1,
        }
    }
}

const MINUTE: Duration = Duration::from_secs(60);
const HOUR: Duration = Duration::from_secs(60 * 60);

/// A job. The value is what it was asked for, kept as JSON in the queue: a field added later needs
/// `#[serde(default)]`, and `#[serde(skip)]` is for what one batch leaves to the next in memory.
///
/// Killed at any moment, a job is started again from that value. So **what is left to do is read from
/// the database, not from the job**, and a batch that was cut can run twice: it saves its work in one
/// transaction, and writes the same thing the second time. Even the last batch: when the database goes away
/// just after it, the end of the job is not written and the job runs again.
pub trait Job: Serialize + DeserializeOwned + Send + 'static {
    /// Kept in the queue: it never changes.
    const NAME: &'static str;
    const QUEUE: Queue;
    /// Inside its queue, the greater goes first. Between equals, the oldest.
    const PRIORITY: u16 = 0;
    /// How long to wait after each failure. After the last one, the job is given up.
    /// The death of the server in the middle of the job is a failure too: without a retry, the job does
    /// not go on after it. A stop is not, unless the database does not answer during it either.
    ///
    /// How many tries a job has is fixed when it is asked for; the waits are those of the running version.
    const RETRIES: &'static [Duration] = &[
        MINUTE,
        MINUTE.saturating_mul(5),
        MINUTE.saturating_mul(30),
        HOUR.saturating_mul(2),
        HOUR.saturating_mul(12),
    ];

    /// Does one batch and saves it. Called until it says `Done`. A stop and a cancellation wait for its
    /// end: a few seconds at most. It may compute without awaiting, the requests do not wait for it.
    fn batch(&mut self, app: &App) -> impl Future<Output = Result<Batch, Failure>> + Send;
}

/// What a batch leaves.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Batch {
    /// There is more to do. `total`: when it is known.
    More {
        done: u32,
        total: Option<u32>,
    },
    Done,
}

/// Why a batch failed.
#[derive(Debug)]
pub struct Failure {
    pub(super) reason: &'static str,
    pub(super) cause: String,
    pub(super) for_good: bool,
}

impl Failure {
    /// `reason` is the sentence people read: what happened and what to do about it. Written in the
    /// program, it cannot hold a secret, an address or a path. `cause` goes in the log only.
    pub fn new(reason: &'static str, cause: impl Display) -> Failure {
        Failure {
            reason,
            cause: cause.to_string(),
            for_good: false,
        }
    }

    /// Trying again would change nothing: the job is given up at once.
    pub fn for_good(self) -> Failure {
        Failure {
            for_good: true,
            ..self
        }
    }
}

impl From<sqlx::Error> for Failure {
    fn from(error: sqlx::Error) -> Failure {
        Failure::new(
            "The database refused or did not answer: check that PostgreSQL runs and has space left.",
            error,
        )
    }
}

/// A job a part can run, for `Part::jobs`.
#[derive(Clone)]
pub struct Kind {
    pub(super) name: &'static str,
    pub(super) queue: Queue,
    priority: u16,
    pub(super) retries: &'static [Duration],
    pub(super) read: fn(Value) -> serde_json::Result<Box<dyn Batches>>,
    pub(super) schedule: Option<Schedule>,
}

/// What the server asks for by itself, and how often.
#[derive(Clone)]
pub(super) struct Schedule {
    pub interval: Duration,
    pub job: Value,
}

impl Kind {
    pub fn of<J: Job>() -> Kind {
        Kind {
            name: J::NAME,
            queue: J::QUEUE,
            priority: J::PRIORITY,
            retries: J::RETRIES,
            read: |job| Ok(Box::new(serde_json::from_value::<J>(job)?)),
            schedule: None,
        }
    }

    /// The same for a job that the server also asks for by itself: at each start, then at this interval.
    /// Not when one of this name already waits or runs; one given up does neither.
    pub fn every<J: Job>(interval: Duration, job: &J) -> Kind {
        let job = serde_json::to_value(job).expect("a job can be written as JSON");
        Kind {
            schedule: Some(Schedule { interval, job }),
            ..Kind::of::<J>()
        }
    }

    /// Puts a job of this kind in its queue.
    pub(super) async fn push(
        &self,
        connection: &mut PgConnection,
        job: Value,
    ) -> Result<Uuid, sqlx::Error> {
        let kept = serde_json::to_vec(&Kept {
            name: self.name.to_owned(),
            job,
        });
        let id = Uuid::now_v7();
        let task = TaskBuilder::new(kept.map_err(|error| sqlx::Error::Encode(Box::new(error)))?)
            .task_id(TaskId::from_ulid(Ulid(id.as_u128())))
            .priority(self.priority.into())
            .max_attempts(self.retries.len() + 1)
            .build();
        apalis_postgres::queries::push_tasks(connection, self.queue.name(), vec![task])
            .await
            .map_err(|error| match error {
                apalis_postgres::Error::Database(error) => error,
                error => sqlx::Error::Protocol(error.to_string()),
            })?;
        Ok(id)
    }

    /// The same, unless one of this kind waits or runs. Says whether it did.
    pub(super) async fn push_alone(
        &self,
        connection: &mut PgConnection,
        job: Value,
    ) -> Result<bool, sqlx::Error> {
        // Two may ask at the same instant: the second waits here for the end of the first one's transaction, and
        // then sees its job.
        sqlx::query("select pg_advisory_xact_lock(hashtext('melodie job ' || $1))")
            .bind(self.name)
            .execute(&mut *connection)
            .await?;
        let present: bool = sqlx::query_scalar(
            "select exists (
                 select from apalis.jobs
                 where status not in ('Done', 'Killed') and convert_from(job, 'UTF8')::jsonb ->> 'name' = $1
             )",
        )
        .bind(self.name)
        .fetch_one(&mut *connection)
        .await?;
        if !present {
            self.push(connection, job).await?;
        }
        Ok(!present)
    }
}

/// `Job`, for a job whose type is known only once it is read.
pub(super) trait Batches: Send {
    fn batch<'a>(
        &'a mut self,
        app: &'a App,
    ) -> Pin<Box<dyn Future<Output = Result<Batch, Failure>> + Send + 'a>>;
}

impl<J: Job> Batches for J {
    fn batch<'a>(
        &'a mut self,
        app: &'a App,
    ) -> Pin<Box<dyn Future<Output = Result<Batch, Failure>> + Send + 'a>> {
        Box::pin(Job::batch(self, app))
    }
}

/// What the queue keeps of a job.
#[derive(Debug, Serialize, Deserialize)]
pub(super) struct Kept {
    pub name: String,
    pub job: Value,
}

/// Puts a job in its queue. Given the transaction of the change it is born from, neither exists without
/// the other.
pub async fn push<J: Job>(connection: &mut PgConnection, job: &J) -> Result<Uuid, sqlx::Error> {
    let job = serde_json::to_value(job).map_err(|error| sqlx::Error::Encode(Box::new(error)))?;
    Kind::of::<J>().push(connection, job).await
}

/// The same, unless one of this name already waits or runs.
pub async fn push_alone<J: Job>(
    connection: &mut PgConnection,
    job: &J,
) -> Result<bool, sqlx::Error> {
    let job = serde_json::to_value(job).map_err(|error| sqlx::Error::Encode(Box::new(error)))?;
    Kind::of::<J>().push_alone(connection, job).await
}

/// Whether this job still waits or runs. One that waits for its next try has it now.
pub async fn hurry(connection: &mut PgConnection, id: Uuid) -> Result<bool, sqlx::Error> {
    let present = sqlx::query(
        "update apalis.jobs set run_at = least(run_at, now())
         where id = $1 and status not in ('Done', 'Killed')",
    )
    .bind(Ulid(id.as_u128()).to_string())
    .execute(connection)
    .await?;
    Ok(present.rows_affected() > 0)
}
