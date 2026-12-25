//! The built server, run as anybody would run it.

use std::io::{BufRead, BufReader, Read, Write};
use std::net::{SocketAddr, TcpStream};
use std::process::{Child, Command, ExitStatus, Stdio};
use std::sync::mpsc::{Receiver, channel};
use std::thread::JoinHandle;
use std::time::{Duration, Instant};

use super::postgres::Database;

pub const PROGRAM: &str = env!("CARGO_BIN_EXE_melodie-server");
const PATIENCE: Duration = Duration::from_secs(30);

/// The program with no variable but these.
pub fn command(variables: &[(&str, &str)]) -> Command {
    bare(Command::new(PROGRAM), variables)
}

fn bare(mut command: Command, variables: &[(&str, &str)]) -> Command {
    command
        .env_clear()
        .envs(variables.iter().copied())
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    command
}

pub struct Program {
    child: Child,
    lines: Receiver<String>,
    readers: Vec<JoinHandle<()>>,
    said: String,
}

impl Program {
    /// On a free port of this machine, with this database.
    pub fn start(database: &Database, more: &[(&str, &str)]) -> Program {
        Program::start_as(Command::new(PROGRAM), database, more)
    }

    /// The same with another program than the built one, that reads the same variables.
    pub fn start_as(program: Command, database: &Database, more: &[(&str, &str)]) -> Program {
        let (address, password) = (database.address(), database.password_file());
        let mut variables = vec![
            ("MELODIE_LISTEN", "127.0.0.1:0"),
            ("MELODIE_DATABASE_URL", address.as_str()),
            ("MELODIE_DATABASE_PASSWORD_FILE", password.to_str().unwrap()),
        ];
        variables.extend(more);
        let mut child = bare(program, &variables).spawn().unwrap();
        let (sender, lines) = channel();
        let outputs: [Box<dyn Read + Send>; 2] = [
            Box::new(child.stdout.take().unwrap()),
            Box::new(child.stderr.take().unwrap()),
        ];
        let readers = outputs
            .into_iter()
            .map(|output| {
                let sender = sender.clone();
                std::thread::spawn(move || {
                    for line in BufReader::new(output).lines().map_while(Result::ok) {
                        let _ = sender.send(line);
                    }
                })
            })
            .collect();
        Program {
            child,
            lines,
            readers,
            said: String::new(),
        }
    }

    /// Waits for a line that holds this text.
    #[track_caller]
    pub fn says(&mut self, text: &str) -> String {
        loop {
            match self.lines.recv_timeout(PATIENCE) {
                Ok(line) => {
                    self.said.push_str(&line);
                    self.said.push('\n');
                    if line.contains(text) {
                        return line;
                    }
                }
                Err(_) => panic!("the server never said {text:?}, only:\n{}", self.said),
            }
        }
    }

    #[track_caller]
    pub fn address(&mut self) -> SocketAddr {
        let line = self.says("listening");
        let address = line
            .split("address=")
            .nth(1)
            .and_then(|rest| rest.split(' ').next());
        address.unwrap().parse().unwrap()
    }

    pub fn terminate(&self) {
        // SAFETY: the process is ours and has not been waited for.
        unsafe { libc::kill(self.child.id() as i32, libc::SIGTERM) };
    }

    /// Waits for the end: how it ended, and everything the program said.
    #[track_caller]
    pub fn end(mut self) -> (ExitStatus, String) {
        let started = Instant::now();
        let status = loop {
            if let Some(status) = self.child.try_wait().unwrap() {
                break status;
            }
            if started.elapsed() > PATIENCE {
                self.said
                    .extend(self.lines.try_iter().map(|line| line + "\n"));
                panic!("the server does not end:\n{}", self.said);
            }
            std::thread::sleep(Duration::from_millis(20));
        };
        for reader in self.readers.drain(..) {
            reader.join().unwrap();
        }
        while let Ok(line) = self.lines.try_recv() {
            self.said.push_str(&line);
            self.said.push('\n');
        }
        (status, std::mem::take(&mut self.said))
    }
}

/// A test that fails leaves no server behind.
impl Drop for Program {
    fn drop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}

/// Sends a request and does not wait for its answer.
pub fn send(address: SocketAddr, request: &str, headers: &str) -> TcpStream {
    let mut stream = TcpStream::connect(address).unwrap();
    stream.set_read_timeout(Some(PATIENCE)).unwrap();
    write!(
        stream,
        "{request} HTTP/1.1\r\nhost: melodie.test\r\nconnection: close\r\n{headers}\r\n"
    )
    .unwrap();
    stream
}

/// The whole answer, its status line first.
pub fn answer(mut stream: TcpStream) -> String {
    let mut answer = String::new();
    stream.read_to_string(&mut answer).unwrap();
    answer
}

pub fn get(address: SocketAddr, path: &str) -> String {
    answer(send(address, &format!("GET {path}"), ""))
}
