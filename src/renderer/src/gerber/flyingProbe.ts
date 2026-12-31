// 用途：从 EasyEDA 导出的 FlyingProbeTesting.json（飞针测试文件）读取元件位号、所在层、引脚坐标/焊盘/网络——
// 这些是纯 Gerber 里没有的真实信息。zip 带这个文件时直接按它生成元件（位号/引脚号/网络准确），否则退回几何反推。
import type { Drill, PadShape, Point, PcbDocument } from '@/types/pcb'
import { fpPoint, footprintSide } from '@/lib/geo'
import type { LibraryComponent, LibraryPadSpec } from '@/types/library'
import { silkIslands, type RawPad, type SilkStroke, type InferredPart, type GerberInferenceResult } from './importComponents'

type Side = 'top' | 'bottom'

interface ProbePin {
  pin: string
  /** 文件坐标（mm，尚未决定符号方向） */
  x: number
  y: number
  shape: PadShape
  w: number
  h: number
  drill?: number
  net?: string
}

interface ProbeComp {
  name: string
  side: Side
  x: number
  y: number
  pins: ProbePin[]
}

export interface FlyingProbeData {
  comps: ProbeComp[]
}

/**
 * 把 PCB 元件/焊盘导出成 EasyEDA 飞针测试文件（FlyingProbeTesting.json）：位号、所在层、元件坐标、引脚号/坐标/焊盘尺寸/钻孔/网络。
 * 坐标与 Gerber 一样 Y 向上（内部 Y 取负），长度单位 mm；重新导入时 flyingProbe.ts 能据此还原位号/引脚/网络。
 */
export function buildFlyingProbeJson(doc: PcbDocument): string {
  const R3 = (v: number): number => Math.round(v * 1000) / 1000
  const compRows: unknown[][] = []
  const pinRows: unknown[][] = []
  let cno = 0
  let pno = 0
  for (const fp of doc.footprints) {
    const side = footprintSide(fp)
    const layer = side === 'bottom' ? 'B' : 'T'
    compRows.push([cno++, fp.ref, layer, R3(fp.x), R3(-fp.y), R3(fp.rotation)])
    fp.pads.forEach((pad, i) => {
      const w = fpPoint(fp, { x: pad.x, y: pad.y })
      const pin = pad.pin && pad.pin.trim() ? pad.pin.trim() : String(i + 1)
      const shape = pad.shape === 'rect' ? 'R' : pad.shape === 'circle' ? 'C' : 'O'
      const drill = pad.drill && pad.drill > 0 ? pad.drill : 0
      pinRows.push([
        pno++, `${fp.ref}_${pin}`, R3(w.x), R3(-w.y), layer,
        drill > 0 ? 'DIP' : 'SMD', pad.net ?? '', '', shape,
        R3(pad.w), R3(pad.h), drill > 0 ? R3(drill) : 0, drill > 0 ? R3(drill) : 0, 0
      ])
    })
  }
  return JSON.stringify({
    lengthUnit: 'mm',
    version: '1.1.0',
    components: {
      fields: ['COMPONENT_NO', 'COMPONENT_NAME', 'LAYER', 'X_COORDINATE', 'Y_COORDINATE', 'ANGLE'],
      rows: compRows
    },
    pins: {
      fields: ['PIN_NO', 'PIN_NAME', 'PIN_X', 'PIN_Y', 'LAYER', 'PIN_TYPE', 'NET_NAME', 'NET_TYPE', 'PAD_SHAPE', 'PAD_SIZEX', 'PAD_SIZEY', 'HOLE_SIZE', 'HOLE_LEN', 'PAD_ANGLE'],
      rows: pinRows
    }
  })
}

interface Box {
  x0: number
  y0: number
  x1: number
  y1: number
}

function R3(v: number): number {
  return Math.round(v * 1000) / 1000
}

function hashStr(s: string): string {
  let h = 0x811c9dc5
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return (h >>> 0).toString(36)
}

function num(v: unknown): number {
  const n = Number(v)
  return Number.isFinite(n) ? n : NaN
}

function boxGap(a: Box, b: Box): number {
  const dx = Math.max(a.x0 - b.x1, b.x0 - a.x1, 0)
  const dy = Math.max(a.y0 - b.y1, b.y0 - a.y1, 0)
  return Math.hypot(dx, dy)
}

const SHAPE_MAP: Record<string, PadShape> = { R: 'rect', C: 'circle', O: 'oval' }

