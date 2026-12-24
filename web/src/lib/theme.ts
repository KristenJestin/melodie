const system = matchMedia("(prefers-color-scheme: dark)")

/** Light or dark as the system says, now and when it changes. */
export function followTheme() {
  const apply = () => document.documentElement.classList.toggle("dark", system.matches)
  apply()
  system.addEventListener("change", apply)
}
