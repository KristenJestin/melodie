import { Library } from "lucide"
import { createEffect } from "solid-js"

import { Empty } from "~/components/ui/empty"
import { words } from "~/lib/language"

const w = words({
  fr: { title: "Accueil", empty: "Rien à écouter ici pour l’instant", emptyText: "Les pages de la bibliothèque ne sont pas encore là." },
  en: { title: "Home", empty: "Nothing to listen to here yet", emptyText: "The pages of the library are not here yet." },
})

export const Home = () => {
  createEffect(
    () => w.title,
    (title) => void (document.title = `${title} · Mélodie`),
  )
  return (
    <div class="page settle">
      <h1 class="sr-only">{w.title}</h1>
      <Empty icon={Library} title={w.empty} text={w.emptyText} />
    </div>
  )
}
