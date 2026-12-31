// 用途：元件库运行时。个人元件库（账号云端 /v1/library + localStorage 缓存兜底）+ 项目元件库（随项目存服务器、团队共用）；
// 供元件面板 / 属性 / 3D / 悬停 / 原理图 / Agent 统一查询（内置 > 项目 > 个人）。
import { LIBRARY, findComponent } from './catalog'
import type { LibraryComponent } from '@/types/library'

const STORE_KEY = 'minihub.custom.components'

type Pt = { x: number; y: number }

// 兼容旧缓存里丝印写成 {points:[...]} / 单点对象的结构，避免渲染缩略图时崩溃
function normSilk(v: unknown): Pt[][] {
  if (!Array.isArray(v)) return []
  const out: Pt[][] = []
  for (const item of v) {
    if (Array.isArray(item)) out.push(item as Pt[])
    else if (item && Array.isArray((item as { points?: unknown }).points)) out.push((item as { points: Pt[] }).points)
    else if (item && typeof item === 'object' && 'x' in item) out.push([item as Pt])
  }
  return out
}

function normalizeComp(c: LibraryComponent): LibraryComponent {
  const fp = c.footprint
  if (!fp || typeof fp !== 'object') return c
  const silk = normSilk((fp as { silkscreen?: unknown }).silkscreen)
  return { ...c, footprint: { ...fp, silkscreen: silk } }
}

function validList(v: unknown): LibraryComponent[] {
  const arr = Array.isArray(v) ? (v as LibraryComponent[]) : []
  return arr.filter((c) => c && typeof c.id === 'string').map(normalizeComp)
}

function readCache(): LibraryComponent[] {
  try {
    const raw = localStorage.getItem(STORE_KEY)
    return raw ? validList(JSON.parse(raw)) : []
  } catch {
    return []
  }
}

function writeCache(list: LibraryComponent[]): void {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(list))
  } catch {
    /* 本机缓存写不进去时忽略，云端仍是权威 */
  }
}

// ---- 个人元件库（账号级） ----
let customs: LibraryComponent[] = readCache()
const listeners = new Set<() => void>()

export function getCustomComponents(): LibraryComponent[] {
  return customs
}

export function setCustomComponents(list: LibraryComponent[]): void {
  customs = validList(list)
  writeCache(customs)
  for (const l of listeners) l()
}

export function subscribeCustomComponents(fn: () => void): () => void {
  listeners.add(fn)
  return () => {
    listeners.delete(fn)
  }
}

// ---- 项目元件库（项目级，团队共用；Gerber 导入反推的封装写在这里） ----
let projectLib: LibraryComponent[] = []
let projectPid = ''
let requestedPid = ''
const projectListeners = new Set<() => void>()

export function getProjectComponents(): LibraryComponent[] {
  return projectLib
}

export function getProjectLibraryPid(): string {
  return projectPid
}

export function setProjectComponents(list: LibraryComponent[], pid = projectPid): void {
  if (pid !== projectPid) projectPid = pid
  projectLib = validList(list)
  for (const l of projectListeners) l()
}

export function subscribeProjectComponents(fn: () => void): () => void {
  projectListeners.add(fn)
  return () => {
    projectListeners.delete(fn)
  }
}

/** 打开项目时调用：从服务器拉取项目元件库（失败保留当前内存）。 */
export async function refreshProjectLibrary(pid: string): Promise<LibraryComponent[]> {
  requestedPid = pid
  try {
    const list = await window.minihub.projects.libraryGet(pid)
    // 期间已切换到别的项目时丢弃这次结果
    if (requestedPid === pid && Array.isArray(list)) setProjectComponents(list as LibraryComponent[], pid)
  } catch {
    /* 网络不可用：保持已有内容 */
  }
  return projectLib
}

/** 整表保存项目元件库（新建项目导入后写入）。 */
export async function saveProjectLibrary(pid: string, comps: LibraryComponent[]): Promise<{ ok: boolean; error?: string }> {
  try {
    await window.minihub.projects.librarySave(pid, comps)
    setProjectComponents(comps, pid)
    return { ok: true }
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) }
  }
}

/** 合并新增到项目元件库：先读云端最新内容（避免覆盖队友的改动）再整表写回。 */
export async function addProjectComponents(
  pid: string,
  added: LibraryComponent[]
): Promise<{ components: LibraryComponent[]; ok: boolean; error?: string }> {
  if (added.length === 0) return { components: projectPid === pid ? projectLib : [], ok: true }
  let baseList = projectPid === pid ? projectLib : []
  try {
    const remote = await window.minihub.projects.libraryGet(pid)
    if (Array.isArray(remote)) baseList = validList(remote)
  } catch {
    /* 读不到时用当前内存，保存仍可能失败并回报 */
  }
  const map = new Map(baseList.map((c) => [c.id, c]))
  for (const c of added) map.set(c.id, c)
  const next = [...map.values()]
  try {
    await window.minihub.projects.librarySave(pid, next)
    if (projectPid === pid) setProjectComponents(next, pid)
    return { components: next, ok: true }
  } catch (e) {
    return { components: baseList, ok: false, error: e instanceof Error ? e.message : String(e) }
  }
}

/** 内置 + 项目 + 个人统一查表（元件 id 全局唯一；同 id 时项目库优先于个人库）。 */
export function findAnyComponent(id: string): LibraryComponent | undefined {
  return LIBRARY.find((c) => c.id === id) ?? projectLib.find((c) => c.id === id) ?? customs.find((c) => c.id === id) ?? findComponent(id)
}

export function listAllComponents(): LibraryComponent[] {
  const map = new Map<string, LibraryComponent>()
  for (const c of LIBRARY) map.set(c.id, c)
  for (const c of projectLib) if (!map.has(c.id)) map.set(c.id, c)
  for (const c of customs) if (!map.has(c.id)) map.set(c.id, c)
  return [...map.values()]
}

/** 从云端拉取并刷新个人元件库（离线 / 未登录时静默保留本机缓存）。 */
export async function refreshCustomComponents(): Promise<LibraryComponent[]> {
  try {
    const list = await window.minihub.library.get()
    if (Array.isArray(list)) setCustomComponents(list as LibraryComponent[])
  } catch {
    /* 离线：继续用缓存 */
  }
  return customs
}

/** 合并新增（按 id 去重覆盖）：先写本机缓存，再整表同步到云端账号。 */
export async function addCustomComponents(
  added: LibraryComponent[]
): Promise<{ components: LibraryComponent[]; cloudOk: boolean; error?: string }> {
  if (added.length === 0) return { components: customs, cloudOk: true }
  let baseList = customs
  let cloudRead = false
  try {
    const remote = await window.minihub.library.get()
    if (Array.isArray(remote)) {
      baseList = remote as LibraryComponent[]
      cloudRead = true
    }
  } catch {
    /* 云端暂不可用：先在本机缓存上合并 */
  }
  const map = new Map(baseList.map((c) => [c.id, c]))
  for (const c of added) map.set(c.id, c)
  const next = [...map.values()]
  setCustomComponents(next)
  // 读不到云端时不能整表覆盖上传（会把账号里其它自定义元件冲掉），只留本机缓存，下次再试
  if (!cloudRead) {
    return { components: next, cloudOk: false, error: '读取云端元件库失败，已保存在本机，暂未同步' }
  }
  try {
    await window.minihub.library.save(next)
    return { components: next, cloudOk: true }
  } catch (e) {
    return { components: next, cloudOk: false, error: e instanceof Error ? e.message : String(e) }
  }
}
