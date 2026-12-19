// 用途：「我的」账户页：头像、注册时间、退出登录、主题/背景切换（设置弹窗在首页右侧「设置」里）。
import type { AuthUser } from '@/types/ipc'
import logo from '@/assets/logo.png'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Separator } from '@/components/ui/separator'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { ArrowLeft, LogOut, Moon, Sun } from 'lucide-react'
import '@/styles/auth.css'

interface AccountViewProps {
  user: AuthUser
  onBack: () => void
  onLogout: () => void
  bgStyle: 'black' | 'soft' | 'glass'
  onBgStyle: (v: 'black' | 'soft' | 'glass') => void
  onToggleTheme: () => void
  theme: 'dark' | 'light'
}

function fmtDate(ts: number): string {
  if (!ts) return '—'
  const d = new Date(ts)
  const pad = (n: number): string => String(n).padStart(2, '0')
  return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes())
}

export default function AccountView({ user, onBack, onLogout, onToggleTheme, bgStyle, onBgStyle, theme }: AccountViewProps): JSX.Element {
  return (
    <div className='account-page flex h-full flex-col'>
      <div className='topbar flex items-center gap-2 px-5 py-3'>
        <Button variant='ghost' size='icon' onClick={onBack} title='返回'><ArrowLeft className='h-4 w-4' /></Button>
        <span className='flex items-center gap-2 text-sm font-semibold tracking-wide'>
          <img className='brand-logo' src={logo} alt='Minihub EDA' />
          Minihub EDA
        </span>
        <div className='flex-1' />
        <Select value={bgStyle} onValueChange={(v) => onBgStyle(v as 'black' | 'soft' | 'glass')}>
          <SelectTrigger className='h-8 w-[142px] text-xs' title='窗口背景样式'><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value='black'>背景 · 原版黑</SelectItem>
            <SelectItem value='soft'>背景 · 半透明</SelectItem>
            <SelectItem value='glass'>背景 · 玻璃</SelectItem>
          </SelectContent>
        </Select>
        <Button variant='ghost' size='sm' onClick={onToggleTheme}>
          {theme === 'dark' ? <Sun /> : <Moon />}
          {theme === 'dark' ? '浅色' : '深色'}
        </Button>
      </div>
      <div className='flex flex-1 items-start justify-center overflow-y-auto p-10'>
        <Card className='w-full max-w-md'>
          <CardHeader className='items-center gap-2 text-center'>
            <div className='flex h-16 w-16 items-center justify-center rounded-full bg-gradient-to-br from-[var(--accent)] to-[#9a6cff] text-2xl font-bold text-white shadow-lg'>
              {user.name.slice(0, 1).toUpperCase()}
            </div>
            <CardTitle className='text-lg'>{user.name}</CardTitle>
            <Badge variant='secondary'>云端账户 · 已登录</Badge>
          </CardHeader>
          <CardContent>
            <div className='space-y-2.5 text-[13px]'>
              <div className='flex items-center justify-between gap-3'><span className='text-muted-foreground'>注册时间</span><b className='font-medium'>{fmtDate(user.createdAt)}</b></div>
              <div className='flex items-center justify-between gap-3'><span className='text-muted-foreground'>存储位置</span><b className='font-medium'>云端账号库（Minihub 服务器）</b></div>
              <div className='flex items-center justify-between gap-3'><span className='text-muted-foreground'>账号同步</span><b className='font-medium'>已启用（可跨设备登录）</b></div>
              <div className='flex items-center justify-between gap-3'><span className='text-muted-foreground'>Agent 模型服务</span><b className='font-medium'>在编辑器 ⚙ 里配置</b></div>
            </div>
            <Separator className='my-5' />
            <Button variant='destructive' className='w-full' onClick={onLogout}><LogOut />退出登录</Button>
            <div className='mt-3 text-center text-[11.5px] text-muted-foreground'>设置（外观 / 改名字 / 改密码）在首页左侧栏「设置」</div>
          </CardContent>
        </Card>
      </div>
    </div>
  )
}