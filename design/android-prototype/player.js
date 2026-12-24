/* ---------- the player: one sheet with two positions, p (bar to full) and q (cover to panel) ---------- */
const P = $(".pl", ph), pose = { p: 0, q: 0 }, goal = { p: 0, q: 0 }, runs = {}
P.innerHTML = `<div class="full"><header>${ib("ChevronDown", "closep", "Réduire")}<span class="tx el"></span>${ib("EllipsisVertical", "menunow", "Actions")}</header><div class="sw0"><div class="slot"></div></div>
<div class="ctrls"><div class="meta"><div class="tx"><b class="t el"></b><button class="lk el" data-a="goartist"></button></div><span class="lkb"></span></div>
<div class="seek" role="slider" tabindex="0" aria-label="Position dans le morceau"><svg><path class="a"/><path class="b"/></svg><i></i></div><div class="tm tn"><span></span><span></span></div>
<div class="tr"></div></div><div class="ft"></div></div>
<div class="pan"><div class="hd"><div class="tx"><b class="el"></b><span class="mu el"></span></div><span class="lkb"></span><span class="pbs"></span></div><div class="tabs" role="tablist"></div><div class="pb2"></div></div>
<div class="mini"><button class="tx" data-a="open" aria-label="Ouvrir le lecteur"><b class="el"></b><span class="mu el"></span></button><span class="dvb"></span><span class="pbs"></span><span class="ln"><i></i></span></div><div class="pc"></div>`
const E = { full: $(".full", P), pan: $(".pan", P), mini: $(".mini", P), pc: $(".pc", P), slot: $(".slot", P), seek: $(".seek", P), body: $(".pb2", P) }
let ptab = "file", geo = null
const measure = () => { if (!ph.offsetWidth) return; let x = 0, y = 0, e = E.slot; while (e && e !== P) { x += e.offsetLeft; y += e.offsetTop; e = e.offsetParent } const sb = E.pan.children[0].offsetTop; geo = { W: ph.offsetWidth, H: ph.offsetHeight, nav: $("nav", ph).offsetHeight, m: { x: 16, y: 8, s: 44, r: 8 }, f: { x, y, s: E.slot.offsetWidth, r: 16 }, c: { x: 20, y: sb + 4, s: 50, r: 10 } }; apply(); wave() }
function apply() {
  if (!geo) return; const { W, H, nav, m, f, c } = geo, { p, q } = pose, hide = empty() || (P.dataset.off !== undefined)
  const y0 = H - nav - 60 - 6, y = y0 * (1 - p), end = lerp(H - nav - 6, H, p), mg = 8 * (1 - p)
  P.style.transform = `translateY(${hide ? H : y}px)`; P.style.clipPath = p > 0.999 ? "none" : `inset(0 ${mg}px ${Math.max(0, y + H - end)}px ${mg}px round ${lerp(16, 34, Math.min(1, p * 1.4)) * (p > 0.98 ? (1 - p) * 50 : 1)}px)`
  P.style.background = `color-mix(in srgb, var(--tint) ${p * 100}%, var(--raised))`
  const r = {}; for (const k of ["x", "y", "s", "r"]) r[k] = lerp(lerp(m[k], f[k], p), c[k], q)
  E.pc.style.width = E.pc.style.height = f.s + "px"; const s = r.s / f.s; E.pc.style.transform = `translate(${r.x}px,${r.y}px) scale(${s})`; E.pc.style.borderRadius = r.r / s + "px"
  const a = clip(1 - p * 4), b = clip((p - 0.35) / 0.45) * clip(1 - q * 2.2), d = clip((q - 0.35) / 0.5) * p
  E.mini.style.opacity = a; E.mini.style.visibility = a ? "" : "hidden"; E.full.style.opacity = b; E.full.style.visibility = b ? "" : "hidden"; E.full.style.transform = `translateY(${q * -30}px)`
  E.pan.style.opacity = d; E.pan.style.visibility = d ? "visible" : "hidden"; E.body.style.transform = `translateY(${(1 - q) * 80}px)`
  $("nav", ph).style.transform = `translateY(${clip(p * 1.6) * nav}px)`
}
function aim(k, to, ms = 380) { if (goal[k] !== to) $(".tst", ph).replaceChildren(); goal[k] = to; cancelAnimationFrame(runs[k]); const from = pose[k], t0 = performance.now(), D = calm.matches ? 1 : ms * Math.max(0.5, Math.abs(to - from)); const f = (n) => { const x = clip((n - t0) / D); pose[k] = lerp(from, to, ease(x)); apply(); if (x < 1) runs[k] = requestAnimationFrame(f) }; runs[k] = requestAnimationFrame(f); if (k === "q" && to) panel() }
const openPlayer = () => { if (!empty()) aim("p", 1, 440) }, closePlayer = () => { if (goal.p) { aim("p", 0); aim("q", 0) } }
let drawn = null
const rgb0 = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)), sat = (x) => Math.max(...x[1]) - Math.min(...x[1])
function cover(dir = 0) {
  const t = cur(), id = t.albumId; if (drawn === t.id) return; const old = E.pc.firstElementChild, same = drawn && track(drawn).albumId === id; drawn = t.id
  const c = album(id).colors.map((h) => [h, [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16))]).sort((a, b) => sat(b) - sat(a))
  const lead = (sat([0, rgb0(album(id).colors[0])]) > 28 ? album(id).colors[0] : c[0][0])
  ph.style.setProperty("--tc0", lead); ph.style.setProperty("--tint", `oklch(from ${lead} var(--tl) min(c, var(--tc)) h)`)
  if (same && !dir) return
  E.pc.insertAdjacentHTML("beforeend", pic(album(id))); const n = E.pc.lastElementChild
  if (!old) return
  if (!dir) { n.animate([{ opacity: 0 }, { opacity: 1 }], { duration: dur(200) }).onfinish = () => old.remove(); return }
  const x0 = new DOMMatrix(getComputedStyle(old).transform).m41, w = geo?.f.s ?? 300
  old.animate([{ transform: `translateX(${x0}px)` }, { transform: `translateX(${-dir * w}px)` }], { duration: dur(300), easing: CURVE, fill: "both" }).onfinish = () => old.remove()
  n.animate([{ transform: `translateX(${dir * w + x0}px)` }, { transform: "none" }], { duration: dur(300), easing: CURVE })
}
const pbtn = (cls, s) => `<button class="${cls}" data-a="toggle" ${S.playing ? "data-on" : ""} aria-label="${S.playing ? "Pause" : "Lecture"}">${S.load ? mark("wait", s, `data-c="${cls === "pb" ? "on" : "pri"}"`) : I(S.playing ? "Pause" : "Play", "f")}</button>`
let lastTxt = ""
const heart = (id) => { const on = S.liked.includes(id); return ib("Heart", `like:${id}`, on ? "Retirer des favoris" : "Ajouter aux favoris", on ? "on" : "", on ? "f" : "") }
function put(el, html) { if (el.__h !== html) { el.__h = html; el.innerHTML = html } }
function sync(dir = 0) {
  if (!P.isConnected) return; const t = cur(), name = ttl(t), who = artist(t.artistId).name + (t.feat ? `, ${artist(t.feat).name}` : "")
  cover(dir); P.toggleAttribute("inert", empty())
  $(".full header .tx", P).innerHTML = `Depuis <b>${esc(S.from.label)}</b>`
  const txt = [$(".mini .tx", P), $(".meta .tx", P), $(".pan .hd .tx", P)]
  txt[0].children[0].textContent = name; txt[0].children[1].textContent = here() ? who : `Sur ${dev().name}`; txt[0].children[1].classList.toggle("on", !here())
  txt[1].children[0].textContent = name; txt[1].children[1].textContent = who; txt[2].children[0].textContent = name; txt[2].children[1].textContent = who
  if (lastTxt && lastTxt !== t.id) for (const x of txt) x.animate([{ opacity: 0, transform: `translateX(${(dir || 0) * 16}px)` }, { opacity: 1, transform: "none" }], { duration: dur(240), easing: CURVE })
  if (lastTxt !== t.id) { wave(); if (lastTxt && !calm.matches) $("svg", E.seek).animate([{ transform: "scaleY(.1)" }, { transform: "none" }], { duration: 320, easing: CURVE }) }
  lastTxt = t.id
  $$(".lkb", P).forEach((e) => put(e, heart(t.id))); put($(".mini .pbs", P), pbtn("ib", 24)); put($(".mini .dvb", P), ib(here() ? "MonitorSpeaker" : dev().icon, "devices", here() ? "Envoyer la musique ailleurs" : `Joue sur ${dev().name}, changer`, here() ? "" : "on")); put($(".pan .pbs", P), pbtn("ib", 24))
  put($(".tr", P), ib("Shuffle", "shuffle", S.shuffle ? "Remettre l’ordre d’origine" : "Aléatoire", S.shuffle ? "on" : "", "", `aria-pressed="${S.shuffle}"`) + ib("SkipBack", "prev", "Précédent", "", "f") + pbtn("pb", 40) + ib("SkipForward", "next", "Suivant", "", "f") + ib(S.repeat === "one" ? "Repeat1" : "Repeat", "repeat", S.repeat === "off" ? "Répéter la file" : S.repeat === "all" ? "Répéter ce morceau" : "Ne plus répéter", S.repeat !== "off" ? "on" : ""))
  put($(".ft", P), `<button class="dev ${here() ? "" : "on"}" data-a="devices">${I(dev().icon, "s")}<span class="el">${dev().name}</span></button><span style="display:flex"><button data-a="pan:paroles">${I("MicVocal", "s")}<span>Paroles</span></button><button data-a="pan:file">${I("ListMusic", "s")}<span>File</span></button></span>`)
  if (pose.q > 0.01 || goal.q) panel()
  tick(); media(); if (typeof car !== "undefined") carPaint(); marks(true)
}
function wave() { if (!geo) return; const w = E.seek.clientWidth, h = E.seek.clientHeight; if (!w) return; const d = bars(levels(cur().id), w, h); $$("path", E.seek).forEach((x) => x.setAttribute("d", d)); tick() }
function tick() {
  const t = cur(), k = clip(S.position / t.duration); $(".mini .ln i", P).style.transform = `scaleX(${k})`; if (!seekG) { $(".b", E.seek).style.clipPath = `inset(0 ${100 - k * 100}% 0 0)`; const m = $$(".tm span", P); m[0].textContent = mmss(S.position); m[1].textContent = mmss(t.duration) }
  E.seek.setAttribute("aria-valuemax", t.duration); E.seek.setAttribute("aria-valuenow", Math.floor(S.position)); E.seek.setAttribute("aria-valuetext", mmss(S.position))
  $$("[data-bar]").forEach((e) => (e.style.transform = `scaleX(${k})`)); $$("[data-time]").forEach((e) => (e.textContent = mmss(S.position)))
  const l = $(".ly", P); if (l && goal.q) { const i = lyrics.findLastIndex((x) => x.s <= S.position && x.line), b = $(`[data-l="${i}"]`, l); if (b && !b.hasAttribute("data-on")) { $$("[data-on]", l).forEach((x) => x.removeAttribute("data-on")); b.setAttribute("data-on", ""); E.body.scrollTo({ top: b.offsetTop - E.body.clientHeight * 0.3, behavior: calm.matches ? "auto" : "smooth" }) } }
}
/* the waveform under the finger */
let seekG = null
E.seek.addEventListener("pointerdown", (e) => { e.stopPropagation(); try { E.seek.setPointerCapture(e.pointerId) } catch {} seekG = 1; mv(e); E.seek.setAttribute("data-d", "") })
const mv = (e) => { if (!seekG) return; const r = E.seek.getBoundingClientRect(), k = clip((e.clientX - r.left) / r.width); seekG = { k }; $("i", E.seek).style.left = k * 100 + "%"; $(".b", E.seek).style.clipPath = `inset(0 ${100 - k * 100}% 0 0)`; $(".tm span", P).textContent = mmss(k * cur().duration) }
E.seek.addEventListener("pointermove", mv); for (const x of ["pointerup", "pointercancel"]) E.seek.addEventListener(x, () => { if (!seekG) return; S.position = (seekG.k ?? 0) * cur().duration; seekG = null; E.seek.removeAttribute("data-d"); tick() })
E.seek.addEventListener("keydown", (e) => { const d = { ArrowRight: 5, ArrowLeft: -5 }[e.key]; if (d) { S.position = clip(S.position + d, 0, cur().duration); tick(); e.preventDefault() } })
/* up and down: open, close, panel. Left and right on the cover or the bar: another track. */
{
  let g = null
  P.addEventListener("pointerdown", (e) => { if (e.target.closest(".pb2,.seek")) return; g = { x: e.clientX, y: e.clientY, p: pose.p, q: pose.q, a: null, t: e.timeStamp, id: e.pointerId, cov: e.target.closest(".pc,.mini,.sw0") }; })
  P.addEventListener("pointermove", (e) => {
    if (!g) return; const dx = e.clientX - g.x, dy = e.clientY - g.y
    if (!g.a) { if (Math.hypot(dx, dy) < 9) return; g.a = Math.abs(dx) > Math.abs(dy) && g.cov && g.q < 0.5 ? "x" : "y"; g.k = g.q > 0.5 || (g.p > 0.9 && dy < 0) ? "q" : "p"; cancelAnimationFrame(runs.p); cancelAnimationFrame(runs.q); try { P.setPointerCapture(g.id) } catch {} if (g.k === "q" && g.q < 0.5 && g.a === "y") panel() }
    ate = performance.now()
    if (g.a === "x") { g.dx = dx; const f = pose.p > 0.5 ? 1 / (geo.f.s / geo.f.s) : geo.f.s / geo.m.s / 3; const d = dx < 0 ? 1 : -1, w = geo.f.s, nx = S.queue[S.index + d]; if (g.nd !== d) { $(".nb", E.pc)?.remove(); g.nd = d; if (nx) E.pc.insertAdjacentHTML("afterbegin", pic(album(track(nx).albumId), "nb")) } const c = E.pc.lastElementChild, nb = $(".nb", E.pc), z = nx ? dx * f : dx * f * 0.25; if (c) c.style.transform = `translateX(${z}px)`; if (nb) nb.style.transform = `translateX(${z + d * w}px)`; if (pose.p < 0.5) $(".mini .tx", P).style.transform = `translateX(${dx * 0.4}px)` }
    else if (g.k === "p") { pose.p = clip(g.p - dy / (geo.H * 0.72)); g.v = dy; apply() }
    else { pose.q = clip(g.q - dy / (geo.H * 0.5)); apply() }
  })
  const end = (e) => {
    if (!g) return; const G = g; g = null; if (!G.a) return; const dt = Math.max(1, e.timeStamp - G.t), v = (e.clientY - G.y) / dt
    if (G.a === "x") { $(".mini .tx", P).style.transform = ""; const c = E.pc.lastElementChild, nb = $(".nb", E.pc), moves = Math.abs(G.dx) > 70 || Math.abs(G.dx) / dt > 0.5; if (nb) { if (moves) nb.remove(); else nb.animate([{ transform: nb.style.transform }, { transform: `translateX(${G.nd * geo.f.s}px)` }], { duration: dur(200), easing: CURVE }).onfinish = () => nb.remove() } if (Math.abs(G.dx) > 70 || Math.abs(G.dx) / dt > 0.5) { const d = G.dx < 0 ? 1 : -1, was = S.index; d > 0 ? next() : prev(true); if (was === S.index && c) { c.animate([{ transform: c.style.transform }, { transform: "none" }], { duration: dur(200), easing: CURVE }); c.style.transform = "" } } else if (c) { c.animate([{ transform: c.style.transform }, { transform: "none" }], { duration: dur(200), easing: CURVE }); c.style.transform = "" } return }
    const k = G.k, from = G[k], now = pose[k], to = Math.abs(v) > 0.35 ? (v < 0 ? 1 : 0) : from > 0.5 ? (now < 0.72 ? 0 : 1) : now > 0.28 ? 1 : 0; aim(k, to)
  }
  P.addEventListener("pointerup", end); P.addEventListener("pointercancel", end)
}
/* queue, words, credits */
const qrow = (id, i) => { const t = track(id); return `<div style="position:relative" data-qk="${i}"><span class="rm">${I("Trash2")}</span><div class="row ${can(id) ? "" : "off"}" data-q="${i}"><button class="go" data-a="jump:${i}" aria-label="Lire ${esc(ttl(t))}"></button><span class="grip" data-grip aria-hidden="true">${I("GripVertical", "s")}</span>${pic(album(t.albumId), "", 'width="42" height="42"')}<span class="tx"><b class="el">${esc(ttl(t))}</b><span class="sub"><span class="el">${artist(t.artistId).name}</span></span></span>${ib("X", `rmq:${i}`, `Retirer ${ttl(t)} de la file`)}</div></div>` }
let shown = ""
function panel() {
  const t = cur(), tb = $(".tabs", P); put(tb, [["file", "File"], ["paroles", "Paroles"], ["credits", "Crédits"]].map(([k, n]) => `<button role="tab" data-a="pan:${k}" aria-selected="${ptab === k}">${n}</button>`).join(""))
  const left = S.queue.slice(S.index + 1), key = [ptab, t.id, S.queue.join(), S.index, off(), !!S.prevQ].join("|"); if (key === shown) return; const moved = shown.split("|")[0] !== ptab, y = E.body.scrollTop; shown = key
  E.body.innerHTML = ptab === "file" ? `<p class="mu" style="padding:8px 20px 4px">${left.length ? `À suivre, ${plural(left.length, "morceau", "morceaux")}, ${long(secs(left))}` : "Rien après ce morceau. La musique s’arrêtera à la fin."}</p><div class="qs">${left.map((id, i) => qrow(id, S.index + 1 + i)).join("")}</div>${S.prevQ ? `<button class="row set" data-a="oldq">${I("Undo2")}<span class="tx"><b>Reprendre la file d’avant</b><span class="mu" style="display:block">${esc(S.prevQ.from.label)}</span></span></button>` : ""}`
    : ptab === "paroles" ? (t.id === "maree-haute-1" ? `<div class="ly">${lyrics.map((l, i) => (l.line ? `<button data-l="${i}" data-a="seek:${l.s}">${l.line}</button>` : '<div style="height:20px"></div>')).join("")}</div>` : `<div class="blank"><h2>Pas de paroles</h2><p class="mu">Ce morceau n’en a pas dans ses tags.</p></div>`)
    : `<dl class="cr">${credits(t).map((c) => `<div><dt>${c.role}</dt><dd>${c.people.map((x) => person(x).name).join(", ")}</dd></div>`).join("")}<div><dt>Label</dt><dd>${album(t.albumId).label}, ${album(t.albumId).year}</dd></div><div><dt>Fichier</dt><dd>${t.quality}, ${mo(t.size)}${isDown(t.id) ? ", sur ce téléphone" : ""}</dd></div><div><dt>Tempo et tonalité</dt><dd>${t.bpm} battements par minute, ${t.key}</dd></div></dl>`
  E.body.scrollTop = moved ? 0 : y; tick()
}
{ /* reorder with the handle, throw a row to the left to remove it */
  let g = null
  E.body.addEventListener("pointerdown", (e) => { const r = e.target.closest("[data-q]"); if (!r) return; const i = +r.dataset.q; g = { r, i, x: e.clientX, y: e.clientY, h: r.offsetHeight, grip: !!e.target.closest("[data-grip]"), rows: $$("[data-q]", E.body), to: i }; if (g.grip) { try { E.body.setPointerCapture(e.pointerId) } catch {} r.classList.add("dr"); r.parentNode.style.zIndex = 5; navigator.vibrate?.(8) } })
  E.body.addEventListener("pointermove", (e) => {
    if (!g) return; const dy = e.clientY - g.y, dx = e.clientX - g.x
    if (g.grip) { ate = performance.now(); const a = S.index + 1, z = S.queue.length - 1; g.to = clip(g.i + Math.round(dy / g.h), a, z); g.r.style.transform = `translateY(${clip(dy, (a - g.i) * g.h, (z - g.i) * g.h)}px)`; for (const o of g.rows) { const j = +o.dataset.q; if (o === g.r) continue; const s = j > g.i && j <= g.to ? -1 : j < g.i && j >= g.to ? 1 : 0; o.style.transition = `transform ${dur(180)}ms ${CURVE}`; o.style.transform = s ? `translateY(${s * g.h}px)` : "" } }
    else if (g.sw || (dx < -10 && Math.abs(dx) > Math.abs(dy) * 1.4)) { if (!g.sw) { g.sw = 1; try { E.body.setPointerCapture(e.pointerId) } catch {} } ate = performance.now(); g.dx = Math.min(0, dx); g.r.style.background = "color-mix(in srgb,var(--fg) 9%,var(--tint))"; g.r.style.transform = `translateX(${g.dx}px)`; g.r.previousElementSibling.style.opacity = clip(-g.dx / 90) }
  })
  const end = () => { if (!g) return; const G = g; g = null; if (G.grip) { if (G.to !== G.i) { const [x] = S.queue.splice(G.i, 1); S.queue.splice(G.to, 0, x); say("ListMusic", "File réordonnée", nameNow()) } shown = ""; panel() } else if (G.sw) { if (G.dx < -110) { G.r.animate([{ transform: G.r.style.transform }, { transform: "translateX(-110%)" }], { duration: dur(140), fill: "forwards" }).onfinish = () => rmQ(G.i) } else { G.r.animate([{ transform: G.r.style.transform }, { transform: "none" }], { duration: dur(180), easing: CURVE }); G.r.style.cssText = ""; G.r.previousElementSibling.style.opacity = 0 } } }
  E.body.addEventListener("pointerup", end); E.body.addEventListener("pointercancel", end)
}
const nameNow = () => S.from.label
function rmQ(i) { const id = S.queue[i], h = $(`[data-qk="${i}"]`, E.body)?.offsetHeight ?? 56; S.queue.splice(i, 1); shown = ""; panel(); $$("[data-qk]", E.body).forEach((r) => { if (+r.dataset.qk >= i) r.animate([{ transform: `translateY(${h}px)` }, { transform: "none" }], { duration: dur(220), easing: CURVE }) }); toast(`« ${ttl(track(id))} » retiré de la file`, () => { S.queue.splice(i, 0, id); shown = ""; panel() }, "Annuler") }

