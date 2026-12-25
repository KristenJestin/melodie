// Every component in every state, light and dark, for the eyes: CI keeps the folder `captures` with the run.
import type { Locator, Page } from "@playwright/test"
import { expect, last, shown, test, token } from "./page"

// High enough for the whole page: nothing scrolls under the pointer.
const whole = { width: 1280, height: 4000 }
const file = (theme: string, name: string) => `captures/${theme}/${name}.png`

/** One image of the same element in several states, each under its name. */
async function sheet(page: Page, path: string, states: [string, Buffer][]) {
  const other = await page.context().browser()!.newPage({ viewport: { width: 1000, height: 200 } })
  await other.setContent(
    `<body style="margin:0;display:flex;flex-wrap:wrap;gap:12px;padding:12px;background:#888;font:12px sans-serif">${states
      .map(([name, png]) => `<figure style="margin:0"><img src="data:image/png;base64,${png.toString("base64")}"><figcaption>${name}</figcaption></figure>`)
      .join("")}</body>`,
  )
  await other.screenshot({ path, fullPage: true })
  await other.close()
}

/** By how much the page is wider than its window. */
const wider = (page: Page) => page.locator("main").evaluate((main) => main.scrollWidth - main.clientWidth)

/** To the middle of the window, away from the title that stays. */
const centre = (element: Locator) => element.evaluate((one) => one.scrollIntoView({ block: "center" }))

/** What is around the element is taken too: an outline is drawn outside. */
async function around(page: Page, element: Locator) {
  if (!(await element.evaluate((one) => one.closest("[popover]")))) await centre(element)
  const box = (await element.boundingBox())!
  return page.screenshot({ clip: { x: box.x - 8, y: box.y - 8, width: box.width + 16, height: box.height + 16 } })
}

