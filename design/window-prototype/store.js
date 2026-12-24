/* ---------- state ---------- */
const S = {
  demo: "normal", theme: "dark", want: "dark", deco: true,
  route: { p: "home" }, back: [], fwd: [], fold: false, queueOpen: false, full: false, tab: "lyrics", sign: null, ready: true,
  queue: [], index: 0, from: { key: "album/maree-haute" }, position: 44, playing: true, shuffle: false, order: null, repeat: "off", muted: false, prevQ: null, undo: [], buffering: false,
  active: "here", moving: null,
  devices: [{ id: "here", name: "Cet ordinateur", icon: "Monitor", vol: 62 }, { id: "laptop", name: "Portable", icon: "Laptop", vol: 40 }, { id: "web", name: "Navigateur", icon: "Globe", vol: 80 }, { id: "phone", name: "Téléphone", icon: "Smartphone", vol: 50, seen: "il y a 3 h" }],
  liked: new Set([0, 4, 9, 18, 33, 40, 46, 57]), likedAl: new Set(["maree-haute", "bonnes-manieres", "peripherique"]), likedAr: new Set(["hugo-quill", "nora-vance"]),
  playlists: playlistsSeed.map((p) => ({ ...p, ids: [...p.ids] })), pending: [], sent: 0, trash: [{ id: "ete", name: "Été en terrasse", ids: pickIds(14, "ete"), gone: "supprimée il y a 6 jours", updated: "il y a 6 jours" }],
  down: new Map([["playlist/matins-lents", 100], ["playlist/route", 100], ["liked", 100], ["album/seuil", 38], ["album/miel", 0], ...albums.filter((a) => a.down).map((a) => ["album/" + a.id, 100])]), hold: false, limit: 100,
  prefs: { calm: false, gain: true, gapless: true, quality: "original", output: "auto", ask: false, lang: "fr", auto: true, login: false },
  q: "", kind: "all", filter: null, onlyDown: false, sort: { albums: "added", artists: "name" }, recent: ["harbour", "nora vance", "seuil", "velvet"], opened: ["album/maree-haute", "artist/nora-vance", "playlist/route", "album/quatre-pieces"], copy: 100,
}
let uid = 0
const entry = (id) => ({ e: ++uid, id })
S.queue = album("maree-haute").ids.map(entry)

const offline = () => S.demo === "offline" || S.demo === "old", empty = () => S.demo === "empty"
const cur = () => (empty() || !S.queue.length ? null : track(S.queue[S.index].id))
const dev = (id = S.active) => S.devices.find((d) => d.id === id), here = () => S.active === "here"
const playlist = (id) => S.playlists.find((p) => p.id === id), mixOf = (id) => mixes.find((m) => m.id === id) ?? around(id)
/* The mix made at once from a track: mix/~<id>. */
const rounds = new Map(), around = (id) => { let m = rounds.get(id); if (!m) { const t = track(+id.slice(1)); rounds.set(id, (m = { id, name: `Autour de « ${t.title} »`, why: "Un mix immédiat, composé sur cet ordinateur.", style: t.al.style, colors: t.al.colors, ids: [t.id, ...pickIds(29, "mix" + id).filter((x) => x !== t.id)] })) } return m }
/* The very long titles of the hard case: a third of the names take one. */
const longed = (k, name) => (S.demo === "long" && (["t0", "maree-haute", "hugo-quill"].includes(k) || rnd(k + "L", 3) === 0) ? LONG[rnd(k + "M", 4)] : name)
const ttl = (t) => longed("t" + t.id, t.title), alName = (a) => longed(a.id, a.title), arName = (a) => longed(a.id, a.name), plName = (p) => longed(p.id, p.name)

/* A list is named by a key: album/…, artist/…, playlist/…, mix/…, liked, tracks, search. */
const split = (k) => { const i = k.indexOf("/"); return i < 0 ? [k, ""] : [k.slice(0, i), k.slice(i + 1)] }
const idsOf = (k) => { const [a, b] = split(k); return a === "album" ? album(b).ids : a === "artist" ? topOf(b) : a === "playlist" ? playlist(b)?.ids ?? [] : a === "mix" ? mixOf(b).ids : a === "liked" ? [...S.liked].reverse() : a === "tracks" ? library() : a === "search" ? find(S.q).tracks : [] }
const nameOf = (k) => { const [a, b] = split(k); return a === "album" ? alName(album(b)) : a === "artist" ? arName(artist(b)) : a === "playlist" ? plName(playlist(b) ?? { id: b, name: "Playlist supprimée" }) : a === "mix" ? mixOf(b).name : a === "liked" ? "Favoris" : a === "search" ? `Recherche « ${S.q} »` : "Morceaux" }
const artOf = (k, cls = "", at = "") => { const [a, b] = split(k); return a === "album" ? pic(album(b), cls, at) : a === "artist" ? pic(artist(b), "round " + cls, at) : a === "mix" ? pic({ ...mixOf(b), title: mixOf(b).name }, cls, at) : a === "tracks" || a === "search" ? `<span class="cv none ${cls}" ${at}>${I("Music")}</span>` : mosaic(idsOf(k), cls, at) }
const tops = new Map(), topOf = (id) => { let x = tops.get(id); if (!x) tops.set(id, (x = artistTracks(artist(id)).sort((a, b) => track(b).plays - track(a).plays))); return x }

