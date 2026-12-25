//! Runs the jobs of the queues, a worker of apalis for each. apalis chooses the next job and takes back
//! those of a dead server; what becomes of a job is written here alone, by `finish`.

use std::collections::HashMap;
use std::pin::pin;
use std::sync::Arc;
use std::time::{Duration, Instant};

use apalis::prelude::*;
use apalis_postgres::PostgresStorage;
use sqlx::postgres::PgPoolOptions;
use sqlx::{PgExecutor, PgPool};
use tokio::runtime::Handle;
use tokio::sync::{OwnedSemaphorePermit, Semaphore, watch};
use tokio::task::JoinSet;
use tracing::{Instrument, Span};
use uuid::Uuid;

use super::declare::{Batch, Batches, Failure, Kept, Kind, Queue};
use super::schedule::ask_regularly;
use crate::parts::App;

/// A server that died is seen as such once it missed this many: its jobs are then taken back.
const HEARTBEAT: Duration = Duration::from_secs(5);
const MISSED_HEARTBEATS: usize = 3;
/// How often a queue looks for a job.
pub(super) const LOOK: Duration = Duration::from_secs(1);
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
}

pub(crate) struct Runner {
    queues: JoinSet<()>,
    database: PgPool,
}

impl Runner {
    /// Runs the jobs, and asks for those on a schedule, until `stop` says true. A queue without a kind of job
    /// is left alone.
    pub fn start(app: &App, kinds: Vec<Kind>, stop: watch::Receiver<bool>) -> Runner {
        // Connections of their own: the jobs never keep a request waiting for one.
        let options = app.database.connect_options().as_ref().clone();
        let database = PgPoolOptions::new()
            .max_connections(16)
            .connect_lazy_with(options.application_name("melodie-server jobs"));
        let app = App {
            database: database.clone(),
            history: app.history,
            login: app.login.clone(),
        };
        let mut known = HashMap::new();
        for kind in kinds {
            let name = kind.name;
            assert!(known.insert(name, kind).is_none(), "two jobs named {name}");
        }
        let kinds = Arc::new(known);
        let mut queues = JoinSet::new();
        for kind in kinds.values() {
            if let Some(schedule) = &kind.schedule {
                let asking = ask_regularly(kind.clone(), schedule.clone(), database.clone());
                let mut stop = stop.clone();
                queues.spawn(async move {
                    tokio::select! {
                        () = asking => {}
                        _ = stop.wait_for(|stop| *stop) => {}
                    }
                });
            }
        }
        for queue in Queue::ALL {
            if kinds.values().any(|kind| kind.queue == queue) {
                let context = Arc::new(Context {
                    app: app.clone(),
                    kinds: kinds.clone(),
                    stop: stop.clone(),
                    places: Arc::new(Semaphore::new(queue.at_once() as usize)),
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
                .missed_heartbeats(MISSED_HEARTBEATS)
                // `finish` does both.
                .lock_tasks(false)
                .persist_results(false),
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
        let mut announced = Vec::new();
        if stopping {
            let _ = worker.stop();
            // It ends once each job has finished its batch and what became of them is written.
            let (ended, told) = tokio::join!(
                tokio::time::timeout(LAST_BATCHES, &mut running),
                tokio::time::timeout(LAST_BATCHES, announce(&context, worker.name())),
            );
            if ended.is_err() {
                tracing::warn!(
                    queue = queue.name(),
                    "a batch was still under way after 7 s: it is cut"
                );
            }
            match told {
                Ok(Ok(jobs)) => announced = jobs,
                Ok(Err(error)) => tracing::warn!(%error, "the stop is not announced"),
                Err(_) => tracing::warn!("the stop is not announced: the database is slow"),
            }
        } else {
            // The batches under way outlive their worker: their jobs must not run beside them.
            tokio::select! {
                _ = context.places.acquire_many(queue.at_once()) => {}
                _ = async {
                    let _ = stop.wait_for(|stop| *stop).await;
                    tokio::time::sleep(LAST_BATCHES).await;
                } => {}
            }
        }
        loop {
            let released = release(&context, worker.name(), &announced);
            match tokio::time::timeout(LAST_WORDS, released).await {
                Ok(Ok(())) => break,
                Ok(Err(error)) => tracing::warn!(%error, "the jobs under way are not given back"),
                Err(_) => {
                    tracing::warn!("the jobs under way are not given back: the database is slow");
                }
            }
            // The next start takes them back all the same, after the missed heartbeats.
            if *context.stop.borrow() {
                break;
            }
            // Without another worker meanwhile: it would take them for those of a dead server.
            tokio::time::sleep(LOOK).await;
        }
        if stopping {
            return;
        }
        tokio::time::sleep(LOOK).await;
    }
}

/// Takes off, from the jobs under way when a stop begins, the try that apalis adds to those of a dead
/// server: killed before the end of its stop, this one costs them none. Says which.
async fn announce(context: &Context, worker: &str) -> Result<Vec<String>, sqlx::Error> {
    sqlx::query_scalar(
        "update apalis.jobs set attempts = attempts - 1
         where lock_by = $1 and status in ('Queued', 'Running') returning id",
    )
    .bind(worker)
    .fetch_all(&context.app.database)
    .await
}

/// Gives back the jobs this worker leaves unfinished, with the tries they had: the next one takes them at
/// once.
async fn release(context: &Context, worker: &str, announced: &[String]) -> Result<(), sqlx::Error> {
    sqlx::query(
        "update apalis.jobs
         set status = 'Pending', lock_by = null, lock_at = null,
             attempts = attempts + (id = any($2))::integer
         where lock_by = $1 and status in ('Queued', 'Running')",
    )
    .bind(worker)
    .bind(announced)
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
        match &ended {
            Ok(End::Done) => tracing::info!(ms, "done"),
            Ok(End::Cancelled) => tracing::info!(ms, "cancelled"),
            Ok(End::Stopped) => tracing::info!(ms, "stopped with the server"),
            Err(failure) => {
                tracing::warn!(ms, reason = failure.reason, cause = failure.cause, "failed");
            }
        }
        // Until it is written, or until the worker ends: `release` then gives the job back.
        while let Err(error) = finish(&context.app.database, &id, attempt, retries, &ended).await {
            tracing::warn!(%error, "what became of the job is not written");
            tokio::time::sleep(LOOK).await;
        }
    }
    .instrument(span)
    .await;
    Ok(())
}

/// Writes what becomes of a job after a try, and leaves it, in one transaction. Cut before its end, the job
/// is still one that this server runs, and is taken back as such.
async fn finish(
    database: &PgPool,
    id: &str,
    attempt: usize,
    retries: &[Duration],
    ended: &Result<End, Failure>,
) -> Result<(), sqlx::Error> {
    let mut change = database.begin().await?;
    // Locked first: a cancellation is seen here, or sees what is written here.
    let tries: i32 =
        sqlx::query_scalar("select max_attempts from apalis.jobs where id = $1 for update")
            .bind(id)
            .fetch_one(&mut *change)
            .await?;
    let cancelled = cancelled(&mut *change, id).await?;
    // This version may have fewer waits than the one that asked for the job.
    let wait = retries.get(attempt - 1).or(retries.last());
    let wait = wait.copied().unwrap_or_default().as_secs_f64();
    let (status, attempts, wait) = match ended {
        Ok(End::Done) => ("Done", attempt, None),
        Ok(End::Stopped) if !cancelled => ("Pending", attempt - 1, None),
        Err(failure) if !failure.for_good && !cancelled && attempt < tries as usize => {
            ("Failed", attempt, Some(wait))
        }
        // What apalis calls a job not to be tried again.
        _ => ("Killed", attempt, None),
    };
    if let Err(failure) = ended {
        sqlx::query(
            "insert into job_notes (job, reason) values ($1, $2)
             on conflict (job) do update set reason = excluded.reason",
        )
        .bind(id)
        .bind(failure.reason)
        .execute(&mut *change)
        .await?;
    }
    sqlx::query(
        "update apalis.jobs
         set status = $2, attempts = least($3, max_attempts), done_at = now(), lock_by = null, lock_at = null,
             run_at = coalesce(now() + make_interval(secs => $4), run_at)
         where id = $1",
    )
    .bind(id)
    .bind(status)
    .bind(attempts as i32)
    .bind(wait)
    .execute(&mut *change)
    .await?;
    change.commit().await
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
    let database = &context.app.database;
    let tries: i32 = sqlx::query_scalar("select max_attempts from apalis.jobs where id = $1")
        .bind(id)
        .fetch_one(database)
        .await?;
    // The death of the server is a try that apalis counts and does not limit: a job that kills it would
    // do so for ever.
    if attempt > tries as usize {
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

async fn cancelled(database: impl PgExecutor<'_>, id: &str) -> Result<bool, sqlx::Error> {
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
