import { ChevronDown, Timer } from "lucide"
import { createEffect, createMemo, createSignal, For, Show } from "solid-js"
import { toast } from "solid-sonner"
import { Cover } from "~/components/cover"
import { IconButton, L, Pick, T, Tabs } from "~/components/kit"
import { Devices, QueueList, Seek, Transport } from "~/components/player"
import { LikeButton } from "~/components/tracks"
import { album, artist, credits, lyrics, person } from "~/lib/data"
import { Icon } from "~/lib/icon"
import { current, seek, set, state } from "~/lib/store"
import { cn } from "~/lib/utils"

function Lyrics() {
  const at = createMemo(() => lyrics.findLastIndex((l) => l.s <= state.position))
  let box!: HTMLDivElement
  createEffect(() => at(), (i) => { const el = box.children[i] as HTMLElement | undefined; if (el) box.scrollTo({ top: el.offsetTop - box.clientHeight * 0.38, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" }) })
  return (
    <div ref={box} class="scroller relative min-h-0 flex-1 [mask-image:linear-gradient(transparent,#000_12%,#000_82%,transparent)] py-8 max-md:max-h-[60vh]">
      <For each={lyrics}>{(l, i) => <Show when={l.line} fallback={<div class="h-6" />}><button type="button" onClick={() => seek(l.s)} class={cn("block w-full rounded-md px-2 py-1.5 text-left text-xl/7 font-semibold tracking-[-0.015em] transition-colors duration-200 hover:text-foreground", i() === at() ? "text-foreground" : "text-tertiary")}>{l.line}</button></Show>}</For>
    </div>
  )
}
export function NowPlaying() {
  const [tab, setTab] = createSignal("paroles")
  const a = () => album(current().albumId)
  const sung = () => current().id === "maree-haute-1"
  return (
    <div class="page mx-auto grid h-full max-w-[1160px] gap-x-8 gap-y-6 px-4 pt-5 pb-8 sm:px-8 md:grid-cols-[200px_minmax(0,1fr)] lg:grid-cols-[minmax(260px,400px)_minmax(0,1fr)] lg:gap-x-14 md:pt-8">
      <div class="flex flex-col md:justify-center">
        <div class="mb-3 flex items-center justify-between md:hidden"><IconButton icon={ChevronDown} label="Fermer" onClick={() => history.back()} /><span class="text-xs text-muted-foreground">Depuis {state.from.label}</span><Devices /></div>
        <L to={`/album/${a().id}`} class="mx-auto w-full max-w-[400px]"><Cover id={a().id} of={a().style} colors={a().colors} label={a().title} class="aspect-square h-auto w-full rounded-xl" /></L>
        <div class="mt-5 flex items-center gap-3"><div class="min-w-0 flex-1"><h1 class="truncate text-2xl/8 font-semibold tracking-[-0.015em]">{current().title}</h1><p class="truncate text-sm/5 text-muted-foreground"><T to={`/artiste/${current().artistId}`}>{artist(current().artistId).name}</T>, <T to={`/album/${a().id}`}>{a().title}</T></p></div><LikeButton id={current().id} size="icon" /></div>
        <div class="mt-5 space-y-4 md:hidden"><Seek tall /><div class="flex justify-center"><Transport big /></div></div>
        <p class="mt-3 hidden text-xs text-tertiary md:block">{current().quality}, fichier d’origine</p>
      </div>
      <div class="flex min-h-0 min-w-0 flex-col">
        <div class="flex flex-wrap items-start justify-between gap-x-4 max-lg:mb-4"><Tabs class="min-w-0 flex-1 basis-56 max-lg:mb-3" value={tab()} onChange={setTab} items={[{ id: "paroles", label: "Paroles" }, { id: "file", label: "File", count: state.queue.length }, { id: "credits", label: "Crédits" }]} />
          <span class="flex items-center gap-1.5 max-sm:hidden"><Icon of={Timer} class="text-muted-foreground" /><Pick label="Minuterie de sommeil" class="min-w-36" value={state.sleep ?? "non"} onChange={(v) => { set((s) => { s.sleep = v === "non" ? null : v }); if (v !== "non") toast("La musique s’arrêtera toute seule") }} options={[{ value: "non", label: "Pas de minuterie" }, { value: "15", label: "15 minutes" }, { value: "30", label: "30 minutes" }, { value: "fin", label: "Fin du morceau" }]} /></span></div>
        <Show when={tab() === "paroles"}><Show when={sung()} fallback={<div class="grid flex-1 place-items-center py-16 text-center"><div><p class="text-sm font-medium">Pas de paroles pour ce morceau</p><p class="mt-1 text-muted-foreground">Music Manager les ajoute quand il en trouve.</p></div></div>}><Lyrics /></Show></Show>
        <Show when={tab() === "file"}><div class="scroller min-h-0 flex-1"><p class="pb-2 text-xs text-muted-foreground">Depuis <T to={state.from.to} class="text-foreground">{state.from.label}</T></p><QueueList all /></div></Show>
        <Show when={tab() === "credits"}><dl class="grid grid-cols-[9rem_minmax(0,1fr)] gap-y-3 text-sm/5"><For each={credits(current())}>{(c) => <><dt class="text-muted-foreground">{c.role}</dt><dd class="flex flex-wrap gap-x-3 font-medium"><For each={c.people}>{(p) => <T to={`/personne/${p}`}>{person(p)!.name}</T>}</For></dd></>}</For><dt class="text-muted-foreground">Label</dt><dd class="font-medium">{a().label}</dd></dl><T to={`/morceau/${current().id}`} class="mt-6 text-muted-foreground">Fiche complète du morceau</T></Show>
      </div>
    </div>
  )
}
