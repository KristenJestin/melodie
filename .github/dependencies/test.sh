#!/usr/bin/env bash
# The tests of check.sh and issue.sh, one per scenario: flaws planted in a small repository made here, looked
# for in the real lists, and an answer of GitHub that is made up. Needs cargo-deny and osv-scanner in the PATH.
#
#   .github/dependencies/test.sh
set -euo pipefail

here=$(cd "$(dirname "$0")" && pwd)
tree=$(mktemp -d)
trap 'rm -rf "$tree"' EXIT
failed=0

# report <scenario> <expected> <got>
report() {
  if [ "$2" = "$3" ]; then
    echo "ok: $1"
  else
    echo "FAILED: $1: expected '$2', got '$3'"
    failed=1
  fi
}

# checks <scenario> <exit code expected> [<what the output names>]
checks() {
  local said code=0
  said=$("$here/check.sh" "$tree/repo" 2>&1) || code=$?
  if [[ $said != *"${3:-}"* ]]; then code="$code without naming $3: $said"; fi
  report "$1" "$2" "$code"
}

# sound: a repository whose dependencies have nothing against them.
sound() {
  rm -rf "$tree/repo"
  mkdir -p "$tree/repo/src" "$tree/repo/web"
  cp "$here/../../deny.toml" "$here/../../osv-scanner.toml" "$tree/repo/"
  : > "$tree/repo/src/lib.rs"
  printf '[package]\nname = "planted"\nversion = "0.0.0"\nedition = "2024"\nlicense = "AGPL-3.0-only"\n\n[dependencies]\n' > "$tree/repo/Cargo.toml"
  lock_rust
  package isexe 4.0.0 "$tree/repo/package-lock.json"
  package isexe 4.0.0 "$tree/repo/web/package-lock.json"
}

lock_rust() { cargo generate-lockfile --quiet --manifest-path "$tree/repo/Cargo.toml"; }

# package <name> <version> <lockfile>: a lockfile that names one package
package() {
  jq -n --arg name "$1" --arg version "$2" '{
    name: "planted", version: "0.0.0", lockfileVersion: 3, packages: {
      "": {name: "planted", version: "0.0.0", dependencies: {($name): $version}},
      "node_modules/\($name)": {version: $version,
        resolved: "https://registry.npmjs.org/\($name)/-/\($name)-\($version).tgz"}}}' > "$3"
}

flawed_crate() {
  echo 'smallvec = "=1.6.0"' >> "$tree/repo/Cargo.toml"
  lock_rust
}

# accept_crate <the fields after the id>
accept_crate() {
  printf '[advisories]\nignore = [{ id = "RUSTSEC-2021-0003"%s }]\n\n[licenses]\nallow = ["AGPL-3.0-only", "MIT"]\n' "$1" > "$tree/repo/deny.toml"
}

# accept_package <the lines after the id>
accept_package() {
  printf '[[IgnoredVulns]]\nid = "GHSA-xvch-5gv4-984h"\n%b\n' "$1" > "$tree/repo/web/osv-scanner.toml"
}

sound
checks 'dependencies with nothing against them pass' 0

flawed_crate
checks 'a crate with a known flaw is refused and named' 1 '**smallvec 1.6.0** (Cargo.lock): [RUSTSEC-2021-0003]'
accept_crate ', reason = "a test", expiry = "2999-01-01"'
checks 'a crate accepted until a date to come passes' 0
accept_crate ', reason = "a test", expiry = "2022-01-01"'
checks 'a crate accepted until a date that has passed is refused' 1 RUSTSEC-2021-0003
accept_crate ', reason = "a test"'
checks 'a crate accepted without a date is refused' 2 RUSTSEC-2021-0003
accept_crate ', expiry = "2999-01-01"'
checks 'a crate accepted without a reason is refused' 2 RUSTSEC-2021-0003

sound
package minimist 1.2.5 "$tree/repo/web/package-lock.json"
checks 'a JavaScript package with a known flaw is refused and named' 1 '**minimist 1.2.5** (web/package-lock.json): [GHSA-xvch-5gv4-984h]'
accept_package 'reason = "a test"\neffectiveUntil = 2999-01-01'
checks 'a JavaScript package accepted until a date to come passes' 0
accept_package 'reason = "a test"\neffectiveUntil = 2022-01-01'
checks 'a JavaScript package accepted until a date that has passed is refused' 1 GHSA-xvch-5gv4-984h
accept_package 'reason = "a test"'
checks 'a JavaScript package accepted without a date is refused' 2 GHSA-xvch-5gv4-984h

sound
package minimist 1.2.5 "$tree/repo/package-lock.json"
checks 'the lockfile of the root is read too' 1 '**minimist 1.2.5** (package-lock.json)'
accept_package 'reason = "a test"\neffectiveUntil = 2999-01-01'
checks 'a package accepted in the web is not accepted in the root' 1 '**minimist 1.2.5** (package-lock.json)'

