import type { Locator, Page } from "@playwright/test"
import { expect, last, shown, test } from "./page"

const changing = (page: Page) => shown(page, "Mark").locator("[data-name=changing]")
const line = (page: Page) => changing(page).locator("[data-slot=mark] svg")
const say = (page: Page, word: string) => changing(page).getByRole("button", { name: word, exact: true }).click()

/** The heights of the longest stroke, at equal lengths of the line. */
const heights = (svg: Locator) =>
  svg.evaluate((element) => {
    const drawn = [...element.children].map((path) => path.getAttribute("d")!).sort((a, b) => b.length - a.length)[0]
    return drawn.slice(1).split("L").map((point) => Number(point.split(" ")[1]))
  })
const furthest = (a: number[], b: number[]) => Math.max(...a.map((value, i) => Math.abs(value - b[i])))

test("a state that changes in the middle of a motion starts from the line as it is", async ({ page }) => {
  await line(page).scrollIntoViewIfNeeded()
  await last(page, "fold", 4000)
  await say(page, "Serveur perdu")
  // The middle of the fall, and the change to another state, read in one go: no frame between them.
  await page.waitForTimeout(1500)
  const jump = await changing(page).evaluate(async (box) => {
    const read = () => box.querySelector("svg path")!.getAttribute("d")!.slice(1).split("L").map((point) => Number(point.split(" ")[1]))
    const button = [...box.querySelectorAll("button")].find((one) => one.textContent === "Terminé")!
    const top = Math.min(...read())
    const before = read()
    button.click()
    await new Promise(requestAnimationFrame)
    await new Promise(requestAnimationFrame)
    const after = read()
    return { top, moved: Math.max(...before.slice(0, 80).map((value, i) => Math.abs(value - after[i]))) }
  })
  // Between the top of the line at rest, 20, and the flat line, 52.
  expect(jump.top).toBeGreaterThan(22)
  expect(jump.top).toBeLessThan(51)
  expect(jump.moved, "how far the line jumped").toBeLessThan(3)
})

test("a wait under 400 ms shows no loading", async ({ page }) => {
  await line(page).scrollIntoViewIfNeeded()
  const rest = await heights(line(page))
  const during = changing(page).evaluate(async (box, until) => {
    const mark = box.querySelector("svg")!
    const click = (word: string) => [...box.querySelectorAll("button")].find((one) => one.textContent === word)!.click()
    const seen = new Set<string>()
    click("Chargement")
    const start = performance.now()
    while (performance.now() - start < until) {
      seen.add(mark.innerHTML)
      await new Promise(requestAnimationFrame)
    }
    click("Au repos")
    return seen.size
  }, 300)
  expect(await during, "how many drawings while it waited").toBe(1)
  await page.waitForTimeout(500)
  expect(await heights(line(page))).toEqual(rest)
})

test("a wait over 400 ms shows the loading, and its word", async ({ page }) => {
  await line(page).scrollIntoViewIfNeeded()
  const rest = await heights(line(page))
  await say(page, "Chargement")
  await expect(changing(page).locator("[data-slot=mark]")).toContainText("Chargement")
  await expect.poll(async () => furthest(await heights(line(page)).then((all) => all.slice(0, 60)), rest.slice(0, 60))).toBeGreaterThan(5)
})

test("a button that waits shows the mark after 400 ms, and keeps its size and its name", async ({ page }) => {
  const button = shown(page, "Button").locator("[data-name=waiting]").getByRole("button", { name: "Enregistrer" }).first()
  const before = await button.boundingBox()
  const early = await button.evaluate(async (one) => {
    ;(one as HTMLButtonElement).click()
    const start = performance.now()
    while (performance.now() - start < 300) await new Promise(requestAnimationFrame)
    return { paths: one.querySelectorAll("[data-slot=mark] path").length, words: getComputedStyle(one.querySelector("span")!).opacity }
  })
  expect(early).toEqual({ paths: 0, words: "1" })
  await expect(button.locator("[data-slot=mark] path")).not.toHaveCount(0)
  await expect(button).toHaveAttribute("aria-disabled", "true")
  const after = await button.boundingBox()
  expect([after!.width, after!.height]).toEqual([before!.width, before!.height])
})

test("a mark out of the screen is not drawn", async ({ page }) => {
  const playing = shown(page, "Table").locator("[data-slot=mark] svg")
  await expect(playing).not.toBeInViewport()
  await expect(playing.locator("path")).toHaveCount(0)
  await playing.scrollIntoViewIfNeeded()
  await expect(playing.locator("path")).toHaveCount(2)
  const moves = async () => {
    const before = await playing.innerHTML()
    await page.waitForTimeout(200)
    return (await playing.innerHTML()) !== before
  }
  expect(await moves()).toBe(true)
  await page.locator("main").evaluate((main) => main.scrollTo(0, 0))
  await expect(playing).not.toBeInViewport()
  await page.waitForTimeout(100)
  expect(await moves()).toBe(false)
})

test("a small mark is heavier", async ({ page }) => {
  const width = (size: number) => shown(page, "Mark").locator(`svg.size-${size}`).last().locator("path").first().getAttribute("stroke-width").then(Number)
  expect(await width(40)).toBeCloseTo(9.6, 2)
  expect(await width(32)).toBeCloseTo(9.6 * 1.14, 2)
  expect(await width(24)).toBeCloseTo(9.6 * 1.28, 2)
  expect(await width(16)).toBeCloseTo(9.6 * 1.42, 2)
})

test.describe("with reduce motion", () => {
  test.use({ contextOptions: { reducedMotion: "reduce" } })

  test("the mark is still, progress goes on filling, a lost server is the flat line", async ({ page }) => {
    await line(page).scrollIntoViewIfNeeded()
    const rest = await heights(line(page))
    const all = shown(page, "Mark")
    // Past the 400 ms of those that load.
    await page.waitForTimeout(700)
    const before = await all.locator("svg").evaluateAll((marks) => marks.map((mark) => mark.innerHTML))
    await page.waitForTimeout(300)
    expect(await all.locator("svg").evaluateAll((marks) => marks.map((mark) => mark.innerHTML))).toEqual(before)

    await say(page, "Première analyse")
    // Over the faint line, how long the pink one is.
    const filled = () => line(page).evaluate((svg) => (svg.querySelector(".stroke-track") ? svg.querySelector(".stroke-primary")!.getAttribute("d")!.split("L").length : 0))
    await expect.poll(filled).toBeGreaterThan(70)
    const some = await filled()
    await say(page, "+ 20 %")
    await expect.poll(filled).toBeGreaterThan(some + 30)

    await say(page, "Serveur perdu")
    const flat = await heights(line(page))
    expect(Math.max(...flat.slice(0, 80)) - Math.min(...flat.slice(0, 80))).toBeLessThan(1)
    await say(page, "Lecture en cours")
    expect(await heights(line(page))).toEqual(rest)
  })
})
