import { expect, test as base, type Page, type Route } from "@playwright/test"

export { last, token } from "../page"
export { expect }

export const ALEX = { email: "alex@example.com", role: "admin" }
const problem = (status: number, code: string) => ({ status, contentType: "application/problem+json", body: JSON.stringify({ title: "Invented", status, code }) })

/** The server of the tests. What it answers is changed while the page is open. */
export class Server {
  /** `signed-in`, `signed-out`, `failing` (500), `gone` (nothing answers) or `silent` (it never ends to answer). */
  state: "signed-in" | "signed-out" | "failing" | "gone" | "silent" = "signed-in"
  account = ALEX
  asked: string[] = []

  constructor(readonly page: Page) {}

  async answer(route: Route) {
    const request = route.request()
    const { pathname } = new URL(request.url())
    this.asked.push(`${request.method()} ${pathname}`)
    if (pathname === "/v1/sign-in") return route.fulfill({ contentType: "text/html", body: "<title>The login provider</title>" })
    if (this.state === "gone") return route.abort("connectionrefused")
    if (this.state === "silent") return
    if (this.state === "failing") return route.fulfill(problem(500, "internal"))
    if (this.state === "signed-out") return route.fulfill(problem(401, "unauthorized"))
    if (pathname === "/v1/sign-out") {
      this.state = "signed-out"
      return route.fulfill({ status: 204 })
    }
    return route.fulfill({ json: this.account })
  }

  /** The page asks again as soon as it is seen again: this is that moment, without waiting for its clock. The event
   *  goes up to the window, as the browser's. */
  async becomes(state: Server["state"]) {
    this.state = state
    await this.page.evaluate(() => document.dispatchEvent(new Event("visibilitychange", { bubbles: true })))
  }
}

/** Fails when the page breaks or when its security policy refuses something. */
export const test = base.extend<{ server: Server }>({
  server: async ({ page }, use) => {
    const wrong: string[] = []
    page.on("pageerror", (error) => wrong.push(String(error)))
    page.on("console", (message) => {
      // The answers that are errors, on purpose: the browser writes each of them.
      if (/Failed to load resource/.test(message.text())) return
      if (message.type() === "error" || /Content Security Policy/.test(message.text())) wrong.push(message.text())
    })
    const server = new Server(page)
    await page.route("**/v1/**", (route) => server.answer(route))
    await use(server)
    await page.unrouteAll({ behavior: "ignoreErrors" })
    expect(wrong, "what the page reported").toEqual([])
  },
})

/** Opens the application signed in, at rest. */
export async function open(page: Page, address = "/") {
  await page.goto(address)
  await page.evaluate(() => document.fonts.ready)
  await expect(page.locator(".settle").last()).toHaveCSS("opacity", "1")
}

export const account = (page: Page) => page.getByRole("button", { name: /compte et réglages|account and settings/ })
export const sidebar = (page: Page) => page.locator("aside")
