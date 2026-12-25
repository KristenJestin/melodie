import type { JSX } from "@solidjs/web"
import { For } from "solid-js"

import { cn } from "~/lib/cn"

/** The framed band: hairlines that meet on small square markers. */
export const Frame = (props: { class?: string; children: JSX.Element }) => (
  <div class={cn("relative border bg-frame", props.class)}>
    {props.children}
    <For each={["-top-3 -left-3", "-top-3 -right-3", "-bottom-3 -left-3", "-right-3 -bottom-3"]}>{(corner) => <i aria-hidden="true" class={cn("absolute size-6 border border-tertiary bg-background", corner)} />}</For>
  </div>
)
