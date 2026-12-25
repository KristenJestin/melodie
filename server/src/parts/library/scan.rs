//! The scan of the music folder: one pass for each job. It lists everything and checks that the folder is whole,
//! then reads the new and the changed files by batches, and marks the missing ones last.
//!
//! What is left to do is what differs between the folder and the database: a pass that was cut begins again by
//! the list, and does not open again what it already saved. No file is ever opened for writing.

use std::collections::HashMap;
use std::path::PathBuf;
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use sqlx::{PgConnection, PgPool, Row};
use uuid::Uuid;

use super::folder::{Found, Stamp, Walk, from_bytes};
use super::problems::Reason;
use super::save::save;
use super::tags::{self, Failed, METHOD};
use crate::parts::App;
use crate::parts::jobs::{self, Batch, Failure, Job, Queue};

/// The most files in a batch, and the time after which it is saved with fewer: a stop waits for its end.
const AT_ONCE: usize = 200;
const SLICE: Duration = Duration::from_secs(3);

#[derive(Default, Serialize, Deserialize)]
pub struct Scan {
    #[serde(skip)]
    step: Step,
}

#[derive(Default)]
enum Step {
    #[default]
    Beginning,
    Listing(Walk),
    Reading(Plan),
}

/// What a pass has to do, once the folder is listed.
struct Plan {
    root: PathBuf,
    /// Listed in all, for the log.
    files: usize,
    to_read: Vec<Found>,
    /// How many of them were taken.
    taken: usize,
    unreadable: usize,
    /// As they were, and marked missing until now.
    back: Vec<Uuid>,
    gone: Vec<Uuid>,
    left_out: Vec<(PathBuf, Reason)>,
}

impl Job for Scan {
    const NAME: &'static str = "scan";
    const QUEUE: Queue = Queue::Scan;

    async fn batch(&mut self, app: &App) -> Result<Batch, Failure> {
        let Some(music) = &app.music else {
            return Ok(Batch::Done);
        };
        match &mut self.step {
            Step::Beginning => {
                // From here on, whoever asks for a scan changed the folder after this one looked at it.
                sqlx::query("update scan set asked = null")
                    .execute(&app.database)
                    .await?;
                match Walk::start(music) {
                    Some(walk) => self.step = Step::Listing(walk),
                    None => match plan(&app.database, None).await? {
                        Some(plan) => self.step = Step::Reading(plan),
                        None => return Ok(Batch::Done),
                    },
                }
                Ok(Batch::More {
                    done: 0,
                    total: None,
                })
            }
            Step::Listing(walk) => {
                let started = Instant::now();
                while walk.step() {
                    if started.elapsed() > SLICE {
                        return Ok(Batch::More {
                            done: walk.found.len() as u32,
                            total: None,
                        });
                    }
                }
                let Step::Listing(walk) = std::mem::take(&mut self.step) else {
                    unreachable!("it is the step of this branch");
                };
                let Some(plan) = plan(&app.database, Some(walk)).await? else {
                    return Ok(Batch::Done);
                };
                let total = plan.to_read.len() as u32;
                self.step = Step::Reading(plan);
                Ok(Batch::More {
                    done: 0,
                    total: Some(total),
                })
            }
            Step::Reading(plan) if plan.taken < plan.to_read.len() => {
                plan.read(&app.database).await?;
                Ok(Batch::More {
                    done: plan.taken as u32,
                    total: Some(plan.to_read.len() as u32),
                })
            }
            Step::Reading(plan) => {
                plan.finish(&app.database).await?;
                Ok(Batch::Done)
            }
        }
    }
}