/** 解析 FlyingProbeTesting.json（mil/mm 统一换算成 mm），不合法返回 null。 */
export function parseFlyingProbe(content: string): FlyingProbeData | null {
  let j: Record<string, unknown>
  try {
    j = JSON.parse(content) as Record<string, unknown>
  } catch {
    return null
  }
  if (!j || typeof j !== 'object') return null
  const compsT = j.components as { fields?: string[]; rows?: unknown[][] } | undefined
  const pinsT = j.pins as { fields?: string[]; rows?: unknown[][] } | undefined
  if (!compsT || !pinsT || !Array.isArray(compsT.rows) || !Array.isArray(pinsT.rows)) return null
  const cf = Array.isArray(compsT.fields) ? compsT.fields : []
  const pf = Array.isArray(pinsT.fields) ? pinsT.fields : []
  const ci = (k: string): number => cf.indexOf(k)
  const pi = (k: string): number => pf.indexOf(k)
  for (const k of ['COMPONENT_NAME', 'LAYER', 'X_COORDINATE', 'Y_COORDINATE']) if (ci(k) < 0) return null
  for (const k of ['PIN_NAME', 'PIN_X', 'PIN_Y', 'PAD_SHAPE', 'PAD_SIZEX', 'PAD_SIZEY']) if (pi(k) < 0) return null
  const factor = String(j.lengthUnit ?? '').trim().toLowerCase() === 'mm' ? 1 : 0.0254

  const pinByComp = new Map<string, Map<string, ProbePin>>()
  for (const row of pinsT.rows) {
    if (!Array.isArray(row)) continue
    const pn = String(row[pi('PIN_NAME')] ?? '').trim()
    const cut = pn.lastIndexOf('_')
    if (cut <= 0) continue
    const comp = pn.slice(0, cut)
    const pin = pn.slice(cut + 1).trim()
    if (!pin) continue
    const x = num(row[pi('PIN_X')]) * factor
    const y = num(row[pi('PIN_Y')]) * factor
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue
    const rawShape = String(row[pi('PAD_SHAPE')] ?? '').trim().toUpperCase()
    const shape: PadShape = SHAPE_MAP[rawShape] ?? 'rect'
    let w = num(row[pi('PAD_SIZEX')]) * factor
    let h = num(row[pi('PAD_SIZEY')]) * factor
    if (!(w > 0.02)) w = 0.3
    if (!(h > 0.02)) h = shape === 'circle' ? w : w
    if (shape === 'circle') {
      const d = Math.max(w, h)
      w = d
      h = d
    }
    const holeIdx = pi('HOLE_SIZE')
    const hole = holeIdx >= 0 ? num(row[holeIdx]) * factor : 0
    const netIdx = pi('NET_NAME')
    const net = netIdx >= 0 ? String(row[netIdx] ?? '').trim() || undefined : undefined
    let m = pinByComp.get(comp)
    if (!m) {
      m = new Map()
      pinByComp.set(comp, m)
    }
    // 通孔引脚在飞针文件里重复列两次（顶/底各一次），按 PIN_NAME 去重
    if (m.has(pin)) continue
    const pp: ProbePin = { pin, x, y, shape, w, h }
    if (hole > 0.02) pp.drill = hole
    if (net) pp.net = net
    m.set(pin, pp)
  }

  const comps: ProbeComp[] = []
  for (const row of compsT.rows) {
    if (!Array.isArray(row)) continue
    const name = String(row[ci('COMPONENT_NAME')] ?? '').trim()
    if (!name) continue
    const x = num(row[ci('X_COORDINATE')]) * factor
    const y = num(row[ci('Y_COORDINATE')]) * factor
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue
    const layer = String(row[ci('LAYER')] ?? 'T').trim().toUpperCase()
    const pins = [...(pinByComp.get(name)?.values() ?? [])]
    if (pins.length === 0) continue
    comps.push({ name, side: layer === 'B' ? 'bottom' : 'top', x, y, pins })
  }
  return comps.length > 0 ? { comps } : null
}

const PREFIX_TYPES: Record<string, string> = {
  BUZZER: '蜂鸣器', XTAL: '晶振', LED: '发光二极管', USB: 'USB 接口', OLED: '显示屏', LCD: '液晶屏',
  MIC: '麦克风', FUSE: '保险丝', KEY: '按键', POT: '电位器', SW: '按键 / 开关', BT: '电池座', BAT: '电池座',
  DS: '数码管 / 数码显示', TP: '测试点', FAN: '风扇', MOTOR: '电机', SPK: '扬声器', SP: '扬声器',
  R: '电阻', RN: '排阻', RP: '排阻', C: '电容', EC: '电解电容', L: '电感', FB: '磁珠', D: '二极管', Q: '三极管 / 场效应管',
  U: '集成电路', IC: '集成电路', J: '连接器 / 排针', P: '连接器', CN: '连接器', H: '排针',
  X: '晶振', Y: '晶振', F: '保险丝', T: '变压器', K: '继电器', S: '开关'
}
const PREFIX_KEYS = Object.keys(PREFIX_TYPES).sort((a, b) => b.length - a.length)

