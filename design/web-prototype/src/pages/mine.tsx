import { useLocation, useNavigate } from "@tanstack/solid-router"
import { CircleHelp, Download, Ellipsis, FolderPlus, Link2, ListFilter, Pencil, Plus, RotateCcw, Trash2, X } from "lucide"
import { createEffect, createMemo, createSignal, For, Show } from "solid-js"
import { toast } from "solid-sonner"
import { Cover } from "~/components/cover"
import { Blank, Box, Field, Frame, Head, IconButton, LinkButton, Page, Pick, Row, Section, Stats, Stuck, T, Tabs, Tag } from "~/components/kit"
import { Bars } from "~/components/chart"
import { AlbumTile, ArtistTile, Grid, ListActions, Mosaic, StuckActions, Tile, total, TrackTable } from "~/components/tracks"
import { Button } from "~/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "~/components/ui/dialog"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "~/components/ui/dropdown-menu"
import { Input } from "~/components/ui/input"
import { album, artist, artists, genres, mixes, track, tracks } from "~/lib/data"
import { num, plural } from "~/lib/format"
import { Icon } from "~/lib/icon"
import { createPlaylist, deletePlaylist, play, restorePlaylist, set, state } from "~/lib/store"
import { cn } from "~/lib/utils"
import { MixTile, useId } from "~/pages/listen"

export const Mixes = () => (
  <Page><Head title="Mixes" text="Calculés cette nuit par ton serveur, sur tes écoutes et le son de tes morceaux. Les mêmes sur tous tes appareils, même hors ligne."><Button variant="outline" onClick={() => toast("Nouveaux mixes prêts")}><Icon of={RotateCcw} />Recomposer</Button></Head>
    <Grid><For each={mixes}>{(m) => <MixTile m={m} />}</For></Grid>
    <Section title="À partir d’un artiste" text="Un mix immédiat autour de quelqu’un que tu écoutes."><Grid><For each={artists.slice(0, 7)}>{(a) => <ArtistTile a={a} sub={`Mix ${a.genre.toLowerCase()}`} />}</For></Grid></Section>
  </Page>
)
export function MixPage() {
  const id = useId()
  const m = createMemo(() => mixes.find((x) => x.id === id()) ?? mixes[0])
  return (
    <Page>
      <Stuck title={m().name} lead={<Cover id={m().id} of={m().style} colors={m().colors} label={m().name} class="size-8 rounded-[5px]" />}><StuckActions ids={m().trackIds} from={{ label: m().name, to: `/mix/${m().id}` }} /></Stuck>
      <Frame class="mx-1 mb-7 grid items-end gap-6 p-4 sm:grid-cols-[176px_minmax(0,1fr)] sm:p-7"><Cover id={m().id} of={m().style} colors={m().colors} label={m().name} class="aspect-square h-auto w-full rounded-lg max-sm:w-36" />
        <div><h1 class="text-[32px]/9 font-semibold tracking-[-0.025em]">{m().name}</h1><p class="mt-2 max-w-[60ch] text-sm/5 text-muted-foreground">{m().why} {total(m().trackIds)}.</p>
          <div class="mt-5"><ListActions ids={m().trackIds} from={{ label: m().name, to: `/mix/${m().id}` }}><Button variant="outline" class="h-9" onClick={() => { createPlaylist(m().name, [...m().trackIds]); toast(`« ${m().name} » gardé en playlist`) }}><Icon of={Plus} />Garder en playlist</Button></ListActions></div></div>
      </Frame>
      <TrackTable ids={m().trackIds} from={{ label: m().name, to: `/mix/${m().id}` }} cols={["album", "last"]} />
    </Page>
  )
}

export function Favorites() {
  const [tab, setTab] = createSignal("morceaux")
  return (
    <Page><Head title="Favoris" text={tab() === "morceaux" ? total(state.liked) : undefined}><Show when={tab() === "morceaux"}><ListActions ids={state.liked} from={{ label: "Favoris", to: "/favoris" }} /></Show></Head>
      <Tabs value={tab()} onChange={setTab} items={[{ id: "morceaux", label: "Morceaux", count: state.liked.length }, { id: "albums", label: "Albums", count: state.likedAlbums.length }, { id: "artistes", label: "Artistes", count: state.likedArtists.length }]} />
      <Show when={tab() === "morceaux"}><TrackTable ids={state.liked} from={{ label: "Favoris", to: "/favoris" }} cols={["album", "plays"]} /></Show>
      <Show when={tab() === "albums"}><Grid><For each={state.likedAlbums}>{(x) => <AlbumTile a={album(x)} />}</For></Grid></Show>
      <Show when={tab() === "artistes"}><Grid><For each={state.likedArtists}>{(x) => <ArtistTile a={artist(x)} />}</For></Grid></Show>
    </Page>
  )
}

