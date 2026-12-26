// 用途：IAgentHost 实现：读取当前 PCB、applyActions（放/移/转元件、走线、过孔、删除、设网络、改折线）、runTests、zoomTo、listLibrary。
import type { PcbDocument, Point, Via } from '@/types/pcb'
import type { LibraryComponent } from '@/types/library'
import type { IAgentHost, AgentContext, AgentAction, AgentTestReport, AgentActionResult, AgentUiState } from './types'
import { uid, pointInPolygon, dist } from '@/lib/geo'
import { instantiateFootprint, type PcbAction } from '@/store/pcbStore'
import { findAnyComponent, listAllComponents } from '@/library/custom'
import { nextNet, padWorldPosition } from '@/editor/tools'
import { runDrc } from './drc'

export interface AgentHostOptions {
  getSelection?: () => string[]
  zoomTo?: (points: Point[]) => void
  requestRef?: (prefix: string) => string
  /** 编辑器恢复整个文档（撤销整轮 Agent 修改用） */
  restoreDoc?: (doc: PcbDocument) => void
  getUiState?: () => AgentUiState
  selectIds?: (ids: string[]) => void
  setActiveLayer?: (layer: string) => void
}

export function createAgentHost(
  getDoc: () => PcbDocument,
  dispatch: (a: PcbAction) => void,
  opts: AgentHostOptions = {}
): IAgentHost {
  const listeners = new Set<(doc: PcbDocument) => void>()
  let checkpointDoc: PcbDocument | null = null

  const emit = (): void => {
    const d = getDoc()
    for (const l of listeners) l(d)
  }

  return {
    getContext(): AgentContext {
      const doc = getDoc()
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity
      for (const poly of doc.outline) {
        for (const p of poly) {
          minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x)
          minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y)
        }
      }
      const center = isFinite(minX) ? { x: (minX + maxX) / 2, y: (minY + maxY) / 2 } : { x: 0, y: 0 }
      return { doc, viewport: { center, scale: 1 }, selection: opts.getSelection ? opts.getSelection() : [] }
    },

    applyActions(actions: AgentAction[]): AgentActionResult {
      const applied: string[] = []
      const errors: string[] = []
      for (const a of actions) {
        const doc = getDoc()
        switch (a.type) {
          case 'move-footprint': {
            const fp = doc.footprints.find((f) => f.id === a.id)
            if (!fp) { errors.push('找不到元件 ' + a.id); break }
            dispatch({ type: 'move-footprint', id: a.id, x: a.x, y: a.y })
            applied.push('已移动 ' + fp.ref + ' 到 (' + a.x + ', ' + a.y + ')')
            break
          }
          case 'rotate-footprint': {
            const fp = doc.footprints.find((f) => f.id === a.id)
            if (!fp) { errors.push('找不到元件 ' + a.id); break }
            dispatch({ type: 'rotate-footprint', id: a.id, delta: a.delta })
            applied.push('已旋转 ' + fp.ref + ' ' + a.delta + '°')
            break
          }
          case 'place-footprint': {
            const lib = findAnyComponent(a.libraryId)
            if (!lib) { errors.push('元件库中找不到 ' + a.libraryId); break }
            const ref = a.ref && a.ref.trim() ? a.ref.trim() : (opts.requestRef ? opts.requestRef(lib.refPrefix) : lib.refPrefix + (doc.footprints.length + 1))
            const fp = instantiateFootprint(lib, a.x, a.y, a.rotation ?? 0, ref)
            dispatch({ type: 'add-footprint', fp })
            applied.push('已放置 ' + ref + '（' + lib.name + '）于 (' + a.x + ', ' + a.y + ')，id=' + fp.id)
            break
          }
          case 'add-trace': {
            const pts = (a.points || []).filter((p) => typeof p.x === 'number' && typeof p.y === 'number')
            if (pts.length < 2) { errors.push('走线至少需要 2 个点'); break }
            const net = a.net && a.net.trim() ? a.net.trim() : nextNet(doc)
            const tr = {
              id: uid('t-'),
              net,
              layer: a.layer || 'top',
              width: typeof a.width === 'number' && a.width > 0 ? a.width : doc.rules.defaultTraceWidth,
              points: pts
            }
            dispatch({ type: 'add-trace', trace: tr })
            applied.push('已添加走线 ' + tr.id + '（net ' + tr.net + '，' + tr.layer + ' 层，' + tr.width + 'mm，' + pts.length + ' 个点）')
            break
          }
          case 'add-via': {
            const v: Via = {
              id: uid('v-'),
              net: a.net && a.net.trim() ? a.net.trim() : nextNet(doc),
              x: a.x,
              y: a.y,
              drill: a.drill ?? doc.rules.defaultViaDrill,
              diameter: a.diameter ?? doc.rules.defaultViaDiameter
            }
            dispatch({ type: 'add-via', via: v })
            applied.push('已添加过孔 ' + v.id + ' 于 (' + a.x + ', ' + a.y + ')，net ' + v.net)
            break
          }
          case 'delete': {
            const ids = a.ids || []
            dispatch({ type: 'delete-ids', ids })
            applied.push('已删除 ' + ids.length + ' 个对象：' + ids.join(', '))
            break
          }
          case 'set-trace-points': {
            const tr = doc.traces.find((t) => t.id === a.id)
            if (!tr) { errors.push('找不到走线 ' + a.id); break }
            if (!Array.isArray(a.points) || a.points.length < 2) { errors.push('走线至少需要 2 个点'); break }
            dispatch({ type: 'set-trace-points', id: a.id, points: a.points })
            applied.push('已改写走线 ' + a.id + ' 为 ' + a.points.length + ' 个点')
            break
          }
          case 'set-net': {
            let okTarget = false
            if (a.target === 'pad') okTarget = doc.footprints.some((f) => f.pads.some((p) => p.id === a.id))
            else if (a.target === 'via') okTarget = doc.vias.some((v) => v.id === a.id)
            else if (a.target === 'trace') okTarget = doc.traces.some((t) => t.id === a.id)
            else if (a.target === 'copper') okTarget = Object.values(doc.copper).some((arr) => arr.some((r) => r.id === a.id))
            if (!okTarget) { errors.push('找不到 ' + a.target + ' 对象 ' + a.id); break }
            dispatch({ type: 'set-net', target: a.target, id: a.id, net: a.net })
            applied.push('已把 ' + a.target + ' ' + a.id + ' 的网络设为 ' + (a.net || '（清空）'))
            break
          }
          case 'set-trace-point': {
            const tr = doc.traces.find((t) => t.id === a.id)
            if (!tr) { errors.push('找不到走线 ' + a.id); break }
            if (a.index < 1 || a.index >= tr.points.length) { errors.push('走线 ' + a.id + ' 没有 index=' + a.index + ' 的节点（0 为起点，锁定）'); break }
            dispatch({ type: 'set-trace-point', id: a.id, index: a.index, point: a.point })
            applied.push('已把走线 ' + a.id + ' 的第 ' + a.index + ' 个节点移到 (' + a.point.x + ', ' + a.point.y + ')')
            break
          }
        }
      }
      emit()
      return { applied, errors }
    },

    async runTests(): Promise<AgentTestReport> {
      return runDrc(getDoc())
    },

    subscribe(listener: (doc: PcbDocument) => void): () => void {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },

    zoomTo(points: Point[]): void {
      if (opts.zoomTo && points.length > 0) opts.zoomTo(points)
    },

    listLibrary(): LibraryComponent[] {
      return listAllComponents()
    },

    checkpoint(): void {
      // 深拷贝一份当前文档作为整轮改动的回滚点
      try {
        checkpointDoc = JSON.parse(JSON.stringify(getDoc())) as PcbDocument
      } catch {
        checkpointDoc = getDoc()
      }
    },

    rollback(): void {
      if (!checkpointDoc) return
      const snap = checkpointDoc
      checkpointDoc = null
      if (opts.restoreDoc) opts.restoreDoc(snap)
      else dispatch({ type: 'load', doc: snap })
      emit()
    },

    captureSnapshot(): PcbDocument {
      try {
        return JSON.parse(JSON.stringify(getDoc())) as PcbDocument
      } catch {
        return getDoc()
      }
    },

    restoreSnapshot(doc: PcbDocument): void {
      let snap: PcbDocument
      try {
        snap = JSON.parse(JSON.stringify(doc)) as PcbDocument
      } catch {
        snap = doc
      }
      if (opts.restoreDoc) opts.restoreDoc(snap)
      else dispatch({ type: 'load', doc: snap })
      emit()
    },

    getUiState(): AgentUiState {
      return opts.getUiState ? opts.getUiState() : { activeLayer: 'top', grid: 0.5, mode: 'pcb' }
    },

    selectIds(ids: string[]): void {
      if (opts.selectIds) opts.selectIds(ids)
    },

    setActiveLayer(layer: string): void {
      if (opts.setActiveLayer) opts.setActiveLayer(layer)
    }
  }
}

export function footprintPadsWorld(doc: PcbDocument, fpId: string): Point[] {
  const fp = doc.footprints.find((f) => f.id === fpId)
  if (!fp) return []
  return fp.pads.map((p) => padWorldPosition(fp, p))
}