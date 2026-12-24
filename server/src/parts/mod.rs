//! The parts of the server. Each has its module, with its routes and its migrations; a new one is added
//! to `all`.

pub mod jobs;
pub mod library;
pub mod sign_in;
pub mod status;

use sqlx::PgPool;
use sqlx::migrate::Migration;
use utoipa_axum::router::OpenApiRouter;
use uuid::Uuid;

/// What every handler can ask for, with `State<App>`.
#[derive(Debug, Clone)]
pub struct App {
    pub database: PgPool,
    /// The id of this server's past: a restore changes it.
    pub history: Uuid,
}

#[derive(Default)]
pub struct Part {
    /// Closed until each says who may call it, see `access`.
    pub routes: OpenApiRouter<App>,
    pub migrations: Vec<Migration>,
}

pub fn all() -> Vec<Part> {
    vec![
        status::part(),
        sign_in::part(),
        jobs::part(),
        library::part(),
    ]
}
