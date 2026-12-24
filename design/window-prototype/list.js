/* ---------- lists that draw only what is seen ---------- */
const CONF = new Map(), LISTS = new Map()
/* The place of a list in a page; `mount` fills it once the page is there. */
const table = (id, o) => { CONF.set(id, { ...o, id, type: Table }); return `<div class="tb ${o.queue ? "tq" : ""}" data-own="${esc(id)}"></div>` }
const grid = (id, items, o = {}) => { CONF.set(id, { ...o, items, id, type: Grid }); return `<div class="gr" data-own="${esc(id)}"></div>` }
const mount = () => {
  for (const [el, l] of LISTS) if (!el.isConnected) { LISTS.delete(el); l.gone?.() }
  for (const el of $$("[data-own]", win)) { const o = CONF.get(el.dataset.own); if (!o) continue; let l = LISTS.get(el); if (!l) LISTS.set(el, (l = new o.type(el))); l.set(o) }
}
const paintLists = (animate) => { for (const l of LISTS.values()) l.paint(animate) }
const listAt = (el) => LISTS.get(el.closest("[data-own]"))

/* The orders of a table; the ones on words are ranked once for the whole library. */
const words = new Intl.Collator("fr", { numeric: true }), ranks = {}
const rank = (col) => (ranks[col] ??= (() => { const get = { title: (t) => t.title, artist: (t) => t.ar.name, album: (t) => t.al.title }[col], u = [...new Set(tracks.map(get))].sort(words.compare), at = new Map(u.map((x, i) => [x, i])); return Int32Array.from(tracks, (t) => at.get(get(t))) })())
const sorted = (ids, { col, down }) => {
  const by = col === "last" ? (i) => tracks[i].last : col === "plays" ? (i) => -tracks[i].plays : col === "dur" ? (i) => tracks[i].dur : ((r) => (i) => r[i])(rank(col)), sign = down ? -1 : 1
  const v = ids.map((x, i) => [by(x), i, x]); v.sort((a, b) => sign * (a[0] - b[0]) || a[1] - b[1]); return v.map((x) => x[2])
}
const sorts = new Map([["tracks", { col: "title", down: false }]])
const HEADS = { title: "Titre", artist: "Artiste", album: "Album", last: "Dernière écoute", plays: "Écoutes", dur: "Durée" }

