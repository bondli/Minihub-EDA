// 用途：项目广场（推荐）：发布/列表/详情/Gerber 读取/删除（服务器 /v1/showcase*，带用户登录 token）。
import { dialog, ipcMain } from 'electron'
import { promises as fs } from 'fs'
import { join } from 'path'
import { AUTH_BASE, currentToken, notifyUnauthorized } from './auth'
import { dataDir } from './dataDir'
import { makeZip, type ZipFile } from './zip'

async function showApi(method: string, path: string, body?: unknown): Promise<unknown> {
  const token = await currentToken()
  if (!token) throw new Error('请先登录后使用项目广场')
  let res: Response
  try {
    res = await fetch(AUTH_BASE + path, {
      method,
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(60000)
    })
  } catch {
    throw new Error('无法连接服务器（项目广场）')
  }
  const text = await res.text()
  if (!res.ok) {
    if (res.status === 401) await notifyUnauthorized()
    let detail = ''
    try {
      const j = JSON.parse(text) as { detail?: unknown }
      if (typeof j.detail === 'string') detail = j.detail
    } catch {
      /* ignore */
    }
    throw new Error(detail || '项目广场服务错误（HTTP ' + res.status + '）')
  }
  try {
    return JSON.parse(text)
  } catch {
    return {}
  }
}

