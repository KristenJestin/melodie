import type { JSX } from "@solidjs/web"
import { createEffect, onSettled, Show } from "solid-js"

import { still } from "~/lib/motion"

/** The title of a page. It stays at the top while the page scrolls, reduced to one line with its actions. It follows
 *  the scroll of the `main` around it, inside an element of class `page`; `page.css` draws it from what is measured here. */
export const PageTitle = (props: { title: string; text?: string; children?: JSX.Element }) => {
  let head!: HTMLElement
  let words!: HTMLDivElement
  let title!: HTMLHeadingElement
  let bar!: HTMLSpanElement
  // The name of the tab.
  createEffect(
    () => props.title,
    (title) => void (document.title = `${title} · Mélodie`),
  )
  onSettled(() => {
    const main = head.closest("main")!
    const follow = () => {
      const actions = head.querySelector<HTMLElement>(".page-title-actions")
      // Without room for both, the actions go under the title and only the title stays.
      const room = parseFloat(getComputedStyle(bar).width)
      head.toggleAttribute("data-tight", !!actions && head.parentElement!.clientWidth < room)
      const text = head.querySelector<HTMLElement>(".page-title-more")
      const box = head.hasAttribute("data-tight") ? words : head
      const slack = Math.max(0, box.offsetHeight - bar.offsetHeight)
      // How far it has gone, from 0 to 1. With "reduce motion" it is large or small, nothing between.
      const gone = slack ? Math.min(1, main.scrollTop / slack) : 1
      head.style.setProperty("--slack", `${slack}px`)
      const drop = box.offsetHeight - bar.offsetHeight / 2 - (title.offsetTop + title.offsetHeight / 2)
      head.style.setProperty("--drop", `${drop}px`)
      if (text) {
        // The title comes down on its text, by `drop` less what it loses as it shrinks by a third: the text is gone when
        // they touch, however many lines it has.
        const between = text.offsetTop - title.offsetTop - title.offsetHeight
        head.style.setProperty("--fade", String((drop - title.offsetHeight / 6) / between))
      }
      head.style.setProperty("--gone", String(still() ? Math.floor(gone) : gone))
    }
    const resized = new ResizeObserver(follow)
    for (const element of [head.parentElement!, ...head.children]) resized.observe(element)
    main.addEventListener("scroll", follow, { passive: true })
    follow()
    return () => {
      resized.disconnect()
      main.removeEventListener("scroll", follow)
    }
  })
  return (
    <header ref={head} class="page-title">
      {/* Two tokens, measured: the height of the bar, and the width under which a window is narrow. */}
      <span aria-hidden="true" class="invisible absolute size-0 overflow-hidden"><span ref={bar} class="block h-52 w-narrow" /></span>
      <div ref={words} class="page-title-words">
        <h1 ref={title} class="truncate text-title font-semibold">{props.title}</h1>
        <Show when={props.text}><p class="page-title-more mt-4 max-w-narrow text-lead text-pretty text-muted-foreground">{props.text}</p></Show>
      </div>
      <Show when={props.children}><div class="page-title-actions flex flex-wrap items-center gap-8">{props.children}</div></Show>
    </header>
  )
}
