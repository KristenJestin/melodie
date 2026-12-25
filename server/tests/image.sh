#!/usr/bin/env bash
# Checks the hashes of the sounds in an image of the server, with its own ffmpeg: what this program writes changes
# from one version to the other, and the tests of `scan.rs` run with another one.
#
#   server/tests/image.sh <image>
set -euo pipefail

image=$1
run=melodie-sounds-$$
work=$(mktemp -d)

clean() {
  docker rm --force --volumes "$run-server" "$run-database" > /dev/null 2>&1 || true
  docker network rm "$run" > /dev/null 2>&1 || true
  rm -rf "$work"
}
trap clean EXIT

# sound <name> <frequency> <gain>
sound() {
  docker run --rm --entrypoint ffmpeg --user "$(id -u):$(id -g)" --volume "$work/music:/made" "$image" \
    -nostdin -v error -f lavfi -i "sine=frequency=$2:duration=1" \
    -metadata "title=$1" -metadata "REPLAYGAIN_TRACK_GAIN=$3 dB" "/made/$1.flac"
}

ask() {
  docker exec "$run-database" psql -U melodie -tAc "$1"
}

mkdir "$work/music"
openssl rand -hex 32 > "$work/password"
chmod 755 "$work" "$work/music"
chmod 644 "$work/password"
sound one 440 -6.50
sound two 880 -6.50
sound one-again 440 -3.25

docker network create "$run" > /dev/null
# The PostgreSQL of compose.yml.
docker run --detach --name "$run-database" --network "$run" --network-alias database \
  --volume "$work/password:/run/secrets/database-password:ro" \
  --env POSTGRES_USER=melodie --env POSTGRES_PASSWORD_FILE=/run/secrets/database-password \
  "$(awk '$1 == "image:" && $2 ~ /^postgres:/ { print $2 }' "$(dirname "$0")/../../deploy/compose.yml")" > /dev/null
until docker exec "$run-database" pg_isready -q -h 127.0.0.1 -U melodie; do
  if [ "$SECONDS" -gt 120 ]; then echo 'PostgreSQL does not start' >&2; exit 1; fi
  sleep 1
done
docker run --detach --name "$run-server" --network "$run" \
  --volume "$work/password:/run/secrets/database-password:ro" --volume "$work/music:/music:ro" \
  --env MELODIE_DATABASE_URL=postgres://melodie@database/melodie \
  --env MELODIE_DATABASE_PASSWORD_FILE=/run/secrets/database-password \
  --env MELODIE_MUSIC=/music \
  "$image" > /dev/null

for _ in $(seq 60); do
  if [ "$(ask 'select count(hash_method) from files' 2> /dev/null)" = 3 ]; then break; fi
  sleep 1
done
got=$(ask "select string_agg(convert_from(path, 'UTF8') || ' ' || coalesce(audio_hash, hash_problem, 'nothing'), E'\n' order by path) from files")
echo "$got"
hash() { echo "$got" | awk -v name="$1.flac" '$1 == name && length($2) == 64 { print $2 }'; }

failed=0
if [ -z "$(hash one)" ] || [ -z "$(hash two)" ] || [ "$(hash one)" = "$(hash two)" ]; then
  echo 'FAILED: two sounds with the same ReplayGain have their own hashes'
  failed=1
fi
if [ "$(hash one)" != "$(hash one-again)" ]; then
  echo 'FAILED: a sound whose ReplayGain changes keeps its hash'
  failed=1
fi
if [ "$failed" = 0 ]; then
  echo 'ok: the hashes are those of the sounds, whatever their ReplayGain'
else
  docker logs "$run-server"
fi
exit "$failed"
