import { readFileSync as r, writeFileSync as w } from "node:fs"; import { stripTypeScriptTypes as strip } from "node:module"; import { createRequire } from "node:module"
const web = new URL("../web-prototype/", import.meta.url).pathname, here = new URL("./", import.meta.url).pathname, L = await import(web + "node_modules/lucide/dist/esm/lucide.mjs").catch(() => import(createRequire(web + "x.js").resolve("lucide")))
const js = (s) => strip(s).replace(/^import .*$/gm, "").replace(/^export /gm, "")
const cov = r(web + "src/components/cover.tsx", "utf8"), dr = cov.slice(cov.indexOf("const draw"), cov.indexOf("export function Cover"))
const src = ["app", "nav", "player", "car", "main"].map((f) => r(here + f + ".js", "utf8")).join("\n"), css = r(here + "app.css", "utf8") + r(here + "car.css", "utf8")
const names = new Set([...src.matchAll(/"([A-Z][A-Za-z0-9]*)"/g)].map((m) => m[1]).filter((n) => Array.isArray(L[n]))), attr = (o) => Object.entries(o).map(([k, v]) => `${k}="${v}"`).join(" ")
const icons = Object.fromEntries([...names].map((n) => [n, L[n].map(([t, a]) => `<${t} ${attr(a)}/>`).join("")]))
const mark = r(here + "../logo/mark.js", "utf8")
const font = r(web + "node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2").toString("base64")
const raw = ["data", "wave", "format"].map((f) => r(web + `src/lib/${f}.ts`, "utf8")).join("\n"), lib = { code: js(raw), names: [...strip(raw).matchAll(/^export const (\w+)/gm)].map((m) => m[1]).join(",") }
const code = `(()=>{const drawMark=(()=>{${mark};return paint})();const ICONS=${JSON.stringify(icons)};const {${lib.names}}=(()=>{${lib.code}\nreturn {${lib.names}}})();\n${js(dr)}\n${src}\n})()`
const face = `@font-face{font-family:Inter;src:url(data:font/woff2;base64,${font}) format("woff2");font-weight:100 900}`
const page = (inline) => `<!doctype html><html lang="fr"${inline ? ' class="inline"' : ""}><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><title>Mélodie, prototype Android</title><style>${face}${inline ? css.replace(/\.bare \.ph\{[^}]*\}/, "") : css}${inline ? "html,body{height:auto}body{background:transparent;color:var(--foreground)}:root{--fg:var(--foreground);--bg:var(--background);--mut:var(--muted-foreground);--bd:var(--border);--pri:#fb749f}" : ""}</style></head><body${inline ? "" : ' class="th dark"'}><script>${code.replaceAll("</script", "<\\/script")}</script></body></html>`
w(here + "index.html", page(false))
