//! The scan of the music folder, on folders of the tests' own and invented files. `ffmpeg` makes the sounds.

mod common;

use std::collections::BTreeMap;
use std::ffi::{OsStr, OsString};
use std::fs::{self, File};
use std::io::Write;
use std::net::SocketAddr;
use std::os::unix::ffi::OsStrExt;
use std::panic::Location;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::{Arc, Barrier};
use std::time::{Duration, Instant};

use common::music::{
    COMMENTS, Music, ape, endless, failing_reads, ffmpeg, flac, greedy, id3, id3_compressed,
    id3_old, id3_padded, id3v1, made, nested_chapters, opus_with_comments, retag, rights,
};
use common::postgres::Database;
use common::program::{PROGRAM, Program, answer, get, send};
use common::{DOOR, Invented};
use melodie_server::config::Config;
use melodie_server::{Server, parts, telemetry};
use serde_json::{Value, json};
use sqlx::{PgPool, Postgres, Transaction};
use tokio::runtime::Runtime;
use tokio::sync::oneshot;
use tokio::task::JoinHandle;

const SCAN: &str = "POST /v1/admin/scan";
const CONFIRM: &str = "POST /v1/admin/scan/confirm";
const PROBLEMS: &str = "GET /v1/admin/problems";

const PATIENCE: Duration = Duration::from_secs(60);

/// The largest value kept of a tag, in bytes.
const LARGEST_VALUE: i64 = 64 * 1024;

const SCANS: &str = "select count(*) from apalis.jobs
     where convert_from(job, 'UTF8')::jsonb ->> 'name' = 'scan'";
/// At least one was asked for, and nothing is left to do.
const SCANNED: &str = "select coalesce(bool_and(status = 'Done'), false) from apalis.jobs
     where convert_from(job, 'UTF8')::jsonb ->> 'name' = 'scan'";
/// The same, and the sounds of the new files are hashed.
const FINISHED: &str = "select coalesce(bool_and(status = 'Done'), false) from apalis.jobs
     where convert_from(job, 'UTF8')::jsonb ->> 'name' in ('scan', 'hash-audio')";

/// A scan waits for a table that a test holds.
const ONE_WAITS: &str = "select count(*) = 1 from pg_stat_activity
     where datname = current_database() and wait_event_type = 'Lock' and wait_event = 'relation'";

const TRACKS: &str = "select count(*) from tracks";
const MISSING: &str = "select count(*) from files where missing_since is not null";
const ALERTS: &str = "select count(*) from folder_alerts";
const OPEN_ALERTS: &str = "select count(*) from folder_alerts where ended_at is null";

/// What holds a scan that listed the folder, and one that read the tags of a batch.
const HOLD_FILES: &str = "lock table files in access exclusive mode";
const HOLD_ARTISTS: &str = "lock table artists in access exclusive mode";

/// The server reads the tags with its own program. Here it is the one of the tests, which cannot.
fn config(variables: impl Fn(&str) -> Option<OsString>, reader: &Path) -> Config {
    let mut config =
        Config::read(variables).unwrap_or_else(|wrong| panic!("wrong variables: {wrong:?}"));
    if let Some(music) = &mut config.music {
        music.reader = reader.into();
    }
    config
}

/// The server in this program, with a database of its own.
struct Running {
    address: SocketAddr,
    pool: PgPool,
    stop: oneshot::Sender<()>,
    serving: JoinHandle<()>,
}

impl Running {
    /// Its first scan is finished, the one that a start asks for, and the files are hashed.
    async fn start(music: &Music) -> Running {
        let server = Running::start_on(&Database::empty().await, Some(&music.folder())).await;
        server.finished().await;
        server
    }

    async fn start_on(database: &Database, music: Option<&Path>) -> Running {
        Running::start_with(database, music, Path::new(PROGRAM)).await
    }

    async fn start_with(database: &Database, music: Option<&Path>, reader: &Path) -> Running {
        let mut variables: Vec<(&str, OsString)> = vec![
            ("MELODIE_LISTEN", "127.0.0.1:0".into()),
            ("MELODIE_DATABASE_URL", database.address().into()),
            (
                "MELODIE_DATABASE_PASSWORD_FILE",
                database.password_file().into(),
            ),
        ];
        variables.extend(music.map(|folder| ("MELODIE_MUSIC", OsString::from(folder))));
        let variable = |name: &str| {
            let known = variables.iter().find(|(known, _)| *known == name);
            known.map(|(_, value)| value.clone())
        };
        let config = config(variable, reader);
        let server = Server::start(config, parts::all(), Arc::new(Invented))
            .await
            .unwrap_or_else(|error| panic!("{error}"));
        let address = server.address();
        let (stop, stopped) = oneshot::channel();
        let serving = tokio::spawn(server.serve(async {
            let _ = stopped.await;
        }));
        // A server that knows nothing of the scan is seen here, without waiting for one.
        problems(address).await;
        Running {
            address,
            pool: PgPool::connect_with(database.options()).await.unwrap(),
            stop,
            serving,
        }
    }

    async fn stop(self) {
        self.stop.send(()).unwrap();
        self.serving.await.unwrap();
    }

    #[track_caller]
    fn wait(&self, question: &'static str) -> impl Future<Output = ()> {
        wait(&self.pool, question, PATIENCE)
    }

    #[track_caller]
    fn finished(&self) -> impl Future<Output = ()> {
        self.wait(FINISHED)
    }

    /// Asks for a scan and waits for its end.
    #[track_caller]
    fn scan(&self) -> impl Future<Output = ()> {
        let finished = self.finished();
        async move {
            is(&request(self.address, Some("admin"), SCAN, None).await, 204);
            finished.await;
        }
    }

    /// Asks for a scan, which waits for the end of this transaction to go on.
    async fn held_scan(&self, hold: &'static str) -> Transaction<'static, Postgres> {
        let mut held = self.pool.begin().await.unwrap();
        sqlx::query(hold).execute(&mut *held).await.unwrap();
        is(&request(self.address, Some("admin"), SCAN, None).await, 204);
        self.wait(ONE_WAITS).await;
        held
    }

    async fn confirm(&self, gone: u32) -> String {
        let body = json!({ "gone": gone });
        request(self.address, Some("admin"), CONFIRM, Some(body)).await
    }

    async fn problems(&self) -> Value {
        problems(self.address).await
    }

    /// The reason of each file listed as unreadable.
    async fn unreadable(&self) -> BTreeMap<String, String> {
        let problems = self.problems().await;
        let files = problems["unreadable"]["files"].as_array().unwrap();
        assert_eq!(problems["unreadable"]["total"], files.len());
        let text = |value: &Value| value.as_str().unwrap().to_owned();
        files
            .iter()
            .map(|file| (text(&file["path"]), text(&file["reason"])))
            .collect()
    }

    async fn count(&self, question: &'static str) -> i64 {
        count(&self.pool, question).await
    }

    async fn texts(&self, question: &'static str) -> Vec<String> {
        sqlx::query_scalar(question)
            .fetch_all(&self.pool)
            .await
            .unwrap()
    }

    /// As before the job that hashes them has come to them.
    async fn forget_the_sounds(&self) {
        sqlx::query("update files set audio_hash = null, hash_method = null")
            .execute(&self.pool)
            .await
            .unwrap();
    }

    /// The hash of the sound of each file that is there.
    async fn sounds(&self) -> BTreeMap<String, Value> {
        let files = self
            .texts(
                "select jsonb_build_array(convert_from(path, 'UTF8'), to_jsonb(files) -> 'audio_hash')::text
                 from files where missing_since is null",
            )
            .await;
        let files = files.iter().map(|file| serde_json::from_str(file).unwrap());
        files.collect()
    }

    /// The title and the id of each track that is there.
    async fn ids(&self) -> Vec<String> {
        self.texts(
            "select concat_ws(' ', title, tracks.id) from tracks join files on files.id = tracks.file
             where missing_since is null order by title, tracks.id",
        )
        .await
    }

    async fn id(&self, path: &str) -> Value {
        self.track(path).await["id"].clone()
    }

    async fn titles(&self) -> Vec<String> {
        self.texts("select title from tracks order by title").await
    }

    /// Everything known of the files and of the tracks.
    async fn library(&self) -> Vec<String> {
        let mut rows = self
            .texts("select files::text from files order by id")
            .await;
        rows.extend(self.tracks().await);
        rows
    }

    async fn tracks(&self) -> Vec<String> {
        self.texts("select tracks::text from tracks order by id")
            .await
    }

    /// The JSON that a question answers about the file of this path, a value per row.
    async fn about(&self, path: &str, question: &'static str) -> Vec<Value> {
        let rows: Vec<String> = sqlx::query_scalar(question)
            .bind(path.as_bytes())
            .fetch_all(&self.pool)
            .await
            .unwrap();
        rows.iter()
            .map(|row| serde_json::from_str(row).unwrap())
            .collect()
    }

    /// The whole row, a member for each column. Of the file that is there now, when the path had several.
    async fn track(&self, path: &str) -> Value {
        const TRACK: &str = "select to_jsonb(tracks)::text
             from tracks join files on files.id = tracks.file where files.path = $1
             order by missing_since is not null";
        let mut tracks = self.about(path, TRACK).await;
        tracks.truncate(1);
        assert_eq!(tracks.len(), 1, "the tracks of {path}: {tracks:?}");
        tracks.remove(0)
    }

    /// `[role, position, name, MusicBrainz id, detail]` of each artist of a track.
    async fn credits(&self, path: &str) -> Vec<Value> {
        const CREDITS: &str = "select jsonb_build_array(
                 credits.role, credits.position, artists.name, artists.mbid, credits.detail)::text
             from credits
             join artists on artists.id = credits.artist
             join tracks on tracks.id = credits.track
             join files on files.id = tracks.file
             where files.path = $1 order by credits.role, credits.position";
        self.about(path, CREDITS).await
    }

    async fn raw_tags(&self, path: &str) -> Value {
        const TAGS: &str = "select raw_tags.tags::text
             from raw_tags join files on files.id = raw_tags.file where files.path = $1";
        let mut tags = self.about(path, TAGS).await;
        assert_eq!(tags.len(), 1, "the tags of {path}");
        tags.remove(0)
    }

    async fn largest_value(&self) -> i64 {
        self.count(
            "select coalesce(max(octet_length(tag ->> 1)), 0)::bigint
             from raw_tags, jsonb_array_elements(tags) tag",
        )
        .await
    }
}

async fn count(pool: &PgPool, question: &'static str) -> i64 {
    sqlx::query_scalar(question).fetch_one(pool).await.unwrap()
}

/// Waits until the database says yes.
#[track_caller]
fn wait(pool: &PgPool, question: &'static str, patience: Duration) -> impl Future<Output = ()> {
    let caller = Location::caller();
    async move {
        let started = Instant::now();
        while !sqlx::query_scalar::<_, bool>(question)
            .fetch_one(pool)
            .await
            .unwrap()
        {
            if started.elapsed() > patience {
                let jobs: Vec<String> = sqlx::query_scalar(
                    "select concat_ws(' ', jobs.job_type, jobs.status, notes.done, notes.reason)
                     from apalis.jobs jobs left join job_notes notes on notes.job = jobs.id",
                )
                .fetch_all(pool)
                .await
                .unwrap();
                panic!("{caller}: never true: {question}\nthe jobs: {jobs:#?}");
            }
            tokio::time::sleep(Duration::from_millis(50)).await;
        }
    }
}

/// A request by an account of this role.
async fn request(
    address: SocketAddr,
    role: Option<&'static str>,
    line: &'static str,
    body: Option<Value>,
) -> String {
    tokio::task::spawn_blocking(move || {
        let mut headers = role
            .map(|role| format!("{DOOR}: {role}\r\n"))
            .unwrap_or_default();
        let body = body.map(|body| body.to_string()).unwrap_or_default();
        if !body.is_empty() {
            headers += "content-type: application/json\r\n";
            headers += &format!("content-length: {}\r\n", body.len());
        }
        let mut stream = send(address, line, &headers);
        stream.write_all(body.as_bytes()).unwrap();
        answer(stream)
    })
    .await
    .unwrap()
}

#[track_caller]
fn is(answer: &str, status: u16) {
    assert!(
        answer.starts_with(&format!("HTTP/1.1 {status} ")),
        "expected {status}, got {answer}"
    );
}

async fn problems(address: SocketAddr) -> Value {
    let answer = request(address, Some("admin"), PROBLEMS, None).await;
    is(&answer, 200);
    serde_json::from_str(answer.split("\r\n\r\n").nth(1).unwrap()).unwrap()
}

/// Straight to the output: what `println!` says is kept from it when a test passes.
fn say(what: &str) {
    std::io::stderr()
        .write_all(format!("{what}\n").as_bytes())
        .unwrap();
}

/// Whether the system refuses this file or folder to the tests. It refuses nothing to `root`.
fn refused(path: &Path) -> bool {
    File::open(path).is_err()
}

