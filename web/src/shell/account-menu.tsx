import { ChevronsUpDown, Languages, LogOut, SunMoon } from "lucide"
import { For } from "solid-js"

import { Icon } from "~/components/icon"
import { themeIcons, themeWords } from "~/components/theme-switch"
import { Menu, MenuContent, MenuItem, MenuRadioGroup, MenuRadioItem, MenuSeparator, MenuSub, MenuSubContent, MenuSubTrigger, MenuTrigger } from "~/components/ui/menu"
import { toast } from "~/components/ui/toast"
import { signOut, useAccount } from "~/lib/account"
import { cn } from "~/lib/cn"
import { chooseLanguage, language, languages, words } from "~/lib/language"
import { chooseTheme, theme, themes } from "~/lib/theme"

const w = words({
  fr: { settings: "compte et réglages", language: "Langue", signOut: "Se déconnecter", kept: "Tu es toujours connecté", keptText: "Le serveur n’a pas répondu. Réessaie dans un instant.", retry: "Réessayer" },
  en: { settings: "account and settings", language: "Language", signOut: "Sign out", kept: "You are still signed in", keptText: "The server did not answer. Try again in a moment.", retry: "Try again" },
})
// Each in its own language, for who does not read the other one.
const names = { fr: "Français", en: "English" }

/** What is written in the menu: it fades when the menu folds, and the icons stay where they are. */
export const written = (folded?: boolean) => cn("transition-opacity duration-hover ease-out", folded && "opacity-0")

const leave = () => void signOut().catch(() => toast.error(w.kept, { description: w.keptText, action: { label: w.retry, onAction: leave } }))

export const AccountMenu = (props: { folded?: boolean }) => {
  const account = useAccount()
  const email = () => account.known()?.email ?? ""
  return (
    <Menu>
      <MenuTrigger
        aria-label={`${email()}, ${w.settings}`}
        title={email()}
        data-role={account.known()?.role}
        class="my-6 flex h-36 w-full shrink-0 items-center gap-10 overflow-hidden rounded-lg px-4 text-left whitespace-nowrap transition-[color,background-color] duration-hover ease-out hover:bg-ghost-hover aria-expanded:bg-ghost-hover"
      >
        <span class="grid size-24 shrink-0 place-items-center rounded-full bg-selected text-small font-semibold uppercase">{email().charAt(0)}</span>
        <span class={cn("min-w-0 flex-1 truncate font-medium", written(props.folded))}>{email()}</span>
        <Icon of={ChevronsUpDown} class={cn("mr-4 size-14 text-tertiary", written(props.folded))} />
      </MenuTrigger>
      <MenuContent side="top">
        {/* "Manage the server" goes here, for the role `admin`, with the first page it opens (#152). */}
        <MenuSub>
          <MenuSubTrigger><Icon of={SunMoon} />{themeWords.theme}</MenuSubTrigger>
          <MenuSubContent>
            <MenuRadioGroup value={theme()} onValueChange={chooseTheme}>
              <For each={themes}>{(one) => <MenuRadioItem value={one}><Icon of={themeIcons[one]} />{themeWords[one]}</MenuRadioItem>}</For>
            </MenuRadioGroup>
          </MenuSubContent>
        </MenuSub>
        <MenuSub>
          <MenuSubTrigger><Icon of={Languages} />{w.language}</MenuSubTrigger>
          <MenuSubContent>
            <MenuRadioGroup value={language()} onValueChange={chooseLanguage}>
              <For each={languages}>{(one) => <MenuRadioItem value={one}><span lang={one}>{names[one]}</span></MenuRadioItem>}</For>
            </MenuRadioGroup>
          </MenuSubContent>
        </MenuSub>
        <MenuSeparator />
        <MenuItem onSelect={leave}><Icon of={LogOut} />{w.signOut}</MenuItem>
      </MenuContent>
    </Menu>
  )
}
