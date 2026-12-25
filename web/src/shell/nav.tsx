import { Link, useLocation } from "@tanstack/solid-router"
import { House, PanelLeft, type IconNode } from "lucide"
import { For, Show } from "solid-js"

import { Icon } from "~/components/icon"
import { Mark } from "~/components/mark"
import { IconButton, Tooltip } from "~/components/ui/tooltip"
import { cn } from "~/lib/cn"
import { words } from "~/lib/language"
import { AccountMenu, written } from "./account-menu"

const w = words({
  fr: { home: "Accueil", logo: "Mélodie, accueil", music: "Musique", fold: "Replier le menu", unfold: "Déplier le menu" },
  en: { home: "Home", logo: "Mélodie, home", music: "Music", fold: "Fold the menu", unfold: "Unfold the menu" },
})

/** The pages of the menu: those that exist, and no other. */
const pages: { to: "/"; label: "home"; icon: IconNode }[] = [{ to: "/", label: "home", icon: House }]

/** The menu, along the left edge or in the drawer of a narrow window, which has no `onFold`. What scrolls or folds cuts
 *  what goes past it: there is room around each part for its focus. */
export const Nav = (props: { folded?: boolean; onFold?: () => void; onGo?: () => void }) => {
  const location = useLocation()
  return (
    <div class={cn("flex h-full min-h-0 flex-col", props.onFold && "px-4")}>
      <div class={cn("relative shrink-0 transition-[height] duration-fold ease-out", props.folded ? "h-[calc(var(--space-48)+var(--space-32))]" : "h-48")}>
        <Link to="/" aria-label={w.logo} onClick={() => props.onGo?.()} class="absolute top-4 left-0 flex h-40 max-w-full items-center gap-8 overflow-hidden rounded-md px-4 text-wordmark font-semibold">
          <Mark /><span class={written(props.folded)}>Mélodie</span>
        </Link>
        <Show when={props.onFold}>
          <span class={cn("absolute right-0 transition-[top] duration-fold ease-out", props.folded ? "top-[calc(var(--space-40)+var(--space-4))]" : "top-8")}>
            <IconButton icon={PanelLeft} label={props.folded ? w.unfold : w.fold} side="right" onClick={() => props.onFold!()} />
          </span>
        </Show>
      </div>
      <nav aria-label={w.music} class="-mx-4 -mt-4 grid min-h-0 flex-1 auto-rows-max gap-2 overflow-x-hidden overflow-y-auto p-4">
        <For each={pages}>
          {(page) => (
            <Tooltip
              text={w[page.label]}
              side="right"
              disabled={!props.folded}
              trigger={(part) => (
                <span {...part} class="grid">
                  <Link
                    to={page.to}
                    aria-label={w[page.label]}
                    aria-current={location().pathname === page.to ? "page" : undefined}
                    onClick={() => props.onGo?.()}
                    class={cn(
                      "flex h-32 items-center gap-10 overflow-hidden rounded-lg px-8 font-medium whitespace-nowrap transition-[color,background-color] duration-hover ease-out",
                      location().pathname === page.to ? "bg-selected text-foreground" : "text-muted-foreground hover:bg-ghost-hover hover:text-foreground",
                    )}
                  >
                    <Icon of={page.icon} /><span class={written(props.folded)}>{w[page.label]}</span>
                  </Link>
                </span>
              )}
            />
          )}
        </For>
      </nav>
      <AccountMenu folded={props.folded} />
    </div>
  )
}
