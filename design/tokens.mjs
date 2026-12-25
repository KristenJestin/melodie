#!/usr/bin/env node
// Writes the values of the look, design/tokens.json, for each surface. Refuses a file that is not sound:
// a color without its light or its dark value, a text under 4.5:1 or a line under 3:1 on a ground it is used on.
//
//   node design/tokens.mjs           writes the files
//   node design/tokens.mjs --check   red when a written file is out of date
//
// In tokens.json, a color is `#rrggbb`, `#rrggbbaa`, `oklch(l c h)`, `oklch(l c h / a)` or `{name}`, the
// value of another color. Its `text-on` names the grounds it is written on, its `line-on` those it draws thin
// things on (an icon, a progress, a focus ring); a translucent ground says what is under it: "ok-bg over
// raised". Sizes are in pixels at 100 % text, durations in milliseconds, tracking in parts of the text size.
// A shadow is a list of layers in the color `shadow`: how far down, how blurred, how spread.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

const modes = ["light", "dark"]
const groups = ["color", "text", "weight", "space", "size", "radius", "shadow", "duration", "ease"]
// https://www.w3.org/TR/WCAG22/#contrast-minimum and #non-text-contrast
const least = { "text-on": 4.5, "line-on": 3 }

const header = "Written by design/tokens.mjs from design/tokens.json. Never edit it by hand."
const rem = (px) => `${px / 16}rem`

export function css({ color, text, weight, space, size, radius, shadow, duration, ease }) {
  const lines = (group, name, value) => Object.entries(group).map(([key, v]) => `  --${name(key)}: ${value(v)};`)
  const colors = (mode) => lines(color, (key) => key, (v) => v[mode].replace(/^\{(.+)\}$/, "var(--$1)"))
  const shared = [
    Object.entries(text).flatMap(([key, v]) => [
      `  --text-${key}: ${rem(v.size)};`,
      `  --text-${key}-line: ${rem(v.line)};`,
      `  --text-${key}-tracking: ${v.tracking}em;`,
    ]),
    lines(weight, (key) => `weight-${key}`, String),
    lines(space, (key) => `space-${key}`, rem),
    lines(size, (key) => `size-${key}`, rem),
    lines(radius, (key) => `radius-${key}`, rem),
    lines(shadow, (key) => `shadow-${key}`, (layers) => layers.map(({ y, blur, spread }) => `0 ${rem(y)} ${rem(blur)} ${rem(spread)} var(--shadow)`).join(", ")),
    lines(duration, (key) => `duration-${key}`, (ms) => `${ms}ms`),
    lines(ease, (key) => `ease-${key}`, (points) => `cubic-bezier(${points.join(", ")})`),
  ]
  return `/* ${header} */
:root {
  color-scheme: light;
${[colors("light"), ...shared].map((block) => block.join("\n")).join("\n\n")}
}
.dark {
  color-scheme: dark;
${colors("dark").join("\n")}
}
`
}

/** The names of the tokens as Tailwind's theme, the only one the web has: a utility without a token does not exist. */
export function theme({ color, text, weight, space, size, radius, shadow, duration, ease }) {
  const lines = (group, name, token = name) => Object.keys(group).map((key) => `  --${name(key)}: var(--${token(key)});`)
  const blocks = [
    lines(color, (key) => `color-${key}`, (key) => key),
    Object.keys(text).flatMap((key) => [
      `  --text-${key}: var(--text-${key});`,
      `  --text-${key}--line-height: var(--text-${key}-line);`,
      `  --text-${key}--letter-spacing: var(--text-${key}-tracking);`,
    ]),
    lines(weight, (key) => `font-weight-${key}`, (key) => `weight-${key}`),
    ["  --spacing-0: 0;", ...lines(space, (key) => `spacing-${key}`, (key) => `space-${key}`)],
    // A media query cannot read a variable: these two hold the value.
    [
      ...lines(size, (key) => `container-${key}`, (key) => `size-${key}`),
      ...["narrow", "wide"].filter((key) => size[key]).map((key) => `  --breakpoint-${key}: ${rem(size[key])};`),
    ],
    lines(radius, (key) => `radius-${key}`),
    lines(shadow, (key) => `shadow-${key}`),
    lines(duration, (key) => `transition-duration-${key}`, (key) => `duration-${key}`),
    lines(ease, (key) => `ease-${key}`),
  ]
  return `/* ${header} */
@theme inline reference {
${blocks.map((block) => block.join("\n")).join("\n\n")}
}
`
}

// One line per file: Rust and Kotlin are a function here, and their file.
const outputs = { "web/src/tokens.css": css, "web/src/theme.css": theme }

