// 用途：根组件：登录门 → 首页/编辑器/我的 路由；主题(默认浅色，可切深色)与背景(纯色/半透明/玻璃)状态 + 持久化 + 通知主进程。
import { useEffect, useState } from 'react'
import type { PcbDocument } from '@/types/pcb'
import type { SchDocument } from '@/types/sch'
import type { AuthUser } from '@/types/ipc'
import HomeView from '@/home/HomeView'
import EditorView from '@/editor/EditorView'
import LoginView from '@/auth/LoginView'
import AccountView from '@/auth/AccountView'
import '@/styles/auth.css'

type View = { kind: 'home' } | { kind: 'editor'; id: string; doc: PcbDocument; sch: SchDocument } | { kind: 'account' }

export type BgStyle = 'black' | 'soft' | 'glass'

export default function App(): JSX.Element {
  const [theme, setTheme] = useState<'dark' | 'light'>('light')
  const [bgStyle, setBgStyleState] = useState<BgStyle>(() => {
    const v = localStorage.getItem('minihub.bg')
    return v === 'soft' || v === 'glass' ? v : 'black'
  })
  const setBgStyle = (v: BgStyle): void => {
    setBgStyleState(v)
    localStorage.setItem('minihub.bg', v)
  }
  const [view, setView] = useState<View>({ kind: 'home' })
  const [user, setUser] = useState<AuthUser | null | undefined>(undefined)

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme)
    try {
      void window.minihub.windowCtl.setThemeSource(theme)
    } catch {
      /* preload 未提供时忽略 */
    }
  }, [theme])

  useEffect(() => {
    document.documentElement.setAttribute('data-bg', bgStyle)
    const material = bgStyle === 'black' ? 'none' : 'acrylic'
    try {
      void window.minihub.windowCtl.setBgMaterial(material)
    } catch {
      /* preload 未提供时忽略 */
    }
  }, [bgStyle])

  useEffect(() => {
    window.minihub.auth
      .current()
      .then((u) => setUser(u))
      .catch(() => setUser(null))
  }, [])

  if (user === undefined) {
    return <div className="app-splash">Minihub EDA</div>
  }
  if (user === null) {
    return <LoginView onDone={(u) => setUser(u)} />
  }

  const toggleTheme = (): void => setTheme(theme === 'dark' ? 'light' : 'dark')

  if (view.kind === 'account') {
    return (
      <AccountView
        user={user}
        theme={theme}
        bgStyle={bgStyle}
        onBgStyle={setBgStyle}
        onToggleTheme={toggleTheme}
        onBack={() => setView({ kind: 'home' })}
        onLogout={() => {
          void window.minihub.auth.logout()
          setUser(null)
          setView({ kind: 'home' })
        }}
      />
    )
  }

  if (view.kind === 'home') {
    return (
      <HomeView
        theme={theme}
        bgStyle={bgStyle}
        onBgStyle={setBgStyle}
        onToggleTheme={toggleTheme}
        onOpen={(id, doc, sch) => setView({ kind: 'editor', id, doc, sch })}
        user={user}
        onAccount={() => setView({ kind: 'account' })}
        onUserChange={(u) => setUser(u)}
      />
    )
  }

  return <EditorView projectId={view.id} initialDoc={view.doc} initialSch={view.sch} theme={theme} onBack={() => setView({ kind: 'home' })} />
}