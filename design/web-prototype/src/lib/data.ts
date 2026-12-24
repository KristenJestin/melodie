/* Everything here is invented: no real artist, album, person or listening history. */
export type Style = "arcs" | "soleil" | "blocs" | "vagues" | "cercles" | "points" | "triangles" | "bandes" | "lettre" | "orbites" | "marches" | "grille"
export type Artist = { id: string; name: string; genre: string; country: string; since: string; style: Style; colors: string[]; bio?: string }
export type Album = {
  id: string; title: string; artistId: string; year: number; edition?: number; editionLabel?: string; kind: "Album" | "EP" | "Single" | "Live"
  genre: string; label: string; country: string; support: string; style: Style; colors: string[]; added: string; quality: string; tracks: string[]
}
export type Track = {
  id: string; title: string; albumId: string; artistId: string; feat?: string; n: number; disc: number; duration: number
  plays: number; last: string; bpm: number; key: string; quality: string; size: number
}
export type Credit = { role: string; people: string[] }

export const artists: Artist[] = [
  { id: "hugo-quill", name: "Hugo Quill", genre: "Folk", country: "Irlande", since: "2009", style: "vagues", colors: ["#1f3b4d", "#e8c37a", "#d9e4e8", "#5a8ca6"], bio: "Hugo Quill écrit des chansons de port et de pluie, souvent enregistrées en une prise, avec une guitare et un harmonium. Après deux albums faits seul, il s’entoure du trio qui l’accompagne encore sur scène." },
  { id: "les-lanternes", name: "Les Lanternes", genre: "Chanson", country: "France", since: "2014", style: "soleil", colors: ["#b5402a", "#f6d7a8", "#2a1a2e", "#ef8a4a"], bio: "Quatuor de Nantes. Des refrains à plusieurs voix, une section de cuivres et des textes qui parlent de voisins." },
  { id: "oslo-motor-club", name: "Oslo Motor Club", genre: "Synthwave", country: "Norvège", since: "2016", style: "bandes", colors: ["#1b1040", "#ff5b8a", "#ffb054", "#5b3fd1"] },
  { id: "nora-vance", name: "Nora Vance", genre: "Soul", country: "États-Unis", since: "2011", style: "cercles", colors: ["#5b1e2d", "#f1b9a0", "#e4573d", "#2a0d18"] },
  { id: "idris-calloway", name: "Idris Calloway Quartet", genre: "Jazz", country: "Royaume-Uni", since: "1998", style: "blocs", colors: ["#f0e6d2", "#1d3557", "#e0a526", "#c8412c"] },
  { id: "polder-nord", name: "Polder Nord", genre: "Ambient", country: "Pays-Bas", since: "2012", style: "marches", colors: ["#cfd8d3", "#8fa59c", "#4a5f58", "#22302c"] },
  { id: "petit-seisme", name: "Petit Séisme", genre: "Électronique", country: "France", since: "2018", style: "orbites", colors: ["#0d1b2a", "#7bf1c8", "#f4f1de", "#2f6f73"] },
  { id: "zone-tampon", name: "Zone Tampon", genre: "Rap", country: "Belgique", since: "2015", style: "lettre", colors: ["#e9ff5a", "#141414", "#8a8a80", "#ffffff"] },
  { id: "kestrel-fern", name: "Kestrel & Fern", genre: "Folk", country: "Canada", since: "2010", style: "triangles", colors: ["#2c4a3b", "#dfe3c3", "#8ab17d", "#e9a15b"] },
  { id: "velvet-arcade", name: "Velvet Arcade", genre: "Disco", country: "Italie", since: "2007", style: "points", colors: ["#3a0ca3", "#f72585", "#ffd6e8", "#4cc9f0"] },
  { id: "mira-okafor", name: "Mira Okafor", genre: "R&B", country: "Nigéria", since: "2017", style: "arcs", colors: ["#f3722c", "#fbe5c8", "#7a1f3d", "#f9c74f"] },
  { id: "saint-brume", name: "Saint-Brume", genre: "Rock", country: "France", since: "2005", style: "grille", colors: ["#c9ccd1", "#23262b", "#7d8590", "#d64045"] },
  { id: "tamsin-reed", name: "Tamsin Reed", genre: "Pop", country: "Australie", since: "2019", style: "soleil", colors: ["#7fb7be", "#fff3e2", "#ee6c4d", "#293241"] },
  { id: "ensemble-carrare", name: "Ensemble Carrare", genre: "Classique", country: "Suisse", since: "1986", style: "arcs", colors: ["#ede7dd", "#b39b7d", "#6b5b4b", "#2f2a25"] },
]

