# The core on Android: a trial

**Yes: `melodie-core`, with its bundled SQLite and FTS5, builds for Android and runs there, called from
Kotlin through UniFFI.** The plan stands: the phone can use the core for its copy, search and mixes.

Everything here was seen on GitHub's runners and on **an emulator, which is not a real phone**: it says
that the core works, not how fast a phone will be.

## What was tried

`android/` holds a crate, `melodie-android`, which gives Kotlin three functions (open a copy, search,
compute a mix), and an application without a screen whose instrumented tests call them. The `android`
part of CI builds both and runs the tests on each pull request that touches `core/` or `android/`.

| | |
|---|---|
| Built for | `aarch64-linux-android` (phones) and `x86_64-linux-android` (the emulator), API 28 and later |
| With | NDK 30.0.16248370, UniFFI 0.33, JNA 5.19.1, Android Gradle plugin 9.5.3 |
| Run on | the emulator of Android 15 (API 35), x86_64 |

## What worked

- **Search** finds `Forêt brûlée à Noël` from `foret brulee a noel`, among 40,000 invented tracks.
- **A mix** of 50 tracks has 50 different tracks. A folder without a copy is an error Kotlin can catch.
- **The library of a phone** runs too: the same tests passed with the `arm64-v8a` library, which this
  emulator translates.
- **The core's own tests**, all 207, passed on the emulator, as many as on Linux. They write the copy and its
  index, and synchronise with the fake server over HTTP. They ran from `adb shell`, not inside the application.
- **Memory pages of 16 KB**, which recent phones may have: the libraries are aligned for them.

The last three were done once, in [the run of the figures](https://github.com/KristenJestin/melodie/actions/runs/51663970466);
CI goes on running the instrumented tests with the x86_64 library.

## What had to change, and what to know

- `secret-service` is behind the feature `keyring` of `melodie-core`, on by default; `melodie-android` turns
  it off. It did not prevent the build: the core also compiled for Android with it. It has no use there,
  since Android has no Secret Service. What reads the keyring (`store::load_secret`, `state::open_client`…) does
  not exist without the feature, so **where the phone keeps its token is still to be written**.
- Android has no XDG folders: the application gives the core its folder.
- The Kotlin that UniFFI writes needs two libraries in the application: JNA, which carries a native library of
  its own, and `androidx.annotation`.
- `melodie-android` is not among the crates a bare `cargo build` builds, so that a release of the desktop
  programs builds what it did before.

## Figures

From [this run](https://github.com/KristenJestin/melodie/actions/runs/51663970466), on 40,000 invented tracks (4,000
albums, 2,000 artists). The Rust is a release build, the application a debug one. The times are taken in
Kotlin, the crossing included, 30 times each.

| Library | Size | Compressed (gzip) |
|---|---|---|
| `arm64-v8a` | 2.53 MB | 1.26 MB |
| `x86_64` | 2.56 MB | 1.33 MB |

JNA's own library adds 0.18 MB for a phone, 0.04 compressed
([measured in a later run](https://github.com/KristenJestin/melodie/actions/runs/51667654632)).

| x86_64 | First | Median | Slowest |
|---|---|---|---|
| Search, a whole title | 1.8 ms | 0.5 ms | 1.8 ms |
| Search, a word many names hold (`etoile`) | 26.6 ms | 36.3 ms | 172.1 ms |
| Search, two letters (`ri`) | 37.1 ms | 26.0 ms | 250.0 ms |
| Mix of 50, the library read again each time | 104.9 ms | 106.7 ms | 439.9 ms |

**These times are orders of magnitude only.** [Another run](https://github.com/KristenJestin/melodie/actions/runs/51669544689)
of the same code gave 0.3, 69.1, 15.8 and 49.1 ms at the median, in the same order: up to twice as much, or half.

Opening the copy took 1.0 ms. The desktop aims at a search under 30 ms: a common word is over it at the median
in both runs. Why, and why the slowest are so far from the median, was not looked into.

The translated `arm64-v8a` library took 7.5, 90.8, 62.2 and 119.5 ms at the median, in the same order. That
measures the translation more than the core.

## Not verified

- A real phone: its speed, its battery, its memory.
- An Android older than 15: the build accepts API 28, nothing ran there.
- The network from the application, HTTPS above all: the core's tests speak HTTP to a server on the device.
- Writing the copy from inside the application: there, it was only opened and read.
- An application built for release, with its code shrunk: JNA may need rules to be kept (supposed).
