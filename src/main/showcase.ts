// 用途：项目广场（推荐）：发布/列表/详情/Gerber 读取/删除（服务器 /v1/showcase*，带用户登录 token）。
import { dialog, ipcMain } from 'electron'
import { promises as fs } from 'fs'
import { join } from 'path'
import { AUTH_BASE, MINIHUB_CLIENT_TOKEN, currentToken } from './auth'

async function showApi(method: string, path: string, body?: unknown): Promise<unknown> {
  const token = await currentToken()
  if (!token) throw new Error('请先登录后使用项目广场')
  let res: Response
  try {
    res = await fetch(AUTH_BASE + path, {
      method,
      headers: { 'Content-Type': 'application/json', 'X-Minihub-Client': MINIHUB_CLIENT_TOKEN, Authorization: 'Bearer ' + token },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(60000)
    })
  } catch {
    throw new Error('无法连接服务器（项目广场）')
  }
  const text = await res.text()
  if (!res.ok) {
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
  ipcMain.handle('showcase:gerber', async (_e, id: number, gid: number): Promise<unknown> => {
    return await showApi('GET', '/v1/showcase/' + encodeURIComponent(String(id)) + '/gerbers/' + encodeURIComponent(String(gid)))
  })
  ipcMain.handle('showcase:download', async (_e, id: number, gid: number): Promise<{ saved: boolean; path?: string }> => {
    const g = (await showApi('GET', '/v1/showcase/' + encodeURIComponent(String(id)) + '/gerbers/' + encodeURIComponent(String(gid)))) as { name?: string; content?: string }
    const name = String(g.name || 'gerber.txt').replace(/[\\/:*?"<>|]/g, '_')
    const res = await dialog.showSaveDialog({ title: '保存 Gerber 文件', defaultPath: name })
    if (res.canceled || !res.filePath) return { saved: false }
    await fs.writeFile(res.filePath, String(g.content ?? ''), 'utf8')
    return { saved: true, path: res.filePath }
  })
  ipcMain.handle('showcase:downloadAll', async (_e, id: number): Promise<{ saved: boolean; count?: number; dir?: string }> => {
    const d = (await showApi('GET', '/v1/showcase/' + encodeURIComponent(String(id)))) as { gerbers?: { id: number }[] }
    const gs = d.gerbers ?? []
    if (gs.length === 0) return { saved: false, count: 0 }
    const res = await dialog.showOpenDialog({ title: '选择保存 Gerber 的文件夹', properties: ['openDirectory', 'createDirectory'] })
    if (res.canceled || !res.filePaths[0]) return { saved: false }
    const dir = res.filePaths[0]
    let n = 0
    for (const g of gs) {
      try {
        const data = (await showApi('GET', '/v1/showcase/' + encodeURIComponent(String(id)) + '/gerbers/' + encodeURIComponent(String(g.id)))) as { name?: string; content?: string }
        const name = String(data.name || ('gerber-' + g.id + '.txt')).replace(/[\\/:*?"<>|]/g, '_')
        await fs.writeFile(join(dir, name), String(data.content ?? ''), 'utf8')
        n++
      } catch {
        /* 跳过无权读取的文件 */
      }
    }
    return { saved: true, count: n, dir }
  })
}