/// Whether the tests run as `root`, and then says that one is skipped.
fn nothing_is_refused() -> bool {
    let probe = Music::empty();
    rights(&probe.folder(), 0o000);
    let refuses = refused(&probe.folder());
    rights(&probe.folder(), 0o755);
    if !refuses {
        say("skipped: nothing is refused to root");
    }
    !refuses
}

fn song(number: usize) -> String {
    format!("album/{number:03}.flac")
}

/// Songs of one album.
fn songs(count: usize) -> Music {
    let music = Music::empty();
    for number in 0..count {
        let title = format!("Song {number}");
        let tags = [("TITLE", title.as_str()), ("ALBUM", "Songs")];
        music.sounding(song(number), number as u32, &tags);
    }
    music
}

/// "How to verify", 1.
#[tokio::test(flavor = "multi_thread")]
async fn a_track_keeps_its_id_retagged_removed_and_back() {
    let music = songs(10);
    let server = Running::start(&music).await;
    assert_eq!(server.count(TRACKS).await, 10);
    let path = song(3);
    let id = server.track(&path).await["id"].clone();

    music.flac("album/added.flac", &[("TITLE", "Added")]);
    server.scan().await;
    assert_eq!(server.count(TRACKS).await, 11);
    assert_eq!(server.track("album/added.flac").await["title"], "Added");

    music.flac(&path, &[("TITLE", "Another title"), ("ALBUM", "Songs")]);
    server.scan().await;
    let track = server.track(&path).await;
    assert_eq!(track["title"], "Another title");
    assert_eq!(track["id"], id);

    music.hide(&path);
    server.scan().await;
    assert_eq!(server.count(MISSING).await, 1);
    assert_eq!(server.track(&path).await["id"], id);
    let missing = server.problems().await["missing"].clone();
    assert_eq!(missing["total"], 1);
    assert_eq!(missing["files"][0]["path"], path);
    assert_eq!(missing["files"][0]["track"], id);
    let since = missing["files"][0]["since"].as_i64().unwrap();
    assert!(since > 1_700_000_000_000, "not in milliseconds: {since}");

    music.give_back(&path);
    server.scan().await;
    assert_eq!(server.count(MISSING).await, 0);
    assert_eq!(server.track(&path).await["id"], id);
    assert_eq!(server.problems().await["missing"]["total"], 0);

    assert_eq!(server.count(TRACKS).await, 11);
    assert_eq!(server.count("select count(*) from files").await, 11);
    server.stop().await;
}

/// Scans three times without the music, then once with it.
async fn nothing_changes_without(state: &str, away: fn(&Music), back: fn(&Music)) {
    let music = songs(10);
    let server = Running::start(&music).await;
    let before = server.library().await;
    assert_eq!(before.len(), 20, "10 files and their tracks");

    away(&music);
    for _ in 0..3 {
        server.scan().await;
        assert!(server.library().await == before, "the library changed");
    }
    assert_eq!(server.count(ALERTS).await, 1);
    assert_eq!(server.count(OPEN_ALERTS).await, 1);
    let folder = server.problems().await["folder"].clone();
    assert_eq!(folder["state"], state);
    assert_eq!(folder["gone"], 10);
    assert_eq!(folder["known"], 10);
    assert_eq!(folder["confirmed"], false);
    assert!(folder["since"].is_i64(), "{folder}");

    back(&music);
    server.scan().await;
    assert!(server.library().await == before, "the library changed");
    assert_eq!(server.count(ALERTS).await, 1);
    assert_eq!(server.count(OPEN_ALERTS).await, 0);
    assert_eq!(server.problems().await["folder"], Value::Null);
    server.stop().await;
}

/// "How to verify", 2: the disk is not mounted, and its folder went with it.
#[tokio::test(flavor = "multi_thread")]
async fn a_folder_that_is_absent_changes_nothing_and_is_reported_once() {
    nothing_changes_without("absent", Music::unmount, Music::mount).await;
}

/// "How to verify", 2: the disk is not mounted, and leaves the folder it is mounted on.
#[tokio::test(flavor = "multi_thread")]
async fn a_folder_that_is_empty_changes_nothing_and_is_reported_once() {
    let away = |music: &Music| {
        music.unmount();
        fs::create_dir(music.folder()).unwrap();
    };
    let back = |music: &Music| {
        fs::remove_dir(music.folder()).unwrap();
        music.mount();
    };
    nothing_changes_without("empty", away, back).await;
}

/// "How to verify", 2: a folder that cannot be read is as good as absent.
#[tokio::test(flavor = "multi_thread")]
async fn a_music_folder_that_cannot_be_read_changes_nothing() {
    if nothing_is_refused() {
        return;
    }
    let away = |music: &Music| rights(&music.folder(), 0o000);
    let back = |music: &Music| rights(&music.folder(), 0o755);
    nothing_changes_without("absent", away, back).await;
}

/// The names are still there, but the system says nothing more of what is in the folder.
#[tokio::test(flavor = "multi_thread")]
async fn a_disk_that_fails_is_not_whole() {
    if nothing_is_refused() {
        return;
    }
    let away = |music: &Music| rights(&music.folder(), 0o444);
    let back = |music: &Music| rights(&music.folder(), 0o755);
    nothing_changes_without("absent", away, back).await;
}

/// Files that nobody can see are not files that are back.
#[tokio::test(flavor = "multi_thread")]
async fn a_disk_that_fails_does_not_close_an_alert() {
    if nothing_is_refused() {
        return;
    }
    let music = songs(100);
    music.flac("other/one.flac", &[("TITLE", "Other")]);
    let server = Running::start(&music).await;
    for number in 0..21 {
        music.hide(&song(number));
    }
    server.scan().await;
    assert_eq!(server.count(OPEN_ALERTS).await, 1);

    let album = music.path("album");
    rights(&album, 0o000);
    server.scan().await;
    // Before anything can fail: the folder must be removed at the end.
    rights(&album, 0o755);
    assert_eq!(server.count(OPEN_ALERTS).await, 1, "the alert is closed");
    assert_eq!(server.count(MISSING).await, 0);

    server.scan().await;
    assert_eq!(server.count(OPEN_ALERTS).await, 1);
    assert_eq!(server.count(MISSING).await, 0);
    assert_eq!(server.problems().await["folder"]["gone"], 21);

    for number in 0..21 {
        music.give_back(&song(number));
    }
    server.scan().await;
    assert_eq!(server.count(OPEN_ALERTS).await, 0);
    assert_eq!(server.count(ALERTS).await, 1);
    assert_eq!(server.count(MISSING).await, 0);
    server.stop().await;
}

/// The disk comes back, and its folder that failed does not: the state is the one of now, and says which.
#[tokio::test(flavor = "multi_thread")]
async fn a_folder_that_holds_an_alert_is_named_and_can_be_accepted() {
    if nothing_is_refused() {
        return;
    }
    let music = songs(10);
    music.flac("other/one.flac", &[("TITLE", "Other")]);
    let server = Running::start(&music).await;
    music.unmount();
    server.scan().await;
    assert_eq!(server.problems().await["folder"]["state"], "absent");

    music.mount();
    let other = music.path("other");
    rights(&other, 0o000);
    server.scan().await;
    let folder = server.problems().await["folder"].clone();
    let named = server.unreadable().await;
    is(&server.confirm(0).await, 204);
    server.finished().await;
    // Before anything can fail: the folder must be removed at the end.
    rights(&other, 0o755);
    assert_eq!(folder["state"], "incomplete");
    assert_eq!(folder["gone"], 0);
    assert_eq!(folder["known"], 11);
    let expected = BTreeMap::from([("other".to_owned(), "folder".to_owned())]);
    assert_eq!(named, expected);
    assert_eq!(server.count(OPEN_ALERTS).await, 0);
    assert_eq!(server.count(MISSING).await, 0);
    server.stop().await;
}

/// The walk follows no link: what was in the folder that one replaces is not there any more.
#[tokio::test(flavor = "multi_thread")]
async fn an_album_moved_behind_a_link_is_missing_at_its_old_place() {
    let music = songs(10);
    music.flac("First/one.flac", &[("TITLE", "Moved")]);
    let server = Running::start(&music).await;
    // Nothing to recognise them by.
    server.forget_the_sounds().await;
    music.rename("First", "Second");
    music.link("First", music.path("Second"));
    server.scan().await;
    assert_eq!(server.count(MISSING).await, 1);
    let missing = server.problems().await["missing"].clone();
    assert_eq!(missing["files"][0]["path"], "First/one.flac");

    // Most of the files, this time.
    server.forget_the_sounds().await;
    music.rename("album", "songs");
    music.link("album", music.path("songs"));
    server.scan().await;
    assert_eq!(server.problems().await["folder"]["gone"], 10);
    is(&server.confirm(10).await, 204);
    server.finished().await;
    assert_eq!(server.count(MISSING).await, 11);
    server.scan().await;
    assert_eq!(server.count(OPEN_ALERTS).await, 0, "the alert is back");
    server.stop().await;
}

/// The folder was there when its files were compared with those known, and is not any more when the missing
/// ones are marked.
#[tokio::test(flavor = "multi_thread")]
async fn a_disk_that_goes_away_while_the_tags_are_read_marks_nothing_missing() {
    let music = songs(10);
    let server = Running::start(&music).await;
    music.hide(&song(3));
    music.flac("album/added.flac", &[("TITLE", "Added")]);
    let held = server.held_scan(HOLD_ARTISTS).await;
    music.unmount();
    held.rollback().await.unwrap();
    server.finished().await;
    assert_eq!(server.count(TRACKS).await, 11);
    assert_eq!(server.count(MISSING).await, 0);
    assert_eq!(server.count(OPEN_ALERTS).await, 1);
    assert_eq!(server.problems().await["folder"]["state"], "absent");

    music.mount();
    server.scan().await;
    assert_eq!(server.count(MISSING).await, 1);
    assert_eq!(server.count(OPEN_ALERTS).await, 0);
    server.stop().await;
}

/// The folder was there when it was listed, and is not any more when its files are compared with those known.
#[tokio::test(flavor = "multi_thread")]
async fn a_disk_that_goes_away_during_the_scan_marks_nothing_missing() {
    let music = songs(10);
    let server = Running::start(&music).await;
    music.hide(&song(3));
    let held = server.held_scan(HOLD_FILES).await;
    music.unmount();
    held.rollback().await.unwrap();
    server.finished().await;
    assert_eq!(server.count(MISSING).await, 0);
    assert_eq!(server.count(OPEN_ALERTS).await, 1);
    assert_eq!(server.problems().await["folder"]["state"], "absent");

    music.mount();
    server.scan().await;
    assert_eq!(server.count(MISSING).await, 1);
    assert_eq!(server.count(OPEN_ALERTS).await, 0);
    server.stop().await;
}

/// "How to verify", 2: 21 % of the files gone.
#[tokio::test(flavor = "multi_thread")]
async fn more_than_a_fifth_of_the_files_gone_changes_nothing() {
    let music = songs(100);
    let server = Running::start(&music).await;
    let before = server.library().await;
    for number in 0..21 {
        music.hide(&song(number));
    }
    for _ in 0..2 {
        server.scan().await;
        assert!(server.library().await == before, "the library changed");
    }
    assert_eq!(server.count(ALERTS).await, 1);
    let problems = server.problems().await;
    assert_eq!(problems["folder"]["state"], "incomplete");
    assert_eq!(problems["folder"]["gone"], 21);
    assert_eq!(problems["folder"]["known"], 100);
    assert_eq!(problems["missing"]["total"], 0);

    for number in 0..21 {
        music.give_back(&song(number));
    }
    server.scan().await;
    assert!(server.library().await == before, "the library changed");
    assert_eq!(server.problems().await["folder"], Value::Null);
    assert_eq!(server.count(ALERTS).await, 1);
    assert_eq!(server.count(OPEN_ALERTS).await, 0);
    server.stop().await;
}

/// "How to verify", 2: exactly 20 % is not more than 20 %.
#[tokio::test(flavor = "multi_thread")]
async fn a_fifth_of_the_files_gone_is_marked_missing() {
    let music = songs(100);
    let server = Running::start(&music).await;
    for number in 0..20 {
        music.hide(&song(number));
    }
    server.scan().await;
    assert_eq!(server.count(MISSING).await, 20);
    assert_eq!(server.count(TRACKS).await, 100);
    assert_eq!(server.count(ALERTS).await, 0);
    let problems = server.problems().await;
    assert_eq!(problems["folder"], Value::Null);
    assert_eq!(problems["missing"]["total"], 20);
    server.stop().await;
}

