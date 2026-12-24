import { expect, shown, test } from "./page"

// Tailwind says nothing of a utility without a token, `p-9`: it makes no rule for it, and the style is lost.
test("every class has a rule", async ({ page }) => {
  await page.locator("[data-toast=info]").click()
  await shown(page, "Dialog").getByRole("button").first().click()
  await expect(page.getByRole("dialog")).toBeVisible()
  const read = () =>
    page.evaluate(() => {
      const rules = [...document.styleSheets].flatMap((sheet) => [...sheet.cssRules].map((rule) => rule.cssText)).join("\n")
      const classes = new Set([...document.querySelectorAll("[class]")].flatMap((one) => [...one.classList]))
      return [...classes].filter((name) => !/^group(\/|$)/.test(name) && !rules.includes(`.${CSS.escape(name)}`))
    })
  expect(await read()).toEqual([])
  await page.keyboard.press("Escape")
  await shown(page, "Menu").getByRole("button").click()
  await expect(page.getByRole("menu")).toBeVisible()
  expect(await read()).toEqual([])
})
