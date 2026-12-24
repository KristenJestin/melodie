import { useNavigate } from "@tanstack/solid-router"
import type { JSX } from "@solidjs/web"
import type { IconNode } from "lucide"
import { Archive, AudioLines, Bell, BookOpen, Check, ChevronRight, CircleAlert, CloudUpload, Copy, Database, Disc3, Download, FileMusic, FileX2, FolderSync, HardDrive, Image, KeyRound, LoaderCircle, Lock, Pause, Play, Plug, RefreshCw, RotateCcw, Search, Sparkles, Tags, Trash2, TriangleAlert, Upload, UserRound, Video, X } from "lucide"
import { createMemo, createSignal, For, onSettled, Show } from "solid-js"
import { toast } from "solid-sonner"
import { Bars as Chart, Meter } from "~/components/chart"
import { Cover } from "~/components/cover"
import { Blank, Box, Frame, Head, IconButton, L, LinkButton, Page, Pick, Row, Section, Setting, Stats, Tabs, Tag, Toggle } from "~/components/kit"
import { deviceIcon } from "~/components/player"
import { Bars } from "~/components/tracks"
import { Button } from "~/components/ui/button"
import { Input } from "~/components/ui/input"
import { Progress } from "~/components/ui/progress"
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "~/components/ui/sheet"
import { Slider } from "~/components/ui/slider"
import { accountsSeed, appliancesSeed, audit, coverage, files, gapNames, listens, load, logs, planned, type Log } from "~/lib/admin"
import { album, artist, track } from "~/lib/data"
import { mmss, num, plural } from "~/lib/format"
import { Icon } from "~/lib/icon"
import { activeDevice, current, set, state, toggle } from "~/lib/store"
import { cn } from "~/lib/utils"
import { bars, levels } from "~/lib/wave"
import { useId } from "~/pages/listen"
import { Confirm } from "~/pages/settings"

const TOTAL = 6480
const [accounts, setAccounts] = createSignal(accountsSeed)
const [appliances, setAppliances] = createSignal(appliancesSeed)
const nameOf = (id: string) => accounts().find((a) => a.id === id)?.name ?? "Compte retiré"

/** Rows of cells under a header. On a phone, only the first and the last cell stay, the `sub` line says the rest. */
function Grid<X>(props: { cols: string; head: string[]; rows: X[]; row: (x: X) => { cells: JSX.Element[]; sub?: JSX.Element; open?: () => void; label?: string }; empty: string; right?: number[] }) {
  const side = (i: number) => props.right?.includes(i) && "lg:text-right"
  return (
    <Box>
      <div class="hidden gap-4 border-b px-4 py-2.5 text-xs text-muted-foreground lg:grid" style={{ "grid-template-columns": props.cols }}><For each={props.head}>{(h, i) => <span class={cn(side(i()))}>{h}</span>}</For></div>
      <For each={props.rows} fallback={<p class="px-4 py-10 text-center text-muted-foreground">{props.empty}</p>}>{(x) => {
        const r = props.row(x)
        return (
          <div class={cn("relative grid min-h-12 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 border-b border-line px-4 py-2 last:border-b-0 lg:[grid-template-columns:var(--cols)]", r.open && "hover:bg-raised")} style={{ "--cols": props.cols }}>
            <For each={r.cells}>{(c, i) => <div class={cn("min-w-0", side(i()), i() > 0 && i() < r.cells.length - 1 && "max-lg:hidden")}><Show when={i() === 0 && r.open} fallback={c}><button type="button" aria-label={r.label} onClick={() => r.open!()} class="w-full text-left after:absolute after:inset-0">{c}</button></Show><Show when={i() === 0 && r.sub}><div class="truncate text-xs/4 text-muted-foreground lg:hidden">{r.sub}</div></Show></div>}</For>
          </div>
        )
      }}</For>
    </Box>
  )
}
const Two = (props: { main: JSX.Element; sub: JSX.Element }) => <><span class="block truncate font-medium">{props.main}</span><span class="block truncate text-xs/4 text-muted-foreground max-lg:hidden">{props.sub}</span></>

