//! What tells a sound from another: the hash of its packets, as they are in the file, without its tags. The
//! program `ffmpeg` takes them out of the file. It copies them, and decodes at most the first ones, to know what
//! they are: by a decoder of music, never of a picture nor of a video.
//!
//! **Untrusted input**, as for the tags. `ffmpeg` runs under this same program, started with an argument, which
//! sets its limits, opens the file and becomes it. It is given an open file and no other way to read: what a
//! file says of another one, or of an address, leads nowhere.

use std::ffi::{OsStr, OsString};
use std::fs::File;
use std::io::{ErrorKind, Read, Seek, Write};
use std::os::fd::FromRawFd;
use std::os::unix::process::{CommandExt, ExitStatusExt};
use std::path::Path;
use std::pin::pin;
use std::process::{ExitCode, Stdio};
use std::time::{Duration, Instant};

use tokio::process::Command;

use super::folder::Stamp;
use super::problems::Reason;
use super::reader::{WAITING, computed_by, set};
use super::tags::{self, Failed};
use crate::parts::jobs::Failure;

/// What starts the program as a reader of this sound, and not as a server.
pub const ARGUMENT: &str = "read-sound";

/// After the file: only reads it to its end, to know whether the disk gives it.
const WHOLE: &str = "whole";

/// The version of what is done here. Raised, every file is hashed again.
pub const METHOD: i32 = 1;

/// All of its memory, in bytes: its libraries alone take a third of it.
const MEMORY: libc::rlim_t = 1 << 30;
/// Its time of processor. It is enough for 6 GB on a slow machine.
const COMPUTING: Duration = Duration::from_secs(60);
/// How often it is looked at.
const LOOK: Duration = Duration::from_millis(500);
/// The music that plays goes first. The system gives the disk in the same order.
const NICENESS: libc::c_int = 10;

/// What it says when it does not become `ffmpeg`.
const GONE: &str = "gone";
const REFUSED: &str = "refused";
const NO_FFMPEG: &str = "no ffmpeg";

const NOT_STARTED: &str = "The program ffmpeg does not start: check that it is installed and look at the memory left, then try again.";

/// The names that `ffmpeg` gives to the formats that are read. Not its lists of files.
const FORMATS: &str = "aac,aiff,flac,mov,mp3,ogg,wav,wv";
/// The decoders it may open. A cover, or a sound of another codec, is then copied without being looked into.
const CODECS: &str = "aac,aac_fixed,alac,flac,libopus,libvorbis,mp3,mp3float,opus,vorbis,wavpack";

/// A WAV of 8 samples: what `ffmpeg` can always read, if it can run at all.
const GOOD: &[u8; 60] =
    b"RIFF\x34\0\0\0WAVEfmt \x10\0\0\0\x01\0\x01\0\x40\x1f\0\0\x80\x3e\0\0\x02\0\x10\0\
    data\x10\0\0\0\x01\0\x02\0\x03\0\x04\0\x05\0\x06\0\x07\0\x08\0";

/// The program as a reader of this file, of `GOOD` without one. It only comes back when it fails.
pub fn serve(file: Option<OsString>, how: Option<OsString>) -> ExitCode {
    let whole = how.is_some_and(|it| it == WHOLE);
    match become_ffmpeg(file.as_deref().map(Path::new), whole) {
        Ok(()) => ExitCode::SUCCESS,
        Err(said) => {
            println!("{said}");
            ExitCode::FAILURE
        }
    }
}

fn good() -> std::io::Result<File> {
    // SAFETY: the name is a C string, and the descriptor is new: nothing else owns it.
    let mut file = unsafe {
        let file = libc::memfd_create(c"sound".as_ptr(), libc::MFD_CLOEXEC);
        if file < 0 {
            return Err(std::io::Error::last_os_error());
        }
        File::from_raw_fd(file)
    };
    file.write_all(GOOD)?;
    file.rewind()?;
    Ok(file)
}

/// `Ok` when the file was only to be read, and was.
fn become_ffmpeg(file: Option<&Path>, whole: bool) -> Result<(), &'static str> {
    // The first to go when the memory of the machine is missing. Not allowed everywhere, and not needed.
    let _ = std::fs::write("/proc/self/oom_score_adj", "1000");
    // SAFETY: neither takes a pointer. The second ends this process with the server, even one that is killed.
    unsafe {
        libc::setpriority(libc::PRIO_PROCESS, 0, NICENESS);
        libc::prctl(libc::PR_SET_PDEATHSIG, libc::SIGKILL as libc::c_ulong);
    }
    if set(libc::RLIMIT_AS, MEMORY)
        .and_then(|()| set(libc::RLIMIT_CORE, 0))
        .is_err()
    {
        return Err(NO_FFMPEG);
    }
    let mut file = match file.map(tags::open) {
        Some(Ok(file)) => file,
        Some(Err(Failed::Gone)) => return Err(GONE),
        Some(Err(Failed::Because(_))) => return Err(REFUSED),
        None => match good() {
            Ok(file) => file,
            Err(_) => return Err(NO_FFMPEG),
        },
    };
    if whole {
        let mut piece = vec![0; 1 << 20];
        loop {
            match file.read(&mut piece) {
                Ok(0) => return Ok(()),
                Err(error) if error.kind() != ErrorKind::Interrupted => return Err(REFUSED),
                _ => {}
            }
        }
    }
    let _not_started = std::process::Command::new("ffmpeg")
        // `-xerror`: else an error of the disk is the end of the file, and what was read before has a hash.
        .args(["-nostdin", "-v", "quiet", "-xerror"])
        .args(["-protocol_whitelist", "fd", "-format_whitelist", FORMATS])
        // `fd:` is the standard input.
        .args(["-codec_whitelist", CODECS, "-i", "fd:"])
        .args(["-map", "0:a:0", "-c", "copy"])
        // Not `streamhash`: it also says the hash of the ReplayGain, on the same line.
        .args(["-f", "hash", "-hash", "sha256", "pipe:1"])
        .stdin(file)
        .exec();
    Err(NO_FFMPEG)
}

