/* ---------- themes ---------- */
const THEMED = [["light", "Clair", "Sun"], ["dark", "Sombre", "Moon"], ["system", "Système", "SunMoon"], ["omarchy", "Omarchy", "Palette"]], night = matchMedia("(prefers-color-scheme: dark)")
let desktop = "tokyo"
const setTheme = (v) => {
  if (v === "tokyo" || v === "latte") { desktop = v; v = "omarchy" }
  S.want = v; S.theme = v === "omarchy" ? desktop : v === "system" ? (night.matches ? "dark" : "light") : v
  for (const [k, c] of Object.entries(THEMES[S.theme].c)) win.style.setProperty("--" + k, c); win.style.colorScheme = THEMES[S.theme].dark ? "dark" : "light"; update(); const end = performance.now() + DUR.panel + 60, follow = () => { readInks(); wave.dirty = true; if (performance.now() < end) requestAnimationFrame(follow) }; follow()
}
night.addEventListener("change", () => S.want === "system" && setTheme("system")); media.addEventListener("change", () => update())

/* ---------- the cases ---------- */
const CASES = [["normal", "Tout va bien"], ["elsewhere", "La musique joue ailleurs"], ["long", "Titres très longs"], ["sel300", "Clic droit sur 300 morceaux choisis"], ["queue5000", "File de 5 000 morceaux"], ["empty", "Rien du tout"], ["loading", "Le serveur est lent"], ["offline", "Plus de réseau"], ["first", "Première copie"], ["signin", "Première connexion"], ["silent", "Connexion : rien ne répond"], ["refused", "Connexion refusée"], ["old", "Serveur trop ancien"]]
let chosen = "normal"
const setDemo = (d, stay) => {
  chosen = d; close(true); S.sign = null; S.buffering = false; S.sent = 0; S.moving = null; keptSet = null; lastFind = { q: null }
  S.demo = ["long", "empty", "loading", "offline", "first", "old"].includes(d) ? d : "normal"
  if (d === "elsewhere") S.active = "laptop"; else if (d !== "normal" || !stay) S.active = "here"
  if (d === "first") S.copy = 12; if (d === "loading") S.buffering = true
  if ((d === "offline" || d === "old") && !S.pending.length) { S.pending = [["Heart", "Favori : Copper Rain", "18:42"], ["ListPlus", "3 morceaux dans « Longue route »", "18:47"], ["Heart", "Favori retiré : Cold Start", "18:51"]].map(([icon, text, at]) => ({ id: ++uid, icon, text, at })) }
  if (d === "queue5000") { S.prevQ = { queue: S.queue, index: S.index, from: S.from, position: S.position, order: null, shuffle: false }; S.queue = Array.from({ length: 5000 }, (_, i) => entry((i * 7) % TOTAL)); S.index = 3; S.from = { key: "tracks" }; S.position = 0; S.queueOpen = true; S.undo = []; S.order = null; S.shuffle = false }
  update()
  if (d === "sel300") {
    if (S.route.p !== "tracks") go("tracks"); S.filter = null; S.onlyDown = false; update()
    const t = [...LISTS.values()].find((l) => l.o.key === "tracks"); t.anchor = 120; t.range(419); t.show(412); setTimeout(() => { const r = t.rows.get(403)?.getBoundingClientRect(); if (r) t.menu(r.left + Math.min(r.width / 3, 320), r.top + 12) }, 260)
  }
  if (d === "signin") signIn("address"); if (d === "silent") signIn("silent", "silent"); if (d === "refused") signIn("address", "refused")
}

