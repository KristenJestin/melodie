//! Writes the invented copy of 40,000 tracks that the instrumented tests open on the device.
//!
//!   cargo run -p melodie-android --example invented_copy -- <file>

#[path = "../invented.rs"]
mod invented;

fn main() -> anyhow::Result<()> {
    let file = std::env::args_os().nth(1).expect("the file to write");
    invented::write(file.as_ref(), 40_000)?;
    println!("40,000 tracks, one named {}", invented::TITLE);
    Ok(())
}
