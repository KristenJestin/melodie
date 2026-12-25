//! The scan of the music folder: one pass for each job. It lists everything, recognises the files that moved, checks
//! that the folder is whole, then reads the new and the changed files by batches, and marks the missing ones last.
//!
//! What is left to do is what differs between the folder and the database: a pass that was cut begins again by
//! the list, and does not open again what it already saved. No file is ever opened for writing.

use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use sqlx::{PgConnection, PgPool, Row};
use uuid::Uuid;

use super::folder::{Found, Root, Stamp, Walk, from_bytes};
use super::hashes::ask_for_hashes;
use super::problems::Reason;
use super::reader::Reader;
use super::recognise::{self, Arrival, Candidate, Ids, Kept, Verdict};
use super::save::save;
use super::sound;
use super::tags::{self, Failed, METHOD};
use crate::parts::App;
use crate::parts::jobs::{self, Batch, Failure, Job, Queue};

/// The most files in a batch. It is saved with fewer after this time, as a stop waits for its end, or once they
/// say this much, in bytes: PostgreSQL takes 256 MB at once at most.
const AT_ONCE: usize = 200;
const SLICE: Duration = Duration::from_secs(3);
const LARGEST_BATCH: usize = 16 << 20;
/// The most sounds refused in a pass: each can hold it for 30 s. The others that need theirs wait for the next one.
const MOST_REFUSED: usize = 10;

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
    Recognising(Box<Plan>),
    Reading(Box<Plan>),
}

