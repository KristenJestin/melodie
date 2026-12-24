import type { Locator, Page } from "@playwright/test"
import { expect, last, shown, test } from "./page"

/** Opacity, scale and place of an element, now. */
const look = (element: Locator) =>
  element.evaluate((one) => {
    const { opacity, scale, translate } = getComputedStyle(one)
    return { opacity: Number(opacity), scale: scale === "none" ? 1 : Number(scale), translate }
  })

const slow = async (page: Page) => {
  for (const token of ["answer", "hover", "panel", "settle"]) await last(page, token, 3000)
}

const popups: [string, (page: Page) => Promise<void>, string][] = [
  ["menu", (page) => shown(page, "Menu").getByRole("button").press("Enter"), "[data-slot=menu-content]"],
  ["dialog", (page) => shown(page, "Dialog").getByRole("button").first().press("Enter"), "[data-slot=dialog-content]"],
]

for (const [name, open, slot] of popups) {
  test(`a ${name} closed in the middle of its opening turns back from where it is`, async ({ page }) => {
    await slow(page)
    await open(page)
    const content = page.locator(slot)
    // The curve goes fast first: this is early in its three seconds, and far from both ends.
    await expect.poll(async () => (await look(content)).opacity, { intervals: [20] }).toBeGreaterThan(0.2)
    const middle = await look(content)
    expect(middle.opacity).toBeLessThan(0.95)
    const after = await content.evaluate(async (one) => {
      one.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }))
      const seen: number[] = []
      for (let i = 0; i < 12; i++) {
        await new Promise(requestAnimationFrame)
        seen.push(Number(getComputedStyle(one).opacity))
      }
      return seen
    })
    const jumps = after.slice(1).map((value, i) => Math.abs(value - after[i]))
    expect(Math.max(...jumps), "the largest step between two frames").toBeLessThan(0.3)
    expect(Math.max(...after), "it never finishes its opening first").toBeLessThan(0.98)
    expect(after.at(-1)!).toBeLessThan(Math.max(...after))
    await expect(content).toBeHidden({ timeout: 8000 })
  })
}

test("a menu closes faster than it opens, and grows from its button", async ({ page }) => {
  const button = shown(page, "Menu").getByRole("button")
  // With room under it: at the bottom of the window, the menu opens above its button.
  await button.evaluate((one) => one.scrollIntoView({ block: "center" }))
  await button.click()
  const content = page.locator("[data-slot=menu-content]")
  await expect(content).toBeVisible()
  const timing = await content.evaluate((one) => {
    const ms = (value: string) => Math.max(...value.split(",").map((each) => parseFloat(each) * (each.trim().endsWith("ms") ? 1 : 1000)))
    const opens = ms(getComputedStyle(one).transitionDuration)
    one.setAttribute("data-ending-style", "")
    const closes = ms(getComputedStyle(one).transitionDuration)
    one.removeAttribute("data-ending-style")
    return { opens, closes, origin: getComputedStyle(one).transformOrigin.split(" ").map(parseFloat) }
  })
  expect(timing.opens).toBe(150)
  expect(timing.closes).toBe(100)
  // The button is 36 wide, and the menu is under it, aligned with its start.
  expect(timing.origin[0]).toBeLessThan(40)
  expect(timing.origin[1]).toBeLessThan(5)
})

const titles = (page: Page) => shown(page, "Table").locator("tbody tr")

test("a row on its way leaves again from where it is", async ({ page }) => {
  await titles(page).first().scrollIntoViewIfNeeded()
  await last(page, "settle", 3000)
  const jump = await shown(page, "Table").evaluate(async (box) => {
    const row = [...box.querySelectorAll("tbody tr")].find((one) => one.textContent!.includes("Sous la lampe"))!
    const top = () => row.getBoundingClientRect().top
    box.querySelector("button")!.click()
    await new Promise((resolve) => setTimeout(resolve, 500))
    const before = top()
    box.querySelector<HTMLButtonElement>("[aria-label='Retirer Bruine']")!.click()
    await new Promise(requestAnimationFrame)
    return { by: Math.abs(top() - before), moving: getComputedStyle(row).translate }
  })
  expect(jump.moving).not.toBe("none")
  // The place of a row is 52 further.
  expect(jump.by).toBeLessThan(20)
})

test("rows that are sorted move to their new place", async ({ page }) => {
  await titles(page).first().scrollIntoViewIfNeeded()
  await last(page, "settle", 3000)
  const top = () => titles(page).filter({ hasText: "Sous la lampe" }).evaluate((row) => row.getBoundingClientRect().top)
  const before = await top()
  const after = await shown(page, "Table").evaluate(async (box) => {
    const row = [...box.querySelectorAll("tbody tr")].find((one) => one.textContent!.includes("Sous la lampe"))!
    box.querySelector("button")!.click()
    await new Promise(requestAnimationFrame)
    return row.getBoundingClientRect().top
  })
  // It is the last one now, but on its way.
  expect(Math.abs(after - before)).toBeLessThan(40)
  await expect.poll(top).toBeGreaterThan(before + 60)
  await expect(titles(page).last()).toContainText("Sous la lampe")
})

