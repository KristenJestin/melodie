import { expect, open, test } from "./app"

// Said and not judged: the machines of CI draw without a GPU, beside other programs.
test("how long the frames of the folding are", async ({ page, server: _ }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await open(page)
  const frames = await page.evaluate(async () => {
    const button = document.querySelector<HTMLButtonElement>("aside button")!
    const seen: number[] = []
    for (let turn = 0; turn < 10; turn++) {
      button.click()
      let before = await new Promise(requestAnimationFrame)
      const end = before + 300
      while (before < end) {
        const now = await new Promise(requestAnimationFrame)
        seen.push(now - before)
        before = now
      }
    }
    return seen.sort((a, b) => a - b)
  })
  const at = (part: number) => frames[Math.floor((frames.length - 1) * part)].toFixed(1)
  // At 60 a second a frame is 16.7 ms: one that is lost makes 33.
  const lost = frames.filter((ms) => ms > 25).length
  console.log(`menu folded and unfolded 10 times: ${frames.length} frames, median ${at(0.5)} ms, 95 % under ${at(0.95)} ms, longest ${at(1)} ms, ${lost} lost`)
  expect(frames.length).toBeGreaterThan(0)
})
