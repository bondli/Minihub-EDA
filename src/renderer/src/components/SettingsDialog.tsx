// 用途：设置弹窗（首页左侧栏「设置」进入）：左侧导航，右侧内容（外观 / Agent 模型 / 应用更新）。
// 主题与应用背景的唯一入口。
import { useEffect, useState } from 'react'
import type { UpdateInfo } from '@/types/ipc'
import { loadAgentConfig, saveAgentConfig, probeModels } from '@/agent/llm'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Alert } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Switch } from '@/components/ui/switch'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import OptionCard from '@/components/ui/option-card'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Palette, Bot, RefreshCw, Sun, Moon, Monitor, Square, Layers, Sparkles, AlertCircle, CheckCircle2, Info } from 'lucide-react'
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
  { key: 'agent', label: 'Agent 模型', icon: Bot },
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
  const [draft, setDraft] = useState(() => loadAgentConfig())
  const [agentMsg, setAgentMsg] = useState('')
  const [agentErr, setAgentErr] = useState('')
  const [probing, setProbing] = useState(false)
  const [probeErr, setProbeErr] = useState('')
  const [upd, setUpd] = useState<UpdateInfo | null>(null)
  const [updErr, setUpdErr] = useState('')
  const [checking, setChecking] = useState(false)

  useEffect(() => {
    if (!open) return
    setDraft(loadAgentConfig())
    setAgentMsg('')
    setAgentErr('')
    setProbeErr('')
    setProbing(false)
  }, [open])

  const detectModels = async (): Promise<void> => {
    if (!draft.baseUrl.trim()) {
      setProbeErr('请先填写 Base URL')
      return
    }
    setProbing(true)
    setProbeErr('')
    setAgentMsg('')
    setAgentErr('')
    try {
      const list = await probeModels(draft.baseUrl, draft.apiKey)
      setDraft((prev) => ({ ...prev, models: list, model: list.includes(prev.model.trim()) ? prev.model.trim() : list[0] }))
    } catch (e) {
      setProbeErr(e instanceof Error ? e.message : String(e))
    } finally {
      setProbing(false)
    }
  }

  const saveAgent = (): void => {
    if (draft.enabled && (!draft.baseUrl.trim() || !draft.model.trim())) {
      setAgentMsg('')
      setAgentErr('启用自定义模型后，需要填写 Base URL 并探测选择一个默认模型')
      return
    }
    const c = {
      enabled: draft.enabled,
      baseUrl: draft.baseUrl.trim(),
      apiKey: draft.apiKey.trim(),
      model: draft.model.trim(),
      models: draft.models ?? []
    }
    saveAgentConfig(c)
    setDraft(c)
    setAgentErr('')
    setProbeErr('')
    setAgentMsg(c.enabled ? '自定义模型设置已保存' : '已保存，当前使用内置模型')
  }

  const modelOptions = Array.from(new Set([...(draft.models ?? []), ...(draft.model.trim() ? [draft.model.trim()] : [])]))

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
                  <h2 className='text-[14px] font-semibold'>模型</h2>
                  <p className='mt-0.5 text-xs text-muted-foreground'>默认使用 Minihub 托管内置模型（按 token 自动扣积分）；开启开关后可接入你自己的模型（不扣积分）</p>
                </div>

                <div className='flex items-center gap-3 rounded-xl border border-border px-4 py-3'>
                  <span className='flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[color:var(--accent-soft)] text-primary'>
                    <Sparkles className='h-[18px] w-[18px]' />
                  </span>
                  <div className='min-w-0 flex-1'>
                    <p className='text-[13px] font-medium'>内置模型</p>
                    <p className='mt-0.5 text-[11.5px] text-muted-foreground'>Minihub 托管模型 · 按 token 自动扣积分（1 积分 / 5,000 tokens）</p>
                  </div>
                  <Badge variant={!draft.enabled ? 'default' : 'secondary'} className={cn('font-medium', draft.enabled && 'text-muted-foreground')}>{!draft.enabled ? '当前使用' : '未使用'}</Badge>
                </div>

                <div className='rounded-xl border border-border'>
                  <div className='flex items-center gap-3 border-b border-border px-4 py-3'>
                    <span className={cn('flex h-9 w-9 shrink-0 items-center justify-center rounded-lg', draft.enabled ? 'bg-[color:var(--accent-soft)] text-primary' : 'bg-[color:var(--chip-bg)] text-muted-foreground')}>
                      <Bot className='h-[18px] w-[18px]' />
                    </span>
                    <div className='min-w-0 flex-1'>
                      <p className='text-[13px] font-medium'>自定义模型 <span className='ml-1 text-[11px] font-normal text-muted-foreground'>不消耗积分</span></p>
                      <p className='mt-0.5 truncate text-[11.5px] text-muted-foreground'>{draft.enabled ? (draft.baseUrl.trim() || '未填写 Base URL') : '已关闭 · 当前使用内置模型'}</p>
                    </div>
                    <Badge variant='secondary' className={cn('font-medium', draft.enabled ? 'text-[color:var(--ok)]' : 'text-muted-foreground')}>{draft.enabled ? '已启用' : '已停用'}</Badge>
                    <Switch
                      checked={draft.enabled}
                      aria-label='启用自定义模型'
                      onCheckedChange={(checked) => { setDraft({ ...draft, enabled: checked }); setAgentMsg(''); setAgentErr('') }}
                    />
                  </div>

                  <div className={cn('grid grid-cols-2 gap-4 p-4 transition-opacity', !draft.enabled && 'opacity-55')}>
                    <div className='grid content-start gap-1.5'>
                      <Label htmlFor='set-apikey'>API Key</Label>
                      <Input id='set-apikey' type='password' placeholder='sk-...' disabled={!draft.enabled} value={draft.apiKey} onChange={(e) => setDraft({ ...draft, apiKey: e.target.value })} />
                    </div>
                    <div className='grid content-start gap-1.5'>
                      <Label htmlFor='set-baseurl'>Base URL</Label>
                      <Input
                        id='set-baseurl'
                        placeholder='https://api.deepseek.com'
                        disabled={!draft.enabled}
                        value={draft.baseUrl}
                        onChange={(e) => { setDraft({ ...draft, baseUrl: e.target.value, models: [] }); setProbeErr(''); setAgentMsg(''); setAgentErr('') }}
                      />
                    </div>
                    <div className='col-span-2 grid gap-1.5'>
                      <div className='flex items-center justify-between gap-2'>
                        <Label htmlFor='set-model'>默认模型</Label>
                        <Button
                          variant='outline'
                          size='sm'
                          className='h-7 px-2 text-xs'
                          disabled={!draft.enabled || probing || !draft.baseUrl.trim()}
                          onClick={() => void detectModels()}
                        >
                          <RefreshCw className={cn('h-3.5 w-3.5', probing && 'animate-spin')} />
                          {probing ? '正在探测…' : '探测可用模型'}
                        </Button>
                      </div>
                      <Select
                        value={draft.model}
                        onValueChange={(v) => { setDraft({ ...draft, model: v }); setAgentMsg(''); setAgentErr('') }}
                        disabled={!draft.enabled || probing}
                      >
                        <SelectTrigger id='set-model'><SelectValue placeholder={probing ? '正在探测可用模型…' : '填写 Base URL 后点击「探测可用模型」'} /></SelectTrigger>
                        <SelectContent>
                          {modelOptions.map((id) => (
                            <SelectItem key={id} value={id}>{id}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <p className='text-[11px] text-muted-foreground'>
                        {probing
                          ? '正在请求 Base URL + /models 获取可用模型…'
                          : (draft.models && draft.models.length > 0)
                            ? '已探测到 ' + draft.models.length + ' 个可用模型，请选择一个作为默认模型'
                            : '填写 Base URL 与 API Key 后点击「探测可用模型」，从列表中选一个作为默认模型'}
                      </p>
                    </div>
                  </div>

                  <div className='flex items-center justify-between gap-3 border-t border-border px-4 py-2.5'>
                    <p className='min-w-0 truncate text-[11.5px] text-muted-foreground'>设置仅保存在本机；API Key 留空时使用登录账号 token 探测与调用 Minihub 服务器</p>
                    <div className='flex shrink-0 items-center gap-2'>
                      <Button variant='outline' size='sm' disabled={!draft.enabled} onClick={() => { setDraft(loadAgentConfig()); setAgentMsg(''); setAgentErr(''); setProbeErr('') }}>还原</Button>
                      <Button size='sm' disabled={!draft.enabled} onClick={saveAgent}>保存设置</Button>
                    </div>
                  </div>
                </div>

                {probeErr && <Alert variant='destructive'><AlertCircle /><span>{probeErr}</span></Alert>}
                {agentErr && <Alert variant='destructive'><AlertCircle /><span>{agentErr}</span></Alert>}
                {agentMsg && <Alert variant='success'><CheckCircle2 /><span>{agentMsg}</span></Alert>}

                <div className='flex items-start gap-2 rounded-lg border border-dashed border-border px-3 py-2.5'>
                  <Info className='mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground' />
                  <p className='text-[11.5px] leading-relaxed text-muted-foreground'>
                    探测请求发往 <code className='rounded bg-[color:var(--accent-soft)] px-1 py-0.5 font-mono text-[11px] text-primary'>Base URL + /models</code>，对话请求发往 <code className='rounded bg-[color:var(--accent-soft)] px-1 py-0.5 font-mono text-[11px] text-primary'>Base URL + /chat/completions</code>；关闭开关或未填写完整时，Agent 自动使用内置模型。
                  </p>
                </div>
              </div>
            )}

            {tab === 'update' && (
              <div className='flex flex-col gap-5'>
                <SettingsSection title='检查更新' description='优先从自建更新源检查，也可打开发布页（GitHub：bondli/Minihub-EDA）手动下载'>
                  <div className='grid gap-2'>
                    <div className='flex flex-wrap items-center gap-3 text-[13px]'>
                      <span>当前版本 v{upd ? upd.current : '0.3.0'}</span>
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
