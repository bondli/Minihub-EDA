// 用途：文件对话框 IPC：打开 Gerber/ZIP、选择输出目录、批量写文件。
import { app, dialog, ipcMain } from 'electron'
import { promises as fs } from 'fs'
import { basename, join } from 'path'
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
    for (const f of files) {
      await fs.writeFile(join(dir, f.name), f.content, 'utf8')
    }
    return files.length
  })
}