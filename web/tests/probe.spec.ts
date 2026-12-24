// Temporary: why a capture of the main button missed its hover. The old steps, on a machine made slower.
import { expect, test } from "@playwright/test"

for (const theme of ["light", "dark"] as const)
  for (const slower of [1, 4, 8])
    for (let time = 0; time < 6; time++)
      test(`probe ${theme} x${slower} ${time}`, async ({ browser }) => {
        const page = await browser.newPage({ colorScheme: theme, baseURL: "http://localhost:4173", locale: "fr-FR", viewport: { width: 1280, height: 900 } })
        await (await page.context().newCDPSession(page)).send("Emulation.setCPUThrottlingRate", { rate: slower })
        await page.goto("/components.html")
        await page.evaluate(() => document.fonts.ready)
        const button = page.locator('[data-shown="Button"]').getByRole("button", { name: "Écouter" }).first()
        await button.evaluate((one) => {
          const log: string[] = []
          Object.assign(window, { log })
          const say = (what: string) => log.push(`${Math.round(performance.now())} ${what} y=${Math.round(one.getBoundingClientRect().top)} scroll=${document.querySelector("main")!.scrollTop}`)
          for (const type of ["pointerenter", "pointerleave", "pointerdown", "transitionrun", "transitionend", "transitioncancel"]) one.addEventListener(type, () => say(type))
          document.querySelector("main")!.addEventListener("scroll", () => say("scroll"))
          document.fonts.addEventListener("loadingdone", () => say("fonts"))
        })
        const now = (name: string) =>
          button.evaluate(
            (one, state) =>
              `${state}: ${getComputedStyle(one).backgroundColor} hover=${one.matches(":hover")} page=${getComputedStyle(document.querySelector(".page")!).opacity} y=${Math.round(one.getBoundingClientRect().top)}`,
            name,
          )
        const shot = async (name: string) => {
          await button.evaluate((one) => one.scrollIntoView({ block: "center" }))
          const box = (await button.boundingBox())!
          const before = await now(name)
          await page.screenshot({ clip: { x: box.x - 8, y: box.y - 8, width: box.width + 16, height: box.height + 16 } })
          return [before, await now("  after the shot")]
        }
        const lines: string[] = []
        await page.mouse.move(0, 0)
        lines.push(...(await shot("rest")))
        await button.hover()
        await page.waitForTimeout(300)
        lines.push(...(await shot("hover")))
        await page.mouse.down()
        await page.waitForTimeout(300)
        lines.push(...(await shot("pressed")))
        const log = await page.evaluate(() => (window as unknown as { log: string[] }).log)
        const missed = lines.slice(2).some((line) => line.includes("hover=false"))
        console.log(`PROBE ${missed ? "MISSED" : "ok"} ${theme} x${slower}\n  ${[...lines, ...(missed || time === 0 ? log : [])].join("\n  ")}`)
        expect(true).toBe(true)
        await page.close()
      })
