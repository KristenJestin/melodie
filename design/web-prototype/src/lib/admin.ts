import { album, artist, rnd, tracks } from "~/lib/data"

/* Everything the administration shows. All invented. */
export const listens: [string, number][] = Array.from({ length: 30 }, (_, i) => {
  const d = new Date(2026, 10, 25 + i)
  return [`${d.getDate()} ${["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."][d.getMonth()]}`, 14 + rnd(`ec${i}`, 34) + (d.getDay() % 6 === 0 ? 12 : 0)]
})
export const load: [string, number][] = Array.from({ length: 24 }, (_, i) => { const h = (i + 19) % 24; return [`${h} h`, h >= 2 && h < 5 ? 34 + rnd(`cpu${h}`, 28) : 1 + rnd(`cpu${h}`, 5)] })

export type File = { id: string; title: string; sub: string; path: string; format: string; size: number; missing: string[]; added: string }
const gaps = ["Pochette", "Paroles", "Genre", "Crédits", "MusicBrainz", "Forme d’onde"]
export const files: File[] = tracks.map((t) => {
  const a = album(t.albumId)
  const who = artist(a.artistId).name
  const ext = t.quality.startsWith("FLAC") ? "flac" : t.quality.startsWith("MP3") ? "mp3" : t.quality.startsWith("Opus") ? "opus" : "m4a"
  const miss = gaps.filter((g) => rnd(`${t.id}${g}`, 100) < ({ Pochette: 3, Paroles: 26, Genre: 6, Crédits: 34, MusicBrainz: 8, "Forme d’onde": 5 } as Record<string, number>)[g])
  return { id: t.id, title: t.title, sub: `${who}, ${a.title}`, path: `/musique/${who}/${a.title} (${a.year})/${String(t.n).padStart(2, "0")} ${t.title}.${ext}`, format: t.quality, size: t.size, missing: miss, added: a.added }
})
export const gapNames = gaps

export const coverage: { group: string; text: string; rows: { name: string; have: number; gap?: string; note?: string }[] }[] = [
  { group: "Ce qui range la bibliothèque", text: "Lu dans les tags. Un trou ici se voit partout.", rows: [
    { name: "Titre, artiste, album", have: 6469, note: "11 fichiers dans « Divers 2014 »" }, { name: "Pochette", have: 6402, gap: "Pochette" }, { name: "Année d’origine", have: 6318 }, { name: "Genre", have: 6187, gap: "Genre" }, { name: "Identifiants MusicBrainz", have: 5958, gap: "MusicBrainz", note: "Sert à reconnaître un morceau renommé" },
  ] },
  { group: "Ce qui enrichit les pages", text: "Facultatif. Un champ vide ne s’affiche pas.", rows: [
    { name: "Crédits", have: 4271, gap: "Crédits" }, { name: "Paroles synchronisées", have: 3904, gap: "Paroles" }, { name: "Paroles simples", have: 4812, gap: "Paroles" }, { name: "Label et numéro de catalogue", have: 5640 }, { name: "Tempo et tonalité", have: 5122 },
  ] },
  { group: "Ce que le serveur calcule", text: "Se remplit tout seul, la nuit et après chaque analyse.", rows: [
    { name: "Empreinte du son", have: 6480 }, { name: "Forme d’onde", have: 6332, gap: "Forme d’onde", note: "148 en attente" }, { name: "Volume", have: 6332, note: "148 en attente" }, { name: "Ressemblance à l’oreille", have: 4120, note: "Encore 2 nuits environ" },
  ] },
]

export type Account = { id: string; name: string; role: "admin" | "membre"; seen: string; mail: string; since: string; off?: boolean; invited?: boolean; devices: number; stored: string; playlists: number }
export const accountsSeed: Account[] = [
  { id: "alex", name: "Alex Martin", role: "admin", seen: "maintenant", mail: "alex@exemple.fr", since: "le 12 octobre 2026", devices: 4, stored: "72,3 Go", playlists: 37 },
  { id: "camille", name: "Camille", role: "membre", seen: "hier", mail: "camille@exemple.fr", since: "le 2 novembre 2026", devices: 1, stored: "9,8 Go", playlists: 6 },
  { id: "salon", name: "Salon", role: "membre", seen: "jamais", mail: "salon@exemple.fr", since: "invité le 20 décembre", invited: true, devices: 0, stored: "0 Go", playlists: 0 },
]
export type Appliance = { id: string; account: string; name: string; kind: "pc" | "portable" | "web" | "tel"; version: string; seen: string; online: boolean; sync: string; late?: boolean; stored: string }
export const appliancesSeed: Appliance[] = [
  { id: "bureau", account: "alex", name: "PC du bureau", kind: "pc", version: "2.0.0", seen: "maintenant", online: true, sync: "À jour", stored: "38,2 Go" },
  { id: "portable", account: "alex", name: "Portable", kind: "portable", version: "2.0.0", seen: "maintenant", online: true, sync: "À jour", stored: "12,4 Go" },
  { id: "web", account: "alex", name: "Ce navigateur", kind: "web", version: "2.0.0", seen: "maintenant", online: true, sync: "En direct", stored: "Rien" },
  { id: "tel", account: "alex", name: "Téléphone", kind: "tel", version: "1.9.2", seen: "il y a 3 h", online: false, sync: "214 changements à recevoir", late: true, stored: "21,7 Go" },
  { id: "tel-camille", account: "camille", name: "Téléphone de Camille", kind: "tel", version: "2.0.0", seen: "hier", online: false, sync: "À jour hier", stored: "9,8 Go" },
]

