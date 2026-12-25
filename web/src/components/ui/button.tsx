import { type ComponentProps } from "@solidjs/web"
import * as ButtonPrimitive from "@ui-sdk/solid/button"
import { cva, type VariantProps } from "class-variance-authority"
import { merge, omit, Show } from "solid-js"

import { Mark } from "~/components/mark"
import { cn } from "~/lib/cn"
import { words } from "~/lib/language"

const w = words({ fr: { waiting: "En cours" }, en: { waiting: "In progress" } })

const buttonVariants = cva(
  "inline-flex shrink-0 items-center justify-center border bg-clip-padding font-medium whitespace-nowrap transition-[color,background-color,border-color] duration-hover ease-out select-none motion-safe:active:not-aria-[haspopup]:not-data-pending:translate-y-px disabled:pointer-events-none disabled:opacity-50 data-disabled:opacity-50",
  {
    variants: {
      variant: {
        // The pink one: one per page, its main action.
        primary: "border-transparent bg-primary text-primary-foreground hover:bg-primary-hover",
        neutral: "border-border bg-control hover:bg-control-hover aria-expanded:bg-control-hover dark:border-input",
        ghost: "border-transparent hover:bg-ghost-hover aria-expanded:bg-ghost-hover",
        // Its fill hardly changes, or its text would fall under 4.5:1: the outline says the hover.
        destructive: "border-transparent bg-destructive-fill text-destructive hover:border-destructive hover:bg-destructive-fill-hover"
      },
      size: {
        default: "h-32 gap-6 rounded-lg px-10 text-body",
        small: "h-28 gap-4 rounded-md px-10 text-button-small",
        // The buttons of a page, under its title.
        large: "h-36 gap-6 rounded-lg text-body",
        // The one of the sign-in.
        tall: "h-40 gap-6 rounded-lg px-16 text-body",
        icon: "size-32 rounded-lg",
        "icon-large": "size-36 rounded-lg",
        "icon-small": "size-28 rounded-md"
      },
      tone: {
        // An icon alone: grey, until it is pointed at or its menu is open.
        quiet: "text-muted-foreground hover:text-foreground aria-expanded:text-foreground",
        // An icon that is on.
        on: "text-primary-line"
      }
    },
    compoundVariants: [
      { size: "large", variant: "primary", class: "px-12 narrow:px-16" },
      { size: "large", variant: ["neutral", "ghost", "destructive"], class: "px-12" }
    ],
    defaultVariants: { variant: "neutral", size: "default" }
  }
)

type ButtonProps = Omit<ComponentProps<typeof ButtonPrimitive.Button>, "class"> & VariantProps<typeof buttonVariants> & { class?: string }

/** Solid UI's button. A Promise returned by `onClick` keeps it waiting until it settles: past 400 ms the mark takes the
 *  place of its words, which keep their room. */
const Button = (props: ButtonProps) => {
  const rest = omit(props, "class", "variant", "size", "tone", "render")
  return (
    <ButtonPrimitive.Button
      pendingAnnouncement={w.waiting}
      {...rest}
      class={cn(buttonVariants({ variant: props.variant, size: props.size, tone: props.tone }), props.class)}
      render={(part, state) => {
        // A button that another part renders, like the one that closes a dialog, keeps that part's slot.
        const slotted = merge(part, {
          get "data-slot"() {
            return props["data-slot"] ?? part["data-slot"]
          }
        })
        if (props.render) return props.render(slotted, state)
        return (
          <button {...slotted}>
            <span class="relative inline-flex gap-[inherit]">
              <span class="inline-flex items-center gap-[inherit] transition-opacity duration-answer ease-out in-data-pending:opacity-0 in-data-pending:delay-(--duration-wait)">{part.children}</span>
              <Show when={state.pending}><Mark state="wait" word={w.waiting} oneColour size={24} class="absolute inset-0 m-auto size-24" /></Show>
            </span>
          </button>
        )
      }}
    />
  )
}

export { Button, type ButtonProps }
