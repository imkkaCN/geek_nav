'use client'
// base: shadcn/ui + animate-ui motion（Label/Checkbox/Select 原语；本文件只做表单排版小件）
import { cloneElement, isValidElement, useId, type ReactElement, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Checkbox } from '@/components/ui/checkbox'
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select'
import { cn } from '@/lib/utils'

/** 表单字段：标签 + 控件（对齐 Vue .field：13.5px muted 标签、6px 间距） */
export function Field({ label, hint, className, children }: {
  label: ReactNode; hint?: ReactNode; className?: string; children: ReactNode
}) {
  // label 与控件自动关联（htmlFor/id），读屏可读字段名；控件已有 id 时不覆盖
  const autoId = useId()
  const child = isValidElement(children)
    ? cloneElement(children as ReactElement<{ id?: string }>,
        (children.props as { id?: string }).id ? {} : { id: autoId })
    : children
  const controlId = isValidElement(children)
    ? ((children.props as { id?: string }).id || autoId) : undefined
  return (
    <div className={cn('flex min-w-0 flex-col gap-1.5', className)}>
      <Label htmlFor={controlId} className="text-[13.5px] font-normal text-muted-foreground">{label}</Label>
      {child}
      {hint && <span className="text-[12.5px] text-faint">{hint}</span>}
    </div>
  )
}

/** 双列字段行（窄屏单列，对齐 Vue .field-row） */
export function FieldRow({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn('grid grid-cols-1 gap-3 sm:grid-cols-2', className)}>{children}</div>
}

/** 勾选行：整行可点（对齐 Vue .check-row） */
export function CheckRow({ checked, onChange, disabled, title, className, children }: {
  checked: boolean; onChange: (v: boolean) => void; disabled?: boolean
  title?: string; className?: string; children: ReactNode
}) {
  return (
    <label title={title}
      className={cn('flex min-h-11 cursor-pointer items-center gap-2.5 text-[13.5px]',
        disabled && 'cursor-not-allowed opacity-50', className)}>
      <Checkbox checked={checked} disabled={disabled}
        onCheckedChange={(v) => onChange(v === true)} className="size-5" />
      <span className="min-w-0">{children}</span>
    </label>
  )
}

export interface SelectOption { value: string; label: string; disabled?: boolean }

/** 下拉选择（shadcn Select 基座，对齐 Vue AppSelect 用法：value + options） */
export function AppSelect({ value, onChange, options, ariaLabel, disabled, className, id }: {
  value: string; onChange: (v: string) => void; options: SelectOption[]
  ariaLabel?: string; disabled?: boolean; className?: string; id?: string
}) {
  return (
    <Select value={value} onValueChange={onChange} disabled={disabled}>
      <SelectTrigger id={id} aria-label={ariaLabel}
        className={cn('h-10 w-full rounded-[12px] border-border bg-surface px-3.5', className)}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {options.map((o) => (
          <SelectItem key={o.value} value={o.value} disabled={o.disabled}>{o.label}</SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

/** 筛选胶囊（选中黑底白字 + 计数） */
export function Chip({ active, count, onClick, children }: {
  active?: boolean; count?: number; onClick: () => void; children: ReactNode
}) {
  return (
    <Button type="button" variant="ghost" aria-pressed={!!active} onClick={onClick}
      className={cn(
        'hit-44 inline-flex min-h-8 cursor-pointer items-center gap-1.5 rounded-full border border-border bg-surface px-3.5 text-[13.5px] whitespace-nowrap text-muted-foreground transition-colors hover:border-border-strong hover:text-foreground',
        active && 'border-foreground bg-foreground font-semibold text-background hover:bg-foreground hover:text-background',
      )}>
      {children}
      {count != null && (
        <span className={cn('text-[12.5px] text-faint tabular-nums', active && 'text-background/70')}>
          {count}
        </span>
      )}
    </Button>
  )
}

/** 分段选择（胶囊底 + 选中项黑底白字） */
export function SegControl<T extends string>({ value, onChange, options, ariaLabel }: {
  value: T; onChange: (v: T) => void
  options: Array<{ value: T; label: string }>; ariaLabel?: string
}) {
  return (
    <div role="group" aria-label={ariaLabel}
      className="inline-flex max-w-full gap-0.5 self-start rounded-full border border-border bg-surface p-[3px]">
      {options.map((o) => (
        <Button key={o.value} type="button" variant="ghost" aria-pressed={value === o.value}
          onClick={() => onChange(o.value)}
          className={cn(
            'hit-44 min-h-8 cursor-pointer rounded-full px-4 text-[13.5px] font-semibold whitespace-nowrap text-muted-foreground transition-colors',
            value === o.value && 'bg-foreground text-background hover:bg-foreground hover:text-background',
          )}>
          {o.label}
        </Button>
      ))}
    </div>
  )
}

/** Textarea 统一外观覆盖（shadcn 原语 + 与 Input 同 token） */
export const textareaClass =
  'field-sizing-fixed min-h-0 rounded-[12px] border-border bg-surface px-3.5 py-2.5 text-base leading-relaxed md:text-[13.5px] shadow-none resize-y dark:bg-surface'