/* The 40,000 tracks, filtered. The order comes from the table that shows them. */
const all = tracks.map((t) => t.id)
let lib = {}
const library = () => { const key = [S.demo === "first" ? S.copy : "", S.filter, S.onlyDown && S.down.size].join(); if (lib.key === key && (!S.onlyDown || lib.kept === keptNow())) return lib.ids; lib = { key, kept: S.onlyDown && keptNow(), ids: filtered() }; return lib.ids }
const filtered = () => { let x = all; if (S.demo === "first") x = all.slice(0, Math.round(S.copy * 400)); if (S.filter) x = x.filter((i) => track(i).al.genre === S.filter); return S.onlyDown ? x.filter((i) => isDown(i)) : x }

/* ---------- search: every word somewhere in the title or the artist ---------- */
let texts = null, lastFind = { q: null }
const prepare = () => (texts ??= { t: tracks.map((t) => norm(t.title + " " + t.ar.name)), al: albums.map((a) => norm(a.title + " " + a.ar.name)), ar: artists.map((a) => norm(a.name)) })
const find = (q) => {
  if (lastFind.q === q && lastFind.demo === S.demo) return lastFind
  const w = norm(q).split(/\s+/).filter(Boolean), r = { q, demo: S.demo, tracks: [], albums: [], artists: [], playlists: [] }
  if (w.length && !empty()) {
    const x = prepare(), hit = (s) => w.every((y) => s.includes(y)), first = (a, b) => b.s - a.s || a.i - b.i
    const score = (s) => (s.startsWith(w[0]) ? 2 : s.includes(" " + w[0]) ? 1 : 0), scan = (xs) => { const out = []; for (let i = 0; i < xs.length; i++) if (hit(xs[i])) out.push({ i, s: score(xs[i]) }); return out.sort(first).map((o) => o.i) }
    r.tracks = scan(x.t); r.albums = scan(x.al).map((i) => albums[i]); r.artists = scan(x.ar).map((i) => artists[i]); r.playlists = S.playlists.filter((p) => hit(norm(p.name)))
  }
  return (lastFind = r)
}
const nothing = (r) => !r.tracks.length && !r.albums.length && !r.artists.length && !r.playlists.length

/* ---------- what is kept on this computer ---------- */
let keptSet = null
const keptNow = () => { if (!keptSet) { keptSet = new Set(); for (const [k, p] of S.down) if (p >= 100) for (const i of idsOf(k)) keptSet.add(i); else for (const i of idsOf(k).slice(0, Math.floor((idsOf(k).length * p) / 100))) keptSet.add(i) } return keptSet }
const isDown = (id) => keptNow().has(id), can = (id) => !offline() || isDown(id)
const download = (k) => { if (S.down.has(k)) return; S.down.set(k, 0); keptSet = null; update(); toast(offline() ? "Le téléchargement partira au retour du réseau" : `« ${nameOf(k)} » se télécharge`) }
const undownload = (k) => { const p = S.down.get(k); S.down.delete(k); keptSet = null; update(); toast(p >= 100 ? `« ${nameOf(k)} » n’est plus gardé ici` : "Téléchargement annulé", ["Annuler", () => { S.down.set(k, p); keptSet = null; update() }]) }

/* What is done without the server waits here, then leaves by itself. */
const wrote = (icon, text) => { if (offline()) S.pending.push({ id: ++uid, icon, text, at: clock() }) }
const clock = () => new Date().toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })

