// 用途：铜层选择下拉（广场全屏查看 / PCB 走线层 / 铺铜层）。层数最多 32 层，用下拉面板代替平铺按钮，避免把工具栏挤满。
import { useEffect, useRef, useState } from 'react'
import { ChevronDown } from 'lucide-react'
import { layerColor, layerLabel } from '@/types/layers'
import { cn } from '@/lib/utils'

interface LayerPickerProps {
  /** 铜层 id 列表（top → inner1..N → bottom） */
  layers: string[]
  /** 当前值：某层 id，或 allowAll 时的 'all' */
  value: string
  onChange: (v: string) => void
  /** 是否提供「全部」选项（广场查看用） */
  allowAll?: boolean
  /** 深色工具栏样式（全屏观看的深底工具条） */
  dark?: boolean
  className?: string
  title?: string
  /** 下拉面板标题，如「选择查看的铜层」 */
  menuTitle?: string
}

export default function LayerPicker({ layers, value, onChange, allowAll = false, dark = false, className, title, menuTitle = '选择铜层' }: LayerPickerProps): JSX.Element {
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const onDown = (e: PointerEvent): void => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false)
    }
    // 捕获阶段处理 Esc：只关下拉，不触发外层（全屏查看）的 Esc 关闭
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        e.preventDefault()
        setOpen(false)
      }
    }
    window.addEventListener('pointerdown', onDown, true)
    window.addEventListener('keydown', onKey, true)
    return () => {
      window.removeEventListener('pointerdown', onDown, true)
      window.removeEventListener('keydown', onKey, true)
    }
  }, [open])

  const options: string[] = [...(allowAll ? ['all'] : []), ...layers]
  const labelOf = (id: string): string => (id === 'all' ? '全部' : layerLabel(id))
  const current = options.includes(value) ? value : options[0]

  const pick = (id: string): void => {
    onChange(id)
    setOpen(false)
  }

  return (
    <div ref={rootRef} className={cn('relative inline-flex', className)}>
      <button
        type='button'
        aria-haspopup='listbox'
        aria-expanded={open}
        aria-label={title || menuTitle}
        title={title || menuTitle}
        className={cn(
          'flex h-7 min-w-[96px] items-center justify-between gap-1.5 rounded-md px-2.5 text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
          dark
            ? 'border border-white/25 bg-transparent text-white/85 hover:bg-white/10 hover:text-white'
            : 'border border-input bg-background text-foreground hover:border-primary'
        )}
        onClick={() => setOpen((o) => !o)}
      >
        <span className='flex min-w-0 items-center gap-1.5'>
          {current !== 'all' && <span className='h-2.5 w-2.5 shrink-0 rounded-sm' style={{ background: layerColor(current) }} />}
          <span className='truncate'>{labelOf(current)}</span>
        </span>
        <ChevronDown className={cn('h-3.5 w-3.5 shrink-0 transition-transform', open && 'rotate-180')} />
      </button>
      {open && (
        <div
          role='listbox'
          aria-label={menuTitle}
          className={cn(
            'absolute left-0 top-full z-40 mt-1 w-[288px] rounded-lg border p-2 shadow-2xl',
            dark ? 'border-white/15 bg-[#0f1c2e] text-white' : 'border-border bg-popover text-popover-foreground'
          )}
        >
          <div className={cn('flex items-center justify-between px-1 pb-1.5 text-[11px]', dark ? 'text-white/55' : 'text-muted-foreground')}>
            <span>{menuTitle}</span>
            <span>共 {layers.length} 层</span>
          </div>
          <div className='grid max-h-[min(300px,55vh)] grid-cols-3 gap-1 overflow-y-auto pr-0.5'>
            {options.map((id) => {
              const active = id === current
              return (
                <button
                  key={id}
                  type='button'
                  role='option'
                  aria-selected={active}
                  className={cn(
                    'flex h-7 items-center gap-1.5 rounded-md px-2 text-left text-xs transition-colors',
                    active
                      ? 'bg-primary text-primary-foreground'
                      : dark
                        ? 'border border-white/15 text-white/85 hover:bg-white/10 hover:text-white'
                        : 'border border-transparent text-foreground hover:bg-[color:var(--chip-bg)]'
                  )}
                  onClick={() => pick(id)}
                >
                  {id !== 'all' && <span className='h-2.5 w-2.5 shrink-0 rounded-sm' style={{ background: layerColor(id) }} />}
                  <span className='truncate'>{labelOf(id)}</span>
                </button>
              )
            })}
          </div>
        </div>
      )}
    </div>
  )
}