const A = (a: Omit<Album, "tracks"> & { t: string }): Album => ({ ...a, tracks: a.t.split("|") })
export const albums: Album[] = [
  A({ id: "maree-haute", title: "Harbour Tide Sessions", artistId: "hugo-quill", year: 2021, kind: "Album", genre: "Folk", label: "Lowlight Records", country: "Irlande", support: "Numérique", style: "vagues", colors: ["#1f3b4d", "#e8c37a", "#d9e4e8", "#5a8ca6"], added: "il y a 2 jours", quality: "FLAC 24/96", t: "Low Lamps|The Ferryman’s Hour|Salt on the Sill|Two Coats|Harbour Tide|Lantern Street|A Room Over the Water|Slack Water|Morning Boats" }),
  A({ id: "encre-et-sel", title: "Ink & Salt", artistId: "hugo-quill", year: 2017, edition: 2022, editionLabel: "Réédition, 5 ans", kind: "Album", genre: "Folk", label: "Lowlight Records", country: "Irlande", support: "Vinyle", style: "marches", colors: ["#efe6d6", "#c96f4a", "#40566b", "#1c2733"], added: "mars 2026", quality: "FLAC 16/44", t: "Letters Home|Ink & Salt|The Long Pier|Copper Rain|Dove Lane|Night Post|Undertow" }),
  A({ id: "live-au-phare", title: "Live at the Old Lighthouse", artistId: "hugo-quill", year: 2023, kind: "Live", genre: "Folk", label: "Lowlight Records", country: "Irlande", support: "Numérique", style: "orbites", colors: ["#101820", "#f2aa4c", "#f3ead7", "#2f4858"], added: "janvier 2026", quality: "FLAC 24/48", t: "Letters Home (live)|Low Lamps (live)|Two Coats (live)|Harbour Tide (live)" }),
  A({ id: "fenetres", title: "Fenêtres sur cour", artistId: "les-lanternes", year: 2022, kind: "Album", genre: "Chanson", label: "Disques du Quai", country: "France", support: "CD", style: "grille", colors: ["#f2c14e", "#2a1a2e", "#b5402a", "#fff4dc"], added: "il y a 5 jours", quality: "FLAC 16/44", t: "Rez-de-chaussée|Le voisin du dessus|Lundi, linge|Fenêtres sur cour|La cage d’escalier|Boîte aux lettres|Dimanche soir|On a rendu les clés" }),
  A({ id: "feux-de-jardin", title: "Feux de jardin", artistId: "les-lanternes", year: 2018, kind: "Album", genre: "Chanson", label: "Disques du Quai", country: "France", support: "CD", style: "soleil", colors: ["#b5402a", "#f6d7a8", "#2a1a2e", "#ef8a4a"], added: "février 2026", quality: "FLAC 16/44", t: "Braises|Les chaises pliantes|Feux de jardin|Tante Odile|Juillet encore|La nappe|Minuit et quart" }),
  A({ id: "peripherique", title: "Ring Road", artistId: "oslo-motor-club", year: 2024, kind: "Album", genre: "Synthwave", label: "Nattlys", country: "Norvège", support: "Numérique", style: "bandes", colors: ["#1b1040", "#ff5b8a", "#ffb054", "#5b3fd1"], added: "la semaine dernière", quality: "FLAC 24/48", t: "Ignition|Ring Road|Sodium Lights|Tunnel 9|Passenger Side|Overpass|Motel Pool|Last Exit North|Engine Off" }),
  A({ id: "neon-fjord", title: "Neon Fjord", artistId: "oslo-motor-club", year: 2020, kind: "Album", genre: "Synthwave", label: "Nattlys", country: "Norvège", support: "Numérique", style: "vagues", colors: ["#0b132b", "#3a86ff", "#ff006e", "#8338ec"], added: "2025", quality: "MP3 320", t: "Cold Start|Neon Fjord|Chrome Weather|Ferry Lights|Polar Drive|Afterimage" }),
  A({ id: "bonnes-manieres", title: "Kitchen Light", artistId: "nora-vance", year: 2019, kind: "Album", genre: "Soul", label: "Marlowe Street", country: "États-Unis", support: "Vinyle", style: "cercles", colors: ["#5b1e2d", "#f1b9a0", "#e4573d", "#2a0d18"], added: "2025", quality: "FLAC 24/96", t: "Kitchen Light|Sunday Shoes|What You Left|Slow Elevator|Honest Hands|Tell It to the Radio|Porch|Half a Mind|Kitchen Light (reprise)" }),
  A({ id: "velours", title: "Good Company", artistId: "nora-vance", year: 2023, kind: "Album", genre: "Soul", label: "Marlowe Street", country: "États-Unis", support: "Numérique", style: "arcs", colors: ["#264653", "#e9c46a", "#e76f51", "#f4ece0"], added: "avril 2026", quality: "FLAC 24/48", t: "Good Company|Borrowed Car|Warm Side|Never Mind the Rain|Table for Two|Stay a Verse|Late Bus" }),
  A({ id: "quatre-pieces", title: "Four Rooms", artistId: "idris-calloway", year: 2004, edition: 2019, editionLabel: "Remasterisé", kind: "Album", genre: "Jazz", label: "Tern House", country: "Royaume-Uni", support: "CD", style: "blocs", colors: ["#f0e6d2", "#1d3557", "#e0a526", "#c8412c"], added: "2025", quality: "FLAC 16/44", t: "Blue Room|Green Room|Waiting Room|The Empty Room|Corridor (alternate take)" }),
  A({ id: "apres-minuit", title: "Small Hours", artistId: "idris-calloway", year: 2011, kind: "Album", genre: "Jazz", label: "Tern House", country: "Royaume-Uni", support: "CD", style: "cercles", colors: ["#14213d", "#fca311", "#e5e5e5", "#33415c"], added: "2025", quality: "FLAC 24/96", t: "Small Hours|Last Train Waltz|For Winifred|Night Bus No. 4|Ember|Closing Time" }),
  A({ id: "digues", title: "Dijken", artistId: "polder-nord", year: 2016, kind: "Album", genre: "Ambient", label: "Vlakte", country: "Pays-Bas", support: "Numérique", style: "marches", colors: ["#cfd8d3", "#8fa59c", "#4a5f58", "#22302c"], added: "2025", quality: "FLAC 24/48", t: "Gemaal|Dijken|Laagland|Mist, Ochtend|Waterlijn|Sluis" }),
  A({ id: "seuil", title: "Seuil", artistId: "petit-seisme", year: 2025, kind: "EP", genre: "Électronique", label: "Sismo", country: "France", support: "Numérique", style: "orbites", colors: ["#0d1b2a", "#7bf1c8", "#f4f1de", "#2f6f73"], added: "hier", quality: "FLAC 24/48", t: "Seuil|Réplique|Magnitude 2|Plaque|Accalmie" }),
  A({ id: "sous-sol", title: "Sous-sol", artistId: "petit-seisme", year: 2021, kind: "Album", genre: "Électronique", label: "Sismo", country: "France", support: "Numérique", style: "points", colors: ["#22223b", "#f2e9e4", "#c9ada7", "#9a8c98"], added: "2025", quality: "FLAC 16/44", t: "Sous-sol|Néon froid|Basse tension|Monte-charge|Parking -3|Ventilation|Sortie de secours" }),
  A({ id: "heures-creuses", title: "Heures creuses", artistId: "zone-tampon", year: 2023, kind: "Album", genre: "Rap", label: "Autoproduit", country: "Belgique", support: "Numérique", style: "lettre", colors: ["#e9ff5a", "#141414", "#8a8a80", "#ffffff"], added: "mai 2026", quality: "FLAC 16/44", t: "Compteur|Heures creuses|Ligne 71|Rien à déclarer|Papa conduit|Douze étages|Mauvais réseau|Facture" }),
  A({ id: "clairiere", title: "Clearing", artistId: "kestrel-fern", year: 2015, kind: "Album", genre: "Folk", label: "Birchbark", country: "Canada", support: "Vinyle", style: "triangles", colors: ["#2c4a3b", "#dfe3c3", "#8ab17d", "#e9a15b"], added: "2025", quality: "FLAC 24/96", t: "Clearing|Fox Path|Cedar Smoke|Sister Creek|Long Shadows|Snowmelt|Home by Dark" }),
  A({ id: "derniere-piste", title: "Last Dance Machine", artistId: "velvet-arcade", year: 2009, edition: 2024, editionLabel: "Édition 15 ans", kind: "Album", genre: "Disco", label: "Notte", country: "Italie", support: "Vinyle", style: "points", colors: ["#3a0ca3", "#f72585", "#ffd6e8", "#4cc9f0"], added: "juin 2026", quality: "FLAC 24/48", t: "Mirrorball|Last Dance Machine|Coat Check|Give Me the Floor|Taxi, Taxi|Riviera 79|Lights Up" }),
  A({ id: "miel", title: "Honey, Slowly", artistId: "mira-okafor", year: 2024, kind: "Album", genre: "R&B", label: "Palm & Glass", country: "Nigéria", support: "Numérique", style: "arcs", colors: ["#f3722c", "#fbe5c8", "#7a1f3d", "#f9c74f"], added: "il y a 3 semaines", quality: "FLAC 24/48", t: "Honey, Slowly|Voice Note|Soft Launch|Okay, Again|Third Date|Lagos at Six|Unsaid|Goodnight, Properly" }),
  A({ id: "sirenes", title: "Sirènes d’hiver", artistId: "saint-brume", year: 2012, kind: "Album", genre: "Rock", label: "Tôle", country: "France", support: "CD", style: "grille", colors: ["#c9ccd1", "#23262b", "#7d8590", "#d64045"], added: "2025", quality: "MP3 V0", t: "Quai n° 6|Sirènes d’hiver|La grue|Tôle ondulée|Vent d’est|Les hangars|Débrayage" }),
  A({ id: "bord-de-mer", title: "Postcard Weather", artistId: "tamsin-reed", year: 2025, kind: "Album", genre: "Pop", label: "Sunroom", country: "Australie", support: "Numérique", style: "soleil", colors: ["#7fb7be", "#fff3e2", "#ee6c4d", "#293241"], added: "aujourd’hui", quality: "FLAC 24/48", t: "Postcard Weather|Second Swim|Sunroom|Read Receipt|Cousins|Paper Fan|Forecast|Wish You Were" }),
  A({ id: "second-bain", title: "Second Swim", artistId: "tamsin-reed", year: 2024, kind: "Single", genre: "Pop", label: "Sunroom", country: "Australie", support: "Numérique", style: "vagues", colors: ["#f6bd60", "#f7ede2", "#f28482", "#84a59d"], added: "2025", quality: "FLAC 24/48", t: "Second Swim|Second Swim (acoustique)" }),
  A({ id: "marbre", title: "Pièces pour un hall", artistId: "ensemble-carrare", year: 1994, kind: "Album", genre: "Classique", label: "Lapis", country: "Suisse", support: "CD", style: "blocs", colors: ["#ede7dd", "#b39b7d", "#6b5b4b", "#2f2a25"], added: "2025", quality: "FLAC 16/44", t: "I. Entrée|II. Colonnes|III. Galerie nord|IV. Lumière de dix heures|V. Départs" }),
]

