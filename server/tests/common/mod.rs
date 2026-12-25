//! What the tests of the server share. Each test file uses a part of it.
#![allow(dead_code)]

pub mod music;
pub mod postgres;
pub mod program;
pub mod provider;

use std::pin::Pin;
use std::sync::Arc;

use axum::Router;
use axum::body::Body;
use axum::http::request::Parts;
use axum::http::{Request, StatusCode};
use http_body_util::BodyExt;
use melodie_server::access::{Account, Role, SignIn};
use melodie_server::parts::{self, App, Part};
use melodie_server::problem::Problem;
use serde_json::Value;
use sqlx::postgres::{PgConnectOptions, PgPoolOptions};
use tower::ServiceExt;
use uuid::Uuid;

/// The door of the tests: the account is the one this header names. It is written here and nowhere in
/// `server/src/`, so that the built server cannot have it.
pub const DOOR: &str = "x-invented-account";

pub struct Invented;

impl SignIn for Invented {
    fn account<'a>(
        &'a self,
        _: &'a App,
        request: &'a Parts,
    ) -> Pin<Box<dyn Future<Output = Result<Option<Account>, Problem>> + Send + 'a>> {
        let role = match request.headers.get(DOOR).map(|role| role.as_bytes()) {
            Some(b"admin") => Some(Role::Admin),
            Some(b"listener") => Some(Role::Listener),
            _ => None,
        };
        Box::pin(async move {
            Ok(role.map(|role| Account {
                id: Uuid::nil(),
                role,
                device: Uuid::nil(),
            }))
        })
    }
}

/// The server with one more part, without a database: nothing connects until a handler asks.
pub fn server(part: Part, sign_in: Arc<dyn SignIn>) -> Router {
    let app = App {
        database: PgPoolOptions::new()
            .connect_lazy_with(PgConnectOptions::new_without_pgpass().socket("/nowhere")),
        history: Uuid::nil(),
        login: None,
        music: None,
    };
    let mut parts = parts::all();
    parts.push(part);
    melodie_server::http::router(app, parts, sign_in)
}

pub struct Answer {
    pub status: StatusCode,
    pub headers: axum::http::HeaderMap,
    pub body: String,
}

impl Answer {
    pub fn json(&self) -> Value {
        serde_json::from_str(&self.body).unwrap_or_else(|_| panic!("not JSON: {:?}", self.body))
    }

    /// An error in the form of the protocol, with this status and this code.
    #[track_caller]
    pub fn is_problem(&self, status: u16, code: &str) {
        assert_eq!(
            (self.status.as_u16(), self.body.contains(code)),
            (status, true),
            "expected {status} {code}, got {} {:?}",
            self.status,
            self.body
        );
        assert_eq!(self.headers["content-type"], "application/problem+json");
        let problem = self.json();
        assert_eq!(problem["code"], code);
        assert_eq!(problem["status"], status);
        assert!(problem["title"].is_string());
    }
}

pub async fn ask(server: &Router, request: Request<Body>) -> Answer {
    let response = server.clone().oneshot(request).await.unwrap();
    let (parts, body) = response.into_parts();
    let body = body.collect().await.unwrap().to_bytes();
    Answer {
        status: parts.status,
        headers: parts.headers,
        body: String::from_utf8(body.to_vec()).unwrap(),
    }
}

/// A request by an invented account: `admin`, `listener`, or nobody.
pub fn from(account: Option<&str>, method: &str, address: &str) -> Request<Body> {
    let request = Request::builder().method(method).uri(address);
    match account {
        Some(role) => request.header(DOOR, role),
        None => request,
    }
    .body(Body::empty())
    .unwrap()
}
