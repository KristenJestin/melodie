import { rnd } from "~/lib/data"

/** As the server gives it: 400 levels from 0 to 255 for a whole track, the loudest at 255. */
export const LEVELS = 400
const kept = new Map<string, Uint8Array>()
/** Invented levels, always the same for a track: sections of different loudness, a beat, a fade at both ends. */
export const levels = (id: string) => {
  let l = kept.get(id)
  if (l) return l
  const parts = 5 + rnd(id + "parts", 4)
  const loud = Array.from({ length: parts }, (_, i) => 0.3 + rnd(`${id}s${i}`, 70) / 100)
  const beat = 5 + rnd(id + "beat", 6)
  l = Uint8Array.from({ length: LEVELS }, (_, i) => {
    const at = (i / LEVELS) * parts
    const k = Math.floor(at)
    const into = Math.min(1, (at - k) * 7)
    const base = k ? loud[k - 1] + (loud[k] - loud[k - 1]) * into : loud[0]
    const grain = 0.6 + rnd(`${id}g${i}`, 100) / 170
    const pulse = i % beat === 0 ? 1.25 : 0.9
    const ends = Math.min(1, 0.12 + i / 14, 0.06 + (LEVELS - i) / 26)
    return Math.round(255 * Math.min(1, base * grain * pulse * ends * 1.2))
  })
  kept.set(id, l)
  return l
}

const STEP = 3.5
/** The bars of a waveform `w` wide and `h` high, as one path of vertical strokes. */
export const bars = (l: Uint8Array | null, w: number, h: number) => {
  const n = Math.max(1, Math.floor((w + 1.5) / STEP))
  const step = w / n
  let d = ""
  for (let i = 0; i < n; i++) {
    const from = Math.floor((i * LEVELS) / n)
    const to = Math.max(from + 1, Math.floor(((i + 1) * LEVELS) / n))
    let sum = 0
    if (l) for (let j = from; j < to; j++) sum += l[j]
    const tall = Math.max(0.5, ((sum / (to - from) / 255) * (h - 2)) / 2)
    const x = (i * step + step / 2).toFixed(1)
    d += `M${x} ${(h / 2 - tall).toFixed(1)}V${(h / 2 + tall).toFixed(1)}`
  }
  return d
}
