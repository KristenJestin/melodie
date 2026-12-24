import { useLocation, useNavigate, useParams } from "@tanstack/solid-router"
import { ArrowDownUp, Disc3, Ellipsis, ExternalLink, Funnel, Heart, History, ListEnd, ListMusic, ListStart, Music, Pause, Pencil, Play, Plus, Search, SquarePen, Tags, UserRound, X } from "lucide"
import { createEffect, createMemo, createSignal, For, Show } from "solid-js"
import { toast } from "solid-sonner"
import { Cover } from "~/components/cover"
import { Blank, Box, Frame, Head, IconButton, L, LinkButton, Page, Pick, Row, Section, Stuck, T, Tabs, Tag } from "~/components/kit"
import { find } from "~/components/palette"
import { AlbumTile, ArtistTile, Grid, LikeButton, ListActions, Mosaic, StuckActions, Tile, total, TrackTable } from "~/components/tracks"
import { Button } from "~/components/ui/button"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "~/components/ui/dropdown-menu"
import { Input } from "~/components/ui/input"
import { Popover, PopoverContent, PopoverTrigger } from "~/components/ui/popover"
import { album, albums, albumTracks, artist, artistAlbums, artists, artistTracks, credits, genres, history, mixes, people, person, slug, track, tracks } from "~/lib/data"
import { long, mmss, num, plural } from "~/lib/format"
import { Icon } from "~/lib/icon"
import { activeDevice, likeAlbum, likeArtist, play, queueLast, queueNext, state, toggle } from "~/lib/store"
import { cn } from "~/lib/utils"

export const useId = () => { const p = useParams({ strict: false } as never) as unknown as () => { id: string }; return () => p().id }

const Shelf = (props: { children: unknown }) => <div class="scroller -mx-1 flex gap-5 overflow-x-auto px-1 pb-2 [&>*]:w-37 [&>*]:shrink-0">{props.children as never}</div>
export const MixTile = (props: { m: (typeof mixes)[number] }) => (
  <Tile to={`/mix/${props.m.id}`} title={props.m.name} text={props.m.why} playing={state.from.to === `/mix/${props.m.id}`} onPlay={() => play(props.m.trackIds, 0, { label: props.m.name, to: `/mix/${props.m.id}` })}
    art={<Cover id={props.m.id} of={props.m.style} colors={props.m.colors} label={props.m.name} class="aspect-square h-auto w-full rounded-lg" />} />
)

export function Home() {
  const resume = () => { const t = track(state.queue[state.index]); return { t, al: album(t.albumId) } }
  const recents = [...new Set(history.flatMap((d) => d.rows.map((r) => track(r.id).albumId)))].slice(0, 8)
  return (
    <Page>
      <h1 class="sr-only">Accueil</h1>
      <Frame class="mx-1 grid items-center gap-6 p-4 sm:grid-cols-[172px_minmax(0,1fr)] sm:p-7">
        <L to={state.from.to} class="max-sm:w-32"><Cover id={resume().al.id} of={resume().al.style} colors={resume().al.colors} label={resume().al.title} class="aspect-square h-auto w-full rounded-lg" /></L>
        <div class="min-w-0">
          <p class="text-muted-foreground">{state.playing ? "En ce moment" : "En pause"} sur {activeDevice().name}</p>
          <p class="mt-1 truncate text-[28px]/8 font-semibold tracking-[-0.02em]">{resume().t.title}</p>
          <p class="mt-1 text-sm/5 text-muted-foreground"><T to={`/artiste/${resume().al.artistId}`}>{artist(resume().al.artistId).name}</T>, <T to={state.from.to}>{state.from.label}</T></p>
          <div class="mt-5 flex flex-wrap items-center gap-2">
            <Button class="h-9 px-4" onClick={toggle}><Icon of={state.playing ? Pause : Play} fill />{state.playing ? "Mettre en pause" : "Reprendre"}</Button>
            <LinkButton to="/lecture" class="h-9 px-3">Paroles et file</LinkButton>
          </div>
        </div>
      </Frame>
      <Section title="Tes mixes" text="Calculés cette nuit par ton serveur." to="/mixes" class="mt-11"><Shelf><For each={mixes}>{(m) => <MixTile m={m} />}</For></Shelf></Section>
      <Section title="Écoutés récemment" to="/historique" more="Historique"><Shelf><For each={recents}>{(id) => <AlbumTile a={album(id)} />}</For></Shelf></Section>
      <Section title="Ajoutés récemment" to="/albums"><Shelf><For each={["bord-de-mer", "seuil", "maree-haute", "fenetres", "peripherique", "miel", "derniere-piste", "heures-creuses"]}>{(id) => <AlbumTile a={album(id)} sub={album(id).added} />}</For></Shelf></Section>
      <Section title="Tu ne les as pas relancés depuis des mois" to="/mix/redecouverte" more="Tout le mix">
        <TrackTable ids={mixes[1].trackIds.slice(0, 5)} from={{ label: "Redécouvertes", to: "/mix/redecouverte" }} cols={["album", "last"]} head={false} />
      </Section>
    </Page>
  )
}

