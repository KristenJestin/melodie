#!/usr/bin/env bash
# Red when tokio reaches a crate that does not have the right to it (AGENTS.md, Code style). Only the
# server names it. The window has it through its toolkit, since before there was a server; no other
# crate has it, not even through another.
#
#   .github/parts/tokio.sh [<root of the repository>]
set -euo pipefail

cd "${1:-$(dirname "$0")/../..}"

failed=0
crates=$(cargo metadata --no-deps --format-version 1 |
  jq -r '.packages[] | "\(.name) \(any(.dependencies[]; .name == "tokio"))"')
while read -r name direct; do
  if [ "$name" = melodie-server ]; then continue; fi
  found=''
  if [ "$name" != melodie-desktop ]; then
    # Apart from the search: a tree that cannot be made is an error, not a crate without tokio.
    tree=$(cargo tree --locked -p "$name" --target all -e normal,build,dev --prefix none)
    found=$(grep '^tokio v' <<< "$tree" || true)
  fi
  if [ "$direct" = true ] || [ -n "$found" ]; then
    echo "$name: has tokio, which only the server may have (cargo tree -p $name --target all -i tokio)" >&2
    failed=1
  else
    echo "ok: $name"
  fi
done <<< "$crates"
exit "$failed"
