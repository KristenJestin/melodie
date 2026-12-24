/* Writes index.html, one file that needs nothing else:  node build.mjs
 * The colours, durations and curves are read from ../tokens.json, never written here.
 * After using a new icon:  node build.mjs --icons <folder of the npm package "lucide"> */
import { existsSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"

const here = fileURLToPath(new URL("./", import.meta.url)), read = (f) => readFileSync(here + f, "utf8")
const tokens = JSON.parse(read("../tokens.json"))
const parts = ["base", "store", "list", "shell", "pages", "player", "main"].map((f) => read(f + ".js")).join("\n")

/* ---------- colours ---------- */
const rgb = (c) => {
  if (c.startsWith("#")) { const n = c.slice(1).match(/../g).map((x) => parseInt(x, 16)); return [...n.slice(0, 3), n.length > 3 ? n[3] / 255 : 1] }
  const [l, ch, h, a = 1] = c.match(/[\d.]+/g).map(Number), x = ch * Math.cos((h * Math.PI) / 180), y = ch * Math.sin((h * Math.PI) / 180)
  const L = (l + 0.3963377774 * x + 0.2158037573 * y) ** 3, M = (l - 0.1055613458 * x - 0.0638541728 * y) ** 3, S = (l - 0.0894841775 * x - 1.291485548 * y) ** 3
  const g = (v) => Math.round(255 * Math.min(1, Math.max(0, v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055)))
  return [g(4.0767416621 * L - 3.3077115913 * M + 0.2309699292 * S), g(-1.2684380046 * L + 2.6097574011 * M - 0.3413193965 * S), g(-0.0041960863 * L - 0.7034186147 * M + 1.707614701 * S), a]
}
const hex = ([r, g, b, a = 1]) => "#" + [r, g, b, ...(a < 1 ? [a * 255] : [])].map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, "0")).join("")
const mix = (a, b, t) => hex(rgb(a).slice(0, 3).map((v, i) => v + (rgb(b)[i] - v) * t))
const over = (c, ground) => { const [r, g, b, a] = rgb(c), d = rgb(ground); return hex([r, g, b].map((v, i) => v * a + d[i] * (1 - a))) }
const lum = (c) => { const [r, g, b] = rgb(c).map((v) => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b }
const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05) }

const own = (shade) => {
  const get = (name) => { const v = tokens.color[name][shade]; return v.startsWith("{") ? get(v.slice(1, -1)) : hex(rgb(v)) }
  return Object.fromEntries(Object.keys(tokens.color).map((k) => [k, get(k)]))
}
/* An Omarchy theme: the surfaces, the inks and the states follow the rules of gpui-design-system (src/omarchy.rs), under
 * the names of tokens.json. An ink is moved until it reads; the accent takes the place of the pink. */
