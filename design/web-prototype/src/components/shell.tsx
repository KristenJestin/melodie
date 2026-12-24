import { Outlet, useLocation, useNavigate } from "@tanstack/solid-router"
import type { IconNode } from "lucide"
import { ArrowLeft, ChevronsUpDown, CircleAlert, CloudOff, Gauge, Heart, History, House, KeyRound, LayoutGrid, Library, ListMusic, LogOut, Menu, MonitorSmartphone, Moon, Music, PanelLeft, Plus, RefreshCw, Search, Server, ShieldAlert, Sparkles, SquareStack, Sun, SunMoon, UserRound, Users, WifiOff } from "lucide"
import { createEffect, createMemo, For, onSettled, Show } from "solid-js"
import type { JSX } from "@solidjs/web"
import { Mark } from "~/components/cover"
import { Blank, IconButton, L, Page } from "~/components/kit"
import { Palette } from "~/components/palette"
import { MiniPlayer, PlayerBar, QueuePanel } from "~/components/player"
import { Bars } from "~/components/tracks"
import { Button } from "~/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "~/components/ui/dialog"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenuTrigger } from "~/components/ui/dropdown-menu"
import { Progress } from "~/components/ui/progress"
import { Skeleton } from "~/components/ui/skeleton"
import { Toaster } from "~/components/ui/sonner"
import { Icon } from "~/lib/icon"
import { account, admin, asks, inAccount, inAdmin, music, type Item } from "~/lib/nav"
import { next, prev, set, setDemo, state, toggle, type Theme } from "~/lib/store"
import { cn } from "~/lib/utils"

/** Words of the menu: they fade when it folds, the icons do not move. */
const word = (mini?: boolean) => cn("transition-opacity duration-150 ease-out", mini && "opacity-0")
const NavRow = (props: { it: Item; path: string; mini?: boolean }) => {
  const on = () => props.path === props.it.to || (props.it.to === "/serveur/comptes" && props.path.startsWith("/serveur/compte/"))
  return (
    <L to={props.it.to} aria-label={props.mini ? props.it.label : undefined} title={props.mini ? props.it.label : undefined} aria-current={on() ? "page" : undefined} onClick={() => set((s) => { s.navOpen = false })}
      class={cn("relative flex items-center gap-2.5 overflow-hidden rounded-lg px-2 font-medium whitespace-nowrap text-muted-foreground transition-colors hover:bg-accent/60 hover:text-foreground", inAdmin(props.path) ? "h-8 md:h-7" : "h-8", on() && "bg-selected text-foreground hover:bg-selected")}>
      <Icon of={props.it.icon} class="shrink-0" /><span class={word(props.mini)}>{props.it.label}</span>
      <Show when={props.it.count?.()}>{(n) => <><span class={cn("tnum ml-auto rounded-full bg-muted px-1.5 text-xs text-foreground", word(props.mini))}>{n()}</span><Show when={props.mini}><i class="absolute top-1.5 right-1.5 size-1.5 rounded-full bg-foreground" /></Show></>}</Show>
    </L>
  )
}
const themes: { v: Theme; label: string; icon: IconNode }[] = [{ v: "light", label: "Clair", icon: Sun }, { v: "dark", label: "Sombre", icon: Moon }, { v: "system", label: "Comme l’appareil", icon: SunMoon }]
export const ThemeSwitch = () => (
  <div role="group" aria-label="Thème" class="flex rounded-lg border bg-raised p-0.5">
    <For each={themes}>{(t) => (
      <button type="button" aria-label={t.label} title={t.label} aria-pressed={state.theme === t.v ? "true" : "false"} onClick={() => set((s) => { s.theme = t.v })}
        class={cn("grid h-6 w-7 place-items-center rounded-md text-muted-foreground hover:text-foreground", state.theme === t.v && "bg-selected text-foreground")}><Icon of={t.icon} class="size-3.5" /></button>
    )}</For>
  </div>
)

