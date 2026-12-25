"""A browser without a screen, and the login page of a real Rauthy: what sign-in.py and devices.py share."""

import hashlib
import http.cookiejar
import json
import ssl
import sys
import urllib.error
import urllib.parse
import urllib.request


class Stay(urllib.request.HTTPRedirectHandler):
    """Every redirection is followed by hand, to be seen."""

    def redirect_request(self, *_):
        return None


class Browser:
    def __init__(self, authority):
        self.jar = http.cookiejar.CookieJar()
        self.opener = urllib.request.build_opener(
            urllib.request.HTTPSHandler(context=ssl.create_default_context(cafile=authority)),
            urllib.request.HTTPCookieProcessor(self.jar),
            Stay,
        )

    def ask(self, address, method="GET", body=None, headers=None, form=None):
        data = None if body is None else json.dumps(body).encode()
        if form is not None:
            data = urllib.parse.urlencode(form).encode()
        request = urllib.request.Request(address, data, headers or {}, method=method)
        if body is not None:
            request.add_header("content-type", "application/json")
        try:
            with self.opener.open(request, timeout=30) as answer:
                return answer.status, answer.headers, answer.read().decode()
        except urllib.error.HTTPError as answer:
            return answer.code, answer.headers, answer.read().decode()

    def password(self, login, page, email, secret):
        """What the login page `page`, opened at `login`, does once the password is typed."""
        asked = dict(urllib.parse.parse_qsl(urllib.parse.urlsplit(login).query))
        provider = login.split("/oidc/authorize")[0]
        token = page.split('<template id="tpl_csrf_token">')[1].split("</template>")[0]
        return self.ask(
            f"{provider}/oidc/authorize",
            "POST",
            {
                "email": email,
                "password": secret,
                "pow": work(self.ask(f"{provider}/pow", "POST")[2]),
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
