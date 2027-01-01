// 用途：Electron 主进程入口：创建窗口、设置 Win11 背景材质(亚克力/无)、跟随主题(nativeTheme)、注册项目/文件/认证/窗口 IPC。
import { app, BrowserWindow, dialog, ipcMain, nativeTheme, shell } from 'electron'
import { join } from 'path'
import { existsSync, readFileSync, writeFileSync } from 'fs'
import { dataDir } from './dataDir'
import { registerProjectIpc } from './projects'
import { registerFileIpc } from './files'
import { registerAuthIpc } from './auth'
import { registerChatIpc } from './chat'
import { registerPointsIpc } from './points'
import { registerShowcaseIpc } from './showcase'
import { registerLibraryIpc } from './library'
import { registerPluginIpc } from './plugins'
import { initUpdater } from './updater'

// 部分 Windows 机器上，杀软/输入法/其他 Electron 应用注入的 DLL 会触发
// Chromium 渲染进程代码完整性检查，导致启动即 STATUS_BREAKPOINT 崩溃。
app.commandLine.appendSwitch('disable-features', 'RendererCodeIntegrity')

type ThemePref = 'dark' | 'light' | 'system'

function readUiPrefs(): { theme?: ThemePref } {
  try {
    const raw = JSON.parse(readFileSync(join(dataDir(), 'ui-prefs.json'), 'utf8'))
    return raw && typeof raw === 'object' ? raw : {}
  } catch {
    return {}
  }
}

function writeUiPrefs(patch: Record<string, unknown>): void {
  try {
    writeFileSync(join(dataDir(), 'ui-prefs.json'), JSON.stringify({ ...readUiPrefs(), ...patch }, null, 2), 'utf8')
  } catch {
    /* 写失败时只影响下次启动的默认背景 */
  }
}

function resolveThemePref(value: unknown): ThemePref {
  return value === 'dark' || value === 'light' || value === 'system' ? value : 'light'
}

function startupBackground(theme: ThemePref): string {
  const dark = theme === 'dark' || (theme === 'system' && nativeTheme.shouldUseDarkColors)
  return dark ? '#0f1115' : '#f5f6f8'
}

function createWindow(): void {
  const devIcon = join(__dirname, '../../build/icon.png')
  const iconPath = app.isPackaged ? join(process.resourcesPath, 'icon.png') : devIcon
  const theme = resolveThemePref(readUiPrefs().theme)
  nativeTheme.themeSource = theme
  const win = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 1024,
    minHeight: 640,
    show: false,
    autoHideMenuBar: true,
    backgroundColor: startupBackground(theme),
    title: 'Minihub EDA',
    icon: existsSync(iconPath) ? iconPath : undefined,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: false,
      contextIsolation: true,
      nodeIntegration: false
    }
  })

  if (process.platform === 'win32') {
    const applyMaterial = (m: string): boolean => {
      try {
        if (m === 'mica' || m === 'acrylic' || m === 'tabbed' || m === 'auto' || m === 'none') {
          win.setBackgroundMaterial(m)
          return true
        }
      } catch {
        /* 旧版 Windows 不支持系统材质，忽略 */
      }
      return false
    }
    const mat = process.env.MINIHUB_BG_MATERIAL
    if (mat === 'mica' || mat === 'acrylic' || mat === 'none') applyMaterial(mat)
    ipcMain.handle('window:bg-material', (_e, m: string) => applyMaterial(String(m)))
    ipcMain.handle('window:theme', (_e, t: string) => {
      const theme = resolveThemePref(t)
      nativeTheme.themeSource = theme
      writeUiPrefs({ theme })
      return true
    })
  }
  // 编辑器有未保存修改时，关闭窗口前确认一次
  let dirty = false
  let allowClose = false
  ipcMain.on('window:set-dirty', (e, flag: boolean) => {
    if (e.sender === win.webContents) dirty = !!flag
  })
  win.on('close', (e) => {
    if (allowClose || !dirty) return
    e.preventDefault()
    void dialog
      .showMessageBox(win, {
        type: 'question',
        buttons: ['取消', '仍然退出'],
        defaultId: 0,
        cancelId: 0,
        title: '有未保存的修改',
        message: '当前项目还有未保存到云端的修改',
        detail: '直接退出会丢弃这些修改，确定退出吗？'
      })
      .then((res) => {
        if (res.response === 1) {
          allowClose = true
          win.close()
        }
      })
  })
  win.on('ready-to-show', () => win.show())
  // 每次启动从 100% 缩放开始：插件保存的界面缩放（ctx.ui.setZoom）会在登录后加载插件时重新应用
  try {
    win.webContents.setZoomFactor(1)
  } catch {
    /* 忽略 */
  }
  win.webContents.setWindowOpenHandler((details) => {
    shell.openExternal(details.url)
    return { action: 'deny' }
  })

  if (process.env['ELECTRON_RENDERER_URL']) {
    win.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    win.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

app.whenReady().then(() => {
  app.setAppUserModelId('com.minihub.eda')
  // 界面缩放（插件 ctx.ui.setZoom → window.minihub.windowCtl.setZoom）：对发起调用的窗口生效，倍率限制在 0.5~2
  ipcMain.handle('window:zoom', (e, f: number) => {
    const n = Number(f)
    if (!Number.isFinite(n)) return false
    try {
      e.sender.setZoomFactor(Math.min(2, Math.max(0.5, n)))
      return true
    } catch {
      return false
    }
  })
  registerProjectIpc()
  registerFileIpc()
  registerAuthIpc()
  registerChatIpc()
  registerPointsIpc()
  registerShowcaseIpc()
  registerLibraryIpc()
  registerPluginIpc()
  initUpdater()
  createWindow()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})