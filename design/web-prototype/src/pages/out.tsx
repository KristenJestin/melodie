import { useNavigate } from "@tanstack/solid-router"
import { ArrowRight, Check, Folder, KeyRound, Upload } from "lucide"
import { createSignal, For, onSettled, Show } from "solid-js"
import { Mark } from "~/components/cover"
import { Blank, Box, Frame, Head, L, LinkButton, Page, Row, Section, Tag } from "~/components/kit"
import { ThemeSwitch } from "~/components/shell"
import { Button } from "~/components/ui/button"
import { Progress } from "~/components/ui/progress"
import { Icon } from "~/lib/icon"
import { setDemo, state, type Demo } from "~/lib/store"
import { cn } from "~/lib/utils"
import { Compass } from "lucide"

const Alone = (props: { children: unknown }) => <main class="scroller relative grid h-dvh place-items-center bg-background px-5 py-10">{props.children as never}<div class="absolute top-4 right-4"><ThemeSwitch /></div></main>

export const SignIn = () => {
  const go = useNavigate()
  return (
    <Alone><Frame class="w-full max-w-[400px] px-8 py-10 text-center"><Mark class="mx-auto size-14" /><h1 class="mt-5 text-2xl/8 font-semibold tracking-[-0.015em]">Mélodie</h1><p class="mt-1 text-sm/5 text-muted-foreground">Ta musique, sur ton serveur.</p><Button class="mt-7 h-10 w-full" onClick={() => void go({ to: "/" as never })}><Icon of={KeyRound} />Se connecter</Button><p class="mt-4 text-xs/4 text-muted-foreground text-pretty">Tu passes par le gestionnaire de comptes de ton serveur, avec une clé d’accès ou un mot de passe.</p></Frame></Alone>
  )
}
export const Setup = () => {
  const go = useNavigate()
  const [step, setStep] = createSignal(0)
  const [pct, setPct] = createSignal(0)
  onSettled(() => { const t = setInterval(() => { if (step() === 2) setPct((p) => Math.min(100, p + 2)) }, 100); return () => clearInterval(t) })
  const steps = ["Dossier de musique", "Reprendre l’existant", "Première analyse"]
  return (
    <Alone><div class="w-full max-w-[560px]"><Mark class="size-10" /><h1 class="mt-4 text-2xl/8 font-semibold tracking-[-0.015em]">Premier démarrage</h1>
      <ol class="mt-5 mb-6 flex gap-5 border-b"><For each={steps}>{(s, i) => <li aria-current={step() === i() ? "step" : undefined} class={cn("-mb-px flex items-center gap-1.5 border-b border-transparent pb-2.5 text-muted-foreground", step() === i() && "border-foreground font-medium text-foreground")}><Show when={step() > i()}><Icon of={Check} class="size-3.5 text-ok" /></Show>{s}</li>}</For></ol>
      <Show when={step() === 0}><p class="mb-4 text-sm/5 text-muted-foreground">Voici ce que le serveur voit. Il lira ces fichiers sans jamais les modifier.</p><Box><Row icon={Folder} title="/musique" text="6 480 fichiers audio, 214 Go"><Tag tone="ok">Lisible</Tag></Row></Box></Show>
      <Show when={step() === 1}><p class="mb-4 text-sm/5 text-muted-foreground">Navidrome peut continuer à tourner : Mélodie lit une copie de sa base.</p><Box><Row icon={Upload} title="Copie de Navidrome trouvée" text="37 playlists, 1 204 favoris, 18 951 écoutes"><Tag tone="ok">Prête</Tag></Row></Box></Show>
      <Show when={step() === 2}><p class="mb-4 text-sm/5 text-muted-foreground">Tu peux entrer tout de suite : la bibliothèque se remplit au fur et à mesure.</p><Box class="px-4 py-4"><p class="tnum mb-3 flex justify-between"><span class="font-medium">{pct() < 100 ? "Lecture des fichiers" : "Tout est prêt"}</span><span class="text-muted-foreground">{Math.round(pct() * 64.8).toLocaleString("fr-FR")} sur 6 480</span></p><Progress value={pct()} aria-label="Première analyse" /></Box></Show>
      <div class="mt-6 flex justify-between"><Button variant="ghost" disabled={step() === 0} onClick={() => setStep((s) => s - 1)}>Retour</Button><div class="flex gap-2"><Show when={step() === 1}><Button variant="outline" onClick={() => setStep(2)}>Commencer à zéro</Button></Show><Button onClick={() => (step() < 2 ? setStep((s) => s + 1) : void go({ to: "/" as never }))}>{["Continuer", "Reprendre", "Entrer dans Mélodie"][step()]}<Icon of={ArrowRight} /></Button></div></div>
    </div></Alone>
  )
}
export const NotFound = () => <Page><Blank icon={Compass} title="Cette page n’existe pas" text="Le lien est ancien, ou l’album a changé d’adresse."><LinkButton to="/">Retour à l’accueil</LinkButton></Blank></Page>