impl Plan {
    async fn read(&mut self, database: &PgPool) -> Result<(), sqlx::Error> {
        let started = Instant::now();
        let mut read = Vec::new();
        for found in self.to_read[self.taken..].iter().take(AT_ONCE) {
            self.taken += 1;
            let reading = if found.supported {
                tags::read(&self.root.join(&found.path))
            } else {
                Err(Failed::Because(Reason::Unsupported))
            };
            let reading = match reading {
                Ok(mut reading) => {
                    let beside = found.lyrics.as_ref();
                    let words =
                        beside.and_then(|(path, _)| tags::read_lyrics(&self.root.join(path)));
                    reading.lyrics = words.or(reading.lyrics);
                    Ok(reading)
                }
                Err(Failed::Because(reason)) => {
                    self.unreadable += 1;
                    Err(reason)
                }
                Err(Failed::Gone) => continue,
            };
            read.push((found.clone(), reading));
            if started.elapsed() > SLICE {
                break;
            }
        }
        save(database, read).await
    }

    async fn finish(&self, database: &PgPool) -> Result<(), sqlx::Error> {
        let mut change = database.begin().await?;
        sqlx::query("update files set missing_since = null where id = any($1)")
            .bind(&self.back)
            .execute(&mut *change)
            .await?;
        sqlx::query("update files set missing_since = now() where id = any($1)")
            .bind(&self.gone)
            .execute(&mut *change)
            .await?;
        sqlx::query("delete from left_out")
            .execute(&mut *change)
            .await?;
        let (paths, reasons): (Vec<Vec<u8>>, Vec<&str>) = self
            .left_out
            .iter()
            .map(|(path, reason)| (path.as_os_str().as_encoded_bytes().to_vec(), reason.name()))
            .unzip();
        sqlx::query("insert into left_out select * from unnest($1::bytea[], $2::text[])")
            .bind(paths)
            .bind(reasons)
            .execute(&mut *change)
            .await?;
        // What was missing from it was accepted, or this pass would not be here.
        sqlx::query(
            "update folder_alerts set ended_at = now() where ended_at is null and state = 'incomplete'",
        )
        .execute(&mut *change)
        .await?;
        change.commit().await?;
        tracing::info!(
            files = self.files,
            read = self.to_read.len(),
            unreadable = self.unreadable,
            missing = self.gone.len(),
            back = self.back.len(),
            "the music folder is scanned"
        );
        Ok(())
    }
}

/// Compares the folder with the database. `None`: the folder is not whole, this pass changes nothing.
async fn plan(database: &PgPool, walk: Option<Walk>) -> Result<Option<Plan>, sqlx::Error> {
    let rows = sqlx::query(
        "select id, path, size, modified, lyrics_size, lyrics_modified, method,
                coalesce(problem = 'refused', false) as again, missing_since is not null as missing
         from files",
    )
    .fetch_all(database)
    .await?;
    let mut known = HashMap::with_capacity(rows.len());
    let mut present = 0;
    for row in rows {
        let file = Known::read(&row)?;
        present += usize::from(!file.missing);
        known.insert(from_bytes(row.try_get("path")?), file);
    }

    let absent = walk.is_none();
    let (root, found, left_out, closed) = match walk {
        Some(walk) => (walk.root, walk.found, walk.left_out, walk.closed),
        None => Default::default(),
    };
    let files = found.len();
    let mut to_read = Vec::new();
    let mut back = Vec::new();
    for file in found {
        match known.remove(&file.path) {
            Some(known) if known.is(&file) => {
                if known.missing {
                    back.push(known.id);
                }
            }
            _ => to_read.push(file),
        }
    }
    let unseen = |path: &PathBuf| path.ancestors().any(|folder| closed.contains(folder));
    let gone: Vec<Uuid> = known
        .into_iter()
        .filter(|(path, file)| !file.missing && !unseen(path))
        .map(|(_, file)| file.id)
        .collect();

    let state = if absent {
        Some("absent")
    } else if files == 0 && closed.is_empty() {
        Some("empty")
    } else if gone.len() * 5 > present {
        Some("incomplete")
    } else {
        None
    };
    if !is_whole(database, state, gone.len() as i32, present as i32).await? {
        return Ok(None);
    }
    Ok(Some(Plan {
        root,
        files,
        to_read,
        taken: 0,
        unreadable: 0,
        back,
        gone,
        left_out,
    }))
}

