//! Mise à jour de la copie locale depuis le serveur.

use crate::api::Client;
use crate::db;
use crate::env::Env;
use crate::state::{Failure, from_api};
use crate::time::now_secs;
use rusqlite::{Connection, Transaction};
use serde_json::Value;
use std::collections::{HashMap, HashSet};
use std::io::IsTerminal;
use std::path::{Path, PathBuf};

const PAGE: usize = 500;

#[derive(Debug, PartialEq, Eq)]
pub enum Kind {
    Full,
    Light,
}

#[derive(Debug)]
pub struct Report {
    pub kind: Kind,
    pub counts: db::Counts,
}

fn call(client: &Client, method: &str, extra: &[(&str, String)]) -> Result<Value, Failure> {
    client
        .call(method, extra)
        .map_err(|e| from_api(e, client.url()))
}

fn list(v: &Value, path: &[&str]) -> Vec<Value> {
    let mut cur = v;
    for k in path {
        cur = &cur[*k];
    }
    cur.as_array().cloned().unwrap_or_default()
}

/// `lastScan` du serveur ; chaîne vide s'il n'en donne pas.
fn last_scan(client: &Client) -> Result<String, Failure> {
    let r = call(client, "getScanStatus", &[])?;
    Ok(r["scanStatus"]["lastScan"]
        .as_str()
        .unwrap_or("")
        .to_string())
}

type Insert = fn(&Transaction, &Value) -> anyhow::Result<bool>;

/// What `search3` is paged through for, in order: kind, label, how a row is kept.
const KINDS: [(&str, &str, Insert); 3] = [
    ("artist", "Artistes", db::insert_artist),
    ("album", "Albums", db::insert_album),
    ("song", "Morceaux", db::insert_track),
];

/// Keeps a page of `items`; how many were new.
fn insert_all(tx: &Transaction, items: &[Value], insert: Insert) -> Result<usize, Failure> {
    let mut fresh = 0;
    for v in items {
        if insert(tx, v)? {
            fresh += 1;
        }
    }
    Ok(fresh)
}

/// Pages through `search3` with an empty query, 500 at a time, from `offset` until nothing is
/// left. `kind`: `artist`, `album` or `song`. `keep` keeps a page, given the offset of the next
/// one, and says how many of its items were new.
fn page_through(
    client: &Client,
    kind: &str,
    label: &str,
    mut offset: usize,
    mut keep: impl FnMut(&[Value], usize) -> Result<usize, Failure>,
) -> Result<usize, Failure> {
    let tty = std::io::stderr().is_terminal();
    let mut total = 0;
    loop {
        let mut p = vec![("query", String::new())];
        for k in ["artist", "album", "song"] {
            p.push((
                match k {
                    "artist" => "artistCount",
                    "album" => "albumCount",
                    _ => "songCount",
                },
                if k == kind {
                    PAGE.to_string()
                } else {
                    "0".into()
                },
            ));
        }
        p.push((
            match kind {
                "artist" => "artistOffset",
                "album" => "albumOffset",
                _ => "songOffset",
            },
            offset.to_string(),
        ));
        let r = call(client, "search3", &p)?;
        let items = list(&r, &["searchResult3", kind]);
        if items.is_empty() {
            break;
        }
        let fresh = keep(&items, offset + items.len())?;
        // Un serveur qui ignore le décalage renverrait toujours la même page.
        if fresh == 0 {
            break;
        }
        total += fresh;
        offset += items.len();
        if tty {
            eprint!("\r{label} : {total}   ");
        }
    }
    if tty {
        eprintln!("\r{label} : {total}   ");
    } else {
        eprintln!("{label} : {total}");
    }
    Ok(total)
}

/// The `changed` date each playlist had when the copy last read its tracks.
fn held_playlists(tx: &Transaction) -> Result<HashMap<String, Option<String>>, Failure> {
    let mut st = tx.prepare("SELECT playlist, changed FROM playlist_synced")?;
    let rows = st.query_map([], |r| Ok((r.get(0)?, r.get(1)?)))?;
    Ok(rows.collect::<rusqlite::Result<_>>()?)
}

/// `all`: reads the tracks of every playlist; otherwise only of those whose `changed` moved or
/// whose tracks the copy does not hold.
fn refresh_playlists_and_starred(
    client: &Client,
    tx: &Transaction,
    all: bool,
) -> Result<(), Failure> {
    let held = if all {
        HashMap::new()
    } else {
        held_playlists(tx)?
    };
    let pl = call(client, "getPlaylists", &[])?;
    let lists = list(&pl, &["playlists", "playlist"]);
    db::replace_playlists(tx, &lists)?;
    for table in ["playlist_tracks", "playlist_synced"] {
        tx.execute(
            &format!("DELETE FROM {table} WHERE playlist NOT IN (SELECT id FROM playlists)"),
            [],
        )?;
    }
    for p in &lists {
        let Some(pid) = p["id"].as_str() else {
            continue;
        };
        let changed = p["changed"].as_str().map(str::to_string);
        if held.get(pid) == Some(&changed) {
            continue;
        }
        let r = match call(client, "getPlaylist", &[("id", pid.to_string())]) {
            Ok(r) => r,
            // Deleted since `getPlaylists` answered: it is gone, the next sync forgets it.
            Err(Failure::NotFound(_)) => continue,
            Err(e) => return Err(e),
        };
        let ids = db::entry_ids(&list(&r, &["playlist", "entry"]));
        db::replace_playlist_tracks(tx, pid, &ids)?;
        db::mark_playlist_synced(tx, pid, changed.as_deref())?;
    }
    let st = call(client, "getStarred2", &[])?;
    db::apply_starred(tx, &st["starred2"])?;
    Ok(())
}

