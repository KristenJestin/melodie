//! The background jobs, on a PostgreSQL of the tests' own. The jobs are written here: the built server has
//! none of them.

mod common;

use std::io::Write;
use std::net::SocketAddr;
use std::panic::Location;
use std::process::Command;
use std::sync::Arc;
use std::time::{Duration, Instant};

use common::postgres::Database;
use common::program::{Program, answer, get, send};
use common::{DOOR, Invented};
use melodie_server::config::{Config, Telemetry};
use melodie_server::parts::jobs::{Batch, Failure, Job, Kind, Queue, push};
use melodie_server::parts::{self, App, Part};
use melodie_server::{Server, telemetry};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sqlx::PgPool;
use tokio::runtime::Runtime;
use tokio::signal::unix::{SignalKind, signal};
use tokio::sync::oneshot;
use tokio::task::JoinHandle;
use tracing_subscriber::filter::LevelFilter;

/// What the jobs of the tests write: each batch begun, and each batch kept, once.
const TABLES: &str =
    "create table begun (batch bigint not null); create table kept (batch bigint primary key);";

async fn begin(app: &App) -> Result<i64, sqlx::Error> {
    sqlx::query_scalar("insert into begun select count(*) from kept returning batch")
        .fetch_one(&app.database)
        .await
}

/// Keeps some batches, one after the other.
#[derive(Serialize, Deserialize)]
struct Counting {
    batches: u32,
    ms: u64,
}

impl Job for Counting {
    const NAME: &'static str = "counting";
    const QUEUE: Queue = Queue::Scan;

    async fn batch(&mut self, app: &App) -> Result<Batch, Failure> {
        let batch = begin(app).await?;
        tokio::time::sleep(Duration::from_millis(self.ms)).await;
        // The same batch twice is the same row.
        sqlx::query("insert into kept values ($1) on conflict do nothing")
            .bind(batch)
            .execute(&app.database)
            .await?;
        let done = batch as u32 + 1;
        Ok(if done == self.batches {
            Batch::Done
        } else {
            Batch::More {
                done,
                total: Some(self.batches),
            }
        })
    }
}

const REASON: &str = "The invented service does not answer: check that it runs.";
const CAUSE: &str = "invented cause, with an invented-secret and /an/invented/path";

/// Always fails. Three tries.
#[derive(Serialize, Deserialize)]
struct Failing;

impl Job for Failing {
    const NAME: &'static str = "failing";
    const QUEUE: Queue = Queue::Outside;
    const RETRIES: &'static [Duration] = &[Duration::from_secs(1), Duration::from_secs(1)];

    async fn batch(&mut self, app: &App) -> Result<Batch, Failure> {
        begin(app).await?;
        Err(Failure::new(REASON, CAUSE))
    }
}

/// Fails, and is tried again only much later.
#[derive(Serialize, Deserialize)]
struct Patient;

impl Job for Patient {
    const NAME: &'static str = "patient";
    const QUEUE: Queue = Queue::Outside;

    async fn batch(&mut self, app: &App) -> Result<Batch, Failure> {
        begin(app).await?;
        Err(Failure::new(REASON, CAUSE))
    }
}

/// Several at once. It takes its time, then goes on or fails.
#[derive(Serialize, Deserialize)]
struct Outside {
    batches: u32,
    ms: u64,
    fails: bool,
    #[serde(skip)]
    done: u32,
}

impl Job for Outside {
    const NAME: &'static str = "outside";
    const QUEUE: Queue = Queue::Outside;

    async fn batch(&mut self, app: &App) -> Result<Batch, Failure> {
        begin(app).await?;
        tokio::time::sleep(Duration::from_millis(self.ms)).await;
        if self.fails {
            return Err(Failure::new(REASON, CAUSE));
        }
        self.done += 1;
        Ok(if self.done == self.batches {
            Batch::Done
        } else {
            Batch::More {
                done: self.done,
                total: Some(self.batches),
            }
        })
    }
}

/// `Counting` as an older version would have written it.
#[derive(Serialize, Deserialize)]
struct OldCounting {
    batches: String,
}

impl Job for OldCounting {
    const NAME: &'static str = Counting::NAME;
    const QUEUE: Queue = Counting::QUEUE;

    async fn batch(&mut self, _: &App) -> Result<Batch, Failure> {
        unreachable!("it is only asked for")
    }
}

/// Computes without ever awaiting, a second per batch, without end.
#[derive(Serialize, Deserialize)]
struct Heavy;

impl Job for Heavy {
    const NAME: &'static str = "heavy";
    const QUEUE: Queue = Queue::Heavy;

    async fn batch(&mut self, app: &App) -> Result<Batch, Failure> {
        begin(app).await?;
        let started = Instant::now();
        while started.elapsed() < Duration::from_secs(1) {
            std::hint::spin_loop();
        }
        Ok(Batch::More {
            done: 0,
            total: None,
        })
    }
}