/// "How to verify", 2: a person says that the files are really gone.
#[tokio::test(flavor = "multi_thread")]
async fn an_admin_confirms_that_the_files_are_gone() {
    let music = songs(100);
    let server = Running::start(&music).await;
    is(&server.confirm(21).await, 404);
    for number in 0..21 {
        music.hide(&song(number));
    }
    server.scan().await;
    for (role, status) in [(Some("listener"), 403), (None, 401)] {
        is(&request(server.address, role, CONFIRM, None).await, status);
    }
    server.scan().await;
    assert_eq!(server.count(MISSING).await, 0);

    is(&server.confirm(21).await, 204);
    server.finished().await;
    assert_eq!(server.count(MISSING).await, 21);
    assert_eq!(server.count(TRACKS).await, 100);
    assert_eq!(server.count(OPEN_ALERTS).await, 0);
    let problems = server.problems().await;
    assert_eq!(problems["folder"], Value::Null);
    assert_eq!(problems["missing"]["total"], 21);
    is(&server.confirm(21).await, 404);
    server.stop().await;
}

/// "How to verify", 2: what was confirmed is what the person saw, not what went away since.
#[tokio::test(flavor = "multi_thread")]
async fn more_files_gone_than_confirmed_changes_nothing() {
    let music = songs(100);
    let server = Running::start(&music).await;
    let before = server.library().await;
    for number in 0..21 {
        music.hide(&song(number));
    }
    server.scan().await;
    for number in 21..30 {
        music.hide(&song(number));
    }
    is(&server.confirm(21).await, 204);
    server.finished().await;
    assert!(server.library().await == before, "the library changed");
    let folder = server.problems().await["folder"].clone();
    assert_eq!(folder["state"], "incomplete");
    assert_eq!(folder["gone"], 30);
    assert_eq!(folder["confirmed"], false, "it waits for a person again");
    assert_eq!(server.count(OPEN_ALERTS).await, 1);
    server.stop().await;
}

/// "How to verify", 2: the real program, which scans at its start.
#[tokio::test(flavor = "multi_thread")]
async fn the_log_reports_the_folder_and_names_no_file_and_no_title() {
    const GONE: &str = "the music folder is absent, empty or incomplete";
    const BACK: &str = "the music folder is back";
    let music = Music::empty();
    music.flac("invented-file.flac", &[("TITLE", "Invented title")]);
    music.write("invented-damaged.flac", b"not a sound");
    let database = Database::empty().await;
    let pool = PgPool::connect_with(database.options()).await.unwrap();
    let folder = music.folder();
    let variables = [
        ("MELODIE_MUSIC", folder.to_str().unwrap()),
        ("MELODIE_LOG", "trace"),
    ];

    let mut program = Program::start(&database, &variables);
    is(&get(program.address(), "/v1/admin/problems"), 401);
    wait(&pool, FINISHED, PATIENCE).await;
    assert_eq!(count(&pool, TRACKS).await, 1);
    program.terminate();
    let (_, mut said) = program.end();
    assert!(!said.contains(GONE), "{said}");

    music.unmount();
    let mut program = Program::start(&database, &variables);
    program.says(GONE);
    program.terminate();
    let (_, gone) = program.end();
    assert_eq!(gone.matches(GONE).count(), 1, "{gone}");
    said += &gone;

    music.mount();
    let mut program = Program::start(&database, &variables);
    program.says(BACK);
    program.terminate();
    said += &program.end().1;

    for private in ["invented-file", "invented-damaged", "Invented title"] {
        assert!(!said.contains(private), "{private:?} is in the log: {said}");
    }
}

/// The folder may come after the server.
#[tokio::test(flavor = "multi_thread")]
async fn a_folder_that_comes_after_the_start_is_read() {
    let music = songs(3);
    music.unmount();
    let server = Running::start(&music).await;
    assert_eq!(server.count(TRACKS).await, 0);
    music.mount();
    server.scan().await;
    assert_eq!(server.count(TRACKS).await, 3);
    assert_eq!(server.problems().await["folder"], Value::Null);
    server.stop().await;
}

/// "How to verify", 3.
#[tokio::test(flavor = "multi_thread")]
async fn hostile_files_are_listed_with_their_reason_and_stop_nothing() {
    let music = Music::empty();
    let titled = |name: &str, title: &str| music.flac(name, &[("TITLE", title)]);
    titled("good/one.flac", "Good one");
    titled("good/LOUD.FLAC", "Good two");

    music.write("text.flac", b"This is a text, whatever its name says.");
    let whole = flac(&[("TITLE", "Cut"), ("ARTIST", "Invented Voice")]);
    music.write("cut.flac", &whole[..COMMENTS + 20]);
    let wide = "w".repeat(15_000_000);
    let tags = [
        ("COMMENT", wide.as_str()),
        ("TITLE", "Wide"),
        ("MOOD", "Calm"),
    ];
    music.flac("wide.flac", &tags);
    music.flac("zero.flac", &[("TITLE", "Zero"), ("COMMENT", "a\0b")]);

    ffmpeg(&music.path("heavy.mp3"), &["-id3v2_version", "0"]);
    let heavy = "h".repeat(5_000_000);
    let texts = ["ONE", "TWO", "THREE", "FOUR"].map(|name| (name, heavy.as_str()));
    let sound = fs::read(music.path("heavy.mp3")).unwrap();
    music.write("heavy.mp3", &[id3("Heavy", &texts), sound].concat());

    fs::create_dir(music.outside("elsewhere")).unwrap();
    let outside = music.outside("elsewhere/outside.flac");
    fs::write(&outside, flac(&[("TITLE", "Outside")])).unwrap();
    music.link("to-a-file.flac", &outside);
    music.link("to-a-folder", music.outside("elsewhere"));
    music.link("up", "..");
    music.link("nowhere.flac", "invented-target.flac");
    music.link("neighbour.flac", "good/one.flac");
    music.pipe("pipe.flac");

    let named = |name: &'static [u8]| Path::new(OsStr::from_bytes(name));
    music.flac(named(b"caf\xe9.flac"), &[("TITLE", "Latin file")]);
    music.flac(named(b"d\xe9j\xe0/in.flac"), &[("TITLE", "Latin folder")]);
    music.write(named(b"broken\xff.flac"), b"text");

    music.write("old.ape", b"another format");
    music.write("cover.jpg", b"not a sound");
    music.write("notes.txt", b"not a sound");
    music.write("clip.mp4", b"not a sound");
    music.write("._hidden.flac", b"not a sound");

    titled("refused.flac", "Refused");
    titled("closed/in.flac", "Closed");
    let (file, folder) = (music.path("refused.flac"), music.path("closed"));
    rights(&file, 0o000);
    rights(&folder, 0o000);
    let refuses = refused(&file);

    let server = Running::start(&music).await;
    let mut titles = vec![
        "Good one",
        "Good two",
        "Heavy",
        "Latin file",
        "Latin folder",
        "Wide",
        "Zero",
    ];
    let mut reasons = BTreeMap::from([
        ("broken\u{fffd}.flac", "damaged"),
        ("cut.flac", "damaged"),
        ("nowhere.flac", "link"),
        ("old.ape", "unsupported"),
        ("text.flac", "damaged"),
        ("to-a-file.flac", "link"),
        ("to-a-folder", "link"),
        ("up", "link"),
    ]);
    let listed = |reasons: &BTreeMap<&str, &str>| -> BTreeMap<String, String> {
        let owned = |(path, reason): (&&str, &&str)| (path.to_string(), reason.to_string());
        reasons.iter().map(owned).collect()
    };
    if refuses {
        assert_eq!(server.titles().await, titles);
        reasons.insert("refused.flac", "refused");
        reasons.insert("closed", "folder");
    }
    assert_eq!(server.unreadable().await, listed(&reasons));
    let largest = server.largest_value().await;
    assert!(largest <= LARGEST_VALUE, "{largest} bytes kept of a value");

    // Neither has another date: only the rights changed.
    rights(&file, 0o644);
    rights(&folder, 0o755);
    server.scan().await;
    titles.extend(["Closed", "Refused"]);
    titles.sort_unstable();
    assert_eq!(server.titles().await, titles);
    reasons.remove("refused.flac");
    reasons.remove("closed");
    assert_eq!(server.unreadable().await, listed(&reasons));
    server.stop().await;
}

/// "How to verify", 3: what is behind a folder that cannot be listed is not known to be gone.
#[tokio::test(flavor = "multi_thread")]
async fn the_files_of_a_folder_that_cannot_be_listed_are_not_gone() {
    let music = songs(10);
    music.flac("closed/in.flac", &[("TITLE", "Closed")]);
    let server = Running::start(&music).await;
    let closed = music.path("closed");
    rights(&closed, 0o000);
    if refused(&closed) {
        server.scan().await;
        let expected = BTreeMap::from([("closed".to_owned(), "folder".to_owned())]);
        assert_eq!(server.unreadable().await, expected);
        assert_eq!(server.count(MISSING).await, 0);
        assert_eq!(server.count(ALERTS).await, 0);
    } else {
        say("skipped: nothing is refused to root");
    }
    rights(&closed, 0o755);
    server.stop().await;
}

/// "How to verify", 3: a damaged file is not read at each scan, only once it changed.
#[tokio::test(flavor = "multi_thread")]
async fn a_damaged_file_is_opened_again_only_when_it_changes() {
    let music = songs(1);
    music.write("damaged.flac", b"not a sound");
    let server = Running::start(&music).await;
    let expected = BTreeMap::from([("damaged.flac".to_owned(), "damaged".to_owned())]);
    assert_eq!(server.unreadable().await, expected);

    // Opened, it would now be `refused`.
    rights(&music.path("damaged.flac"), 0o000);
    server.scan().await;
    assert_eq!(server.unreadable().await, expected);

    rights(&music.path("damaged.flac"), 0o644);
    music.flac("damaged.flac", &[("TITLE", "Repaired")]);
    server.scan().await;
    assert!(server.unreadable().await.is_empty());
    assert_eq!(server.titles().await, ["Repaired", "Song 0"]);
    server.stop().await;
}

/// A file that would end the program, or hold it for minutes, is left out alone, and is not read again.
async fn only_the_hostile_file_is_left_out(name: &str, content: &[u8]) {
    const PATIENCE: Duration = Duration::from_secs(90);
    const TWO_FINISHED: &str =
        "select count(*) > 1 and coalesce(bool_and(status = 'Done'), false) from apalis.jobs
         where convert_from(job, 'UTF8')::jsonb ->> 'name' = 'scan'";
    let music = Music::empty();
    music.flac("a.flac", &[("TITLE", "Good one")]);
    music.write(name, content);
    music.flac("z.flac", &[("TITLE", "Good two")]);
    let database = Database::empty().await;
    let pool = PgPool::connect_with(database.options()).await.unwrap();
    let folder = music.folder();
    let variables = [("MELODIE_MUSIC", folder.to_str().unwrap())];
    // The first moves each time that the row is written.
    let written = async || {
        sqlx::query_as::<_, (String, Option<String>)>(
            "select xmin::text, problem from files where path = $1",
        )
        .bind(name.as_bytes())
        .fetch_one(&pool)
        .await
        .unwrap()
    };

    let mut program = Program::start(&database, &variables);
    let address = program.address();
    wait(&pool, FINISHED, PATIENCE).await;
    let titles: Vec<String> = sqlx::query_scalar("select title from tracks order by title")
        .fetch_all(&pool)
        .await
        .unwrap();
    assert_eq!(titles, ["Good one", "Good two"]);
    let before = written().await;
    assert_eq!(before.1.as_deref(), Some("too_large"));
    is(&get(address, "/readyz"), 200);
    program.terminate();
    let (status, said) = program.end();
    assert!(status.success(), "{said}");

    let mut program = Program::start(&database, &variables);
    let address = program.address();
    wait(&pool, TWO_FINISHED, PATIENCE).await;
    assert_eq!(written().await, before, "it was read again");
    is(&get(address, "/readyz"), 200);
}

/// Read by a function that calls itself for each of them, they fill the stack.
#[tokio::test(flavor = "multi_thread")]
async fn nested_chapters_do_not_kill_the_server() {
    let sound = made("sound.mp3", &["-id3v2_version", "0"]);
    let file = [nested_chapters(100_000), sound].concat();
    only_the_hostile_file_is_left_out("m.mp3", &file).await;
}

/// Each frame is compared with all those before it.
#[tokio::test(flavor = "multi_thread")]
async fn a_tag_of_countless_frames_does_not_hold_the_scan() {
    let names: Vec<String> = (0..400_000).map(|it| format!("{it:06}")).collect();
    let texts: Vec<(&str, &str)> = names.iter().map(|name| (name.as_str(), "a")).collect();
    let sound = made("sound.mp3", &["-id3v2_version", "0"]);
    let file = [id3("Countless", &texts), sound].concat();
    only_the_hostile_file_is_left_out("m.mp3", &file).await;
}

/// 54 MB of file, and more than ten times that once read.
#[tokio::test(flavor = "multi_thread")]
async fn countless_tiny_comments_do_not_take_the_memory() {
    only_the_hostile_file_is_left_out("m.opus", &opus_with_comments(9_000_000)).await;
}

