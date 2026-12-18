// 用途：「示例板」文档生成：7 个元件、5 条走线、2 个过孔、60×40 板框，并带上正确网络。
import type { PcbDocument } from '@/types/pcb'
import { newDocument, instantiateFootprint } from '@/store/pcbStore'
import { findComponent } from '@/library/catalog'
import { uid } from '@/lib/geo'

export function sampleDocument(name: string): PcbDocument {
  const doc = newDocument(name)
  doc.outline = [[{ x: 0, y: 0 }, { x: 60, y: 0 }, { x: 60, y: 40 }, { x: 0, y: 40 }]]
  const place = (id: string, x: number, y: number, rot: number, ref: string): void => {
    const lib = findComponent(id)
    if (lib) doc.footprints.push(instantiateFootprint(lib, x, y, rot, ref))
  }
  place('ic-soic8', 30, 20, 0, 'U1')
  place('r-0603', 12, 14, 0, 'R1')
  place('r-0603', 12, 22, 0, 'R2')
  place('c-0603', 12, 30, 0, 'C1')
  place('di-led0603', 20, 34, 0, 'D1')
  place('cn-4p', 50, 20, 0, 'J1')
  place('ot-testpoint', 48, 34, 0, 'TP1')
  const trace = (net: string, layer: 'top' | 'bottom', pts: [number, number][]): void => {
    doc.traces.push({ id: uid('t-'), net, layer, width: 0.3, points: pts.map(([x, y]) => ({ x, y })) })
  }
  trace('N1', 'top', [[12.9, 14], [22, 14], [26, 18.25], [28.095, 18.25]])
  trace('N2', 'top', [[12.9, 22], [27.5, 22], [29.365, 20.135], [29.365, 18.25]])
  trace('N3', 'top', [[12.9, 30], [24, 30], [26, 28], [30.635, 21.75]])
  trace('N4', 'top', [[31.905, 21.75], [42, 21.75], [44, 20], [47.19, 20]])
  trace('N5', 'bottom', [[36, 24], [40, 24]])
  doc.vias.push({ id: uid('v-'), net: 'N5', x: 36, y: 24, drill: 0.4, diameter: 0.8 })
  doc.vias.push({ id: uid('v-'), net: 'N5', x: 40, y: 24, drill: 0.4, diameter: 0.8 })
  doc.updatedAt = Date.now()
  return doc
}