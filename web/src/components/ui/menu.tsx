import { type ComponentProps } from "@solidjs/web"
import * as MenuPrimitive from "@ui-sdk/solid/menu"
import { omit } from "solid-js"

import { cn } from "~/lib/cn"

type Classed<Props> = Omit<Props, "class"> & { class?: string }

/** Solid UI's dropdown menu. */
const Menu = (props: ComponentProps<typeof MenuPrimitive.Menu>) => <MenuPrimitive.Menu {...props} />

const MenuTrigger = (props: Classed<ComponentProps<typeof MenuPrimitive.MenuTrigger>>) => <MenuPrimitive.MenuTrigger {...props} />

const MenuContent = (props: Classed<ComponentProps<typeof MenuPrimitive.MenuContent>>) => (
  <MenuPrimitive.MenuContent
    align="start"
    finalFocus="none"
    {...props}
    class={cn(
      "pop z-50 max-h-(--available-height) min-w-menu overflow-x-hidden overflow-y-auto rounded-lg border border-edge bg-popover bg-clip-padding p-4 text-popover-foreground shadow-popup outline-none",
      props.class
    )}
  />
)

const MenuItem = (props: Classed<ComponentProps<typeof MenuPrimitive.MenuItem>> & { variant?: "destructive" }) => {
  const rest = omit(props, "class", "variant")
  return (
    <MenuPrimitive.MenuItem
      {...rest}
      class={cn(
        "relative flex cursor-default items-center gap-6 rounded-md px-6 py-4 text-body outline-none select-none data-disabled:pointer-events-none data-disabled:opacity-50",
        props.variant === "destructive" ? "text-destructive data-highlighted:bg-destructive-fill" : "data-highlighted:bg-accent data-highlighted:text-accent-foreground",
        props.class
      )}
    />
  )
}

const MenuSeparator = () => <MenuPrimitive.MenuSeparator class="-mx-4 my-4 h-px bg-border" />

export { Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger }
