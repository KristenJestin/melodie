import type { JSX } from "@solidjs/web"
import { useNavigate } from "@tanstack/solid-router"
import { AudioLines, Ban, Clock, Copy, Disc3, Ellipsis, ExternalLink, FileText, Heart, ListEnd, ListPlus, ListStart, ListX, Pause, Play, Plus, Shuffle, Sparkles, SquarePen, UserRound, X } from "lucide"
import { createMemo, createSignal, For, Show } from "solid-js"
import { toast } from "solid-sonner"
import { Cover } from "~/components/cover"
import { IconButton, T } from "~/components/kit"
import { Button } from "~/components/ui/button"
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuSeparator, ContextMenuSub, ContextMenuSubContent, ContextMenuSubTrigger, ContextMenuTrigger } from "~/components/ui/context-menu"
import { album, artist, track, type Album, type Artist } from "~/lib/data"
import { long, mmss, num, plural } from "~/lib/format"
import { Icon } from "~/lib/icon"
import { addTo, createPlaylist, current, isLiked, like, likeAlbum, play, playAlbum, queueLast, queueNext, set, state, toggle } from "~/lib/store"
import { cn } from "~/lib/utils"

export const Bars = () => <span class="bars" data-on={state.playing ? "true" : "false"} aria-hidden="true"><i /><i /><i /></span>

/** Two hearts would be one too many: the only like control of the app. */
export const LikeButton = (props: { id: string; class?: string; size?: "icon" | "icon-sm" }) => (
  <IconButton icon={Heart} size={props.size ?? "icon-sm"} fill={isLiked(props.id)} on={isLiked(props.id)} pressed={isLiked(props.id)}
    label={isLiked(props.id) ? "Retirer des favoris" : "Ajouter aux favoris"} onClick={(e) => { e.stopPropagation(); like(props.id) }} class={props.class} />
)

const MenuIcon = (props: { of: Parameters<typeof Icon>[0]["of"] }) => <Icon of={props.of} class="size-3.5 text-muted-foreground" />

export function TrackMenuItems(props: { ids: string[]; from: { label: string; to: string }; onRemove?: (ids: string[]) => void }) {
  const go = useNavigate()
  const one = () => track(props.ids[0] ?? state.queue[0])
  const single = () => props.ids.length === 1
  return (
    <>
      <ContextMenuItem onSelect={() => play(props.ids, 0, props.from)}><MenuIcon of={Play} />Lire maintenant</ContextMenuItem>
      <ContextMenuItem onSelect={() => queueNext(props.ids)}><MenuIcon of={ListStart} />Lire ensuite</ContextMenuItem>
      <ContextMenuItem onSelect={() => queueLast(props.ids)}><MenuIcon of={ListEnd} />Ajouter à la file</ContextMenuItem>
      <ContextMenuSeparator />
      <ContextMenuSub>
        <ContextMenuSubTrigger><MenuIcon of={ListPlus} />Ajouter à une playlist</ContextMenuSubTrigger>
        <ContextMenuSubContent class="min-w-48">
          <ContextMenuItem onSelect={() => { const id = createPlaylist("Nouvelle playlist", [...props.ids]); void go({ to: `/playlist/${id}` as never }) }}><MenuIcon of={Plus} />Nouvelle playlist</ContextMenuItem>
          <ContextMenuSeparator />
          <For each={state.playlists.filter((p) => !p.auto)}>{(p) => <ContextMenuItem onSelect={() => addTo(p.id, props.ids)}>{p.name}</ContextMenuItem>}</For>
        </ContextMenuSubContent>
      </ContextMenuSub>
      <Show when={single()}>
        <ContextMenuItem onSelect={() => like(one().id)}><MenuIcon of={Heart} />{isLiked(one().id) ? "Retirer des favoris" : "Ajouter aux favoris"}</ContextMenuItem>
        <ContextMenuItem onSelect={() => void go({ to: "/mix/nuit" as never })}><MenuIcon of={Sparkles} />Mix à partir de ce morceau</ContextMenuItem>
        <ContextMenuSeparator />
        <ContextMenuItem onSelect={() => void go({ to: `/album/${one().albumId}` as never })}><MenuIcon of={Disc3} />Aller à l’album</ContextMenuItem>
        <ContextMenuItem onSelect={() => void go({ to: `/artiste/${one().artistId}` as never })}><MenuIcon of={UserRound} />Aller à l’artiste</ContextMenuItem>
        <ContextMenuItem onSelect={() => void go({ to: `/morceau/${one().id}` as never })}><MenuIcon of={FileText} />Fiche et crédits</ContextMenuItem>
        <ContextMenuItem onSelect={() => toast("Lien copié")}><MenuIcon of={Copy} />Copier le lien</ContextMenuItem>
        <Show when={state.prefs.ytLinks}><ContextMenuItem onSelect={() => toast("Ouvrirait la vidéo d’origine dans un onglet")}><MenuIcon of={ExternalLink} />Source YouTube</ContextMenuItem></Show>
      </Show>
      <ContextMenuSeparator />
      <Show when={single()}><ContextMenuItem onSelect={() => void go({ to: `/morceau/${one().id}` as never })}><MenuIcon of={SquarePen} />Corriger les tags</ContextMenuItem></Show>
      <ContextMenuItem onSelect={() => { set((s) => { s.hidden.push(...props.ids) }); toast("Ne sera plus proposé dans les mixes") }}><MenuIcon of={Ban} />Ne plus proposer</ContextMenuItem>
      <Show when={props.onRemove}><ContextMenuItem variant="destructive" onSelect={() => props.onRemove!(props.ids)}><Icon of={ListX} class="size-3.5" />Retirer de la playlist</ContextMenuItem></Show>
    </>
  )
}

