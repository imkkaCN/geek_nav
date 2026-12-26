'use client'
// base: shadcn/ui + animate-ui motion
import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "cn"
import { Toggle as TogglePrimitive } from "@animate-ui/react/primitives/radix-ui"

const toggleVariants = cva(
  "hit-44 inline-flex cursor-pointer items-center justify-center gap-2 rounded-md text-[13.5px] font-medium whitespace-nowrap transition-colors outline-none hover:bg-surface-2 hover:text-foreground focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50 data-[state=on]:bg-foreground data-[state=on]:font-semibold data-[state=on]:text-background data-[state=on]:hover:bg-foreground data-[state=on]:hover:text-background [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        default: "bg-transparent text-muted-foreground",
        outline:
          "border border-border bg-surface text-muted-foreground shadow-[var(--inner-hl)] hover:border-border-strong data-[state=on]:border-foreground",
      },
      size: {
        default: "h-9 min-w-9 px-3 has-[>svg]:px-2.5",
        sm: "h-8 min-w-8 px-2.5 text-[12.5px] has-[>svg]:px-2",
        lg: "h-10 min-w-10 px-4 has-[>svg]:px-3",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
)

function Toggle({
  className,
  variant = "default",
  size = "default",
  ...props
}: React.ComponentProps<typeof TogglePrimitive.Root> &
  VariantProps<typeof toggleVariants>) {
  return (
    <TogglePrimitive.Root
      data-slot="toggle"
      className={cn(toggleVariants({ variant, size, className }))}
      {...props}
    />
  )
}

export { Toggle, toggleVariants }
