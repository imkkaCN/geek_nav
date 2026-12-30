// base: shadcn/ui
import {
  CircleCheckIcon,
  InfoIcon,
  Loader2Icon,
  OctagonXIcon,
  TriangleAlertIcon,
} from "lucide-react"
import { Toaster as Sonner, type ToasterProps } from "sonner"

/** Toast 方案 A：顶部居中紧凑卡，宽度随内容，黑白灰底，仅状态图标带色，rounded-md。
 *  样式主体在 index.css 的 [data-sonner-toast] 规则（宽度 fit-content 等）。 */
const Toaster = ({ theme = "dark", ...props }: ToasterProps) => {
  return (
    <Sonner
      theme={theme}
      position="top-center"
      className="toaster group"
      icons={{
        success: <CircleCheckIcon className="size-[18px] text-emerald-500" />,
        info: <InfoIcon className="size-[18px] text-muted-foreground" />,
        warning: <TriangleAlertIcon className="size-[18px] text-amber-500" />,
        error: <OctagonXIcon className="size-[18px] text-red-500" />,
        loading: <Loader2Icon className="size-[18px] animate-spin text-muted-foreground" />,
      }}
      toastOptions={{
        classNames: {
          toast: "geek-toast",
          title: "text-[13.5px] font-medium leading-snug",
          description: "text-[12.5px] leading-snug text-muted-foreground",
          actionButton: "!bg-foreground !text-background rounded-md",
          cancelButton: "!bg-surface-2 !text-muted-foreground rounded-md",
        },
      }}
      style={
        {
          "--normal-bg": "var(--popover)",
          "--normal-text": "var(--popover-foreground)",
          "--normal-border": "var(--border)",
          "--border-radius": "8px",
        } as React.CSSProperties
      }
      {...props}
    />
  )
}

export { Toaster }