function deviceOf(prefix: string): string {
  for (const k of PREFIX_KEYS) if (prefix.startsWith(k)) return PREFIX_TYPES[k]
  return '元件'
}

function pinCompare(a: string, b: string): number {
  const na = /^\d+$/.test(a) ? Number(a) : NaN
  const nb = /^\d+$/.test(b) ? Number(b) : NaN
  if (Number.isFinite(na) && Number.isFinite(nb)) return na - nb
  if (Number.isFinite(na)) return -1
  if (Number.isFinite(nb)) return 1
  return a.localeCompare(b)
}

type WorkPin = ProbePin & { wx: number; wy: number }

interface WorkComp {
  comp: ProbeComp
  side: Side
  pins: WorkPin[]
  box: Box
  islands: { strokes: SilkStroke[] }[]
}

export interface FlyingProbeInference extends GerberInferenceResult {
  /** 采用飞针文件真值生成的元件数 */
  namedParts: number
}

const DIM_TOL = (v: number): number => Math.max(0.3, v * 0.4)

/** 飞针文件里的焊盘尺寸是逻辑朝向（未旋转），Gerber 光圈是板上旋转后的朝向：两种朝向都算命中。 */
function pinPadHit(p: WorkPin, q: RawPad): boolean {
  if (Math.abs(q.x - p.wx) > 0.22 || Math.abs(q.y - p.wy) > 0.22) return false
  const tw = DIM_TOL(p.w)
  const th = DIM_TOL(p.h)
  if (Math.abs(q.w - p.w) <= tw && Math.abs(q.h - p.h) <= th) return true
  if (p.shape !== 'circle' && Math.abs(q.w - p.h) <= th && Math.abs(q.h - p.w) <= tw) return true
  return false
}