/// The parts of the server with these jobs in place of its own, which would come among them at each start.
fn parts_with(jobs: Vec<Kind>) -> Vec<Part> {
    let mut parts = parts::all();
    for part in &mut parts {
        part.jobs.clear();
    }
    parts.push(Part {
        jobs,
        ..Part::default()
    });
    parts
}

fn parts() -> Vec<Part> {
    parts_with(vec![
        Kind::of::<Counting>(),
        Kind::of::<Failing>(),
        Kind::of::<Patient>(),
        Kind::of::<Outside>(),
        Kind::of::<Heavy>(),
    ])
}

/// Not a test: the server with the jobs of this file, as a process that a test can kill. It does what
/// `main.rs` does.
#[test]
#[ignore = "started by other tests"]
fn process_with_jobs() {
    let config = Config::read(|name| std::env::var_os(name))
        .unwrap_or_else(|wrong| panic!("wrong variables: {wrong:?}"));
    let telemetry = telemetry::Telemetry::start(&config.telemetry);
    let runtime = Runtime::new().unwrap();
    runtime.block_on(async {
        let mut terminate = signal(SignalKind::terminate()).unwrap();
        let server = Server::start(config, parts(), Arc::new(Invented))
            .await
            .unwrap_or_else(|error| panic!("{error}"));
        server
            .serve(async move {
                terminate.recv().await;
            })
            .await;
    });
    telemetry.stop();
    runtime.shutdown_background();
}

fn process(database: &Database) -> Program {
    let mut program = Command::new(std::env::current_exe().unwrap());
    program.args(["--ignored", "--exact", "process_with_jobs", "--nocapture"]);
    Program::start_as(program, database, &[])
}

/// The same in this program.
struct Running {
    address: SocketAddr,
    stop: oneshot::Sender<()>,
    serving: JoinHandle<()>,
}

impl Running {
    async fn start(database: &Database) -> Running {
        Running::start_with(database, parts()).await
    }

    async fn start_with(database: &Database, parts: Vec<Part>) -> Running {
        let config = Config {
            listen: SocketAddr::from(([127, 0, 0, 1], 0)),
            database: database.options(),
            telemetry: Telemetry {
                level: LevelFilter::OFF,
                collector: None,
            },
            login: None,
            music: None,
        };
        let server = Server::start(config, parts, Arc::new(Invented))
            .await
            .unwrap_or_else(|error| panic!("{error}"));
        let address = server.address();
        let (stop, stopped) = oneshot::channel();
        let serving = tokio::spawn(server.serve(async {
            let _ = stopped.await;
        }));
        Running {
            address,
            stop,
            serving,
        }
    }

    async fn stop(self) {
        self.stop.send(()).unwrap();
        self.serving.await.unwrap();
    }
}

/// An empty database with the tables of the jobs, and a pool for the test itself.
async fn database() -> (Database, PgPool) {
    let database = Database::empty().await;
    let pool = PgPool::connect_with(database.options()).await.unwrap();
    sqlx::raw_sql(TABLES).execute(&pool).await.unwrap();
    (database, pool)
}

async fn ask_for<J: Job + Sync>(pool: &PgPool, job: J) -> String {
    let mut connection = pool.acquire().await.unwrap();
    push(&mut connection, &job).await.unwrap().to_string()
}

async fn count(pool: &PgPool, question: &'static str) -> i64 {
    sqlx::query_scalar(question).fetch_one(pool).await.unwrap()
}

async fn begun(pool: &PgPool) -> Vec<i64> {
    sqlx::query_scalar("select batch from begun order by batch")
        .fetch_all(pool)
        .await
        .unwrap()
}

/// Waits until the database says yes.
#[track_caller]
fn wait<'a>(pool: &'a PgPool, question: &'static str) -> impl Future<Output = ()> + 'a {
    let caller = Location::caller();
    async move {
        let started = Instant::now();
        while !sqlx::query_scalar::<_, bool>(question)
            .fetch_one(pool)
            .await
            .unwrap()
        {
            assert!(
                started.elapsed() < Duration::from_secs(40),
                "{caller}: never true: {question}"
            );
            tokio::time::sleep(Duration::from_millis(50)).await;
        }
    }
}

/// A request by an account of this role.
async fn request(address: SocketAddr, role: Option<&'static str>, request: String) -> String {
    tokio::task::spawn_blocking(move || {
        let role = role.map(|role| format!("{DOOR}: {role}\r\n"));
        answer(send(address, &request, &role.unwrap_or_default()))
    })
    .await
    .unwrap()
}

#[track_caller]
fn is(answer: &str, status: u16) {
    assert!(
        answer.starts_with(&format!("HTTP/1.1 {status} ")),
        "expected {status}, got {answer}"
    );
}

async fn listed(address: SocketAddr) -> Vec<Value> {
    let answer = request(address, Some("admin"), "GET /v1/admin/jobs".to_owned()).await;
    is(&answer, 200);
    serde_json::from_str(answer.split("\r\n\r\n").nth(1).unwrap()).unwrap()
}

