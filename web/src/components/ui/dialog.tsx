import { type ComponentProps } from "@solidjs/web"
import * as DialogPrimitive from "@ui-sdk/solid/dialog"
import { X } from "lucide"
import { omit } from "solid-js"

import { Icon } from "~/components/icon"
import { Button } from "~/components/ui/button"
import { cn } from "~/lib/cn"
import { words } from "~/lib/language"

const w = words({ fr: { close: "Fermer" }, en: { close: "Close" } })

type Classed<Props> = Omit<Props, "class"> & { class?: string }

/** Solid UI's dialog. */
const Dialog = (props: ComponentProps<typeof DialogPrimitive.Dialog>) => <DialogPrimitive.Dialog {...props} />

const DialogTrigger = (props: Classed<ComponentProps<typeof DialogPrimitive.DialogTrigger>>) => <DialogPrimitive.DialogTrigger {...props} />

const DialogClose = (props: Classed<ComponentProps<typeof DialogPrimitive.DialogClose>>) => <DialogPrimitive.DialogClose {...props} />

/** A dialog stands in the middle of the window, and grows from the button that opened it, which still has the focus
 *  when the dialog is made. */
export const fromOpener = (dialog: HTMLElement) => {
  const opener = document.activeElement?.getBoundingClientRect()
  if (!opener?.width || document.activeElement === document.body) return
  const x = opener.x + opener.width / 2 - innerWidth / 2
  const y = opener.y + opener.height / 2 - innerHeight / 2
  dialog.style.setProperty("--transform-origin", `calc(50% + ${x}px) calc(50% + ${y}px)`)
}

export const dialogLook =
  "pop pop-large fixed inset-0 z-50 m-auto grid h-fit max-h-[calc(100%-var(--space-32))] w-[calc(100%-var(--space-32))] max-w-dialog overflow-y-auto rounded-xl border border-edge bg-popover bg-clip-padding p-16 text-popover-foreground outline-none"

const DialogContent = (props: Classed<ComponentProps<typeof DialogPrimitive.DialogContent>>) => {
  const rest = omit(props, "children", "class")
  return (
    <>
      <DialogPrimitive.DialogBackdrop class="fade fixed inset-0 isolate z-50 bg-scrim" />
      <DialogPrimitive.DialogContent
        ref={fromOpener}
        {...rest}
        class={cn(dialogLook, "gap-16", props.class)}
      >
        {props.children}
        <DialogPrimitive.DialogClose
          class="absolute top-8 right-8"
          aria-label={w.close}
          render={(part) => <Button {...part} variant="ghost" size="icon-small" />}
        >
          <Icon of={X} />
        </DialogPrimitive.DialogClose>
      </DialogPrimitive.DialogContent>
    </>
  )
}

const DialogFooter = (props: Classed<ComponentProps<"div">>) => (
  <div {...props} class={cn("-mx-16 -mb-16 flex flex-wrap justify-end gap-8 rounded-b-xl border-t bg-footer p-16", props.class)} />
)

const DialogTitle = (props: Classed<ComponentProps<typeof DialogPrimitive.DialogTitle>>) => (
  <DialogPrimitive.DialogTitle {...props} class={cn("pr-32 text-section leading-none font-medium", props.class)} />
)

const DialogDescription = (props: Classed<ComponentProps<typeof DialogPrimitive.DialogDescription>>) => (
  <DialogPrimitive.DialogDescription {...props} class={cn("text-body text-pretty text-muted-foreground", props.class)} />
)

export { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogTitle, DialogTrigger }