const Nav = (props: { mini?: boolean }) => {
  const loc = useLocation()
  const go = useNavigate()
  const path = createMemo(() => loc().pathname)
  createEffect(() => path(), () => { setTimeout(() => { const on = [...document.querySelectorAll("[data-menu] [aria-current=page]")].at(-1), list = on?.closest("[data-menu]"); if (!on || !list) return; const a = on.getBoundingClientRect(), b = list.getBoundingClientRect(); if (a.bottom > b.bottom - 28) list.scrollTop += a.bottom - b.bottom + 40; else if (a.top < b.top) list.scrollTop -= b.top - a.top + 24 }, 60) })
  const groups = () => (inAdmin(path()) ? admin : inAccount(path()) ? account : music)
  return (
    <div class="flex h-full min-h-0 flex-col">
      <div class={cn("relative shrink-0 transition-[height] duration-260 ease-out", props.mini ? "h-20" : "h-12")}>
        <L to="/" aria-label="Mélodie, accueil" class="flex h-12 w-fit items-center gap-2 rounded-md pl-1 text-[15px] font-semibold tracking-[-0.015em]"><Mark class="size-6 shrink-0" /><span class={word(props.mini)}>Mélodie</span></L>
        <span class={cn("absolute right-0 transition-[top] duration-260 ease-out max-md:hidden", props.mini ? "top-11" : "top-2")}><IconButton icon={PanelLeft} label={props.mini ? "Déplier le menu" : "Replier le menu"} side="right" onClick={() => set((s) => { s.collapsed = !s.collapsed })} /></span>
      </div>
      <button type="button" aria-label="Chercher" onClick={() => set((s) => { s.paletteOpen = true; s.navOpen = false })} class="mb-3 flex h-8.5 w-full shrink-0 items-center gap-2.5 overflow-hidden rounded-lg border bg-raised px-[7px] whitespace-nowrap text-muted-foreground hover:text-foreground">
        <Icon of={Search} class="shrink-0" /><span class={word(props.mini)}>Chercher</span><kbd class={cn("ml-auto rounded-[5px] border bg-background px-1.5 font-sans text-[11px]/4 text-tertiary", word(props.mini))}>Ctrl K</kbd>
      </button>
      <nav data-menu aria-label={inAdmin(path()) ? "Serveur" : inAccount(path()) ? "Mon compte" : "Musique"} class={cn("scroller min-h-0 flex-1 overflow-x-hidden pb-6 [mask-image:linear-gradient(to_top,transparent,black_28px)]", props.mini && "[scrollbar-width:none]")}>
        <Show when={inAccount(path()) || inAdmin(path())}><L to="/" aria-label="Retour à la musique" class="mb-3 flex h-8 items-center gap-2.5 overflow-hidden rounded-lg px-2 font-medium whitespace-nowrap text-muted-foreground hover:bg-accent/60 hover:text-foreground"><Icon of={ArrowLeft} class="shrink-0" /><span class={word(props.mini)}>Retour à la musique</span></L></Show>
        <For each={groups()}>{(g) => (
          <div class={inAdmin(path()) ? "mb-4 md:mb-2.5" : "mb-4"}><Show when={g.label}><p class={cn("px-2 pt-1 pb-1.5 text-xs whitespace-nowrap text-tertiary", word(props.mini))}>{g.label}</p></Show><div class="space-y-0.5"><For each={g.items}>{(it) => <NavRow it={it} path={path()} mini={props.mini} />}</For></div></div>
        )}</For>
        <Show when={!inAdmin(path()) && !inAccount(path())}>
          <div class={word(props.mini)} inert={props.mini}><div class="flex items-center justify-between pb-1 pl-2"><L to="/playlists" class="rounded-sm text-xs text-tertiary hover:text-foreground">Playlists</L><IconButton icon={Plus} size="icon-sm" class="size-6" label="Nouvelle playlist" onClick={() => void go({ to: "/playlists" as never, search: { nouvelle: true } as never })} /></div>
          <div class="space-y-0.5"><For each={state.playlists}>{(p) => (
            <L to={`/playlist/${p.id}`} onClick={() => set((s) => { s.navOpen = false })} class={cn("flex h-8 items-center gap-2 rounded-lg px-2 text-muted-foreground hover:bg-accent/60 hover:text-foreground", path() === `/playlist/${p.id}` && "bg-selected text-foreground")}><span class="truncate">{p.name}</span><Show when={state.from.to === `/playlist/${p.id}`}><span class="ml-auto"><Bars /></span></Show></L>
          )}</For></div></div>
        </Show>
      </nav>
      <DropdownMenu>
        <DropdownMenuTrigger aria-label="Alex Martin, compte et réglages" class="my-1.5 flex h-9 w-full shrink-0 items-center gap-2.5 overflow-hidden rounded-lg px-1 text-left whitespace-nowrap hover:bg-accent/60 data-[popup-open]:bg-accent/60">
          <span class="relative grid size-6 shrink-0 place-items-center rounded-full bg-selected text-xs font-semibold">A<Show when={!inAdmin(path()) && asks()}><i class="absolute -top-0.5 -right-0.5 size-2 rounded-full border-2 border-shell bg-warn" /></Show></span><span class={cn("min-w-0 flex-1 truncate font-medium", word(props.mini))}>Alex Martin</span><Icon of={ChevronsUpDown} class={cn("mr-1 size-3.5 text-tertiary", word(props.mini))} />
        </DropdownMenuTrigger>
        <DropdownMenuContent side="top" align="start" class="min-w-56">
          <DropdownMenuItem onSelect={() => void go({ to: "/reglages" as never })}><Icon of={UserRound} />Mon compte</DropdownMenuItem>
          <DropdownMenuItem onSelect={() => void go({ to: "/serveur" as never })}><Icon of={Server} />Gérer le serveur<Show when={asks()}>{(n) => <span class="tnum ml-auto rounded-full bg-muted px-1.5 text-xs text-foreground">{n()}</span>}</Show></DropdownMenuItem>
          <DropdownMenuItem onSelect={() => void go({ to: "/reglages/appareils" as never })}><Icon of={MonitorSmartphone} />Mes appareils</DropdownMenuItem>
          <DropdownMenuSub>
            <DropdownMenuSubTrigger><Icon of={SunMoon} />Thème</DropdownMenuSubTrigger>
            <DropdownMenuSubContent><DropdownMenuRadioGroup value={state.theme} onValueChange={(v: unknown) => set((s) => { s.theme = v as Theme })}><For each={themes}>{(t) => <DropdownMenuRadioItem value={t.v}><Icon of={t.icon} />{t.label}</DropdownMenuRadioItem>}</For></DropdownMenuRadioGroup></DropdownMenuSubContent>
          </DropdownMenuSub>
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => void go({ to: "/pages" as never })}><Icon of={LayoutGrid} />Pages du prototype</DropdownMenuItem>
          <DropdownMenuItem onSelect={() => void go({ to: "/connexion" as never })}><Icon of={LogOut} />Se déconnecter</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}