/* ---- Dashboard ---- */
const services: { name: string; text: string; ok: boolean; icon: IconNode; to: string }[] = [
  { name: "Base de données", text: "Répond en 2 ms", ok: true, icon: Database, to: "/serveur/stockage" }, { name: "Dossier de musique", text: "Monté, lecture seule", ok: true, icon: HardDrive, to: "/serveur/dossiers" },
  { name: "Connexion", text: "Rauthy répond", ok: true, icon: KeyRound, to: "/serveur/connexions" }, { name: "Music Manager", text: "Échange il y a 9 min", ok: true, icon: Plug, to: "/serveur/extension" }, { name: "Alertes ntfy", text: "Injoignable depuis 1 h", ok: false, icon: Bell, to: "/serveur/alertes" },
]
export const Dashboard = () => {
  const failed = () => state.jobs.filter((j) => j.state === "failed").length
  const running = () => state.jobs.filter((j) => j.state === "running")
  const todo = createMemo(() => [
    { icon: CircleAlert, title: failed() ? "Une tâche en échec" : "", text: "L’alerte vers ntfy ne part plus", to: "/serveur/taches", n: failed() }, { icon: FileX2, title: plural(state.problems.length, "problème de fichier", "problèmes de fichiers"), text: "Manquants, illisibles, en double ou sans tags", to: "/serveur/problemes", n: state.problems.length },
    { icon: Tags, title: plural(state.genreAsks.length, "genre à trancher", "genres à trancher"), text: "Le serveur a un doute et n’a rien changé", to: "/serveur/genres", n: state.genreAsks.length }, { icon: Plug, title: "Music Manager attend une réponse", text: "Deux éditions possibles pour « Côte à côte »", to: "/ajouter", n: 1 },
  ].filter((x) => x.n))
  return (
    <Page><Head title="Tableau de bord" text={failed() ? "La musique marche. Une alerte ne part plus vers ntfy." : "Tout marche."}><LinkButton to="/serveur/journal"><Icon of={BookOpen} />Journal</LinkButton><Button onClick={() => { set((s) => { const j = s.jobs.find((x) => x.id === "scan")!; j.state = "running"; j.pct = 0; j.when = "à l’instant" }); toast("Analyse lancée") }}><Icon of={RefreshCw} />Analyser</Button></Head>
      <Frame class="mx-1 mb-9 grid sm:grid-cols-2 lg:grid-cols-5"><For each={services}>{(s) => { const ok = () => s.ok || (!failed() && s.name === "Alertes ntfy"); return (
        <L to={s.to} class="flex items-start gap-2.5 border-line p-4 max-lg:border-b hover:bg-raised lg:border-r lg:last:border-r-0"><Icon of={ok() ? s.icon : TriangleAlert} class={cn("mt-px", ok() ? "text-muted-foreground" : "text-bad")} /><span class="min-w-0"><span class="block truncate font-medium">{s.name}</span><span class={cn("block truncate text-xs/4", ok() ? "text-muted-foreground" : "text-bad")}>{ok() && !s.ok ? "Répond de nouveau" : s.text}</span></span></L>) }}</For></Frame>
      <div class="grid gap-x-10 gap-y-10 lg:grid-cols-2">
        <Section title="À regarder" class="mt-0"><Show when={todo().length} fallback={<Box><Blank icon={Check} title="Rien à faire" text="Ce qui demande une décision arrivera ici." /></Box>}><Box><For each={todo()}>{(t) => <L to={t.to} class="block border-b border-line last:border-b-0 hover:bg-raised"><Row icon={t.icon} title={t.title} text={t.text}><Icon of={ChevronRight} class="text-tertiary" /></Row></L>}</For></Box></Show></Section>
        <Section title="En ce moment" to="/serveur/direct" more="En direct" class="mt-0"><Box>
          <Row lead={<Cover id={current().albumId} of={album(current().albumId).style} colors={album(current().albumId).colors} label={album(current().albumId).title} class="size-9" />} title={`Alex sur ${activeDevice().name}`} text={`${current().title}, fichier d’origine`}><Bars /></Row>
          <For each={running()} fallback={<Row icon={Check} title="Aucune tâche en cours" text="Prochaine analyse dans 22 min" />}>{(j) => <Row icon={LoaderCircle} title={j.name} text={<span class="tnum">{j.detail}</span>}><Progress value={j.pct} aria-label={j.name} class="w-24" /></Row>}</For>
          <Row icon={Archive} title="Sauvegarde de cette nuit" text="96 Mo, relue sans erreur"><Tag tone="ok">À jour</Tag></Row>
        </Box></Section>
        <Section title="Écoutes par jour" text="Tous les comptes, 30 derniers jours" class="mt-0"><Chart data={listens} unit="écoutes" every={7} quiet low /></Section>
        <Section title="Processeur" text="Part utilisée, dernières 24 h. La nuit, c’est l’analyse du son." class="mt-0"><Chart data={load} unit="%" every={6} quiet low /></Section>
      </div>
      <Section title="Bibliothèque" to="/serveur/metadonnees" more="Métadonnées"><Stats items={[{ label: "Morceaux", value: "6 480", note: "412 albums, 187 artistes" }, { label: "Musique", value: "214 Go", note: "1,3 To libres" }, { label: "Cache", value: "11,2 Go", note: "sur 20 Go prévus" }, { label: "Mémoire du serveur", value: "168 Mo", note: "en marche depuis 23 jours" }]} /></Section>
      <Section title="Derniers gestes" to="/serveur/journal" more="Journal"><Box><For each={audit.slice(0, 4)}>{([w, who, what]) => <div class="flex min-h-11 items-center gap-4 border-b border-line px-4 py-2 last:border-b-0"><span class="min-w-0 flex-1 truncate"><span class="font-medium">{who}</span> <span class="text-muted-foreground">{what}</span></span><span class="tnum shrink-0 text-xs text-muted-foreground">{w}</span></div>}</For></Box></Section>
    </Page>
  )
}

/* ---- Live ---- */
export const Live = () => {
  const [gone, setGone] = createSignal(false)
  return (
    <Page><Head title="En direct" text="Qui écoute, depuis quel appareil, et ce que ça demande au serveur." />
      <Stats class="mb-9" items={[{ label: "Écoutes en cours", value: gone() ? "1" : "2", note: "sur 5 appareils" }, { label: "Débit envoyé", value: gone() ? "2,3 Mb/s" : "2,4 Mb/s", note: "pic du jour : 9,8" }, { label: "Conversions", value: gone() ? "0" : "1", note: "4 au plus en même temps" }, { label: "Appareils reliés", value: "3", note: "2 hors ligne" }]} />
      <Section title="Écoutes"><Box>
        <Row stack lead={<Cover id={current().albumId} of={album(current().albumId).style} colors={album(current().albumId).colors} label={album(current().albumId).title} class="size-10" />} title={<span class="flex items-center gap-2">{current().title}<Tag>Toi</Tag></span>} text={<span class="tnum">{artist(current().artistId).name}, sur {activeDevice().name}. {mmss(state.position)} sur {mmss(current().duration)}</span>}><Tag tone="ok">Fichier d’origine</Tag><IconButton icon={state.playing ? Pause : Play} fill label={state.playing ? "Mettre en pause" : "Reprendre"} onClick={toggle} /></Row>
        <Show when={!gone()}><Row stack icon={UserRound} title="Camille" text="Un morceau, sur Téléphone de Camille"><Tag tone="info">Converti en Opus 128</Tag><IconButton icon={X} label="Arrêter cette écoute" onClick={() => { setGone(true); toast("L’écoute de Camille est arrêtée") }} /></Row></Show>
      </Box><p class="mt-3 max-w-[68ch] text-muted-foreground">Tu vois ce que chaque écoute coûte au serveur, pas ce que les autres écoutent.</p></Section>
      <Section title="Appareils reliés" to="/serveur/appareils" more="Tous les appareils"><Grid cols="minmax(0,1.6fr) minmax(0,1fr) minmax(0,1fr) 6rem" head={["Appareil", "Compte", "Réseau", "Réponse"]} right={[3]} empty="Aucun appareil relié." rows={appliances().filter((a) => a.online)} row={(a) => ({ cells: [<span class="flex items-center gap-3"><Icon of={deviceIcon[a.kind]} class="text-muted-foreground" /><span class="truncate font-medium">{a.name}</span></span>, nameOf(a.account), <span class="text-muted-foreground">{a.id === "portable" ? "Tailscale" : "Maison"}</span>, <span class="tnum text-muted-foreground">{a.id === "portable" ? "48 ms" : a.id === "web" ? "4 ms" : "2 ms"}</span>], sub: nameOf(a.account) })} /></Section>
    </Page>
  )
}