class Table {
  constructor(el) {
    this.el = el; this.rows = new Map(); this.sel = new Set(); this.cursor = 0; this.anchor = 0; this.items = []; this.base = null
    el.innerHTML = `<div class="thead" role="presentation"></div><div class="tbody" tabindex="0" role="grid" aria-multiselectable="true"></div>`
    this.head = el.firstChild; this.body = el.lastChild
    el.addEventListener("pointerdown", (e) => this.press(e)); el.addEventListener("dblclick", (e) => { const i = this.rowOf(e); if (i >= 0 && !e.target.closest("button,.lk")) this.play(i) })
    el.addEventListener("contextmenu", (e) => { const i = this.rowOf(e); e.preventDefault(); if (i < 0) return; if (!this.sel.has(i)) this.pick(i); this.menu(e.clientX, e.clientY) })
    this.body.addEventListener("keydown", (e) => this.key(e)); this.body.addEventListener("focus", () => { if (!this.sel.size && this.items.length) this.pick(clip(this.cursor, 0, this.items.length - 1), true) })
  }
  set(o) {
    this.o = o; this.scroller = this.el.closest(".scroll"); this.body.setAttribute("aria-label", o.label ?? nameOf(o.key))
    const s = o.sort !== false && !o.queue ? sorts.get(o.key) : null, base = o.items, stamp = s ? s.col + s.down : ""
    if (this.base === base && this.stamp === stamp && this.length === base.length) return this.paint()
    const old = this.items, first = this.base === null
    this.base = base; this.stamp = stamp; this.length = base.length; this.items = s ? sorted(base, s) : base
    if (!first && this.sel.size) { const has = new Set([...this.sel].map((i) => old[i])), next = new Set(); for (let i = 0; i < this.items.length && next.size < has.size; i++) if (has.has(this.items[i])) next.add(i); const c = this.items.indexOf(old[this.cursor]); this.sel = next; this.cursor = this.anchor = c < 0 ? clip(this.cursor, 0, Math.max(0, this.items.length - 1)) : c; bulk() }
    this.paint(!first, old)
  }
  /* Which columns fit: the narrow table writes the artist under the title. */
  fit() {
    const w = this.el.clientWidth, o = this.o; if (this.w === w && this.was === o.cols) return; this.w = w; this.was = o.cols
    this.stack = !!o.queue || (w < 660 && !o.numbered); this.h = o.queue ? 48 : this.stack ? 48 : 40
    const has = (c) => o.cols?.includes(c)
    this.cols = o.queue ? ["title", "end"] : ["no", "title", !this.stack && has("artist") && "artist", has("album") && w >= 520 && "album", has("last") && w >= (o.numbered ? 560 : 940) && "last", has("plays") && w >= (o.numbered ? 460 : 800) && "plays", "end"].filter(Boolean)
    const wide = { no: "36px", title: "minmax(0,3fr)", artist: "minmax(0,1.6fr)", album: "minmax(0,2fr)", last: "128px", plays: "64px", end: o.queue ? "64px" : "132px" }
    this.el.style.setProperty("--cols", this.cols.map((c) => wide[c]).join(" ")); this.el.style.setProperty("--h", this.h + "px"); this.sigs = null
  }
  heads() {
    if (this.o.queue || this.o.head === false) { this.head.hidden = true; return }
    const s = sorts.get(this.o.key), can = this.o.sort !== false
    const h = (c) => c === "no" ? `<span class="c mid">${this.o.numbered ? "N°" : ""}</span>` : c === "end" ? `<span class="c end">${one("dur")}<span class="gap"></span></span>` : `<span class="c ${c === "plays" ? "right" : ""}">${one(c)}</span>`
    const one = (c) => (can ? `<button class="th ${s?.col === c ? "on" : ""}" data-a="sort:${c}" ${s?.col === c ? `aria-label="${HEADS[c]}, ${s.down ? "décroissant" : "croissant"}"` : ""}>${c === "dur" && this.w < 560 ? I("Clock") : HEADS[c]}${s?.col === c ? I(s.down ? "ArrowDown" : "ArrowUp") : ""}</button>` : `<span>${HEADS[c]}</span>`)
    const html = this.cols.map(h).join(""); if (this.headed !== html) morph(this.head, (this.headed = html))
  }
  sortBy(col) { const s = sorts.get(this.o.key); sorts.set(this.o.key, !s || s.col !== col ? { col, down: false } : { col, down: !s.down }); if (s?.col === col && s.down && this.o.key !== "tracks") sorts.delete(this.o.key); update() }
  id(i) { const x = this.items[i]; return this.o.queue ? x.id : x }
  ids(list = this.picked()) { return list.map((i) => this.id(i)) }
  picked() { return [...this.sel].filter((i) => i < this.items.length).sort((a, b) => a - b) }

