//! What a music file says of itself. **Untrusted input**: what is read of a file and what is kept of it are
//! bounded, and a file that makes the library panic is a damaged file.

use std::error::Error;
use std::fs::{File, OpenOptions};
use std::io::{BufReader, ErrorKind, Read, Seek, SeekFrom};
use std::os::unix::fs::OpenOptionsExt;
use std::panic::{AssertUnwindSafe, catch_unwind};
use std::path::Path;

use lofty::aac::AacFile;
use lofty::ape::ApeTag;
use lofty::config::{GlobalOptions, ParseOptions, apply_global_options};
use lofty::error::{AllocationError, FileParseError};
use lofty::file::{AudioFile, FileType, TaggedFile, TaggedFileExt};
use lofty::flac::FlacFile;
use lofty::id3::v2::{Frame, Id3v2Tag};
use lofty::iff::aiff::AiffFile;
use lofty::iff::wav::{RiffInfoList, WavFile};
use lofty::mp4::{AtomData, AtomIdent, Ilst, Mp4Codec, Mp4File};
use lofty::mpeg::MpegFile;
use lofty::ogg::tag::VorbisComments;
use lofty::ogg::{OpusFile, VorbisFile};
use lofty::probe::Probe;
use lofty::tag::{ItemKey, Tag, TagType};
use lofty::wavpack::WavPackFile;
use uuid::Uuid;

use super::problems::Reason;

/// The version of what is done here. Raised, every file is read again by the next scan.
pub const METHOD: i32 = 1;

/// The largest single tag, a cover aside, and the most read of one file. In bytes.
const LARGEST_TAG: usize = 64 << 20;
const MOST_READ: u64 = 256 << 20;
/// What is kept: of a value, in bytes; of a name or a title, in characters; of all the tags of a file.
const LARGEST_VALUE: usize = 64 << 10;
const LONGEST_NAME: usize = 500;
const MOST_TAGS: usize = 1_000;
const LARGEST_TAGS: usize = 256 << 10;
const MOST_CREDITS: usize = 200;

const ROLES: [(ItemKey, &str); 11] = [
    (ItemKey::Composer, "composer"),
    (ItemKey::Lyricist, "lyricist"),
    (ItemKey::Writer, "writer"),
    (ItemKey::Conductor, "conductor"),
    (ItemKey::Arranger, "arranger"),
    (ItemKey::Performer, "performer"),
    (ItemKey::Producer, "producer"),
    (ItemKey::Engineer, "engineer"),
    (ItemKey::MixEngineer, "mixer"),
    (ItemKey::MixDj, "dj_mixer"),
    (ItemKey::Remixer, "remixer"),
];

#[derive(Debug)]
pub struct Reading {
    pub title: Option<String>,
    pub sort_title: Option<String>,
    pub artist: Option<String>,
    pub disc: Option<i32>,
    pub number: Option<i32>,
    pub date: Option<String>,
    pub genres: Vec<String>,
    pub lyrics: Option<String>,
    pub recording: Option<Uuid>,
    pub release_track: Option<Uuid>,
    pub credits: Vec<Credit>,
    pub album: Option<Album>,
    pub raw: Raw,
    pub format: &'static str,
    /// In milliseconds.
    pub duration: i32,
    pub bitrate: Option<i32>,
    pub sample_rate: Option<i32>,
    pub bit_depth: Option<i32>,
    pub channels: Option<i32>,
}

#[derive(Debug)]
pub struct Album {
    pub release: Option<Uuid>,
    pub title: String,
    pub sort_title: Option<String>,
    pub artist: Option<String>,
    pub artists: Vec<Person>,
}