export function SearchPage() {
  const loc = useLocation()
  const [q, setQ] = createSignal("")
  createEffect(() => (loc().search as { q?: string }).q, (v) => { if (v) setQ(String(v)) })
  const [recent, setRecent] = createSignal(["hugo quill", "seuil", "harbour", "velvet"])
  const [tab, setTab] = createSignal("tout")
  const r = createMemo(() => find(q()))
  const none = () => !r().tracks.length && !r().albums.length && !r().artists.length
  const best = createMemo(() => (r().artists[0] ? { to: `/artiste/${r().artists[0].id}`, title: r().artists[0].name, text: `Artiste, ${r().artists[0].genre}`, round: true, c: r().artists[0] } : r().albums[0] ? { to: `/album/${r().albums[0].id}`, title: r().albums[0].title, text: `Album de ${artist(r().albums[0].artistId).name}`, round: false, c: r().albums[0] } : null))
  return (
    <Page>
      <h1 class="sr-only">Recherche</h1>
      <div class="relative mb-6"><Icon of={Search} class="absolute top-3 left-3.5 text-muted-foreground" />
        <Input type="search" aria-label="Chercher" placeholder="Morceau, album, artiste, ou producteur:, bpm:>120, année:1990..1999" value={q()} onValueChange={(v: string) => setQ(v)} class="h-10 rounded-xl bg-raised pl-10 text-sm" />
      </div>
      <Show when={q().trim()} fallback={
        <>
          <Section title="Recherches récentes" text="Gardées dans ce navigateur, jamais envoyées au serveur." action={<Show when={recent().length}><Button size="sm" variant="ghost" onClick={() => setRecent([])}>Effacer</Button></Show>}>
            <div class="flex flex-wrap gap-2"><For each={recent()} fallback={<p class="text-muted-foreground">Aucune.</p>}>{(x) => <Button variant="outline" size="sm" onClick={() => setQ(x)}>{x}</Button>}</For></div>
          </Section>
          <Section title="Par genre" to="/genres"><GenreGrid /></Section>
        </>
      }>
        <Show when={!none()} fallback={<Blank icon={Search} title={`Rien pour « ${q()} »`} text="Vérifie l’orthographe, ou cherche-le ailleurs pour l’ajouter à ta bibliothèque."><LinkButton to="/ajouter"><Icon of={Plus} />Chercher pour l’ajouter</LinkButton></Blank>}>
          <Tabs value={tab()} onChange={setTab} items={[{ id: "tout", label: "Tout" }, { id: "morceaux", label: "Morceaux", count: r().tracks.length }, { id: "albums", label: "Albums", count: r().albums.length }, { id: "artistes", label: "Artistes", count: r().artists.length }]} />
          <Show when={tab() === "tout" && best()}>{(b) => (
            <L to={b().to} class="mb-8 flex items-center gap-4 rounded-xl border bg-raised/60 p-4 hover:bg-raised">
              <Cover round={b().round} id={b().c.id} of={b().c.style} colors={b().c.colors} label={b().title} class="size-18" /><span><span class="block text-lg/6 font-semibold tracking-[-0.01em]">{b().title}</span><span class="text-muted-foreground">{b().text}</span></span>
            </L>
          )}</Show>
          <Show when={(tab() === "tout" || tab() === "morceaux") && r().tracks.length}><Section title="Morceaux"><TrackTable ids={r().tracks.slice(0, tab() === "tout" ? 6 : 40).map((t) => t.id)} from={{ label: `Recherche « ${q()} »`, to: "/recherche" }} cols={["album", "plays"]} head={false} /></Section></Show>
          <Show when={(tab() === "tout" || tab() === "albums") && r().albums.length}><Section title="Albums"><Grid><For each={r().albums}>{(a) => <AlbumTile a={a} />}</For></Grid></Section></Show>
          <Show when={(tab() === "tout" || tab() === "artistes") && r().artists.length}><Section title="Artistes"><Grid><For each={r().artists}>{(a) => <ArtistTile a={a} />}</For></Grid></Section></Show>
        </Show>
      </Show>
    </Page>
  )
}