const hash = (s: string) => { let h = 2166136261; for (const c of s) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619) } h ^= h >>> 16; h = Math.imul(h, 2246822507); h ^= h >>> 13; h = Math.imul(h, 3266489909); return (h ^ (h >>> 16)) >>> 0 }
export const rnd = (s: string, n: number) => (hash(s) >>> 5) % n
const keys = ["do majeur", "la mineur", "sol majeur", "mi mineur", "ré majeur", "si mineur", "fa majeur", "ré mineur", "si♭ majeur"]
const lasts = ["aujourd’hui", "hier", "il y a 3 jours", "la semaine dernière", "il y a 2 semaines", "le mois dernier", "en octobre", "en août", "au printemps", "jamais"]

export const tracks: Track[] = albums.flatMap((al) =>
  al.tracks.map((title, i) => {
    const id = `${al.id}-${i + 1}`
    const last = id === "maree-haute-1" ? "aujourd’hui" : lasts[rnd(id + "l", lasts.length)]
    const duration = al.genre === "Ambient" || al.genre === "Jazz" ? 300 + rnd(id, 260) : 158 + rnd(id, 140)
    return {
      id, title, albumId: al.id, artistId: al.artistId, n: i + 1, disc: 1, duration,
      feat: id === "miel-5" ? "nora-vance" : id === "peripherique-5" ? "tamsin-reed" : undefined,
      plays: last === "jamais" ? 0 : 1 + rnd(id + "p", 74), last,
      bpm: 68 + rnd(id + "b", 78), key: keys[rnd(id + "k", keys.length)], quality: al.quality,
      size: Math.round(duration * (al.quality.startsWith("MP3") ? 0.04 : al.quality.includes("96") ? 0.3 : 0.11)),
    }
  }),
)