/// What a pass has to do, once the folder is listed.
struct Plan {
    /// `None`: it is not there, and an `admin` accepted it.
    root: Option<Root>,
    /// Whether something is there, good or not.
    listed: bool,
    /// Files that were there are in a folder that cannot be listed.
    unsure: bool,
    /// The program that reads the files, and the one of its processes that reads the tags.
    program: PathBuf,
    reader: Reader,
    /// Known and not already missing, before this pass.
    present: usize,
    /// Listed in all, for the log.
    files: usize,
    /// The files to recognise, that nothing is known of yet, then all the others.
    waiting: Vec<Arrival>,
    arrivals: Vec<Arrival>,
    /// What they can be.
    candidates: Vec<Candidate>,
    /// Those of the arrivals whose sound is needed, in their order. `None` until all their tags are read.
    to_hash: Option<Vec<usize>>,
    /// How many sounds were refused.
    refused: usize,
    /// The files known at the path of an arrival whose tags could not be read: for the moment, or until it changes.
    /// They are perhaps still there, and no other is them; what could be one of the first waits.
    held: HashSet<Uuid>,
    unread: HashSet<Uuid>,
    /// Those that were already missing, before this pass.
    missing: HashSet<Uuid>,
    /// How many were recognised at another path, for the log.
    moved: usize,
    /// How many tracks go missing while another file has their path.
    replaced: usize,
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
                    None => {
                        let plan = plan(&app.database, None, &music.reader).await?;
                        return self.begin_reading(Box::new(plan), &app.database).await;
                    }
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
                let plan = Box::new(plan(&app.database, Some(walk), &music.reader).await?);
                if plan.candidates.is_empty() {
                    return self.begin_reading(plan, &app.database).await;
                }
                self.step = Step::Recognising(plan);
                Ok(Batch::More {
                    done: 0,
                    total: None,
                })
            }
            Step::Recognising(plan) => {
                if !plan.read_arrivals(&app.database).await? {
                    let done = plan.arrivals.len();
                    return Ok(Batch::More {
                        done: done as u32,
                        total: Some((done + plan.waiting.len()) as u32),
                    });
                }
                let Step::Recognising(plan) = std::mem::take(&mut self.step) else {
                    unreachable!("it is the step of this branch");
                };
                self.begin_reading(plan, &app.database).await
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

impl Scan {
    /// Nothing was changed until here. `Done` when nothing may be.
    async fn begin_reading(
        &mut self,
        mut plan: Box<Plan>,
        database: &PgPool,
    ) -> Result<Batch, Failure> {
        if !plan.begin(database).await? {
            return Ok(Batch::Done);
        }
        let total = plan.to_read.len() as u32;
        self.step = Step::Reading(plan);
        Ok(Batch::More {
            done: 0,
            total: Some(total),
        })
    }
}

impl Plan {
    /// Reads what tells which track an arrival is, one more batch of them. `true` when nothing more can be known.
    async fn read_arrivals(&mut self, database: &PgPool) -> Result<bool, Failure> {
        let Some(root) = &self.root else {
            return Ok(true);
        };
        let started = Instant::now();
        let mut read = Vec::new();
        while !is_full(read.len(), 0, started.elapsed()) {
            let Some(mut arrival) = self.waiting.pop() else {
                break;
            };
            let file = root.path.join(&arrival.found.path);
            if arrival.ids.is_none() {
                match self.reader.read(&file).await?.0 {
                    Ok(reading) => {
                        arrival.ids = Some(Ids {
                            recording: reading.recording,
                            release_track: reading.release_track,
                        });
                    }
                    Err(failed) => {
                        let for_now =
                            matches!(failed, Failed::Gone | Failed::Because(Reason::Refused));
                        let known = if for_now {
                            &mut self.held
                        } else {
                            &mut self.unread
                        };
                        known.extend(arrival.here);
                        // It is said once it is read with the others.
                        if let Failed::Because(_) = failed {
                            self.to_read.push(arrival.found);
                        }
                        continue;
                    }
                }
            }
            if arrival.here.is_some() && arrival.hash.is_none() && !arrival.late {
                hash(&self.program, &file, &mut arrival, &mut self.refused).await?;
            }
            read.push(Kept::of(&arrival));
            self.arrivals.push(arrival);
        }
        if !self.waiting.is_empty() || !read.is_empty() {
            recognise::keep(database, &read).await?;
            return Ok(false);
        }

        let to_hash = self.to_hash.get_or_insert_with(|| {
            self.candidates.retain(|it| !self.unread.contains(&it.id));
            for candidate in &mut self.candidates {
                candidate.held = self.held.contains(&candidate.id);
            }
            let mut to_hash = recognise::to_hash(&self.arrivals, &self.candidates);
            // Taken from the end, in the order of the arrivals.
            to_hash.reverse();
            to_hash
        });
        while !is_full(read.len(), 0, started.elapsed()) {
            let Some(at) = to_hash.pop() else {
                break;
            };
            let arrival = &mut self.arrivals[at];
            let file = root.path.join(&arrival.found.path);
            hash(&self.program, &file, arrival, &mut self.refused).await?;
            read.push(Kept::of(arrival));
        }
        let finished = to_hash.is_empty();
        recognise::keep(database, &read).await?;
        Ok(finished)
    }

    /// Says which files moved, checks that the folder is whole without them, and only then changes something.
    /// `false`: this pass may not.
    async fn begin(&mut self, database: &PgPool) -> Result<bool, sqlx::Error> {
        let recognising = !self.arrivals.is_empty() || !self.candidates.is_empty();
        // The disk may have gone away while the arrivals were read.
        if recognising && self.went_away(database).await? {
            return Ok(false);
        }
        let verdicts = recognise::recognise(&self.arrivals, &self.candidates);
        let mut there = HashSet::new();
        for (arrival, verdict) in self.arrivals.iter().zip(&verdicts) {
            if let Verdict::Is(at) = verdict {
                let id = self.candidates[*at].id;
                there.insert(id);
                self.moved += usize::from(arrival.here != Some(id));
            }
        }
        self.gone.retain(|id| !there.contains(id));
        for (arrival, verdict) in self.arrivals.iter().zip(&verdicts) {
            if *verdict == Verdict::Waits {
                if !arrival.changed {
                    let path = arrival.found.path.clone();
                    self.left_out.push((path, Reason::Refused));
                }
            } else if let Some(here) = arrival.here {
                let goes = !there.contains(&here) && !self.missing.contains(&here);
                self.replaced += usize::from(goes);
            }
        }
        let gone = self.gone.len() + self.replaced;

        let state = if self.root.is_none() {
            Some("absent")
        } else if self.files == 0 {
            Some("empty")
        } else if gone * 5 > self.present {
            Some("incomplete")
        } else {
            None
        };
        let (gone, known) = (gone as i32, self.present as i32);
        if !is_whole(database, state, gone, known, self.unsure).await? {
            // What this pass met is said all the same: a folder that cannot be listed may be what holds the alert.
            if self.listed {
                let mut change = database.begin().await?;
                save_left_out(&mut change, &self.left_out).await?;
                change.commit().await?;
            }
            return Ok(false);
        }
        if recognising {
            let mut change = database.begin().await?;
            recognise::settle(&mut change, &self.arrivals, &self.candidates, &verdicts).await?;
            change.commit().await?;
            let arrivals = std::mem::take(&mut self.arrivals).into_iter().zip(verdicts);
            let decided = arrivals.filter(|(_, verdict)| *verdict != Verdict::Waits);
            self.to_read.extend(decided.map(|(it, _)| it.found));
        }
        Ok(true)
    }

    /// Whether the folder that was listed is not there any more, which is then said.
    async fn went_away(&self, database: &PgPool) -> Result<bool, sqlx::Error> {
        let root = self.root.as_ref();
        if root.is_none_or(Root::is_still_there) {
            return Ok(false);
        }
        let present = self.present as i32;
        is_whole(database, Some("absent"), present, present, false).await?;
        Ok(true)
    }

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
        if self.went_away(database).await? {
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
        ask_for_hashes(&mut change).await?;
        change.commit().await?;
        tracing::info!(
            files = self.files,
            moved = self.moved,
            read = self.to_read.len(),
            unreadable = self.unreadable,
            missing = self.gone.len() + self.replaced,
            back = self.back.len(),
            "the music folder is scanned"
        );
        Ok(())
    }
}

/// Reads the sound of an arrival. Not once too many were refused: it is then as if it was.
async fn hash(
    program: &Path,
    file: &Path,
    arrival: &mut Arrival,
    refused: &mut usize,
) -> Result<(), Failure> {
    let hashed = if *refused < MOST_REFUSED {
        sound::hash(program, file, arrival.found.stamp).await?
    } else {
        Err(Failed::Because(Reason::Refused))
    };
    arrival.changed = matches!(hashed, Err(Failed::Gone));
    arrival.hash = Some(hashed.map_err(|failed| match failed {
        Failed::Gone => Reason::Refused,
        Failed::Because(reason) => reason,
    }));
    *refused += usize::from(!arrival.changed && matches!(arrival.hash, Some(Err(Reason::Refused))));
    Ok(())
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

/// Compares the folder with the database.
async fn plan(database: &PgPool, walk: Option<Walk>, program: &Path) -> Result<Plan, sqlx::Error> {
    let rows = sqlx::query(
        "select id, path, size, modified, lyrics_size, lyrics_modified, method,
                coalesce(problem = 'refused', false) as again, missing_since is not null as missing,
                identified, exists (select from tracks where file = files.id) as tracked
         from files where not replaced",
    )
    .fetch_all(database)
    .await?;
    let mut known = HashMap::with_capacity(rows.len());
    let mut present = 0;
    let mut missing = HashSet::new();
    for row in rows {
        let file = Known::read(&row)?;
        if file.missing {
            missing.insert(file.id);
        } else {
            present += 1;
        }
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
    let mut arrivals = Vec::new();
    let mut back = Vec::new();
    // Missing until now, and at their place.
    let mut there = Vec::new();
    for file in found {
        let known = known.remove(&file.path);
        if let Some(known) = &known
            && (known.is(&file) || known.identified && known.stamp == file.stamp)
        {
            if known.missing {
                there.push(known.id);
            }
            if !known.is(&file) {
                to_read.push(file);
            } else if known.missing {
                back.push(known.id);
            }
        } else if file.supported {
            let id_if = |tracked: bool| {
                known
                    .as_ref()
                    .filter(|it| it.tracked == tracked)
                    .map(|it| it.id)
            };
            arrivals.push(Arrival {
                here: id_if(true),
                empty: id_if(false),
                found: file,
                ids: None,
                hash: None,
                changed: false,
                late: false,
            });
        } else {
            to_read.push(file);
        }
    }
    let unseen = |path: &PathBuf| path.ancestors().any(|folder| closed.contains(folder));
    let absent = known.into_iter().filter(|(_, file)| !file.missing);
    let (hidden, gone): (Vec<_>, Vec<_>) = absent.partition(|(path, _)| unseen(path));
    let gone: Vec<Uuid> = gone.into_iter().map(|(_, file)| file.id).collect();

    let mut candidates = Vec::new();
    if !arrivals.is_empty() {
        let changed = arrivals.iter().filter_map(|arrival| arrival.here);
        let ids: Vec<Uuid> = gone.iter().copied().chain(changed).collect();
        candidates = recognise::candidates(database, &ids, &there).await?;
    }
    if candidates.is_empty() {
        // They can only be new.
        to_read.extend(arrivals.drain(..).map(|arrival| arrival.found));
    } else {
        recognise::recall(database, &mut arrivals).await?;
        arrivals = refused_last(database, arrivals).await?;
    }
    Ok(Plan {
        root,
        listed: left_out.is_some(),
        unsure: !hidden.is_empty(),
        program: program.to_owned(),
        reader: Reader::new(program.to_owned()),
        present,
        files,
        waiting: arrivals,
        arrivals: Vec::new(),
        candidates,
        to_hash: None,
        refused: 0,
        held: HashSet::new(),
        unread: HashSet::new(),
        missing,
        moved: 0,
        replaced: 0,
        to_read,
        taken: 0,
        unreadable: 0,
        back,
        gone,
        left_out: left_out.unwrap_or_default(),
    })
}

/// They are taken from the end. Those that the last scan left out are the last ones, from another one each time: a
/// few that are refused for ever never hold the others.
async fn refused_last(
    database: &PgPool,
    arrivals: Vec<Arrival>,
) -> Result<Vec<Arrival>, sqlx::Error> {
    let left_out: Vec<Vec<u8>> = sqlx::query_scalar("select path from left_out where reason = $1")
        .bind(Reason::Refused.name())
        .fetch_all(database)
        .await?;
    let left_out: HashSet<PathBuf> = left_out.into_iter().map(from_bytes).collect();
    let (mut last, first): (Vec<_>, Vec<_>) = arrivals
        .into_iter()
        .partition(|arrival| left_out.contains(&arrival.found.path));
    for arrival in &mut last {
        arrival.late = true;
    }
    if !last.is_empty() {
        let any = Uuid::now_v7().as_u128() as usize;
        let turn = any % last.len();
        last.rotate_left(turn);
    }
    last.extend(first);
    Ok(last)
}

/// A file as the database knows it.
struct Known {
    id: Uuid,
    stamp: Stamp,
    lyrics: Option<Stamp>,
    /// Whether it was read by this version, and not refused by the system: that can change without the file.
    settled: bool,
    missing: bool,
    /// Whether it is known which track it is, and whether it has one: it has none while it could not be read.
    identified: bool,
    tracked: bool,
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
            identified: row.try_get("identified")?,
            tracked: row.try_get("tracked")?,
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