const GenreGrid = () => (
  <div class="grid grid-cols-2 gap-3 sm:grid-cols-[repeat(auto-fill,minmax(190px,1fr))]">
    <For each={genres}>{(g) => { const al = albums.filter((a) => a.genre === g); return (
      <L to={`/genre/${slug(g)}`} class="flex h-16 items-center gap-3 overflow-hidden rounded-xl border bg-raised/50 pr-3 hover:bg-raised"><Cover id={al[0].id} of={al[0].style} colors={al[0].colors} label={g} class="size-16 rounded-none" /><span class="min-w-0"><span class="block truncate font-medium">{g}</span><span class="text-xs text-muted-foreground">{plural(al.length, "album")}</span></span></L>
    ) }}</For>
  </div>
)
export const Genres = () => <Page><Head title="Genres" text="Lus dans les tags de tes fichiers, les variantes réunies par le serveur." /><GenreGrid /></Page>
export function Genre() {
  const id = useId()
  const name = createMemo(() => genres.find((g) => slug(g) === id()) ?? genres[0])
  const al = createMemo(() => albums.filter((a) => a.genre === name()))
  const ids = createMemo(() => al().flatMap((a) => albumTracks(a.id).map((t) => t.id)))
  const from = () => ({ label: name(), to: `/genre/${id()}` })
  return (
    <Page><Head title={name()} text={total(ids())}><ListActions ids={ids()} from={from()} /></Head>
      <Section title="Albums"><Grid><For each={al()}>{(a) => <AlbumTile a={a} />}</For></Grid></Section>
      <Section title="Les plus écoutés"><TrackTable ids={[...ids()].sort((a, b) => track(b).plays - track(a).plays).slice(0, 10)} from={from()} cols={["album", "plays"]} /></Section>
    </Page>
  )
}

export function LibraryMobile() {
  return <Page><Head title="Bibliothèque" /><Box>
    <For each={[["/playlists", "Playlists", ListMusic], ["/albums", "Albums", Disc3], ["/artistes", "Artistes", UserRound], ["/morceaux", "Morceaux", Music], ["/favoris", "Favoris", Heart], ["/genres", "Genres", Tags], ["/historique", "Historique", History]] as const}>{([to, label, icon]) => <L to={to} class="block border-b border-line last:border-b-0 hover:bg-raised"><Row icon={icon} title={label} /></L>}</For>
  </Box><Section title="Playlists" to="/playlists"><Grid><For each={state.playlists}>{(p) => <Tile to={`/playlist/${p.id}`} title={p.name} text={plural(p.trackIds.length, "morceau", "morceaux")} art={<Mosaic ids={p.trackIds} />} />}</For></Grid></Section></Page>
}

export function Albums() {
  const [sort, setSort] = createSignal("ajout")
  const [kind, setKind] = createSignal("tous")
  const list = createMemo(() => {
    const xs = albums.filter((a) => kind() === "tous" || a.kind === kind())
    if (sort() === "titre") return [...xs].sort((a, b) => a.title.localeCompare(b.title, "fr"))
    if (sort() === "artiste") return [...xs].sort((a, b) => artist(a.artistId).name.localeCompare(artist(b.artistId).name, "fr"))
    if (sort() === "annee") return [...xs].sort((a, b) => b.year - a.year)
    return xs
  })
  return (
    <Page>
      <Head title="Albums" text={plural(list().length, "album")}>
        <Pick label="Type" value={kind()} onChange={setKind} class="min-w-32" options={[{ value: "tous", label: "Tous les types" }, { value: "Album", label: "Albums" }, { value: "EP", label: "EP" }, { value: "Single", label: "Singles" }, { value: "Live", label: "Lives" }]} />
        <Pick label="Trier" value={sort()} onChange={setSort} options={[{ value: "ajout", label: "Ajout récent" }, { value: "titre", label: "Titre" }, { value: "artiste", label: "Artiste" }, { value: "annee", label: "Année" }]} />
      </Head>
      <Grid><For each={list()}>{(a) => <AlbumTile a={a} />}</For></Grid>
    </Page>
  )
}