/// Straight to the output: what `println!` says is kept from it when a test passes.
fn say(what: &str) {
    std::io::stderr()
        .write_all(format!("{what}\n").as_bytes())
        .unwrap();
}

/// "How to verify", 1. The process is killed, it has no say in it.
#[tokio::test(flavor = "multi_thread")]
async fn a_job_killed_in_the_middle_finishes_after_the_restart() {
    let (database, pool) = database().await;
    let mut first = process(&database);
    first.address();
    let job = Counting {
        batches: 5,
        ms: 1000,
    };
    ask_for(&pool, job).await;
    // In the middle of the third batch.
    wait(&pool, "select count(*) >= 3 from begun").await;
    drop(first);
    let killed = Instant::now();
    assert_eq!(count(&pool, "select count(*) from kept").await, 2);

    let mut second = process(&database);
    let address = second.address();
    let jobs = listed(address).await;
    assert_eq!(jobs.len(), 1, "{jobs:?}");
    assert_eq!(jobs[0]["done"], 2);
    assert_eq!(jobs[0]["total"], 5);
    wait(&pool, "select count(*) >= 4 from begun").await;
    say(&format!("taken back {:?} after the kill", killed.elapsed()));
    wait(&pool, "select status = 'Done' from apalis.jobs").await;

    // The finished batches are not done again. The one that was cut is, and is kept once.
    assert_eq!(begun(&pool).await, [0, 1, 2, 2, 3, 4]);
    assert_eq!(count(&pool, "select count(*) from kept").await, 5);
    assert!(listed(address).await.is_empty());
}

/// "How to verify", 2.
#[tokio::test(flavor = "multi_thread")]
async fn a_job_that_always_fails_is_given_up_after_its_retries() {
    let (database, pool) = database().await;
    let server = Running::start(&database).await;
    let id = ask_for(&pool, Failing).await;
    wait(&pool, "select count(*) >= 3 from begun").await;
    // The time of two more tries.
    tokio::time::sleep(Duration::from_secs(4)).await;

    let tries = count(&pool, "select count(*) from begun").await;
    assert_eq!(tries, 3, "the first try and its two retries");
    let jobs = listed(server.address).await;
    assert_eq!(jobs.len(), 1, "{jobs:?}");
    // The reason is the sentence alone: the cause may hold anything.
    let expected = serde_json::json!({
        "id": id, "name": "failing", "queue": "outside", "state": "given_up", "done": 0, "total": null,
        "attempts": 3, "reason": REASON, "next_try": null,
    });
    assert_eq!(jobs[0], expected);
    server.stop().await;
}

/// "How to verify", 3. One thread answers the requests here: a job that computes on it would stop them
/// all. The bound is far from both sides, so that a slow machine does not matter: a request takes a few
/// milliseconds, and would wait for most of a batch of 1 s.
#[tokio::test(flavor = "multi_thread", worker_threads = 1)]
async fn a_heavy_job_does_not_slow_the_requests() {
    let (database, pool) = database().await;
    let server = Running::start(&database).await;
    let address = server.address;
    let without = measure(address).await;
    ask_for(&pool, Heavy).await;
    wait(&pool, "select count(*) >= 1 from begun").await;
    let before = count(&pool, "select count(*) from begun").await;
    let with = measure(address).await;
    let after = count(&pool, "select count(*) from begun").await;
    say(&format!(
        "GET /readyz, median and slowest of {REQUESTS}: without a heavy job {without:?}, with it {with:?}"
    ));
    assert!(after > before, "the job did not run during the measure");
    assert!(
        with.0 < without.0 + Duration::from_millis(250),
        "without a heavy job {without:?}, with it {with:?}"
    );
    server.stop().await;
}

const REQUESTS: usize = 40;

/// The median and the slowest.
async fn measure(address: SocketAddr) -> (Duration, Duration) {
    tokio::task::spawn_blocking(move || {
        let mut took: Vec<Duration> = (0..REQUESTS)
            .map(|_| {
                std::thread::sleep(Duration::from_millis(50));
                let started = Instant::now();
                is(&get(address, "/readyz"), 200);
                started.elapsed()
            })
            .collect();
        took.sort();
        (took[REQUESTS / 2], took[REQUESTS - 1])
    })
    .await
    .unwrap()
}

/// "How to verify", 4.
#[tokio::test(flavor = "multi_thread")]
async fn a_job_and_the_change_it_is_born_from_exist_together_or_not_at_all() {
    let (database, pool) = database().await;
    sqlx::raw_sql("create table change (made integer)")
        .execute(&pool)
        .await
        .unwrap();
    let server = Running::start(&database).await;
    let both = "select (select count(*) from change) * 10 + (select count(*) from apalis.jobs)";
    for (commit, expected) in [(false, 0), (true, 11)] {
        let mut transaction = pool.begin().await.unwrap();
        sqlx::query("insert into change values (1)")
            .execute(&mut *transaction)
            .await
            .unwrap();
        push(&mut transaction, &Counting { batches: 1, ms: 0 })
            .await
            .unwrap();
        if commit {
            transaction.commit().await.unwrap();
        } else {
            transaction.rollback().await.unwrap();
        }
        let exist = count(&pool, both).await;
        assert_eq!(exist, expected, "changes * 10 + jobs, committed: {commit}");
    }
    wait(&pool, "select status = 'Done' from apalis.jobs").await;
    server.stop().await;
}

