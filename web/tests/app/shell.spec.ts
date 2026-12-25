import type { Page } from "@playwright/test"
import { account, ALEX, expect, last, open, sidebar, test, token } from "./app"

const focused = (page: Page) =>
  page.evaluate(() => {
    const one = document.activeElement as HTMLElement
    const { outlineStyle, outlineWidth, outlineColor } = getComputedStyle(one)
    return { name: one.getAttribute("aria-label") ?? one.innerText, ring: outlineStyle === "solid" && outlineWidth === "2px", color: outlineColor }
  })

for (const [width, names] of [
  [1440, ["Aller au contenu", "Mélodie, accueil", "Replier le menu", "Accueil", `${ALEX.email}, compte et réglages`]],
  [360, ["Aller au contenu", "Menu", "Mélodie, accueil"]],
] as const) {
  test(`at ${width} px, the keyboard alone reaches everything, and the focus is seen`, async ({ page, server }) => {
    await page.setViewportSize({ width, height: 900 })
    await open(page)
    const pink = await token(page, "ring")
    const reached: string[] = []
    for (;;) {
      await page.keyboard.press("Tab")
      if (await page.evaluate(() => document.activeElement === document.body)) break
      const now = await focused(page)
      expect(now, `the focus on "${now.name}"`).toMatchObject({ ring: true, color: pink })
      reached.push(now.name)
      expect(reached.length, "it goes round").toBeLessThan(20)
    }
    expect(reached).toEqual(names)
    expect(server.state).toBe("signed-in")
  })
}

test("the first key goes over the menu, to the content", async ({ page, server: _ }) => {
  await open(page)
  await page.keyboard.press("Tab")
  await expect(page.getByRole("link", { name: "Aller au contenu" })).toBeInViewport({ ratio: 1 })
  await page.keyboard.press("Enter")
  await expect(page.locator("main")).toBeFocused()
})

test("the menu shows the pages that exist, and says which one is open", async ({ page, server: _ }) => {
  await open(page)
  const links = page.getByRole("navigation", { name: "Musique" }).getByRole("link")
  await expect(links).toHaveText(["Accueil"])
  await expect(links).toHaveAttribute("aria-current", "page")
  await account(page).click()
  // Its first page comes with #152: no entry leads nowhere.
  await expect(page.getByRole("menuitem")).toHaveText(["Thème", "Langue", "Se déconnecter"])
})

test("the menu folds to its icons, and stays folded at the next visit", async ({ page, server: _ }) => {
  await open(page)
  const width = () => sidebar(page).evaluate((one) => one.getBoundingClientRect().width)
  const icon = () => sidebar(page).locator("nav svg").evaluate((one) => one.getBoundingClientRect().left)
  expect(await width()).toBe(226)
  const place = await icon()
  await page.getByRole("button", { name: "Replier le menu" }).click()
  await expect.poll(width).toBe(40)
  expect(await icon(), "the icon did not move").toBe(place)
  await expect(sidebar(page).locator("nav a span").last()).toHaveCSS("opacity", "0")
  await page.mouse.move(0, 0)
  await sidebar(page).getByRole("link", { name: "Accueil", exact: true }).hover()
  await expect(page.getByRole("tooltip")).toHaveText("Accueil")
  await open(page)
  expect(await width()).toBe(40)
})

test("a click in the middle of the folding turns it back from where it is", async ({ page, server: _ }) => {
  await open(page)
  await last(page, "fold", 3000)
  const seen = await page.evaluate(async () => {
    const menu = document.querySelector("aside")!
    const button = menu.querySelector("button")!
    const width = () => menu.getBoundingClientRect().width
    const frames = async (count: number) => {
      const widths: number[] = []
      for (let i = 0; i < count; i++) {
        await new Promise(requestAnimationFrame)
        widths.push(width())
      }
      return widths
    }
    button.click()
    while (width() > 160) await new Promise(requestAnimationFrame)
    const before = width()
    button.click()
    return { before, after: await frames(20) }
  })
  expect(seen.before).toBeGreaterThan(60)
  const steps = [seen.before, ...seen.after]
  // The curve starts fast: a frame that CI draws late makes a large step, never one to an end.
  expect(steps[1]).toBeLessThan(220)
  expect(Math.min(...seen.after), "it does not finish its folding first").toBeGreaterThan(seen.before - 40)
  expect(seen.after.at(-1)!).toBeGreaterThan(seen.before)
})

