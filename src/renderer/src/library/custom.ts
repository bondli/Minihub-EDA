// 用途：自定义元件库运行时（账号云端 + localStorage 缓存兜底），供元件面板 / 属性 / 3D / 悬停 / Agent 共用同一份数据。
import { LIBRARY, findComponent } from './catalog'
import type { LibraryComponent } from '@/types/library'

const STORE_KEY = 'minihub.custom.components'

function readCache(): LibraryComponent[] {
  try {
    const raw = localStorage.getItem(STORE_KEY)
    const arr = raw ? (JSON.parse(raw) as LibraryComponent[]) : []
    return Array.isArray(arr) ? arr.filter((c) => c && typeof c.id === 'string') : []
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

let customs: LibraryComponent[] = readCache()
const listeners = new Set<() => void>()

export function getCustomComponents(): LibraryComponent[] {
  return customs
}

export function setCustomComponents(list: LibraryComponent[]): void {
  customs = Array.isArray(list) ? list : []
  writeCache(customs)
  for (const l of listeners) l()
}

export function subscribeCustomComponents(fn: () => void): () => void {
  listeners.add(fn)
  return () => {
    listeners.delete(fn)
  }
}

/** 内置 + 自定义统一查表（元件 id 全局唯一）。 */
export function findAnyComponent(id: string): LibraryComponent | undefined {
  return customs.find((c) => c.id === id) ?? findComponent(id)
}

export function listAllComponents(): LibraryComponent[] {
  return [...LIBRARY, ...customs]
}

/** 从云端拉取并刷新（离线 / 未登录时静默保留本机缓存）。 */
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