  html(i) {
    const o = this.o, id = this.id(i), t = track(id), c = cur(), on = o.queue ? this.items[i] === S.queue[S.index] : c?.id === id, ok = can(id), liked = S.liked.has(id), name = ttl(t)
    const m = on ? mark(S.playing && !S.buffering ? "play" : S.buffering ? "wait" : "rest", 18) : ""
    const cell = {
      no: () => `<span class="c mid no"><span class="n">${on ? m : o.numbered ? t.n : num(i + 1)}</span><button class="go" tabindex="-1" data-a="row-play" aria-label="${on && S.playing ? "Mettre en pause" : "Lire"} ${esc(name)}">${I(on && S.playing ? "Pause" : "Play", "fill")}</button></span>`,
      title: () => `<span class="c ti">${o.queue ? `<span class="grip">${I("GripVertical")}</span>` : ""}${o.numbered ? "" : this.fast ? `<img class="cv ${o.queue ? "s32" : "s28"}" alt="">` : pic(t.al, o.queue ? "s32" : "s28")}<span class="tx"><b class="el ${on ? "now" : ""}" title="${esc(name)}">${esc(name)}</b>${this.stack ? `<span class="el mu sm">${o.queue ? esc(arName(t.ar)) : `<span class="lk" data-a="go:artist/${t.ar.id}">${esc(arName(t.ar))}</span>`}</span>` : ""}</span>${o.queue && on ? m : ""}</span>`,
      artist: () => `<span class="c el mu"><span class="lk" data-a="go:artist/${t.ar.id}">${esc(arName(t.ar))}</span></span>`,
      album: () => `<span class="c el mu"><span class="lk" data-a="go:album/${t.al.id}">${esc(alName(t.al))}</span></span>`,
      last: () => `<span class="c el mu">${LASTS[t.last]}</span>`, plays: () => `<span class="c right mu tn">${t.plays}</span>`,
      end: () => o.queue ? `<span class="c end"><span class="mu tn du sm">${mmss(t.dur)}</span>${ib("X", "row-drop", "Retirer de la file", { cls: "sm only", key: "Suppr", x: 'tabindex="-1"' })}</span>`
        : `<span class="c end"><span class="dl">${isDown(id) && !this.whole() ? `<span ${tip("Sur cet ordinateur")}>${I("CircleCheck", "xs")}</span>` : ""}</span>${ib("Heart", "row-like", liked ? "Retirer des favoris" : "Ajouter aux favoris", { cls: `sm ${liked ? "on" : "only"}`, fill: liked, key: "L", x: 'tabindex="-1"' })}<span class="mu tn du">${mmss(t.dur)}</span>${ib("Ellipsis", "row-more", "Autres actions", { cls: "sm only", key: "Maj F10", x: 'tabindex="-1"' })}</span>`,
    }
    return { cls: `row${this.sel.has(i) ? " sel" : ""}${this.sel.has(i) && !this.sel.has(i - 1) ? " a" : ""}${this.sel.has(i) && !this.sel.has(i + 1) ? " z" : ""}${i === this.cursor ? " cursor" : ""}${on ? " on" : ""}${ok ? "" : " off"}${i === this.items.length - 1 ? " last" : ""}`, in: this.cols.map((x) => cell[x]()).join("") }
  }
  put(el, i) { const r = this.html(i); if (el._c !== r.cls) el.className = el._c = r.cls; if (el._h !== r.in) { el._h ? morph(el, r.in) : (el.innerHTML = r.in); el._h = r.in } if (el._i !== i) { el._i = i; el.style.top = i * this.h + "px"; el.dataset.i = i; el.setAttribute("aria-rowindex", i + 1) } const s = this.sel.has(i) ? "true" : "false"; if (el.getAttribute("aria-selected") !== s) el.setAttribute("aria-selected", s) }
  paint(animate, old) {
    if (!this.o || !this.el.isConnected) return
    this.fit(); this.heads()
    const n = this.items.length, tall = n * this.h + "px"; if (this.body.style.height !== tall) this.body.style.height = tall; this.body.setAttribute("aria-rowcount", n)
    const view = this.scroller.getBoundingClientRect(), top = view.top - this.body.getBoundingClientRect().top, a = Math.max(0, Math.floor(top / this.h) - 6), b = Math.min(n, Math.ceil((top + view.height) / this.h) + 6)
    if (animate && old && !calm()) return this.flip(old, a, b)
    // thrown across thousands of rows: the covers wait until it slows down, as they do when they are fetched
    this.head.toggleAttribute("data-on", top > -86)
    this.fast = this.top !== undefined && Math.abs(top - this.top) > view.height; this.top = top; clearTimeout(this.rest); if (this.fast) this.rest = setTimeout(() => this.paint(), 70)
    for (const [i, el] of this.rows) if (i < a || i >= b) { el.remove(); this.rows.delete(i) }
    let add = null
    for (let i = a; i < b; i++) { let el = this.rows.get(i); if (!el) { el = this.fresh(); this.rows.set(i, el); (add ??= document.createDocumentFragment()).append(el) } this.put(el, i) }
    if (add) this.body.append(add)
  }
  fresh() { const el = document.createElement("div"); el.setAttribute("role", "row"); return el }
  /* The rows move to their new place; one that is gone leaves. */
  flip(old, a, b) {
    const was = new Map(); for (const [i, el] of this.rows) was.has(old[i]) ? el.remove() : was.set(old[i], { el, i })
    const next = new Map(), h = this.h
    for (let i = a; i < b; i++) {
      const w = was.get(this.items[i]); let el = w?.el
      if (w) { was.delete(this.items[i]); if (w.i !== i) move(el, [{ transform: `translateY(${(w.i - i) * h}px)` }, { transform: "none" }], DUR.fold) } else { el = this.fresh(); this.body.append(el); move(el, [{ opacity: 0 }, { opacity: 1 }], DUR.panel) }
      next.set(i, el); this.put(el, i)
    }
    for (const { el } of was.values()) { el.style.pointerEvents = "none"; move(el, [{ opacity: 1 }, { opacity: 0 }], DUR.answer).onfinish = () => el.remove() }
    this.rows = next
  }

