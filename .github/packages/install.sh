#!/usr/bin/env bash
# Installs Ubuntu packages on a runner. Every job that needs some calls this, with the arguments of
# `apt-get install`:
#
#   .github/packages/install.sh [option]... <package>...
#
# The runner lists several mirrors, the nearest first, and apt goes to the next one on an error only: a
# mirror that answers slowly is kept to the end, over 15 minutes for 112 MB. So the first one has a
# limit, then is taken out of the list. What it gave is kept: the next one gives the rest.
set -euo pipefail

mirrors=/etc/apt/apt-mirrors.txt
# In seconds. The longest list takes less than 40 with a mirror that is well, its installation included.
limit=120
# TRIAL, taken out before the merge: the first mirror gives 300 kB/s, as in the runs that failed.
echo 'Acquire::http::Dl-Limit "300";' | sudo tee /etc/apt/apt.conf.d/99-trial

# download <seconds, 0 for no limit> <argument of apt-get install>...
download() {
  # shellcheck disable=SC2016
  sudo timeout --kill-after=10 "$1" sh -c 'apt-get update && apt-get install -y --download-only "$@"' sh "${@:2}"
}

if ! download "$limit" "$@"; then
  echo "::warning::The packages were not downloaded within $limit s, or not found: trying again without the first mirror."
  sudo sed -i '/priority:1$/d' "$mirrors"
  cat "$mirrors"
  sudo rm /etc/apt/apt.conf.d/99-trial
  # The step has its own limit.
  download 0 "$@"
fi
sudo apt-get install -y "$@"
