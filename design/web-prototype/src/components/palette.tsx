import { useNavigate } from "@tanstack/solid-router"
import type { IconNode } from "lucide"
import { Disc3, House, ListMusic, Moon, MonitorSpeaker, Pause, Plus, Search, Settings, Gauge, SkipForward, Sparkles } from "lucide"
import { createMemo, createSignal, For, Show } from "solid-js"
import { Cover } from "~/components/cover"
import { Command, CommandDialog, CommandEmpty, CommandGroup, CommandGroupLabel, CommandInput, CommandItem, CommandList } from "~/components/ui/command"
import { album, albums, artist, artists, tracks } from "~/lib/data"
import { Icon } from "~/lib/icon"
import { adminPages } from "~/lib/nav"
import { next, play, set, state, toggle, transfer } from "~/lib/store"

export const plain = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f’']/g, "")
export const find = (q: string) => {
  const w = plain(q).split(/\s+/).filter(Boolean)
  const hit = (s: string) => { const p = plain(s); return w.every((x) => p.includes(x)) }
  return {
    tracks: tracks.filter((t) => hit(`${t.title} ${artist(t.artistId).name}`)).slice(0, 40),
    albums: albums.filter((a) => hit(`${a.title} ${artist(a.artistId).name}`)),
    artists: artists.filter((a) => hit(a.name)),
  }
}

export function Palette() {
  const go = useNavigate()
  const [q, setQ] = createSignal("")
  const close = () => { set((s) => { s.paletteOpen = false }); setQ("") }
  const to = (path: string) => { close(); void go({ to: path as never }) }
  const actions: { v: string; label: string; icon: IconNode; run: () => void }[] = [
    { v: "pause", label: "Lecture ou pause", icon: Pause, run: () => { toggle(); close() } },
    { v: "suivant", label: "Morceau suivant", icon: SkipForward, run: () => { next(); close() } },
    { v: "ici", label: "Écouter dans ce navigateur", icon: MonitorSpeaker, run: () => { transfer("web"); close() } },
    { v: "file", label: "Afficher la file d’attente", icon: ListMusic, run: () => { set((s) => { s.queueOpen = true }); close() } },
    { v: "theme", label: "Passer du sombre au clair", icon: Moon, run: () => { set((s) => { s.theme = document.documentElement.classList.contains("dark") ? "light" : "dark" }); close() } },
  ]
  const pages: { v: string; label: string; icon: IconNode; to: string }[] = [
    { v: "p-accueil", label: "Accueil", icon: House, to: "/" }, { v: "p-albums", label: "Albums", icon: Disc3, to: "/albums" }, { v: "p-mix", label: "Mixes", icon: Sparkles, to: "/mixes" },
    { v: "p-ajout", label: "Ajouter de la musique", icon: Plus, to: "/ajouter" }, { v: "p-pb", label: "Tableau de bord du serveur", icon: Gauge, to: "/serveur" }, { v: "p-reg", label: "Mon compte et réglages", icon: Settings, to: "/reglages" },
  ]
  const server = adminPages.map((x) => ({ v: `s-${x.to}`, label: `Serveur : ${x.label}`, icon: x.icon, to: x.to }))
  const found = () => (q().trim() ? keep([...pages, ...server]).slice(0, 8) : pages)
  const res = createMemo(() => (q().trim() ? find(q()) : null))
  const keep = <X extends { label: string }>(xs: X[]) => (q().trim() ? xs.filter((x) => plain(x.label).includes(plain(q()))) : xs)
  return (
    <CommandDialog open={state.paletteOpen} onOpenChange={(o: boolean) => { if (!o) close() }} title="Chercher" description="Cherche un morceau, un album, un artiste ou une action" class="sm:max-w-[560px]">
      <Command filter={false} query={q()} onQueryChange={(v: string) => setQ(v)} class="bg-popover">
        <CommandInput placeholder="Morceau, album, artiste, page ou action" />
        <CommandEmpty class="py-8 text-center text-muted-foreground">Rien pour « {q()} ».</CommandEmpty>
        <CommandList class="max-h-[420px]">
          <Show when={res()}>{(r) => (
            <>
              <Show when={r().tracks.length}><CommandGroup><CommandGroupLabel>Morceaux</CommandGroupLabel>
                <For each={r().tracks.slice(0, 5)}>{(t) => (
                  <CommandItem value={t.id} onSelect={() => { play([t.id], 0, { label: "Recherche", to: "/recherche" }); close() }}><Cover id={t.albumId} of={album(t.albumId).style} colors={album(t.albumId).colors} label={album(t.albumId).title} class="size-7! rounded-[4px]" /><span class="truncate">{t.title}</span><span class="ml-auto truncate pl-4 text-xs text-muted-foreground">{artist(t.artistId).name}</span></CommandItem>
                )}</For></CommandGroup></Show>
              <Show when={r().albums.length}><CommandGroup><CommandGroupLabel>Albums</CommandGroupLabel>
                <For each={r().albums.slice(0, 4)}>{(a) => <CommandItem value={`al-${a.id}`} onSelect={() => to(`/album/${a.id}`)}><Cover id={a.id} of={a.style} colors={a.colors} label={a.title} class="size-7! rounded-[4px]" /><span class="truncate">{a.title}</span><span class="ml-auto truncate pl-4 text-xs text-muted-foreground">{artist(a.artistId).name}</span></CommandItem>}</For></CommandGroup></Show>
              <Show when={r().artists.length}><CommandGroup><CommandGroupLabel>Artistes</CommandGroupLabel>
                <For each={r().artists.slice(0, 3)}>{(a) => <CommandItem value={`ar-${a.id}`} onSelect={() => to(`/artiste/${a.id}`)}><Cover round id={a.id} of={a.style} colors={a.colors} label={a.name} class="size-7!" />{a.name}</CommandItem>}</For></CommandGroup></Show>
              <CommandGroup><CommandItem value="tout" onSelect={() => { const x = q(); close(); void go({ to: "/recherche" as never, search: { q: x } as never }) }}><Icon of={Search} />Tous les résultats pour « {q()} »</CommandItem></CommandGroup>
            </>
          )}</Show>
          <Show when={keep(actions).length}><CommandGroup><CommandGroupLabel>Actions</CommandGroupLabel><For each={keep(actions)}>{(a) => <CommandItem value={a.v} onSelect={a.run}><Icon of={a.icon} />{a.label}</CommandItem>}</For></CommandGroup></Show>
          <Show when={found().length}><CommandGroup><CommandGroupLabel>Pages</CommandGroupLabel><For each={found()}>{(p) => <CommandItem value={p.v} onSelect={() => to(p.to)}><Icon of={p.icon} />{p.label}</CommandItem>}</For></CommandGroup></Show>
        </CommandList>
      </Command>
    </CommandDialog>
  )
}
