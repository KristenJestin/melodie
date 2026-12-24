import { createEffect, createRoot, createStore, snapshot } from "solid-js"
import { toast } from "solid-sonner"
import { album, albumTracks, history, playlistsSeed, track, type Playlist } from "~/lib/data"

export type Demo = "normal" | "hors-ligne" | "session" | "premiere" | "chargement" | "vide" | "erreur"
export type Device = { id: string; name: string; kind: "pc" | "portable" | "web" | "tel"; seen: string; online: boolean; version: string; stored: string; signedIn: string; volume: number }
export type Theme = "light" | "dark" | "system"

const read = (k: string) => { try { return localStorage.getItem(k) } catch { return null } }
const write = (k: string, v: string) => { try { localStorage.setItem(k, v) } catch { /* a sandboxed frame has no storage */ } }

const start = albumTracks("maree-haute").map((t) => t.id)
export const [state, set] = createStore({
  demo: "normal" as Demo,
  theme: (read("theme") ?? "dark") as Theme,
  collapsed: false, queueOpen: false, paletteOpen: false, navOpen: false,
  queue: start, order: start, index: 0, from: { label: "Harbour Tide Sessions", to: "/album/maree-haute" },
  previousQueue: null as null | { queue: string[]; index: number; from: { label: string; to: string }; position: number },
  position: 44, playing: true, shuffle: false, repeat: "off" as "off" | "all" | "one", muted: false, sleep: null as null | string, privateMode: false,
  active: "bureau",
  devices: [
    { id: "bureau", name: "PC du bureau", kind: "pc", seen: "maintenant", online: true, version: "2.0.0", stored: "38,2 Go", signedIn: "le 12 octobre 2026", volume: 62 },
    { id: "portable", name: "Portable", kind: "portable", seen: "maintenant", online: true, version: "2.0.0", stored: "12,4 Go", signedIn: "le 14 octobre 2026", volume: 40 },
    { id: "web", name: "Ce navigateur", kind: "web", seen: "maintenant", online: true, version: "2.0.0", stored: "Rien, en ligne seulement", signedIn: "aujourd’hui", volume: 80 },
    { id: "tel", name: "Téléphone", kind: "tel", seen: "il y a 3 h", online: false, version: "1.9.2", stored: "21,7 Go", signedIn: "le 2 novembre 2026", volume: 50 },
  ] as Device[],
  liked: ["maree-haute-1", "maree-haute-5", "peripherique-2", "miel-1", "bonnes-manieres-1", "fenetres-4", "seuil-2", "quatre-pieces-1", "clairiere-3", "derniere-piste-2", "bord-de-mer-1", "velours-3", "digues-4", "encre-et-sel-2"],
  likedAlbums: ["maree-haute", "bonnes-manieres", "peripherique"], likedArtists: ["hugo-quill", "nora-vance"],
  hidden: [] as string[],
  playlists: playlistsSeed as Playlist[],
  trash: [{ id: "ete", name: "Été en terrasse", trackIds: albumTracks("derniere-piste").map((t) => t.id), updated: "supprimée il y a 6 jours, encore 24 jours pour la reprendre" }] as Playlist[],
  history,
  jobs: [
    { id: "scan", name: "Analyse du dossier", detail: "/musique, 4 212 fichiers sur 6 480", state: "running", pct: 65, when: "commencée il y a 2 min", queue: "Analyse" },
    { id: "ondes", name: "Formes d’onde et volume", detail: "148 morceaux à préparer", state: "queued", pct: 0, when: "après l’analyse", queue: "Lourdes" },
    { id: "mixes", name: "Mixes de la nuit", detail: "9 mixes pour 2 comptes, 6 480 morceaux comparés", state: "done", pct: 100, when: "cette nuit à 03:20", queue: "Lourdes" },
    { id: "genres", name: "Genres", detail: "41 écritures réunies en 13 genres, 3 à trancher", state: "done", pct: 100, when: "cette nuit à 03:12", queue: "Analyse" },
    { id: "pochettes", name: "Pochettes de Postcard Weather", detail: "4 tailles créées", state: "done", pct: 100, when: "il y a 9 min", queue: "Analyse" },
    { id: "ntfy", name: "Alerte vers ntfy", detail: "Adresse injoignable, 3 essais sur 5", state: "failed", pct: 0, when: "il y a 1 h", queue: "Extérieur" },
    { id: "menage", name: "Ménage de la nuit", detail: "2,1 Go libérés dans le cache", state: "done", pct: 100, when: "cette nuit à 04:00", queue: "Entretien" },
    { id: "import", name: "Import depuis Navidrome", detail: "37 playlists, 1 204 favoris, 18 951 écoutes", state: "done", pct: 100, when: "le 12 octobre", queue: "Entretien" },
  ] as { id: string; name: string; detail: string; state: "running" | "queued" | "done" | "failed"; pct: number; when: string; queue: string }[],
  genreAsks: [
    { id: "g1", from: "Électro", to: "Électronique", n: 38, why: "Le mot est proche, mais « electro » est aussi un genre à part, né dans les années 80." },
    { id: "g2", from: "French", to: "Chanson", n: 14, why: "Une langue plutôt qu’un genre. 12 des 14 morceaux sont d’artistes déjà rangés en Chanson." },
    { id: "g3", from: "Alternative", to: "Rock alternatif", n: 22, why: "Souvent du rock, mais 5 de ces morceaux sont du R&B alternatif." },
  ],
  genreSets: [
    { name: "R&B", n: 412, from: ["RnB", "R'n'B", "Contemporary R&B", "R and B"] },
    { name: "Rap", n: 684, from: ["Hip-Hop", "Hip Hop", "hiphop", "Hip-Hop/Rap", "Rap FR"] },
    { name: "Électronique", n: 903, from: ["Electronic", "Musique électronique", "Electronic Music"] },
    { name: "Synthwave", n: 187, from: ["synth wave", "Synth-Wave", "Retrowave"] },
    { name: "Classique", n: 266, from: ["Classical", "Musique classique"] },
    { name: "Folk", n: 351, from: ["folk music", "FOLK"] },
  ],
  problems: [
    { id: "p1", kind: "manquant", title: "Neon Fjord, 2 morceaux", detail: "Fichiers absents depuis hier. Les favoris et les écoutes sont gardés.", path: "/musique/Oslo Motor Club/Neon Fjord/" },
    { id: "p2", kind: "illisible", title: "La grue", detail: "Le fichier s’arrête à 1:12 sur 3:48.", path: "/musique/Saint-Brume/Sirènes d’hiver/03 La grue.mp3" },
    { id: "p3", kind: "doublon", title: "Second Swim", detail: "Même enregistrement sur l’album et sur le single.", path: "2 fichiers, 58 Mo" },
    { id: "p4", kind: "tags", title: "Dossier « Divers 2014 »", detail: "11 fichiers sans artiste ni album.", path: "/musique/_a_trier/Divers 2014/" },
    { id: "p5", kind: "doublon", title: "Kitchen Light", detail: "FLAC et MP3 du même album.", path: "9 morceaux, 81 Mo à gagner" },
  ],
  alerts: [
    { id: "disque", name: "Dossier de musique absent", detail: "Le disque n’est plus monté ou le dossier est vide.", web: true, push: true },
    { id: "scan", name: "Analyse en échec", detail: "Après 3 essais.", web: true, push: true },
    { id: "tache", name: "Tâche en échec", detail: "Import, sauvegarde, envoi vers l’extérieur.", web: true, push: false },
    { id: "cache", name: "Cache presque plein", detail: "Au-delà de 90 % de la place prévue.", web: true, push: false },
    { id: "connexion", name: "Nouvel appareil connecté", detail: "À chaque première connexion.", web: true, push: true },
    { id: "import", name: "Import terminé ou en question", detail: "Quand Music Manager attend une réponse.", web: true, push: false },
  ],
  ntfy: "https://ntfy.exemple.fr/melodie",
  requests: [
    { id: "r1", title: "Tin Season", artist: "Glass Orchard", state: "running", detail: "Téléchargement, 6 morceaux sur 10", pct: 58 },
    { id: "r2", title: "Côte à côte", artist: "Halden", state: "question", detail: "Deux éditions possibles", pct: 0 },
    { id: "r3", title: "Postcard Weather", artist: "Tamsin Reed", state: "done", detail: "Dans la bibliothèque depuis 9 min", pct: 100 },
  ] as { id: string; title: string; artist: string; state: "running" | "question" | "done" | "queued"; detail: string; pct: number }[],
  prefs: { gain: true, gapless: true, resumeSleep: false, wifi: "original", mobile: "opus", confirmQueue: false, lang: "fr", motion: false, ytLinks: true, mbLinks: true, scrobble: false } as Record<string, boolean | string>,
})

