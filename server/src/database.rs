//! The connection to PostgreSQL and the migrations.

use std::time::Duration;

use apalis_postgres::PostgresStorage;
use sqlx::migrate::{Migrate, MigrateError, Migration, MigrationType, Migrator};
use sqlx::postgres::{PgConnectOptions, PgPoolOptions};
use sqlx::{PgPool, SqlSafeStr};
use uuid::Uuid;

/// Not SQLx's usual name, which a library that brings its own migrations could take: each would see those
/// of the other as the ones of a newer version.
const TABLE: &str = "melodie_migrations";

#[derive(Debug)]
pub enum Error {
    Connect(sqlx::Error),
    /// The database holds a migration this server does not know.
    Newer(i64),
    Migrate(MigrateError),
}

impl std::fmt::Display for Error {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Error::Connect(error) => write!(f, "the database does not answer: {error}"),
            Error::Newer(version) => write!(
                f,
                "this server is older than its database, which holds the migration {version} of a newer \
                 version: start that version, or restore a backup made with this one"
            ),
            Error::Migrate(error) => write!(f, "cannot migrate the database: {error}"),
        }
    }
}

/// One change of the database. `version` is the time it was written, `YYYYMMDDhhmmss`: the parts share
/// one order, so a table can name the one of another part.
pub fn migration(version: i64, name: &'static str, sql: &'static str) -> Migration {
    Migration::new(
        version,
        name.into(),
        MigrationType::Simple,
        sql.into_sql_str(),
        false,
    )
}

/// Waits a little for a database that is starting too.
pub async fn connect(options: PgConnectOptions) -> Result<PgPool, Error> {
    PgPoolOptions::new()
        .acquire_timeout(Duration::from_secs(10))
        .connect_with(options.application_name("melodie-server"))
        .await
        .map_err(Error::Connect)
}

/// Brings the database to this version. A second server waits here for the first one to finish: SQLx
/// holds a lock of PostgreSQL for the time of the migrations.
pub async fn migrate(pool: &PgPool, migrations: Vec<Migration>) -> Result<(), Error> {
    let mut migrator = Migrator::with_migrations(migrations);
    migrator.dangerous_set_table_name(TABLE);
    // A connection of its own, closed at the end: a failure leaves the lock to nobody.
    let mut connection = pool.acquire().await.map_err(Error::Connect)?.detach();
    let done = migrator.run_direct(None, &mut connection, false).await;
    let applied = connection.list_applied_migrations(TABLE).await;
    drop(connection);
    done.map_err(|error| match error {
        MigrateError::VersionMissing(version) => Error::Newer(version),
        error => Error::Migrate(error),
    })?;
    let version = applied
        .map_err(Error::Migrate)?
        .iter()
        .map(|migration| migration.version)
        .max();
    tracing::info!(version, "the database is ready");
    Ok(())
}

/// The same for the queue of the jobs, whose migrations are apalis's. It keeps their record in its own
/// schema and takes the same lock of PostgreSQL. A database whose queue is of a newer apalis is one of a
/// newer server.
pub async fn migrate_queue(pool: &PgPool) -> Result<(), Error> {
    PostgresStorage::migrations()
        .run(pool)
        .await
        .map_err(|error| match error {
            MigrateError::VersionMissing(version) => Error::Newer(version),
            error => Error::Migrate(error),
        })
}

/// The id of this server's past, made at its first start.
pub async fn history(pool: &PgPool) -> Result<Uuid, Error> {
    sqlx::query("insert into server (history) values ($1) on conflict do nothing")
        .bind(Uuid::now_v7())
        .execute(pool)
        .await
        .map_err(Error::Connect)?;
    sqlx::query_scalar("select history from server")
        .fetch_one(pool)
        .await
        .map_err(Error::Connect)
}
