/* ---------- the player bar ---------- */
const playButton = () => `<button class="pp" data-a="toggle" aria-label="${S.playing && cur() ? "Pause" : "Lecture"}" ${tip(S.playing ? "Pause" : "Lecture", "Espace")} ${cur() ? "" : "disabled"}>${I(S.playing && cur() ? "Pause" : "Play", "fill")}</button>`
const slider = (id, label, v) => `<div class="sl" role="slider" tabindex="0" data-sl="${id}" aria-label="${esc(label)}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${v}" aria-valuetext="${v} %" style="--v:${v}%"><i></i><b></b></div>`
const bar = () => {
  const t = cur(), no = t ? "" : "disabled", d = dev(), vol = S.muted ? 0 : d.vol
  const left = S.full ? `<div class="pa" data-k="less">${ib("ChevronDown", "full", "Réduire le lecteur", { key: "P" })}<span class="tx"><span class="mu sm">Depuis</span><button class="lk el med" data-a="go:${S.from.key}">${esc(nameOf(S.from.key))}</button></span></div>`
    : !t ? `<div class="pa" data-k="none"><span class="cv none s48">${mark("rest", 24)}</span><span class="mu">Rien en lecture</span></div>`
    : `<div class="pa" data-k="now" data-menu="now"><button class="cb" data-a="full" aria-label="Ouvrir le lecteur" ${tip("Ouvrir le lecteur", "P")}>${pic(t.al, "s48", 'id="nowcv"')}</button><span class="tx" id="nowtx"><button class="lk el med" data-a="go:album/${t.al.id}">${esc(ttl(t))}</button><button class="lk el mu sm" data-a="go:artist/${t.ar.id}">${esc(arName(t.ar))}</button></span>${ib("Heart", "like-now", S.liked.has(t.id) ? "Retirer des favoris" : "Ajouter aux favoris", { cls: `sm ${S.liked.has(t.id) ? "on" : ""}`, fill: S.liked.has(t.id) })}</div>`
  return `${left}
  <div class="pc" data-k="pc"><div class="tr1">${ib("Shuffle", "shuffle", S.shuffle ? "Remettre l’ordre d’origine" : "Lire la suite dans le désordre", { cls: S.shuffle ? "on" : "", x: `aria-pressed="${S.shuffle}" ${no}` })}${ib("SkipBack", "prev", "Précédent", { cls: "fg", fill: true, key: "Ctrl ←", x: no })}${playButton()}${ib("SkipForward", "next", "Suivant", { cls: "fg", fill: true, key: "Ctrl →", x: no })}${ib(S.repeat === "one" ? "Repeat1" : "Repeat", "repeat", { off: "Répéter la file", all: "Répéter ce morceau", one: "Ne plus répéter" }[S.repeat], { cls: S.repeat === "off" ? "" : "on", x: `aria-pressed="${S.repeat !== "off"}" ${no}` })}</div>
  <div class="sk"><span class="tn t0" id="t0">${mmss(t ? S.position : 0)}</span><div class="wv" data-own="wave" id="wave" role="slider" tabindex="0" aria-label="Position dans le morceau" aria-valuemin="0"><canvas></canvas><span class="bub tn" hidden></span></div><span class="tn t1" id="t1">${t ? mmss(t.dur) : "0:00"}</span></div></div>
  <div class="pz" data-k="pz">${!here() && t ? btn("Headphones", "transfer:here", "Écouter ici", { cls: "sm hereb" }) : ""}<button class="btn gh sm dv ${here() ? "" : "on"}" data-k="dv" data-a="devices" aria-haspopup="dialog" aria-label="Appareils, la musique est sur ${esc(d.name)}" ${tip(`Joue sur « ${d.name} »`)}>${S.moving ? mark("wait", 18) : I("MonitorSpeaker")}<span class="el">${esc(d.name)}</span></button>
  ${ib("MicVocal", "lyrics", "Paroles", { cls: "ly" + (S.full && S.tab === "lyrics" ? " on" : ""), x: no })}${ib("ListMusic", "queue", S.queueOpen ? "Fermer la file" : "File d’attente", { cls: S.queueOpen && !S.full ? "on" : "", key: "Q", x: `aria-pressed="${S.queueOpen}"` })}${ib(vol === 0 ? "VolumeX" : vol < 50 ? "Volume1" : "Volume2", "mute", S.muted ? "Remettre le son" : "Couper le son", { cls: "vi", key: "M" })}<div class="vo">${slider("vol:" + d.id, `Volume de « ${d.name} »`, vol)}</div></div>`
}
/* Next track: the cover and the title change together. */
let lastNow = null
const swapNow = () => {
  const t = cur(), id = t ? t.id : null; if (lastNow === id) return; const first = lastNow === null; lastNow = id; wave.grow = performance.now(); if (first || !t) return
  for (const x of ["#nowtx", "#fulltx"]) { const el = $(x, win); if (el) move(el, [{ opacity: 0, transform: "translateX(8px)" }, { opacity: 1, transform: "none" }], DUR.fold) }
  for (const x of ["#nowcv", "#fullcv"]) { const el = $(x, win); if (el) move(el, [{ opacity: 0.2 }, { opacity: 1 }], DUR.fold) }
}