/* ---------- what each button does ---------- */
/* What a page shows is what it plays, in the order shown. */
const shownIds = (k) => { const t = [...LISTS.values()].find((l) => l instanceof Table && !l.o.queue && l.o.key === k && l.o.head !== false); return t ? t.items : idsOf(k) }
const playKey = (k) => (from(k) ? toggle() : play(shownIds(k), 0, k))
const ask = (q) => { S.q = q; const el = $("#q"); el.value = q; update(); $("#q").focus() }
const ACT = {
  go: (e, v) => { if (S.route.p === "search" && S.q.trim() && !S.recent.includes(S.q.trim())) S.recent = [S.q.trim(), ...S.recent].slice(0, 6); go(v) },
  fold: () => { S.fold = !S.fold; update() }, back: goBack, forward: goForward, toy: () => toast("Ce bouton est celui de la fenêtre : il n’agit pas dans la maquette"),
  palette, status: (e) => panel(e.target.closest("button"), statusPanel, "stp"), account: (e) => openMenu(accountMenu(), { anchor: e.target.closest("button"), up: true }), devices: openDevices,
  toggle, prev: () => step(-1), next: () => step(1), shuffle, repeat, mute: () => { S.muted = !S.muted; update() }, full: () => openFull(), lyrics: () => openFull("lyrics"),
  queue: () => { if (S.full) return openFull("queue"); S.queueOpen = !S.queueOpen; update() }, restore, undo, "queue-more": (e) => openMenu(queueMenu(), { anchor: e.target.closest("button"), end: true }),
  "like-now": () => likeTracks([cur().id]), transfer: (e, v) => transfer(v), tab: (e, v) => { S.tab = v; lyricAt = -2; update(); atNow() }, seek: (e, v) => { seek(+v + 0.01); sing(lyrics.findLastIndex(([x]) => x <= S.position)) },
  playkey: (e, v) => playKey(v), mixkey: (e, v) => play(shownIds(v), 0, v, { shuffle: true }), likekey: (e, v) => likeKey(v), down: (e, v) => download(v), undown: (e, v) => undownload(v), more: (e, v) => openMenu(keyMenu(v).slice(2), { anchor: e.target.closest("button") }),
  bulk: (e, v) => bulkAct(v, e), newpl: () => askName("Nouvelle playlist", "", "Créer", (n) => { const p = createPlaylist(n); go("playlist/" + p.id) }),
  pick: (e, id) => { const p = picks.get(id); openMenu(p.options.map(([v, l]) => ({ check: v === p.value, label: l, run: () => p.on(v) })), { anchor: e.target.closest("button") }) },
  only: () => { S.onlyDown = !S.onlyDown; update() }, nofilter: () => { S.filter = null; S.onlyDown = false; update() }, genre: (e, v) => { S.filter = v; go("tracks") }, artistall: () => { S.route.all = !S.route.all; update() },
  kind: (e, v) => { S.kind = v; main.scrollTop = 0; update() }, clearq: () => { S.kind = "all"; ask("") }, clearrec: () => { S.recent = []; update() }, q: (e, v) => ask(v), liked: (e, v) => { S.route.tab = v; update() },
  untrash: (e, v) => untrash(v), hold: () => { S.hold = !S.hold; update() }, retry: () => { close(true); reconnect() }, pref: (e, k) => { S.prefs[k] = !S.prefs[k]; paintAll++; update() }, theme: (e, v) => setTheme(v), admin, signout: signOut, keys: shortcuts,
  notes: () => dialog({ title: "Mélodie 2.7.0", text: "L’ordinateur rejoint le serveur : une seule écoute pour tous tes appareils, et la musique gardée ici joue sans réseau.", buttons: [{ label: "Fermer", cls: "main" }] }),
  rename: (e, id) => askName("Renommer l’appareil", dev(id).name, "Renommer", (n) => { dev(id).name = n; wrote("Pencil", `Appareil renommé : ${n}`); update() }),
  "sign-go": signGo, "sign-back": () => { S.sign.step = "address"; update(); $("#addr")?.focus() }, "sign-done": signDone, "sign-stay": () => setDemo("offline"),
}
win.addEventListener("click", (e) => {
  const b = e.target.closest("[data-a]"); if (!b || b.disabled || !win.contains(b)) return
  const v = b.dataset.a, i = v.indexOf(":"), name = i < 0 ? v : v.slice(0, i)
  if (/^row-/.test(v) || name === "sort") return listAt(b).act(v, e)
  if (layer?.el.contains(b) && ["go", "admin"].includes(name)) close(true)
  ACT[name]?.(e, i < 0 ? undefined : v.slice(i + 1))
})
win.addEventListener("contextmenu", (e) => {
  if (e.target.closest("input")) return; e.preventDefault(); if (e.target.closest(".row") || layer) return
  const m = e.target.closest("[data-menu]")?.dataset.menu; if (m) openMenu(m === "now" ? trackMenu([cur().id], { playing: true, key: S.from.key }) : keyMenu(m), { x: e.clientX, y: e.clientY })
})
win.addEventListener("input", (e) => { if (e.target.id === "q") { S.q = e.target.value; main.scrollTop = 0; update() } })
win.addEventListener("scroll", (e) => { paintLists(); if (e.target === main) { stick(); hideTip() } }, true)
addEventListener("pointermove", (e) => { pointer.x = e.clientX; pointer.y = e.clientY }, true); addEventListener("pointerdown", () => { byKey = false }, true)
win.addEventListener("pointerover", (e) => wantTip(e.target.closest("[data-tip]")))
$(".stage").addEventListener("pointerdown", (e) => { if (e.target.matches(".stage") && layer && !layer.firm) close() }); win.addEventListener("pointerleave", hideTip); win.addEventListener("pointerdown", hideTip, true)
win.addEventListener("focusin", (e) => { if (e.target.matches("[data-tip]:focus-visible")) wantTip(e.target, 400); else if (tipFor && !tipFor.contains(e.target)) hideTip() })
/* The buttons of the mouse that go back and forward. */
addEventListener("mouseup", (e) => { if (e.button !== 3 && e.button !== 4) return; e.preventDefault(); if (layer) return close(); if (S.sign) return; e.button === 3 ? (S.queueOpen && W() < 1000 && !S.full ? ACT.queue() : goBack()) : goForward() })

