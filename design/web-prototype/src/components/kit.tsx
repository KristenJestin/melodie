import type { JSX } from "@solidjs/web"
import { Link } from "@tanstack/solid-router"
import type { IconNode } from "lucide"
import { ChevronDown } from "lucide"
import { For, omit, onSettled, Show } from "solid-js"
import { Button, buttonVariants } from "~/components/ui/button"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "~/components/ui/select"
import { Switch } from "~/components/ui/switch"
import { Tooltip, TooltipContent, TooltipTrigger } from "~/components/ui/tooltip"
import { Icon } from "~/lib/icon"
import { cn } from "~/lib/utils"

type Kids = { children?: JSX.Element; class?: string }

/** A router link to a path built at run time. */
export const L = (props: { to: string; class?: string; children?: JSX.Element; title?: string; "aria-label"?: string; "aria-current"?: "page" | undefined; onClick?: (e: MouseEvent) => void }) => {
  const rest = omit(props, "to")
  return <Link {...(rest as object)} to={props.to as never} />
}
/** Text link inside rows and paragraphs. */
export const T = (props: { to: string } & Kids) => (
  <L to={props.to} class={cn("rounded-sm hover:text-foreground hover:underline underline-offset-3 decoration-tertiary", props.class)}>{props.children}</L>
)
export const LinkButton = (props: { to: string; variant?: "default" | "outline" | "ghost"; size?: "default" | "sm" } & Kids) => (
  <L to={props.to} class={cn(buttonVariants({ variant: props.variant ?? "outline", size: props.size }), "inline-flex items-center justify-center whitespace-nowrap", props.class)}>{props.children}</L>
)

/** `narrow` keeps the same left edge and shortens the measure, for forms and settings. */
export const Page = (props: Kids & { narrow?: boolean }) => (
  <div class={cn("page mx-auto w-full max-w-[1160px] px-4 pt-6 pb-16 sm:px-8 sm:pt-9", props.class)}>
    <div class={props.narrow ? "max-w-[780px]" : undefined}>{props.children}</div>
  </div>
)
const BAR = 52
/** Follows the scroll of the page and calls `on` at once, on every scroll and on every change of size. */
const follow = (el: HTMLElement, on: (main: HTMLElement) => void) => {
  const main = el.closest<HTMLElement>("main")
  if (!main) return
  const run = () => on(main)
  const ro = new ResizeObserver(run)
  ro.observe(el.parentElement!)
  for (const c of el.children) ro.observe(c)
  main.addEventListener("scroll", run, { passive: true })
  run()
  return () => { ro.disconnect(); main.removeEventListener("scroll", run) }
}
/** The page title. It stays at the top while the page scrolls, reduced to one line with its actions. */
export const Head = (props: { title: string; text?: JSX.Element; children?: JSX.Element }) => {
  let el!: HTMLElement
  let words!: HTMLDivElement
  onSettled(() => follow(el, (main) => {
    el.toggleAttribute("data-tight", !!el.querySelector(".head-actions") && el.parentElement!.clientWidth < 600)
    const box = el.hasAttribute("data-tight") ? words : el
    const h1 = el.querySelector("h1")!
    const slack = Math.max(0, box.offsetHeight - BAR)
    el.style.setProperty("--slack", `${slack}px`)
    el.style.setProperty("--drop", `${box.offsetHeight - BAR / 2 - (h1.offsetTop + h1.offsetHeight / 2)}px`)
    el.style.setProperty("--k", String(slack ? Math.min(1, main.scrollTop / slack) : 1))
  }))
  return (
    <header ref={el} class="head">
      <div ref={words} class="head-text">
        <h1 class="truncate text-2xl/8 font-semibold tracking-[-0.015em]">{props.title}</h1>
        <Show when={props.text}><p class="head-more mt-1 max-w-[68ch] text-sm/5 text-pretty text-muted-foreground">{props.text}</p></Show>
      </div>
      <Show when={props.children}><div class="head-actions flex flex-wrap items-center gap-2">{props.children}</div></Show>
    </header>
  )
}
/** For a page that opens on a large picture: once it has gone, its name and its actions stay in a bar at the top.
 *  Goes just before that picture. */
