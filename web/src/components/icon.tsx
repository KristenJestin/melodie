import { createElement, type IconNode } from "lucide"

import { cn } from "~/lib/cn"

/** One Lucide icon, one stroke. `fill` is for the few that carry a state (play, liked). It says nothing by itself:
 *  what holds it has a word or a name. */
export function Icon(props: { of: IconNode; fill?: boolean; class?: string }) {
  return (
    <span aria-hidden="true" class={cn("inline-grid size-16 shrink-0 *:size-full", props.class)}>
      {createElement(props.of, { "stroke-width": "1.75", fill: props.fill ? "currentColor" : "none" })}
    </span>
  )
}
