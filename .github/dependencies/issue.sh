#!/usr/bin/env bash
# Keeps one issue about the known flaws, in the milestone Feedback: opened when there are some, updated while
# there are, closed when there are none left. Reads what check.sh printed.
#
#   GH_TOKEN=… GITHUB_REPOSITORY=owner/name RUN_URL=… .github/dependencies/issue.sh < found.md
set -euo pipefail

title='ci(repo): known flaws in the dependencies'
issues="repos/$GITHUB_REPOSITORY/issues"
found=$(cat)

# Its own only: the repository is public, and anyone can open an issue with this title.
number=$(gh api "$issues?state=open&creator=github-actions%5Bbot%5D&per_page=100" |
  jq -r --arg title "$title" '[.[] | select(.title == $title and .pull_request == null).number][0] // empty')

if [ -z "$found" ]; then
  if [ -n "$number" ]; then
    gh api "$issues/$number/comments" -f body="None is left: $RUN_URL" > /dev/null
    gh api --method PATCH "$issues/$number" -f state=closed > /dev/null
    echo "closed #$number"
  else
    echo 'no flaw, no issue'
  fi
  exit
fi

body="## What

These dependencies of \`dev\` have a known flaw, or a licence \`AGPL-3.0-only\` cannot take. Each is updated, or accepted for a time with its reason and an end date.

$found

The weekly run keeps this list up to date, and closes the issue when nothing is left. Last run: $RUN_URL

## Where

The lockfile named on each line; \`deny.toml\` (Rust) and \`osv-scanner.toml\` (JavaScript) to accept a flaw for a time.

## How to verify

The check \`dependencies\` of the pull request is green, and the next weekly run closes this issue.

## Waits on

Nothing.

## Base branch

\`dev\`"

if [ -n "$number" ]; then
  gh api --method PATCH "$issues/$number" -f body="$body" > /dev/null
  echo "updated #$number"
else
  milestone=$(gh api "repos/$GITHUB_REPOSITORY/milestones?per_page=100" | jq -r '.[] | select(.title == "Feedback").number')
  number=$(gh api "$issues" -f title="$title" -f body="$body" -F milestone="$milestone" \
    -f 'labels[]=type:debt' -f 'labels[]=area:repo' | jq -r .number)
  echo "opened #$number"
fi
