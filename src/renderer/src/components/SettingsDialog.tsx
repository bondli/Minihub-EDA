// 用途：设置弹窗（首页左侧栏「设置」进入）：左侧导航，右侧内容（外观 / Agent（已停用，仅展示说明）/ 应用更新）。
// 主题与应用背景的唯一入口。
import { useEffect, useState } from 'react'
import type { UpdateInfo } from '@/types/ipc'
import { Button } from '@/components/ui/button'
import { Alert } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import OptionCard from '@/components/ui/option-card'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Palette, Bot, RefreshCw, Sun, Moon, Monitor, Square, Layers, Sparkles, AlertCircle, CheckCircle2 } from 'lucide-react'
import { cn } from '@/lib/utils'

type SettingsTabKey = 'appearance' | 'agent' | 'update'

interface SettingsDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  theme: 'dark' | 'light' | 'system'
  onThemeChange: (t: 'dark' | 'light' | 'system') => void
  bgStyle: 'black' | 'soft' | 'glass'
  onBgStyle: (v: 'black' | 'soft' | 'glass') => void
}

const NAV_ITEMS: { key: SettingsTabKey; label: string; icon: typeof Palette }[] = [
  { key: 'appearance', label: '外观', icon: Palette },
  { key: 'agent', label: 'Agent', icon: Bot },
  { key: 'update', label: '应用更新', icon: RefreshCw }
]

const THEME_OPTIONS: { value: 'light' | 'dark' | 'system'; label: string; description: string; icon: typeof Sun }[] = [
  { value: 'light', label: '浅色', description: '明亮清爽，适合白天使用', icon: Sun },
  { value: 'dark', label: '深色', description: '低亮度，适合夜间使用', icon: Moon },
  { value: 'system', label: '跟随系统', description: '自动跟随系统深浅色', icon: Monitor }
]

const BG_OPTIONS: { value: 'black' | 'soft' | 'glass'; label: string; description: string; icon: typeof Square }[] = [
  { value: 'black', label: '纯色', description: '不透明背景，性能最佳', icon: Square },
  { value: 'soft', label: '半透明', description: '轻微透明，透出桌面色调', icon: Layers },
  { value: 'glass', label: '玻璃', description: 'Win11 毛玻璃质感', icon: Sparkles }
]

function SettingsSection({ title, description, children }: { title: string; description: string; children: React.ReactNode }): JSX.Element {
  return (
    <section>
      <h3 className='text-[14px] font-semibold'>{title}</h3>
      <p className='mt-0.5 text-xs text-muted-foreground'>{description}</p>
      <div className='mt-3'>{children}</div>
    </section>
  )
}

function cleanErr(e: unknown): string {
  const s = e instanceof Error ? e.message : String(e)
  return s.replace(/^Error invoking remote method '[^']+':\s*(Error:\s*)?/, '')
}