/// What becomes of the only file when its reader is the one of `reader.sh` in this state, then the real one.
async fn read_by(state: &str) -> (BTreeMap<String, String>, Vec<String>) {
    let music = songs(1);
    let reader = music.outside("reader");
    let beside = |more: &str| music.outside(format!("reader.{more}"));
    let script = concat!(env!("CARGO_MANIFEST_DIR"), "/tests/reader.sh");
    std::os::unix::fs::symlink(script, &reader).unwrap();
    std::os::unix::fs::symlink(PROGRAM, beside("real")).unwrap();
    fs::write(beside(state), "").unwrap();
    let database = Database::empty().await;
    let server = Running::start_with(&database, Some(&music.folder()), &reader).await;
    wait(&server.pool, FINISHED, Duration::from_secs(150)).await;
    let first = server.unreadable().await;
    fs::remove_file(beside(state)).unwrap();
    server.scan().await;
    let titles = server.titles().await;
    server.stop().await;
    (first, titles)
}

/// The memory of the machine is missing, and nobody knows whose fault it is.
#[tokio::test(flavor = "multi_thread")]
async fn a_file_whose_reader_is_killed_by_the_system_is_tried_again() {
    let (first, titles) = read_by("killed").await;
    assert_eq!(first, BTreeMap::from([(song(0), "refused".to_owned())]));
    assert_eq!(titles, ["Song 0"]);
}

/// It computes for longer than the disk is waited for, and it is not the disk.
#[tokio::test(flavor = "multi_thread")]
async fn a_file_that_computes_without_end_on_a_slow_machine_is_not_tried_again() {
    let (first, titles) = read_by("slow").await;
    assert_eq!(first, BTreeMap::from([(song(0), "too_large".to_owned())]));
    assert!(titles.is_empty(), "{titles:?}");
}

/// Ten requests, each this long after the one before, while a scan is held in the middle.
async fn ten_requests_during_a_scan_ask_for_one_more(apart: Duration) {
    let music = songs(3);
    let server = Running::start(&music).await;
    let address = server.address;
    let before = server.count(SCANS).await;

    let held = server.held_scan(HOLD_FILES).await;
    let answers = tokio::task::spawn_blocking(move || {
        let together = &Barrier::new(10);
        std::thread::scope(|scope| {
            let requests: Vec<_> = (0..10)
                .map(|turn| {
                    scope.spawn(move || {
                        together.wait();
                        std::thread::sleep(apart * turn);
                        answer(send(address, SCAN, &format!("{DOOR}: admin\r\n")))
                    })
                })
                .collect();
            requests
                .into_iter()
                .map(|request| request.join().unwrap())
                .collect::<Vec<_>>()
        })
    })
    .await
    .unwrap();
    for answer in &answers {
        is(answer, 204);
    }
    let one_waits: bool = sqlx::query_scalar(ONE_WAITS)
        .fetch_one(&server.pool)
        .await
        .unwrap();
    assert!(one_waits, "a scan runs beside another");

    held.rollback().await.unwrap();
    server.finished().await;
    let passes = server.count(SCANS).await - before;
    assert_eq!(passes, 2, "the scan that was held, and one more");
    assert_eq!(server.count(TRACKS).await, 3);
    server.stop().await;
}

/// "How to verify", 4.
#[tokio::test(flavor = "multi_thread")]
async fn ten_requests_at_once_during_a_scan_ask_for_one_more() {
    ten_requests_during_a_scan_ask_for_one_more(Duration::ZERO).await;
}

/// "How to verify", 4: over 3 s.
#[tokio::test(flavor = "multi_thread")]
async fn ten_requests_spread_over_a_scan_ask_for_one_more() {
    ten_requests_during_a_scan_ask_for_one_more(Duration::from_millis(333)).await;
}

/// "How to verify", 5.
#[tokio::test(flavor = "multi_thread")]
async fn a_scan_of_40_000_files_with_nothing_changed_takes_less_than_30_s() {
    const FOLDERS: usize = 400;
    const IN_EACH: usize = 100;
    let music = Music::empty();
    let more: Vec<(String, String)> = (0..25)
        .map(|number| (format!("INVENTED_{number}"), format!("value {number}")))
        .collect();
    for folder in 0..FOLDERS {
        let album = format!("Album {folder}");
        for file in 0..IN_EACH {
            let title = format!("Song {folder} {file}");
            let artist = format!("Voice {folder} {file}");
            let number = (file + 1).to_string();
            let mut tags = vec![
                ("TITLE", title.as_str()),
                ("ARTIST", artist.as_str()),
                ("ALBUM", album.as_str()),
                ("ALBUMARTIST", "Invented Voices"),
                ("TRACKNUMBER", number.as_str()),
            ];
            tags.extend(
                more.iter()
                    .map(|(name, value)| (name.as_str(), value.as_str())),
            );
            music.flac(format!("{folder:03}/{file:02}.flac"), &tags);
        }
    }

    let started = Instant::now();
    let server = Running::start_on(&Database::empty().await, Some(&music.folder())).await;
    wait(&server.pool, SCANNED, Duration::from_secs(10 * 60)).await;
    let first = started.elapsed();
    let files = (FOLDERS * IN_EACH) as i64;
    assert_eq!(server.count(TRACKS).await, files);

    // The sounds are hashed meanwhile, which takes far longer.
    let started = Instant::now();
    let ask = request(server.address, Some("admin"), SCAN, None);
    is(&ask.await, 204);
    server.wait(SCANNED).await;
    let second = started.elapsed();
    let processors = std::thread::available_parallelism().unwrap();
    say(&format!(
        "{files} files, {processors} processors: first scan {first:?}, with nothing changed {second:?}"
    ));
    assert!(second < Duration::from_secs(30), "{second:?}");
    assert_eq!(server.count(TRACKS).await, files);
    server.stop().await;
}

/// "How to verify", 5: why it is fast.
#[tokio::test(flavor = "multi_thread")]
async fn a_scan_with_nothing_changed_opens_no_file() {
    let music = songs(5);
    let server = Running::start(&music).await;
    let before = server.tracks().await;
    assert_eq!(before.len(), 5);
    for number in 0..5 {
        rights(&music.path(song(number)), 0o000);
    }
    if !refused(&music.path(song(0))) {
        say("not proven: nothing is refused to root");
    }
    server.scan().await;
    assert!(server.unreadable().await.is_empty());
    assert!(server.tracks().await == before, "the tracks changed");
    server.stop().await;
}

