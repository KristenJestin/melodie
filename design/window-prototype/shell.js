/* ---------- the window ---------- */
document.body.innerHTML = `<div class="review" id="review"></div><div class="stage"><div class="win" tabindex="-1" role="application" aria-label="Mélodie">
<header class="top" id="top"></header>
<div class="mid"><nav class="nav" id="nav" aria-label="Menu"></nav>
<section class="card"><main class="scroll" id="scroll" tabindex="-1"><div id="page"></div></main><div id="bulk"></div></section>
<div class="qscrim" data-a="queue"></div><aside class="qwrap" aria-label="File d’attente"><div class="qpanel" id="queue"></div></aside>
<div class="full" id="full"></div></div>
<footer class="pb" id="bar" aria-label="Lecteur"></footer><div id="sign"></div><div class="toasts" id="toasts" role="status"></div></div><i class="grab" id="grab"></i></div>`
const win = $(".win"), main = $("#scroll"), page = $("#page")
const W = () => win.clientWidth, narrow = () => W() < 880, folded = () => S.fold || narrow()

const winButtons = () => S.deco && !S.theme.match(/tokyo|latte/)
/* One quiet place says what the server has not received yet. */
const status = () => {
  const n = S.pending.length
  if (S.demo === "old") return ["lost", "Serveur à mettre à jour"]
  if (offline()) return ["lost", n ? `Hors ligne, ${n} en attente` : "Hors ligne"]
  if (S.sent) return S.sent > 0 ? ["wait", `Envoi de ${plural(S.sent, "modification")}`] : ["done", "Tout est envoyé"]
  if (S.demo === "first") return S.copy < 100 ? ["progress", `Copie de la bibliothèque, ${Math.round(S.copy)} %`, S.copy] : ["done", "Bibliothèque copiée"]
}
const topBar = () => {
  const st = status(), f = folded()
  return `<div class="brand" data-a="go:home" aria-hidden="true">${mark("rest", 24)}<span class="word">Mélodie</span></div>
  <div class="tools" ${S.sign ? "hidden" : ""}>${ib("PanelLeft", "fold", f ? "Déplier le menu" : "Replier le menu", { cls: "sm", key: "Ctrl B", x: narrow() ? "disabled" : "" })}${ib("ArrowLeft", "back", "Retour", { cls: "sm", key: "Alt ←", x: S.back.length ? "" : "disabled" })}${ib("ArrowRight", "forward", "Suivant", { cls: "sm", key: "Alt →", x: S.fwd.length ? "" : "disabled" })}</div><span class="drag"></span>
  ${st ? `<button class="chip" data-k="chip" data-a="status" aria-haspopup="dialog">${mark(st[0], 20, st[2] !== undefined ? `data-p="${st[2]}"` : "")}<span class="el">${st[1]}</span></button>` : ""}
  ${winButtons() ? `<div class="wb" data-k="wb">${ib("Minus", "toy", "Réduire", { cls: "sm" })}${ib("Square", "toy", "Agrandir", { cls: "sm sq" })}${ib("X", "toy", "Fermer, la musique continue", { cls: "sm" })}</div>` : ""}`
}
const navRow = (key, icon, label, end = "") => `<button class="nr" data-k="n:${key}" data-a="go:${key}" ${S.route.key === key || (key === "playlists" && folded() && S.route.p === "playlist") ? 'aria-current="page"' : ""} ${folded() ? tip(label) : ""} aria-label="${label}">${I(icon)}<span class="word">${label}</span>${end}</button>`
const nav = () => {
  const run = [...S.down].find(([, p]) => p < 100), pr = run && !empty()
  return `<button class="find" data-a="palette" aria-label="Chercher" ${folded() ? tip("Chercher", "Ctrl K") : ""}>${I("Search")}<span class="word">Chercher</span><kbd class="word">Ctrl K</kbd></button>
  <div class="nl scroll" data-k="nl">
  <div class="ng">${navRow("home", "House", "Accueil")}${navRow("mixes", "Sparkles", "Mixes")}</div>
  <p class="word">Bibliothèque</p><div class="ng">${navRow("albums", "Disc3", "Albums")}${navRow("artists", "UserRound", "Artistes")}${navRow("tracks", "Music", "Morceaux")}${navRow("liked", "Heart", "Favoris")}${navRow("playlists", "Library", "Playlists")}${navRow("downloads", "ArrowDownToLine", "Sur cet ordinateur", pr ? `<span class="end" ${tip(offline() || S.hold ? "Téléchargements suspendus" : "Téléchargement en cours")}>${mark(offline() || S.hold ? "lost" : "progress", 20, `data-p="${Math.round(run[1])}"`)}</span>` : "")}</div>
  ${folded() ? "" : `<div class="pl" data-k="pl"><p class="word">Playlists${ib("Plus", "newpl", "Nouvelle playlist", { cls: "sm" })}</p><div class="ng">${empty() ? "" : S.playlists.map((p) => `<button class="nr" data-k="n:${p.id}" data-a="go:playlist/${p.id}" data-menu="playlist/${p.id}" data-drop="${p.id}" ${S.route.key === "playlist/" + p.id ? 'aria-current="page"' : ""}><span class="el">${esc(plName(p))}</span>${S.from.key === "playlist/" + p.id && cur() ? `<span class="end">${mark(S.playing ? "play" : "rest", 18)}</span>` : ""}</button>`).join("")}</div></div>`}</div>
  <button class="nr who" data-a="account" aria-haspopup="menu" aria-label="Alex Martin, compte et réglages" ${folded() ? tip("Alex Martin") : ""}><span class="av">A</span><span class="word el">Alex Martin</span>${I("ChevronsUpDown", "xs word")}</button>`
}