/* The waveform is the seek bar. A track that has none yet shows even, minimal bars at the same place. */
const wave = {
  dirty: true, grow: 0, hover: null, drag: false,
  draw(now) {
    const el = $("#wave"); if (!el) return; const cv = el.firstChild, w = el.clientWidth, h = el.clientHeight, d = devicePixelRatio || 1, t = cur(); if (!w) return
    const g = calm() ? 1 : easeOut((now - this.grow) / DUR.wave); if (!this.dirty && g >= 1 && this.done) return; this.dirty = false; this.done = g >= 1
    if (cv.width !== Math.round(w * d) || cv.height !== Math.round(h * d)) { cv.width = Math.round(w * d); cv.height = Math.round(h * d) }
    const c = cv.getContext("2d"), css = getComputedStyle(win), at = t ? (S.position / t.dur) * w : 0, l = t && S.demo !== "first" && !S.buffering ? levels(t.id) : null, n = Math.max(1, Math.floor((w + 1.5) / 3.5)), sp = w / n, hov = this.hover === null ? -1 : this.hover * w
    c.setTransform(d, 0, 0, d, 0, 0); c.clearRect(0, 0, w, h); c.lineWidth = 2; c.lineCap = "round"
    const path = new Path2D(); for (let i = 0; i < n; i++) { let sum = 0; const a = Math.floor((i * LEVELS) / n), b = Math.max(a + 1, Math.floor(((i + 1) * LEVELS) / n)); if (l) for (let j = a; j < b; j++) sum += l[j]; const tall = Math.max(0.5, ((sum / (b - a)) * (h - 4) * lerp(0.12, 1, g)) / 2), x = i * sp + sp / 2; path.moveTo(x, h / 2 - tall); path.lineTo(x, h / 2 + tall) }
    const part = (from, to, colour) => { if (to <= from) return; c.save(); c.beginPath(); c.rect(from, 0, to - from, h); c.clip(); c.strokeStyle = css.getPropertyValue(colour); c.stroke(path); c.restore() }
    part(0, w, "--wave"); if (hov > at) part(at, hov, "--wave-near"); part(0, at, "--primary-line")
    if (t) { c.beginPath(); c.arc(clip(at, 5, w - 5), h / 2, this.drag || this.hover !== null ? 6 : 5, 0, 7); c.fillStyle = "#fff"; c.fill(); c.lineWidth = 1; c.strokeStyle = "#0000004d"; c.stroke() }
  },
  over(e) { const el = $("#wave"), r = el.getBoundingClientRect(), t = cur(), b = $(".bub", el); if (!t) return; this.hover = clip((e.clientX - r.left) / r.width); this.dirty = true; b.hidden = false; b.textContent = mmss(this.hover * t.dur); b.style.left = this.hover * 100 + "%"; if (this.drag) { S.position = this.hover * t.dur; tick(true) } },
  out() { if (this.drag) return; this.hover = null; this.dirty = true; const b = $("#wave .bub"); if (b) b.hidden = true },
}
let tickAt = -1, lyricAt = -2
const tick = (force) => {
  const t = cur(), s = Math.floor(S.position); wave.dirty = true
  if (force || s !== tickAt) { tickAt = s; const a = $("#t0"); if (a) a.textContent = mmss(t ? s : 0); const el = $("#wave"); if (el) { el.setAttribute("aria-valuemax", t?.dur ?? 0); el.setAttribute("aria-valuenow", s); el.setAttribute("aria-valuetext", `${mmss(s)} sur ${mmss(t?.dur ?? 0)}`) } }
  if (S.full && S.tab === "lyrics" && t?.id === 0) { const i = lyrics.findLastIndex(([x]) => x <= S.position); if (i !== lyricAt) sing(i) }
}
const sing = (i, jump) => { lyricAt = i; const b = $(".words"); if (!b) return; for (const [n, el] of [...$(".wi", b).children].entries()) el.classList.toggle("on", n === i); const el = $(".wi", b).children[Math.max(0, i)]; if (el) b.scrollTo({ top: el.offsetTop - b.clientHeight * 0.38, behavior: jump || calm() ? "auto" : "smooth" }) }

