import type { AuthUser } from '@/types/ipc'
import logo from '@/assets/logo.png'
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
  const d = new Date(ts)
  const pad = (n: number): string => String(n).padStart(2, '0')
  return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes())
}

export default function AccountView({ user, onBack, onLogout, onToggleTheme, bgStyle, onBgStyle, theme }: AccountViewProps): JSX.Element {
  return (
    <div className="account-page">
      <div className="topbar">
        <button className="icon-btn" onClick={onBack} title="返回">←</button>
        <span className="brand"><img className="brand-logo" src={logo} alt="Minihub EDA" />Minihub EDA</span>
        <div className="spacer" />
        <select className="bg-select" value={bgStyle} onChange={(e) => onBgStyle(e.target.value as 'black' | 'soft' | 'glass')} title="窗口背景样式">
          <option value="black">背景 · 原版黑</option>
          <option value="soft">背景 · 半透明</option>
          <option value="glass">背景 · 高透明</option>
        </select>
        <button className="btn ghost" onClick={onToggleTheme}>{theme === 'dark' ? '浅色' : '深色'}</button>
      </div>
      <div className="account-main">
        <div className="account-card">
          <div className="account-avatar">{user.name.slice(0, 1).toUpperCase()}</div>
          <div className="account-name">{user.name}</div>
          <div className="account-tag">本机账户 · 离线模式</div>
          <div className="account-rows">
            <div className="account-row"><span>注册时间</span><b>{fmtDate(user.createdAt)}</b></div>
            <div className="account-row"><span>存储位置</span><b>本机应用数据目录</b></div>
            <div className="account-row"><span>云端同步</span><b>尚未接入（服务器上线后开放）</b></div>
          </div>
          <button className="btn danger account-logout" onClick={onLogout}>退出登录</button>
        </div>
      </div>
    </div>
  )
}
