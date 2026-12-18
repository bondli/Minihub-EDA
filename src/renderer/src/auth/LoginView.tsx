import { useState } from 'react'
import type { AuthUser } from '@/types/ipc'
import logo from '@/assets/logo.png'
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

  return (
    <div className="auth-page">
      <div className="auth-card">
        <div className="auth-brand">
          <img className="brand-logo" src={logo} alt="Minihub EDA" />
          <span>Minihub EDA</span>
        </div>
        <div className="auth-title">{mode === 'login' ? '登录' : '注册账户'}</div>
        <div className="auth-sub">本机离线账户 · 账号数据只保存在这台电脑上</div>

        <div className="auth-tabs">
          <button className={mode === 'login' ? 'on' : ''} onClick={() => { setMode('login'); setErr('') }}>登录</button>
          <button className={mode === 'register' ? 'on' : ''} onClick={() => { setMode('register'); setErr('') }}>注册</button>
        </div>

        <div className="auth-form">
          <div className="field">
            <label>用户名</label>
            <input type="text" value={name} placeholder="2 - 24 个字符" autoFocus onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && void submit()} />
          </div>
          <div className="field">
            <label>密码</label>
            <input type="password" value={pass} placeholder="至少 6 位" onChange={(e) => setPass(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && void submit()} />
          </div>
          {mode === 'register' && (
            <div className="field">
              <label>确认密码</label>
              <input type="password" value={pass2} placeholder="再输入一次" onChange={(e) => setPass2(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && void submit()} />
            </div>
          )}
          {err && <div className="auth-error">{err}</div>}
          <button className="btn primary auth-submit" disabled={busy} onClick={() => void submit()}>
            {busy ? '处理中…' : mode === 'login' ? '登录' : '注册并登录'}
          </button>
        </div>

        <div className="auth-foot">
          本机账户 · 首次使用请点上面的「注册」
          <br />
          <button className="auth-link" onClick={() => { void window.minihub.auth.reset().then(() => { setErr(''); setMode('register'); setPass(''); setPass2('') }) }}>
            清空本机账户（忘记密码时使用）
          </button>
        </div>
      </div>
    </div>
  )
}
