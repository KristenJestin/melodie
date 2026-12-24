import * as SliderPrimitive from "@ui-sdk/solid/slider"

import { cn } from "~/lib/cn"

/** Solid UI's slider, with one thumb. The music played is pink, everything else, the volume too, is black or white. */
export const Slider = (props: {
  label: string
  value: number
  max?: number
  onChange: (value: number) => void
  /** What a screen reader says in place of the number, "1:32". */
  say?: (value: number) => string
  music?: boolean
  disabled?: boolean
  class?: string
}) => (
  <SliderPrimitive.Slider<number[]>
    min={0}
    max={props.max ?? 100}
    value={[props.value]}
    onValueChange={(value) => props.onChange(value[0])}
    format={props.say}
    disabled={props.disabled}
    class={cn("w-full", props.class)}
  >
    <SliderPrimitive.SliderControl class="relative flex h-20 w-full touch-none items-center select-none data-disabled:opacity-50">
      <SliderPrimitive.SliderTrack class="relative h-4 w-full grow rounded-full bg-track">
        <SliderPrimitive.SliderIndicator class={cn("h-full rounded-full", props.music ? "bg-primary-line" : "bg-strong")} />
        <SliderPrimitive.SliderThumb
          index={0}
          aria-label={props.label}
          class="halo block size-12 shrink-0 rounded-full border border-wave-near bg-thumb"
        />
      </SliderPrimitive.SliderTrack>
    </SliderPrimitive.SliderControl>
  </SliderPrimitive.Slider>
)
