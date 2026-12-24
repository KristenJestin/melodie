import { expect, test } from "@playwright/test"
import { readFileSync } from "node:fs"
import { pose, type MarkState } from "../src/components/mark-line.ts"

type Moment = { state: MarkState; t: number; p: number; spans: (number | string)[][]; points: number[][] }
const moments: Moment[] = JSON.parse(readFileSync("../design/poses.json", "utf8"))

for (const { state, t, p, spans, points } of moments) {
  test(`the line gives the numbers of poses.json: ${state} at ${t} s${p ? `, ${p}` : ""}`, () => {
    const line = pose(state, t, p)
    // poses.json holds every tenth point.
    const given = line.points.filter((_, i) => i % 10 === 0)
    expect(given).toHaveLength(points.length)
    const far = Math.max(...given.flatMap((point, i) => point.map((value, n) => Math.abs(value - points[i][n]))))
    expect(far, "the furthest number").toBeLessThanOrEqual(0.01)
    expect(line.spans).toHaveLength(spans.length)
    line.spans.forEach((span, i) => span.forEach((value, n) => {
      if (typeof value === "string") expect(value).toBe(spans[i][n])
      else expect(Math.abs(value! - Number(spans[i][n]))).toBeLessThanOrEqual(0.01)
    }))
  })
}