export default function SettingsDialog({ open, onOpenChange, theme, onThemeChange, bgStyle, onBgStyle }: SettingsDialogProps): JSX.Element {
  const [tab, setTab] = useState<SettingsTabKey>('appearance')
  const [upd, setUpd] = useState<UpdateInfo | null>(null)
  const [updErr, setUpdErr] = useState('')
  const [checking, setChecking] = useState(false)

  const checkUpd = async (): Promise<void> => {
    setChecking(true)
    setUpdErr('')
    try {
      const r = await window.minihub.updater.check()
      setUpd(r)
    } catch (e) {
      setUpdErr(cleanErr(e))
    } finally {
      setChecking(false)
    }
  }

  const setupAsset = upd ? upd.assets.find((a) => /setup.*\.exe$/i.test(a.name)) ?? upd.assets.find((a) => /\.exe$/i.test(a.name)) : undefined

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className='w-[880px] max-w-[calc(100vw-64px)] sm:max-w-[880px]'>
        <DialogHeader>
          <DialogTitle className='text-base font-semibold'>设置</DialogTitle>
        </DialogHeader>

        <div className='flex h-[560px] min-h-0 overflow-hidden rounded-lg border border-border'>
          <nav className='flex w-[200px] shrink-0 flex-col border-r border-border bg-muted p-3'>
            <p className='px-3 pb-2 pt-1 text-[11px] font-medium tracking-wider text-muted-foreground'>设置</p>
            {NAV_ITEMS.map((item, index) => {
              const Icon = item.icon
              const active = item.key === tab
              return (
                <Button
                  key={item.key}
                  type='button'
                  variant='ghost'
                  onClick={() => setTab(item.key)}
                  className={cn(
                    'w-full justify-start gap-2 px-3 text-[13px] font-normal',
                    index > 0 && 'mt-1',
                    active ? 'bg-card font-medium text-foreground shadow-sm hover:bg-card' : 'text-muted-foreground hover:bg-card'
                  )}
                >
                  <Icon className='h-3.5 w-3.5' />
                  {item.label}
                </Button>
              )
            })}
          </nav>

          <div className='flex min-h-0 flex-1 flex-col overflow-y-auto p-6'>
            {tab === 'appearance' && (
              <div className='flex flex-col gap-7'>
                <SettingsSection title='主题' description='选择界面深浅色风格，修改后立即生效'>
                  <div className='grid grid-cols-3 gap-3'>
                    {THEME_OPTIONS.map((option) => {
                      const Icon = option.icon
                      const selected = theme === option.value
                      return (
                        <OptionCard
                          key={option.value}
                          selected={selected}
                          onSelect={() => onThemeChange(option.value)}
                          label={option.label}
                          description={option.description}
                        >
                          <Icon className={cn('h-4 w-4', selected ? 'text-primary' : 'text-muted-foreground')} />
                        </OptionCard>
                      )
                    })}
                  </div>
                </SettingsSection>

                <SettingsSection title='应用背景' description='选择窗口背景材质，半透明与玻璃需要系统支持'>
                  <div className='grid grid-cols-3 gap-3'>
                    {BG_OPTIONS.map((option) => {
                      const Icon = option.icon
                      const selected = bgStyle === option.value
                      return (
                        <OptionCard
                          key={option.value}
                          selected={selected}
                          onSelect={() => onBgStyle(option.value)}
                          label={option.label}
                          description={option.description}
                        >
                          <Icon className={cn('h-4 w-4', selected ? 'text-primary' : 'text-muted-foreground')} />
                        </OptionCard>
                      )
                    })}
                  </div>
                </SettingsSection>
              </div>
            )}

            {tab === 'agent' && (
              <div className='flex flex-col gap-4'>
                <div>
                  <h2 className='text-[14px] font-semibold'>Agent</h2>
                  <p className='mt-0.5 text-xs text-muted-foreground'>Agent 功能当前已停用</p>
                </div>
                <div className='flex items-start gap-3 rounded-xl border border-border px-4 py-4'>
                  <span className='flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[color:var(--chip-bg)] text-muted-foreground'>
                    <Bot className='h-[18px] w-[18px]' />
                  </span>
                  <div className='min-w-0 flex-1'>
                    <p className='text-[13px] font-medium'>Agent 已停用</p>
                    <p className='mt-1 text-[12px] leading-relaxed text-muted-foreground'>当前版本已停用 Minihub Agent：内置模型与自定义模型均不可用。</p>
                  </div>
                  <Badge variant='secondary' className='font-medium text-muted-foreground'>已停用</Badge>
                </div>
              </div>
            )}

            {tab === 'update' && (
              <div className='flex flex-col gap-5'>
                <SettingsSection title='检查更新' description='优先从自建更新源检查，也可打开发布页（GitHub：bondli/Minihub-EDA）手动下载'>
                  <div className='grid gap-2'>
                    <div className='flex flex-wrap items-center gap-3 text-[13px]'>
                      <span>当前版本 v{upd ? upd.current : '0.3.2'}</span>
                      <Button variant='outline' size='sm' disabled={checking} onClick={() => void checkUpd()}>
                        <RefreshCw className={checking ? 'animate-spin' : ''} />
                        {checking ? '检查中…' : '检查更新'}
                      </Button>
                      {upd && !upd.error && !upd.hasUpdate && <span className='text-muted-foreground'>已是最新版本</span>}
                    </div>
                    {updErr && <Alert variant='destructive'><AlertCircle /><span>检查失败：{updErr}</span></Alert>}
                    {upd && upd.error && !updErr && <Alert variant='destructive'><AlertCircle /><span>检查失败：{upd.error}（可手动打开发布页查看）</span></Alert>}
                    {upd && (upd.hasUpdate || upd.error) && (
                      <Button variant='outline' size='sm' className='w-fit' onClick={() => void window.minihub.updater.open(upd.url)}>打开发布页</Button>
                    )}
                    {upd && upd.hasUpdate && (
                      <div className='rounded-lg border border-border bg-background p-3 text-xs'>
                        <div className='font-medium text-primary'>发现新版本 v{upd.latest}{upd.publishedAt ? ' · ' + upd.publishedAt.slice(0, 10) : ''}（当前 v{upd.current}）</div>
                        {upd.notes && <pre className='mt-1 max-h-[160px] overflow-auto whitespace-pre-wrap font-sans text-xs leading-relaxed text-muted-foreground'>{upd.notes}</pre>}
                        <div className='mt-2 flex flex-wrap gap-2'>
                          {setupAsset && <Button size='sm' onClick={() => void window.minihub.updater.open(setupAsset.url)}>下载安装包（{setupAsset.name}）</Button>}
                          <Button variant='outline' size='sm' onClick={() => void window.minihub.updater.open(upd.url)}>打开发布页（Releases）</Button>
                        </div>
                      </div>
                    )}
                  </div>
                </SettingsSection>
              </div>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}