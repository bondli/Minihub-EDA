// 用途：根组件：登录门 → 首页/编辑器 路由；主题(默认浅色，可切深色)与背景(纯色/半透明/玻璃)状态 + 持久化 + 通知主进程。
import { useEffect, useState } from 'react'
import type { PcbDocument } from '@/types/pcb'
import type { SchDocument } from '@/types/sch'
import type { AuthUser } from '@/types/ipc'
import HomeView from '@/home/HomeView'
import EditorView from '@/editor/EditorView'
import LoginView from '@/auth/LoginView'
import { ensurePluginsLoaded } from '@/plugins/runtime'
import '@/styles/auth.css'

type View = { kind: 'home' } | { kind: 'editor'; id: string; doc: PcbDocument; sch: SchDocument }

export type BgStyle = 'black' | 'soft' | 'glass'

type Theme = 'dark' | 'light' | 'system'

export default function App(): JSX.Element {
  const [theme, setThemeState] = useState<Theme>(() => {
    const v = localStorage.getItem('minihub.theme')
    return v === 'dark' || v === 'light' || v === 'system' ? v : 'light'
  })
  const setTheme = (t: Theme): void => {
    setThemeState(t)
    localStorage.setItem('minihub.theme', t)
  }
  const [systemDark, setSystemDark] = useState<boolean>(() => window.matchMedia('(prefers-color-scheme: dark)').matches)
  const activeTheme: 'dark' | 'light' = theme === 'system' ? (systemDark ? 'dark' : 'light') : theme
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
    if (theme !== 'system') return
    const mq = window.matchMedia('(prefers-color-scheme: dark)')
    const onChange = (): void => setSystemDark(mq.matches)
    onChange()
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [theme])

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', activeTheme)
    try {
      void window.minihub.windowCtl.setThemeSource(theme)
    } catch {
      /* preload 未提供时忽略 */
    }
  }, [theme, activeTheme])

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

  // 登录后加载本机已启用的插件（注册插件工具/命令到运行时）
  useEffect(() => {
    if (user) void ensurePluginsLoaded()
  }, [user])

  useEffect(() => {
    return window.minihub.auth.onExpired(() => {
      setUser(null)
      setView({ kind: 'home' })
    })
  }, [])

  if (user === undefined) {
    return <div className="app-splash">Minihub EDA</div>
  }
  if (user === null) {
    return <LoginView onDone={(u) => setUser(u)} />
  }

  if (view.kind === 'home') {
    return (
      <>
        <HomeView
          theme={theme}
          onThemeChange={setTheme}
          bgStyle={bgStyle}
          onBgStyle={setBgStyle}
          onOpen={(id, doc, sch) => setView({ kind: 'editor', id, doc, sch })}
          user={user}
          onUserChange={(u) => setUser(u)}
          onLogout={() => {
            void window.minihub.auth.logout()
            setUser(null)
            setView({ kind: 'home' })
          }}
        />
      </>
    )
  }

  return <EditorView projectId={view.id} initialDoc={view.doc} initialSch={view.sch} theme={activeTheme} onBack={() => setView({ kind: 'home' })} />
}
