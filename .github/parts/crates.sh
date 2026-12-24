#!/usr/bin/env bash
# Red when a crate of the workspace is tested by no part. The parts test their crates by name, so
# that crate would be tested nowhere and nobody would see it. A crate is covered by a part that has
# its folder in `<part>.paths` and runs `cargo test -p <its name>` in `<part>.yml`.
#
#   .github/parts/crates.sh [<root of the repository>]
set -euo pipefail

root=$(cd "${1:-$(dirname "$0")/../..}" && pwd -P)

# covered <folder> <name>: does a part test this crate?
covered() {
  local list part
  for list in "$root"/.github/parts/*.paths; do
    part=$(basename "$list" .paths)
    case "$part" in all | none) continue ;; esac
    if grep -qxF -- "$1" "$list" &&
      grep -qE -- "^ *((- )?run: )?cargo test( [^#]*)? -p $2( |\$)" "$root/.github/workflows/$part.yml"; then
      return 0
    fi
  done
  return 1
}

crates=$(cargo metadata --no-deps --format-version 1 --manifest-path "$root/Cargo.toml" |
  jq -r --arg root "$root/" '.packages[] | "\(.manifest_path | ltrimstr($root) | rtrimstr("Cargo.toml")) \(.name)"')

failed=0
while read -r folder name; do
  if covered "$folder" "$name"; then
    echo "ok: $folder"
  else
    echo "$folder: no part tests the crate $name (its folder in .github/parts/<part>.paths, \`cargo test -p $name\` in .github/workflows/<part>.yml)" >&2
    failed=1
  fi
done <<< "$crates"
exit "$failed"