/// "How to verify", 5.
#[tokio::test(flavor = "multi_thread")]
async fn a_listener_cannot_list_retry_nor_cancel() {
    let (database, pool) = database().await;
    let server = Running::start(&database).await;
    let id = ask_for(&pool, Patient).await;
    wait(
        &pool,
        "select coalesce(bool_and(status = 'Failed'), false) from apalis.jobs",
    )
    .await;
    let state = "select status || attempts || run_at from apalis.jobs";
    let before: String = sqlx::query_scalar(state).fetch_one(&pool).await.unwrap();
    for asked in [
        "GET /v1/admin/jobs".to_owned(),
        format!("POST /v1/admin/jobs/{id}/retry"),
        format!("POST /v1/admin/jobs/{id}/cancel"),
    ] {
        let answer = request(server.address, Some("listener"), asked.clone()).await;
        is(&answer, 403);
        assert!(answer.contains("not_allowed"), "{asked}: {answer}");
        is(&request(server.address, None, asked).await, 401);
    }
    let after: String = sqlx::query_scalar(state).fetch_one(&pool).await.unwrap();
    assert_eq!(before, after, "the job was touched");
    server.stop().await;
}

#[tokio::test(flavor = "multi_thread")]
async fn an_admin_retries_and_cancels() {
    let (database, pool) = database().await;
    let server = Running::start(&database).await;
    let address = server.address;
    let post = async |id: &str, what: &str| {
        let asked = format!("POST /v1/admin/jobs/{id}/{what}");
        request(address, Some("admin"), asked).await
    };

    // One that waits for its next try, in a minute.
    let id = ask_for(&pool, Patient).await;
    wait(&pool, "select status = 'Failed' from apalis.jobs").await;
    let jobs = listed(address).await;
    assert_eq!(jobs[0]["state"], "waiting", "{jobs:?}");
    assert_eq!(jobs[0]["reason"], REASON);
    assert!(jobs[0]["next_try"].is_i64(), "{jobs:?}");
    is(&post(&id, "retry").await, 204);
    wait(&pool, "select count(*) = 2 from begun").await;
    wait(&pool, "select status = 'Failed' from apalis.jobs").await;
    is(&post(&id, "cancel").await, 204);
    assert!(listed(address).await.is_empty());
    is(&post(&id, "retry").await, 404);

    // One that runs: it stops after its current batch.
    sqlx::query("truncate begun").execute(&pool).await.unwrap();
    let job = Counting {
        batches: 60,
        ms: 500,
    };
    let id = ask_for(&pool, job).await;
    wait(&pool, "select count(*) = 1 from begun").await;
    assert_eq!(listed(address).await[0]["state"], "running");
    is(&post(&id, "retry").await, 404);
    is(&post(&id, "cancel").await, 204);
    wait(&pool, "select bool_and(status = 'Killed') from apalis.jobs").await;
    let kept = count(&pool, "select count(*) from kept").await;
    assert_eq!(count(&pool, "select count(*) from begun").await, kept);
    assert!(listed(address).await.is_empty());

    let unknown = "00000000-0000-7000-8000-000000000000";
    is(&post(unknown, "cancel").await, 404);
    is(&post("invented", "cancel").await, 400);
    server.stop().await;
}

/// The real signal. The current batch ends, the others wait for the next start, which does not wait for
/// the missed heartbeats.
#[tokio::test(flavor = "multi_thread")]
async fn a_stop_finishes_the_current_batch_and_the_next_start_goes_on_at_once() {
    let (database, pool) = database().await;
    let mut first = process(&database);
    first.address();
    let job = Counting {
        batches: 4,
        ms: 1500,
    };
    ask_for(&pool, job).await;
    wait(&pool, "select count(*) >= 2 from begun").await;
    first.terminate();
    let (status, said) = first.end();
    assert!(status.success(), "{said}");
    assert_eq!(count(&pool, "select count(*) from kept").await, 2, "{said}");
    let left: (String, i32) = sqlx::query_as("select status, attempts from apalis.jobs")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(left, ("Pending".to_owned(), 0), "a stop is not a failure");

    let mut second = process(&database);
    second.address();
    let started = Instant::now();
    wait(&pool, "select count(*) >= 3 from begun").await;
    let took = started.elapsed();
    assert!(took < Duration::from_secs(8), "{took:?}");
    wait(&pool, "select status = 'Done' from apalis.jobs").await;
    assert_eq!(begun(&pool).await, [0, 1, 2, 3], "no batch ran twice");
}