const by = <T extends { id: string }>(xs: T[]) => new Map(xs.map((x) => [x.id, x]))
const trackMap = by(tracks), albumMap = by(albums), artistMap = by(artists)
export const track = (id: string) => trackMap.get(id)!
export const album = (id: string) => albumMap.get(id)!
export const artist = (id: string) => artistMap.get(id)!
export const albumTracks = (id: string) => tracks.filter((t) => t.albumId === id)
export const artistAlbums = (id: string) => albums.filter((a) => a.artistId === id).sort((a, b) => b.year - a.year)
export const artistTracks = (id: string) => tracks.filter((t) => t.artistId === id || t.feat === id)
export const genres = [...new Set(albums.map((a) => a.genre))].sort((a, b) => a.localeCompare(b, "fr"))
export const slug = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")

export const people = [
  { id: "elin-marsh", name: "Elin Marsh", what: "Productrice, ingénieure du son" },
  { id: "joss-adeyemi", name: "Joss Adeyemi", what: "Batteur" },
  { id: "camille-ferrand", name: "Camille Ferrand", what: "Autrice, compositrice" },
  { id: "piet-van-loon", name: "Piet van Loon", what: "Mixage" },
  { id: "rosa-tellier", name: "Rosa Tellier", what: "Violoncelle, arrangements" },
  { id: "dan-okoro", name: "Dan Okoro", what: "Basse" },
]
export const person = (id: string) => people.find((p) => p.id === id)
export const credits = (t: Track): Credit[] => {
  const p = (k: string) => people[rnd(t.albumId + k, people.length)].id
  return [
    { role: "Écrit par", people: [...new Set([p("a"), p("b")])] },
    { role: "Produit par", people: [p("c")] },
    { role: "Mixage", people: [p("d")] },
    { role: "Batterie", people: ["joss-adeyemi"] },
    { role: "Violoncelle", people: rnd(t.id, 3) === 0 ? ["rosa-tellier"] : [] },
  ].filter((c) => c.people.length)
}