#[derive(Debug)]
pub struct Credit {
    pub person: Person,
    pub role: &'static str,
    pub detail: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Person {
    pub name: String,
    pub mbid: Option<Uuid>,
    pub sort_name: Option<String>,
}

#[derive(Debug)]
pub enum Failed {
    /// It is not there any more: the next scan will say so.
    Gone,
    Because(Reason),
}

/// Reads the tags and what the sound is made of, never the sound itself.
pub fn read(path: &Path) -> Result<Reading, Failed> {
    // `O_NOFOLLOW`: it was a file when the folder was listed, it may be a link since. `O_NONBLOCK`: or a pipe.
    let file = OpenOptions::new()
        .read(true)
        .custom_flags(libc::O_NOFOLLOW | libc::O_NONBLOCK)
        .open(path)
        .map_err(|error| match error.kind() {
            ErrorKind::NotFound | ErrorKind::NotADirectory => Failed::Gone,
            _ => Failed::Because(Reason::Refused),
        })?;
    if !file.metadata().is_ok_and(|metadata| metadata.is_file()) {
        return Err(Failed::Gone);
    }
    // For this thread, which may be another one each time.
    apply_global_options(
        GlobalOptions::new()
            .allocation_limit(LARGEST_TAG)
            .preserve_format_specific_items(false),
    );
    let mut reader = BufReader::new(Bounded {
        file,
        left: MOST_READ,
        failed: false,
    });
    let read = catch_unwind(AssertUnwindSafe(|| parse(&mut reader, path)));
    let bounded = reader.get_ref();
    match read {
        Ok(Ok(reading)) => Ok(reading),
        _ if bounded.failed => Err(Failed::Because(Reason::Refused)),
        _ if bounded.left == 0 => Err(Failed::Because(Reason::TooLarge)),
        Ok(Err(error)) if over_the_limit(&error) => Err(Failed::Because(Reason::TooLarge)),
        _ => Err(Failed::Because(Reason::Damaged)),
    }
}

/// The words of a `.lrc`. `None` when there are none, or when it cannot be read.
pub fn read_lyrics(path: &Path) -> Option<String> {
    let file = OpenOptions::new()
        .read(true)
        .custom_flags(libc::O_NOFOLLOW | libc::O_NONBLOCK)
        .open(path)
        .ok()?;
    let mut bytes = Vec::new();
    file.take(LARGEST_VALUE as u64)
        .read_to_end(&mut bytes)
        .ok()?;
    let words = String::from_utf8_lossy(&bytes);
    let words = without_nul(words.trim_start_matches('\u{feff}').trim());
    (!words.is_empty()).then(|| cut(&words, LARGEST_VALUE).to_owned())
}

/// A file read up to a limit, that remembers whether the system failed to give it.
struct Bounded {
    file: File,
    left: u64,
    failed: bool,
}

impl Read for Bounded {
    fn read(&mut self, buffer: &mut [u8]) -> std::io::Result<usize> {
        if self.left == 0 {
            return Err(std::io::Error::other("too much to read"));
        }
        let most = buffer.len().min(self.left as usize);
        let read = self.file.read(&mut buffer[..most]);
        match &read {
            Ok(read) => self.left -= *read as u64,
            Err(error) => self.failed |= error.kind() != ErrorKind::Interrupted,
        }
        read
    }
}

impl Seek for Bounded {
    fn seek(&mut self, to: SeekFrom) -> std::io::Result<u64> {
        self.file.seek(to)
    }
}

fn over_the_limit(error: &FileParseError) -> bool {
    let mut cause = error.source();
    while let Some(error) = cause {
        if let Some(AllocationError::LimitExceeded) = error.downcast_ref() {
            return true;
        }
        cause = error.source();
    }
    false
}

fn parse(reader: &mut BufReader<Bounded>, path: &Path) -> Result<Reading, FileParseError> {
    // By what it holds, else by its name.
    let kind = Probe::new(&mut *reader).guess_file_type()?.file_type();
    let kind = kind.or_else(|| FileType::from_path(path));
    reader.seek(SeekFrom::Start(0))?;

    let options = ParseOptions::new().read_cover_art(false);
    let mut raw = Raw::default();
    let (format, file): (_, TaggedFile) = match kind {
        Some(FileType::Flac) => {
            let file = FlacFile::read_from(reader, options)?;
            raw.vorbis(file.vorbis_comments());
            raw.id3(file.id3v2());
            ("flac", file.into())
        }
        Some(FileType::Mpeg) => {
            let file = MpegFile::read_from(reader, options)?;
            raw.id3(file.id3v2());
            raw.ape(file.ape());
            ("mp3", file.into())
        }
        Some(FileType::Aac) => {
            let file = AacFile::read_from(reader, options)?;
            raw.id3(file.id3v2());
            ("aac", file.into())
        }
        Some(FileType::Mp4) => {
            let file = Mp4File::read_from(reader, options)?;
            raw.mp4(file.ilst());
            let format = match file.properties().codec() {
                Some(Mp4Codec::ALAC) => "alac",
                Some(Mp4Codec::FLAC) => "flac",
                Some(Mp4Codec::MP3) => "mp3",
                _ => "aac",
            };
            (format, file.into())
        }
        Some(FileType::Vorbis) => {
            let file = VorbisFile::read_from(reader, options)?;
            raw.vorbis(Some(file.vorbis_comments()));
            ("vorbis", file.into())
        }
        Some(FileType::Opus) => {
            let file = OpusFile::read_from(reader, options)?;
            raw.vorbis(Some(file.vorbis_comments()));
            ("opus", file.into())
        }
        Some(FileType::Wav) => {
            let file = WavFile::read_from(reader, options)?;
            raw.id3(file.id3v2());
            raw.riff(file.riff_info());
            ("wav", file.into())
        }
        Some(FileType::Aiff) => {
            let file = AiffFile::read_from(reader, options)?;
            raw.id3(file.id3v2());
            ("aiff", file.into())
        }
        Some(FileType::WavPack) => {
            let file = WavPackFile::read_from(reader, options)?;
            raw.ape(file.ape());
            ("wavpack", file.into())
        }
        _ => return Err(std::io::Error::other("not a format that is read").into()),
    };
    // Those that have no name of their own for what they hold.
    for tag in file.tags() {
        if matches!(
            tag.tag_type(),
            TagType::Id3v1 | TagType::AiffText | TagType::Lyrics3 | TagType::Lyrics3v2
        ) {
            raw.positions(tag);
        }
    }
    Ok(reading(format, &file, raw))
}

/// Every tag of a file, as it names them. The value is `None` for what is not text.
#[derive(Debug, Default)]
pub struct Raw {
    pub tags: Vec<(String, Option<String>)>,
    size: usize,
}

impl Raw {
    fn keep(&mut self, name: &str, value: Option<&str>) {
        let name = without_nul(cut(name, LONGEST_NAME));
        let value = value.map(|value| without_nul(cut(value, LARGEST_VALUE)));
        let size = name.len() + value.as_ref().map_or(0, String::len);
        if self.tags.len() < MOST_TAGS && self.size + size <= LARGEST_TAGS {
            self.size += size;
            self.tags.push((name, value));
        }
    }

