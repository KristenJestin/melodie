import { ArrowDown, ArrowUp, Globe, GripVertical, Laptop, ListMusic, MicVocal, Monitor, MonitorSpeaker, Pause, Play, Repeat, Repeat1, Shuffle, SkipBack, SkipForward, Smartphone, Undo2, Volume1, Volume2, VolumeX, X } from "lucide"
import { createEffect, createMemo, createSignal, For, onSettled, Show } from "solid-js"
import { Cover } from "~/components/cover"
import { IconButton, L, T } from "~/components/kit"
import { Bars, LikeButton } from "~/components/tracks"
import { Button } from "~/components/ui/button"
import { Popover, PopoverContent, PopoverTrigger } from "~/components/ui/popover"
import { Slider } from "~/components/ui/slider"
import { album, artist, track } from "~/lib/data"
import { long, mmss } from "~/lib/format"
import { Icon } from "~/lib/icon"
import { activeDevice, current, cycleRepeat, moveInQueue, next, offline, prev, removeFromQueue, restoreQueue, seek, set, setVolume, state, toggle, toggleShuffle, transfer, type Device } from "~/lib/store"
import { cn } from "~/lib/utils"
import { bars, levels } from "~/lib/wave"

export const deviceIcon = { pc: Monitor, portable: Laptop, web: Globe, tel: Smartphone }

export const PlayButton = (props: { class?: string; big?: boolean }) => (
  <Button size="icon" aria-label={state.playing ? "Pause" : "Lecture"} onClick={toggle} class={cn("rounded-full", props.big ? "size-14" : "size-9", props.class)}>
    <Icon of={state.playing ? Pause : Play} fill class={cn(props.big ? "size-6" : "size-4", !state.playing && "ml-0.5")} />
  </Button>
)
export const Transport = (props: { big?: boolean }) => (
  <div class={cn("flex items-center", props.big ? "gap-3" : "gap-1.5")}>
    <IconButton icon={Shuffle} on={state.shuffle} pressed={state.shuffle} label={state.shuffle ? "Remettre l’ordre d’origine" : "Aléatoire"} onClick={toggleShuffle} />
    <IconButton icon={SkipBack} fill label="Précédent" onClick={prev} class="text-foreground" />
    <PlayButton big={props.big} />
    <IconButton icon={SkipForward} fill label="Suivant" onClick={() => next()} class="text-foreground" />
    <IconButton icon={state.repeat === "one" ? Repeat1 : Repeat} on={state.repeat !== "off"} pressed={state.repeat !== "off"} label={state.repeat === "off" ? "Répéter la file" : state.repeat === "all" ? "Répéter ce morceau" : "Ne plus répéter"} onClick={cycleRepeat} />
  </div>
)
/** The seek bar: the waveform of the track under the slider, which keeps the keyboard and the thumb.
 *  A track whose waveform is not computed yet shows even, minimal bars at the same place. */