const demos: { v: Demo; label: string; text: string }[] = [
  { v: "normal", label: "Normal", text: "Tout va bien" }, { v: "chargement", label: "Chargement", text: "Avant la première réponse" }, { v: "vide", label: "Vide", text: "Chaque page sans contenu" }, { v: "erreur", label: "Erreur", text: "La page ne se charge pas" },
  { v: "hors-ligne", label: "Serveur perdu", text: "Bandeau, autres appareils injoignables" }, { v: "premiere", label: "Première analyse", text: "Bibliothèque en cours de lecture" }, { v: "session", label: "Session expirée", text: "Reconnexion demandée" },
]
const map: { title: string; step: string; pages: [string, string, string][] }[] = [
  { title: "Écouter", step: "Lecteur web, étape 3", pages: [["/", "Accueil", "Reprendre, mixes, récents, ajouts"], ["/recherche", "Recherche", "Tout, par type, récentes"], ["/lecture", "Lecture en cours", "Paroles, file, crédits, minuterie"], ["/mixes", "Mixes", "Les mixes du jour"], ["/mix/perso", "Un mix", "Écouter ou garder en playlist"]] },
  { title: "Bibliothèque", step: "Lecteur web, étape 3", pages: [["/albums", "Albums", "Tri et type"], ["/album/maree-haute", "Un album", "Morceaux, crédits, fiche"], ["/album/encre-et-sel", "Un album à plusieurs éditions", "Choix de l’édition"], ["/artistes", "Artistes", "Tri par nom ou écoutes"], ["/artiste/hugo-quill", "Un artiste", "Albums, singles, lives"], ["/personne/elin-marsh", "Une personne", "Ce qu’elle a écrit ou produit"], ["/morceaux", "Morceaux", "Filtres, tri, sélection"], ["/morceau/maree-haute-1", "Fiche d’un morceau", "Crédits, technique, tags, liens"], ["/genres", "Genres", "Tous les genres"], ["/genre/folk", "Un genre", "Albums et morceaux"], ["/bibliotheque", "Bibliothèque mobile", "Le point d’entrée sur téléphone"]] },
  { title: "À toi", step: "Lecteur web, étape 3", pages: [["/favoris", "Favoris", "Morceaux, albums, artistes"], ["/playlists", "Playlists", "Dossiers, supprimées récemment"], ["/playlist/matins-lents", "Une playlist", "Renommer, retirer, exporter"], ["/playlist/decouvertes-video", "Une playlist liée", "Morceaux absents à ajouter"], ["/playlists/regles", "Playlist automatique", "Règles et aperçu"], ["/historique", "Historique", "Par jour et par appareil"], ["/bilan", "Bilan de l’année", "Temps, artistes, heures"], ["/ajouter", "Ajouter de la musique", "Recherche, demandes, questions"]] },
  { title: "Mon compte", step: "Étape 1", pages: [["/reglages", "Profil", "Nom, connexion, écoute privée"], ["/reglages/apparence", "Apparence et langue", "Thème, langue, animations"], ["/reglages/lecture", "Lecture", "Qualité, volume, file"], ["/reglages/appareils", "Appareils", "Renommer, retirer"], ["/reglages/liens", "Liens extérieurs", "YouTube, ListenBrainz"], ["/reglages/donnees", "Mes données", "Export, import, effacement"]] },
  { title: "Serveur", step: "Étape 1, la première partie du web construite", pages: [["/serveur", "Tableau de bord", "État et ce qui demande un regard"], ["/serveur/direct", "En direct", "Écoutes, débit, conversions"], ["/serveur/dossiers", "Dossiers et analyse", "Quand et quoi analyser"], ["/serveur/fichiers", "Fichiers", "Chaque fichier, ses tags, ce qui manque"], ["/serveur/metadonnees", "Métadonnées", "Ce qui est complet, ce qui ne l’est pas"], ["/serveur/genres", "Genres", "Variantes réunies, doutes à trancher"], ["/serveur/problemes", "Problèmes", "Manquants, doublons, tags"], ["/serveur/taches", "Tâches", "Suivre, relancer, programmer"], ["/serveur/mixes", "Mixes de la nuit", "Méthode, réussite, réglages"], ["/serveur/comptes", "Comptes", "Rôles, invitation"], ["/serveur/compte/camille", "Un compte", "Droits, appareils, fermeture"], ["/serveur/appareils", "Appareils", "Versions, copies, déconnexion"], ["/serveur/connexions", "Connexions", "Rauthy, tout déconnecter"], ["/serveur/extension", "Music Manager", "L’extension d’ajout"], ["/serveur/services", "Services extérieurs", "Ce qui est appelé, ce qui sort"], ["/serveur/reglages", "Réglages du serveur", "Pour tous les comptes"], ["/serveur/stockage", "Stockage", "Disques, cache, base"], ["/serveur/sauvegarde", "Sauvegardes", "Chaque nuit, et restaurer"], ["/serveur/import", "Import Navidrome", "Essai, puis reprise"], ["/serveur/alertes", "Alertes", "Une par une, ici et ntfy"], ["/serveur/journal", "Journal", "Messages, et qui a fait quoi"], ["/serveur/version", "Version et diagnostic", "Mise à jour, rapport"]] },
  { title: "Hors de l’application", step: "Étape 1", pages: [["/connexion", "Connexion", "Avant d’entrer"], ["/demarrage", "Premier démarrage", "Dossier, reprise, analyse"], ["/nulle-part", "Page inconnue", "Mauvais lien"]] },
]
export const Pages = () => (
  <Page><Head title="Toutes les pages" text="Page du prototype, elle n’existera pas dans l’application. Rien ici ne joue de son et toutes les données sont inventées." />
    <Section title="Voir l’application dans un autre état" text="Choisis un état, puis ouvre une page."><div class="flex flex-wrap gap-2"><For each={demos}>{(d) => <button type="button" aria-pressed={state.demo === d.v ? "true" : "false"} onClick={() => setDemo(d.v)} class={cn("rounded-lg border bg-raised px-3 py-2 text-left hover:bg-accent", state.demo === d.v && "border-ring bg-selected hover:bg-selected")}><span class="block font-medium">{d.label}</span><span class="block text-xs/4 text-muted-foreground">{d.text}</span></button>}</For></div></Section>
    <For each={map}>{(g) => <Section title={g.title} text={g.step}><div class="grid gap-x-8 sm:grid-cols-2 lg:grid-cols-3"><For each={g.pages}>{([to, t, d]) => <L to={to} class="group/p flex min-h-13 items-center gap-3 border-b border-line py-2 hover:text-foreground"><span class="min-w-0 flex-1"><span class="block font-medium">{t}</span><span class="block truncate text-xs/4 text-muted-foreground">{d}</span></span><Icon of={ArrowRight} class="text-tertiary group-hover/p:text-foreground" /></L>}</For></div></Section>}</For>
  </Page>
)
