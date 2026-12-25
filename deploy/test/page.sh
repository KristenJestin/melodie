#!/usr/bin/env bash
# Follows docs/server-install.md line by line: every block marked `sh` is run, in order, in one shell.
# Then checks what the page promises. It writes in /etc/hosts and in the settings of Docker, and takes
# the port 443: for the machine of a CI run, thrown away afterwards, never for another.
#
#   deploy/test/page.sh <version of the image> [<address of the folder deploy/>]
#
# Without an address, the files are those of this copy of the repository.
set -euo pipefail

if [ "${CI:-}" != true ]; then
  echo 'page.sh changes the machine it runs on: CI only' >&2
  exit 1
fi

root=$(cd "$(dirname "$0")/../.." && pwd)
page=$root/docs/server-install.md
work=$(mktemp -d)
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

# replace <what the page says> <what this machine needs>: red when the page no longer says it
replace() {
  if ! grep -qF -- "$1" "$work/steps.sh"; then
    echo "the page no longer holds: $1" >&2
    exit 1
  fi
  sed -i "s|$1|$2|" "$work/steps.sh"
}

awk '/^```sh$/ { on = 1; next } /^```$/ { on = 0 } on' "$page" > "$work/steps.sh"
replace 'https://raw.githubusercontent.com/KristenJestin/melodie/dev/deploy' "${2:-file://$root/deploy}"
# A short outage of the site (503) is asked again, for half a minute at most. A file that is missing is not.
replace 'curl -fsSO' 'curl --retry 5 -fsSO'
replace 192.0.2.10 127.0.0.1
replace MELODIE_VERSION=beta "MELODIE_VERSION=$1"

# The music of the page. Everybody may write in it: only the container is there to refuse.
sudo mkdir -p /srv/music
sudo chmod 777 /srv/music
echo invented > /srv/music/track.flac
docker run --rm --volume /srv/music:/new --entrypoint ffmpeg "ghcr.io/kristenjestin/melodie-server:$1" \
  -v error -f lavfi -i sine=duration=1 -metadata title=Invented /new/sound.flac

# Some runners of GitHub have a program of their own on 127.0.0.2:443 (`egress-outbound-proxy`), which is not
# ours to stop. Docker takes the ports of the page on every address, that one too: here it takes them on
# 127.0.0.1 alone, the address of both names below. The compose file stays as it is.
{ sudo cat /etc/docker/daemon.json 2> /dev/null || echo '{}'; } |
  jq '."default-network-opts".bridge."com.docker.network.bridge.host_binding_ipv4" = "127.0.0.1"' > "$work/daemon.json"
sudo install -D -m 644 "$work/daemon.json" /etc/docker/daemon.json
sudo systemctl restart docker

# Every machine gets such a neighbour, so that the check does not depend on the runner received.
sudo python3 -m http.server 443 --bind 127.0.0.2 > /dev/null 2>&1 &
until sudo ss -Htln 'sport = :443' | grep -q .; do
  if [ "$SECONDS" -gt 60 ]; then echo 'nothing listens on 127.0.0.2:443' >&2; exit 1; fi
  sleep 1
done

export COMPOSE_PROGRESS=quiet
# `-v` and not `-x`: the lines as they are written, without what they generate.
# With the strictest umask: what a container has to read, the page has to open.
cd "$work"
if ! (umask 077 && bash -euvo pipefail steps.sh) 2>&1 | tee "$work/output"; then
  echo 'FAILED: a line of the page'
  if grep -q 'address already in use' "$work/output"; then
    sudo ss -Htanp 'sport = :443' | sed 's/^/FAILED: the port 443 is held: /'
  fi
  cd "$work/melodie" && docker compose ps --all && docker compose logs --tail 60
  exit 1
fi
echo 'ok: the page, followed line by line, up to /readyz and the page of the provider over HTTPS'

cd "$work/melodie"
ask() { curl -sS -m 10 --cacert authorities/melodie-ca.crt "$@"; }

report 'the provider names itself with the final /' https://login.home.arpa/auth/v1/ \
  "$(ask https://login.home.arpa/auth/v1/.well-known/openid-configuration | jq -r .issuer)"
report 'every service that stays has a health check, and is healthy' 'database proxy rauthy server' \
  "$(docker compose ps --format json | jq -rs 'map(select(.Health == "healthy").Service) | sort | join(" ")')"
report 'the music is read' invented "$(docker compose exec -T server cat /music/track.flac)"
report 'the music cannot be written' refused \
  "$(docker compose exec -T server touch /music/new && echo written || echo refused)"

# The scan of the start: one file of music, and one that only has the name of it.
scanned() {
  docker compose exec -T database psql -U melodie -tAc \
    "select coalesce(tracks.title, files.problem) from files left join tracks on tracks.file = files.id order by path" |
    paste -sd ' '
}
for _ in $(seq 30); do
  if [ "$(scanned)" != '' ]; then break; fi
  sleep 1
