import * as ToastPrimitive from "@ui-sdk/solid/toast"
import { CircleCheck, Info, OctagonX, TriangleAlert } from "lucide"
import { Show } from "solid-js"

import { Icon } from "~/components/icon"
import { Mark } from "~/components/mark"
import { Button } from "~/components/ui/button"
import { words } from "~/lib/language"

export { toast } from "@ui-sdk/solid/toast"

const w = words({ fr: { region: "Notifications", waiting: "En cours" }, en: { region: "Notifications", waiting: "In progress" } })

const icons = {
  success: { of: CircleCheck, class: "text-ok" },
  info: { of: Info, class: "text-info" },
  warning: { of: TriangleAlert, class: "text-warn" },
  error: { of: OctagonX, class: "text-bad" },
}

/** Solid UI's toasts, in the corner at the bottom. One region, near the root of the application. */
export const Toaster = () => (
  <ToastPrimitive.ToastRegion
    expanded
    side="bottom"
    align="end"
    aria-label={w.region}
    class="fixed right-0 bottom-0 z-50 m-16 h-[calc(var(--toast-stack-height)+(var(--toast-count)-1)*var(--space-12))] w-toast max-w-[calc(100%-var(--space-32))] outline-none"
  >
    {(item) => (
      <ToastPrimitive.Toast class="toast absolute inset-x-0 bottom-0 flex h-(--toast-height) items-center gap-12 rounded-2xl border bg-popover p-16 text-popover-foreground shadow-toast select-none">
        <Show when={icons[item.type as keyof typeof icons]}>{(icon) => <Icon of={icon().of} class={icon().class} />}</Show>
        <Show when={item.type === "loading"}><Mark state="wait" word={w.waiting} size={16} /></Show>
        <div class="min-w-0 flex-1">
          <ToastPrimitive.ToastTitle class="text-body font-medium"><span innerHTML={String(item.title)} /></ToastPrimitive.ToastTitle>
          <ToastPrimitive.ToastDescription class="text-body text-muted-foreground" />
        </div>
        <ToastPrimitive.ToastAction render={(part) => <Button {...part} size="small" />} />
      </ToastPrimitive.Toast>
    )}
  </ToastPrimitive.ToastRegion>
)
