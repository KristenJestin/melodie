//! The web pages, as the server gives them. These are invented: the real ones are looked at by
//! `deploy/test/page.sh`, in a browser.

mod common;

use std::sync::Arc;

use axum::Router;
use axum::body::Body;
use axum::http::{Request, StatusCode};
use common::{Answer, ask, from};
use melodie_server::http::{pages, router_with};
use melodie_server::parts::{self, App, sign_in};
use sqlx::postgres::{PgConnectOptions, PgPoolOptions};
use uuid::Uuid;

const PAGE: &str = "<!doctype html><html><head><title>Invented</title></head><body></body></html>";
const FILES: pages::Files = &[
    ("/assets/index-1a2b.js", b"export {}"),
    ("/icon.svg", b"<svg/>"),
    ("/index.html", PAGE.as_bytes()),
];

fn server(files: pages::Files) -> Router {
    let app = App {
        database: PgPoolOptions::new()
            .connect_lazy_with(PgConnectOptions::new_without_pgpass().socket("/nowhere")),
        history: Uuid::nil(),
        login: None,
        music: None,
    };
    router_with(app, parts::all(), Arc::new(sign_in::Accounts), files)
}

/// As a browser asks for a page.
async fn browse(server: &Router, address: &str) -> Answer {
    let request = Request::get(address)
        .header("accept", "text/html,application/xhtml+xml,*/*;q=0.8")
        .body(Body::empty())
        .unwrap();
    ask(server, request).await
}

#[tokio::test]
async fn a_page_asked_by_its_address_opens_for_anybody() {
    let server = server(FILES);
    for address in ["/", "/server/version", "/nowhere?from=here"] {
        let answer = browse(&server, address).await;
        assert_eq!(answer.status, StatusCode::OK, "{address}");
        assert_eq!(answer.body, PAGE, "{address}");
        assert_eq!(answer.headers["content-type"], "text/html; charset=utf-8");
        assert_eq!(answer.headers["cache-control"], "no-cache");
    }
    let head = ask(&server, from(None, "HEAD", "/")).await;
    assert_eq!(head.status, StatusCode::OK);
}

#[tokio::test]
async fn an_unknown_address_of_the_api_is_an_error_and_not_the_page() {
    let server = server(FILES);
    for address in [
        "/v1/unknown",
        "/v1",
        "/v1/",
        "/assets/gone.js",
        "/robots.txt",
    ] {
        browse(&server, address).await.is_problem(404, "not_found");
    }
    ask(&server, from(None, "POST", "/"))
        .await
        .is_problem(404, "not_found");
}

#[tokio::test]
async fn a_file_named_after_what_it_holds_is_kept_and_has_its_type() {
    let server = server(FILES);
    let script = browse(&server, "/assets/index-1a2b.js").await;
    assert_eq!(script.body, "export {}");
    assert_eq!(
        script.headers["content-type"],
        "text/javascript; charset=utf-8"
    );
    assert_eq!(
        script.headers["cache-control"],
        "public, max-age=31536000, immutable"
    );
    let icon = browse(&server, "/icon.svg").await;
    assert_eq!(icon.headers["content-type"], "image/svg+xml");
    assert_eq!(icon.headers["cache-control"], "no-cache");
}

#[tokio::test]
async fn the_policy_of_a_page_lets_nothing_inline_nor_from_elsewhere() {
    let server = server(FILES);
    let page = browse(&server, "/").await;
    let policy = page.headers["content-security-policy"].to_str().unwrap();
    assert!(policy.starts_with("default-src 'none'; script-src 'self';"));
    for open in ["unsafe", "http:", "https:", "data:", "*"] {
        assert!(!policy.contains(open), "{open} in {policy}");
    }
    // What holds for every answer still does, and the API keeps its own policy.
    assert_eq!(page.headers["x-content-type-options"], "nosniff");
    let info = browse(&server, "/v1/info").await;
    let policy = info.headers["content-security-policy"].to_str().unwrap();
    assert!(!policy.contains("'self'"), "{policy}");
}

/// Without a login provider, the sign-in is refused: here with 404.
#[tokio::test]
async fn a_browser_refused_at_the_sign_in_gets_a_page_that_knows_the_status() {
    let server = server(FILES);
    for address in ["/v1/sign-in", "/v1/sign-in/return?code=1&state=2"] {
        let answer = browse(&server, address).await;
        assert_eq!(answer.status, StatusCode::NOT_FOUND, "{address}");
        assert_eq!(answer.headers["content-type"], "text/html; charset=utf-8");
        assert_eq!(answer.headers["cache-control"], "no-store");
        assert_eq!(
            answer.body,
            PAGE.replace(
                "</head>",
                "<meta name=\"refused\" content=\"404\" /></head>"
            )
        );
        // A program still gets the error of the protocol.
        ask(&server, from(None, "GET", address))
            .await
            .is_problem(404, "not_found");
    }
    // Another error is never a page.
    browse(&server, "/v1/admin/jobs")
        .await
        .is_problem(401, "unauthorized");
}

#[tokio::test]
async fn a_program_built_without_pages_says_that_nothing_is_there() {
    let server = server(&[]);
    for address in ["/", "/v1/sign-in"] {
        browse(&server, address).await.is_problem(404, "not_found");
    }
}
