import { Check, CircleHelp, Download, Link2, Plus, Search } from "lucide"
import { createMemo, createSignal, For, Show } from "solid-js"
import { toast } from "solid-sonner"
import { Cover } from "~/components/cover"
import { Blank, Box, Head, LinkButton, Page, Row, Section, Tabs, Tag } from "~/components/kit"
import { plain } from "~/components/palette"
import { Button } from "~/components/ui/button"
import { Input } from "~/components/ui/input"
import { Progress } from "~/components/ui/progress"
import type { Style } from "~/lib/data"
import { Icon } from "~/lib/icon"
import { offline, set, state } from "~/lib/store"
import { cn } from "~/lib/utils"

type Out = { id: string; title: string; artist: string; info: string; why: string; style: Style; colors: string[]; owned?: boolean }
const outside: Out[] = [
  { id: "x1", title: "Tin Season", artist: "Glass Orchard", info: "album de 2023, 10 morceaux", why: "Produit par Elin Marsh, comme Harbour Tide Sessions", style: "triangles", colors: ["#e8e2d0", "#3f5e4d", "#d98f4e", "#22302a"] },
  { id: "x2", title: "Côte à côte", artist: "Halden", info: "album de 2024, 9 morceaux", why: "Souvent écouté par ceux qui aiment Les Lanternes", style: "blocs", colors: ["#1f2a44", "#e9d8a6", "#ca6702", "#94d2bd"] },
  { id: "x3", title: "Harbour Tide Sessions", artist: "Hugo Quill", info: "album de 2021, 9 morceaux", why: "", style: "vagues", colors: ["#1f3b4d", "#e8c37a", "#d9e4e8", "#5a8ca6"], owned: true },
  { id: "x4", title: "Slow Weather", artist: "Hugo Quill", info: "album sorti le mois dernier", why: "Nouvel album d’un artiste que tu suis", style: "cercles", colors: ["#d8dfe3", "#2f4858", "#e8c37a", "#7f9aa8"] },
  { id: "x5", title: "Basement Tapes, Vol. 2", artist: "Nora Vance", info: "EP de 2025, 5 morceaux", why: "Il te manque dans la discographie de Nora Vance", style: "arcs", colors: ["#33121c", "#f1b9a0", "#c8553d", "#f4e3d7"] },
]
export function AddMusic() {
  const [tab, setTab] = createSignal("chercher")
  const [q, setQ] = createSignal("")
  const [asked, setAsked] = createSignal<string[]>([])
  const link = () => /^https?:\/\//.test(q().trim())
  const list = createMemo(() => { const w = plain(q()); return outside.filter((o) => !w || plain(`${o.title} ${o.artist}`).includes(w)) })
  const ask = (title: string, artist: string, id: string) => {
    setAsked((x) => [...x, id])
    set((s) => { s.requests.unshift({ id: `r${Date.now()}`, title, artist, state: "queued", detail: offline() ? "Partira au retour du réseau" : "En attente", pct: 0 }) })
    toast(offline() ? "Demande gardée, elle partira au retour du réseau" : `« ${title} » demandé`)
  }
  const Line = (props: { o: Out; why?: boolean }) => (
    <Row lead={<Cover id={props.o.id} of={props.o.style} colors={props.o.colors} label={props.o.title} class="size-11" />} title={props.o.title} text={<>{props.o.artist}, {props.why ? props.o.why.charAt(0).toLowerCase() + props.o.why.slice(1) : props.o.info}</>}>
      <Show when={props.o.owned} fallback={<Button size="sm" variant="outline" disabled={asked().includes(props.o.id)} onClick={() => ask(props.o.title, props.o.artist, props.o.id)}><Icon of={asked().includes(props.o.id) ? Check : Plus} />{asked().includes(props.o.id) ? "Demandé" : "Ajouter"}</Button>}><Tag>Déjà là</Tag></Show>
    </Row>
  )
  const waiting = () => state.requests.filter((r) => r.state === "question").length
  return (
    <Page><Head title="Ajouter de la musique" text="Music Manager télécharge, range et complète les tags. L’album apparaît ici dès qu’il est prêt." />
      <Tabs value={tab()} onChange={setTab} items={[{ id: "chercher", label: "Chercher" }, { id: "demandes", label: "Demandes", count: state.requests.length }, { id: "questions", label: "Questions", count: waiting() }, { id: "idees", label: "Propositions", count: 4 }]} />
      <Show when={tab() === "chercher"}>
        <form class="mb-6 flex gap-2" onSubmit={(e) => { e.preventDefault(); if (link()) { ask("Album depuis un lien", "à identifier", `l${Date.now()}`); setQ("") } }}>
          <div class="relative flex-1"><Icon of={link() ? Link2 : Search} class="absolute top-2.5 left-3 text-muted-foreground" /><Input aria-label="Album, artiste ou adresse" placeholder="Album, artiste, ou adresse YouTube" value={q()} onValueChange={(v: string) => setQ(v)} class="h-9 pl-9" /></div>
          <Show when={link()}><Button type="submit" class="h-9"><Icon of={Download} />Ajouter depuis ce lien</Button></Show>
        </form>
        <Show when={!link()} fallback={<p class="text-muted-foreground">L’adresse sera comparée à MusicBrainz pour retrouver le bon album.</p>}><Show when={list().length} fallback={<Box><Blank icon={Search} title="Rien trouvé" text="Colle l’adresse d’une vidéo ou d’une playlist YouTube : l’album sera identifié à partir d’elle." /></Box>}><Box><For each={list()}>{(o) => <Line o={o} />}</For></Box></Show></Show>
      </Show>
      <Show when={tab() === "demandes"}><Box><For each={state.requests}>{(r) => (
        <Row icon={r.state === "question" ? CircleHelp : r.state === "done" ? Check : Download} title={r.title} text={<>{r.artist}, {r.detail.charAt(0).toLowerCase() + r.detail.slice(1)}</>}>
          <Show when={r.state === "running"}><Progress value={r.pct} aria-label={`Avancement de ${r.title}`} class="w-28 max-sm:w-16" /></Show>
          <Show when={r.state === "question"}><Button size="sm" onClick={() => setTab("questions")}>Répondre</Button></Show><Show when={r.state === "queued"}><Tag>En attente</Tag></Show><Show when={r.state === "done"}><LinkButton size="sm" to="/album/bord-de-mer">Écouter</LinkButton></Show>
        </Row>)}</For></Box></Show>
      <Show when={tab() === "questions"}><Show when={waiting()} fallback={<Box><Blank icon={Check} title="Aucune question" text="Music Manager a trouvé seul tout ce que tu as demandé." /></Box>}><Edition onDone={() => setTab("demandes")} /></Show></Show>
      <Show when={tab() === "idees"}><Section title="Pour toi" text="À partir de tes écoutes et des artistes que tu suis."><Box><For each={outside.filter((o) => o.why)}>{(o) => <Line o={o} why />}</For></Box></Section></Show>
    </Page>
  )
}
const Edition = (props: { onDone: () => void }) => {
  const [v, setV] = createSignal("a")
  const eds = [{ id: "a", title: "Édition d’origine, 2024", text: "9 morceaux, 38 min. Durées identiques à 1 s près.", tag: "La plus proche" }, { id: "b", title: "Édition augmentée, 2025", text: "12 morceaux, 51 min. Trois morceaux manqueraient." }]
  return (
    <Section title="Quelle édition de « Côte à côte » ?" text="Halden. Les deux correspondent à la vidéo trouvée.">
      <Box><For each={eds}>{(e) => <label class={cn("flex cursor-pointer items-center gap-3 border-b border-line px-4 py-3 last:border-b-0 hover:bg-raised", v() === e.id && "bg-raised")}><input type="radio" name="edition" checked={v() === e.id} onChange={() => setV(e.id)} class="size-4 accent-[var(--primary)]" /><span class="flex-1"><span class="block font-medium">{e.title}</span><span class="text-xs/4 text-muted-foreground">{e.text}</span></span><Show when={e.tag}><Tag tone="ok">{e.tag}</Tag></Show></label>}</For></Box>
      <div class="mt-4 flex gap-2"><Button onClick={() => { set((s) => { const r = s.requests.find((x) => x.state === "question")!; r.state = "queued"; r.detail = "Édition choisie, en attente" }); toast("C’est noté, l’import reprend"); props.onDone() }}>Garder celle-ci</Button><Button variant="ghost" onClick={() => { set((s) => { s.requests = s.requests.filter((x) => x.state !== "question") }); props.onDone() }}>Annuler la demande</Button></div>
    </Section>
  )
}
