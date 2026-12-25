//! The server started, running and stopped, on a PostgreSQL of the tests' own.

mod common;

use std::io::{Read, Write};
use std::net::{SocketAddr, TcpListener, TcpStream};
use std::os::unix::fs::PermissionsExt;
use std::sync::Arc;
use std::time::{Duration, Instant};

use common::postgres::{Database, PASSWORD};
use common::program::{Program, answer, command, get, send};
use melodie_server::config::{Config, Telemetry};
use melodie_server::database::migration;
use melodie_server::parts::{self, Part, sign_in};
use melodie_server::{Error, Server};
use sqlx::Connection;
use tokio::sync::oneshot;
use tracing_subscriber::filter::LevelFilter;
use utoipa_axum::router::OpenApiRouter;
use utoipa_axum::routes;

fn is_ok(answer: &str) -> bool {
    answer.starts_with("HTTP/1.1 200 ")
}

/// In this program, with one more part.
async fn start(database: &Database, part: Part) -> Result<Server, Error> {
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
    let mut parts = parts::all();
    parts.push(part);
    Server::start(config, parts, Arc::new(sign_in::Accounts)).await
}

#[tokio::test]
async fn two_servers_started_together_on_an_empty_database_both_answer() {
    let database = Database::empty().await;
    let mut servers = [
        Program::start(&database, &[]),
        Program::start(&database, &[]),
    ];
    let mut past = Vec::new();
    for server in &mut servers {
        let address = server.address();
        assert!(is_ok(&get(address, "/readyz")));
        let info = get(address, "/v1/info");
        assert!(is_ok(&info), "{info}");
        past.push(info.split("\r\n\r\n").nth(1).unwrap().to_owned());
    }
    assert_eq!(past[0], past[1], "one database, one past");
}

/// The same with a migration slow enough for the second server to come during it: without the lock, both
/// make it.
#[tokio::test(flavor = "multi_thread")]
async fn a_server_waits_for_the_migrations_of_another() {
    let slow = || Part {
        migrations: vec![migration(
            20990101000000,
            "slow",
            "select pg_sleep(2); create table slow (made integer); insert into slow values (1);",
        )],
        ..Part::default()
    };
    let database = Database::empty().await;
    let (one, other) = tokio::join!(start(&database, slow()), start(&database, slow()));
    for server in [one, other] {
        let server = server.unwrap_or_else(|error| panic!("a server did not start: {error}"));
        let address = server.address();
        let (stop, stopped) = oneshot::channel::<()>();
        let serving = tokio::spawn(server.serve(async {
            let _ = stopped.await;
        }));
        let ready = tokio::task::spawn_blocking(move || get(address, "/readyz"))
            .await
            .unwrap();
        assert!(is_ok(&ready), "{ready}");
        stop.send(()).unwrap();
        serving.await.unwrap();
    }
    let made: i64 = sqlx::query_scalar("select count(*) from slow")
        .fetch_one(&mut database.connect().await)
        .await
        .unwrap();
    assert_eq!(made, 1, "the migration was made once");
}

#[tokio::test]
async fn a_server_older_than_its_database_refuses_to_start() {
    let database = Database::empty().await;
    let newer = Part {
        migrations: vec![migration(
            20990101000000,
            "from_a_newer_version",
            "create table newer ();",
        )],
        ..Part::default()
    };
    drop(start(&database, newer).await.unwrap());

    let (status, said) = Program::start(&database, &[]).end();
    assert!(!status.success(), "it started:\n{said}");
    assert!(said.contains("older than its database"), "{said}");
    assert!(said.contains("20990101000000"), "{said}");
    assert!(!said.contains("listening"), "{said}");
}