for (const theme of ["light", "dark"] as const) {
  test.describe(theme, () => {
    test.use({ colorScheme: theme })

    test("every component at rest", async ({ page }) => {
      await page.setViewportSize({ width: 1280, height: 1600 })
      for (const name of ["Mark", "Button", "ThemeSwitch", "Frame", "Input", "Slider", "Cover", "Table", "Empty"]) {
        await centre(shown(page, name))
        await page.waitForTimeout(600)
        await shown(page, name).screenshot({ path: file(theme, name.toLowerCase()) })
      }
    })

    test("the mark in its six states, moment after moment", async ({ page }) => {
      const box = shown(page, "Mark").locator("[data-name=changing]")
      const mark = box.locator("[data-slot=mark]")
      const states: [string, Buffer][] = []
      for (const word of ["Chargement", "Première analyse", "Lecture en cours", "Terminé", "Serveur perdu", "Au repos"]) {
        await box.getByRole("button", { name: word }).click()
        for (const moment of ["1", "2", "3", "4"]) {
          await page.waitForTimeout(150)
          states.push([`${word} ${moment}`, await around(page, mark)])
        }
        await page.waitForTimeout(600)
        states.push([`${word}, later`, await around(page, mark)])
      }
      await sheet(page, file(theme, "mark-states"), states)
    })

    test("a menu, opened and used", async ({ page }) => {
      await centre(shown(page, "Menu"))
      await shown(page, "Menu").getByRole("button").click()
      const menu = page.getByRole("menu")
      const states: [string, Buffer][] = []
      const take = async (name: string) => {
        await page.waitForTimeout(400)
        states.push([name, await around(page, menu)])
      }
      await take("open")
      await page.getByRole("menuitem", { name: "Renommer" }).hover()
      await take("an item under the pointer")
      await page.getByRole("menuitem", { name: "Supprimer" }).hover()
      await take("delete under the pointer")
      await sheet(page, file(theme, "menu"), states)
      await page.screenshot({ path: file(theme, "menu-in-page") })
      await page.getByRole("menuitem", { name: "Ordre" }).click()
      await expect(page.getByRole("menuitemradio", { name: "Titre" })).toBeChecked()
      await page.getByRole("menuitemradio", { name: "Artiste" }).hover()
      await page.waitForTimeout(400)
      await page.screenshot({ path: file(theme, "menu-choices") })
    })

    test("the switch of the theme, under the pointer and focused", async ({ page }) => {
      const themes = shown(page, "ThemeSwitch").getByRole("group")
      const one = themes.getByRole("button", { name: "Sombre" })
      const states: [string, Buffer][] = [["rest", await around(page, themes)]]
      await one.hover()
      await page.waitForTimeout(300)
      states.push(["hover", await around(page, themes)])
      await page.mouse.move(0, 0)
      await page.keyboard.press("Shift")
      await one.focus()
      await expect(one).toHaveCSS("outline-style", "solid")
      states.push(["focus", await around(page, themes)])
      await sheet(page, file(theme, "theme-switch-states"), states)
    })

    test("the dialogs", async ({ page }) => {
      for (const [name, button] of [["dialog", "Inviter quelqu’un"], ["dialog-delete", "Supprimer la playlist"], ["dialog-stays", "Reprendre"], ["drawer", "Panneau"]] as const) {
        await centre(shown(page, "Dialog"))
        await shown(page, "Dialog").getByRole("button", { name: button }).click()
        await page.waitForTimeout(500)
        await page.screenshot({ path: file(theme, name) })
        await page.keyboard.press("Escape")
        await page.waitForTimeout(300)
      }
    })

    test("the tooltips, and an icon that is on", async ({ page }) => {
      await page.setViewportSize(whole)
      const beside = async () => {
        const box = (await shown(page, "Tooltip").boundingBox())!
        return page.screenshot({ clip: { x: box.x - 60, y: box.y, width: 460, height: box.height + 24 } })
      }
      const states: [string, Buffer][] = []
      for (const [i, side] of ["top", "bottom", "left", "right"].entries()) {
        await shown(page, "Tooltip").getByRole("button").nth(i).hover()
        await page.waitForTimeout(1200)
        states.push([side, await beside()])
      }
      await shown(page, "Tooltip").getByRole("button").first().click()
      await page.mouse.move(0, 0)
      await page.waitForTimeout(400)
      states.push(["liked", await beside()])
      await sheet(page, file(theme, "tooltip"), states)
    })

    test("the toasts", async ({ page }) => {
      const states: [string, Buffer][] = []
      // Three at most are on the page together.
      for (const types of [["plain", "success", "info"], ["warning", "error", "loading"]]) {
        await page.reload()
        for (const type of types) await page.locator(`[data-toast=${type}]`).click()
        await expect(page.locator("[data-slot=toast]")).toHaveCount(3)
        await page.waitForTimeout(900)
        states.push([types.join(", "), await page.screenshot({ clip: { x: 860, y: 600, width: 420, height: 300 } })])
      }
      await sheet(page, file(theme, "toast"), states)
    })

    test("an input that is focused and filled", async ({ page }) => {
      const input = shown(page, "Input").getByRole("textbox").first()
      await input.fill("Matins lents")
      await page.waitForTimeout(300)
      await shown(page, "Input").screenshot({ path: file(theme, "input-focus") })
    })

    test("a slider under the pointer and focused", async ({ page }) => {
      await page.setViewportSize(whole)
      const states: [string, Buffer][] = []
      for (const name of ["Position dans le morceau", "Volume"]) {
        const slider = shown(page, "Slider").locator("[data-slot=slider]").filter({ has: page.getByRole("slider", { name }) }).first()
        await slider.locator("[data-slot=slider-thumb]").hover()
        await page.waitForTimeout(300)
        states.push([`${name}, hover`, await around(page, slider)])
        await page.mouse.move(0, 0)
        await page.keyboard.press("Tab")
        await slider.getByRole("slider").focus()
        await page.waitForTimeout(300)
        states.push(["focus", await around(page, slider)])
      }
      await sheet(page, file(theme, "slider-states"), states)
    })

    test("a row under the pointer, and rows on their way", async ({ page }) => {
      const table = shown(page, "Table")
      await page.setViewportSize(whole)
      await table.locator("tbody tr").nth(3).hover()
      await page.waitForTimeout(500)
      await table.screenshot({ path: file(theme, "table-hover") })
      // The page is taken, not the element: Playwright waits for an element to stop before it takes it.
      const box = (await table.boundingBox())!
      const moving = (name: string) => page.screenshot({ path: file(theme, name), clip: box })
      await last(page, "settle", 1500)
      await last(page, "fade", 1500)
      await table.getByRole("button", { name: "Trier par titre" }).click()
      await page.waitForTimeout(150)
      await moving("table-sorting")
      await page.waitForTimeout(1600)
      await table.getByRole("button", { name: "Retirer Marée haute" }).click()
      await page.waitForTimeout(150)
      expect((await table.boundingBox())!.height, "the frame is still closing").toBeGreaterThan(box.height - 52)
      await moving("table-removing")
    })

    test("the title of the page, large, on its way and small", async ({ page }) => {
      const states: [string, Buffer][] = []
      for (const top of [0, 25, 400]) {
        await page.locator("main").evaluate((main, to) => main.scrollTo(0, to), top)
        await page.waitForTimeout(200)
        states.push([`${top} px of scroll`, await page.screenshot({ clip: { x: 0, y: 0, width: 960, height: 180 } })])
      }
      await sheet(page, file(theme, "page-title"), states)
    })

    test("the page in a narrow window", async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 844 })
      await page.waitForTimeout(700)
      await page.screenshot({ path: file(theme, "narrow") })
      expect(await wider(page)).toBe(0)
      await centre(shown(page, "Table"))
      await page.waitForTimeout(700)
      await page.screenshot({ path: file(theme, "narrow-table") })
    })

    test("the text at 200 %", async ({ page }) => {
      await page.setViewportSize({ width: 1280, height: 1800 })
      await page.evaluate(() => (document.documentElement.style.fontSize = "200%"))
      for (const name of ["Mark", "Button", "Input", "Slider", "Cover", "Table", "Empty"]) {
        await centre(shown(page, name))
        await page.waitForTimeout(700)
        await shown(page, name).screenshot({ path: file(theme, `200-${name.toLowerCase()}`) })
      }
      await centre(shown(page, "Dialog"))
      await shown(page, "Dialog").getByRole("button", { name: "Inviter quelqu’un" }).click()
      await page.waitForTimeout(500)
      await page.screenshot({ path: file(theme, "200-dialog") })
      await page.keyboard.press("Escape")
      await centre(shown(page, "Menu"))
      await shown(page, "Menu").getByRole("button").click()
      await page.waitForTimeout(500)
      await page.screenshot({ path: file(theme, "200-menu") })
      expect(await wider(page)).toBe(0)
    })

    test("the question, the tooltip and the toasts at 200 %", async ({ page }) => {
      await page.setViewportSize({ width: 1280, height: 1200 })
      await page.evaluate(() => (document.documentElement.style.fontSize = "200%"))
      await centre(shown(page, "Dialog"))
      await shown(page, "Dialog").getByRole("button", { name: "Supprimer la playlist" }).click()
      await page.waitForTimeout(500)
      await page.screenshot({ path: file(theme, "200-dialog-delete") })
      await page.keyboard.press("Escape")
      await expect(page.getByRole("alertdialog")).toHaveCount(0)

      await centre(shown(page, "Tooltip"))
      const states: [string, Buffer][] = []
      for (const [i, side] of ["top", "bottom", "left", "right"].entries()) {
        await shown(page, "Tooltip").getByRole("button").nth(i).hover()
        await expect(page.getByRole("tooltip")).toHaveCount(1)
        await page.waitForTimeout(500)
        const box = (await shown(page, "Tooltip").boundingBox())!
        states.push([side, await page.screenshot({ clip: { x: 0, y: box.y, width: 960, height: box.height + 40 } })])
      }
      await sheet(page, file(theme, "200-tooltip"), states)

      for (const type of ["info", "error", "loading"]) await page.locator(`[data-toast=${type}]`).click()
      await expect(page.locator("[data-slot=toast]")).toHaveCount(3)
      await page.waitForTimeout(900)
      await page.screenshot({ path: file(theme, "200-toast") })
      expect(await wider(page)).toBe(0)
    })

    test("the buttons under the pointer, focused and pressed", async ({ page }) => {
      await page.setViewportSize(whole)
      const states: [string, Buffer][] = []
      const buttons = [
        ["Écouter", "primary", "primary-hover"],
        ["Annuler", "control", "control-hover"],
        ["Retour", undefined, "ghost-hover"],
        ["Supprimer", "destructive-fill", "destructive-fill-hover"],
        ["Autres actions", undefined, "ghost-hover"],
      ] as const
      for (const [name, rest, hover] of buttons) {
        const button = shown(page, "Button").getByRole("button", { name }).first()
        const fill = { rest: rest ? await token(page, rest) : "rgba(0, 0, 0, 0)", hover: await token(page, hover) }
        // Taken once the button has the colour of its state, which it still has after the capture.
        const take = async (state: string, colour: string) => {
          await expect(button).toHaveCSS("background-color", colour)
          const png = await around(page, button)
          expect(await button.evaluate((one) => getComputedStyle(one).backgroundColor), `${name}, ${state}`).toBe(colour)
          states.push([state === "rest" ? `${name}, rest` : state, png])
          return png
        }
        await page.mouse.move(0, 0)
        const still = await take("rest", fill.rest)
        await button.hover()
        expect((await take("hover", fill.hover)).equals(still), `${name}: the hover is seen`).toBe(false)
        await page.mouse.down()
        await expect(button).toHaveCSS("translate", "0px 1px")
        await take("pressed", fill.hover)
        await page.mouse.move(0, 0)
        await page.mouse.up()
        await page.keyboard.press("Shift")
        await button.focus()
        await expect(button).toHaveCSS("outline-style", "solid")
        await take("focus", fill.rest)
      }
      const waiting = shown(page, "Button").locator("[data-name=waiting]")
      for (const button of await waiting.getByRole("button").all()) await button.click()
      await page.mouse.move(0, 0)
      await page.waitForTimeout(900)
      states.push(["waiting", await around(page, waiting)])
      await sheet(page, file(theme, "button-states"), states)
    })
  })
}
