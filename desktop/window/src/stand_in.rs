//! The programs the window's tests run in place of `melodie`. The library and the window both hold
//! this file: their tests are two programs.

use std::path::{Path, PathBuf};

/// A `melodie` in `dir`: the shell script `text`, ready to run. Another process writes it: were it
/// open for writing here, a process that another test starts meanwhile would hold a copy of the
/// open file until it runs its own program, and Linux would refuse to run the script until then
/// ("Text file busy").
pub fn melodie(dir: &Path, text: &str) -> PathBuf {
    let program = dir.join("melodie");
    let written = std::process::Command::new("sh")
        .args(["-c", r#"printf %s "$2" > "$1" && chmod 755 "$1""#, "sh"])
        .arg(&program)
        .arg(text)
        .status()
        .unwrap();
    assert!(written.success(), "{written}");
    program
}
