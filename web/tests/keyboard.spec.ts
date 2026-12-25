import type { Page } from "@playwright/test"
import { expect, shown, test, token } from "./page"

const focused = (page: Page) =>
  page.evaluate(() => {
    const one = document.activeElement as HTMLElement
    // The focus of a slider is on the range inside its thumb, and drawn on the thumb.
    const drawn = getComputedStyle(one.closest<HTMLElement>("[data-slot=slider-thumb]") ?? one)
    return { name: one.getAttribute("aria-label") ?? one.innerText ?? "", ring: drawn.outlineStyle === "solid" && drawn.outlineWidth === "2px", color: drawn.outlineColor }
  })

test("the keyboard alone reaches everything, and the focus is seen", async ({ page }) => {
  const pink = await token(page, "ring")
  let reached = 0
  for (;;) {
    await page.keyboard.press("Tab")
    if (await page.evaluate(() => document.activeElement === document.body)) break
    const now = await focused(page)
    expect(now, `the focus on "${now.name}"`).toMatchObject({ ring: true, color: pink })
    await page.evaluate(() => document.activeElement!.setAttribute("data-reached", ""))
    expect(++reached, "it goes round").toBeLessThan(100)
  }
  expect(reached).toBeGreaterThan(40)
  const missed = await page.locator(":is(button, input, a, [tabindex]):not(:disabled, [type=hidden], [tabindex='-1'], [data-reached])").evaluateAll((all) => all.map((one) => one.outerHTML.slice(0, 200)))
  expect(missed).toEqual([])
})

test("what is focused is never under the title that stays, nor does the focus make it jump", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 400 })
  // From the end to the start: each focus scrolls up, towards the title.
  let rows = 0
  for (;;) {
    await page.keyboard.press("Shift+Tab")
    if (await page.evaluate(() => document.activeElement === document.body)) break
    const now = await page.evaluate(async () => {
      const one = document.activeElement!
      const title = document.querySelector(".page-title")!
      if (title.contains(one)) return
      const bars = [title.getBoundingClientRect().bottom]
      for (let i = 0; i < 3; i++) {
        await new Promise(requestAnimationFrame)
        bars.push(title.getBoundingClientRect().bottom)
      }
      return { name: one.getAttribute("aria-label") ?? one.textContent, row: !!one.closest("tr"), under: bars.at(-1)! - one.getBoundingClientRect().top, bar: bars.at(-1)!, scrolled: document.querySelector("main")!.scrollTop }
    })
    if (!now) continue
    if (now.row) rows++
    expect(now.under, `how much of "${now.name}" is under the title`).toBeLessThanOrEqual(0)
    // Once the page is scrolled past it, the title is one line, always at the same place.
    if (now.scrolled > 100) expect(now.bar).toBeCloseTo(52, 0)
  }
  expect(rows).toBeGreaterThan(5)
})

test("a menu opens, moves and closes with the keyboard, and gives the focus back", async ({ page }) => {
  const button = shown(page, "Menu").getByRole("button")
  await button.focus()
  await page.keyboard.press("Enter")
  const item = (name: string) => page.getByRole("menuitem", { name })
  await expect(item("Renommer")).toBeFocused()
  await page.keyboard.press("ArrowDown")
  await expect(item("Ajouter à la file")).toBeFocused()
  await page.keyboard.press("End")
  await expect(item("Supprimer")).toBeFocused()
  await page.keyboard.press("Escape")
  await expect(page.getByRole("menu")).toHaveCount(0)
  await expect(button).toBeFocused()
})

test("a dialog keeps the focus inside, and gives it back", async ({ page }) => {
  const button = shown(page, "Dialog").getByRole("button", { name: "Inviter quelqu’un" })
  await button.focus()
  await page.keyboard.press("Enter")
  const dialog = page.getByRole("dialog")
  await expect(dialog).toHaveAccessibleName("Inviter quelqu’un")
  for (let i = 0; i < 8; i++) {
    expect(await dialog.evaluate((one) => one.contains(document.activeElement))).toBe(true)
    await page.keyboard.press("Tab")
  }
  await page.keyboard.press("Escape")
  await expect(dialog).toHaveCount(0)
  await expect(button).toBeFocused()

  await page.keyboard.press("Enter")
  await dialog.getByRole("button", { name: "Annuler" }).press("Enter")
  await expect(dialog).toHaveCount(0)
  await expect(button).toBeFocused()
})

test("a question starts on its way out, does it only when told yes, and gives the focus back", async ({ page }) => {
  const button = shown(page, "Dialog").getByRole("button", { name: "Supprimer la playlist" })
  const question = page.getByRole("alertdialog")
  const done = page.locator("[data-slot=toast]", { hasText: "Playlist supprimée" })
  await button.press("Enter")
  await expect(question.getByRole("button", { name: "Annuler" })).toBeFocused()
  await page.keyboard.press("Enter")
  await expect(question).toHaveCount(0)
  await expect(button).toBeFocused()
  await expect(done).toHaveCount(0)

  await page.keyboard.press("Enter")
  await question.getByRole("button", { name: "Supprimer" }).press("Enter")
  await expect(done).toHaveCount(1)
  await expect(button).toBeFocused()
})

test("the focus shows the name of an icon", async ({ page }) => {
  await page.getByRole("button", { name: "Annuler" }).first().focus()
  await shown(page, "Tooltip").getByRole("button").first().focus()
  await page.keyboard.press("Shift+Tab")
  await page.keyboard.press("Tab")
  await expect(page.getByRole("tooltip")).toHaveText("Ajouter aux favoris")
  await page.keyboard.press("Space")
  await expect(shown(page, "Tooltip").getByRole("button").first()).toHaveAttribute("aria-pressed", "true")
})

test("a slider moves with the arrows, and says a time", async ({ page }) => {
  const slider = page.getByRole("slider", { name: "Position dans le morceau" })
  await slider.focus()
  await expect(slider).toHaveAttribute("aria-valuetext", "1:32")
  await page.keyboard.press("ArrowRight")
  await expect(slider).toHaveAttribute("aria-valuetext", "1:33")
})
