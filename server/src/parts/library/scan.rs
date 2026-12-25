//! The scan of the music folder: one pass for each job. It lists everything and checks that the folder is whole,
//! then reads the new and the changed files by batches, and marks the missing ones last.
//!
//! What is left to do is what differs between the folder and the database: a pass that was cut begins again by
//! the list, and does not open again what it already saved. No file is ever opened for writing.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use sqlx::{PgConnection, PgPool, Row};
use uuid::Uuid;

use super::folder::{Found, Root, Stamp, Walk, from_bytes};
use super::problems::Reason;
use super::reader::Reader;
use super::save::save;
use super::tags::{self, Failed, METHOD};
use crate::parts::App;
use crate::parts::jobs::{self, Batch, Failure, Job, Queue};

/// The most files in a batch. It is saved with fewer after this time, as a stop waits for its end, or once they
/// say this much, in bytes: PostgreSQL takes 256 MB at once at most.
const AT_ONCE: usize = 200;
const SLICE: Duration = Duration::from_secs(3);
const LARGEST_BATCH: usize = 16 << 20;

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
    Reading(Box<Plan>),
}

/// What a pass has to do, once the folder is listed.
struct Plan {
    /// `None`: it is not there, and an `admin` accepted it.
    root: Option<Root>,
    reader: Reader,
    /// Known and not already missing, before this pass.
    present: usize,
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
                match Walk::start(&music.folder) {
                    Some(walk) => self.step = Step::Listing(walk),
                    None => match plan(&app.database, None, &music.reader).await? {
                        Some(plan) => self.step = Step::Reading(Box::new(plan)),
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
                let Some(plan) = plan(&app.database, Some(walk), &music.reader).await? else {
                    return Ok(Batch::Done);
                };
                let total = plan.to_read.len() as u32;
                self.step = Step::Reading(Box::new(plan));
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
    async fn read(&mut self, database: &PgPool) -> Result<(), Failure> {
        let Some(root) = &self.root else {
            return Ok(());
        };
        let started = Instant::now();
        let mut size = 0;
        let mut read = Vec::new();
        for found in &self.to_read[self.taken..] {
            self.taken += 1;
            let mut found = found.clone();
            let reading = if found.supported {
                let (reading, bytes) = self.reader.read(&root.path.join(&found.path)).await?;
                size += bytes;
                reading
            } else {
                Err(Failed::Because(Reason::Unsupported))
            };
            let reading = match reading {
                Ok(mut reading) => {
                    if let Some((path, _)) = &found.lyrics {
                        match tags::read_lyrics(&root.path.join(path)) {
                            Ok(words) => reading.lyrics = words.or(reading.lyrics),
                            // Kept as if there was none: the next scan sees one, and tries again.
                            Err(_) => {
                                self.left_out.push((path.clone(), Reason::Refused));
                                found.lyrics = None;
                            }
                        }
                    }
                    Ok(reading)
                }
                Err(Failed::Because(reason)) => {
                    self.unreadable += 1;
                    Err(reason)
                }
                Err(Failed::Gone) => continue,
            };
            read.push((found, reading));
            if is_full(read.len(), size, started.elapsed()) {
                break;
            }
        }
        Ok(save(database, read).await?)
    }

    async fn finish(&self, database: &PgPool) -> Result<(), sqlx::Error> {
        // The disk may have gone away while the tags were read.
        if self
            .root
            .as_ref()
            .is_some_and(|root| !root.is_still_there())
        {
            let present = self.present as i32;
            is_whole(database, Some("absent"), present, present, false).await?;
            return Ok(());
        }
        let mut change = database.begin().await?;
        sqlx::query("update files set missing_since = null where id = any($1)")
            .bind(&self.back)
            .execute(&mut *change)
            .await?;
        sqlx::query("update files set missing_since = now() where id = any($1)")
            .bind(&self.gone)
            .execute(&mut *change)
            .await?;
        save_left_out(&mut change, &self.left_out).await?;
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

/// In place of those of the last scan.
async fn save_left_out(
    change: &mut PgConnection,
    left_out: &[(PathBuf, Reason)],
) -> Result<(), sqlx::Error> {
    sqlx::query("delete from left_out")
        .execute(&mut *change)
        .await?;
    let (paths, reasons): (Vec<Vec<u8>>, Vec<&str>) = left_out
        .iter()
        .map(|(path, reason)| (path.as_os_str().as_encoded_bytes().to_vec(), reason.name()))
        .unzip();
    sqlx::query("insert into left_out select * from unnest($1::bytea[], $2::text[])")
        .bind(paths)
        .bind(reasons)
        .execute(&mut *change)
        .await?;
    Ok(())
}

fn is_full(files: usize, bytes: usize, elapsed: Duration) -> bool {
    files >= AT_ONCE || bytes >= LARGEST_BATCH || elapsed > SLICE
}

/// Compares the folder with the database. `None`: the folder is not whole, this pass changes nothing.
async fn plan(
    database: &PgPool,
    walk: Option<Walk>,
    reader: &Path,
) -> Result<Option<Plan>, sqlx::Error> {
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

    let there = walk.as_ref().filter(|walk| walk.root.is_still_there());
    let left_out = there.map(|walk| walk.left_out.clone());
    let (root, found, closed) = match walk.filter(Walk::is_good) {
        Some(walk) => (Some(walk.root), walk.found, walk.closed),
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
    let absent = known.into_iter().filter(|(_, file)| !file.missing);
    let (hidden, gone): (Vec<_>, Vec<_>) = absent.partition(|(path, _)| unseen(path));
    let gone: Vec<Uuid> = gone.into_iter().map(|(_, file)| file.id).collect();

    let state = if root.is_none() {
        Some("absent")
    } else if files == 0 {
        Some("empty")
    } else if gone.len() * 5 > present {
        Some("incomplete")
    } else {
        None
    };
    let (count, of) = (gone.len() as i32, present as i32);
    if !is_whole(database, state, count, of, !hidden.is_empty()).await? {
        // What this pass met is said all the same: a folder that cannot be listed may be what holds the alert.
        if let Some(left_out) = left_out {
            let mut change = database.begin().await?;
            save_left_out(&mut change, &left_out).await?;
            change.commit().await?;
        }
        return Ok(None);
    }
    Ok(Some(Plan {
        root,
        reader: Reader::new(reader.to_owned()),
        present,
        files,
        to_read,
        taken: 0,
        unreadable: 0,
        back,
        gone,
        left_out: left_out.unwrap_or_default(),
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
///
/// `unsure`: files that were there are in a folder that cannot be listed. That does not begin an alert, and does
/// not end one: the folder is then `incomplete`, even with no file gone.
async fn is_whole(
    database: &PgPool,
    state: Option<&'static str>,
    gone: i32,
    known: i32,
    unsure: bool,
) -> Result<bool, sqlx::Error> {
    let mut change = database.begin().await?;
    let open: Option<(i64, Option<i32>)> =
        sqlx::query_as("select id, confirmed from folder_alerts where ended_at is null for update")
            .fetch_optional(&mut *change)
            .await?;
    let state = state.or((unsure && open.is_some()).then_some("incomplete"));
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
        (Some(state), Some((id, confirmed))) => {
            sqlx::query("update folder_alerts set state = $2, gone = $3, known = $4 where id = $1")
                .bind(id)
                .bind(state)
                .bind(gone)
                .bind(known)
                .execute(&mut *change)
                .await?;
            confirmed.is_some_and(|most| gone <= most)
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_batch_ends_by_its_files_its_size_or_its_time() {
        let second = Duration::from_secs(1);
        assert!(!is_full(AT_ONCE - 1, LARGEST_BATCH - 1, second));
        assert!(is_full(AT_ONCE, 0, second));
        assert!(is_full(1, LARGEST_BATCH, second));
        assert!(is_full(1, 0, SLICE + second));
    }
}
