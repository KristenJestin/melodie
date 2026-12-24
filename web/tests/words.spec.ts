import { expect, shown, test } from "./page"

const html = `<img src=x onerror="document.title='run'"><b>bold</b>`

test("a text holding HTML is shown as text", async ({ page }) => {
  const typed = shown(page, "Input").locator("[data-name=typed]")
  await shown(page, "Input").getByRole("textbox").first().fill(html)
  await expect(typed).toHaveText(html)
  await expect(typed.locator("*")).toHaveCount(0)

  // The same through what a component is given: a toast, whose region holds no element more.
  await page.evaluate((text) => window.dispatchEvent(new CustomEvent("show-toast", { detail: text })), html)
  const toast = page.locator("[data-slot=toast]")
  await expect(toast.locator("[data-slot=toast-title]")).toHaveText(html)
  await expect(toast.locator("img, b")).toHaveCount(0)
  await expect(page).not.toHaveTitle("run")
})

test("in French", async ({ page }) => {
  await expect(page.locator("html")).toHaveAttribute("lang", "fr")
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Les composants")
})

test.describe("a browser in Canadian English", () => {
  test.use({ locale: "en-CA" })
  test("in English", async ({ page }) => {
    await expect(page.locator("html")).toHaveAttribute("lang", "en")
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("The components")
  })
})

test.describe("a browser in a language Mélodie does not speak", () => {
  test.use({ locale: "de-DE" })
  test("in English too", async ({ page }) => {
    await expect(page.locator("html")).toHaveAttribute("lang", "en")
  })
})
