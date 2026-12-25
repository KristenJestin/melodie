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

    /// Moves a file or a folder, date included.
    pub fn rename(&self, from: &str, to: &str) {
        rename(&self.path(from), &self.path(to));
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

/// The same, in memory. The name says the format.
pub fn made(name: &str, options: &[&str]) -> Vec<u8> {
    let folder = tempfile::tempdir().unwrap();
    let path = folder.path().join(name);
    ffmpeg(&path, options);
    fs::read(&path).unwrap()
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
        let file = made("sound.flac", &["-t", "0.2", "-ar", "8000", "-ac", "1"]);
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
    let mut frames: Vec<u8> = Vec::new();
    for (name, value) in others {
        let content = id3_text(&format!("{name}\0{value}"));
        frames.extend(id3_frame(b"TXXX", [0, 0], &content));
    }
    frames.extend(id3_frame(b"TIT2", [0, 0], &id3_text(title)));
    id3_tag(4, &frames)
}

/// An ID3v2.4 tag with this title, and so many empty bytes after it: the room that a program leaves for later.
pub fn id3_padded(title: &str, padding: usize) -> Vec<u8> {
    let mut frames = id3_frame(b"TIT2", [0, 0], &id3_text(title));
    frames.resize(frames.len() + padding, 0);
    id3_tag(4, &frames)
}

/// An ID3v2.4 tag whose title is in a compressed frame. Its zlib holds one block, stored as it is.
pub fn id3_compressed(title: &str) -> Vec<u8> {
    const COMPRESSED: u8 = 0x08;
    const WITH_ITS_LENGTH: u8 = 0x01;
    let text = id3_text(title);
    let size = u16::try_from(text.len()).unwrap();
    let mut content = seven_bits(text.len()).to_vec();
    content.extend([0x78, 0x01]);
    // The last block, stored.
    content.push(1);
    content.extend(size.to_le_bytes());
    content.extend((!size).to_le_bytes());
    content.extend(&text);
    // Adler-32.
    let (low, high) = text.iter().fold((1_u32, 0_u32), |(low, high), byte| {
        let low = (low + u32::from(*byte)) % 65_521;
        (low, (high + low) % 65_521)
    });
    content.extend(((high << 16) | low).to_be_bytes());
    let flags = [0, COMPRESSED | WITH_ITS_LENGTH];
    id3_tag(4, &id3_frame(b"TIT2", flags, &content))
}

/// An ID3v2.3 tag with frames that have another name since: the year, and the people.
pub fn id3_old(year: &str, producer: &str) -> Vec<u8> {
    // Each text after the byte that says Latin-1.
    let year = id3_frame(b"TYER", [0, 0], format!("\0{year}").as_bytes());
    let people = format!("\0producer\0{producer}\0");
    let people = id3_frame(b"IPLS", [0, 0], people.as_bytes());
    id3_tag(3, &[year, people].concat())
}

/// An ID3v2.3 tag of tables of contents (`CTOC`), each one inside the one before.
pub fn nested_chapters(depth: usize) -> Vec<u8> {
    const HEADER: usize = 10;
    /// The id `a`, no flag, no entry.
    const CONTENT: &[u8; 4] = b"a\0\0\0";
    let mut frames: Vec<u8> = Vec::new();
    for levels in (1..=depth).rev() {
        let size = levels * (HEADER + CONTENT.len()) - HEADER;
        frames.extend(b"CTOC");
        frames.extend((size as u32).to_be_bytes());
        frames.extend([0, 0]);
        frames.extend(CONTENT);
    }
    id3_tag(3, &frames)
}

fn id3_tag(version: u8, frames: &[u8]) -> Vec<u8> {
    let mut tag = b"ID3".to_vec();
    tag.extend([version, 0, 0]);
    tag.extend(seven_bits(frames.len()));
    tag.extend(frames);
    tag
}

/// A frame of ID3v2.4, and of 2.3 under 128 bytes.
fn id3_frame(id: &[u8; 4], flags: [u8; 2], content: &[u8]) -> Vec<u8> {
    let mut frame = id.to_vec();
    frame.extend(seven_bits(content.len()));
    frame.extend(flags);
    frame.extend(content);
    frame
}

/// A text after the byte that says UTF-8.
fn id3_text(text: &str) -> Vec<u8> {
    format!("\u{3}{text}").into_bytes()
}

/// A size as ID3v2.4 writes it: 7 bits in each byte.
fn seven_bits(size: usize) -> [u8; 4] {
    assert!(size < 1 << 28);
    [21, 14, 7, 0].map(|shift| (size >> shift) as u8 & 0x7f)
}

/// The 128 bytes at the end of a file, where a text has 30 at most.
pub fn id3v1(title: &str, artist: &str, album: &str) -> Vec<u8> {
    let mut tag = b"TAG".to_vec();
    for text in [title, artist, album] {
        let mut field = text.as_bytes().to_vec();
        field.resize(30, 0);
        tag.extend(field);
    }
    // No year, no comment, no genre.
    tag.extend([0; 34]);
    tag.push(255);
    tag
}

/// An APEv2 tag, with its header and its footer.
pub fn ape(items: &[(&str, &str)]) -> Vec<u8> {
    const HAS_HEADER: u32 = 1 << 31;
    const IS_HEADER: u32 = 1 << 29;
    let mut content: Vec<u8> = Vec::new();
    for (name, value) in items {
        content.extend((value.len() as u32).to_le_bytes());
        content.extend([0; 4]);
        content.extend(name.as_bytes());
        content.push(0);
        content.extend(value.as_bytes());
    }
    // The size is the one of the items and of the footer.
    let size = content.len() as u32 + 32;
    let edge = |flags: u32| {
        let mut edge = b"APETAGEX".to_vec();
        for number in [2000, size, items.len() as u32, flags] {
            edge.extend(number.to_le_bytes());
        }
        edge.extend([0; 8]);
        edge
    };
    [edge(HAS_HEADER | IS_HEADER), content, edge(HAS_HEADER)].concat()
}

/// An Ogg Opus with so many comments `A=`, of 6 bytes each.
pub fn opus_with_comments(count: u32) -> Vec<u8> {
    const MOST_SEGMENTS: usize = 255;
    let made = made("sound.opus", &["-c:a", "libopus"]);
    let pages = ogg_pages(&made);
    let [head, comments, sound @ ..] = pages.as_slice() else {
        panic!("{} pages", pages.len());
    };
    let content = 27 + usize::from(comments[26]);
    assert!(comments[content..].starts_with(b"OpusTags"));
    assert!(!sound.is_empty(), "no sound");
    assert_eq!(sound[0][5] & 1, 0, "the comments go on in a second page");

    let mut packet = b"OpusTags".to_vec();
    packet.extend(8_u32.to_le_bytes());
    packet.extend(b"invented");
    packet.extend(count.to_le_bytes());
    packet.extend(b"\x02\0\0\0A=".repeat(count as usize));
    // A packet ends with the first segment of less than 255 bytes.
    let mut segments = vec![255_u8; packet.len() / 255];
    segments.push((packet.len() % 255) as u8);

    let mut file = head.to_vec();
    let mut number: u32 = 1;
    let mut left = packet.as_slice();
    for segments in segments.chunks(MOST_SEGMENTS) {
        let size = segments.iter().map(|size| usize::from(*size)).sum();
        let (content, after) = left.split_at(size);
        left = after;
        let mut page = b"OggS\0".to_vec();
        // Whether it goes on with the packet of the page before.
        page.push(u8::from(number > 1));
        page.extend([0; 8]);
        page.extend(&head[14..18]);
        page.extend([0; 8]);
        page.push(segments.len() as u8);
        page.extend(segments);
        page.extend(content);
        file.extend(ogg_numbered(page, number));
        number += 1;
    }
    for page in sound {
        file.extend(ogg_numbered(page.to_vec(), number));
        number += 1;
    }
    file
}

fn ogg_pages(file: &[u8]) -> Vec<&[u8]> {
    let mut pages = Vec::new();
    let mut left = file;
    while !left.is_empty() {
        assert_eq!(&left[..4], b"OggS");
        let content = 27 + usize::from(left[26]);
        let sizes = left[27..content].iter().map(|size| usize::from(*size));
        let (page, after) = left.split_at(content + sizes.sum::<usize>());
        pages.push(page);
        left = after;
    }
    pages
}

/// The page with this number, and the checksum that goes with it.
fn ogg_numbered(mut page: Vec<u8>, number: u32) -> Vec<u8> {
    page[18..22].copy_from_slice(&number.to_le_bytes());
    page[22..26].fill(0);
    let sum = page.iter().fold(0_u32, |sum, byte| {
        (sum << 8) ^ OGG_SUMS[usize::from((sum >> 24) as u8 ^ *byte)]
    });
    page[22..26].copy_from_slice(&sum.to_le_bytes());
    page
}

/// What each byte adds to the checksum of an Ogg page: a CRC-32 that is not the usual one.
static OGG_SUMS: [u32; 256] = {
    let mut sums = [0; 256];
    let mut byte = 0;
    while byte < 256 {
        let mut sum = (byte as u32) << 24;
        let mut bit = 0;
        while bit < 8 {
            let carried = sum >> 31 == 1;
            sum <<= 1;
            if carried {
                sum ^= 0x04c1_1db7;
            }
            bit += 1;
        }
        sums[byte] = sum;
        byte += 1;
    }
    sums
};