/// "How to verify", 6.
#[tokio::test(flavor = "multi_thread")]
async fn a_folder_without_the_right_to_write_is_read_and_left_as_it_is() {
    let music = songs(5);
    music.write("album/000.lrc", b"[00:00.10]Invented line");
    music.write("album/damaged.flac", b"not a sound");
    let entries = music.entries();
    for entry in &entries {
        let mode = if entry.path.is_dir() { 0o555 } else { 0o444 };
        rights(&entry.path, mode);
    }
    let before = music.entries();

    let server = Running::start(&music).await;
    server.scan().await;
    assert_eq!(server.count(TRACKS).await, 5);
    assert_eq!(server.unreadable().await.len(), 1);
    assert!(music.entries() == before, "the music folder changed");
    server.stop().await;

    for entry in entries.iter().filter(|entry| entry.path.is_dir()) {
        rights(&entry.path, 0o755);
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn albums_are_grouped_by_release_id_else_by_album_artist_title_and_folder() {
    const RELEASE: &str = "11111111-1111-4111-8111-111111111111";
    let music = Music::empty();
    for name in ["box 1/a.flac", "box 2/a.flac"] {
        let tags = [("ALBUM", "Box"), ("MUSICBRAINZ_ALBUMID", RELEASE)];
        music.flac(name, &tags);
    }
    for (name, album, artist) in [
        ("twin 1/a.flac", "Twin", "First Voice"),
        ("twin 2/a.flac", "Twin", "First Voice"),
        ("shared/a.flac", "Shared", "First Voice"),
        ("shared/b.flac", "Shared", "First Voice"),
        ("shared/c.flac", "Shared", "Second Voice"),
    ] {
        music.flac(name, &[("ALBUM", album), ("ALBUMARTIST", artist)]);
    }
    music.flac("alone.flac", &[("TITLE", "Alone")]);

    let server = Running::start(&music).await;
    let mut albums = BTreeMap::new();
    for name in [
        "box 1/a", "box 2/a", "twin 1/a", "twin 2/a", "shared/a", "shared/b", "shared/c", "alone",
    ] {
        let track = server.track(&format!("{name}.flac")).await;
        albums.insert(name, track["album"].clone());
    }
    assert!(albums["box 1/a"].is_string(), "{albums:?}");
    assert_eq!(albums["box 1/a"], albums["box 2/a"]);
    assert_ne!(albums["twin 1/a"], albums["twin 2/a"]);
    assert_eq!(albums["shared/a"], albums["shared/b"]);
    assert_ne!(albums["shared/a"], albums["shared/c"]);
    assert_eq!(albums["alone"], Value::Null);
    let kept = server
        .texts("select concat_ws('/', title, release) from albums order by title")
        .await;
    let boxed = format!("Box/{RELEASE}");
    assert_eq!(kept, [boxed.as_str(), "Shared", "Shared", "Twin", "Twin"]);
    server.stop().await;
}

#[tokio::test(flavor = "multi_thread")]
async fn artists_are_credited_one_by_one() {
    const FIRST: &str = "22222222-2222-4222-8222-222222222222";
    const SECOND: &str = "33333333-3333-4333-8333-333333333333";
    let music = Music::empty();
    let ids = [
        ("MUSICBRAINZ_ARTISTID", FIRST),
        ("MUSICBRAINZ_ARTISTID", SECOND),
    ];
    let mut tags = vec![("ARTIST", "First Voice"), ("ARTIST", "Second Voice")];
    tags.extend(ids);
    music.flac("two.flac", &tags);
    let mut tags = vec![
        ("ARTIST", "First Voice with Second Voice"),
        ("ARTISTS", "First Voice"),
        ("ARTISTS", "Second Voice"),
    ];
    tags.extend(ids);
    music.flac("list.flac", &tags);
    music.flac("split.flac", &[("ARTIST", "Third Voice; Fourth Voice")]);
    let whole = "Alpha / Beta & Gamma, Delta feat. Omega";
    let mut tags = vec![("ARTIST", whole)];
    tags.extend(ids);
    music.flac("whole.flac", &tags);
    music.flac("case 1.flac", &[("ARTIST", "Lone Voice")]);
    music.flac("case 2.flac", &[("ARTIST", "LONE VOICE")]);
    let tags = [
        ("ARTIST", "Lone Voice"),
        ("COMPOSER", "Quiet Hand"),
        ("PERFORMER", "Quick Hand (guitar)"),
    ];
    music.flac("roles.flac", &tags);

    let server = Running::start(&music).await;
    let both = [
        json!(["artist", 0, "First Voice", FIRST, null]),
        json!(["artist", 1, "Second Voice", SECOND, null]),
    ];
    assert_eq!(server.credits("two.flac").await, both);
    assert_eq!(server.credits("list.flac").await, both);
    assert_eq!(
        server.track("list.flac").await["artist"],
        "First Voice with Second Voice"
    );
    let split = [
        json!(["artist", 0, "Third Voice", null, null]),
        json!(["artist", 1, "Fourth Voice", null, null]),
    ];
    assert_eq!(server.credits("split.flac").await, split);
    // Two ids for one name: neither can be said to be its own.
    let one = [json!(["artist", 0, whole, null, null])];
    assert_eq!(server.credits("whole.flac").await, one);
    assert_eq!(server.track("whole.flac").await["artist"], whole);
    let roles = server.credits("roles.flac").await;
    assert_eq!(roles.len(), 3, "{roles:?}");
    assert_eq!(roles[1], json!(["composer", 0, "Quiet Hand", null, null]));
    let performer = json!(["performer", 0, "Quick Hand", null, "guitar"]);
    assert_eq!(roles[2], performer);
    let lone = "select count(*) from artists where lower(name) = 'lone voice'";
    assert_eq!(server.count(lone).await, 1);
    assert_eq!(server.count("select count(*) from artists").await, 8);
    server.stop().await;
}

#[tokio::test(flavor = "multi_thread")]
async fn every_tag_is_kept_even_unknown_even_twice() {
    const RECORDING: &str = "44444444-4444-4444-8444-444444444444";
    const RELEASE_TRACK: &str = "55555555-5555-4555-8555-555555555555";
    let tags = [
        ("TITLE", "Kept"),
        ("ARTIST", "First Voice"),
        ("ALBUM", "Whole"),
        ("TRACKNUMBER", "7"),
        ("DISCNUMBER", "2"),
        ("DATE", "1987-05"),
        ("GENRE", "Quiet"),
        ("GENRE", "Loud"),
        ("MUSICBRAINZ_TRACKID", RECORDING),
        ("MUSICBRAINZ_RELEASETRACKID", RELEASE_TRACK),
        ("INVENTED_FIELD", "one"),
        ("INVENTED_FIELD", "two"),
        ("Invented Mood", "calm = quiet"),
    ];
    let music = Music::empty();
    music.flac("kept.flac", &tags);
    let server = Running::start(&music).await;

    let mut kept: Vec<(String, String)> =
        serde_json::from_value(server.raw_tags("kept.flac").await).unwrap();
    kept.sort();
    let mut expected = tags.map(|(name, value)| (name.to_owned(), value.to_owned()));
    expected.sort();
    assert_eq!(kept, expected);

    let track = server.track("kept.flac").await;
    for (column, value) in [
        ("title", json!("Kept")),
        ("artist", json!("First Voice")),
        ("number", json!(7)),
        ("disc", json!(2)),
        ("date", json!("1987-05")),
        ("genres", json!(["Quiet", "Loud"])),
        ("recording", json!(RECORDING)),
        ("release_track", json!(RELEASE_TRACK)),
        ("duration", json!(200)),
        ("sample_rate", json!(8000)),
        ("channels", json!(1)),
    ] {
        assert_eq!(track[column], value, "{column}");
    }
    server.stop().await;
}

/// Letters of two bytes: the cut must not fall inside one.
#[tokio::test(flavor = "multi_thread")]
async fn a_long_value_and_a_long_title_are_cut() {
    let (value, title) = ("é".repeat(50_000), "é".repeat(600));
    let music = Music::empty();
    let tags = [("TITLE", title.as_str()), ("COMMENT", value.as_str())];
    music.flac("long.flac", &tags);
    let server = Running::start(&music).await;
    let track = server.track("long.flac").await;
    assert_eq!(track["title"].as_str().unwrap(), "é".repeat(500));
    let largest = server.largest_value().await;
    assert!(largest <= LARGEST_VALUE, "{largest} bytes kept of a value");
    server.stop().await;
}

#[tokio::test(flavor = "multi_thread")]
async fn lyrics_come_from_the_lrc_file_before_the_tag() {
    let music = Music::empty();
    music.flac("song.flac", &[("LYRICS", "The line of the tag")]);
    music.flac("other.flac", &[("UNSYNCEDLYRICS", "Another line")]);
    let server = Running::start(&music).await;
    let lyrics = async |path: &str| {
        let track = server.track(path).await;
        track["lyrics"].as_str().unwrap_or_default().to_owned()
    };
    assert_eq!(lyrics("song.flac").await, "The line of the tag");
    assert_eq!(lyrics("other.flac").await, "Another line");
    let id = server.track("song.flac").await["id"].clone();

    // The song itself does not change.
    for line in ["The line of the file", "The line, corrected"] {
        music.write("song.lrc", format!("[00:00.10]{line}\n").as_bytes());
        server.scan().await;
        let read = lyrics("song.flac").await;
        assert!(read.contains(line), "{read:?} instead of {line:?}");
    }
    assert_eq!(server.track("song.flac").await["id"], id);
    assert_eq!(lyrics("other.flac").await, "Another line");
    server.stop().await;
}

/// The song has its track meanwhile.
#[tokio::test(flavor = "multi_thread")]
async fn lyrics_the_system_refuses_are_read_later() {
    if nothing_is_refused() {
        return;
    }
    let music = Music::empty();
    music.flac("song.flac", &[("TITLE", "Song")]);
    music.write("song.lrc", b"[00:00.10]Invented line");
    rights(&music.path("song.lrc"), 0o000);
    let server = Running::start(&music).await;
    let expected = BTreeMap::from([("song.lrc".to_owned(), "refused".to_owned())]);
    assert_eq!(server.unreadable().await, expected);
    assert_eq!(server.titles().await, ["Song"]);

    // No date changes with the rights.
    rights(&music.path("song.lrc"), 0o644);
    server.scan().await;
    let lyrics = server.track("song.flac").await["lyrics"].clone();
    assert_eq!(lyrics, "[00:00.10]Invented line");
    assert!(server.unreadable().await.is_empty());
    server.stop().await;
}

#[tokio::test(flavor = "multi_thread")]
async fn each_format_is_read() {
    let formats: [(&str, &[&str]); 10] = [
        ("flac.flac", &["-c:a", "flac"]),
        ("mp3.mp3", &["-c:a", "libmp3lame"]),
        ("aac.m4a", &["-c:a", "aac"]),
        ("alac.m4a", &["-c:a", "alac"]),
        ("adts.aac", &["-c:a", "aac"]),
        ("vorbis.ogg", &["-c:a", "libvorbis"]),
        ("opus.opus", &["-c:a", "libopus"]),
        ("wav.wav", &["-c:a", "pcm_s16le"]),
        ("aiff.aiff", &["-write_id3v2", "1"]),
        ("wavpack.wv", &["-c:a", "wavpack"]),
    ];
    let music = Music::empty();
    for (name, options) in formats {
        let title = format!("title=Title of {name}");
        let options = [options, &["-metadata", title.as_str()]].concat();
        ffmpeg(&music.path(name), &options);
    }
    let server = Running::start(&music).await;
    assert_eq!(server.unreadable().await, BTreeMap::new());
    for (name, _) in formats {
        let track = server.track(name).await;
        // This format has no place for tags.
        let title = match name {
            "adts.aac" => "adts".to_owned(),
            _ => format!("Title of {name}"),
        };
        assert_eq!(track["title"], title);
        let duration = track["duration"].as_i64().unwrap_or_default();
        assert!(duration > 0, "{name}: {duration} ms");
    }
    server.stop().await;
}

/// Its length is only known by going through all of it.
#[tokio::test(flavor = "multi_thread")]
async fn a_long_aac_is_read() {
    // About 20,000 frames.
    let sound = made("sound.aac", &["-c:a", "aac"]).repeat(450);
    let music = Music::empty();
    // A limit on what is read of a file can fall in several places of a frame: the start of the sound moves by
    // what is read at once, so that it falls in each of them.
    for (name, title, padding) in [
        ("1.aac", "Long one", 0),
        ("2.aac", "Long three", 8 * 1024),
        ("3.aac", "Long two", 16 * 1024),
    ] {
        music.write(name, &[id3_padded(title, padding), sound.clone()].concat());
    }
    let server = Running::start(&music).await;
    assert_eq!(server.unreadable().await, BTreeMap::new());
    let titles = ["Long one", "Long three", "Long two"];
    assert_eq!(server.titles().await, titles);
    server.stop().await;
}

#[tokio::test(flavor = "multi_thread")]
async fn an_id3v1_does_not_win_over_a_better_tag() {
    const TITLE: &str = "An invented title that is a little too long";
    let sound = made("sound.mp3", &["-id3v2_version", "0", "-write_xing", "0"]);
    let better = ape(&[
        ("Title", TITLE),
        ("Artist", "First Voice"),
        ("Album", "Whole"),
    ]);
    let music = Music::empty();
    let file = [sound, better, id3v1(TITLE, "First Voice", "Whole")].concat();
    music.write("song.mp3", &file);
    let server = Running::start(&music).await;
    assert_eq!(server.track("song.mp3").await["title"], TITLE);
    server.stop().await;
}

#[tokio::test(flavor = "multi_thread")]
async fn a_track_number_keeps_the_words_of_the_file() {
    let music = Music::empty();
    let tags = [("TRACKNUMBER", "03/12"), ("DISCNUMBER", "1/2")];
    music.flac("song.flac", &tags);
    let server = Running::start(&music).await;
    assert_eq!(server.raw_tags("song.flac").await, json!(tags));
    let track = server.track("song.flac").await;
    assert_eq!(track["number"], 3);
    assert_eq!(track["disc"], 1);
    server.stop().await;
}

/// The comments keep the words of the file, and the old names of ID3 are still understood.
#[tokio::test(flavor = "multi_thread")]
async fn an_old_id3_before_a_flac_gives_its_date_and_its_people() {
    let music = Music::empty();
    let tags = [("TITLE", "Song"), ("TRACKNUMBER", "03/12")];
    let file = [id3_old("1999", "Quiet Hand"), flac(&tags)].concat();
    music.write("song.flac", &file);
    let server = Running::start(&music).await;
    let track = server.track("song.flac").await;
    assert_eq!(track["title"], "Song");
    assert_eq!(track["date"], "1999");
    let producer = [json!(["producer", 0, "Quiet Hand", null, null])];
    assert_eq!(server.credits("song.flac").await, producer);
    let raw = server.raw_tags("song.flac").await;
    let raw = raw.as_array().unwrap();
    assert!(raw.contains(&json!(["TRACKNUMBER", "03/12"])), "{raw:?}");
    server.stop().await;
}

#[tokio::test(flavor = "multi_thread")]
async fn a_compressed_id3_frame_is_read() {
    let music = Music::empty();
    let sound = made("sound.mp3", &["-id3v2_version", "0"]);
    music.write("song.mp3", &[id3_compressed("Compressed"), sound].concat());
    let server = Running::start(&music).await;
    assert_eq!(server.unreadable().await, BTreeMap::new());
    assert_eq!(server.titles().await, ["Compressed"]);
    server.stop().await;
}

#[tokio::test(flavor = "multi_thread")]
async fn flac_in_ogg_is_said_unsupported() {
    let music = Music::empty();
    ffmpeg(&music.path("song.oga"), &["-c:a", "flac"]);
    let server = Running::start(&music).await;
    let expected = BTreeMap::from([("song.oga".to_owned(), "unsupported".to_owned())]);
    assert_eq!(server.unreadable().await, expected);
    server.stop().await;
}

#[tokio::test(flavor = "multi_thread")]
async fn a_folder_with_one_dot_is_ignored_not_one_with_several() {
    let music = Music::empty();
    music.flac(".incoming/a.flac", &[("TITLE", "Not ready")]);
    music.flac("...And Then/a.flac", &[("TITLE", "Ready")]);
    let server = Running::start(&music).await;
    assert_eq!(server.titles().await, ["Ready"]);
    server.stop().await;
}

#[tokio::test(flavor = "multi_thread")]
async fn probable_duplicates_are_listed() {
    const RELEASE_TRACK: &str = "66666666-6666-4666-8666-666666666666";
    const RECORDING: &str = "77777777-7777-4777-8777-777777777777";
    let music = Music::empty();
    for (name, title) in [("a/1.flac", "Before"), ("b/1.flac", "After")] {
        let tags = [
            ("TITLE", title),
            ("MUSICBRAINZ_RELEASETRACKID", RELEASE_TRACK),
        ];
        music.flac(name, &tags);
    }
    for (name, title, number) in [
        ("c/1.flac", "Echo", "1"),
        ("c/2.flac", "ECHO", "1"),
        ("c/3.flac", "Echo", "3"),
    ] {
        let tags = [
            ("TITLE", title),
            ("ARTIST", "First Voice"),
            ("ALBUM", "Echoes"),
            ("TRACKNUMBER", number),
        ];
        music.flac(name, &tags);
    }
    // The same recording is on the album and on the best-of. Without an album, nothing says enough.
    for name in ["d/1.flac", "d/2.flac"] {
        let tags = [("TITLE", "Alone"), ("MUSICBRAINZ_TRACKID", RECORDING)];
        music.flac(name, &tags);
    }

    let server = Running::start(&music).await;
    let duplicates = server.problems().await["duplicates"].clone();
    assert_eq!(duplicates["total"], 2, "{duplicates}");
    let mut groups = Vec::new();
    for group in duplicates["groups"].as_array().unwrap() {
        let mut paths = Vec::new();
        for file in group.as_array().unwrap() {
            let path = file["path"].as_str().unwrap().to_owned();
            assert_eq!(file["track"], server.track(&path).await["id"]);
            paths.push(path);
        }
        paths.sort();
        groups.push(paths);
    }
    groups.sort();
    assert_eq!(groups, [["a/1.flac", "b/1.flac"], ["c/1.flac", "c/2.flac"]]);
    server.stop().await;
}

const ONE: &str = "00000000-0000-4000-8000-000000000001";
const TWO: &str = "00000000-0000-4000-8000-000000000002";
const THREE: &str = "00000000-0000-4000-8000-000000000003";

/// A title, and the MusicBrainz ids of a recording and of its place on a release.
fn identified<'a>(title: &'a str, recording: &'a str, place: &'a str) -> [(&'a str, &'a str); 3] {
    [
        ("TITLE", title),
        ("MUSICBRAINZ_TRACKID", recording),
        ("MUSICBRAINZ_RELEASETRACKID", place),
    ]
}

/// #226, "How to verify", 1.
#[tokio::test(flavor = "multi_thread")]
async fn a_renamed_file_keeps_its_id() {
    let music = songs(10);
    let server = Running::start(&music).await;
    let before = server.ids().await;
    music.rename(&song(3), "album/renamed.flac");
    server.scan().await;
    assert_eq!(server.ids().await, before);
    assert_eq!(server.track("album/renamed.flac").await["title"], "Song 3");
    assert_eq!(server.count(TRACKS).await, 10);
    assert_eq!(server.count(MISSING).await, 0);
    server.stop().await;
}

/// #226, "How to verify", 1: to another folder and with other tags, at once.
#[tokio::test(flavor = "multi_thread")]
async fn a_moved_file_keeps_its_id_even_retagged() {
    let music = songs(10);
    let server = Running::start(&music).await;
    let id = server.id(&song(3)).await;
    music.hide(&song(3));
    music.sounding("other/place.flac", 3, &[("TITLE", "Another title")]);
    server.scan().await;
    let track = server.track("other/place.flac").await;
    assert_eq!(track["id"], id);
    assert_eq!(track["title"], "Another title");
    assert_eq!(server.count(TRACKS).await, 10);
    assert_eq!(server.count(MISSING).await, 0);
    server.stop().await;
}

/// #226, "How to verify", 1: a better copy of the same place on the same release is not the same sound.
#[tokio::test(flavor = "multi_thread")]
async fn a_moved_file_is_known_by_its_release_track_before_its_sound() {
    let music = songs(10);
    music.sounding("a/one.flac", 100, &identified("One", ONE, ONE));
    music.sounding("a/two.flac", 200, &identified("Two", TWO, TWO));
    let server = Running::start(&music).await;
    let (one, two) = (server.id("a/one.flac").await, server.id("a/two.flac").await);
    music.hide("a/one.flac");
    music.hide("a/two.flac");
    // It has the sound of the other.
    music.sounding("b/one.flac", 200, &identified("One", ONE, ONE));
    music.sounding("b/two.flac", 300, &identified("Two", TWO, TWO));
    server.scan().await;
    assert_eq!(server.id("b/one.flac").await, one);
    assert_eq!(server.id("b/two.flac").await, two);
    assert_eq!(server.count(TRACKS).await, 12);
    server.stop().await;
}

/// #226, "How to verify", 1: one of the two is enough, the sound or an id.
#[tokio::test(flavor = "multi_thread")]
async fn a_retagged_file_keeps_its_id() {
    let music = songs(3);
    music.sounding("one.flac", 100, &identified("One", ONE, ONE));
    let server = Running::start(&music).await;
    let id = server.id("one.flac").await;
    for (sound, tags) in [
        (100, identified("Of another release", TWO, TWO)),
        (200, identified("Of another sound", THREE, TWO)),
    ] {
        music.sounding("one.flac", sound, &tags);
        server.scan().await;
        let track = server.track("one.flac").await;
        assert_eq!(track["id"], id);
        assert_eq!(track["title"], tags[0].1);
    }
    assert_eq!(server.count(TRACKS).await, 4);
    server.stop().await;
}

/// #226, "How to verify", 1: other ids and another sound under the same name, then the first file again.
#[tokio::test(flavor = "multi_thread")]
async fn a_replaced_file_is_another_track() {
    let music = songs(10);
    music.sounding("one.flac", 100, &identified("One", ONE, ONE));
    let server = Running::start(&music).await;
    let id = server.id("one.flac").await;

    music.sounding("one.flac", 200, &identified("Two", TWO, TWO));
    server.scan().await;
    let track = server.track("one.flac").await;
    assert_eq!(track["title"], "Two");
    assert_ne!(track["id"], id);
    let missing = server.problems().await["missing"].clone();
    assert_eq!(missing["total"], 1);
    assert_eq!(missing["files"][0]["track"], id);
    // Neither moves with the scans.
    let before = server.library().await;
    server.scan().await;
    assert!(server.library().await == before, "the library changed");

    music.sounding("one.flac", 100, &identified("One", ONE, ONE));
    server.scan().await;
    assert_eq!(server.id("one.flac").await, id);
    let missing = server.problems().await["missing"].clone();
    assert_eq!(missing["total"], 1);
    assert_eq!(missing["files"][0]["track"], track["id"]);
    assert_eq!(server.count(TRACKS).await, 12);
    server.stop().await;
}

/// #226: another sound under the same name, and ids missing before, after, or both.
#[tokio::test(flavor = "multi_thread")]
async fn a_replaced_file_without_ids_to_compare_is_the_same_track() {
    let music = Music::empty();
    let bare = [("TITLE", "Bare")];
    let tagged = identified("Tagged", ONE, ONE);
    type Tags<'a> = &'a [(&'a str, &'a str)];
    let cases: [(&str, Tags, Tags); 3] = [
        ("none.flac", &bare, &bare),
        ("before.flac", &tagged, &bare),
        ("after.flac", &bare, &tagged),
    ];
    for (number, (path, before, _)) in (0..).zip(cases) {
        music.sounding(path, number, before);
    }
    let server = Running::start(&music).await;
    let mut ids = Vec::new();
    for (number, (path, _, after)) in (100..).zip(cases) {
        ids.push((path, server.id(path).await));
        music.sounding(path, number, after);
    }
    let before = server.sounds().await;
    server.scan().await;
    let after = server.sounds().await;
    for (path, id) in ids {
        assert_eq!(server.id(path).await, id, "{path}");
        assert_ne!(after[path], before[path], "{path}");
    }
    assert_eq!(server.count(TRACKS).await, 3);
    assert_eq!(server.count(MISSING).await, 0);
    server.stop().await;
}

/// #226: without ids either, the sound says that another known file has this name now.
#[tokio::test(flavor = "multi_thread")]
async fn a_file_moved_over_another_keeps_its_id_and_the_other_is_missing() {
    let music = songs(10);
    let server = Running::start(&music).await;
    let (moved, covered) = (server.id(&song(3)).await, server.id(&song(4)).await);
    music.rename(&song(3), &song(4));
    server.scan().await;
    assert_eq!(server.id(&song(4)).await, moved);
    let missing = server.problems().await["missing"].clone();
    assert_eq!(missing["total"], 1);
    assert_eq!(missing["files"][0]["track"], covered);
    assert_eq!(server.count(TRACKS).await, 10);
    server.stop().await;
}

/// #226, "How to verify", 1.
#[tokio::test(flavor = "multi_thread")]
async fn a_copied_file_is_a_second_track() {
    let music = songs(10);
    let server = Running::start(&music).await;
    let id = server.id(&song(1)).await;
    music.write("copy.flac", &fs::read(music.path(song(1))).unwrap());
    server.scan().await;
    assert_eq!(server.id(&song(1)).await, id);
    let copy = server.id("copy.flac").await;
    assert_ne!(copy, id);

    // The copy is there: the first one is only gone.
    music.hide(&song(1));
    server.scan().await;
    assert_eq!(server.id("copy.flac").await, copy);
    assert_eq!(server.count(MISSING).await, 1);
    assert_eq!(server.count(TRACKS).await, 11);
    server.stop().await;
}

/// #226, "How to verify", 1: a scan has seen that it was gone.
#[tokio::test(flavor = "multi_thread")]
async fn a_file_removed_then_back_elsewhere_keeps_its_id() {
    let music = songs(10);
    let server = Running::start(&music).await;
    let before = server.ids().await;
    music.hide(&song(3));
    server.scan().await;
    assert_eq!(server.count(MISSING).await, 1);
    music.give_back(&song(3));
    music.rename(&song(3), "back/again.flac");
    server.scan().await;
    assert_eq!(server.ids().await, before);
    assert_eq!(server.count(MISSING).await, 0);
    assert_eq!(server.count(TRACKS).await, 10);
    server.stop().await;
}

/// Files numbered again: each name is known, and holds another song.
#[tokio::test(flavor = "multi_thread")]
async fn files_that_exchange_their_names_keep_their_ids() {
    let music = songs(5);
    music.sounding("one.flac", 100, &identified("One", ONE, ONE));
    music.sounding("two.flac", 200, &identified("Two", TWO, TWO));
    let server = Running::start(&music).await;
    let before = server.ids().await;
    for (one, other) in [
        ("one.flac", "two.flac"),
        (song(0).as_str(), song(1).as_str()),
    ] {
        music.rename(one, "aside");
        music.rename(other, one);
        music.rename("aside", other);
    }
    server.scan().await;
    assert_eq!(server.track("one.flac").await["title"], "Two");
    assert_eq!(server.track(&song(0)).await["title"], "Song 1");
    assert_eq!(server.ids().await, before);
    assert_eq!(server.count(TRACKS).await, 7);
    server.stop().await;
}

/// #226, "How to verify", 2: also when both move at once.
#[tokio::test(flavor = "multi_thread")]
async fn a_recording_on_an_album_and_on_a_compilation_stays_two_tracks() {
    let music = songs(10);
    music.sounding("album/one.flac", 100, &identified("On the album", ONE, ONE));
    music.sounding(
        "best/one.flac",
        100,
        &identified("On the best-of", ONE, TWO),
    );
    let server = Running::start(&music).await;
    let before = server.ids().await;
    assert_eq!(before.len(), 12);
    music.rename("album/one.flac", "moved/one.flac");
    music.rename("best/one.flac", "moved/two.flac");
    server.scan().await;
    assert_eq!(server.ids().await, before);
    assert_eq!(
        server.track("moved/two.flac").await["title"],
        "On the best-of"
    );
    assert_eq!(server.count(TRACKS).await, 12);
    server.stop().await;
}

/// #226, "How to verify", 3.
#[tokio::test(flavor = "multi_thread")]
async fn a_renamed_folder_keeps_every_id() {
    let music = songs(10);
    for number in 0..60 {
        let title = format!("Other {number}");
        let tags = [("TITLE", title.as_str())];
        music.sounding(format!("other/{number}.flac"), 100 + number, &tags);
    }
    let server = Running::start(&music).await;
    let before = server.ids().await;
    music.rename("album", "renamed");
    server.scan().await;
    assert_eq!(server.ids().await, before);
    assert_eq!(server.count(MISSING).await, 0);
    assert_eq!(server.count(TRACKS).await, 70);
    server.stop().await;
}

/// #226, "How to verify", 6.
#[tokio::test(flavor = "multi_thread")]
async fn a_renamed_folder_of_most_files_opens_no_alert() {
    let music = songs(50);
    let server = Running::start(&music).await;
    let before = server.ids().await;
    assert_eq!(before.len(), 50);
    music.rename("album", "renamed");
    server.scan().await;
    assert_eq!(server.ids().await, before);
    assert_eq!(server.count(ALERTS).await, 0);
    assert_eq!(server.count(MISSING).await, 0);
    assert_eq!(server.count(TRACKS).await, 50);
    server.stop().await;
}

/// #226, "How to verify", 6: 40 files moved, and 21 of the 100 really gone.
#[tokio::test(flavor = "multi_thread")]
async fn more_than_a_fifth_really_gone_opens_the_alert_whatever_moved() {
    let music = songs(100);
    let server = Running::start(&music).await;
    let (before, ids) = (server.library().await, server.ids().await);
    for number in 0..21 {
        music.hide(&song(number));
    }
    for number in 21..61 {
        music.rename(&song(number), &format!("moved/{number}.flac"));
    }
    for _ in 0..2 {
        server.scan().await;
        assert!(server.library().await == before, "the library changed");
    }
    let folder = server.problems().await["folder"].clone();
    assert_eq!(folder["state"], "incomplete");
    assert_eq!(folder["gone"], 21);
    assert_eq!(folder["known"], 100);
    assert_eq!(server.count(ALERTS).await, 1);

    is(&server.confirm(21).await, 204);
    server.finished().await;
    assert_eq!(server.count(MISSING).await, 21);
    assert_eq!(server.count(TRACKS).await, 100);
    for number in 0..21 {
        music.give_back(&song(number));
    }
    server.scan().await;
    assert_eq!(server.ids().await, ids);
    server.stop().await;
}

/// #226, "How to verify", 4.
#[tokio::test(flavor = "multi_thread")]
async fn of_two_candidates_none_is_chosen_and_it_is_said() {
    let music = songs(20);
    music.sounding("one.flac", 100, &[("TITLE", "Same")]);
    music.sounding("two.flac", 100, &[("TITLE", "Same")]);
    let server = Running::start(&music).await;
    let (one, two) = (server.id("one.flac").await, server.id("two.flac").await);
    assert_eq!(server.problems().await["undecided"]["total"], 0);

    music.hide("one.flac");
    music.hide("two.flac");
    music.sounding("new.flac", 100, &[("TITLE", "Same")]);
    server.scan().await;
    let new = server.id("new.flac").await;
    assert!(new != one && new != two, "one was chosen");
    let expected = json!({ "total": 1, "files": [{
        "path": "new.flac",
        "track": new,
        "candidates": [{ "path": "one.flac", "track": one }, { "path": "two.flac", "track": two }],
    }] });
    assert_eq!(server.problems().await["undecided"], expected);
    assert_eq!(server.problems().await["missing"]["total"], 2);

    // It stays so, and is over once they are back.
    server.scan().await;
    assert_eq!(server.problems().await["undecided"], expected);
    music.give_back("one.flac");
    music.give_back("two.flac");
    server.scan().await;
    assert_eq!(server.problems().await["undecided"]["total"], 0);
    assert_eq!(server.id("one.flac").await, one);
    assert_eq!(server.id("new.flac").await, new);
    server.stop().await;
}

/// #226, "How to verify", 4: nor when two files could be the one that is gone.
#[tokio::test(flavor = "multi_thread")]
async fn a_file_gone_is_not_given_to_one_of_two() {
    let music = songs(20);
    let server = Running::start(&music).await;
    let id = server.id(&song(3)).await;
    let content = fs::read(music.path(song(3))).unwrap();
    music.hide(&song(3));
    music.write("one.flac", &content);
    music.write("two.flac", &content);
    server.scan().await;
    for path in ["one.flac", "two.flac"] {
        assert_ne!(server.id(path).await, id);
    }
    assert_eq!(server.problems().await["undecided"]["total"], 2);
    assert_eq!(server.count(TRACKS).await, 22);
    server.stop().await;
}

/// #226: without a hash nor an id, nothing says that it is the same.
#[tokio::test(flavor = "multi_thread")]
async fn a_file_moved_before_its_hash_is_a_new_track() {
    let music = songs(10);
    let server = Running::start(&music).await;
    server.forget_the_sounds().await;
    let id = server.id(&song(3)).await;
    music.rename(&song(3), "moved.flac");
    server.scan().await;
    assert_ne!(server.id("moved.flac").await, id);
    let missing = server.problems().await["missing"].clone();
    assert_eq!(missing["total"], 1);
    assert_eq!(missing["files"][0]["track"], id);
    server.stop().await;
}

/// #226, "How to verify", 5: in each format.
#[tokio::test(flavor = "multi_thread")]
async fn a_retag_does_not_change_the_hash_and_another_sound_does() {
    const FORMATS: [&str; 9] = [
        "flac", "mp3", "m4a", "aac", "ogg", "opus", "wav", "aiff", "wv",
    ];
    let music = Music::empty();
    for format in FORMATS {
        let codec: &[&str] = match format {
            "ogg" => &["-c:a", "libvorbis"],
            "opus" => &["-c:a", "libopus"],
            _ => &[],
        };
        let path = |name: &str| music.path(format!("{name}.{format}"));
        ffmpeg(&path("one"), &[codec, &["-metadata", "title=One"]].concat());
        retag(
            &path("one"),
            &path("same"),
            &"A much longer title ".repeat(20),
        );
        ffmpeg(&path("other"), &[codec, &["-af", "tremolo"]].concat());
    }
    let server = Running::start(&music).await;
    assert_eq!(server.unreadable().await, BTreeMap::new());
    let sounds = server.sounds().await;
    assert_eq!(sounds.len(), 3 * FORMATS.len());
    for format in FORMATS {
        let sound = |name: &str| &sounds[&format!("{name}.{format}")];
        assert!(sound("one").is_string(), "{format} is not hashed");
        assert_eq!(sound("one"), sound("same"), "{format}");
        assert_ne!(sound("one"), sound("other"), "{format}");
    }
    server.stop().await;
}

/// Their tags are read at once, and their sound cannot be: they are listed, once, and the others are hashed.
async fn only_the_sound_of_this_file_is_left_out(make: fn(&Path), name: &str, reason: &str) {
    const PATIENCE: Duration = Duration::from_secs(240);
    let music = songs(2);
    make(&music.path(name));
    music.sounding("z.flac", 100, &[("TITLE", "Last")]);
    let server = Running::start_on(&Database::empty().await, Some(&music.folder())).await;
    server.wait(SCANNED).await;
    assert_eq!(server.count(TRACKS).await, 4);
    wait(&server.pool, FINISHED, PATIENCE).await;
    let listed = BTreeMap::from([(name.to_owned(), reason.to_owned())]);
    assert_eq!(server.unreadable().await, listed);
    let sounds = server.sounds().await;
    assert_eq!(sounds[name], Value::Null);
    for good in [song(0), song(1), "z.flac".to_owned()] {
        assert!(sounds[&good].is_string(), "{good} is not hashed");
    }
    // Not tried again: this would last as long.
    let before = server.library().await;
    let started = Instant::now();
    server.scan().await;
    assert!(started.elapsed() < Duration::from_secs(20));
    assert!(server.library().await == before, "the library changed");
    server.stop().await;
}

/// #226, "How to verify", 7.
#[tokio::test(flavor = "multi_thread")]
async fn a_sound_without_end_does_not_hold_the_hashes() {
    only_the_sound_of_this_file_is_left_out(endless, "m.wav", "too_large").await;
}

/// #226, "How to verify", 7.
#[tokio::test(flavor = "multi_thread")]
async fn a_sound_that_takes_the_memory_does_not_hold_the_hashes() {
    only_the_sound_of_this_file_is_left_out(greedy, "m.m4a", "damaged").await;
}

/// It is not the fault of the files: none is listed, and they are hashed once it runs.
#[tokio::test(flavor = "multi_thread")]
async fn an_ffmpeg_that_does_not_run_blames_no_file() {
    const FAILED: &str = "select exists (
             select from job_notes where reason like 'The program ffmpeg does not start%')";
    let music = songs(2);
    let reader = music.outside("reader");
    let beside = |more: &str| music.outside(format!("reader.{more}"));
    let script = concat!(env!("CARGO_MANIFEST_DIR"), "/tests/reader.sh");
    std::os::unix::fs::symlink(script, &reader).unwrap();
    std::os::unix::fs::symlink(PROGRAM, beside("real")).unwrap();
    fs::write(beside("broken"), "").unwrap();
    let database = Database::empty().await;
    let server = Running::start_with(&database, Some(&music.folder()), &reader).await;
    server.wait(FAILED).await;
    assert_eq!(server.count(TRACKS).await, 2);
    assert_eq!(server.unreadable().await, BTreeMap::new());

    fs::remove_file(beside("broken")).unwrap();
    // Instead of a minute later.
    sqlx::query("update apalis.jobs set run_at = now() where status = 'Failed'")
        .execute(&server.pool)
        .await
        .unwrap();
    server.finished().await;
    assert!(server.sounds().await.values().all(Value::is_string));
    assert_eq!(server.unreadable().await, BTreeMap::new());
    server.stop().await;
}

