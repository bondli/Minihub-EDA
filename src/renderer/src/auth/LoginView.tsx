// 用途：登录/注册页（shadcn Card + Tabs + Input），调用 window.minihub.auth。
import { useState } from 'react'
import type { AuthUser } from '@/types/ipc'
import logo from '@/assets/logo.png'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { AlertCircle, Loader2, LogIn, UserPlus } from 'lucide-react'
import '@/styles/auth.css'

interface LoginViewProps {
  onDone: (u: AuthUser) => void
}

function cleanError(e: unknown): string {
  const s = e instanceof Error ? e.message : String(e)
  return s.replace(/^Error invoking remote method '[^']+':\s*(Error:\s*)?/, '')
}

export default function LoginView({ onDone }: LoginViewProps): JSX.Element {
  const [mode, setMode] = useState<'login' | 'register'>('login')
  const [name, setName] = useState('')
  const [pass, setPass] = useState('')
  const [pass2, setPass2] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)

  const submit = async (): Promise<void> => {
    setErr('')
    if (!name.trim()) {
      setErr('请输入用户名')
      return
    }
    if (pass.length < 6) {
      setErr('密码至少 6 位')
      return
    }
    if (mode === 'register' && pass !== pass2) {
      setErr('两次输入的密码不一致')
      return
    }
    setBusy(true)
    try {
      const u = mode === 'login' ? await window.minihub.auth.login(name.trim(), pass) : await window.minihub.auth.register(name.trim(), pass)
      onDone(u)
    } catch (e) {
      setErr(cleanError(e))
      setBusy(false)
    }
  }

  const enter = (e: React.KeyboardEvent<HTMLInputElement>): void => {
    if (e.key === 'Enter') void submit()
  }

  return (
    <div className='auth-page flex items-center justify-center px-4' style={{ height: '100vh', width: '100%' }}>
      <Card className='w-full max-w-[460px] shadow-2xl'>
        <CardHeader className='items-center gap-2.5 px-8 pb-2 pt-8 text-center'>
          <img className='brand-logo !h-14 !w-14 !rounded-2xl' src={logo} alt='Minihub EDA' />
          <CardTitle className='text-2xl'>Minihub EDA</CardTitle>
          <CardDescription>云端账户 · 登录后可在任意电脑上使用</CardDescription>
        </CardHeader>
        <CardContent className='space-y-4 px-8 pb-8 pt-2'>
          <Tabs
            value={mode}
            onValueChange={(v) => {
              setMode(v as 'login' | 'register')
              setErr('')
            }}
          >
            <TabsList className='grid h-10 w-full grid-cols-2'>
              <TabsTrigger value='login'>登录</TabsTrigger>
              <TabsTrigger value='register'>注册</TabsTrigger>
            </TabsList>
          </Tabs>

          <div className='grid gap-2'>
            <Label htmlFor='login-name' className='text-[13px]'>用户名</Label>
            <Input id='login-name' type='text' autoFocus className='h-10 text-[14px]' value={name} placeholder='2 - 24 个字符' onChange={(e) => setName(e.target.value)} onKeyDown={enter} />
          </div>
          <div className='grid gap-2'>
            <Label htmlFor='login-pass' className='text-[13px]'>密码</Label>
            <Input id='login-pass' type='password' className='h-10 text-[14px]' value={pass} placeholder='至少 6 位' onChange={(e) => setPass(e.target.value)} onKeyDown={enter} />
          </div>
          {mode === 'register' && (
            <div className='grid gap-2'>
              <Label htmlFor='login-pass2' className='text-[13px]'>确认密码</Label>
              <Input id='login-pass2' type='password' className='h-10 text-[14px]' value={pass2} placeholder='再输入一次' onChange={(e) => setPass2(e.target.value)} onKeyDown={enter} />
            </div>
          )}
          {err && (
            <div className='flex items-start gap-2 rounded-lg border border-[color:var(--danger)] px-3 py-2 text-xs text-[color:var(--danger)]'>
              <AlertCircle className='mt-0.5 h-3.5 w-3.5 shrink-0' />
              <span>{err}</span>
            </div>
          )}
          <Button className='w-full' size='lg' disabled={busy} onClick={() => void submit()}>
            {busy ? <Loader2 className='animate-spin' /> : mode === 'login' ? <LogIn /> : <UserPlus />}
            {busy ? '处理中…' : mode === 'login' ? '登录' : '注册并登录'}
          </Button>
          <div className='text-center text-[11.5px] leading-relaxed text-muted-foreground'>
            首次使用请点上面的「注册」创建账号
            <br />
            <button
              className='mt-1 text-[11.5px] text-muted-foreground underline-offset-4 transition-colors hover:text-primary hover:underline'
              onClick={() => {
                void window.minihub.auth.reset().then(() => {
                  setErr('')
                  setMode('register')
                  setPass('')
                  setPass2('')
                })
              }}
            >
              清除本机登录状态
            </button>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}