// 用途：RS-274X 解析（光圈/D01-D03/G01-G03/G36-G37/LP 极性）、Excellon 钻孔解析、文件类型识别。
import type { Point } from '@/types/pcb'

export type GerberApertureType = 'circle' | 'rect' | 'oval' | 'polygon'

export interface GerberAperture {
  code: number
  type: GerberApertureType
  w: number
  h: number
  hole?: number
}

export type GerberPrimitive =
  | { kind: 'line'; polarity: 'dark' | 'clear'; aperture: number; from: Point; to: Point }
  | { kind: 'arc'; polarity: 'dark' | 'clear'; aperture: number; from: Point; to: Point; center: Point; cw: boolean }
  | { kind: 'flash'; polarity: 'dark' | 'clear'; aperture: number; at: Point }
  | { kind: 'region'; polarity: 'dark' | 'clear'; points: Point[] }

export interface ParsedGerber {
  units: 'mm' | 'in'
  apertures: GerberAperture[]
  primitives: GerberPrimitive[]
}

interface FsFormat {
  zero: 'L' | 'T' | 'D'
  mode: 'A' | 'I'
  int: number
  dec: number
}

function parseFsNumber(s: string, fs: FsFormat): number {
  let sign = 1
  let v = s
  if (v.startsWith('+')) v = v.slice(1)
  else if (v.startsWith('-')) {
    sign = -1
    v = v.slice(1)
  }
  if (fs.zero === 'D' || v.includes('.')) return sign * parseFloat(v)
  const total = fs.int + fs.dec
  v = fs.zero === 'L' ? v.padStart(total, '0') : v.padEnd(total, '0')
  const intPart = parseInt(v.slice(0, fs.int), 10) || 0
  const decPart = parseInt(v.slice(fs.int), 10) || 0
  return sign * (intPart + decPart / Math.pow(10, fs.dec))
}

export function looksLikeGerber(content: string): boolean {
  const head = content.slice(0, 20000)
  return /(%FS|%MO|ADD\d|\*%|G3[67]\*|D0*1\*)/i.test(head)
}

export function looksLikeDrill(name: string, content: string): boolean {
  const lower = name.toLowerCase()
  const ext = lower.split('.').pop() ?? ''
  const head = content.slice(0, 60000)
  if (['drl', 'exc', 'drd', 'tap', 'xln', 'ncd', 'nc', 'drc'].includes(ext)) return true
  if (lower.includes('drill') || lower.includes('钻孔')) return true
  const hasTool = /\bT\d+\s*C[\d.]+/i.test(head)
  if (hasTool && (/\bM48\b/i.test(head) || /\bG05\b/i.test(head) || /\bG90\b/i.test(head) || head.includes('%'))) return true
  if (hasTool && /^\s*X[+-]?[\d.]+Y[+-]?[\d.]+/im.test(head)) return true
  if (/\bM48\b/i.test(head) && /X[+-]?[\d.]+/i.test(head) && /Y[+-]?[\d.]+/i.test(head)) return true
  if (ext === 'txt' && hasTool) return true
  return false
}

