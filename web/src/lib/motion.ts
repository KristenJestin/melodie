const token = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim()

/** A duration of the tokens, in milliseconds. The build may write 400ms as .4s. */
export function duration(name: "answer" | "fade" | "settle" | "fold" | "wait") {
  const value = token(`--duration-${name}`)
  return parseFloat(value) * (value.endsWith("ms") ? 1 : 1000)
}

/** The one curve of every motion. */
export const curve = () => token("--ease-out")

const reduced = matchMedia("(prefers-reduced-motion: reduce)")
export const still = () => reduced.matches
export const onStill = (run: () => void) => {
  reduced.addEventListener("change", run)
  return () => reduced.removeEventListener("change", run)
}