fn tmp_path(target: &Path) -> PathBuf {
    let mut tmp = target.as_os_str().to_owned();
    tmp.push(".tmp");
    PathBuf::from(tmp)
}

/// Copie complète dans un fichier temporaire, puis remplacement atomique.
fn full(env: &Env, client: &Client) -> Result<Report, Failure> {
    let target = db::db_path(env);
    let tmp = tmp_path(&target);
    let result = full_into(client, &tmp);
    match result {
        Ok(report) => {
            // Les morceaux passés ne viennent pas du serveur : on les garde.
            if let Err(e) = db::carry_skips(&target, &tmp) {
                let _ = std::fs::remove_file(&tmp);
                return Err(e.into());
            }
            std::fs::rename(&tmp, &target)
                .map_err(|e| anyhow::anyhow!("remplacement de {} : {e}", target.display()))?;
            Ok(report)
        }
        Err(e) => {
            let _ = std::fs::remove_file(&tmp);
            Err(e)
        }
    }
}

fn full_into(client: &Client, path: &std::path::Path) -> Result<Report, Failure> {
    // Lu avant la copie : un scan survenu pendant la copie déclenchera la suivante.
    let scan = last_scan(client)?;
    let mut conn = db::create(path)?;
    {
        let tx = conn.transaction()?;
        for (kind, label, insert) in KINDS {
            page_through(client, kind, label, 0, |items, _| {
                insert_all(&tx, items, insert)
            })?;
        }
        refresh_playlists_and_starred(client, &tx, true)?;
        db::set_meta(&tx, "lastScan", &scan)?;
        db::set_meta(&tx, "synced_at", &now_secs().to_string())?;
        db::set_meta(&tx, "full_synced_at", &now_secs().to_string())?;
        db::set_meta(&tx, COPY_SERVER, client.url())?;
        db::set_meta(&tx, COPY_USER, client.user())?;
        db::set_meta(&tx, db::PARTICIPANTS, "1")?;
        tx.commit()?;
    }
    let counts = db::counts(&conn)?;
    drop(conn);
    Ok(Report {
        kind: Kind::Full,
        counts,
    })
}

/// The `lastScan` the server gave when the first copy began, stored at its end: a scan made while
/// it ran, interruptions included, brings a full copy next.
const COPY_SCAN: &str = "copy_scan";
/// The server and the user a copy is made from: a first copy is taken up again only for them, and
/// a copy made for others is made again in full.
const COPY_SERVER: &str = "copy_server";
const COPY_USER: &str = "copy_user";

/// Starts a first copy: an empty copy that says it is not finished, put in place at once (made
/// aside then renamed, so that no reader ever sees half a schema).
fn start_first(client: &Client, target: &Path) -> Result<Connection, Failure> {
    let scan = last_scan(client)?;
    let tmp = tmp_path(target);
    {
        let conn = db::create(&tmp)?;
        db::set_meta(&conn, db::COPYING, &format!("{}:0", KINDS[0].0))?;
        db::set_meta(&conn, COPY_SCAN, &scan)?;
        db::set_meta(&conn, COPY_SERVER, client.url())?;
        db::set_meta(&conn, COPY_USER, client.user())?;
        db::set_meta(&conn, db::PARTICIPANTS, "1")?;
    }
    std::fs::rename(&tmp, target)
        .map_err(|e| anyhow::anyhow!("putting {} in place: {e}", target.display()))?;
    let conn = Connection::open(target)?;
    conn.busy_timeout(db::BUSY)?;
    Ok(conn)
}

/// Where a first copy cut off goes on from: the kind (an index in `KINDS`, its length when only
/// what follows the pages is left) and the offset. `None` when it cannot be read, or when it was
/// made from another server or for another user: it is started again.
fn resume_point(conn: &Connection, client: &Client) -> Option<(usize, usize)> {
    if db::get_meta(conn, COPY_SERVER).as_deref() != Some(client.url())
        || db::get_meta(conn, COPY_USER).as_deref() != Some(client.user())
    {
        return None;
    }
    let at = db::get_meta(conn, db::COPYING)?;
    let (from, offset) = at.split_once(':')?;
    let offset = offset.parse().ok()?;
    if from == "end" {
        return Some((KINDS.len(), 0));
    }
    Some((KINDS.iter().position(|k| k.0 == from)?, offset))
}

