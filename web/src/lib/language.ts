export type Language = "fr" | "en"

/** The first language of the browser that Mélodie speaks, English when it speaks none. */
export function pickLanguage(asked: readonly string[]): Language {
  for (const tag of asked) {
    const spoken = tag.toLowerCase().split("-")[0]
    if (spoken === "fr" || spoken === "en") return spoken
  }
  return "en"
}

export const language = pickLanguage(navigator.languages)

/** The words of a screen: the same keys in both languages, or it does not compile. */
export function words<Key extends string>(both: Record<Language, Record<Key, string>>): Record<Key, string> {
  return both[language]
}

export function followLanguage() {
  document.documentElement.lang = language
}
