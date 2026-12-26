// 用途：网表弹窗（原理图提取结果 / PCB 连通状态共用）。
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { cn } from '@/lib/utils'

export interface NetlistDialogNet {
  name: string
  pins: string[]
  auto?: boolean
  connected?: boolean
  ratlineCount?: number
}
interface NetlistDialogProps {
  open: boolean
  onClose: () => void
  title: string
  description?: string
  nets: NetlistDialogNet[]
  warnings?: string[]
}

export default function NetlistDialog({ open, onClose, title, description, nets, warnings }: NetlistDialogProps): JSX.Element {
  const totalPins = nets.reduce((n, x) => n + x.pins.length, 0)
  const openNets = nets.filter((n) => n.connected === false).length
  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) onClose() }}>
      <DialogContent className='sm:max-w-[620px]'>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>
            {description ?? '按原理图连线提取的网络与引脚归属。'}
          </DialogDescription>
        </DialogHeader>
        <div className='flex flex-wrap items-center gap-2 text-xs text-muted-foreground'>
          <Badge variant='secondary' className='font-normal'>{nets.length} 个网络</Badge>
          <Badge variant='secondary' className='font-normal'>{totalPins} 个引脚</Badge>
          {openNets > 0 && <Badge variant='secondary' className='border-amber-500/40 font-normal text-amber-600'>{openNets} 个网络未连通</Badge>}
        </div>
        {warnings && warnings.length > 0 && (
          <div className='space-y-1 rounded-md border border-amber-500/30 bg-amber-500/10 p-2 text-[11.5px] leading-relaxed text-amber-700'>
            {warnings.map((w, i) => <div key={i}>· {w}</div>)}
          </div>
        )}
        <div className='max-h-[340px] overflow-y-auto rounded-md border border-border/60 bg-muted/30'>
          {nets.length === 0 ? (
            <div className='px-3 py-6 text-center text-xs text-muted-foreground'>还没有网络：在原理图里用导线连接引脚，或放置网络标签后再看。</div>
          ) : (
            <table className='w-full text-left text-xs'>
              <thead className='sticky top-0 bg-card text-[11px] text-muted-foreground'>
                <tr>
                  <th className='w-[150px] px-3 py-2 font-medium'>网络名</th>
                  <th className='px-2 py-2 font-medium'>连接引脚</th>
                  <th className='w-[110px] px-3 py-2 text-right font-medium'>状态</th>
                </tr>
              </thead>
              <tbody>
                {nets.map((n) => (
                  <tr key={n.name} className='border-t border-border/50 align-top'>
                    <td className='px-3 py-1.5'>
                      <span className='font-mono text-[11.5px] font-semibold text-foreground'>{n.name}</span>
                      {n.auto && <span className='ml-1.5 text-[10px] text-muted-foreground'>自动命名</span>}
                    </td>
                    <td className='px-2 py-1.5'>
                      <span className='flex flex-wrap gap-x-1.5 gap-y-0.5 font-mono text-[11px] text-foreground/85'>
                        {n.pins.map((p, i) => <span key={i}>{p}</span>)}
                      </span>
                    </td>
                    <td className='px-3 py-1.5 text-right'>
                      {n.connected === undefined ? null : n.connected ? (
                        <span className='text-[11px] text-[color:var(--ok)]'>已连通</span>
                      ) : (
                        <span className={cn('text-[11px] text-amber-600')}>未连通 · {n.ratlineCount ?? 1} 条飞线</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
        <DialogFooter>
          <Button variant='outline' onClick={onClose}>关闭</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
