import { Link, Outlet, useLocation } from "@tanstack/solid-router"
import { KeyRound, Menu, RefreshCw, WifiOff } from "lucide"
import { createEffect, createMemo, createSignal } from "solid-js"

import { Icon } from "~/components/icon"
import { Mark } from "~/components/mark"
import { Button } from "~/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogTitle, Drawer } from "~/components/ui/dialog"
import { Toaster } from "~/components/ui/toast"
import { IconButton } from "~/components/ui/tooltip"
import { signedOut, signIn, useAccount } from "~/lib/account"
import { cn } from "~/lib/cn"
import { keep, kept } from "~/lib/kept"
import { language, words } from "~/lib/language"
import { Nav } from "./nav"

const w = words({
  fr: {
    skip: "Aller au contenu", menu: "Menu", logo: "Mélodie, accueil",
    lost: "Le serveur ne répond plus depuis", lostText: "La page montre ce qui était déjà chargé.", retry: "Réessayer",
    again: "Reconnecte-toi", againText: "La session de ce navigateur a expiré. Connecte-toi pour continuer.", signIn: "Se connecter",
  },
  en: {
    skip: "Go to the content", menu: "Menu", logo: "Mélodie, home",
    lost: "The server has not answered since", lostText: "The page shows what was already loaded.", retry: "Try again",
    again: "Sign in again", againText: "The session of this browser has expired. Sign in to go on.", signIn: "Sign in",
  },
})

/** The frame of every page: the menu, what is said of the server, and the page itself. */
export const Shell = () => {
  let main!: HTMLElement
  const location = useLocation()
  createEffect(
    () => location().pathname,
    () => void (main.scrollTop = 0),
  )

  const [folded, setFolded] = createSignal(kept("menu", ["folded", "open"]) === "folded")
  const fold = () => {
    keep("menu", folded() ? "open" : "folded")
    setFolded((on) => !on)
  }
  const [drawer, setDrawer] = createSignal(false)

  const account = useAccount()
  const expired = () => signedOut(account.failure())
  const lost = () => !!account.failure() && !expired()
  // When it was first missed. It stays written while the band closes.
  const since = createMemo<{ lost: boolean; at?: Date }>((before) => ({ lost: lost(), at: lost() && !before?.lost ? new Date() : before?.at }))
  const time = () => since().at?.toLocaleTimeString(language(), { hour: "2-digit", minute: "2-digit" })

  return (
    <div class="settle flex h-dvh flex-col">
      <a href="#content" onClick={(event) => (event.preventDefault(), main.focus())} class="absolute top-8 left-8 z-50 -translate-y-64 rounded-lg bg-strong px-12 py-8 text-strong-foreground focus:translate-y-0">{w.skip}</a>
      <header class="flex h-48 shrink-0 items-center gap-4 px-8 wide:hidden">
        <IconButton icon={Menu} label={w.menu} side="bottom" onClick={() => void setDrawer(true)} />
        <Link to="/" aria-label={w.logo} class="flex items-center gap-8 rounded-md text-wordmark font-semibold"><Mark />Mélodie</Link>
      </header>
      <div class="flex min-h-0 flex-1 wide:gap-6 wide:p-6">
        <aside class={cn("shrink-0 overflow-hidden transition-[width] duration-fold ease-out max-wide:hidden", folded() ? "w-40" : "w-sidebar")}><Nav folded={folded()} onFold={fold} /></aside>
        <div class="flex min-w-0 flex-1 flex-col overflow-hidden border-t bg-background wide:rounded-xl wide:border">
          <div role="status" data-open={since().lost ? "" : undefined} inert={!since().lost} class="unfold shrink-0">
            <div>
              <div class="flex min-h-40 flex-wrap items-center gap-x-12 gap-y-4 border-b bg-raised px-16 py-8 narrow:px-32">
                <Icon of={WifiOff} class="text-warn" />
                <p class="min-w-0 flex-1">{since().at ? `${w.lost} ${time()}. ${w.lostText}` : ""}</p>
                <Button size="small" onClick={() => account.again().then(() => {})}><Icon of={RefreshCw} />{w.retry}</Button>
              </div>
            </div>
          </div>
          <main id="content" ref={main} tabindex={-1} class="min-h-0 flex-1 overflow-y-auto overscroll-contain outline-none"><Outlet /></main>
        </div>
      </div>
      <Drawer open={drawer()} label={w.menu} onClose={() => void setDrawer(false)}><Nav onGo={() => void setDrawer(false)} /></Drawer>
      <Dialog open={expired()} dismissible={false}>
        <DialogContent stays>
          <DialogTitle>{w.again}</DialogTitle>
          <DialogDescription>{w.againText}</DialogDescription>
          <Button variant="primary" class="mt-8" onClick={signIn}><Icon of={KeyRound} />{w.signIn}</Button>
        </DialogContent>
      </Dialog>
      <Toaster />
    </div>
  )
}
