// 用途：把项目里已有的元件（板上 footprint，含库定义已丢失的旧导入件）还原成元件库定义，自动归入项目元件库展示。
import { LIBRARY } from './catalog'
import { findAnyComponent } from './custom'
import type { Footprint, PcbDocument } from '@/types/pcb'
import type { LibraryComponent } from '@/types/library'

function round2(v: number): number {
  return Math.round(v * 100) / 100
}

function refPrefixOf(ref: string): string {
  const m = /^[A-Za-z]+/.exec(ref ?? '')
  return m ? m[0].toUpperCase() : 'U'
}

/** 由单个 footprint（焊盘/丝印/位号内置几何）还原元件库定义：账号里还找得到原定义就用原定义，否则按板上几何兜底。 */
export function componentFromFootprint(fp: Footprint): LibraryComponent | null {
  const id = fp.libraryId
  if (!id) return null
  const known = findAnyComponent(id)
  if (known) return known
  const pads = fp.pads.map((p) => ({
    shape: p.shape,
    x: p.x,
    y: p.y,
    w: p.w,
    h: p.h,
    ...(p.drill != null ? { drill: p.drill } : {}),
    pin: p.pin ?? ''
  }))
  const silkscreen = (fp.silkscreen ?? []).map((s) => (s.points ?? []).map((pt) => ({ x: pt.x, y: pt.y })))
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const p of pads) {
    minX = Math.min(minX, p.x - p.w / 2)
    maxX = Math.max(maxX, p.x + p.w / 2)
    minY = Math.min(minY, p.y - p.h / 2)
    maxY = Math.max(maxY, p.y + p.h / 2)
  }
  if (!Number.isFinite(minX)) {
    minX = 0; maxX = 0; minY = 0; maxY = 0
  }
  const w = round2(maxX - minX)
  const h = round2(maxY - minY)
  const n = pads.length
  const prefix = refPrefixOf(fp.ref)
  return {
    id,
    category: 'custom',
    refPrefix: prefix,
    name: '项目内元件 ' + n + 'P ' + w + '×' + h + 'mm',
    value: fp.value ?? '',
    footprint: { name: n + 'P-' + w + '×' + h + 'mm', pads, silkscreen },
    params: { 封装: w + '×' + h + 'mm', 焊盘数: String(n), 来源: '项目内已有元件' },
    tags: ['项目内元件']
  }
}

/** 板上已放置的非内置元件（按 libraryId 去重，保持出现顺序）。 */
export function componentsUsedByBoard(doc: PcbDocument): LibraryComponent[] {
  const out = new Map<string, LibraryComponent>()
  for (const fp of doc.footprints ?? []) {
    const id = fp.libraryId
    if (!id || out.has(id)) continue
    if (LIBRARY.some((c) => c.id === id)) continue
    const c = componentFromFootprint(fp)
    if (c) out.set(id, c)
  }
  return [...out.values()]
}
