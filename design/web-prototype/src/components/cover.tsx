import { rnd, type Style } from "~/lib/data"
import { cn } from "~/lib/utils"

/* Covers drawn from an id: same id, same picture. Geometry only, no pictures imitated. */
const draw: Record<Style, (c: string[], r: (k: string, n: number) => number, letter: string) => string> = {
  arcs: ([, b, d, e], r) => {
    const f = r("f", 2)
    return [46, 34, 22, 10].map((q, i) => `<circle cx="${f ? 0 : 100}" cy="100" r="${q * 2}" fill="${[b, d, e, b][i]}"/>`).join("")
  },
  soleil: ([, b, c, d], r) => {
    const y = 40 + r("y", 14)
    return `<circle cx="50" cy="${y}" r="26" fill="${d}"/><rect y="${y + 12}" width="100" height="${88 - y}" fill="${c}"/>${[0, 1, 2].map((i) => `<rect x="${24 + i * 5}" y="${y + 19 + i * 11}" width="${52 - i * 10}" height="3" fill="${b}"/>`).join("")}`
  },
  blocs: ([, b, c, d]) => `<rect width="38" height="62" fill="${b}"/><rect x="38" y="62" width="62" height="38" fill="${c}"/><circle cx="69" cy="31" r="19" fill="${d}"/><rect y="81" width="38" height="19" fill="${d}"/>`,
  vagues: ([, b, c, d], r) => [0, 1, 2, 3].map((i) => { const y = 34 + i * 17, a = 7 + r("a" + i, 6); return `<path d="M0 ${y} Q 12.5 ${y - a} 25 ${y} T 50 ${y} T 75 ${y} T 100 ${y} V100 H0Z" fill="${[d, c, b, d][i]}"/>` }).join(""),
  cercles: ([a, b, c, d], r) => { const x = 38 + r("x", 26), y = 40 + r("y", 22); return [44, 35, 26, 17, 8].map((q, i) => `<circle cx="${x}" cy="${y}" r="${q}" fill="${[d, c, a, b, c][i]}"/>`).join("") },
  points: ([, b, c, d]) => Array.from({ length: 36 }, (_, i) => { const x = i % 6, y = Math.floor(i / 6); return `<circle cx="${8.5 + x * 16.6}" cy="${8.5 + y * 16.6}" r="${2 + ((x + y) * 5.4) / 10}" fill="${[b, c, d][(x + 2 * y) % 3]}"/>` }).join(""),
  triangles: ([, b, c, d], r) => { const p = 30 + r("p", 20); return `<path d="M0 100 L${p} 34 L${p * 2} 100Z" fill="${c}"/><path d="M${p - 6} 100 L74 22 L118 100Z" fill="${b}"/><path d="M74 22 L118 100 H74Z" fill="${c}" opacity=".45"/><circle cx="22" cy="22" r="9" fill="${d}"/>` },
  bandes: ([, b, c, d]) => [0, 1, 2, 3, 4].map((i) => `<path d="M${-20 + i * 26} 100 L${14 + i * 26} 0 H${27 + i * 26} L${-7 + i * 26} 100Z" fill="${[b, c, d, b, c][i]}"/>`).join(""),
  lettre: ([, b, c], _r, l) => `<rect x="8" y="8" width="84" height="84" fill="none" stroke="${b}" stroke-width="3"/><text x="50" y="74" text-anchor="middle" font-family="Inter Variable,sans-serif" font-weight="800" font-size="68" letter-spacing="-4" fill="${b}">${l}</text><rect x="8" y="84" width="84" height="8" fill="${c}"/>`,
  orbites: ([, b, c, d], r) => { const a = r("a", 360); return `<g transform="rotate(${a} 50 50)">${[40, 29, 18].map((q, i) => `<circle cx="50" cy="50" r="${q}" fill="none" stroke="${[d, b, c][i]}" stroke-width="${3 + i}"/>`).join("")}<circle cx="90" cy="50" r="6" fill="${c}"/><circle cx="50" cy="21" r="5" fill="${b}"/></g><circle cx="50" cy="50" r="8" fill="${b}"/>` },
  marches: ([, b, c, d]) => `<path d="M0 100V28H25V46H50V64H75V82H100V100Z" fill="${b}"/><path d="M0 100V50H25V68H50V84H75V100Z" fill="${c}"/><circle cx="78" cy="24" r="11" fill="${d}"/>`,
  grille: ([, b, c, d], r) => Array.from({ length: 16 }, (_, i) => `<rect x="${8 + (i % 4) * 22}" y="${8 + Math.floor(i / 4) * 22}" width="18" height="18" fill="${[b, b, c, d, b][r("g" + i, 5)]}"/>`).join(""),
}

export function Cover(props: { id: string; of: Style; colors: string[]; label?: string; round?: boolean; class?: string }) {
  const art = () => {
    const c = props.colors
    return `<rect width="100" height="100" fill="${c[0]}"/>${draw[props.of](c, (k, n) => rnd(props.id + k, n), (props.label ?? "M")[0])}`
  }
  return (
    <svg
      viewBox="0 0 100 100"
      preserveAspectRatio="xMidYMid slice"
      aria-hidden="true"
      class={cn("block shrink-0 overflow-hidden", props.round ? "rounded-full" : "rounded-md", props.class)}
      innerHTML={art()}
    />
  )
}

/** Mélodie's mark, from the brand files. */
export function Mark(props: { class?: string }) {
  return (
    <svg viewBox="20 20 160 160" class={cn("size-5 shrink-0", props.class)} aria-hidden="true">
      <g transform="translate(21.9 21.7) scale(0.8678)">
        <path d="M44 150 V 94 C 44 60, 100 60, 100 94 V 150 M100 94 C 100 60, 156 60, 156 94 V 150" stroke-width="20" stroke-linecap="round" stroke-linejoin="round" fill="none" stroke="var(--brand)" />
        <ellipse cx="34" cy="154" rx="18" ry="13" transform="rotate(-20 34 154)" fill="var(--mark-note)" />
        <ellipse cx="146" cy="154" rx="18" ry="13" transform="rotate(-20 146 154)" fill="var(--mark-note)" />
        <path d="M98 38 L 130 8" stroke-width="16" stroke-linecap="round" fill="none" stroke="var(--mark-note)" />
      </g>
    </svg>
  )
}