export const current = () => track(state.queue[state.index] ?? state.queue[0])
export const activeDevice = () => state.devices.find((d) => d.id === state.active)!
export const isLiked = (id: string) => state.liked.includes(id)
export const offline = () => state.demo === "hors-ligne"

const shuffled = (ids: string[], keep: string) => {
  const rest = ids.filter((x) => x !== keep)
  for (let i = rest.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [rest[i], rest[j]] = [rest[j], rest[i]] }
  return [keep, ...rest]
}

/** Starts a list. The queue it replaces stays one click away. */
export function play(ids: string[], at: number, from: { label: string; to: string }) {
  if (!ids.length) return
  const same = state.from.to === from.to && state.queue.length === ids.length
  set((s) => {
    if (!same) s.previousQueue = { queue: [...s.queue], index: s.index, from: { ...s.from }, position: s.position }
    s.order = [...ids]
    s.queue = s.shuffle ? shuffled(ids, ids[at]) : [...ids]
    s.index = s.shuffle ? 0 : at
    s.position = 0; s.playing = true; s.from = { ...from }
  })
  if (!same) toast(`File remplacée par « ${from.label} »`, { action: { label: "Reprendre l’ancienne", onClick: restoreQueue } })
}
export function restoreQueue() {
  set((s) => {
    const p = s.previousQueue
    if (!p) return
    s.queue = [...p.queue]; s.order = [...p.queue]; s.index = p.index; s.from = { ...p.from }; s.position = p.position; s.previousQueue = null
  })
}
export const playAlbum = (id: string, at = 0) => play(albumTracks(id).map((t) => t.id), at, { label: album(id).title, to: `/album/${id}` })
export const toggle = () => set((s) => { s.playing = !s.playing })
export const next = (auto = false) => set((s) => {
  if (auto && s.repeat === "one") { s.position = 0; return }
  if (s.index < s.queue.length - 1) { s.index++; s.position = 0 }
  else if (s.repeat === "all") { s.index = 0; s.position = 0 }
  else { s.playing = false; s.position = 0 }
})
export const prev = () => set((s) => { if (s.position > 4 || s.index === 0) s.position = 0; else { s.index--; s.position = 0 } })
export const seek = (v: number) => set((s) => { s.position = v })
export const toggleShuffle = () => set((s) => {
  const now = s.queue[s.index]
  if (s.shuffle) { s.queue = [...s.order]; s.index = Math.max(0, s.order.indexOf(now)) } else { s.queue = shuffled(s.queue, now); s.index = 0 }
  s.shuffle = !s.shuffle
})
export const cycleRepeat = () => set((s) => { s.repeat = s.repeat === "off" ? "all" : s.repeat === "all" ? "one" : "off" })
export const like = (id: string) => {
  const was = isLiked(id)
  set((s) => { s.liked = was ? s.liked.filter((x) => x !== id) : [id, ...s.liked] })
  toast(was ? "Retiré des favoris" : "Ajouté aux favoris")
}
const flip = (key: "likedAlbums" | "likedArtists") => (id: string) => set((s) => { s[key] = s[key].includes(id) ? s[key].filter((x) => x !== id) : [id, ...s[key]] })
export const likeAlbum = flip("likedAlbums")
export const likeArtist = flip("likedArtists")
export const queueNext = (ids: string[]) => { set((s) => { s.queue.splice(s.index + 1, 0, ...ids) }); toast("À suivre dans la file") }
export const queueLast = (ids: string[]) => { set((s) => { s.queue.push(...ids) }); toast("Ajouté à la fin de la file") }
export const removeFromQueue = (i: number) => set((s) => { s.queue.splice(i, 1); if (i < s.index) s.index-- })
export const moveInQueue = (a: number, b: number) => set((s) => {
  if (b < 0 || b >= s.queue.length || a === b) return
  const now = s.index
  const [x] = s.queue.splice(a, 1)
  s.queue.splice(b, 0, x)
  if (now === a) s.index = b
  else if (a < now && b >= now) s.index--
  else if (a > now && b <= now) s.index++
})
export const transfer = (id: string) => {
  const d = state.devices.find((x) => x.id === id)!
  set((s) => { s.active = id })
  toast(id === "web" ? "La musique joue ici" : `La musique joue sur ${d.name}`)
}
export const setVolume = (v: number) => set((s) => { s.devices.find((d) => d.id === s.active)!.volume = v; s.muted = false })
export const addTo = (playlistId: string, ids: string[]) => {
  const p = state.playlists.find((x) => x.id === playlistId)!
  const fresh = ids.filter((x) => !p.trackIds.includes(x))
  if (!fresh.length) { toast(`Déjà dans « ${p.name} »`); return }
  set((s) => { s.playlists.find((x) => x.id === playlistId)!.trackIds.push(...fresh) })
  toast(`Ajouté à « ${p.name} »`)
}
export const createPlaylist = (name: string, ids: string[] = []) => {
  const id = `pl-${Date.now()}`
  set((s) => { s.playlists.unshift({ id, name, trackIds: ids, updated: "à l’instant" }) })
  return id
}
export const deletePlaylist = (id: string) => {
  const p = snapshot(state.playlists.find((x) => x.id === id)!)
  set((s) => { s.playlists = s.playlists.filter((x) => x.id !== id); s.trash.unshift({ ...p, updated: "supprimée à l’instant, 30 jours pour la reprendre" }) })
  toast(`« ${p.name} » supprimée`, { action: { label: "Annuler", onClick: () => restorePlaylist(id) } })
}
export const restorePlaylist = (id: string) => {
  const p = snapshot(state.trash.find((x) => x.id === id)!)
  set((s) => { s.trash = s.trash.filter((x) => x.id !== id); s.playlists.push({ ...p, updated: "à l’instant" }) })
}
export const setDemo = (d: Demo) => set((s) => { s.demo = d; if (d === "hors-ligne") s.active = "web"; if (d === "vide") s.playing = false })

export function boot() {
  createRoot(() => {
    const media = matchMedia("(prefers-color-scheme: dark)")
    createEffect(() => state.theme, (t) => {
      const apply = () => document.documentElement.classList.toggle("dark", t === "dark" || (t === "system" && media.matches))
      apply(); write("theme", t)
      media.addEventListener("change", apply)
      return () => media.removeEventListener("change", apply)
    })
  })
  setInterval(() => {
    if (state.playing) { if (state.position + 1 >= current().duration) next(true); else set((s) => { s.position++ }) }
    set((s) => { const j = s.jobs.find((x) => x.id === "scan"); if (j && j.state === "running") { j.pct = Math.min(100, j.pct + 0.4); j.detail = `/musique, ${Math.round(64.8 * j.pct).toLocaleString("fr-FR")} fichiers sur 6 480`; if (j.pct >= 100) { j.state = "done"; j.when = "à l’instant" } } })
  }, 1000)
}