export type Log = { at: string; level: "info" | "attention" | "erreur"; from: string; text: string; more?: string }
export const logs: Log[] = [
  { at: "18:42:07", level: "info", from: "écoute", text: "Session d’Alex : morceau suivant sur PC du bureau" },
  { at: "18:41:52", level: "info", from: "analyse", text: "Lot de 200 fichiers lu en 1,4 s" },
  { at: "18:40:11", level: "attention", from: "alertes", text: "ntfy ne répond pas, troisième essai sur cinq", more: "La connexion a expiré après 10 s. Prochain essai dans 14 min. Les alertes restent visibles dans la page Alertes." },
  { at: "18:39:58", level: "info", from: "analyse", text: "Analyse demandée par Music Manager : 1 dossier" },
  { at: "18:31:20", level: "info", from: "extension", text: "Album « Postcard Weather » rangé, 8 morceaux" },
  { at: "17:55:02", level: "erreur", from: "analyse", text: "Fichier illisible : La grue", more: "/musique/Saint-Brume/Sirènes d’hiver/03 La grue.mp3\nLe flux s’arrête à 1:12 alors que l’en-tête annonce 3:48. Le fichier ne sera relu que s’il change." },
  { at: "16:20:44", level: "info", from: "connexion", text: "Ce navigateur renouvelle sa session" },
  { at: "15:02:13", level: "attention", from: "base", text: "Requête lente : recherche en 212 ms", more: "La cible est de 100 ms. 3 requêtes au-dessus de la cible aujourd’hui, contre 41 hier." },
  { at: "12:51:30", level: "info", from: "écoute", text: "Transfert de Portable vers PC du bureau en 310 ms" },
  { at: "04:00:09", level: "info", from: "entretien", text: "2,1 Go libérés dans le cache" },
  { at: "03:20:41", level: "info", from: "mixes", text: "9 mixes calculés pour 2 comptes en 1 min 12 s" },
  { at: "03:12:05", level: "info", from: "genres", text: "41 écritures réunies, 3 questions" },
  { at: "03:10:22", level: "info", from: "sauvegarde", text: "Sauvegarde de 96 Mo vérifiée" },
]
export const audit: [string, string, string][] = [
  ["Aujourd’hui, 14:05", "Alex Martin", "a réuni « hiphop » avec Rap"], ["Aujourd’hui, 08:10", "Alex Martin", "a connecté Ce navigateur"], ["Hier, 21:32", "Camille", "a connecté Téléphone de Camille"],
  ["20 déc., 19:14", "Alex Martin", "a invité Salon"], ["18 déc., 02:31", "Le serveur", "a retrouvé le dossier de musique"], ["12 oct., 11:02", "Alex Martin", "a importé Navidrome"],
]
export const planned = [
  { id: "p-scan", name: "Analyse du dossier", when: "Toutes les heures", next: "dans 22 min", last: "4 s" }, { id: "p-save", name: "Sauvegarde", when: "Chaque nuit à 03:10", next: "cette nuit", last: "11 s" },
  { id: "p-genres", name: "Genres", when: "Après une analyse, et chaque nuit", next: "cette nuit", last: "2 s" }, { id: "p-mix", name: "Mixes", when: "Chaque nuit à 03:20", next: "cette nuit", last: "1 min 12 s" },
  { id: "p-son", name: "Ressemblance à l’oreille", when: "De 02:00 à 06:00", next: "cette nuit", last: "4 h, 1 040 morceaux" }, { id: "p-menage", name: "Ménage du cache", when: "Chaque nuit à 04:00", next: "cette nuit", last: "38 s" },
]