const Loading = () => (
  <Page><div role="status" aria-label="Chargement"><Skeleton class="mb-2 h-7 w-52" /><Skeleton class="mb-8 h-4 w-80 max-w-full" />
    <div class="grid grid-cols-2 gap-5 sm:grid-cols-[repeat(auto-fill,minmax(148px,1fr))]"><For each={[1, 2, 3, 4, 5, 6, 7, 8, 9, 10]}>{() => <div><Skeleton class="aspect-square w-full rounded-lg" /><Skeleton class="mt-3 h-3.5 w-3/4" /><Skeleton class="mt-2 h-3 w-1/2" /></div>}</For></div></div></Page>
)
const blanks: [RegExp, IconNode, string, string, string, string][] = [
  [/^\/playlist/, ListMusic, "Aucune playlist", "Crée la première ici, ou reprends celles de Navidrome dans les réglages.", "Reprendre depuis Navidrome", "/reglages/donnees"],
  [/^\/favoris/, Heart, "Aucun favori", "Le cœur à droite d’un morceau, d’un album ou d’un artiste le garde ici.", "Voir les albums", "/albums"],
  [/^\/historique|^\/bilan/, History, "Aucune écoute", "Chaque morceau lancé sur un de tes appareils apparaîtra ici.", "Voir les albums", "/albums"],
  [/^\/mix/, Sparkles, "Pas encore de mix", "Il faut quelques favoris ou une dizaine d’écoutes pour composer les premiers.", "Voir les albums", "/albums"],
  [/^\/ajouter/, Plus, "Rien en cours", "Cherche un album ou colle une adresse pour demander le premier ajout.", "Régler Music Manager", "/serveur/extension"],
  [/^\/serveur\/problemes/, ShieldAlert, "Aucun problème", "Tous les fichiers se lisent et tous ont un titre et un artiste.", "Dossiers et analyse", "/serveur/dossiers"],
  [/^\/serveur\/taches/, SquareStack, "Aucune tâche", "Les analyses, les pochettes et les alertes apparaîtront ici.", "Dossiers et analyse", "/serveur/dossiers"],
  [/./, Library, "La bibliothèque est vide", "Le serveur n’a trouvé aucun fichier audio dans le dossier de musique.", "Vérifier le dossier", "/serveur/dossiers"],
]
const Emptied = (props: { path: string }) => {
  const b = createMemo(() => blanks.find(([r]) => r.test(props.path))!)
  return <Page><Blank icon={b()[1]} title={b()[2]} text={b()[3]}><L to={b()[5]} onClick={() => setDemo("normal")} class="inline-flex h-8 items-center rounded-lg border bg-secondary px-3 font-medium hover:bg-accent">{b()[4]}</L></Blank></Page>
}

