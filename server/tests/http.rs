//! What the server answers, asked without a network: who gets in, the errors, the limits, the description
//! of the routes.

mod common;

use std::collections::HashSet;
use std::sync::{Arc, Mutex};

use axum::Json;
use axum::body::{Body, Bytes};
use axum::http::{Request, StatusCode};
use axum::routing::{get, head};
use common::{DOOR, Invented, ask, from, server};
use melodie_server::access::{Account, Role};
use melodie_server::http::LARGEST_REQUEST;
use melodie_server::parts::{self, Part, sign_in};
use serde_json::Value;
use utoipa_axum::router::OpenApiRouter;
use utoipa_axum::routes;

const EVERYBODY: [Option<&str>; 3] = [None, Some("listener"), Some("admin")];

#[utoipa::path(get, path = "/v1/forgotten", responses((status = 200)))]
async fn forgotten() -> &'static str {
    "somebody got in"
}

#[utoipa::path(get, path = "/v1/misspelt", security(("account" = ["administrator"])), responses((status = 200)))]
async fn misspelt() -> &'static str {
    "somebody got in"
}

#[utoipa::path(get, path = "/v1/admin/forgotten", responses((status = 200)))]
async fn forgotten_admin() -> &'static str {
    "somebody got in"
}

#[utoipa::path(get, path = "/v1/mine/{id}", security(("account" = [])), responses((status = 200)))]
async fn mine(account: Account) -> String {
    match account.role {
        Role::Admin => "an admin".to_owned(),
        Role::Listener => "a listener".to_owned(),
    }
}

#[utoipa::path(get, path = "/v1/reserved", security(("account" = ["admin"])), responses((status = 200)))]
async fn reserved() {}

#[utoipa::path(get, path = "/v1/admin/engine", security(("account" = ["admin"])), responses((status = 200)))]
async fn engine() {}

/// Says less than its address asks for.
#[utoipa::path(get, path = "/v1/admin/any-account", security(("account" = [])), responses((status = 200)))]
async fn any_account() {}

#[utoipa::path(get, path = "/v1/admin/anyone", security(()), responses((status = 200)))]
async fn anyone() {}

#[utoipa::path(post, path = "/v1/size", security(()), responses((status = 200)))]
async fn size(body: Bytes) -> String {
    body.len().to_string()
}

#[utoipa::path(post, path = "/v1/json", security(()), responses((status = 200)))]
async fn json(Json(_): Json<Vec<u8>>) {}

#[utoipa::path(get, path = "/v1/failing", security(()), responses((status = 200)))]
async fn failing() -> (StatusCode, &'static str) {
    (StatusCode::INTERNAL_SERVER_ERROR, "an invented failure")
}

#[utoipa::path(get, path = "/v1/panicking", security(()), responses((status = 200)))]
async fn panicking() {
    panic!("an invented panic")
}

#[utoipa::path(get, path = "/v1/open", security(()), responses((status = 200)))]
async fn open() {}

/// Behind a HEAD that nothing describes.
async fn hidden() -> StatusCode {
    StatusCode::IM_A_TEAPOT
}

fn part() -> Part {
    Part {
        routes: OpenApiRouter::new()
            .routes(routes!(forgotten))
            .routes(routes!(misspelt))
            .routes(routes!(forgotten_admin))
            .route("/v1/undescribed", get(forgotten))
            .routes(routes!(mine))
            .routes(routes!(reserved))
            .routes(routes!(engine))
            .routes(routes!(any_account))
            .routes(routes!(anyone))
            .routes(routes!(size))
            .routes(routes!(json))
            .route("/v1/open", head(hidden))
            .routes(routes!(open))
            .routes(routes!(failing))
            .routes(routes!(panicking)),
        ..Part::default()
    }
}

#[tokio::test]
async fn a_route_that_does_not_say_who_may_call_it_is_refused_to_everybody() {
    let server = server(part(), Arc::new(Invented));
    for route in [
        "/v1/forgotten",
        "/v1/misspelt",
        "/v1/admin/forgotten",
        "/v1/undescribed",
    ] {
        for account in EVERYBODY {
            for method in ["GET", "HEAD"] {
                let answer = ask(&server, from(account, method, route)).await;
                assert_eq!(
                    answer.status,
                    StatusCode::UNAUTHORIZED,
                    "{method} {route} by {account:?}"
                );
            }
            ask(&server, from(account, "GET", route))
                .await
                .is_problem(401, "unauthorized");
        }
    }
}

