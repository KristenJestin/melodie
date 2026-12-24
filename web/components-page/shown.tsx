import type { JSX } from "@solidjs/web"

/** One component, in all its states. The tests and the captures find it by its name. */
export const Shown = (props: { name: string; children: JSX.Element }) => (
  <section data-shown={props.name} class="border-b border-line py-24">
    <h2 class="mb-12 text-section font-semibold">{props.name}</h2>
    {props.children}
  </section>
)
