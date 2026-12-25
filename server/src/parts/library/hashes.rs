//! The hash of the sound of each file, computed once after the scan that found it: what recognises it later.

use std::path::PathBuf;
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use sqlx::{PgConnection, Row};
use uuid::Uuid;

use super::folder::{Stamp, from_bytes};
use super::problems::Reason;
use super::sound;
use super::tags::Failed;
use crate::parts::App;
use crate::parts::jobs::{self, Batch, Failure, Job, Queue};

/// A batch ends with the file under way after this time: a stop waits for its end.
const SLICE: Duration = Duration::from_secs(3);
const AT_ONCE: i64 = 200;

/// Those whose hash is to do. What the system refused is tried again each time.
macro_rules! to_do {
    () => {
        "missing_since is null and problem is null and identified
         and (hash_method is distinct from $1 or hash_problem = 'refused')"
    };
}

/// Goes once through the files that lack a hash, whatever becomes of each.
#[derive(Default, Serialize, Deserialize)]
pub struct HashAudio {
    #[serde(skip)]
    after: Uuid,
    #[serde(skip)]
    done: u32,
}

impl Job for HashAudio {
    const NAME: &'static str = "hash-audio";
    const QUEUE: Queue = Queue::Heavy;

    async fn batch(&mut self, app: &App) -> Result<Batch, Failure> {
        let Some(music) = &app.music else {
            return Ok(Batch::Done);
        };
        let rows = sqlx::query(concat!(
            "select id, path, size, modified, count(*) over () as total from files where ",
            to_do!(),
            " and id > $2 order by id limit $3"
        ))
        .bind(sound::METHOD)
        .bind(self.after)
        .bind(AT_ONCE)
        .fetch_all(&app.database)
        .await?;
        let Some(first) = rows.first() else {
            return Ok(Batch::Done);
        };
        let total = self.done + first.try_get::<i64, _>("total")? as u32;
        let started = Instant::now();
        for row in rows {
            let id: Uuid = row.try_get("id")?;
            let path: PathBuf = from_bytes(row.try_get("path")?);
            let stamp = Stamp {
                size: row.try_get("size")?,
                modified: row.try_get("modified")?,
            };
            let hashed = match sound::hash(&music.reader, &music.folder.join(path), stamp).await? {
                Ok(hash) => Some(Ok(hash)),
                Err(Failed::Because(reason)) => Some(Err(reason)),
                Err(Failed::Gone) => None,
            };
            if let Some(hashed) = hashed {
                save(app, id, stamp, hashed).await?;
            }
            self.after = id;
            self.done += 1;
            if started.elapsed() > SLICE {
                break;
            }
        }
        Ok(Batch::More {
            done: self.done,
            total: Some(total),
        })
    }
}

/// One file at a time: a scan writes in the same rows, in another order. Not when it read the file again since.
async fn save(
    app: &App,
    id: Uuid,
    stamp: Stamp,
    hashed: Result<String, Reason>,
) -> Result<(), sqlx::Error> {
    let problem = hashed.as_ref().err().map(|reason| reason.name());
    sqlx::query(
        "update files set audio_hash = $4, hash_method = $5, hash_problem = $6
         where id = $1 and size = $2 and modified = $3",
    )
    .bind(id)
    .bind(stamp.size)
    .bind(stamp.modified)
    .bind(hashed.ok())
    .bind(sound::METHOD)
    .bind(problem)
    .execute(&app.database)
    .await?;
    Ok(())
}

/// Asks for the hashes that are missing, if any is, in the transaction of the caller.
pub async fn ask_for_hashes(change: &mut PgConnection) -> Result<(), sqlx::Error> {
    let missing: bool = sqlx::query_scalar(concat!(
        "select exists (select from files where ",
        to_do!(),
        ")"
    ))
    .bind(sound::METHOD)
    .fetch_one(&mut *change)
    .await?;
    if missing {
        // One that is under its last file does not see the new ones: the next scan asks again.
        jobs::push_alone(change, &HashAudio::default()).await?;
    }
    Ok(())
}
