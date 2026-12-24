/* ---------- state ---------- */
const $ = (q, r = document) => r.querySelector(q), $$ = (q, r = document) => [...r.querySelectorAll(q)]
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c])
const Q = new URLSearchParams(location.search), calm = matchMedia("(prefers-reduced-motion: reduce)")
const lerp = (a, b, k) => a + (b - a) * k, clip = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x)), CURVE = "cubic-bezier(.16,1,.3,1)", ease = (x) => 1 - Math.pow(1 - clip(x), 4)
const dur = (ms) => (calm.matches ? 1 : ms)
const start = albumTracks("maree-haute").map((t) => t.id)
const S = {
  view: "phone", demo: "normal", theme: "dark", fs: 1, size: "normal", long: false,
  active: "bureau", playing: true, queue: start, order: start, index: 0, position: 44, shuffle: false, repeat: "off", from: { label: "Harbour Tide Sessions", to: "album/maree-haute" }, prevQ: null,
  devices: [{ id: "tel", name: "Ce téléphone", icon: "Smartphone", vol: 55 }, { id: "bureau", name: "PC du bureau", icon: "Monitor", vol: 62 }, { id: "portable", name: "Portable", icon: "Laptop", vol: 40, seen: "Vu il y a 3 h" }],
  liked: ["maree-haute-1", "maree-haute-5", "peripherique-2", "miel-1", "bonnes-manieres-1", "fenetres-4", "seuil-2", "quatre-pieces-1", "clairiere-3", "derniere-piste-2", "bord-de-mer-1", "velours-3", "digues-4", "encre-et-sel-2"], likedAl: ["maree-haute", "bonnes-manieres"], likedAr: ["hugo-quill"],
  playlists: playlistsSeed.map((p) => ({ ...p, trackIds: [...p.trackIds] })),
  down: { "playlist/matins-lents": 100, "playlist/route": 100, "album/maree-haute": 100, "album/bonnes-manieres": 100, "album/clairiere": 100, "mix/perso": 100, "album/seuil": 38, "album/miel": 0 },
  pending: [], prefs: { gain: true, gapless: true, wifi: "Original", mobile: "Léger (Opus 128)", dlwifi: true, auto: true, dyn: false }, sleep: null, lib: "playlists", onlyDown: false, sort: "ajout", q: "", recent: ["harbour", "nora vance", "seuil", "velvet"],
}
const LONG = ["Concerto pour deux fenêtres ouvertes, un ventilateur et la voisine du troisième (version longue, enregistrée en public)", "Donaudampfschifffahrtsgesellschaftskapitän", "The Very Long Goodbye We Said Twice Because the Train Was Late (feat. Everyone on Platform 9)"]
const ttl = (t) => (S.long && rnd(t.id, 3) === 0 ? LONG[rnd(t.id + "z", 3)] : t.title)
const cur = () => track(S.queue[S.index] ?? S.queue[0]), dev = (id = S.active) => S.devices.find((d) => d.id === id), here = () => S.active === "tel", off = () => S.demo === "hors", empty = () => S.demo === "vide"
const mix = (id) => mixes.find((m) => m.id === id), pl = (id) => S.playlists.find((p) => p.id === id)
const idsOf = (k) => { const [a, b] = k.split("/"); return a === "album" ? albumTracks(b).map((t) => t.id) : a === "playlist" ? pl(b)?.trackIds ?? [] : a === "mix" ? mix(b).trackIds : a === "artist" ? artistTracks(b).map((t) => t.id).sort((x, y) => track(y).plays - track(x).plays) : a === "liked" ? S.liked : a === "genre" ? tracks.filter((t) => slug(album(t.albumId).genre) === b).map((t) => t.id) : a === "tracks" ? sorted().map((t) => t.id) : a === "search" ? find(S.q).t.map((t) => t.id) : a === "redis" ? mixes[1].trackIds.slice(0, 4) : [] }
const nameOf = (k) => { const [a, b] = k.split("/"); return a === "album" ? album(b).title : a === "playlist" ? pl(b).name : a === "mix" ? mix(b).name : a === "artist" ? artist(b).name : a === "liked" ? "Favoris" : a === "genre" ? genres.find((g) => slug(g) === b) : a === "tracks" ? "Morceaux" : a === "redis" ? "Redécouvertes" : `Recherche « ${S.q} »` }
let kept = null
const downSet = () => (kept ??= new Set(Object.entries(S.down).filter(([, p]) => p >= 100).flatMap(([k]) => idsOf(k))))
const isDown = (id) => downSet().has(id), can = (id) => !off() || isDown(id)
const secs = (ids) => ids.reduce((n, x) => n + track(x).duration, 0), size = (ids) => ids.reduce((n, x) => n + track(x).size, 0)
const mo = (n) => (n >= 1000 ? (n / 1000).toFixed(1).replace(".", ",") + " Go" : Math.round(n) + " Mo")
const sorted = () => { const f = S.onlyDown || off() ? tracks.filter((t) => isDown(t.id)) : tracks; return [...f].sort((a, b) => a.title.localeCompare(b.title, "fr")) }
const norm = (s) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "")
const find = (q) => { q = norm(q.trim()); if (!q) return { t: [], al: [], ar: [], pl: [] }; const h = (s) => norm(s).includes(q); return { t: tracks.filter((t) => h(t.title) || h(artist(t.artistId).name)), al: albums.filter((a) => h(a.title) || h(artist(a.artistId).name)), ar: artists.filter((a) => h(a.name)), pl: S.playlists.filter((p) => h(p.name)) } }