/// A HEAD is answered by the GET of its address, whose rule it follows: a handler of its own, which could
/// go unnoticed, never runs.
#[tokio::test]
async fn a_forgotten_head_beside_an_open_get_is_never_run() {
    let server = server(part(), Arc::new(Invented));
    let answer = ask(&server, from(None, "HEAD", "/v1/open")).await;
    assert_eq!((answer.status, answer.body.as_str()), (StatusCode::OK, ""));
}

#[tokio::test]
async fn a_listener_is_refused_under_admin() {
    let server = server(part(), Arc::new(Invented));
    for route in [
        "/v1/admin/engine",
        "/v1/admin/any-account",
        "/v1/admin/anyone",
        "/v1/reserved",
    ] {
        ask(&server, from(Some("listener"), "GET", route))
            .await
            .is_problem(403, "not_allowed");
        ask(&server, from(None, "GET", route))
            .await
            .is_problem(401, "unauthorized");
        let admin = ask(&server, from(Some("admin"), "GET", route)).await;
        assert_eq!(admin.status, StatusCode::OK, "{route}");
    }
}

#[tokio::test]
async fn a_handler_receives_the_account_and_its_role() {
    let server = server(part(), Arc::new(Invented));
    let address = "/v1/mine/7?token=ignored";
    assert_eq!(
        ask(&server, from(Some("listener"), "GET", address))
            .await
            .body,
        "a listener"
    );
    assert_eq!(
        ask(&server, from(Some("admin"), "GET", address)).await.body,
        "an admin"
    );
    let nobody = ask(&server, from(None, "GET", address)).await;
    nobody.is_problem(401, "unauthorized");
    assert_eq!(nobody.headers["www-authenticate"], "Bearer");
}

/// With the sign-in `main.rs` gives, in place of the one of the tests, and no login provider configured.
#[tokio::test]
async fn nobody_gets_into_the_built_server_without_a_provider() {
    let server = server(part(), Arc::new(sign_in::Accounts));
    for route in ["/v1/mine/7", "/v1/admin/engine"] {
        let request = Request::get(route)
            .header(DOOR, "admin")
            .header("authorization", "Bearer invented")
            .header("cookie", "session=invented")
            .body(Body::empty())
            .unwrap();
        ask(&server, request).await.is_problem(401, "unauthorized");
    }
}

/// The door of the tests is in this program and not in the built one.
#[test]
fn the_door_of_the_tests_is_not_in_the_built_server() {
    let holds = |program: &std::path::Path| {
        let program = std::fs::read(program).unwrap();
        program
            .windows(DOOR.len())
            .any(|bytes| bytes == DOOR.as_bytes())
    };
    assert!(
        holds(&std::env::current_exe().unwrap()),
        "the search finds nothing"
    );
    assert!(!holds(common::program::PROGRAM.as_ref()));
}

#[tokio::test]
async fn a_request_over_1_mb_is_too_large() {
    let server = server(part(), Arc::new(Invented));
    let send = |size: usize| {
        Request::post("/v1/size")
            .body(Body::from(vec![b'a'; size]))
            .unwrap()
    };
    assert_eq!(ask(&server, send(LARGEST_REQUEST)).await.body, "1000000");
    // Its size said by nobody: it is counted while it is read.
    ask(&server, send(LARGEST_REQUEST + 1))
        .await
        .is_problem(413, "too_large");

    // Its size said before it is sent, on a route that reads nothing.
    let mut announced = from(None, "GET", "/v1/info");
    announced
        .headers_mut()
        .insert("content-length", (LARGEST_REQUEST + 1).into());
    ask(&server, announced).await.is_problem(413, "too_large");
}

#[tokio::test]
async fn an_unknown_address_is_not_found() {
    let server = server(part(), Arc::new(Invented));
    for account in EVERYBODY {
        ask(&server, from(account, "GET", "/v1/nothing"))
            .await
            .is_problem(404, "not_found");
        ask(&server, from(account, "GET", "/"))
            .await
            .is_problem(404, "not_found");
    }
    let method = ask(&server, from(None, "DELETE", "/v1/info")).await;
    method.is_problem(405, "not_found");
    assert_eq!(method.headers["allow"], "GET,HEAD");
}

