//! The release scripts, run for real on stand-in programs: the archive `tools/package.sh` makes, the
//! `install.sh` inside it, the version of a beta and the check of a commit message. Nothing here
//! touches the real `~/.local`, the real configuration or a running player: every install goes
//! into a temporary prefix, with the stand-ins standing for the older player too.

use std::fs;
use std::os::unix::fs::PermissionsExt;
use std::path::{Path, PathBuf};
use std::process::{Command, Output};

fn root() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("../..")
}

/// The shell script `text` at `path`, ready to run. Another process writes it: were it open for
/// writing here, a process that another test starts meanwhile would hold a copy of the open file
/// until it runs its own program, and Linux would refuse to run the script until then ("Text file
/// busy").
fn write_script(path: &Path, text: &str) {
    run(Command::new("sh")
        .args(["-c", r#"printf %s "$2" > "$1" && chmod 755 "$1""#, "sh"])
        .arg(path)
        .arg(text));
}

/// A program that says its version, and logs `<name> quit` into $LOG when it is asked to quit.
fn stand_in(path: &Path, name: &str) {
    let script = format!(
        "#!/bin/sh\n\
         case \"$1\" in\n\
           --version) echo \"{name} 1.2.3\" ;;\n\
           quit) echo \"{name} quit\" >> \"$LOG\"; exit \"${{QUIT_STATUS:-0}}\" ;;\n\
         esac\n"
    );
    write_script(path, &script);
}

/// The two programs of a build, as `cargo build --release` leaves them in a folder.
fn built(dir: &Path, marker: &str) {
    fs::create_dir_all(dir).unwrap();
    stand_in(&dir.join("melodie"), marker);
    stand_in(&dir.join("melodie-desktop"), marker);
}

fn run(command: &mut Command) -> Output {
    let output = command.output().unwrap();
    assert!(
        output.status.success(),
        "{}{}",
        String::from_utf8_lossy(&output.stdout),
        String::from_utf8_lossy(&output.stderr)
    );
    output
}

/// Packs the stand-ins as `version` and unpacks the archive: the folder an install starts from.
fn unpacked(work: &Path, version: &str, marker: &str) -> PathBuf {
    let binaries = work.join("target");
    built(&binaries, marker);
    let out = work.join("dist");
    let packed = run(Command::new(root().join("tools/package.sh"))
        .arg(version)
        .arg(&binaries)
        .arg(&out));
    let archive = String::from_utf8(packed.stdout).unwrap().trim().to_string();
    assert_eq!(archive, format!("melodie-{version}-linux-x86_64.tar.gz"));
    let extracted = work.join("extracted");
    fs::create_dir(&extracted).unwrap();
    run(Command::new("tar")
        .arg("-xzf")
        .arg(out.join(&archive))
        .arg("-C")
        .arg(&extracted));
    extracted.join(archive.trim_end_matches(".tar.gz"))
}

/// Runs `install.sh`, with `extra_path` (a folder of stand-in system commands) ahead of the real
/// ones, and returns whatever it did, failure included.
fn try_install(
    folder: &Path,
    work: &Path,
    prefix: &Path,
    quit_status: &str,
    extra_path: Option<&Path>,
) -> Output {
    let home = work.join("home");
    fs::create_dir_all(&home).unwrap();
    let mut path = std::env::var("PATH").unwrap();
    if let Some(dir) = extra_path {
        path = format!("{}:{path}", dir.display());
    }
    Command::new("sh")
        .arg(folder.join("install.sh"))
        .env_clear()
        .env("PATH", path)
        .env("HOME", &home)
        .env("PREFIX", prefix)
        .env("LOG", work.join("log"))
        .env("QUIT_STATUS", quit_status)
        .output()
        .unwrap()
}

fn install(folder: &Path, work: &Path, prefix: &Path, quit_status: &str) -> Output {
    let output = try_install(folder, work, prefix, quit_status, None);
    assert!(
        output.status.success(),
        "{}{}",
        String::from_utf8_lossy(&output.stdout),
        String::from_utf8_lossy(&output.stderr)
    );
    output
}

fn log(work: &Path) -> String {
    fs::read_to_string(work.join("log")).unwrap_or_default()
}

#[test]
fn the_archive_holds_both_programs_the_desktop_entry_the_icon_and_the_install_script_with_its_checksum()
 {
    let work = tempfile::tempdir().unwrap();
    let folder = unpacked(work.path(), "0.1.0", "new");
    let mut names: Vec<_> = fs::read_dir(&folder)
        .unwrap()
        .map(|e| e.unwrap().file_name().into_string().unwrap())
        .collect();
    names.sort();
    assert_eq!(
        names,
        [
            "install.sh",
            "melodie",
            "melodie-desktop",
            "melodie.desktop",
            "melodie.svg"
        ]
    );

    // Checked from the folder the two files are in, as a person who downloaded them does.
    run(Command::new("sha256sum")
        .arg("--check")
        .arg("melodie-0.1.0-linux-x86_64.tar.gz.sha256")
        .current_dir(work.path().join("dist")));
}

#[test]
fn install_puts_both_programs_in_the_prefix_and_leaves_the_user_alone() {
    let work = tempfile::tempdir().unwrap();
    let folder = unpacked(work.path(), "0.1.0", "new");
    let prefix = work.path().join("prefix");
    let output = install(&folder, work.path(), &prefix, "0");
    let said = String::from_utf8(output.stdout).unwrap();

    for program in ["melodie", "melodie-desktop"] {
        let installed = prefix.join("bin").join(program);
        assert!(installed.is_file(), "{program}");
        assert_eq!(
            fs::metadata(&installed).unwrap().permissions().mode() & 0o755,
            0o755
        );
        assert!(said.contains(&installed.display().to_string()), "{said}");
    }
    assert!(said.contains("new 1.2.3"), "{said}");
    // Each program was copied beside its place and renamed: nothing of the copy stays.
    let mut names: Vec<_> = fs::read_dir(prefix.join("bin"))
        .unwrap()
        .map(|e| e.unwrap().file_name().into_string().unwrap())
        .collect();
    names.sort();
    assert_eq!(names, ["melodie", "melodie-desktop"]);
    // Not a file in the home folder: no configuration, no copy of the library, nothing.
    assert!(
        fs::read_dir(work.path().join("home"))
            .unwrap()
            .next()
            .is_none()
    );
    // And no player was asked to quit, as there was none.
    assert_eq!(log(work.path()), "");
}

// The desktop finds the window (and matches MPRIS's DesktopEntry) through this file.
#[test]
fn install_puts_the_desktop_entry_where_desktops_look_for_it() {
    let work = tempfile::tempdir().unwrap();
    let folder = unpacked(work.path(), "0.1.0", "new");
    // `share/applications` does not exist in a fresh prefix: install creates it.
    let prefix = work.path().join("prefix");

    let output = install(&folder, work.path(), &prefix, "0");

    let entry = prefix.join("share/applications/melodie.desktop");
    let text = fs::read_to_string(&entry).unwrap();
    assert!(text.contains("\nExec=melodie-desktop\n"), "{text}");
    assert!(text.contains("\nName=Mélodie\n"), "{text}");
    assert!(text.contains("\nStartupWMClass=melodie\n"), "{text}");
    // What lets a launcher show the icon and find the player by typing "music".
    assert!(text.contains("\nIcon=melodie\n"), "{text}");
    assert!(text.contains("\nGenericName=Music player\n"), "{text}");
    assert!(
        text.contains("\nKeywords=music;musique;navidrome;melodie;\n"),
        "{text}"
    );
    assert!(
        String::from_utf8(output.stdout)
            .unwrap()
            .contains(&entry.display().to_string())
    );
    // A real desktop-file-validate, when the machine has one.
    if Command::new("desktop-file-validate")
        .arg("--version")
        .output()
        .is_ok()
    {
        run(Command::new("desktop-file-validate").arg(&entry));
    }
}

// A launcher finds the icon named by `Icon=melodie` in the hicolor theme.
#[test]
fn install_puts_the_icon_where_the_icon_theme_looks_for_it() {
    let work = tempfile::tempdir().unwrap();
    let folder = unpacked(work.path(), "0.1.0", "new");
    let prefix = work.path().join("prefix");

    let output = install(&folder, work.path(), &prefix, "0");

    let icon = prefix.join("share/icons/hicolor/scalable/apps/melodie.svg");
    assert_eq!(
        fs::read(&icon).unwrap(),
        fs::read(root().join("dist/melodie.svg")).unwrap()
    );
    assert!(
        String::from_utf8(output.stdout)
            .unwrap()
            .contains(&icon.display().to_string())
    );
}

#[test]
fn install_refreshes_the_icon_cache_when_the_tool_exists_and_does_without() {
    let work = tempfile::tempdir().unwrap();
    let folder = unpacked(work.path(), "0.1.0", "new");
    let system = work.path().join("system");
    fs::create_dir(&system).unwrap();
    let tool = system.join("gtk-update-icon-cache");
    write_script(&tool, "#!/bin/sh\necho \"icons $*\" >> \"$LOG\"\nexit 3\n");
    let prefix = work.path().join("prefix");

    // A tool that fails does not fail the install: the icon is there all the same.
    let output = try_install(&folder, work.path(), &prefix, "0", Some(&system));

    assert!(output.status.success());
    assert!(
        prefix
            .join("share/icons/hicolor/scalable/apps/melodie.svg")
            .is_file()
    );
    assert_eq!(
        log(work.path()),
        format!(
            "icons -f -t {}\n",
            prefix.join("share/icons/hicolor").display()
        )
    );
}

#[test]
fn install_refreshes_the_desktop_database_when_the_tool_exists_and_does_without() {
    let work = tempfile::tempdir().unwrap();
    let folder = unpacked(work.path(), "0.1.0", "new");
    let system = work.path().join("system");
    fs::create_dir(&system).unwrap();
    let tool = system.join("update-desktop-database");
    write_script(
        &tool,
        "#!/bin/sh\necho \"database $1\" >> \"$LOG\"\nexit 3\n",
    );
    let prefix = work.path().join("prefix");

    // A tool that fails does not fail the install: the entry is there all the same.
    let output = try_install(&folder, work.path(), &prefix, "0", Some(&system));

    assert!(output.status.success());
    assert!(prefix.join("share/applications/melodie.desktop").is_file());
    assert_eq!(
        log(work.path()),
        format!("database {}\n", prefix.join("share/applications").display())
    );
}

#[test]
fn install_stops_the_older_player_before_replacing_it() {
    let work = tempfile::tempdir().unwrap();
    let folder = unpacked(work.path(), "0.2.0", "new");
    let prefix = work.path().join("prefix");
    built(&prefix.join("bin"), "old");

    let output = install(&folder, work.path(), &prefix, "0");

    assert_eq!(log(work.path()), "old quit\n");
    assert!(
        String::from_utf8(output.stdout)
            .unwrap()
            .contains("Stopped the running player")
    );
    let installed = fs::read_to_string(prefix.join("bin/melodie")).unwrap();
    assert!(
        installed.contains("new 1.2.3"),
        "the older one was replaced"
    );
}

#[test]
fn install_goes_on_when_no_player_runs() {
    let work = tempfile::tempdir().unwrap();
    let folder = unpacked(work.path(), "0.2.0", "new");
    let prefix = work.path().join("prefix");
    built(&prefix.join("bin"), "old");

    // `melodie quit` exits 1 when there is nothing to quit.
    let output = install(&folder, work.path(), &prefix, "1");

    assert!(
        String::from_utf8(output.stdout)
            .unwrap()
            .contains("No player was running")
    );
    assert!(
        fs::read_to_string(prefix.join("bin/melodie-desktop"))
            .unwrap()
            .contains("new 1.2.3")
    );
}

// `melodie quit` exits 1 only when nothing ran. An older `melodie` that does not know `quit` (clap
// exits 2) or one that cannot load a library (127) says nothing about the player still running.
#[test]
fn install_does_not_call_it_no_player_when_quit_failed_otherwise() {
    for status in ["2", "127"] {
        let work = tempfile::tempdir().unwrap();
        let folder = unpacked(work.path(), "0.2.0", "new");
        let prefix = work.path().join("prefix");
        built(&prefix.join("bin"), "old");

        let output = install(&folder, work.path(), &prefix, status);

        let said = String::from_utf8(output.stdout).unwrap();
        let warned = String::from_utf8(output.stderr).unwrap();
        assert!(!said.contains("No player was running"), "{status}: {said}");
        assert!(!said.contains("Stopped the running player"), "{status}");
        assert!(
            warned.contains("Could not stop the player"),
            "{status}: {warned}"
        );
        // The new programs are in place all the same: the warning tells to stop the player.
        assert!(
            fs::read_to_string(prefix.join("bin/melodie"))
                .unwrap()
                .contains("new 1.2.3")
        );
    }
}

// Without libmpv the new `melodie` does not even answer `--version`: the hint about the library
// has to come before, or it never shows.
#[test]
fn install_tells_about_libmpv_when_the_new_melodie_cannot_start() {
    let work = tempfile::tempdir().unwrap();
    let folder = unpacked(work.path(), "0.2.0", "new");
    // What the loader does for a missing library: no answer, status 127.
    fs::write(
        folder.join("melodie"),
        "#!/bin/sh\necho 'error while loading shared libraries: libmpv.so.2' >&2\nexit 127\n",
    )
    .unwrap();
    let system = work.path().join("system");
    fs::create_dir(&system).unwrap();
    let ldd = system.join("ldd");
    write_script(&ldd, "#!/bin/sh\necho '\tlibmpv.so.2 => not found'\n");
    let prefix = work.path().join("prefix");

    let output = try_install(&folder, work.path(), &prefix, "0", Some(&system));

    let warned = String::from_utf8(output.stderr).unwrap();
    assert!(warned.contains("install libmpv"), "{warned}");
    assert!(warned.contains("melodie does not start"), "{warned}");
    // The files are installed; the exit status says the install is not usable yet.
    assert!(!output.status.success());
    assert!(prefix.join("bin/melodie-desktop").is_file());
}

fn git(repo: &Path, args: &[&str]) {
    run(Command::new("git")
        .args(["-c", "user.name=t", "-c", "user.email=t@example.invalid"])
        .args(["-c", "tag.gpgSign=false", "-c", "commit.gpgSign=false"])
        .args(args)
        .env("GIT_CONFIG_GLOBAL", "/dev/null")
        .env("GIT_CONFIG_SYSTEM", "/dev/null")
        .env_remove("GIT_DIR")
        .env_remove("GIT_WORK_TREE")
        .env_remove("GIT_INDEX_FILE")
        .current_dir(repo));
}

/// A repository as a push to `dev` finds it: each of `releases` is a merge of `dev` into `main`,
/// tagged there and never on `dev`; `since` are the messages of what `dev` received after them.
fn dev_after(releases: &[&str], since: &[&str]) -> tempfile::TempDir {
    let repo = tempfile::tempdir().unwrap();
    let git = |args: &[&str]| git(repo.path(), args);
    git(&["init", "-q", "-b", "dev"]);
    fs::copy(
        root().join(".releaserc.json"),
        repo.path().join(".releaserc.json"),
    )
    .unwrap();
    git(&["add", ".releaserc.json"]);
    git(&["commit", "-q", "-m", "chore(repo): start"]);
    git(&["branch", "main"]);
    for tag in releases {
        git(&["commit", "-q", "--allow-empty", "-m", "feat(repo): more"]);
        git(&["checkout", "-q", "main"]);
        git(&["merge", "-q", "--no-ff", "-m", "Merge dev", "dev"]);
        git(&["tag", tag]);
        git(&["checkout", "-q", "dev"]);
    }
    git(&["update-ref", "refs/remotes/origin/main", "main"]);
    for message in since {
        git(&["commit", "-q", "--allow-empty", "-m", message]);
    }
    repo
}

fn beta_version(repo: &Path, run_number: &str) -> Output {
    Command::new(root().join("tools/beta-version.sh"))
        .arg(run_number)
        .env_remove("GIT_DIR")
        .env_remove("GIT_WORK_TREE")
        .env_remove("GIT_INDEX_FILE")
        .current_dir(repo)
        .output()
        .unwrap()
}

/// What the beta of run 21 is called in `repo`.
fn announced(repo: &Path) -> String {
    let output = beta_version(repo, "21");
    let errors = String::from_utf8_lossy(&output.stderr);
    assert!(output.status.success(), "{errors}");
    String::from_utf8(output.stdout).unwrap().trim().to_string()
}

#[test]
fn after_1_0_1_a_breaking_change_on_dev_makes_the_beta_2_0_0() {
    let breaking = "ci(repo): a new product\n\nWhy.\n\nBREAKING CHANGE: it has its own server.";
    let repo = dev_after(&["v1.0.0", "v1.0.1"], &["fix(cli): a", breaking]);
    assert_eq!(announced(repo.path()), "2.0.0-beta.21");
}

#[test]
fn after_2_0_0_a_feature_on_dev_makes_the_beta_2_1_0() {
    let repo = dev_after(&["v1.0.1", "v2.0.0"], &["feat(web): a", "fix(web): b"]);
    assert_eq!(announced(repo.path()), "2.1.0-beta.21");
}

#[test]
fn after_2_0_0_a_fix_alone_on_dev_makes_the_beta_2_0_1() {
    let repo = dev_after(&["v1.0.1", "v2.0.0"], &["fix(web): b", "docs(repo): c"]);
    assert_eq!(announced(repo.path()), "2.0.1-beta.21");
}

/// semantic-release would release nothing, and the beta still sorts after the last release. The
/// tags are sorted as versions, not as text, and an older beta never counts as a release.
#[test]
fn with_nothing_to_release_the_beta_is_the_patch_after_the_last_release() {
    let repo = dev_after(&["v0.9.0", "v0.10.0"], &["docs(repo): a"]);
    git(repo.path(), &["tag", "v0.10.1-beta.4"]);
    assert_eq!(announced(repo.path()), "0.10.1-beta.21");
}

#[test]
fn a_fix_released_on_its_own_line_never_changes_the_beta_of_dev() {
    let repo = dev_after(&["v1.0.1", "v2.0.0", "v2.1.0"], &["feat(web): a"]);
    let git = |args: &[&str]| git(repo.path(), args);
    git(&["checkout", "-q", "-b", "stable/2.0", "v2.0.0"]);
    git(&["commit", "-q", "--allow-empty", "-m", "fix(web): old"]);
    git(&["tag", "v2.0.1"]);
    git(&["checkout", "-q", "dev"]);
    assert_eq!(announced(repo.path()), "2.2.0-beta.21");
}

#[test]
fn a_beta_needs_the_number_of_a_run() {
    let repo = dev_after(&[], &[]);
    for bad in ["", "0", "x", "1.5"] {
        let status = beta_version(repo.path(), bad).status;
        assert_eq!(status.code(), Some(2), "{bad:?}");
    }
}

#[test]
fn nobody_commits_on_main_dev_or_a_stable_line_directly() {
    let allowed = |branch: &str| {
        let guard = Command::new(root().join("tools/branch-guard.sh"))
            .arg(branch)
            .output()
            .unwrap();
        guard.status.success()
    };
    for branch in ["main", "dev", "stable/1.0"] {
        assert!(!allowed(branch), "{branch}");
    }
    for branch in ["fix/12-stable", "feat/3-dev"] {
        assert!(allowed(branch), "{branch}");
    }
}

/// What `tools/commit-message.sh` says of `message`, the two ways it is called: on a file (the
/// `commit-msg` hook, the title of a pull request) and on the commits of a range (CI).
fn judged(message: &str) -> [Output; 2] {
    let repo = dev_after(&[], &[message]);
    let file = repo.path().join("message");
    fs::write(&file, format!("{message}\n")).unwrap();
    let judge = |args: &[&str]| {
        Command::new(root().join("tools/commit-message.sh"))
            .args(args)
            .env_remove("GIT_DIR")
            .env_remove("GIT_WORK_TREE")
            .env_remove("GIT_INDEX_FILE")
            .current_dir(repo.path())
            .output()
            .unwrap()
    };
    [
        judge(&[file.to_str().unwrap()]),
        judge(&["--range", "main..dev"]),
    ]
}

#[test]
fn a_bang_in_a_commit_subject_is_refused_and_the_message_names_the_footer() {
    let footer = "feat(web)!: a\n\nBREAKING CHANGE: b.";
    for message in ["feat(web)!: new", "feat(web)!: a", "feat!: a", footer] {
        for output in judged(message) {
            let said = String::from_utf8(output.stderr).unwrap();
            assert_eq!(output.status.code(), Some(1), "{message:?}: {said}");
            assert!(said.contains("BREAKING CHANGE:"), "{message:?}: {said}");
        }
    }
}

#[test]
fn a_plain_commit_subject_is_accepted_with_and_without_a_breaking_change_footer() {
    let footer = "feat(web): a\n\nWhy.\n\nBREAKING CHANGE: b.";
    for message in ["feat(web): new", "feat(web): a", "feat(web): a!", footer] {
        for output in judged(message) {
            let said = String::from_utf8(output.stderr).unwrap();
            assert!(output.status.success(), "{message:?}: {said}");
        }
    }
}

#[test]
fn the_commit_subjects_git_writes_itself_are_accepted() {
    for message in [
        "Merge branch 'dev' into feat/1-a",
        "Revert \"feat(web)!: a\"",
        "fixup! feat(web): a",
        "squash! feat(web): a",
    ] {
        for output in judged(message) {
            let said = String::from_utf8(output.stderr).unwrap();
            assert!(output.status.success(), "{message:?}: {said}");
        }
    }
}