  rowOf(e) { const r = e.target.closest?.(".row"); return r && this.rows.get(+r.dataset.i) === r ? +r.dataset.i : -1 }
  pick(i, quiet) { this.sel = new Set([i]); this.cursor = this.anchor = i; this.paint(); if (!quiet) bulk() }
  range(i) { this.sel = new Set(); for (let x = Math.min(this.anchor, i); x <= Math.max(this.anchor, i); x++) this.sel.add(x); this.cursor = i; this.paint(); bulk() }
  all() { this.sel = new Set(this.items.keys()); this.paint(); bulk() }
  none() { this.sel = new Set(); this.paint(); bulk() }
  press(e) {
    const i = this.rowOf(e); if (i < 0 || e.button !== 0 || e.target.closest("button,.lk")) return
    e.preventDefault(); this.body.focus({ preventScroll: true })
    if (e.shiftKey) return this.range(i)
    if (e.ctrlKey || e.metaKey) { this.sel.has(i) ? this.sel.delete(i) : this.sel.add(i); this.cursor = this.anchor = i; this.paint(); return bulk() }
    const inside = this.sel.has(i) && this.sel.size > 1
    if (!inside) this.pick(i)
    carry(this, e, () => inside && this.pick(i))
  }
  show(i) {
    const s = this.scroller, v = s.getBoundingClientRect(), y = this.body.getBoundingClientRect().top - v.top + i * this.h, head = this.o.queue ? 0 : 52 + (this.head.hidden ? 0 : 34)
    if (y < head) s.scrollTop += y - head; else if (y + this.h > s.clientHeight) s.scrollTop += y + this.h - s.clientHeight; this.paint()
  }
  key(e) {
    const n = this.items.length, page = Math.max(1, Math.floor(this.scroller.clientHeight / this.h) - 3); if (!n || e.target !== this.body) return
    const to = { ArrowDown: this.cursor + 1, ArrowUp: this.cursor - 1, PageDown: this.cursor + page, PageUp: this.cursor - page, Home: 0, End: n - 1 }[e.key]
    const done = () => { e.preventDefault(); e.stopPropagation() }
    if (e.altKey && (e.key === "ArrowUp" || e.key === "ArrowDown")) { if (!this.movable()) return; done(); const p = this.picked(), at = e.key === "ArrowUp" ? p[0] - 1 : p.at(-1) + 2; if (at >= 0 && at <= n) this.drop(p, at) }
    else if (e.ctrlKey && (e.key === "ArrowLeft" || e.key === "ArrowRight" || e.key === "ArrowUp" || e.key === "ArrowDown")) return
    else if (to !== undefined && !e.altKey) { done(); const i = clip(to, 0, n - 1); e.shiftKey ? this.range(i) : this.pick(i); this.show(i) }
    else if (e.key === "Enter" && !e.repeat) { done(); this.play(this.sel.size ? this.picked()[0] : this.cursor) }
    else if (e.key === " " && e.ctrlKey) { done(); this.sel.has(this.cursor) ? this.sel.delete(this.cursor) : this.sel.add(this.cursor); this.paint(); bulk() }
    else if (e.key.toLowerCase() === "a" && e.ctrlKey) { done(); this.all() }
    else if (e.key === "ContextMenu" || (e.key === "F10" && e.shiftKey)) { done(); this.show(this.cursor); const r = this.rows.get(this.cursor)?.getBoundingClientRect(); if (r) this.menu(r.left + 56, r.bottom - 4, true) }
    else if (e.key === "Delete" && this.sel.size) { if (this.o.queue) { done(); this.remove() } else if (this.own()) { done(); this.remove() } }
    else if (e.key.toLowerCase() === "l" && !e.ctrlKey && this.sel.size) { done(); likeTracks(this.ids()) }
    else if (e.key === "Escape" && this.sel.size > 1) { done(); this.pick(this.cursor) }
  }
  /* A list that is kept here whole does not say it on each row. */
  whole() { if (this.wk !== keptNow() || this.wb !== this.base) { this.wk = keptNow(); this.wb = this.base; this.wh = this.base.length < 3000 && this.base.every(isDown) } return this.wh }
  own() { const [a, b] = split(this.o.key ?? ""); return a === "playlist" ? b : null }
  movable() { return this.o.queue || (this.own() && !sorts.get(this.o.key)) }
  play(i) { if (this.items[i] === undefined) return; if (this.o.queue) return toEntry(S.queue.indexOf(this.items[i])); if (cur()?.id === this.id(i) && S.from.key === this.key1()) return S.playing || toggle(); play(this.items, i, this.key1()) }
  key1() { return this.o.from ?? this.o.key }
  remove() { const p = this.picked(); if (this.o.queue) return queueRemove(p.map((i) => this.items[i])); const id = this.own(), rows = sorts.get(this.o.key) ? p.map((i) => this.base.indexOf(this.items[i])) : p; if (rows.length > 1) confirm1(`Retirer ${songs(rows.length)} de « ${esc(playlist(id).name)} » ?`, "Les morceaux restent dans ta bibliothèque.", "Retirer", () => { this.sel = new Set(); removeRows(id, rows); bulk() }); else removeRows(id, rows) }
  drop(p, at) { if (this.o.queue) { const off = S.queue.length - this.items.length; queueMove(p.map((i) => this.items[i]), at + off) } else { const a = moveRows(this.own(), p, at); this.sel = new Set(p.map((_, i) => a + i)); this.cursor = this.anchor = a; this.paint() } }
  menu(x, y, keys) { this.sel.size && openMenu(trackMenu(this.ids(), { table: this, key: this.key1() }), { x, y, keys, back: this.body }) }
  act(a, e) {
    const i = this.rowOf(e)
    if (a.startsWith("sort:")) return this.sortBy(a.slice(5))
    if (this.items[i] === undefined) return
    if (a === "row-play") return cur()?.id === this.id(i) && S.from.key === this.key1() ? toggle() : this.play(i)
    if (a === "row-like") return likeTracks([this.id(i)])
    if (a === "row-drop") return queueRemove([this.items[i]])
    if (a === "row-more") { if (!this.sel.has(i)) this.pick(i); const r = e.target.closest("button").getBoundingClientRect(); return this.menu(r.right, r.bottom + 4) }
  }
}