const More = (props: { ids: string[]; children?: unknown; edit?: () => void }) => (
  <DropdownMenu>
    <DropdownMenuTrigger aria-label="Autres actions" class="grid size-9 place-items-center rounded-lg border bg-secondary text-muted-foreground hover:bg-accent hover:text-foreground"><Icon of={Ellipsis} /></DropdownMenuTrigger>
    <DropdownMenuContent align="start" class="min-w-52">
      <DropdownMenuItem onSelect={() => queueNext(props.ids)}><Icon of={ListStart} />Lire ensuite</DropdownMenuItem>
      <DropdownMenuItem onSelect={() => queueLast(props.ids)}><Icon of={ListEnd} />Ajouter à la file</DropdownMenuItem>
      <DropdownMenuSeparator />
      <DropdownMenuItem onSelect={() => toast("Lien copié")}><Icon of={ExternalLink} />Copier le lien</DropdownMenuItem>
      <DropdownMenuItem onSelect={() => toast("La correction s’ouvrirait ici, envoyée à Music Manager")}><Icon of={SquarePen} />Corriger les tags</DropdownMenuItem>
      {props.children as never}
    </DropdownMenuContent>
  </DropdownMenu>
)

export function AlbumPage() {
  const id = useId()
  const a = createMemo(() => album(id()) ?? albums[0])
  const ids = createMemo(() => albumTracks(a().id).map((t) => t.id))
  const from = () => ({ label: a().title, to: `/album/${a().id}` })
  const others = createMemo(() => artistAlbums(a().artistId).filter((x) => x.id !== a().id))
  const liked = () => state.likedAlbums.includes(a().id)
  const team = createMemo(() => { const m = new Map<string, Set<string>>(); for (const t of albumTracks(a().id)) for (const c of credits(t)) m.set(c.role, new Set([...(m.get(c.role) ?? []), ...c.people])); return [...m].map(([role, p]) => ({ role, people: [...p] })) })
  return (
    <Page>
      <Stuck title={a().title} lead={<Cover id={a().id} of={a().style} colors={a().colors} label={a().title} class="size-8 rounded-[5px]" />}><StuckActions ids={ids()} from={from()} /></Stuck>
      <Frame class="mx-1 mb-7 grid items-end gap-6 p-4 sm:grid-cols-[208px_minmax(0,1fr)] sm:p-7">
        <Cover id={a().id} of={a().style} colors={a().colors} label={a().title} class="aspect-square h-auto w-full rounded-lg max-sm:w-44" />
        <div class="min-w-0">
          <h1 class="text-[32px]/9 font-semibold tracking-[-0.025em]">{a().title}</h1>
          <p class="mt-2 text-sm/5 text-muted-foreground"><T to={`/artiste/${a().artistId}`} class="font-medium text-foreground">{artist(a().artistId).name}</T>, {a().kind.toLowerCase()} de {a().year}</p>
          <p class="mt-0.5 text-sm/5 text-muted-foreground">{total(ids())}</p>
          <div class="mt-5"><ListActions ids={ids()} from={from()}>
            <Button variant="outline" size="icon-lg" aria-pressed={liked() ? "true" : "false"} aria-label={liked() ? "Retirer l’album des favoris" : "Ajouter l’album aux favoris"} onClick={() => likeAlbum(a().id)} class={cn("text-muted-foreground", liked() && "text-brand hover:text-brand")}><Icon of={Heart} fill={liked()} /></Button>
            <More ids={ids()} />
          </ListActions></div>
        </div>
      </Frame>
      <Show when={a().edition}><div class="mb-4 flex flex-wrap items-center gap-2 text-muted-foreground"><Pick label="Édition" value="ici" onChange={() => toast("Montrerait l’autre édition")} options={[{ value: "ici", label: `${a().editionLabel}, ${a().edition}` }, { value: "origine", label: `Édition d’origine, ${a().year}` }]} />2 éditions dans ta bibliothèque</div></Show>
      <TrackTable ids={ids()} from={from()} numbered cols={["last", "plays"]} />
      <div class="mt-10 grid gap-10 lg:grid-cols-2">
        <Section title="L’album" class="mt-0"><dl class="grid grid-cols-[8rem_minmax(0,1fr)] gap-y-2">
          <For each={[["Genre", a().genre], ["Label", a().label], ["Pays", a().country], ["Support", a().support], ["Qualité", a().quality], ["Ajouté", a().added]]}>{([k, v]) => <><dt class="text-muted-foreground">{k}</dt><dd>{v}</dd></>}</For>
        </dl></Section>
        <Section title="Crédits" class="mt-0"><dl class="grid grid-cols-[8rem_minmax(0,1fr)] gap-y-2"><For each={team()}>{(c) => <><dt class="text-muted-foreground">{c.role}</dt><dd class="flex flex-wrap gap-x-3"><For each={c.people}>{(p) => <T to={`/personne/${p}`}>{person(p)!.name}</T>}</For></dd></>}</For></dl></Section>
      </div>
      <Show when={others().length}><Section title={`Autres albums de ${artist(a().artistId).name}`} to={`/artiste/${a().artistId}`}><Shelf><For each={others()}>{(x) => <AlbumTile a={x} sub={`${x.kind}, ${x.year}`} />}</For></Shelf></Section></Show>
    </Page>
  )
}

