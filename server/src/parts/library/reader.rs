//! The tags are read in a process of its own: this same program, started with an argument. What reads them
//! trusts what a file says of itself, and a file made for it can empty the stack, fill the memory or compute for
//! hours. None of that can be caught from the inside, so the process has limits, and it dies in place of the
//! server. It serves one file after the other: starting it for each would cost more than reading.

use std::io::{BufRead, Write};
use std::os::unix::process::ExitStatusExt;
use std::path::{Path, PathBuf};
use std::pin::pin;
use std::process::{ExitCode, Stdio};
use std::time::Duration;

use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
use tokio::process::{Child, ChildStdin, ChildStdout, Command};

use super::folder::from_bytes;
use super::problems::Reason;
use super::tags::{self, Failed, Reading};
use crate::parts::jobs::Failure;

/// What starts the program as a reader, and not as a server.
pub const ARGUMENT: &str = "read-tags";
/// What it says once its limits are set.
const READY: &str = "ready";

/// All of its memory, in bytes.
const MEMORY: libc::rlim_t = 512 << 20;
/// For one file: its time of processor, in seconds, then how long the disk may keep it waiting.
const COMPUTING: libc::rlim_t = 10;
pub const WAITING: Duration = Duration::from_secs(30);
/// With this much of processor during that wait, it computes on a slow machine: its own limit will end it.
const AT_WORK: Duration = Duration::from_secs(1);

const NOT_STARTED: &str =
    "The reading of the tags does not start: look at the memory left, then start the server again.";

/// The program as a reader: a path on each line it is given, an answer on each line it gives.
pub fn serve() -> ExitCode {
    // The first to go when the memory of the machine is missing. Not allowed everywhere, and not needed.
    let _ = std::fs::write("/proc/self/oom_score_adj", "1000");
    match limit().and_then(|()| answer()) {
        Ok(()) => ExitCode::SUCCESS,
        Err(_) => ExitCode::FAILURE,
    }
}

fn limit() -> std::io::Result<()> {
    set(libc::RLIMIT_AS, MEMORY)?;
    // What it holds of a file stays out of the disk.
    set(libc::RLIMIT_CORE, 0)
}

fn answer() -> std::io::Result<()> {
    let mut answers = std::io::stdout().lock();
    writeln!(answers, "{READY}")?;
    answers.flush()?;
    for question in std::io::stdin().lock().lines() {
        let path: Vec<u8> = serde_json::from_str(&question?)?;
        set(libc::RLIMIT_CPU, computed()? + COMPUTING)?;
        let mut answer = serde_json::to_vec(&tags::read(&from_bytes(path)))?;
        answer.push(b'\n');
        answers.write_all(&answer)?;
        answers.flush()?;
    }
    Ok(())
}

/// The time of processor taken since the start, in seconds, the one begun included.
fn computed() -> std::io::Result<libc::rlim_t> {
    // SAFETY: all zeros is a value of this type, and the call only writes in it.
    let (done, usage) = unsafe {
        let mut usage: libc::rusage = std::mem::zeroed();
        (libc::getrusage(libc::RUSAGE_SELF, &mut usage), usage)
    };
    if done != 0 {
        return Err(std::io::Error::last_os_error());
    }
    Ok((usage.ru_utime.tv_sec + usage.ru_stime.tv_sec) as libc::rlim_t + 1)
}

/// The soft limit, or the hard one if it is lower.
pub fn set(resource: Resource, most: libc::rlim_t) -> std::io::Result<()> {
    let mut limit = libc::rlimit {
        rlim_cur: 0,
        rlim_max: 0,
    };
    // SAFETY: both calls get a valid structure that outlives them.
    let done = unsafe {
        libc::getrlimit(resource, &mut limit) == 0 && {
            limit.rlim_cur = most.min(limit.rlim_max);
            libc::setrlimit(resource, &limit) == 0
        }
    };
    if done {
        Ok(())
    } else {
        Err(std::io::Error::last_os_error())
    }
}

#[cfg(target_env = "gnu")]
pub type Resource = libc::__rlimit_resource_t;
#[cfg(not(target_env = "gnu"))]
pub type Resource = libc::c_int;

/// The other side: what the scan asks.
pub struct Reader {
    program: PathBuf,
    running: Option<Running>,
}

struct Running {
    /// Killed when it is dropped.
    child: Child,
    questions: ChildStdin,
    answers: BufReader<ChildStdout>,
}