/* ---------- covers in a grid; with `rows: 1`, a shelf that shows what fits ---------- */
class Grid {
  constructor(el) {
    this.el = el; this.tiles = new Map(); this.cursor = 0
    el.addEventListener("keydown", (e) => { const by = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: this.n, ArrowUp: -this.n }[e.key]; if (!by || e.altKey || e.ctrlKey || !e.target.matches(".tile")) return; const i = +e.target.dataset.i + by; if (i < 0 || i >= this.count) return; e.preventDefault(); this.focus(i) })
    el.addEventListener("focusin", (e) => { const t = e.target.closest(".tile"); if (t) this.cursor = +t.dataset.i })
  }
  set(o) { const old = this.o?.items; this.o = o; this.scroller = this.el.closest(".scroll"); this.paint(old && old !== o.items && (old.length !== o.items.length || old.some((x, i) => x !== o.items[i])) ? old : null) }
  paint(old) {
    if (!this.o || !this.el.isConnected) return
    const W = this.el.clientWidth, gap = 20, n = (this.n = Math.max(2, Math.floor((W + gap) / (152 + gap)))), w = (W - gap * (n - 1)) / n, h = w + 46, step = h + (this.o.rows ? 0 : 24)
    const count = (this.count = this.o.rows ? Math.min(this.o.items.length, n * this.o.rows) : this.o.items.length); this.el.style.height = Math.max(0, Math.ceil(count / n) * step - (this.o.rows ? 0 : 24)) + "px"
    const v = this.scroller.getBoundingClientRect(), top = v.top - this.el.getBoundingClientRect().top, a = Math.max(0, Math.floor(top / step) - 1) * n, b = Math.min(count, (Math.ceil((top + v.height) / step) + 1) * n)
    const at = (i) => [(i % n) * (w + gap), Math.floor(i / n) * step], was = new Map(); if (Array.isArray(old) && !calm()) for (const t of this.tiles.values()) was.set(t._k, [t.offsetLeft, t.offsetTop])
    const by = new Map([...this.tiles.values()].map((t) => [t._k, t])), next = new Map(); let add = null
    this.cursor = clip(this.cursor, 0, Math.max(0, count - 1)); const stop = this.cursor >= a && this.cursor < b ? this.cursor : a
    for (let i = a; i < b; i++) {
      const k = this.o.items[i], [x, y] = at(i); let t = by.get(k)
      if (t) by.delete(k); else { t = document.createElement("div"); t._k = k; t.className = "tile"; t.setAttribute("role", "link"); (add ??= document.createDocumentFragment()).append(t) }
      const html = tile(k, this.o.sub?.(k)); if (t._h !== html) { t._h ? morph(t, html) : (t.innerHTML = html); t._h = html }
      t.dataset.i = i; t.dataset.a = "go:" + k; t.dataset.menu = k; t.tabIndex = i === stop ? 0 : -1; t.setAttribute("aria-label", nameOf(k)); t.classList.toggle("off", !available(k))
      t.style.cssText = `left:${x}px;top:${y}px;width:${w}px`; next.set(i, t)
      const o = was.get(k); if (was.size) o ? (o[0] !== x || o[1] !== y) && move(t, [{ transform: `translate(${o[0] - x}px,${o[1] - y}px)` }, { transform: "none" }], DUR.fold) : move(t, [{ opacity: 0 }, { opacity: 1 }], DUR.panel)
    }
    for (const t of by.values()) t.remove(); if (add) this.el.append(add); this.tiles = next
  }
  focus(i) { const s = this.scroller, h = this.tiles.values().next().value?.offsetHeight ?? 200, y = this.el.getBoundingClientRect().top - s.getBoundingClientRect().top + Math.floor(i / this.n) * (h + 24); if (y < 60) s.scrollTop += y - 60; else if (y + h > s.clientHeight - 12) s.scrollTop += y + h - s.clientHeight + 12; this.cursor = i; this.paint(); this.tiles.get(i)?.focus({ preventScroll: true }) }
}