/// A batch longer than what a stop leaves is cut, like a kill, and the server is gone within 10 s.
#[tokio::test(flavor = "multi_thread")]
async fn a_batch_that_does_not_end_does_not_hold_the_stop_past_10_s() {
    let (database, pool) = database().await;
    let mut server = process(&database);
    server.address();
    let job = Counting {
        batches: 2,
        ms: 60_000,
    };
    ask_for(&pool, job).await;
    wait(&pool, "select count(*) = 1 from begun").await;
    let asked = Instant::now();
    server.terminate();
    let (status, said) = server.end();
    let took = asked.elapsed();
    assert!(status.success(), "{said}");
    assert!(took > Duration::from_secs(5), "no time to finish: {took:?}");
    assert!(took < Duration::from_secs(10), "{took:?}");
    assert_eq!(count(&pool, "select count(*) from kept").await, 0);
    wait(&pool, "select status = 'Pending' from apalis.jobs").await;
}

/// A job that kills the server each time would kill it for ever. The death of a server is a try: past the
/// last one, the job is not started.
#[tokio::test(flavor = "multi_thread")]
async fn a_job_whose_server_dies_each_time_is_given_up_after_its_last_try() {
    let (database, pool) = database().await;
    Running::start(&database).await.stop().await;
    ask_for(&pool, Failing).await;
    // As apalis leaves it once three servers died in the middle of it: it has three tries.
    sqlx::query("update apalis.jobs set attempts = 3")
        .execute(&pool)
        .await
        .unwrap();

    let server = Running::start(&database).await;
    wait(
        &pool,
        "select status in ('Killed', 'Failed') from apalis.jobs",
    )
    .await;
    let started = count(&pool, "select count(*) from begun").await;
    assert_eq!(started, 0, "it was started again");
    let jobs = listed(server.address).await;
    assert_eq!(jobs[0]["state"], "given_up", "{jobs:?}");
    let reason = jobs[0]["reason"].as_str().unwrap();
    assert!(reason.contains("server stopped"), "{reason}");
    server.stop().await;
}

/// The worker ends when the database refuses it, the batch it started does not: nothing else starts in
/// its place before its end.
#[tokio::test(flavor = "multi_thread")]
async fn a_job_never_runs_beside_itself_when_the_database_fails() {
    let (database, pool) = database().await;
    let mut server = process(&database);
    server.address();
    let job = Counting {
        batches: 2,
        ms: 12_000,
    };
    ask_for(&pool, job).await;
    wait(&pool, "select count(*) = 1 from begun").await;
    // Longer than between two heartbeats: one of them fails.
    sqlx::query("alter table apalis.workers rename to away")
        .execute(&pool)
        .await
        .unwrap();
    server.says("it starts again queue=\"scan\"");
    sqlx::query("alter table apalis.away rename to workers")
        .execute(&pool)
        .await
        .unwrap();
    wait(&pool, "select count(*) = 1 from kept").await;
    let started = begun(&pool).await;
    assert!(
        started.iter().filter(|batch| **batch == 0).count() == 1,
        "the first batch ran beside itself: {started:?}"
    );
    // And the job goes on.
    wait(&pool, "select count(*) = 2 from begun").await;
}

/// Its batch may fail after the cancellation: it is not tried again, nor listed as such.
#[tokio::test(flavor = "multi_thread")]
async fn a_job_cancelled_during_a_batch_that_fails_leaves_the_list() {
    let (database, pool) = database().await;
    let server = Running::start(&database).await;
    let job = Outside {
        batches: 1,
        ms: 1500,
        fails: true,
        done: 0,
    };
    let id = ask_for(&pool, job).await;
    wait(&pool, "select count(*) = 1 from begun").await;
    let asked = format!("POST /v1/admin/jobs/{id}/cancel");
    is(&request(server.address, Some("admin"), asked).await, 204);
    wait(
        &pool,
        "select status in ('Killed', 'Failed') from apalis.jobs",
    )
    .await;
    let jobs = listed(server.address).await;
    assert!(jobs.is_empty(), "{jobs:?}");
    server.stop().await;
}

/// Two jobs of one queue: one ends its work during the stop, the other has more to do.
#[tokio::test(flavor = "multi_thread")]
async fn a_job_done_during_a_stop_is_not_done_again() {
    let (database, pool) = database().await;
    let server = Running::start(&database).await;
    for batches in [1, 60] {
        let job = Outside {
            batches,
            ms: 3000,
            fails: false,
            done: 0,
        };
        ask_for(&pool, job).await;
    }
    wait(&pool, "select count(*) = 2 from begun").await;
    server.stop().await;
    let left: Vec<(String, i32)> =
        sqlx::query_as("select status, attempts from apalis.jobs order by status")
            .fetch_all(&pool)
            .await
            .unwrap();
    let expected = [("Done".to_owned(), 1), ("Pending".to_owned(), 0)];
    assert_eq!(left, expected);
}

