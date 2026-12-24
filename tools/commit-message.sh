#!/usr/bin/env bash
# Checks the Angular commit convention (see AGENTS.md, Git and pull requests).
#   tools/commit-message.sh <file>             one message (the commit-msg hook, a PR title)
#   tools/commit-message.sh --range <a..b|sha> every commit of a range
set -euo pipefail

TYPES='feat|fix|refactor|test|docs|chore|build|ci|perf'
PATTERN="^($TYPES)\([a-z0-9-]+\): ([^A-Z.]|[^A-Z].*[^.])$"
# The usual short form of a breaking change: semantic-release does not read it, and skips the commit.
BANG='^[a-z]+(\([^)]*\))?!:'

check() { # <subject> <where>
  local subject=$1 where=$2
  case "$subject" in Merge\ *|Revert\ *|fixup!*|squash!*) return 0 ;; esac
  if [[ $subject =~ $BANG ]]; then
    echo "$where: \"$subject\" has a ! that no release reads: write a plain <type>(<scope>): <subject>, and a \"BREAKING CHANGE: <what breaks>\" footer in the body (for a pull request, the body of its squash commit)" >&2
    return 1
  fi
  if ! [[ $subject =~ $PATTERN ]]; then
    echo "$where: \"$subject\" is not <type>(<scope>): <subject> (types: ${TYPES//|/, }; scope required; lowercase start; no final period)" >&2
    return 1
  fi
  if [ "${#subject}" -gt 72 ]; then
    echo "$where: subject is ${#subject} characters, 72 at most" >&2
    return 1
  fi
}

if [ "${1:-}" = "--range" ]; then
  status=0
  while read -r sha; do
    check "$(git log -1 --format=%s "$sha")" "${sha:0:8}" || status=1
  done < <(git rev-list "$2")
  exit $status
fi

check "$(grep -v '^#' "$1" | head -1)" "${1##*/}"
