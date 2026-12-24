/* Everything here is invented: no real artist, album, person, place or listening history.
 * A few albums are written by hand, the rest of the 40,000 tracks is made from words, always the same. */
const hash = (s) => { let h = 2166136261; s = String(s); for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) } h ^= h >>> 16; h = Math.imul(h, 2246822507); h ^= h >>> 13; h = Math.imul(h, 3266489909); return (h ^ (h >>> 16)) >>> 0 }
const rnd = (s, n) => (hash(s) >>> 5) % n

const TOTAL = 40000
const artists = [
  ["hugo-quill", "Hugo Quill", "Folk", "Irlande", 2009, "vagues", "#1f3b4d #e8c37a #d9e4e8 #5a8ca6", "Hugo Quill écrit des chansons de port et de pluie, souvent enregistrées en une prise, avec une guitare et un harmonium. Après deux albums faits seul, il s’entoure du trio qui l’accompagne encore sur scène."],
  ["les-lanternes", "Les Lanternes", "Chanson", "France", 2014, "soleil", "#b5402a #f6d7a8 #2a1a2e #ef8a4a", "Un quatuor. Des refrains à plusieurs voix, une section de cuivres et des textes qui parlent de voisins."],
  ["oslo-motor-club", "Oslo Motor Club", "Synthwave", "Norvège", 2016, "bandes", "#1b1040 #ff5b8a #ffb054 #5b3fd1"],
  ["nora-vance", "Nora Vance", "Soul", "États-Unis", 2011, "cercles", "#5b1e2d #f1b9a0 #e4573d #2a0d18"],
  ["idris-calloway", "Idris Calloway Quartet", "Jazz", "Royaume-Uni", 1998, "blocs", "#f0e6d2 #1d3557 #e0a526 #c8412c"],
  ["polder-nord", "Polder Nord", "Ambient", "Pays-Bas", 2012, "marches", "#cfd8d3 #8fa59c #4a5f58 #22302c"],
  ["petit-seisme", "Petit Séisme", "Électronique", "France", 2018, "orbites", "#0d1b2a #7bf1c8 #f4f1de #2f6f73"],
  ["zone-tampon", "Zone Tampon", "Rap", "Belgique", 2015, "lettre", "#e9ff5a #141414 #8a8a80 #ffffff"],
  ["kestrel-fern", "Kestrel & Fern", "Folk", "Canada", 2010, "triangles", "#2c4a3b #dfe3c3 #8ab17d #e9a15b"],
  ["velvet-arcade", "Velvet Arcade", "Disco", "Italie", 2007, "points", "#3a0ca3 #f72585 #ffd6e8 #4cc9f0"],
  ["mira-okafor", "Mira Okafor", "R&B", "Nigéria", 2017, "arcs", "#f3722c #fbe5c8 #7a1f3d #f9c74f"],
  ["saint-brume", "Saint-Brume", "Rock", "France", 2005, "grille", "#c9ccd1 #23262b #7d8590 #d64045"],
  ["tamsin-reed", "Tamsin Reed", "Pop", "Australie", 2019, "soleil", "#7fb7be #fff3e2 #ee6c4d #293241"],
  ["ensemble-carrare", "Ensemble Carrare", "Classique", "Suisse", 1986, "arcs", "#ede7dd #b39b7d #6b5b4b #2f2a25"],
].map(([id, name, genre, country, since, style, colors, bio]) => ({ id, name, genre, country, since, style, colors: colors.split(" "), bio, albums: [] }))

