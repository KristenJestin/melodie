#!/usr/bin/env python3
"""Signs in and out as a browser does, by the page of a real Rauthy, and prints what each step gives.

  sign-in.py <Mélodie> <certificate of the authority> <e-mail address> <file that holds the password>

Prints one line per step, `<step>: <status>`, never a secret. What only a browser does, holding back a cookie
by its SameSite and running the script of the page, is checked by browser.py.
"""

import hashlib
import http.cookiejar
import json
import ssl
import sys
import urllib.error
import urllib.parse
import urllib.request

melodie, authority, email, password = sys.argv[1:]
RESERVED = f"{melodie}/v1/admin/jobs"


class Stay(urllib.request.HTTPRedirectHandler):
    """Every redirection is followed by hand, to be seen."""

    def redirect_request(self, *_):
        return None


jar = http.cookiejar.CookieJar()
browser = urllib.request.build_opener(
    urllib.request.HTTPSHandler(context=ssl.create_default_context(cafile=authority)),
    urllib.request.HTTPCookieProcessor(jar),
    Stay,
)


def ask(address, method="GET", body=None, headers=None):
    data = None if body is None else json.dumps(body).encode()
    request = urllib.request.Request(address, data, headers or {}, method=method)
    if data is not None:
        request.add_header("content-type", "application/json")
    try:
        with browser.open(request, timeout=30) as answer:
            return answer.status, answer.headers, answer.read().decode()
    except urllib.error.HTTPError as answer:
        return answer.code, answer.headers, answer.read().decode()


def work(challenge):
    """The proof of work of Rauthy's page (crate `spow`, version 2): four numbers, one after the other, that
    each make the SHA-256 of all that comes before begin with enough zeros."""
    version, difficulty = challenge.split(":")[:2]
    if version != "2":
        sys.exit(f"the proof of work is of version {version}, which this script does not know")
    limit = 1 << (256 - (int(difficulty) - 2))
    for number in range(4):
        start = hashlib.sha256(challenge.encode())
        counter = 0
        while True:
            tried = start.copy()
            tried.update(str(counter).encode())
            if int.from_bytes(tried.digest(), "big") < limit:
                break
            counter += 1
        challenge += str(counter) + (":" if number < 3 else "")
    return challenge


def step(name, got):
    print(f"{name}: {got}")


step("before", ask(RESERVED)[0])

status, headers, _ = ask(f"{melodie}/v1/sign-in")
step("sent to the provider", status)
login = headers["location"]
asked = dict(urllib.parse.parse_qsl(urllib.parse.urlsplit(login).query))
provider = login.split("/oidc/authorize")[0]

status, _, page = ask(login)
step("the login page", status)
if status != 200:
    sys.exit(page[:2000])
token = page.split('<template id="tpl_csrf_token">')[1].split("</template>")[0]
with open(password, encoding="utf-8") as file:
    secret = file.read().strip()
status, headers, answer = ask(
    f"{provider}/oidc/authorize",
    "POST",
    {
        "email": email,
        "password": secret,
        "pow": work(ask(f"{provider}/pow", "POST")[2]),
        "client_id": asked["client_id"],
        "redirect_uri": asked["redirect_uri"],
        "scopes": asked["scope"].split(" "),
        "state": asked["state"],
        "nonce": asked["nonce"],
        "code_challenge": asked["code_challenge"],
        "code_challenge_method": asked["code_challenge_method"],
    },
    {"x-csrf-token": token},
)
step("the password", status)
if "location" not in headers:
    sys.exit(answer[:2000])

back = headers["location"]
status, headers, answer = ask(back)
step("back to Mélodie", f"{status} {headers['location']}")
step("signed in", ask(RESERVED)[0])
step("the same return again", ask(back)[0])

held = next((cookie for cookie in jar if cookie.name == "__Host-melodie"), None)
if held is None:
    sys.exit(answer[:2000])
step("from another origin", ask(f"{melodie}/v1/sign-out", "POST", headers={"origin": provider})[0])
step("sign-out", ask(f"{melodie}/v1/sign-out", "POST", headers={"origin": melodie})[0])
step("the browser has no session left", not any(cookie.name == held.name for cookie in jar))
step("with the old cookie", ask(RESERVED, headers={"cookie": f"{held.name}={held.value}"})[0])