#[tokio::test]
async fn a_request_that_cannot_be_read_is_invalid() {
    let server = server(part(), Arc::new(Invented));
    for (kind, body) in [
        ("application/json", "{not json"),
        ("application/json", "[\"not a number\"]"),
        ("text/plain", "[1]"),
    ] {
        let request = Request::post("/v1/json")
            .header("content-type", kind)
            .body(Body::from(body))
            .unwrap();
        ask(&server, request).await.is_problem(400, "invalid");
    }
}

#[tokio::test]
async fn a_failure_is_internal_and_its_cause_is_in_the_log_only() {
    // For the whole program: one of this test alone would miss what another test logs first from the same
    // place.
    let log = Log::default();
    let kept = log.clone();
    let lines = tracing_subscriber::fmt()
        .with_writer(move || kept.clone())
        .finish();
    tracing::subscriber::set_global_default(lines).unwrap();
    let server = server(part(), Arc::new(Invented));
    for (route, cause) in [
        ("/v1/failing", "an invented failure"),
        ("/v1/panicking", "an invented panic"),
    ] {
        let answer = ask(&server, from(None, "GET", route)).await;
        answer.is_problem(500, "internal");
        assert!(!answer.body.contains("invented"), "{}", answer.body);
        let said = String::from_utf8(log.0.lock().unwrap().clone()).unwrap();
        assert!(said.contains(cause), "{route}, in the log: {said}");
    }
}

/// The log of this program.
#[derive(Clone, Default)]
struct Log(Arc<Mutex<Vec<u8>>>);

impl std::io::Write for Log {
    fn write(&mut self, bytes: &[u8]) -> std::io::Result<usize> {
        self.0.lock().unwrap().extend_from_slice(bytes);
        Ok(bytes.len())
    }

    fn flush(&mut self) -> std::io::Result<()> {
        Ok(())
    }
}

#[tokio::test]
async fn info_needs_no_sign_in() {
    let server = server(Part::default(), Arc::new(sign_in::Accounts));
    let info = ask(&server, from(None, "GET", "/v1/info")).await;
    assert_eq!(info.status, StatusCode::OK);
    let said = info.json();
    let mut names: Vec<&String> = said.as_object().unwrap().keys().collect();
    names.sort();
    assert_eq!(names, ["api", "history", "login", "min_client", "version"]);
    assert!(said["login"].is_null(), "no provider is configured");
    assert_eq!(
        ask(&server, from(None, "GET", "/healthz")).await.status,
        StatusCode::OK
    );
}

/// No database here: the server is alive and not able to answer.
#[tokio::test]
async fn without_its_database_the_server_is_not_ready() {
    let server = server(Part::default(), Arc::new(sign_in::Accounts));
    let answer = ask(&server, from(None, "GET", "/readyz")).await;
    answer.is_problem(503, "unavailable");
    let names = ["code", "status", "title"];
    assert!(
        answer
            .json()
            .as_object()
            .unwrap()
            .keys()
            .all(|name| names.contains(&name.as_str()))
    );
    assert!(!answer.body.contains("nowhere"), "{}", answer.body);
    assert_eq!(
        ask(&server, from(None, "GET", "/healthz")).await.status,
        StatusCode::OK
    );
}

fn document() -> Value {
    serde_json::to_value(melodie_server::http::openapi(parts::all())).unwrap()
}

/// `server/openapi.json` is what the code says. To write it again:
/// `UPDATE_OPENAPI=1 cargo test -p melodie-server --test http openapi`.
#[test]
fn openapi_json_is_up_to_date() {
    let path = concat!(env!("CARGO_MANIFEST_DIR"), "/openapi.json");
    let generated = serde_json::to_string_pretty(&document()).unwrap() + "\n";
    if std::env::var_os("UPDATE_OPENAPI").is_some() {
        std::fs::write(path, &generated).unwrap();
    }
    let kept = std::fs::read_to_string(path).unwrap_or_default();
    assert!(
        kept == generated,
        "server/openapi.json is out of date, the code gives:\n{generated}"
    );
}

/// Refused to everybody, a route that does not say is also a mistake.
#[test]
fn every_route_says_who_may_call_it() {
    for (path, operations) in document()["paths"].as_object().unwrap() {
        for (method, operation) in operations.as_object().unwrap() {
            assert!(
                operation["security"].is_array(),
                "{method} {path}: no `security(…)`"
            );
        }
    }
}

#[test]
fn every_migration_has_its_own_number() {
    let mut numbers = HashSet::new();
    for migration in parts::all().iter().flat_map(|part| &part.migrations) {
        assert!(
            numbers.insert(migration.version),
            "{} is used twice",
            migration.version
        );
    }
}
