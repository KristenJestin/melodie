import { createSignal, For } from "solid-js"

import { Mark } from "~/components/mark"
import type { MarkState } from "~/components/mark-line"
import { Button } from "~/components/ui/button"
import { words } from "~/lib/language"
import { Shown } from "./shown"

const w = words({
  fr: { rest: "Au repos", wait: "Chargement", progress: "Première analyse", play: "Lecture en cours", done: "Terminé", lost: "Serveur perdu" },
  en: { rest: "At rest", wait: "Loading", progress: "First scan", play: "Now playing", done: "Done", lost: "Server lost" },
})
const states: MarkState[] = ["rest", "wait", "progress", "play", "done", "lost"]

export const Marks = () => {
  const [state, setState] = createSignal<MarkState>("rest")
  const [progress, setProgress] = createSignal(0.43)
  return (
    <Shown name="Mark">
      <div class="flex flex-wrap items-center gap-24">
        <For each={states.slice(1) as Exclude<MarkState, "rest">[]}>{(one) => <Mark state={one} word={w[one]} showWord progress={0.43} size={64} />}</For>
      </div>
      <div class="mt-24 flex items-end gap-24">
        <For each={[64, 56, 40, 32, 24, 16] as const}>{(size) => <Mark size={size} />}</For>
      </div>
      <div data-name="changing" class="mt-24 flex flex-wrap items-center gap-12">
        <Mark size={64} progress={progress()} {...(state() === "rest" ? {} : { state: state() as "wait", word: w[state()] })} />
        <For each={states}>{(one) => <Button size="small" aria-pressed={state() === one ? "true" : "false"} onClick={() => void setState(one)}>{w[one]}</Button>}</For>
        <Button size="small" onClick={() => void setProgress((p) => (p < 0.9 ? p + 0.2 : 0.1))}>+ 20 %</Button>
      </div>
    </Shown>
  )
}