/* ---- Files ---- */
const [fileGap, setFileGap] = createSignal("tous")
export const FilesPage = () => {
  const [q, setQ] = createSignal("")
  const [page, setPage] = createSignal(0)
  const [open, setOpen] = createSignal<string | null>(null)
  const [tab, setTab] = createSignal("fiche")
  const list = createMemo(() => files.filter((f) => (fileGap() === "tous" || f.missing.includes(fileGap())) && `${f.title} ${f.sub} ${f.path}`.toLowerCase().includes(q().trim().toLowerCase())))
  const f = () => files.find((x) => x.id === open())
  const last = () => Math.max(0, Math.ceil(list().length / 25) - 1)
  const tags = createMemo<[string, string][]>(() => { const x = f(); if (!x) return []; const t = track(x.id), a = album(t.albumId); return [["TITLE", t.title], ["ARTIST", artist(t.artistId).name], ["ALBUM", a.title], ["ALBUMARTIST", artist(a.artistId).name], ["TRACKNUMBER", String(t.n)], ["ORIGINALDATE", String(a.year)], ["GENRE", x.missing.includes("Genre") ? "" : a.genre], ["LABEL", a.label], ["BPM", String(t.bpm)], ["ISRC", "XX-ABC-26-00417"], ["MUSICBRAINZ_TRACKID", x.missing.includes("MusicBrainz") ? "" : "00000000-0000-4000-8000-000000000417"]] })
  return (
    <Page><Head title="Fichiers" text="Ce qu’il y a vraiment sur le disque, fichier par fichier." />
      <div class="mb-4 flex flex-wrap items-center gap-2"><div class="relative min-w-52 flex-1"><Icon of={Search} class="pointer-events-none absolute top-2 left-2.5 text-tertiary" /><Input aria-label="Chercher un fichier" placeholder="Titre, artiste ou chemin" class="h-8 pl-8" value={q()} onValueChange={(v: string) => { setQ(v); setPage(0) }} /></div>
        <Pick label="Filtrer" class="min-w-48" value={fileGap()} onChange={(v) => { setFileGap(v); setPage(0) }} options={[{ value: "tous", label: "Tous les fichiers" }, ...gapNames.map((g) => ({ value: g, label: `Sans : ${g.toLowerCase()}` }))]} /></div>
      <Grid cols="minmax(0,1fr) 7rem 5rem minmax(0,14rem) 1rem" head={["Fichier", "Format", "Taille", "Il manque", ""]} right={[2]} empty="Aucun fichier ne correspond." rows={list().slice(page() * 25, page() * 25 + 25)} row={(x) => ({ label: `Détail de ${x.title}`, open: () => { setTab("fiche"); setOpen(x.id) }, sub: x.sub, cells: [<Two main={x.title} sub={x.sub} />, <span class="text-muted-foreground">{x.format}</span>, <span class="tnum text-muted-foreground">{num(x.size)} Mo</span>, <span class="block truncate text-muted-foreground">{x.missing.join(", ") || "Rien"}</span>, <Icon of={ChevronRight} class="text-tertiary" />] })} />
      <Show when={list().length}><div class="tnum mt-3 flex items-center justify-between text-muted-foreground"><span>{page() * 25 + 1} à {Math.min(list().length, page() * 25 + 25)} sur {list().length} affichés dans ce prototype</span><span class="flex gap-2"><Button size="sm" variant="outline" disabled={!page()} onClick={() => setPage((p) => p - 1)}>Précédents</Button><Button size="sm" variant="outline" disabled={page() >= last()} onClick={() => setPage((p) => p + 1)}>Suivants</Button></span></div></Show>
      <Sheet open={!!open()} onOpenChange={(o: boolean) => { if (!o) setOpen(null) }}><SheetContent class="data-[side=right]:w-full data-[side=right]:sm:max-w-[520px]"><Show when={f()}>{(x) => (
        <div class="scroller flex h-full flex-col p-5"><SheetTitle class="pr-10 text-lg/6 font-semibold">{x().title}</SheetTitle><SheetDescription>{x().sub}</SheetDescription>
          <svg aria-hidden="true" viewBox="0 0 480 44" class="mt-4 h-11 w-full [stroke-linecap:round] [stroke-width:2]" fill="none"><path d={bars(x().missing.includes("Forme d’onde") ? null : levels(x().id), 480, 44)} class="stroke-wave-near" /></svg>
          <div class="mt-4 flex flex-wrap gap-2"><Button size="sm" variant="outline" onClick={() => toast("Fichier relu, rien n’a changé")}><Icon of={RefreshCw} />Relire</Button><Button size="sm" variant="outline" onClick={() => toast("Calculs relancés pour ce morceau")}><Icon of={AudioLines} />Recalculer</Button><Button size="sm" variant="outline" onClick={() => toast("Envoyé à Music Manager pour correction")}><Icon of={Plug} />Corriger les tags</Button><LinkButton size="sm" to={`/morceau/${x().id}`} variant="ghost">Fiche du morceau</LinkButton></div>
          <Tabs class="mt-5" value={tab()} onChange={setTab} items={[{ id: "fiche", label: "Fichier" }, { id: "tags", label: "Tags lus", count: tags().length }, { id: "vie", label: "Historique" }]} />
          <Show when={tab() === "fiche"}><dl class="grid grid-cols-[8rem_minmax(0,1fr)] gap-y-2.5"><For each={[["Chemin", x().path], ["Format", x().format], ["Taille", `${num(x().size)} Mo`], ["Ajouté", x().added], ["Empreinte du son", "9f2c…41ae"], ["Volume", x().missing.includes("Forme d’onde") ? "En attente" : "−9,8 LUFS, pic −0,3 dB"], ["Forme d’onde", x().missing.includes("Forme d’onde") ? "En attente" : "Calculée"], ["Il manque", x().missing.join(", ") || "Rien"]] as [string, string][]}>{([k, v]) => <><dt class="text-muted-foreground">{k}</dt><dd class="tnum break-words">{v}</dd></>}</For></dl></Show>
          <Show when={tab() === "tags"}><dl class="grid grid-cols-[minmax(0,11rem)_minmax(0,1fr)] gap-x-4 gap-y-2"><For each={tags()}>{([k, v]) => <><dt class="truncate font-mono text-xs/5 text-muted-foreground">{k}</dt><dd class={cn("break-words", !v && "text-warn")}>{v || "Absent"}</dd></>}</For></dl></Show>
          <Show when={tab() === "vie"}><ul class="space-y-3"><For each={[["Il y a 2 jours", "Tags relus : genre et label changés par Music Manager"], ["Le 2 novembre", "Déplacé depuis /musique/_a_trier/, même morceau gardé"], ["Le 12 octobre", "Premier passage"]]}>{([w, t]) => <li><p>{t}</p><p class="text-xs/4 text-muted-foreground">{w}</p></li>}</For></ul></Show>
        </div>)}</Show></SheetContent></Sheet>
    </Page>
  )
}

/* ---- Metadata ---- */
export const Metadata = () => {
  const go = useNavigate()
  return (
    <Page><Head title="Métadonnées" text="Ce que la bibliothèque sait d’elle-même, et ce qui lui manque."><Button variant="outline" onClick={() => toast("Demande envoyée à Music Manager pour 522 morceaux")}><Icon of={Plug} />Compléter ce qui manque</Button></Head>
      <For each={coverage}>{(g) => <Section title={g.group} text={g.text}><Box><For each={g.rows}>{(r) => {
        const pct = Math.floor((1000 * r.have) / TOTAL) / 10
        return <div class="grid min-h-13 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-6 gap-y-2 border-b border-line px-4 py-2.5 last:border-b-0 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_4rem_9rem]">
          <div><p class="font-medium">{r.name}</p><Show when={r.note}><p class="text-xs/4 text-muted-foreground">{r.note}</p></Show></div>
          <div class="max-lg:order-last max-lg:col-span-2"><Meter value={pct} label={r.name} /></div><span class="tnum text-right">{num(pct)} %</span>
          <span class="tnum text-right text-muted-foreground max-lg:hidden"><Show when={TOTAL - r.have} fallback="Complet"><Show when={r.gap} fallback={`${num(TOTAL - r.have)} sans`}><button type="button" class="rounded-sm hover:text-foreground hover:underline" onClick={() => { setFileGap(r.gap!); void go({ to: "/serveur/fichiers" as never }) }}>{num(TOTAL - r.have)} à voir</button></Show></Show></span>
        </div> }}</For></Box></Section>}</For>
      <p class="mt-5 max-w-[68ch] text-muted-foreground">Mélodie ne modifie jamais un fichier. Music Manager écrit les corrections, et l’analyse suivante les reprend.</p>
    </Page>
  )
}