/// The same when the batch of the other is cut: what is finished does not wait for it.
#[tokio::test(flavor = "multi_thread")]
async fn a_job_done_during_a_stop_that_cuts_another_is_not_done_again() {
    let (database, pool) = database().await;
    let server = Running::start(&database).await;
    for (batches, ms) in [(1, 1000), (2, 9000)] {
        let job = Outside {
            batches,
            ms,
            fails: false,
            done: 0,
        };
        ask_for(&pool, job).await;
    }
    wait(&pool, "select count(*) = 2 from begun").await;
    server.stop().await;
    let left: Vec<(String, i32)> =
        sqlx::query_as("select status, attempts from apalis.jobs order by status")
            .fetch_all(&pool)
            .await
            .unwrap();
    let expected = [("Done".to_owned(), 1), ("Pending".to_owned(), 0)];
    assert_eq!(left, expected);
}

/// Not even for a moment: a server that dies at that moment would leave it so.
#[tokio::test(flavor = "multi_thread")]
async fn a_stop_never_writes_a_job_as_failed() {
    let (database, pool) = database().await;
    let server = Running::start(&database).await;
    sqlx::raw_sql(
        "create table failed (job text);
         create function note_failed() returns trigger language plpgsql as
             $$ begin insert into failed values (new.id); return new; end $$;
         create trigger note_failed after update on apalis.jobs
             for each row when (new.status = 'Failed') execute function note_failed();",
    )
    .execute(&pool)
    .await
    .unwrap();
    let job = Counting {
        batches: 60,
        ms: 1000,
    };
    ask_for(&pool, job).await;
    wait(&pool, "select count(*) = 1 from begun").await;
    server.stop().await;
    let failed = count(&pool, "select count(*) from failed").await;
    assert_eq!(failed, 0, "the stop passed for a failure");
    wait(&pool, "select status = 'Pending' from apalis.jobs").await;
}

/// Whoever stops the server may lose patience and kill it.
#[tokio::test(flavor = "multi_thread")]
async fn a_server_killed_during_its_stop_does_not_cost_a_try() {
    let (database, pool) = database().await;
    let mut first = process(&database);
    first.address();
    let job = Counting {
        batches: 2,
        ms: 60_000,
    };
    ask_for(&pool, job).await;
    wait(&pool, "select count(*) = 1 from begun").await;
    first.terminate();
    tokio::time::sleep(Duration::from_secs(2)).await;
    drop(first);

    let mut second = process(&database);
    second.address();
    wait(&pool, "select count(*) = 2 from begun").await;
    let attempts = count(&pool, "select attempts::bigint from apalis.jobs").await;
    assert_eq!(attempts, 0, "the stop cost a try");
}

/// A version with fewer retries does not take back those a job was promised.
#[tokio::test(flavor = "multi_thread")]
async fn a_job_keeps_the_tries_it_was_asked_with() {
    let (database, pool) = database().await;
    Running::start(&database).await.stop().await;
    ask_for(&pool, Failing).await;
    // As a version that gave it six tries would leave it after three.
    sqlx::query("update apalis.jobs set attempts = 3, max_attempts = 6")
        .execute(&pool)
        .await
        .unwrap();

    let server = Running::start(&database).await;
    wait(&pool, "select status = 'Killed' from apalis.jobs").await;
    let tries = count(&pool, "select count(*) from begun").await;
    assert_eq!(tries, 3, "the three tries left");
    let jobs = listed(server.address).await;
    assert_eq!(jobs[0]["state"], "given_up", "{jobs:?}");
    assert_eq!(jobs[0]["attempts"], 6, "{jobs:?}");
    assert_eq!(jobs[0]["reason"], REASON, "{jobs:?}");
    server.stop().await;
}

/// The database goes away during the last try, and is still away when the job is given back.
#[tokio::test(flavor = "multi_thread")]
async fn a_database_that_fails_does_not_cost_the_last_try() {
    let (database, pool) = database().await;
    Running::start(&database).await.stop().await;
    let job = Counting {
        batches: 2,
        ms: 6000,
    };
    ask_for(&pool, job).await;
    sqlx::query("update apalis.jobs set attempts = max_attempts - 1")
        .execute(&pool)
        .await
        .unwrap();
    let mut server = process(&database);
    server.address();
    wait(&pool, "select count(*) = 1 from begun").await;
    sqlx::raw_sql(
        "begin; alter table apalis.workers rename to away; alter table apalis.jobs rename to gone; commit",
    )
    .execute(&pool)
    .await
    .unwrap();
    server.says("it starts again queue=\"scan\"");
    // The batch ends, the job is given back in vain.
    wait(&pool, "select count(*) = 1 from kept").await;
    tokio::time::sleep(Duration::from_secs(2)).await;
    sqlx::raw_sql(
        "begin; alter table apalis.away rename to workers; alter table apalis.gone rename to jobs; commit",
    )
    .execute(&pool)
    .await
    .unwrap();
    wait(
        &pool,
        "select status in ('Done', 'Killed') from apalis.jobs",
    )
    .await;
    let status: String = sqlx::query_scalar("select status from apalis.jobs")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(status, "Done", "given up though the server never stopped");
}

