//! What the music folder holds, listed without opening a file.

use std::collections::{HashMap, HashSet};
use std::ffi::OsString;
use std::fs::Metadata;
use std::io::ErrorKind;
use std::os::unix::ffi::{OsStrExt, OsStringExt};
use std::os::unix::fs::MetadataExt;
use std::path::{Path, PathBuf};

use super::problems::Reason;

const READ: [&str; 11] = [
    "aac", "aif", "aiff", "flac", "m4a", "mp3", "oga", "ogg", "opus", "wav", "wv",
];
/// Music too, that Mélodie does not play: said rather than left aside in silence.
const NOT_READ: [&str; 11] = [
    "ape", "dff", "dsf", "m4b", "m4p", "mka", "mpc", "spx", "tak", "tta", "wma",
];
/// A folder full of links does not fill the database.
const MOST_LEFT_OUT: usize = 1_000;

/// What tells that a file changed.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Stamp {
    pub size: i64,
    /// In nanoseconds since 1970.
    pub modified: i64,
}

impl Stamp {
    fn of(metadata: &Metadata) -> Stamp {
        Stamp {
            size: metadata.len() as i64,
            modified: metadata
                .mtime()
                .saturating_mul(1_000_000_000)
                .saturating_add(metadata.mtime_nsec()),
        }
    }
}

#[derive(Debug, Clone)]
pub struct Found {
    /// From the music folder.
    pub path: PathBuf,
    pub stamp: Stamp,
    /// The `.lrc` beside it.
    pub lyrics: Option<(PathBuf, Stamp)>,
    /// `false`: listed, never opened.
    pub supported: bool,
}

/// The music folder itself: a disk that goes away leaves nothing in its place, or another folder.
pub struct Root {
    /// Without a link in it.
    pub path: PathBuf,
    disk: u64,
    number: u64,
}

impl Root {
    fn open(folder: &Path) -> std::io::Result<Root> {
        let path = std::fs::canonicalize(folder)?;
        std::fs::read_dir(&path)?;
        let metadata = std::fs::metadata(&path)?;
        Ok(Root {
            path,
            disk: metadata.dev(),
            number: metadata.ino(),
        })
    }

    pub fn is_still_there(&self) -> bool {
        Root::open(&self.path).is_ok_and(|now| (now.disk, now.number) == (self.disk, self.number))
    }

    /// The system says that this file is not there. When it says nothing, nobody knows.
    pub fn lacks(&self, file: &Path) -> bool {
        match std::fs::symlink_metadata(self.path.join(file)) {
            Ok(metadata) => !metadata.is_file(),
            Err(error) => matches!(error.kind(), ErrorKind::NotFound | ErrorKind::NotADirectory),
        }
    }
}

/// A walk through the folder, that can stop between two folders and go on.
pub struct Walk {
    pub root: Root,
    folders: Vec<PathBuf>,
    pub found: Vec<Found>,
    pub left_out: Vec<(PathBuf, Reason)>,
    /// Those that could not be listed, or even looked at: nobody knows what they are or what is in them.
    pub closed: HashSet<PathBuf>,
}

impl Walk {
    /// `None` when there is no folder there, or not one that can be read.
    pub fn start(folder: &Path) -> Option<Walk> {
        Some(Walk {
            root: Root::open(folder).ok()?,
            folders: vec![PathBuf::new()],
            found: Vec::new(),
            left_out: Vec::new(),
            closed: HashSet::new(),
        })
    }

    /// Whether the disk gave something to the end. One that fails gives a folder whose files cannot be looked
    /// at, one that went away gives folders that are not there.
    pub fn is_good(&self) -> bool {
        let refused =
            self.closed.contains(Path::new("")) || self.found.is_empty() && !self.closed.is_empty();
        !refused && self.root.is_still_there()
    }

    /// Lists one more folder. `false` when there is none left.
    pub fn step(&mut self) -> bool {
        let Some(folder) = self.folders.pop() else {
            return false;
        };
        match self.list(&folder) {
            // Removed since its parent was listed.
            Err(error) if error.kind() == ErrorKind::NotFound && folder != Path::new("") => {}
            Err(_) => self.close(folder, Reason::Folder),
            Ok(()) => {}
        }
        true
    }

