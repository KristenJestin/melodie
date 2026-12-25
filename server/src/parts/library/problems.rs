//! What an `admin` has to know of the music folder: it is not whole, files are missing, cannot be read, or are
//! probably there twice.

use axum::Json;
use axum::extract::State;
use axum::http::StatusCode;
use serde::{Deserialize, Serialize};
use sqlx::Row;
use sqlx::postgres::PgRow;
use utoipa::ToSchema;
use uuid::Uuid;

use super::scan::ask_for_scan;
use crate::parts::App;
use crate::problem::Problem;

/// The most entries of a list. Its total counts them all.
const MOST: i64 = 500;

/// Why a file was not read. The names are kept in the database.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum Reason {
    /// What it holds is not what its name says, or is broken. A sound that takes more memory than what is accepted
    /// too: `ffmpeg` does not say which. Read again once it changes.
    Damaged,
    /// Reading its tags takes more memory or more time than what is accepted, or its sound more time. Read again
    /// once it changes.
    TooLarge,
    /// The system does not give it: its rights, the disk, or no memory left. Tried again at each scan. A new or
    /// changed file whose sound is needed to know which track it is waits until then.
    Refused,
    /// Music of a format that is not read.
    Unsupported,
    /// A link that leaves the music folder, or that leads nowhere: links are not followed.
    Link,
    /// A folder that cannot be listed. What was known of its files is kept.
    Folder,
}

impl Reason {
    const ALL: [Reason; 6] = [
        Reason::Damaged,
        Reason::TooLarge,
        Reason::Refused,
        Reason::Unsupported,
        Reason::Link,
        Reason::Folder,
    ];

    pub fn name(self) -> &'static str {
        match self {
            Reason::Damaged => "damaged",
            Reason::TooLarge => "too_large",
            Reason::Refused => "refused",
            Reason::Unsupported => "unsupported",
            Reason::Link => "link",
            Reason::Folder => "folder",
        }
    }

    pub fn named(name: &str) -> Result<Reason, sqlx::Error> {
        let mut reasons = Reason::ALL.into_iter();
        reasons
            .find(|reason| reason.name() == name)
            .ok_or_else(|| sqlx::Error::Decode("an unknown reason".into()))
    }
}

#[derive(Serialize, ToSchema)]
pub struct Problems {
    /// Null when the folder is whole. Else the scans change nothing, until it is whole again or an `admin`
    /// confirms it.
    folder: Option<Folder>,
    missing: Missing,
    unreadable: Unreadable,
    duplicates: Duplicates,
    undecided: Undecided,
}

#[derive(Serialize, ToSchema)]
#[serde(rename_all = "snake_case")]
enum FolderState {
    Absent,
    Empty,
    /// More than 20 % of its files are gone.
    Incomplete,
}

#[derive(Serialize, ToSchema)]
struct Folder {
    state: FolderState,
    /// Files gone, of how many known.
    gone: i32,
    known: i32,
    /// In milliseconds since 1970.
    since: i64,
    /// An `admin` accepted it.
    confirmed: bool,
}

#[derive(Serialize, ToSchema)]
struct Missing {
    total: i64,
    /// 500 at most.
    files: Vec<MissingFile>,
}

#[derive(Serialize, ToSchema)]
struct MissingFile {
    /// From the music folder.
    path: String,
    /// Null when it was never read.
    track: Option<Uuid>,
    /// In milliseconds since 1970.
    since: i64,
}

#[derive(Serialize, ToSchema)]
struct Unreadable {
    total: i64,
    /// 500 at most.
    files: Vec<UnreadableFile>,
}

#[derive(Serialize, ToSchema)]
struct UnreadableFile {
    /// From the music folder.
    path: String,
    reason: Reason,
}

#[derive(Serialize, ToSchema)]
struct Duplicates {
    total: i64,
    /// Files that are probably the same track. 500 groups at most, of 100 files at most.
    groups: Vec<Vec<TrackFile>>,
}

#[derive(Serialize, ToSchema)]
struct TrackFile {
    /// From the music folder.
    path: String,
    track: Uuid,
}