done
report 'the music, mounted read only, is scanned' 'Invented damaged' "$(scanned)"

# The step 8, in the place of the browser and of who types the password.
sed -n 's/^password_plain = "\(.*\)"$/\1/p' secrets/rauthy.toml > "$work/password"
sign_in() {
  "$root/deploy/test/sign-in.py" https://music.home.arpa authorities/melodie-ca.crt admin@example.com "$work/password" 2>&1
}
report 'a whole sign-in and a sign-out, with the real provider' 'before: 401
sent to the provider: 303
the login page: 200
the password: 202
back to Mélodie: 303 /
signed in: 200
the same return again: 401
from another origin: 403
sign-out: 204
the browser has no session left: True
with the old cookie: 401' "$(sign_in)"

# The runners of GitHub have a browser on x86_64 alone. There, one that is missing is a failure.
if [ "$(uname -m)" = x86_64 ]; then
  report 'the same with a real browser' 'back at: /
the cookie: Strict, HttpOnly True, Secure True
cookies left: 1
that page knows who came: admin@example.com, admin
after the sign-out: the sign-in
a return that is refused: This sign-in is no longer valid
what the policy of the pages refused: nothing
the application of a computer: the browser came back to its port
the application of a phone: the browser asked the system for its scheme' \
    "$("$root/deploy/test/browser.py" "${CHROMEWEBDRIVER:-/usr/bin}/chromedriver" https://music.home.arpa \
      https://login.home.arpa/auth/v1 admin@example.com "$work/password" 2>&1)"
else
  echo 'not checked on this processor: the same with a real browser'
fi

# The applications, each on its own device.
devices() {
  "$root/deploy/test/devices.py" "$1" https://music.home.arpa https://login.home.arpa/auth/v1 \
    authorities/melodie-ca.crt admin@example.com "$work/password" 2>&1
}
report 'an application gets the browser back' 'to a free port of the computer: 200
the return came to that port: True
Mélodie takes its access token: 200
to another path of the computer: refused at the login page, 400
to a port of another machine: refused at the login page, 400
to the scheme of the application: 200
Mélodie takes its access token: 200
to another scheme: refused at the login page, 400' "$(devices returns)"
report 'a renewal long before the end signs the device out' 'a renewal just after the sign-in: 400 invalid_grant
its access token, at the provider: 401
its access token, at Mélodie: 200' "$(devices early)"

# renew_at_once <grace time>
renew_at_once() {
  GRACE=$1 docker compose -f compose.yml -f "$root/deploy/test/renewal.yml" up -d --wait rauthy
}
renew_at_once 5s
report 'a device revoked alone' 'the device kept renews: 200
what a renewal keeps in the access token: amr aud auth_time azp client_id email email_verified iss roles scope sub typ
the device lost is revoked, by its refresh token: 200
it renews: 400 invalid_grant
its access token, at the provider: 401
its access token, at Mélodie: 200
the access token of the other, at the provider: 200
the access token of the other, at Mélodie: 200
the other renews: 200
a third is revoked, by its access token alone: 200
it renews: 400 invalid_grant
the other renews again: 200' "$(devices revoke)"
cut='a renewal whose answer is lost: 200
the same again, 0 s later: 400 invalid_grant
its old access token, at Mélodie: 200
a new sign-in: 200
a renewal whose answer is lost: 200
the same again, 10 s later: 400 invalid_grant
its old access token, at Mélodie: 200
a new sign-in: 200'
report 'a renewal cut by the network' "$cut" "$(devices cut)"
renew_at_once 60s
report 'the same with a longer grace time' "$cut" "$(devices cut)"

before=$(ask https://music.home.arpa/v1/info)
docker compose exec -T server touch /cache/old
docker compose down
docker volume rm melodie_cache
docker compose up -d --wait
report 'with /cache emptied and the containers made again, it starts' 200 \
  "$(ask -o /dev/null -w '%{http_code}' https://music.home.arpa/readyz)"
report 'the cache was emptied' '' "$(docker compose exec -T server ls /cache)"
report 'it is the same server as before' "$before" "$(ask https://music.home.arpa/v1/info)"
report 'the same person gets in again' 'signed in: 200' "$(sign_in | grep '^signed in')"

docker compose logs > "$work/log"
leaked=no
while read -r secret; do
  if grep -qF -- "$secret" "$work/log"; then leaked=yes; fi
done < <(cat secrets/database-password && grep -oE '"[^"]{16,}"' secrets/rauthy.toml | tr -d '"')
report 'no secret is in the logs' no "$leaked"

docker compose down --volumes
exit "$failed"