test("the theme and the language are chosen in the account menu, at once and for the next visit", async ({ page, server: _ }) => {
  await open(page)
  const html = page.locator("html")
  await account(page).click()
  await page.getByRole("menuitem", { name: "Thème" }).click()
  await expect(page.getByRole("menuitemradio", { name: "Comme l’appareil" })).toHaveAttribute("aria-checked", "true")
  await page.getByRole("menuitemradio", { name: "Sombre" }).click()
  await expect(html).toHaveClass(/dark/)
  // The key closes the menu of the themes, then the one it came from.
  await page.keyboard.press("Escape")
  await expect(page.getByRole("menu")).toHaveCount(1)
  await page.keyboard.press("Escape")
  await expect(page.getByRole("menu")).toHaveCount(0)
  await account(page).click()
  await page.getByRole("menuitem", { name: "Langue" }).click()
  await page.getByRole("menuitemradio", { name: "English" }).click()
  await expect(html).toHaveAttribute("lang", "en")
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Home")
  await open(page)
  await expect(html).toHaveClass(/dark/)
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Home")
})

test("the dark is there before the page is drawn", async ({ page, server: _ }) => {
  await page.addInitScript(() => localStorage.setItem("theme", "dark"))
  await page.route("**/assets/*.js", () => {})
  await page.goto("/", { waitUntil: "commit" })
  await expect(page.locator("html")).toHaveClass(/dark/)
})

test("a narrow window has its menu in a drawer, which slides and gives the focus back", async ({ page, server: _ }) => {
  await page.setViewportSize({ width: 360, height: 740 })
  await open(page)
  await expect(sidebar(page)).toBeHidden()
  const button = page.getByRole("button", { name: "Menu", exact: true })
  await button.click()
  const drawer = page.getByRole("dialog", { name: "Menu" })
  await expect(drawer.getByRole("link", { name: "Accueil", exact: true })).toBeVisible()
  await expect(account(page)).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(drawer).toHaveCount(0)
  await expect(button).toBeFocused()
  await button.click()
  await drawer.getByRole("link", { name: "Accueil", exact: true }).click()
  await expect(drawer).toHaveCount(0)
})

test("an address that is too long is shortened, whole on hover and for a screen reader", async ({ page, server }) => {
  const email = `a-very-long-invented-name-that-never-ends-${"x".repeat(60)}@example.com`
  server.account = { email, role: "listener" }
  await open(page)
  await expect(account(page)).toHaveAccessibleName(`${email}, compte et réglages`)
  await expect(account(page)).toHaveAttribute("title", email)
  await expect(account(page)).toHaveAttribute("data-role", "listener")
  const text = account(page).getByText(email)
  expect(await text.evaluate((one) => one.scrollWidth > one.clientWidth)).toBe(true)
  expect(await sidebar(page).evaluate((one) => one.scrollWidth)).toBeLessThanOrEqual(226)
})

test("what the server says is shown as text, whatever it holds", async ({ page, server }) => {
  const email = `<img src=x onerror="document.title='run'"><b>bold</b>@example.com`
  server.account = { email, role: "listener" }
  await open(page)
  await expect(account(page).getByText(email)).toHaveCount(1)
  await expect(account(page).locator("img, b")).toHaveCount(0)
  await expect(page).not.toHaveTitle("run")
})

test("the policy refuses an inline script", async ({ page }) => {
  await page.goto("/")
  const refused = await page.evaluate(async () => {
    const said = new Promise<string>((resolve) => addEventListener("securitypolicyviolation", (event) => resolve(event.effectiveDirective)))
    const script = document.createElement("script")
    script.textContent = "document.title = 'run'"
    document.head.append(script)
    return said
  })
  expect(refused).toBe("script-src-elem")
  await expect(page).not.toHaveTitle("run")
})

for (const width of [1440, 800, 360]) {
  test(`nothing is wider than a window of ${width} px, nor with a text at 200 %`, async ({ page, server }) => {
    await page.setViewportSize({ width, height: 900 })
    const wider = () => page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
    await open(page)
    expect(await wider()).toBeLessThanOrEqual(0)
    await page.evaluate(() => (document.documentElement.style.fontSize = "200%"))
    expect(await wider()).toBeLessThanOrEqual(0)
    server.state = "signed-out"
    await page.goto("/")
    await expect(page.getByRole("button", { name: "Se connecter" })).toBeVisible()
    expect(await wider()).toBeLessThanOrEqual(0)
  })
}

test.describe("with reduce motion", () => {
  test.use({ contextOptions: { reducedMotion: "reduce" } })

  test("the menu folds at once, and its words fade", async ({ page, server: _ }) => {
    await open(page)
    await last(page, "hover", 3000)
    const seen = await page.evaluate(async () => {
      const menu = document.querySelector("aside")!
      menu.querySelector("button")!.click()
      for (let i = 0; i < 4; i++) await new Promise(requestAnimationFrame)
      return { width: menu.getBoundingClientRect().width, word: Number(getComputedStyle(menu.querySelector("nav a > span:last-child")!).opacity) }
    })
    expect(seen.width).toBe(40)
    expect(seen.word).toBeGreaterThan(0)
  })
})
