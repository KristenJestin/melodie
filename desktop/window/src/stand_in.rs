//! The programs the window's tests run in place of `melodie`. The library and the window both hold
//! this file: their tests are two programs.

use std::path::{Path, PathBuf};

/// A `melodie` in `dir`: the shell script `text`, ready to run.
pub fn melodie(dir: &Path, text: &str) -> PathBuf {
    use std::os::unix::fs::PermissionsExt as _;
    let program = dir.join("melodie");
    std::fs::write(&program, text).unwrap();
    std::fs::set_permissions(&program, std::fs::Permissions::from_mode(0o755)).unwrap();
    program
}
