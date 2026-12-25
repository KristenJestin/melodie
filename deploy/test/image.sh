#!/usr/bin/env bash
# Checks an image of the server by itself: started with an empty PostgreSQL, then looked into.
#
#   deploy/test/image.sh <image>
set -euo pipefail

image=$1
run=melodie-image-$$
work=$(mktemp -d)
failed=0

clean() {
  docker rm --force --volumes "$run-server" "$run-database" > /dev/null 2>&1 || true
  docker network rm "$run" > /dev/null 2>&1 || true
  rm -rf "$work"
}
trap clean EXIT

# report <scenario> <expected> <got>
report() {
  if [ "$2" = "$3" ]; then
    echo "ok: $1"
  else
    echo "FAILED: $1: expected '$2', got '$3'"
    failed=1
  fi
}

# inside <command>...: runs it in the image, in place of the server
inside() {
  docker run --rm --entrypoint "$1" "$image" "${@:2}" 2>&1
}

# readyz <the answer waited for>: the last answer, after 60 s at most
readyz() {
  local got address
  for _ in $(seq 60); do
    address=$(docker port "$run-server" 8080/tcp 2> /dev/null | head -n 1 || true)
    got=$(curl -s -o /dev/null -m 6 -w '%{http_code}' "http://$address/readyz" || true)
    if [ "$got" = "$1" ]; then break; fi
    sleep 1
  done
  echo "$got"
}

openssl rand -hex 32 > "$work/password"
chmod 755 "$work"
chmod 644 "$work/password"
docker network create "$run" > /dev/null
# The PostgreSQL of compose.yml.
docker run --detach --name "$run-database" --network "$run" --network-alias database \
  --volume "$work/password:/run/secrets/database-password:ro" \
  --env POSTGRES_USER=melodie --env POSTGRES_PASSWORD_FILE=/run/secrets/database-password \
  "$(awk '$1 == "image:" && $2 ~ /^postgres:/ { print $2 }' "$(dirname "$0")/../compose.yml")" > /dev/null
until docker exec "$run-database" pg_isready -q -h 127.0.0.1 -U melodie; do
  if [ "$SECONDS" -gt 120 ]; then echo 'PostgreSQL does not start' >&2; exit 1; fi
  sleep 1
done
docker run --detach --name "$run-server" --network "$run" --publish 127.0.0.1::8080 \
  --volume "$work/password:/run/secrets/database-password:ro" \
  --env MELODIE_DATABASE_URL=postgres://melodie@database/melodie \
  --env MELODIE_DATABASE_PASSWORD_FILE=/run/secrets/database-password \
  "$image" > /dev/null

report '/readyz answers with an empty PostgreSQL' 200 "$(readyz 200)"
pages=http://$(docker port "$run-server" 8080/tcp | head -n 1)
report 'a page asked by its address opens' '200 text/html; charset=utf-8' "$(curl -s -o "$work/page" -w '%{http_code} %{content_type}' "$pages/any/page")"
for file in $(grep -oE '/(assets/[^"]+|theme\.js)' "$work/page"); do
  report "the page finds $file" 200 "$(curl -s -o /dev/null -w '%{http_code}' "$pages$file")"
done
report 'an unknown address of the API is an error' '404 application/problem+json' "$(curl -s -o /dev/null -w '%{http_code} %{content_type}' "$pages/v1/unknown")"
docker stop "$run-database" > /dev/null
report '/readyz says when PostgreSQL is gone' 503 "$(readyz 503)"
docker logs "$run-server"

report 'the server runs as an ordinary user' ordinary "$([ "$(inside id -u)" -ge 1000 ] && echo ordinary || echo "$(inside id)")"
report 'the folder /music of the image cannot be written' refused "$(inside touch /music/new > /dev/null && echo written || echo refused)"
report 'the folder /cache can be written' written "$(inside touch /cache/new > /dev/null && echo written || echo refused)"
report 'ffmpeg runs' 'ffmpeg version' "$(inside ffmpeg -version | head -n 1 | cut -d ' ' -f 1,2)"
# shellcheck disable=SC2016
report 'there is no build tool' '' "$(inside sh -c 'for tool in node npm cargo rustc cc gcc g++ clang c++ ld as make cmake ninja pkg-config git; do command -v "$tool"; done; true')"

echo "size: $(($(docker image inspect --format '{{.Size}}' "$image") / 1000000)) MB, $(($(docker save "$image" | gzip | wc -c) / 1000000)) MB compressed"
exit "$failed"
