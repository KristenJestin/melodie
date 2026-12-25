#!/usr/bin/env bash
# The tests of touched.sh, verdict.sh, crates.sh and tokio.sh, one per scenario. `verify` runs them before it judges.
#
#   .github/parts/test.sh
set -euo pipefail

here=$(cd "$(dirname "$0")" && pwd)
failed=0

# touches <scenario> <the parts expected, "everything", "everything and the flaws" or "nothing"> <path>...
touches() {
  local scenario=$1 expected=$2 json
  shift 2
  if [ "$#" -eq 0 ]; then
    json=$("$here/touched.sh" < /dev/null)
  else
    json=$(printf '%s\0' "$@" | "$here/touched.sh")
  fi
  case "$expected" in
    everything) expected=$(jq -r 'keys - ["dependencies"] | join(" ")' <<< "$json") ;;
    'everything and the flaws') expected=$(jq -r 'keys | join(" ")' <<< "$json") ;;
    nothing) expected='' ;;
  esac
  report "$scenario" "$expected" "$(jq -r '[to_entries[] | select(.value).key] | sort | join(" ")' <<< "$json")"
}

# judges <scenario> <green|red> <the parts as touched.sh gives them> <needs, without the job changes>
judges() {
  local needs got=green
  needs=$(jq -n --arg parts "$3" --argjson jobs "$4" '{changes: {result: "success", outputs: {parts: $parts}}} + $jobs')
  NEEDS=$needs "$here/verdict.sh" > /dev/null 2>&1 || got=red
  report "$1" "$2" "$got"
}

# covers <scenario> <green|red> <what the message names, if red> : judges the workspace in $tree
covers() {
  local said got=green
  said=$("$here/crates.sh" "$tree" 2>&1) || got=red
  if [ "$got" = red ] && [[ $said != *"$3"* ]]; then got="red without naming $3: $said"; fi
  report "$1" "$2" "$got"
}

# keeps_tokio <scenario> <green|red> <what the message names, if red> : judges the workspace in $tree
keeps_tokio() {
  local said got=green
  cargo generate-lockfile --offline --quiet --manifest-path "$tree/Cargo.toml"
  said=$("$here/tokio.sh" "$tree" 2>&1) || got=red
  if [ "$got" = red ] && [[ $said != *"$3: has tokio"* ]]; then got="red without naming $3: $said"; fi
  report "$1" "$2" "$got"
}

# crate <folder> <name>: an empty crate in $tree
crate() {
  mkdir -p "$tree/$1/src"
  : > "$tree/$1/src/lib.rs"
  printf '[package]\nname = "%s"\nedition = "2024"\n' "$2" > "$tree/$1/Cargo.toml"
}

report() {
  if [ "$2" = "$3" ]; then
    echo "ok: $1"
  else
    echo "FAILED: $1: expected '$2', got '$3'"
    failed=1
  fi
}

touches 'docs/ alone compiles nothing' nothing docs/product.md docs/window/home.jpg
touches 'the pages of the root compile nothing' nothing README.md AGENTS.md CLAUDE.md
touches 'core/ tests android, core, player and window' 'android core player window' core/src/db.rs
touches 'android/ alone tests only android' android android/app/build.gradle.kts android/bindings/src/lib.rs
touches 'desktop/window/ alone does not test the player' window desktop/window/src/main.rs
touches 'desktop/player/ alone does not test the window' player desktop/player/src/main.rs
touches 'server/ alone tests the server and its image' 'image server' server/src/main.rs
touches 'the description of the routes tests the client of the web too' 'image server web' server/openapi.json
touches 'what makes and starts the image tests it' image Dockerfile .dockerignore deploy/compose.yml
touches 'the page CI follows tests the image' image docs/server-install.md
touches 'docs/ beside a part tests the part' window docs/product.md desktop/window/src/main.rs
touches 'two parts are both tested' 'player window' desktop/window/src/main.rs desktop/player/src/main.rs
touches 'tools/ and dist/ test the player' player tools/package.sh dist/install.sh
touches 'what semantic-release reads tests the player' player package.json .releaserc.json
touches 'design/ alone tests the tokens' design design/tokens.json
touches 'the CSS written from the tokens tests them and the web' 'design image web' web/src/tokens.css
touches 'the theme written from the tokens tests them and the web' 'design image web' web/src/theme.css
touches 'web/ alone tests the web and the image that holds it' 'image web' web/src/main.tsx web/package.json
touches 'the policy of the pages tests the server too' 'image server web' web/policy.txt
touches 'the numbers of the mark test the web' 'design web' design/poses.json
touches 'the list of system libraries tests everything' everything tools/install-build-libraries.sh
touches 'Cargo.lock tests everything and asks for the flaws' 'everything and the flaws' Cargo.lock
touches 'the lockfile of the root asks for the flaws' 'dependencies player' package-lock.json
touches 'the lockfile of the web asks for the flaws' 'dependencies image web' web/package-lock.json
touches 'a flaw accepted for a time asks for the flaws alone' dependencies deny.toml osv-scanner.toml
touches 'the check of the flaws asks for them' 'everything and the flaws' .github/dependencies/check.sh
touches 'the root Cargo.toml tests everything' everything Cargo.toml
touches '.github/ tests everything' everything .github/workflows/window.yml
touches 'protocol/ tests everything' everything protocol/src/lib.rs
touches 'a path no rule names tests everything' everything something/new.txt
touches 'a path no rule names is not hidden by the others' everything docs/product.md something/new.txt desktop/window/src/main.rs
touches 'a name that only starts like a rule is unknown' everything docs.txt
touches 'a path with spaces and a line break is read whole' everything $'new\ndocs/a page.md'
touches 'no path known (a push, a release) tests everything, never the flaws' everything