/// The reader of `reader.sh`, which does what a file beside it says.
fn stand_in(music: &Music) -> PathBuf {
    let reader = music.outside("reader");
    let script = concat!(env!("CARGO_MANIFEST_DIR"), "/tests/reader.sh");
    std::os::unix::fs::symlink(script, &reader).unwrap();
    std::os::unix::fs::symlink(PROGRAM, music.outside("reader.real")).unwrap();
    reader
}

/// A program can change its gains without touching its sound. `ffmpeg` gives them beside the packets.
#[tokio::test(flavor = "multi_thread")]
async fn the_gains_and_the_cover_of_a_sound_do_not_change_its_hash() {
    let music = Music::empty();
    let gain = |value: &'static str| ("REPLAYGAIN_TRACK_GAIN", value);
    music.sounding("one.flac", 1, &[("TITLE", "One"), gain("-6.50 dB")]);
    music.sounding("two.flac", 2, &[("TITLE", "Two"), gain("-6.50 dB")]);
    music.sounding("again.flac", 1, &[("TITLE", "One"), gain("-3.25 dB")]);
    // One image by its duration: a limit of images would cut the sound too.
    let cover: Vec<&str> = "-f lavfi -i color=red:size=64x64:rate=25:duration=0.04 -map 0 -map 1 \
         -c:v mjpeg -disposition:v attached_pic"
        .split(' ')
        .collect();
    for format in ["flac", "mp3", "m4a"] {
        ffmpeg(&music.path(format!("bare.{format}")), &[]);
        ffmpeg(&music.path(format!("cover.{format}")), &cover);
    }
    let server = Running::start(&music).await;
    assert_eq!(server.unreadable().await, BTreeMap::new());
    let sounds = server.sounds().await;
    assert!(sounds.values().all(Value::is_string), "{sounds:?}");
    assert_ne!(sounds["one.flac"], sounds["two.flac"]);
    assert_eq!(sounds["one.flac"], sounds["again.flac"]);
    for format in ["flac", "mp3", "m4a"] {
        let sound = |name: &str| &sounds[&format!("{name}.{format}")];
        assert_eq!(sound("bare"), sound("cover"), "{format}");
    }
    server.stop().await;
}

