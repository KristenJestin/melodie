import { createSignal } from "solid-js"

import { keep, kept } from "~/lib/kept"

export const languages = ["fr", "en"] as const
export type Language = (typeof languages)[number]

/** The first language of the browser that Mélodie speaks, English when it speaks none. */
export function pickLanguage(asked: readonly string[]): Language {
  for (const tag of asked) {
    const spoken = tag.toLowerCase().split("-")[0]
    if (spoken === "fr" || spoken === "en") return spoken
  }
  return "en"
}

let chosen: Language = kept("language", languages) ?? pickLanguage(navigator.languages)
const [language, setLanguage] = createSignal<Language>(chosen)
export { language }

export function chooseLanguage(next: Language) {
  chosen = next
  setLanguage(next)
  keep("language", next)
  followLanguage()
}

/** The words of a screen: the same keys in both languages, or it does not compile. Read where they are shown
 *  (`w.title`), they follow the language. */
export function words<Key extends string>(both: Record<Language, Record<Key, string>>): Readonly<Record<Key, string>> {
  const read = {} as Record<Key, string>
  for (const key of Object.keys(both.en) as Key[]) Object.defineProperty(read, key, { enumerable: true, get: () => both[language()][key] })
  return read
}

export function followLanguage() {
  document.documentElement.lang = chosen
}