/// Whether the copy was made from this client's server, for its user. A copy made before it said
/// so counts as theirs: the only one who had it.
fn made_for(conn: &Connection, client: &Client) -> bool {
    let is = |key, want: &str| db::get_meta(conn, key).is_none_or(|v| v == want);
    is(COPY_SERVER, client.url()) && is(COPY_USER, client.user())
}

/// The first copy, made in place rather than aside: there is no previous copy to protect, and
/// each page is committed as it comes, so that the window shows the library while it fills. Where
/// it stands is committed with each page (`db::COPYING`): a copy cut off is taken up again there by
/// the next run, whatever asked for it.
fn first(env: &Env, client: &Client, partial: Option<Connection>) -> Result<Report, Failure> {
    let resumed = partial.and_then(|c| Some((resume_point(&c, client)?, c)));
    let ((start, offset), mut conn) = match resumed {
        Some((at, c)) => (at, c),
        None => ((0, 0), start_first(client, &db::db_path(env))?),
    };
    for (i, (kind, label, insert)) in KINDS.into_iter().enumerate().skip(start) {
        let offset = if i == start { offset } else { 0 };
        page_through(client, kind, label, offset, |items, next| {
            let tx = conn.transaction()?;
            let fresh = insert_all(&tx, items, insert)?;
            db::set_meta(&tx, db::COPYING, &format!("{kind}:{next}"))?;
            tx.commit()?;
            Ok(fresh)
        })?;
        let then = KINDS.get(i + 1).map_or("end", |k| k.0);
        db::set_meta(&conn, db::COPYING, &format!("{then}:0"))?;
    }
    let tx = conn.transaction()?;
    refresh_playlists_and_starred(client, &tx, true)?;
    let scan = db::get_meta(&tx, COPY_SCAN).unwrap_or_default();
    db::set_meta(&tx, "lastScan", &scan)?;
    db::set_meta(&tx, "synced_at", &now_secs().to_string())?;
    db::set_meta(&tx, "full_synced_at", &now_secs().to_string())?;
    tx.execute(
        "DELETE FROM meta WHERE key IN (?1, ?2)",
        [db::COPYING, COPY_SCAN],
    )?;
    tx.commit()?;
    Ok(Report {
        kind: Kind::Full,
        counts: db::counts(&conn)?,
    })
}

/// Playlists, favoris et compteurs d'écoute seulement.
fn light(client: &Client, conn: &mut Connection) -> Result<Report, Failure> {
    let mut lists = Vec::new();
    for t in ["recent", "frequent"] {
        let r = call(
            client,
            "getAlbumList2",
            &[("type", t.to_string()), ("size", PAGE.to_string())],
        )?;
        lists.extend(list(&r, &["albumList2", "album"]));
    }
    let tx = conn.transaction()?;
    refresh_playlists_and_starred(client, &tx, false)?;
    let mut seen = HashSet::new();
    for a in &lists {
        let Some(id) = a["id"].as_str() else { continue };
        if !seen.insert(id.to_string()) {
            continue;
        }
        // Les compteurs des morceaux ne sont relus que pour les albums qui ont bougé.
        if db::update_album_counters(&tx, a)? {
            let r = call(client, "getAlbum", &[("id", id.to_string())])?;
            db::update_track_counters(&tx, &list(&r, &["album", "song"]))?;
        }
    }
    db::set_meta(&tx, "synced_at", &now_secs().to_string())?;
    tx.commit()?;
    Ok(Report {
        kind: Kind::Light,
        counts: db::counts(conn)?,
    })
}

