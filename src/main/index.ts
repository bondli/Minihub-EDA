// 用途：Electron 主进程入口：创建窗口、设置 Win11 背景材质(亚克力/无)、跟随主题(nativeTheme)、注册项目/文件/认证/窗口 IPC。
import { app, BrowserWindow, ipcMain, nativeTheme, shell } from 'electron'
import { join } from 'path'
import { existsSync } from 'fs'
import { registerProjectIpc } from './projects'
import { registerFileIpc } from './files'
import { registerAuthIpc } from './auth'
import { registerChatIpc } from './chat'
import { registerShowcaseIpc } from './showcase'
import { registerLibraryIpc } from './library'
import { initUpdater } from './updater'

// 部分 Windows 机器上，杀软/输入法/其他 Electron 应用注入的 DLL 会触发
// Chromium 渲染进程代码完整性检查，导致启动即 STATUS_BREAKPOINT 崩溃。
app.commandLine.appendSwitch('disable-features', 'RendererCodeIntegrity')

function createWindow(): void {
  const devIcon = join(__dirname, '../../build/icon.png')
  const iconPath = app.isPackaged ? join(process.resourcesPath, 'icon.png') : devIcon
  const win = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 1024,
    minHeight: 640,
    show: false,
    autoHideMenuBar: true,
    backgroundColor: '#00000000',
    backgroundMaterial: process.platform === 'win32' ? 'acrylic' : undefined,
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
    applyMaterial(mat === 'mica' || mat === 'none' ? mat : 'acrylic')
    ipcMain.handle('window:bg-material', (_e, m: string) => applyMaterial(String(m)))
    ipcMain.handle('window:theme', (_e, t: string) => {
      nativeTheme.themeSource = t === 'light' ? 'light' : 'dark'
      return true
    })
  }
  win.on('ready-to-show', () => win.show())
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
  registerProjectIpc()
  registerFileIpc()
  registerAuthIpc()
  registerChatIpc()
  registerShowcaseIpc()
  registerLibraryIpc()
  initUpdater()
  createWindow()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})