const omarchy = (t) => {
  const c = Object.fromEntries([...t.matchAll(/^(\w+) = "(#\w{6})"/gm)].map((m) => [m[1], m[2]])), dark = /mode = "dark"/.test(t)
  const bg = c.background, fg = c.foreground, to = (x) => mix(bg, fg, x), tint = (x) => mix(bg, x, 0.15), end = dark ? "#ffffff" : "#000000"
  const p = {
    shell: c.darker_background, background: bg, raised: to(0.04), frame: to(0.025), footer: c.dark_background, popover: dark ? c.lighter_background : mix(bg, "#ffffff", 0.5),
    secondary: to(0.05), muted: to(0.07),  border: to(0.13), line: to(0.08), input: to(0.2), track: to(0.24), wave: to(0.3), "wave-near": to(0.6), scrim: "#00000080", card: bg,
    ok: c.green, "ok-bg": tint(c.green), warn: c.yellow, "warn-bg": tint(c.yellow), bad: c.red, "bad-bg": tint(c.red), info: c.blue, "info-bg": tint(c.blue), destructive: c.red, "destructive-fill": tint(c.red), "destructive-fill-hover": mix(bg, c.red, 0.2),
  }
  // what is under the pointer must also show on a menu; the theme's selection is kept when it does
  p.accent = mix(p.popover, fg, 0.09); p.selected = c.selection
  if (contrast(c.selection, p.popover) < 1.2) for (let i = 0.2; i > 0.1; i -= 0.01) { p.selected = mix(p.popover, fg, i); if (contrast(c.accent, p.selected) >= 4.5) break }
  const grounds = ["shell", "background", "raised", "frame", "popover", "secondary", "muted", "accent", "selected"].map((k) => p[k])
  const reads = (ink, on, min = 4.5) => { for (let i = 0; i <= 50; i++) { const x = mix(ink, end, i / 50); if (on.every((g) => contrast(x, g) >= min)) return x } return end }
  const all = (ink, min) => grounds.every((g) => contrast(ink, g) >= min)
  p.foreground = p.strong = reads(c.bright_foreground, grounds); p["muted-foreground"] = reads(mix(fg, c.dark_foreground, 0.5), grounds); p.tertiary = reads(c.dark_foreground, grounds.slice(0, 4)); p["strong-foreground"] = bg
  for (const k of ["ok", "warn", "bad", "info"]) p[k] = reads(p[k], [p[k + "-bg"], bg, p.raised, p.popover])
  p.destructive = reads(p.bad, [bg, p.popover, p["destructive-fill"], p["destructive-fill-hover"]])
  p.primary = c.accent
  p["primary-foreground"] = contrast(bg, c.accent) >= 4.5 ? bg : contrast("#000000", c.accent) > contrast("#ffffff", c.accent) ? "#000000" : "#ffffff"
  // under the pointer, the button goes away from its ink: it never reads worse than at rest
  p["primary-hover"] = mix(c.accent, contrast(p["primary-foreground"], "#000000") < 5 ? "#ffffff" : "#000000", 0.14)
  p["primary-line"] = p.ring = all(c.accent, 3) ? c.accent : reads(c.accent, grounds, 3)
  p["primary-text"] = all(c.accent, 4.5) ? c.accent : p.foreground
  for (const k of ["card", "popover", "secondary", "accent"]) p[k + "-foreground"] = p.foreground
  return p
}
const themes = {
  light: { name: "Clair", dark: false, c: own("light") }, dark: { name: "Sombre", dark: true, c: own("dark") },
  tokyo: { name: "Omarchy, Tokyo Night", dark: true, c: omarchy(read("omarchy-tokyo-night.toml")) }, latte: { name: "Omarchy, Catppuccin Latte", dark: false, c: omarchy(read("omarchy-catppuccin-latte.toml")) },
}
/* What must read: the pairs of tokens.json (text-on, line-on), in every theme. */
let bad = 0
for (const [name, { c }] of Object.entries(themes)) for (const [ink, v] of Object.entries(tokens.color)) for (const [key, min] of [["text-on", 4.5], ["line-on", 3]]) for (const pair of v[key] ?? []) {
  const g = pair.split(" over ").map((x) => c[x]).reduceRight((under, x) => over(x, under)), r = contrast(over(c[ink], g), g)
  if (r < min) { bad++; console.error(`${name}: ${ink} on ${pair}: ${r.toFixed(2)}, under ${min}`) }
}
if (bad) process.exitCode = 1

/* ---------- icons ---------- */
const at = process.argv.indexOf("--icons")
if (at > 0) {
  const L = await import(pathToFileURL(join(process.argv[at + 1], "dist/esm/lucide.mjs")).href).catch(() => import(pathToFileURL(join(process.argv[at + 1], "dist/esm/lucide.js")).href))
  const names = [...new Set([...parts.matchAll(/"([A-Z][A-Za-z0-9]*)"/g)].map((m) => m[1]))].filter((n) => Array.isArray(L[n])).sort()
  writeFileSync(here + "icons.json", JSON.stringify(Object.fromEntries(names.map((n) => [n, L[n].map(([t, a]) => `<${t} ${Object.entries(a).map(([k, v]) => `${k}="${v}"`).join(" ")}/>`).join("")])), null, 1) + "\n")
}
const icons = existsSync(here + "icons.json") ? JSON.parse(read("icons.json")) : {}

/* ---------- the page ---------- */
const names = Object.keys(themes.dark.c), D = tokens.duration
const css = `${names.map((n) => `@property --${n}{syntax:"<color>";inherits:true;initial-value:${themes.dark.c[n]}}`).join("")}
:root{${Object.entries(D).map(([k, v]) => `--d-${k}:${v}ms`).join(";")};--ease:cubic-bezier(${tokens.ease.out})}
.win{transition:${names.map((n) => `--${n} var(--d-panel) linear`).join(",")}}
@font-face{font-family:Inter;src:url(data:font/woff2;base64,${readFileSync(here + "inter.woff2").toString("base64")}) format("woff2");font-weight:100 900}
${read("app.css")}`
const js = `(()=>{"use strict";
const {pose,weight,STEPS}=(()=>{const module={};${read("mark.js")};return module.exports})();
const ICONS=${JSON.stringify(icons)},THEMES=${JSON.stringify(themes)},DUR=${JSON.stringify(D)};
${read("data.js")}
${parts}
})()`
writeFileSync(here + "index.html", `<!doctype html>
<html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Mélodie, maquette de la fenêtre</title><style>${css}</style></head><body><script>${js.replaceAll("</script", "<\\/script")}</script></body></html>
`)