/// A file as the database knows it.
struct Known {
    id: Uuid,
    stamp: Stamp,
    lyrics: Option<Stamp>,
    /// Whether it was read by this version, and not refused by the system: that can change without the file.
    settled: bool,
    missing: bool,
}

impl Known {
    fn read(row: &sqlx::postgres::PgRow) -> Result<Known, sqlx::Error> {
        let lyrics: (Option<i64>, Option<i64>) =
            (row.try_get("lyrics_size")?, row.try_get("lyrics_modified")?);
        Ok(Known {
            id: row.try_get("id")?,
            stamp: Stamp {
                size: row.try_get("size")?,
                modified: row.try_get("modified")?,
            },
            lyrics: lyrics
                .0
                .zip(lyrics.1)
                .map(|(size, modified)| Stamp { size, modified }),
            settled: row.try_get::<i32, _>("method")? == METHOD
                && !row.try_get::<bool, _>("again")?,
            missing: row.try_get("missing")?,
        })
    }

    /// Whether this file is still what was read.
    fn is(&self, found: &Found) -> bool {
        let lyrics = found.lyrics.as_ref().map(|(_, stamp)| *stamp);
        self.settled && self.stamp == found.stamp && self.lyrics == lyrics
    }
}

/// Whether the pass may go on: the folder is whole, or an `admin` accepted what is gone. Says it once when it
/// begins not to be, and once when it is over.
async fn is_whole(
    database: &PgPool,
    state: Option<&'static str>,
    gone: i32,
    known: i32,
) -> Result<bool, sqlx::Error> {
    let mut change = database.begin().await?;
    let open: Option<(i64, Option<i32>)> =
        sqlx::query_as("select id, confirmed from folder_alerts where ended_at is null for update")
            .fetch_optional(&mut *change)
            .await?;
    let whole = match (state, open) {
        (None, None) => true,
        (None, Some((id, _))) => {
            sqlx::query("update folder_alerts set ended_at = now() where id = $1")
                .bind(id)
                .execute(&mut *change)
                .await?;
            true
        }
        (Some(state), None) => {
            sqlx::query("insert into folder_alerts (state, gone, known) values ($1, $2, $3)")
                .bind(state)
                .bind(gone)
                .bind(known)
                .execute(&mut *change)
                .await?;
            false
        }
        (Some(_), Some((_, Some(confirmed)))) if gone <= confirmed => true,
        (Some(state), Some((id, _))) => {
            sqlx::query("update folder_alerts set state = $2, gone = $3, known = $4 where id = $1")
                .bind(id)
                .bind(state)
                .bind(gone)
                .bind(known)
                .execute(&mut *change)
                .await?;
            false
        }
    };
    change.commit().await?;
    match (state, open) {
        (Some(state), None) => tracing::warn!(
            state,
            gone,
            known,
            "the music folder is absent, empty or incomplete: nothing is changed"
        ),
        (None, Some(_)) => tracing::info!("the music folder is back"),
        _ => {}
    }
    Ok(whole)
}

/// Asks for a scan, in the transaction of the caller. During one, it is one more pass at its end, whoever
/// else asks: the row is locked, so two requests at the same instant come here one after the other.
pub async fn ask_for_scan(change: &mut PgConnection) -> Result<(), sqlx::Error> {
    let asked: Option<Uuid> = sqlx::query_scalar("select asked from scan for update")
        .fetch_one(&mut *change)
        .await?;
    // A job asked for and not begun: it will see what this request is about.
    if let Some(job) = asked
        && jobs::hurry(change, job).await?
    {
        return Ok(());
    }
    let job = jobs::push(change, &Scan::default()).await?;
    sqlx::query("update scan set asked = $1")
        .bind(job)
        .execute(&mut *change)
        .await?;
    Ok(())
}