const NewPlaylist = (props: { open: boolean; onClose: () => void }) => {
  const go = useNavigate()
  const [name, setName] = createSignal("")
  return (
    <Dialog open={props.open} onOpenChange={(o: boolean) => { if (!o) props.onClose() }}><DialogContent class="sm:max-w-sm"><DialogTitle>Nouvelle playlist</DialogTitle><DialogDescription class="sr-only">Donne un nom à la playlist</DialogDescription>
      <form class="space-y-4" onSubmit={(e) => { e.preventDefault(); const id = createPlaylist(name().trim() || "Nouvelle playlist"); setName(""); props.onClose(); void go({ to: `/playlist/${id}` as never }) }}>
        <Field label="Nom"><Input autofocus value={name()} onValueChange={(v: string) => setName(v)} placeholder="Soirée d’hiver" /></Field>
        <div class="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={() => props.onClose()}>Annuler</Button><Button type="submit">Créer</Button></div>
      </form></DialogContent></Dialog>
  )
}
export function Playlists() {
  const loc = useLocation(); const go = useNavigate()
  const [dialog, setDialog] = createSignal(false)
  createEffect(() => (loc().search as { nouvelle?: boolean }).nouvelle, (v) => { if (v) setDialog(true) })
  const folders = createMemo(() => [...new Set(state.playlists.map((p) => p.folder).filter(Boolean))] as string[])
  const Tiles = (props: { folder?: string }) => <Grid><For each={state.playlists.filter((p) => p.folder === props.folder)}>{(p) => <Tile to={`/playlist/${p.id}`} title={p.name} onPlay={p.trackIds.length ? () => play([...p.trackIds], 0, { label: p.name, to: `/playlist/${p.id}` }) : undefined} playing={state.from.to === `/playlist/${p.id}`} text={`${plural(p.trackIds.length, "morceau", "morceaux")}${p.auto ? ", automatique" : p.linked ? ", liée à YouTube" : ""}`} art={<Mosaic ids={p.trackIds} />} />}</For></Grid>
  return (
    <Page><Head title="Playlists"><Button variant="outline" onClick={() => toast("Un dossier vide serait créé")}><Icon of={FolderPlus} />Dossier</Button><LinkButton to="/playlists/regles"><Icon of={ListFilter} />Automatique</LinkButton><Button onClick={() => setDialog(true)}><Icon of={Plus} />Nouvelle playlist</Button></Head>
      <Tiles />
      <For each={folders()}>{(f) => <Section title={f}><Tiles folder={f} /></Section>}</For>
      <Section title="Supprimées récemment" text="Gardées 30 jours."><Show when={state.trash.length} fallback={<p class="text-muted-foreground">Aucune.</p>}><Box><For each={state.trash}>{(p) => <Row icon={Trash2} title={p.name} text={`${plural(p.trackIds.length, "morceau", "morceaux")}, ${p.updated}`}><Button size="sm" variant="outline" onClick={() => restorePlaylist(p.id)}>Reprendre</Button></Row>}</For></Box></Show></Section>
      <NewPlaylist open={dialog()} onClose={() => { setDialog(false); void go({ to: "/playlists" as never, search: {} as never, replace: true }) }} />
    </Page>
  )
}
export function PlaylistPage() {
  const id = useId(); const go = useNavigate()
  const p = createMemo(() => state.playlists.find((x) => x.id === id()))
  const [edit, setEdit] = createSignal(false)
  const from = () => ({ label: p()!.name, to: `/playlist/${id()}` })
  const remove = (ids: string[]) => { set((s) => { const x = s.playlists.find((y) => y.id === id())!; x.trackIds = x.trackIds.filter((y) => !ids.includes(y)) }); toast(`${plural(ids.length, "morceau retiré", "morceaux retirés")}`) }
  return (
    <Show when={p()} fallback={<Page><Blank icon={Trash2} title="Cette playlist n’existe plus" text="Elle est peut-être dans les supprimées récemment."><LinkButton to="/playlists">Voir les playlists</LinkButton></Blank></Page>}>
      {(pl) => (
        <Page>
          <Stuck title={pl().name}><StuckActions ids={pl().trackIds} from={from()} /></Stuck>
          <Frame class="mx-1 mb-7 grid items-end gap-6 p-4 sm:grid-cols-[176px_minmax(0,1fr)] sm:p-7"><Mosaic ids={pl().trackIds} class="max-sm:w-36" />
            <div class="min-w-0">
              <Show when={edit()} fallback={<><h1 class="text-[32px]/9 font-semibold tracking-[-0.025em]">{pl().name}</h1><Show when={pl().desc}><p class="mt-2 text-sm/5">{pl().desc}</p></Show></>}>
                <div class="max-w-md space-y-2"><Input aria-label="Nom" value={pl().name} onValueChange={(v: string) => { set((s) => { s.playlists.find((y) => y.id === id())!.name = v }) }} class="h-10 text-lg font-semibold" /><Input aria-label="Description" placeholder="Description" value={pl().desc ?? ""} onValueChange={(v: string) => { set((s) => { s.playlists.find((y) => y.id === id())!.desc = v }) }} /></div>
              </Show>
              <p class="mt-1.5 flex flex-wrap items-center gap-2 text-sm/5 text-muted-foreground">{pl().trackIds.length ? total(pl().trackIds) : "Vide"}, {pl().updated}<Show when={pl().auto}><Tag tone="info">Automatique, {pl().auto}</Tag></Show><Show when={pl().linked}><Tag tone="info"><Icon of={Link2} class="size-3" />{pl().linked}</Tag></Show></p>
              <div class="mt-5"><ListActions ids={pl().trackIds} from={from()}>
                <Show when={edit()}><Button variant="outline" class="h-9" onClick={() => setEdit(false)}>Terminer</Button></Show>
                <DropdownMenu><DropdownMenuTrigger aria-label="Autres actions" class="grid size-9 place-items-center rounded-lg border bg-secondary text-muted-foreground hover:bg-accent hover:text-foreground"><Icon of={Ellipsis} /></DropdownMenuTrigger>
                  <DropdownMenuContent align="start" class="min-w-52"><DropdownMenuItem onSelect={() => setEdit(true)}><Icon of={Pencil} />Renommer et décrire</DropdownMenuItem><DropdownMenuItem onSelect={() => toast("Aucun doublon")}><Icon of={CircleHelp} />Chercher les doublons</DropdownMenuItem><Show when={pl().auto}><DropdownMenuItem onSelect={() => void go({ to: "/playlists/regles" as never })}><Icon of={ListFilter} />Changer les règles</DropdownMenuItem></Show><DropdownMenuItem onSelect={() => toast("Fichier M3U téléchargé")}><Icon of={Download} />Exporter</DropdownMenuItem><DropdownMenuSeparator /><DropdownMenuItem variant="destructive" onSelect={() => { const x = id(); void go({ to: "/playlists" as never }); deletePlaylist(x) }}><Icon of={Trash2} />Supprimer</DropdownMenuItem></DropdownMenuContent></DropdownMenu>
              </ListActions></div>
            </div>
          </Frame>
          <Show when={pl().missing}><Box class="mb-5"><For each={pl().missing}>{(m) => <Row icon={Link2} title={<span class="text-muted-foreground">{m}</span>} text="Dans la playlist YouTube, pas encore dans ta bibliothèque"><Button size="sm" variant="outline" onClick={() => toast("Demande envoyée à Music Manager")}><Icon of={Plus} />Ajouter</Button></Row>}</For></Box></Show>
          <Show when={pl().trackIds.length} fallback={<Box><Blank icon={Plus} title="Rien pour l’instant" text="Clic droit sur un morceau, puis « Ajouter à une playlist »."><LinkButton to="/morceaux">Voir les morceaux</LinkButton></Blank></Box>}><TrackTable ids={pl().trackIds} from={from()} cols={["album", "plays"]} onRemove={pl().auto ? undefined : remove} /></Show>
        </Page>
      )}
    </Show>
  )
}