/* ---- Night mixes ---- */
export const MixAdmin = () => {
  const [mix, setMix] = createSignal<Record<string, boolean>>({ "Ton mix": true, "Redécouvertes": true, "Mix par genre": true, "Mix de nuit": true, "Mix rapide": true, "Jamais lancés": false })
  const [bold, setBold] = createSignal(30)
  const [ear, setEar] = createSignal(true)
  return (
    <Page narrow><Head title="Mixes de la nuit" text="Le serveur les compose pendant que personne n’écoute, puis les envoie à tous les appareils."><Button variant="outline" onClick={() => toast("Calcul lancé, environ une minute")}><Icon of={RotateCcw} />Recalculer</Button></Head>
      <Section title="Cette nuit"><Box><Row icon={Sparkles} title="Alex Martin" text="6 mixes, 155 morceaux dont 41 jamais lancés"><span class="tnum text-muted-foreground">48 s</span></Row><Row icon={Sparkles} title="Camille" text="3 mixes, 75 morceaux. Encore peu d’écoutes."><span class="tnum text-muted-foreground">24 s</span></Row></Box></Section>
      <Section title="Est-ce que ça tombe juste ?" text="Le serveur cache tes quatre dernières semaines, puis regarde combien de tes choix il aurait devinés."><Box><For each={[["Méthode en service", 31, "Écoutes, enchaînements et genres"], ["Avec la ressemblance à l’oreille", 38, "À l’essai, 64 % des morceaux analysés"], ["Ancienne méthode", 22, "Celle de Mélodie 1.x"]] as [string, number, string][]}>{([n, v, t]) => <div class="grid min-h-13 grid-cols-[minmax(0,1fr)_3rem] items-center gap-x-6 gap-y-2 border-b border-line px-4 py-2.5 last:border-b-0 sm:grid-cols-[minmax(0,1fr)_minmax(0,12rem)_3rem]"><div><p class="font-medium">{n}</p><p class="text-xs/4 text-muted-foreground">{t}</p></div><div class="max-sm:order-last max-sm:col-span-2"><Meter value={v} label={n} /></div><span class="tnum text-right">{v} %</span></div>}</For></Box><p class="mt-2 text-muted-foreground">Une méthode ne remplace l’autre que si elle fait mieux.</p></Section>
      <Section title="Ce qui est composé"><Box><For each={Object.keys(mix())}>{(k) => <Setting title={k}><Toggle label={k} checked={mix()[k]} onChange={(v) => setMix((m) => ({ ...m, [k]: v }))} /></Setting>}</For></Box></Section>
      <Section title="Réglages"><Box><Setting title="Part de nouveauté" text="Morceaux jamais lancés dans « Ton mix »."><div class="flex w-52 items-center gap-3"><Slider aria-label="Part de nouveauté" thumbLabels={["Part de nouveauté"]} min={0} max={60} step={5} value={[bold()]} onValueChange={(v: number[]) => setBold(v[0])} /><span class="tnum w-9 text-right">{bold()} %</span></div></Setting>
        <Setting title="Écouter le son des morceaux" text="Un modèle tourne sur le serveur, rien ne sort. 4 120 morceaux sur 6 480."><Toggle label="Écouter le son des morceaux" checked={ear()} onChange={setEar} /></Setting><Setting title="Heure" text="Suit les heures calmes du serveur."><span class="tnum">03:20</span><LinkButton size="sm" variant="ghost" to="/serveur/reglages">Changer</LinkButton></Setting></Box></Section>
    </Page>
  )
}

