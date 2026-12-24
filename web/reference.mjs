// Temporary: the same captures of the accepted prototype, to compare with.
import { chromium } from "@playwright/test"
import { mkdirSync } from "node:fs"

const address = `file://${process.argv[2]}`
const browser = await chromium.launch()
for (const theme of ["light", "dark"]) {
  const out = `prototype-captures/${theme}`
  mkdirSync(out, { recursive: true })
  const open = async (path, size = { width: 1280, height: 900 }) => {
    const page = await browser.newPage({ viewport: size, locale: "fr-FR", colorScheme: theme })
    await page.goto(`${address}#${path}`)
    await page.waitForTimeout(900)
    await page.evaluate((dark) => document.documentElement.classList.toggle("dark", dark), theme === "dark")
    await page.waitForTimeout(300)
    return page
  }
  const scene = async (name, run) => {
    try {
      await run()
    } catch (error) {
      console.log(`${theme} ${name}: ${String(error).split("\n")[0]}`)
    }
  }
  const demo = async (page, label, then) => {
    await page.getByRole("button", { name: label }).first().click()
    await page.evaluate((to) => (location.hash = to), then)
    await page.waitForTimeout(700)
  }

  await scene("sign in", async () => (await open("/connexion")).screenshot({ path: `${out}/button-primary.png` }))
  await scene("data", async () => {
    const page = await open("/reglages/donnees")
    const erase = page.getByRole("button", { name: "Effacer" }).last()
    await erase.scrollIntoViewIfNeeded()
    await page.screenshot({ path: `${out}/button-destructive.png` })
    await erase.hover()
    await page.waitForTimeout(300)
    await page.screenshot({ path: `${out}/button-destructive-hover.png` })
    await erase.click()
    await page.waitForTimeout(400)
    await page.screenshot({ path: `${out}/dialog-delete.png` })
  })
  await scene("playlist", async () => {
    const page = await open("/playlist/matins-lents")
    await page.screenshot({ path: `${out}/table-and-buttons.png` })
    await page.getByRole("button", { name: "Autres actions", exact: true }).first().click()
    await page.waitForTimeout(400)
    await page.screenshot({ path: `${out}/menu.png` })
    await page.getByRole("menuitem", { name: "Supprimer" }).hover()
    await page.waitForTimeout(300)
    await page.screenshot({ path: `${out}/menu-delete.png` })
    await page.getByRole("menuitem", { name: "Exporter" }).click()
    await page.waitForTimeout(700)
    await page.screenshot({ path: `${out}/toast.png` })
  })
  await scene("invite", async () => {
    const page = await open("/serveur/comptes")
    await page.getByRole("button", { name: "Inviter" }).first().click()
    await page.waitForTimeout(400)
    await page.screenshot({ path: `${out}/dialog.png` })
  })
  await scene("profile", async () => {
    const page = await open("/reglages")
    await page.screenshot({ path: `${out}/input.png` })
    await page.getByRole("textbox").first().focus()
    await page.waitForTimeout(300)
    await page.screenshot({ path: `${out}/input-focus.png` })
  })
  await scene("tracks", async () => {
    const page = await open("/morceaux")
    await page.screenshot({ path: `${out}/table.png` })
    await page.locator("[data-track]").nth(3).hover()
    await page.waitForTimeout(300)
    await page.screenshot({ path: `${out}/table-hover.png` })
  })
  await scene("player", async () => {
    const page = await open("/morceaux", { width: 1440, height: 900 })
    await page.getByRole("button", { name: "Suivant" }).hover()
    await page.waitForTimeout(1200)
    await page.screenshot({ path: `${out}/tooltip-and-player.png`, clip: { x: 0, y: 700, width: 1440, height: 200 } })
    await page.getByRole("button", { name: /^Appareils/ }).first().click()
    await page.waitForTimeout(400)
    await page.screenshot({ path: `${out}/slider.png`, clip: { x: 900, y: 450, width: 540, height: 450 } })
  })
  await scene("titles", async () => {
    const page = await open("/albums")
    for (const top of [0, 25, 400]) {
      await page.locator("main").evaluate((main, to) => main.scrollTo(0, to), top)
      await page.waitForTimeout(200)
      await page.screenshot({ path: `${out}/page-title-${top}.png`, clip: { x: 230, y: 0, width: 1050, height: 200 } })
    }
  })
  await scene("states", async () => {
    for (const [label, name] of [["Vide", "empty"], ["Erreur", "error"], ["Chargement", "loading"]]) {
      const page = await open("/pages")
      await demo(page, new RegExp(`^${label}`), "/playlists")
      await page.screenshot({ path: `${out}/${name}.png` })
    }
  })
  await scene("narrow", async () => (await open("/morceaux", { width: 390, height: 844 })).screenshot({ path: `${out}/narrow.png` }))
}
await browser.close()
