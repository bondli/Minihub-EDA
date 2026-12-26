// 用途：文件对话框 IPC：打开 Gerber/ZIP、选择输出目录、批量写文件。
import { app, dialog, ipcMain } from 'electron'
import { promises as fs } from 'fs'
import { basename, isAbsolute, join, resolve, sep } from 'path'
import { extractZipEntries } from './zip'

const GERBER_EXTS = ['gbr', 'gtl', 'gbl', 'gto', 'gbo', 'gts', 'gbs', 'gko', 'gml', 'gm1', 'g1', 'g2', 'drl', 'txt', 'exc', 'drd', 'tap', 'xln', 'ncd', 'nc', 'top', 'bot', 'sst', 'ssb', 'out', 'oln', 'zip']

export function registerFileIpc(): void {
  ipcMain.handle('dialog:open-files', async (): Promise<{ name: string; content: string }[]> => {
    const res = await dialog.showOpenDialog({
      title: '选择 Gerber / 钻孔文件 / ZIP 压缩包',
      properties: ['openFile', 'multiSelections'],
      filters: [{ name: 'Gerber / 钻孔 / ZIP', extensions: GERBER_EXTS }, { name: '所有文件', extensions: ['*'] }]
    })
    if (res.canceled) return []
    const out: { name: string; content: string }[] = []
    for (const p of res.filePaths) {
      const name = basename(p)
      if (name.toLowerCase().endsWith('.zip')) {
        try {
          const buf = await fs.readFile(p)
          if (buf.length < 4 || buf.readUInt32LE(0) !== 0x04034b50) throw new Error('bad zip')
          for (const e of extractZipEntries(buf)) out.push({ name: e.name, content: e.content })
        } catch {
          continue
        }
      } else {
        out.push({ name, content: await fs.readFile(p, 'utf8') })
      }
    }
    return out
  })

  ipcMain.handle('dialog:choose-dir', async (): Promise<string | null> => {
    const res = await dialog.showOpenDialog({
      title: '选择导出目录',
      properties: ['openDirectory', 'createDirectory'],
      defaultPath: app.getPath('documents')
    })
    return res.canceled ? null : res.filePaths[0]
  })

  ipcMain.handle('fs:write-files', async (_e, dir: string, files: { name: string; content: string }[]): Promise<number> => {
    if (typeof dir !== 'string' || !isAbsolute(dir)) throw new Error('导出目录无效')
    if (!Array.isArray(files) || files.length === 0 || files.length > 200) throw new Error('导出文件列表无效')
    const baseDir = resolve(dir)
    for (const f of files) {
      // 文件名必须是纯文件名（不允许路径分隔符 / ..），防止写到导出目录以外
      if (!f || typeof f.name !== 'string' || f.name.length === 0 || f.name.length > 200 || /[\\/:*?"<>|]/.test(f.name) || f.name === '.' || f.name === '..') {
        throw new Error('导出文件名无效：' + String(f?.name))
      }
      const target = resolve(join(baseDir, f.name))
      if (target !== join(baseDir, f.name) || !target.startsWith(baseDir + sep)) throw new Error('导出路径无效')
      await fs.writeFile(target, String(f.content ?? ''), 'utf8')
    }
    return files.length
  })
}