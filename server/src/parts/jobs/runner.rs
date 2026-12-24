//! Runs the jobs of the queues, a worker of apalis for each.

use std::collections::HashMap;
use std::pin::pin;
use std::sync::Arc;
use std::time::{Duration, Instant};

use apalis::prelude::*;
use apalis_postgres::PostgresStorage;
use sqlx::PgPool;
use sqlx::postgres::PgPoolOptions;
use tokio::runtime::Handle;
use tokio::sync::{Semaphore, watch};
use tokio::task::JoinSet;
use tracing::{Instrument, Span};
use uuid::Uuid;

use super::declare::{Batch, Batches, Failure, Kept, Kind, Queue};
use crate::parts::App;

/// A server that died is seen as such once it missed this many: its jobs are then taken back.
const HEARTBEAT: Duration = Duration::from_secs(5);
const MISSED_HEARTBEATS: usize = 3;
/// How often a queue looks for a job.
const LOOK: Duration = Duration::from_secs(1);
/// How long the batches under way have to finish at a stop, and then what is written of them. Together,
/// the 8 s the requests have.
const LAST_BATCHES: Duration = Duration::from_secs(7);
const LAST_WORDS: Duration = Duration::from_millis(500);

/// What the jobs of one queue need.
struct Context {
    app: App,
    kinds: Arc<HashMap<&'static str, Kind>>,
    stop: watch::Receiver<bool>,
    /// A place for each job at once, held while it works.
    places: Semaphore,
}

pub(crate) struct Runner {
    queues: JoinSet<()>,
    database: PgPool,
}

impl Runner {
    /// Runs the jobs until `stop` says true. A queue without a kind of job is left alone.
    pub fn start(app: &App, kinds: Vec<Kind>, stop: watch::Receiver<bool>) -> Runner {
        // Connections of their own: the jobs never keep a request waiting for one.
        let options = app.database.connect_options().as_ref().clone();
        let database = PgPoolOptions::new()
            .max_connections(16)
            .connect_lazy_with(options.application_name("melodie-server jobs"));
        let app = App {
            database: database.clone(),
            history: app.history,
        };
        let mut known = HashMap::new();
        for kind in kinds {
            let name = kind.name;
            assert!(known.insert(name, kind).is_none(), "two jobs named {name}");
        }
        let kinds = Arc::new(known);
        let mut queues = JoinSet::new();
        for queue in Queue::ALL {
            if kinds.values().any(|kind| kind.queue == queue) {
                let context = Arc::new(Context {
                    app: app.clone(),
                    kinds: kinds.clone(),
                    stop: stop.clone(),
                    places: Semaphore::new(queue.at_once() as usize),
                });
                queues.spawn(run_queue(queue, context));
            }
        }
        Runner { queues, database }
    }

    /// Waits for the end of the current batches, once asked to stop.
    pub async fn stopped(&mut self) {
        while self.queues.join_next().await.is_some() {}
    }

    pub fn database(&self) -> &PgPool {
        &self.database
    }
}

async fn run_queue(queue: Queue, context: Arc<Context>) {
    let mut stop = context.stop.clone();
    loop {
        // A name of its own each time: apalis refuses the one of a worker that may still be alive.
        let worker = WorkerContext::new(&format!("{}-{}", queue.name(), Uuid::now_v7()));
        let storage = PostgresStorage::new(&context.app.database).with_config(
            apalis_postgres::Config::default()
                .queue(queue.name())
                // Not more than it can run: a job taken early would not see a more urgent one pass.
                .batch_size(1)
                .heartbeat_interval(HEARTBEAT)
                .missed_heartbeats(MISSED_HEARTBEATS),
        );
        let running = WorkerBuilder::new(&worker)
            .backend(storage.poll_with_interval(LOOK))
            .data(context.clone())
            .concurrency(queue.at_once() as usize)
            .build(run_job)
            .run();
        let mut running = pin!(running);
        let stopping = tokio::select! {
            ended = &mut running => {
                // A worker ends at the first error of the database: another one takes its place.
                tracing::warn!(queue = queue.name(), ?ended, "the queue stopped, it starts again");
                false
            }
            _ = stop.wait_for(|stop| *stop) => true,
        };
        if stopping {
            let _ = worker.stop();
            let last_batches = async {
                tokio::select! {
                    _ = &mut running => {}
                    // Every job has finished its batch. The one that also finished its work says so.
                    _ = context.places.acquire_many(queue.at_once()) => {
                        let _ = tokio::time::timeout(LAST_WORDS, &mut running).await;
                    }
                }
            };
            if tokio::time::timeout(LAST_BATCHES, last_batches)
                .await
                .is_err()
            {
                tracing::warn!(
                    queue = queue.name(),
                    "a batch was still under way after 7 s: it is cut"
                );
            }
        }
        let released = release(&context.app.database, worker.name());
        match tokio::time::timeout(LAST_WORDS, released).await {
            Ok(Ok(())) => {}
            // They are taken back all the same, after the missed heartbeats.
            Ok(Err(error)) => tracing::warn!(%error, "the jobs under way are not given back"),
            Err(_) => tracing::warn!("the jobs under way are not given back: the database is slow"),
        }
        if stopping {
            return;
        }
        tokio::time::sleep(LOOK).await;
    }
}

