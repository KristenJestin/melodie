/* node build.cjs: writes the SVGs and poses.json from mark.js */
const { writeFileSync: w } = require("fs"), { pose, REST, STEPS, CUT, HALF } = require("./mark.js")
const r = (x) => +x.toFixed(2)
// a smooth path through points of the line (Catmull-Rom), from u = a to u = b
const path = (a, b, n) => {
  const P = Array.from({ length: n + 1 }, (_, i) => { const q = (a + ((b - a) * i) / n) * STEPS, k = Math.min(STEPS - 1, Math.floor(q)); return [0, 1].map((d) => REST[k][d] + (REST[k + 1][d] - REST[k][d]) * (q - k)) })
  let d = `M${r(P[0][0])} ${r(P[0][1])}`
  for (let i = 0; i < n; i++) { const p0 = P[i - 1] ?? P[i], p1 = P[i], p2 = P[i + 1], p3 = P[i + 2] ?? p2; d += `C${[p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6, p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6, ...p2].map(r).join(" ")}` }
  return d
}
const first = path(0, CUT + 0.004, 16), second = path(CUT, 1, 22), whole = path(0, 1, 38)
const line = (d, colour, heavy) => `<path d="${d}" stroke="${colour}" stroke-width="${r(HALF * 2 * heavy)}" stroke-linejoin="round" fill="none"/>`
const mark = (ink, pink, heavy = 1) => line(first, ink, heavy) + line(second, pink, heavy)
const alone = (title, body) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><title>${title}</title><g transform="translate(0 4)">${body}</g></svg>\n`
// the box of the line is 4..96 by 15..77: its middle, (50, 46), goes to the middle of the icon
const icon = (z, heavy) => `<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="0 0 200 200"><title>Mélodie</title><rect width="200" height="200" rx="44" fill="#14120f"/><g transform="translate(${r(100 - 50 * z)} ${r(100 - 46 * z)}) scale(${z})">${mark("#ecebe9", "#fb749f", heavy)}</g></svg>\n`
w("mark.svg", alone("Mélodie (dark ground)", mark("#ecebe9", "#fb749f")))
w("mark-on-light.svg", alone("Mélodie (light ground)", mark("#18181a", "#fb749f")))
w("mark-mono.svg", alone("Mélodie (one colour)", line(whole, "#000000", 1.28)))
w("icon.svg", icon(1.5, 1)); w("icon-small.svg", icon(1.66, 1.35))
const cases = [["rest", 0, 0], ["wait", 0.35, 0], ["wait", 0.9, 0], ["progress", 0, 0.43], ["play", 1.6, 0], ["play", 2.05, 0], ["done", 0.4, 0], ["lost", 0.4, 0], ["lost", 3, 0]]
w("poses.json", "[\n" + cases.map(([state, t, p]) => { const q = pose(state, t, p); return JSON.stringify({ state, t, p, spans: q.spans.map((s) => s.map((v) => (typeof v === "number" ? +v.toFixed(4) : v))), points: q.points.filter((_, i) => i % 10 === 0).map((v) => v.map((x) => +x.toFixed(3))) }) }).join(",\n") + "\n]\n")
