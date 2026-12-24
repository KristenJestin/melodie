import type { IconNode } from "lucide"
import { Archive, Bell, CalendarDays, Disc3, FileMusic, FolderSync, Gauge, Globe, HardDrive, HardDriveDownload, Heart, History, House, Import, Info, KeyRound, Link2, ListChecks, MonitorSmartphone, Music, Palette as Paint, Plug, Plus, Radio, ScrollText, Settings, ShieldAlert, SlidersHorizontal, Sparkles, SquareStack, Tags, UserRound, Users } from "lucide"
import { state } from "~/lib/store"

export type Item = { to: string; label: string; icon: IconNode; count?: () => number }
export type Group = { label?: string; items: Item[] }

export const music: Group[] = [
  { items: [{ to: "/", label: "Accueil", icon: House }, { to: "/mixes", label: "Mixes", icon: Sparkles }, { to: "/ajouter", label: "Ajouter de la musique", icon: Plus, count: () => state.requests.filter((r) => r.state === "question").length }] },
  { label: "Bibliothèque", items: [
    { to: "/albums", label: "Albums", icon: Disc3 }, { to: "/artistes", label: "Artistes", icon: UserRound }, { to: "/morceaux", label: "Morceaux", icon: Music }, { to: "/genres", label: "Genres", icon: Tags },
    { to: "/favoris", label: "Favoris", icon: Heart }, { to: "/historique", label: "Historique", icon: History }, { to: "/bilan", label: "Bilan 2026", icon: CalendarDays },
  ] },
]
export const account: Group[] = [
  { label: "Mon compte", items: [
    { to: "/reglages", label: "Profil", icon: UserRound }, { to: "/reglages/apparence", label: "Apparence et langue", icon: Paint }, { to: "/reglages/lecture", label: "Lecture", icon: SlidersHorizontal },
    { to: "/reglages/appareils", label: "Mes appareils", icon: MonitorSmartphone }, { to: "/reglages/liens", label: "Liens extérieurs", icon: Link2 }, { to: "/reglages/donnees", label: "Mes données", icon: HardDriveDownload },
  ] },
]
const failed = () => state.jobs.filter((j) => j.state === "failed").length
export const admin: Group[] = [
  { items: [{ to: "/serveur", label: "Tableau de bord", icon: Gauge }, { to: "/serveur/direct", label: "En direct", icon: Radio }] },
  { label: "Bibliothèque", items: [
    { to: "/serveur/dossiers", label: "Dossiers et analyse", icon: FolderSync }, { to: "/serveur/fichiers", label: "Fichiers", icon: FileMusic }, { to: "/serveur/metadonnees", label: "Métadonnées", icon: ListChecks },
    { to: "/serveur/genres", label: "Genres", icon: Tags, count: () => state.genreAsks.length }, { to: "/serveur/problemes", label: "Problèmes", icon: ShieldAlert, count: () => state.problems.length },
  ] },
  { label: "Travaux", items: [{ to: "/serveur/taches", label: "Tâches", icon: SquareStack, count: failed }, { to: "/serveur/mixes", label: "Mixes de la nuit", icon: Sparkles }] },
  { label: "Accès", items: [{ to: "/serveur/comptes", label: "Comptes", icon: Users }, { to: "/serveur/appareils", label: "Appareils", icon: MonitorSmartphone }, { to: "/serveur/connexions", label: "Connexions", icon: KeyRound }] },
  { label: "Relié à", items: [{ to: "/serveur/extension", label: "Music Manager", icon: Plug }, { to: "/serveur/services", label: "Services extérieurs", icon: Globe }] },
  { label: "Système", items: [
    { to: "/serveur/reglages", label: "Réglages du serveur", icon: Settings }, { to: "/serveur/stockage", label: "Stockage", icon: HardDrive }, { to: "/serveur/sauvegarde", label: "Sauvegardes", icon: Archive }, { to: "/serveur/import", label: "Import Navidrome", icon: Import },
    { to: "/serveur/alertes", label: "Alertes", icon: Bell }, { to: "/serveur/journal", label: "Journal", icon: ScrollText }, { to: "/serveur/version", label: "Version et diagnostic", icon: Info },
  ] },
]
export const adminPages = admin.flatMap((g) => g.items)
export const inAdmin = (p: string) => p.startsWith("/serveur")
export const inAccount = (p: string) => p.startsWith("/reglages")
/** Things on the server that wait for a decision. */
export const asks = () => failed() + state.genreAsks.length + state.problems.length
