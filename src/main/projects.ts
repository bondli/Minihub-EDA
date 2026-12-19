// 用途：项目存储 IPC（云端，仅云端）：列表(含统计/预览)/新建/加载/保存/重命名/删除；项目数据存服务器 MySQL（每账号每项目一行），不读写本机项目目录。
import { ipcMain } from 'electron'
import { AUTH_BASE, MINIHUB_CLIENT_TOKEN, currentToken } from './auth'

export interface ProjectSummary {
  id: string
  name: string
  updatedAt: number
  stats: { footprints: number; traces: number; vias: number; copper: number; outline: number }
  preview: { outline: number[][][]; parts: number[][] }
}

const validId = (id: string): boolean => /^[A-Za-z0-9_-]{1,64}$/.test(id)

async function api(method: string, path: string, body?: unknown): Promise<unknown> {
  const token = await currentToken()
  if (!token) throw new Error('请先登录后使用项目')
  let res: Response
  try {
    res = await fetch(AUTH_BASE + path, {
      method,
      headers: { 'Content-Type': 'application/json', 'X-Minihub-Client': MINIHUB_CLIENT_TOKEN, Authorization: 'Bearer ' + token },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(30000)
    })
  } catch {
    throw new Error('无法连接服务器（项目数据），请检查网络')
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
    throw new Error(detail || '项目服务错误（HTTP ' + res.status + '）')
  }
  try {
    return JSON.parse(text)
  } catch {
    return {}
  }
}

function summarize(doc: Record<string, unknown>): { stats: ProjectSummary['stats']; preview: ProjectSummary['preview'] } {
  const outlineRaw = (doc.outline as { x: number; y: number }[][] | undefined) ?? []
  const outline: number[][][] = outlineRaw.map((poly) => {
    const step = Math.max(1, Math.ceil(poly.length / 200))
    const out: number[][] = []
    for (let i = 0; i < poly.length; i += step) out.push([Math.round(poly[i].x * 100) / 100, Math.round(poly[i].y * 100) / 100])
    return out
  })
  const fps = (doc.footprints as { x: number; y: number }[] | undefined) ?? []
  const copper = doc.copper as Record<string, unknown[] | undefined> | undefined
  return {
    stats: {
      footprints: fps.length,
      traces: ((doc.traces as unknown[] | undefined) ?? []).length,
      vias: ((doc.vias as unknown[] | undefined) ?? []).length,
      copper: Object.values(copper ?? {}).reduce<number>((n, arr) => n + (Array.isArray(arr) ? arr.length : 0), 0),
      outline: outlineRaw.length
    },
    preview: {
      outline,
      parts: fps.map((f) => [Math.round(f.x * 100) / 100, Math.round(f.y * 100) / 100])
    }
  }
}

export function registerProjectIpc(): void {
  ipcMain.handle('projects:list', async (): Promise<ProjectSummary[]> => {
    const r = (await api('GET', '/v1/projects')) as { projects?: ProjectSummary[] }
    return r.projects ?? []
  })

  ipcMain.handle('projects:create', async (_e, name: string): Promise<string> => {
    const r = (await api('POST', '/v1/projects', { name: String(name || '未命名项目') })) as { id: string }
    return r.id
  })

  ipcMain.handle('projects:load', async (_e, id: string) => {
    if (!validId(id)) throw new Error('bad project id')
    const r = (await api('GET', '/v1/projects/' + encodeURIComponent(id) + '/board')) as { doc: unknown }
    return r.doc
  })

  ipcMain.handle('projects:load-sch', async (_e, id: string) => {
    if (!validId(id)) throw new Error('bad project id')
    const r = (await api('GET', '/v1/projects/' + encodeURIComponent(id) + '/sch')) as { doc: unknown }
    return r.doc
  })

  ipcMain.handle('projects:save', async (_e, id: string, doc: unknown): Promise<boolean> => {
    if (!validId(id)) throw new Error('bad project id')
    const d = doc as Record<string, unknown>
    const s = summarize(d)
    await api('PUT', '/v1/projects/' + encodeURIComponent(id) + '/board', { doc: d, stats: s.stats, preview: s.preview })
    return true
  })

  ipcMain.handle('projects:save-sch', async (_e, id: string, doc: unknown): Promise<boolean> => {
    if (!validId(id)) throw new Error('bad project id')
    await api('PUT', '/v1/projects/' + encodeURIComponent(id) + '/sch', { doc })
    return true
  })

  ipcMain.handle('projects:rename', async (_e, id: string, name: string): Promise<boolean> => {
    if (!validId(id)) throw new Error('bad project id')
    await api('POST', '/v1/projects/' + encodeURIComponent(id) + '/rename', { name: String(name || '未命名项目') })
    return true
  })

  ipcMain.handle('projects:remove', async (_e, id: string): Promise<void> => {
    if (!validId(id)) throw new Error('bad project id')
    await api('DELETE', '/v1/projects/' + encodeURIComponent(id))
  })
}