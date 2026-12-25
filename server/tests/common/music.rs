//! A music folder of the tests' own. Its sounds are made by the program `ffmpeg`; the tags of a FLAC are
//! written here, so that a test can write any.

use std::ffi::CString;
use std::fs::{self, File, Permissions};
use std::os::unix::ffi::OsStrExt;
use std::os::unix::fs::{MetadataExt, PermissionsExt, symlink};
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::OnceLock;
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{Duration, UNIX_EPOCH};

use tempfile::TempDir;

/// The music folder is in another one, which holds what a test puts outside of it.
pub struct Music {
    around: TempDir,
}

impl Music {
    pub fn empty() -> Music {
        let music = Music {
            around: tempfile::tempdir().unwrap(),
        };
        fs::create_dir(music.folder()).unwrap();
        music
    }

    pub fn folder(&self) -> PathBuf {
        self.outside("music")
    }

    pub fn path(&self, name: impl AsRef<Path>) -> PathBuf {
        self.folder().join(name)
    }

    pub fn outside(&self, name: impl AsRef<Path>) -> PathBuf {
        self.around.path().join(name)
    }

    /// Each file written has a date of its own: one written again is always seen as changed.
    pub fn write(&self, name: impl AsRef<Path>, content: &[u8]) {
        static DATE: AtomicU64 = AtomicU64::new(1_000_000_000);
        let path = self.path(name);
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(&path, content).unwrap();
        let date = Duration::from_secs(DATE.fetch_add(1, Ordering::Relaxed));
        let file = File::options().write(true).open(&path).unwrap();
        file.set_modified(UNIX_EPOCH + date).unwrap();
    }

    pub fn flac(&self, name: impl AsRef<Path>, tags: &[(&str, &str)]) {
        self.write(name, &flac(tags));
    }

    pub fn link(&self, name: &str, target: impl AsRef<Path>) {
        symlink(target, self.path(name)).unwrap();
    }

    pub fn pipe(&self, name: &str) {
        let path = CString::new(self.path(name).as_os_str().as_bytes()).unwrap();
        // SAFETY: the path is a C string that outlives the call.
        assert_eq!(unsafe { libc::mkfifo(path.as_ptr(), 0o644) }, 0);
    }

    /// Takes a file away, to give it back later as it was, date included.
    pub fn hide(&self, name: &str) {
        rename(&self.path(name), &self.outside("hidden").join(name));
    }

    pub fn give_back(&self, name: &str) {
        rename(&self.outside("hidden").join(name), &self.path(name));
    }

    pub fn unmount(&self) {
        rename(&self.folder(), &self.outside("unmounted"));
    }

    pub fn mount(&self) {
        rename(&self.outside("unmounted"), &self.folder());
    }

    /// Everything in the folder, itself included, by path.
    pub fn entries(&self) -> Vec<Entry> {
        let mut entries = Vec::new();
        read(&self.folder(), &mut entries);
        entries.sort_by(|one, other| one.path.cmp(&other.path));
        entries
    }
}

#[derive(Debug, PartialEq)]
pub struct Entry {
    pub path: PathBuf,
    /// `None` for a folder.
    content: Option<Vec<u8>>,
    modified: (i64, i64),
    /// Moves with the rights, the owner and the name too, and nobody can set it back.
    changed: (i64, i64),
}

fn read(path: &Path, entries: &mut Vec<Entry>) {
    let known = fs::symlink_metadata(path).unwrap();
    entries.push(Entry {
        path: path.to_owned(),
        content: known.is_file().then(|| fs::read(path).unwrap()),
        modified: (known.mtime(), known.mtime_nsec()),
        changed: (known.ctime(), known.ctime_nsec()),
    });
    if known.is_dir() {
        for entry in fs::read_dir(path).unwrap() {
            read(&entry.unwrap().path(), entries);
        }
    }
}

fn rename(from: &Path, to: &Path) {
    fs::create_dir_all(to.parent().unwrap()).unwrap();
    fs::rename(from, to).unwrap();
}

