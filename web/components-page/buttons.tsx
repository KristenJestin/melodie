import { Ellipsis, Play, Trash2 } from "lucide"
import { For } from "solid-js"

import { Icon } from "~/components/icon"
import { Button } from "~/components/ui/button"
import { words } from "~/lib/language"
import { Shown } from "./shown"

const w = words({
  fr: { primary: "Écouter", neutral: "Annuler", ghost: "Retour", destructive: "Supprimer", more: "Autres actions", save: "Enregistrer" },
  en: { primary: "Play", neutral: "Cancel", ghost: "Back", destructive: "Delete", more: "More actions", save: "Save" },
})
const variants = ["primary", "neutral", "ghost", "destructive"] as const

export const Buttons = () => (
  <Shown name="Button">
    <div class="flex flex-col gap-12">
      <For each={[false, true]}>
        {(disabled) => (
          <div class="flex flex-wrap items-center gap-12">
            <For each={variants}>
              {(variant) => (
                <Button variant={variant} disabled={disabled}>
                  {variant === "primary" && <Icon of={Play} fill />}
                  {variant === "destructive" && <Icon of={Trash2} />}
                  {w[variant]}
                </Button>
              )}
            </For>
            <Button size="small" disabled={disabled}>{w.neutral}</Button>
            <Button variant="ghost" size="icon" tone="quiet" disabled={disabled} aria-label={w.more}><Icon of={Ellipsis} /></Button>
            <Button variant="primary" size="large" disabled={disabled}><Icon of={Play} fill />{w.primary}</Button>
            <Button size="large" disabled={disabled}>{w.neutral}</Button>
            <Button variant="primary" size="tall" disabled={disabled}>{w.save}</Button>
            <Button size="icon-large" tone="quiet" disabled={disabled} aria-label={w.more}><Icon of={Ellipsis} /></Button>
          </div>
        )}
      </For>
      {/* Pressed, they wait for an answer that never comes. */}
      <div data-name="waiting" class="flex flex-wrap items-center gap-12">
        <For each={variants}>{(variant) => <Button variant={variant} onClick={() => new Promise(() => {})}>{w.save}</Button>}</For>
        <Button variant="primary" size="tall" onClick={() => new Promise(() => {})}>{w.save}</Button>
      </div>
    </div>
  </Shown>
)
