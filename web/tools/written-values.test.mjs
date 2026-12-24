// The tests of written-values.mjs, one per scenario.
import assert from "node:assert/strict"
import { test } from "node:test"
import { written } from "./written-values.mjs"

const refused = (what, ...lines) => {
  for (const line of lines) assert.deepEqual([...new Set(written(line).map((found) => found.what))], [what], line)
}
const accepted = (...lines) => {
  for (const line of lines) assert.deepEqual(written(line), [], line)
}

test("a colour written in a component is refused", () => {
  refused("a colour", 'class="bg-[#fb749f]"', "color: #FFF;", "fill: oklch(0.7 0.1 20);", "background: rgb(0 0 0 / 50%);")
  refused("a colour", 'class="hover:bg-black"', 'class="text-red-500"', "color: white;", 'stroke="black"')
})

test("a colour made lighter in a component is refused", () => {
  refused("a colour", 'class="bg-muted/50"', 'class="dark:hover:bg-input/30"')
})

test("a size written in a component is refused", () => {
  refused("a size", 'class="text-[13px]"', "width: 1.5rem;", 'class="max-w-[68ch]"', 'class="ring-3"', 'class="rounded-2"')
})

test("a size that is not a token is refused", () => {
  refused("a size", 'class="p-9"', 'class="sm:h-13 flex"', 'class="-mt-5"', "<Mark size={23} />", "{ width: 150 }")
  accepted('class="p-8 sm:h-32 -mt-4 gap-0"', "<Mark size={24} />")
})

test("a duration written in a component is refused", () => {
  refused("a duration", "transition: opacity 150ms;", "animation: spin 2s;", "{ duration: 320 }", "setTimeout(show, 400)", "setTimeout(() => show(), 400)")
  refused("a size", 'class="duration-200"')
})

test("what has no unit, a keyword or a token is accepted", () => {
  accepted(
    'class="opacity-50 z-20 scale-95 border translate-y-px flex-1 w-full bg-primary/none"',
    "outline: var(--space-2) solid var(--ring);",
    "transition: opacity var(--duration-hover) var(--ease-out);",
    'class="bg-muted text-body text-foreground max-w-dialog duration-answer"',
    'class="grid-cols-[auto_1fr] w-[calc(100%-var(--space-32))]"',
    'class="last:border-b-0"',
    "width: calc(100vw - var(--space-32));",
    "setTimeout(show, 0)",
  )
})

test("a comment may give its reason with numbers", () => {
  accepted("// under 400 ms, 13px and #fff", "/* 150ms\n and 3px */")
})

test("a value written is named with its line", () => {
  assert.deepEqual(written("a\nb\nwidth: 3px"), [{ line: 3, what: "a size", value: "3px" }])
})