    fn text(&mut self, name: &str, value: &str) {
        self.keep(name, Some(value));
    }

    /// ID3 puts several values in one, between NUL characters.
    fn values(&mut self, name: &str, values: &str) {
        for value in values.split('\0').filter(|value| !value.is_empty()) {
            self.text(name, value);
        }
    }

    fn vorbis(&mut self, tag: Option<&VorbisComments>) {
        for (name, value) in tag.into_iter().flat_map(VorbisComments::items) {
            self.text(name, value);
        }
    }

    fn id3(&mut self, tag: Option<&Id3v2Tag>) {
        for frame in tag.into_iter().flatten() {
            let id = frame.id_str();
            let named = |name: &str| match name {
                "" => id.to_owned(),
                name => format!("{id}:{}", cut(name, LONGEST_NAME)),
            };
            match frame {
                Frame::Text(frame) => self.values(id, &frame.value),
                Frame::UserText(frame) => self.values(&named(&frame.description), &frame.content),
                Frame::Url(frame) => self.text(id, frame.url()),
                Frame::UserUrl(frame) => self.text(&named(&frame.description), &frame.content),
                Frame::Comment(frame) => self.text(&named(&frame.description), &frame.content),
                Frame::UnsynchronizedText(frame) => {
                    self.text(&named(&frame.description), &frame.content);
                }
                Frame::Timestamp(frame) => self.text(id, &frame.timestamp.to_string()),
                Frame::KeyValue(frame) => {
                    for (key, value) in frame.key_value_pairs.iter() {
                        self.text(&named(key), value);
                    }
                }
                Frame::UniqueFileIdentifier(frame) => {
                    let value = std::str::from_utf8(&frame.identifier).ok();
                    self.keep(&named(&frame.owner), value);
                }
                Frame::Private(frame) => self.keep(&named(&frame.owner), None),
                _ => self.keep(id, None),
            }
        }
    }

    fn ape(&mut self, tag: Option<&ApeTag>) {
        for item in tag.into_iter().flatten() {
            match item.text_values() {
                Some(values) => values.for_each(|value| self.text(item.key(), value)),
                None => self.keep(item.key(), None),
            }
        }
    }

