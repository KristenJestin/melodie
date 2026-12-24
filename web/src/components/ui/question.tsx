import type { JSX } from "@solidjs/web"
import * as AlertDialogPrimitive from "@ui-sdk/solid/alert-dialog"

import { Button } from "~/components/ui/button"
import { dialogLook, DialogFooter, fromOpener } from "~/components/ui/dialog"
import { cn } from "~/lib/cn"
import { words } from "~/lib/language"

const w = words({ fr: { cancel: "Annuler" }, en: { cancel: "Cancel" } })

/** Solid UI's alert dialog: asks before what cannot be undone. A click beside it does not close it, and the focus starts
 *  on "Cancel". `trigger` gets the props of the part and must spread them. */
export const Question = (props: { title: string; text: string; yes: string; onYes: () => void; trigger: (part: object) => JSX.Element }) => (
  <AlertDialogPrimitive.AlertDialog>
    <AlertDialogPrimitive.AlertDialogTrigger render={(part) => props.trigger(part)} />
    <AlertDialogPrimitive.AlertDialogBackdrop class="fade fixed inset-0 isolate z-50 bg-scrim" />
    <AlertDialogPrimitive.AlertDialogContent ref={fromOpener} class={cn(dialogLook, "gap-16")}>
      <div class="grid gap-6">
        <AlertDialogPrimitive.AlertDialogTitle class="text-section font-medium">{props.title}</AlertDialogPrimitive.AlertDialogTitle>
        <AlertDialogPrimitive.AlertDialogDescription class="text-body text-pretty text-muted-foreground">{props.text}</AlertDialogPrimitive.AlertDialogDescription>
      </div>
      <DialogFooter>
        <AlertDialogPrimitive.AlertDialogClose value="cancel" render={(part) => <Button {...part} />}>{w.cancel}</AlertDialogPrimitive.AlertDialogClose>
        <AlertDialogPrimitive.AlertDialogClose value="confirm" onClick={() => props.onYes()} render={(part) => <Button {...part} variant="destructive" />}>{props.yes}</AlertDialogPrimitive.AlertDialogClose>
      </DialogFooter>
    </AlertDialogPrimitive.AlertDialogContent>
  </AlertDialogPrimitive.AlertDialog>
)
