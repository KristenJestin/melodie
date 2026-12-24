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
const ease = (x: number) => ((x = clamp(x)) < 0.5 ? 4 * x ** 3 : 1 - (-2 * x + 2) ** 3 / 2)
export const mix = (a: number, b: number, x: number) => a + (b - a) * x
const bell = (u: number, at: number, wide: number) => Math.exp(-(((u - at) / wide) ** 2))
// An invented level, between about 0 and 1: the drawing never reads the sound.
const level = (i: number, t: number) => 0.5 + 0.28 * Math.sin(t * 5.1 + i * 1.9) + 0.22 * Math.sin(t * 8.3 + i * 3.1)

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

/** A small mark is drawn heavier, or its line vanishes. size: in pixels. */
export const weight = (size: number) => (size <= 18 ? 1.42 : size <= 24 ? 1.28 : size <= 34 ? 1.14 : 1)

/** How long the swell of `done` takes to cross, in seconds. After it the line is at rest. */
export const DONE = 0.75

export function pose(state: MarkState, t = 0, p = 0): Pose {
  let gain = (_u: number) => 1
  let flat = 0
  let spans: Span[] = [[0, CUT + 0.004, "ink"], [CUT, 1, "pink"]]
  if (state === "wait") {
    // a swell runs along the line, the pink with it: 1.4 s a turn
    const at = mix(-0.25, 1.25, (t * 0.72) % 1)
    gain = (u) => 0.16 + 0.92 * bell(u, at, 0.24)
    spans = [[0, 1, "ink"], [at - 0.17, at + 0.17, "pink"]]
  } else if (state === "progress") {
    spans = [[0, 1, "faint"], [0, p, "pink"]]
  } else if (state === "play") {
    // each bump lives on its own
    const a = mix(0.4, 1.25, level(0, t))
    const b = mix(0.4, 1.06, level(2, t))
    gain = (u) => mix(a, b, ease((u - CUT + 0.12) / 0.24))
  } else if (state === "done") {
    // one swell crosses, once
    const at = mix(-0.2, 1.3, clamp(t / DONE))
    gain = (u) => 1 + 0.2 * bell(u, at, 0.16)
  } else if (state === "lost") {
    // the line falls flat in 0.8 s, then a faint pulse passes every 5.7 s
    flat = ease(t / 0.8)
    spans = [[0, 1, "ink", mix(1, 0.45, flat)]]
  }
  const pulse = ((t * 0.3) % 1.7) - 0.1
  const points = REST.map(([x, y], i) => {
    const u = i / STEPS
    return [x, mix(BASE - (BASE - y) * gain(u), 52 - 7 * flat * bell(u, pulse, 0.06), flat), mix(HALF, 4.4, flat)] as const
  })
  return { points, spans }
}

/** The line on its way from one pose to another, k from 0 to 1. The colours cross without a hole between them. */
export function between(from: Pose, to: Pose, k: number): Pose {
  const e = ease(k)
  const faded = (spans: Span[], by: number) => spans.map(([a, b, colour, opacity = 1]) => [a, b, colour, opacity * by] as const).filter((span) => span[3] > 0.01)
  return {
    points: to.points.map((point, i) => [mix(from.points[i][0], point[0], e), mix(from.points[i][1], point[1], e), mix(from.points[i][2], point[2], e)] as const),
    spans: [...faded(from.spans, 1 - e ** 2), ...faded(to.spans, 1 - (1 - e) ** 2)],
  }
}

export type Stroke = { d: string; colour: Span[2]; opacity: number; width: number }

/** The strokes that draw a pose at a size. */
export function strokes({ points, spans }: Pose, size: number): Stroke[] {
  const at = (u: number) => {
    const q = u * STEPS
    const i = Math.min(STEPS - 1, Math.floor(q))
    return points[i].map((value, n) => mix(value, points[i + 1][n], q - i))
  }
  return spans.flatMap(([a, b, colour, opacity = 1]) => {
    const [from, to] = [clamp(a), clamp(b)]
    if (to - from < 0.004) return []
    const n = Math.max(2, Math.round((to - from) * STEPS))
    const path = Array.from({ length: n + 1 }, (_, i) => at(mix(from, to, i / n)).slice(0, 2).map((value) => value.toFixed(2)).join(" "))
    return [{ d: `M${path.join("L")}`, colour, opacity, width: at(from)[2] * 2 * weight(size) }]
  })
}
