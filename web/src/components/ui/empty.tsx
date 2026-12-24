import type { JSX } from "@solidjs/web"
import { CircleAlert, type IconNode } from "lucide"

import { Icon } from "~/components/icon"
import { cn } from "~/lib/cn"

/** Solid UI's empty state, and the one of a page that could not load: what is missing, why, and what to do. */
export const Empty = (props: { icon?: IconNode; error?: boolean; title: string; text: string; children?: JSX.Element }) => (
  <div data-slot="empty" role={props.error ? "alert" : undefined} class="grid place-items-center px-24 py-56 text-center">
    <div class="flex max-w-dialog flex-col items-center">
      <Icon of={props.icon ?? CircleAlert} class={cn("mb-12 size-24", props.error ? "text-bad" : "text-tertiary")} />
      <p class="text-lead font-medium">{props.title}</p>
      <p class="mt-4 text-pretty text-muted-foreground">{props.text}</p>
      <div class="mt-16 flex flex-wrap justify-center gap-8 empty:hidden">{props.children}</div>
    </div>
  </div>
)