/* ---------- lock screen, notification, first start ---------- */
const mcard = () => { const t = cur(); return `<div class="mcard" style="background:oklch(from var(--tc0) .36 min(c,.07) h)"><div class="hd"><span>${mark(S.playing && here() ? "play" : "rest", 20, 'data-c="mono"')}Mélodie</span><button class="out" data-a="devices">${I(dev().icon, "xs")}<span class="el">${dev().name}</span></button></div><div class="l">${pic(album(t.albumId))}<div class="tx"><b class="el" style="font-weight:600">${esc(ttl(t))}</b><span class="el" style="opacity:.8;font-size:14px">${artist(t.artistId).name}</span></div>${pbtn("pb", 30)}</div><div class="c">${ib("SkipBack", "prev", "Précédent", "", "f s")}<span class="bar"><i data-bar></i></span>${ib("SkipForward", "next", "Suivant", "", "f s")}${ib("Heart", `like:${t.id}`, "Favori", "", S.liked.includes(t.id) ? "f s" : "s")}</div></div>` }
function media() { const l = $(".lock", ph), s = $(".shade", ph); if (l) $(".mc", l).innerHTML = empty() ? "" : mcard(); if (s) $(".mc", s).innerHTML = empty() ? "" : mcard(); if (sheetPaint) sheetPaint() }
function lock(on) { const o = $(".lock", ph); if (!on) { if (o) o.animate([{ transform: "none", opacity: 1 }, { transform: "translateY(-40%)", opacity: 0 }], { duration: dur(260), easing: CURVE }).onfinish = () => o.remove(); return } if (o) return; shade(false); const el = document.createElement("div"); el.className = "ov lock"; el.innerHTML = `<div><div class="clk">18:42</div><p class="dt">jeudi 24 décembre</p></div><div class="mc"></div><button style="position:absolute;bottom:20px;left:0;right:0;text-align:center;min-height:56px;opacity:.8;font-weight:500" data-a="unlock">Glisse vers le haut pour déverrouiller</button>`; ph.append(el); pullUp(el, () => lock(false)); el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: dur(220) }); media(); tick(); marks(true) }
function shade(on) { const o = $(".shade", ph); if (!on) { if (o) o.animate([{ transform: "none" }, { transform: "translateY(-100%)" }], { duration: dur(240), easing: CURVE }).onfinish = () => o.remove(); return } if (o) return; const el = document.createElement("div"), run = Object.keys(S.down).filter((k) => S.down[k] < 100 && S.down[k] > 0)[0]; el.className = "ov shade"; el.innerHTML = `<div class="q"><span class="${off() ? "" : "o"}">${I(off() ? "WifiOff" : "Wifi", "s")}Internet</span><span class="${off() ? "o" : ""}">${I("Plane", "s")}Mode avion</span></div><div class="mc"></div>${run ? `<div class="nt">${mark(off() ? "lost" : "prog", 34, `data-p="${run}" data-c="mono"`)}<div class="tx"><b class="el" style="font-weight:600">${nameOf(run)}</b><span style="opacity:.75;font-size:13px" data-pt="${run}">${dlText(run)}</span></div></div>` : ""}<button style="flex:1" data-a="unshade" aria-label="Fermer"></button>`; ph.append(el); pullUp(el, () => shade(false)); el.animate([{ transform: "translateY(-100%)" }, { transform: "none" }], { duration: dur(320), easing: CURVE }); media(); tick(); marks(true) }
function pullUp(el, done) { let g = null; el.addEventListener("pointerdown", (e) => (g = { y: e.clientY, d: 0 })); el.addEventListener("pointermove", (e) => { if (!g) return; g.d = Math.min(0, e.clientY - g.y); if (g.d < -6) { if (!g.c) { g.c = 1; try { el.setPointerCapture(e.pointerId) } catch {} } ate = performance.now(); el.style.transform = `translateY(${g.d}px)` } }); const end = () => { if (!g) return; const d = g.d; g = null; if (d < -90) done(); else if (d) { el.animate([{ transform: el.style.transform }, { transform: "none" }], { duration: dur(200), easing: CURVE }); el.style.transform = "" } }; el.addEventListener("pointerup", end); el.addEventListener("pointercancel", end) }
{ let y = null; const b = $(".sbar", ph); b.addEventListener("pointerdown", (e) => { y = e.clientY; try { b.setPointerCapture(e.pointerId) } catch {} }); b.addEventListener("pointerup", (e) => { if (y !== null && !$(".lock", ph)) shade(e.clientY - y > 20 || !$(".shade", ph)); y = null }) }
let onbT = 0
function onb(step, bad) {
  clearInterval(onbT); let o = $(".onb", ph); if (step === null) { if (o) o.animate([{ opacity: 1 }, { opacity: 0, transform: "scale(1.03)" }], { duration: dur(260), easing: CURVE }).onfinish = () => o.remove(); return }
  if (!o) { o = document.createElement("div"); o.className = "ov onb"; ph.append(o) }
  const addr = $("#srv", o)?.value ?? "musique.exemple.fr"
  o.innerHTML = [
    `<div class="m">${mark(bad ? "lost" : "rest", 104)}<h1 class="big" style="margin-top:10px">Ta musique, sur ce téléphone</h1><p class="mu">Donne l’adresse de ton serveur Mélodie.</p><label class="fld">${I("Server")}<input id="srv" inputmode="url" autocapitalize="off" spellcheck="false" aria-label="Adresse du serveur" value="${esc(addr)}"></label>${bad ? `<p class="er" role="alert">Pas de réponse à cette adresse. Vérifie que le téléphone est sur le même réseau que le serveur.</p>` : ""}</div><button class="btn p w" data-a="onb:1">Continuer</button>`,
    `<div class="m">${mark("wait", 104)}<h1 class="big" style="margin-top:10px">Connexion</h1><p class="mu">On cherche ${esc(addr)}</p></div>`,
    `<div class="m">${mark("done", 104)}<h1 class="big" style="margin-top:10px">Serveur trouvé</h1><p class="mu">Tu te connectes dans le navigateur, avec ton compte habituel. Mélodie ne voit jamais ton mot de passe.</p></div><button class="btn p w" data-a="onb:3">${I("ExternalLink", "s")}Se connecter</button>`,
    `<div class="m">${mark("prog", 128, 'data-p="@onb"')}<h1 class="big tn" style="margin-top:10px" data-n>0 morceau</h1><p class="mu">Mélodie copie la liste de ta musique, pas les fichiers. La recherche marchera ensuite sans réseau.</p></div><button class="btn p w" data-a="onbdone" disabled>Commencer</button>`][step]
  $(".m", o).animate([{ opacity: 0, transform: "translateY(10px)" }, { opacity: 1, transform: "none" }], { duration: dur(280), easing: CURVE })
  if (step === 1) onbT = setInterval(() => onb(/\.\w/.test(addr) ? 2 : 0, !/\.\w/.test(addr)), 1700)
  if (step === 3) { S.onb = 0; onbT = setInterval(() => { S.onb = Math.min(100, S.onb + 2.1); $("[data-n]", o).textContent = plural(Math.round(64.8 * S.onb), "morceau", "morceaux"); if (S.onb > 12) $(".btn", o).disabled = false; if (S.onb >= 100) { clearInterval(onbT); $(".m p", o).textContent = "Tout est là. Ta bibliothèque se mettra à jour toute seule." } }, 90) }
  marks(true)
}
/* ---------- marks ---------- */
let list = [], stale = true, pal = {}
const marks = (d) => { stale = true }
const pals = () => { const c = getComputedStyle(ph), v = (n) => c.getPropertyValue(n).trim(); pal = { std: { ink: v("--fg"), pink: v("--pri"), faint: v("--track") }, pri: { ink: v("--pl"), pink: v("--pl"), faint: v("--track") }, on: { ink: v("--on"), pink: v("--on"), faint: v("--on") }, mono: { ink: "#f7f5f2", pink: "#f7f5f2", faint: "#ffffff44" }, ico: { ink: "#ecebe9", pink: "#fb749f", faint: "#3b3a37" } } }
function frame(now) {
  const t = Q.get("at") ? +Q.get("at") : now / 1000
  if (stale) { list = $$("canvas[data-m]"); stale = false; for (const e of list) if (!e.__s) { const s = +e.dataset.s, k = Math.max(2, devicePixelRatio || 1); e.width = e.height = s * k; e.style.width = e.style.height = s + "px"; e.__s = s; e.__t = t } }
  for (const e of list) { if (!e.isConnected) { stale = true; continue } const d = e.dataset, c = e.getContext("2d"); let m = d.m; const p = d.p === "@onb" ? S.onb / 100 : (S.down[d.p] ?? 0) / 100; const k = d.c === "car" ? { ink: carCol("--cl"), pink: carCol("--cl"), faint: carCol("--cm") } : pal[d.c ?? "std"]; if (calm.matches && ["wait", "play", "done"].includes(m)) m = "rest"; c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, e.width, e.height); c.scale(e.width / 100, e.height / 100); drawMark(c, m === "prog" ? "progress" : m, m === "done" || m === "lost" ? (calm.matches ? 5.9 : t - e.__t) : t, p, k, e.__s) }
  requestAnimationFrame(frame)
}
