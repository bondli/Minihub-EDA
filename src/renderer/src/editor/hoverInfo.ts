// 用途：悬停提示文案（编辑器画布与广场查看器共用）：按命中对象生成「名称 + 简介」。
import type { PcbDocument } from '@/types/pcb'
import { findAnyComponent } from '@/library/custom'
import { layerLabel } from '@/types/layers'

export interface HoverTipInfo {
  title: string
  desc: string
}

export function hoverInfoFor(doc: PcbDocument, kind: string, id: string): HoverTipInfo | null {
  if (kind === 'footprint') {
    const f = doc.footprints.find((x) => x.id === id)
    if (!f) return null
    const lib = f.libraryId ? findAnyComponent(f.libraryId) : undefined
    const auto = lib
      ? lib.name + '（' + (lib.footprint.name || '封装') + '）· ' + f.pads.length + ' 个焊盘' + (Object.keys(lib.params).length ? ' · ' + Object.entries(lib.params).map(([k, v]) => k + ' ' + v).join(' / ') : '')
      : '未填写简介'
    return { title: '元件 ' + f.ref + (f.value ? ' · ' + f.value : ''), desc: (f.desc || '').trim() || auto }
  }
  if (kind === 'trace') {
    const t = doc.traces.find((x) => x.id === id)
    if (!t) return null
    return {
      title: '导线 ' + (t.net || '未命名网络') + ' · ' + layerLabel(t.layer),
      desc: (t.desc || '').trim() || ('线宽 ' + t.width + 'mm · ' + t.points.length + ' 个节点')
    }
  }
  if (kind === 'via') {
    const v = doc.vias.find((x) => x.id === id)
    if (!v) return null
    return { title: '过孔 ' + (v.net || '未命名网络'), desc: '孔径 ' + v.drill + 'mm · 外径 ' + v.diameter + 'mm' }
  }
  if (kind === 'copper') {
    for (const l of Object.keys(doc.copper)) {
      const r = (doc.copper[l] ?? []).find((x) => x.id === id)
      if (r) return { title: '铜皮 · ' + layerLabel(l) + (r.net ? ' · ' + r.net : ''), desc: r.shape === 'trace' ? '走线铜区 · 宽 ' + (r.width ?? r.w ?? 0.2) + 'mm' : '铜区 ' + r.shape }
    }
    return null
  }
  if (kind === 'outline') {
    return { title: '板框', desc: '' }
  }
  return null
}