sound
mkdir -p "$tree/repo/other/src"
: > "$tree/repo/other/src/lib.rs"
printf '[package]\nname = "other"\nversion = "1.0.0"\nedition = "2024"\nlicense = "GPL-2.0-only"\n' > "$tree/repo/other/Cargo.toml"
echo 'other = { path = "other" }' >> "$tree/repo/Cargo.toml"
lock_rust
checks 'a licence AGPL-3.0-only cannot take is refused and named' 1 '**other 1.0.0** (Cargo.lock): its licence is not one deny.toml allows, GPL-2.0-only'

sound
rm "$tree/repo/Cargo.lock"
checks 'a crate list that cannot be read is not taken for a sound one' 2 cargo-deny
sound
echo 'not json' > "$tree/repo/package-lock.json"
checks 'a lockfile that cannot be read is not taken for a sound one' 2 osv-scanner

# A GitHub with its issues in a file: it answers the four calls of issue.sh, and refuses any other.
mkdir "$tree/bin"
cat > "$tree/bin/gh" << 'FAKE'
#!/usr/bin/env bash
set -euo pipefail
declare -A field=()
labels='[]' method=GET path=''
shift
while [ "$#" -gt 0 ]; do
  case "$1" in
    --method) method=$2; shift 2 ;;
    -f | -F)
      if [ "$method" = GET ]; then method=POST; fi
      if [[ $2 == 'labels[]='* ]]; then labels=$(jq -c --arg l "${2#*=}" '. + [$l]' <<< "$labels"); else field[${2%%=*}]=${2#*=}; fi
      shift 2 ;;
    *) path=$1; shift ;;
  esac
done
change() { jq "$@" "$ISSUES" > "$ISSUES.new" && mv "$ISSUES.new" "$ISSUES"; }
case "$method $path" in
  'GET repos/o/r/issues?state=open&creator=github-actions%5Bbot%5D&per_page=100')
    jq '[.[] | select(.state == "open" and .user == "github-actions[bot]")]' "$ISSUES" ;;
  'GET repos/o/r/milestones?per_page=100') echo '[{"number": 3, "title": "v1"}, {"number": 16, "title": "Feedback"}]' ;;
  'POST repos/o/r/issues')
    change --arg title "${field[title]}" --arg body "${field[body]}" --argjson milestone "${field[milestone]}" --argjson labels "$labels" \
      '. + [{number: (length + 1), state: "open", user: "github-actions[bot]", $title, $body, $milestone, $labels}]'
    jq '.[-1]' "$ISSUES" ;;
  'PATCH repos/o/r/issues/'*)
    change --argjson n "${path##*/}" --arg body "${field[body]:-}" --arg state "${field[state]:-}" \
      'map(if .number == $n then (if $body != "" then .body = $body else . end) | (if $state != "" then .state = $state else . end) else . end)' ;;
  'POST repos/o/r/issues/'*/comments) ;;
  *) echo "not expected: $method $path" >&2; exit 1 ;;
esac
FAKE
chmod +x "$tree/bin/gh"
export ISSUES="$tree/issues.json"
# Someone else's issue with the same title: never touched.
echo '[{"number": 1, "state": "open", "user": "someone", "title": "ci(repo): known flaws in the dependencies", "body": "theirs"}]' > "$ISSUES"

# writes <what check.sh found> <run>
writes() { PATH="$tree/bin:$PATH" GITHUB_REPOSITORY=o/r RUN_URL="$2" "$here/issue.sh" <<< "$1"; }

report 'nothing found opens no issue' 'no flaw, no issue' "$(writes '' run-1)"
report 'a flaw found opens an issue' 'opened #2' "$(writes '- flaw one' run-2)"
report 'it is in Feedback, with its two labels' '16 type:debt area:repo' "$(jq -r '.[1] | "\(.milestone) \(.labels | join(" "))"' "$ISSUES")"
report 'the next run updates the same one' 'updated #2' "$(writes '- flaw two' run-3)"
report 'it holds what the last run found' 'true false true' \
  "$(jq -r '.[1].body | "\(contains("- flaw two")) \(contains("- flaw one")) \(contains("run-3"))"' "$ISSUES")"
report 'no flaw left closes it' 'closed #2 closed' "$(writes '' run-4) $(jq -r '.[1].state' "$ISSUES")"
report 'a flaw after that opens a new one' 'opened #3' "$(writes '- flaw three' run-5)"
report 'the issue of someone else is not touched' 'open theirs' "$(jq -r '.[0] | "\(.state) \(.body)"' "$ISSUES")"

exit "$failed"
