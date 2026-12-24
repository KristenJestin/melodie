#!/bin/sh
# The version of the beta of a workflow run: the version semantic-release would release if `dev`
# (the commit checked out) were merged into `main` now, as a pre-release numbered by the run
# (`2.0.0-beta.21`). When the merge would release nothing, the patch after the last release of
# `main`, so that the beta still sorts after it.
#
#   tools/beta-version.sh <run>
#
# Needs `origin/main`, the `v*` tags, and `npm ci --ignore-scripts` done once in this repository.
set -eu

case "${1:-}" in
  '' | *[!0-9]* | 0) echo "usage: tools/beta-version.sh <run>  (a positive integer)" >&2; exit 2 ;;
esac

tools=$(cd "$(dirname "$0")" && pwd)
[ -d "$tools/../node_modules/semantic-release" ] || { echo "semantic-release is missing: run npm ci --ignore-scripts" >&2; exit 1; }

# A release is tagged on its merge commit, on `main` alone: run on `dev`, semantic-release would not
# find the last one. So the merge is made here, in a temporary repository which is the only remote
# semantic-release sees.
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
export GIT_AUTHOR_NAME=beta GIT_AUTHOR_EMAIL=beta@example.invalid
export GIT_COMMITTER_NAME=beta GIT_COMMITTER_EMAIL=beta@example.invalid
merge=$(git commit-tree 'HEAD^{tree}' -p refs/remotes/origin/main -p HEAD -m 'Merge dev')
git init -q --bare -b main "$work/origin.git"
git push -q "$work/origin.git" "$merge:refs/heads/main" 'refs/tags/v*:refs/tags/v*'
git clone -q "$work/origin.git" "$work/main"

# Without the variables of the CI, which name the branch and the event of the workflow.
version=$(cd "$work/main" && env -i PATH="$PATH" HOME="$HOME" node "$tools/next-version.mjs")
if [ -z "$version" ]; then
  last=$(git tag --merged refs/remotes/origin/main --list 'v*' | grep -E '^v[0-9]+\.[0-9]+\.[0-9]+$' | sort -V | tail -n 1)
  last=${last#v}
  version=${last%.*}.$((${last##*.} + 1))
fi
echo "$version-beta.$1"
