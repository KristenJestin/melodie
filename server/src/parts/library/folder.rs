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

/// A walk through the folder, that can stop between two folders and go on.
pub struct Walk {
    /// Without a link in it.
    pub root: PathBuf,
    folders: Vec<PathBuf>,
    pub found: Vec<Found>,
    pub left_out: Vec<(PathBuf, Reason)>,
    /// Those that could not be listed: nobody knows what is in them.
    pub closed: HashSet<PathBuf>,
}

impl Walk {
    /// `None` when there is no folder there, or not one that can be read.
    pub fn start(folder: &Path) -> Option<Walk> {
        let root = std::fs::canonicalize(folder).ok()?;
        std::fs::read_dir(&root).ok()?;
        Some(Walk {
            root,
            folders: vec![PathBuf::new()],
            found: Vec::new(),
            left_out: Vec::new(),
            closed: HashSet::new(),
        })
    }

    /// Lists one more folder. `false` when there is none left.
    pub fn step(&mut self) -> bool {
        let Some(folder) = self.folders.pop() else {
            return false;
        };
        match self.list(&folder) {
            // Removed since its parent was listed.
            Err(error) if error.kind() == ErrorKind::NotFound && folder != Path::new("") => {}
            Err(_) => {
                self.leave_out(folder.clone(), Reason::Folder);
                self.closed.insert(folder);
            }
            Ok(()) => {}
        }
        true
    }

    fn list(&mut self, folder: &Path) -> std::io::Result<()> {
        let mut lyrics = HashMap::new();
        let mut files = Vec::new();
        for entry in std::fs::read_dir(self.root.join(folder))? {
            let entry = entry?;
            let name = entry.file_name();
            let path = folder.join(&name);
            let kind = entry.file_type()?;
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
                    Err(error) if error.kind() == ErrorKind::NotFound => continue,
                    Err(error) => return Err(error),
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
        let said = match std::fs::canonicalize(self.root.join(&path)) {
            Ok(target) => match target.strip_prefix(&self.root) {
                Ok(inside) => inside.iter().any(|part| hidden(part.as_bytes())),
                Err(_) => target.is_dir() || music(extension(&path).as_deref()),
            },
            Err(_) => true,
        };
        if said {
            self.leave_out(path, Reason::Link);
        }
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
}