/* Sliders: the volume, and the waveform. */
const drag = (el, e, on, done) => { e.preventDefault(); el.focus({ focusVisible: false }); on(e); const up = () => { removeEventListener("pointermove", on); removeEventListener("pointerup", up); done?.() }; addEventListener("pointermove", on); addEventListener("pointerup", up) }
const slide = (el, v) => volume(v, el.dataset.sl.slice(4))
win.addEventListener("pointerdown", (e) => {
  if (e.button) return; const s = e.target.closest(".sl"), w = e.target.closest("#wave")
  if (s) { const r = s.getBoundingClientRect(); drag(s, e, (x) => slide(s, (100 * (x.clientX - r.left)) / r.width)) }
  if (w && cur()) { wave.drag = true; drag(w, e, (x) => wave.over(x), () => { wave.drag = false; if (!w.matches(":hover")) wave.out(); tick(true) }) }
})
win.addEventListener("pointermove", (e) => { const w = e.target.closest?.("#wave"); if (wave.drag) return; if (w) wave.over(e); else if (wave.hover !== null) wave.out() })
win.addEventListener("wheel", (e) => { if (e.target.closest(".vo,.vi,.dvv")) { e.preventDefault(); const s = e.target.closest(".dvv")?.querySelector(".sl"); s ? slide(s, +s.getAttribute("aria-valuenow") - Math.sign(e.deltaY) * 4) : volume(dev().vol - Math.sign(e.deltaY) * 4) } }, { passive: false })

