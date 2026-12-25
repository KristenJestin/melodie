#!/usr/bin/env bash
# Looks for known flaws in what the lockfiles name, and in Cargo.lock for licences AGPL-3.0-only cannot
# take. Prints a line of Markdown for each. What is accepted for a time is in deny.toml and in
# the osv-scanner.toml beside a JavaScript lockfile.
#
#   .github/dependencies/check.sh [<root of the repository>]
#
# 0: nothing found. 1: something found. 2: it could not look, which is never taken for "nothing found".
# Needs cargo-deny and osv-scanner in the PATH (install.sh). It installs no package: osv-scanner only reads
# the lockfiles, and cargo-deny asks cargo for the crates without building them.
set -euo pipefail

here=$(cd "$(dirname "$0")" && pwd)
cd "${1:-$here/../..}"
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

# unable <what> [<file>]: says why, and stops.
unable() {
  echo "Could not check: $1" >&2
  if [ "$#" -gt 1 ]; then cat "$2" >&2; fi
  exit 2
}

python3 "$here/accepted.py" deny.toml osv-scanner.toml web/osv-scanner.toml || unable 'an accepted flaw is not complete'

# The summary is the last thing cargo-deny writes: without it, it stopped before the end.
cargo-deny --locked --format json check advisories licenses 2> "$work/rust" || true
jq -es 'any(.[]; .type == "summary")' "$work/rust" > /dev/null 2>&1 || unable cargo-deny "$work/rust"
jq -r '
  select(.type == "diagnostic" and .fields.severity == "error").fields
  | (.graphs[0].Krate // {name: "?", version: ""}) as $crate
  | "- **\($crate.name) \($crate.version)** (Cargo.lock): " +
    if .advisory then
      "[\(.advisory.id)](https://rustsec.org/advisories/\(.advisory.id)), \(.advisory.title). " +
      ([.notes[]? | select(startswith("Solution: ")) | ltrimstr("Solution: ")] | first // "No fix is known.")
    elif .code == "rejected" then
      "its licence is not one deny.toml allows, \([.labels[].span] | first)."
    else
      "\(.code), \(.message)."
    end' "$work/rust" > "$work/found"

# It reads the osv-scanner.toml beside each lockfile, and that one alone.
code=0
osv-scanner scan source --format json \
  --lockfile package-lock.json --lockfile web/package-lock.json > "$work/js" 2> "$work/js.log" || code=$?
if [ "$code" -gt 1 ]; then unable osv-scanner "$work/js.log"; fi
jq -r --arg root "$PWD/" '
  .results[]? | (.source.path | ltrimstr($root)) as $lockfile
  | .packages[] | .package as $package | .vulnerabilities as $flaws
  | .groups[]? | .ids[0] as $id | ($flaws[] | select(.id == $id)) as $flaw
  | ([$flaw.affected[]? | select(.package.name == $package.name) | .ranges[]?.events[]?.fixed // empty] | unique | join(", ")) as $fixed
  | "- **\($package.name) \($package.version)** (\($lockfile)): [\($id)](https://osv.dev/\($id)), " +
    "\($flaw.summary // "no title"), gravity \(if (.max_severity // "") == "" then "unknown" else .max_severity end). " +
    if $fixed == "" then "No fix is known." else "Fixed in \($fixed)." end' "$work/js" >> "$work/found"
# Its verdict and what was read from it must agree.
if [ "$code" -eq 1 ] && ! grep -q 'https://osv.dev/' "$work/found"; then unable osv-scanner "$work/js.log"; fi

sort -u "$work/found"
if [ -s "$work/found" ]; then exit 1; fi