/* ---------- pieces ---------- */
const I = (n, c = "") => `<svg class="i ${c}" viewBox="0 0 24 24" aria-hidden="true">${ICONS[n]}</svg>`
const pic = (x, cls = "", at = "") => `<svg class="cv ${cls}" ${at} viewBox="0 0 100 100" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><rect width="100" height="100" fill="${x.colors[0]}"/>${draw[x.style](x.colors, (k, n) => rnd(x.id + k, n), (x.title ?? x.name ?? "M")[0])}</svg>`
const mosaic = (ids, at = "") => { const a = [...new Set(ids.map((x) => track(x).albumId))].slice(0, 4); if (a.length < 4) return a.length ? pic(album(a[0]), "", at) : `<svg class="cv" ${at} viewBox="0 0 100 100"><rect width="100" height="100" fill="var(--sel)"/></svg>`; return `<svg class="cv" ${at} viewBox="0 0 100 100" aria-hidden="true">${a.map((x, i) => `<svg x="${(i % 2) * 50}" y="${i > 1 ? 50 : 0}" width="50" height="50" viewBox="0 0 100 100"><rect width="100" height="100" fill="${album(x).colors[0]}"/>${draw[album(x).style](album(x).colors, (k, n) => rnd(x + k, n), album(x).title[0])}</svg>`).join("")}</svg>` }
const art = (k, at = "") => { const [a, b] = k.split("/"); return a === "album" ? pic(album(b), "", at) : a === "artist" ? pic(artist(b), "rd", at) : a === "mix" ? pic(mix(b), "", at) : mosaic(idsOf(k), at) }
const mark = (m, s, x = "") => `<canvas data-m="${m}" data-s="${s}" style="width:${s}px;height:${s}px" ${x} aria-hidden="true"></canvas>`
const ib = (icon, act, label, cls = "", ic = "", x = "") => `<button class="ib ${cls}" data-a="${act}" aria-label="${esc(label)}" ${x}>${I(icon, ic)}</button>`
const subOf = (k) => { const [a, b] = k.split("/"); return a === "album" ? artist(album(b).artistId).name : a === "artist" ? artist(b).genre : a === "mix" ? mix(b).why : plural(idsOf(k).length, "morceau", "morceaux") }
const avail = (k) => !off() || idsOf(k).some(isDown)
const tile = (k, sub) => `<button class="tile ${avail(k) ? "" : "off"}" data-a="go:${k}" data-long="more:${k}" data-k="t:${k}">${art(k, `data-src="${k}"`)}<b class="el">${esc(nameOf(k))}</b><span class="mu el">${esc(sub ?? subOf(k))}</span></button>`
const shelf = (id, ks, sub) => `<div class="shelf" data-keep="${id}">${ks.map((k) => tile(k, sub?.(k))).join("")}</div>`
const sec = (t, a, l) => `<div class="sec"><h2>${t}</h2>${a ? `<button data-a="${a}">${l}</button>` : ""}</div>`
const row = (id, ctx, i, o = {}) => {
  const t = track(id), on = cur().id === id && !empty(), ok = can(id)
  return `<div class="row ${on ? "now" : ""} ${ok ? "" : "off"}" data-k="r:${id}" data-long="menu:${id}:${ctx}">
  <button class="go" data-a="play:${ctx}:${i}" aria-label="Lire ${esc(ttl(t))}"></button>
  ${o.no ? `<span class="no tn">${on ? mark(S.playing ? "play" : "rest", 22, 'data-c="pri"') : t.n}</span>` : pic(album(t.albumId), "", 'width="46" height="46"')}
  <span class="tx"><b class="el">${esc(ttl(t))}</b><span class="sub">${on && !o.no ? mark(S.playing ? "play" : "rest", 16, 'data-c="pri"') : ""}${isDown(id) && !o.quiet ? I("CircleCheck", "xs") : ""}<span class="el">${o.sub ?? (o.no ? (t.feat ? "avec " + artist(t.feat).name : mmss(t.duration)) : artist(t.artistId).name)}</span></span></span>
  ${ib("EllipsisVertical", `menu:${id}:${ctx}`, `Actions pour ${ttl(t)}`)}</div>`
}
const line = (k, sub) => `<div class="row ${avail(k) ? "" : "off"}" data-k="l:${k}" data-long="more:${k}"><button class="go" data-a="go:${k}" aria-label="Ouvrir ${esc(nameOf(k))}"></button>${art(k, `width="52" height="52" data-src="${k}"`)}<span class="tx"><b class="el">${esc(nameOf(k))}</b><span class="sub">${S.down[k] >= 100 ? I("CircleCheck", "xs") : ""}<span class="el">${sub ?? subOf(k)}</span></span></span>${ib("EllipsisVertical", `more:${k}`, `Actions pour ${nameOf(k)}`)}</div>`
const blank = (m, t, p, b = "") => `<div class="blank">${mark(m, 84)}<h2 style="margin-top:14px">${t}</h2><p class="mu">${p}</p>${b}</div>`
const setr = (icon, t, sub, a, end = "") => `<button class="row set" data-a="${a}" ${end.includes("sw") ? `role="switch" aria-checked="${end === "sw1"}"` : ""}>${I(icon)}<span class="tx"><b>${t}</b>${sub ? `<span class="mu" style="display:block">${sub}</span>` : ""}</span>${end.startsWith("sw") ? '<span class="sw"></span>' : end}</button>`