type R = { id: number; field: string; op: string; val: string }
const fields: Record<string, { label: string; ops: string[]; vals: string[] | null; test: (t: (typeof tracks)[number], op: string, v: string) => boolean }> = {
  genre: { label: "Genre", ops: ["est", "n’est pas"], vals: genres, test: (t, o, v) => (album(t.albumId).genre === v) === (o === "est") },
  annee: { label: "Année", ops: ["après", "avant"], vals: null, test: (t, o, v) => (o === "après" ? album(t.albumId).year >= +v : album(t.albumId).year <= +v) },
  ecoutes: { label: "Écoutes", ops: ["au plus", "au moins"], vals: null, test: (t, o, v) => (o === "au plus" ? t.plays <= +v : t.plays >= +v) },
  bpm: { label: "Tempo", ops: ["au moins", "au plus"], vals: null, test: (t, o, v) => (o === "au plus" ? t.bpm <= +v : t.bpm >= +v) },
}
export function Rules() {
  const go = useNavigate()
  const [name, setName] = createSignal("Rapides, peu écoutés")
  const [mode, setMode] = createSignal("toutes")
  const [rules, setRules] = createSignal<R[]>([{ id: 1, field: "bpm", op: "au moins", val: "110" }, { id: 2, field: "ecoutes", op: "au plus", val: "20" }])
  const ids = createMemo(() => tracks.filter((t) => rules()[mode() === "toutes" ? "every" : "some"]((r) => fields[r.field].test(t, r.op, r.val))).map((t) => t.id))
  const change = (id: number, x: Partial<R>) => setRules((rs) => rs.map((r) => (r.id === id ? { ...r, ...x } : r)))
  return (
    <Page><Head title="Playlist automatique" text="Elle se remplit seule à chaque nouveau morceau et à chaque écoute."><LinkButton to="/playlists" variant="ghost">Annuler</LinkButton><Button onClick={() => { const id = createPlaylist(name(), [...ids()]); set((s) => { const p = s.playlists.find((x) => x.id === id)!; p.auto = plural(rules().length, "règle"); p.updated = "se met à jour seule" }); void go({ to: `/playlist/${id}` as never }) }}>Enregistrer</Button></Head>
      <div class="mb-8 max-w-2xl space-y-5">
        <Field label="Nom"><Input value={name()} onValueChange={(v: string) => setName(v)} /></Field>
        <div><div class="mb-2 flex items-center gap-2 font-medium">Garder les morceaux qui suivent <Pick label="Combinaison" value={mode()} onChange={setMode} class="min-w-40" options={[{ value: "toutes", label: "toutes les règles" }, { value: "une", label: "au moins une règle" }]} /></div>
          <Box><For each={rules()} keyed={(r: R) => r.id}>{(r) => (
            <div class="flex flex-wrap items-center gap-2 border-b border-line p-2.5 last:border-b-0">
              <Pick label="Champ" class="min-w-28" value={r().field} onChange={(v) => change(r().id, { field: v, op: fields[v].ops[0], val: fields[v].vals?.[0] ?? (v === "annee" ? "2020" : "100") })} options={Object.entries(fields).map(([value, f]) => ({ value, label: f.label }))} />
              <Pick label="Comparaison" class="min-w-28" value={r().op} onChange={(v) => change(r().id, { op: v })} options={fields[r().field].ops.map((o) => ({ value: o, label: o }))} />
              <Show when={fields[r().field].vals} fallback={<Input aria-label="Valeur" type="number" class="w-24" value={r().val} onValueChange={(v: string) => change(r().id, { val: v })} />}>{(vs) => <Pick label="Valeur" value={r().val} onChange={(v) => change(r().id, { val: v })} options={vs().map((o) => ({ value: o, label: o }))} />}</Show>
              <span class="flex-1" /><IconButton icon={X} size="icon-sm" label="Retirer la règle" onClick={() => setRules((x) => x.filter((y) => y.id !== r().id))} />
            </div>
          )}</For></Box>
          <Button variant="ghost" size="sm" class="mt-2" onClick={() => setRules((x) => [...x, { id: Date.now(), field: "genre", op: "est", val: genres[0] }])}><Icon of={Plus} />Ajouter une règle</Button>
        </div>
      </div>
      <Section title="Aperçu" text={ids().length ? total(ids()) : "Aucun morceau ne correspond."}><Show when={ids().length}><TrackTable ids={ids().slice(0, 12)} from={{ label: name(), to: "/playlists/regles" }} cols={["album", "plays"]} /></Show></Section>
    </Page>
  )
}

