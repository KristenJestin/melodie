#!/usr/bin/env bash
# Decides which parts of the product a change touches. Reads the paths changed, each ended by a NUL
# (`git diff --name-only --no-renames -z`), and prints every part with true or false, as JSON:
#
#   {"core":false,"player":false,"window":true}
#
# A part is a file `<part>.paths` beside this script: the paths that touch it, one per line, a folder
# (all it holds) when the line ends with `/`, else one file. Two of them are not parts: a path of
# `all.paths` touches every part, a path of `none.paths` touches none by itself. When in doubt
# everything is built: a path no list names touches every part, and so does a change without a path.
#
# A part whose file is `<part>.only` is touched by its own paths alone, never by "every part".
set -euo pipefail

cd "$(dirname "$0")"

# names <list> <path>: is this path in this list?
names() {
  local rule
  while IFS= read -r rule || [ -n "$rule" ]; do
    case "$rule" in
      '' | '#'*) ;;
      */) if [[ $2 == "$rule"* ]]; then return 0; fi ;;
      *) if [[ $2 == "$rule" ]]; then return 0; fi ;;
    esac
  done < "$1"
  return 1
}

parts=()
for list in *.paths *.only; do
  case "$list" in all.paths | none.paths) ;; *) parts+=("$list") ;; esac
done

declare -A touched=()
paths=0
everything=false
while IFS= read -r -d '' path; do
  paths=$((paths + 1))
  known=false
  if names none.paths "$path"; then known=true; fi
  for part in "${parts[@]}"; do
    if names "$part" "$path"; then known=true touched[$part]=true; fi
  done
  if names all.paths "$path" || ! $known; then everything=true; fi
done
if [ "$paths" -eq 0 ]; then everything=true; fi

for part in "${parts[@]}"; do
  if $everything && [[ $part == *.paths ]]; then touched[$part]=true; fi
  printf '%s %s\n' "${part%.*}" "${touched[$part]:-false}"
done | jq -Rnc '[inputs | split(" ") | {(.[0]): (.[1] == "true")}] | add'