/* ---------- playing ---------- */
const MOST = 1000 // what one play puts in the queue, as today: up to a hundred before, the rest after
const shuffled = (xs) => { for (let i = xs.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [xs[i], xs[j]] = [xs[j], xs[i]] } return xs }
const play = (ids, at, key, { shuffle = false } = {}) => {
  if (ids[at] === undefined) return
  if (!can(ids[at])) { const ok = ids.findIndex((x, i) => i >= at && can(x)); if (ok < 0 || !shuffle && at > 0) { toast("Ce morceau n’est pas sur cet ordinateur : il attend le réseau"); return } at = ok }
  const start = ids.length > MOST ? Math.max(0, Math.min(at - 100, ids.length - MOST)) : 0, part = ids.slice(start, start + MOST), same = S.from.key === key && S.queue.length === part.length
  if (!same) S.prevQ = { queue: S.queue, index: S.index, from: S.from, position: S.position, order: S.order, shuffle: S.shuffle }
  S.queue = part.map(entry); S.index = at - start; S.order = null; S.shuffle = false; S.undo = []
  S.from = { key }; S.position = 0; S.playing = true
  if (shuffle) { S.order = S.queue; S.queue = shuffled([...S.queue]); S.index = Math.max(0, S.queue.findIndex((x) => can(x.id))); S.shuffle = true }
  update()
  if (!same) toast(ids.length > MOST ? `${num(MOST)} morceaux dans la file, sur ${num(ids.length)}` : `File remplacée par « ${nameOf(key)} »`, ["Reprendre l’ancienne", restore])
}
const restore = () => { const p = S.prevQ; if (!p) return; S.prevQ = { queue: S.queue, index: S.index, from: S.from, position: S.position, order: S.order, shuffle: S.shuffle }; Object.assign(S, p); update() }
const toggle = () => { if (!cur()) return; S.playing = !S.playing; update() }
const step = (by, auto) => {
  if (!cur()) return
  if (auto && S.repeat === "one") { S.position = 0; return update() }
  if (by < 0 && (S.position > 4 || !S.index)) { S.position = 0; return update() }
  let i = S.index + by, skipped = 0
  while (S.queue[i] && !can(S.queue[i].id)) { i += by; skipped++ }
  if (S.queue[i]) S.index = i; else if (by > 0 && S.repeat === "all") S.index = 0; else if (by > 0) S.playing = false
  S.position = 0; update()
  if (skipped) toast(`${songs(skipped)} passé${skipped > 1 ? "s" : ""} : pas sur cet ordinateur`)
}
const toEntry = (i) => { if (!S.queue[i]) return; if (!can(S.queue[i].id)) return toast("Ce morceau n’est pas sur cet ordinateur : il attend le réseau"); S.index = i; S.position = 0; S.playing = true; update() }
const shuffle = () => { if (!cur()) return; const now = S.queue[S.index]; if (S.shuffle) { const has = new Set(S.queue); S.queue = S.order.filter((x) => has.has(x)); S.index = Math.max(0, S.queue.indexOf(now)); S.order = null } else { S.order = S.queue; S.queue = [...S.queue.slice(0, S.index + 1), ...shuffled(S.queue.slice(S.index + 1))] } S.shuffle = !S.shuffle; S.undo = []; update() }
const repeat = () => { S.repeat = { off: "all", all: "one", one: "off" }[S.repeat]; update() }

/* The queue: every change can be taken back, one after the other. */
const keep = () => { S.undo.push({ queue: S.queue, index: S.index }); if (S.undo.length > 30) S.undo.shift(); S.queue = [...S.queue] }
const undo = () => { const u = S.undo.pop(); if (!u) return; const now = S.queue[S.index]; S.queue = u.queue; const i = u.queue.indexOf(now); S.index = i < 0 ? u.index : i; update() }
const back1 = ["Annuler", undo]
const queueAdd = (ids, next) => { if (!ids.length) return; if (!cur()) return play(ids, 0, S.from.key); keep(); S.queue.splice(next ? S.index + 1 : S.queue.length, 0, ...ids.map(entry)); if (S.order) S.order = [...S.order, ...S.queue.filter((x) => !S.order.includes(x))]; update(); toast(ids.length > 1 ? `${songs(ids.length)} ${next ? "à suivre" : "à la fin de la file"}` : next ? "À suivre dans la file" : "Ajouté à la fin de la file", back1) }
const queueRemove = (entries) => {
  const gone = new Set(entries.filter((x) => x !== S.queue[S.index])); if (!gone.size) return
  const now = S.queue[S.index]; keep(); S.queue = S.queue.filter((x) => !gone.has(x)); S.index = S.queue.indexOf(now); update(); toast(gone.size > 1 ? `${songs(gone.size)} retirés de la file` : "Retiré de la file", back1)
}
/* Puts these entries before the one at `to`. */
const queueMove = (entries, to) => {
  const now = S.queue[S.index], set = new Set(entries), mark1 = S.queue.slice(to).find((x) => !set.has(x)), rest = S.queue.filter((x) => !set.has(x)), at = mark1 ? rest.indexOf(mark1) : rest.length
  const next = [...rest.slice(0, at), ...S.queue.filter((x) => set.has(x)), ...rest.slice(at)]
  if (next.every((x, i) => x === S.queue[i])) return false
  keep(); S.queue = next; S.index = next.indexOf(now); update(); return true
}
const seek = (s) => { const t = cur(); if (!t) return; S.position = clip(s, 0, t.dur - 0.5); tick(true) }
const volume = (v, id = S.active) => { dev(id).vol = Math.round(clip(v, 0, 100)); if (id === S.active) S.muted = false; update() }
const transfer = (id) => {
  if (S.active === id || S.moving) return
  S.moving = id; update()
  setTimeout(() => { S.active = id; S.moving = null; update(); toast(id === "here" ? "La musique joue ici" : `La musique joue sur « ${dev().name} »`) }, 750)
}

