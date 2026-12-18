// 用途：项目存储 IPC：列表(含统计/预览)/新建/加载/保存/重命名/删除；board.minihub.json + sch.minihub.json。
import { ipcMain } from 'electron'
import { promises as fs } from 'fs'
import { join } from 'path'
import { dataDir } from './dataDir'

export interface ProjectSummary {
  id: string
  name: string
  updatedAt: number
  stats: { footprints: number; traces: number; vias: number; copper: number; outline: number }
  preview: { outline: number[][][]; parts: number[][] }
}

const projectsRoot = (): string => join(dataDir(), 'projects')

const validId = (id: string): boolean => /^[A-Za-z0-9_-]{1,64}$/.test(id)

function defaultSch(name: string): Record<string, unknown> {
  return { format: 'minihub-sch', version: 1, name, updatedAt: Date.now(), components: [], wires: [], labels: [] }
}


function defaultDoc(name: string): Record<string, unknown> {
  return {
    format: 'minihub-pcb',
    version: 1,
    name,
    updatedAt: Date.now(),
    outline: [],
    copper: { top: [], bottom: [] },
    footprints: [],
    traces: [],
    vias: [],
    drills: [],
    rules: {
      defaultTraceWidth: 0.3,
      defaultClearance: 0.2,
      defaultViaDrill: 0.4,
      defaultViaDiameter: 0.8
    }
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
  const copper = doc.copper as { top?: unknown[]; bottom?: unknown[] } | undefined
  return {
    stats: {
      footprints: fps.length,
      traces: ((doc.traces as unknown[] | undefined) ?? []).length,
      vias: ((doc.vias as unknown[] | undefined) ?? []).length,
      copper: (copper?.top?.length ?? 0) + (copper?.bottom?.length ?? 0),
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
    const root = projectsRoot()
    await fs.mkdir(root, { recursive: true })
    const entries = await fs.readdir(root, { withFileTypes: true })
    const out: ProjectSummary[] = []
    for (const e of entries) {
      if (!e.isDirectory()) continue
      const manifest = join(root, e.name, 'board.minihub.json')
      try {
        const raw = await fs.readFile(manifest, 'utf8')
        const doc = JSON.parse(raw) as Record<string, unknown>
        const s = summarize(doc)
        out.push({
          id: e.name,
          name: (doc.name as string) || e.name,
          updatedAt: (doc.updatedAt as number) || 0,
          stats: s.stats,
          preview: s.preview
        })
      } catch {
        out.push({
          id: e.name,
          name: e.name,
          updatedAt: 0,
          stats: { footprints: 0, traces: 0, vias: 0, copper: 0, outline: 0 },
          preview: { outline: [], parts: [] }
        })
      }
    }
    return out.sort((a, b) => b.updatedAt - a.updatedAt)
  })

  ipcMain.handle('projects:create', async (_e, name: string): Promise<string> => {
    const root = projectsRoot()
    await fs.mkdir(root, { recursive: true })
    const id = 'p-' + Date.now().toString(36)
    const dir = join(root, id)
    await fs.mkdir(dir, { recursive: true })
    const n = String(name || '未命名项目')
    await fs.writeFile(join(dir, 'board.minihub.json'), JSON.stringify(defaultDoc(n), null, 2))
    await fs.writeFile(join(dir, 'sch.minihub.json'), JSON.stringify(defaultSch(n), null, 2))
    return id
  })

  ipcMain.handle('projects:load-sch', async (_e, id: string) => {
    if (!validId(id)) throw new Error('bad project id')
    try {
      const raw = await fs.readFile(join(projectsRoot(), id, 'sch.minihub.json'), 'utf8')
      return JSON.parse(raw)
    } catch {
      let nm = '未命名项目'
      try {
        const b = JSON.parse(await fs.readFile(join(projectsRoot(), id, 'board.minihub.json'), 'utf8')) as { name?: string }
        if (b.name) nm = b.name
      } catch {
        /* ignore */
      }
      return defaultSch(nm)
    }
  })

  ipcMain.handle('projects:save-sch', async (_e, id: string, doc: unknown): Promise<boolean> => {
    if (!validId(id)) throw new Error('bad project id')
    const dir = join(projectsRoot(), id)
    await fs.mkdir(dir, { recursive: true })
    await fs.writeFile(join(dir, 'sch.minihub.json'), JSON.stringify(doc, null, 2), 'utf8')
    return true
  })

  ipcMain.handle('projects:load', async (_e, id: string) => {
    if (!validId(id)) throw new Error('bad project id')
    const raw = await fs.readFile(join(projectsRoot(), id, 'board.minihub.json'), 'utf8')
    return JSON.parse(raw)
  })

  ipcMain.handle('projects:save', async (_e, id: string, doc: unknown): Promise<boolean> => {
    if (!validId(id)) throw new Error('bad project id')
    const dir = join(projectsRoot(), id)
    await fs.mkdir(dir, { recursive: true })
    await fs.writeFile(join(dir, 'board.minihub.json'), JSON.stringify(doc, null, 2), 'utf8')
    return true
  })

  ipcMain.handle('projects:rename', async (_e, id: string, name: string): Promise<boolean> => {
    if (!validId(id)) throw new Error('bad project id')
    const p = join(projectsRoot(), id, 'board.minihub.json')
    const doc = JSON.parse(await fs.readFile(p, 'utf8')) as { name?: string; updatedAt?: number }
    doc.name = String(name || doc.name || '未命名项目')
    doc.updatedAt = Date.now()
    await fs.writeFile(p, JSON.stringify(doc, null, 2), 'utf8')
    return true
  })

  ipcMain.handle('projects:remove', async (_e, id: string): Promise<void> => {
    if (!validId(id)) throw new Error('bad project id')
    await fs.rm(join(projectsRoot(), id), { recursive: true, force: true })
  })
}