/* ---------- everything is drawn again, and only what changed moves ---------- */
let shown = null
const update = () => {
  win.className = `win ${folded() ? "folded" : ""} ${W() < 1000 ? "over" : ""} ${W() < 1180 ? "mid1" : ""} ${W() < 880 ? "small" : ""} ${S.queueOpen && !S.full ? "queue" : ""} ${S.full ? "isfull" : ""} ${calm() ? "calm" : ""} ${carried ? "carrying" : ""}`
  morph($("#top"), topBar()); morph($("#nav"), nav())
  const p = drawPage()
  if (shown === S.route.key) morph(page, p); else { page.innerHTML = p; shown = S.route.key; move(page, [{ opacity: 0.35, transform: "translateY(4px)" }, { opacity: 1, transform: "none" }], DUR.settle) }
  morph($("#bar"), bar()); morph($("#queue"), queuePanel()); $(".qwrap").inert = !(S.queueOpen && !S.full); drawFull(); drawSign()
  for (const x of ["#nav", "section.card", "#bar"]) $(x, win).inert = !!S.sign || (S.full && x !== "#bar")
  mount(); bulk(); stick(); layer?.draw?.(); review(); wave.dirty = true
}
const bulk = () => {
  const t = [...LISTS.values()].find((l) => l instanceof Table && !l.o.queue && l.sel.size > 1), el = $("#bulk")
  const html = t && !S.full ? `<div class="bulk" role="toolbar" aria-label="Sélection"><span class="tn mu">${songs(t.sel.size)}, ${long(secs(t.ids()))}</span>${btn("Play", "bulk:play", "Lire", { cls: "gh", fill: true })}${btn("ListEnd", "bulk:last", "File", { cls: "gh" })}${btn("ListPlus", "bulk:list", "Playlist", { cls: "gh", x: 'aria-haspopup="menu"' })}${btn("Heart", "bulk:like", "Favoris", { cls: "gh" })}${t.own() ? btn("ListX", "bulk:remove", "Retirer", { cls: "gh" }) : ""}${ib("X", "bulk:none", "Annuler la sélection", { cls: "sm", key: "Échap" })}</div>` : ""
  const was = el.firstElementChild
  if (html && !was) { el.innerHTML = html; move(el.firstElementChild, [{ opacity: 0, transform: "translateY(8px)" }, { opacity: 1, transform: "none" }], DUR.panel) } else if (html) morph(el, html); else if (was) { const a = move(was, [{ opacity: 1 }, { opacity: 0, transform: "translateY(4px)" }], DUR.answer); a.onfinish = () => { if (!picked()) el.replaceChildren(); else bulk() } }
}
const picked = () => [...LISTS.values()].find((l) => l instanceof Table && !l.o.queue && l.sel.size > 1)
const bulkAct = (a, e) => { const t = picked(); if (!t) return; const ids = t.ids(); if (a === "play") play(ids, 0, t.key1()); if (a === "last") queueAdd(ids); if (a === "like") likeTracks(ids, true); if (a === "remove") t.remove(); if (a === "none") t.none(); if (a === "list") openMenu(listsMenu(ids), { anchor: e.target.closest("button"), up: true }) }

/* ---------- where we are ---------- */
const parse = (key) => { const [p, id] = split(key); return { p, id, key } }
const seen = (key, near1) => { const c = $$(`[data-src="${CSS.escape(key)}"]`, page).map((el) => [el, el.getBoundingClientRect()]).filter(([, r]) => r.bottom > 0 && r.top < innerHeight && r.width); return near1 ? c.sort((a, b) => Math.hypot(a[1].left - near1.x, a[1].top - near1.y) - Math.hypot(b[1].left - near1.x, b[1].top - near1.y))[0]?.[0] : c[0]?.[0] }
const pointer = { x: 0, y: 0 }; let byKey = false
const arrive = (route, top) => {
  const entity = (r) => (r.id ? r.key : null), key = entity(route) ?? entity(S.route), a = key && seen(key, pointer), from = a && box(a), src = a?.src
  S.route = route; S.full = false; if (route.p === "search" && route.q !== undefined) S.q = route.q
  if (route.id && route.p !== "mix") S.opened = [route.key, ...S.opened.filter((x) => x !== route.key)].slice(0, 8)
  update(); main.scrollTop = top; paintLists(); stick()
  if (from && src) fly(from, seen(key), src)
  /* by the keyboard, Tab then goes on in the page that came */
  if (byKey || document.activeElement === document.body || !document.activeElement?.isConnected) main.focus({ preventScroll: true })
}
const go = (key, more = {}) => { if (key === S.route.key && !S.full) { main.scrollTo({ top: 0, behavior: calm() ? "auto" : "smooth" }); return } if (key === S.route.key) return closeFull(); S.back.push({ route: S.route, top: main.scrollTop }); S.fwd = []; arrive({ ...parse(key), ...more }, 0) }
const goBack = () => { if (S.full) return closeFull(); const b = S.back.pop(); if (!b) return; S.fwd.push({ route: S.route, top: main.scrollTop }); arrive(b.route, b.top) }
const goForward = () => { const f = S.fwd.pop(); if (!f) return; S.back.push({ route: S.route, top: main.scrollTop }); arrive(f.route, f.top) }
/* Once the title of a page has gone, a bar keeps its name and its actions. */
const stick = () => { const big = $(".hero,.head", page), bar1 = $(".stuck", page); if (!bar1) return; const on = main.scrollTop > 8 && !!big && big.getBoundingClientRect().bottom < main.getBoundingClientRect().top + 56; bar1.toggleAttribute("data-on", on); bar1.inert = !on }

