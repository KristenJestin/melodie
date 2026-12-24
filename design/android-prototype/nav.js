/* ---------- the frame, the stack of pages, the covers that travel ---------- */
const INLINE = document.documentElement.classList.contains("inline")
let bare = !INLINE && innerWidth <= 600
const ph = document.createElement("div"); ph.className = "ph th dark"
ph.innerHTML = `<div class="pgs"></div><div class="fly"></div><nav aria-label="Principal"></nav><div class="pl" aria-label="Lecteur"></div><div class="tst" role="status"></div><div class="edge"></div><div class="barr">${I("ArrowLeft", "s")}</div><div class="sbar"><time>18:42</time><span id="sbi"></span></div><div class="pill"></div>`
const pgs = $(".pgs", ph), fly = $(".fly", ph)
let scale = 1
const box = (el) => { const a = el.getBoundingClientRect(), b = ph.getBoundingClientRect(); return { x: a.left - b.left, y: a.top - b.top, w: a.width, h: a.height } }
const TABS = [["home", "Accueil", "House"], ["search", "Recherche", "Search"], ["library", "Bibliothèque", "Library"]]
const stacks = { home: [], search: [], library: [] }; let tab = "home"
const stack = () => stacks[tab], topPg = () => stack().at(-1)
const inner = (p) => { const [a, b] = p.route.split("/"); return PAGES[a](b) }
function build(route) {
  const el = document.createElement("section"); el.className = "pg" + (PAGES[route] && TABS.some(([t]) => t === route) ? " root" : ""); const p = { route, el }
  el.innerHTML = `<div class="sc"></div><div class="top"></div>`
  const sc = $(".sc", el)
  sc.addEventListener("scroll", () => $(".top", el).toggleAttribute("data-on", sc.scrollTop > (p.over ? 190 : p.fix ? 4 : 44 + (p.tp ? 210 : 0))), { passive: true })
  fill(p); return p
}
function fill(p) {
  const d = inner(p), sc = $(".sc", p.el), y = sc.scrollTop, keep = new Map($$("[data-keep]", sc).map((e) => [e.dataset.keep, e.scrollLeft])), foc = document.activeElement?.closest?.(".sc") === sc ? document.activeElement.dataset.a ?? document.activeElement.id : null, sel = document.activeElement?.id === "q" ? document.activeElement.selectionStart : null
  p.el.classList.toggle("over", !!d.over); p.over = d.over; p.fix = d.fix; p.tp = d.tp
  $(".top", p.el).innerHTML = `${TABS.some(([t]) => t === p.route) ? '<span style="width:14px"></span>' : ib("ArrowLeft", "back", "Retour")}<span class="tt el" ${d.fix ? "data-fix" : ""}>${esc(d.title)}</span>${d.tp ? `<button class="ib tp" data-a="playall:${d.tp}" aria-label="Lire" style="color:var(--pl)">${I(playingFrom(d.tp) && S.playing ? "Pause" : "Play", "f")}</button>` : ""}${d.act ?? ""}`
  if (d.over) $(".top", p.el).style.setProperty("background-size", "100% 100%")
  sc.style.paddingTop = d.over ? "0" : ""; sc.innerHTML = d.body; sc.scrollTop = y
  for (const e of $$("[data-keep]", sc)) e.scrollLeft = keep.get(e.dataset.keep) ?? 0
  $(".abc", p.el)?.remove(); $(".bub", p.el)?.remove()
  if (d.abc && sorted().length > 20) p.el.insertAdjacentHTML("beforeend", `<div class="abc" aria-hidden="true">${"ABCDEFGHIJKLMNOPQRSTUVWXYZ".replace(/./g, "<i>$&</i>")}</div><div class="bub"></div>`)
  if (foc) { const f = foc === "q" ? $("#q", sc) : $(`[data-a="${CSS.escape(foc)}"]`, sc); f?.focus({ preventScroll: true }); if (sel !== null) try { f.setSelectionRange(sel, sel) } catch {} }
}
/** Draws a page again and lets its rows walk to their new place. */
function paint() {
  kept = null; const p = topPg(); if (!p) return
  const see = (el) => { const b = box(el); return b.y < ph.offsetHeight && b.y + b.h > 0 ? b : null }
  const was = new Map($$("[data-k]", p.el).map((e) => [e.dataset.k, see(e)]).filter((x) => x[1]))
  fill(p)
  if (!calm.matches) for (const e of $$(".sc [data-k]", p.el)) { const b = see(e), a = was.get(e.dataset.k); if (!b) continue; if (!a) { if (was.size) e.animate([{ opacity: 0 }, { opacity: e.classList.contains("off") ? 0.45 : 1 }], { duration: 180 }) } else if (Math.abs(a.y - b.y) > 1 || Math.abs(a.x - b.x) > 1) e.animate([{ transform: `translate(${a.x - b.x}px,${a.y - b.y}px)` }, { transform: "none" }], { duration: 280, easing: CURVE }) }
  sync(); marks(true)
}
let flight = null
/** The cover goes from one place to the other; called again on the way, it turns back from where it is. */
function travel(from, to, art0, done, ms = 380) {
  const a = flight ? box(flight.el) : box(from), r0 = flight ? flight.r : parseFloat(getComputedStyle(from).borderRadius) || 0
  if (flight) { flight.stop(); }
  const b = box(to), r1 = parseFloat(getComputedStyle(to).borderRadius) || 0, el = art0.cloneNode(true); for (const x of ["data-src", "data-hero", "style", "width", "height"]) el.removeAttribute(x); el.setAttribute("class", "cv"); fly.replaceChildren(el)
  from.style.opacity = to.style.opacity = "0"
  Object.assign(el.style, { width: b.w + "px", height: b.h + "px" })
  const f = { el, r: r1, stop() { an.cancel(); from.style.opacity = to.style.opacity = "" } }
  const an = el.animate([{ transform: `translate(${a.x}px,${a.y}px) scale(${a.w / b.w},${a.h / b.h})`, borderRadius: (r0 * b.w) / a.w + "px" }, { transform: `translate(${b.x}px,${b.y}px)`, borderRadius: r1 + "px" }], { duration: dur(ms), easing: CURVE, fill: "both" })
  flight = f; an.onfinish = () => { from.style.opacity = to.style.opacity = ""; if (flight === f) { flight = null; fly.replaceChildren() } done?.() }
}
const heroOf = (p) => $(".sc [data-hero]", p.el)
function go(route, src) {
  const under = topPg(); if (under?.route === route) return closePlayer()
  const p = build(route); pgs.append(p.el); stack().push(p); p.src = src?.dataset?.src ? src.dataset.src : null
  const h = heroOf(p), fromPlayer = pose.p > 0.5; closePlayer()
  if (h && src && !fromPlayer && !p.over) { travel(src, h, h); p.el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: dur(200), easing: "ease-out" }) }
  else p.el.animate([{ opacity: 0, transform: "translateX(36px)" }, { opacity: 1, transform: "none" }], { duration: dur(300), easing: CURVE })
  if (bare) try { history_.pushState({ n: stack().length }, "") } catch {}
  navs(); marks(true)
}
const history_ = window.history
function pop(dx = 0) {
  if (stack().length < 2) { if (tab !== "home") { setTab("home"); return true } return false }
  const p = stack().pop(), under = topPg(); kept = null; fill(under); under.el.style.visibility = ""
  const h = heroOf(p), dst = p.src && $(`.sc [data-src="${CSS.escape(p.src)}"]`, under.el), vis = dst && box(dst).y > -80 && box(dst).y < ph.offsetHeight - 120 && box(dst).x < ph.offsetWidth && h && box(h).y > -box(h).h
  if (vis && !p.over) travel(h, dst, h, null, 340)
  p.el.style.pointerEvents = "none"
  const cur0 = getComputedStyle(p.el).transform
  p.el.animate([{ opacity: 1, transform: cur0 === "none" ? "none" : cur0 }, { opacity: 0, transform: vis ? cur0 : `translateX(${dx + 60}px) scale(.96)` }], { duration: dur(220), easing: "ease-out", fill: "both" }).onfinish = () => p.el.remove()
  under.el.animate([{ transform: "scale(.97)" }, { transform: "none" }], { duration: dur(260), easing: CURVE })
  navs(); marks(true); return true
}
function setTab(t) {
  if (t === tab && topPg()) { if (stack().length > 1) while (stack().length > 1) { const p = stack().pop(); p.el.remove(); } else $(".sc", topPg().el).scrollTo({ top: 0, behavior: "smooth" }); fill(topPg()); navs(); return }
  const old = topPg(), dir = TABS.findIndex((x) => x[0] === t) > TABS.findIndex((x) => x[0] === tab) ? 1 : -1
  tab = t; if (!stack().length) { const p = build(t); stack().push(p); pgs.append(p.el) } else fill(topPg())
  for (const k in stacks) for (const p of stacks[k]) p.el.style.display = k === t ? "" : "none"
  if (old && old !== topPg()) topPg().el.animate([{ opacity: 0.2, transform: `translateX(${dir * 18}px)` }, { opacity: 1, transform: "none" }], { duration: dur(240), easing: CURVE })
  navs(); marks(true)
}
function navs() { const n = $("nav", ph); if (!n.children.length) n.innerHTML = TABS.map(([t, l, i]) => `<button data-a="tab:${t}">${I(i)}${l}</button>`).join(""); $$("button", n).forEach((b, i) => (TABS[i][0] === tab ? b.setAttribute("aria-current", "page") : b.removeAttribute("aria-current"))) }
function back() {
  if ($(".shade", ph)) return shade(false)
  if (sheetEl) return closeSheet()
  if (pose.q > 0.5) return aim("q", 0)
  if (pose.p > 0.5) return aim("p", 0)
  return pop()
}
/* the back gesture: the page follows the finger, the one underneath shows */
{
  const e = $(".edge", ph), arr = $(".barr", ph); let g = null
  e.addEventListener("pointerdown", (ev) => { try { e.setPointerCapture(ev.pointerId) } catch {} const b = ph.getBoundingClientRect(); g = { x: ev.clientX, y: ev.clientY - b.top, d: 0, pg: pose.p < 0.5 && !sheetEl && stack().length > 1 ? topPg() : null } })
  e.addEventListener("pointermove", (ev) => { if (!g) return; g.d = clip(ev.clientX - g.x, 0, 260); const k = clip(g.d / 90); arr.style.cssText = `opacity:${k};transform:translate(${-30 + k * 42}px,${g.y - 20}px) scale(${0.7 + 0.3 * k})`; if (g.pg) { const s = 1 - 0.1 * ease(g.d / 260); g.pg.el.style.transform = `translateX(${g.d * 0.28}px) scale(${s})`; g.pg.el.style.borderRadius = "28px"; g.pg.el.style.boxShadow = "0 0 0 1px var(--bd)" } })
  const end = () => { if (!g) return; const { d, pg } = g; g = null; arr.style.cssText = "opacity:0;transition:opacity .15s"; if (d > 60) back(); else if (pg) { pg.el.animate([{ transform: pg.el.style.transform }, { transform: "none" }], { duration: dur(200), easing: CURVE }); pg.el.style.cssText = "" } }
  e.addEventListener("pointerup", end); e.addEventListener("pointercancel", end)
}
/* sheets */
let sheetEl = null, sheetPaint = null
function sheet(make) {
  closeSheet(true); const s = document.createElement("div"), sc = document.createElement("div"); s.className = "sheet"; sc.className = "scrim"; s.setAttribute("role", "dialog")
  sheetPaint = () => { const y = $(".sh", s)?.scrollTop ?? 0; s.innerHTML = `<div class="hdl"></div><div class="sh">${make()}</div>`; $(".sh", s).scrollTop = y; marks(true) }; sheetPaint()
  ph.append(sc, s); sheetEl = { s, sc, y: 0 }; sc.onclick = () => closeSheet()
  sc.animate([{ opacity: 0 }, { opacity: 1 }], { duration: dur(180), fill: "forwards" }); s.animate([{ transform: "translateY(100%)" }, { transform: "none" }], { duration: dur(300), easing: CURVE })
  let g = null
  s.addEventListener("pointerdown", (e) => { if (e.target.closest("input")) return; const list = e.target.closest(".sh"); g = { y: e.clientY, on: !list || list.scrollTop <= 0, t: e.timeStamp, d: 0 } })
  s.addEventListener("pointermove", (e) => { if (!g?.on) return; g.d = e.clientY - g.y; if (g.d > 6) { if (!g.c) { g.c = 1; try { s.setPointerCapture(e.pointerId) } catch {} } s.style.transform = `translateY(${g.d}px)`; ate = performance.now() } })
  const end = (e) => { if (!g) return; const v = g.d / Math.max(1, e.timeStamp - g.t); if (g.on && (g.d > 110 || (v > 0.6 && g.d > 24))) closeSheet(); else if (g.d > 6) { s.animate([{ transform: s.style.transform }, { transform: "none" }], { duration: dur(200), easing: CURVE }); s.style.transform = "" } g = null }
  s.addEventListener("pointerup", end); s.addEventListener("pointercancel", end)
}
function closeSheet(now) { if (!sheetEl) return; const { s, sc } = sheetEl; sheetEl = sheetPaint = null; if (now) { s.remove(); sc.remove(); return } s.style.pointerEvents = sc.style.pointerEvents = "none"; const t0 = s.style.transform || "none"; sc.animate([{ opacity: getComputedStyle(sc).opacity }, { opacity: 0 }], { duration: dur(160), fill: "forwards" }); s.animate([{ transform: t0 }, { transform: "translateY(100%)" }], { duration: dur(200), easing: "cubic-bezier(.4,0,1,1)", fill: "forwards" }).onfinish = () => { s.remove(); sc.remove() } }
let toastT = 0
function toast(text, act, label) {
  const h = $(".tst", ph), el = document.createElement("div"); el.innerHTML = `<span>${esc(text)}</span>${act ? `<button>${label}</button>` : ""}`; if (act) $("button", el).onclick = () => { act(); out() }
  for (const o of [...h.children]) o.remove(); h.append(el); h.className = "tst" + (goal.p ? (goal.q ? " low" : " high") : "")
  el.animate([{ opacity: 0, transform: "translateY(12px)" }, { opacity: 1, transform: "none" }], { duration: dur(220), easing: CURVE })
  const out = () => { el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: dur(140), fill: "forwards" }).onfinish = () => el.remove() }
  clearTimeout(toastT); toastT = setTimeout(out, act ? 4500 : 2400)
}
let ate = -1e9 // a drag swallows the click that ends it
