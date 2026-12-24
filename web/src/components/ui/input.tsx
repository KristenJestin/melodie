import { type ComponentProps } from "@solidjs/web"
import * as InputPrimitive from "@ui-sdk/solid/input"
import { CircleAlert } from "lucide"
import { createUniqueId, omit, Show } from "solid-js"

import { Icon } from "~/components/icon"
import { cn } from "~/lib/cn"

type InputProps = Omit<ComponentProps<typeof InputPrimitive.Input>, "class" | "id"> & {
  class?: string
  label: string
  help?: string
  /** Why what is written is refused: it takes the place of the help. */
  error?: string
}

/** Solid UI's input with its label, and a line under it. */
export const Input = (props: InputProps) => {
  const rest = omit(props, "class", "label", "help", "error")
  const id = createUniqueId()
  return (
    <div class={cn("grid gap-6", props.class)}>
      <label for={id} class="font-medium">{props.label}</label>
      <InputPrimitive.Input
        {...rest}
        id={id}
        aria-invalid={props.error ? "true" : undefined}
        aria-describedby={props.error || props.help ? `${id}-line` : undefined}
        class="h-32 w-full min-w-0 rounded-lg border border-input bg-control px-10 text-body transition-[border-color] duration-hover ease-out placeholder:text-muted-foreground disabled:pointer-events-none disabled:bg-control-off disabled:opacity-50 aria-invalid:border-destructive"
      />
      <Show when={props.error || props.help}>
        <p id={`${id}-line`} class={cn("flex items-center gap-4 text-small", props.error ? "text-destructive" : "text-muted-foreground")}>
          <Show when={props.error}><Icon of={CircleAlert} class="size-14" /></Show>
          {props.error || props.help}
        </p>
      </Show>
    </div>
  )
}