export const Seek = (props: { tall?: boolean }) => {
  let box!: HTMLDivElement
  let art!: SVGSVGElement
  const [w, setW] = createSignal(0)
  const [hover, setHover] = createSignal<number | null>(null)
  const h = () => (props.tall ? 44 : 26)
  const d = createMemo(() => bars(state.demo === "premiere" ? null : levels(current().id), w(), h()))
  const at = () => (100 * state.position) / current().duration
  const cut = (from: number, to: number) => ({ "clip-path": `inset(0 ${100 - to}% 0 ${from}%)` })
  onSettled(() => {
    const ro = new ResizeObserver(([e]) => setW(Math.round(e.contentRect.width)))
    ro.observe(box)
    return () => ro.disconnect()
  })
  createEffect(() => current().id, () => {
    if (!matchMedia("(prefers-reduced-motion: reduce)").matches) art.animate([{ transform: "scaleY(0.12)" }, { transform: "none" }], { duration: 320, easing: "cubic-bezier(0.16, 1, 0.3, 1)" })
  })
  return (
    <div class="flex w-full items-center gap-2.5 text-xs text-muted-foreground">
      <span class="tnum w-9 text-right">{mmss(state.position)}</span>
      <div ref={box} class={cn("group/seek relative min-w-0 flex-1", props.tall ? "h-11" : "h-6.5")}
        onPointerMove={(e) => { const r = box.getBoundingClientRect(); setHover(e.pointerType === "touch" ? null : Math.min(100, Math.max(0, (100 * (e.clientX - r.left)) / r.width))) }}
        onPointerLeave={() => setHover(null)}>
        <svg ref={art} aria-hidden="true" width={w()} height={h()} class="absolute inset-0 [stroke-linecap:round] [stroke-width:2]" fill="none">
          <path d={d()} class="stroke-wave" />
          <Show when={hover() !== null && hover()! > at()}><path d={d()} class="stroke-wave-near" style={cut(at(), hover()!)} /></Show>
          <path d={d()} class="stroke-brand" style={cut(0, at())} />
        </svg>
        <Slider aria-label="Position" thumbLabels={["Position dans le morceau"]} min={0} max={current().duration} value={[state.position]} onValueChange={(v: number[]) => seek(v[0])}
          class={cn("absolute inset-0 [&_.bg-primary]:bg-transparent [&_.bg-track]:bg-transparent", props.tall ? "[&>div]:h-11" : "[&>div]:h-6.5")} />
        <Show when={hover() !== null}><span class="tnum pointer-events-none absolute bottom-full z-10 mb-0.5 -translate-x-1/2 rounded-md border bg-popover px-1.5 text-[11px]/4 text-foreground" style={{ left: `${hover()}%` }}>{mmss((hover()! / 100) * current().duration)}</span></Show>
      </div>
      <span class="tnum w-9">{mmss(current().duration)}</span>
    </div>
  )
}

const DeviceRow = (props: { d: Device }) => {
  const on = () => state.active === props.d.id
  const off = () => !props.d.online || (offline() && props.d.id !== "web")
  return (
    <button type="button" disabled={off()} onClick={() => !on() && transfer(props.d.id)}
      class={cn("flex w-full items-center gap-3 rounded-md px-2 py-2 text-left hover:bg-accent disabled:cursor-default disabled:hover:bg-transparent", on() && "hover:bg-transparent")}>
      <Icon of={deviceIcon[props.d.kind]} class={cn("text-muted-foreground", on() && "text-brand", off() && "opacity-50")} />
      <span class={cn("min-w-0 flex-1", off() && "opacity-60")}>
        <span class={cn("block truncate font-medium", on() && "text-brand")}>{props.d.name}</span>
        <span class="block text-xs/4 text-muted-foreground">{on() ? (state.playing ? "Joue en ce moment" : "En pause") : !props.d.online ? `Vu ${props.d.seen}` : offline() && props.d.id !== "web" ? "Injoignable sans le serveur" : props.d.id === "web" ? "Écouter ici" : "Écouter dessus"}</span>
      </span>
      <Show when={on()}><Bars /></Show>
    </button>
  )
}
export const Devices = (props: { wide?: boolean }) => (
  <Popover>
    <PopoverTrigger render={(p) => (
      <Button {...(p as object)} variant="ghost" size="sm" aria-label={`Appareils, la musique joue sur ${activeDevice().name}`} class={cn("max-w-40 gap-1.5 text-muted-foreground", state.active !== "web" && "text-brand hover:text-brand")}>
        <Icon of={MonitorSpeaker} /><span class={cn("truncate", !props.wide && "max-lg:sr-only")}>{activeDevice().name}</span>
      </Button>
    )} />
    <PopoverContent side="top" align="end" sideOffset={10} class="w-80 gap-1 p-2">
      <p class="px-2 pt-1 pb-1.5 font-semibold">Où joue la musique</p>
      <For each={state.devices}>{(d) => <DeviceRow d={d} />}</For>
      <div class="mt-1 flex items-center gap-3 border-t px-2 pt-3 pb-1.5">
        <Icon of={Volume1} class="text-muted-foreground" />
        <Slider aria-label="Volume" thumbLabels={[`Volume de ${activeDevice().name}`]} value={[activeDevice().volume]} onValueChange={(v: number[]) => setVolume(v[0])} />
        <span class="tnum w-10 shrink-0 text-right text-xs whitespace-nowrap text-muted-foreground">{Math.round(activeDevice().volume)} %</span>
      </div>
    </PopoverContent>
  </Popover>
)