/// The new files that could be one of those that are gone, when nothing says which. Each is a new track.
#[derive(Serialize, ToSchema)]
struct Undecided {
    total: i64,
    /// 500 at most.
    files: Vec<UndecidedFile>,
}

#[derive(Serialize, ToSchema)]
struct UndecidedFile {
    /// From the music folder.
    path: String,
    /// Null while it cannot be read.
    track: Option<Uuid>,
    /// Those that it could be and that are still missing, 10 at most.
    candidates: Vec<TrackFile>,
}

/// A name that is not UTF-8 is shown as well as it can be.
fn shown(path: Vec<u8>) -> String {
    String::from_utf8_lossy(&path).into_owned()
}

fn total(rows: &[PgRow]) -> Result<i64, sqlx::Error> {
    rows.first().map_or(Ok(0), |row| row.try_get("total"))
}

pub fn unavailable(error: sqlx::Error) -> Problem {
    tracing::warn!(%error, "the library cannot be read or changed");
    Problem::UNAVAILABLE
}

/// What is wrong with the music folder.
#[utoipa::path(
    get,
    path = "/v1/admin/problems",
    operation_id = "problems",
    security(("account" = ["admin"])),
    responses((status = 200, description = "The problems", body = Problems))
)]
pub async fn list(State(app): State<App>) -> Result<Json<Problems>, Problem> {
    let problems = async {
        Ok(Problems {
            folder: folder(&app).await?,
            missing: missing(&app).await?,
            unreadable: unreadable(&app).await?,
            duplicates: duplicates(&app).await?,
            undecided: undecided(&app).await?,
        })
    };
    problems.await.map(Json).map_err(unavailable)
}

async fn folder(app: &App) -> Result<Option<Folder>, sqlx::Error> {
    let row = sqlx::query(
        "select state, gone, known, (extract(epoch from began_at) * 1000)::bigint as since,
                coalesce(gone <= confirmed, false) as confirmed
         from folder_alerts where ended_at is null",
    )
    .fetch_optional(&app.database)
    .await?;
    row.map(|row| {
        Ok(Folder {
            state: match row.try_get("state")? {
                "absent" => FolderState::Absent,
                "empty" => FolderState::Empty,
                _ => FolderState::Incomplete,
            },
            gone: row.try_get("gone")?,
            known: row.try_get("known")?,
            since: row.try_get("since")?,
            confirmed: row.try_get("confirmed")?,
        })
    })
    .transpose()
}

async fn missing(app: &App) -> Result<Missing, sqlx::Error> {
    let rows = sqlx::query(
        "select path, tracks.id as track, (extract(epoch from missing_since) * 1000)::bigint as since,
                count(*) over () as total
         from files left join tracks on tracks.file = files.id
         where missing_since is not null
         order by path limit $1",
    )
    .bind(MOST)
    .fetch_all(&app.database)
    .await?;
    let total = total(&rows)?;
    let files = rows.into_iter().map(|row| {
        Ok(MissingFile {
            path: shown(row.try_get("path")?),
            track: row.try_get("track")?,
            since: row.try_get("since")?,
        })
    });
    let files = files.collect::<Result<_, sqlx::Error>>()?;
    Ok(Missing { total, files })
}

async fn unreadable(app: &App) -> Result<Unreadable, sqlx::Error> {
    let rows = sqlx::query(
        "select path, reason, count(*) over () as total
         from (
             select path, coalesce(problem, hash_problem) as reason
             from files where coalesce(problem, hash_problem) is not null and missing_since is null
                 and not exists (select from left_out where left_out.path = files.path)
             union all
             select path, reason from left_out
         ) unreadable
         order by path limit $1",
    )
    .bind(MOST)
    .fetch_all(&app.database)
    .await?;
    let total = total(&rows)?;
    let files = rows.into_iter().map(|row| {
        Ok(UnreadableFile {
            path: shown(row.try_get("path")?),
            reason: Reason::named(row.try_get("reason")?)?,
        })
    });
    let files = files.collect::<Result<_, sqlx::Error>>()?;
    Ok(Unreadable { total, files })
}