export const Artists = () => {
  const [sort, setSort] = createSignal("nom")
  const list = createMemo(() => [...artists].sort((a, b) => (sort() === "nom" ? a.name.localeCompare(b.name, "fr") : artistTracks(b.id).reduce((n, t) => n + t.plays, 0) - artistTracks(a.id).reduce((n, t) => n + t.plays, 0))))
  return <Page><Head title="Artistes" text={plural(artists.length, "artiste")}><Pick label="Trier" value={sort()} onChange={setSort} options={[{ value: "nom", label: "Nom" }, { value: "ecoutes", label: "Les plus écoutés" }]} /></Head><Grid><For each={list()}>{(a) => <ArtistTile a={a} sub={plural(artistAlbums(a.id).length, "album")} />}</For></Grid></Page>
}

export function ArtistPage() {
  const id = useId()
  const a = createMemo(() => artist(id()) ?? artists[0])
  const ts = createMemo(() => artistTracks(a().id))
  const top = createMemo(() => [...ts()].sort((x, y) => y.plays - x.plays).map((t) => t.id))
  const from = () => ({ label: a().name, to: `/artiste/${a().id}` })
  const groups = createMemo(() => (["Album", "EP", "Single", "Live"] as const).map((k) => ({ k, label: { Album: "Albums", EP: "EP", Single: "Singles", Live: "Lives" }[k], list: artistAlbums(a().id).filter((x) => x.kind === k) })).filter((g) => g.list.length))
  const guest = createMemo(() => ts().filter((t) => t.feat === a().id))
  const liked = () => state.likedArtists.includes(a().id)
  const [all, setAll] = createSignal(false)
  return (
    <Page>
      <Stuck title={a().name} lead={<Cover round id={a().id} of={a().style} colors={a().colors} label={a().name} class="size-8" />}><StuckActions ids={top()} from={from()} /></Stuck>
      <Frame class="mx-1 mb-8 grid items-center gap-6 p-4 sm:grid-cols-[168px_minmax(0,1fr)] sm:p-7">
        <Cover round id={a().id} of={a().style} colors={a().colors} label={a().name} class="aspect-square h-auto w-full max-sm:w-32" />
        <div class="min-w-0"><h1 class="text-[32px]/9 font-semibold tracking-[-0.025em]">{a().name}</h1><p class="mt-2 text-sm/5 text-muted-foreground">{a().genre}, {a().country}, depuis {a().since}. {num(ts().reduce((n, t) => n + t.plays, 0))} écoutes chez toi.</p>
          <div class="mt-5"><ListActions ids={top()} from={from()}><Button variant="outline" size="icon-lg" aria-pressed={liked() ? "true" : "false"} aria-label={liked() ? "Ne plus suivre" : "Ajouter aux artistes favoris"} onClick={() => likeArtist(a().id)} class={cn("text-muted-foreground", liked() && "text-brand hover:text-brand")}><Icon of={Heart} fill={liked()} /></Button><More ids={top()} /></ListActions></div>
        </div>
      </Frame>
      <Section title="Les plus écoutés" action={<Show when={top().length > 5}><Button size="sm" variant="ghost" onClick={() => setAll((x) => !x)}>{all() ? "Réduire" : `Voir les ${top().length}`}</Button></Show>}><TrackTable ids={all() ? top() : top().slice(0, 5)} from={from()} cols={["album", "plays"]} head={false} /></Section>
      <For each={groups()}>{(g) => <Section title={g.label}><Grid><For each={g.list}>{(x) => <AlbumTile a={x} sub={String(x.year)} />}</For></Grid></Section>}</For>
      <Show when={guest().length}><Section title="Apparaît sur"><Grid><For each={guest()}>{(t) => <AlbumTile a={album(t.albumId)} sub={t.title} />}</For></Grid></Section></Show>
      <Show when={a().bio}><Section title="À propos"><p class="max-w-[68ch] text-sm/6 text-muted-foreground text-pretty">{a().bio}</p></Section></Show>
    </Page>
  )
}

