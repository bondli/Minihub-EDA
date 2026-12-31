// 用途：Agent 面板（已停用）：仅展示停用说明，不加载模型配置、不调用模型服务、与积分无关。
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Ban, Bot, X } from 'lucide-react'
import type { IAgentHost } from '@/agent/types'

interface AgentPanelProps {
  host: IAgentHost
  projectId: string
  onClose: () => void
}

export default function AgentPanel({ onClose }: AgentPanelProps): JSX.Element {
  return (
    <div className='agent-panel' style={{ width: 420, flexBasis: 420 }} data-agent-state='disabled'>
      <div className='flex items-start justify-between gap-2 border-b border-border px-4 py-3'>
        <div className='min-w-0'>
          <div className='flex items-center gap-2 text-sm font-semibold'><Bot className='h-4 w-4 text-primary' />Minihub Agent</div>
          <div className='mt-1 flex items-center gap-1.5 text-[11.5px] text-muted-foreground'>
            <span className='h-1.5 w-1.5 rounded-full bg-border' />
            Agent 已停用
            <Badge variant='secondary' className='px-1.5 py-0 text-[10px] font-normal text-muted-foreground'>停用</Badge>
          </div>
        </div>
        <Button variant='ghost' size='icon' className='h-7 w-7' onClick={onClose} title='关闭 Agent 面板' aria-label='关闭 Agent 面板'><X className='h-4 w-4' /></Button>
      </div>
      <div className='flex min-h-0 flex-1 flex-col items-center justify-center gap-3 px-6 py-10 text-center'>
        <span className='grid h-12 w-12 place-items-center rounded-2xl bg-[color:var(--accent-soft)] text-muted-foreground'><Ban className='h-6 w-6' /></span>
        <div className='text-[14px] font-semibold text-foreground'>Agent 已停用</div>
        <p className='max-w-[300px] text-[12.5px] leading-relaxed text-muted-foreground'>
          当前版本已停用 Agent：内置模型与自定义模型均不可用，无法发送消息或执行板图操作。
        </p>
      </div>
    </div>
  )
}