/* ---- Accounts and devices ---- */
export const AccountPage = () => {
  const id = useId()
  const go = useNavigate()
  const a = createMemo(() => accounts().find((x) => x.id === id()) ?? accounts()[0])
  const mine = () => appliances().filter((d) => d.account === a().id)
  const [ask, setAsk] = createSignal<null | "off" | "del">(null)
  const [can, setCan] = createSignal<Record<string, boolean>>({ "Télécharger pour écouter hors ligne": true, "Demander des ajouts": true, "Corriger les tags": a().role === "admin", "Créer des liens de partage": false })
  return (
    <Page narrow><Head title={a().name} text={a().invited ? `Invitation envoyée, pas encore utilisée.` : `${a().role === "admin" ? "Administrateur" : "Membre"} depuis ${a().since}. Vu ${a().seen}.`}><Show when={a().invited} fallback={<Pick label="Rôle" class="min-w-36" value={a().role} onChange={(v) => { if (a().id === "alex") toast("Il faut garder au moins un administrateur"); else setAccounts((l) => l.map((x) => (x.id === a().id ? { ...x, role: v as "admin" } : x))) }} options={[{ value: "admin", label: "Administrateur" }, { value: "membre", label: "Membre" }]} />}><Button variant="outline" onClick={() => toast("Nouveau lien copié")}><Icon of={Copy} />Copier un nouveau lien</Button></Show></Head>
      <Show when={a().off}><div class="mb-6 rounded-xl border bg-warn-bg px-4 py-3 text-warn">Compte coupé : il ne peut plus se connecter. Rien n’est effacé.</div></Show>
      <Stats class="mb-9" items={[{ label: "Appareils", value: String(mine().length) }, { label: "Téléchargé", value: a().stored }, { label: "Playlists", value: String(a().playlists) }, { label: "Adresse", value: a().invited ? "Aucune" : "Vérifiée", note: a().mail }]} />
      <Section title="Ce que ce compte peut faire"><Box><For each={Object.keys(can())}>{(k) => <Setting title={k}><Toggle label={k} checked={can()[k]} onChange={(v) => setCan((c) => ({ ...c, [k]: v }))} /></Setting>}</For><Setting title="Qualité hors de la maison" text="À la maison, toujours le fichier d’origine."><Pick label="Qualité hors de la maison" value="128" onChange={() => {}} options={[{ value: "origine", label: "Fichier d’origine" }, { value: "192", label: "Opus 192" }, { value: "128", label: "Opus 128" }, { value: "96", label: "Opus 96" }]} /></Setting></Box></Section>
      <Section title="Appareils"><Box><For each={mine()} fallback={<Blank icon={KeyRound} title="Aucun appareil" text="Ils apparaîtront à la première connexion." />}>{(d) => <Row icon={deviceIcon[d.kind]} title={d.name} text={`Mélodie ${d.version}, vu ${d.seen}`}><Button size="sm" variant="ghost" onClick={() => { setAppliances((l) => l.filter((x) => x.id !== d.id)); toast(`${d.name} est déconnecté`) }}>Déconnecter</Button></Row>}</For></Box></Section>
      <Show when={a().id !== "alex"}><Section title="Fermer ce compte"><Box><Setting title={a().off ? "Rouvrir l’accès" : "Couper l’accès"} text="Ses appareils sont déconnectés, ses données restent."><Button size="sm" variant="outline" onClick={() => (a().off ? setAccounts((l) => l.map((x) => (x.id === a().id ? { ...x, off: false } : x))) : setAsk("off"))}>{a().off ? "Rouvrir" : "Couper"}</Button></Setting><Setting title="Supprimer le compte" text="Ses playlists, favoris et écoutes disparaissent avec lui."><Button size="sm" variant="destructive" onClick={() => setAsk("del")}>Supprimer</Button></Setting></Box></Section></Show>
      <p class="mt-5 max-w-[68ch] text-muted-foreground">Un administrateur ne voit ni les écoutes, ni les playlists, ni les favoris des autres.</p>
      <Confirm open={ask() === "off"} title={`Couper l’accès de ${a().name} ?`} text="Ses appareils s’arrêtent tout de suite. Tu peux rouvrir l’accès quand tu veux." yes="Couper" onClose={() => setAsk(null)} onYes={() => setAccounts((l) => l.map((x) => (x.id === a().id ? { ...x, off: true } : x)))} />
      <Confirm open={ask() === "del"} title={`Supprimer ${a().name} ?`} text="Une copie de ses données est préparée et reste téléchargeable 30 jours. Ensuite, tout est effacé." yes="Supprimer" onClose={() => setAsk(null)} onYes={() => { const x = a(); void go({ to: "/serveur/comptes" as never }); setTimeout(() => { setAccounts((l) => l.filter((y) => y.id !== x.id)); setAppliances((l) => l.filter((d) => d.account !== x.id)); toast(`${x.name} est supprimé`) }, 60) }} />
    </Page>
  )
}
export const AccountRows = () => (
  <Box><For each={accounts()}>{(a) => <L to={`/serveur/compte/${a.id}`} class="block border-b border-line last:border-b-0 hover:bg-raised"><Row icon={UserRound} title={<span class="flex items-center gap-2">{a.name}<Show when={a.id === "alex"}><Tag>Toi</Tag></Show></span>} text={a.invited ? "Jamais connecté" : `${plural(appliances().filter((d) => d.account === a.id).length, "appareil")}, vu ${a.seen}`}><Show when={!a.off} fallback={<Tag tone="warn">Coupé</Tag>}><Show when={!a.invited} fallback={<Tag tone="info">Invité</Tag>}><span class="text-muted-foreground">{a.role === "admin" ? "Administrateur" : "Membre"}</span></Show></Show><Icon of={ChevronRight} class="text-tertiary" /></Row></L>}</For></Box>
)
export const Appliances = () => {
  const [kill, setKill] = createSignal<string | null>(null)
  const one = () => appliances().find((d) => d.id === kill())
  return (
    <Page><Head title="Appareils" text="Tous les appareils de tous les comptes, et où en est leur copie de la bibliothèque." />
      <Grid cols="minmax(0,1.5fr) minmax(0,1fr) 5rem minmax(0,1.3fr) 6rem 7rem" head={["Appareil", "Compte", "Version", "Copie de la bibliothèque", "Téléchargé", ""]} right={[4, 5]} empty="Aucun appareil." rows={appliances()} row={(d) => ({ sub: `${nameOf(d.account)}, ${d.sync.toLowerCase()}`, cells: [<span class="flex items-center gap-3"><Icon of={deviceIcon[d.kind]} class="text-muted-foreground" /><span class="min-w-0"><Two main={d.name} sub={d.online ? "En ligne" : `Vu ${d.seen}`} /></span></span>, <span class="block truncate">{nameOf(d.account)}</span>, <span class={cn("tnum", d.version !== "2.0.0" ? "text-warn" : "text-muted-foreground")}>{d.version}</span>, <span class={cn("block truncate", d.late ? "text-warn" : "text-muted-foreground")}>{d.sync}</span>, <span class="tnum text-muted-foreground">{d.stored}</span>, <Button size="sm" variant="ghost" onClick={() => setKill(d.id)}>Déconnecter</Button>] })} />
      <p class="mt-4 max-w-[68ch] text-muted-foreground">Le téléphone en 1.9.2 marche encore. En dessous de 1.8, un appareil doit être mis à jour pour se connecter.</p>
      <Confirm open={!!kill()} title={`Déconnecter « ${one()?.name} » ?`} text="La musique s’y arrête et ses téléchargements ne se liront plus. Il pourra se reconnecter avec le compte." yes="Déconnecter" onClose={() => setKill(null)} onYes={() => { const k = kill(); setAppliances((l) => l.filter((x) => x.id !== k)) }} />
    </Page>
  )
}

/* ---- Outside services ---- */
export const Services = () => {
  const [on, setOn] = createSignal<Record<string, boolean>>({ photos: true, bios: true, youtube: true, listenbrainz: false, versions: true })
  const rows: { id: string; icon: IconNode; name: string; text: string; out: string }[] = [
    { id: "photos", icon: Image, name: "Photos d’artistes", text: "Gardées sur le serveur après le premier affichage", out: "L’identifiant de l’artiste" }, { id: "bios", icon: BookOpen, name: "Présentations d’artistes", text: "Wikipédia, dans la langue de chacun", out: "L’identifiant de l’artiste" },
    { id: "youtube", icon: Video, name: "Playlists YouTube liées", text: "3 playlists suivies, vérifiées chaque jour", out: "L’adresse de la playlist" }, { id: "listenbrainz", icon: Disc3, name: "ListenBrainz", text: "Chaque compte choisit s’il envoie ses écoutes", out: "Les écoutes des comptes qui l’ont demandé" }, { id: "versions", icon: CloudUpload, name: "Nouvelles versions de Mélodie", text: "Une vérification par jour sur GitHub", out: "Rien d’autre que la demande" },
  ]
  return (
    <Page narrow><Head title="Services extérieurs" text="Tout est facultatif. Coupé, le serveur n’appelle personne." />
      <Box><For each={rows}>{(r) => <Row stack icon={r.icon} title={r.name} text={<>{r.text}<span class="block">Ce qui sort : {r.out.toLowerCase()}</span></>}><Show when={on()[r.id]}><Tag tone="ok">Répond</Tag></Show><Toggle label={r.name} checked={on()[r.id]} onChange={(v) => setOn((o) => ({ ...o, [r.id]: v }))} /></Row>}</For></Box>
      <Section title="Appels d’aujourd’hui"><Stats items={[{ label: "Réussis", value: "64" }, { label: "Refusés", value: "2", note: "réessayés dans l’heure" }, { label: "Reçus", value: "8,1 Mo" }, { label: "Coupés", value: on().listenbrainz ? "0" : "1", note: on().listenbrainz ? undefined : "ListenBrainz" }]} /></Section>
    </Page>
  )
}