/// The server stopped before it read the tags of a new file that it could not decide on.
#[tokio::test(flavor = "multi_thread")]
async fn a_file_judged_twice_does_not_stop_the_scans() {
    let music = songs(20);
    for (name, sound) in [("one.flac", 100), ("two.flac", 100), ("three.flac", 200)] {
        music.sounding(name, sound, &[("TITLE", name)]);
    }
    let server = Running::start(&music).await;
    let three = server.id("three.flac").await;
    for name in ["one.flac", "two.flac", "three.flac"] {
        music.hide(name);
    }
    music.sounding("new.flac", 100, &[("TITLE", "New")]);
    server.scan().await;
    assert_eq!(server.problems().await["undecided"]["total"], 1);

    const UNREAD: &str = "with file as (
             update files set method = 0 where path = 'new.flac' returning id
         ) delete from tracks where file in (select id from file)";
    for (sound, undecided) in [(100, 1), (200, 0)] {
        sqlx::query(UNREAD).execute(&server.pool).await.unwrap();
        music.sounding("new.flac", sound, &[("TITLE", "Retagged")]);
        server.scan().await;
        assert_eq!(server.track("new.flac").await["title"], "Retagged");
        assert_eq!(server.problems().await["undecided"]["total"], undecided);
    }
    assert_eq!(server.id("new.flac").await, three);
    server.stop().await;
}

/// Files are taken away, and the others get their names: few paths are gone, and more tracks.
#[tokio::test(flavor = "multi_thread")]
async fn a_track_whose_name_is_taken_counts_among_the_files_gone() {
    let music = songs(100);
    let server = Running::start(&music).await;
    let before = server.ids().await;
    for number in 0..30 {
        music.hide(&song(number));
    }
    for number in 30..100 {
        music.rename(&song(number), &song(number - 30));
    }
    server.scan().await;
    let folder = server.problems().await["folder"].clone();
    assert_eq!(folder["state"], "incomplete");
    assert_eq!(
        (&folder["gone"], &folder["known"]),
        (&json!(30), &json!(100))
    );
    assert_eq!(server.ids().await, before);

    let finished = server.finished();
    is(&server.confirm(30).await, 204);
    finished.await;
    assert_eq!(server.problems().await["missing"]["total"], 30);
    let after = server.ids().await;
    assert_eq!(after.len(), 70);
    assert!(after.iter().all(|track| before.contains(track)));
    server.stop().await;
}

/// Nothing is decided without the sound that would tell, and the others do not wait for it.
#[tokio::test(flavor = "multi_thread")]
async fn a_file_whose_sound_is_refused_for_a_moment_is_recognised_later() {
    let music = songs(20);
    music.sounding("one.flac", 100, &identified("One", ONE, ONE));
    let reader = stand_in(&music);
    let database = Database::empty().await;
    let server = Running::start_with(&database, Some(&music.folder()), &reader).await;
    server.finished().await;
    let before = server.ids().await;
    let one = server.id("one.flac").await;

    fs::write(music.outside("reader.refusing"), "/one\n").unwrap();
    music.rename(&song(3), "one-moved.flac");
    music.rename(&song(4), "other.flac");
    music.sounding("one.flac", 100, &identified("One", TWO, TWO));
    server.scan().await;
    let waiting = ["one-moved.flac", "one.flac"].map(|it| (it.to_owned(), "refused".to_owned()));
    assert_eq!(server.unreadable().await, BTreeMap::from(waiting));
    assert_eq!(server.track("other.flac").await["title"], "Song 4");
    assert_eq!(server.count(TRACKS).await, 21);
    assert_eq!(server.id("one.flac").await, one);

    fs::remove_file(music.outside("reader.refusing")).unwrap();
    server.scan().await;
    assert_eq!(server.ids().await, before);
    assert_eq!(server.count(MISSING).await, 0);
    assert_eq!(server.unreadable().await, BTreeMap::new());
    server.stop().await;
}

/// A scan tries ten of them at most, after those that were never refused.
#[tokio::test(flavor = "multi_thread")]
async fn sounds_refused_for_ever_do_not_hold_the_others() {
    let music = songs(80);
    let reader = stand_in(&music);
    let database = Database::empty().await;
    let server = Running::start_with(&database, Some(&music.folder()), &reader).await;
    server.finished().await;
    fs::write(music.outside("reader.refusing"), "refused\n").unwrap();
    let tried = || fs::read_to_string(music.outside("reader.tried")).unwrap();
    for number in 0..12 {
        music.rename(&song(number), &format!("refused/{number}.flac"));
    }
    server.scan().await;
    assert_eq!(server.count(TRACKS).await, 80);
    assert_eq!(server.unreadable().await.len(), 12);
    assert_eq!(tried().lines().count(), 10);

    let id = server.id(&song(20)).await;
    music.rename(&song(20), "good.flac");
    server.scan().await;
    assert_eq!(server.id("good.flac").await, id);
    assert_eq!(server.unreadable().await.len(), 12);
    assert_eq!(tried().lines().count(), 20);
    server.stop().await;
}

