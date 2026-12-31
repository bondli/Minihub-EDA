// 用途：「我的」弹窗（首页左下角「我的」进入）：左侧导航，右侧账号信息 / 修改名称 / 修改密码。
import { useEffect, useState } from 'react'
import type { AuthUser } from '@/types/ipc'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Alert } from '@/components/ui/alert'
import ConfirmDialog from '@/components/ui/confirm-dialog'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { User, Pencil, KeyRound, LogOut, AlertCircle, CheckCircle2 } from 'lucide-react'
import { cn } from '@/lib/utils'

type AccountTabKey = 'profile' | 'name' | 'password'

interface AccountDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  user: AuthUser
  onUserChange: (u: AuthUser) => void
  onLogout: () => void
}

const NAV_ITEMS: { key: AccountTabKey; label: string; icon: typeof User }[] = [
  { key: 'profile', label: '账号信息', icon: User },
  { key: 'name', label: '修改名称', icon: Pencil },
  { key: 'password', label: '修改密码', icon: KeyRound }
]

function fmtDate(ts: number): string {
  if (!ts) return '—'
  const d = new Date(ts)
  const pad = (n: number): string => String(n).padStart(2, '0')
  return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes())
}

function cleanErr(e: unknown): string {
  const s = e instanceof Error ? e.message : String(e)
  return s.replace(/^Error invoking remote method '[^']+':\s*(Error:\s*)?/, '')
}

export default function AccountDialog({ open, onOpenChange, user, onUserChange, onLogout }: AccountDialogProps): JSX.Element {
  const [tab, setTab] = useState<AccountTabKey>('profile')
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
  const [logoutOpen, setLogoutOpen] = useState(false)

  useEffect(() => {
    if (!open) return
    setNewName(user.name)
    setNameErr('')
    setNameMsg('')
    setPwErr('')
    setPwMsg('')
    setOldPw('')
    setNewPw('')
    setNewPw2('')
  }, [open, user.name])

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

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className='w-[820px] max-w-[calc(100vw-64px)] sm:max-w-[820px]'>
          <DialogHeader>
            <DialogTitle className='text-base font-semibold'>我的</DialogTitle>
          </DialogHeader>

          <div className='flex h-[520px] min-h-0 overflow-hidden rounded-lg border border-border'>
            <nav className='flex w-[200px] shrink-0 flex-col border-r border-border bg-muted p-3'>
              <p className='px-3 pb-2 pt-1 text-[11px] font-medium tracking-wider text-muted-foreground'>账号</p>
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
              <div className='flex-1' />
              <Button
                type='button'
                variant='ghost'
                onClick={() => setLogoutOpen(true)}
                className='w-full justify-start gap-2 px-3 text-[13px] font-normal text-destructive hover:bg-[rgba(229,96,107,0.10)] hover:text-destructive'
              >
                <LogOut className='h-3.5 w-3.5' />
                退出登录
              </Button>
            </nav>

            <div className='flex min-h-0 flex-1 flex-col overflow-y-auto p-6'>
              {tab === 'profile' && (
                <div className='flex flex-col gap-5'>
                  <div className='flex items-center gap-4'>
                    <div className='grid h-16 w-16 shrink-0 place-items-center rounded-full bg-gradient-to-br from-[var(--accent)] to-[#14b8a6] text-2xl font-bold text-white shadow-lg'>
                      {user.name.slice(0, 1).toUpperCase()}
                    </div>
                    <div>
                      <div className='text-lg font-semibold leading-tight'>{user.name}</div>
                      <div className='mt-1.5 inline-flex items-center rounded-md border border-transparent bg-secondary px-2 py-0.5 text-[11px] font-medium text-secondary-foreground'>云端账户 · 已登录</div>
                    </div>
                  </div>

                  <div className='rounded-lg border border-border text-[13px]'>
                    {([
                      ['注册时间', fmtDate(user.createdAt)],
                      ['存储位置', '云端账号库（Minihub 服务器）'],
                      ['账号同步', '已启用（可跨设备登录）'],
                      ['Agent 模型服务', '在「设置 → Agent 模型」配置']
                    ] as [string, string][]).map(([label, value]) => (
                      <div key={label} className='flex items-center justify-between gap-3 border-b border-border px-4 py-2.5 last:border-b-0'>
                        <span className='text-muted-foreground'>{label}</span>
                        <span className='text-right font-medium'>{value}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {tab === 'name' && (
                <div className='flex flex-col gap-5'>
                  <div>
                    <h3 className='text-[14px] font-semibold'>修改名称</h3>
                    <p className='mt-0.5 text-xs text-muted-foreground'>当前名称：{user.name}</p>
                  </div>
                  <div className='grid gap-2'>
                    <Label htmlFor='account-name'>新名称（2-24 个字符）</Label>
                    <div className='flex gap-2'>
                      <Input
                        id='account-name'
                        value={newName}
                        placeholder='输入新的用户名'
                        onChange={(e) => setNewName(e.target.value)}
                        onKeyDown={(e) => { if (e.key === 'Enter') void changeName() }}
                      />
                      <Button variant='outline' disabled={busyName} onClick={() => void changeName()}>{busyName ? '保存中…' : '保存名称'}</Button>
                    </div>
                    {nameErr && <Alert variant='destructive'><AlertCircle /><span>{nameErr}</span></Alert>}
                    {nameMsg && <Alert variant='success'><CheckCircle2 /><span>{nameMsg}</span></Alert>}
                  </div>
                </div>
              )}

              {tab === 'password' && (
                <div className='flex flex-col gap-5'>
                  <div>
                    <h3 className='text-[14px] font-semibold'>修改密码</h3>
                    <p className='mt-0.5 text-xs text-muted-foreground'>修改后其它设备上的登录会失效</p>
                  </div>
                  <div className='grid gap-2'>
                    <Label htmlFor='account-oldpw'>原密码</Label>
                    <Input id='account-oldpw' type='password' value={oldPw} placeholder='请输入原密码' onChange={(e) => setOldPw(e.target.value)} />
                    <Label htmlFor='account-newpw'>新密码</Label>
                    <Input id='account-newpw' type='password' value={newPw} placeholder='新密码（至少 6 位）' onChange={(e) => setNewPw(e.target.value)} />
                    <Label htmlFor='account-newpw2'>确认新密码</Label>
                    <Input id='account-newpw2' type='password' value={newPw2} placeholder='再输入一次新密码' onChange={(e) => setNewPw2(e.target.value)} />
                    <div className='flex justify-end pt-1'>
                      <Button variant='outline' disabled={busyPw} onClick={() => void changePw()}>{busyPw ? '修改中…' : '修改密码'}</Button>
                    </div>
                    {pwErr && <Alert variant='destructive'><AlertCircle /><span>{pwErr}</span></Alert>}
                    {pwMsg && <Alert variant='success'><CheckCircle2 /><span>{pwMsg}</span></Alert>}
                  </div>
                </div>
              )}
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={logoutOpen}
        onOpenChange={setLogoutOpen}
        title='退出登录'
        description='确定退出当前账号？退出后需要重新输入用户名和密码。'
        confirmText='退出登录'
        destructive
        onConfirm={() => {
          setLogoutOpen(false)
          onOpenChange(false)
          onLogout()
        }}
      />
    </>
  )
}
