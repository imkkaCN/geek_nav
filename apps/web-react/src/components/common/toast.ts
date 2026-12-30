// base: shadcn/ui sonner 的薄封装（签名对齐 Vue 版 toast(msg, 'error')，调用点不变）
import { toast as sonnerToast, type ExternalToast } from 'sonner'

export type ToastType = 'success' | 'error' | 'info' | 'warning' | 'loading'

/** toast(msg) 成功 / toast(msg,'error') 错误；也可带描述与按钮：
 *  toast('标题','info',{ description:'说明', action:{ label:'撤销', onClick } }) */
export function toast(message: string, type: ToastType = 'success', options?: ExternalToast) {
  return sonnerToast[type](message, options)
}
