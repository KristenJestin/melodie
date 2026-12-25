#!/usr/bin/env python3
"""Signs in by the page of a real Rauthy with a real browser, Chrome without a window, and prints what it did.

  browser.py <chromedriver> <Mélodie> <e-mail address> <file that holds the password>

What sign-in.py cannot say: that the page works, that a browser takes the cookies, and that a page of Mélodie
has the session although the browser came from another site. Certificates are not checked here, which would
need the settings of the machine: sign-in.py and the server check them.
"""

import json
import subprocess
import sys
import time
import urllib.error
import urllib.request

driver, melodie, email, password = sys.argv[1:]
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

    ask("POST", f"{session}/url", {"url": f"{melodie}/v1/sign-in"})
    write("email", email)
    write("password", secret)
    until("the return", lambda: ask("GET", f"{session}/url") == f"{melodie}/")
    print("back at: /")

    cookies = {cookie["name"]: cookie for cookie in ask("GET", f"{session}/cookie")}
    held = cookies["__Host-melodie"]
    print(f"the cookie: {held['sameSite']}, HttpOnly {held['httpOnly']}, Secure {held['secure']}")
    print(f"cookies left: {len(cookies)}")

    # Asked by the page the browser came back to, as the web application will ask everything.
    script("location.href = '/v1/admin/jobs'")
    until("the next page", lambda: ask("GET", f"{session}/url") == f"{melodie}/v1/admin/jobs")
    said = until("its text", lambda: script("return document.readyState === 'complete' && document.body.textContent"))
    # The list of the jobs, whatever is in it.
    print(f"what that page asks: {'signed in' if said.strip().startswith('[') else said[:500]}")


with subprocess.Popen([driver, f"--port={PORT}"], stdout=subprocess.DEVNULL) as process:
    try:
        until("chromedriver", lambda: ask("GET", "/status")["ready"])
        wanted = {
            "browserName": "chrome",
            "acceptInsecureCerts": True,
            "goog:chromeOptions": {"args": ["--headless=new"]},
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