/* ---------- menus ---------- */
let layer = null
const place = (el, o) => {
  const w = win.getBoundingClientRect(), r = el.getBoundingClientRect(); let x, y
  if (o.anchor) { const a = o.anchor.getBoundingClientRect(); x = o.end ? a.right - r.width : a.left; y = o.up || a.bottom + 6 + r.height > w.bottom - 8 ? a.top - r.height - 6 : a.bottom + 6 } else { x = o.x; y = o.y; if (x + r.width > w.right - 8) x -= r.width; if (y + r.height > w.bottom - 8) y = Math.max(w.top + 8, w.bottom - 8 - r.height) }
  el.style.left = clip(x - w.left, 8, Math.max(8, w.width - r.width - 8)) + "px"; el.style.top = clip(y - w.top, 8, Math.max(8, w.height - r.height - 8)) + "px"
}
const enter = (el, up) => move(el, [{ opacity: 0, transform: `translateY(${up ? 4 : -4}px)` }, { opacity: 1, transform: "none" }], DUR.hover)
const leave = (el) => { el.style.pointerEvents = "none"; move(el, [{ opacity: 1 }, { opacity: 0 }], DUR.answer).onfinish = () => el.remove() }
const close = (quiet) => { if (!layer) return; const l = layer; layer = null; leave(l.el); l.sub && leave(l.sub.el); l.veil.remove(); l.closed?.(); if (!quiet && l.back?.isConnected) l.back.focus({ preventScroll: true }) }
/* The layer above everything: one at a time, it keeps the keys, and gives the focus back. */
const open = (el, { scrim, back, ...more }) => {
  hideTip(); const from = back ?? (layer?.back?.isConnected ? layer.back : document.activeElement); close(true)
  const veil = document.createElement("div"); veil.className = "veil" + (scrim ? " scrim" : ""); win.append(veil, el); layer = { el, veil, back: from, ...more }
  if (scrim) move(veil, [{ opacity: 0 }, { opacity: 1 }], DUR.fade)
  veil.addEventListener("pointerdown", (e) => { e.preventDefault(); if (!more.firm) close() })
  veil.addEventListener("contextmenu", (e) => { e.preventDefault(); if (!scrim && layer === null) return; if (!more.firm) { close(true); if (!scrim) document.elementFromPoint(e.clientX, e.clientY)?.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: e.clientX, clientY: e.clientY })) } })
  return layer
}
/* A line between two groups, never first, last nor twice. */
const tidy = (items) => { const out = []; for (const x of items) if (x) out.push(x); else if (x === null && out.length && out.at(-1) !== null) out.push(null); if (out.at(-1) === null) out.pop(); return out }
const lines = (items) => items.map((m, i) => m === null ? `<hr>` : m.head ? `<p class="mh">${m.head}</p>` : `<button class="mi ${m.danger ? "danger" : ""}" role="${m.check === undefined ? "menuitem" : "menuitemradio"}" ${m.check === undefined ? "" : `aria-checked="${m.check}"`} tabindex="-1" data-m-i="${i}" ${m.off ? 'aria-disabled="true"' : ""} ${m.sub ? 'aria-haspopup="menu"' : ""}>${m.icon ? I(m.icon, m.fill ? "fill" : "") : m.check !== undefined ? I(m.check ? "Check" : "") : ""}<span class="el">${esc(m.label)}</span>${m.note ? `<span class="mu sm">${m.note}</span>` : ""}${m.key ? `<kbd>${m.key}</kbd>` : ""}${m.sub ? I("ChevronRight", "xs") : ""}</button>`).join("")
const openMenu = (items, o) => {
  items = tidy(items)
  const el = document.createElement("div"); el.className = "menu scroll"; el.setAttribute("role", "menu"); el.innerHTML = lines(items)
  open(el, { back: o.back }); place(el, o); enter(el, o.up); el.tabIndex = -1
  const buttons = (r) => $$(".mi", r), run = (list, i) => { const m = list[i]; if (!m || m.off || layer?.el !== el) return; if (m.sub) return openSub(i, true); close(); m.run() }
  let wait = 0
  const openSub = (i, focus) => {
    if (layer?.el !== el) return
    if (layer.sub?.i === i) return focus && buttons(layer.sub.el)[0]?.focus()
    if (layer.sub) { layer.sub.el.remove(); layer.sub.from.removeAttribute("data-open") } const from = $(`[data-m-i="${i}"]`, el), s = document.createElement("div"), list = tidy(items[i].sub())
    s.className = "menu scroll"; s.setAttribute("role", "menu"); s.innerHTML = lines(list); win.append(s); const r = from.getBoundingClientRect(), w = win.getBoundingClientRect(), left = r.right + s.offsetWidth > w.right - 8
    place(s, { x: left ? r.left - s.offsetWidth - 2 : r.right + 2, y: r.top - 5 }); enter(s); from.setAttribute("data-open", ""); layer.sub = { i, el: s, from, list }
    listen(s, list, true); if (focus) buttons(s)[0]?.focus()
  }
  const shut = () => { if (layer?.sub) { layer.sub.from.removeAttribute("data-open"); layer.sub.from.focus(); leave(layer.sub.el); layer.sub = null } }
  const listen = (r, list, sub) => {
    r.addEventListener("pointermove", (e) => { const b = e.target.closest(".mi"); if (!b || document.activeElement === b) return; b.focus({ preventScroll: true }); if (sub) return; clearTimeout(wait); const i = +b.dataset.mI; wait = setTimeout(() => { if (layer?.el !== el) return; list[i].sub ? openSub(i) : layer.sub && shut() }, list[i].sub ? 90 : 220) })
    if (sub) r.addEventListener("pointerenter", () => clearTimeout(wait))
    r.addEventListener("click", (e) => { const b = e.target.closest(".mi"); if (b) run(list, +b.dataset.mI) }); r.addEventListener("contextmenu", (e) => e.preventDefault())
    r.addEventListener("keydown", (e) => {
      const bs = buttons(r), i = bs.indexOf(document.activeElement), to = { ArrowDown: (i + 1) % bs.length, ArrowUp: (i - 1 + bs.length) % bs.length, Home: 0, End: bs.length - 1 }[e.key]
      if (e.ctrlKey && e.key.toLowerCase() === "k") return
      e.stopPropagation(); e.preventDefault()
      if (to !== undefined) bs[to].focus(); else if (e.key === "Escape" || e.key === "Tab") sub && e.key === "Escape" ? shut() : close(); else if (e.key === "Enter" || e.key === " ") i >= 0 && run(list, +bs[i].dataset.mI); else if (e.key === "ArrowRight" && !sub && i >= 0 && list[+bs[i].dataset.mI].sub) openSub(+bs[i].dataset.mI, true); else if (e.key === "ArrowLeft" && sub) shut()
      else if (e.key.length === 1) bs.slice(i + 1).concat(bs).find((b) => norm(b.textContent).startsWith(norm(e.key)))?.focus()
    })
  }
  listen(el, items); o.keys || o.anchor ? buttons(el)[0]?.focus() : el.focus()
}
const listsMenu = (ids) => [{ icon: "Plus", label: "Nouvelle playlist…", run: () => askName("Nouvelle playlist", "", "Créer", (n) => { createPlaylist(n, ids); update(); toast(`« ${n} » créée, ${songs(ids.length)}`) }) }, null, ...S.playlists.map((p) => ({ label: plName(p), run: () => addTo(p.id, ids) }))]
/* What cannot apply is left out, not greyed; what only waits for the network says so. */
const trackMenu = (ids, { table: t, key, playing } = {}) => {
  const one = ids.length === 1 && track(ids[0]), n = ids.length, wait = offline() && !ids.some(isDown), k = one && "album/" + one.al.id
  return [n > 1 ? { head: `${songs(n)}, ${long(secs(ids))}` } : undefined,
    playing ? undefined : { icon: "Play", label: "Lire", key: "Entrée", off: wait, note: wait ? "attend le réseau" : "", run: () => (t?.o.queue ? toEntry(S.queue.indexOf(t.items[t.picked()[0]])) : n > 1 ? play(ids, 0, key) : t.play(t.picked()[0])) },
    { icon: "ListStart", label: "Lire ensuite", run: () => queueAdd(ids, true) }, t?.o.queue ? undefined : { icon: "ListEnd", label: "Ajouter à la file", run: () => queueAdd(ids) },
    one ? { icon: "Sparkles", label: "Mix à partir de ce morceau", run: () => play(idsOf("mix/~" + one.id), 0, "mix/~" + one.id) } : undefined, null,
    { icon: "ListPlus", label: "Ajouter à une playlist", sub: () => listsMenu(ids) },
    { icon: "Heart", label: ids.every((x) => S.liked.has(x)) ? "Retirer des favoris" : "Ajouter aux favoris", key: "L", run: () => likeTracks(ids) },
    one && !S.down.has(k) ? { icon: "ArrowDownToLine", label: "Garder l’album sur cet ordinateur", run: () => download(k) } : undefined, null,
    one && S.route.key !== k ? { icon: "Disc3", label: "Aller à l’album", run: () => go(k) } : undefined, one && S.route.key !== "artist/" + one.ar.id ? { icon: "UserRound", label: "Aller à l’artiste", run: () => go("artist/" + one.ar.id) } : undefined, null,
    t && !t.o.queue && t.own() ? { icon: "ListX", label: "Retirer de cette playlist", key: "Suppr", danger: true, run: () => t.remove() } : undefined, t?.o.queue ? { icon: "ListX", label: "Retirer de la file", key: "Suppr", danger: true, run: () => t.remove() } : undefined]
}
const keyMenu = (k) => {
  const [a, b] = split(k), ids = idsOf(k), like = a === "album" || a === "artist", wait = !available(k), on = S.down.has(k)
  return [{ icon: "Play", label: "Lire", off: !ids.length || wait, note: wait ? "attend le réseau" : "", run: () => play(ids, 0, k) }, { icon: "Shuffle", label: "Lire dans le désordre", off: !ids.length || wait, run: () => play(ids, 0, k, { shuffle: true }) },
    { icon: "ListStart", label: "Lire ensuite", off: !ids.length, run: () => queueAdd(ids, true) }, { icon: "ListEnd", label: "Ajouter à la file", off: !ids.length, run: () => queueAdd(ids) }, null,
    { icon: "ListPlus", label: a === "playlist" ? "Ajouter à une autre playlist" : a === "mix" ? "Garder en playlist" : "Ajouter à une playlist", sub: () => listsMenu(ids) }, like ? { icon: "Heart", label: isLiked(k) ? "Retirer des favoris" : "Ajouter aux favoris", run: () => likeKey(k) } : undefined,
    { icon: on ? "CircleX" : "ArrowDownToLine", label: on ? "Ne plus garder ici" : "Garder sur cet ordinateur", run: () => (on ? undownload(k) : download(k)) }, null,
    a === "album" && S.route.key !== "artist/" + album(b).artistId ? { icon: "UserRound", label: "Aller à l’artiste", run: () => go("artist/" + album(b).artistId) } : undefined,
    a === "playlist" ? { icon: "Copy", label: "Chercher les doublons", run: () => twins(b) } : undefined, a === "playlist" ? { icon: "Pencil", label: "Renommer…", run: () => askName("Renommer la playlist", playlist(b).name, "Renommer", (n) => { playlist(b).name = n; wrote("Pencil", `Playlist renommée : ${n}`); update() }) } : undefined,
    a === "playlist" ? { icon: "Trash2", label: "Supprimer…", danger: true, run: () => confirm1(`Supprimer « ${esc(playlist(b).name)} » ?`, `${songs(ids.length)} dans la liste. Les morceaux restent dans ta bibliothèque, et la playlist se reprend pendant 30 jours.`, "Supprimer", () => deletePlaylist(b)) } : undefined]
}
const accountMenu = () => [{ icon: "Settings", label: "Réglages", key: "Ctrl ,", run: () => go("settings") }, { icon: "MonitorSpeaker", label: "Appareils", run: () => openDevices() }, { icon: "SunMoon", label: "Thème", sub: () => THEMED.map(([v, l]) => ({ check: S.want === v, label: l, run: () => setTheme(v) })) }, { icon: "Keyboard", label: "Raccourcis clavier", key: "Ctrl /", run: shortcuts }, null, { icon: "ExternalLink", label: "Administration du serveur", run: admin }, null, { icon: "LogOut", label: "Se déconnecter…", run: signOut }]
const admin = () => toast("La page d’administration s’ouvrirait dans le navigateur")
const signOut = () => confirm1("Se déconnecter de cet ordinateur ?", "La musique gardée ici sera effacée de cet ordinateur. Tes playlists, favoris et écoutes restent sur le serveur.", "Se déconnecter", () => { S.playing = false; signIn("address") })
/* A choice in a list: the button says the present one. */
const picks = new Map()
const pick = (id, label, value, options, on) => { picks.set(id, { value, options, on }); return `<button class="btn pick" data-a="pick:${id}" aria-haspopup="menu" aria-label="${label} : ${options.find((o) => o[0] === value)?.[1]}"><span class="el">${options.find((o) => o[0] === value)?.[1]}</span>${I("ChevronDown", "xs")}</button>` }

