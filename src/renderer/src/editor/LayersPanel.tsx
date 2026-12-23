// 用途：图层面板：铜层列表（顶层/内层/底层：点名字设为走线层、点圆点显隐）、丝印/板框/钻孔显隐、层数选择（2~32 层，铜层列表可滚动）、栅格选择。
import type { LayerVis } from './canvasRenderer'
import { layerColor, layerLabel } from '@/types/layers'
import { Card } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Eye, EyeOff } from 'lucide-react'
import { cn } from '@/lib/utils'

interface LayersPanelProps {
  layers: LayerVis
  setLayers: (l: LayerVis) => void
  copperLayers: string[]
  routeLayer: string
  setRouteLayer: (l: string) => void
  onSetLayerCount: (n: number) => void
  grid: number
  setGrid: (n: number) => void
}

export default function LayersPanel({ layers, setLayers, copperLayers, routeLayer, setRouteLayer, onSetLayerCount, grid, setGrid }: LayersPanelProps): JSX.Element {
  const toggleCopper = (id: string): void => {
    setLayers({ ...layers, copper: { ...layers.copper, [id]: layers.copper[id] === false } })
  }
  const others: { key: 'silkscreen' | 'outline' | 'drill'; name: string; color: string }[] = [
    { key: 'silkscreen', name: '丝印', color: 'var(--silkscreen)' },
    { key: 'outline', name: '板框', color: 'var(--outline)' },
    { key: 'drill', name: '钻孔', color: 'var(--drill)' }
  ]

  const swatch = (color: string, visible: boolean): JSX.Element => (
    <span className='h-3 w-3 shrink-0 rounded-sm border border-border' style={{ background: visible ? color : 'transparent' }} />
  )

  return (
    <Card className='overflow-hidden shadow-none'>
      <div className='flex h-9 items-center border-b border-border px-3 text-xs font-semibold text-muted-foreground'>图层</div>
      <div className='max-h-[230px] space-y-0.5 overflow-y-auto overflow-x-hidden p-1.5'>
        {copperLayers.map((id) => {
          const vis = layers.copper[id] !== false
          const active = id === routeLayer
          return (
            <div
              key={id}
              className={cn(
                'flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-[13px] transition-colors',
                active ? 'bg-[color:var(--accent-soft)] text-primary' : 'text-foreground hover:bg-[color:var(--chip-bg)]'
              )}
              onClick={() => setRouteLayer(id)}
              title='点击设为当前走线层'
            >
              {swatch(layerColor(id), vis)}
              <span className='flex-1 truncate'>{layerLabel(id)}</span>
              {active && <Badge className='px-1.5 py-0 text-[10px]'>走线层</Badge>}
              <Button
                variant='ghost'
                size='icon'
                className='h-6 w-6 text-muted-foreground'
                title='显示/隐藏'
                onClick={(e) => { e.stopPropagation(); toggleCopper(id) }}
              >
                {vis ? <Eye className='h-3.5 w-3.5' /> : <EyeOff className='h-3.5 w-3.5' />}
              </Button>
            </div>
          )
        })}
        {others.map((r) => (
          <div key={r.key} className='flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-[13px] transition-colors hover:bg-[color:var(--chip-bg)]' onClick={() => setLayers({ ...layers, [r.key]: !layers[r.key] })}>
            {swatch(r.color, layers[r.key])}
            <span className='flex-1 truncate'>{r.name}</span>
            <Button
              variant='ghost'
              size='icon'
              className='h-6 w-6 text-muted-foreground'
              title='显示/隐藏'
              onClick={(e) => { e.stopPropagation(); setLayers({ ...layers, [r.key]: !layers[r.key] }) }}
            >
              {layers[r.key] ? <Eye className='h-3.5 w-3.5' /> : <EyeOff className='h-3.5 w-3.5' />}
            </Button>
          </div>
        ))}
      </div>

      <div className='flex h-9 items-center border-y border-border px-3 text-xs font-semibold text-muted-foreground'>层数</div>
      <div className='flex items-center gap-2 px-3 py-2.5 text-[13px]'>
        <span className='flex-1'>铜层数</span>
        <Select
          value={String(copperLayers.length)}
          onValueChange={(v) => {
            const n = parseInt(v, 10)
            if (n !== copperLayers.length) onSetLayerCount(n)
          }}
        >
          <SelectTrigger className='h-7 w-[96px] text-xs' title='设为 N 层板（减层时被去掉层上的走线会被删除）'><SelectValue /></SelectTrigger>
          <SelectContent>
            {[2, 4, 6, 8, 10, 12, 14, 16, 18, 20, 22, 24, 26, 28, 30, 32].map((n) => (
              <SelectItem key={n} value={String(n)}>{n} 层</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div className='flex h-9 items-center border-y border-border px-3 text-xs font-semibold text-muted-foreground'>栅格</div>
      <div className='flex items-center gap-2 px-3 py-2.5 text-[13px]'>
        <span className='flex-1'>栅格间距</span>
        <Select value={String(grid)} onValueChange={(v) => setGrid(parseFloat(v))}>
          <SelectTrigger className='h-7 w-[96px] text-xs'><SelectValue /></SelectTrigger>
          <SelectContent>
            {[2.5, 1, 0.5, 0.25, 0.1].map((g) => (
              <SelectItem key={g} value={String(g)}>{g} mm</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
    </Card>
  )
}
