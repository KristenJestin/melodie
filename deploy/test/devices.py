#!/usr/bin/env python3
"""What a real Rauthy does for the applications: each device signs in by itself, renews, is revoked.

  devices.py <trial> <Mélodie> <the provider> <certificate of the authority> <e-mail address> <file that holds the password>

Prints one line per step, never a token nor a code. An application renews its access token with a refresh
token, which Rauthy takes only near the end of the access token: `early` tries it before, as compose.yml sets
it; `revoke` and `cut` need renewal.yml, which lets a refresh token serve at once.
"""

import base64
import hashlib
import http.server
import json
import secrets
import sys
import threading
import time
import urllib.parse

from rauthy import Browser

trial, melodie, provider, authority, email, password = sys.argv[1:]
with open(password, encoding="utf-8") as file:
    secret = file.read().strip()
ANDROID = "io.github.kristenjestin.melodie:/sign-in/return"


def step(name, got):
    print(f"{name}: {got}")


class Loopback:
    """What the application of a computer opens for the return: a port the system gives, on this machine alone."""

    def __init__(self):
        came = self.came = []

        class Answer(http.server.BaseHTTPRequestHandler):
            def do_GET(self):
                came.append(self.path)
                self.send_response(200)
                self.end_headers()

            def log_message(self, *_):
                """The path holds the code."""

        self.server = http.server.HTTPServer(("127.0.0.1", 0), Answer)
        threading.Thread(target=self.server.serve_forever, daemon=True).start()
        self.address = f"http://127.0.0.1:{self.server.server_port}/sign-in/return"


class Device:
    """An application on its own device: nothing is shared with another, not even the browser."""

    def __init__(self):
        self.browser = Browser(authority)
        self.access = self.refresh = None

    def sign_in(self, back, follow=False):
        """Says how far it came. `follow`: the return is also opened, as a browser does."""
        verifier, state = secrets.token_urlsafe(48), secrets.token_urlsafe(16)
        challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).rstrip(b"=").decode()
        login = f"{provider}/oidc/authorize?" + urllib.parse.urlencode({
            "response_type": "code",
            "client_id": "melodie",
            "redirect_uri": back,
            "scope": "openid email",
            "state": state,
            "nonce": secrets.token_urlsafe(16),
            "code_challenge": challenge,
            "code_challenge_method": "S256",
        })
        status, _, page = self.browser.ask(login)
        if status != 200:
            return f"refused at the login page, {status}"
        status, headers, _ = self.browser.password(login, page, email, secret)
        given = headers.get("location", "")
        if not given.startswith(f"{back}?"):
            return f"refused after the password, {status}"
        if follow:
            self.browser.ask(given)
        said = dict(urllib.parse.parse_qsl(given.split("?", 1)[1]))
        if said.get("state") != state:
            return "sent back with another state"
        return self.ask_tokens(
            {"grant_type": "authorization_code", "code": said["code"], "redirect_uri": back, "code_verifier": verifier}
        )

    def ask_tokens(self, form, lost=False):
        """`lost`: the provider answered, and the device never knew."""
        status, _, answer = self.browser.ask(f"{provider}/oidc/token", "POST", form={"client_id": "melodie", **form})
        answer = json.loads(answer)
        if status != 200:
            return f"{status} {answer.get('error')}"
        if not lost:
            self.access, self.refresh = answer["access_token"], answer.get("refresh_token")
        return status if answer.get("refresh_token") else f"{status}, without a refresh token"

    def renew(self, lost=False):
        return self.ask_tokens({"grant_type": "refresh_token", "refresh_token": self.refresh or "none"}, lost)

    def revoke(self, token, hint):
        form = {"client_id": "melodie", "token": token, "token_type_hint": hint}
        return self.browser.ask(f"{provider}/oidc/token/revoke", "POST", form=form)[0]

    def asks(self, address):
        return self.browser.ask(address, headers={"authorization": f"Bearer {self.access}"})[0]

    def at_melodie(self):
        return self.asks(f"{melodie}/v1/account")

    def at_the_provider(self):
        return self.asks(f"{provider}/oidc/userinfo")

    def claims(self):
        body = self.access.split(".")[1]
        return json.loads(base64.urlsafe_b64decode(body + "=" * (-len(body) % 4)))


def signed_in():
    device = Device()
    got = device.sign_in(ANDROID)
    if got != 200:
        sys.exit(f"a device does not sign in: {got}")
    return device


if trial == "returns":
    computer, loopback = Device(), Loopback()
    step("to a free port of the computer", computer.sign_in(loopback.address, follow=True))
    step("the return came to that port", len(loopback.came) == 1)
    step("Mélodie takes its access token", computer.at_melodie() if computer.access else None)
    other = loopback.address.replace("/sign-in/return", "/elsewhere")
    step("to another path of the computer", Device().sign_in(other))
    step("to a port of another machine", Device().sign_in("http://192.0.2.1:4000/sign-in/return"))
    phone = Device()
    step("to the scheme of the application", phone.sign_in(ANDROID))
    step("Mélodie takes its access token", phone.at_melodie() if phone.access else None)
    step("to another scheme", Device().sign_in("com.example.other:/sign-in/return"))

elif trial == "early":
    device = signed_in()
    step("a renewal just after the sign-in", device.renew())
    step("its access token, at the provider", device.at_the_provider())
    step("its access token, at Mélodie", device.at_melodie())

elif trial == "revoke":
    lost, kept = signed_in(), signed_in()
    before = kept.claims()
    time.sleep(2)  # for other dates
    step("the device kept renews", kept.renew())
    after = kept.claims()
    same = [name for name, value in after.items() if before.get(name) == value]
    step("what a renewal keeps in the access token", " ".join(sorted(same)))
    step("the device lost is revoked, by its refresh token", lost.revoke(lost.refresh, "refresh_token"))
    step("it renews", lost.renew())
    step("its access token, at the provider", lost.at_the_provider())
    step("its access token, at Mélodie", lost.at_melodie())
    step("the access token of the other, at the provider", kept.at_the_provider())
    step("the access token of the other, at Mélodie", kept.at_melodie())
    step("the other renews", kept.renew())
    third = signed_in()
    step("a third is revoked, by its access token alone", third.revoke(third.access, "access_token"))
    step("it renews", third.renew())
    step("the other renews again", kept.renew())

elif trial == "cut":
    for wait in (0, 10):
        device = signed_in()
        step("a renewal whose answer is lost", device.renew(lost=True))
        time.sleep(wait)
        step(f"the same again, {wait} s later", device.renew())
        step("its old access token, at Mélodie", device.at_melodie())
        step("a new sign-in", Device().sign_in(ANDROID))

else:
    sys.exit(f"no such trial: {trial}")