    fn riff(&mut self, tag: Option<&RiffInfoList>) {
        for (name, value) in tag.into_iter().flatten() {
            self.text(name, value);
        }
    }

    fn mp4(&mut self, tag: Option<&Ilst>) {
        for atom in tag.into_iter().flatten() {
            let name: String = match atom.ident() {
                // Latin-1: many start with `©`.
                AtomIdent::Fourcc(name) => name.iter().copied().map(char::from).collect(),
                AtomIdent::Freeform { mean, name } => format!(
                    "----:{}:{}",
                    cut(mean, LONGEST_NAME),
                    cut(name, LONGEST_NAME)
                ),
            };
            for data in atom.data() {
                match data {
                    AtomData::UTF8(value) | AtomData::UTF16(value) => self.text(&name, value),
                    AtomData::SignedInteger(value) => self.text(&name, &value.to_string()),
                    AtomData::UnsignedInteger(value) => self.text(&name, &value.to_string()),
                    AtomData::Bool(value) => self.text(&name, &u8::from(*value).to_string()),
                    AtomData::Unknown { data, .. } => match (name.as_str(), data.as_slice()) {
                        ("trkn" | "disk", [_, _, high, low, total_high, total_low, ..]) => {
                            let number = u16::from_be_bytes([*high, *low]);
                            let total = u16::from_be_bytes([*total_high, *total_low]);
                            self.text(&name, &format!("{number}/{total}"));
                        }
                        _ => self.keep(&name, None),
                    },
                    AtomData::Picture(_) => self.keep(&name, None),
                }
            }
        }
    }

    fn positions(&mut self, tag: &Tag) {
        for item in tag.items() {
            let name = match item.key().map_key(tag.tag_type()) {
                Some(name) => name.to_owned(),
                None => format!("{:?}", item.key()),
            };
            self.keep(&name, item.value().text());
        }
    }
}

/// The tags of a file, the one its format prefers first.
struct Tags<'a>(Vec<&'a Tag>);

impl Tags<'_> {
    /// Those of the first tag that has some.
    fn all(&self, key: ItemKey) -> Vec<&str> {
        self.0
            .iter()
            .map(|tag| {
                let items = tag.items().filter(|item| item.key() == key);
                let values = items.filter_map(|item| item.value().text());
                let values = values.map(str::trim).filter(|value| !value.is_empty());
                values.collect::<Vec<_>>()
            })
            .find(|values| !values.is_empty())
            .unwrap_or_default()
    }

    fn name(&self, key: ItemKey) -> Option<String> {
        self.all(key).first().map(|value| short(value))
    }

    /// As written, several values one after the other.
    fn joined(&self, key: ItemKey) -> Option<String> {
        let values = self.all(key);
        (!values.is_empty()).then(|| short(&values.join("; ")))
    }

    fn number(&self, key: ItemKey) -> Option<i32> {
        let value = self.all(key).first().copied()?;
        let digits = value.find(|it: char| !it.is_ascii_digit());
        let number: i32 = value[..digits.unwrap_or(value.len())].parse().ok()?;
        (number > 0).then_some(number)
    }

    fn ids(&self, key: ItemKey) -> Vec<Uuid> {
        let values = self.all(key);
        let values = values.iter().flat_map(|value| {
            value
                .split(|it: char| !it.is_ascii_hexdigit() && it != '-')
                .filter(|part| !part.is_empty())
        });
        // One that is not an id, and nobody knows whose the others are.
        values
            .map(|value| Uuid::try_parse(value).ok())
            .collect::<Option<_>>()
            .unwrap_or_default()
    }

    /// The people one by one: the list the file has of them, else each value, cut at `;` alone. `/`, `&` and
    /// `feat.` are also in names.
    fn people(&self, list: ItemKey, single: ItemKey, ids: ItemKey, sort: ItemKey) -> Vec<Person> {
        let listed = self.all(list);
        let names = names(if listed.is_empty() {
            self.all(single)
        } else {
            listed
        });
        let ids = self.ids(ids);
        let sort = self::names(self.all(sort));
        let count = names.len();
        let names = names.into_iter().enumerate();
        names
            .map(|(position, name)| Person {
                name,
                mbid: ids.get(position).copied().filter(|_| ids.len() == count),
                sort_name: sort.get(position).cloned().filter(|_| sort.len() == count),
            })
            .collect()
    }
}

