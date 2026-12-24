#!/usr/bin/env bash
# The verdict of `verify`: red unless every part that touched.sh asked for succeeded. NEEDS is the
# `needs` context of the job, as JSON: `changes`, whose output `parts` is what touched.sh printed,
# and one job per part, named like the part.
#
# A skipped job is accepted only when its part was not asked for. The parts and the jobs must also
# be the same: a part that `verify` does not wait for could fail unseen, and a job without a list of
# paths would never run.
set -euo pipefail

problems=$(jq -r '
  if .changes.result != "success" then "changes: \(.changes.result)"
  else
    (.changes.outputs.parts | fromjson) as $asked
    | del(.changes) as $jobs
    | ($asked + $jobs | keys[]) as $part
    | $jobs[$part].result as $result
    | if $asked[$part] == null then "\($part): no .github/parts/\($part).paths"
      elif $result == null then "\($part): verify does not wait for it (its needs, in ci.yml)"
      elif $result == "success" or ($result == "skipped" and $asked[$part] == false) then empty
      else "\($part): \($result)"
      end
  end' <<< "$NEEDS")

jq -r 'to_entries[] | "\(.key): \(.value.result)"' <<< "$NEEDS"
if [ -n "$problems" ]; then
  printf '\nNot green:\n%s\n' "$problems" >&2
  exit 1
fi