/// Gives back the jobs this worker leaves unfinished: the next start takes them at once, and the stop
/// does not count as a failure.
async fn release(database: &PgPool, worker: &str) -> Result<(), sqlx::Error> {
    sqlx::query(
        "update apalis.jobs set status = 'Pending', lock_by = null, lock_at = null
         where lock_by = $1 and status in ('Queued', 'Running')",
    )
    .bind(worker)
    .execute(database)
    .await?;
    Ok(())
}

enum End {
    Done,
    Cancelled,
    /// The server stops: the job goes on at the next start.
    Stopped,
}

async fn run_job(
    kept: Kept,
    id: TaskId,
    attempt: Attempt,
    context: Data<Arc<Context>>,
) -> Result<(), BoxDynError> {
    let id = id.to_string();
    // Counts the present one.
    let attempt = attempt.current();
    let span = tracing::info_span!(
        "job",
        otel.name = format!("job {}", kept.name),
        job = kept.name,
        id,
        attempt,
        batches = tracing::field::Empty,
    );
    let place = context.places.acquire().await?;
    let started = Instant::now();
    let retries = context
        .kinds
        .get(kept.name.as_str())
        .map(|kind| kind.retries);
    async {
        let ended = work(&context, &id, kept).await;
        let ms = started.elapsed().as_millis() as u64;
        match ended {
            Ok(End::Done) => {
                tracing::info!(ms, "done");
                Ok(())
            }
            Ok(End::Cancelled) => {
                tracing::info!(ms, "cancelled");
                Err(AbortError::new("cancelled").into())
            }
            Ok(End::Stopped) => {
                tracing::info!(ms, "stopped with the server");
                drop(place);
                // No answer would be true, and apalis would count it. `release` gives the job back.
                std::future::pending().await
            }
            Err(failure) => {
                tracing::warn!(ms, reason = failure.reason, cause = failure.cause, "failed");
                if let Err(error) = explain(&context.app.database, &id, failure.reason).await {
                    tracing::warn!(%error, "the reason is not kept");
                }
                let wait = retries.and_then(|retries| retries.get(attempt.saturating_sub(1)));
                Err(match wait {
                    Some(wait) if !failure.for_good => {
                        RetryAfterError::new(failure.reason, *wait).into()
                    }
                    _ => AbortError::new(failure.reason).into(),
                })
            }
        }
    }
    .instrument(span)
    .await
}

async fn work(context: &Context, id: &str, kept: Kept) -> Result<End, Failure> {
    let kind = context.kinds.get(kept.name.as_str()).ok_or_else(|| {
        Failure::new(
            "This version of the server does not know this job: cancel it.",
            "unknown name",
        )
        .for_good()
    })?;
    let mut job = (kind.read)(kept.job).map_err(|error| {
        Failure::new(
            "This version of the server cannot read this job: cancel it and ask for it again.",
            error,
        )
        .for_good()
    })?;
    let database = &context.app.database;
    let mut batches: u64 = 0;
    loop {
        if *context.stop.borrow() {
            return Ok(End::Stopped);
        }
        if cancelled(database, id).await? {
            return Ok(End::Cancelled);
        }
        let result;
        (job, result) = run_batch(job, &context.app).await?;
        batches += 1;
        Span::current().record("batches", batches);
        match result? {
            Batch::Done => return Ok(End::Done),
            Batch::More { done, total } => progress(database, id, done, total).await?,
        }
    }
}

/// On a thread of its own: a batch may compute for seconds without awaiting, and the threads of the
/// runtime are those that answer the requests.
async fn run_batch(
    mut job: Box<dyn Batches>,
    app: &App,
) -> Result<(Box<dyn Batches>, Result<Batch, Failure>), Failure> {
    let (app, span, runtime) = (app.clone(), Span::current(), Handle::current());
    let batch = tokio::task::spawn_blocking(move || {
        let result = runtime.block_on(job.batch(&app).instrument(span));
        (job, result)
    });
    batch.await.map_err(|panic| {
        Failure::new(
            "The server made a mistake in this job: its log says which, please report it.",
            panic,
        )
    })
}

async fn cancelled(database: &PgPool, id: &str) -> Result<bool, sqlx::Error> {
    sqlx::query_scalar("select exists (select from job_notes where job = $1 and cancelled)")
        .bind(id)
        .fetch_one(database)
        .await
}

async fn progress(
    database: &PgPool,
    id: &str,
    done: u32,
    total: Option<u32>,
) -> Result<(), sqlx::Error> {
    sqlx::query(
        "insert into job_notes (job, done, total) values ($1, $2, $3)
         on conflict (job) do update set done = excluded.done, total = excluded.total",
    )
    .bind(id)
    .bind(i64::from(done))
    .bind(total.map(i64::from))
    .execute(database)
    .await?;
    Ok(())
}

async fn explain(database: &PgPool, id: &str, reason: &str) -> Result<(), sqlx::Error> {
    sqlx::query(
        "insert into job_notes (job, reason) values ($1, $2)
         on conflict (job) do update set reason = excluded.reason",
    )
    .bind(id)
    .bind(reason)
    .execute(database)
    .await?;
    Ok(())
}
