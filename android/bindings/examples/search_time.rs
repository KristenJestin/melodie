//! Times searches in the invented copy of 40,000 tracks.
//!
//!   search_time write <file>
//!   search_time read <file>

#[path = "../invented.rs"]
mod invented;

use melodie_core::search;
use rusqlite::Connection;
use std::path::Path;
use std::time::{Duration, Instant};

fn line(what: &str, words: &str, mut took: Vec<Duration>) {
    took.sort();
    let ms = |d: Duration| d.as_secs_f64() * 1000.0;
    println!(
        "  {what:<22} {words:<20} median {:6.2} ms   slowest {:6.2} ms",
        ms(took[took.len() / 2]),
        ms(took[took.len() - 1])
    );
}

fn main() -> anyhow::Result<()> {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let file = Path::new(&args[1]);
    println!("SQLite {}: {} {}", rusqlite::version(), args[0], args[1]);
    if args[0] == "write" {
        return invented::write(file, 40_000);
    }
    for words in ["foret brulee a noel", "etoile riviere", "etoile", "ri"] {
        let mut opened = Vec::new();
        for _ in 0..50 {
            let start = Instant::now();
            let conn = Connection::open(file)?;
            assert!(!search::search(&conn, words)?.is_empty());
            opened.push(start.elapsed());
        }
        line("opening, then search", words, opened);
        let conn = Connection::open(file)?;
        search::search(&conn, words)?;
        let mut again = Vec::new();
        for _ in 0..50 {
            let start = Instant::now();
            search::search(&conn, words)?;
            again.push(start.elapsed());
        }
        line("search, copy open", words, again);
    }
    Ok(())
}