export function PersonPage() {
  const id = useId()
  const p = createMemo(() => person(id()) ?? people[0])
  const rows = createMemo(() => tracks.flatMap((t) => { const roles = credits(t).filter((c) => c.people.includes(p().id)).map((c) => c.role.replace(/^Écrit par/, "Écriture").replace(/^Produit par/, "Production")); return roles.length ? [{ t, roles }] : [] }))
  const roles = createMemo(() => ["Tout", ...new Set(rows().flatMap((r) => r.roles))])
  const [role, setRole] = createSignal("Tout")
  const ids = createMemo(() => rows().filter((r) => role() === "Tout" || r.roles.includes(role())).map((r) => r.t.id))
  const al = createMemo(() => [...new Set(ids().map((x) => track(x).albumId))])
  return (
    <Page><Head title={p().name} text={`${p().what}. ${plural(al().length, "album")} dans ta bibliothèque.`}><ListActions ids={ids()} from={{ label: p().name, to: `/personne/${p().id}` }} /></Head>
      <Tabs value={role()} onChange={setRole} items={roles().map((r) => ({ id: r, label: r, count: r === "Tout" ? undefined : rows().filter((x) => x.roles.includes(r)).length }))} />
      <Section title="Albums"><Shelf><For each={al()}>{(x) => <AlbumTile a={album(x)} />}</For></Shelf></Section>
      <Section title="Morceaux"><TrackTable ids={ids().slice(0, 30)} from={{ label: p().name, to: `/personne/${p().id}` }} cols={["album"]} /></Section>
    </Page>
  )
}

