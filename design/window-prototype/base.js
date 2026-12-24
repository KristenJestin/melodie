/* ---------- small tools ---------- */
const $ = (q, r = document) => r.querySelector(q), $$ = (q, r = document) => [...r.querySelectorAll(q)]
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c])
const clip = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x)), lerp = (a, b, k) => a + (b - a) * k, easeOut = (x) => 1 - (1 - clip(x)) ** 4
const CURVE = "cubic-bezier(.16,1,.3,1)", media = matchMedia("(prefers-reduced-motion: reduce)")
const calm = () => S.prefs.calm || media.matches
/* A movement; with "reduce motion", only its fade stays. */
const move = (el, frames, ms, more = {}) => {
  if (calm()) { frames = frames.map(({ opacity }) => (opacity === undefined ? {} : { opacity })); if (!frames.some((f) => "opacity" in f)) frames = [{}, {}] }
  return el.animate(frames, { duration: ms, easing: CURVE, ...more })
}

/* ---------- pieces of page ---------- */
const I = (n, c = "") => `<svg class="i ${c}" viewBox="0 0 24 24" aria-hidden="true">${ICONS[n] ?? ""}</svg>`
const tip = (label, key = "") => `data-tip="${esc(label)}"${key ? ` data-key="${esc(key)}"` : ""}`
/* An icon button always has its name, shown as a tooltip. */
const ib = (icon, act, label, { cls = "", fill, key, x = "" } = {}) => `<button class="ib ${cls}" data-a="${act}" aria-label="${esc(label)}" ${tip(label, key)} ${x}>${I(icon, fill ? "fill" : "")}</button>`
const btn = (icon, act, label, { cls = "", fill, x = "" } = {}) => `<button class="btn ${cls}" data-a="${act}" ${x}>${icon ? I(icon, fill ? "fill" : "") : ""}<span>${label}</span></button>`
const mark = (m, s, x = "") => `<canvas class="mk" data-m="${m}" data-s="${s}" style="width:${s}px;height:${s}px" ${x} aria-hidden="true"></canvas>`