#[test]
fn a_wrong_or_missing_variable_stops_the_start_and_is_named_without_its_value() {
    let folder = tempfile::tempdir().unwrap();
    let empty = folder.path().join("invented-empty");
    std::fs::write(&empty, "\n").unwrap();
    let empty = empty.to_str().unwrap();
    let good = (
        "MELODIE_DATABASE_URL",
        "postgres://melodie@database.test/melodie",
    );
    let cases: &[(&str, Option<&str>)] = &[
        ("MELODIE_DATABASE_URL", None),
        ("MELODIE_DATABASE_URL", Some("")),
        ("MELODIE_DATABASE_URL", Some("invented")),
        (
            "MELODIE_DATABASE_URL",
            Some("mysql://invented@database.test/melodie"),
        ),
        (
            "MELODIE_DATABASE_URL",
            Some("postgres://melodie:invented@database.test/melodie"),
        ),
        (
            "MELODIE_DATABASE_URL",
            Some("postgres://melodie@database.test/melodie?password=invented"),
        ),
        (
            "MELODIE_DATABASE_URL",
            Some("postgres://melodie@database.test/melodie?ssl_mode=invented"),
        ),
        // What PostgreSQL programs read would silently win over the address, or give a password.
        ("PGHOSTADDR", Some("invented")),
        ("PGPASSWORD", Some("invented")),
        ("MELODIE_DATABASE_PASSWORD_FILE", Some("/invented/file")),
        (
            "OTEL_EXPORTER_OTLP_ENDPOINT",
            Some("http://{invented}:4318"),
        ),
        ("MELODIE_DATABASE_PASSWORD_FILE", Some(empty)),
        ("MELODIE_LISTEN", Some("invented:80")),
        ("MELODIE_LOG", Some("invented")),
        ("MELODIE_MUSIC", Some("invented/music")),
        ("OTEL_EXPORTER_OTLP_ENDPOINT", Some("invented")),
        (
            "OTEL_EXPORTER_OTLP_ENDPOINT",
            Some("http://melodie:invented@collector.test:4318"),
        ),
        ("MELODIE_PUBLIC_URL", Some("http://invented.test")),
        ("MELODIE_PUBLIC_URL", Some("https://music.test/invented")),
        ("MELODIE_LOGIN_ISSUER", Some("http://invented.test/auth")),
        ("MELODIE_LOGIN_ISSUER", Some("https://login.test/?invented")),
        ("MELODIE_LOGIN_AUTHORITIES", Some("/invented/folder")),
        ("MELODIE_ACCOUNTS", Some("invented")),
        ("MELODIE_ACCOUNTS", Some("a@invented.test,,b@invented.test")),
        ("MELODIE_ACCOUNTS", Some("a@invented.test, A@invented.test")),
    ];
    for (name, value) in cases {
        let mut variables = vec![good];
        variables.retain(|(good, _)| good != name);
        variables.extend(value.map(|value| (*name, value)));
        let output = command(&variables).output().unwrap();
        let said = String::from_utf8([output.stdout, output.stderr].concat()).unwrap();
        assert!(!output.status.success(), "{name}={value:?} is accepted");
        assert!(
            said.contains(name),
            "{name}={value:?} is not named: {said:?}"
        );
        assert!(
            !said.contains("invented"),
            "{name}: its value is said: {said:?}"
        );
    }

    // The sign-in is configured whole or not at all.
    let whole = [
        ("MELODIE_PUBLIC_URL", "https://music.test"),
        ("MELODIE_LOGIN_ISSUER", "https://login.test/"),
        ("MELODIE_ACCOUNTS", "first@example.test"),
    ];
    for (missing, _) in whole {
        let mut variables = vec![good];
        variables.extend(whole.iter().filter(|(name, _)| *name != missing));
        let output = command(&variables).output().unwrap();
        let said = String::from_utf8(output.stderr).unwrap();
        assert!(!output.status.success(), "without {missing}");
        assert!(said.contains(&format!("{missing} is missing")), "{said:?}");
    }

    // Everything wrong is said at once.
    let output = command(&[("MELODIE_LISTEN", "invented"), ("MELODIE_LOG", "invented")])
        .output()
        .unwrap();
    let said = String::from_utf8(output.stderr).unwrap();
    for name in ["MELODIE_DATABASE_URL", "MELODIE_LISTEN", "MELODIE_LOG"] {
        assert!(said.contains(name), "{said:?}");
    }
}

/// A password comes from the file named and from nowhere else.
#[tokio::test]
async fn a_password_kept_for_postgresql_programs_is_not_used() {
    let database = Database::empty().await;
    let home = tempfile::tempdir().unwrap();
    let kept = home.path().join(".pgpass");
    std::fs::write(&kept, format!("*:*:*:*:{PASSWORD}\n")).unwrap();
    std::fs::set_permissions(&kept, std::fs::Permissions::from_mode(0o600)).unwrap();
    let more = [
        ("HOME", home.path().to_str().unwrap()),
        ("MELODIE_DATABASE_PASSWORD_FILE", ""),
    ];
    let (status, said) = Program::start(&database, &more).end();
    assert!(!status.success(), "it started:\n{said}");
    assert!(said.contains("password"), "{said}");
}

/// The real program and the real signal. A lock makes `/readyz` wait for the database.
#[tokio::test(flavor = "multi_thread")]
async fn a_stop_during_a_request_lets_it_finish() {
    let database = Database::empty().await;
    let mut server = Program::start(&database, &[]);
    let address = server.address();

    let mut other = database.connect().await;
    let mut lock = other.begin().await.unwrap();
    sqlx::query("lock table server in access exclusive mode")
        .execute(&mut *lock)
        .await
        .unwrap();
    let request = send(address, "GET /readyz", "");
    wait_for_a_blocked_query(&database).await;

    server.terminate();
    server.says("stopping");
    let refused = (0..100).any(|_| {
        std::thread::sleep(Duration::from_millis(10));
        TcpStream::connect(address).is_err()
    });
    assert!(refused, "a new request still gets in");
    // Longer than the server gives its last queries: it is the request it waits for, not the database.
    tokio::time::sleep(Duration::from_secs(2)).await;
    lock.rollback().await.unwrap();

    let answer = answer(request);
    assert!(is_ok(&answer), "the request was cut: {answer:?}");
    let (status, said) = server.end();
    assert!(status.success(), "{said}");
}