const albums = [], tracks = []
const LASTS = ["aujourd’hui", "hier", "il y a 3 jours", "la semaine dernière", "il y a 2 semaines", "le mois dernier", "en octobre", "en août", "au printemps", "jamais"]
const artistMap = new Map(artists.map((a) => [a.id, a])), albumMap = new Map()
const addAlbum = (al, titles) => {
  const ar = artistMap.get(al.artistId)
  al.ids = titles.map((title, i) => {
    const id = tracks.length, key = al.id + i, last = rnd(key + "l", 10)
    const slow = al.genre === "Ambient" || al.genre === "Jazz" || al.genre === "Classique"
    tracks.push({ id, title, al, ar, n: i + 1, dur: slow ? 280 + rnd(key, 260) : 150 + rnd(key, 150), last, plays: last === 9 ? 0 : 1 + rnd(key + "p", 74) })
    return id
  })
  al.ar = ar; albums.push(al); albumMap.set(al.id, al); ar.albums.push(al)
}
const H = (id, title, artistId, year, kind, genre, label, style, colors, added, quality, t, down) => addAlbum({ id, title, artistId, year, kind, genre, label, style, colors: colors.split(" "), added, quality, down: !!down }, t.split("|"))
H("maree-haute", "Harbour Tide Sessions", "hugo-quill", 2021, "Album", "Folk", "Lowlight Records", "vagues", "#1f3b4d #e8c37a #d9e4e8 #5a8ca6", "il y a 2 jours", "FLAC 24/96", "Low Lamps|The Ferryman’s Hour|Salt on the Sill|Two Coats|Harbour Tide|Lantern Street|A Room Over the Water|Slack Water|Morning Boats", 1)
H("bord-de-mer", "Postcard Weather", "tamsin-reed", 2025, "Album", "Pop", "Sunroom", "soleil", "#7fb7be #fff3e2 #ee6c4d #293241", "aujourd’hui", "FLAC 24/48", "Postcard Weather|Second Swim|Sunroom|Read Receipt|Cousins|Paper Fan|Forecast|Wish You Were")
H("seuil", "Seuil", "petit-seisme", 2025, "EP", "Électronique", "Sismo", "orbites", "#0d1b2a #7bf1c8 #f4f1de #2f6f73", "hier", "FLAC 24/48", "Seuil|Réplique|Magnitude 2|Plaque|Accalmie")
H("fenetres", "Fenêtres sur cour", "les-lanternes", 2022, "Album", "Chanson", "Disques du Quai", "grille", "#f2c14e #2a1a2e #b5402a #fff4dc", "il y a 5 jours", "FLAC 16/44", "Rez-de-chaussée|Le voisin du dessus|Lundi, linge|Fenêtres sur cour|La cage d’escalier|Boîte aux lettres|Dimanche soir|On a rendu les clés")
H("peripherique", "Ring Road", "oslo-motor-club", 2024, "Album", "Synthwave", "Nattlys", "bandes", "#1b1040 #ff5b8a #ffb054 #5b3fd1", "la semaine dernière", "FLAC 24/48", "Ignition|Ring Road|Sodium Lights|Tunnel 9|Passenger Side|Overpass|Motel Pool|Last Exit North|Engine Off", 1)
H("miel", "Honey, Slowly", "mira-okafor", 2024, "Album", "R&B", "Palm & Glass", "arcs", "#f3722c #fbe5c8 #7a1f3d #f9c74f", "il y a 3 semaines", "FLAC 24/48", "Honey, Slowly|Voice Note|Soft Launch|Okay, Again|Third Date|Six O’Clock Heat|Unsaid|Goodnight, Properly")
H("derniere-piste", "Last Dance Machine", "velvet-arcade", 2009, "Album", "Disco", "Notte", "points", "#3a0ca3 #f72585 #ffd6e8 #4cc9f0", "en juin", "FLAC 24/48", "Mirrorball|Last Dance Machine|Coat Check|Give Me the Floor|Taxi, Taxi|Riviera 79|Lights Up")
H("heures-creuses", "Heures creuses", "zone-tampon", 2023, "Album", "Rap", "Autoproduit", "lettre", "#e9ff5a #141414 #8a8a80 #ffffff", "en mai", "FLAC 16/44", "Compteur|Heures creuses|Ligne 71|Rien à déclarer|Papa conduit|Douze étages|Mauvais réseau|Facture")
H("velours", "Good Company", "nora-vance", 2023, "Album", "Soul", "Marlowe Street", "arcs", "#264653 #e9c46a #e76f51 #f4ece0", "en avril", "FLAC 24/48", "Good Company|Borrowed Car|Warm Side|Never Mind the Rain|Table for Two|Stay a Verse|Late Bus", 1)
H("encre-et-sel", "Ink & Salt", "hugo-quill", 2017, "Album", "Folk", "Lowlight Records", "marches", "#efe6d6 #c96f4a #40566b #1c2733", "en mars", "FLAC 16/44", "Letters Home|Ink & Salt|The Long Pier|Copper Rain|Dove Lane|Night Post|Undertow", 1)
H("feux-de-jardin", "Feux de jardin", "les-lanternes", 2018, "Album", "Chanson", "Disques du Quai", "soleil", "#b5402a #f6d7a8 #2a1a2e #ef8a4a", "en février", "FLAC 16/44", "Braises|Les chaises pliantes|Feux de jardin|Tante Odile|Juillet encore|La nappe|Minuit et quart")
H("live-au-phare", "Live at the Old Lighthouse", "hugo-quill", 2023, "Live", "Folk", "Lowlight Records", "orbites", "#101820 #f2aa4c #f3ead7 #2f4858", "en janvier", "FLAC 24/48", "Letters Home (live)|Low Lamps (live)|Two Coats (live)|Harbour Tide (live)")
H("bonnes-manieres", "Kitchen Light", "nora-vance", 2019, "Album", "Soul", "Marlowe Street", "cercles", "#5b1e2d #f1b9a0 #e4573d #2a0d18", "en 2025", "FLAC 24/96", "Kitchen Light|Sunday Shoes|What You Left|Slow Elevator|Honest Hands|Tell It to the Radio|Porch|Half a Mind|Kitchen Light (reprise)", 1)
H("neon-fjord", "Neon Fjord", "oslo-motor-club", 2020, "Album", "Synthwave", "Nattlys", "vagues", "#0b132b #3a86ff #ff006e #8338ec", "en 2025", "MP3 320", "Cold Start|Neon Fjord|Chrome Weather|Ferry Lights|Polar Drive|Afterimage")
H("quatre-pieces", "Four Rooms", "idris-calloway", 2004, "Album", "Jazz", "Tern House", "blocs", "#f0e6d2 #1d3557 #e0a526 #c8412c", "en 2025", "FLAC 16/44", "Blue Room|Green Room|Waiting Room|The Empty Room|Corridor (alternate take)", 1)
H("apres-minuit", "Small Hours", "idris-calloway", 2011, "Album", "Jazz", "Tern House", "cercles", "#14213d #fca311 #e5e5e5 #33415c", "en 2025", "FLAC 24/96", "Small Hours|Last Train Waltz|For Winifred|Night Bus No. 4|Ember|Closing Time")
H("digues", "Dijken", "polder-nord", 2016, "Album", "Ambient", "Vlakte", "marches", "#cfd8d3 #8fa59c #4a5f58 #22302c", "en 2025", "FLAC 24/48", "Gemaal|Dijken|Laagland|Mist, Ochtend|Waterlijn|Sluis")
H("sous-sol", "Sous-sol", "petit-seisme", 2021, "Album", "Électronique", "Sismo", "points", "#22223b #f2e9e4 #c9ada7 #9a8c98", "en 2025", "FLAC 16/44", "Sous-sol|Néon froid|Basse tension|Monte-charge|Parking -3|Ventilation|Sortie de secours")
H("clairiere", "Clearing", "kestrel-fern", 2015, "Album", "Folk", "Birchbark", "triangles", "#2c4a3b #dfe3c3 #8ab17d #e9a15b", "en 2025", "FLAC 24/96", "Clearing|Fox Path|Cedar Smoke|Sister Creek|Long Shadows|Snowmelt|Home by Dark", 1)
H("sirenes", "Sirènes d’hiver", "saint-brume", 2012, "Album", "Rock", "Tôle", "grille", "#c9ccd1 #23262b #7d8590 #d64045", "en 2025", "MP3 V0", "Quai n° 6|Sirènes d’hiver|La grue|Tôle ondulée|Vent d’est|Les hangars|Débrayage")
H("second-bain", "Second Swim", "tamsin-reed", 2024, "Single", "Pop", "Sunroom", "vagues", "#f6bd60 #f7ede2 #f28482 #84a59d", "en 2025", "FLAC 24/48", "Second Swim|Second Swim (acoustique)")
H("marbre", "Pièces pour un hall", "ensemble-carrare", 1994, "Album", "Classique", "Lapis", "blocs", "#ede7dd #b39b7d #6b5b4b #2f2a25", "en 2025", "FLAC 16/44", "I. Entrée|II. Colonnes|III. Galerie nord|IV. Lumière de dix heures|V. Départs")