/// The batch that outlived its worker has the same time to finish as the others.
#[tokio::test(flavor = "multi_thread")]
async fn a_stop_after_a_failure_of_the_database_still_finishes_the_batch() {
    let (database, pool) = database().await;
    let mut server = process(&database);
    server.address();
    let job = Counting {
        batches: 2,
        ms: 9000,
    };
    ask_for(&pool, job).await;
    wait(&pool, "select count(*) = 1 from begun").await;
    // The next heartbeat fails, at most 5 s from now.
    sqlx::query("alter table apalis.workers rename to away")
        .execute(&pool)
        .await
        .unwrap();
    server.says("it starts again queue=\"scan\"");
    server.terminate();
    let (status, said) = server.end();
    assert!(status.success(), "{said}");
    let kept = count(&pool, "select count(*) from kept").await;
    assert_eq!(kept, 1, "the batch was cut:\n{said}");
}

/// What a job was asked for may be a title or an address.
#[tokio::test(flavor = "multi_thread")]
async fn a_job_that_cannot_be_read_is_given_up_and_its_content_is_not_logged() {
    let (database, pool) = database().await;
    let mut server = process(&database);
    server.address();
    let job = OldCounting {
        batches: "an-invented-title".to_owned(),
    };
    ask_for(&pool, job).await;
    wait(&pool, "select status = 'Killed' from apalis.jobs").await;
    server.terminate();
    let (_, said) = server.end();
    assert!(said.contains("cannot read this job"), "{said}");
    assert!(!said.contains("an-invented-title"), "{said}");
}

const SECOND: Duration = Duration::from_secs(1);
const HOUR: Duration = Duration::from_secs(60 * 60);

/// Done as soon as it is started.
const QUICK: Outside = Outside {
    batches: 1,
    ms: 0,
    fails: false,
    done: 0,
};

/// Never done during a test.
const LONG: Counting = Counting {
    batches: 1000,
    ms: 200,
};

/// The name of every job of the queue, whatever became of it.
async fn names(pool: &PgPool) -> Vec<String> {
    sqlx::query_scalar(
        "select convert_from(job, 'UTF8')::jsonb ->> 'name' as name from apalis.jobs order by name",
    )
    .fetch_all(pool)
    .await
    .unwrap()
}

/// "How to verify" of the schedule, 1. The jobs of the server itself, and a queue that no worker looks at.
#[tokio::test(flavor = "multi_thread")]
async fn jobs_finished_more_than_7_days_ago_are_deleted_with_their_notes() {
    let (database, pool) = database().await;
    Running::start(&database).await.stop().await;
    // The end of a job is also that of its last try: one that waits or runs has it too.
    let cases = [
        ("Done", false, 8, false),
        ("Killed", true, 8, false),
        ("Done", false, 6, true),
        ("Killed", true, 6, true),
        ("Killed", false, 8, true),
        ("Pending", false, 8, true),
        ("Failed", false, 8, true),
        ("Running", false, 8, true),
    ];
    let mut expected = Vec::new();
    for (status, cancelled, days, stays) in cases {
        let id = format!("{status}, cancelled: {cancelled}, {days} days");
        sqlx::query(
            "with job as (
                 insert into apalis.jobs (id, job_type, job, status, done_at)
                 values ($1, 'invented', convert_to('{\"name\": \"invented\", \"job\": null}', 'UTF8'), $2,
                         now() - make_interval(days => $3))
                 returning id
             )
             insert into job_notes (job, reason, cancelled) select id, 'invented', $4 from job",
        )
        .bind(&id)
        .bind(status)
        .bind(days)
        .bind(cancelled)
        .execute(&pool)
        .await
        .unwrap();
        if stays {
            expected.push(id);
        }
    }
    // More than one batch.
    sqlx::raw_sql(
        "insert into apalis.jobs (id, job_type, job, status, done_at)
             select 'old ' || n, 'invented', '{}', 'Done', now() - interval '8 days' from generate_series(1, 1200) n;
         insert into job_notes (job, reason) select 'old ' || n, 'invented' from generate_series(1, 1200) n;",
    )
    .execute(&pool)
    .await
    .unwrap();

    let server = Running::start_with(&database, parts::all()).await;
    wait(
        &pool,
        "select count(*) <= 6 from apalis.jobs where job_type = 'invented'",
    )
    .await;
    wait(
        &pool,
        "select exists (select from apalis.jobs where job_type = 'upkeep' and status = 'Done')",
    )
    .await;
    expected.sort();
    for left in [
        "select id from apalis.jobs where job_type = 'invented'",
        "select job from job_notes where reason = 'invented'",
    ] {
        let mut left: Vec<String> = sqlx::query_scalar(left).fetch_all(&pool).await.unwrap();
        left.sort();
        assert_eq!(left, expected);
    }
    server.stop().await;
}