/* ---------- pages ---------- */
const dlIcon = (k) => { const p = S.down[k]; return p === undefined ? ib("ArrowDownToLine", `dl:${k}`, "Télécharger") : p >= 100 ? ib("CircleCheck", `undl:${k}`, "Téléchargé, retirer", "on") : `<button class="ib" data-a="undl:${k}" aria-label="Téléchargement, ${Math.round(p)} %">${mark("prog", 30, `data-p="${k}"`)}</button>` }
const pack = (k, { hero, sub, no, extra = "", like }) => {
  const ids = idsOf(k), gone = off() && !ids.some(isDown), n = ids.filter(isDown).length
  return { title: nameOf(k), tp: k, act: ib("EllipsisVertical", `more:${k}`, "Actions"), body: `<div class="hero">${hero ?? art(k, `data-hero="${k}"`)}<h1 class="big">${esc(S.long && k.startsWith("album") ? LONG[0] : nameOf(k))}</h1>${sub}</div>
  <div class="acts"><button class="btn p" data-a="playall:${k}" ${gone || !ids.length ? "disabled" : ""}>${I(playingFrom(k) && S.playing ? "Pause" : "Play", "s f")}${playingFrom(k) && S.playing ? "Pause" : "Lire"}</button>${ib("Shuffle", `shuf:${k}`, "Lire dans le désordre")}${dlIcon(k)}${like ?? ""}</div>
  ${off() && n < ids.length ? `<p class="mu px" style="padding-bottom:8px">${n ? `${n} sur ${ids.length} sur ce téléphone. Le reste attend le réseau.` : "Rien de cet album n’est sur ce téléphone."}</p>` : ""}
  <div>${ids.map((id, i) => row(id, k, i, { no, quiet: n === ids.length })).join("") || blank("rest", "Playlist vide", "Ajoute des morceaux depuis le menu d’un titre.")}</div>${extra}` }
}
const playingFrom = (k) => S.from.to === k
const partial = (a) => (a.tracks.length && albumTracks(a.id).every((t) => isDown(t.id)) ? 0 : 1)
const wait = () => S.pending.length
const PAGES = {
  home() {
    const t = cur(), av = `<button class="ib" data-a="go:settings" aria-label="Réglages et compte">${I("Settings")}</button>`
    if (empty()) return { title: "Accueil", act: av, body: `<div class="px"><h1 class="big">Bonsoir</h1></div>` + blank("rest", "Pas encore de musique", "Ton serveur n’a trouvé aucun morceau. Choisis le dossier de musique dans l’administration.", `<button class="btn p" data-a="admin">${I("ExternalLink", "s")}Ouvrir l’administration</button>`) }
    const al = (xs) => xs.map((x) => "album/" + x), rec = [...new Set(history.flatMap((d) => d.rows.map((r) => track(r.id).albumId)))].slice(0, 6), dn = Object.keys(S.down).filter((k) => S.down[k] >= 100)
    return { title: "Accueil", act: av, body: `<div class="px"><h1 class="big">Bonsoir</h1></div>
    ${off() ? `<button class="ban" data-a="changes" data-k="ban">${mark("lost", 34)}<span style="flex:1"><b>Hors ligne</b><span class="mu">${wait() ? plural(wait(), "modification", "modifications") + " à envoyer au retour" : "Ta musique téléchargée joue toujours"}</span></span>${I("ChevronRight")}</button>` : ""}
    ${!here() && !off() ? `<section class="elsew" data-k="else"><div class="l">${pic(album(t.albumId))}<div style="min-width:0;flex:1"><p class="mu">${S.playing ? "Joue sur" : "En pause sur"} ${dev().name}</p><b class="el" style="font-size:calc(18px*min(var(--fs),1.5));font-weight:600;margin-top:2px">${esc(ttl(t))}</b><span class="mu el">${artist(t.artistId).name}</span></div></div><div class="a"><button class="btn p" data-a="take:tel">${I("Smartphone", "s")}Écouter ici</button><button class="btn" data-a="open">Télécommander</button></div></section>` : ""}
    ${sec(off() ? "Sur ce téléphone" : "Écoutés récemment", off() ? "go:downloads" : "go:history", off() ? "Tout voir" : "Historique")}<div class="duo">${(off() ? dn.slice(0, 6) : al(rec)).map((k) => `<button data-a="go:${k}" data-long="more:${k}" data-k="d:${k}">${art(k, `data-src="${k}"`)}<b>${esc(nameOf(k))}</b></button>`).join("")}</div>
    ${sec("Tes mixes")}${shelf("mx", mixes.map((m) => "mix/" + m.id), off() ? (k) => { const x = idsOf(k); return `${x.filter(isDown).length} sur ${x.length} ici` } : null)}
    ${sec("Ajoutés récemment", "lib:albums", "Albums")}${shelf("new", al(["bord-de-mer", "seuil", "maree-haute", "fenetres", "peripherique", "miel", "derniere-piste"]), (k) => album(k.split("/")[1]).added)}
    ${sec("Pas relancés depuis des mois", "go:mix/redecouverte", "Tout le mix")}${mixes[1].trackIds.slice(0, 4).map((id, i) => row(id, "redis", i, { sub: artist(track(id).artistId).name + ", " + track(id).last })).join("")}` }
  },
  library() {
    const kinds = [["playlists", "Playlists"], ["albums", "Albums"], ["artists", "Artistes"], ["tracks", "Morceaux"], ["genres", "Genres"]], only = S.onlyDown || off()
    let b = "", abc = false
    if (empty()) b = blank("rest", "Rien ici pour l’instant", "Dès que ton serveur aura lu tes fichiers, ils apparaîtront ici.")
    else if (S.lib === "playlists") b = [["liked", "Favoris"]].map(() => line("liked")).join("") + S.playlists.filter((p) => !only || idsOf("playlist/" + p.id).some(isDown)).map((p) => line("playlist/" + p.id, plural(p.trackIds.length, "morceau", "morceaux") + (p.auto || p.linked ? `, ${p.auto ? "automatique" : "liée à YouTube"}` : ""))).join("") + `<button class="row set" data-a="newpl">${I("Plus")}<span class="tx"><b>Nouvelle playlist</b></span></button>`
    else if (S.lib === "albums") b = `<div class="grid">${[...albums].filter((a) => !only || idsOf("album/" + a.id).some(isDown)).sort((a, c) => (S.sort === "ajout" ? 0 : S.sort === "titre" ? a.title.localeCompare(c.title) : c.year - a.year)).sort((a, c) => (only ? partial(a) - partial(c) : 0)).map((a) => tile("album/" + a.id, only && partial(a) ? `${albumTracks(a.id).filter((t) => isDown(t.id)).length} titres sur ${a.tracks.length}` : undefined)).join("")}</div>`
    else if (S.lib === "artists") b = artists.filter((a) => !only || idsOf("artist/" + a.id).some(isDown)).sort((a, c) => a.name.localeCompare(c.name)).map((a) => line("artist/" + a.id, `${plural(artistAlbums(a.id).length, "album")}, ${a.genre}`)).join("")
    else if (S.lib === "genres") b = `<div class="duo" style="padding-top:6px">${genres.map((g) => { const x = albums.find((a) => a.genre === g); return `<button data-a="go:genre/${slug(g)}">${pic(x)}<b>${g}</b></button>` }).join("")}</div>`
    else { abc = true; b = `<div class="az">${sorted().map((t, i) => row(t.id, "tracks", i)).join("")}</div>` }
    return { title: "Bibliothèque", act: (S.lib === "albums" ? ib("ArrowDownUp", "sort", "Trier") : "") + ib("ArrowDownToLine", "go:downloads", "Téléchargements"), abc, body: `<div class="px"><h1 class="big">Bibliothèque</h1></div><div class="chips" data-keep="chips" role="group" aria-label="Type">${kinds.map(([k, n]) => `<button class="chip" data-a="lib:${k}" aria-pressed="${S.lib === k}">${n}</button>`).join("")}<button class="chip" data-a="only" aria-pressed="${only}" ${off() ? "disabled" : ""}>${I("CircleCheck", "xs")}Téléchargés</button></div><div class="lst">${b}</div>` }
  },
  search() {
    const r = find(S.q), none = S.q.trim() && !r.t.length && !r.al.length && !r.ar.length && !r.pl.length, best = r.ar[0] ? "artist/" + r.ar[0].id : r.al[0] ? "album/" + r.al[0].id : null
    return { title: "Recherche", body: `<div class="px"><h1 class="big">Recherche</h1></div><label class="fld">${I("Search")}<input id="q" type="search" enterkeyhint="search" autocomplete="off" placeholder="Morceau, album, artiste" aria-label="Chercher" value="${esc(S.q)}">${S.q ? ib("X", "clearq", "Effacer") : ""}</label><div id="res">${none ? blank("lost", `Rien pour « ${esc(S.q)} »`, "La recherche se fait sur ce téléphone, sans réseau. Vérifie l’orthographe.") : S.q.trim() ? `${best ? sec("Meilleur résultat") + line(best) : ""}${r.t.length ? sec("Morceaux") + r.t.slice(0, 8).map((t, i) => row(t.id, "search", i)).join("") : ""}${r.al.length ? sec("Albums") + `<div class="grid">${r.al.map((a) => tile("album/" + a.id)).join("")}</div>` : ""}${r.pl.length ? sec("Playlists") + r.pl.map((p) => line("playlist/" + p.id)).join("") : ""}` : `${S.recent.length ? sec("Recherches récentes", "clearrec", "Effacer") + S.recent.map((x) => `<button class="row set" data-a="q:${x}" style="min-height:52px">${I("History")}<span class="tx"><b>${x}</b></span></button>`).join("") : ""}${sec("Par genre")}<div class="duo">${genres.map((g) => `<button data-a="go:genre/${slug(g)}">${pic(albums.find((a) => a.genre === g))}<b>${g}</b></button>`).join("")}</div>`}</div>` }
  },
  album(id) {
    const a = album(id), more = artistAlbums(a.artistId).filter((x) => x.id !== id), ids = idsOf("album/" + id), on = S.likedAl.includes(id)
    return pack("album/" + id, { no: true, like: ib("Heart", `like1:likedAl:${id}`, on ? "Retirer des favoris" : "Ajouter aux favoris", on ? "on" : "", on ? "f" : ""), sub: `<button class="lk" data-a="go:artist/${a.artistId}">${artist(a.artistId).name}</button><p class="mu">${a.year}, ${plural(ids.length, "titre")}, ${long(secs(ids))}</p>`, extra: `<p class="mu px" style="padding-top:18px">${a.edition ? `${a.editionLabel} (${a.edition}). ` : ""}${a.label}. ${a.quality}, ${mo(size(ids))}.</p>${more.length ? sec(`Autres albums de ${artist(a.artistId).name}`) + shelf("o" + id, more.map((x) => "album/" + x.id), (k) => album(k.split("/")[1]).year) : ""}` })
  },
  artist(id) {
    const a = artist(id), k = "artist/" + id, ids = idsOf(k), on = S.likedAr.includes(id)
    return { title: a.name, tp: k, over: true, act: ib("EllipsisVertical", `more:${k}`, "Actions"), body: `<div data-hero="${k}" class="hw">${pic(a, "fan", 'style="border-radius:0"').replace('viewBox="0 0 100 100"', 'viewBox="0 12 100 75"')}</div><div class="px" style="padding-top:16px"><h1 class="big">${a.name}</h1><p class="mu" style="margin-top:4px">${a.genre}, ${a.country}, depuis ${a.since}</p></div><div class="acts"><button class="btn p" data-a="playall:${k}">${I(playingFrom(k) && S.playing ? "Pause" : "Play", "s f")}${playingFrom(k) && S.playing ? "Pause" : "Lire"}</button>${ib("Shuffle", `shuf:${k}`, "Lire dans le désordre")}${ib("Heart", `like1:likedAr:${id}`, "Favori", on ? "on" : "", on ? "f" : "")}</div>${sec("Les plus écoutés")}${ids.slice(0, 5).map((x, i) => row(x, k, i, { sub: `${album(track(x).albumId).title}` })).join("")}${sec("Albums")}${shelf("a" + id, artistAlbums(id).map((x) => "album/" + x.id), (z) => `${album(z.split("/")[1]).year}, ${album(z.split("/")[1]).kind}`)}${a.bio ? `<p class="px" style="padding-top:26px;color:var(--mut)">${a.bio}</p>` : ""}` }
  },
  playlist(id) { const p = pl(id); if (!p) return { title: "", body: "" }; return pack("playlist/" + id, { sub: `<p class="mu" style="margin-top:6px">${p.desc ? esc(p.desc) + "<br>" : ""}${plural(p.trackIds.length, "morceau", "morceaux")}, ${long(secs(p.trackIds))}</p>`, extra: p.missing ? `<p class="mu px" style="padding-top:16px">${p.missing.length} morceaux de la playlist YouTube ne sont pas dans ta bibliothèque.</p>` : "" }) },
  mix(id) { const m = mix(id); return pack("mix/" + id, { sub: `<p class="mu" style="margin-top:6px">${m.why}<br>${plural(m.trackIds.length, "morceau", "morceaux")}, composé cette nuit</p>` }) },
  liked() { return pack("liked", { sub: `<p class="mu" style="margin-top:6px">${plural(S.liked.length, "morceau", "morceaux")}, ${long(secs(S.liked))}</p>` }) },
  genre(id) { const k = "genre/" + id, al = albums.filter((a) => slug(a.genre) === id); return { title: nameOf(k), act: "", body: `<div class="px"><h1 class="big">${nameOf(k)}</h1></div><div class="acts"><button class="btn p" data-a="playall:${k}">${I("Play", "s f")}Lire</button>${ib("Shuffle", `shuf:${k}`, "Lire dans le désordre")}</div><div class="grid">${al.map((a) => tile("album/" + a.id)).join("")}</div>` } },
  history() { return { title: "Historique", fix: 1, body: history.map((d) => sec(d.day) + d.rows.map((r) => row(r.id, "album/" + track(r.id).albumId, track(r.id).n - 1, { sub: `${r.at}, ${r.device === "Portable" ? "Portable" : r.device}` })).join("")).join("") } },
  downloads() {
    const all = Object.keys(S.down), run = all.filter((k) => S.down[k] < 100), ok = all.filter((k) => S.down[k] >= 100), used = size([...downSet()])
    return { title: "Téléchargements", fix: 1, body: `<div class="px" style="padding-top:6px"><div class="meter"><i style="width:${clip(used / 1000, 3, 60)}%"></i><i style="width:26%"></i></div><p class="mu" style="margin-top:8px">${mo(used)} de musique, 84 Go libres sur le téléphone</p></div>
    ${run.length ? sec("En cours", "pausedl", S.pausedl ? "Reprendre" : "Tout suspendre") + run.map((k) => `<div class="row" data-k="l:${k}"><button class="go" data-a="go:${k}" aria-label="Ouvrir ${esc(nameOf(k))}"></button>${art(k, `width="52" height="52" data-src="${k}"`)}<span class="tx"><b class="el">${esc(nameOf(k))}</b><span class="mu" data-pt="${k}">${dlText(k)}</span></span>${mark(off() || S.pausedl ? "lost" : "prog", 34, `data-p="${k}"`)}${ib("X", `undl:${k}`, "Annuler")}</div>`).join("") : ""}
    ${sec("Sur ce téléphone")}${ok.map((k) => line(k, `${mo(size(idsOf(k)))}`)).join("") || `<p class="mu px">Rien pour l’instant. Le bouton de téléchargement est sur chaque album, playlist et mix.</p>`}
    ${sec("Garder à jour")}${setr("ArrowDownToLine", "Nouveaux morceaux des playlists téléchargées", "", "pref:auto", S.prefs.auto ? "sw1" : "sw0")}${setr("Wifi", "En Wi-Fi seulement", "", "pref:dlwifi", S.prefs.dlwifi ? "sw1" : "sw0")}` }
  },
  changes() { return { title: "À envoyer au serveur", fix: 1, body: S.pending.length ? `<p class="mu px" style="padding:6px 20px 10px">Fait hors ligne. Tout part seul dès que le serveur répond, sans rien écraser.</p>${S.pending.map((x, i) => `<div class="row set" data-k="c:${x.k}">${I(x.i)}<span class="tx"><b class="el">${esc(x.t)}</b><span class="mu">${x.s}</span></span></div>`).join("")}` : blank("done", "Tout est envoyé", "Ce que tu fais sans réseau attend ici, puis part tout seul.") } },
  settings() {
    const g = (t, b) => sec(t) + b
    return { title: "Réglages", fix: 1, body: `<div class="row set" style="min-height:76px"><span class="ib" style="background:var(--raised)">${I("User")}</span><span class="tx"><b>Camille</b><span class="mu" style="display:block">musique.exemple.fr, ${off() ? "injoignable" : "connecté"}</span></span></div>
    ${setr("ExternalLink", "Administration du serveur", "S’ouvre dans le navigateur", "admin")}
    ${bare ? g("Prototype", `<div class="px" style="display:grid;gap:14px">${controls()}</div>`) : ""}
    ${g("Écoute", setr("Wifi", "Qualité en Wi-Fi", S.prefs.wifi, "opt:wifi", I("ChevronRight")) + setr("Signal", "Qualité en données mobiles", S.prefs.mobile, "opt:mobile", I("ChevronRight")) + setr("Volume2", "Même volume d’un morceau à l’autre", "", "pref:gain", S.prefs.gain ? "sw1" : "sw0") + setr("Music", "Sans blanc entre les morceaux", "", "pref:gapless", S.prefs.gapless ? "sw1" : "sw0"))}
    ${g("Ce téléphone", setr("ArrowDownToLine", "Téléchargements", "", "go:downloads", I("ChevronRight")) + setr("CornerUpRight", "Modifications à envoyer", wait() ? plural(wait(), "en attente", "en attente") : "Aucune", "go:changes", I("ChevronRight")) + setr("Car", "Android Auto", "Voir Mélodie dans la voiture", "car", I("ChevronRight")) + setr("Moon", "Thème", S.theme === "dark" ? "Sombre" : "Clair", "theme"))}
    ${g("Compte", setr("MonitorSpeaker", "Mes appareils", "3 appareils", "devices", I("ChevronRight")) + setr("LogOut", "Se déconnecter", "La musique téléchargée est retirée du téléphone", "logout"))}<p class="mu px" style="padding-top:20px">Mélodie 2.8.0</p>` }
  },
}
const dlText = (k) => { const n = idsOf(k).length, p = S.down[k]; return off() ? "Attend le réseau" : S.pausedl ? "Suspendu" : p <= 0 ? `En file, ${mo(size(idsOf(k)))}` : `${Math.floor((n * p) / 100)} sur ${n}, ${Math.round(p)} %` }