/* ---------- rows carried by the pointer: onto a playlist, into the queue, or to another place ---------- */
let carried = null
const carry = (t, down, click) => {
  const x0 = down.clientX, y0 = down.clientY; let ghost = null, line = null, target = null, timer = 0, last = down
  const find1 = () => {
    const el = document.elementFromPoint(last.clientX, last.clientY); target?.el?.classList.remove("drop"); target = null; line.hidden = true
    const p = el?.closest?.("[data-drop]"); if (p) { target = { el: p, to: p.dataset.drop }; p.classList.add("drop"); return }
    const own = el?.closest?.("[data-own]"), l = (own && LISTS.get(own)) ?? (el?.closest?.(".qpanel") && [...LISTS.values()].find((z) => z.o.queue && z.el.closest(".qpanel")))
    if (!(l instanceof Table) || !(l.o.queue || (l === t && t.movable()))) return
    const r = l.body.getBoundingClientRect(), at = clip(Math.round((last.clientY - r.top) / l.h), 0, l.items.length), w = win.getBoundingClientRect(); target = { list: l, at }
    line.hidden = false; line.style.left = r.left - w.left + "px"; line.style.width = r.width + "px"; line.style.top = r.top - w.top + at * l.h - 1 + "px"
  }
  const scroll = () => { const l = target?.list ?? t, v = l.scroller.getBoundingClientRect(), y = last.clientY, by = y < v.top + 64 ? y - v.top - 64 : y > v.bottom - 48 ? y - v.bottom + 48 : 0; if (by && last.clientX > v.left && last.clientX < v.right) { l.scroller.scrollTop += clip(by / 3, -24, 24); find1() } timer = requestAnimationFrame(scroll) }
  const go1 = (e) => {
    last = e
    if (!ghost) {
      if (Math.hypot(e.clientX - x0, e.clientY - y0) < 5) return
      const ids = t.ids(); ghost = document.createElement("div"); ghost.className = "ghost"; ghost.innerHTML = `${pic(track(ids[0]).al, "s28")}<span class="el">${ids.length > 1 ? songs(ids.length) : esc(ttl(track(ids[0])))}</span>`
      line = document.createElement("div"); line.className = "place"; line.hidden = true; win.append(line, ghost); win.classList.add("carrying"); hideTip(); for (const i of t.sel) t.rows.get(i)?.classList.add("taken"); carried = { end }; scroll()
    }
    const w = win.getBoundingClientRect(); ghost.style.left = e.clientX - w.left + 12 + "px"; ghost.style.top = e.clientY - w.top + 10 + "px"; find1()
  }
  const end = (e) => {
    removeEventListener("pointermove", go1); removeEventListener("pointerup", end); removeEventListener("pointercancel", end); carried = null
    if (!ghost) return e?.type === "pointerup" && click()
    cancelAnimationFrame(timer); ghost.remove(); line.remove(); win.classList.remove("carrying"); target?.el?.classList.remove("drop"); for (const el of $$(".taken", win)) el.classList.remove("taken")
    if (e?.type !== "pointerup" || !target) return
    if (target.to) return addTo(target.to, t.ids())
    if (target.list === t) return t.drop(t.picked(), target.at)
    const ids = t.ids(), l = target.list, at = S.queue.length - l.items.length + target.at; keep(); S.queue.splice(at, 0, ...ids.map(entry)); if (at <= S.index) S.index += ids.length; S.order = null; S.shuffle = false; update(); toast(`${songs(ids.length)} dans la file`, back1)
  }
  addEventListener("pointermove", go1); addEventListener("pointerup", end); addEventListener("pointercancel", end)
}