type Rule = { id: number; key: string; val: string }
const filters: Record<string, { label: string; options: string[]; test: (t: (typeof tracks)[number], v: string) => boolean }> = {
  genre: { label: "Genre", options: genres, test: (t, v) => album(t.albumId).genre === v },
  ecoute: { label: "Écoute", options: ["Jamais écouté", "Écouté cette semaine", "Plus de 30 écoutes"], test: (t, v) => (v === "Jamais écouté" ? !t.plays : v === "Plus de 30 écoutes" ? t.plays > 30 : ["aujourd’hui", "hier", "il y a 3 jours"].includes(t.last)) },
  qualite: { label: "Qualité", options: ["Haute résolution", "Sans perte", "MP3"], test: (t, v) => (v === "MP3" ? t.quality.startsWith("MP3") : v === "Sans perte" ? t.quality.startsWith("FLAC") : t.quality.includes("24/")) },
  annees: { label: "Années", options: ["2020 et après", "2010 à 2019", "2000 à 2009", "Avant 2000"], test: (t, v) => { const y = album(t.albumId).year; return v === "2020 et après" ? y >= 2020 : v === "2010 à 2019" ? y >= 2010 && y < 2020 : v === "2000 à 2009" ? y >= 2000 && y < 2010 : y < 2000 } },
}
export function Tracks() {
  const [rules, setRules] = createSignal<Rule[]>([])
  const [open, setOpen] = createSignal(false)
  const [key, setKey] = createSignal<string | null>(null)
  const [sort, setSort] = createSignal("titre")
  const ids = createMemo(() => tracks.filter((t) => rules().every((r) => filters[r.key].test(t, r.val))).sort((a, b) => (sort() === "titre" ? a.title.localeCompare(b.title, "fr") : sort() === "ecoutes" ? b.plays - a.plays : sort() === "duree" ? b.duration - a.duration : b.bpm - a.bpm)).map((t) => t.id))
  return (
    <Page>
      <Head title="Morceaux" text={total(ids())}><ListActions ids={ids()} from={{ label: "Morceaux", to: "/morceaux" }} /></Head>
      <div class="mb-4 flex flex-wrap items-center gap-2">
        <For each={rules()}>{(r) => <span class="flex h-8 items-center gap-1.5 rounded-lg border bg-raised pl-2.5"><span class="text-muted-foreground">{filters[r.key].label}</span>{r.val}<IconButton icon={X} size="icon-sm" label="Retirer ce filtre" onClick={() => setRules((x) => x.filter((y) => y.id !== r.id))} /></span>}</For>
        <Popover open={open()} onOpenChange={(o: boolean) => { setOpen(o); if (!o) setKey(null) }}>
          <PopoverTrigger class="flex h-8 items-center gap-1.5 rounded-lg border border-dashed border-input px-2.5 font-medium text-muted-foreground hover:text-foreground"><Icon of={Funnel} class="size-3.5" />Filtrer</PopoverTrigger>
          <PopoverContent align="start" class="w-52 gap-0 p-1">
            <Show when={key()} fallback={<For each={Object.entries(filters)}>{([k, f]) => <button type="button" onClick={() => setKey(k)} class="h-8 rounded-md px-2 text-left hover:bg-accent">{f.label}</button>}</For>}>
              {(k) => <For each={filters[k()].options}>{(o) => <button type="button" onClick={() => { setRules((x) => [...x.filter((y) => y.key !== k()), { id: Date.now(), key: k(), val: o }]); setOpen(false); setKey(null) }} class="h-8 rounded-md px-2 text-left hover:bg-accent">{o}</button>}</For>}
            </Show>
          </PopoverContent>
        </Popover>
        <Show when={rules().length}><LinkButton to="/playlists/regles" variant="ghost">En faire une playlist automatique</LinkButton></Show>
        <span class="flex-1" /><Icon of={ArrowDownUp} class="size-3.5 text-muted-foreground" /><Pick label="Trier" value={sort()} onChange={setSort} options={[{ value: "titre", label: "Titre" }, { value: "ecoutes", label: "Écoutes" }, { value: "duree", label: "Durée" }, { value: "bpm", label: "Tempo" }]} />
      </div>
      <Show when={ids().length} fallback={<Box><Blank icon={Funnel} title="Aucun morceau avec ces filtres" text="Retire un filtre pour élargir."><Button variant="outline" onClick={() => setRules([])}>Tout retirer</Button></Blank></Box>}>
        <TrackTable ids={ids()} from={{ label: "Morceaux", to: "/morceaux" }} cols={["album", "last", "plays"]} />
      </Show>
    </Page>
  )
}

