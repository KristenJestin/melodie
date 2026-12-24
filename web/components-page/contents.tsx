import { ArrowDownAZ, ListMusic, Play, Plus, RefreshCw, Trash2, Volume2 } from "lucide"
import { createSignal, For, Show } from "solid-js"

import { Cover } from "~/components/cover"
import { Icon } from "~/components/icon"
import { Mark } from "~/components/mark"
import { Button } from "~/components/ui/button"
import { Empty } from "~/components/ui/empty"
import { Input } from "~/components/ui/input"
import { Slider } from "~/components/ui/slider"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "~/components/ui/table"
import { IconButton } from "~/components/ui/tooltip"
import { cn } from "~/lib/cn"
import { words } from "~/lib/language"
import steps from "./covers/steps.svg"
import sun from "./covers/sun.svg"
import waves from "./covers/waves.svg"
import { Shown } from "./shown"

const w = words({
  fr: {
    name: "Nom de la playlist", help: "Visible par toi seulement.", address: "Adresse", wrong: "Cette adresse ne répond pas.", placeholder: "Matins lents", off: "Dossier de musique",
    title: "Titre", album: "Album", time: "Durée", play: "Lire", remove: "Retirer", sort: "Trier par titre", playing: "Lecture en cours", tracks: "Morceaux",
    empty: "Aucune playlist", emptyText: "Crée la première ici, ou reprends celles d’un autre serveur.", create: "Nouvelle playlist",
    failed: "Cette page n’a pas pu se charger", failedText: "Le serveur a répondu par une erreur interne. La musique, elle, continue.", retry: "Réessayer",
    position: "Position dans le morceau", volume: "Volume",
  },
  en: {
    name: "Name of the playlist", help: "Only you can see it.", address: "Address", wrong: "This address does not answer.", placeholder: "Slow mornings", off: "Music folder",
    title: "Title", album: "Album", time: "Length", play: "Play", remove: "Remove", sort: "Sort by title", playing: "Now playing", tracks: "Tracks",
    empty: "No playlist", emptyText: "Create the first one here, or bring those of another server.", create: "New playlist",
    failed: "This page could not load", failedText: "The server answered with an internal error. The music goes on.", retry: "Try again",
    position: "Position in the track", volume: "Volume",
  },
})

export const Inputs = () => {
  const [text, setText] = createSignal("")
  return (
    <Shown name="Input">
      <div class="grid max-w-dialog gap-16">
        <Input label={w.name} help={w.help} placeholder={w.placeholder} value={text()} onValueChange={(value) => void setText(value)} />
        {/* What is typed comes back as text, whatever it holds. */}
        <p data-name="typed">{text()}</p>
        <Input label={w.address} error={w.wrong} defaultValue="music.example" />
        <Input label={w.off} disabled defaultValue="/music" />
      </div>
    </Shown>
  )
}

const tracks = [
  { id: 1, title: "Marée haute", artist: "Hugo Quill", album: "Marée haute", time: "3:42", cover: waves },
  { id: 2, title: "Sous la lampe", artist: "Elin Marsh", album: "Encre et sel", time: "4:05", cover: sun },
  { id: 3, title: "Les marches du quai, version longue enregistrée un dimanche de novembre", artist: "Trio Lisière", album: "Le quai", time: "11:28", cover: steps },
  { id: 4, title: "Avant le jour", artist: "Elin Marsh", album: "Encre et sel", time: "2:57", cover: sun },
  { id: 5, title: "Bruine", artist: "Hugo Quill", album: "Marée haute", time: "3:11", cover: undefined },
]
export const Tables = () => {
  const [rows, setRows] = createSignal(tracks)
  const [playing, setPlaying] = createSignal(2)
  return (
    <Shown name="Table">
      <div class="mb-12 flex gap-12">
        <Button size="small" onClick={() => void setRows((list) => list.toSorted((a, b) => a.title.localeCompare(b.title)))}><Icon of={ArrowDownAZ} />{w.sort}</Button>
      </div>
      <Table aria-label={w.tracks}>
        <TableHeader>
          <tr>
            <TableHead class="w-full">{w.title}</TableHead><TableHead class="max-narrow:hidden">{w.album}</TableHead><TableHead class="text-end">{w.time}</TableHead><TableHead aria-label={w.remove} />
          </tr>
        </TableHeader>
        <TableBody>
          <For each={rows()}>
            {(track) => (
              <TableRow data-playing={playing() === track.id ? "" : undefined}>
                <TableCell class="w-full max-w-0">
                  <div class="flex items-center gap-12">
                    <IconButton icon={Play} fill small label={`${w.play} ${track.title}`} onClick={() => void setPlaying(track.id)} />
                    <Cover src={track.cover} size={36} />
                    <div class="min-w-0">
                      <div class="flex items-center gap-8">
                        <span class={cn("truncate", playing() === track.id ? "font-semibold text-primary-text" : "font-medium")}>{track.title}</span>
                        <Show when={playing() === track.id}><Mark state="play" word={w.playing} size={16} /></Show>
                      </div>
                      <div class="truncate text-small text-muted-foreground">{track.artist}</div>
                    </div>
                  </div>
                </TableCell>
                <TableCell class="text-muted-foreground max-narrow:hidden">{track.album}</TableCell>
                <TableCell class="tnum text-end text-muted-foreground">{track.time}</TableCell>
                <TableCell><IconButton icon={Trash2} small label={`${w.remove} ${track.title}`} class="text-muted-foreground" onClick={() => void setRows((list) => list.filter((other) => other.id !== track.id))} /></TableCell>
              </TableRow>
            )}
          </For>
        </TableBody>
      </Table>
    </Shown>
  )
}

export const Empties = () => (
  <Shown name="Empty">
    <div class="grid gap-24">
      <div class="rounded-xl border"><Empty icon={ListMusic} title={w.empty} text={w.emptyText}><Button><Icon of={Plus} />{w.create}</Button></Empty></div>
      <div class="rounded-xl border"><Empty error title={w.failed} text={w.failedText}><Button><Icon of={RefreshCw} />{w.retry}</Button></Empty></div>
    </div>
  </Shown>
)

export const Covers = () => (
  <Shown name="Cover">
    <div class="flex flex-wrap items-end gap-24">
      <For each={[64, 48, 40, 36, 32] as const}>{(size) => <Cover src={waves} size={size} />}</For>
      <Cover src={sun} size={64} round />
      <Cover size={64} />
      <Cover src="/covers/missing.jpg" size={64} />
    </div>
  </Shown>
)

const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`
export const Sliders = () => {
  const [position, setPosition] = createSignal(92)
  const [volume, setVolume] = createSignal(64)
  return (
    <Shown name="Slider">
      <div class="grid max-w-dialog gap-16">
        <div class="flex items-center gap-10 text-small text-muted-foreground">
          <span class="tnum">{clock(position())}</span>
          <Slider label={w.position} music max={222} value={position()} onChange={(value) => void setPosition(value)} say={clock} />
          <span class="tnum">{clock(222)}</span>
        </div>
        <div class="flex items-center gap-10 text-muted-foreground">
          <Icon of={Volume2} />
          <Slider label={w.volume} value={volume()} onChange={(value) => void setVolume(value)} />
          <span class="tnum text-small whitespace-nowrap">{volume()} %</span>
        </div>
        <Slider label={w.volume} disabled value={30} onChange={() => {}} />
      </div>
    </Shown>
  )
}