/* Words written for this prototype. `s` is the second each line starts on. */
export const lyrics: { s: number; line: string }[] = [
  { s: 0, line: "" }, { s: 9, line: "Low lamps along the harbour wall" }, { s: 15, line: "The ferry’s late, the tide is small" },
  { s: 22, line: "You said you’d write, you never did" }, { s: 29, line: "I found your glove beneath the lid" }, { s: 37, line: "" },
  { s: 41, line: "So leave a light, leave it low" }, { s: 47, line: "There’s only one way boats can go" }, { s: 54, line: "And if the water keeps your name" },
  { s: 61, line: "I’ll row it back to you again" }, { s: 69, line: "" }, { s: 78, line: "The kettle sings to no one here" },
  { s: 85, line: "The clock has kept another year" }, { s: 92, line: "I’ve learned the knots, I’ve learned the rain" }, { s: 100, line: "I’ve learned to say it’s not the same" },
  { s: 109, line: "So leave a light, leave it low" }, { s: 115, line: "There’s only one way boats can go" }, { s: 122, line: "And if the water keeps your name" }, { s: 130, line: "I’ll row it back to you again" },
]

const pick = (n: number, seed: string, from = tracks) => [...from].sort((a, b) => hash(a.id + seed) - hash(b.id + seed)).slice(0, n).map((t) => t.id)
const genre = (...g: string[]) => tracks.filter((t) => g.includes(album(t.albumId).genre))

