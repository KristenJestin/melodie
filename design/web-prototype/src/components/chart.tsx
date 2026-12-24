import { createSignal, For, Show } from "solid-js"
import { cn } from "~/lib/utils"

/** One series of thin bars. The highest is labelled, any other on hover or focus. `quiet`: not about music, so not pink. */
export function Bars(props: { data: [string, number][]; unit: string; every?: number; quiet?: boolean; low?: boolean }) {
  const [h, setH] = createSignal<number | null>(null)
  const max = () => Math.max(...props.data.map((d) => d[1]))
  return (
    <div>
      <div class={cn("relative flex items-end border-b", props.low ? "h-32" : "h-44")} onMouseLeave={() => setH(null)}>
        <For each={props.data}>{([label, v], i) => (
          <div tabindex={0} role="img" aria-label={`${label} : ${v} ${props.unit}`} onMouseEnter={() => setH(i())} onFocus={() => setH(i())} onBlur={() => setH(null)} class="group/b relative flex h-full min-w-0 flex-1 flex-col items-center justify-end outline-offset-0">
            <Show when={h() === i() || (h() === null && i() === props.data.findIndex((d) => d[1] === max()))}><span class={cn("tnum absolute z-1 mb-1.5 text-xs whitespace-nowrap text-foreground", i() < 3 ? "left-0" : i() > props.data.length - 4 && "right-0")} style={{ bottom: `${(v / max()) * 82}%` }}>{v} {props.unit}</span></Show>
            <span class={cn("w-[min(20px,calc(100%-2px))] rounded-t transition-opacity", props.quiet ? "bg-wave-near" : "bg-brand", h() !== null && h() !== i() && "opacity-45")} style={{ height: `${(v / max()) * 82}%` }} />
          </div>)}</For>
      </div>
      <div class="flex pt-1.5 text-center text-xs text-muted-foreground"><For each={props.data}>{([l], i) => <span class={cn("flex min-w-0 flex-1 whitespace-nowrap", i() ? "justify-center" : "justify-start")}>{i() % (props.every ?? 1) === 0 ? l : ""}</span>}</For></div>
    </div>
  )
}

/** How full something is: a value on its limit, said in words beside it. */
export const Meter = (props: { value: number; label: string; tone?: "warn" | "bad" }) => (
  <div role="meter" aria-label={props.label} aria-valuenow={Math.round(props.value)} aria-valuemin={0} aria-valuemax={100} class="h-1.5 w-full overflow-hidden rounded-full bg-track">
    <div class={cn("h-full rounded-full", props.tone === "bad" ? "bg-bad" : props.tone === "warn" ? "bg-warn" : "bg-foreground")} style={{ width: `${Math.max(1, props.value)}%` }} />
  </div>
)