async fn wait_for_a_blocked_query(database: &Database) {
    let mut connection = database.connect().await;
    let started = Instant::now();
    loop {
        let blocked: i64 = sqlx::query_scalar(
            "select count(*) from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'",
        )
        .fetch_one(&mut connection)
        .await
        .unwrap();
        if blocked > 0 {
            return;
        }
        assert!(
            started.elapsed() < Duration::from_secs(4),
            "the request never reached the database"
        );
        tokio::time::sleep(Duration::from_millis(20)).await;
    }
}

#[utoipa::path(get, path = "/v1/slow", security(()), responses((status = 200)))]
async fn slow() -> &'static str {
    tokio::time::sleep(Duration::from_secs(2)).await;
    "finished"
}

/// The same without the database: the server ends after its answer, not before.
#[tokio::test(flavor = "multi_thread")]
async fn a_stop_waits_for_a_request_that_asks_nothing_of_the_database() {
    let database = Database::empty().await;
    let part = Part {
        routes: OpenApiRouter::new().routes(routes!(slow)),
        ..Part::default()
    };
    let server = start(&database, part).await.unwrap();
    let address = server.address();
    let (stop, stopped) = oneshot::channel::<()>();
    let serving = tokio::spawn(server.serve(async {
        let _ = stopped.await;
    }));
    let mut request = send(address, "GET /v1/slow", "");
    tokio::time::sleep(Duration::from_millis(500)).await;
    stop.send(()).unwrap();
    serving.await.unwrap();

    // The answer is already there.
    request
        .set_read_timeout(Some(Duration::from_millis(100)))
        .unwrap();
    let mut answer = String::new();
    let _ = request.read_to_string(&mut answer);
    assert!(
        answer.ends_with("finished"),
        "the request was cut: {answer:?}"
    );
}

#[utoipa::path(get, path = "/v1/endless", security(()), responses((status = 200)))]
async fn endless() {
    std::future::pending().await
}

#[tokio::test(flavor = "multi_thread")]
async fn a_request_that_never_ends_does_not_hold_the_stop_past_10_s() {
    let database = Database::empty().await;
    let part = Part {
        routes: OpenApiRouter::new().routes(routes!(endless)),
        ..Part::default()
    };
    let server = start(&database, part).await.unwrap();
    let address = server.address();
    let (stop, stopped) = oneshot::channel::<()>();
    let serving = tokio::spawn(server.serve(async {
        let _ = stopped.await;
    }));
    let _request = send(address, "GET /v1/endless", "");
    tokio::time::sleep(Duration::from_millis(500)).await;

    let asked = Instant::now();
    stop.send(()).unwrap();
    serving.await.unwrap();
    let took = asked.elapsed();
    assert!(
        took > Duration::from_secs(5),
        "the request had no time to finish: {took:?}"
    );
    assert!(took < Duration::from_secs(10), "{took:?}");
}

/// A collector of traces that keeps the first request it receives.
fn collector() -> (SocketAddr, std::thread::JoinHandle<Vec<u8>>) {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let address = listener.local_addr().unwrap();
    let received = std::thread::spawn(move || {
        let (mut stream, _) = listener.accept().unwrap();
        // Until it has nothing more to say.
        stream
            .set_read_timeout(Some(Duration::from_millis(300)))
            .unwrap();
        let mut received = Vec::new();
        let _ = stream.read_to_end(&mut received);
        let _ = stream.write_all(b"HTTP/1.1 200 OK\r\ncontent-length: 0\r\n\r\n");
        received
    });
    (address, received)
}

fn holds(bytes: &[u8], text: &str) -> bool {
    bytes
        .windows(text.len())
        .any(|window| window == text.as_bytes())
}

#[tokio::test]
async fn no_secret_in_the_log_nor_in_the_traces() {
    const TOKEN: &str = "invented-token-of-a-listener";
    let database = Database::empty().await;
    let (collector, received) = collector();
    let endpoint = format!("http://{collector}");
    let more = [
        ("MELODIE_LOG", "trace"),
        ("OTEL_EXPORTER_OTLP_ENDPOINT", endpoint.as_str()),
    ];
    let mut server = Program::start(&database, &more);
    let address = server.address();
    let headers = format!("authorization: Bearer {TOKEN}\r\ncookie: session={TOKEN}\r\n");
    let info = answer(send(
        address,
        &format!("GET /v1/info?token={TOKEN}"),
        &headers,
    ));
    assert!(is_ok(&info), "{info}");
    let unknown = answer(send(address, &format!("GET /v1/{TOKEN}"), &headers));
    assert!(unknown.starts_with("HTTP/1.1 404 "), "{unknown}");
    server.terminate();
    let (status, said) = server.end();
    assert!(status.success(), "{said}");
    // Ends its wait if the server sent nothing.
    let _ = TcpStream::connect(collector);
    let traces = received.join().unwrap();

    assert!(
        said.contains("/v1/info"),
        "the request is not in the log:\n{said}"
    );
    assert!(
        holds(&traces, "GET /v1/info"),
        "the request is not in the traces"
    );
    for secret in [TOKEN, PASSWORD] {
        assert!(!said.contains(secret), "in the log:\n{said}");
        assert!(!holds(&traces, secret), "in the traces");
    }
}
