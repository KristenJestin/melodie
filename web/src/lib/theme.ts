import { createSignal } from "solid-js"

import { keep, kept } from "~/lib/kept"

export const themes = ["light", "dark", "system"] as const
export type Theme = (typeof themes)[number]

const system = matchMedia("(prefers-color-scheme: dark)")
let chosen: Theme = kept("theme", themes) ?? "system"
const [theme, setTheme] = createSignal<Theme>(chosen)
export { theme }

const apply = () => document.documentElement.classList.toggle("dark", chosen === "dark" || (chosen === "system" && system.matches))

export function chooseTheme(next: Theme) {
  chosen = next
  setTheme(next)
  keep("theme", next)
  apply()
}

/** The theme chosen in this browser, or the one of the system, now and when it changes. */
export function followTheme() {
  apply()
  system.addEventListener("change", apply)
}