export function parseGerber274X(content: string): ParsedGerber {
  const apertures: GerberAperture[] = []
  const primitives: GerberPrimitive[] = []
  let fs: FsFormat = { zero: 'L', mode: 'A', int: 2, dec: 4 }
  let units: 'mm' | 'in' = 'in'
  let current: Point = { x: 0, y: 0 }
  let aperture = 0
  let interp: 'linear' | 'cw' | 'ccw' = 'linear'
  let multiQuadrant = true
  let polarity: 'dark' | 'clear' = 'dark'
  let region: Point[] | null = null
  let regionPolarity: 'dark' | 'clear' = 'dark'
  let lastI = 0
  let lastJ = 0

  let body = content.replace(/\r\n?/g, '\n')

  body = body.replace(/%([^%]*)%/g, (_m, inner: string) => {
    for (const part of inner.split('*')) {
      if (!part) continue
      const code = part.slice(0, 2).toUpperCase()
      const rest = part.slice(2)
      if (code === 'FS') {
        const m = rest.match(/^(L|T|D)(A|I)(?:N\d+|G\d+)?X(\d)(\d)Y(\d)(\d)/i)
        if (m) {
          fs = {
            zero: m[1].toUpperCase() as FsFormat['zero'],
            mode: m[2].toUpperCase() as FsFormat['mode'],
            int: parseInt(m[3], 10),
            dec: parseInt(m[4], 10)
          }
        }
      } else if (code === 'MO') {
        units = rest.toUpperCase().startsWith('IN') ? 'in' : 'mm'
      } else if (code === 'AD') {
        const m = rest.match(/^D(\d+)([CROP])[,\s]+([^,*]+)/i)
        if (m) {
          const n = parseInt(m[1], 10)
          const t = m[2].toUpperCase()
          const dims = m[3].split(/[Xx]/).map((s) => parseFloat(s.trim()))
          if (t === 'C') apertures.push({ code: n, type: 'circle', w: dims[0], h: dims[0], hole: dims[1] })
          else if (t === 'R') apertures.push({ code: n, type: 'rect', w: dims[0], h: dims[1] ?? dims[0], hole: dims[2] })
          else if (t === 'O') apertures.push({ code: n, type: 'oval', w: dims[0], h: dims[1] ?? dims[0], hole: dims[2] })
          else apertures.push({ code: n, type: 'polygon', w: dims[0], h: dims[0] })
        }
      } else if (code === 'LP') {
        polarity = rest.toUpperCase().startsWith('C') ? 'clear' : 'dark'
      }
    }
    return ''
  })

  const tokens = body
    .split('*')
    .map((t) => t.replace(/[\s\n\r]+/g, '').toUpperCase())
    .filter(Boolean)

  const readCoord = (tok: string): Point | null => {
    let x: number | null = null
    let y: number | null = null
    let i: number | null = null
    let j: number | null = null
    const re = /([XYIJ])([+-]?\d+(?:\.\d+)?)/g
    let m: RegExpExecArray | null
    while ((m = re.exec(tok))) {
      const v = parseFsNumber(m[2], fs)
      if (m[1] === 'X') x = v
      else if (m[1] === 'Y') y = v
      else if (m[1] === 'I') i = v
      else j = v
    }
    if (x === null && y === null) return null
    if (i !== null) lastI = i
    if (j !== null) lastJ = j
    if (fs.mode === 'I') {
      return { x: current.x + (x ?? 0), y: current.y + (y ?? 0) }
    }
    return { x: x ?? current.x, y: y ?? current.y }
  }

  for (let raw of tokens) {
    if (raw.startsWith('G04')) continue

    if (region) {
      if (raw.startsWith('G37')) {
        if (region.length >= 3) {
          primitives.push({ kind: 'region', polarity: regionPolarity, points: region.map((p) => ({ ...p })) })
        }
        region = null
        continue
      }
      let r = raw.replace(/D0*[12]/, '').replace(/G0*[123]/, '')
      const p = readCoord(r)
      if (p) {
        current = p
        region.push({ ...p })
      }
      continue
    }

    let rest = raw
    const gm = /^G0*(\d+)/.exec(rest)
    if (gm) {
      const n = parseInt(gm[1], 10)
      if (n === 1) interp = 'linear'
      else if (n === 2) interp = 'cw'
      else if (n === 3) interp = 'ccw'
      else if (n === 36) {
        region = []
        regionPolarity = polarity
        continue
      } else if (n === 74) multiQuadrant = false
      else if (n === 75) multiQuadrant = true
      rest = rest.slice(gm[0].length)
      if (!rest) continue
    }

    const dm = /D0*(\d+)/.exec(rest)
    if (dm) {
      const n = parseInt(dm[1], 10)
      rest = rest.slice(0, dm.index) + rest.slice(dm.index + dm[0].length)
      if (n >= 10) {
        aperture = n
        if (!rest) continue
      } else {
        const prev = { ...current }
        const p = readCoord(rest)
        const target = p ?? prev
        if (n === 1 && !p) {
          continue
        }
        if (n === 1) {
          if (interp === 'linear' || !multiQuadrant) {
            // 单象限圆弧（G74）MVP 按弦近似处理
            primitives.push({ kind: 'line', polarity, aperture, from: prev, to: target })
          } else {
            primitives.push({
              kind: 'arc',
              polarity,
              aperture,
              from: prev,
              to: target,
              center: { x: prev.x + lastI, y: prev.y + lastJ },
              cw: interp === 'cw'
            })
          }
          current = target
        } else if (n === 2) {
          current = target
        } else if (n === 3) {
          current = target
          primitives.push({ kind: 'flash', polarity, aperture, at: { ...target } })
        }
        continue
      }
    }

    const p = readCoord(rest)
    if (p) {
      primitives.push({ kind: 'line', polarity, aperture, from: { ...current }, to: p })
      current = p
    }
  }

  // 单位换算：in -> mm
  if (units === 'in') {
    for (const ap of apertures) {
      ap.w *= 25.4
      ap.h *= 25.4
      if (ap.hole) ap.hole *= 25.4
    }
    for (const pr of primitives) {
      if (pr.kind === 'region') {
        for (const p of pr.points) {
          p.x *= 25.4
          p.y *= 25.4
        }
      } else if (pr.kind === 'flash') {
        pr.at.x *= 25.4
        pr.at.y *= 25.4
      } else {
        pr.from.x *= 25.4
        pr.from.y *= 25.4
        pr.to.x *= 25.4
        pr.to.y *= 25.4
        if (pr.kind === 'arc') {
          pr.center.x *= 25.4
          pr.center.y *= 25.4
        }
      }
    }
  }

  return { units: 'mm', apertures, primitives }
}

