// 用途：shadcn/ui Alert（default/warning/success/destructive），统一样式的提示条。
import * as React from 'react'
import { cva, type VariantProps } from 'class-variance-authority'
import { cn } from '@/lib/utils'

const alertVariants = cva(
  'flex w-full items-start gap-2 rounded-lg border px-3 py-2 text-xs leading-relaxed [&_svg]:mt-0.5 [&_svg]:h-3.5 [&_svg]:w-3.5 [&_svg]:shrink-0',
  {
    variants: {
      variant: {
        default: 'border-border bg-[color:var(--chip-bg)] text-foreground',
        warning: 'border-[rgba(224,185,95,0.35)] bg-[rgba(224,185,95,0.10)] text-[color:var(--warn)]',
        success: 'border-[rgba(88,185,138,0.35)] bg-[rgba(88,185,138,0.10)] text-[color:var(--ok)]',
        destructive: 'border-[rgba(229,96,107,0.35)] bg-[rgba(229,96,107,0.10)] text-[color:var(--danger)]'
      }
    },
    defaultVariants: { variant: 'default' }
  }
)

export interface AlertProps extends React.HTMLAttributes<HTMLDivElement>, VariantProps<typeof alertVariants> {}

const Alert = React.forwardRef<HTMLDivElement, AlertProps>(({ className, variant, ...props }, ref) => (
  <div ref={ref} role='alert' className={cn(alertVariants({ variant }), className)} {...props} />
))
Alert.displayName = 'Alert'

export { Alert, alertVariants }
