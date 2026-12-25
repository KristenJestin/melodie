// Every view of the shell, light and dark, at three widths, for the eyes: CI keeps the folder `captures` with the run.
import type { Locator, Page } from "@playwright/test"
import { account, expect, last, open, type Server, sidebar, test } from "./app"

const sizes = { 1440: 900, 800: 900, 360: 740 }
const narrow = (page: Page) => page.viewportSize()!.width === 360

/** Nothing moves any more: what opens has left its first frame, and every transition has ended. */
async function rest(page: Page) {
  await expect
    .poll(
      () =>
        page.evaluate(async () => {
          await document.fonts.ready
          for (let i = 0; i < 2; i++) await new Promise(requestAnimationFrame)
          return document.querySelectorAll("[data-starting-style]").length + document.getAnimations().length
        }),
      "what still moves",
    )
    .toBe(0)
}

/** The pointer leaves what it clicked, and the name shown there goes. */
async function away(page: Page) {
  await page.mouse.move(0, 0)
  await expect(page.getByRole("tooltip")).toHaveCount(0)
}

const drawer = (page: Page) => page.getByRole("dialog", { name: "Menu" })
async function openDrawer(page: Page) {
  await page.getByRole("button", { name: "Menu", exact: true }).click()
  await expect(drawer(page)).toBeVisible()
  await away(page)
  await rest(page)
}

/** In a narrow window the account is in the drawer. */
async function openAccount(page: Page) {
  await open(page)
  if (narrow(page)) await openDrawer(page)
  await account(page).click()
  await expect(page.getByRole("menuitem", { name: "Thème" })).toBeVisible()
}

/** With the key alone, as somebody would: a focus given by a script may not be shown. */
async function tabTo(page: Page, wanted: Locator) {
  for (let i = 0; i < 10; i++) {
    await page.keyboard.press("Tab")
    if (await wanted.evaluate((one) => one === document.activeElement)) return
  }
  await expect(wanted, "the key reaches it").toBeFocused()
}

/** The provider sent the person back, and the server refused: its page says with which status. */
const refused = (status: number, title: string) => async (page: Page) => {
  await page.route("**/v1/sign-in/return**", async (route) => {
    const built = await (await route.fetch({ url: new URL("/", route.request().url()).href })).text()
    await route.fulfill({ status, contentType: "text/html", body: built.replace("</head>", `<meta name="refused" content="${status}" /></head>`) })
  })
  await page.goto("/v1/sign-in/return?state=invented&code=invented")
  await expect(page.getByRole("heading", { name: title })).toBeVisible()
}

type View = { widths?: number[]; reach: (page: Page, server: Server) => Promise<void> }

