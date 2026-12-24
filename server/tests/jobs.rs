//! The background jobs, on a PostgreSQL of the tests' own.

mod common;

use std::io::Write;
use std::process::{Child, Command};
use std::time::{Duration, Instant};

use apalis::prelude::*;
use apalis_postgres::PostgresStorage;
use common::postgres::Database;
use melodie_server::config::Config;
use sqlx::PgPool;

/// The queue and nothing around it: five batches of a second, each kept once done.
async fn five_batches(_: u32, pool: Data<PgPool>) -> Result<(), BoxDynError> {
    let done: i64 = sqlx::query_scalar("select count(*) from kept")
        .fetch_one(&*pool)
        .await?;
    for batch in done..5 {
        sqlx::query("insert into begun (batch) values ($1)")
            .bind(batch)
            .execute(&*pool)
            .await?;
        tokio::time::sleep(Duration::from_secs(1)).await;
        sqlx::query("insert into kept (batch) values ($1)")
            .bind(batch)
            .execute(&*pool)
            .await?;
    }
    Ok(())
}

/// Not a test: the process that `a_killed_job_is_taken_back` starts and kills.
#[tokio::test]
#[ignore = "started by another test"]
async fn process_with_a_worker() {
    let config =
        Config::read(|name| std::env::var_os(name)).unwrap_or_else(|wrong| panic!("{wrong:?}"));
    let pool = PgPool::connect_with(config.database).await.unwrap();
    let queue = apalis_postgres::Config::default()
        .queue("trial")
        .batch_size(1)
        .heartbeat_interval(Duration::from_secs(5))
        .missed_heartbeats(3);
    let name = format!("trial-{}", uuid::Uuid::now_v7());
    WorkerBuilder::new(name.as_str())
        .backend(
            PostgresStorage::new(&pool)
                .with_config(queue)
                .poll_with_interval(Duration::from_secs(1)),
        )
        .data(pool.clone())
        .concurrency(1)
        .build(five_batches)
        .run()
        .await
        .unwrap();
}

struct Killed(Child);

impl Drop for Killed {
    fn drop(&mut self) {
        // SIGKILL: the process has no say in it.
        let _ = self.0.kill();
        let _ = self.0.wait();
    }
}

fn process(database: &Database) -> Killed {
    let child = Command::new(std::env::current_exe().unwrap())
        .args([
            "--ignored",
            "--exact",
            "process_with_a_worker",
            "--nocapture",
        ])
        .env_clear()
        .env("MELODIE_DATABASE_URL", database.address())
        .env("MELODIE_DATABASE_PASSWORD_FILE", database.password_file())
        .spawn()
        .unwrap();
    Killed(child)
}

#[tokio::test]
async fn a_killed_job_is_taken_back() {
    let database = Database::empty().await;
    let pool = PgPool::connect_with(database.options()).await.unwrap();
    PostgresStorage::setup(&pool).await.unwrap();
    sqlx::raw_sql(
        "create table begun (batch bigint); create table kept (batch bigint primary key);",
    )
    .execute(&pool)
    .await
    .unwrap();
    let mut queue = PostgresStorage::<u32>::new(&pool)
        .with_config(apalis_postgres::Config::default().queue("trial"));
    queue.push(0).await.unwrap();

    let first = process(&database);
    // In the middle of the third batch.
    wait(&pool, "select count(*) >= 3 from begun").await;
    drop(first);
    let killed = Instant::now();

    let _second = process(&database);
    wait(&pool, "select count(*) >= 4 from begun").await;
    // Straight to the output: what `println!` says is kept from it when a test passes.
    writeln!(
        std::io::stderr(),
        "taken back {:?} after the kill",
        killed.elapsed()
    )
    .unwrap();
    wait(&pool, "select status = 'Done' from apalis.jobs").await;

    let begun: Vec<i64> = sqlx::query_scalar("select batch from begun order by batch")
        .fetch_all(&pool)
        .await
        .unwrap();
    assert_eq!(
        begun,
        [0, 1, 2, 2, 3, 4],
        "only the batch that was cut runs twice"
    );
}

#[track_caller]
fn wait<'a>(pool: &'a PgPool, question: &'static str) -> impl Future<Output = ()> + 'a {
    let caller = std::panic::Location::caller();
    async move {
        let started = Instant::now();
        while !sqlx::query_scalar::<_, bool>(question)
            .fetch_one(pool)
            .await
            .unwrap()
        {
            assert!(
                started.elapsed() < Duration::from_secs(60),
                "{caller}: never true: {question}"
            );
            tokio::time::sleep(Duration::from_millis(50)).await;
        }
    }
}