const Banner = (props: { icon: IconNode; children: JSX.Element; action?: JSX.Element; role?: "status" | "alert" }) => (
  <div role={props.role ?? "status"} class="flex min-h-10 shrink-0 flex-wrap items-center gap-x-3 gap-y-1 border-b bg-raised px-4 py-2 sm:px-8"><Icon of={props.icon} class="text-warn" /><p class="min-w-0 flex-1">{props.children}</p>{props.action}</div>
)
const mobile: Item[] = [{ to: "/", label: "Accueil", icon: House }, { to: "/recherche", label: "Chercher", icon: Search }, { to: "/bibliotheque", label: "Bibliothèque", icon: Library }, { to: "/mixes", label: "Mixes", icon: Sparkles }]
const mobileAdmin: Item[] = [{ to: "/serveur", label: "Tableau", icon: Gauge }, { to: "/serveur/problemes", label: "Problèmes", icon: ShieldAlert }, { to: "/serveur/taches", label: "Tâches", icon: SquareStack }, { to: "/serveur/comptes", label: "Comptes", icon: Users }]

export function Shell() {
  const loc = useLocation()
  const path = createMemo(() => loc().pathname)
  let main!: HTMLElement
  createEffect(() => path(), () => { main.scrollTop = 0 })
  onSettled(() => {
    const key = (e: KeyboardEvent) => {
      const typing = (e.target as HTMLElement).closest?.("input,textarea,[contenteditable],[role=slider]")
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); set((s) => { s.paletteOpen = !s.paletteOpen }) }
      if (typing || e.defaultPrevented) return
      if (e.key === " " && !(e.target as HTMLElement).closest?.("button,a,[role=menuitem]")) { e.preventDefault(); toggle() }
      if (e.ctrlKey && e.key === "ArrowRight") next()
      if (e.ctrlKey && e.key === "ArrowLeft") prev()
    }
    addEventListener("keydown", key)
    return () => removeEventListener("keydown", key)
  })
  return (
    <div class="flex h-dvh flex-col">
      <a href="#contenu" onClick={(e) => { e.preventDefault(); main.focus() }} class="absolute top-2 left-2 z-50 -translate-y-20 rounded-lg bg-primary px-3 py-2 text-primary-foreground focus:translate-y-0">Aller au contenu</a>
      <header class="flex h-12 shrink-0 items-center gap-1 px-2 md:hidden"><IconButton icon={Menu} label="Menu" onClick={() => set((s) => { s.navOpen = true })} /><Show when={inAdmin(path())} fallback={<L to="/" class="flex items-center gap-2 text-[15px] font-semibold"><Mark class="size-6" />Mélodie</L>}><L to="/" class="flex h-8 items-center gap-2 font-medium"><Icon of={ArrowLeft} />Retour à la musique</L></Show><span class="flex-1" /><IconButton icon={Search} label="Chercher" onClick={() => set((s) => { s.paletteOpen = true })} /></header>
      <div class="flex min-h-0 flex-1 md:gap-1.5 md:p-1.5 md:pb-0">
        <aside class={cn("hidden shrink-0 overflow-hidden px-1 transition-[width] duration-260 ease-out md:block", state.collapsed ? "w-10" : "w-[226px]")}><Nav mini={state.collapsed} /></aside>
        <div class="flex min-w-0 flex-1 flex-col overflow-hidden border-t bg-background md:rounded-xl md:border">
          <Show when={state.demo === "hors-ligne"}><Banner icon={WifiOff} action={<Button size="sm" variant="outline" onClick={() => setDemo("normal")}><Icon of={RefreshCw} />Réessayer</Button>}>Le serveur ne répond plus depuis 18:40. La page montre ce qui était déjà chargé ; tes changements partiront au retour.</Banner></Show>
          <Show when={state.demo === "premiere"}><Banner icon={CloudOff} action={<div class="w-40"><Progress value={62} aria-label="Première analyse" /></div>}>Première analyse en cours : 4 018 morceaux sur 6 480. Tu peux déjà écouter ceux qui sont là.</Banner></Show>
          <main id="contenu" ref={main} tabindex={-1} class="scroller min-h-0 flex-1 outline-none">
            <Show when={state.demo !== "chargement" || path() === "/pages"} fallback={<Loading />}>
              <Show when={state.demo !== "vide" || path() === "/pages"} fallback={<Emptied path={path()} />}>
                <Show when={state.demo !== "erreur" || path() === "/pages"} fallback={<Page><Blank icon={CircleAlert} title="Cette page n’a pas pu se charger" text="Le serveur a répondu par une erreur interne. La musique, elle, continue."><Button variant="outline" onClick={() => setDemo("normal")}><Icon of={RefreshCw} />Réessayer</Button></Blank></Page>}>
                  <Outlet />
                </Show>
              </Show>
            </Show>
          </main>
        </div>
        <div inert={!state.queueOpen} class={cn("hidden shrink-0 overflow-hidden transition-[width,margin,opacity] duration-260 ease-out lg:block", state.queueOpen ? "w-80" : "-ml-1.5 w-0 opacity-0")}><QueuePanel /></div>
      </div>
      <PlayerBar />
      <Show when={path() !== "/lecture"}><MiniPlayer /></Show>
      <nav aria-label="Navigation" class="grid h-14 shrink-0 grid-cols-4 border-t md:hidden"><For each={inAdmin(path()) ? mobileAdmin : mobile}>{(m) => <L to={m.to} aria-current={path() === m.to ? "page" : undefined} class={cn("flex flex-col items-center justify-center gap-0.5 text-[11px]/4 text-muted-foreground", path() === m.to && "text-foreground")}><Icon of={m.icon} class="size-5" />{m.label}</L>}</For></nav>
      <Show when={state.navOpen}>
        <div class="fixed inset-0 z-40 md:hidden" onKeyDown={(e) => e.key === "Escape" && set((s) => { s.navOpen = false })}><button type="button" aria-label="Fermer le menu" class="absolute inset-0 bg-black/60" onClick={() => set((s) => { s.navOpen = false })} /><div class="absolute inset-y-0 left-0 w-[272px] border-r bg-shell p-2"><Nav /></div></div>
      </Show>
      <Palette />
      <Dialog open={state.demo === "session"} onOpenChange={(o: boolean) => { if (!o) setDemo("normal") }}>
        <DialogContent showCloseButton={false} class="sm:max-w-sm"><DialogTitle>Reconnecte-toi</DialogTitle><DialogDescription>La session de ce navigateur a expiré. La musique continue sur le PC du bureau et rien n’est perdu ici.</DialogDescription><Button class="mt-2 w-full" onClick={() => setDemo("normal")}><Icon of={KeyRound} />Se connecter</Button></DialogContent>
      </Dialog>
      <Toaster position="bottom-right" offset={{ bottom: 84, right: 16 }} mobileOffset={{ bottom: 128, left: 8, right: 8 }} />
    </div>
  )
}