/// Brings the copy up to date. `force_full`: a full copy without comparing `lastScan`. Without a
/// copy, or with a first copy left unfinished, the first copy (see `first`).
pub fn run(env: &Env, client: &Client, force_full: bool) -> Result<Report, Failure> {
    let mut conn = match db::open_existing(env) {
        Ok(None) => return first(env, client, None),
        Ok(Some(c)) if db::is_partial(&c) => return first(env, client, Some(c)),
        // Asked for, or over a copy that cannot be read: made aside, the copy kept if it fails.
        _ if force_full => return full(env, client),
        Ok(Some(c)) => c,
        Err(e) => return Err(e.into()),
    };
    // a copy older than the credited artists reads every track again, to know them
    if !made_for(&conn, client) || db::get_meta(&conn, db::PARTICIPANTS).is_none() {
        drop(conn);
        return full(env, client);
    }
    let stored = db::get_meta(&conn, "lastScan").unwrap_or_default();
    let current = last_scan(client)?;
    if current.is_empty() || current != stored {
        drop(conn);
        return full(env, client);
    }
    light(client, &mut conn)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::api::{ApiError, Creds, token};
    use crate::fake::{self, Fake};
    use crate::search;
    use serde_json::json;
    use std::sync::atomic::Ordering;

    fn setup(n: usize) -> (tempfile::TempDir, Env, Fake, Client) {
        let d = tempfile::tempdir().unwrap();
        let env = Env::with_home(d.path());
        let creds = Creds {
            u: "alice".into(),
            t: token("sesame", "c19b2d"),
            s: "c19b2d".into(),
        };
        let fake = Fake::start(n, &creds.t);
        let client = Client::new(&fake.url, creds);
        (d, env, fake, client)
    }

    #[test]
    fn copie_complete_paginee() {
        let (_d, env, fake, client) = setup(1203);
        let r = run(&env, &client, false).unwrap();
        assert_eq!(r.kind, Kind::Full);
        assert_eq!(r.counts.tracks, 1203);
        assert_eq!(r.counts.artists, 2);
        assert_eq!(r.counts.albums, 1);
        assert_eq!(r.counts.playlists, 1);
        // 3 pages de morceaux + la page vide.
        assert_eq!(fake.calls_of("search3"), 4 + 2 + 2);
        assert!(!db::db_path(&env).with_extension("db.tmp").exists());
        let conn = db::open_existing(&env).unwrap().unwrap();
        assert_eq!(
            db::get_meta(&conn, "lastScan").as_deref(),
            Some("2026-10-01T10:00:00Z")
        );
        let starred: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM tracks WHERE starred IS NOT NULL",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(starred, 1);
        let hits = search::search(&conn, "daf pun").unwrap();
        assert!(hits.iter().any(|h| h.name == "Daft Punk"));
        let hits = search::search(&conn, "daft mi").unwrap();
        assert!(hits.iter().any(|h| h.name == "Daft Mix"));
    }

    #[test]
    fn incrementale_puis_nouveau_scan() {
        let (_d, env, fake, client) = setup(10);
        run(&env, &client, false).unwrap();
        fake.clear_calls();
        let r = run(&env, &client, false).unwrap();
        assert_eq!(r.kind, Kind::Light);
        assert_eq!(fake.calls_of("search3"), 0);
        assert_eq!(fake.calls_of("getAlbumList2"), 2);
        assert_eq!(fake.calls_of("getAlbum"), 1);
        let conn = db::open_existing(&env).unwrap().unwrap();
        let (pc, al): (i64, i64) = conn
            .query_row(
                "SELECT (SELECT playCount FROM tracks WHERE id='s0'), (SELECT playCount FROM albums WHERE id='al1')",
                [],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .unwrap();
        assert_eq!((pc, al), (5, 7));
        drop(conn);

        *fake.state.last_scan.lock().unwrap() = "2026-10-02T10:00:00Z".into();
        fake.clear_calls();
        assert_eq!(run(&env, &client, false).unwrap().kind, Kind::Full);
        assert!(fake.calls_of("search3") > 0);
        fake.clear_calls();
        assert_eq!(run(&env, &client, true).unwrap().kind, Kind::Full);
    }

    fn playlist_tracks(env: &Env) -> Vec<String> {
        let conn = db::open_existing(env).unwrap().unwrap();
        conn.prepare("SELECT track FROM playlist_tracks WHERE playlist = 'p1' ORDER BY pos")
            .unwrap()
            .query_map([], |r| r.get(0))
            .unwrap()
            .collect::<rusqlite::Result<_>>()
            .unwrap()
    }

    #[test]
    fn a_full_copy_keeps_the_tracks_of_each_playlist() {
        let (_d, env, fake, client) = setup(3);
        fake.state
            .playlists
            .lock()
            .unwrap()
            .insert("p1".into(), vec![fake::song(2), fake::song(0)]);
        run(&env, &client, true).unwrap();
        assert_eq!(playlist_tracks(&env), ["s2", "s0"]);
    }

    #[test]
    fn a_light_sync_reads_again_only_the_playlists_that_changed() {
        let (_d, env, fake, client) = setup(3);
        fake.state
            .playlists
            .lock()
            .unwrap()
            .insert("p1".into(), vec![fake::song(1)]);
        run(&env, &client, false).unwrap();
        fake.clear_calls();
        fake.state
            .playlists
            .lock()
            .unwrap()
            .insert("p1".into(), vec![fake::song(1), fake::song(2)]);
        assert_eq!(run(&env, &client, false).unwrap().kind, Kind::Light);
        assert_eq!(fake.calls_of("getPlaylist"), 0, "unchanged: not read again");
        assert_eq!(playlist_tracks(&env), ["s1"]);

        *fake.state.playlist_changed.lock().unwrap() = "2026-10-03T10:00:00Z".into();
        run(&env, &client, false).unwrap();
        assert_eq!(fake.calls_of("getPlaylist"), 1);
        assert_eq!(playlist_tracks(&env), ["s1", "s2"]);
    }

    #[test]
    fn an_empty_playlist_is_not_read_again_by_a_light_sync() {
        let (_d, env, fake, client) = setup(3);
        fake.state
            .playlists
            .lock()
            .unwrap()
            .insert("p1".into(), vec![]);
        run(&env, &client, true).unwrap();
        assert_eq!(fake.calls_of("getPlaylist"), 1);
        fake.clear_calls();
        assert_eq!(run(&env, &client, false).unwrap().kind, Kind::Light);
        assert_eq!(fake.calls_of("getPlaylist"), 0, "empty and unchanged");

        *fake.state.playlist_changed.lock().unwrap() = "2026-10-03T10:00:00Z".into();
        fake.state
            .playlists
            .lock()
            .unwrap()
            .insert("p1".into(), vec![fake::song(1)]);
        run(&env, &client, false).unwrap();
        assert_eq!(fake.calls_of("getPlaylist"), 1);
        assert_eq!(playlist_tracks(&env), ["s1"]);
    }

    #[test]
    fn a_playlist_deleted_during_the_sync_is_skipped() {
        let (_d, env, fake, client) = setup(3);
        fake.state.playlist_gone.store(true, Ordering::SeqCst);
        // Listed by `getPlaylists`, gone by the time `getPlaylist` asks: the copy is made without it.
        for force in [true, false] {
            run(&env, &client, force).unwrap();
            assert!(playlist_tracks(&env).is_empty());
            let conn = db::open_existing(&env).unwrap().unwrap();
            assert_eq!(db::counts(&conn).unwrap().tracks, 3);
        }
        // Any other failure still fails the copy.
        *fake.state.fail_code.lock().unwrap() = Some(10);
        assert!(run(&env, &client, true).is_err());
    }

    #[test]
    fn a_light_sync_fills_the_playlists_of_an_older_copy() {
        let (_d, env, fake, client) = setup(3);
        run(&env, &client, false).unwrap();
        let conn = db::open_existing(&env).unwrap().unwrap();
        conn.execute_batch("DROP TABLE playlist_tracks; DROP TABLE playlist_synced")
            .unwrap();
        drop(conn);
        assert_eq!(run(&env, &client, false).unwrap().kind, Kind::Light);
        assert_eq!(playlist_tracks(&env), ["s0", "s1", "s2"]);
        assert_eq!(fake.calls_of("getPlaylist"), 2, "once per sync");
    }

    fn credited_on(env: &Env, artist: &str) -> Vec<String> {
        let conn = db::open_existing(env).unwrap().unwrap();
        conn.prepare("SELECT track FROM track_artists WHERE artist = ?1 ORDER BY track")
            .unwrap()
            .query_map([artist], |r| r.get(0))
            .unwrap()
            .collect::<rusqlite::Result<_>>()
            .unwrap()
    }

    /// An artist only featured on `s1` and `s2`, as Navidrome credits them.
    fn feature_on_two_tracks(fake: &Fake) {
        let mut songs = fake.state.songs.lock().unwrap();
        for s in songs.iter_mut().skip(1).take(2) {
            s["artists"] = json!([{"id": s["artistId"], "name": s["artist"]},
                                  {"id": "ar9", "name": "Lior Castell"}]);
        }
    }

    #[test]
    fn a_copy_keeps_the_date_each_track_was_added() {
        let (_d, env, fake, client) = setup(3);
        fake.state.songs.lock().unwrap()[1]["created"] = json!("2026-02-03T04:05:06Z");
        run(&env, &client, true).unwrap();
        let conn = db::open_existing(&env).unwrap().unwrap();
        let added = |id: &str| -> Option<String> {
            conn.query_row("SELECT created FROM tracks WHERE id = ?1", [id], |r| {
                r.get(0)
            })
            .unwrap()
        };
        assert_eq!(added("s1").as_deref(), Some("2026-02-03T04:05:06Z"));
        // the fake gives every song one of its own
        assert!(added("s0").is_some());
        assert_ne!(added("s0"), added("s2"));
    }

    #[test]
    fn a_copy_keeps_the_artists_credited_on_each_track() {
        for force in [false, true] {
            let (_d, env, fake, client) = setup(4);
            feature_on_two_tracks(&fake);
            run(&env, &client, force).unwrap();
            assert_eq!(credited_on(&env, "ar9"), ["s1", "s2"], "full: {force}");
        }
    }

    #[test]
    fn a_copy_made_before_the_credited_artists_is_made_again_by_the_next_sync() {
        let (_d, env, fake, client) = setup(4);
        run(&env, &client, false).unwrap();
        assert_eq!(run(&env, &client, false).unwrap().kind, Kind::Light);
        // what an older version left: no table, no key
        let conn = db::open_existing(&env).unwrap().unwrap();
        conn.execute_batch("DROP TABLE track_artists").unwrap();
        conn.execute("DELETE FROM meta WHERE key = ?1", [db::PARTICIPANTS])
            .unwrap();
        drop(conn);
        feature_on_two_tracks(&fake);
        assert_eq!(run(&env, &client, false).unwrap().kind, Kind::Full);
        assert_eq!(credited_on(&env, "ar9"), ["s1", "s2"]);
        assert_eq!(run(&env, &client, false).unwrap().kind, Kind::Light);
    }

    #[test]
    fn a_first_copy_begun_before_the_credited_artists_is_made_again_once_complete() {
        let (_d, env, fake, client) = setup(1203);
        *fake.state.fail_from_song.lock().unwrap() = Some(500);
        assert!(run(&env, &client, false).is_err());
        let conn = db::open_existing(&env).unwrap().unwrap();
        conn.execute("DELETE FROM meta WHERE key = ?1", [db::PARTICIPANTS])
            .unwrap();
        drop(conn);
        *fake.state.fail_from_song.lock().unwrap() = None;
        run(&env, &client, false).unwrap();
        // its first 500 tracks were read without their credits
        assert_eq!(run(&env, &client, false).unwrap().kind, Kind::Full);
        assert_eq!(run(&env, &client, false).unwrap().kind, Kind::Light);
    }

    #[test]
    fn jeton_refuse() {
        let (_d, env, fake, client) = setup(3);
        for code in 40..=44 {
            *fake.state.fail_code.lock().unwrap() = Some(code);
            assert!(matches!(
                run(&env, &client, true),
                Err(Failure::AuthRefused(_))
            ));
        }
        // Rien n'a été remplacé.
        assert!(!db::db_path(&env).exists());
        *fake.state.fail_code.lock().unwrap() = None;
        *fake.state.expected_token.lock().unwrap() = "autre".into();
        assert!(matches!(client.ping(), Err(ApiError::AuthRefused(_))));
    }

    #[test]
    fn injoignable() {
        let (_d, env, fake, client) = setup(3);
        *fake.state.raw.lock().unwrap() = Some((503, "boom".into()));
        assert!(matches!(
            run(&env, &client, true),
            Err(Failure::Unreachable { .. })
        ));
        *fake.state.raw.lock().unwrap() = Some((200, "pas du json".into()));
        assert!(matches!(client.ping(), Err(ApiError::Unreachable(_))));
        // Port fermé.
        let dead = Client::new(
            "http://127.0.0.1:1",
            Creds {
                u: "k".into(),
                t: "t0k3n".into(),
                s: "s4lt".into(),
            },
        );
        match dead.ping() {
            Err(ApiError::Unreachable(m)) => {
                assert!(!m.contains("t0k3n") && !m.contains("s4lt") && !m.contains("127.0.0.1"));
            }
            other => panic!("attendu injoignable : {other:?}"),
        }
        assert!(!db::db_path(&env).exists());
        assert!(fake.state.n_requests.load(Ordering::SeqCst) > 0);
    }

    #[test]
    fn an_http_error_is_not_reported_as_unreachable() {
        let (_d, _env, fake, client) = setup(3);
        for code in [400, 404, 413, 414, 500] {
            *fake.state.raw.lock().unwrap() = Some((code, "{}".into()));
            match client.ping() {
                Err(ApiError::Http(m)) => assert!(m.contains(&code.to_string()), "{m}"),
                other => panic!("HTTP {code}: {other:?}"),
            }
        }
        // What a proxy answers when the server behind it is down.
        for code in [502, 503, 504] {
            *fake.state.raw.lock().unwrap() = Some((code, "{}".into()));
            assert!(matches!(client.ping(), Err(ApiError::Unreachable(_))));
        }
    }

    #[test]
    fn echec_en_cours_de_copie_garde_l_ancienne() {
        let (_d, env, fake, client) = setup(10);
        run(&env, &client, true).unwrap();
        *fake.state.raw.lock().unwrap() = Some((500, "boom".into()));
        assert!(run(&env, &client, true).is_err());
        let conn = db::open_existing(&env).unwrap().unwrap();
        assert_eq!(db::counts(&conn).unwrap().tracks, 10);
        assert!(!db::db_path(&env).with_extension("db.tmp").exists());
    }

    #[test]
    fn a_first_copy_interrupted_halfway_stays_readable_and_the_next_one_completes_it() {
        let (_d, env, fake, client) = setup(1203);
        *fake.state.fail_from_song.lock().unwrap() = Some(500);
        assert!(run(&env, &client, false).is_err());
        // What came before the cut is there, and says it is not finished.
        let conn = db::open_existing(&env).unwrap().unwrap();
        assert!(db::is_partial(&conn));
        let c = db::counts(&conn).unwrap();
        assert_eq!((c.artists, c.albums, c.tracks), (2, 1, 500));
        assert_eq!(db::get_meta(&conn, "synced_at"), None);
        let hits = search::search(&conn, "daf pun").unwrap();
        assert!(hits.iter().any(|h| h.name == "Daft Punk"));
        drop(conn);

        // `login` asks for a full copy: it completes this one, from where it stopped.
        *fake.state.fail_from_song.lock().unwrap() = None;
        fake.clear_calls();
        let r = run(&env, &client, true).unwrap();
        assert_eq!(r.kind, Kind::Full);
        assert_eq!(r.counts.tracks, 1203);
        // Two more pages of songs and the empty one; the artists and albums are not read again.
        assert_eq!(fake.calls_of("search3"), 3);
        let conn = db::open_existing(&env).unwrap().unwrap();
        assert!(!db::is_partial(&conn));
        assert_eq!(
            db::get_meta(&conn, "lastScan").as_deref(),
            Some("2026-10-01T10:00:00Z")
        );
        assert!(db::get_meta(&conn, "synced_at").is_some());
        assert_eq!(playlist_tracks(&env).len(), 1203);
        drop(conn);
        // A complete copy: the next sync is a light one.
        assert_eq!(run(&env, &client, false).unwrap().kind, Kind::Light);
    }

    #[test]
    fn a_first_copy_cut_between_two_kinds_goes_on_with_the_next() {
        let (_d, env, fake, client) = setup(10);
        *fake.state.fail_from_song.lock().unwrap() = Some(0);
        assert!(run(&env, &client, false).is_err());
        let conn = db::open_existing(&env).unwrap().unwrap();
        let c = db::counts(&conn).unwrap();
        assert_eq!((c.artists, c.albums, c.tracks), (2, 1, 0));
        drop(conn);
        *fake.state.fail_from_song.lock().unwrap() = None;
        fake.clear_calls();
        assert_eq!(run(&env, &client, false).unwrap().counts.tracks, 10);
        assert_eq!(
            fake.calls_of("search3"),
            2,
            "one page of songs and the empty one"
        );
    }

    #[test]
    fn a_first_copy_cut_off_for_another_server_or_user_starts_again() {
        let (_d, env, fake, client) = setup(1203);
        *fake.state.fail_from_song.lock().unwrap() = Some(500);
        assert!(run(&env, &client, false).is_err());
        *fake.state.fail_from_song.lock().unwrap() = None;
        // the same server, another user
        let bob = Client::new(
            &fake.url,
            Creds {
                u: "bob".into(),
                t: token("sesame", "c19b2d"),
                s: "c19b2d".into(),
            },
        );
        *fake.state.fail_from_song.lock().unwrap() = Some(500);
        fake.clear_calls();
        assert!(run(&env, &bob, false).is_err());
        // artists and albums read again from the start, then the first page of songs
        assert_eq!(fake.calls_of("search3"), 2 + 2 + 2);
        *fake.state.fail_from_song.lock().unwrap() = None;
        // another server, the same user
        let other = Fake::start(1203, &token("sesame", "c19b2d"));
        let elsewhere = Client::new(
            &other.url,
            Creds {
                u: "bob".into(),
                t: token("sesame", "c19b2d"),
                s: "c19b2d".into(),
            },
        );
        let r = run(&env, &elsewhere, false).unwrap();
        assert_eq!(r.counts.tracks, 1203);
        assert_eq!(other.calls_of("search3"), 2 + 2 + 4);
        assert!(!db::is_partial(&db::open_existing(&env).unwrap().unwrap()));
    }

    #[test]
    fn a_copy_made_for_another_user_is_made_again_in_full() {
        let (_d, env, fake, client) = setup(1203);
        assert_eq!(run(&env, &client, false).unwrap().kind, Kind::Full);
        assert_eq!(run(&env, &client, false).unwrap().kind, Kind::Light);
        let bob = Client::new(
            &fake.url,
            Creds {
                u: "bob".into(),
                t: token("sesame", "c19b2d"),
                s: "c19b2d".into(),
            },
        );
        assert_eq!(run(&env, &bob, false).unwrap().kind, Kind::Full);
        assert_eq!(run(&env, &bob, false).unwrap().kind, Kind::Light);
        // a copy made before the copy said whom it is from is not made again for it
        let conn = db::open_existing(&env).unwrap().unwrap();
        conn.execute(
            "DELETE FROM meta WHERE key IN (?1, ?2)",
            [COPY_SERVER, COPY_USER],
        )
        .unwrap();
        drop(conn);
        assert_eq!(run(&env, &client, false).unwrap().kind, Kind::Light);
    }

    #[test]
    fn a_first_copy_whose_place_cannot_be_read_starts_again() {
        let (_d, env, fake, client) = setup(1203);
        *fake.state.fail_from_song.lock().unwrap() = Some(500);
        assert!(run(&env, &client, false).is_err());
        let conn = db::open_existing(&env).unwrap().unwrap();
        db::set_meta(&conn, db::COPYING, "garbled").unwrap();
        drop(conn);
        *fake.state.fail_from_song.lock().unwrap() = None;
        fake.clear_calls();
        let r = run(&env, &client, false).unwrap();
        assert_eq!(r.counts.tracks, 1203);
        assert_eq!(fake.calls_of("search3"), 2 + 2 + 4);
    }

    #[test]
    fn a_scan_between_the_cut_and_the_resume_makes_the_next_sync_full() {
        let (_d, env, fake, client) = setup(1203);
        *fake.state.fail_from_song.lock().unwrap() = Some(500);
        assert!(run(&env, &client, false).is_err());
        *fake.state.fail_from_song.lock().unwrap() = None;
        *fake.state.last_scan.lock().unwrap() = "2026-10-02T10:00:00Z".into();
        run(&env, &client, false).unwrap();
        assert_eq!(run(&env, &client, false).unwrap().kind, Kind::Full);
        assert_eq!(run(&env, &client, false).unwrap().kind, Kind::Light);
    }

    #[test]
    fn a_reader_holding_the_copy_a_few_seconds_does_not_fail_the_first_copy() {
        let (_d, env, fake, client) = setup(1203);
        *fake.state.fail_from_song.lock().unwrap() = Some(500);
        assert!(run(&env, &client, false).is_err());
        *fake.state.fail_from_song.lock().unwrap() = None;
        let (held, wait) = std::sync::mpsc::channel();
        let path = db::db_path(&env);
        let reader = std::thread::spawn(move || {
            let conn = Connection::open(path).unwrap();
            conn.execute_batch("BEGIN; SELECT COUNT(*) FROM tracks;")
                .unwrap();
            held.send(()).unwrap();
            std::thread::sleep(std::time::Duration::from_secs(3));
            conn.execute_batch("COMMIT").unwrap();
        });
        wait.recv().unwrap();
        assert_eq!(run(&env, &client, false).unwrap().counts.tracks, 1203);
        reader.join().unwrap();
    }

    #[test]
    fn a_later_full_copy_that_fails_still_keeps_the_previous_one() {
        let (_d, env, fake, client) = setup(1203);
        run(&env, &client, false).unwrap();
        *fake.state.fail_from_song.lock().unwrap() = Some(500);
        assert!(run(&env, &client, true).is_err());
        let conn = db::open_existing(&env).unwrap().unwrap();
        assert!(!db::is_partial(&conn));
        assert_eq!(db::counts(&conn).unwrap().tracks, 1203);
        assert!(!db::db_path(&env).with_extension("db.tmp").exists());
    }

    /// Writes the copy kept as a fixture, when `MELODIE_WRITE_COPY` says where. Every name is invented.
    #[test]
    fn write_the_copy_to_keep() {
        let Some(path) = std::env::var_os("MELODIE_WRITE_COPY") else {
            return;
        };
        let words = ["Lanterne", "Marée", "Velours", "Falaise", "Brume", "Écho"];
        let songs: Vec<Value> = (0..40)
            .map(|i| {
                let title = match i {
                    7 => "Forêt brûlée à Noël".to_string(),
                    _ => format!("{} {} {i}", words[i % 6], words[i / 6 % 6]),
                };
                json!({"id": format!("s{i}"), "title": title, "artist": "Ada Marlow", "artistId": "ar1",
                       "artists": [{"id": "ar1"}, {"id": "ar2"}], "album": "Rivière d'été", "albumId": "al1",
                       "genres": [{"name": "Folk"}], "year": 2001, "track": i + 1, "duration": 200,
                       "suffix": "flac", "bitRate": 900, "created": "2026-01-01T00:00:00Z"})
            })
            .collect();
        let mut conn = db::create(Path::new(&path)).unwrap();
        let tx = conn.transaction().unwrap();
        let artists = [
            json!({"id": "ar1", "name": "Ada Marlow", "albumCount": 1}),
            json!({"id": "ar2", "name": "Lior Castell"}),
        ];
        insert_all(&tx, &artists, db::insert_artist).unwrap();
        let album = json!({"id": "al1", "name": "Rivière d'été", "artist": "Ada Marlow",
                           "artistId": "ar1", "year": 2001, "songCount": 40, "playCount": 1});
        insert_all(&tx, &[album], db::insert_album).unwrap();
        insert_all(&tx, &songs, db::insert_track).unwrap();
        let at = "2026-10-01T10:00:00Z";
        let playlist = json!({"id": "p1", "name": "Soirée d'hiver", "songCount": 2, "duration": 400,
                              "changed": at, "owner": "alice"});
        db::replace_playlists(&tx, &[playlist]).unwrap();
        db::replace_playlist_tracks(&tx, "p1", &["s7".into(), "s2".into()]).unwrap();
        db::mark_playlist_synced(&tx, "p1", Some(at)).unwrap();
        let liked = json!([{"id": "s1", "starred": "2026-09-01T00:00:00Z"}]);
        db::apply_starred(&tx, &json!({"song": liked})).unwrap();
        for (key, value) in [
            ("lastScan", at),
            ("synced_at", "1790000000"),
            ("full_synced_at", "1790000000"),
            (COPY_SERVER, "https://music.example"),
            (COPY_USER, "alice"),
            (db::PARTICIPANTS, "1"),
        ] {
            db::set_meta(&tx, key, value).unwrap();
        }
        tx.execute("INSERT INTO skips(id, at) VALUES ('s3', 1790000000)", [])
            .unwrap();
        tx.commit().unwrap();
    }

    #[test]
    fn temps_de_recherche() {
        let (_d, env, _fake, client) = setup(20000);
        run(&env, &client, true).unwrap();
        let conn = db::open_existing(&env).unwrap().unwrap();
        search::search(&conn, "daf pun").unwrap();
        // « daf pun » : 10 000 morceaux de Daft Punk ; « zzz » : aucun ; « titre num 19 » : sélectif.
        for q in ["daf pun", "titre num 19", "zzz", "d"] {
            let t = std::time::Instant::now();
            let n = 20;
            for _ in 0..n {
                search::search(&conn, q).unwrap();
            }
            let per = t.elapsed() / n;
            eprintln!("recherche « {q} » sur 20000 morceaux : {per:?}");
            if !cfg!(debug_assertions) {
                assert!(per.as_millis() < 30, "trop lent pour « {q} » : {per:?}");
            }
        }
    }
}