/* ---------- the queue ---------- */
let after = { q: null }
const upNext = () => (after.q === S.queue && after.i === S.index ? after.x : (after = { q: S.queue, i: S.index, x: S.queue.slice(S.index + 1) }).x)
const queuePanel = () => {
  const t = cur(), next = t ? upNext() : []
  return `<div class="qh"><h2>File d’attente</h2>${S.undo.length ? ib("Undo2", "undo", "Annuler le dernier changement", { cls: "sm", key: "Ctrl Z" }) : ""}${ib("Ellipsis", "queue-more", "Autres actions", { cls: "sm", x: t ? "" : "disabled" })}${ib("X", "queue", "Fermer", { cls: "sm", key: "Q" })}</div>
  ${t ? `<div class="scroll qs" data-k="qs"><p class="mu sm qp">En ce moment, depuis ${lk(`${S.from.key}`, `${esc(nameOf(S.from.key))}`, "fgc")}</p><div class="qn" data-menu="now">${pic(t.al, "s40")}<span class="tx"><b class="el now">${esc(ttl(t))}</b><span class="el mu sm">${esc(arName(t.ar))}</span></span>${mark(S.buffering ? "wait" : S.playing ? "play" : "rest", 20)}</div>
  <p class="mu sm qp tn">${next.length ? `À suivre, ${songs(next.length)}, ${long(secs(next.map((x) => x.id)))}` : "Rien après ce morceau. La musique s’arrêtera à la fin."}</p>${table("queue", { queue: true, items: next, label: "À suivre" })}</div>` : `<div class="blank small" data-k="qb">${mark("rest", 48)}<b>La file est vide</b><p>Lance un morceau, ou glisse-le ici.</p></div>`}
  ${S.prevQ ? `<div class="qf" data-k="qf"><span class="el mu sm">Avant : ${esc(nameOf(S.prevQ.from.key))}</span>${btn("", "restore", "Reprendre", { cls: "sm" })}</div>` : ""}`
}
const queueMenu = () => [{ icon: "ListPlus", label: "Garder en playlist", sub: () => listsMenu(S.queue.map((x) => x.id)) }, { icon: "ListX", label: "Vider la suite", off: S.index >= S.queue.length - 1, run: () => queueRemove(S.queue.slice(S.index + 1)) }]

