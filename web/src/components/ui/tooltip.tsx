import type { JSX } from "@solidjs/web"
import * as TooltipPrimitive from "@ui-sdk/solid/tooltip"
import type { IconNode } from "lucide"

import { Icon } from "~/components/icon"
import { Button, type ButtonProps } from "~/components/ui/button"

type Side = "top" | "bottom" | "left" | "right"

/** Solid UI's tooltip: the name of what it is put on. `trigger` gets the props of the part and must spread them. */
export const Tooltip = (props: { text: string; side?: Side; trigger: (part: object) => JSX.Element }) => (
  <TooltipPrimitive.Tooltip>
    <TooltipPrimitive.TooltipTrigger render={(part) => props.trigger(part)} />
    <TooltipPrimitive.TooltipContent side={props.side ?? "top"} class="pop z-50 w-fit max-w-tooltip rounded-md bg-foreground px-12 py-6 text-small text-background">
      {props.text}
      <TooltipPrimitive.TooltipArrow class="size-10 rotate-45 bg-foreground data-[side=bottom]:translate-y-1/2 data-[side=left]:-translate-x-1/2 data-[side=right]:translate-x-1/2 data-[side=top]:-translate-y-1/2" />
    </TooltipPrimitive.TooltipContent>
  </TooltipPrimitive.Tooltip>
)

/** A button that is an icon: always named, the name shown on hover and on focus. */
export const IconButton = (props: Omit<ButtonProps, "children" | "aria-label" | "size" | "render"> & { icon: IconNode; label: string; fill?: boolean; small?: boolean; side?: Side }) => (
  <Tooltip
    text={props.label}
    side={props.side}
    trigger={(part) => (
      <Button {...part} variant={props.variant ?? "ghost"} size={props.small ? "icon-small" : "icon"} disabled={props.disabled} onClick={props.onClick} aria-label={props.label} aria-pressed={props["aria-pressed"]} class={props.class}>
        <Icon of={props.icon} fill={props.fill} />
      </Button>
    )}
  />
)
