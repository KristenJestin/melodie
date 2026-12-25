// Before the first paint, which would be white in the dark: src/lib/theme.ts comes too late for it.
try {
  const chosen = localStorage.getItem("theme")
  const dark = chosen === "dark" || (chosen !== "light" && matchMedia("(prefers-color-scheme: dark)").matches)
  document.documentElement.classList.toggle("dark", dark)
} catch {
  // A browser that keeps nothing: src/lib/theme.ts follows the system.
}