/* ---------- dialogs and small panels ---------- */
const dialog = ({ title, text, body = "", buttons, cls = "", focus, firm }) => {
  const el = document.createElement("div"); el.className = "dialog " + cls; el.setAttribute("role", "dialog"); el.setAttribute("aria-modal", "true"); el.setAttribute("aria-label", title.replace(/&\w+;/g, ""))
  el.innerHTML = `<h2>${title}</h2>${text ? `<p class="mu">${text}</p>` : ""}${body}${buttons ? `<div class="db">${buttons.map((b, i) => `<button class="btn ${b.cls ?? ""}" data-b="${i}">${b.label}</button>`).join("")}</div>` : ""}`
  open(el, { scrim: true, firm }); move(el, [{ opacity: 0, transform: "translateY(8px)" }, { opacity: 1, transform: "none" }], DUR.panel)
  el.addEventListener("click", (e) => { const b = e.target.closest("[data-b]"); if (b && layer?.el === el) { const f = buttons[+b.dataset.b].run; if (f?.() !== false) if (layer?.el === el) close() } })
  el.addEventListener("keydown", (e) => { trap(e, el); if (e.key === "Enter" && e.target.nodeName === "INPUT") { e.preventDefault(); $(".btn.main,.btn.danger", el)?.click() } })
  ;(focus ? $(focus, el) : $(".db .main,.db .danger", el) ?? $("button", el))?.focus(); return el
}
const trap = (e, el) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); return close() } if (e.key === "Tab") { const f = $$("button:not(:disabled),input,[tabindex='0']", el); if (!f.length) return; const i = f.indexOf(document.activeElement), n = (i + (e.shiftKey ? -1 : 1) + f.length) % f.length; e.preventDefault(); f[n].focus() } if (!(e.ctrlKey && e.key.toLowerCase() === "k")) e.stopPropagation() }
const confirm1 = (title, text, yes, run) => dialog({ title, text, buttons: [{ label: "Annuler", cls: "gh" }, { label: yes, cls: "danger", run }] })
const askName = (title, value, yes, run) => { const el = dialog({ title, body: `<label class="fl"><span>Nom</span><input class="in" value="${esc(value)}" placeholder="Soirée d’hiver" maxlength="120"></label>`, buttons: [{ label: "Annuler", cls: "gh" }, { label: yes, cls: "main", run: () => { const n = $("input", el).value.trim(); if (!n) { $("input", el).focus(); return false } close(); run(n) } }], focus: "input" }); $("input", el).select() }
const askTwice = (p, ids, fresh) => { const n = ids.length - fresh.length; dialog({ title: `Déjà dans « ${esc(p.name)} »`, text: fresh.length ? `${songs(n)} sur ${num(ids.length)} ${n > 1 ? "y sont" : "y est"} déjà.` : n > 1 ? "Ces morceaux y sont tous déjà." : `« ${esc(track(ids[0]).title)} » y est déjà.`, buttons: [{ label: "Annuler", cls: "gh" }, { label: fresh.length ? "Tout ajouter quand même" : "Ajouter quand même", run: () => { close(); addTo(p.id, ids, "all") } }, ...(fresh.length ? [{ label: `Ajouter les ${num(fresh.length)} nouveaux`, cls: "main", run: () => { close(); addTo(p.id, ids, "new") } }] : [])] }) }
const twins = (id) => { const p = playlist(id), had = new Set(), rows = p.ids.flatMap((x, i) => (had.has(x) ? [i] : (had.add(x), []))); if (!rows.length) return dialog({ title: "Aucun doublon", text: `Chaque morceau de « ${esc(p.name)} » n’y est qu’une fois.`, buttons: [{ label: "Fermer", cls: "main" }] }); dialog({ title: `${plural(rows.length, "doublon")} dans « ${esc(p.name)} »`, text: "La première apparition de chaque morceau reste à sa place.", body: `<ul class="twins">${rows.slice(0, 6).map((i) => `<li class="el">${esc(ttl(track(p.ids[i])))} <span class="mu">${esc(arName(track(p.ids[i]).ar))}</span></li>`).join("")}${rows.length > 6 ? `<li class="mu">et ${rows.length - 6} autres</li>` : ""}</ul>`, buttons: [{ label: "Annuler", cls: "gh" }, { label: "Retirer les doublons", cls: "danger", run: () => removeRows(id, rows) }] }) }
const KEYS = [["Partout", [["Chercher", "Ctrl K"], ["Page de recherche", "Ctrl F"], ["Lecture ou pause", "Espace"], ["Morceau suivant, précédent", "Ctrl → ←"], ["Volume", "Ctrl ↑ ↓"], ["Couper le son", "M"], ["Lecteur en grand", "P"], ["File d’attente", "Q"], ["Retour, suivant", "Alt ← →"], ["Menu, page, file, lecteur", "F6"], ["Replier le menu", "Ctrl B"], ["Réglages", "Ctrl ,"]]], ["Dans une liste", [["Se déplacer", "↑ ↓"], ["Étendre la sélection", "Maj ↑ ↓"], ["Tout choisir", "Ctrl A"], ["Lire à partir d’ici", "Entrée"], ["Favori", "L"], ["Menu", "Maj F10"], ["Déplacer dans la file ou la playlist", "Alt ↑ ↓"], ["Retirer", "Suppr"], ["Annuler le dernier changement de la file", "Ctrl Z"], ["Fermer, désélectionner, revenir", "Échap"]]]]
const shortcuts = () => dialog({ title: "Raccourcis clavier", cls: "wide", body: `<div class="keys">${KEYS.map(([t, ks]) => `<section><h3>${t}</h3><dl>${ks.map(([l, k]) => `<div><dt>${l}</dt><dd><kbd>${k}</kbd></dd></div>`).join("")}</dl></section>`).join("")}</div>`, buttons: [{ label: "Fermer" }] })
/* A panel beside its button, drawn again with the rest. */
const panel = (anchor, html, cls = "") => {
  const el = document.createElement("div"); el.className = "pop " + cls; el.setAttribute("role", "dialog"); el.innerHTML = html(); open(el, { back: anchor }); place(el, { anchor, end: true }); enter(el, anchor.getBoundingClientRect().top > win.clientHeight / 2)
  layer.draw = () => { morph(el, html()); if (anchor.isConnected) place(el, { anchor, end: true }) }; el.addEventListener("keydown", (e) => trap(e, el)); $("button,[tabindex]", el)?.focus({ focusVisible: false })
}

