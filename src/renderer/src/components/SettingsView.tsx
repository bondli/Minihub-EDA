// 用途：全屏「设置」页（首页左侧栏「设置」进入）：外观（主题/背景）+ Agent 模型服务 + 账号（改名字 / 改密码）。
import { useEffect, useState } from 'react'
import type { AuthUser, UpdateInfo } from '@/types/ipc'
import { loadAgentConfig, saveAgentConfig } from '@/agent/llm'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Separator } from '@/components/ui/separator'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { ArrowLeft, Moon, Settings, Sun } from 'lucide-react'

interface SettingsViewProps {
  onClose: () => void
  theme: 'dark' | 'light'
  onToggleTheme: () => void
  bgStyle: 'black' | 'soft' | 'glass'
  onBgStyle: (v: 'black' | 'soft' | 'glass') => void
  user: AuthUser
  onUserChange: (u: AuthUser) => void
}

function cleanErr(e: unknown): string {
  const s = e instanceof Error ? e.message : String(e)
  return s.replace(/^Error invoking remote method '[^']+':\s*(Error:\s*)?/, '')
}

export default function SettingsView({ onClose, theme, onToggleTheme, bgStyle, onBgStyle, user, onUserChange }: SettingsViewProps): JSX.Element {
  const [draft, setDraft] = useState(() => loadAgentConfig())
  const [newName, setNewName] = useState(user.name)
  const [nameErr, setNameErr] = useState('')
  const [nameMsg, setNameMsg] = useState('')
  const [busyName, setBusyName] = useState(false)
  const [oldPw, setOldPw] = useState('')
  const [newPw, setNewPw] = useState('')
  const [newPw2, setNewPw2] = useState('')
  const [pwErr, setPwErr] = useState('')
  const [pwMsg, setPwMsg] = useState('')
  const [busyPw, setBusyPw] = useState(false)
  const [upd, setUpd] = useState<UpdateInfo | null>(null)
  const [updErr, setUpdErr] = useState('')
  const [checking, setChecking] = useState(false)

  useEffect(() => {
    setDraft(loadAgentConfig())
    setNewName(user.name)
  }, [user.name])

  const changeName = async (): Promise<void> => {
    setNameErr('')
    setNameMsg('')
    const n = newName.trim()
    if (n === user.name) {
      setNameErr('名字没有变化')
      return
    }
    if (n.length < 2 || n.length > 24) {
      setNameErr('用户名长度需为 2-24 个字符')
      return
    }
    setBusyName(true)
    try {
      const u = await window.minihub.auth.changeName(n)
      onUserChange(u)
      setNameMsg('已改名为「' + u.name + '」')
    } catch (e) {
      setNameErr(cleanErr(e))
    } finally {
      setBusyName(false)
    }
  }

  const changePw = async (): Promise<void> => {
    setPwErr('')
    setPwMsg('')
    if (!oldPw) {
      setPwErr('请输入原密码')
      return
    }
    if (newPw.length < 6) {
      setPwErr('新密码至少 6 位')
      return
    }
    if (newPw !== newPw2) {
      setPwErr('两次输入的新密码不一致')
      return
    }
    setBusyPw(true)
    try {
      await window.minihub.auth.changePassword(oldPw, newPw)
      setPwMsg('密码已修改（其它设备上的登录已失效）')
      setOldPw('')
      setNewPw('')
      setNewPw2('')
    } catch (e) {
      setPwErr(cleanErr(e))
    } finally {
      setBusyPw(false)
    }
  }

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
    <div className='fixed inset-0 z-50 flex flex-col bg-[var(--bg)]'>
      <div className='topbar flex items-center gap-2 px-5 py-3'>
        <Button variant='ghost' size='icon' onClick={onClose} title='返回'><ArrowLeft className='h-4 w-4' /></Button>
        <span className='flex items-center gap-2 text-sm font-semibold tracking-wide'><Settings className='h-4 w-4' />设置</span>
        <div className='flex-1' />
        <span className='text-xs text-muted-foreground'>{user.name}</span>
      </div>
      <div className='flex-1 overflow-y-auto px-6 py-6'>
        <div className='mx-auto grid w-full max-w-2xl gap-6'>
          <div className='grid gap-2'>
            <div className='text-[13px] font-medium text-muted-foreground'>外观</div>
            <div className='flex items-center justify-between gap-3 text-[13px]'>
              <span>主题</span>
              <Button variant='outline' size='sm' onClick={onToggleTheme}>{theme === 'dark' ? <Sun /> : <Moon />}{theme === 'dark' ? '深色 · 点击切浅色' : '浅色 · 点击切深色'}</Button>
            </div>
            <div className='flex items-center justify-between gap-3 text-[13px]'>
              <span>窗口背景</span>
              <Select value={bgStyle} onValueChange={(v) => onBgStyle(v as 'black' | 'soft' | 'glass')}>
                <SelectTrigger className='h-8 w-[160px] text-xs'><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value='black'>背景 · 纯色</SelectItem>
                  <SelectItem value='soft'>背景 · 半透明</SelectItem>
                  <SelectItem value='glass'>背景 · 玻璃</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <Separator />
          <div className='grid gap-2'>
            <div className='text-[13px] font-medium text-muted-foreground'>Agent 模型服务</div>
            <Label htmlFor='set-baseurl'>服务地址（OpenAI 兼容）</Label>
            <Input id='set-baseurl' placeholder='https://davebella.top/minihub-agent/v1' value={draft.baseUrl} onChange={(e) => setDraft({ ...draft, baseUrl: e.target.value })} />
            <Label htmlFor='set-model'>模型名</Label>
            <Input id='set-model' placeholder='minihub-agent' value={draft.model} onChange={(e) => setDraft({ ...draft, model: e.target.value })} />
            <Label htmlFor='set-apikey'>API Key / 访问口令（你自己的）</Label>
            <Input id='set-apikey' type='password' placeholder='留空 = 用你登录账号的 token 调本服务器；填了就用你这个 Key' value={draft.apiKey} onChange={(e) => setDraft({ ...draft, apiKey: e.target.value })} />
            <p className='text-[11.5px] leading-relaxed text-muted-foreground'>不再内置任何公共令牌：填你自己的 API Key（可直连 DeepSeek 等 OpenAI 兼容服务），或留空用本账号登录 token 调 Minihub 服务器。地址留空则用编辑器内置指令模式。</p>
            <div className='flex justify-end gap-2'>
              <Button variant='outline' size='sm' onClick={() => setDraft(loadAgentConfig())}>还原</Button>
              <Button size='sm' onClick={() => { saveAgentConfig({ baseUrl: draft.baseUrl.trim(), apiKey: draft.apiKey, model: draft.model.trim() }); onClose() }}>保存模型设置</Button>
            </div>
          </div>
          <Separator />
          <div className='grid gap-2'>
            <div className='text-[13px] font-medium text-muted-foreground'>账号 · 改名字</div>
            <div className='flex gap-2'>
              <Input value={newName} placeholder='新的用户名（2-24 字符）' onChange={(e) => setNewName(e.target.value)} />
              <Button variant='outline' disabled={busyName} onClick={() => void changeName()}>{busyName ? '保存中…' : '改名'}</Button>
            </div>
            {nameErr && <div className='text-[12px] text-destructive'>{nameErr}</div>}
            {nameMsg && <div className='text-[12px] text-primary'>{nameMsg}</div>}
          </div>
          <Separator />
          <div className='grid gap-2'>
            <div className='text-[13px] font-medium text-muted-foreground'>账号 · 改密码</div>
            <Input type='password' value={oldPw} placeholder='原密码' onChange={(e) => setOldPw(e.target.value)} />
            <Input type='password' value={newPw} placeholder='新密码（至少 6 位）' onChange={(e) => setNewPw(e.target.value)} />
            <Input type='password' value={newPw2} placeholder='再输入一次新密码' onChange={(e) => setNewPw2(e.target.value)} />
            <div className='flex justify-end'>
              <Button variant='outline' disabled={busyPw} onClick={() => void changePw()}>{busyPw ? '修改中…' : '修改密码'}</Button>
            </div>
            {pwErr && <div className='text-[12px] text-destructive'>{pwErr}</div>}
            {pwMsg && <div className='text-[12px] text-primary'>{pwMsg}</div>}
          </div>
          <Separator />
          <div className='grid gap-2'>
            <div className='text-[13px] font-medium text-muted-foreground'>更新（GitHub Releases：bondli/Minihub-EDA）</div>
            <div className='flex flex-wrap items-center gap-3 text-[13px]'>
              <span>当前版本 v{upd ? upd.current : '0.2.1'}</span>
              <Button variant='outline' size='sm' disabled={checking} onClick={() => void checkUpd()}>{checking ? '检查中…' : '检查更新'}</Button>
              {upd && !upd.error && !upd.hasUpdate && <span className='text-muted-foreground'>已是最新版本</span>}
            </div>
            {updErr && <div className='text-[12px] text-destructive'>检查失败：{updErr}</div>}
            {upd && upd.error && !updErr && <div className='text-[12px] text-destructive'>检查失败：{upd.error}（可手动打开发布页查看）</div>}
            {upd && (upd.hasUpdate || upd.error) && (
              <Button variant='outline' size='sm' className='w-fit' onClick={() => void window.minihub.updater.open(upd.url)}>打开发布页</Button>
            )}
            {upd && upd.hasUpdate && (
              <div className='rounded-lg border border-border p-3 text-[12.5px]'>
                <div className='font-medium text-primary'>发现新版本 v{upd.latest}{upd.publishedAt ? ' · ' + upd.publishedAt.slice(0, 10) : ''}（当前 v{upd.current}）</div>
                {upd.notes && <pre className='mt-1 max-h-[160px] overflow-auto whitespace-pre-wrap font-sans text-[12px] leading-relaxed text-muted-foreground'>{upd.notes}</pre>}
                <div className='mt-2 flex flex-wrap gap-2'>
                  {setupAsset && <Button size='sm' onClick={() => void window.minihub.updater.open(setupAsset.url)}>下载安装包（{setupAsset.name}）</Button>}
                  <Button variant='outline' size='sm' onClick={() => void window.minihub.updater.open(upd.url)}>打开发布页（Releases）</Button>
                </div>
              </div>
            )}
          </div>
          <div className='text-[11.5px] text-muted-foreground'>Minihub EDA v{upd ? upd.current : '0.2.1'} · 账号与项目广场服务器：davebella.top/minihub-agent</div>
        </div>
      </div>
    </div>
  )
}