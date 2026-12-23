// 用途：设置项选择卡片（主题 / 背景等单选场景），选中时主色边框 + 浅色底。
import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

interface OptionCardProps {
  selected: boolean
  onSelect: () => void
  label: string
  description?: string
  children?: ReactNode
}

export default function OptionCard({ selected, onSelect, label, description, children }: OptionCardProps): JSX.Element {
  return (
    <button
      type='button'
      onClick={onSelect}
      aria-pressed={selected}
      className={cn(
        'rounded-lg border p-3 text-left transition-colors',
        selected ? 'border-primary bg-[color:var(--accent-soft)]' : 'border-border hover:bg-[color:var(--chip-bg)]'
      )}
    >
      {children}
      <p className={cn('mt-2 text-[13px] font-medium', selected ? 'text-primary' : 'text-foreground')}>{label}</p>
      {description ? <p className='mt-0.5 text-[11.5px] text-muted-foreground'>{description}</p> : null}
    </button>
  )
}