/* ---------- toasts ---------- */
const toast = (text, action) => {
  const box1 = $("#toasts"), el = document.createElement("div"); el.className = "toast"; el.innerHTML = `<span>${esc(text)}</span>${action ? `<button class="btn sm">${action[0]}</button>` : ""}`
  const gone = () => { if (!el.isConnected || el._out) return; el._out = true; move(el, [{ opacity: 1 }, { opacity: 0, transform: "translateY(6px)" }], DUR.answer).onfinish = () => el.remove() }
  let timer = setTimeout(gone, action ? 6000 : 3500); el.addEventListener("pointerenter", () => clearTimeout(timer)); el.addEventListener("pointerleave", () => { timer = setTimeout(gone, 2000) })
  $("button", el)?.addEventListener("click", () => { action[1](); gone() }); box1.append(el); move(el, [{ opacity: 0, transform: "translateY(10px)" }, { opacity: 1, transform: "none" }], DUR.panel); while (box1.children.length > 3) box1.firstChild.remove()
}

/* ---------- tooltips ---------- */
let tipEl = null, tipFor = null, tipTimer = 0, tipLast = 0
const hideTip = () => { clearTimeout(tipTimer); tipFor = null; if (tipEl) { tipLast = Date.now(); leave(tipEl); tipEl = null } }
const showTip = (t) => {
  if (!t.isConnected) return; const el = document.createElement("div"); el.className = "tip"; el.setAttribute("role", "tooltip"); el.innerHTML = `${esc(t.dataset.tip)}${t.dataset.key ? `<kbd>${t.dataset.key}</kbd>` : ""}`; win.append(el)
  const r = t.getBoundingClientRect(), w = win.getBoundingClientRect(), s = el.getBoundingClientRect(), side = t.closest(".nav") && folded(), under = r.top - w.top < 60 || t.closest(".tb,.top,.stuck,.head,.hero") && r.top - w.top < 110
  el.style.left = (side ? r.right - w.left + 8 : clip(r.left - w.left + r.width / 2 - s.width / 2, 6, w.width - s.width - 6)) + "px"; el.style.top = (side ? r.top - w.top + r.height / 2 - s.height / 2 : under ? r.bottom - w.top + 6 : r.top - w.top - s.height - 6) + "px"
  move(el, [{ opacity: 0, transform: `translateY(${under ? -2 : 2}px)` }, { opacity: 1, transform: "none" }], DUR.answer); tipEl = el
}
const wantTip = (t, soon) => { if (t === tipFor) return; hideTip(); if (!t || carried) return; tipFor = t; tipTimer = setTimeout(() => showTip(t), soon || Date.now() - tipLast < 300 ? 60 : 400) }

