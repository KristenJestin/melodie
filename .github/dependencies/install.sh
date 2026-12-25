#!/usr/bin/env bash
# Puts the two tools of check.sh in a folder: the binaries their projects publish, at one version, refused
# when they are not the file that was read when the version was chosen.
#
#   .github/dependencies/install.sh <folder>
set -euo pipefail

mkdir -p "$1"
cd "$1"

# get <url> <sha256> <file>
get() {
  curl --fail --silent --show-error --location --retry 3 --output "$3" "$1"
  echo "$2  $3" | sha256sum --check --quiet
}

deny=cargo-deny-0.22.3-x86_64-unknown-linux-musl
get "https://github.com/EmbarkStudios/cargo-deny/releases/download/0.22.3/$deny.tar.gz" \
  f035cdae94653ba549241b4ef9e442b35649e9f7f5c1ee462381571763a9ff8c cargo-deny.tar.gz
tar -xzf cargo-deny.tar.gz --strip-components=1 "$deny/cargo-deny"

get https://github.com/google/osv-scanner/releases/download/v2.8.1/osv-scanner_linux_amd64 \
  57f5f728d1d2e5fe74c38e9e900d3ce707316b206360cfc3a798eb997d183b1f osv-scanner
chmod +x osv-scanner
