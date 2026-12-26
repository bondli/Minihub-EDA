// 用途：云端账户：通过 Minihub 服务器的 /v1/auth/*（注册/登录/自动登录/登出）；token 存本机 session.json。
// 密码只在注册/登录时发给服务器做校验，服务器用 scrypt + salt 存哈希；本机不保存密码。
import { BrowserWindow, ipcMain } from 'electron'
import { promises as fs } from 'fs'
import { join } from 'path'
import { dataDir } from './dataDir'

export interface PublicUser {
  id: string
  name: string
  createdAt: number
}

export const AUTH_BASE = (process.env.MINIHUB_AUTH_BASE || 'https://davebella.top/minihub-agent').replace(/\/+$/, '')
interface StoredSession {
  token: string
  user: PublicUser
}

const sessionFile = (): string => join(dataDir(), 'session.json')

async function readSession(): Promise<StoredSession | null> {
  try {
    const j = JSON.parse(await fs.readFile(sessionFile(), 'utf8')) as Partial<StoredSession>
    if (j && typeof j.token === 'string' && j.token && j.user && typeof j.user.name === 'string') {
      return { token: j.token, user: j.user }
    }
    return null
  } catch {
    return null
  }
}

async function saveSession(s: StoredSession): Promise<void> {
  await fs.writeFile(sessionFile(), JSON.stringify(s), 'utf8')
}

async function clearSession(): Promise<void> {
  await fs.rm(sessionFile(), { force: true })
}

export async function currentToken(): Promise<string> {
  const s = await readSession()
  return s ? s.token : ''
}

class ApiError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

function apiError(status: number, body: string): Error {
  try {
    const j = JSON.parse(body) as { detail?: unknown; error?: { message?: string } }
    const d = j.detail ?? j.error?.message
    if (typeof d === 'string' && d) return new ApiError(status, d)
  } catch {
    /* ignore */
  }
  return new ApiError(status, '账号服务错误（HTTP ' + status + '）')
}

/** 登录态失效：清掉本机 session.json，并通知所有窗口回到登录页。 */
export async function notifyUnauthorized(): Promise<void> {
  await clearSession()
  for (const w of BrowserWindow.getAllWindows()) {
    try {
      w.webContents.send('auth:expired')
    } catch {
      /* 窗口已销毁 */
    }
  }
}

async function callApi(method: string, path: string, body?: unknown, token?: string): Promise<unknown> {
  let res: Response
  try {
    res = await fetch(AUTH_BASE + path, {
      method,
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: 'Bearer ' + token } : {})
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(15000)
    })
  } catch {
    throw new Error('无法连接账号服务器（' + AUTH_BASE + '），请检查网络')
  }
  const text = await res.text()
  if (!res.ok) throw apiError(res.status, text)
  try {
    return JSON.parse(text)
  } catch {
    return {}
  }
}

export function registerAuthIpc(): void {
  ipcMain.handle('auth:current', async (): Promise<PublicUser | null> => {
    const s = await readSession()
    if (!s) return null
    try {
      const j = (await callApi('GET', '/v1/auth/me', undefined, s.token)) as { user?: PublicUser }
      if (j.user) {
        await saveSession({ token: s.token, user: j.user })
        return j.user
      }
      return s.user
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) {
        await clearSession()
        return null
      }
      return s.user // 服务器暂时不可达时沿用上次登录状态
    }
  })

  ipcMain.handle('auth:register', async (_e, name: string, password: string): Promise<PublicUser> => {
    const n = String(name || '').trim()
    const p = String(password || '')
    const j = (await callApi('POST', '/v1/auth/register', { name: n, password: p })) as { user: PublicUser; token: string }
    await saveSession({ token: j.token, user: j.user })
    return j.user
  })

  ipcMain.handle('auth:login', async (_e, name: string, password: string): Promise<PublicUser> => {
    const n = String(name || '').trim()
    const p = String(password || '')
    const j = (await callApi('POST', '/v1/auth/login', { name: n, password: p })) as { user: PublicUser; token: string }
    await saveSession({ token: j.token, user: j.user })
    return j.user
  })

  ipcMain.handle('auth:logout', async (): Promise<boolean> => {
    const s = await readSession()
    if (s) {
      try {
        await callApi('POST', '/v1/auth/logout', {}, s.token)
      } catch {
        /* 服务器不可达也清本地 */
      }
    }
    await clearSession()
    return true
  })

  ipcMain.handle('auth:change-name', async (_e, name: string): Promise<PublicUser> => {
    const s = await readSession()
    if (!s) throw new Error('请先登录')
    const j = (await callApi('POST', '/v1/auth/change-name', { name: String(name || '').trim() }, s.token)) as { user: PublicUser }
    await saveSession({ token: s.token, user: j.user })
    return j.user
  })

  ipcMain.handle('auth:change-password', async (_e, oldPassword: string, newPassword: string): Promise<boolean> => {
    const s = await readSession()
    if (!s) throw new Error('请先登录')
    await callApi('POST', '/v1/auth/change-password', { oldPassword: String(oldPassword || ''), newPassword: String(newPassword || '') }, s.token)
    return true
  })

  ipcMain.handle('auth:token', async (): Promise<string> => {
    return await currentToken()
  })

  ipcMain.handle('auth:server-base', async (): Promise<string> => {
    return AUTH_BASE
  })

  ipcMain.handle('auth:reset', async (): Promise<boolean> => {
    await clearSession()
    await fs.rm(join(dataDir(), 'users.json'), { force: true })
    return true
  })
}