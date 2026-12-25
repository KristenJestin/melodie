#!/usr/bin/env python3
"""Signs in and out as a browser does, by the page of a real Rauthy, and prints what each step gives.

  sign-in.py <Mélodie> <certificate of the authority> <e-mail address> <file that holds the password>

Prints one line per step, `<step>: <status>`, never a secret. What only a browser does, holding back a cookie
by its SameSite and running the script of the page, is checked by browser.py.
"""

import sys

from rauthy import Browser

melodie, authority, email, password = sys.argv[1:]
RESERVED = f"{melodie}/v1/admin/jobs"

browser = Browser(authority)
jar, ask = browser.jar, browser.ask


def step(name, got):
    print(f"{name}: {got}")


step("before", ask(RESERVED)[0])

status, headers, _ = ask(f"{melodie}/v1/sign-in")
step("sent to the provider", status)
login = headers["location"]
provider = login.split("/oidc/authorize")[0]

status, _, page = ask(login)
step("the login page", status)
if status != 200:
    sys.exit(page[:2000])
with open(password, encoding="utf-8") as file:
    secret = file.read().strip()
status, headers, answer = browser.password(login, page, email, secret)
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