/* The rest of the library, from words. */
{
  const w = (s) => s.split(" ")
  const adj = w("Copper Quiet Paper Northern Slow Amber Hollow Second Winter Silver Borrowed Distant Velvet Crooked Salted Early Broken Marble Hidden Saffron Restless Painted Narrow Golden Drowsy Electric Wooden Faded Tidal Lunar")
  const noun = w("Harbour Lantern Orchard Signal Meadow Staircase Compass Balcony Engine Garden Mirror Ferry Chimney Satellite Window Tunnel Lighthouse Kettle Avenue Feather Platform Marsh Cinema Elevator Ribbon Quarry Parade Atlas Summit Pavement")
  const nom = w("Rivage Verger Balcon Quai Manège Phare Grenier Canal Sentier Moteur Refuge Tunnel Jardin Couloir Pavillon Boulevard Marécage Télésiège Lavoir Belvédère")
  const suite = ["d’hiver", "sans fin", "du matin", "de papier", "oublié", "en couleur", "sous la pluie", "du nord", "de minuit", "à louer", "de verre", "ordinaire", "imaginaire", "en travaux"]
  const first = w("Alma Bastien Cléo Dario Edda Farid Gwen Hanne Ilan Jorun Kaya Loris Maëlle Nils Odessa Pavel Quitterie Runa Solveig Teodor Ulla Vasco Wanda Yseult Zeno")
  const last = w("Averdal Brindille Castellane Dorval Eskelund Fennimore Grandval Hollis Ingram Jacquemot Kestler Lindqvard Morrigale Nordhavn Ombrage Penhallow Quennell Rosemond Stavanger Tournelle Underhay Valcourt Westerby Yarrowby Zelinka")
  const styles = ["arcs", "soleil", "blocs", "vagues", "cercles", "points", "triangles", "bandes", "lettre", "orbites", "marches", "grille"]
  const pals = ["#1f3b4d #e8c37a #d9e4e8 #5a8ca6", "#b5402a #f6d7a8 #2a1a2e #ef8a4a", "#1b1040 #ff5b8a #ffb054 #5b3fd1", "#5b1e2d #f1b9a0 #e4573d #2a0d18", "#f0e6d2 #1d3557 #e0a526 #c8412c", "#cfd8d3 #8fa59c #4a5f58 #22302c", "#0d1b2a #7bf1c8 #f4f1de #2f6f73", "#2c4a3b #dfe3c3 #8ab17d #e9a15b", "#f3722c #fbe5c8 #7a1f3d #f9c74f", "#c9ccd1 #23262b #7d8590 #d64045", "#7fb7be #fff3e2 #ee6c4d #293241", "#ede7dd #b39b7d #6b5b4b #2f2a25", "#264653 #e9c46a #e76f51 #f4ece0", "#22223b #f2e9e4 #c9ada7 #9a8c98", "#17324a #8ecae6 #ffb703 #fb8500", "#3d2645 #f0c987 #da627d #a53860", "#f4e9cd #468189 #77aca2 #031926", "#0f3d3e #e2dcc8 #f1f1f1 #c06014", "#fefae0 #606c38 #dda15e #283618", "#2b2d42 #ef233c #edf2f4 #8d99ae"]
  const genres = ["Folk", "Chanson", "Synthwave", "Soul", "Jazz", "Ambient", "Électronique", "Rap", "Disco", "R&B", "Rock", "Pop", "Classique"]
  const lands = ["France", "Belgique", "Suisse", "Canada", "Irlande", "Norvège", "Italie", "Portugal", "Japon", "Sénégal", "Chili", "Danemark"]
  const pick = (xs, k) => xs[rnd(k, xs.length)], seen = new Set(artists.map((a) => a.name))
  const verb = w("Leaving Painting Following Counting Closing Borrowing Naming Crossing Mending Waiting-for Folding Chasing"), verbe = ["Quitter", "Repeindre", "Attendre", "Traverser", "Oublier", "Réparer", "Longer", "Rouvrir", "Dessiner", "Garder"], les = ["le rivage", "la grue", "les volets", "le quai", "la véranda", "les rames", "le verger", "la digue", "le manège", "les tuiles", "la remise", "le canal"], quand = ["en hiver", "avant midi", "à deux", "sans bruit", "un dimanche", "par la gauche", "au retour", "de mémoire", "pour rire", "encore une fois"]
  const many = (x) => (/[^aeiou]y$/.test(x) ? x.slice(0, -1) + "ies" : /s[hs]$/.test(x) ? x + "es" : x + "s")
  const title = (k) => { const p = rnd(k + "?", 12), n = (x) => pick(noun, k + x), a = (x) => pick(adj, k + x); return p < 2 ? `${a("a")} ${n("n")} in the ${n("m")}` : p === 2 ? `The ${n("n")} and the ${a("a")} ${n("m")}` : p === 3 ? `${a("a")} ${n("n")}` : p === 4 ? `${n("n")} No. ${1 + rnd(k + "o", 90)}` : p < 7 ? `${pick(verb, k + "v").replace("-", " ")} the ${a("a")} ${n("n")}` : p === 7 ? `${n("n")}, ${n("m")}` : p === 8 ? `${pick(nom, k + "n")} ${pick(suite, k + "s")}` : p === 9 ? `${pick(nom, k + "n")} ${pick(suite, k + "s")}, ${pick(quand, k + "q")}` : `${pick(verbe, k + "v")} ${pick(les, k + "l")} ${pick(quand, k + "q")}` }
  const added = ["en 2025", "en 2024", "en 2023", "en 2022"]
  for (let i = 0; tracks.length < TOTAL; i++) {
    const k = "g" + i, p = rnd(k, 4)
    let name = p === 0 ? `${pick(adj, k + "a")} ${many(pick(noun, k + "n"))}` : p === 1 ? `Les ${pick(nom, k + "n").replace("Canal", "Canau")}s`.replace("aus", "aux") : p === 2 ? `${pick(noun, k + "n")} & ${pick(adj, k + "m")}` : `${pick(first, k + "f")} ${pick(last, k + "l")}`
    if (seen.has(name)) name = `${pick(first, k + "f")} ${pick(last, k + "l")}`
    if (seen.has(name)) name = `${pick(first, k + "f2")} & ${pick(adj, k + "l")} ${many(pick(noun, k + "n"))}`
    if (seen.has(name)) continue
    seen.add(name)
    const genre = pick(genres, k + "g"), a = { id: k, name, genre, country: pick(lands, k + "c"), since: 1972 + rnd(k + "y", 50), style: pick(styles, k + "s"), colors: pick(pals, k + "p").split(" "), albums: [] }
    artists.push(a); artistMap.set(k, a)
    for (let j = 0, m = 1 + rnd(k + "m", 6); j < m && tracks.length < TOTAL; j++) {
      const q = k + "-" + j, kind = ["Album", "Album", "Album", "Album", "EP", "Single", "Live"][rnd(q + "k", 7)], n = Math.min(TOTAL - tracks.length, kind === "Single" ? 2 : kind === "EP" ? 5 : 9 + rnd(q + "t", 8))
      addAlbum({ id: q, title: title(q), artistId: k, year: Math.min(2026, a.since + rnd(q + "y", 30)), kind, genre, label: pick(noun, q + "b") + " Records", style: pick(styles, q + "s"), colors: pick(pals, q + "p").split(" "), added: pick(added, q + "d"), quality: ["FLAC 16/44", "FLAC 24/48", "FLAC 24/96", "MP3 320"][rnd(q + "q", 4)], down: rnd(q + "w", 36) === 0 }, Array.from({ length: n }, (_, z) => title(q + "." + z)))
    }
  }
}
const genres = [...new Set(albums.map((a) => a.genre))].sort((a, b) => a.localeCompare(b, "fr"))
const track = (id) => tracks[id], album = (id) => albumMap.get(id), artist = (id) => artistMap.get(id)
const artistTracks = (a) => a.albums.flatMap((x) => x.ids)
const near = tracks.slice(0, 147) // the hand-written ones, for what is seen first

