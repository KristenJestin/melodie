// The mark of Mélodie: one line that rises twice, the second time higher. The same line is the loader.
//
// `pose(state, t, p)` gives the line at a moment, in a 100 x 100 box: STEPS + 1 points, each with its half width, at
// equal lengths along the line at rest. The desktop and Android each hold one too, and all give the numbers of
// design/poses.json. The numbers here are the drawing: they are not values of the look.

/** t: seconds, since the start of the state for `done` and `lost`. p: 0 to 1, for `progress` only. */
export type MarkState = "rest" | "wait" | "progress" | "play" | "done" | "lost"
export type Point = readonly [x: number, y: number, half: number]
export type Span = readonly [from: number, to: number, colour: "ink" | "pink" | "faint", opacity?: number]
export type Pose = { points: Point[]; spans: Span[] }

export const STEPS = 180
const BASE = 72 // the line both feet stand on
const CUT = 0.44 // where the ink ends and the pink begins, as a part of the length
const HALF = 4.8 // half the width of the line

const clamp = (x: number) => Math.min(1, Math.max(0, x))
export const mix = (a: number, b: number, x: number) => a + (b - a) * x
const bell = (u: number, at: number, wide: number) => Math.exp(-(((u - at) / wide) ** 2))

/** The line at rest: two bells on a flat line, sampled at equal lengths. */
const REST = (() => {
  const fine = Array.from({ length: 4001 }, (_, i) => {
    const x = i / 4000
    return [mix(4, 96, x), BASE - 26 * bell(x, 0.3, 0.088) - 52 * bell(x, 0.62, 0.105)] as const
  })
  const length = [0]
  for (let i = 1; i < fine.length; i++) length.push(length[i - 1] + Math.hypot(fine[i][0] - fine[i - 1][0], fine[i][1] - fine[i - 1][1]))
  let j = 0
  return Array.from({ length: STEPS + 1 }, (_, i) => {
    const want = (length[length.length - 1] * i) / STEPS
    while (j < length.length - 2 && length[j + 1] < want) j++
    const k = (want - length[j]) / (length[j + 1] - length[j])
    return [mix(fine[j][0], fine[j + 1][0], k), mix(fine[j][1], fine[j + 1][1], k)] as const
  })
})()

export function pose(_state: MarkState, _t = 0, _p = 0): Pose {
  return {
    points: REST.map(([x, y]) => [x, y, HALF] as const),
    spans: [[0, clamp(CUT + 0.004), "ink"], [CUT, 1, "pink"]],
  }
}
