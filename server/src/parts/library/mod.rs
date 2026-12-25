//! The music: its files, its tracks, its albums. The scan reads the music folder, and never writes in it.

mod folder;
mod hashes;
mod problems;
pub mod reader;
mod recognise;
mod save;
mod scan;
pub mod sound;
mod tags;

use std::time::Duration;

use axum::extract::State;
use axum::http::StatusCode;
use utoipa_axum::router::OpenApiRouter;
use utoipa_axum::routes;

use super::jobs::Kind;
use super::{App, Part};
use crate::database::migration;
use crate::problem::Problem;

use hashes::HashAudio;
pub use scan::{Scan, ask_for_scan};

const HOUR: Duration = Duration::from_secs(60 * 60);

pub fn part() -> Part {
    Part {
        routes: OpenApiRouter::new()
            .routes(routes!(scan_now))
            .routes(routes!(problems::confirm))
            .routes(routes!(problems::list)),
        migrations: vec![
            migration(
                20261225120000,
                "library",
                include_str!("migrations/20261225120000_library.sql"),
            ),
            migration(
                20261225180000,
                "track_identity",
                include_str!("migrations/20261225180000_track_identity.sql"),
            ),
        ],
        jobs: vec![
            Kind::every(HOUR, &Scan::default()),
            Kind::of::<HashAudio>(),
        ],
    }
}

/// Asks for a scan of the music folder. During one, it is one more pass at its end, however many ask.
#[utoipa::path(
    post,
    path = "/v1/admin/scan",
    operation_id = "scan",
    security(("account" = ["admin"])),
    responses(
        (status = 204, description = "It is asked for: follow it in the jobs"),
        (status = 404, description = "No music folder is configured", body = Problem, content_type = "application/problem+json"),
    )
)]
async fn scan_now(State(app): State<App>) -> Result<StatusCode, Problem> {
    if app.music.is_none() {
        return Err(Problem::NOT_FOUND);
    }
    let asked = async {
        let mut change = app.database.begin().await?;
        ask_for_scan(&mut change).await?;
        change.commit().await
    };
    asked.await.map_err(problems::unavailable)?;
    Ok(StatusCode::NO_CONTENT)
}
