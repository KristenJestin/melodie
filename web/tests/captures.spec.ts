// Every component in every state, light and dark, for the eyes: CI keeps the folder `captures` with the run.
import type { Locator, Page } from "@playwright/test"
import { shown, test } from "./page"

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

/** What is around the element is taken too: an outline is drawn outside. */
async function around(page: Page, element: Locator) {
  await element.scrollIntoViewIfNeeded()
  const box = (await element.boundingBox())!
  return page.screenshot({ clip: { x: box.x - 8, y: box.y - 8, width: box.width + 16, height: box.height + 16 } })
}

for (const theme of ["light", "dark"] as const) {
  test.describe(theme, () => {
    test.use({ colorScheme: theme })

    test("the buttons at rest and disabled", async ({ page }) => {
      await shown(page, "Button").screenshot({ path: file(theme, "button") })
    })

    test("the buttons under the pointer, focused and pressed", async ({ page }) => {
      const states: [string, Buffer][] = []
      for (const name of ["Écouter", "Annuler", "Retour", "Supprimer", "Autres actions"]) {
        const button = shown(page, "Button").getByRole("button", { name }).first()
        await page.mouse.move(0, 0)
        states.push([`${name}, rest`, await around(page, button)])
        await button.hover()
        await page.waitForTimeout(300)
        states.push(["hover", await around(page, button)])
        await page.mouse.down()
        await page.waitForTimeout(300)
        states.push(["pressed", await around(page, button)])
        await page.mouse.move(0, 0)
        await page.mouse.up()
        await page.keyboard.press("Shift")
        await button.focus()
        await page.waitForTimeout(300)
        states.push(["focus", await around(page, button)])
      }
      await sheet(page, file(theme, "button-states"), states)
    })
  })
}