type Col = "album" | "plays" | "added" | "last"
export function TrackTable(props: { ids: string[]; from: { label: string; to: string }; cols?: Col[]; numbered?: boolean; onRemove?: (ids: string[]) => void; head?: boolean; class?: string; grey?: string[] }) {
  const [picked, setPicked] = createSignal<string[]>([])
  const [anchor, setAnchor] = createSignal(0)
  const [target, setTarget] = createSignal<string[]>([])
  const has = (c: Col) => (props.cols ?? []).includes(c)
  const grid = createMemo(() => cn(
    "grid items-center gap-x-3 px-3 grid-cols-[2rem_minmax(0,1fr)_auto]",
    "md:grid-cols-[2rem_minmax(0,3fr)_var(--cols)_7.25rem]",
  ))
  const cols = () => `${has("album") ? "minmax(0,2fr) " : ""}${has("last") ? "9rem " : ""}${has("plays") ? "5rem" : ""}`.trim() || "0px"
  const click = (e: MouseEvent, i: number, id: string) => {
    if ((e.target as HTMLElement).closest("a,button")) return
    if ((e as PointerEvent).pointerType === "touch") { play(props.ids, i, props.from); return }
    if (e.shiftKey) { const [a, b] = [Math.min(anchor(), i), Math.max(anchor(), i)]; setPicked(props.ids.slice(a, b + 1)) }
    else if (e.ctrlKey || e.metaKey) { setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id])); setAnchor(i) }
    else { setPicked([id]); setAnchor(i) }
  }
  const openMenu = (e: MouseEvent) => {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect()
    ;(e.currentTarget as HTMLElement).closest("[data-track]")!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, button: 2, clientX: r.left, clientY: r.bottom + 4 }))
  }
  return (
    <div class={props.class} style={{ "--cols": cols() }}>
      <ContextMenu>
        <ContextMenuTrigger class="block select-none">
          <div role="table" aria-label={props.from.label} class="overflow-hidden rounded-xl border"
            onContextMenu={(e: MouseEvent) => { const id = (e.target as HTMLElement).closest<HTMLElement>("[data-track]")?.dataset.track; if (id) { const p = picked(); setTarget(p.includes(id) ? p : [id]) } }}>
            <Show when={props.head !== false}>
              <div role="row" class={cn(grid(), "hidden h-9 border-b text-xs text-muted-foreground md:grid")}>
                <span role="columnheader" class="text-center">{props.numbered ? "N°" : ""}</span>
                <span role="columnheader">Titre</span>
                <Show when={has("album")}><span role="columnheader">Album</span></Show>
                <Show when={has("last")}><span role="columnheader">Dernière écoute</span></Show>
                <Show when={has("plays")}><span role="columnheader" class="text-right">Écoutes</span></Show>
                <Show when={!props.cols?.length}><span /></Show>
                <span role="columnheader" class="flex justify-end pr-9"><Icon of={Clock} class="size-3.5" label="Durée" /></span>
              </div>
            </Show>
            <For each={props.ids}>
              {(id, i) => {
                const t = track(id)
                const on = () => current().id === id
                return (
                  <div role="row" tabindex={0} data-track={id} aria-selected={picked().includes(id) ? "true" : "false"}
                    onClick={(e) => click(e, i(), id)}
                    onDblClick={(e) => { if (!(e.target as HTMLElement).closest("a,button")) play(props.ids, i(), props.from) }}
                    onKeyDown={(e) => { if (e.target !== e.currentTarget) return; if (e.key === "Enter") play(props.ids, i(), props.from); if (e.key === "ArrowDown") { e.preventDefault(); (e.currentTarget.nextElementSibling as HTMLElement | null)?.focus() } if (e.key === "ArrowUp") { e.preventDefault(); (e.currentTarget.previousElementSibling as HTMLElement | null)?.focus() } }}
                    class={cn(grid(), "group/row h-13 border-b border-line -outline-offset-2 last:border-b-0 hover:bg-raised", picked().includes(id) && "bg-accent hover:bg-accent", props.grey?.includes(id) && "opacity-50")}>
                    <div class="tnum grid h-8 place-items-center text-center text-muted-foreground">
                      <span class="col-start-1 row-start-1 group-focus-within/row:opacity-0 group-hover/row:opacity-0"><Show when={on()} fallback={props.numbered ? t.n : i() + 1}><Bars /></Show></span>
                      <button type="button" aria-label={on() && state.playing ? `Mettre ${t.title} en pause` : `Lire ${t.title}`}
                        onClick={() => (on() ? toggle() : play(props.ids, i(), props.from))}
                        class="col-start-1 row-start-1 grid size-8 place-items-center rounded-md text-foreground opacity-0 group-focus-within/row:opacity-100 group-hover/row:opacity-100">
                        <Show when={on() && state.playing} fallback={<Icon of={Play} fill class="size-3.5" />}><span class="flex gap-0.5"><i class="h-3 w-1 rounded-[1px] bg-current" /><i class="h-3 w-1 rounded-[1px] bg-current" /></span></Show>
                      </button>
                    </div>
                    <div class="flex min-w-0 items-center gap-3">
                      <Show when={!props.numbered}><Cover id={t.albumId} of={album(t.albumId).style} colors={album(t.albumId).colors} label={album(t.albumId).title} class="size-9 rounded-[5px]" /></Show>
                      <div class="min-w-0">
                        <div class={cn("truncate font-medium", on() && "text-brand")}>{t.title}</div>
                        <Show when={!props.numbered || t.feat}><div class="truncate text-xs/4 text-muted-foreground">
                          <T to={`/artiste/${t.artistId}`}>{artist(t.artistId).name}</T>
                          <Show when={t.feat}>{(f) => <>{" avec "}<T to={`/artiste/${f()}`}>{artist(f()).name}</T></>}</Show>
                        </div></Show>
                      </div>
                    </div>
                    <Show when={has("album")}><T to={`/album/${t.albumId}`} class="hidden truncate text-muted-foreground md:block">{album(t.albumId).title}</T></Show>
                    <Show when={has("last")}><span class="hidden truncate text-muted-foreground md:block">{t.last}</span></Show>
                    <Show when={has("plays")}><span class="tnum hidden text-right text-muted-foreground md:block">{num(t.plays)}</span></Show>
                    <Show when={!props.cols?.length}><span class="hidden md:block" /></Show>
                    <div class="flex items-center justify-end gap-0.5">
                      <LikeButton id={id} class={cn("max-sm:hidden", !isLiked(id) && "md:opacity-0 md:group-focus-within/row:opacity-100 md:group-hover/row:opacity-100")} />
                      <span class="tnum w-10 text-right text-muted-foreground">{mmss(t.duration)}</span>
                      <Button variant="ghost" size="icon-sm" aria-label={`Autres actions pour ${t.title}`} onClick={openMenu} class="text-muted-foreground md:opacity-0 md:group-focus-within/row:opacity-100 md:group-hover/row:opacity-100"><Icon of={Ellipsis} /></Button>
                    </div>
                  </div>
                )
              }}
            </For>
          </div>
        </ContextMenuTrigger>
        <ContextMenuContent class="min-w-56"><TrackMenuItems ids={target()} from={props.from} onRemove={props.onRemove} /></ContextMenuContent>
      </ContextMenu>
      <Show when={picked().length > 1}>
        <div role="toolbar" aria-label="Sélection" class="sticky bottom-4 z-20 mx-auto mt-4 flex w-fit items-center gap-1 rounded-xl border bg-popover p-1.5 pl-3 shadow-lg shadow-black/25">
          <span class="tnum mr-2 text-muted-foreground">{picked().length} choisis, {long(picked().reduce((n, x) => n + track(x).duration, 0))}</span>
          <Button size="sm" variant="ghost" onClick={() => play(picked(), 0, props.from)}><Icon of={Play} />Lire</Button>
          <Button size="sm" variant="ghost" onClick={() => queueLast(picked())}><Icon of={ListEnd} />File</Button>
          <Button size="sm" variant="ghost" onClick={() => { set((s) => { s.liked = [...new Set([...picked(), ...s.liked])] }); toast("Ajoutés aux favoris") }}><Icon of={Heart} />Favoris</Button>
          <Show when={props.onRemove}><Button size="sm" variant="ghost" onClick={() => { props.onRemove!(picked()); setPicked([]) }}><Icon of={ListX} />Retirer</Button></Show>
          <IconButton icon={X} size="icon-sm" label="Annuler la sélection" onClick={() => setPicked([])} />
        </div>
      </Show>
    </div>
  )
}

