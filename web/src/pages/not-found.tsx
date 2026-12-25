import { useNavigate } from "@tanstack/solid-router"
import { Compass } from "lucide"
import { onSettled } from "solid-js"

import { Button } from "~/components/ui/button"
import { Empty } from "~/components/ui/empty"
import { words } from "~/lib/language"

const w = words({
  fr: { title: "Cette page n’existe pas", text: "Le lien est ancien, ou l’adresse est mal écrite.", home: "Retour à l’accueil" },
  en: { title: "This page does not exist", text: "The link is old, or the address is misspelt.", home: "Back to the home page" },
})

export const NotFound = () => {
  const go = useNavigate()
  onSettled(() => void (document.title = "Mélodie"))
  return (
    <div class="page settle">
      <Empty icon={Compass} title={w.title} text={w.text}>
        <Button onClick={() => void go({ to: "/" })}>{w.home}</Button>
      </Empty>
    </div>
  )
}
