import { createEffect, createSignal, onSettled, Show } from "solid-js"

import { between, DONE, pose, strokes, type MarkState, type Pose } from "~/components/mark-line"
import { cn } from "~/lib/cn"
import { duration, onStill, still } from "~/lib/motion"

const sizes = { 16: "size-16", 24: "size-24", 32: "size-32", 40: "size-40", 56: "size-56", 64: "size-64" }
const colours = { ink: "stroke-foreground", pink: "stroke-primary", faint: "stroke-track" }
// On a button, which may be pink itself: the colour of its words, and what is not pink is fainter.
const oneColour = { ink: "stroke-current opacity-40", pink: "stroke-current", faint: "stroke-current opacity-25" }

type MarkProps = {
  size?: keyof typeof sizes
  class?: string
  oneColour?: boolean
  /** 0 to 1, for the state `progress`. */
  progress?: number
} & (
  | { state?: "rest"; word?: undefined; showWord?: undefined }
  // A state is never told by the drawing alone: its word is on the page, or for a screen reader only.
  | { state: Exclude<MarkState, "rest">; word: string; showWord?: boolean }
)

/** The logo, and the only loading there is: the same line, in one of six states. */
export const Mark = (props: MarkProps) => {
  let svg!: SVGSVGElement
  const [begun, setBegun] = createSignal(false)
  let drawing: ReturnType<typeof draw> | undefined
  onSettled(() => {
    drawing = draw(svg, () => props.size ?? 24, props.oneColour ? oneColour : colours, () => setBegun(true))
    drawing.go(props.state ?? "rest", props.progress ?? 0)
    return drawing.stop
  })
  createEffect(
    () => [props.state ?? "rest", props.progress ?? 0] as const,
    ([state, progress]) => drawing?.go(state, progress),
  )
  return (
    <span data-state={props.state ?? "rest"} data-slot="mark" role={props.showWord ? "status" : undefined} class={cn("inline-flex items-center gap-8", props.class)}>
      <svg ref={svg} viewBox="0 0 100 100" fill="none" aria-hidden="true" class={cn("block shrink-0", sizes[props.size ?? 24])} />
      <Show when={begun() && props.word}>
        <span class={props.showWord ? "text-muted-foreground" : "sr-only"}>{props.word}</span>
      </Show>
    </span>
  )
}

const loading = (state: MarkState | undefined) => state === "wait" || state === "progress"

// One clock for every mark that moves and is on the screen.
const moving = new Set<() => void>()
let frame = 0
const tick = () => {
  frame = 0
  for (const run of [...moving]) run()
  if (moving.size) frame ||= requestAnimationFrame(tick)
}

function draw(svg: SVGSVGElement, size: () => number, palette: typeof colours, onBegin: () => void) {
  let state: MarkState | undefined
  let since = 0
  let visible = false
  let asked: { state: MarkState; timer: ReturnType<typeof setTimeout> } | undefined
  // The line as it was when the state changed, and as it is now.
  let from: Pose | undefined
  let line: Pose | undefined
  let filled = { from: 0, to: 0, since: 0 }

  // How long a change of state takes, read when it is asked, not at every frame.
  let change = 0
  const passed = (start: number) => Math.min(1, (performance.now() - start) / change)
  const fill = () => {
    const k = still() ? 1 : passed(filled.since)
    return filled.from + (filled.to - filled.from) * (1 - (1 - k) ** 3)
  }

  function paint() {
    if (!state || !visible) return moving.delete(paint)
    const t = (performance.now() - since) / 1000
    const k = passed(since)
    if (still()) {
      // The state is still told, by its colours, its flat line and its word.
      line = state === "progress" ? pose(state, 0, filled.to) : state === "lost" ? pose(state, 5) : pose("rest")
      from = undefined
    } else {
      const to = pose(state, t, fill())
      line = from && k < 1 ? between(from, to, k) : to
      if (k === 1) from = undefined
    }
    const wanted = strokes(line, size())
    while (svg.childElementCount > wanted.length) svg.lastElementChild!.remove()
    while (svg.childElementCount < wanted.length) svg.append(document.createElementNS("http://www.w3.org/2000/svg", "path"))
    wanted.forEach(({ d, colour, opacity, width }, i) => {
      const path = svg.children[i]
      path.setAttribute("d", d)
      path.setAttribute("class", palette[colour])
      path.setAttribute("stroke-opacity", String(opacity))
      path.setAttribute("stroke-width", String(width))
      path.setAttribute("stroke-linejoin", "round")
    })
    const ended = state === "rest" || (state === "progress" && passed(filled.since) === 1) || (state === "done" && t > DONE)
    if (still() || (k === 1 && ended)) moving.delete(paint)
    else {
      moving.add(paint)
      frame ||= requestAnimationFrame(tick)
    }
  }

  function set(next: MarkState) {
    asked = undefined
    // Out of the screen nothing was drawn since: there is no line to start from.
    from = visible ? line : undefined
    state = next
    since = performance.now()
    onBegin()
    paint()
  }

  const seen = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting
    paint()
  })
  seen.observe(svg)
  const unfollow = onStill(paint)

  return {
    go(next: MarkState, progress: number) {
      change = duration("fold")
      if (progress !== filled.to) filled = { from: loading(state) ? fill() : progress, to: progress, since: performance.now() }
      if (next === (asked?.state ?? state)) return void paint()
      if (asked) clearTimeout(asked.timer)
      asked = undefined
      if (next === state) return
      // Nothing says "loading" under 400 ms: what is there stays, or nothing is.
      if (loading(next) && !loading(state)) asked = { state: next, timer: setTimeout(() => set(next), duration("wait")) }
      else set(next)
    },
    stop() {
      if (asked) clearTimeout(asked.timer)
      moving.delete(paint)
      seen.disconnect()
      unfollow()
    },
  }
}
