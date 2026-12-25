//! What a music file says of itself. **Untrusted input**: what is kept of a file is bounded here, and one that
//! makes the library panic is a damaged file. What it costs to read is bounded by `reader`, which runs this.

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
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use super::problems::Reason;

/// The version of what is done here. Raised, every file is read again by the next scan.
pub const METHOD: i32 = 1;

/// The largest single value, in bytes. All that a file takes is bounded by `reader`.
const LARGEST_TAG: usize = 64 << 20;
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

#[derive(Debug, Serialize, Deserialize)]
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
    pub format: String,
    /// In milliseconds.
    pub duration: i32,
    pub bitrate: Option<i32>,
    pub sample_rate: Option<i32>,
    pub bit_depth: Option<i32>,
    pub channels: Option<i32>,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct Album {
    pub release: Option<Uuid>,
    pub title: String,
    pub sort_title: Option<String>,
    pub artist: Option<String>,
    pub artists: Vec<Person>,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct Credit {
    pub person: Person,
    pub role: String,
    pub detail: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Person {
    pub name: String,
    pub mbid: Option<Uuid>,
    pub sort_name: Option<String>,
}

#[derive(Debug, Serialize, Deserialize)]
pub enum Failed {
    /// It is not there any more: the next scan will say so.
    Gone,
    Because(Reason),
}

/// Reads the tags and what the sound is made of, never the sound itself.
pub fn read(path: &Path) -> Result<Reading, Failed> {
    read_from(open(path)?, path).map_err(Failed::Because)
}

/// A file of the music folder, for reading alone.
pub fn open(path: &Path) -> Result<File, Failed> {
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
    Ok(file)
}

fn read_from(file: impl Read + Seek, path: &Path) -> Result<Reading, Reason> {
    apply_global_options(
        GlobalOptions::new()
            .allocation_limit(LARGEST_TAG)
            .preserve_format_specific_items(false),
    );
    let mut source = Source::new(file).map_err(|_| Reason::Refused)?;
    let read = catch_unwind(AssertUnwindSafe(|| parse(&mut source, path)));
    match read {
        // Even when something was read: the library keeps some errors for itself, and what they cost is unknown.
        _ if source.failed => Err(Reason::Refused),
        Ok(Ok(Some(reading))) => Ok(reading),
        Ok(Ok(None)) => Err(Reason::Unsupported),
        Ok(Err(error)) if over_the_limit(&error) => Err(Reason::TooLarge),
        _ => Err(Reason::Damaged),
    }
}

/// The words of a `.lrc`. `None` when it holds none.
pub fn read_lyrics(path: &Path) -> std::io::Result<Option<String>> {
    let file = OpenOptions::new()
        .read(true)
        .custom_flags(libc::O_NOFOLLOW | libc::O_NONBLOCK)
        .open(path)?;
    let mut bytes = Vec::new();
    file.take(LARGEST_VALUE as u64).read_to_end(&mut bytes)?;
    let words = String::from_utf8_lossy(&bytes);
    let words = without_nul(words.trim_start_matches('\u{feff}').trim());
    Ok((!words.is_empty()).then(|| cut(&words, LARGEST_VALUE).to_owned()))
}

/// A file that remembers whether the system failed to give it. The library moves in it at each frame of some
/// formats: what was read ahead is kept when the place asked for is in it.
struct Source<R> {
    file: BufReader<R>,
    size: u64,
    position: u64,
    failed: bool,
}

impl<R: Read + Seek> Source<R> {
    fn new(mut file: R) -> std::io::Result<Source<R>> {
        let size = file.seek(SeekFrom::End(0))?;
        file.seek(SeekFrom::Start(0))?;
        Ok(Source {
            file: BufReader::new(file),
            size,
            position: 0,
            failed: false,
        })
    }
}

impl<R: Read> Read for Source<R> {
    fn read(&mut self, buffer: &mut [u8]) -> std::io::Result<usize> {
        let read = self.file.read(buffer);
        match &read {
            Ok(read) => self.position += *read as u64,
            Err(error) => self.failed |= error.kind() != ErrorKind::Interrupted,
        }
        read
    }
}

impl<R: Read + Seek> Seek for Source<R> {
    fn seek(&mut self, to: SeekFrom) -> std::io::Result<u64> {
        let place = match to {
            SeekFrom::Start(place) => Some(place),
            SeekFrom::Current(by) => self.position.checked_add_signed(by),
            SeekFrom::End(by) => self.size.checked_add_signed(by),
        };
        let place = place
            .filter(|place| i64::try_from(*place).is_ok())
            .ok_or(ErrorKind::InvalidInput)?;
        let moved = self.file.seek_relative(place as i64 - self.position as i64);
        self.failed |= moved.is_err();
        moved?;
        self.position = place;
        Ok(place)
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

/// `None`: it is music, that the library does not read.
fn parse<R: Read + Seek>(
    reader: &mut Source<R>,
    path: &Path,
) -> Result<Option<Reading>, FileParseError> {
    let mut first = [0; 4];
    let read = reader.read(&mut first)?;
    reader.seek(SeekFrom::Start(0))?;
    // By what it holds, else by its name.
    let kind = Probe::new(&mut *reader).guess_file_type()?.file_type();
    reader.seek(SeekFrom::Start(0))?;
    // An Ogg that holds something else, FLAC most often: the library looks further in it, and takes it for a
    // format that it is not.
    if &first[..read] == b"OggS" && !matches!(kind, Some(FileType::Vorbis | FileType::Opus)) {
        return Ok(None);
    }
    let kind = kind.or_else(|| FileType::from_path(path));

    let options = ParseOptions::new().read_cover_art(false);
    // For Vorbis comments alone. In ID3 and MP4, the library brings the old names to those of today, and finds
    // the date, the genre and the people by these.
    let as_written = ParseOptions::new()
        .read_cover_art(false)
        .implicit_conversions(false);
    let mut raw = Raw::default();
    let (format, file): (_, TaggedFile) = match kind {
        Some(FileType::Flac) => {
            let file = FlacFile::read_from(reader, as_written)?;
            raw.vorbis(file.vorbis_comments());
            // One before the sound, which some programs write: read again, with its old names understood.
            let file = if file.id3v2().is_some() {
                reader.seek(SeekFrom::Start(0))?;
                FlacFile::read_from(reader, options)?
            } else {
                file
            };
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
            let file = VorbisFile::read_from(reader, as_written)?;
            raw.vorbis(Some(file.vorbis_comments()));
            ("vorbis", file.into())
        }
        Some(FileType::Opus) => {
            let file = OpusFile::read_from(reader, as_written)?;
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
        Some(_) => return Ok(None),
        None => return Err(std::io::Error::other("nothing that is known").into()),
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
    Ok(Some(reading(format, &file, raw)))
}

/// Every tag of a file, as it names them. The value is `None` for what is not text.
#[derive(Debug, Default, Serialize, Deserialize)]
pub struct Raw {
    pub tags: Vec<(String, Option<String>)>,
    #[serde(skip)]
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
    // What each format prefers, and last the RIFF chunks and ID3v1, which cut and lose what they hold.
    tags.sort_by_key(|tag| match tag.tag_type() {
        TagType::Id3v1 | TagType::RiffInfo => 2,
        kind if kind == file.primary_tag_type() => 0,
        _ => 1,
    });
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
            role: "artist".to_owned(),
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
        format: format.to_owned(),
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
        role: role.to_owned(),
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
    use std::io::Cursor;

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

    /// A disk that fails after so many bytes.
    struct Failing {
        file: Cursor<Vec<u8>>,
        from: u64,
    }

    impl Read for Failing {
        fn read(&mut self, buffer: &mut [u8]) -> std::io::Result<usize> {
            let left = self.from.saturating_sub(self.file.position());
            if left == 0 {
                return Err(std::io::Error::other("an invented failure"));
            }
            let most = buffer.len().min(left as usize);
            self.file.read(&mut buffer[..most])
        }
    }

    impl Seek for Failing {
        fn seek(&mut self, to: SeekFrom) -> std::io::Result<u64> {
            self.file.seek(to)
        }
    }

    /// The library finds the duration on the last page, and says nothing when it cannot read it.
    #[test]
    fn a_disk_that_fails_at_the_end_of_a_file_is_not_a_duration_of_zero() {
        let folder = tempfile::tempdir().unwrap();
        let path = folder.path().join("sound.ogg");
        let made = std::process::Command::new("ffmpeg")
            .args(["-nostdin", "-v", "error", "-f", "lavfi"])
            .args(["-i", "sine=duration=5", "-c:a", "libvorbis"])
            .arg(&path)
            .status()
            .expect("the tests need the program `ffmpeg`");
        assert!(made.success());
        let sound = std::fs::read(&path).unwrap();
        let size = sound.len() as u64;
        let read = |from| {
            let file = Cursor::new(sound.clone());
            read_from(Failing { file, from }, &path).map(|reading| reading.duration > 0)
        };
        assert_eq!(read(u64::MAX), Ok(true));
        assert_eq!(read(size - 10), Err(Reason::Refused));
    }

    /// What was read ahead serves again, and the place is the right one.
    #[test]
    fn a_move_in_a_file_gives_what_is_there() {
        let bytes: Vec<u8> = (0..60_000_u32).map(|it| (it % 251) as u8).collect();
        let mut source = Source::new(Cursor::new(bytes.clone())).unwrap();
        for (to, place) in [
            (SeekFrom::Start(10), 10),
            (SeekFrom::Current(7), 18),
            (SeekFrom::Current(-5), 14),
            (SeekFrom::Start(50_000), 50_000),
            (SeekFrom::Current(-20_000), 30_001),
            (SeekFrom::End(-1), 59_999),
        ] {
            assert_eq!(source.seek(to).unwrap(), place);
            assert_eq!(source.stream_position().unwrap(), place);
            let mut byte = [0];
            source.read_exact(&mut byte).unwrap();
            assert_eq!(byte[0], bytes[place as usize], "at {place}");
        }
        assert!(source.seek(SeekFrom::Current(-60_001)).is_err());
        assert!(!source.failed);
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