export function HistoryPage() {
  const [dev, setDev] = createSignal("tous")
  const days = createMemo(() => state.history.map((d) => ({ ...d, rows: d.rows.filter((r) => dev() === "tous" || r.device === dev()) })).filter((d) => d.rows.length))
  return (
    <Page><Head title="Historique" text="Chaque écoute, sur tous tes appareils."><Pick label="Appareil" value={dev()} onChange={setDev} options={[{ value: "tous", label: "Tous les appareils" }, ...["PC du bureau", "Portable", "Ce navigateur"].map((x) => ({ value: x, label: x }))]} /><LinkButton to="/reglages/donnees">Exporter ou effacer</LinkButton></Head>
      <For each={days()}>{(d) => <Section title={d.day}><Box><For each={d.rows}>{(r) => { const t = track(r.id); const a = album(t.albumId); return (
        <div class="group/h grid min-h-13 grid-cols-[2.75rem_minmax(0,1fr)_auto] items-center gap-3 border-b border-line px-4 py-2 last:border-b-0 hover:bg-raised md:grid-cols-[2.75rem_minmax(0,2fr)_minmax(0,1.3fr)_7rem_9.5rem_2rem]">
          <span class="tnum text-muted-foreground">{r.at}</span>
          <span class="flex min-w-0 items-center gap-3"><Cover id={a.id} of={a.style} colors={a.colors} label={a.title} class="size-9 rounded-[5px]" /><span class="min-w-0"><T to={`/morceau/${t.id}`} class="block truncate font-medium">{t.title}</T><T to={`/artiste/${t.artistId}`} class="block truncate text-xs/4 text-muted-foreground">{artist(t.artistId).name}</T></span></span>
          <span class="hidden truncate text-muted-foreground md:block">depuis {r.from}</span><span class="hidden truncate text-muted-foreground md:block">{r.device}</span>
          <span class={cn("hidden md:block", r.end === "écouté en entier" ? "text-muted-foreground" : "text-warn")}>{r.end}</span>
          <IconButton icon={Trash2} size="icon-sm" label="Effacer cette écoute" class="md:opacity-0 md:group-focus-within/h:opacity-100 md:group-hover/h:opacity-100" onClick={() => { set((s) => { const x = s.history.find((y) => y.day === d.day)!; x.rows = x.rows.filter((y) => y.at !== r.at) }); toast("Écoute effacée") }} />
        </div>) }}</For></Box></Section>}</For>
    </Page>
  )
}