export type Playlist = { id: string; name: string; desc?: string; folder?: string; auto?: string; linked?: string; updated: string; trackIds: string[]; downloaded?: boolean; missing?: string[] }
export const playlistsSeed: Playlist[] = [
  { id: "matins-lents", name: "Matins lents", desc: "Café, fenêtre ouverte, personne ne parle.", folder: "Maison", updated: "hier", trackIds: pick(18, "matin", genre("Folk", "Ambient", "Jazz", "Soul")), downloaded: true },
  { id: "cuisine", name: "Cuisine du dimanche", folder: "Maison", updated: "il y a 4 jours", trackIds: pick(24, "cuisine", genre("Soul", "Disco", "R&B", "Chanson")) },
  { id: "route", name: "Longue route", desc: "Deux heures minimum, de nuit de préférence.", updated: "la semaine dernière", trackIds: pick(26, "route", genre("Synthwave", "Rock", "Électronique")), downloaded: true },
  { id: "travail", name: "Travail, sans paroles", updated: "il y a 2 semaines", trackIds: pick(16, "travail", genre("Ambient", "Classique", "Jazz", "Électronique")) },
  { id: "jamais-ecoutes", name: "Ajoutés cette année, jamais écoutés", auto: "3 règles", updated: "se met à jour seule", trackIds: tracks.filter((t) => t.plays === 0).map((t) => t.id) },
  { id: "decouvertes-video", name: "Repérés en vidéo", linked: "Playlist YouTube", updated: "synchronisée il y a 2 h", trackIds: pick(9, "video"), missing: ["Glass Orchard, Tin Season", "Halden, Côte à côte"] },
]
export const mixes = [
  { id: "perso", name: "Ton mix", why: "Tes favoris, ce que tu connais, et quelques morceaux jamais lancés.", style: "arcs" as Style, colors: ["#2a0f1b", "#fb749f", "#ece5d8", "#7d2c4a"], trackIds: pick(30, "perso") },
  { id: "redecouverte", name: "Redécouvertes", why: "Ce que tu écoutais beaucoup et que tu n’as pas relancé depuis des mois.", style: "cercles" as Style, colors: ["#1d2b26", "#9ccfb0", "#ece5d8", "#3f6b57"], trackIds: pick(25, "redec") },
  { id: "folk", name: "Mix folk", why: "Autour de Hugo Quill et de Kestrel & Fern.", style: "vagues" as Style, colors: ["#23303b", "#8cb3cf", "#ece5d8", "#44647d"], trackIds: pick(25, "folk", genre("Folk", "Soul", "Jazz")) },
  { id: "nuit", name: "Mix de nuit", why: "Ce que tu lances après 22 h.", style: "orbites" as Style, colors: ["#17162b", "#a99cf0", "#ece5d8", "#4a4488"], trackIds: pick(25, "nuit", genre("Synthwave", "Électronique", "Ambient", "R&B")) },
  { id: "energie", name: "Mix rapide", why: "Plus de 120 battements par minute.", style: "bandes" as Style, colors: ["#33200c", "#f3a04b", "#ece5d8", "#8a5420"], trackIds: pick(25, "vite", genre("Disco", "Synthwave", "Rap", "Rock", "Électronique")) },
]

const day = (day: string, rows: string[]) => ({ day, rows: rows.map((r) => { const [at, id, from, device, end] = r.split("|"); return { at, id, from, device, end: end ?? "écouté en entier" } }) })
export const history = [
  day("Aujourd’hui", ["18:42|maree-haute-1|Harbour Tide Sessions|PC du bureau", "18:37|clairiere-2|Mix folk|PC du bureau", "18:33|bonnes-manieres-4|Mix folk|PC du bureau", "12:51|quatre-pieces-5|Mix folk|Portable|passé après 0:21", "12:47|encre-et-sel-2|Mix folk|Portable", "08:12|seuil-1|Recherche|Ce navigateur"]),
  day("Hier", ["22:58|sous-sol-3|Mix de nuit|PC du bureau", "22:51|neon-fjord-2|Mix de nuit|PC du bureau", "22:46|miel-6|Mix de nuit|PC du bureau|coupé, réseau perdu", "22:41|digues-4|Mix de nuit|PC du bureau", "19:10|velours-3|Matins lents|Portable", "19:05|apres-minuit-1|Matins lents|Portable", "07:56|fenetres-7|Fenêtres sur cour|Portable"]),
  day("Lundi 21 décembre", ["21:20|peripherique-2|Longue route|Portable", "21:15|sirenes-2|Longue route|Portable", "21:11|peripherique-8|Longue route|Portable", "21:06|sous-sol-5|Longue route|Portable", "21:02|sirenes-7|Longue route|Portable"]),
]