export function registerShowcaseIpc(): void {
  ipcMain.handle('showcase:list', async (_e, q: string): Promise<unknown> => {
    return await showApi('GET', '/v1/showcase' + (q && q.trim() ? '?q=' + encodeURIComponent(q.trim()) : ''))
  })
  ipcMain.handle('showcase:get', async (_e, id: number): Promise<unknown> => {
    return await showApi('GET', '/v1/showcase/' + encodeURIComponent(String(id)))
  })
  ipcMain.handle('showcase:publish', async (_e, payload: unknown): Promise<unknown> => {
    return await showApi('POST', '/v1/showcase', payload)
  })
  ipcMain.handle('showcase:remove', async (_e, id: number): Promise<unknown> => {
    return await showApi('DELETE', '/v1/showcase/' + encodeURIComponent(String(id)))
  })
  ipcMain.handle('showcase:like', async (_e, id: number): Promise<unknown> => {
    return await showApi('POST', '/v1/showcase/' + encodeURIComponent(String(id)) + '/like')
  })
  ipcMain.handle('showcase:tip', async (_e, id: number): Promise<unknown> => {
    return await showApi('POST', '/v1/showcase/' + encodeURIComponent(String(id)) + '/tip')
  })
  ipcMain.handle('showcase:follow', async (_e, userId: number): Promise<unknown> => {
    return await showApi('POST', '/v1/showcase/users/' + encodeURIComponent(String(userId)) + '/follow')
  })
  ipcMain.handle('showcase:unfollow', async (_e, userId: number): Promise<unknown> => {
    return await showApi('DELETE', '/v1/showcase/users/' + encodeURIComponent(String(userId)) + '/follow')
  })
  ipcMain.handle('showcase:following', async (): Promise<unknown> => {
    return await showApi('GET', '/v1/showcase/following')
  })
  ipcMain.handle('showcase:user', async (_e, userId: number): Promise<unknown> => {
    return await showApi('GET', '/v1/showcase/users/' + encodeURIComponent(String(userId)))
  })
  ipcMain.handle('showcase:mine', async (): Promise<unknown> => {
    return await showApi('GET', '/v1/showcase/mine')
  })
  ipcMain.handle('showcase:refresh', async (_e, id: number): Promise<unknown> => {
    return await showApi('POST', '/v1/showcase/' + encodeURIComponent(String(id)) + '/refresh')
  })
  ipcMain.handle('showcase:update', async (_e, id: number, payload: unknown): Promise<unknown> => {
    return await showApi('PATCH', '/v1/showcase/' + encodeURIComponent(String(id)), payload)
  })
  ipcMain.handle('showcase:gerber', async (_e, id: number, gid: number): Promise<unknown> => {
    return await showApi('GET', '/v1/showcase/' + encodeURIComponent(String(id)) + '/gerbers/' + encodeURIComponent(String(gid)))
  })
  ipcMain.handle('showcase:download', async (_e, id: number, gid: number): Promise<{ saved: boolean; path?: string }> => {
    const g = (await showApi('GET', '/v1/showcase/' + encodeURIComponent(String(id)) + '/gerbers/' + encodeURIComponent(String(gid)))) as { name?: string; content?: string }
    const name = String(g.name || 'gerber.txt').replace(/[\\/:*?"<>|]/g, '_')
    const outDir = join(dataDir(), 'gerber-download')
    try { await fs.mkdir(outDir, { recursive: true }) } catch { /* ignore */ }
    // 默认落到应用数据目录（本应用对桌面/文档/下载等受保护目录没有写权限）
    const res = await dialog.showSaveDialog({ title: '保存 Gerber 文件（默认：应用数据目录 gerber-download）', defaultPath: join(outDir, name) })
    if (res.canceled || !res.filePath) return { saved: false }
    try {
      await fs.writeFile(res.filePath, String(g.content ?? ''), 'utf8')
      return { saved: true, path: res.filePath }
    } catch (e) {
      // 目标文件夹不可写（被系统/安全软件拦截）：退回应用数据目录，保证能下载成功
      try {
        const fbDir = join(dataDir(), 'gerber-download')
        await fs.mkdir(fbDir, { recursive: true })
        const fbPath = join(fbDir, name)
        await fs.writeFile(fbPath, String(g.content ?? ''), 'utf8')
        return { saved: true, path: fbPath }
      } catch {
        throw new Error('写入失败：' + (e instanceof Error ? e.message : String(e)) + '（' + res.filePath + '）')
      }
    }
  })
  ipcMain.handle('showcase:downloadAll', async (_e, id: number): Promise<{ saved: boolean; count?: number; path?: string; error?: string }> => {
    const d = (await showApi('GET', '/v1/showcase/' + encodeURIComponent(String(id)))) as { name?: string; gerbers?: { id: number; name?: string }[] }
    const gs = d.gerbers ?? []
    if (gs.length === 0) return { saved: false, count: 0 }
    const files: ZipFile[] = []
    for (const g of gs) {
      const data = (await showApi('GET', '/v1/showcase/' + encodeURIComponent(String(id)) + '/gerbers/' + encodeURIComponent(String(g.id)))) as { name?: string; content?: string }
      const name = String(data.name || g.name || ('gerber-' + g.id + '.txt')).replace(/[\\/:*?"<>|]/g, '_')
      files.push({ name, data: Buffer.from(String(data.content ?? ''), 'utf8') })
    }
    const zip = makeZip(files)
    const base = String(d.name || 'gerber').replace(/[\\/:*?"<>|]/g, '_').trim().slice(0, 60) || 'gerber'
    const outDir = join(dataDir(), 'gerber-download')
    try { await fs.mkdir(outDir, { recursive: true }) } catch { /* ignore */ }
    const res = await dialog.showSaveDialog({ title: '保存 Gerber 压缩包（默认：应用数据目录 gerber-download）', defaultPath: join(outDir, base + '.zip'), filters: [{ name: 'ZIP 压缩包', extensions: ['zip'] }] })
    if (res.canceled || !res.filePath) return { saved: false }
    try {
      await fs.writeFile(res.filePath, zip)
      return { saved: true, count: files.length, path: res.filePath }
    } catch (e) {
      try {
        const fbDir = join(dataDir(), 'gerber-download')
        await fs.mkdir(fbDir, { recursive: true })
        const fbPath = join(fbDir, base + '.zip')
        await fs.writeFile(fbPath, zip)
        return { saved: true, count: files.length, path: fbPath, error: '所选文件夹不可写，已改存到应用数据目录' }
      } catch {
        throw new Error('写入失败：' + (e instanceof Error ? e.message : String(e)) + '（' + res.filePath + '）')
      }
    }
  })
}