const views: Record<string, View> = {
  home: { reach: (page) => open(page) },
  "menu-folded": {
    widths: [1440, 800],
    reach: async (page) => {
      await open(page)
      await page.getByRole("button", { name: "Replier le menu" }).click()
      await away(page)
      await expect.poll(() => sidebar(page).evaluate((one) => one.getBoundingClientRect().width)).toBe(40)
    },
  },
  "account-menu": { reach: openAccount },
  "account-menu-theme": {
    reach: async (page) => {
      await openAccount(page)
      await page.getByRole("menuitem", { name: "Thème" }).click()
      await expect(page.getByRole("menuitemradio", { name: "Sombre" })).toBeVisible()
    },
  },
  drawer: {
    widths: [360],
    reach: async (page) => {
      await open(page)
      await openDrawer(page)
    },
  },
  "sign-in": {
    reach: async (page, server) => {
      server.state = "signed-out"
      await page.goto("/")
      await expect(page.getByRole("button", { name: "Se connecter" })).toBeVisible()
    },
  },
  "not-found": {
    reach: async (page) => {
      await open(page, "/nowhere/at/all")
      await expect(page.getByText("Cette page n’existe pas")).toBeVisible()
    },
  },
  loading: {
    reach: async (page, server) => {
      server.state = "silent"
      await page.goto("/")
      await expect(page.getByText("Chargement")).toBeVisible()
      // The mark never stops here: its line is taken once it has become the one of the wait.
      await page.waitForTimeout(500)
    },
  },
  error: {
    reach: async (page, server) => {
      server.state = "failing"
      await page.goto("/")
      await expect(page.getByRole("alert")).toContainText("Cette page n’a pas pu se charger")
    },
  },
  "gone-at-start": {
    reach: async (page, server) => {
      server.state = "gone"
      await page.goto("/")
      await expect(page.getByRole("alert")).toContainText("Le serveur ne répond pas")
    },
  },
  "gone-later": {
    reach: async (page, server) => {
      await open(page)
      await server.becomes("gone")
      await expect(page.getByRole("status").filter({ hasText: "Le serveur ne répond plus depuis" })).toHaveCSS("opacity", "1")
    },
  },
  expired: {
    reach: async (page, server) => {
      await open(page)
      await server.becomes("signed-out")
      await expect(page.getByRole("dialog", { name: "Reconnecte-toi" })).toBeVisible()
    },
  },
  "refused-401": { reach: refused(401, "Cette connexion n’est plus valable") },
  "refused-403": { reach: refused(403, "Ce compte n’entre pas ici") },
  "refused-503": { reach: refused(503, "La connexion ne répond pas") },
  "focus-visible": {
    reach: async (page) => {
      await open(page)
      if (narrow(page)) {
        await tabTo(page, page.getByRole("button", { name: "Menu", exact: true }))
        await page.keyboard.press("Enter")
        await expect.poll(() => drawer(page).evaluate((one) => one.contains(document.activeElement)), "the focus is in the drawer").toBe(true)
        await rest(page)
      }
      const link = page.getByRole("navigation", { name: "Musique" }).getByRole("link").first()
      await tabTo(page, link)
      await expect(link).toHaveCSS("outline-style", "solid")
      await expect(page.getByRole("tooltip")).toHaveCount(0)
    },
  },
}

/** One image of the frames of a motion, each under its moment. */
async function sheet(page: Page, path: string, frames: [string, Buffer][]) {
  const other = await page.context().browser()!.newPage({ viewport: { width: 1400, height: 200 } })
  await other.setContent(
    `<body style="margin:0;display:flex;flex-wrap:wrap;gap:12px;padding:12px;background:#888;font:12px sans-serif">${frames
      .map(([name, png]) => `<figure style="margin:0"><img src="data:image/png;base64,${png.toString("base64")}"><figcaption>${name}</figcaption></figure>`)
      .join("")}</body>`,
  )
  await other.screenshot({ path, fullPage: true })
  await other.close()
}

// Long enough for the motion to be caught before it ends, however late CI is. It is then held, and put at each moment.
const SLOWER = 40

/** Lengthens every duration alike, so that what moves together keeps its proportions. */
async function slow(page: Page) {
  for (const name of ["answer", "hover", "fade", "panel", "settle", "fold"]) {
    const real = await page.evaluate((one) => {
      const value = getComputedStyle(document.documentElement).getPropertyValue(`--duration-${one}`).trim()
      return parseFloat(value) * (value.endsWith("ms") ? 1 : 1000)
    }, name)
    await last(page, name, real * SLOWER)
  }
}

type Held = { held: Animation[] }

/** Stops the page in its movement, once `moving` has begun its own. */
async function hold(page: Page, moving: Locator) {
  await expect
    .poll(() => moving.evaluate((one) => (one.hasAttribute("data-starting-style") ? 0 : one.getAnimations().length)), "it has begun to move")
    .toBeGreaterThan(0)
  await page.evaluate(async () => {
    // What moves with it may begin a frame later.
    for (let i = 0; i < 2; i++) await new Promise(requestAnimationFrame)
    const held = document.getAnimations()
    for (const one of held) one.pause()
    Object.assign(globalThis, { held })
  })
}