test("a removed row leaves", async ({ page }) => {
  await titles(page).first().scrollIntoViewIfNeeded()
  await last(page, "fade", 1000)
  await page.getByRole("button", { name: "Retirer Avant le jour" }).click()
  await expect(titles(page)).toHaveCount(4)
  const leaving = shown(page, "Table").locator("table[inert]")
  await expect(leaving).toContainText("Avant le jour")
  // Its cells are where they were: the album is under the album of the others.
  const left = (cell: Element) => cell.getBoundingClientRect().left
  const album = await leaving.locator("td").nth(1).evaluate(left)
  expect(album).toBeCloseTo(await titles(page).first().locator("td").nth(1).evaluate(left), 0)
  await expect(leaving).toHaveCount(0)
})

test("the last row stays whole while the rows above it leave", async ({ page }) => {
  await titles(page).first().scrollIntoViewIfNeeded()
  await last(page, "settle", 3000)
  const frame = shown(page, "Table").locator("[data-slot=table-container]")
  const height = () => frame.evaluate((one) => one.getBoundingClientRect().height)
  const before = await height()
  const seen = await frame.evaluate(async (box) => {
    const cut: number[] = []
    let moving = 0
    const watch = async () => {
      for (let i = 0; i < 20; i++) {
        await new Promise(requestAnimationFrame)
        const rows = [...box.querySelectorAll("tbody tr")]
        cut.push(Math.max(...rows.map((row) => row.getBoundingClientRect().bottom)) - box.getBoundingClientRect().bottom)
        if (getComputedStyle(rows.at(-1)!).translate !== "none") moving++
      }
    }
    const remove = (title: string) => box.querySelector<HTMLButtonElement>(`[aria-label='Retirer ${title}']`)!.click()
    remove("Marée haute")
    await watch()
    // The second one in the middle of the first motion, then a sort in the middle of both.
    remove("Sous la lampe")
    await watch()
    box.parentElement!.querySelector("button")!.click()
    await watch()
    return { cut: Math.max(...cut), moving }
  })
  expect(seen.moving, "the last row was on its way").toBeGreaterThan(30)
  expect(seen.cut, "how much of a row is under the edge").toBeLessThan(1)
  await expect.poll(height).toBeCloseTo(before - 2 * 52, 0)
})

for (const lines of [1, 2, 3]) {
  test(`a text of ${lines} line${lines > 1 ? "s" : ""} is gone before the title reaches it`, async ({ page }) => {
    const met = await page.locator("main").evaluate(async (main, count) => {
      const title = main.querySelector("h1")!
      const text = main.querySelector<HTMLElement>(".page-title-more")!
      text.style.whiteSpace = "pre"
      text.textContent = ["Un", "Deux", "Trois"].slice(0, count).join("\n")
      const frames = async () => {
        for (let i = 0; i < 3; i++) await new Promise(requestAnimationFrame)
      }
      await frames()
      const seen: { over: boolean; opacity: number }[] = []
      for (let top = 0; top <= 120; top += 2) {
        main.scrollTo(0, top)
        await frames()
        seen.push({ over: title.getBoundingClientRect().bottom > text.getBoundingClientRect().top + 0.5, opacity: Number(getComputedStyle(text).opacity) })
      }
      return { height: text.offsetHeight, first: seen[0], over: seen.filter((one) => one.over).map((one) => one.opacity) }
    }, lines)
    expect(met.height).toBe(20 * lines)
    expect(met.first).toEqual({ over: false, opacity: 1 })
    expect(met.over.length, "the title passes over the text").toBeGreaterThan(0)
    expect(Math.max(...met.over), "what is left of the text under the title").toBeLessThan(0.05)
  })
}

test("the title of the page shrinks with the scroll and stays, on one line", async ({ page }) => {
  const title = page.getByRole("heading", { level: 1 })
  const height = () => title.evaluate((one) => one.getBoundingClientRect().height)
  expect(await height()).toBeCloseTo(32, 0)
  await page.locator("main").evaluate((main) => main.scrollTo(0, 600))
  await expect.poll(height).toBeCloseTo(32 / 1.5, 0)
  await expect(title).toBeInViewport()
  const bar = await page.locator(".page-title").boundingBox()
  expect(bar!.y + bar!.height).toBeCloseTo(52, 0)
})

test.describe("with reduce motion", () => {
  test.use({ contextOptions: { reducedMotion: "reduce" } })

  for (const [name, open, slot] of popups) {
    test(`a ${name} only fades`, async ({ page }) => {
      await slow(page)
      await open(page)
      const content = page.locator(slot)
      await expect.poll(async () => (await look(content)).opacity, { intervals: [20] }).toBeGreaterThan(0.1)
      const middle = await look(content)
      expect(middle.opacity, "it fades").toBeLessThan(1)
      expect(middle.scale).toBe(1)
      expect(middle.translate).toMatch(/^(none|0px)$/)
    })
  }

  test("rows go to their new place at once", async ({ page }) => {
    await titles(page).first().scrollIntoViewIfNeeded()
    const moving = await shown(page, "Table").evaluate(async (box) => {
      box.querySelector("button")!.click()
      await new Promise(requestAnimationFrame)
      return [...box.querySelectorAll("tbody tr")].filter((row) => getComputedStyle(row).translate !== "none").length
    })
    expect(moving).toBe(0)
  })

  test("nothing else than a fade or a colour is animated", async ({ page }) => {
    const moved = await page.evaluate(() =>
      [...document.querySelectorAll("*")].flatMap((one) => getComputedStyle(one).transitionProperty.split(", ")).filter((name) => !["none", "opacity", "fill", "stroke"].includes(name) && !name.includes("color")),
    )
    expect(moved).toEqual([])
  })
})