/** 用飞针文件真值反推元件：位号/层/坐标/引脚号/焊盘/网络都来自文件；丝印按元件外框就近归属。 */
export function inferFromFlyingProbe(input: {
  data: FlyingProbeData
  pads: RawPad[]
  silk: Record<Side, SilkStroke[]>
  drills: Drill[]
}): FlyingProbeInference | null {
  const { data, pads, silk, drills } = input
  const totalPins = data.comps.reduce((n, c) => n + c.pins.length, 0)
  if (totalPins === 0) return null

  // 1) 坐标方向校验：飞针文件的 Y 方向/原点与 Gerber 的约定不总一样，用 4 种符号组合里焊盘命中率最高的
  const signs: [number, number][] = [[1, -1], [1, 1], [-1, -1], [-1, 1]]
  let bestSign: [number, number] = [1, -1]
  let bestHits = -1
  for (const [sx, sy] of signs) {
    let hits = 0
    for (const c of data.comps) {
      for (const p of c.pins) {
        const x = sx * p.x
        const y = sy * p.y
        if (pads.some((q) => Math.abs(q.x - x) <= 0.2 && Math.abs(q.y - y) <= 0.2)) hits++
      }
    }
    if (hits > bestHits) {
      bestHits = hits
      bestSign = [sx, sy]
    }
  }
  // 对不上 Gerber 焊盘（文件不是这块板的/坐标完全不同）就放弃真值，退回几何反推
  if (bestHits < Math.max(1, Math.ceil(totalPins * 0.4))) return null
  const [sx, sy] = bestSign

  const work: WorkComp[] = data.comps.map((c) => {
    const pins = c.pins.map((p) => ({ ...p, wx: sx * p.x, wy: sy * p.y }))
    let x0 = Infinity
    let y0 = Infinity
    let x1 = -Infinity
    let y1 = -Infinity
    for (const p of pins) {
      x0 = Math.min(x0, p.wx - p.w / 2)
      x1 = Math.max(x1, p.wx + p.w / 2)
      y0 = Math.min(y0, p.wy - p.h / 2)
      y1 = Math.max(y1, p.wy + p.h / 2)
    }
    return { comp: c, side: c.side, pins, box: { x0, y0, x1, y1 }, islands: [] }
  })

  // 2) 丝印岛归属：先看有没有哪个元件的全部引脚都被岛包住（电池大框/数码管外框），取外框中心离岛中心最近的；
  //    否则按到焊盘外框的距离就近归属（电阻两端括号、排针外框、按键圆形丝印）；跨很多元件的板名/logo 丢弃。
  for (const side of ['top', 'bottom'] as const) {
    const sideWork = work.filter((w) => w.side === side)
    if (sideWork.length === 0) continue
    for (const isl of silkIslands(silk[side] ?? [])) {
      const ib = isl.box
      const iw = ib.x1 - ib.x0
      const ih = ib.y1 - ib.y0
      if (Math.max(iw, ih) < 0.9) continue
      const icx = (ib.x0 + ib.x1) / 2
      const icy = (ib.y0 + ib.y1) / 2
      let target = -1
      let encDist = Infinity
      sideWork.forEach((w, k) => {
        const allIn = w.pins.every(
          (p) => p.wx >= ib.x0 - 0.4 && p.wx <= ib.x1 + 0.4 && p.wy >= ib.y0 - 0.4 && p.wy <= ib.y1 + 0.4
        )
        if (!allIn) return
        const cx = (w.box.x0 + w.box.x1) / 2
        const cy = (w.box.y0 + w.box.y1) / 2
        const d = Math.hypot(cx - icx, cy - icy)
        if (d < encDist) {
          encDist = d
          target = k
        }
      })
      if (target < 0) {
        let best = -1
        let bestScore = Infinity
        let close = 0
        sideWork.forEach((w, k) => {
          const gap = boxGap(ib, w.box)
          if (gap <= 0.25) close++
          const cx = (w.box.x0 + w.box.x1) / 2
          const cy = (w.box.y0 + w.box.y1) / 2
          const score = gap + 0.01 * Math.hypot(cx - icx, cy - icy)
          if (score < bestScore) {
            bestScore = score
            best = k
          }
        })
        if (best >= 0 && bestScore <= 0.8 && close <= 2) target = best
      }
      if (target >= 0 && Math.max(iw, ih) <= 80) sideWork[target].islands.push(isl)
    }
  }

  // 3) 生成封装（按 位号前缀 + 本地几何 去重）
  const partKeyToLib = new Map<string, LibraryComponent>()
  const nameOwners = new Map<string, string>()
  const components: LibraryComponent[] = []
  const parts: InferredPart[] = []
  for (const w of work) {
    const c = w.comp
    const origin = { x: R3(sx * c.x), y: R3(sy * c.y) }
    const mirror = w.side === 'bottom'
    const lx = (x: number): number => R3(mirror ? -(x - origin.x) : x - origin.x)
    const ly = (y: number): number => R3(y - origin.y)
    const pins = [...w.pins].sort((a, b) => pinCompare(a.pin, b.pin))
    const nets: Record<string, string> = {}
    const libPads: LibraryPadSpec[] = pins.map((p) => {
      // 以 Gerber 上实际画出的焊盘为准（旋转过的 oval/rect 尺寸已被交换），保证封装画出来和原板一致
      const hit = pads.find((q) => pinPadHit(p, q))
      const shape = hit ? hit.shape : p.shape
      const w = hit ? hit.w : p.w
      const h = hit ? hit.h : p.h
      const drill = hit?.drill && hit.drill > 0 ? hit.drill : p.drill
      const spec: LibraryPadSpec = { shape, x: lx(p.wx), y: ly(p.wy), w: R3(w), h: R3(h), pin: p.pin }
      if (drill && drill > 0) spec.drill = R3(drill)
      if (p.net) nets[p.pin] = p.net
      return spec
    })
    const silkLocal: Point[][] = w.islands.flatMap((isl) =>
      isl.strokes.map((s) => s.pts.map((pt) => ({ x: lx(pt.x), y: ly(pt.y) })))
    )
    const nPins = libPads.length
    const wmm = R3(w.box.x1 - w.box.x0)
    const hmm = R3(w.box.y1 - w.box.y0)
    const letters = /^([A-Za-z]+)/.exec(c.name)
    const prefix = letters ? letters[1].toUpperCase() : 'U'
    let pitch = Infinity
    for (let a = 0; a < pins.length; a++) {
      for (let b = a + 1; b < pins.length; b++) {
        const d = Math.hypot(pins[a].wx - pins[b].wx, pins[a].wy - pins[b].wy)
        if (d > 0.05 && d < pitch) pitch = d
      }
    }
    const keyA = JSON.stringify({
      prefix,
      pads: libPads.map((p) => [p.shape, p.x, p.y, p.w, p.h, p.drill ?? 0, p.pin]),
      silk: silkLocal.map((poly) => poly.map((pt) => [pt.x, pt.y]))
    })
    const keyB = JSON.stringify({
      prefix,
      pads: libPads.map((p) => [p.shape, -p.x, p.y, p.w, p.h, p.drill ?? 0, p.pin]),
      silk: silkLocal.map((poly) => poly.map((pt) => [-pt.x, pt.y]))
    })
    const key = keyA <= keyB ? keyA : keyB
    let lib = partKeyToLib.get(key)
    if (!lib) {
      const id = 'gerber-' + hashStr(key)
      const baseName = prefix + ' · ' + nPins + 'P ' + wmm + '×' + hmm + 'mm（Gerber 导入）'
      let name = baseName
      const owner = nameOwners.get(baseName)
      if (owner && owner !== id) {
        let k = 2
        while (nameOwners.has(baseName + ' #' + k)) k++
        name = baseName + ' #' + k
      }
      nameOwners.set(name, id)
      nameOwners.set(baseName, nameOwners.get(baseName) ?? id)
      const params: Record<string, string> = {
        封装: wmm + '×' + hmm + 'mm',
        焊盘数: String(nPins),
        来源: 'Gerber 导入（飞针测试文件）',
        器件推测: deviceOf(prefix) + '（按位号前缀 ' + prefix + '）'
      }
      if (isFinite(pitch)) params['焊盘间距'] = R3(pitch) + 'mm'
      lib = {
        id,
        category: 'custom',
        refPrefix: prefix,
        name,
        value: '',
        footprint: { name: 'Gerber-' + nPins + 'P-' + wmm + 'x' + hmm + 'mm', pads: libPads, silkscreen: silkLocal },
        params,
        tags: ['Gerber 导入', '导入封装']
      }
      partKeyToLib.set(key, lib)
      components.push(lib)
    }
    parts.push({ side: w.side, origin, lib, padIdx: [], nets, ref: c.name })
  }

  // 4) 真值引脚接管 Gerber 焊盘（含通孔在顶/底的重复盘）与钻孔
  const consumedSet = new Set<number>()
  const consumedDrills: number[] = []
  const usedDrills = new Set<number>()
  for (const w of work) {
    for (const p of w.pins) {
      for (let i = 0; i < pads.length; i++) {
        if (pinPadHit(p, pads[i])) consumedSet.add(i)
      }
      if (p.drill && p.drill > 0) {
        for (let di = 0; di < drills.length; di++) {
          if (usedDrills.has(di)) continue
          const d = drills[di]
          if (Math.abs(d.x - p.wx) <= 0.2 && Math.abs(d.y - p.wy) <= 0.2) {
            usedDrills.add(di)
            consumedDrills.push(di)
          }
        }
      }
    }
  }

  // 5) 剩下的带孔小圆盘 → 过孔
  const vias: { x: number; y: number; drill: number; diameter: number }[] = []
  for (let i = 0; i < pads.length; i++) {
    if (consumedSet.has(i)) continue
    const p = pads[i]
    if (p.shape !== 'circle') continue
    let drill = p.drill
    if (!drill || drill <= 0) {
      for (let di = 0; di < drills.length; di++) {
        if (usedDrills.has(di)) continue
        const d = drills[di]
        if (Math.abs(d.x - p.x) <= 0.12 && Math.abs(d.y - p.y) <= 0.12 && d.diameter > 0 && d.diameter <= Math.min(p.w, p.h) + 0.35) {
          drill = d.diameter
          break
        }
      }
    }
    if (!drill || drill <= 0) continue
    if (p.w > 1.35 || drill > 0.75) continue
    for (let di = 0; di < drills.length; di++) {
      if (usedDrills.has(di)) continue
      const d = drills[di]
      if (Math.abs(d.x - p.x) <= 0.12 && Math.abs(d.y - p.y) <= 0.12) {
        usedDrills.add(di)
        consumedDrills.push(di)
      }
    }
    consumedSet.add(i)
    // 通孔过孔在顶层/底层各有一个同位置圆盘：同位置同尺寸的圆盘一起算作已消费，避免残留铜区与过孔画两遍
    for (let j = 0; j < pads.length; j++) {
      const q = pads[j]
      if (q.shape === 'circle' && Math.abs(q.x - p.x) <= 0.05 && Math.abs(q.y - p.y) <= 0.05 && Math.abs(q.w - p.w) <= 0.05) {
        consumedSet.add(j)
      }
    }
    if (!vias.some((v) => Math.abs(v.x - p.x) <= 0.05 && Math.abs(v.y - p.y) <= 0.05)) {
      vias.push({ x: p.x, y: p.y, drill: R3(drill), diameter: R3(p.w) })
    }
  }

  return {
    parts,
    consumedPads: [...consumedSet],
    consumedDrills,
    components,
    vias,
    namedParts: parts.length
  }
}