const PlayDot = (props: { label: string; onClick: () => void; on?: boolean }) => (
  <button type="button" aria-label={props.label} onClick={(e) => { e.preventDefault(); e.stopPropagation(); props.onClick() }}
    class={cn("absolute right-2 bottom-2 grid size-9 place-items-center rounded-full bg-primary text-primary-foreground opacity-0 shadow-md shadow-black/30 transition-[opacity,scale] duration-150 group-hover/card:opacity-100 hover:scale-105 focus-visible:opacity-100", props.on && "opacity-100")}>
    <Show when={props.on && state.playing} fallback={<Icon of={Play} fill class="ml-0.5 size-4" />}><span class="flex gap-1"><i class="h-3.5 w-1 rounded-[1px] bg-current" /><i class="h-3.5 w-1 rounded-[1px] bg-current" /></span></Show>
  </button>
)
export const Tile = (props: { to: string; title: string; text: JSX.Element; art: JSX.Element; onPlay?: () => void; playing?: boolean; round?: boolean }) => (
  <article class="group/card relative min-w-0">
    <div class="relative">
      <T to={props.to} class="block">{props.art}<span class="sr-only">{props.title}</span></T>
      <Show when={props.onPlay}><PlayDot label={`Lire ${props.title}`} onClick={() => (props.playing ? toggle() : props.onPlay!())} on={props.playing} /></Show>
    </div>
    <div class={cn("mt-2.5", props.round && "text-center")}>
      <T to={props.to} class={cn("block truncate font-medium", props.playing && "text-brand")}>{props.title}</T>
      <div class="truncate text-xs/4 text-muted-foreground">{props.text}</div>
    </div>
  </article>
)
export const Grid = (props: { children: JSX.Element; class?: string }) => (
  <div class={cn("grid grid-cols-2 gap-x-4 gap-y-7 sm:grid-cols-[repeat(auto-fill,minmax(148px,1fr))] sm:gap-x-5", props.class)}>{props.children}</div>
)
const art = "aspect-square h-auto w-full rounded-lg"
export const AlbumTile = (props: { a: Album; sub?: string }) => (
  <Tile to={`/album/${props.a.id}`} title={props.a.title} playing={state.from.to === `/album/${props.a.id}`} onPlay={() => playAlbum(props.a.id)}
    text={props.sub ?? <><T to={`/artiste/${props.a.artistId}`}>{artist(props.a.artistId).name}</T>, {props.a.year}</>}
    art={<Cover id={props.a.id} of={props.a.style} colors={props.a.colors} label={props.a.title} class={art} />} />
)
export const ArtistTile = (props: { a: Artist; sub?: string }) => (
  <Tile round to={`/artiste/${props.a.id}`} title={props.a.name} text={props.sub ?? props.a.genre}
    art={<Cover round id={props.a.id} of={props.a.style} colors={props.a.colors} label={props.a.name} class={cn(art, "rounded-full")} />} />
)
/** A playlist has no cover of its own: four of its albums make one. */
export const Mosaic = (props: { ids: string[]; class?: string }) => {
  const four = createMemo(() => { const u = [...new Set(props.ids.map((x) => track(x).albumId))]; return u.length >= 4 ? u.slice(0, 4) : u.slice(0, 1) })
  return (
    <div class={cn("grid aspect-square w-full overflow-hidden rounded-lg bg-muted", four().length === 4 && "grid-cols-2", props.class)}>
      <For each={four()} fallback={<span class="grid place-items-center text-tertiary"><Icon of={AudioLines} class="size-1/3" /></span>}>{(a) => <Cover id={a} of={album(a).style} colors={album(a).colors} label={album(a).title} class="aspect-square h-auto w-full rounded-none" />}</For>
    </div>
  )
}
export const ListActions = (props: { ids: string[]; from: { label: string; to: string }; children?: JSX.Element }) => {
  const on = () => state.from.to === props.from.to
  return (
    <div class="flex flex-wrap items-center gap-2">
      <Button disabled={!props.ids.length} onClick={() => (on() ? toggle() : play(props.ids, 0, props.from))} class="h-9 px-3 sm:px-4"><Icon of={on() && state.playing ? Pause : Play} fill />{on() && state.playing ? "Pause" : "Lire"}</Button>
      <Button variant="outline" class="h-9 px-3" disabled={!props.ids.length} onClick={() => { set((s) => { s.shuffle = true }); play(props.ids, Math.floor(Math.random() * props.ids.length), { ...props.from }) }}><Icon of={Shuffle} />Aléatoire</Button>
      {props.children}
    </div>
  )
}
/** The same two actions, in the bar that stays at the top. */
export const StuckActions = (props: { ids: string[]; from: { label: string; to: string } }) => {
  const on = () => state.from.to === props.from.to
  return (
    <div class="flex items-center gap-2">
      <IconButton icon={Shuffle} label="Aléatoire" onClick={() => { set((s) => { s.shuffle = true }); play(props.ids, Math.floor(Math.random() * props.ids.length), { ...props.from }) }} />
      <Button size="icon" aria-label={on() && state.playing ? "Pause" : "Lire"} disabled={!props.ids.length} onClick={() => (on() ? toggle() : play(props.ids, 0, props.from))} class="size-8 rounded-full"><Icon of={on() && state.playing ? Pause : Play} fill class="size-3.5" /></Button>
    </div>
  )
}
export const total = (ids: string[]) => `${plural(ids.length, "morceau", "morceaux")}, ${long(ids.reduce((n, x) => n + track(x).duration, 0))}`
export { likeAlbum }
