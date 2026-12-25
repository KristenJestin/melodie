import { Moon, Sun, SunMoon } from "lucide"
import { For } from "solid-js"

import { Icon } from "~/components/icon"
import { Tooltip } from "~/components/ui/tooltip"
import { cn } from "~/lib/cn"
import { words } from "~/lib/language"
import { chooseTheme, theme, themes } from "~/lib/theme"

/** The words and the icon of each theme, for the switch and for the account menu. */
export const themeWords = words({
  fr: { theme: "Thème", light: "Clair", dark: "Sombre", system: "Comme l’appareil" },
  en: { theme: "Theme", light: "Light", dark: "Dark", system: "Like the device" },
})
export const themeIcons = { light: Sun, dark: Moon, system: SunMoon }

/** The three themes side by side, for a page that has no account menu. */
export const ThemeSwitch = () => (
  <div role="group" aria-label={themeWords.theme} class="flex rounded-lg border bg-raised p-2">
    <For each={themes}>
      {(one) => (
        <Tooltip
          text={themeWords[one]}
          side="bottom"
          trigger={(part) => (
            <button
              {...part}
              type="button"
              aria-label={themeWords[one]}
              aria-pressed={theme() === one ? "true" : "false"}
              onClick={() => chooseTheme(one)}
              class={cn("relative grid h-24 w-28 place-items-center focus-visible:z-10 rounded-md transition-[color,background-color] duration-answer ease-out hover:text-foreground", theme() === one ? "bg-selected text-foreground" : "text-muted-foreground")}
            >
              <Icon of={themeIcons[one]} class="size-14" />
            </button>
          )}
        />
      )}
    </For>
  </div>
)