export function PlayerBar() {
  const t = current
  return (
    <footer aria-label="Lecteur" class="hidden h-[72px] shrink-0 grid-cols-[minmax(0,1fr)_minmax(320px,1.4fr)_minmax(0,1fr)] items-center gap-6 px-3 md:grid">
      <div class="flex min-w-0 items-center gap-3">
        <L to="/lecture" aria-label="Ouvrir la lecture en cours" class="rounded-md"><Cover id={t().albumId} of={album(t().albumId).style} colors={album(t().albumId).colors} label={album(t().albumId).title} class="size-12" /></L>
        <div class="min-w-0">
          <T to={`/album/${t().albumId}`} class="block truncate font-medium">{t().title}</T>
          <T to={`/artiste/${t().artistId}`} class="block truncate text-xs/4 text-muted-foreground">{artist(t().artistId).name}</T>
        </div>
        <LikeButton id={t().id} />
      </div>
      <div class="flex flex-col items-center gap-0.5"><Transport /><Seek /></div>
      <div class="flex min-w-0 items-center justify-end gap-0.5">
        <Devices />
        <L to="/lecture" aria-label="Paroles" title="Paroles" class="grid size-8 place-items-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground"><Icon of={MicVocal} /></L>
        <IconButton icon={ListMusic} label={state.queueOpen ? "Fermer la file" : "File d’attente"} pressed={state.queueOpen} on={state.queueOpen} onClick={() => set((s) => { s.queueOpen = !s.queueOpen })} />
        <IconButton icon={state.muted ? VolumeX : Volume2} label={state.muted ? "Remettre le son" : "Couper le son"} onClick={() => set((s) => { s.muted = !s.muted })} />
        <div class="w-24 max-xl:hidden"><Slider aria-label="Volume" thumbLabels={["Volume"]} value={[state.muted ? 0 : activeDevice().volume]} onValueChange={(v: number[]) => setVolume(v[0])} /></div>
      </div>
    </footer>
  )
}

export function MiniPlayer() {
  const t = current
  return (
    <div class="mx-2 mb-1 flex items-center gap-3 overflow-hidden rounded-xl border bg-popover p-2 md:hidden">
      <L to="/lecture" class="flex min-w-0 flex-1 items-center gap-3">
        <Cover id={t().albumId} of={album(t().albumId).style} colors={album(t().albumId).colors} label={album(t().albumId).title} class="size-10" />
        <span class="min-w-0"><span class="block truncate font-medium">{t().title}</span><span class={cn("block truncate text-xs/4", state.active === "web" ? "text-muted-foreground" : "text-brand")}>{state.active === "web" ? artist(t().artistId).name : `Sur ${activeDevice().name}`}</span></span>
      </L>
      <LikeButton id={t().id} size="icon" />
      <PlayButton />
    </div>
  )
}

