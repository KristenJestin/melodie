//! Runs the jobs of the queues, a worker of apalis for each.

use std::collections::HashMap;
use std::pin::pin;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use apalis::prelude::*;
use apalis_postgres::PostgresStorage;
use sqlx::PgPool;
use sqlx::postgres::PgPoolOptions;
use tokio::runtime::Handle;
use tokio::sync::{OwnedSemaphorePermit, Semaphore, watch};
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
    /// A place for each job at once, held until the end of its batch, even when its worker is gone.
    places: Arc<Semaphore>,
    /// The jobs a stop interrupted between two batches, with the tries they had before this one.
    stopped: Mutex<HashMap<String, usize>>,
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
                    places: Arc::new(Semaphore::new(queue.at_once() as usize)),
                    stopped: Mutex::default(),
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
    while !*context.stop.borrow() {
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
            // It ends once each job has finished its batch and what became of them is written.
            if tokio::time::timeout(LAST_BATCHES, &mut running)
                .await
                .is_err()
            {
                tracing::warn!(
                    queue = queue.name(),
                    "a batch was still under way after 7 s: it is cut"
                );
            }
        } else {
            // The batches under way outlive their worker: their jobs must not run beside them.
            tokio::select! {
                _ = context.places.acquire_many(queue.at_once()) => {}
                _ = stop.wait_for(|stop| *stop) => {}
            }
        }
        let released = release(&context, worker.name());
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
async fn release(context: &Context, worker: &str) -> Result<(), sqlx::Error> {
    let (stopped, tries): (Vec<String>, Vec<i32>) = {
        let stopped = context.stopped.lock().expect("nothing panics with it");
        stopped
            .iter()
            .map(|(id, tries)| (id.clone(), *tries as i32))
            .unzip()
    };
    sqlx::query(
        "update apalis.jobs jobs
         set status = 'Pending', lock_by = null, lock_at = null, done_at = null,
             attempts = coalesce(
                 (select tries from unnest($2::text[], $3::integer[]) as stopped (job, tries)
                  where stopped.job = jobs.id),
                 jobs.attempts)
         where lock_by = $1
           and (status in ('Queued', 'Running') or status = 'Failed' and id = any($2))",
    )
    .bind(worker)
    .bind(stopped)
    .bind(tries)
    .execute(&context.app.database)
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
    let place = Arc::new(context.places.clone().acquire_owned().await?);
    let started = Instant::now();
    let retries = context
        .kinds
        .get(kept.name.as_str())
        .map_or(&[][..], |kind| kind.retries);
    async {
        let ended = work(&context, &id, attempt, kept, &place).await;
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
                // An answer, so that the worker ends and writes those of the other jobs. apalis takes it
                // for a failure: `release` puts that right.
                let mut stopped = context.stopped.lock().expect("nothing panics with it");
                stopped.entry(id.clone()).or_insert(attempt - 1);
                Err("stopped with the server".into())
            }
            Err(failure) => {
                tracing::warn!(ms, reason = failure.reason, cause = failure.cause, "failed");
                let explained = explain(&context.app.database, &id, failure.reason).await;
                let cancelled = explained.unwrap_or_else(|error| {
                    tracing::warn!(%error, "the reason is not kept");
                    false
                });
                Err(match retries.get(attempt - 1) {
                    Some(wait) if !failure.for_good && !cancelled => {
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

async fn work(
    context: &Context,
    id: &str,
    attempt: usize,
    kept: Kept,
    place: &Arc<OwnedSemaphorePermit>,
) -> Result<End, Failure> {
    let kind = context.kinds.get(kept.name.as_str()).ok_or_else(|| {
        Failure::new(
            "This version of the server does not know this job: cancel it.",
            "unknown name",
        )
        .for_good()
    })?;
    // The death of the server is a try that apalis counts and does not limit: a job that kills it would
    // do so for ever.
    if attempt > kind.retries.len() + 1 {
        return Err(Failure::new(
            "The server stopped in the middle of this job's last try: look at its log and at its memory, then try again.",
            "no try left",
        )
        .for_good());
    }
    let mut job = (kind.read)(kept.job).map_err(|error| {
        Failure::new(
            "This version of the server cannot read this job: cancel it and ask for it again.",
            // Not the error itself: it quotes what the job was asked for.
            format!("{:?} error", error.classify()),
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
        (job, result) = run_batch(job, &context.app, place.clone()).await?;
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
    place: Arc<OwnedSemaphorePermit>,
) -> Result<(Box<dyn Batches>, Result<Batch, Failure>), Failure> {
    let (app, span, runtime) = (app.clone(), Span::current(), Handle::current());
    let batch = tokio::task::spawn_blocking(move || {
        let _place = place;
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

/// Keeps the reason, and says whether the job was cancelled meanwhile.
async fn explain(database: &PgPool, id: &str, reason: &str) -> Result<bool, sqlx::Error> {
    sqlx::query_scalar(
        "insert into job_notes (job, reason) values ($1, $2)
         on conflict (job) do update set reason = excluded.reason returning cancelled",
    )
    .bind(id)
    .bind(reason)
    .fetch_one(database)
    .await
}