/// The same place on the same release, by its MusicBrainz id; else the same words on an album of the same name.
/// The same recording on an album and on a compilation is not one.
async fn duplicates(app: &App) -> Result<Duplicates, sqlx::Error> {
    let rows = sqlx::query(
        "with named as (
             select tracks.id, files.path,
                    case when release_track is not null then release_track::text
                         when albums.id is not null then jsonb_build_array(
                             lower(tracks.title), lower(tracks.artist), lower(albums.title), disc, number
                         )::text end as name
             from tracks join files on files.id = tracks.file left join albums on albums.id = tracks.album
             where missing_since is null
         )
         select (array_agg(path order by path))[1:100] as paths, (array_agg(id order by path))[1:100] as tracks,
                count(*) over () as total
         from named where name is not null
         group by name having count(*) > 1
         order by min(encode(path, 'hex')) limit $1",
    )
    .bind(MOST)
    .fetch_all(&app.database)
    .await?;
    let total = total(&rows)?;
    let groups = rows.iter().map(track_files);
    let groups = groups.collect::<Result<_, sqlx::Error>>()?;
    Ok(Duplicates { total, groups })
}

fn track_files(row: &PgRow) -> Result<Vec<TrackFile>, sqlx::Error> {
    let paths: Vec<Vec<u8>> = row.try_get("paths")?;
    let tracks: Vec<Uuid> = row.try_get("tracks")?;
    let files = paths.into_iter().zip(tracks);
    Ok(files
        .map(|(path, track)| TrackFile {
            path: shown(path),
            track,
        })
        .collect())
}

/// Over once the file is gone, or none of those it could be is.
async fn undecided(app: &App) -> Result<Undecided, sqlx::Error> {
    let rows = sqlx::query(
        "select files.path, (select id from tracks where file = files.id) as track,
                array_agg(gone.path order by gone.path) as paths,
                array_agg(tracks.id order by gone.path) as tracks, count(*) over () as total
         from undecided
         join files on files.id = undecided.file
         join files gone on gone.id = undecided.candidate
         join tracks on tracks.file = gone.id
         where files.missing_since is null and gone.missing_since is not null
         group by files.id order by files.path limit $1",
    )
    .bind(MOST)
    .fetch_all(&app.database)
    .await?;
    let total = total(&rows)?;
    let files = rows.iter().map(|row| {
        Ok(UndecidedFile {
            path: shown(row.try_get("path")?),
            track: row.try_get("track")?,
            candidates: track_files(row)?,
        })
    });
    let files = files.collect::<Result<_, sqlx::Error>>()?;
    Ok(Undecided { total, files })
}

/// How many files gone are accepted: what `folder.gone` said. If more are gone by then, nothing is changed.
#[derive(Deserialize, ToSchema)]
pub struct Confirmed {
    gone: i32,
}

/// Accepts that files are gone from the music folder, and asks for a scan, which marks them missing. Nothing is
/// deleted.
#[utoipa::path(
    post,
    path = "/v1/admin/scan/confirm",
    operation_id = "confirm_scan",
    security(("account" = ["admin"])),
    request_body = Confirmed,
    responses(
        (status = 204, description = "The next scan accepts it"),
        (status = 404, description = "The folder is whole, or none is configured", body = Problem, content_type = "application/problem+json"),
    )
)]
pub async fn confirm(
    State(app): State<App>,
    Json(confirmed): Json<Confirmed>,
) -> Result<StatusCode, Problem> {
    if app.music.is_none() {
        return Err(Problem::NOT_FOUND);
    }
    let accepted = async {
        let mut change = app.database.begin().await?;
        let open = sqlx::query("update folder_alerts set confirmed = $1 where ended_at is null")
            .bind(confirmed.gone)
            .execute(&mut *change)
            .await?;
        if open.rows_affected() == 0 {
            return Ok(false);
        }
        ask_for_scan(&mut change).await?;
        change.commit().await?;
        Ok(true)
    };
    match accepted.await.map_err(unavailable)? {
        true => Ok(StatusCode::NO_CONTENT),
        false => Err(Problem::NOT_FOUND),
    }
}
