//! The three functions of the core that the Android trial calls from Kotlin: open a copy, search,
//! compute a mix (docs/android-trial.md).

use melodie_core::env::Env;
use melodie_core::mix::{self, Library, Rng};
use melodie_core::{db, search, time};
use rusqlite::Connection;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};

uniffi::setup_scaffolding!();

#[derive(Debug, thiserror::Error, uniffi::Error)]
pub enum CopyError {
    #[error("no copy of the library in {folder}")]
    Missing { folder: String },
    #[error("{reason}")]
    Failed { reason: String },
}

impl From<anyhow::Error> for CopyError {
    fn from(e: anyhow::Error) -> Self {
        CopyError::Failed {
            reason: format!("{e:#}"),
        }
    }
}

/// A copy of the library, open. One connection, hence one call at a time.
#[derive(uniffi::Object)]
pub struct LocalCopy(Mutex<Connection>);

/// A result of a search. `kind` is `playlist`, `artist`, `album` or `track`.
#[derive(Debug, uniffi::Record)]
pub struct Found {
    pub kind: String,
    pub id: String,
    pub name: String,
    pub artist: String,
    pub album: String,
}

#[derive(Debug, uniffi::Record)]
pub struct MixTrack {
    pub id: String,
    pub title: String,
    pub artist: String,
    pub album: String,
}

/// Opens the copy kept in `folder` (`<folder>/melodie/library.db`).
#[uniffi::export]
pub fn open_copy(folder: String) -> Result<Arc<LocalCopy>, CopyError> {
    // Android has no XDG folders: the application says where its files are.
    let home = PathBuf::from(&folder);
    let env = Env {
        config_home: home.clone(),
        state_home: home.clone(),
        cache_home: home,
    };
    let conn = db::open_existing(&env)?.ok_or(CopyError::Missing { folder })?;
    Ok(Arc::new(LocalCopy(Mutex::new(conn))))
}

/// What the words find, the most relevant first.
#[uniffi::export]
pub fn search(copy: &LocalCopy, words: String) -> Result<Vec<Found>, CopyError> {
    let hits = search::search(&copy.0.lock().unwrap(), &words)?;
    Ok(hits
        .into_iter()
        .map(|h| Found {
            kind: h.kind.word().into(),
            id: h.id,
            name: h.name,
            artist: h.artist,
            album: h.album,
        })
        .collect())
}

/// A personal mix of `size` tracks.
#[uniffi::export]
pub fn mix(copy: &LocalCopy, size: u32) -> Result<Vec<MixTrack>, CopyError> {
    let conn = copy.0.lock().unwrap();
    let library = Library::load(&conn, time::now_secs() as i64)?;
    let picked = mix::personal(&library, size as usize, &mut Rng::from_system());
    Ok(mix::details(&conn, &library, &picked)?
        .into_iter()
        .map(|d| MixTrack {
            id: d.info.id,
            title: d.info.title,
            artist: d.info.artist,
            album: d.info.album,
        })
        .collect())
}