export function TrackPage() {
  const id = useId()
  const t = createMemo(() => track(id()) ?? tracks[0])
  const a = createMemo(() => album(t().albumId))
  const [tags, setTags] = createSignal(["conduite", "automne"])
  const [note, setNote] = createSignal("")
  const versions = createMemo(() => tracks.filter((x) => x.id !== t().id && x.title.replace(/ \(.*\)$/, "") === t().title.replace(/ \(.*\)$/, "")).map((x) => x.id))
  const facts = createMemo(() => [["Format", t().quality], ["Taille", `${num(t().size)} Mo`], ["Durée", mmss(t().duration)], ["Tempo", `${t().bpm} BPM`], ["Tonalité", t().key], ["Volume moyen", "−9,8 LUFS"], ["ISRC", "XX-ABC-26-00417"], ["Provenance", "YouTube, importé par Music Manager"]])
  return (
    <Page>
      <Stuck title={t().title} lead={<Cover id={a().id} of={a().style} colors={a().colors} label={a().title} class="size-8 rounded-[5px]" />}><StuckActions ids={[t().id]} from={{ label: t().title, to: `/morceau/${t().id}` }} /></Stuck>
      <header class="mb-8 flex flex-wrap items-center gap-5"><L to={`/album/${a().id}`}><Cover id={a().id} of={a().style} colors={a().colors} label={a().title} class="size-24 rounded-lg" /></L>
        <div class="min-w-0 flex-1"><h1 class="text-2xl/8 font-semibold tracking-[-0.015em]">{t().title}</h1><p class="mt-1 text-sm/5 text-muted-foreground"><T to={`/artiste/${t().artistId}`} class="text-foreground">{artist(t().artistId).name}</T>, sur <T to={`/album/${a().id}`}>{a().title}</T>, morceau {t().n}</p></div>
        <div class="flex items-center gap-2"><Button class="h-9 px-4" onClick={() => play([t().id], 0, { label: t().title, to: `/morceau/${t().id}` })}><Icon of={Play} fill />Lire</Button><LikeButton id={t().id} size="icon" /><Button variant="outline" class="h-9" onClick={() => toast("La correction s’ouvrirait ici, envoyée à Music Manager")}><Icon of={Pencil} />Corriger</Button></div>
      </header>
      <div class="grid gap-x-12 gap-y-10 lg:grid-cols-2">
        <Section title="Crédits" class="mt-0"><Box><For each={credits(t())}>{(c) => <div class="flex min-h-11 items-center gap-4 border-b border-line px-4 py-2 last:border-b-0"><span class="w-32 shrink-0 text-muted-foreground">{c.role}</span><span class="flex flex-wrap gap-x-3 font-medium"><For each={c.people}>{(p) => <T to={`/personne/${p}`}>{person(p)!.name}</T>}</For></span></div>}</For></Box></Section>
        <Section title="Fiche technique" class="mt-0"><dl class="grid grid-cols-[8rem_minmax(0,1fr)] gap-y-2.5"><For each={facts()}>{([k, v]) => <><dt class="text-muted-foreground">{k}</dt><dd class="tnum">{v}</dd></>}</For></dl></Section>
        <Section title="Tes tags et ta note" text="Gardés dans Mélodie, jamais écrits dans le fichier." class="mt-0">
          <div class="mb-3 flex flex-wrap items-center gap-2"><For each={tags()}>{(x) => <span class="flex h-7 items-center rounded-lg bg-muted pl-2.5">{x}<IconButton icon={X} size="icon-sm" class="size-6" label={`Retirer ${x}`} onClick={() => setTags((y) => y.filter((z) => z !== x))} /></span>}</For>
            <Input aria-label="Nouveau tag" placeholder="Ajouter un tag" class="h-7 w-32" onKeyDown={(e: KeyboardEvent) => { const el = e.currentTarget as HTMLInputElement; if (e.key === "Enter" && el.value.trim()) { const v = el.value.trim(); setTags((x) => [...x, v]); el.value = "" } }} /></div>
          <textarea aria-label="Note" rows="3" placeholder="Une note pour toi" value={note()} onInput={(e) => setNote(e.currentTarget.value)} class="w-full rounded-lg border bg-raised/60 px-3 py-2 placeholder:text-tertiary" />
        </Section>
        <Section title="Liens" text="Facultatifs : le morceau joue même si un lien ne marche plus." class="mt-0"><Box>
          <Row icon={ExternalLink} title="YouTube" text="Vidéo d’origine, lue dans le fichier"><Button size="sm" variant="ghost" onClick={() => toast("Ouvrirait la vidéo dans un onglet")}>Ouvrir</Button></Row><Row icon={ExternalLink} title="MusicBrainz" text="Fiche de l’enregistrement"><Button size="sm" variant="ghost" onClick={() => toast("Ouvrirait la fiche dans un onglet")}>Ouvrir</Button></Row><Row icon={Plus} title="Coller un lien" text="Spotify, Deezer, Bandcamp ou autre"><Button size="sm" variant="outline" onClick={() => toast("Un champ s’ouvrirait ici")}>Ajouter</Button></Row>
        </Box></Section>
      </div>
      <Show when={versions().length}><Section title="Autres versions"><TrackTable ids={versions()} from={{ label: t().title, to: `/morceau/${t().id}` }} cols={["album", "plays"]} head={false} /></Section></Show>
      <Section title="Tes écoutes"><p class="text-sm/6 text-muted-foreground">{t().plays ? `${plural(t().plays, "écoute")}, ${long(t().plays * t().duration)} en tout. Dernière fois : ${t().last}.` : "Jamais écouté."}</p></Section>
    </Page>
  )
}
