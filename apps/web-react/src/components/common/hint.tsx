'use client'
// base: shadcn/ui Tooltip（animate-ui motion）——替代原生 title tooltip 的统一小件
import type { ReactElement, ReactNode } from 'react'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'

/** 图标按钮/状态点等悬停提示；label 为空时直出子元素。disabled 元素需外包 span 才能触发 */
export function Hint({ label, side = 'top', children }: {
  label?: ReactNode
  side?: 'top' | 'bottom' | 'left' | 'right'
  children: ReactElement
}) {
  if (!label) return children
  return (
    <Tooltip>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent side={side}>{label}</TooltipContent>
    </Tooltip>
  )
}
