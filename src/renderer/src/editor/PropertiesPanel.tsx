// 用途：属性面板：选中对象信息与操作（旋转/删除）、板级规则（默认线宽/间距/过孔）。
import type { PcbDocument } from '@/types/pcb'
import type { PcbAction } from '@/store/pcbStore'
import { formatMm } from '@/lib/geo'
import { findComponent } from '@/library/catalog'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import { PanelRightClose, RotateCcw, Trash2 } from 'lucide-react'

interface PropertiesPanelProps {
  doc: PcbDocument
  selection: Set<string>
  dispatch: (a: PcbAction) => void
  onCollapse?: () => void
}

export default function PropertiesPanel({ doc, selection, dispatch, onCollapse }: PropertiesPanelProps): JSX.Element {
  const selId = selection.size === 1 ? [...selection][0] : null
  const fp = selId ? doc.footprints.find((f) => f.id === selId) : null
  const lib = fp?.libraryId ? findComponent(fp.libraryId) : undefined

  const ruleRow = (label: string, key: 'defaultTraceWidth' | 'defaultClearance' | 'defaultViaDrill' | 'defaultViaDiameter', step: number): JSX.Element => (
    <div key={key} className='flex items-center gap-2 text-xs'>
      <span className='w-[60px] shrink-0 text-muted-foreground'>{label}</span>
      <Input
        type='number'
        step={step}
        value={doc.rules[key]}
        className='h-7 w-[76px] px-2 text-xs'
        onChange={(e) => {
          const v = parseFloat(e.target.value)
          if (!Number.isNaN(v)) dispatch({ type: 'set-rule', key, value: v })
        }}
      />
      <span className='text-[11px] text-muted-foreground'>mm</span>
    </div>
  )

  const infoRow = (label: string, value: string | number): JSX.Element => (
    <div key={label} className='flex items-center gap-2 text-xs'>
      <span className='w-[60px] shrink-0 text-muted-foreground'>{label}</span>
      <span className='break-all text-foreground'>{value}</span>
    </div>
  )

  return (
    <Card className='overflow-hidden shadow-none'>
      <div className='flex h-9 items-center justify-between border-b border-border pl-3 pr-1.5 text-xs font-semibold text-muted-foreground'>
        <span>属性</span>
        {onCollapse && (
          <Button
            variant='ghost'
            size='icon'
            className='h-6 w-6 p-0 text-muted-foreground'
            title='收拢右侧面板'
            aria-label='收拢右侧面板'
            onClick={onCollapse}
          >
            <PanelRightClose className='h-3.5 w-3.5' />
          </Button>
        )}
      </div>
      {fp ? (
        <div className='space-y-1.5 p-3'>
          {infoRow('位号', fp.ref)}
          {infoRow('值', fp.value)}
          {infoRow('位置', formatMm(fp.x) + ', ' + formatMm(fp.y))}
          {infoRow('旋转', fp.rotation + '°')}
          {infoRow('封装', lib?.footprint.name ?? '-')}
          {infoRow('焊盘数', fp.pads.length)}
          {lib &&
            Object.entries(lib.params).map(([k, v]) => infoRow(k, v))}
          <div className='flex gap-2 pt-1.5'>
            <Button size='sm' variant='outline' className='flex-1' onClick={() => dispatch({ type: 'rotate-footprint', id: fp.id, delta: 90 })}><RotateCcw />旋转 90°</Button>
            <Button size='sm' variant='destructive' onClick={() => dispatch({ type: 'delete-ids', ids: [fp.id] })}><Trash2 />删除</Button>
          </div>
        </div>
      ) : (
        <div className='px-3 py-4 text-xs leading-relaxed text-muted-foreground'>选中元件后在此查看并编辑属性。</div>
      )}
      <div className='space-y-1.5 border-t border-border p-3'>
        <div className='mb-2 text-xs font-semibold text-muted-foreground'>规则</div>
        {ruleRow('走线宽度', 'defaultTraceWidth', 0.05)}
        {ruleRow('安全间距', 'defaultClearance', 0.05)}
        {ruleRow('过孔孔径', 'defaultViaDrill', 0.05)}
        {ruleRow('过孔外径', 'defaultViaDiameter', 0.05)}
      </div>
    </Card>
  )
}
