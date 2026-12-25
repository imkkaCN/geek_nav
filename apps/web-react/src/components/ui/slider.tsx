'use client'
// base: shadcn/ui (radix-ui Slider)
import * as React from 'react'
import { Slider as SliderPrimitive } from 'radix-ui'
import { cn } from '@/lib/utils'

function Slider({ className, ...props }: React.ComponentProps<typeof SliderPrimitive.Root>) {
  return (
    <SliderPrimitive.Root data-slot="slider"
      className={cn('relative flex w-full touch-none items-center select-none data-[disabled]:opacity-50', className)} {...props}>
      <SliderPrimitive.Track className="relative h-1.5 w-full grow overflow-hidden rounded-full bg-input">
        <SliderPrimitive.Range className="absolute h-full bg-foreground" />
      </SliderPrimitive.Track>
      <SliderPrimitive.Thumb aria-label={props['aria-label']}
        className="block size-5 shrink-0 cursor-pointer rounded-full border border-border-strong bg-background shadow outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50" />
    </SliderPrimitive.Root>
  )
}
export { Slider }