/* ---------- likes and playlists ---------- */
const likeTracks = (ids, on = !ids.every((x) => S.liked.has(x))) => {
  for (const x of ids) on ? S.liked.add(x) : S.liked.delete(x)
  keptSet = null; wrote("Heart", ids.length > 1 ? `${on ? "Favoris" : "Favoris retirés"} : ${songs(ids.length)}` : `${on ? "Favori" : "Favori retiré"} : ${track(ids[0]).title}`); update()
  if (ids.length > 1) toast(on ? `${songs(ids.length)} en favoris` : `${songs(ids.length)} retirés des favoris`)
}
const likeKey = (k) => { const [a, b] = split(k), set = a === "album" ? S.likedAl : S.likedAr, on = !set.has(b); on ? set.add(b) : set.delete(b); wrote("Heart", `${on ? "Favori" : "Favori retiré"} : ${nameOf(k)}`); update() }
const isLiked = (k) => { const [a, b] = split(k); return a === "album" ? S.likedAl.has(b) : S.likedAr.has(b) }
const addTo = (id, ids, how) => {
  const p = playlist(id), has = new Set(p.ids), fresh = ids.filter((x) => !has.has(x))
  if (!how && fresh.length < ids.length) return askTwice(p, ids, fresh)
  const more = how === "all" ? ids : fresh, was = p.ids
  if (!more.length) return toast(`Déjà dans « ${p.name} »`)
  p.ids = [...p.ids, ...more]; p.updated = "à l’instant"; keptSet = null; wrote("ListPlus", `${songs(more.length)} dans « ${p.name} »`); update()
  toast(`${more.length > 1 ? songs(more.length) + " ajoutés" : "Ajouté"} à « ${p.name} »`, ["Annuler", () => { p.ids = was; keptSet = null; update() }])
}
const createPlaylist = (name, ids = []) => { const p = { id: "n" + ++uid, name, ids: [...ids], updated: "à l’instant" }; S.playlists.unshift(p); wrote("ListMusic", `Nouvelle playlist : ${name}`); return p }
const removeRows = (id, rows) => { const p = playlist(id), was = p.ids, gone = new Set(rows); p.ids = p.ids.filter((_, i) => !gone.has(i)); keptSet = null; wrote("ListX", `${songs(rows.length)} retiré${rows.length > 1 ? "s" : ""} de « ${p.name} »`); update(); toast(`${songs(rows.length)} retiré${rows.length > 1 ? "s" : ""} de « ${p.name} »`, ["Annuler", () => { p.ids = was; keptSet = null; update() }]) }
const moveRows = (id, rows, to) => { const p = playlist(id), was = p.ids, set = new Set(rows), take = rows.map((i) => p.ids[i]), before = p.ids.filter((_, i) => i < to && !set.has(i)), after = p.ids.filter((_, i) => i >= to && !set.has(i)); p.ids = [...before, ...take, ...after]; wrote("ListMusic", `Ordre de « ${p.name} »`); update(); toast("Ordre changé", ["Annuler", () => { p.ids = was; update() }]); return before.length }
const deletePlaylist = (id) => { const i = S.playlists.findIndex((p) => p.id === id), p = S.playlists[i]; S.playlists.splice(i, 1); S.trash.unshift({ ...p, gone: "supprimée à l’instant" }); S.down.delete("playlist/" + id); keptSet = null; wrote("Trash2", `Playlist supprimée : ${p.name}`); if (S.route.id === id && S.route.p === "playlist") go("playlists"); else update(); toast(`« ${p.name} » supprimée`, ["Annuler", () => { untrash(id) }]) }
const untrash = (id) => { const p = S.trash.find((x) => x.id === id); if (!p) return; S.trash = S.trash.filter((x) => x !== p); S.playlists.push(p); wrote("ListMusic", `Playlist reprise : ${p.name}`); update() }