const pickIds = (n, seed, ...g) => near.filter((t) => !g.length || g.includes(t.al.genre)).map((t) => t.id).sort((a, b) => hash(a + seed) - hash(b + seed)).slice(0, n)
const mixes = [
  { id: "perso", name: "Ton mix", why: "Tes favoris, ce que tu connais, et quelques morceaux jamais lancés.", style: "arcs", colors: ["#2a0f1b", "#fb749f", "#ece5d8", "#7d2c4a"], ids: pickIds(30, "perso") },
  { id: "redecouverte", name: "Redécouvertes", why: "Ce que tu écoutais beaucoup et que tu n’as pas relancé depuis des mois.", style: "cercles", colors: ["#1d2b26", "#9ccfb0", "#ece5d8", "#3f6b57"], ids: pickIds(25, "redec") },
  { id: "folk", name: "Mix folk", why: "Autour de Hugo Quill et de Kestrel & Fern.", style: "vagues", colors: ["#23303b", "#8cb3cf", "#ece5d8", "#44647d"], ids: pickIds(25, "folk", "Folk", "Soul", "Jazz") },
  { id: "nuit", name: "Mix de nuit", why: "Ce que tu lances après 22 h.", style: "orbites", colors: ["#17162b", "#a99cf0", "#ece5d8", "#4a4488"], ids: pickIds(25, "nuit", "Synthwave", "Électronique", "Ambient", "R&B") },
  { id: "energie", name: "Mix rapide", why: "Plus de 120 battements par minute.", style: "bandes", colors: ["#33200c", "#f3a04b", "#ece5d8", "#8a5420"], ids: pickIds(25, "vite", "Disco", "Synthwave", "Rap", "Rock", "Électronique") },
]
const playlistsSeed = [
  { id: "matins-lents", name: "Matins lents", desc: "Café, fenêtre ouverte, personne ne parle.", ids: pickIds(18, "matin", "Folk", "Ambient", "Jazz", "Soul"), updated: "hier" },
  { id: "cuisine", name: "Cuisine du dimanche", ids: pickIds(24, "cuisine", "Soul", "Disco", "R&B", "Chanson"), updated: "il y a 4 jours" },
  { id: "route", name: "Longue route", desc: "Deux heures minimum, de nuit de préférence.", ids: pickIds(26, "route", "Synthwave", "Rock", "Électronique"), updated: "la semaine dernière" },
  { id: "travail", name: "Travail, sans paroles", ids: pickIds(16, "travail", "Ambient", "Classique", "Jazz", "Électronique"), updated: "il y a 2 semaines" },
  { id: "grande", name: "Tout ce qui tourne bien", desc: "Une très longue playlist.", ids: Array.from({ length: 1240 }, (_, i) => rnd("big" + i, TOTAL)), updated: "le mois dernier" },
]
const people = ["Elin Marsh", "Joss Adeyemi", "Camille Ferrand", "Piet van Loon", "Rosa Tellier", "Dan Okoro"]
const credits = (t) => { const p = (k) => people[rnd(t.al.id + k, people.length)]; return [["Écrit par", [...new Set([p("a"), p("b")])]], ["Produit par", [p("c")]], ["Mixage", [p("d")]], ["Batterie", [people[1]]], ["Label", [t.al.label]]] }
/* Words written for the prototypes: the second each line starts on, then the line. */
const lyrics = [[0, ""], [9, "Low lamps along the harbour wall"], [15, "The ferry’s late, the tide is small"], [22, "You said you’d write, you never did"], [29, "I found your glove beneath the lid"], [37, ""], [41, "So leave a light, leave it low"], [47, "There’s only one way boats can go"], [54, "And if the water keeps your name"], [61, "I’ll row it back to you again"], [69, ""], [78, "The kettle sings to no one here"], [85, "The clock has kept another year"], [92, "I’ve learned the knots, I’ve learned the rain"], [100, "I’ve learned to say it’s not the same"], [108, ""], [109, "So leave a light, leave it low"], [115, "There’s only one way boats can go"], [122, "And if the water keeps your name"], [130, "I’ll row it back to you again"]]