/* ---- Server settings ---- */
export const ServerSettings = () => (
  <Page narrow><Head title="Réglages du serveur" text="Pour tous les comptes. Les tiens sont dans ton profil." />
    <Section title="Général"><Box><Setting title="Nom du serveur" text="Affiché à la connexion."><Input aria-label="Nom du serveur" defaultValue="Mélodie" class="w-56" /></Setting><Setting title="Langue des nouveaux comptes"><Pick label="Langue" value="auto" onChange={() => {}} options={[{ value: "auto", label: "Celle du navigateur" }, { value: "fr", label: "Français" }, { value: "en", label: "Anglais" }]} /></Setting><Setting title="Heures calmes" text="Analyse du son, mixes, sauvegarde et ménage attendent ces heures."><span class="flex items-center gap-2"><Pick label="Début" class="min-w-24" value="2" onChange={() => {}} options={[0, 1, 2, 3].map((h) => ({ value: String(h), label: `0${h}:00` }))} />à<Pick label="Fin" class="min-w-24" value="6" onChange={() => {}} options={[5, 6, 7, 8].map((h) => ({ value: String(h), label: `0${h}:00` }))} /></span></Setting></Box></Section>
    <Section title="Conversion audio" text="Seulement quand un appareil demande plus léger que le fichier d’origine."><Box><Setting title="Autoriser la conversion"><Toggle label="Autoriser la conversion" checked onChange={() => {}} /></Setting><Setting title="Qualité proposée d’abord"><Pick label="Qualité" value="128" onChange={() => {}} options={[{ value: "192", label: "Opus 192" }, { value: "128", label: "Opus 128" }, { value: "96", label: "Opus 96" }]} /></Setting><Setting title="En même temps" text="Une écoute passe toujours avant un téléchargement."><Pick label="Conversions en même temps" class="min-w-24" value="4" onChange={() => {}} options={["1", "2", "4", "8"].map((v) => ({ value: v, label: v }))} /></Setting></Box></Section>
    <Section title="Comptes"><Box><Setting title="Demander des ajouts" text="Permis aux nouveaux membres."><Toggle label="Demander des ajouts" checked onChange={() => {}} /></Setting><Setting title="Garder le journal des connexions"><Pick label="Durée" value="90" onChange={() => {}} options={[{ value: "30", label: "30 jours" }, { value: "90", label: "90 jours" }, { value: "365", label: "1 an" }]} /></Setting></Box></Section>
    <Section title="Fixé à l’installation" text="Ces valeurs viennent de la configuration du conteneur. Elles se changent là-bas, puis au redémarrage."><Box><dl class="grid sm:grid-cols-[13rem_minmax(0,1fr)]"><For each={[["Adresse publique", "https://musique.exemple.fr"], ["Dossier de musique", "/musique, lecture seule"], ["Cache", "/cache, 20 Go au plus"], ["Sauvegardes", "/sauvegardes"], ["Fournisseur de connexion", "https://connexion.exemple.fr"], ["Base de données", "PostgreSQL 18, réseau interne"], ["Secrets", "3 fichiers lus, jamais affichés"]]}>{([k, v]) => <><dt class="flex items-center gap-2 px-4 pt-2.5 text-muted-foreground sm:border-b sm:border-line sm:py-2.5"><Icon of={Lock} class="size-3.5 text-tertiary" />{k}</dt><dd class="border-b border-line px-4 pb-2.5 break-words max-sm:pl-10 sm:py-2.5">{v}</dd></>}</For></dl></Box></Section>
  </Page>
)

/* ---- Storage ---- */
export const Storage = () => {
  const [cache, setCache] = createSignal([{ id: "opus", name: "Morceaux convertis", text: "Refaits à la demande", go: 7.4 }, { id: "covers", name: "Pochettes et photos", text: "4 tailles par image", go: 3.1 }, { id: "ondes", name: "Aperçus et divers", text: "Fichiers de travail", go: 0.7 }])
  const used = () => cache().reduce((n, x) => n + x.go, 0)
  const [max, setMax] = createSignal(20)
  const pct = () => (100 * used()) / max()
  return (
    <Page narrow><Head title="Stockage" text="Ce que Mélodie occupe, et ce qui peut être vidé sans rien perdre." />
      <Section title="Disques"><Box><div class="border-b border-line px-4 py-3.5"><div class="mb-2 flex justify-between gap-4"><span class="font-medium">Musique</span><span class="tnum text-muted-foreground">214 Go lus, 1,3 To libres sur 2 To</span></div><Meter value={35} label="Disque de la musique" /></div><div class="px-4 py-3.5"><div class="mb-2 flex justify-between gap-4"><span class="font-medium">Système</span><span class="tnum text-muted-foreground">Base et cache : 11,6 Go, 188 Go libres sur 480 Go</span></div><Meter value={61} label="Disque du système" /></div></Box></Section>
      <Section title="Cache" text="Tout se recalcule. Le plus ancien part en premier quand la limite est atteinte." action={<Button size="sm" variant="outline" onClick={() => { setCache((l) => l.map((x) => ({ ...x, go: 0 }))); toast("Cache vidé") }}><Icon of={Trash2} />Tout vider</Button>}><Box>
        <div class="border-b border-line px-4 py-3.5"><div class="mb-2 flex justify-between gap-4"><span class="font-medium">{num(Math.round(used() * 10) / 10)} Go utilisés</span><span class="tnum text-muted-foreground">limite : {max()} Go</span></div><Meter value={Math.min(100, pct())} label="Cache" tone={pct() > 90 ? "warn" : undefined} /></div>
        <For each={cache()}>{(c) => <Row title={c.name} text={c.text}><span class="tnum text-muted-foreground">{num(c.go)} Go</span><Button size="sm" variant="ghost" disabled={!c.go} onClick={() => { setCache((l) => l.map((x) => (x.id === c.id ? { ...x, go: 0 } : x))); toast(`${c.name} : vidé`) }}>Vider</Button></Row>}</For>
        <Setting title="Limite"><div class="flex w-60 items-center gap-3"><Slider aria-label="Limite du cache" thumbLabels={["Limite du cache"]} min={5} max={100} step={5} value={[max()]} onValueChange={(v: number[]) => setMax(v[0])} /><span class="tnum w-14 shrink-0 text-right whitespace-nowrap">{max()} Go</span></div></Setting></Box></Section>
      <Section title="Base de données" text="Ce qui ne peut pas être recalculé est ici, et donc dans les sauvegardes."><Box><For each={[["Écoutes", "18 951 lignes", 38], ["Bibliothèque et tags", "6 480 morceaux", 214], ["Ressemblances et formes d’onde", "Recalculables", 141], ["Playlists, favoris, notes", "3 comptes", 4], ["Tâches et journal", "90 jours", 15]] as [string, string, number][]}>{([n, t, v]) => <Row title={n} text={t}><span class="tnum text-muted-foreground">{v} Mo</span></Row>}</For></Box></Section>
    </Page>
  )
}

