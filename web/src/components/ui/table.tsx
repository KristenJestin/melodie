import { type ComponentProps } from "@solidjs/web"
import { onSettled } from "solid-js"

import { cn } from "~/lib/cn"
import { moveRows } from "~/lib/rows"

type Classed<Props> = Omit<Props, "class"> & { class?: string }

/** Solid UI's table, framed as in the prototype. Its rows move to their new place when they are sorted, and leave
 *  when they are removed. */
const Table = (props: Classed<ComponentProps<"table">>) => (
  <div data-slot="table-container" class="relative w-full overflow-x-auto overflow-y-hidden rounded-xl border">
    <table data-slot="table" {...props} class={cn("w-full text-body", props.class)} />
  </div>
)

const TableHeader = (props: Classed<ComponentProps<"thead">>) => <thead data-slot="table-header" {...props} />

const TableBody = (props: Omit<Classed<ComponentProps<"tbody">>, "ref">) => {
  let body!: HTMLTableSectionElement
  onSettled(() => moveRows(body))
  return <tbody ref={body} data-slot="table-body" {...props} />
}

const TableRow = (props: Classed<ComponentProps<"tr">>) => (
  <tr
    data-slot="table-row"
    {...props}
    class={cn("group/row h-52 border-b border-line transition-colors duration-answer last:border-b-0 hover:bg-raised aria-selected:bg-accent", props.class)}
  />
)

const TableHead = (props: Classed<ComponentProps<"th">>) => (
  <th data-slot="table-head" scope="col" {...props} class={cn("h-36 border-b px-12 text-start text-small font-regular whitespace-nowrap text-muted-foreground", props.class)} />
)

const TableCell = (props: Classed<ComponentProps<"td">>) => <td data-slot="table-cell" {...props} class={cn("px-12 whitespace-nowrap", props.class)} />

export { Table, TableBody, TableCell, TableHead, TableHeader, TableRow }
