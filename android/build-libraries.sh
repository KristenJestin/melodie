#!/usr/bin/env bash
# Builds what the Gradle project of `android/` takes from Rust, into target/android:
#
#   jniLibs/<abi>/libmelodie_android.so   the core, for a phone and for an emulator
#   kotlin/                               its Kotlin side, written by UniFFI
#   assets/library.db                     the invented copy of 40,000 tracks of the tests
#
# Needs the Rust targets of the two ABIs, and the NDK in ANDROID_NDK_LATEST_HOME (the name GitHub's
# runners give it).
set -euo pipefail

cd "$(dirname "$0")/.."
api=28 # minSdk, in app/build.gradle.kts
bin="$ANDROID_NDK_LATEST_HOME/toolchains/llvm/prebuilt/linux-x86_64/bin"
out=target/android
rm -rf "$out"
mkdir -p "$out/kotlin" "$out/assets"

# library <Rust target> <ABI>
library() {
  local name=${1//-/_} clang="$bin/$1$api-clang"
  env "CC_$name=$clang" "AR_$name=$bin/llvm-ar" "CARGO_TARGET_${name^^}_LINKER=$clang" \
    CARGO_PROFILE_RELEASE_STRIP=symbols \
    cargo build -p melodie-android --lib --release --locked --target "$1"
  mkdir -p "$out/jniLibs/$2"
  cp "target/$1/release/libmelodie_android.so" "$out/jniLibs/$2/"
}
library aarch64-linux-android arm64-v8a
library x86_64-linux-android x86_64

# UniFFI reads the functions in a library that is not stripped: the one of this computer.
cargo build -p melodie-android --lib --locked
cargo run -p melodie-android --features bindgen --bin uniffi-bindgen --locked -- \
  generate target/debug/libmelodie_android.so --language kotlin --out-dir "$out/kotlin" --no-format

cargo run -p melodie-android --example invented_copy --release --locked -- "$out/assets/library.db"