export interface ExcellonHole {
  x: number
  y: number
  diameter: number
  plated: boolean
}

function parseExcellonNumber(s: string, int: number, dec: number, zero: 'L' | 'T', units: string): number {
  let sign = 1
  let v = s
  if (v.startsWith('+')) v = v.slice(1)
  else if (v.startsWith('-')) {
    sign = -1
    v = v.slice(1)
  }
  if (v.includes('.')) {
    const n = parseFloat(v)
    return units === 'in' ? sign * n * 25.4 : sign * n
  }
  const total = int + dec
  v = zero === 'L' ? v.padStart(total, '0') : v.padEnd(total, '0')
  const val = (parseInt(v.slice(0, int), 10) || 0) + (parseInt(v.slice(int), 10) || 0) / Math.pow(10, dec)
  return units === 'in' ? sign * val * 25.4 : sign * val
}

export function parseExcellon(content: string): ExcellonHole[] {
  const tools = new Map<string, number>()
  const holes: ExcellonHole[] = []
  let units = 'in'
  let zero: 'L' | 'T' = 'L'
  let int = 2
  let dec = 4
  let current = 0

  const lines = content
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)

  for (const raw of lines) {
    const line = raw.toUpperCase()
    if (line.startsWith('INCH')) {
      units = 'in'
      const m = line.match(/INCH,(\d)(\d)/)
      if (m) {
        int = parseInt(m[1], 10)
        dec = parseInt(m[2], 10)
      }
    } else if (line.startsWith('METRIC')) {
      units = 'mm'
      const m = line.match(/METRIC,(\d)\.(\d)/)
      if (m) {
        int = parseInt(m[1], 10)
        dec = parseInt(m[2], 10)
      }
    } else if (/^T\d/.test(line)) {
      const m = line.match(/^T(\d+)(?:C([\d.]+))?/)
      if (m) {
        current = parseInt(m[1], 10)
        if (m[2]) tools.set(m[1], parseFloat(m[2]) * (units === 'in' ? 25.4 : 1))
      }
    } else if (line.startsWith('G05')) {
      zero = 'T'
    } else if (/^[XY]/.test(line)) {
      const xm = line.match(/X([+-]?[\d.]+)/)
      const ym = line.match(/Y([+-]?[\d.]+)/)
      if (xm && ym) {
        holes.push({
          x: parseExcellonNumber(xm[1], int, dec, zero, units),
          y: -parseExcellonNumber(ym[1], int, dec, zero, units),
          diameter: tools.get(String(current)) ?? 0.3,
          plated: true
        })
      }
    }
  }
  return holes
}