/** What is wrong with these tokens, one line each, by the name of the token. */
export function problems(tokens) {
  const found = groups.filter((group) => !tokens[group]).map((group) => `${group}: missing`)
  for (const group of Object.keys(tokens)) if (!groups.includes(group)) found.push(`${group}: unknown group`)
  const colors = tokens.color ?? {}
  for (const [name, color] of Object.entries(colors)) {
    for (const key of Object.keys(color)) if (![...modes, ...Object.keys(least)].includes(key)) found.push(`color ${name}: unknown key ${key}`)
    for (const mode of modes) {
      if (!color[mode]) found.push(`color ${name}: no ${mode} value`)
      else if (!rgba(colors, name, mode)) found.push(`color ${name}: ${mode} value ${color[mode]} cannot be read`)
    }
  }
  if (found.length) return found

  for (const [name, color] of Object.entries(colors)) {
    const pairs = Object.keys(least).flatMap((list) => (color[list] ?? []).map((ground) => [ground, least[list]]))
    for (const [ground, floor] of pairs) {
      const layers = ground.split(" over ")
      const unknown = layers.find((layer) => !colors[layer])
      if (unknown) {
        found.push(`contrast ${name} on ${ground}: no color ${unknown}`)
        continue
      }
      for (const mode of modes) {
        const pair = `contrast ${name} on ${ground} (${mode})`
        const under = layers.map((layer) => rgba(colors, layer, mode)).reduceRight((below, above) => over(above, below))
        if (under[3] < 1) {
          found.push(`${pair}: ${layers.at(-1)} is translucent, say over what`)
          continue
        }
        const ratio = contrast(over(rgba(colors, name, mode), under), under)
        // Cut, not rounded: 4.499 must not be said to be 4.50.
        if (ratio < floor) found.push(`${pair}: ${(Math.floor(ratio * 100) / 100).toFixed(2)}, under ${floor}`)
      }
    }
  }
  return found
}

/** A color as red, green, blue and alpha from 0 to 1, or nothing when it cannot be read. */
export function rgba(colors, name, mode) {
  let written = colors[name][mode]
  // The value of another color, which may follow a third one. A circle ends nowhere: it cannot be read.
  const seen = new Set()
  for (let other; (other = /^\{(.+)\}$/.exec(written)); written = colors[other[1]]?.[mode]) {
    if (seen.has(written)) return
    seen.add(written)
  }
  if (/^#([0-9a-f]{2}){3,4}$/.test(written)) {
    const [r, g, b, a = 255] = written.match(/[0-9a-f]{2}/g).map((byte) => parseInt(byte, 16))
    return [r / 255, g / 255, b / 255, a / 255]
  }
  const oklch = /^oklch\(([\d.]+) ([\d.]+) ([\d.]+)(?: \/ ([\d.]+))?\)$/.exec(written)
  if (oklch) {
    const [l, c, h, a] = oklch.slice(1).map((n) => (n === undefined ? 1 : Number(n)))
    return [...fromOklch(l, c, (h * Math.PI) / 180), a]
  }
}

// https://www.w3.org/TR/css-color-4/#color-conversion-code. What sRGB cannot show is clipped, as browsers do.
function fromOklch(l, c, h) {
  const [a, b] = [c * Math.cos(h), c * Math.sin(h)]
  const x = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3
  const y = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3
  const z = (l - 0.0894841775 * a - 1.291485548 * b) ** 3
  return [
    4.0767416621 * x - 3.3077115913 * y + 0.2309699292 * z,
    -1.2684380046 * x + 2.6097574011 * y - 0.3413193965 * z,
    -0.0041960863 * x - 0.7034186147 * y + 1.707614701 * z,
  ].map((n) => Math.min(1, Math.max(0, n <= 0.0031308 ? 12.92 * n : 1.055 * n ** (1 / 2.4) - 0.055)))
}

function over(above, below) {
  const alpha = above[3] + below[3] * (1 - above[3])
  return [...[0, 1, 2].map((i) => (above[i] * above[3] + below[i] * below[3] * (1 - above[3])) / alpha), alpha]
}

// https://www.w3.org/TR/WCAG22/#dfn-contrast-ratio
function contrast(one, two) {
  const [bright, dim] = [one, two].map(luminance).sort((a, b) => b - a)
  return (bright + 0.05) / (dim + 0.05)
}

function luminance([r, g, b]) {
  const [lr, lg, lb] = [r, g, b].map((n) => (n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4))
  return 0.2126 * lr + 0.7152 * lg + 0.0722 * lb
}

function main(check) {
  const root = join(dirname(fileURLToPath(import.meta.url)), "..")
  const tokens = JSON.parse(readFileSync(join(root, "design/tokens.json"), "utf8"))
  const refused = problems(tokens)
  if (!refused.length) {
    for (const [file, write] of Object.entries(outputs)) {
      const path = join(root, file)
      const text = write(tokens)
      if (!check) {
        mkdirSync(dirname(path), { recursive: true })
        writeFileSync(path, text)
      } else if (read(path) !== text) {
        refused.push(`${file} is out of date: run \`node design/tokens.mjs\` and commit what it writes`)
      }
    }
  }
  for (const line of refused) console.error(line)
  process.exitCode = refused.length ? 1 : 0
}

function read(path) {
  try {
    return readFileSync(path, "utf8")
  } catch (error) {
    if (error.code === "ENOENT") return null
    throw error
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main(process.argv.includes("--check"))
