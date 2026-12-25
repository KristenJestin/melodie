#!/usr/bin/env python3
"""The applications, with a real Rauthy: each signs in by itself, registers its device, and is revoked alone.

  devices.py <Mélodie> <the provider> <certificate of the authority> <e-mail address> <file that holds the password>

Prints one line per step, never a token, a key nor a code.
"""

import base64
import hashlib
import http.server
import json
import secrets
import sys
import threading
import urllib.parse

from rauthy import Browser

melodie, provider, authority, email, password = sys.argv[1:]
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
        self.browser = self.token = self.id = self.key = None

    def sign_in(self, back, follow=False):
        """Says how far it came. `follow`: the return is also opened, as a browser does."""
        self.browser = Browser(authority)  # The provider knows it no more.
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
        status, _, answer = self.browser.ask(f"{provider}/oidc/token", "POST", form={
            "client_id": "melodie",
            "grant_type": "authorization_code",
            "code": said["code"],
            "redirect_uri": back,
            "code_verifier": verifier,
        })
        if status != 200:
            return status
        answer = json.loads(answer)
        self.token = answer["access_token"]
        return f"{status}, with a refresh token" if answer.get("refresh_token") else status

    def register(self, kind):
        status, answer = self.ask(self.token, "/v1/devices", "POST", {"name": "Invented", "kind": kind})
        if status == 201:
            said = json.loads(answer)
            self.id, self.key = said["id"], said["key"]
        return status

    def ask(self, said, path, method="GET", body=None):
        headers = {"authorization": f"Bearer {said}"}
        status, _, answer = self.browser.ask(f"{melodie}{path}", method, body, headers)
        return status, answer

    def gets_in(self):
        return self.ask(self.key, "/v1/account")[0]


computer, loopback = Device(), Loopback()
step("to a free port of the computer", computer.sign_in(loopback.address, follow=True))
step("the return came to that port", len(loopback.came) == 1)
other = loopback.address.replace("/sign-in/return", "/elsewhere")
step("to another path of the computer", Device().sign_in(other))
step("to a port of another machine", Device().sign_in("http://192.0.2.1:4000/sign-in/return"))
phone = Device()
step("to the scheme of the application", phone.sign_in(ANDROID))
step("to another scheme", Device().sign_in("com.example.other:/sign-in/return"))

step("the computer registers", computer.register("computer"))
step("it gets in", computer.gets_in())
step("the phone registers", phone.register("phone"))
step("it gets in", phone.gets_in())
step("with its access token alone", phone.ask(phone.token, "/v1/account")[0])
step("the computer revokes the phone", computer.ask(computer.key, f"/v1/devices/{phone.id}", "DELETE")[0])
step("the phone gets in", phone.gets_in())
step("it registers again with the same token", phone.register("phone"))
step("the computer gets in", computer.gets_in())
step("the phone signs in again", phone.sign_in(ANDROID))
step("it registers", phone.register("phone"))
step("it gets in", phone.gets_in())
