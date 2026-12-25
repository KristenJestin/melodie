#!/usr/bin/env node
// Refuses a colour, a size or a duration written in the code of the web: they come from design/tokens.json.
//
//   node tools/written-values.mjs     red with one line per value written, file:line
//
// Two sorts of names carry a number and are not a value: `p-8`, `size={24}`, where the number is the name of a
// token of `space`, and what has no unit (an opacity, a scale, a rank).
import { globSync, readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

const web = join(dirname(fileURLToPath(import.meta.url)), "..")
const { space } = JSON.parse(readFileSync(join(web, "../design/tokens.json"), "utf8"))

const colours =
  "black|white|red|green|blue|yellow|orange|purple|pink|brown|gray|grey|silver|gold|maroon|navy|teal|olive|lime|aqua|cyan|fuchsia|magenta|crimson|coral|salmon|tomato|orchid|plum|violet|indigo|turquoise|khaki|beige|ivory|snow|tan|slate|zinc|neutral|stone|amber|emerald|sky|rose"
const painted = "bg|text|border(?:-[xytrblse])?|outline|ring|fill|stroke|shadow|decoration|divide|from|via|to|caret|accent|placeholder"
const spaced =
  "p[xytrblse]?|-?m[xytrblse]?|gap(?:-[xy])?|w|h|size|(?:min|max)-[wh]|basis|-?inset(?:-[xy])?|-?(?:top|right|bottom|left|start|end)|-?translate(?:-[xy])?|-?space-[xy]|scroll-[mp][xytrbl]?|indent"
const measured = "text|leading|tracking|font|rounded(?:-[a-z]+)?|border(?:-[xytrblse])?|outline(?:-offset)?|ring(?:-offset)?|stroke|underline-offset|decoration|divide-[xy]|blur|backdrop-blur|duration|delay"
const start = "(?<![\\w.#&/$-])"

const rules = [
  ["a colour", /#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})(?![\w-])/gi],
  ["a colour", /(?<![\w-])(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color|light-dark)\(/gi],
  ["a colour", new RegExp(`${start}(?:${painted})-(?:${colours})(?:-\\d+)?(?![\\w-])`, "g")],
  ["a colour", new RegExp(`(?:color|background|fill|stroke|border|outline)["']?\\s*[:=]\\s*[{"'\`]*(?:${colours})(?![\\w-])`, "gi")],
  ["a colour", new RegExp(`${start}(?:${painted})-[a-z][a-z-]*/\\d+`, "g")],
  // The whole window is not a value of the look.
  ["a size", /(?<![\w#.])(?!100v[wh])\d*\.?\d+(?:px|rem|em|ch|ex|lh|rlh|cap|ic|pt|pc|cm|mm|in|vw|vh|vmin|vmax|cqw|cqh|cqi|cqb)(?![\w-])/gi],
  ["a size", new RegExp(`${start}(?:${measured})-(?!0(?![\\d.]))\\d+(?:\\.\\d+)?(?![\\w%-])`, "g")],
  ["a size", new RegExp(`${start}(?:${spaced})-(\\d+(?:\\.\\d+)?)(?![\\w%/-])`, "g"), "a token"],
  ["a size", /(?<![\w-])(?:width|height|size|gap|top|left|right|bottom|padding|margin|fontSize|font-size)["']?\s*[:=]\s*[{"']*(\d+(?:\.\d+)?)(?![\w%.])/g, "a token"],
  ["a duration", /(?<![\w#.])\d*\.?\d+m?s(?![\w-])/g],
  ["a duration", /(?<![\w-])(?:duration|delay)["']?\s*[:=]\s*[{"']*\d/g],
  ["a duration", /set(?:Timeout|Interval)\([^\n]*,\s*[1-9]\d*\s*\)/g],
]

// Comments say why, with their own numbers: they are blanked, the lines keep their place.
const blank = (comment) => comment.replace(/[^\n]/g, " ")

/** The values written in this text, `line: what`. */
export function written(text) {
  const code = text.replace(/\/\*[\s\S]*?\*\//g, blank).replace(/(?<!:)\/\/.*/g, blank)
  return rules.flatMap(([what, rule, number]) =>
    [...code.matchAll(rule)]
      .filter((match) => !number || !(match[1] === "0" || match[1] in space))
      .map((match) => ({ line: code.slice(0, match.index).split("\n").length, what, value: match[0].trim() })),
  )
}

// What is generated (the tokens, the client of the server), and the drawing of the mark, whose numbers are the
// drawing itself.
const exempt = /^src\/(?:tokens\.css|theme\.css|client\/.*|components\/mark-line\.ts)$/

function main() {
  const files = globSync("{src,components-page}/**/*.{ts,tsx,css}", { cwd: web }).filter((file) => !exempt.test(file))
  const found = files.sort().flatMap((file) => written(readFileSync(join(web, file), "utf8")).map(({ line, what, value }) => `web/${file}:${line}: ${what} is written, ${value}`))
  for (const line of found) console.error(line)
  console.log(`${files.length} files read, ${found.length} values written`)
  if (found.length) {
    console.error("Take the token, or add it to design/tokens.json and run `node design/tokens.mjs`.")
    process.exitCode = 1
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main()
