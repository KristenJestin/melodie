import type { IconNode } from "lucide"
import { cn } from "~/lib/utils"

const esc = (v: unknown) => String(v).replace(/"/g, "&quot;")
const markup = (node: IconNode) =>
  node.map(([tag, attrs]) => `<${tag} ${Object.entries(attrs).map(([k, v]) => `${k}="${esc(v)}"`).join(" ")}/>`).join("")

/** One Lucide icon, one stroke. `fill` is for the few that carry a state (play, liked). */
export function Icon(props: { of: IconNode; class?: string; fill?: boolean; label?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill={props.fill ? "currentColor" : "none"}
      stroke="currentColor"
      stroke-width="1.75"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden={props.label ? undefined : "true"}
      aria-label={props.label}
      role={props.label ? "img" : undefined}
      class={cn("size-4 shrink-0", props.class)}
      innerHTML={markup(props.of)}
    />
  )
}
