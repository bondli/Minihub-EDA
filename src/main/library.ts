// 用途：云端元件库：用户自定义元件存服务器（/v1/library，每账号一份）；本机 localStorage 只作缓存兜底。
import { ipcMain } from 'electron'
import { AUTH_BASE, currentToken, notifyUnauthorized } from './auth'

async function libApi(method: string, path: string, body?: unknown): Promise<unknown> {
  const token = await currentToken()
  if (!token) throw new Error('请先登录后使用元件库')
  let res: Response
  try {
    res = await fetch(AUTH_BASE + path, {
      method,
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(30000)
    })
  } catch {
    throw new Error('无法连接服务器（元件库）')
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
    throw new Error(detail || '元件库服务错误（HTTP ' + res.status + '）')
  }
  try {
    return JSON.parse(text)
  } catch {
    return {}
  }
}

export function registerLibraryIpc(): void {
  ipcMain.handle('library:get', async (): Promise<unknown[]> => {
    const r = (await libApi('GET', '/v1/library')) as { components?: unknown[] }
    return r.components ?? []
  })
  ipcMain.handle('library:save', async (_e, components: unknown[]): Promise<boolean> => {
    await libApi('PUT', '/v1/library', { components })
    return true
  })
}