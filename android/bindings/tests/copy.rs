//! The three functions, called from Rust on the computer: the instrumented tests of `android/app/`
//! call the same ones from Kotlin, on the device.

#[path = "../invented.rs"]
mod invented;

use melodie_android::{CopyError, LocalCopy, mix, open_copy, search};
use std::collections::HashSet;
use std::sync::Arc;

fn folder() -> tempfile::TempDir {
    let d = tempfile::tempdir().unwrap();
    invented::write(&d.path().join("melodie/library.db"), 400).unwrap();
    d
}

fn open(d: &tempfile::TempDir) -> Arc<LocalCopy> {
    open_copy(d.path().to_str().unwrap().into()).unwrap()
}

#[test]
fn an_invented_track_is_found_by_its_title_without_its_accents() {
    let d = folder();
    let found = search(&open(&d), "foret brulee a noel".into()).unwrap();
    let names: Vec<_> = found.iter().map(|f| (&*f.kind, &*f.name)).collect();
    assert_eq!(names, [("track", invented::TITLE)]);
}

#[test]
fn a_mix_has_the_size_asked_for_and_no_track_twice() {
    let d = folder();
    let tracks = mix(&open(&d), 50).unwrap();
    let ids: HashSet<_> = tracks.iter().map(|t| &t.id).collect();
    assert_eq!((tracks.len(), ids.len()), (50, 50));
}

#[test]
fn a_folder_without_a_copy_is_said_so() {
    let d = tempfile::tempdir().unwrap();
    let opened = open_copy(d.path().to_str().unwrap().into());
    assert!(matches!(opened.err(), Some(CopyError::Missing { .. })));
}
