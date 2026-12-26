// 用途：积分 IPC：转发到服务器 /v1/points/*（带登录 token）。
import { ipcMain } from 'electron'
import { AUTH_BASE, currentToken, notifyUnauthorized } from './auth'

async function pointsApi(method: string, path: string, body?: unknown): Promise<unknown> {
  const token = await currentToken()
  if (!token) throw new Error('请先登录后使用积分功能')
  let res: Response
  try {
    res = await fetch(AUTH_BASE + path, {
      method,
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(20000)
    })
  } catch {
    throw new Error('无法连接服务器（积分服务）')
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
    throw new Error(detail || '积分服务错误（HTTP ' + res.status + '）')
  }
  try {
    return JSON.parse(text)
  } catch {
    return {}
  }
}

export function registerPointsIpc(): void {
  ipcMain.handle('points:me', async () => await pointsApi('GET', '/v1/points/me'))
  ipcMain.handle('points:checkin', async () => await pointsApi('POST', '/v1/points/checkin', {}))
  ipcMain.handle('points:ledger', async (_e, limit?: number, beforeId?: number, kind?: string) => {
    const q = new URLSearchParams()
    q.set('limit', String(limit ?? 50))
    if (beforeId && beforeId > 0) q.set('before_id', String(beforeId))
    if (kind === 'consume' || kind === 'earn') q.set('kind', kind)
    return await pointsApi('GET', '/v1/points/ledger?' + q.toString())
  })
  ipcMain.handle('points:packages', async () => await pointsApi('GET', '/v1/points/packages'))
  ipcMain.handle('points:redeem', async (_e, code: string) => await pointsApi('POST', '/v1/points/redeem', { code: String(code || '') }))
  ipcMain.handle('points:create-order', async (_e, packageId: string) => {
    return await pointsApi('POST', '/v1/points/orders', { packageId: String(packageId || '') })
  })
  ipcMain.handle('points:get-order', async (_e, orderId: number) => {
    return await pointsApi('GET', '/v1/points/orders/' + encodeURIComponent(String(orderId)))
  })
}
