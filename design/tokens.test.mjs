// The tests of tokens.mjs, one per scenario.
//
//   node --test design/tokens.test.mjs
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"
import { fileURLToPath } from "node:url"
import { css, problems, theme } from "./tokens.mjs"

const here = fileURLToPath(new URL(".", import.meta.url))
const tokens = JSON.parse(readFileSync(join(here, "tokens.json"), "utf8"))
const look = tokens.color

// The smallest file that is accepted: black on white, white on black.
const small = (color = {}) => ({
  color: {
    page: { light: "#ffffff", dark: "#000000" },
    ink: { light: "#000000", dark: "#ffffff", "text-on": ["page"] },
    ...color,
  },
  text: { body: { size: 13, line: 18, tracking: -0.01 } },
  weight: { medium: 500 },
  space: { 8: 8 },
  size: { menu: 208, narrow: 640 },
  radius: { card: 8 },
  shadow: { popup: [{ y: 4, blur: 6, spread: -1 }, { y: 2, blur: 4, spread: -2 }] },
  duration: { answer: 100 },
  ease: { out: [0.16, 1, 0.3, 1] },
})

// A copy of design/ and web/ in a temporary folder, and the script run there.
function copy(t) {
  const root = mkdtempSync(join(tmpdir(), "tokens-"))
  t.after(() => rmSync(root, { recursive: true }))
  mkdirSync(join(root, "design"))
  mkdirSync(join(root, "web/src"), { recursive: true })
  for (const file of ["tokens.mjs", "tokens.json"]) cpSync(join(here, file), join(root, "design", file))
  const run = (...args) => {
    const { status, stderr } = spawnSync(process.execPath, [join(root, "design/tokens.mjs"), ...args], { encoding: "utf8" })
    return { status, stderr }
  }
  return { root, run }
}

test("a value changed without running the script is refused", (t) => {
  const { root, run } = copy(t)
  assert.equal(run().status, 0)
  assert.equal(run("--check").status, 0)
  const file = join(root, "design/tokens.json")
  const tokens = JSON.parse(readFileSync(file, "utf8"))
  tokens.duration.answer += 1
  writeFileSync(file, JSON.stringify(tokens))
  const { status, stderr } = run("--check")
  assert.equal(status, 1)
  assert.match(stderr, /web\/src\/tokens\.css is out of date/)
})

test("a written file edited by hand is refused", (t) => {
  const { root, run } = copy(t)
  assert.equal(run().status, 0)
  writeFileSync(join(root, "web/src/tokens.css"), "/* by hand */\n", { flag: "a" })
  assert.equal(run("--check").status, 1)
})

test("a file that is refused writes nothing", (t) => {
  const { root, run } = copy(t)
  assert.equal(run().status, 0)
  const before = readFileSync(join(root, "web/src/tokens.css"), "utf8")
  writeFileSync(join(root, "design/tokens.json"), JSON.stringify(small({ line: { light: "#eeeeee" } })))
  const { status, stderr } = run()
  assert.equal(status, 1)
  assert.match(stderr, /color line: no dark value/)
  assert.equal(readFileSync(join(root, "web/src/tokens.css"), "utf8"), before)
})

test("a token present in light and missing in dark is refused, by its name", () => {
  assert.deepEqual(problems(small({ line: { light: "#eeeeee" } })), ["color line: no dark value"])
})

test("a token present in dark and missing in light is refused, by its name", () => {
  assert.deepEqual(problems(small({ line: { dark: "#222222" } })), ["color line: no light value"])
})

test("a pair under the contrast is refused, by its name", () => {
  const quiet = { light: "#777777", dark: "#ffffff", "text-on": ["page"] }
  // 4.478:1, said without rounding it up.
  assert.deepEqual(problems(small({ quiet })), ["contrast quiet on page (light): 4.47, under 4.5"])
})

test("a pair just over the contrast is accepted", () => {
  assert.deepEqual(problems(small({ quiet: { light: "#767676", dark: "#ffffff", "text-on": ["page"] } })), [])
})

test("a line under 3:1 on one of its grounds is refused, by its name", () => {
  const thin = { light: "#959595", dark: "#ffffff", "line-on": ["page"] }
  // 2.996:1, said without rounding it up.
  assert.deepEqual(problems(small({ thin })), ["contrast thin on page (light): 2.99, under 3"])
})

test("a line just over 3:1 is accepted, where a text is not", () => {
  const thin = { light: "#949494", dark: "#ffffff" }
  assert.deepEqual(problems(small({ thin: { ...thin, "line-on": ["page"] } })), [])
  assert.deepEqual(problems(small({ thin: { ...thin, "text-on": ["page"] } })), ["contrast thin on page (light): 3.03, under 4.5"])
})

test("a translucent ground is judged over what is under it", () => {
  const veil = { light: "#00000080", dark: "#00000080" }
  const on = (ground) => small({ veil, note: { light: "#000000", dark: "#ffffff", "text-on": [ground] } })
  // Black at 128/255 over white is #7f7f7f: black on it is 5.24:1, white on it 4.00:1.
  assert.deepEqual(problems(on("veil over page")), [])
  const white = small({ veil, note: { light: "#ffffff", dark: "#ffffff", "text-on": ["veil over page"] } })
  assert.deepEqual(problems(white), ["contrast note on veil over page (light): 4.00, under 4.5"])
  assert.deepEqual(problems(on("veil")), [
    "contrast note on veil (light): veil is translucent, say over what",
    "contrast note on veil (dark): veil is translucent, say over what",
  ])
})

