import { type ComponentProps } from "@solidjs/web"
import * as MenuPrimitive from "@ui-sdk/solid/menu"
import { Check, ChevronRight } from "lucide"
import { omit } from "solid-js"

import { Icon } from "~/components/icon"
import { cn } from "~/lib/cn"

type Classed<Props> = Omit<Props, "class"> & { class?: string }

/** Solid UI's dropdown menu. */
const Menu = (props: ComponentProps<typeof MenuPrimitive.Menu>) => <MenuPrimitive.Menu {...props} />

const MenuTrigger = (props: Classed<ComponentProps<typeof MenuPrimitive.MenuTrigger>>) => <MenuPrimitive.MenuTrigger {...props} />

const popup =
  "pop z-50 max-h-(--available-height) overflow-x-hidden overflow-y-auto rounded-lg border border-edge bg-popover bg-clip-padding p-4 text-popover-foreground shadow-popup outline-none"
const item =
  "relative flex cursor-default items-center gap-6 rounded-md px-6 py-4 text-body outline-none select-none data-disabled:pointer-events-none data-disabled:opacity-50"
const highlighted = "data-highlighted:bg-accent data-highlighted:text-accent-foreground"

const MenuContent = (props: Classed<ComponentProps<typeof MenuPrimitive.MenuContent>>) => (
  <MenuPrimitive.MenuContent align="start" {...props} class={cn(popup, "min-w-menu", props.class)} />
)

const MenuItem = (props: Classed<ComponentProps<typeof MenuPrimitive.MenuItem>> & { variant?: "destructive" }) => {
  const rest = omit(props, "class", "variant")
  return (
    <MenuPrimitive.MenuItem
      {...rest}
      class={cn(
        item,
        props.variant === "destructive" ? "text-destructive data-highlighted:bg-destructive-fill" : highlighted,
        props.class
      )}
    />
  )
}

const MenuSeparator = () => <MenuPrimitive.MenuSeparator class="-mx-4 my-4 h-px bg-border" />

/** A menu inside the menu, beside the item that opens it. */
const MenuSub = (props: ComponentProps<typeof MenuPrimitive.MenuSub>) => <MenuPrimitive.MenuSub {...props} />

const MenuSubTrigger = (props: Classed<ComponentProps<typeof MenuPrimitive.MenuSubTrigger>>) => (
  <MenuPrimitive.MenuSubTrigger {...props} class={cn(item, highlighted, "aria-expanded:bg-accent", props.class)}>
    {props.children}
    <Icon of={ChevronRight} class="ml-auto text-muted-foreground" />
  </MenuPrimitive.MenuSubTrigger>
)

const MenuSubContent = (props: Classed<ComponentProps<typeof MenuPrimitive.MenuSubContent>>) => (
  <MenuPrimitive.MenuSubContent {...props} class={cn(popup, props.class)} />
)

const MenuRadioGroup = MenuPrimitive.MenuRadioGroup

/** One choice of several, with a check on the one that holds. */
const MenuRadioItem = (props: Classed<ComponentProps<typeof MenuPrimitive.MenuRadioItem>>) => (
  <MenuPrimitive.MenuRadioItem {...props} class={cn(item, highlighted, "pr-32", props.class)}>
    {props.children}
    <span class="absolute right-8 grid"><MenuPrimitive.MenuItemIndicator class="grid"><Icon of={Check} /></MenuPrimitive.MenuItemIndicator></span>
  </MenuPrimitive.MenuRadioItem>
)

export { Menu, MenuContent, MenuItem, MenuRadioGroup, MenuRadioItem, MenuSeparator, MenuSub, MenuSubContent, MenuSubTrigger, MenuTrigger }