/// The file is still there, whatever is known of it today.
#[tokio::test(flavor = "multi_thread")]
async fn a_copy_does_not_take_the_id_of_a_file_that_cannot_be_read() {
    if nothing_is_refused() {
        return;
    }
    let music = songs(10);
    let server = Running::start(&music).await;
    let id = server.id(&song(3)).await;
    music.sounding("copy.flac", 3, &[("TITLE", "Copy")]);
    music.sounding(song(3), 3, &[("TITLE", "Retagged")]);
    rights(&music.path(song(3)), 0o000);
    server.scan().await;
    // It could be the file itself, moved: it waits to know.
    assert_eq!(server.id(&song(3)).await, id);
    assert_eq!(server.count(TRACKS).await, 10);

    rights(&music.path(song(3)), 0o644);
    server.scan().await;
    assert_ne!(server.id("copy.flac").await, id);
    let track = server.track(&song(3)).await;
    assert_eq!((&track["id"], &track["title"]), (&id, &json!("Retagged")));
    assert_eq!(server.count(MISSING).await, 0);
    server.stop().await;
}

/// Files move, and others that cannot be read yet take their names: by its sound in one, its tags in the other.
#[tokio::test(flavor = "multi_thread")]
async fn a_moved_file_waits_for_the_one_that_took_its_name() {
    if nothing_is_refused() {
        return;
    }
    let music = songs(20);
    music.sounding("one.flac", 100, &identified("One", ONE, ONE));
    music.sounding("two.flac", 200, &[("TITLE", "Two")]);
    let reader = stand_in(&music);
    let database = Database::empty().await;
    let server = Running::start_with(&database, Some(&music.folder()), &reader).await;
    server.finished().await;
    let (one, two) = (server.id("one.flac").await, server.id("two.flac").await);

    music.rename("one.flac", "one-moved.flac");
    music.rename("two.flac", "two-moved.flac");
    music.sounding("one.flac", 300, &identified("Three", THREE, THREE));
    music.sounding("two.flac", 400, &[("TITLE", "Four")]);
    fs::write(music.outside("reader.refusing"), "/one.flac\n").unwrap();
    rights(&music.path("two.flac"), 0o000);
    server.scan().await;
    assert_eq!(server.count(TRACKS).await, 22);
    let names = ["one.flac", "one-moved.flac", "two.flac", "two-moved.flac"];
    let waiting = names.map(|name| (name.to_owned(), "refused".to_owned()));
    assert_eq!(server.unreadable().await, BTreeMap::from(waiting));
    assert_eq!(server.count(MISSING).await, 0);

    fs::remove_file(music.outside("reader.refusing")).unwrap();
    rights(&music.path("two.flac"), 0o644);
    server.scan().await;
    assert_eq!(server.id("one-moved.flac").await, one);
    assert_eq!(server.id("two-moved.flac").await, two);
    assert_eq!(server.track("one.flac").await["title"], "Three");
    assert_eq!(server.track("two.flac").await["title"], "Four");
    assert_eq!(server.count(TRACKS).await, 24);
    assert_eq!(server.count(MISSING).await, 0);
    assert_eq!(server.unreadable().await, BTreeMap::new());
    server.stop().await;
}

/// That could last for ever.
#[tokio::test(flavor = "multi_thread")]
async fn a_moved_file_does_not_wait_for_a_damaged_one() {
    let music = songs(20);
    let server = Running::start(&music).await;
    let id = server.id(&song(3)).await;
    music.rename(&song(3), "moved.flac");
    music.write(song(3), &flac(&[("TITLE", "Cut")])[..COMMENTS + 2]);
    server.scan().await;
    assert_ne!(server.id("moved.flac").await, id);
    let damaged = BTreeMap::from([(song(3), "damaged".to_owned())]);
    assert_eq!(server.unreadable().await, damaged);
    server.stop().await;
}

/// Ten known files changed, and their sounds are refused at each scan: they come after the others.
#[tokio::test(flavor = "multi_thread")]
async fn known_files_refused_for_ever_do_not_hold_a_moved_one() {
    let music = songs(80);
    let mbid = |number: u32| format!("00000000-0000-4000-8000-{number:012}");
    let refused = |number: u32| format!("refused/{number}.flac");
    let write = |number: u32, mbid: String| {
        let tags = identified("Refused", &mbid, &mbid);
        music.sounding(refused(number), 100 + number, &tags);
    };
    for number in 0..10 {
        write(number, mbid(100 + number));
    }
    let reader = stand_in(&music);
    let database = Database::empty().await;
    let server = Running::start_with(&database, Some(&music.folder()), &reader).await;
    server.finished().await;
    fs::write(music.outside("reader.refusing"), "refused\n").unwrap();
    for number in 0..10 {
        write(number, mbid(200 + number));
    }
    server.scan().await;
    assert_eq!(server.unreadable().await.len(), 10);

    let id = server.id(&song(20)).await;
    music.rename(&song(20), "good.flac");
    server.scan().await;
    let waiting = server.unreadable().await;
    assert!(!waiting.contains_key("good.flac"), "{waiting:?}");
    assert_eq!(server.id("good.flac").await, id);
    assert_eq!(server.count(TRACKS).await, 90);
    server.stop().await;
}

/// `ffmpeg` gives the hash of what it has read, unless it is told not to. For some formats, it then says that the
/// file is damaged.
#[tokio::test(flavor = "multi_thread")]
async fn a_disk_that_fails_in_the_middle_of_a_sound_gives_no_hash() {
    const NAMES: [&str; 3] = ["one.flac", "one.m4a", "one.wav"];
    let music = Music::empty();
    for name in NAMES {
        ffmpeg(&music.path(name), &[]);
    }
    let reader = stand_in(&music);
    failing_reads(&music.outside("reader.failing.so"));
    fs::write(music.outside("reader.failing"), "").unwrap();
    let database = Database::empty().await;
    let server = Running::start_with(&database, Some(&music.folder()), &reader).await;
    server.finished().await;
    assert!(server.sounds().await.values().all(Value::is_null));
    let refused = NAMES.map(|name| (name.to_owned(), "refused".to_owned()));
    assert_eq!(server.unreadable().await, BTreeMap::from(refused));

    fs::remove_file(music.outside("reader.failing")).unwrap();
    server.scan().await;
    assert!(server.sounds().await.values().all(Value::is_string));
    assert_eq!(server.unreadable().await, BTreeMap::new());
    server.stop().await;
}

/// It changed while it could not be read, then moved: the hash known is the one of what it was before.
#[tokio::test(flavor = "multi_thread")]
async fn a_hash_does_not_stay_on_a_file_that_changed_unread() {
    if nothing_is_refused() {
        return;
    }
    let music = songs(10);
    music.sounding("one.flac", 100, &identified("One", ONE, ONE));
    music.sounding("twin.flac", 200, &[("TITLE", "Twin")]);
    let server = Running::start(&music).await;
    let id = server.id("one.flac").await;
    music.sounding("one.flac", 200, &identified("One", ONE, ONE));
    rights(&music.path("one.flac"), 0o000);
    server.scan().await;

    rights(&music.path("one.flac"), 0o644);
    music.rename("one.flac", "moved.flac");
    server.scan().await;
    assert_eq!(server.id("moved.flac").await, id);
    let sounds = server.sounds().await;
    assert_eq!(sounds["moved.flac"], sounds["twin.flac"]);
    server.stop().await;
}

/// Not a test: the server as a process that a test can kill.
#[test]
#[ignore = "started by other tests"]
fn process_with_the_scan() {
    let config = config(|name| std::env::var_os(name), Path::new(PROGRAM));
    let _telemetry = telemetry::Telemetry::start(&config.telemetry);
    Runtime::new().unwrap().block_on(async {
        let server = Server::start(config, parts::all(), Arc::new(Invented))
            .await
            .unwrap_or_else(|error| panic!("{error}"));
        server.serve(std::future::pending()).await;
    });
}

#[tokio::test(flavor = "multi_thread")]
async fn a_scan_killed_in_the_middle_finishes_after_the_restart() {
    const FILES: usize = 3000;
    let music = songs(FILES);
    let folder = music.folder();
    let database = Database::empty().await;
    let pool = PgPool::connect_with(database.options()).await.unwrap();
    let start = || {
        let mut program = Command::new(std::env::current_exe().unwrap());
        program.args(["--ignored", "--exact", "process_with_the_scan"]);
        program.arg("--nocapture");
        let variables = [("MELODIE_MUSIC", folder.to_str().unwrap())];
        Program::start_as(program, &database, &variables)
    };

    let mut first = start();
    problems(first.address()).await;
    wait(&pool, "select count(*) > 0 from tracks", PATIENCE).await;
    drop(first);
    let kept = count(&pool, TRACKS).await;
    assert!(kept < FILES as i64, "it was finished before the kill");

    let mut second = start();
    let address = second.address();
    wait(&pool, SCANNED, Duration::from_secs(180)).await;
    assert_eq!(count(&pool, TRACKS).await, FILES as i64);
    let files = "select count(distinct file) from tracks";
    assert_eq!(count(&pool, files).await, FILES as i64);
    assert_eq!(count(&pool, MISSING).await, 0);
    assert_eq!(problems(address).await["unreadable"]["total"], 0);
}

/// Killed while it recognises the files, then again while it reads them.
#[tokio::test(flavor = "multi_thread")]
async fn a_scan_killed_while_files_move_loses_no_id() {
    const FILES: usize = 300;
    let music = songs(FILES);
    let database = Database::empty().await;
    let server = Running::start_on(&database, Some(&music.folder())).await;
    wait(&server.pool, FINISHED, Duration::from_secs(180)).await;
    let before = server.ids().await;
    assert_eq!(before.len(), FILES);
    server.stop().await;

    music.rename("album", "renamed");
    let folder = music.folder();
    let pool = PgPool::connect_with(database.options()).await.unwrap();
    let start = || {
        let mut program = Command::new(std::env::current_exe().unwrap());
        program.args(["--ignored", "--exact", "process_with_the_scan"]);
        program.arg("--nocapture");
        let variables = [("MELODIE_MUSIC", folder.to_str().unwrap())];
        Program::start_as(program, &database, &variables)
    };
    let mut first = start();
    first.address();
    wait(&pool, "select count(*) > 0 from arrivals", PATIENCE).await;
    drop(first);
    let moved = "select count(*) from files where convert_from(path, 'UTF8') like 'renamed/%'";
    assert_eq!(
        count(&pool, moved).await,
        0,
        "it was finished before the kill"
    );

    let mut second = start();
    second.address();
    let moving = "select count(*) > 0 from files where convert_from(path, 'UTF8') like 'renamed/%'";
    wait(&pool, moving, Duration::from_secs(120)).await;
    drop(second);
    assert_eq!(
        count(&pool, moved).await,
        FILES as i64,
        "some moved without the others"
    );

    let mut third = start();
    let address = third.address();
    wait(&pool, SCANNED, Duration::from_secs(180)).await;
    let ids =
        "select concat_ws(' ', title, tracks.id) from tracks join files on files.id = tracks.file
         where missing_since is null order by title, tracks.id";
    let after: Vec<String> = sqlx::query_scalar(ids).fetch_all(&pool).await.unwrap();
    assert_eq!(after, before);
    assert_eq!(count(&pool, TRACKS).await, FILES as i64);
    assert_eq!(count(&pool, MISSING).await, 0);
    assert_eq!(count(&pool, ALERTS).await, 0);
    assert_eq!(problems(address).await["undecided"]["total"], 0);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_listener_cannot_scan_confirm_nor_see_the_problems() {
    let music = songs(1);
    let server = Running::start(&music).await;
    let before = server.count(SCANS).await;
    for line in [SCAN, CONFIRM, PROBLEMS] {
        let answer = request(server.address, Some("listener"), line, None).await;
        is(&answer, 403);
        assert!(answer.contains("not_allowed"), "{line}: {answer}");
        is(&request(server.address, None, line, None).await, 401);
    }
    assert_eq!(server.count(SCANS).await, before, "a scan was asked for");
    server.stop().await;
}

#[tokio::test(flavor = "multi_thread")]
async fn without_a_music_folder_the_server_runs_and_scans_nothing() {
    let server = Running::start_on(&Database::empty().await, None).await;
    is(
        &request(server.address, Some("admin"), SCAN, None).await,
        404,
    );
    is(&server.confirm(1).await, 404);
    is(
        &request(server.address, None, "GET /readyz", None).await,
        200,
    );
    // The one of the start ends at once.
    server.finished().await;
    assert_eq!(server.count(SCANS).await, 1);
    assert_eq!(server.count(ALERTS).await, 0);
    server.stop().await;
}