/* ---- Backups ---- */
export const Backups = () => {
  const [list, setList] = createSignal([["Cette nuit, 03:10", "96 Mo", "Relue"], ["Hier, 03:10", "96 Mo", "Relue"], ["22 déc., 03:10", "95 Mo", "Relue"], ["21 déc., 03:10", "95 Mo", "Relue"], ["Dimanche 13 déc.", "94 Mo", "Restaurée pour de vrai"], ["1er décembre", "92 Mo", "Restaurée pour de vrai"]] as [string, string, string][])
  const [how, setHow] = createSignal<string | null>(null)
  return (
    <Page narrow><Head title="Sauvegardes" text="Comptes, playlists, favoris, écoutes et réglages. Pas les fichiers de musique."><Button onClick={() => { setList((l) => [["À l’instant", "96 Mo", "Relue"], ...l]); toast("Sauvegarde faite, la musique ne s’est pas arrêtée") }}><Icon of={Archive} />Sauvegarder</Button></Head>
      <Section title="Ce qui est gardé"><Grid cols="minmax(0,1fr) 5rem minmax(0,12rem) 11rem" head={["Quand", "Taille", "Vérification", ""]} right={[1, 3]} empty="Aucune sauvegarde." rows={list()} row={([w, s, v]) => ({ sub: `${s}, ${v.toLowerCase()}`, cells: [<span class="font-medium">{w}</span>, <span class="tnum text-muted-foreground">{s}</span>, <Tag tone="ok"><Icon of={Check} class="size-3" />{v}</Tag>, <span class="flex justify-end gap-1"><IconButton icon={Download} size="icon-sm" label="Télécharger" onClick={() => toast("Le fichier se téléchargerait")} /><Button size="sm" variant="ghost" onClick={() => setHow(w)}>Restaurer</Button></span>] })} /></Section>
      <Section title="Rythme"><Box><Setting title="Chaque nuit" text="Dans le dossier /sauvegardes, à copier ailleurs par tes propres moyens."><Toggle label="Chaque nuit" checked onChange={() => {}} /></Setting><Setting title="Garder"><Pick label="Garder" value="mix" onChange={() => {}} options={[{ value: "mix", label: "7 jours, 4 semaines, 6 mois" }, { value: "30", label: "30 jours" }]} /></Setting><Setting title="Essai de restauration" text="Une fois par mois, sur une base à part. Le dernier a retrouvé 18 951 écoutes sur 18 951."><Button size="sm" variant="outline" onClick={() => toast("Essai lancé sur une base à part")}>Essayer maintenant</Button></Setting></Box></Section>
      <Sheet open={!!how()} onOpenChange={(o: boolean) => { if (!o) setHow(null) }}><SheetContent class="data-[side=right]:w-full data-[side=right]:sm:max-w-[460px]"><div class="flex flex-col gap-4 p-5"><SheetTitle class="pr-10 text-lg/6 font-semibold">Restaurer : {how()?.toLowerCase()}</SheetTitle><SheetDescription>Le serveur doit être arrêté, donc ça se lance sur la machine et pas depuis cette page.</SheetDescription>
        <div class="flex items-center gap-2 rounded-lg border bg-raised p-3"><code class="min-w-0 flex-1 font-mono text-xs/5 break-words">docker compose run --rm melodie restore /sauvegardes/2026-12-24.dump</code><IconButton icon={Copy} size="icon-sm" label="Copier la commande" onClick={() => toast("Commande copiée")} /></div>
        <ul class="space-y-2 text-muted-foreground"><li>La base d’aujourd’hui est mise de côté avant.</li><li>Tes appareils renvoient ce qu’ils ont fait depuis : jusqu’à 60 jours de favoris, d’écoutes et de playlists reviennent.</li><li>Personne n’a besoin de se reconnecter.</li></ul></div></SheetContent></Sheet>
    </Page>
  )
}

/* ---- Import ---- */
export const ImportPage = () => {
  const [step, setStep] = createSignal<"vide" | "essai" | "fait">("essai")
  const left = [["Harbour Lights (demo)", "Matins lents"], ["Untitled 3", "Longue route"], ["Night Bus (Radio Edit)", "Longue route, Travail"]]
  return (
    <Page narrow><Head title="Import depuis Navidrome" text="Mélodie lit une copie de sa base. Navidrome continue de tourner, rien n’y est changé." />
      <Box><Row stack icon={Database} title="navidrome.db" text="Copie du 24 décembre à 17:50, 84 Mo"><Button size="sm" variant="outline" onClick={() => { setStep("essai"); toast("Copie relue") }}><Icon of={Upload} />Choisir une autre copie</Button></Row></Box>
      <Section title={step() === "fait" ? "Résultat" : "Ce que donnerait l’import"} text={step() === "fait" ? "Terminé en 9 s." : "Un essai : rien n’est encore écrit."}>
        <Grid cols="minmax(0,1fr) 7rem 7rem 7rem" head={["", "Trouvés", "Déjà là", "À ajouter"]} right={[1, 2, 3]} empty="" rows={[["Playlists", 37, 34, 3], ["Favoris", 1204, 1196, 8], ["Notes", 412, 412, 0], ["Écoutes", 18951, 18902, 49]] as [string, number, number, number][]} row={([n, a, b, c]) => ({ sub: `${num(a)} trouvés, ${num(b)} déjà là`, cells: [<span class="font-medium">{n}</span>, <span class="tnum text-muted-foreground">{num(a)}</span>, <span class="tnum text-muted-foreground">{num(step() === "fait" ? a : b)}</span>, <span class="tnum">{num(step() === "fait" ? 0 : c)}</span>] })} />
        <div class="mt-4 flex flex-wrap items-center gap-3"><Button disabled={step() === "fait"} onClick={() => { setStep("fait"); toast("60 éléments ajoutés") }}>{step() === "fait" ? "Importé" : "Importer 60 éléments"}</Button><span class="text-muted-foreground">Ce que tu as changé dans Mélodie n’est jamais écrasé.</span></div></Section>
      <Section title="Morceaux introuvables" text="Présents dans Navidrome, absents du dossier de musique."><Box><For each={left}>{([t, p]) => <Row icon={FileMusic} title={t} text={`Dans : ${p}`}><Button size="sm" variant="ghost" onClick={() => toast("Demande envoyée à Music Manager")}>Demander</Button></Row>}</For></Box></Section>
    </Page>
  )
}