/* ---------- the search palette ---------- */
let lastText = ""
const palette = () => {
  if (layer?.palette) return close()
  const el = document.createElement("div"); el.className = "palette"; el.setAttribute("role", "dialog"); el.setAttribute("aria-label", "Chercher")
  el.innerHTML = `<div class="pf">${I("Search")}<input class="bare" role="combobox" aria-expanded="true" aria-controls="pr" placeholder="Morceau, album, artiste, page ou action" value="${esc(lastText)}" aria-label="Chercher"></div><div class="pr scroll" id="pr" role="listbox"></div><div class="pk"></div>`
  open(el, { scrim: true, palette: true, draw: null }); move(el, [{ opacity: 0, transform: "translateY(-8px)" }, { opacity: 1, transform: "none" }], DUR.hover)
  const input = $("input", el), list = $(".pr", el); let items = [], at = 0
  const go1 = (k) => ({ html: `${artOf(k, "s28")}<span class="el">${esc(nameOf(k))}</span><span class="mu sm el side">${{ album: () => esc(arName(album(split(k)[1]).ar)), playlist: () => songs(idsOf(k).length), artist: () => "Artiste", mix: () => "Mix" }[split(k)[0]]()}</span>`, main: ["Ouvrir", () => go(k)], shift: ["Ajouter à la file", () => queueAdd(idsOf(k))], ctrl: ["Lire", () => play(idsOf(k), 0, k)] })
  const song = (id) => { const t = track(id); return { html: `${pic(t.al, "s28")}<span class="el ${cur()?.id === id ? "now" : ""}">${esc(ttl(t))}</span>${cur()?.id === id ? mark(S.playing ? "play" : "rest", 18) : ""}<span class="mu sm el side">${esc(arName(t.ar))}</span>`, off: !can(id), main: ["Lire", () => play([id], 0, "search")], shift: ["Ajouter à la file", () => queueAdd([id])], ctrl: ["Ouvrir l’album", () => go("album/" + t.al.id)] } }
  const act = ([icon, label, run, key]) => ({ html: `${I(icon)}<span class="el">${label}</span>${key ? `<kbd class="side">${key}</kbd>` : ""}`, main: ["Lancer", run] })
  const acts = [["Pause", "Lecture ou pause", toggle, "Espace"], ["SkipForward", "Morceau suivant", () => step(1), "Ctrl →"], ["MonitorSpeaker", "Écouter ici", () => transfer("here")], ["ListMusic", "Afficher la file d’attente", () => { S.queueOpen = true; update() }, "Q"], ["SunMoon", "Passer du sombre au clair", () => setTheme(THEMES[S.theme].dark ? "light" : "dark")], ["Keyboard", "Raccourcis clavier", shortcuts, "Ctrl /"]]
  const pages = [["House", "Accueil", "home"], ["Disc3", "Albums", "albums"], ["UserRound", "Artistes", "artists"], ["Music", "Morceaux", "tracks"], ["Heart", "Favoris", "liked"], ["Library", "Playlists", "playlists"], ["Sparkles", "Mixes", "mixes"], ["ArrowDownToLine", "Sur cet ordinateur", "downloads"], ["CloudUpload", "Modifications en attente", "changes"], ["Settings", "Réglages", "settings"]].map(([i, l, k]) => [i, l, () => go(k)])
  const fill = () => {
    const q = input.value.trim(), r = q ? find(q) : null, ok = (xs) => (q ? xs.filter((x) => norm(x[1]).includes(norm(q))) : xs), g = []
    if (r) { g.push(["Morceaux", r.tracks.slice(0, 5).map(song)], ["Albums", r.albums.slice(0, 4).map((a) => go1("album/" + a.id))], ["Artistes", r.artists.slice(0, 3).map((a) => go1("artist/" + a.id))], ["Playlists", r.playlists.slice(0, 3).map((p) => go1("playlist/" + p.id))]); if (!nothing(r)) g.push(["", [act(["Search", `Tous les résultats pour « ${esc(q)} »`, () => go("search", { q })])]]) } else if (!empty()) g.push(["Ouverts récemment", S.opened.filter((k) => !k.startsWith("playlist") || playlist(split(k)[1])).slice(0, 5).map(go1)])
    g.push(["Actions", ok(acts).slice(0, q ? 6 : 4).map(act)], ["Pages", ok(pages).slice(0, q ? 6 : 10).map(act)]); items = []; at = 0
    list.innerHTML = g.filter((x) => x[1].length).map(([t, xs]) => `${t ? `<p class="mh">${t}</p>` : ""}${xs.map((x) => { items.push(x); return `<div class="pi ${x.off ? "off" : ""}" role="option" id="pi${items.length - 1}" data-i="${items.length - 1}">${x.html}</div>` }).join("")}`).join("") || `<div class="blank small">${mark("rest", 40)}<p>Rien pour « ${esc(q)} »</p></div>`
    list.scrollTop = 0; choose(0)
  }
  const choose = (i, stay) => { $(".pi.at", list)?.classList.remove("at"); at = i; const o = $(`#pi${i}`, list); o?.classList.add("at"); if (!stay) o?.scrollIntoView({ block: "nearest" }); if (!i && !stay) list.scrollTop = 0; input.setAttribute("aria-activedescendant", "pi" + i); const x = items[i]; $(".pk", el).innerHTML = x ? [["Entrée", x.main], ["Maj Entrée", x.shift], ["Ctrl Entrée", x.ctrl]].filter((y) => y[1]).map(([k, y]) => `<span><kbd>${k}</kbd>${y[0]}</span>`).join("") : "" }
  const run = (i, how = "main") => { const x = items[i], f = x?.[how]; if (!f) return; close(); f[1]() }
  input.addEventListener("input", () => { if (input.value.trim()) lastText = input.value; fill() }); list.addEventListener("pointermove", (e) => { const o = e.target.closest(".pi"); if (o && +o.dataset.i !== at) choose(+o.dataset.i, true) }); list.addEventListener("click", (e) => { const o = e.target.closest(".pi"); if (o) run(+o.dataset.i, e.shiftKey ? "shift" : e.ctrlKey ? "ctrl" : "main") }); el.addEventListener("contextmenu", (e) => e.preventDefault())
  el.addEventListener("keydown", (e) => {
    if (e.ctrlKey && e.key.toLowerCase() === "k") return; e.stopPropagation()
    if (e.key === "Escape") { e.preventDefault(); if (input.value) { input.value = ""; fill() } else close() } else if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); if (items.length) choose((at + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length) } else if (e.key === "Enter") { e.preventDefault(); run(at, e.shiftKey ? "shift" : e.ctrlKey ? "ctrl" : "main") } else if (e.key === "Tab") e.preventDefault()
  })
  fill(); input.focus(); input.select()
}
