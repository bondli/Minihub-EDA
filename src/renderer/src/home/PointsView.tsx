// 用途：积分页面（左侧导航「积分」）：积分系统封存中，仅展示「正在开发中」占位，不调用任何积分接口。
import { Card } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Coins, Construction } from 'lucide-react'

export default function PointsView(): JSX.Element {
  return (
    <div>
      <div className='mb-4 flex flex-wrap items-center gap-3'>
        <div>
          <div className='flex items-center gap-2 text-base font-semibold'><Coins className='h-4 w-4 text-primary' />积分</div>
          <div className='mt-0.5 text-[12px] text-muted-foreground'>积分系统正在开发中，敬请期待</div>
        </div>
      </div>
      <Card className='flex flex-col items-center justify-center gap-3 px-6 py-16 text-center'>
        <span className='grid h-14 w-14 place-items-center rounded-2xl bg-[color:var(--accent-soft)] text-primary'>
          <Construction className='h-7 w-7' />
        </span>
        <div className='flex items-center gap-2 text-[15px] font-semibold text-foreground'>
          积分系统正在开发中
          <Badge variant='secondary' className='font-normal text-muted-foreground'>开发中</Badge>
        </div>
        <p className='max-w-[420px] text-[12.5px] leading-relaxed text-muted-foreground'>
          每日签到、积分明细、充值兑换等功能暂未开放，上线后可在此继续使用。
        </p>
      </Card>
    </div>
  )
}
