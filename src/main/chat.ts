// 用途：云端聊天记录：按项目 id 独立保存/读取/清空（服务器 /v1/chats/{projectId}，带用户登录 token）。
import { ipcMain } from 'electron'
import { AUTH_BASE, currentToken, notifyUnauthorized } from './auth'

async function chatApi(method: string, path: string, body?: unknown): Promise<unknown> {
  const token = await currentToken()
  if (!token) throw new Error('请先登录后使用聊天记录')
  let res: Response
  try {
    res = await fetch(AUTH_BASE + path, {
      method,
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(20000)
    })
  } catch {
    throw new Error('无法连接服务器（聊天记录）')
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
    throw new Error(detail || '聊天记录服务错误（HTTP ' + res.status + '）')
  }
  try {
    return JSON.parse(text)
  } catch {
    return {}
  }
}

const chatPath = (projectId: string): string => '/v1/chats/' + encodeURIComponent(projectId)

export function registerChatIpc(): void {
  ipcMain.handle('chat:get', async (_e, projectId: string): Promise<{ data: unknown | null; updatedAt: number | null }> => {
    const r = (await chatApi('GET', chatPath(String(projectId)))) as { data?: unknown; updatedAt?: number | null }
    return { data: r && r.data !== undefined ? r.data : null, updatedAt: r && r.updatedAt !== undefined ? r.updatedAt : null }
  })
  ipcMain.handle('chat:save', async (_e, projectId: string, data: unknown): Promise<boolean> => {
    await chatApi('PUT', chatPath(String(projectId)), { data })
    return true
  })
  ipcMain.handle('chat:remove', async (_e, projectId: string): Promise<boolean> => {
    await chatApi('DELETE', chatPath(String(projectId)))
    return true
  })
}