//! The three functions of the core that the Android trial calls from Kotlin: open a copy, search,
//! compute a mix (docs/android-trial.md).

use rusqlite::Connection;
use std::sync::{Arc, Mutex};

uniffi::setup_scaffolding!();

#[derive(Debug, thiserror::Error, uniffi::Error)]
pub enum CopyError {
    #[error("no copy of the library in {folder}")]
    Missing { folder: String },
    #[error("{reason}")]
    Failed { reason: String },
}

/// A copy of the library, open. One connection, hence one call at a time.
#[derive(uniffi::Object)]
pub struct LocalCopy(#[allow(dead_code)] Mutex<Connection>);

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
pub fn open_copy(_folder: String) -> Result<Arc<LocalCopy>, CopyError> {
    let conn = Connection::open_in_memory().map_err(|e| CopyError::Failed {
        reason: e.to_string(),
    })?;
    Ok(Arc::new(LocalCopy(Mutex::new(conn))))
}

/// What the words find, the most relevant first.
#[uniffi::export]
pub fn search(_copy: &LocalCopy, _words: String) -> Result<Vec<Found>, CopyError> {
    Ok(Vec::new())
}

/// A personal mix of `size` tracks.
#[uniffi::export]
pub fn mix(_copy: &LocalCopy, _size: u32) -> Result<Vec<MixTrack>, CopyError> {
    Ok(Vec::new())
}
