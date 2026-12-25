import type { JSX } from "@solidjs/web"
import { CircleAlert, KeyRound, RefreshCw, WifiOff } from "lucide"
import { onSettled, Show } from "solid-js"

import { Frame } from "~/components/frame"
import { Icon } from "~/components/icon"
import { Mark } from "~/components/mark"
import { ThemeSwitch } from "~/components/theme-switch"
import { Button } from "~/components/ui/button"
import { Empty } from "~/components/ui/empty"
import { signIn } from "~/lib/account"
import { words } from "~/lib/language"

const w = words({
  fr: {
    loading: "Chargement",
    tagline: "Ta musique, sur ton serveur.", signIn: "Se connecter", through: "Tu passes par le gestionnaire de comptes de ton serveur, avec une clé d’accès ou un mot de passe.",
    gone: "Le serveur ne répond pas", goneText: "Vérifie que cet appareil est sur son réseau. La page réessaie toute seule.",
    failed: "Cette page n’a pas pu se charger", failedText: "Le serveur a répondu par une erreur interne.", retry: "Réessayer",
    stale: "Cette connexion n’est plus valable", staleText: "Elle a trop attendu, ou elle a déjà servi. Recommence depuis le début.",
    refused: "Ce compte n’entre pas ici", refusedText: "Demande à la personne qui gère ce serveur de vérifier ton accès, puis reconnecte-toi.",
    none: "La connexion n’est pas réglée", noneText: "Ce serveur n’a pas encore de gestionnaire de comptes. La personne qui le gère doit en indiquer un.",
    down: "La connexion ne répond pas", downText: "Le serveur n’arrive pas à joindre le gestionnaire de comptes. Réessaie dans un instant.",
  },
  en: {
    loading: "Loading",
    tagline: "Your music, on your server.", signIn: "Sign in", through: "You go through the account manager of your server, with a passkey or a password.",
    gone: "The server does not answer", goneText: "Check that this device is on its network. The page tries again by itself.",
    failed: "This page could not load", failedText: "The server answered with an internal error.", retry: "Try again",
    stale: "This sign-in is no longer valid", staleText: "It waited too long, or it was already used. Start again from the beginning.",
    refused: "This account does not get in here", refusedText: "Ask the person who runs this server to check your access, then sign in again.",
    none: "The sign-in is not set up", noneText: "This server has no account manager yet. The person who runs it has to name one.",
    down: "The sign-in does not answer", downText: "The server cannot reach the account manager. Try again in a moment.",
  },
})

/** What is shown outside the shell: nobody is signed in, or it is not known yet. */
const Alone = (props: { children: JSX.Element }) => {
  onSettled(() => void (document.title = "Mélodie"))
  return (
    <main class="relative grid h-dvh place-items-center overflow-y-auto bg-background px-20 py-64">
      <div class="settle w-full max-w-card">{props.children}</div>
      <div class="absolute top-16 right-16"><ThemeSwitch /></div>
    </main>
  )
}

export const Starting = () => (
  <main class="grid h-dvh place-items-center bg-background"><Mark state="wait" word={w.loading} showWord size={56} class="flex-col" /></main>
)

const Card = (props: { title: string; text: string; action?: string; help?: string }) => (
  <Alone>
    <Frame class="px-32 py-40 text-center">
      <div class="flex justify-center"><Mark size={56} /></div>
      <h1 class="mt-20 text-title font-semibold">{props.title}</h1>
      <p class="mt-4 text-lead text-pretty text-muted-foreground">{props.text}</p>
      <Show when={props.action}>
        <Button variant="primary" size="tall" class="mt-28 w-full" onClick={signIn}><Icon of={KeyRound} />{props.action}</Button>
      </Show>
      <Show when={props.help}><p class="mt-16 text-small text-pretty text-muted-foreground">{props.help}</p></Show>
    </Frame>
  </Alone>
)

export const SignIn = () => <Card title="Mélodie" text={w.tagline} action={w.signIn} help={w.through} />

/** The return of a sign-in that was refused, by the status the server gave. Why is in its log: somebody who is not
 *  signed in is told what to do and no more. */
export const Refused = (props: { status: string }) => (
  <Show when={props.status !== "404"} fallback={<Card title={w.none} text={w.noneText} />}>
    <Show when={props.status !== "403"} fallback={<Card title={w.refused} text={w.refusedText} action={w.signIn} />}>
      <Show when={props.status.startsWith("5")} fallback={<Card title={w.stale} text={w.staleText} action={w.signIn} />}>
        <Card title={w.down} text={w.downText} action={w.retry} />
      </Show>
    </Show>
  </Show>
)

/** Nothing could be asked: the server is gone, or it fails. */
export const Failed = (props: { gone: boolean; again: () => Promise<unknown> }) => (
  <Alone>
    <Empty error icon={props.gone ? WifiOff : CircleAlert} title={props.gone ? w.gone : w.failed} text={props.gone ? w.goneText : w.failedText}>
      <Button onClick={() => props.again().then(() => {})}><Icon of={RefreshCw} />{w.retry}</Button>
    </Empty>
  </Alone>
)