export const Stuck = (props: { title: string; lead?: JSX.Element; children?: JSX.Element }) => {
  let el!: HTMLDivElement
  onSettled(() => follow(el, (main) => {
    const hero = el.nextElementSibling
    const on = !!hero && hero.getBoundingClientRect().bottom < main.getBoundingClientRect().top + BAR + 8
    el.toggleAttribute("data-on", on)
    el.toggleAttribute("inert", !on)
  }))
  return (
    <div ref={el} class="stuck">
      <div class="-mx-4 flex h-13 items-center gap-3 border-b bg-background px-4 sm:-mx-8 sm:px-8">
        {props.lead}<p aria-hidden="true" class="min-w-0 flex-1 truncate text-base/6 font-semibold tracking-[-0.01em]">{props.title}</p>{props.children}
      </div>
    </div>
  )
}
export const Section = (props: { title: string; text?: string; to?: string; more?: string; action?: JSX.Element } & Kids) => (
  <section class={cn("mt-10 first:mt-0 [header+&]:mt-0", props.class)}>
    <div class="mb-3 flex items-end justify-between gap-4">
      <div>
        <h2 class="text-base/6 font-semibold tracking-[-0.01em]">{props.title}</h2>
        <Show when={props.text}><p class="text-muted-foreground">{props.text}</p></Show>
      </div>
      <Show when={props.to}>{(to) => <T to={to()} class="shrink-0 text-muted-foreground">{props.more ?? "Tout voir"}</T>}</Show>
      {props.action}
    </div>
    {props.children}
  </section>
)

/** Bordered box of rows, hairlines between them. */
export const Box = (props: Kids) => <div class={cn("overflow-hidden rounded-xl border", props.class)}>{props.children}</div>
export const Row = (props: Kids & { icon?: IconNode; lead?: JSX.Element; title: JSX.Element; text?: JSX.Element; stack?: boolean }) => (
  <div class={cn(props.stack && "max-sm:flex-wrap", "flex min-h-14 items-center gap-3 border-b border-line px-4 py-2.5 last:border-b-0", props.class)}>
    <Show when={props.icon} fallback={props.lead}>{(i) => <Icon of={i()} class="text-muted-foreground" />}</Show>
    <div class="min-w-0 flex-1">
      <div class={cn("font-medium", typeof props.title === "string" && "truncate")}>{props.title}</div>
      <Show when={props.text}><div class="text-xs/4 text-muted-foreground">{props.text}</div></Show>
    </div>
    <div class={cn("flex shrink-0 items-center gap-2", props.stack && "max-sm:basis-full max-sm:flex-wrap max-sm:pl-7")}>{props.children}</div>
  </div>
)

/** The framed band: hairlines that meet on small square markers. */
const corner = "absolute size-[7px] border border-tertiary/70 bg-background"
export const Frame = (props: Kids & { mid?: boolean }) => (
  <div class={cn("relative border border-border bg-frame", props.class)}>
    {props.children}
    <i class={cn(corner, "-top-1 -left-1")} /><i class={cn(corner, "-top-1 -right-1")} />
    <i class={cn(corner, "-bottom-1 -left-1")} /><i class={cn(corner, "-right-1 -bottom-1")} />
  </div>
)

const tones = { ok: "bg-ok-bg text-ok", warn: "bg-warn-bg text-warn", bad: "bg-bad-bg text-bad", info: "bg-info-bg text-info", none: "bg-muted text-foreground" }
export type Tone = keyof typeof tones
export const Tag = (props: Kids & { tone?: Tone }) => (
  <span class={cn("inline-flex h-5 items-center gap-1 rounded-full px-2 text-xs font-medium whitespace-nowrap", tones[props.tone ?? "none"], props.class)}>{props.children}</span>
)

export const Stats = (props: { items: { label: string; value: string; note?: string }[]; class?: string }) => (
  <dl class={cn("grid grid-cols-2 gap-y-6 sm:grid-cols-4", props.class)}>
    <For each={props.items}>
      {(s) => (
        <div class="pr-4">
          <dt class="text-muted-foreground">{s.label}</dt>
          <dd class="tnum mt-0.5 text-xl/7 font-semibold tracking-[-0.015em]">{s.value}</dd>
          <Show when={s.note}><dd class="text-xs/4 text-tertiary">{s.note}</dd></Show>
        </div>
      )}
    </For>
  </dl>
)

