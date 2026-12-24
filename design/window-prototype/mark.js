/* The mark of Mélodie: one line that rises twice, the second time higher. The same line is the loader.
 *
 * pose(state, t, p) gives the line at a moment, in a 100 x 100 box: STEPS + 1 points, each with its half width,
 * at equal lengths along the line at rest. paint() lays it on a canvas. Web, Rust and Kotlin each hold one pose()
 * and must give the numbers of poses.json.
 *
 * state: rest | wait | progress | play | done | lost;  t: seconds (since the start of the state, for done and
 * lost);  p: 0 to 1, for progress only. */
const STEPS = 180
const BASE = 72 // the line both feet stand on
const CUT = 0.44 // where the ink ends and the pink begins, as a part of the length
const HALF = 4.8 // half the width of the line

const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x))
const mix = (a, b, x) => a + (b - a) * x
const ease = (x) => ((x = clamp(x)) < 0.5 ? 4 * x ** 3 : 1 - (-2 * x + 2) ** 3 / 2)
const bell = (u, at, wide) => Math.exp(-(((u - at) / wide) ** 2))
// an invented level, between about 0 and 1: the drawing never reads the sound
const level = (i, t) => 0.5 + 0.28 * Math.sin(t * 5.1 + i * 1.9) + 0.22 * Math.sin(t * 8.3 + i * 3.1)

/* The line at rest: two bells on a flat line, sampled at equal lengths. */
const REST = (() => {
  const fine = Array.from({ length: 4001 }, (_, i) => { const x = i / 4000; return [mix(4, 96, x), BASE - 26 * bell(x, 0.3, 0.088) - 52 * bell(x, 0.62, 0.105)] })
  const length = [0]
  for (let i = 1; i < fine.length; i++) length.push(length[i - 1] + Math.hypot(fine[i][0] - fine[i - 1][0], fine[i][1] - fine[i - 1][1]))
  let j = 0
  return Array.from({ length: STEPS + 1 }, (_, i) => {
    const want = (length.at(-1) * i) / STEPS
    while (j < length.length - 2 && length[j + 1] < want) j++
    const k = (want - length[j]) / (length[j + 1] - length[j])
    return [mix(fine[j][0], fine[j + 1][0], k), mix(fine[j][1], fine[j + 1][1], k)]
  })
})()

/* A small mark is drawn heavier, or its line vanishes. size: in pixels. */
const weight = (size) => (size <= 18 ? 1.42 : size <= 24 ? 1.28 : size <= 34 ? 1.14 : 1)

function pose(state, t = 0, p = 0) {
  let gain = () => 1, flat = 0, spans
  if (state === "wait") {
    // a swell runs along the line, the pink with it: 1.4 s a turn
    const at = mix(-0.25, 1.25, (t * 0.72) % 1)
    gain = (u) => 0.16 + 0.92 * bell(u, at, 0.24)
    spans = [[0, 1, "ink"], [at - 0.17, at + 0.17, "pink"]]
  } else if (state === "progress") spans = [[0, 1, "faint"], [0, p, "pink"]]
  else if (state === "play") {
    // each bump lives on its own
    const a = mix(0.4, 1.25, level(0, t)), b = mix(0.4, 1.06, level(2, t))
    gain = (u) => mix(a, b, ease((u - CUT + 0.12) / 0.24))
  } else if (state === "done") {
    // one swell crosses, once, in 0.75 s
    const at = mix(-0.2, 1.3, clamp(t / 0.75))
    gain = (u) => 1 + 0.2 * bell(u, at, 0.16)
  } else if (state === "lost") {
    // the line falls flat in 0.8 s, then a faint pulse passes every 5.7 s
    flat = ease(t / 0.8)
    spans = [[0, 1, "ink", mix(1, 0.45, flat)]]
  }
  spans ??= [[0, CUT + 0.004, "ink"], [CUT, 1, "pink"]]
  const pulse = (((t * 0.3) % 1.7) + 1.7) % 1.7 - 0.1
  const points = REST.map(([x, y], i) => {
    const u = i / STEPS
    return [x, mix(BASE - (BASE - y) * gain(u), 52 - 7 * flat * bell(u, pulse, 0.06), flat), mix(HALF, 4.4, flat)]
  })
  return { points, spans } // a span: from, to, colour, opacity
}

/* colours: { ink, pink, faint }. The canvas is already scaled so that the box is 100 x 100. */
function paint(c, state, t, p, colours, size) {
  const { points, spans } = pose(state, t, p), heavy = weight(size)
  const at = (u) => { const q = clamp(u) * STEPS, i = Math.min(STEPS - 1, Math.floor(q)); return points[i].map((v, n) => mix(v, points[i + 1][n], q - i)) }
  for (let [from, to, colour, alpha = 1] of spans) {
    from = clamp(from); to = clamp(to)
    if (to - from < 0.004) continue
    c.globalAlpha = alpha; c.strokeStyle = colours[colour]; c.lineWidth = at(from)[2] * 2 * heavy; c.lineCap = "butt"; c.lineJoin = "round"
    const n = Math.max(2, Math.round((to - from) * STEPS))
    c.beginPath()
    for (let i = 0; i <= n; i++) { const [x, y] = at(mix(from, to, i / n)); i ? c.lineTo(x, y) : c.moveTo(x, y) }
    c.stroke(); c.globalAlpha = 1
  }
}
if (typeof module !== "undefined") module.exports = { pose, paint, weight, REST, STEPS, CUT, HALF }
