//! What a batch of files said, written in one transaction. Written twice, it is the same: a file is known by its
//! path, a track by its file, an artist and an album by their key.
//!
//! The rows go to PostgreSQL as one JSON each time: a query per table and not one per file.

use std::collections::HashMap;
use std::os::unix::ffi::OsStrExt;
use std::path::Path;

use aws_lc_rs::digest::{SHA256, digest};
use serde::Serialize;
use sqlx::{PgConnection, PgPool, Row};
use uuid::Uuid;

use super::folder::Found;
use super::problems::Reason;
use super::tags::{Album, METHOD, Person, Reading};

#[derive(Serialize)]
struct FileRow {
    id: Uuid,
    path: String,
    size: i64,
    modified: i64,
    lyrics_size: Option<i64>,
    lyrics_modified: Option<i64>,
    method: i32,
    problem: Option<&'static str>,
}

#[derive(Serialize)]
struct ArtistRow {
    id: Uuid,
    key: String,
    mbid: Option<Uuid>,
    name: String,
    sort_name: Option<String>,
}

#[derive(Serialize)]
struct AlbumRow {
    id: Uuid,
    key: String,
    release: Option<Uuid>,
    title: String,
    sort_title: Option<String>,
    artist: Option<String>,
    date: Option<String>,
}

#[derive(Serialize)]
struct TrackRow {
    id: Uuid,
    file: Uuid,
    album: Option<Uuid>,
    title: String,
    sort_title: Option<String>,
    artist: Option<String>,
    disc: Option<i32>,
    number: Option<i32>,
    date: Option<String>,
    genres: Vec<String>,
    lyrics: Option<String>,
    recording: Option<Uuid>,
    release_track: Option<Uuid>,
    format: String,
    duration: i32,
    bitrate: Option<i32>,
    sample_rate: Option<i32>,
    bit_depth: Option<i32>,
    channels: Option<i32>,
}

#[derive(Serialize)]
struct CreditRow {
    track: Option<Uuid>,
    album: Option<Uuid>,
    artist: Uuid,
    role: String,
    position: usize,
    detail: Option<String>,
}

#[derive(Serialize)]
struct RawRow {
    file: Uuid,
    tags: Vec<(String, Option<String>)>,
}

pub async fn save(
    database: &PgPool,
    files: Vec<(Found, Result<Reading, Reason>)>,
) -> Result<(), sqlx::Error> {
    if files.is_empty() {
        return Ok(());
    }
    let mut change = database.begin().await?;
    let known = save_files(&mut change, &files).await?;
    let read: Vec<(Uuid, Found, Reading)> = files
        .into_iter()
        .filter_map(|(found, read)| Some((known[&hex(&found.path)], found, read.ok()?)))
        .collect();
    let artists = save_artists(&mut change, &read).await?;
    let albums = save_albums(&mut change, &read).await?;

    let mut credits = Vec::new();
    for (key, id) in &albums {
        // The last file that has it, as for the rest of the album.
        let album = read
            .iter()
            .rev()
            .filter_map(|(_, found, reading)| Some((found, reading.album.as_ref()?)))
            .find(|(found, album)| album_key(album, &found.path) == *key);
        let people = album.into_iter().flat_map(|(_, album)| &album.artists);
        credits.extend(people.enumerate().map(|(position, person)| CreditRow {
            track: None,
            album: Some(*id),
            artist: artists[&artist_key(person)],
            role: "artist".to_owned(),
            position,
            detail: None,
        }));
    }
    let mut rows = Vec::new();
    let mut raw = Vec::new();
    let mut credited = Vec::new();
    for (file, found, reading) in read {
        let album = reading.album.as_ref();
        rows.push(TrackRow {
            id: Uuid::now_v7(),
            file,
            album: album.map(|album| albums[&album_key(album, &found.path)]),
            title: reading.title.unwrap_or_else(|| file_name(&found.path)),
            sort_title: reading.sort_title,
            artist: reading.artist,
            disc: reading.disc,
            number: reading.number,
            date: reading.date,
            genres: reading.genres,
            lyrics: reading.lyrics,
            recording: reading.recording,
            release_track: reading.release_track,
            format: reading.format,
            duration: reading.duration,
            bitrate: reading.bitrate,
            sample_rate: reading.sample_rate,
            bit_depth: reading.bit_depth,
            channels: reading.channels,
        });
        raw.push(RawRow {
            file,
            tags: reading.raw.tags,
        });
        credited.push((file, reading.credits));
    }
    let tracks = save_tracks(&mut change, &rows).await?;
    for (file, people) in credited {
        let mut positions = HashMap::new();
        for credit in people {
            let position = positions.entry(credit.role.clone()).or_insert(0);
            credits.push(CreditRow {
                track: Some(tracks[&file]),
                album: None,
                artist: artists[&artist_key(&credit.person)],
                role: credit.role,
                position: *position,
                detail: credit.detail,
            });
            *position += 1;
        }
    }
    let (tracks, albums): (Vec<Uuid>, Vec<Uuid>) = (
        tracks.into_values().collect(),
        albums.into_values().collect(),
    );
    save_credits(&mut change, tracks, albums, &credits).await?;
    sqlx::query(
        "insert into raw_tags (file, tags)
         select file, tags from jsonb_to_recordset($1::jsonb) as new (file uuid, tags jsonb)
         on conflict (file) do update set tags = excluded.tags",
    )
    .bind(json(&raw)?)
    .execute(&mut *change)
    .await?;
    change.commit().await
}