export const Blank = (props: { icon: IconNode; title: string; text: string; children?: JSX.Element }) => (
  <div class="grid min-h-72 place-items-center px-6 py-14 text-center">
    <div class="flex max-w-[46ch] flex-col items-center">
      <Icon of={props.icon} class="mb-3 size-6 text-tertiary" />
      <p class="text-sm/5 font-medium">{props.title}</p>
      <p class="mt-1 text-muted-foreground text-pretty">{props.text}</p>
      <Show when={props.children}><div class="mt-4 flex flex-wrap justify-center gap-2">{props.children}</div></Show>
    </div>
  </div>
)

/** An icon button always named, the name shown on hover. */
export const IconButton = (props: {
  icon: IconNode; label: string; onClick?: (e: MouseEvent) => void; on?: boolean; fill?: boolean; disabled?: boolean; side?: "top" | "bottom" | "left" | "right"; class?: string; size?: "icon" | "icon-sm" | "icon-lg"; iconClass?: string; pressed?: boolean
}) => (
  <Tooltip>
    <TooltipTrigger
      render={(p) => (
        <Button
          {...(p as object)}
          variant="ghost"
          size={props.size ?? "icon"}
          aria-label={props.label}
          aria-pressed={props.pressed === undefined ? undefined : props.pressed ? "true" : "false"}
          disabled={props.disabled}
          onClick={(e: MouseEvent) => props.onClick?.(e)}
          class={cn("text-muted-foreground hover:text-foreground", props.on && "text-brand hover:text-brand", props.class)}
        >
          <Icon of={props.icon} fill={props.fill} class={props.iconClass} />
        </Button>
      )}
    />
    <TooltipContent side={props.side ?? "top"}>{props.label}</TooltipContent>
  </Tooltip>
)

export const Pick = (props: { value: string; options: { value: string; label: string }[]; onChange: (v: string) => void; label: string; class?: string }) => (
  <Select items={props.options} value={props.value} onValueChange={(v) => v && props.onChange(v as string)}>
    <SelectTrigger aria-label={props.label} class={cn("h-8 min-w-36", props.class)}><SelectValue /></SelectTrigger>
    <SelectContent>
      <For each={props.options}>{(o) => <SelectItem value={o.value}>{o.label}</SelectItem>}</For>
    </SelectContent>
  </Select>
)

/** Setting row: name, one line of help, its control on the right. */
export const Setting = (props: { title: string; text?: string; children?: JSX.Element }) => (
  <div class="flex min-h-14 flex-wrap items-center justify-between gap-x-6 gap-y-2 border-b border-line px-4 py-3 last:border-b-0">
    <div class="min-w-0 flex-1 basis-56">
      <div class="font-medium">{props.title}</div>
      <Show when={props.text}><div class="text-xs/4 text-muted-foreground text-pretty">{props.text}</div></Show>
    </div>
    <div class="flex items-center gap-2">{props.children}</div>
  </div>
)
export const Toggle = (props: { label: string; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) => (
  <Switch aria-label={props.label} checked={props.checked} disabled={props.disabled} onCheckedChange={(v: boolean) => props.onChange(v)} />
)

/** Underlined tabs that keep the choice in a signal of the page. */
export const Tabs = (props: { items: { id: string; label: string; count?: number }[]; value: string; onChange: (id: string) => void; class?: string }) => (
  <div role="tablist" class={cn("scroller mb-5 flex gap-5 overflow-x-auto border-b", props.class)}>
    <For each={props.items}>
      {(t) => (
        <button
          type="button" role="tab" aria-selected={props.value === t.id ? "true" : "false"} onClick={() => props.onChange(t.id)}
          class={cn("-mb-px flex h-9 shrink-0 items-center gap-1.5 border-b border-transparent font-medium text-muted-foreground transition-colors hover:text-foreground", props.value === t.id && "border-foreground text-foreground")}
        >
          {t.label}
          <Show when={t.count}><span class="tnum text-xs text-tertiary">{t.count}</span></Show>
        </button>
      )}
    </For>
  </div>
)

export const Field = (props: { label: string; help?: string; children: JSX.Element }) => (
  <label class="block">
    <span class="mb-1.5 block font-medium">{props.label}</span>
    {props.children}
    <Show when={props.help}><span class="mt-1.5 block text-xs/4 text-muted-foreground">{props.help}</span></Show>
  </label>
)
export { ChevronDown }
