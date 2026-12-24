import { expect, shown, test, token } from "./page"

test("the buttons of a page are 36 high, the others 32", async ({ page }) => {
  const height = (one: Element) => one.getBoundingClientRect().height
  expect(await page.locator(".page-title-actions button").evaluateAll((all) => all.map((one) => one.getBoundingClientRect().height))).toEqual([36, 36])
  expect(await shown(page, "Dialog").getByRole("button").first().evaluate(height)).toBe(32)
})

test("a dialog is 384 wide, its line around it", async ({ page }) => {
  await shown(page, "Dialog").getByRole("button").first().click()
  expect(await page.getByRole("dialog").evaluate((one) => one.clientWidth)).toBe(384)
})

test("an icon is grey at rest, and takes the colour of the text under the pointer and while its menu is open", async ({ page }) => {
  const [grey, text] = [await token(page, "muted-foreground"), await token(page, "foreground")]
  for (const icon of [shown(page, "Menu").getByRole("button"), shown(page, "Tooltip").getByRole("button").nth(1), page.getByRole("button", { name: "Retirer Bruine" })]) {
    await expect(icon).toHaveCSS("color", grey)
    await icon.hover()
    await expect(icon).toHaveCSS("color", text)
    await page.mouse.move(0, 0)
  }
  const dots = shown(page, "Menu").getByRole("button")
  await dots.press("Enter")
  await expect(page.getByRole("menu")).toBeVisible()
  await expect(dots).toHaveCSS("color", text)
})