fn names(values: Vec<&str>) -> Vec<String> {
    let names = values.into_iter().flat_map(|value| value.split(';'));
    let names = names.map(short).filter(|name| !name.is_empty());
    names.take(MOST_CREDITS).collect()
}

fn reading(format: &'static str, file: &TaggedFile, raw: Raw) -> Reading {
    let mut tags: Vec<&Tag> = file.tags().iter().collect();
    // What each format prefers, but for the RIFF chunks and ID3v1, which cut and lose what they hold.
    tags.sort_by_key(|tag| tag.tag_type() != file.primary_tag_type());
    let tags = Tags(tags);

    let mut credits: Vec<Credit> = tags
        .people(
            ItemKey::TrackArtists,
            ItemKey::TrackArtist,
            ItemKey::MusicBrainzArtistId,
            ItemKey::TrackArtistSortOrder,
        )
        .into_iter()
        .map(|person| Credit {
            person,
            role: "artist",
            detail: None,
        })
        .collect();
    for (key, role) in ROLES {
        for name in names(tags.all(key)) {
            let (name, detail) = match role {
                "performer" => instrument(&name),
                _ => (name, None),
            };
            credits.push(credit(name, role, detail));
        }
    }
    // The musicians of ID3, an instrument each.
    for (name, value) in &raw.tags {
        if let (Some(instrument), Some(value)) = (name.strip_prefix("TMCL:"), value) {
            for name in names(vec![value]) {
                credits.push(credit(name, "performer", Some(short(instrument))));
            }
        }
    }
    credits.truncate(MOST_CREDITS);

    let date = [ItemKey::RecordingDate, ItemKey::ReleaseDate, ItemKey::Year];
    let album = tags.name(ItemKey::AlbumTitle).map(|title| Album {
        release: tags.ids(ItemKey::MusicBrainzReleaseId).first().copied(),
        title,
        sort_title: tags.name(ItemKey::AlbumTitleSortOrder),
        artist: tags
            .joined(ItemKey::AlbumArtist)
            .or_else(|| tags.joined(ItemKey::AlbumArtists)),
        artists: tags.people(
            ItemKey::AlbumArtists,
            ItemKey::AlbumArtist,
            ItemKey::MusicBrainzReleaseArtistId,
            ItemKey::AlbumArtistSortOrder,
        ),
    });
    let words = [ItemKey::Lyrics, ItemKey::UnsyncLyrics];
    let sound = file.properties();
    Reading {
        title: tags.name(ItemKey::TrackTitle),
        sort_title: tags.name(ItemKey::TrackTitleSortOrder),
        artist: tags
            .joined(ItemKey::TrackArtist)
            .or_else(|| tags.joined(ItemKey::TrackArtists)),
        disc: tags.number(ItemKey::DiscNumber),
        number: tags.number(ItemKey::TrackNumber),
        date: date.into_iter().find_map(|key| tags.name(key)),
        genres: names(tags.all(ItemKey::Genre)),
        lyrics: words
            .into_iter()
            .find_map(|key| tags.all(key).first().copied())
            .map(|words| without_nul(cut(words, LARGEST_VALUE))),
        recording: tags.ids(ItemKey::MusicBrainzRecordingId).first().copied(),
        release_track: tags.ids(ItemKey::MusicBrainzTrackId).first().copied(),
        credits,
        album,
        raw,
        format,
        duration: i32::try_from(sound.duration().as_millis()).unwrap_or(i32::MAX),
        bitrate: sound
            .audio_bitrate()
            .or(sound.overall_bitrate())
            .and_then(|it| it.try_into().ok()),
        sample_rate: sound.sample_rate().and_then(|it| it.try_into().ok()),
        bit_depth: sound.bit_depth().map(i32::from),
        channels: sound.channels().map(i32::from),
    }
}

fn credit(name: String, role: &'static str, detail: Option<String>) -> Credit {
    Credit {
        person: Person {
            name,
            mbid: None,
            sort_name: None,
        },
        role,
        detail,
    }
}

