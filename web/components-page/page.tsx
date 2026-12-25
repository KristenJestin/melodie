import { Play, Shuffle } from "lucide"

import { Frame } from "~/components/frame"
import { Icon } from "~/components/icon"
import { PageTitle } from "~/components/page-title"
import { ThemeSwitch } from "~/components/theme-switch"
import { Button } from "~/components/ui/button"
import { Toaster } from "~/components/ui/toast"
import { words } from "~/lib/language"
import { Buttons } from "./buttons"
import { Covers, Empties, Inputs, Sliders, Tables } from "./contents"
import { Marks } from "./marks"
import { Dialogs, Menus, Toasts, Tooltips } from "./popups"
import { Shown } from "./shown"

const w = words({
  fr: { title: "Les composants", text: "Chacun dans tous ses états. Cette page n’est pas dans l’application, et tout ce qu’elle montre est inventé.", play: "Écouter", shuffle: "Aléatoire" },
  en: { title: "The components", text: "Each of them in all its states. This page is not in the application, and all it shows is invented.", play: "Play", shuffle: "Shuffle" },
})

export const Page = () => (
  <>
    <main class="h-full overflow-y-auto bg-background">
      <div class="page settle">
        <PageTitle title={w.title} text={w.text}>
          <Button variant="primary" size="large"><Icon of={Play} fill />{w.play}</Button>
          <Button size="large"><Icon of={Shuffle} />{w.shuffle}</Button>
        </PageTitle>
        <Marks />
        <Buttons />
        <Shown name="ThemeSwitch"><div class="flex"><ThemeSwitch /></div></Shown>
        <Shown name="Frame"><Frame class="p-32">{w.text}</Frame></Shown>
        <Menus />
        <Dialogs />
        <Tooltips />
        <Toasts />
        <Inputs />
        <Sliders />
        <Covers />
        <Tables />
        <Empties />
      </div>
    </main>
    <Toaster />
  </>
)
