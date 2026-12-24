//! A PostgreSQL of the tests' own: one for the test program, on a socket in a temporary folder, and an
//! empty database for each test. Its programs are those of the system (`initdb`, `postgres`).

use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::OnceLock;
use std::sync::atomic::{AtomicU32, Ordering};
use std::time::{Duration, Instant};

use sqlx::ConnectOptions;
use sqlx::postgres::{PgConnectOptions, PgConnection};

/// Invented, and looked for in everything the server says.
pub const PASSWORD: &str = "invented-password-of-the-tests";

struct Cluster {
    folder: PathBuf,
    /// The shell that watches over PostgreSQL. It reads its input, which closes when the test program
    /// ends, however it ends; it then stops PostgreSQL and removes the folder.
    _watcher: Child,
}

const WATCHER: &str = r#"
"$1/postgres" -D "$2/data" -k "$2" -c listen_addresses= -c fsync=off -c max_connections=200 > "$2/log" 2>&1 < /dev/null &
postgres=$!
read -r _
kill -INT "$postgres"
wait "$postgres"
rm -rf "$2"
"#;

fn programs() -> PathBuf {
    let path = std::env::var_os("PATH").unwrap_or_default();
    // Debian and Ubuntu keep them out of the PATH, in a folder per version.
    let versions = std::fs::read_dir("/usr/lib/postgresql")
        .into_iter()
        .flatten();
    std::env::split_paths(&path)
        .chain(versions.flatten().map(|version| version.path().join("bin")))
        .find(|folder| folder.join("initdb").is_file() && folder.join("postgres").is_file())
        .expect("the tests need the programs of PostgreSQL (`initdb`, `postgres`)")
}

fn cluster() -> &'static Cluster {
    static CLUSTER: OnceLock<Cluster> = OnceLock::new();
    CLUSTER.get_or_init(|| {
        let programs = programs();
        // Short: the path of a socket is limited to about a hundred characters.
        let folder = tempfile::Builder::new()
            .prefix("melodie-pg-")
            .tempdir()
            .unwrap()
            .keep();
        std::fs::write(folder.join("password"), PASSWORD).unwrap();
        let made = Command::new(programs.join("initdb"))
            .args([
                "--username=melodie",
                "--auth=scram-sha-256",
                "--encoding=UTF8",
            ])
            .args(["--locale=C", "--no-sync"])
            .arg(format!("--pwfile={}", folder.join("password").display()))
            .arg(format!("--pgdata={}", folder.join("data").display()))
            .output()
            .unwrap();
        assert!(
            made.status.success(),
            "initdb: {}",
            String::from_utf8_lossy(&made.stderr)
        );
        let watcher = Command::new("sh")
            .args(["-c", WATCHER, "watcher"])
            .args([&programs, &folder])
            .stdin(Stdio::piped())
            .spawn()
            .unwrap();
        wait_for_socket(&folder);
        Cluster {
            folder,
            _watcher: watcher,
        }
    })
}

fn wait_for_socket(folder: &Path) {
    let started = Instant::now();
    while std::os::unix::net::UnixStream::connect(folder.join(".s.PGSQL.5432")).is_err() {
        assert!(
            started.elapsed() < Duration::from_secs(30),
            "PostgreSQL did not start: {}",
            std::fs::read_to_string(folder.join("log")).unwrap_or_default()
        );
        std::thread::sleep(Duration::from_millis(50));
    }
}

/// An empty database, for one test.
pub struct Database {
    name: String,
    folder: &'static Path,
}

impl Database {
    pub async fn empty() -> Database {
        static NUMBER: AtomicU32 = AtomicU32::new(0);
        let database = Database {
            name: format!("test_{}", NUMBER.fetch_add(1, Ordering::Relaxed)),
            folder: &cluster().folder,
        };
        let create = format!("create database {}", database.name);
        let mut first = connect(database.options().database("postgres")).await;
        sqlx::raw_sql(sqlx::AssertSqlSafe(create))
            .execute(&mut first)
            .await
            .unwrap();
        database
    }

    pub fn options(&self) -> PgConnectOptions {
        PgConnectOptions::new_without_pgpass()
            .socket(self.folder)
            .port(5432)
            .username("melodie")
            .password(PASSWORD)
            .database(&self.name)
    }

    pub async fn connect(&self) -> PgConnection {
        connect(self.options()).await
    }

    /// For `MELODIE_DATABASE_URL`: without the password.
    pub fn address(&self) -> String {
        format!(
            "postgres://melodie@localhost/{}?host={}",
            self.name,
            self.folder.display()
        )
    }

    /// For `MELODIE_DATABASE_PASSWORD_FILE`.
    pub fn password_file(&self) -> PathBuf {
        self.folder.join("password")
    }
}

/// PostgreSQL opens its socket a moment before it accepts a connection.
async fn connect(options: PgConnectOptions) -> PgConnection {
    let started = Instant::now();
    loop {
        match options.connect().await {
            Ok(connection) => return connection,
            Err(error) if started.elapsed() > Duration::from_secs(30) => panic!("{error}"),
            Err(_) => tokio::time::sleep(Duration::from_millis(50)).await,
        }
    }
}