const months = [["janv.", 41], ["févr.", 37], ["mars", 52], ["avr.", 48], ["mai", 61], ["juin", 44], ["juil.", 29], ["août", 26], ["sept.", 58], ["oct.", 73], ["nov.", 66], ["déc.", 51]] as [string, number][]
const hours = [5, 3, 1, 0, 0, 1, 7, 19, 27, 35, 39, 34, 19, 22, 42, 46, 44, 38, 32, 27, 36, 49, 43, 17]
export function YearReview() {
  const top = [...tracks].sort((a, b) => b.plays - a.plays).slice(0, 5).map((t) => t.id)
  const best = ["hugo-quill", "nora-vance", "oslo-motor-club", "petit-seisme", "idris-calloway"]
  return (
    <Page><Head title="Bilan 2026" text="Du 1er janvier à aujourd’hui, calculé sur ton serveur."><Pick label="Année" value="2026" onChange={() => toast("Montrerait une autre année")} class="min-w-24" options={[{ value: "2026", label: "2026" }, { value: "2025", label: "2025" }]} /></Head>
      <Stats class="mb-10" items={[{ label: "Temps d’écoute", value: "586 h", note: "42 h de plus qu’en 2025" }, { label: "Écoutes", value: num(9214), note: `dont ${num(8102)} en entier` }, { label: "Artistes", value: "217", note: "38 jamais écoutés avant" }, { label: "Plus longue série", value: "61 jours", note: "du 2 octobre au 1er décembre" }]} />
      <Section title="Le plus écouté"><Frame class="mx-1 grid grid-cols-2 gap-5 p-4 sm:grid-cols-5 sm:p-6"><For each={best}>{(id, i) => <ArtistTile a={artist(id)} sub={`${[64, 51, 47, 33, 29][i()]} h`} />}</For></Frame></Section>
      <div class="mt-10 grid gap-10 lg:grid-cols-2"><Section title="Par mois" text="Heures d’écoute" class="mt-0"><Bars data={months} unit="h" /></Section><Section title="Dans la journée" text="Heures d’écoute sur l’année, par heure" class="mt-0"><Bars data={hours.map((v, i) => [`${i} h`, v] as [string, number])} unit="h" every={6} /></Section></div>
      <Section title="Les morceaux de l’année"><TrackTable ids={top} from={{ label: "Bilan 2026", to: "/bilan" }} cols={["album", "plays"]} /></Section>
    </Page>
  )
}