/* ---------- the full player ---------- */
const TABS = [["lyrics", "Paroles"], ["queue", "File"], ["credits", "Crédits"]]
const tabs = (items, now, act) => `<div class="tabs" role="tablist">${items.map(([k, l, n]) => `<button role="tab" aria-selected="${now === k}" tabindex="${now === k ? 0 : -1}" data-a="${act}:${k}">${l}${n !== undefined ? `<span class="tn">${num(n)}</span>` : ""}</button>`).join("")}</div>`
const fullPage = () => {
  const t = cur(), a = t.al
  return `<div class="fc" data-menu="now"><button class="cb" data-a="go:album/${a.id}" aria-label="Aller à l’album ${esc(alName(a))}">${pic(a, "", 'id="fullcv"')}</button><div class="fr"><div class="tx" id="fulltx"><h1 class="el" title="${esc(ttl(t))}">${esc(ttl(t))}</h1><p class="el mu">${lk(`artist/${t.ar.id}`, `${esc(arName(t.ar))}`)}, ${lk(`album/${a.id}`, `${esc(alName(a))}`)}</p></div>${ib("Heart", "like-now", S.liked.has(t.id) ? "Retirer des favoris" : "Ajouter aux favoris", { cls: S.liked.has(t.id) ? "on" : "", fill: S.liked.has(t.id) })}</div>
  <p class="te sm">${a.quality}, ${isDown(t.id) ? "lu sur cet ordinateur" : "lu depuis le serveur"}</p></div>
  <div class="fd">${tabs(TABS.map((x) => (x[0] === "queue" ? [...x, S.queue.length] : x)), S.tab, "tab")}
  ${S.tab === "lyrics" ? (t.id === 0 ? `<div class="wrapw" data-k="ly"><div class="scroll words" tabindex="-1"><div class="wi" data-own="words">${lyrics.map(([s, l]) => (l ? `<button data-a="seek:${s}">${l}</button>` : "<i></i>")).join("")}</div></div></div>` : `<div class="blank" data-k="nl">${I("MicVocal", "big1")}<b>Pas de paroles pour ce morceau</b><p>Elles viennent du fichier, ou d’un fichier de paroles posé à côté.</p></div>`)
    : S.tab === "queue" ? `<div class="scroll fq" data-k="fq">${table("fullqueue", { queue: true, items: S.queue, label: "File d’attente" })}</div>`
    : `<dl class="facts big" data-k="cr">${credits(t).map(([r, p]) => `<dt>${r}</dt><dd>${p.map((x) => esc(x)).join(", ")}</dd>`).join("")}<dt>Album</dt><dd>${lk(`album/${a.id}`, `${esc(alName(a))}`)}, ${a.year}</dd></dl>`}</div>`
}
let fullShown = false
const drawFull = () => {
  const el = $("#full"); if (S.full && !cur()) S.full = false
  if (!S.full && !fullShown) return
  if (S.full) morph(el, fullPage())
  if (S.full !== fullShown) {
    fullShown = S.full; el.classList.toggle("shown", S.full)
    if (S.full) { move(el, [{ opacity: 0, transform: "translateY(24px)" }, { opacity: 1, transform: "none" }], DUR.wave); lyricAt = -2 } else { el.style.display = "block"; move(el, [{ opacity: 1, transform: "none" }, { opacity: 0, transform: "translateY(24px)" }], DUR.panel).onfinish = () => { el.style.display = ""; if (!S.full) el.replaceChildren() } }
  }
}
const openFull = (tab) => {
  if (!cur()) return; if (S.full && (!tab || S.tab === tab)) return closeFull(); if (tab) S.tab = tab; if (S.full) return update()
  const c = $("#nowcv"), from = c && box(c), src = c?.src; S.full = true; update(); if (from) fly(from, $("#fullcv"), src); atNow(); $("#full .tabs [aria-selected=true]")?.focus({ preventScroll: true, focusVisible: false })
}
const closeFull = () => { if (!S.full) return; const c = $("#fullcv"), from = c && box(c), src = c?.src; S.full = false; update(); if (from) fly(from, $("#nowcv"), src); $("#bar .cb")?.focus({ preventScroll: true, focusVisible: false }) }
const atNow = () => { if (S.tab === "queue") { const s = $(".fq"); if (s) { s.scrollTop = Math.max(0, (S.index - 3) * 48); paintLists() } } if (S.tab === "lyrics") sing(lyrics.findLastIndex(([x]) => x <= S.position), true) }