/// The id of each, by its path in hexadecimal. One already known keeps its own.
async fn save_files(
    change: &mut PgConnection,
    files: &[(Found, Result<Reading, Reason>)],
) -> Result<HashMap<String, Uuid>, sqlx::Error> {
    let rows: Vec<FileRow> = files
        .iter()
        .map(|(found, read)| FileRow {
            id: Uuid::now_v7(),
            path: format!("\\x{}", hex(&found.path)),
            size: found.stamp.size,
            modified: found.stamp.modified,
            lyrics_size: found.lyrics.as_ref().map(|(_, stamp)| stamp.size),
            lyrics_modified: found.lyrics.as_ref().map(|(_, stamp)| stamp.modified),
            method: METHOD,
            problem: read.as_ref().err().map(|reason| reason.name()),
        })
        .collect();
    let rows = sqlx::query(
        "insert into files (id, path, size, modified, lyrics_size, lyrics_modified, method, problem, identified)
         select id, path, size, modified, lyrics_size, lyrics_modified, method, problem, problem is null
         from jsonb_to_recordset($1::jsonb) as new (
             id uuid, path bytea, size bigint, modified bigint, lyrics_size bigint, lyrics_modified bigint,
             method integer, problem text
         )
         on conflict (sha256(path)) where not replaced do update set
             -- One that changed and could not be read may be another one: to be seen once it can.
             identified = excluded.identified or files.identified
                 and (files.size, files.modified) = (excluded.size, excluded.modified),
             size = excluded.size, modified = excluded.modified, lyrics_size = excluded.lyrics_size,
             lyrics_modified = excluded.lyrics_modified, method = excluded.method, problem = excluded.problem,
             missing_since = null
         returning encode(path, 'hex') as key, id",
    )
    .bind(json(&rows)?)
    .fetch_all(change)
    .await?;
    by_key(rows)
}

async fn save_artists(
    change: &mut PgConnection,
    read: &[(Uuid, Found, Reading)],
) -> Result<HashMap<String, Uuid>, sqlx::Error> {
    let mut rows = HashMap::new();
    for (_, _, reading) in read {
        let credited = reading.credits.iter().map(|credit| &credit.person);
        let album = reading.album.iter().flat_map(|album| &album.artists);
        for person in credited.chain(album) {
            let key = artist_key(person);
            let row = rows.entry(key.clone()).or_insert_with(|| ArtistRow {
                id: Uuid::now_v7(),
                key,
                mbid: person.mbid,
                name: person.name.clone(),
                sort_name: None,
            });
            row.sort_name = person.sort_name.clone().or(row.sort_name.take());
        }
    }
    let rows: Vec<ArtistRow> = rows.into_values().collect();
    let rows = sqlx::query(
        "insert into artists (id, key, mbid, name, sort_name)
         select id, key, mbid, name, sort_name
         from jsonb_to_recordset($1::jsonb) as new (id uuid, key text, mbid uuid, name text, sort_name text)
         on conflict (key) do update set
             name = excluded.name, sort_name = coalesce(excluded.sort_name, artists.sort_name)
         returning key, id",
    )
    .bind(json(&rows)?)
    .fetch_all(change)
    .await?;
    by_key(rows)
}

async fn save_albums(
    change: &mut PgConnection,
    read: &[(Uuid, Found, Reading)],
) -> Result<HashMap<String, Uuid>, sqlx::Error> {
    let mut rows = HashMap::new();
    for (_, found, reading) in read {
        let Some(album) = &reading.album else {
            continue;
        };
        let key = album_key(album, &found.path);
        rows.insert(
            key.clone(),
            AlbumRow {
                id: Uuid::now_v7(),
                key,
                release: album.release,
                title: album.title.clone(),
                sort_title: album.sort_title.clone(),
                artist: album.artist.clone(),
                date: reading.date.clone(),
            },
        );
    }
    let rows: Vec<AlbumRow> = rows.into_values().collect();
    let rows = sqlx::query(
        "insert into albums (id, key, release, title, sort_title, artist, date)
         select id, key, release, title, sort_title, artist, date
         from jsonb_to_recordset($1::jsonb) as new (
             id uuid, key text, release uuid, title text, sort_title text, artist text, date text
         )
         on conflict (key) do update set
             title = excluded.title, sort_title = excluded.sort_title, artist = excluded.artist,
             date = excluded.date
         returning key, id",
    )
    .bind(json(&rows)?)
    .fetch_all(change)
    .await?;
    by_key(rows)
}

