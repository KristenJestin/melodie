//! Puts the web pages inside the program: every file of the folder named by `MELODIE_WEB_PAGES`, what
//! `npm run build` makes in `web/`. Without this variable, the server has no page.

use std::path::{Path, PathBuf};
use std::{env, fs};

fn main() {
    println!("cargo::rerun-if-env-changed=MELODIE_WEB_PAGES");
    let mut code = "&[\n".to_owned();
    if let Some(folder) = env::var_os("MELODIE_WEB_PAGES") {
        let folder = fs::canonicalize(folder).expect("MELODIE_WEB_PAGES names a folder");
        println!("cargo::rerun-if-changed={}", folder.display());
        let mut files = Vec::new();
        find(&folder, &mut files);
        files.sort();
        for file in files {
            let address = format!("/{}", file.strip_prefix(&folder).unwrap().display());
            code += &format!("    ({address:?}, include_bytes!({file:?}) as &[u8]),\n");
        }
    }
    code += "]\n";
    let made = Path::new(&env::var_os("OUT_DIR").unwrap()).join("pages.rs");
    fs::write(made, code).expect("OUT_DIR can be written");
}

fn find(folder: &Path, files: &mut Vec<PathBuf>) {
    for entry in fs::read_dir(folder).expect("the folder of the pages can be read") {
        let path = entry.unwrap().path();
        if path.is_dir() {
            find(&path, files);
        } else {
            files.push(path);
        }
    }
}