/* ---------- the keyboard ---------- */
addEventListener("keydown", (e) => {
  if (e.target.closest?.(".review")) return
  if (carried && e.key === "Escape") { e.preventDefault(); return carried.end() }
  hideTip(); byKey = true
  const k = e.key, l = k.toLowerCase(), c = e.ctrlKey || e.metaKey, typing = e.target.matches?.("input"), stop = () => e.preventDefault()
  if (S.sign) { if (k === "Enter" && e.target.id === "addr") { stop(); signGo() } return }
  if (c && l === "k") { stop(); return palette() }
  if (layer) { if (k === "Escape") { stop(); close() } return }
  if (c && l === "f") { stop(); if (S.route.p !== "search" || S.full) go("search"); $("#q")?.focus(); return $("#q")?.select() }
  if (c && l === ",") { stop(); return go("settings") } if (c && (k === "/" || k === ":")) { stop(); return shortcuts() }
  if (c && l === "b") { stop(); return ACT.fold() }
  if (e.altKey && k === "ArrowLeft") { stop(); return goBack() } if (e.altKey && k === "ArrowRight") { stop(); return goForward() }
  const s = e.target.closest?.("[role=slider]")
  if (s && !c && !e.altKey) { const by = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[k]; if (by) { stop(); return s.id === "wave" ? seek(S.position + by * 5) : slide(s, +s.getAttribute("aria-valuenow") + by * 5) } if (k === "Home" || k === "End") { stop(); return s.id === "wave" ? seek(k === "Home" ? 0 : cur().dur - 1) : slide(s, k === "Home" ? 0 : 100) } }
  if (e.target.matches?.("[role=tab]") && (k === "ArrowRight" || k === "ArrowLeft")) { stop(); const ts = $$("[role=tab]", e.target.parentElement), n = ts[(ts.indexOf(e.target) + (k === "ArrowRight" ? 1 : -1) + ts.length) % ts.length]; const a = n.dataset.a; n.click(); return $(`[data-a="${a}"]`, win)?.focus() }
  if (k === "Enter" && e.target.matches?.("a.lk")) { stop(); return e.target.click() }
  if (typing) { if (k === "Escape") { stop(); if (e.target.id === "q" && S.q) return ACT.clearq(); e.target.blur(); main.focus({ preventScroll: true }) } if (k === "ArrowDown" && e.target.id === "q") { stop(); $("#page .tbody,#page .tile[tabindex='0']")?.focus() } return }
  if (k === "F6") { stop(); const zones = ["#nav", "#scroll", S.queueOpen && !S.full && "#queue", "#bar"].filter(Boolean).filter((z) => !$(z).closest("[inert]")), i = zones.findIndex((z) => $(z).contains(e.target)), z = $(zones[(i + (e.shiftKey ? -1 : 1) + zones.length) % zones.length]); return ($(".tbody,.tile[tabindex='0']", z) ?? $("[aria-current=page],.pp:not(:disabled)", z) ?? $("button:not(:disabled)", z) ?? z).focus() }
  if (c && l === "z") { stop(); return undo() }
  if (c && k === "ArrowRight") { stop(); return step(1) } if (c && k === "ArrowLeft") { stop(); return step(-1) } if (c && k === "ArrowUp") { stop(); return volume(dev().vol + 5) } if (c && k === "ArrowDown") { stop(); return volume(dev().vol - 5) }
  if (e.target.matches?.(".tile")) { if (k === "Enter") { stop(); return e.shiftKey ? playKey(e.target.dataset.menu) : e.target.click() } if (k === "ContextMenu" || (k === "F10" && e.shiftKey)) { stop(); const r = e.target.getBoundingClientRect(); return openMenu(keyMenu(e.target.dataset.menu), { x: r.left + 24, y: r.top + r.width - 12, keys: true }) } }
  if (e.target.dataset?.menu && (k === "ContextMenu" || (k === "F10" && e.shiftKey))) { stop(); return openMenu(keyMenu(e.target.dataset.menu), { anchor: e.target }) }
  if (k === " " && !e.target.closest?.("button")) { stop(); return e.repeat || toggle() }
  if (k === "Escape") { stop(); if (S.full) return closeFull(); if (S.queueOpen && W() < 1000) return ACT.queue(); return goBack() }
  if (c || e.altKey) return
  if (k === "/") { stop(); if (S.route.p !== "search" || S.full) go("search"); return $("#q")?.focus() }
  if (l === "q") return ACT.queue(); if (l === "p") return openFull(); if (l === "m") return ACT.mute()
})