/** The held page at each of these moments, in milliseconds of the real motion. */
async function frames(page: Page, moments: number[], clip: { x: number; y: number; width: number; height: number }, name = "") {
  const taken: [string, Buffer][] = []
  for (const moment of moments) {
    await page.evaluate((to) => {
      for (const one of (globalThis as unknown as Held).held) one.currentTime = to
    }, moment * SLOWER)
    taken.push([`${name}${moment} ms`, await page.screenshot({ clip })])
  }
  return taken
}

/** A click with no pointer: no name comes over what is looked at. */
const press = (button: Locator) => button.evaluate((one: HTMLElement) => one.click())

for (const theme of ["light", "dark"] as const) {
  test.describe(theme, () => {
    test.use({ colorScheme: theme })

    for (const [width, height] of Object.entries(sizes)) {
      for (const [name, { widths, reach }] of Object.entries(views)) {
        if (widths && !widths.includes(Number(width))) continue
        test(`capture of ${name} at ${width} px`, async ({ page, server }) => {
          await page.setViewportSize({ width: Number(width), height })
          await reach(page, server)
          await rest(page)
          await page.screenshot({ path: `captures/app/${theme}-${width}-${name}.png` })
        })
      }
    }

    test.describe("the motion", () => {
      test.use({ viewport: { width: 1440, height: 900 } })
      const file = (what: string) => `captures/app/${theme}-motion-${what}.png`
      const menu = { x: 0, y: 0, width: 320, height: 900 }
      const fold = [0, 30, 60, 100, 160, 260]

      test("of the menu that folds", async ({ page, server: _ }) => {
        await open(page)
        await slow(page)
        await press(page.getByRole("button", { name: "Replier le menu" }))
        await hold(page, sidebar(page))
        await sheet(page, file("menu-folding"), await frames(page, fold, menu))
      })

      test("of the menu turned back in the middle", async ({ page, server: _ }) => {
        await open(page)
        await slow(page)
        await press(page.getByRole("button", { name: "Replier le menu" }))
        await hold(page, sidebar(page))
        const there = await frames(page, [0, 20, 40], menu, "folding, ")
        const width = await sidebar(page).evaluate((one) => one.getBoundingClientRect().width)
        expect(width, "it is on its way").toBeGreaterThan(40)
        expect(width, "it is on its way").toBeLessThan(226)
        await press(page.getByRole("button", { name: "Déplier le menu" }))
        await expect(page.getByRole("button", { name: "Replier le menu" })).toHaveCount(1)
        await hold(page, sidebar(page))
        await sheet(page, file("menu-turned-back"), [...there, ...(await frames(page, fold, menu, "turned back, "))])
      })

      test("of the account menu that opens", async ({ page, server: _ }) => {
        await open(page)
        await slow(page)
        await account(page).click()
        await hold(page, page.getByRole("menu"))
        await sheet(page, file("account-menu"), await frames(page, [0, 15, 30, 60, 100, 150], { x: 0, y: 640, width: 320, height: 260 }))
      })

      test("of the drawer that opens", async ({ page, server: _ }) => {
        await page.setViewportSize({ width: 360, height: 740 })
        await open(page)
        await slow(page)
        await press(page.getByRole("button", { name: "Menu", exact: true }))
        await hold(page, drawer(page))
        await sheet(page, file("drawer"), await frames(page, fold, { x: 0, y: 0, width: 360, height: 740 }))
      })

      test("of the band of the lost server", async ({ page, server }) => {
        await open(page)
        await slow(page)
        await server.becomes("gone")
        await hold(page, page.locator(".unfold"))
        await sheet(page, file("band"), await frames(page, fold, { x: 220, y: 0, width: 660, height: 240 }))
      })

      test("of a page that settles", async ({ page, server: _ }) => {
        await open(page, "/nowhere/at/all")
        await slow(page)
        await press(page.getByRole("button", { name: "Retour à l’accueil" }))
        await expect(page.getByRole("heading", { name: "Accueil" })).toHaveCount(1)
        await hold(page, page.locator(".page"))
        await sheet(page, file("page"), await frames(page, [0, 20, 40, 80, 140, 220], { x: 220, y: 0, width: 660, height: 460 }))
      })
    })
  })
}
