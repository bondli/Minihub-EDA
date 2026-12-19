// 用途：「我的」账户页：头像、注册时间、退出登录、主题/背景切换；底部「设置」弹窗（外观 + Agent 模型配置）。
import { useState } from 'react'
import type { AuthUser } from '@/types/ipc'
import { loadAgentConfig, saveAgentConfig } from '@/agent/llm'
import logo from '@/assets/logo.png'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Separator } from '@/components/ui/separator'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { ArrowLeft, LogOut, Moon, Sun, Settings } from 'lucide-react'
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

function SettingsDialog({ open, onClose, theme, onToggleTheme, bgStyle, onBgStyle }: {
  open: boolean
  onClose: () => void
  theme: 'dark' | 'light'
  onToggleTheme: () => void
  bgStyle: 'black' | 'soft' | 'glass'
  onBgStyle: (v: 'black' | 'soft' | 'glass') => void
}): JSX.Element {
  const [draft, setDraft] = useState(() => loadAgentConfig())
  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) onClose() }}>
      <DialogContent className='sm:max-w-md'>
        <DialogHeader>
          <DialogTitle className='flex items-center gap-2'><Settings className='h-4 w-4' />设置</DialogTitle>
        </DialogHeader>
        <div className='grid gap-4'>
          <div className='grid gap-2'>
            <div className='text-[12.5px] font-medium text-muted-foreground'>外观</div>
            <div className='flex items-center justify-between gap-3 text-[13px]'>
              <span>主题</span>
              <Button variant='outline' size='sm' onClick={onToggleTheme}>{theme === 'dark' ? <Sun /> : <Moon />}{theme === 'dark' ? '深色 · 点击切浅色' : '浅色 · 点击切深色'}</Button>
            </div>
            <div className='flex items-center justify-between gap-3 text-[13px]'>
              <span>窗口背景</span>
              <Select value={bgStyle} onValueChange={(v) => onBgStyle(v as 'black' | 'soft' | 'glass')}>
                <SelectTrigger className='h-8 w-[150px] text-xs'><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value='black'>背景 · 原版黑</SelectItem>
                  <SelectItem value='soft'>背景 · 半透明</SelectItem>
                  <SelectItem value='glass'>背景 · 玻璃</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <Separator />
          <div className='grid gap-2'>
            <div className='text-[12.5px] font-medium text-muted-foreground'>Agent 模型服务</div>
            <Label htmlFor='set-baseurl'>服务地址（OpenAI 兼容）</Label>
            <Input id='set-baseurl' placeholder='https://davebella.top/minihub-agent/v1' value={draft.baseUrl} onChange={(e) => setDraft({ ...draft, baseUrl: e.target.value })} />
            <Label htmlFor='set-model'>模型名</Label>
            <Input id='set-model' placeholder='minihub-agent' value={draft.model} onChange={(e) => setDraft({ ...draft, model: e.target.value })} />
            <p className='text-[11.5px] leading-relaxed text-muted-foreground'>登录后自动带上你的账号 token，无需填 API Key；留空则用编辑器里的内置指令模式。</p>
          </div>
          <div className='text-[11.5px] text-muted-foreground'>Minihub EDA v0.1.0 · 账号与项目广场服务器：davebella.top/minihub-agent</div>
        </div>
        <DialogFooter>
          <Button variant='outline' onClick={onClose}>取消</Button>
          <Button onClick={() => { saveAgentConfig({ baseUrl: draft.baseUrl.trim(), apiKey: draft.apiKey, model: draft.model.trim() }); onClose() }}>保存</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

export default function AccountView({ user, onBack, onLogout, onToggleTheme, bgStyle, onBgStyle, theme }: AccountViewProps): JSX.Element {
  const [settingsOpen, setSettingsOpen] = useState(false)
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
            <Button variant='outline' className='mt-2 w-full' onClick={() => setSettingsOpen(true)}><Settings />设置</Button>
          </CardContent>
        </Card>
      </div>
      {settingsOpen && <SettingsDialog open onClose={() => setSettingsOpen(false)} theme={theme} onToggleTheme={onToggleTheme} bgStyle={bgStyle} onBgStyle={onBgStyle} />}
    </div>
  )
}