    fn list(&mut self, folder: &Path) -> std::io::Result<()> {
        let mut lyrics = HashMap::new();
        let mut files = Vec::new();
        for entry in std::fs::read_dir(self.root.path.join(folder))? {
            let entry = entry?;
            let name = entry.file_name();
            let path = folder.join(&name);
            let kind = match entry.file_type() {
                Ok(kind) => kind,
                Err(error) => {
                    self.not_seen(path, &error);
                    continue;
                }
            };
            if kind.is_symlink() {
                self.link(path);
            } else if kind.is_dir() {
                if !hidden(name.as_bytes()) {
                    self.folders.push(path);
                }
            // What macOS puts beside a file, under its name.
            } else if kind.is_file() && !name.as_bytes().starts_with(b"._") {
                let extension = extension(&path);
                let words = extension.as_deref() == Some("lrc");
                let supported = extension.as_deref().is_some_and(|it| READ.contains(&it));
                if !words && !supported && !music(extension.as_deref()) {
                    continue;
                }
                let stamp = match entry.metadata() {
                    Ok(metadata) => Stamp::of(&metadata),
                    Err(error) => {
                        self.not_seen(path, &error);
                        continue;
                    }
                };
                if words {
                    lyrics.insert(path.with_extension(""), (path, stamp));
                } else {
                    files.push((path, stamp, supported));
                }
            }
        }
        for (path, stamp, supported) in files {
            self.found.push(Found {
                lyrics: lyrics.get(&path.with_extension("")).cloned(),
                path,
                stamp,
                supported,
            });
        }
        Ok(())
    }

    /// A link is not followed. What it leads to inside the folder is listed at its own place; the rest is said.
    fn link(&mut self, path: PathBuf) {
        let said = match std::fs::canonicalize(self.root.path.join(&path)) {
            Ok(target) => match target.strip_prefix(&self.root.path) {
                Ok(inside) => inside.iter().any(|part| hidden(part.as_bytes())),
                Err(_) => target.is_dir() || music(extension(&path).as_deref()),
            },
            Err(_) => true,
        };
        if said {
            self.leave_out(path, Reason::Link);
        }
    }

    /// One that was listed, and that the system then refuses to describe. It does not stop the others.
    fn not_seen(&mut self, path: PathBuf, error: &std::io::Error) {
        if error.kind() != ErrorKind::NotFound {
            self.close(path, Reason::Refused);
        }
    }

    fn close(&mut self, path: PathBuf, reason: Reason) {
        self.leave_out(path.clone(), reason);
        self.closed.insert(path);
    }

    fn leave_out(&mut self, path: PathBuf, reason: Reason) {
        if self.left_out.len() < MOST_LEFT_OUT {
            self.left_out.push((path, reason));
        }
    }
}

/// `.incoming`, where files are prepared. Not `...And Then`, which is a title.
fn hidden(name: &[u8]) -> bool {
    name.first() == Some(&b'.') && name.get(1) != Some(&b'.')
}

fn extension(path: &Path) -> Option<String> {
    Some(path.extension()?.to_str()?.to_ascii_lowercase())
}

fn music(extension: Option<&str>) -> bool {
    extension.is_some_and(|it| READ.contains(&it) || NOT_READ.contains(&it))
}

pub fn from_bytes(path: Vec<u8>) -> PathBuf {
    OsString::from_vec(path).into()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_title_that_starts_with_dots_is_not_hidden() {
        for (name, expected) in [
            (".incoming", true),
            (".", true),
            ("...And Then", false),
            ("Album", false),
        ] {
            assert_eq!(hidden(name.as_bytes()), expected, "{name}");
        }
    }

    /// The folders that are left are then not there, as if they had been deleted.
    #[test]
    fn a_disk_that_goes_away_during_the_walk_is_seen() {
        let around = tempfile::tempdir().unwrap();
        let music = around.path().join("music");
        std::fs::create_dir_all(music.join("album")).unwrap();
        std::fs::write(music.join("one.flac"), "").unwrap();
        std::fs::write(music.join("album/two.flac"), "").unwrap();

        let mut walk = Walk::start(&music).unwrap();
        assert!(walk.step());
        std::fs::rename(&music, around.path().join("away")).unwrap();
        std::fs::create_dir(&music).unwrap();
        while walk.step() {}
        assert_eq!(walk.found.len(), 1);
        assert!(!walk.is_good());
        assert!(!walk.root.is_still_there());

        std::fs::remove_dir(&music).unwrap();
        std::fs::rename(around.path().join("away"), &music).unwrap();
        assert!(walk.is_good());
        assert!(!walk.root.lacks(Path::new("album/two.flac")));
        assert!(walk.root.lacks(Path::new("album/three.flac")));
    }
}