/* ---------- the bar of the mock-up, which is not part of the product ---------- */
const PLACES = [["home", "Accueil"], ["mixes", "Mixes"], ["mix/perso", "Un mix"], ["albums", "Albums"], ["album/maree-haute", "Un album"], ["artists", "Artistes"], ["artist/hugo-quill", "Un artiste"], ["tracks", "Morceaux (40 000)"], ["liked", "Favoris"], ["playlists", "Playlists"], ["playlist/matins-lents", "Une playlist"], ["playlist/grande", "Une longue playlist"], ["search", "Recherche"], ["!palette", "Ctrl K"], ["!full", "Lecteur en grand"], ["!queue", "File d’attente"], ["!devices", "Appareils"], ["downloads", "Sur cet ordinateur"], ["changes", "Modifications en attente"], ["settings", "Réglages"], ["!signin", "Connexion"]]
const WIDTHS = [["full", "Tout l’écran"], [1600, "1600 px"], [1100, "1100 px"], [700, "700 px"]]
let width = "full"
$("#review").innerHTML = `<b>Maquette</b><span>Cette barre ne fait pas partie de Mélodie.</span><label>Page <select id="r-page"><option value="">…</option>${PLACES.map(([v, l]) => `<option value="${v}">${l}</option>`).join("")}</select></label><label>Situation <select id="r-case">${CASES.map(([v, l]) => `<option value="${v}">${l}</option>`).join("")}</select></label><label>Thème <select id="r-theme">${Object.entries(THEMES).map(([v, t]) => `<option value="${v}">${t.name}</option>`).join("")}</select></label><label>Largeur <select id="r-width">${WIDTHS.map(([v, l]) => `<option value="${v}">${l}</option>`).join("")}<option value="free" hidden>À la main</option></select></label><label><input type="checkbox" id="r-deco"> Boutons de fenêtre</label>`
const review = () => { const v = (id, x) => { const el = $(id); if (el.value !== String(x)) el.value = x }; v("#r-case", chosen); v("#r-theme", S.theme); v("#r-width", width); v("#r-page", S.sign ? "!signin" : S.full ? "!full" : PLACES.some(([k]) => k === S.route.key) ? S.route.key : ""); $("#r-deco").checked = winButtons(); $("#r-deco").disabled = !S.deco ? false : !winButtons(); address() }
const visit = (v) => { if (v !== "!signin" && S.sign) setDemo("normal"); if (!v) return; if (v[0] !== "!") return go(v); if (v === "!palette") return layer?.palette || palette(); if (v === "!signin") return setDemo("signin"); if (v === "!full") return S.full || openFull(); if (v === "!queue") { if (S.full) closeFull(); S.queueOpen = true; return update() } if (v === "!devices") openDevices() }
const setWidth = (v) => { width = v; win.parentElement.classList.toggle("fixed", v !== "full"); win.style.width = v === "full" ? "" : (v === "free" ? win.clientWidth : v) + "px" }
$("#r-page").onchange = (e) => visit(e.target.value); $("#r-case").onchange = (e) => setDemo(e.target.value); $("#r-theme").onchange = (e) => setTheme(e.target.value); $("#r-width").onchange = (e) => setWidth(e.target.value === "full" ? "full" : +e.target.value); $("#r-deco").onchange = (e) => { S.deco = e.target.checked; update() }
/* The edge of the drawn window: it is pulled, as a real one. */
$("#grab").addEventListener("pointerdown", (e) => { const w0 = win.offsetWidth, x0 = e.clientX; e.preventDefault(); const mv = (x) => { width = "free"; win.parentElement.classList.add("fixed"); win.style.width = clip(w0 + x.clientX - x0, 480, 2400) + "px" }, up = () => { removeEventListener("pointermove", mv); removeEventListener("pointerup", up); review() }; addEventListener("pointermove", mv); addEventListener("pointerup", up) })
let ready = false
const address = () => { if (!ready) return; try { history.replaceState(null, "", "#" + new URLSearchParams({ page: S.sign ? "!signin" : S.full ? "!full" : S.route.key, case: chosen, theme: S.theme, ...(width === "full" || width === "free" ? {} : { w: width }) })) } catch { /* a page shown in a frame keeps its address */ } }

/* ---------- time ---------- */
let last = performance.now(), quarter = 0, slow = 0
const frame1 = (now) => {
  const by = Math.min(1, (now - last) / 1000); last = now
  if (S.playing && cur() && !S.buffering) { if (!wave.drag) S.position += by; if (S.position >= cur().dur) step(1, true) }
  if (now - quarter > 250) { quarter = now; tick() }
  if (now - slow > 500) {
    slow = now; let ch = false
    if (S.demo === "first" && S.copy < 100 && !S.sign) { S.copy = Math.min(100, S.copy + 1.2); ch = true; if (S.copy >= 100) setTimeout(() => S.demo === "first" && setDemo("normal", true), 2400) }
    if (!offline() && !S.hold && !empty()) { const k = [...S.down].find(([, p]) => p < 100); if (k) { S.down.set(k[0], Math.min(100, k[1] + 0.8)); if (S.down.get(k[0]) >= 100) { keptSet = null; toast(`« ${nameOf(k[0])} » est gardé ici`) } ch = true } }
    if (ch && !carried) update()
  }
  swapNow(); wave.draw(now); for (const cv of document.querySelectorAll("canvas.mk")) if (cv.offsetParent) drawMark(cv, now)
  requestAnimationFrame(frame1)
}
new ResizeObserver(() => update()).observe(win); new ResizeObserver(() => { paintLists(); stick() }).observe(main)

/* ---------- start: the address may name a page, a case, a theme and a width ---------- */
S.route = parse("home")
const hash1 = new URLSearchParams(location.hash.slice(1))
if (hash1.get("w")) setWidth(+hash1.get("w"))
setTheme(THEMES[hash1.get("theme")] ? hash1.get("theme") : "dark")
const page1 = hash1.get("page"), case1 = hash1.get("case")
if (page1 && page1[0] !== "!" && (TITLES[split(page1)[0]] || idsOf(page1).length)) go(page1)
if (CASES.some(([v]) => v === case1) && case1 !== "normal") setDemo(case1)
if (page1?.[0] === "!") visit(page1)
S.back = []; ready = true; update(); requestAnimationFrame(frame1)
document.fonts?.ready.then(() => update())
setTimeout(() => { prepare(); rank("artist"); rank("album") }, 600)