/// `Name (guitar)`.
fn instrument(name: &str) -> (String, Option<String>) {
    match name.strip_suffix(')').and_then(|it| it.rsplit_once(" (")) {
        Some((name, detail)) if !name.is_empty() && !detail.is_empty() => {
            (name.to_owned(), Some(detail.to_owned()))
        }
        _ => (name.to_owned(), None),
    }
}

fn short(value: &str) -> String {
    let value = without_nul(value.trim());
    value.chars().take(LONGEST_NAME).collect()
}

/// No more than so many bytes, and whole characters.
fn cut(value: &str, bytes: usize) -> &str {
    &value[..value.floor_char_boundary(bytes)]
}

/// PostgreSQL takes no NUL character in a text.
fn without_nul(value: &str) -> String {
    value.replace('\0', "")
}

#[cfg(test)]
mod tests {
    use lofty::tag::{ItemValue, TagItem};

    use super::*;

    fn tag(items: &[(ItemKey, &str)]) -> Tag {
        let mut tag = Tag::new(TagType::VorbisComments);
        for (key, value) in items {
            tag.push_unchecked(TagItem::new(*key, ItemValue::Text((*value).to_owned())));
        }
        tag
    }

    fn people(items: &[(ItemKey, &str)]) -> Vec<(String, bool)> {
        let tag = tag(items);
        let people = Tags(vec![&tag]).people(
            ItemKey::TrackArtists,
            ItemKey::TrackArtist,
            ItemKey::MusicBrainzArtistId,
            ItemKey::TrackArtistSortOrder,
        );
        people
            .into_iter()
            .map(|person| (person.name, person.mbid.is_some()))
            .collect()
    }

    #[test]
    fn people_are_told_apart_without_guessing() {
        const ONE: &str = "00000000-0000-4000-8000-000000000001";
        const TWO: &str = "00000000-0000-4000-8000-000000000002";
        let is = |name: &str, known| (name.to_owned(), known);
        assert_eq!(
            people(&[(ItemKey::TrackArtist, "A / B & C feat. D")]),
            [is("A / B & C feat. D", false)]
        );
        assert_eq!(
            people(&[(ItemKey::TrackArtist, "A; B;")]),
            [is("A", false), is("B", false)]
        );
        assert_eq!(
            people(&[
                (ItemKey::TrackArtist, "A feat. B"),
                (ItemKey::TrackArtists, "A"),
                (ItemKey::TrackArtists, "B"),
                (ItemKey::MusicBrainzArtistId, &format!("{ONE}/{TWO}")),
            ]),
            [is("A", true), is("B", true)]
        );
        // Two ids for one name: nobody knows whose they are.
        assert_eq!(
            people(&[
                (ItemKey::TrackArtist, "A feat. B"),
                (ItemKey::MusicBrainzArtistId, ONE),
                (ItemKey::MusicBrainzArtistId, TWO),
            ]),
            [is("A feat. B", false)]
        );
    }

    #[test]
    fn the_instrument_is_taken_out_of_the_name() {
        assert_eq!(
            instrument("A (B) (bass guitar)"),
            ("A (B)".to_owned(), Some("bass guitar".to_owned()))
        );
        assert_eq!(instrument("A"), ("A".to_owned(), None));
        assert_eq!(instrument(" (guitar)").1, None);
    }

    #[test]
    fn a_number_is_read_up_to_what_is_not_one() {
        let number =
            |value| Tags(vec![&tag(&[(ItemKey::TrackNumber, value)])]).number(ItemKey::TrackNumber);
        assert_eq!(number("03/12"), Some(3));
        assert_eq!(number("A1"), None);
        assert_eq!(number("0"), None);
        assert_eq!(number("99999999999"), None);
    }

    #[test]
    fn what_is_kept_is_bounded() {
        let mut raw = Raw::default();
        raw.text("LONG", &"é".repeat(LARGEST_VALUE));
        assert_eq!(raw.tags[0].1.as_ref().unwrap().len(), LARGEST_VALUE);
        for _ in 0..2 * MOST_TAGS {
            raw.text("NAME", "a value\0");
        }
        assert_eq!(raw.tags.len(), MOST_TAGS);
        assert_eq!(raw.tags[1].1.as_deref(), Some("a value"));
        for _ in 0..10 {
            raw.text("LONG", &"a".repeat(LARGEST_VALUE));
        }
        assert!(raw.size <= LARGEST_TAGS);
    }
}
