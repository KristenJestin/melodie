import { curve, duration, still } from "~/lib/motion"

const shift = (row: HTMLElement) => parseFloat(getComputedStyle(row).translate.split(" ")[1] ?? "0") || 0

/** Moves the rows of a table to their new place after each change: sorted, filtered, added, removed. A row on its way
 *  leaves again from where it is. The frame around the table closes with them: it cuts what is under its edge. Gives
 *  what stops it. */
export function moveRows(body: HTMLTableSectionElement) {
  const table = body.closest("table")!
  const frame = table.parentElement!
  // Where each row was laid out, without its motion.
  let places = new Map<HTMLElement, number>()
  const rows = () => [...body.rows]
  const read = () => new Map(rows().map((row) => [row, row.offsetTop]))
  // The height of the frame without its motion: the table, the two lines and the bar that scrolls.
  const rest = () => table.offsetHeight + frame.offsetHeight - frame.clientHeight
  let height = 0
  let closing: Animation | undefined

  const changed = (changes: MutationRecord[]) => {
    const before = places
    places = read()
    const tall = closing?.playState === "running" ? frame.getBoundingClientRect().height : height
    height = rest()
    const removed = new Set(changes.flatMap((change) => [...change.removedNodes]))
    const timing = { duration: duration("settle"), easing: curve() }
    // The same time and the same curve as the rows, from where it is: none of them is ever under the edge.
    closing?.cancel()
    if (!still() && tall > height) closing = frame.animate({ height: [`${tall}px`, `${height}px`] }, timing)
    for (const row of rows()) {
      const was = before.get(row)
      if (was === undefined) {
        row.animate({ opacity: [0, 1] }, timing)
        continue
      }
      if (still()) continue
      const from = was + shift(row) - places.get(row)!
      if (!from) continue
      for (const motion of row.getAnimations()) if (motion.id === "move") motion.cancel()
      row.animate({ translate: [`0 ${from}px`, "0 0"] }, { ...timing, id: "move" })
    }
    for (const row of removed) if (row instanceof HTMLTableRowElement && !row.isConnected && before.has(row)) leave(row, before.get(row)!)
  }

  // A removed row is no longer in the table: a copy of it, out of the reach of the keyboard, fades at its place.
  const leave = (row: HTMLTableRowElement, top: number) => {
    const ghost = table.cloneNode() as HTMLTableElement
    const copy = row.cloneNode(true) as HTMLTableRowElement
    const widths = [...(table.tHead?.rows[0] ?? body.rows[0])?.cells ?? []].map((cell) => cell.offsetWidth)
    ;[...copy.cells].forEach((cell, i) => Object.assign(cell.style, { width: `${widths[i]}px`, maxWidth: "none" }))
    ghost.append(copy)
    ghost.inert = true
    ghost.ariaHidden = "true"
    Object.assign(ghost.style, { position: "absolute", tableLayout: "fixed", top: `${top}px`, left: "0", pointerEvents: "none" })
    frame.append(ghost)
    ghost.animate({ opacity: [1, 0] }, { duration: duration("fade"), easing: curve() }).finished.finally(() => ghost.remove())
  }

  const watch = new MutationObserver(changed)
  watch.observe(body, { childList: true })
  const resized = new ResizeObserver(() => {
    places = read()
    height = rest()
  })
  resized.observe(body)
  places = read()
  height = rest()
  return () => {
    watch.disconnect()
    resized.disconnect()
  }
}
