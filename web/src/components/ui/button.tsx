import { type ComponentProps } from "@solidjs/web"
import * as ButtonPrimitive from "@ui-sdk/solid/button"
import { cva, type VariantProps } from "class-variance-authority"
import { merge, omit } from "solid-js"

import { cn } from "~/lib/cn"

const buttonVariants = cva(
  "group/button inline-flex shrink-0 items-center justify-center border border-transparent bg-clip-padding text-[13px] font-medium whitespace-nowrap transition-[color,background-color,border-color] duration-150 ease-out select-none motion-safe:active:not-aria-[haspopup]:not-data-pending:translate-y-px disabled:pointer-events-none disabled:opacity-50 data-disabled:opacity-50",
  {
    variants: {
      variant: {
        // The pink one: one per page, its main action.
        primary: "bg-[#fb749f] text-primary-foreground hover:bg-primary-hover",
        neutral: "border-border bg-control text-foreground hover:bg-control-hover aria-expanded:bg-control-hover dark:border-input",
        ghost: "text-foreground hover:bg-ghost-hover aria-expanded:bg-ghost-hover",
        // Its fill hardly changes, or its text would fall under 4.5:1: the outline says the hover.
        destructive: "bg-destructive-fill text-destructive hover:border-destructive hover:bg-destructive-fill-hover"
      },
      size: {
        default: "h-32 gap-6 rounded-lg px-10",
        small: "h-28 gap-4 rounded-md px-10 text-button-small",
        icon: "size-32 rounded-lg",
        "icon-small": "size-28 rounded-md"
      }
    },
    defaultVariants: { variant: "neutral", size: "default" }
  }
)

type ButtonProps = Omit<ComponentProps<typeof ButtonPrimitive.Button>, "class"> & VariantProps<typeof buttonVariants> & { class?: string }

/** Solid UI's button. A Promise returned by `onClick` keeps it waiting until it settles. */
const Button = (props: ButtonProps) => {
  const rest = omit(props, "class", "variant", "size", "render")
  return (
    <ButtonPrimitive.Button
      data-variant={props.variant ?? "neutral"}
      {...rest}
      class={cn(buttonVariants({ variant: props.variant, size: props.size }), props.class)}
      render={(part, state) => {
        // A button that another part renders, like the one that closes a dialog, keeps that part's slot.
        const slotted = merge(part, {
          get "data-slot"() {
            return props["data-slot"] ?? part["data-slot"]
          }
        })
        return props.render ? props.render(slotted, state) : <button {...slotted} />
      }}
    />
  )
}

export { Button, buttonVariants, type ButtonProps }
