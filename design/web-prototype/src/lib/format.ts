export const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`
export const long = (s: number) => { const h = Math.floor(s / 3600), m = Math.round((s % 3600) / 60); return h ? `${h} h ${String(m).padStart(2, "0")}` : `${m} min` }
export const num = (n: number) => n.toLocaleString("fr-FR")
export const plural = (n: number, one: string, many = one + "s") => `${num(n)} ${n < 2 ? one : many}`
