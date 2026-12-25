// base: shadcn/ui sonner 的薄封装（签名对齐 Vue 版 toast(msg, 'error')，调用点不变）
import { toast as sonnerToast } from 'sonner'

export function toast(message: string, type: 'success' | 'error' = 'success') {
  if (type === 'error') sonnerToast.error(message)
  else sonnerToast.success(message)
}