/// "How to verify" of the schedule, 2.
#[tokio::test(flavor = "multi_thread")]
async fn a_kind_with_an_interval_is_asked_for_at_the_start_and_after_it() {
    let (database, pool) = database().await;
    let kinds = vec![Kind::every(4 * SECOND, &QUICK), Kind::of::<Failing>()];
    let server = Running::start_with(&database, parts_with(kinds)).await;
    wait(&pool, "select count(*) = 1 from apalis.jobs").await;
    let first = Instant::now();
    wait(&pool, "select count(*) = 2 from apalis.jobs").await;
    let after = first.elapsed();
    assert!(after > 3 * SECOND, "asked for again after {after:?}");
    assert_eq!(names(&pool).await, ["outside", "outside"]);
    server.stop().await;
}

/// "How to verify" of the schedule, 3. One runs, the other waits for its next try; after the stop, both wait.
#[tokio::test(flavor = "multi_thread")]
async fn no_second_job_is_asked_for_while_one_waits_or_runs() {
    let (database, pool) = database().await;
    let parts = || {
        parts_with(vec![
            Kind::every(SECOND, &LONG),
            Kind::every(SECOND, &Patient),
        ])
    };
    let expected = ["counting", "patient"];
    let server = Running::start_with(&database, parts()).await;
    wait(&pool, "select count(*) >= 2 from apalis.jobs").await;
    // Three intervals.
    tokio::time::sleep(3 * SECOND + SECOND / 2).await;
    assert_eq!(names(&pool).await, expected, "at the interval");
    server.stop().await;

    sqlx::query("truncate begun").execute(&pool).await.unwrap();
    let server = Running::start_with(&database, parts()).await;
    wait(&pool, "select count(*) >= 1 from begun").await;
    tokio::time::sleep(2 * SECOND).await;
    assert_eq!(names(&pool).await, expected, "after a stop and a start");
    server.stop().await;
}

/// "How to verify" of the schedule, 4.
#[tokio::test(flavor = "multi_thread")]
async fn a_stop_longer_than_the_interval_leaves_one_job_to_ask_for() {
    let (database, pool) = database().await;
    let parts = || parts_with(vec![Kind::every(HOUR, &QUICK)]);
    let done = "select count(*) >= 1 and bool_and(status = 'Done') from apalis.jobs";
    let server = Running::start_with(&database, parts()).await;
    wait(&pool, done).await;
    server.stop().await;
    // As five hours of stop would leave it.
    sqlx::query(
        "update apalis.jobs set run_at = run_at - interval '5 hours', done_at = done_at - interval '5 hours'",
    )
    .execute(&pool)
    .await
    .unwrap();

    let server = Running::start_with(&database, parts()).await;
    wait(&pool, "select count(*) >= 2 from apalis.jobs").await;
    wait(&pool, done).await;
    tokio::time::sleep(3 * SECOND).await;
    assert_eq!(names(&pool).await, ["outside", "outside"]);
    server.stop().await;
}

/// Two servers on one database, each asking before the other's job can be seen.
#[tokio::test(flavor = "multi_thread")]
async fn two_servers_that_ask_at_the_same_instant_add_one_job() {
    let (database, pool) = database().await;
    Running::start(&database).await.stop().await;
    sqlx::raw_sql(
        "create function slowly() returns trigger language plpgsql as
             $$ begin perform pg_sleep(2); return new; end $$;
         create trigger slowly before insert on apalis.jobs for each row execute function slowly();",
    )
    .execute(&pool)
    .await
    .unwrap();
    let parts = || parts_with(vec![Kind::every(HOUR, &LONG)]);
    let (one, other) = tokio::join!(
        Running::start_with(&database, parts()),
        Running::start_with(&database, parts()),
    );
    wait(&pool, "select count(*) >= 1 from apalis.jobs").await;
    tokio::time::sleep(4 * SECOND).await;
    assert_eq!(names(&pool).await, ["counting"]);
    one.stop().await;
    other.stop().await;
}

/// The queue has its own migrations: a newer one is also a newer server.
#[tokio::test]
async fn a_server_older_than_its_queue_refuses_to_start() {
    let database = Database::empty().await;
    let mut first = Program::start(&database, &[]);
    first.address();
    drop(first);
    sqlx::query(
        "insert into apalis._sqlx_migrations (version, description, success, checksum, execution_time)
         values (20990101000000, 'invented', true, '', 0)",
    )
    .execute(&mut database.connect().await)
    .await
    .unwrap();
    let (status, said) = Program::start(&database, &[]).end();
    assert!(!status.success(), "it started:\n{said}");
    assert!(said.contains("older than its database"), "{said}");
    assert!(said.contains("20990101000000"), "{said}");
}
