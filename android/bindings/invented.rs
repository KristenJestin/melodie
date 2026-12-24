//! An invented library, always the same for a given size: the one the tests search and the one
//! the device is given. Shared by `tests/` and `examples/`.

use melodie_core::db;
use serde_json::json;
use std::path::Path;

/// The title of one track only.
pub const TITLE: &str = "Forêt brûlée à Noël";

const WORDS: [&str; 32] = [
    "Étoile",
    "Rivière",
    "Ombre",
    "Fenêtre",
    "Lanterne",
    "Orage",
    "Jardin",
    "Marée",
    "Velours",
    "Poussière",
    "Écho",
    "Falaise",
    "Brume",
    "Horizon",
    "Cendre",
    "Voilier",
    "Copper",
    "Winter",
    "Silent",
    "Harbour",
    "Golden",
    "Mirror",
    "Thunder",
    "Paper",
    "Hollow",
    "Crystal",
    "Distant",
    "Marble",
    "Velvet",
    "Northern",
    "Broken",
    "Garden",
];

const GENRES: [&str; 10] = [
    "Rock",
    "Pop",
    "Jazz",
    "Electro",
    "Metal",
    "Folk",
    "Rap",
    "Classical",
    "Blues",
    "Soul",
];

/// Two words and a number: a word is in one name out of sixteen, a pair in one out of a thousand.
fn name(i: usize) -> String {
    let (a, b) = (WORDS[i % 32], WORDS[(i / 32) % 32]);
    format!("{a} {b} {}", i / 1024)
}

/// Writes the copy: ten tracks an album, two albums an artist.
pub fn write(path: &Path, tracks: usize) -> anyhow::Result<()> {
    let mut conn = db::create(path)?;
    let tx = conn.transaction()?;
    for a in 0..tracks.div_ceil(20) {
        db::insert_artist(
            &tx,
            &json!({"id": format!("ar{a}"), "name": name(a * 7), "albumCount": 2}),
        )?;
    }
    for a in 0..tracks.div_ceil(10) {
        db::insert_album(
            &tx,
            &json!({
                "id": format!("al{a}"), "name": name(a * 3), "artist": name(a / 2 * 7),
                "artistId": format!("ar{}", a / 2), "songCount": 10, "duration": 2000,
            }),
        )?;
    }
    for i in 0..tracks {
        let (album, artist) = (i / 10, i / 20);
        let title = if i == tracks / 2 {
            TITLE.into()
        } else {
            name(i)
        };
        let plays = if i % 3 == 0 { i % 40 } else { 0 };
        let mut track = json!({
            "id": format!("t{i}"), "title": title, "track": i % 10 + 1, "duration": 200,
            "album": name(album * 3), "albumId": format!("al{album}"),
            "artist": name(artist * 7), "artistId": format!("ar{artist}"),
            "artists": [{"id": format!("ar{artist}")}],
            "genres": [{"name": GENRES[i % 10]}, {"name": GENRES[i / 7 % 10]}],
            "suffix": "flac", "bitRate": 900, "playCount": plays,
        });
        if plays > 0 {
            track["played"] = json!(format!("2026-{:02}-{:02}T12:00:00Z", i % 9 + 1, i % 28 + 1));
        }
        if i % 25 == 0 {
            track["starred"] = json!("2026-01-01T12:00:00Z");
        }
        db::insert_track(&tx, &track)?;
    }
    tx.commit()?;
    Ok(())
}