const LONG = ["Concerto pour deux fenêtres ouvertes, un ventilateur et la voisine du troisième (version longue, enregistrée en public un soir de grand vent)", "Donaudampfschifffahrtsgesellschaftskapitänsmützenabzeichenverleihungsurkunde", "The Very Long Goodbye We Said Twice Because the Train Was Late (feat. Everyone on Platform 9)", "L’Orchestre philharmonique et amical des employés de la compagnie des tramways réunis"]

const norm = (s) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f’']/g, "")
const num = (n) => Math.round(n).toLocaleString("fr-FR").replace(/\u202f/g, "\u00a0")
const plural = (n, one, many = one + "s") => `${num(n)} ${n > 1 ? many : one}`
const songs = (n) => plural(n, "morceau", "morceaux")
const mmss = (s) => { s = Math.max(0, Math.floor(s)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}` }
const long = (s) => { const h = Math.floor(s / 3600), m = Math.round((s % 3600) / 60); return h ? `${num(h)} h ${String(m).padStart(2, "0")}` : `${Math.max(1, m)} min` }
const secs = (ids) => { let n = 0; for (const x of ids) n += tracks[x].dur; return n }
const mega = (t) => t.dur * (t.al.quality.startsWith("MP3") ? 0.04 : t.al.quality.includes("96") ? 0.3 : 0.11)
const weigh = (ids) => { let n = 0; for (const x of ids) n += mega(tracks[x]); return n }
const size = (n) => (n >= 1000 ? (n / 1000).toFixed(1).replace(".", ",") + " Go" : Math.round(n) + " Mo")

/* Invented levels of a track, as the server gives them: 400 numbers, always the same. */
const LEVELS = 400, kept = new Map()
const levels = (id) => {
  let l = kept.get(id)
  if (l) return l
  const parts = 5 + rnd(id + "parts", 4), loud = Array.from({ length: parts }, (_, i) => 0.3 + rnd(`${id}s${i}`, 70) / 100), beat = 5 + rnd(id + "beat", 6)
  l = Float32Array.from({ length: LEVELS }, (_, i) => {
    const at = (i / LEVELS) * parts, k = Math.floor(at), into = Math.min(1, (at - k) * 7), base = k ? loud[k - 1] + (loud[k] - loud[k - 1]) * into : loud[0]
    return Math.min(1, base * (0.6 + rnd(`${id}g${i}`, 100) / 170) * (i % beat === 0 ? 1.25 : 0.9) * Math.min(1, 0.12 + i / 14, 0.06 + (LEVELS - i) / 26) * 1.2)
  })
  kept.set(id, l)
  return l
}