both='{"core":true,"window":true}'
one='{"core":true,"window":false}'
judges 'every needed part is green' green "$both" '{"core":{"result":"success"},"window":{"result":"success"}}'
judges 'a part not needed is skipped' green "$one" '{"core":{"result":"success"},"window":{"result":"skipped"}}'
judges 'nothing is needed' green '{"core":false}' '{"core":{"result":"skipped"}}'
judges 'a needed part fails' red "$both" '{"core":{"result":"failure"},"window":{"result":"success"}}'
judges 'a needed part is cancelled or times out' red "$both" '{"core":{"result":"success"},"window":{"result":"cancelled"}}'
judges 'a needed part is skipped' red "$both" '{"core":{"result":"success"},"window":{"result":"skipped"}}'
judges 'a part not needed fails all the same' red "$one" '{"core":{"result":"success"},"window":{"result":"failure"}}'
judges 'the choice of the parts fails' red "$one" '{"core":{"result":"skipped"},"window":{"result":"skipped"},"changes":{"result":"failure","outputs":{}}}'
judges 'the choice of the parts is empty' red '' '{"core":{"result":"skipped"},"window":{"result":"skipped"}}'
judges 'a part has its list and verify does not wait for it' red "$one" '{"core":{"result":"success"}}'
judges 'a part has its job and no list' red '{"core":true}' '{"core":{"result":"success"},"web":{"result":"skipped"}}'

tree=$(mktemp -d)
trap 'rm -rf "$tree"' EXIT
mkdir -p "$tree/.github/parts" "$tree/.github/workflows"
crate core trial-core
printf '[workspace]\nresolver = "3"\nmembers = ["core"]\n' > "$tree/Cargo.toml"
echo 'core/' > "$tree/.github/parts/core.paths"
echo '      - run: cargo test -p trial-core --locked' > "$tree/.github/workflows/core.yml"
covers 'every crate has its part' green ''
crate server trial
printf '[workspace]\nresolver = "3"\nmembers = ["core", "server"]\n' > "$tree/Cargo.toml"
covers 'a crate is added without its part' red server/
echo 'server/' > "$tree/.github/parts/all.paths"
covers 'a crate is only in the list of what touches every part' red server/
echo 'server/' >> "$tree/.github/parts/core.paths"
covers 'a crate is in the list of a part whose job does not test it' red server/
echo 'server/' > "$tree/.github/parts/server.paths"
echo '      - run: cargo test -p trial --locked' > "$tree/.github/workflows/server.yml"
covers 'a crate is added with its part' green ''
printf '      - name: Test\n        run: cargo test -p trial --locked\n' > "$tree/.github/workflows/server.yml"
covers 'the step that tests a crate has a name' green ''
printf '      # - run: cargo test -p trial --locked\n        # run: cargo test -p trial\n' > "$tree/.github/workflows/server.yml"
covers 'the command that tests a crate is commented out' red server/
echo '      - run: cargo test -p other # not -p trial' > "$tree/.github/workflows/server.yml"
covers 'a crate is named in a comment after the command' red server/

crate outside/tokio tokio
crate outside/helper helper
crate server melodie-server
printf '[workspace]\nresolver = "3"\nmembers = ["core", "server"]\nexclude = ["outside"]\n' > "$tree/Cargo.toml"
printf '[dependencies]\ntokio.path = "../outside/tokio"\n' >> "$tree/server/Cargo.toml"
printf '[dependencies]\nhelper.path = "../outside/helper"\n' >> "$tree/core/Cargo.toml"
keeps_tokio 'only the server has tokio' green ''
printf '[dependencies]\ntokio.path = "../tokio"\n' >> "$tree/outside/helper/Cargo.toml"
keeps_tokio 'a crate has tokio through another' red trial-core
crate core melodie-desktop
keeps_tokio 'the window does not name tokio' green ''
printf '[dependencies]\ntokio.path = "../outside/tokio"\n' >> "$tree/core/Cargo.toml"
keeps_tokio 'the window names tokio' red melodie-desktop

exit "$failed"