pub fn rights(path: &Path, mode: u32) {
    fs::set_permissions(path, Permissions::from_mode(mode)).unwrap();
}

/// A second of sound, in the format that the extension and the options say.
pub fn ffmpeg(output: &Path, options: &[&str]) {
    let made = Command::new("ffmpeg")
        .args(["-nostdin", "-loglevel", "error", "-y", "-f", "lavfi"])
        .args(["-i", "sine=frequency=440:duration=1"])
        .args(options)
        .arg(output)
        .output()
        .expect("the tests need the program `ffmpeg`");
    assert!(
        made.status.success(),
        "ffmpeg {options:?}: {}",
        String::from_utf8_lossy(&made.stderr)
    );
}

/// What every FLAC of the tests shares: 200 ms of sound at 8,000 Hz.
struct Sound {
    /// The block STREAMINFO, without its header.
    info: Vec<u8>,
    frames: Vec<u8>,
}

fn sound() -> &'static Sound {
    static SOUND: OnceLock<Sound> = OnceLock::new();
    SOUND.get_or_init(|| {
        let folder = tempfile::tempdir().unwrap();
        let path = folder.path().join("sound.flac");
        ffmpeg(&path, &["-t", "0.2", "-ar", "8000", "-ac", "1"]);
        let file = fs::read(&path).unwrap();
        assert_eq!(&file[..4], b"fLaC");
        let mut info = Vec::new();
        let mut at = 4;
        loop {
            let header = file[at];
            let size = u32::from_be_bytes([0, file[at + 1], file[at + 2], file[at + 3]]) as usize;
            let content = at + 4;
            at = content + size;
            if header & 0x7f == 0 {
                info = file[content..at].to_vec();
            }
            if header & 0x80 != 0 {
                break;
            }
        }
        assert!(!info.is_empty(), "no STREAMINFO");
        Sound {
            info,
            frames: file[at..].to_vec(),
        }
    })
}

/// Where the comments of a FLAC of the tests begin: a file cut a little after is damaged.
pub const COMMENTS: usize = 4 + 4 + 34 + 4;

/// A FLAC with these Vorbis comments. All of them together hold 16 MB at most.
pub fn flac(tags: &[(&str, &str)]) -> Vec<u8> {
    let sized = |text: &str| {
        let mut bytes = (text.len() as u32).to_le_bytes().to_vec();
        bytes.extend(text.as_bytes());
        bytes
    };
    let mut comments: Vec<u8> = sized("invented");
    comments.extend((tags.len() as u32).to_le_bytes());
    for (name, value) in tags {
        comments.extend(sized(&format!("{name}={value}")));
    }

    let sound = sound();
    let mut file = b"fLaC".to_vec();
    for (header, content) in [(0, &sound.info), (0x84, &comments)] {
        assert!(content.len() < 1 << 24, "too large for a block");
        file.push(header);
        file.extend(&(content.len() as u32).to_be_bytes()[1..]);
        file.extend(content);
    }
    file.extend(&sound.frames);
    file
}

/// An ID3v2.4 tag with this title, and a text of its own (`TXXX`) for each of the others.
pub fn id3(title: &str, others: &[(&str, &str)]) -> Vec<u8> {
    const UTF_8: char = '\u{3}';
    let mut frames: Vec<u8> = Vec::new();
    let mut frame = |id: &[u8; 4], content: String| {
        frames.extend(id);
        frames.extend(seven_bits(content.len()));
        frames.extend([0, 0]);
        frames.extend(content.as_bytes());
    };
    for (name, value) in others {
        frame(b"TXXX", format!("{UTF_8}{name}\0{value}"));
    }
    frame(b"TIT2", format!("{UTF_8}{title}"));
    let mut tag = b"ID3\x04\0\0".to_vec();
    tag.extend(seven_bits(frames.len()));
    tag.extend(frames);
    tag
}

/// A size as ID3v2.4 writes it: 7 bits in each byte.
fn seven_bits(size: usize) -> [u8; 4] {
    assert!(size < 1 << 28);
    [21, 14, 7, 0].map(|shift| (size >> shift) as u8 & 0x7f)
}
