/** What this browser keeps from one visit to the next. One that keeps nothing (a private window) is no error: the
 *  choice then lasts as long as the page. */
export function kept<Value extends string>(name: string, known: readonly Value[]): Value | undefined {
  try {
    const value = localStorage.getItem(name)
    return known.find((one) => one === value)
  } catch {
    return undefined
  }
}

export function keep(name: string, value: string) {
  try {
    localStorage.setItem(name, value)
  } catch {
    // Said above.
  }
}
