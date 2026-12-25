#!/usr/bin/env python3
"""Signs in by the page of a real Rauthy with a real browser, Chrome without a window, and prints what it did.

  browser.py <chromedriver> <Mélodie> <the provider> <e-mail address> <file that holds the password>

What sign-in.py cannot say: that the page works, that a browser takes the cookies, and that a page of Mélodie
has the session although the browser came from another site, and that a browser goes back to an application. It uses the pages as a person does. Certificates are not checked here, which would
need the settings of the machine: sign-in.py and the server check them.
"""

import http.server
import json
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request

driver, melodie, provider, email, password = sys.argv[1:]
with open(password, encoding="utf-8") as file:
    secret = file.read().strip()
PORT = 9515
ENTER = "\ue007"
ELEMENT = "element-6066-11e4-a52e-4f735466cecf"  # of the WebDriver standard


def ask(method, path, body=None):
    data = json.dumps(body or {}).encode() if method == "POST" else None
    request = urllib.request.Request(f"http://127.0.0.1:{PORT}{path}", data, method=method)
    try:
        with urllib.request.urlopen(request, timeout=60) as answer:
            return json.load(answer)["value"]
    except urllib.error.HTTPError as answer:
        # Without the request, which can hold the password.
        raise RuntimeError(json.load(answer)["value"]["message"].splitlines()[0]) from None


def until(what, look):
    """What `look` gives, once it gives something."""
    end, last = time.monotonic() + 60, None
    while time.monotonic() < end:
        try:
            found = look()
            if found:
                return found
        except (OSError, RuntimeError) as error:
            last = error
        time.sleep(0.25)
    raise RuntimeError(f"{what}: nothing after 60 s ({last})")


class Application(http.server.BaseHTTPRequestHandler):
    """What an application of the computer opens for the return."""

    def do_GET(self):
        self.send_response(200)
        self.send_header("content-type", "text/html")
        self.end_headers()
        if self.path.startswith("/sign-in/return?"):
            self.wfile.write(b"<title>the application</title>")

    def log_message(self, *_):
        """The path holds the code."""


def to_the_provider(back):
    return f"{provider}/oidc/authorize?" + urllib.parse.urlencode({
        "response_type": "code",
        "client_id": "melodie",
        "redirect_uri": back,
        "scope": "openid email",
        "state": "invented",
        "nonce": "invented",
        # Of a verifier nobody has: the code is not exchanged here.
        "code_challenge": "A" * 43,
        "code_challenge_method": "S256",
    })


def run(session):
    def script(code):
        return ask("POST", f"{session}/execute/sync", {"script": code, "args": []})

    def write(name, text):
        def find():
            found = ask("POST", f"{session}/element", {"using": "css selector", "value": f"input[name={name}]"})
            field = f"{session}/element/{found[ELEMENT]}"
            return ask("GET", f"{field}/displayed") and field

        field = until(f"the field {name}", find)
        ask("POST", f"{field}/value", {"text": text + ENTER})

    def press(what, find):
        found = until(what, lambda: script(f"return {find}"))
        ask("POST", f"{session}/element/{found[ELEMENT]}/click")

    sign_in = "[...document.querySelectorAll('main button')].find((one) => /Sign in|Se connecter/.test(one.textContent))"
    ask("POST", f"{session}/url", {"url": f"{melodie}/"})
    press("the button that signs in", sign_in)
    write("email", email)
    write("password", secret)
    until("the return", lambda: ask("GET", f"{session}/url") == f"{melodie}/")
    print("back at: /")

    cookies = {cookie["name"]: cookie for cookie in ask("GET", f"{session}/cookie")}
    held = cookies["__Host-melodie"]
    print(f"the cookie: {held['sameSite']}, HttpOnly {held['httpOnly']}, Secure {held['secure']}")
    print(f"cookies left: {len(cookies)}")

    # Asked with `fetch` by the page the browser came back to, although it came from another site.
    account = "document.querySelector('[data-role]')"
    said = until("the account", lambda: script(f"const one = {account}; return one && `${{one.title}}, ${{one.dataset.role}}`"))
    print(f"that page knows who came: {said}")

    # The provider is another site: the browser does not send its session when it comes back from there.
    script("window.before = true; location.assign('/v1/sign-in')")
    until("the second return", lambda: script(f"return !window.before && location.href === '{melodie}/' && !!{account}"))
    browsers = script("return fetch('/v1/devices').then((said) => said.json())"
                      ".then((all) => all.filter((one) => one.kind === 'web').length)")
    print(f"signed in again, browsers in the list: {browsers}")

    press("the account menu", account)
    press("the sign-out", "[...document.querySelectorAll('[role=menuitem]')].at(-1)")
    until("the sign-in again", lambda: script(f"return {sign_in}"))
    print("after the sign-out: the sign-in")

    ask("POST", f"{session}/url", {"url": f"{melodie}/v1/sign-in/return?state=invented&code=invented"})
    said = until("the refusal", lambda: script("return document.querySelector('h1')?.textContent"))
    print(f"a return that is refused: {said}")

    said = ask("POST", f"{session}/se/log", {"type": "browser"})
    refused = [entry["message"][:300] for entry in said if "Content Security Policy" in entry["message"]]
    print(f"what the policy of the pages refused: {refused or 'nothing'}")

    # The provider still knows this browser: nothing is typed, and nothing is pressed.
    # One thread per connection: Chrome can open one in advance and say nothing there.
    with http.server.ThreadingHTTPServer(("127.0.0.1", 0), Application) as application:
        threading.Thread(target=application.serve_forever, daemon=True).start()
        back = f"http://127.0.0.1:{application.server_port}/sign-in/return"
        ask("POST", f"{session}/url", {"url": to_the_provider(back)})
        until("the return to the computer", lambda: script("return document.title") == "the application")
        stop = threading.Thread(target=application.shutdown, daemon=True)
        stop.start()
        stop.join(10)
    print("the application of a computer: the browser came back to its port")

    back = "io.github.kristenjestin.melodie:/sign-in/return"
    ask("POST", f"{session}/url", {"url": to_the_provider(back)})

    def sent():
        said = ask("POST", f"{session}/se/log", {"type": "performance"})
        events = [json.loads(entry["message"])["message"] for entry in said]
        return any(event["params"].get("url", "").startswith(f"{back}?") for event in events)

    until("the return to the phone", sent)
    print("the application of a phone: the browser asked the system for its scheme")


with subprocess.Popen([driver, f"--port={PORT}"], stdout=subprocess.DEVNULL) as process:
    try:
        until("chromedriver", lambda: ask("GET", "/status")["ready"])
        wanted = {
            "browserName": "chrome",
            "acceptInsecureCerts": True,
            "goog:chromeOptions": {"args": ["--headless=new", "--lang=en", "--window-size=1280,900"]},
            "goog:loggingPrefs": {"browser": "ALL", "performance": "ALL"},
        }
        session = f"/session/{ask('POST', '/session', {'capabilities': {'alwaysMatch': wanted}})['sessionId']}"
        try:
            run(session)
        finally:
            ask("DELETE", session)
    except RuntimeError as error:
        print(f"stopped: {error}")
    finally:
        process.terminate()