test("a ground that does not exist is refused, by its name", () => {
  const note = { light: "#000000", dark: "#ffffff", "text-on": ["pgae"] }
  assert.deepEqual(problems(small({ note })), ["contrast note on pgae: no color pgae"])
})

test("a misspelt key is refused: it would leave a pair unchecked", () => {
  const note = { light: "#000000", dark: "#ffffff", "text-no": ["page"] }
  assert.deepEqual(problems(small({ note })), ["color note: unknown key text-no"])
})

test("a color that cannot be read is refused, by its name", () => {
  assert.deepEqual(problems(small({ line: { light: "#eee", dark: "{nothing}" } })), [
    "color line: light value #eee cannot be read",
    "color line: dark value {nothing} cannot be read",
  ])
})

test("a color can take the value of another", () => {
  const tokens = small({ card: { light: "{page}", dark: "{page}" }, note: { light: "{ink}", dark: "{page}", "text-on": ["card"] } })
  assert.deepEqual(problems(tokens), ["contrast note on card (dark): 1.00, under 4.5"])
})

test("a color can follow one that follows another", () => {
  const line = { light: "{page}", dark: "{ink}" }
  const tokens = small({ line, ring: { light: "{line}", dark: "{line}", "line-on": ["page"] } })
  assert.deepEqual(problems(tokens), ["contrast ring on page (light): 1.00, under 3"])
})

test("colors that follow each other in a circle are refused, by their names", () => {
  const tokens = small({ one: { light: "{two}", dark: "#ffffff" }, two: { light: "{one}", dark: "#ffffff" } })
  assert.deepEqual(problems(tokens), ["color one: light value {two} cannot be read", "color two: light value {one} cannot be read"])
})

test("oklch is read as a browser reads it", () => {
  // The greens of the prototype: oklch(0.792 0.18 151.711) is #4ade80 at 8 bits, within one step.
  const tokens = small({ go: { light: "#000000", dark: "oklch(0.792 0.18 151.711)", "text-on": ["page"] } })
  assert.deepEqual(problems(tokens), [])
  const white = small({ go: { light: "oklch(1 0 0)", dark: "oklch(1 0 0)", "text-on": ["page"] } })
  assert.deepEqual(problems(white), ["contrast go on page (light): 1.00, under 4.5"])
})

test("light and dark give the same primary and the same primary-foreground", () => {
  for (const name of ["primary", "primary-foreground"]) assert.equal(look[name].light, look[name].dark, name)
})

test("a primary-line under 3:1 on one of its grounds is refused, by its name", () => {
  const pale = { ...look["primary-line"], light: look.primary.light }
  const refused = problems({ ...tokens, color: { ...look, "primary-line": pale } })
  assert.ok(refused.includes("contrast primary-line on background (light): 2.59, under 3"), refused.join("\n"))
})

test("primary and primary-line are on no list of text colours", () => {
  for (const name of ["primary", "primary-line"]) {
    assert.ok(look[name], name)
    assert.equal(look[name]["text-on"], undefined, name)
  }
})

test("the CSS holds every token, light and dark", () => {
  assert.equal(
    css(small({ card: { light: "{page}", dark: "{page}" } })),
    `/* Written by design/tokens.mjs from design/tokens.json. Never edit it by hand. */
:root {
  color-scheme: light;
  --page: #ffffff;
  --ink: #000000;
  --card: var(--page);

  --text-body: 0.8125rem;
  --text-body-line: 1.125rem;
  --text-body-tracking: -0.01em;

  --weight-medium: 500;

  --space-8: 0.5rem;

  --size-menu: 13rem;
  --size-narrow: 40rem;

  --radius-card: 0.5rem;

  --shadow-popup: 0 0.25rem 0.375rem -0.0625rem var(--shadow), 0 0.125rem 0.25rem -0.125rem var(--shadow);

  --duration-answer: 100ms;

  --ease-out: cubic-bezier(0.16, 1, 0.3, 1);
}
.dark {
  color-scheme: dark;
  --page: #000000;
  --ink: #ffffff;
  --card: var(--page);
}
`,
  )
})

test("Tailwind's theme names every token and holds no value but zero and the narrow window", () => {
  assert.equal(
    theme(small()),
    `/* Written by design/tokens.mjs from design/tokens.json. Never edit it by hand. */
@theme inline reference {
  --color-page: var(--page);
  --color-ink: var(--ink);

  --text-body: var(--text-body);
  --text-body--line-height: var(--text-body-line);
  --text-body--letter-spacing: var(--text-body-tracking);

  --font-weight-medium: var(--weight-medium);

  --spacing-0: 0;
  --spacing-8: var(--space-8);

  --container-menu: var(--size-menu);
  --container-narrow: var(--size-narrow);
  --breakpoint-narrow: 40rem;

  --radius-card: var(--radius-card);

  --shadow-popup: var(--shadow-popup);

  --transition-duration-answer: var(--duration-answer);

  --ease-out: var(--ease-out);
}
`,
  )
})
