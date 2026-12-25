//! What the server says of itself, without a sign-in.

use std::time::Duration;

use axum::Json;
use axum::extract::State;
use axum::http::StatusCode;
use serde::Serialize;
use utoipa::ToSchema;
use utoipa_axum::router::OpenApiRouter;
use utoipa_axum::routes;
use uuid::Uuid;

use super::{App, Part};
use crate::database::migration;
use crate::problem::Problem;

/// The version of the program, given by the build.
pub const VERSION: &str = match option_env!("MELODIE_VERSION") {
    Some(version) => version,
    None => "0.0.0-dev",
};
/// The version of the protocol: a new field, message or operation raises the minor.
pub const API: &str = "1.0";
/// The oldest application this server still answers.
const MIN_CLIENT: &str = "2.0.0";

pub fn part() -> Part {
    Part {
        routes: OpenApiRouter::new()
            .routes(routes!(healthz))
            .routes(routes!(readyz))
            .routes(routes!(info)),
        migrations: vec![migration(
            20261224120000,
            "server",
            include_str!("migrations/20261224120000_server.sql"),
        )],
        ..Part::default()
    }
}

/// Alive.
#[utoipa::path(get, path = "/healthz", security(()), responses((status = 200, description = "The server runs")))]
async fn healthz() -> StatusCode {
    StatusCode::OK
}

/// Able to answer: the database does.
#[utoipa::path(
    get,
    path = "/readyz",
    security(()),
    responses(
        (status = 200, description = "The server can answer"),
        (status = 503, description = "The database does not answer", body = Problem, content_type = "application/problem+json"),
    )
)]
async fn readyz(State(app): State<App>) -> Result<StatusCode, Problem> {
    let asked = sqlx::query("select history from server").fetch_one(&app.database);
    match tokio::time::timeout(Duration::from_secs(5), asked).await {
        Ok(Ok(_)) => Ok(StatusCode::OK),
        Ok(Err(error)) => {
            tracing::warn!(%error, "the database does not answer");
            Err(Problem::UNAVAILABLE)
        }
        Err(_) => {
            tracing::warn!("the database has not answered for 5 s");
            Err(Problem::UNAVAILABLE)
        }
    }
}

#[derive(Serialize, ToSchema)]
struct Info {
    version: &'static str,
    /// The version of the protocol, `major.minor`.
    api: &'static str,
    /// An application older than this one has to be updated.
    min_client: &'static str,
    /// The id of this server's past: another one after a restore.
    history: Uuid,
    /// Where to sign in. Null while no provider is configured.
    login: Option<Login>,
}

#[derive(Serialize, ToSchema)]
struct Login {
    issuer: String,
    client_id: String,
}

/// Which server this is, and where to sign in.
#[utoipa::path(get, path = "/v1/info", security(()), responses((status = 200, description = "The server", body = Info)))]
async fn info(State(app): State<App>) -> Json<Info> {
    let login = app.login.as_deref().map(|provider| Login {
        issuer: provider.login.issuer.clone(),
        client_id: provider.login.client.clone(),
    });
    Json(Info {
        version: VERSION,
        api: API,
        min_client: MIN_CLIENT,
        history: app.history,
        login,
    })
}