/// The id of each, by its file. The track of a file already known keeps its own.
async fn save_tracks(
    change: &mut PgConnection,
    rows: &[TrackRow],
) -> Result<HashMap<Uuid, Uuid>, sqlx::Error> {
    let rows = sqlx::query_as(
        "insert into tracks (id, file, album, title, sort_title, artist, disc, number, date, genres, lyrics,
                             recording, release_track, format, duration, bitrate, sample_rate, bit_depth, channels)
         select id, file, album, title, sort_title, artist, disc, number, date, genres, lyrics,
                recording, release_track, format, duration, bitrate, sample_rate, bit_depth, channels
         from jsonb_to_recordset($1::jsonb) as new (
             id uuid, file uuid, album uuid, title text, sort_title text, artist text, disc integer,
             number integer, date text, genres text[], lyrics text, recording uuid, release_track uuid,
             format text, duration integer, bitrate integer, sample_rate integer, bit_depth integer,
             channels integer
         )
         on conflict (file) do update set
             album = excluded.album, title = excluded.title, sort_title = excluded.sort_title,
             artist = excluded.artist, disc = excluded.disc, number = excluded.number, date = excluded.date,
             genres = excluded.genres, lyrics = excluded.lyrics, recording = excluded.recording,
             release_track = excluded.release_track, format = excluded.format, duration = excluded.duration,
             bitrate = excluded.bitrate, sample_rate = excluded.sample_rate, bit_depth = excluded.bit_depth,
             channels = excluded.channels
         returning file, id",
    )
    .bind(json(&rows)?)
    .fetch_all(change)
    .await?;
    Ok(rows.into_iter().collect())
}

/// In place of those these tracks and these albums had.
async fn save_credits(
    change: &mut PgConnection,
    tracks: Vec<Uuid>,
    albums: Vec<Uuid>,
    rows: &[CreditRow],
) -> Result<(), sqlx::Error> {
    sqlx::query("delete from credits where track = any($1) or album = any($2)")
        .bind(tracks)
        .bind(albums)
        .execute(&mut *change)
        .await?;
    sqlx::query(
        "insert into credits (track, album, artist, role, position, detail)
         select track, album, artist, role, position, detail
         from jsonb_to_recordset($1::jsonb) as new (
             track uuid, album uuid, artist uuid, role text, position integer, detail text
         )",
    )
    .bind(json(&rows)?)
    .execute(&mut *change)
    .await?;
    Ok(())
}

fn by_key(rows: Vec<sqlx::postgres::PgRow>) -> Result<HashMap<String, Uuid>, sqlx::Error> {
    rows.into_iter()
        .map(|row| Ok((row.try_get("key")?, row.try_get("id")?)))
        .collect()
}

pub fn json(rows: &impl Serialize) -> Result<String, sqlx::Error> {
    serde_json::to_string(rows).map_err(|error| sqlx::Error::Encode(Box::new(error)))
}

pub fn hex(path: &Path) -> String {
    hexadecimal(path.as_os_str().as_bytes())
}

fn hexadecimal(bytes: &[u8]) -> String {
    bytes.iter().map(|byte| format!("{byte:02x}")).collect()
}

fn artist_key(person: &Person) -> String {
    match person.mbid {
        Some(id) => format!("id {id}"),
        None => format!("name {}", person.name.to_lowercase()),
    }
}

/// A hash: a title, an artist and a path together are longer than what an index takes.
fn album_key(album: &Album, file: &Path) -> String {
    if let Some(release) = album.release {
        return format!("id {release}");
    }
    let artist = album.artist.as_deref().unwrap_or_default().to_lowercase();
    let folder = file.parent().unwrap_or(Path::new(""));
    let parts = [
        artist.as_bytes(),
        album.title.to_lowercase().as_bytes(),
        folder.as_os_str().as_bytes(),
    ]
    .join(&0);
    format!("hash {}", hexadecimal(digest(&SHA256, &parts).as_ref()))
}

fn file_name(path: &Path) -> String {
    let name = path.file_stem().unwrap_or_default();
    name.to_string_lossy().into_owned()
}