/* ---- Journal ---- */
const levels3: Record<Log["level"], ["none" | "warn" | "bad", string]> = { info: ["none", "Info"], attention: ["warn", "Attention"], erreur: ["bad", "Erreur"] }
export const Journal = () => {
  const [tab, setTab] = createSignal("serveur")
  const [level, setLevel] = createSignal("tous")
  const [from, setFrom] = createSignal("tous")
  const [q, setQ] = createSignal("")
  const [open, setOpen] = createSignal<string | null>(null)
  const [live, setLive] = createSignal(true)
  const [extra, setExtra] = createSignal<Log[]>([])
  onSettled(() => { const t = setInterval(() => { if (live() && tab() === "serveur") setExtra((l) => [{ at: new Date().toLocaleTimeString("fr-FR"), level: "info" as const, from: "analyse", text: "Lot de 200 fichiers lu" }, ...l].slice(0, 4)) }, 6000); return () => clearInterval(t) })
  const list = createMemo(() => [...extra(), ...logs].filter((l) => (level() === "tous" || l.level === level()) && (from() === "tous" || l.from === from()) && l.text.toLowerCase().includes(q().trim().toLowerCase())))
  return (
    <Page><Head title="Journal" text="Ni titre écouté par les autres, ni jeton, ni adresse complète."><Button variant="outline" aria-pressed={live() ? "true" : "false"} onClick={() => setLive((x) => !x)}><Icon of={live() ? Pause : Play} />{live() ? "Figer" : "Suivre"}</Button><Button variant="outline" onClick={() => toast("Le journal se téléchargerait")}><Icon of={Download} />Télécharger</Button></Head>
      <Tabs value={tab()} onChange={setTab} items={[{ id: "serveur", label: "Serveur" }, { id: "gestes", label: "Qui a fait quoi" }]} />
      <Show when={tab() === "serveur"} fallback={<Grid cols="11rem minmax(0,10rem) minmax(0,1fr)" head={["Quand", "Qui", "Quoi"]} empty="" rows={audit} row={([w, who, what]) => ({ cells: [<span class="tnum text-muted-foreground">{w}</span>, <span class="font-medium">{who}</span>, <span>{what}</span>] })} />}>
        <div class="mb-4 flex flex-wrap items-center gap-2"><div class="relative min-w-52 flex-1"><Icon of={Search} class="pointer-events-none absolute top-2 left-2.5 text-tertiary" /><Input aria-label="Chercher dans le journal" placeholder="Chercher dans les messages" class="h-8 pl-8" value={q()} onValueChange={(v: string) => setQ(v)} /></div>
          <Pick label="Niveau" value={level()} onChange={setLevel} options={[{ value: "tous", label: "Tous les niveaux" }, { value: "attention", label: "Attention" }, { value: "erreur", label: "Erreurs" }]} /><Pick label="Partie" value={from()} onChange={setFrom} options={[{ value: "tous", label: "Tout le serveur" }, ...[...new Set(logs.map((l) => l.from))].sort().map((x) => ({ value: x, label: x[0].toUpperCase() + x.slice(1) }))]} /></div>
        <Box><For each={list()} fallback={<p class="px-4 py-10 text-center text-muted-foreground">Aucun message.</p>}>{(l) => { const k = l.at + l.text; return (
          <div class="border-b border-line last:border-b-0"><button type="button" disabled={!l.more} aria-expanded={l.more ? (open() === k ? "true" : "false") : undefined} onClick={() => setOpen((x) => (x === k ? null : k))} class="grid min-h-10 w-full grid-cols-[4.5rem_minmax(0,1fr)_auto] items-center gap-3 px-4 py-2 text-left enabled:hover:bg-raised disabled:cursor-default md:grid-cols-[4.5rem_6rem_minmax(0,1fr)_auto]"><span class="tnum text-muted-foreground">{l.at}</span><span class="truncate text-muted-foreground max-md:hidden">{l.from}</span><span class="md:truncate">{l.text}</span><Show when={l.level !== "info"} fallback={<span />}><Tag tone={levels3[l.level][0]}>{levels3[l.level][1]}</Tag></Show></button>
            <Show when={open() === k}><p class="bg-raised/60 px-4 py-3 text-xs/5 break-words whitespace-pre-line text-muted-foreground md:pl-[13.25rem]">{l.more}</p></Show></div>) }}</For></Box></Show>
    </Page>
  )
}

/* ---- Version ---- */
export const Version = () => (
  <Page narrow><Head title="Version et diagnostic" text="Mélodie 2.0.0, en marche depuis 23 jours."><Button variant="outline" onClick={() => toast("C’est la version la plus récente")}><Icon of={RefreshCw} />Vérifier</Button></Head>
    <Section title="Mise à jour"><Box><Row icon={Check} title="Tu as la version la plus récente" text="Vérifié il y a 3 h"><Button size="sm" variant="ghost" onClick={() => toast("Les nouveautés s’ouvriraient ici")}>Nouveautés</Button></Row><Setting title="Prévenir d’une nouvelle version" text="Le serveur ne se met jamais à jour tout seul."><Toggle label="Prévenir d’une nouvelle version" checked onChange={() => {}} /></Setting></Box></Section>
    <Section title="Ce qui tourne"><Box><For each={[["Serveur", "2.0.0"], ["Base de données", "PostgreSQL 18, structure n° 41"], ["Conversion audio", "ffmpeg 8"], ["Modèle de ressemblance", "Version 1, sur le processeur"], ["Liste des genres", "MusicBrainz, décembre 2026"]]}>{([k, v]) => <Setting title={k}><span class="tnum text-muted-foreground">{v}</span></Setting>}</For></Box></Section>
    <Section title="En cas de souci"><Box><Row stack icon={Copy} title="Rapport de diagnostic" text="Versions, tâches et erreurs. Ni jeton, ni nom de morceau, ni adresse."><Button size="sm" variant="outline" onClick={() => toast("Rapport copié")}>Copier</Button></Row><Row stack icon={FolderSync} title="Reconstruire la bibliothèque" text="Relit tous les fichiers. Playlists, favoris et écoutes restent."><Button size="sm" variant="outline" onClick={() => toast("Reconstruction lancée, environ 8 minutes")}>Reconstruire</Button></Row></Box></Section>
  </Page>
)
export const Planned = () => (
  <Section title="Programmées" text="Les tâches lourdes attendent les heures calmes et laissent toujours passer une écoute."><Grid cols="minmax(0,1.2fr) minmax(0,1.2fr) 7rem minmax(0,1fr) 5rem" head={["Tâche", "Rythme", "Prochaine", "Dernière durée", ""]} right={[4]} empty="" rows={planned} row={(p) => ({ sub: `${p.when}, prochaine ${p.next}`, cells: [<span class="font-medium">{p.name}</span>, <span class="block truncate text-muted-foreground">{p.when}</span>, <span class="tnum text-muted-foreground">{p.next}</span>, <span class="tnum block truncate text-muted-foreground">{p.last}</span>, <Button size="sm" variant="ghost" onClick={() => toast(`${p.name} : lancée`)}>Lancer</Button>] })} /></Section>
)
