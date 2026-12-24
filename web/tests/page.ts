import { expect, test as base, type Page } from "@playwright/test"

/** Every test opens the page of the components, and fails when the page breaks or its security policy refuses something. */
export const test = base.extend<{ page: Page }>({
  page: async ({ page }, use) => {
    const wrong: string[] = []
    page.on("pageerror", (error) => wrong.push(String(error)))
    page.on("console", (message) => {
      // The cover that is missing, on purpose.
      if (message.location().url.endsWith("/covers/missing.jpg")) return
      if (message.type() === "error" || /Content Security Policy/.test(message.text())) wrong.push(message.text())
    })
    await page.goto("/components.html")
    await page.evaluate(() => document.fonts.ready)
    // A new page settles first: until then nothing on it has its colour.
    await expect(page.locator(".page")).toHaveCSS("opacity", "1")
    await use(page)
    expect(wrong, "what the page reported").toEqual([])
  },
})

export const shown = (page: Page, name: string) => page.locator(`[data-shown="${name}"]`)

/** A colour of the tokens, as the browser says it. */
export const token = (page: Page, name: string) =>
  page.evaluate((one) => {
    const probe = document.body.appendChild(document.createElement("i"))
    probe.style.color = `var(--${one})`
    const { color } = getComputedStyle(probe)
    probe.remove()
    return color
  }, name)

/** Changes the duration of a motion, so that a test can act in the middle of it. */
export const last = (page: Page, token: string, ms: number) =>
  page.evaluate(([name, value]) => document.documentElement.style.setProperty(name, value), [`--duration-${token}`, `${ms}ms`] as const)

export { expect }