/* ---------- devices, and what waits ---------- */
const devicesPanel = () => `<h2>Où joue la musique</h2>${S.devices.map((d) => {
  const on = S.active === d.id, off = !!d.seen || (offline() && d.id !== "here"), say = S.moving === d.id ? "La musique arrive…" : on ? (S.playing ? "Joue en ce moment" : "En pause") : d.seen ? `Vu ${d.seen}` : off ? "Injoignable sans le serveur" : d.id === "here" ? "Écouter ici" : "Écouter dessus"
  return `<div class="dr ${on ? "on" : ""}" data-k="${d.id}"><button class="db1" data-a="transfer:${d.id}" ${off ? "disabled" : ""} ${on ? 'aria-current="true"' : ""}>${I(d.icon)}<span class="tx"><b class="el">${esc(S.demo === "long" && d.id === "laptop" ? "Portable de la chambre du fond, celui avec l’écran qui grince" : d.name)}</b><span class="mu sm">${say}</span></span>${S.moving === d.id ? mark("wait", 20) : on ? mark(S.playing ? "play" : "rest", 20) : ""}</button>${off ? "" : `<div class="dvv">${I("Volume1")}${slider("vol:" + d.id, `Volume de « ${d.name} »`, d.vol)}<span class="mu sm tn">${d.vol} %</span></div>`}</div>`
}).join("")}`
const openDevices = () => { panel($("#bar .dv"), devicesPanel, "devs") }
const pendRow = (x) => `<li data-k="p${x.id}">${I(x.icon)}<span class="el">${esc(x.text)}</span><span class="mu sm tn">${x.at}</span></li>`
const statusPanel = () => {
  const n = S.pending.length
  if (S.demo === "first") return `<div class="sth">${mark("progress", 40, `data-p="${S.copy}"`)}<div><h2>Première copie de la bibliothèque</h2><p class="mu tn">${num(S.copy * 400)} morceaux sur ${num(TOTAL)}</p></div></div><p class="mu">Tu peux déjà chercher et écouter : ce qui n’est pas encore copié est demandé au serveur.</p>`
  if (!offline()) return `<div class="sth">${mark(S.sent > 0 ? "wait" : "done", 40)}<div><h2>${S.sent > 0 ? "Le serveur répond de nouveau" : "Tout est à jour"}</h2><p class="mu">${S.sent > 0 ? "Tes modifications partent, dans l’ordre." : "Le serveur a tout reçu."}</p></div></div>`
  return `<div class="sth">${mark("lost", 40)}<div>${S.demo === "old" ? `<h2>Le serveur est trop ancien</h2><p class="mu">Il est en version 2.3 et cette fenêtre a besoin de la 2.7.</p>` : `<h2>Le serveur ne répond pas</h2><p class="mu">Depuis 18:40. Mélodie réessaie toute seule.</p>`}</div></div>
  <p class="mu">${plural(keptNow().size, "morceau joue", "morceaux jouent")} depuis cet ordinateur. Chercher, aimer et changer une playlist marchent comme d’habitude.</p>
  ${n ? `<p class="mh">${plural(n, "modification")} en attente</p><ul class="pend">${S.pending.slice(-4).reverse().map(pendRow).join("")}</ul>` : ""}
  <div class="db">${n ? btn("", "go:changes", "Tout voir", { cls: "gh" }) : ""}${S.demo === "old" ? btn("ExternalLink", "admin", "Ouvrir l’administration") : btn("RefreshCw", "retry", "Réessayer")}</div>`
}
const reconnect = () => {
  const n = S.pending.length; setDemo("normal", true); if (!n) return toast("Le serveur répond de nouveau")
  S.sent = n; update(); setTimeout(() => { S.pending = []; S.sent = -1; update(); setTimeout(() => { S.sent = 0; update() }, 2200) }, 1700)
}