/// The hash of the sound of this file, in hexadecimal. `Gone` when it is not the one with this stamp any more:
/// the next scan will say what it is.
pub async fn hash(
    program: &Path,
    file: &Path,
    stamp: Stamp,
) -> Result<Result<String, Failed>, Failure> {
    let is_the_same = || Stamp::read(file).map(|now| now == stamp);
    match is_the_same() {
        Ok(true) => {}
        Err(error) if !matches!(error.kind(), ErrorKind::NotFound | ErrorKind::NotADirectory) => {
            return Ok(Err(Failed::Because(Reason::Refused)));
        }
        _ => return Ok(Err(Failed::Gone)),
    }
    let mut hashed = run(program, &[file.as_os_str()]).await?;
    if matches!(hashed, Err(Failed::Because(Reason::Damaged))) {
        // Nothing is said of a file by an `ffmpeg` that reads none.
        if run(program, &[]).await?.is_err() {
            return Err(Failure::new(NOT_STARTED, "it does not read a good sound"));
        }
        // Nor by one that takes an error of the disk for one of the file. An error that is over by now is missed.
        let read = run(program, &[file.as_os_str(), OsStr::new(WHOLE)]).await?;
        if matches!(read, Err(Failed::Because(Reason::Refused))) {
            hashed = read;
        }
    }
    // It may have been written during the reading.
    Ok(match is_the_same() {
        Ok(true) => hashed,
        _ => Err(Failed::Gone),
    })
}

/// The program as `serve`. One that says nothing and succeeds, as after `WHOLE`, gives no hash: `Damaged`.
async fn run(program: &Path, file: &[&OsStr]) -> Result<Result<String, Failed>, Failure> {
    let not_started = |error: std::io::Error| Failure::new(NOT_STARTED, error);
    let child = Command::new(program)
        .arg(ARGUMENT)
        .args(file)
        // The secrets of the server are not for it.
        .env_clear()
        .envs(std::env::var_os("PATH").map(|path| (OsStr::new("PATH"), path)))
        // One for each thread takes much of the memory it may have.
        .env("MALLOC_ARENA_MAX", "1")
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        // A Ctrl-C in a terminal is for the server.
        .process_group(0)
        .kill_on_drop(true)
        .spawn()
        .map_err(not_started)?;
    let process = child.id();
    // Dropped before its end, it kills the process. The limit of time is not one of the system: `ffmpeg` takes
    // its signal for an order to finish, and gives the hash of what it has read.
    let mut ending = pin!(child.wait_with_output());
    let (mut computed, mut since) = (Duration::ZERO, Instant::now());
    let ended = loop {
        if let Ok(ended) = tokio::time::timeout(LOOK, &mut ending).await {
            break ended.map_err(not_started)?;
        }
        let now = process.and_then(computed_by).unwrap_or_default();
        if now >= COMPUTING {
            return Ok(Err(Failed::Because(Reason::TooLarge)));
        }
        if now > computed {
            (computed, since) = (now, Instant::now());
        } else if since.elapsed() > WAITING {
            // It is the disk.
            return Ok(Err(Failed::Because(Reason::Refused)));
        }
    };
    let said = String::from_utf8_lossy(&ended.stdout);
    let said = said.trim_end();
    let reason = match (said, ended.status.code(), ended.status.signal()) {
        (NO_FFMPEG, ..) => return Err(Failure::new(NOT_STARTED, "it is not found, or refused")),
        (GONE, ..) => return Ok(Err(Failed::Gone)),
        (REFUSED, ..) => Reason::Refused,
        (_, Some(0), _) => match sum(said) {
            Some(sum) => return Ok(Ok(sum)),
            None => Reason::Damaged,
        },
        // 255: it was asked to stop from the outside, as by the signals below. A file made for it could give this
        // too: it is then tried at each scan, among the few that a scan tries. 251: the disk failed. For some
        // formats, `ffmpeg` says that the file is damaged: see `hash`.
        (_, Some(251 | 255), _)
        | (_, _, Some(libc::SIGKILL | libc::SIGTERM | libc::SIGINT | libc::SIGHUP)) => {
            Reason::Refused
        }
        _ => Reason::Damaged,
    };
    Ok(Err(Failed::Because(reason)))
}

/// The hash of nothing. Files without any sound would all have it.
const EMPTY: &str = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";

/// The hash in `SHA256=4235ce…`. Nothing else is taken for one: `ffmpeg` changes from one version to the other.
fn sum(said: &str) -> Option<String> {
    let sum = said.strip_prefix("SHA256=")?;
    let whole = sum.len() == 64 && sum.bytes().all(|it| it.is_ascii_hexdigit());
    (whole && sum != EMPTY).then(|| sum.to_owned())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_the_hash_of_a_sound_is_taken() {
        let hash = "4235ceade3dcc6091f2d44928c195cbd33d9b027946d246eaf74647ce4b7c915";
        assert_eq!(sum(&format!("SHA256={hash}")).as_deref(), Some(hash));
        for said in [
            String::new(),
            hash.to_owned(),
            "SHA256=4235".to_owned(),
            format!("SHA256={EMPTY}"),
            format!("SHA256={hash}, S=1, 16, {hash}"),
            format!("SHA256={hash}\nSHA256={hash}"),
            format!("0, 3211, {hash}, S=1, 16, {hash}"),
        ] {
            assert_eq!(sum(&said), None, "{said:?}");
        }
    }
}
