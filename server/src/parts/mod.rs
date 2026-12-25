//! The parts of the server. Each has its module, with its routes, its migrations and its jobs; a new one
//! is added to `all`.

pub mod jobs;
pub mod library;
pub mod sign_in;
pub mod status;

use std::sync::Arc;

use sqlx::PgPool;
use sqlx::migrate::Migration;
use utoipa_axum::router::OpenApiRouter;
use uuid::Uuid;

use crate::config::Music;

/// What every handler can ask for, with `State<App>`.
#[derive(Debug, Clone)]
pub struct App {
    pub database: PgPool,
    /// The id of this server's past: a restore changes it.
    pub history: Uuid,
    /// `None` while no login provider is configured: nobody signs in.
    pub login: Option<Arc<sign_in::Provider>>,
    /// The music folder. `None` while none is configured: there is nothing to scan.
    pub music: Option<Arc<Music>>,
}

#[derive(Default)]
pub struct Part {
    /// Closed until each says who may call it, see `access`.
    pub routes: OpenApiRouter<App>,
    pub migrations: Vec<Migration>,
    /// The background jobs it can run, see `jobs::Job`.
    pub jobs: Vec<jobs::Kind>,
}

pub fn all() -> Vec<Part> {
    vec![
        status::part(),
        sign_in::part(),
        jobs::part(),
        library::part(),
    ]
}