/* A name that leads to its page, inside a line that may be cut. */
const lk = (key, name, cls = "") => `<a class="lk ${cls}" role="link" tabindex="0" data-a="go:${key}">${name}</a>`
/* Covers: geometry drawn from an id, always the same picture for the same id. */
const draw = {
  arcs: ([, b, d, e], r) => [46, 34, 22, 10].map((q, i) => `<circle cx="${r("f", 2) ? 0 : 100}" cy="100" r="${q * 2}" fill="${[b, d, e, b][i]}"/>`).join(""),
  soleil: ([, b, c, d], r) => { const y = 40 + r("y", 14); return `<circle cx="50" cy="${y}" r="26" fill="${d}"/><rect y="${y + 12}" width="100" height="${88 - y}" fill="${c}"/>${[0, 1, 2].map((i) => `<rect x="${24 + i * 5}" y="${y + 19 + i * 11}" width="${52 - i * 10}" height="3" fill="${b}"/>`).join("")}` },
  blocs: ([, b, c, d]) => `<rect width="38" height="62" fill="${b}"/><rect x="38" y="62" width="62" height="38" fill="${c}"/><circle cx="69" cy="31" r="19" fill="${d}"/><rect y="81" width="38" height="19" fill="${d}"/>`,
  vagues: ([, b, c, d], r) => [0, 1, 2, 3].map((i) => { const y = 34 + i * 17, a = 7 + r("a" + i, 6); return `<path d="M0 ${y} Q 12.5 ${y - a} 25 ${y} T 50 ${y} T 75 ${y} T 100 ${y} V100 H0Z" fill="${[d, c, b, d][i]}"/>` }).join(""),
  cercles: ([a, b, c, d], r) => { const x = 38 + r("x", 26), y = 40 + r("y", 22); return [44, 35, 26, 17, 8].map((q, i) => `<circle cx="${x}" cy="${y}" r="${q}" fill="${[d, c, a, b, c][i]}"/>`).join("") },
  points: ([, b, c, d]) => Array.from({ length: 36 }, (_, i) => { const x = i % 6, y = Math.floor(i / 6); return `<circle cx="${8.5 + x * 16.6}" cy="${8.5 + y * 16.6}" r="${2 + ((x + y) * 5.4) / 10}" fill="${[b, c, d][(x + 2 * y) % 3]}"/>` }).join(""),
  triangles: ([, b, c, d], r) => { const p = 30 + r("p", 20); return `<path d="M0 100 L${p} 34 L${p * 2} 100Z" fill="${c}"/><path d="M${p - 6} 100 L74 22 L118 100Z" fill="${b}"/><path d="M74 22 L118 100 H74Z" fill="${c}" opacity=".45"/><circle cx="22" cy="22" r="9" fill="${d}"/>` },
  bandes: ([, b, c, d]) => [0, 1, 2, 3, 4].map((i) => `<path d="M${-20 + i * 26} 100 L${14 + i * 26} 0 H${27 + i * 26} L${-7 + i * 26} 100Z" fill="${[b, c, d, b, c][i]}"/>`).join(""),
  lettre: ([, b, c], _r, l) => `<rect x="8" y="8" width="84" height="84" fill="none" stroke="${b}" stroke-width="3"/><text x="50" y="72" text-anchor="middle" font-family="Inter,sans-serif" font-weight="800" font-size="62" fill="${b}">${l}</text><rect x="8" y="84" width="84" height="8" fill="${c}"/>`,
  orbites: ([, b, c, d], r) => `<g transform="rotate(${r("a", 360)} 50 50)">${[40, 29, 18].map((q, i) => `<circle cx="50" cy="50" r="${q}" fill="none" stroke="${[d, b, c][i]}" stroke-width="${3 + i}"/>`).join("")}<circle cx="90" cy="50" r="6" fill="${c}"/><circle cx="50" cy="21" r="5" fill="${b}"/></g><circle cx="50" cy="50" r="8" fill="${b}"/>`,
  marches: ([, b, c, d]) => `<path d="M0 100V28H25V46H50V64H75V82H100V100Z" fill="${b}"/><path d="M0 100V50H25V68H50V84H75V100Z" fill="${c}"/><circle cx="78" cy="24" r="11" fill="${d}"/>`,
  grille: ([, b, c, d], r) => Array.from({ length: 16 }, (_, i) => `<rect x="${8 + (i % 4) * 22}" y="${8 + Math.floor(i / 4) * 22}" width="18" height="18" fill="${[b, b, c, d, b][r("g" + i, 5)]}"/>`).join(""),
}
const drawing = (x) => `<rect width="100" height="100" fill="${x.colors[0]}"/>${draw[x.style](x.colors, (k, n) => rnd(x.id + k, n), esc((x.title ?? x.name)[0]))}`
const uris = new Map()
const uri = (key, body) => { let u = uris.get(key); if (!u) uris.set(key, (u = "data:image/svg+xml," + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="300" height="300">${body()}</svg>`))); return u }
const img = (src, cls, x = "") => `<img class="cv ${cls}" src="${src}" alt="" draggable="false" ${x}>`
const pic = (x, cls = "", at = "") => img(uri(x.id + x.style, () => drawing(x)), cls, at)
/* A playlist has no cover of its own: four of its albums make one. */
const mosaic = (ids, cls = "", at = "") => {
  const four = [...new Set(ids.slice(0, 60).map((x) => track(x).al))].slice(0, 4)
  if (!four.length) return `<span class="cv none ${cls}" ${at}>${I("ListMusic")}</span>`
  if (four.length < 4) return pic(four[0], cls, at)
  return img(uri(four.map((a) => a.id).join("+"), () => four.map((a, i) => `<svg x="${(i % 2) * 50}" y="${i > 1 ? 50 : 0}" width="50" height="50" viewBox="0 0 100 100">${drawing(a)}</svg>`).join("")), cls, at)
}

/* ---------- a page that changes without being replaced ---------- */
/* Brings `el` to `html` and keeps what did not change, so that focus, transitions and marks go on.
 * data-k names a child that may move; the inside of a data-own element belongs to the script. */
const morph = (el, html) => { const t = document.createElement("template"); t.innerHTML = html; children(el, t.content) }
const children = (a, b) => {
  const byKey = new Map(); for (const c of a.children) if (c.dataset.k) byKey.set(c.dataset.k, c)
  let at = a.firstChild
  for (const n of [...b.childNodes]) {
    const k = n.nodeType === 1 && n.dataset.k
    let o = k ? byKey.get(k) : at
    if (k && o) { byKey.delete(k); if (o !== at) a.insertBefore(o, at); else at = at.nextSibling }
    else if (!k && o && same(o, n)) at = at.nextSibling
    else { a.insertBefore(n, at); continue }
    if (o.nodeType === 3) { if (o.data !== n.data) o.data = n.data } else if (same(o, n)) node(o, n); else o.replaceWith(n)
  }
  while (at) { const next = at.nextSibling; at.remove(); at = next }
}
const same = (o, n) => o.nodeType === n.nodeType && o.nodeName === n.nodeName && !(o.nodeType === 1 && (o.dataset.k ?? "") !== (n.dataset.k ?? "")) && (o.nodeType !== 1 || o.dataset.own === n.dataset.own)
const node = (o, n) => {
  const cv = o.nodeName === "CANVAS"
  for (const { name, value } of [...n.attributes]) if (o.getAttribute(name) !== value && !(name === "style" && o.dataset.own)) o.setAttribute(name, value)
  for (const { name } of [...o.attributes]) if (!n.hasAttribute(name) && !(cv && (name === "width" || name === "height")) && !(name === "style" && (o.dataset.own || o === flying?.to)) && name !== "data-on" && name !== "data-open") o.removeAttribute(name)
  if (o.nodeName === "INPUT") { if (document.activeElement !== o && o.value !== n.value) o.value = n.value; return }
  if (o.dataset.own === undefined && !cv) children(o, n)
}

/* ---------- the mark, logo and loader ---------- */
const marks = new WeakMap(); let inks = {}, paintAll = 0
const readInks = () => { const c = getComputedStyle(win); inks = { ink: c.getPropertyValue("--foreground"), pink: c.getPropertyValue("--primary"), faint: c.getPropertyValue("--track") }; paintAll++ }
const drawMark = (cv, now) => {
  const m = cv.dataset.m, s = +cv.dataset.s, still = calm()
  let q = marks.get(cv)
  if (!q) marks.set(cv, (q = { m, t0: now, blend: 0, seen: -1 }))
  if (q.m !== m) { q.from = q.last; q.blend = now; q.t0 = m === "play" || m === "wait" ? 0 : now; q.m = m; q.seen = -1 }
  const p = +(cv.dataset.p ?? 0) / 100, k = q.from ? easeOut((now - q.blend) / DUR.fold) : 1
  const quiet = k >= 1 && (m === "rest" || m === "progress" || still || (m === "done" && now - q.t0 > 900))
  if (quiet && q.seen === paintAll && q.p === p) return
  const t = still ? (m === "lost" ? 17 : 0) : (m === "done" || m === "lost" ? now - q.t0 : now) / 1000
  const { points, spans } = pose(still && m === "play" ? "rest" : still && m === "wait" ? "rest" : m, t, p)
  if (k < 1) points.forEach((x, i) => { for (let j = 1; j < 3; j++) x[j] = lerp(q.from[i][j], x[j], k) }); else q.from = null
  q.last = points
  const d = devicePixelRatio || 1, px = Math.round(s * d)
  if (cv.width !== px) cv.width = cv.height = px
  const c = cv.getContext("2d"), at = (u) => { const z = clip(u) * STEPS, i = Math.min(STEPS - 1, Math.floor(z)); return points[i].map((v, n) => lerp(v, points[i + 1][n], z - i)) }
  c.setTransform(px / 100, 0, 0, px / 100, 0, 0); c.clearRect(0, 0, 100, 100); c.lineJoin = "round"
  for (let [from, to, colour, alpha = 1] of spans) {
    from = clip(from); to = clip(to); if (to - from < 0.004) continue
    c.globalAlpha = alpha; c.strokeStyle = inks[colour]; c.lineWidth = at(from)[2] * 2 * weight(s); c.beginPath()
    const n = Math.max(2, Math.round((to - from) * (s < 40 ? 60 : STEPS)))
    for (let i = 0; i <= n; i++) { const [x, y] = at(lerp(from, to, i / n)); i ? c.lineTo(x, y) : c.moveTo(x, y) }
    c.stroke()
  }
  c.globalAlpha = 1; q.seen = paintAll; q.p = p
}

/* ---------- the cover that travels ---------- */
let flying = null
const box = (el) => { const r = el.getBoundingClientRect(), w = win.getBoundingClientRect(); return { x: r.left - w.left, y: r.top - w.top, w: r.width, h: r.height, r: parseFloat(getComputedStyle(el).borderRadius) || 0 } }
/* From a picture (or where it was) to the one of the page that came, by its bounds. A second trip starts from where the first is. */
const fly = (from, to, src) => {
  if (flying) { from = box(flying.el); flying.end() }
  if (!to || !from || calm()) return
  const b = box(to), w = win.getBoundingClientRect()
  if (b.y + b.h < 0 || b.y > w.height || b.w < 2) return
  const el = document.createElement("img"); el.src = src; el.className = "fly"; el.draggable = false; win.append(el); to.style.visibility = "hidden"
  const a = el.animate([{ left: from.x + "px", top: from.y + "px", width: from.w + "px", height: from.h + "px", borderRadius: from.r + "px" }, { left: b.x + "px", top: b.y + "px", width: b.w + "px", height: b.h + "px", borderRadius: Math.min(b.r, b.w / 2) + "px" }], { duration: DUR.wave, easing: CURVE, fill: "forwards" })
  const me = { el, to, end() { a.cancel(); el.remove(); to.style.visibility = ""; if (flying === me) flying = null } }
  flying = me; a.onfinish = () => me.end()
}