impl Reader {
    /// It starts with the first file.
    pub fn new(program: PathBuf) -> Reader {
        Reader {
            program,
            running: None,
        }
    }

    /// What this file says, and the bytes that it takes.
    pub async fn read(&mut self, file: &Path) -> Result<(Result<Reading, Failed>, usize), Failure> {
        loop {
            let fresh = self.running.is_none();
            let mut running = match self.running.take() {
                Some(running) => running,
                None => Running::start(&self.program).await?,
            };
            let process = running.child.id();
            let answer = {
                let mut asking = pin!(running.ask(file));
                loop {
                    let before = process.and_then(computed_by);
                    let answer = tokio::time::timeout(WAITING, &mut asking).await;
                    let after = process.and_then(computed_by);
                    let computed = after
                        .unwrap_or_default()
                        .saturating_sub(before.unwrap_or_default());
                    if answer.is_ok() || computed < AT_WORK {
                        break answer;
                    }
                }
            };
            match answer {
                Ok(Some(answer)) => {
                    let reading = serde_json::from_str(&answer)
                        .map_err(|error| Failure::new(NOT_STARTED, error))?;
                    self.running = Some(running);
                    return Ok((reading, answer.len()));
                }
                // It did not compute all that time: it is the disk.
                Err(_) => return Ok((Err(Failed::Because(Reason::Refused)), 0)),
                Ok(None) => {
                    let ended = running.child.wait().await;
                    let ended = ended.map_err(|error| Failure::new(NOT_STARTED, error))?;
                    let reason = match ended.signal() {
                        // By the system that stops, for example: no file does that.
                        Some(libc::SIGTERM | libc::SIGINT | libc::SIGHUP) => {
                            return Err(Failure::new(
                                "The reading of the tags was stopped from the outside: nothing to do, it is tried again.",
                                ended,
                            ));
                        }
                        // None of the limits above does that. The memory of the machine is missing, and whose fault
                        // it is, nobody knows.
                        Some(libc::SIGKILL) => Reason::Refused,
                        _ => Reason::TooLarge,
                    };
                    // After other files, it may be what they left. Alone, it is this one.
                    if fresh {
                        return Ok((Err(Failed::Because(reason)), 0));
                    }
                }
            }
        }
    }
}

/// The time of processor that this process took. The system counts it in hundredths of a second.
pub fn computed_by(process: u32) -> Option<Duration> {
    let said = std::fs::read_to_string(format!("/proc/{process}/stat")).ok()?;
    // Its name is between parentheses, and can hold any of them. Then the 12th and the 13th: for itself, and in
    // the system for it.
    let numbers = said.rsplit_once(") ")?.1.split(' ');
    let hundredths = numbers.skip(11).take(2).map(|it| it.parse::<u64>().ok());
    Some(Duration::from_millis(10 * hundredths.sum::<Option<u64>>()?))
}

impl Running {
    async fn start(program: &Path) -> Result<Running, Failure> {
        let mut child = Command::new(program)
            .arg(ARGUMENT)
            // The secrets of the server are not for it.
            .env_clear()
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            // What a library says when it fails can hold a title.
            .stderr(Stdio::null())
            // A Ctrl-C in a terminal is for the server.
            .process_group(0)
            .kill_on_drop(true)
            .spawn()
            .map_err(|error| Failure::new(NOT_STARTED, error))?;
        let (Some(questions), Some(answers)) = (child.stdin.take(), child.stdout.take()) else {
            unreachable!("both are asked for above");
        };
        let mut running = Running {
            child,
            questions,
            answers: BufReader::new(answers),
        };
        match tokio::time::timeout(WAITING, running.line()).await {
            Ok(Some(line)) if line == READY => Ok(running),
            _ => Err(Failure::new(NOT_STARTED, "it did not say that it is ready")),
        }
    }

    /// `None`: it is dead.
    async fn ask(&mut self, file: &Path) -> Option<String> {
        let mut question = serde_json::to_vec(file.as_os_str().as_encoded_bytes()).ok()?;
        question.push(b'\n');
        self.questions.write_all(&question).await.ok()?;
        self.line().await
    }

    /// A line cut by its death is not one.
    async fn line(&mut self) -> Option<String> {
        let mut line = String::new();
        self.answers.read_line(&mut line).await.ok()?;
        line.strip_suffix('\n').map(str::to_owned)
    }
}
