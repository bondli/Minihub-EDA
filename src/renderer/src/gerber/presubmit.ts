// 用途：打样前的制造可行性检查：板框 / 孔径 / 环宽 / 线宽 / 位号重复 + 复用 DRC。
import type { PcbDocument, Point } from '@/types/pcb'
import { runDrc } from '@/agent/drc'

export interface PreflightIssue {
  level: 'error' | 'warn'
  message: string
  ids?: string[]
}

function polyArea(pts: Point[]): number {
  let a = 0
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i]
    const q = pts[(i + 1) % pts.length]
    a += p.x * q.y - q.x * p.y
  }
  return Math.abs(a) / 2
}

export function manufacturingPreflight(doc: PcbDocument): PreflightIssue[] {
  const issues: PreflightIssue[] = []
  const seen = new Set<string>()
  const add = (level: 'error' | 'warn', message: string, ids?: string[]): void => {
    const key = level + '|' + message
    if (seen.has(key)) return
    seen.add(key)
    issues.push({ level, message, ids })
  }

  if (doc.outline.length === 0) add('error', '缺少板框：制造文件需要闭合的板框轮廓（GKO）')
  for (const p of doc.outline) {
    if (p.length < 3) add('error', '板框轮廓不完整（少于 3 个点），请重新画板框')
    else if (polyArea(p) < 0.5) add('error', '板框轮廓面积过小，请检查板框')
  }
  if (doc.footprints.length === 0) add('warn', '板上没有元件：导出的 BOM 与坐标文件会为空')

  for (const v of doc.vias) {
    if (v.diameter <= v.drill) add('error', '过孔外径必须大于钻孔：外径 ' + v.diameter.toFixed(2) + 'mm / 钻孔 ' + v.drill.toFixed(2) + 'mm', [v.id])
    else if ((v.diameter - v.drill) / 2 < 0.1) add('warn', '过孔环宽小于 0.10mm（外径 ' + v.diameter.toFixed(2) + ' / 钻孔 ' + v.drill.toFixed(2) + '）', [v.id])
    if (v.drill < 0.2) add('warn', '过孔钻孔 ' + v.drill.toFixed(2) + 'mm 小于 0.20mm，请确认板厂能力', [v.id])
  }

  for (const fp of doc.footprints) {
    if (fp.pads.length === 0) add('warn', fp.ref + ' 没有任何焊盘', [fp.id])
    for (const p of fp.pads) {
      if (!p.drill) continue
      const m = Math.min(p.w, p.h)
      if (p.drill >= m) add('error', fp.ref + ' 的焊盘钻孔 ' + p.drill.toFixed(2) + 'mm 大于等于焊盘尺寸 ' + p.w.toFixed(2) + '×' + p.h.toFixed(2) + 'mm', [fp.id, p.id])
      else if ((m - p.drill) / 2 < 0.08) add('warn', fp.ref + ' 的焊盘环宽小于 0.08mm', [fp.id, p.id])
    }
  }

  for (const t of doc.traces) {
    if (t.width < 0.1) add('warn', '走线宽度 ' + t.width.toFixed(2) + 'mm 小于 0.10mm，可能超出常见板厂工艺', [t.id])
  }

  const refs = new Map<string, number>()
  for (const fp of doc.footprints) refs.set(fp.ref, (refs.get(fp.ref) ?? 0) + 1)
  for (const [ref, n] of refs) {
    if (n > 1) add('warn', '位号重复：' + ref + ' 出现 ' + n + ' 次（BOM / 贴片坐标会冲突）')
  }

  const rep = runDrc(doc)
  for (const f of rep.findings) {
    add(f.severity === 'error' ? 'error' : 'warn', f.message, f.ids)
  }
  return issues
}
