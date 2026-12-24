import { Disc3 } from "lucide"
import { createEffect, createSignal, Show } from "solid-js"

import { Icon } from "~/components/icon"
import { cn } from "~/lib/cn"

const sizes = { 32: "size-32 rounded-thumb", 36: "size-36 rounded-thumb", 40: "size-40 rounded-md", 48: "size-48 rounded-md", 64: "size-64 rounded-md", full: "aspect-square w-full rounded-lg" }

/** The picture of an album or, round, of an artist. It comes in when it is loaded; without one, a disc is in its
 *  place. The title is always written beside it, so it says nothing to a screen reader. */
export const Cover = (props: { src?: string; size?: keyof typeof sizes; round?: boolean; class?: string }) => {
  const [state, setState] = createSignal<"loading" | "loaded" | "missing">("loading")
  createEffect(() => props.src, (src) => void setState(src ? "loading" : "missing"))
  return (
    <span
      data-slot="cover"
      data-state={state()}
      class={cn("relative block shrink-0 overflow-hidden bg-muted", sizes[props.size ?? 48], props.round && "rounded-full!", props.class)}
    >
      <Show when={state() === "missing"}>
        <span class="absolute inset-0 grid place-items-center text-tertiary"><Icon of={Disc3} class="size-1/2" /></span>
      </Show>
      <Show when={props.src}>
        {(src) => (
          <img
            src={src()}
            alt=""
            decoding="async"
            draggable={false}
            onLoad={() => setState("loaded")}
            onError={() => setState("missing")}
            class={cn("size-full object-cover transition-opacity duration-fade ease-out", state() !== "loaded" && "opacity-0")}
          />
        )}
      </Show>
    </span>
  )
}