/** The shared queue: drag, or Alt + arrows on a row. */
export function QueueList(props: { all?: boolean }) {
  const [drag, setDrag] = createSignal(-1)
  const [over, setOver] = createSignal(-1)
  const rows = () => state.queue.map((id, i) => ({ id, i })).filter((r) => props.all || r.i > state.index)
  return (
    <ul>
      <For each={rows()} fallback={<li class="px-2 py-6 text-center text-muted-foreground">Rien après ce morceau. La musique s’arrêtera à la fin.</li>}>
        {(r) => {
          const t = track(r.id)
          return (
            <li tabindex={0} draggable="true" aria-label={`${t.title}, position ${r.i + 1}`}
              onDragStart={(e) => { setDrag(r.i); e.dataTransfer!.effectAllowed = "move" }}
              onDragOver={(e) => { e.preventDefault(); setOver(r.i) }}
              onDragEnd={() => { setDrag(-1); setOver(-1) }}
              onDrop={(e) => { e.preventDefault(); if (drag() >= 0) moveInQueue(drag(), r.i); setDrag(-1); setOver(-1) }}
              onKeyDown={(e) => { if (!e.altKey) return; if (e.key === "ArrowUp") { e.preventDefault(); moveInQueue(r.i, r.i - 1) } if (e.key === "ArrowDown") { e.preventDefault(); moveInQueue(r.i, r.i + 1) } }}
              onDblClick={() => set((s) => { s.index = r.i; s.position = 0; s.playing = true })}
              class={cn("group/q flex h-12 items-center gap-2 rounded-lg px-1.5 hover:bg-accent", drag() === r.i && "opacity-40", over() === r.i && drag() !== r.i && "bg-selected")}>
              <Icon of={GripVertical} class="size-3.5 cursor-grab text-tertiary opacity-0 group-focus-within/q:opacity-100 group-hover/q:opacity-100 max-md:opacity-100" />
              <Cover id={t.albumId} of={album(t.albumId).style} colors={album(t.albumId).colors} label={album(t.albumId).title} class="size-8 rounded-[5px]" />
              <span class="min-w-0 flex-1"><span class={cn("block truncate font-medium", r.i === state.index && "text-brand")}>{t.title}</span><span class="block truncate text-xs/4 text-muted-foreground">{artist(t.artistId).name}</span></span>
              <span class="tnum text-xs text-muted-foreground group-focus-within/q:hidden group-hover/q:hidden">{mmss(t.duration)}</span>
              <span class="hidden group-focus-within/q:flex group-hover/q:flex">
                <Button variant="ghost" size="icon-xs" aria-label={`Monter ${t.title}`} onClick={() => moveInQueue(r.i, r.i - 1)}><Icon of={ArrowUp} /></Button>
                <Button variant="ghost" size="icon-xs" aria-label={`Descendre ${t.title}`} onClick={() => moveInQueue(r.i, r.i + 1)}><Icon of={ArrowDown} /></Button>
                <Button variant="ghost" size="icon-xs" aria-label={`Retirer ${t.title} de la file`} onClick={() => removeFromQueue(r.i)}><Icon of={X} /></Button>
              </span>
            </li>
          )
        }}
      </For>
    </ul>
  )
}
export function QueuePanel() {
  const t = current
  const left = () => state.queue.slice(state.index + 1)
  return (
    <aside aria-label="File d’attente" class="flex h-full w-80 flex-col overflow-hidden rounded-xl border bg-background">
      <div class="flex h-12 items-center justify-between border-b pr-2 pl-4"><h2 class="font-semibold">File d’attente</h2><IconButton icon={X} size="icon-sm" label="Fermer" onClick={() => set((s) => { s.queueOpen = false })} /></div>
      <div class="scroller flex-1 p-2.5">
        <p class="px-1.5 pb-1.5 text-xs text-muted-foreground">En ce moment, depuis <T to={state.from.to} class="text-foreground">{state.from.label}</T></p>
        <div class="flex items-center gap-3 rounded-lg bg-raised p-2">
          <Cover id={t().albumId} of={album(t().albumId).style} colors={album(t().albumId).colors} label={album(t().albumId).title} class="size-10" />
          <span class="min-w-0 flex-1"><span class="block truncate font-medium text-brand">{t().title}</span><span class="block truncate text-xs/4 text-muted-foreground">{artist(t().artistId).name}</span></span><Bars />
        </div>
        <p class="tnum px-1.5 pt-4 pb-1.5 text-xs text-muted-foreground">À suivre, {long(left().reduce((n, x) => n + track(x).duration, 0))}</p>
        <QueueList />
      </div>
      <Show when={state.previousQueue}>{(p) => (
        <div class="flex items-center justify-between gap-3 border-t px-4 py-2.5"><span class="min-w-0 truncate text-xs text-muted-foreground">Avant : {p().from.label}</span><Button size="sm" variant="outline" onClick={restoreQueue}><Icon of={Undo2} />Reprendre</Button></div>
      )}</Show>
    </aside>
  )
}
