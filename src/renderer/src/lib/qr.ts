// 用途：零依赖 QR Code 编码器（字节模式、纠错等级 M、版本 1-10），返回布尔模块矩阵，供 React 绘制 SVG。
export interface QrMatrix {
  size: number
  modules: boolean[][]
}

// GF(256) 指数/对数表（本原多项式 0x11d）
const EXP = new Uint8Array(512)
const LOG = new Uint8Array(256)
;(() => {
  let x = 1
  for (let i = 0; i < 255; i++) {
    EXP[i] = x
    LOG[x] = i
    x <<= 1
    if (x & 0x100) x ^= 0x11d
  }
  for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255]
})()

function gfMul(a: number, b: number): number {
  return a === 0 || b === 0 ? 0 : EXP[LOG[a] + LOG[b]]
}

// 纠错等级 M 的 RS 分块表：ec=每块纠错码字数，blocks=各块数据码字数，align=校正图案中心坐标
const VERSIONS: { ec: number; blocks: number[]; align: number[] }[] = [
  { ec: 10, blocks: [16], align: [] },
  { ec: 16, blocks: [28], align: [6, 18] },
  { ec: 26, blocks: [44], align: [6, 22] },
  { ec: 18, blocks: [32, 32], align: [6, 26] },
  { ec: 24, blocks: [43, 43], align: [6, 30] },
  { ec: 16, blocks: [27, 27, 27, 27], align: [6, 34] },
  { ec: 18, blocks: [31, 31, 31, 31], align: [6, 22, 38] },
  { ec: 22, blocks: [38, 38, 39, 39], align: [6, 24, 42] },
  { ec: 22, blocks: [36, 36, 36, 37, 37], align: [6, 26, 46] },
  { ec: 26, blocks: [43, 43, 43, 43, 44], align: [6, 28, 50] }
]

function encodeData(bytes: Uint8Array, version: number, dataCodewords: number): number[] {
  const bits: number[] = []
  const push = (val: number, len: number): void => {
    for (let i = len - 1; i >= 0; i--) bits.push((val >>> i) & 1)
  }
  push(4, 4) // 字节模式
  push(bytes.length, version < 10 ? 8 : 16)
  for (const b of bytes) push(b, 8)
  const capBits = dataCodewords * 8
  for (let i = 0; i < 4 && bits.length < capBits; i++) bits.push(0)
  while (bits.length % 8 !== 0) bits.push(0)
  const out: number[] = []
  for (let i = 0; i < bits.length; i += 8) {
    let b = 0
    for (let j = 0; j < 8; j++) b = (b << 1) | bits[i + j]
    out.push(b)
  }
  const pads = [0xec, 0x11]
  let pi = 0
  while (out.length < dataCodewords) out.push(pads[pi++ % 2])
  return out
}

function rsGenerator(ec: number): number[] {
  let g = [1]
  for (let i = 0; i < ec; i++) {
    const next = new Array<number>(g.length + 1).fill(0)
    for (let j = 0; j < g.length; j++) {
      next[j] ^= g[j]
      next[j + 1] ^= gfMul(g[j], EXP[i])
    }
    g = next
  }
  return g
}

function rsEncode(data: number[], ec: number, gen: number[]): number[] {
  const rem = new Array<number>(ec).fill(0)
  for (const byte of data) {
    const factor = byte ^ rem[0]
    rem.shift()
    rem.push(0)
    if (factor !== 0) {
      for (let i = 0; i < ec; i++) rem[i] ^= gfMul(gen[i + 1], factor)
    }
  }
  return rem
}

function buildCodewords(data: number[], ver: { ec: number; blocks: number[] }): number[] {
  const gen = rsGenerator(ver.ec)
  const blocks: { data: number[]; ec: number[] }[] = []
  let offset = 0
  for (const len of ver.blocks) {
    const d = data.slice(offset, offset + len)
    offset += len
    blocks.push({ data: d, ec: rsEncode(d, ver.ec, gen) })
  }
  const out: number[] = []
  const maxLen = Math.max(...ver.blocks)
  for (let i = 0; i < maxLen; i++) {
    for (const b of blocks) if (i < b.data.length) out.push(b.data[i])
  }
  for (let i = 0; i < ver.ec; i++) {
    for (const b of blocks) out.push(b.ec[i])
  }
  return out
}

function bchDigit(data: number): number {
  let n = 0
  let v = data
  while (v !== 0) {
    n++
    v >>>= 1
  }
  return n
}

function formatBits(mask: number): number {
  const data = mask // 纠错等级 M = 00
  let d = data << 10
  while (bchDigit(d) - bchDigit(0x537) >= 0) d ^= 0x537 << (bchDigit(d) - bchDigit(0x537))
  return ((data << 10) | d) ^ 0x5412
}

function versionBits(version: number): number {
  let d = version << 12
  while (bchDigit(d) - bchDigit(0x1f25) >= 0) d ^= 0x1f25 << (bchDigit(d) - bchDigit(0x1f25))
  return (version << 12) | d
}

export function encodeQr(text: string): QrMatrix {
  const bytes = new TextEncoder().encode(text)
  let version = 0
  for (let i = 0; i < VERSIONS.length; i++) {
    const dataCodewords = VERSIONS[i].blocks.reduce((a, b) => a + b, 0)
    const headerBits = 4 + (i + 1 < 10 ? 8 : 16)
    const cap = Math.floor((dataCodewords * 8 - headerBits) / 8)
    if (bytes.length <= cap) {
      version = i + 1
      break
    }
  }
  if (version === 0) throw new Error('二维码内容过长')
  const ver = VERSIONS[version - 1]
  const totalData = ver.blocks.reduce((a, b) => a + b, 0)
  const codewords = buildCodewords(encodeData(bytes, version, totalData), ver)
  const size = 17 + 4 * version
  const modules: (boolean | null)[][] = Array.from({ length: size }, () => new Array<boolean | null>(size).fill(null))

  // 定位图案 + 分隔符
  const finder = (top: number, left: number): void => {
    for (let dr = -1; dr <= 7; dr++) {
      for (let dc = -1; dc <= 7; dc++) {
        const r = top + dr
        const c = left + dc
        if (r < 0 || r >= size || c < 0 || c >= size) continue
        const inFinder = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6
        let dark = false
        if (inFinder) {
          const edge = dr === 0 || dr === 6 || dc === 0 || dc === 6
          const inner = dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4
          dark = edge || inner
        }
        modules[r][c] = dark
      }
    }
  }
  finder(0, 0)
  finder(0, size - 7)
  finder(size - 7, 0)

  // 校正图案（中心已被定位图案占用的跳过）
  for (const r0 of ver.align) {
    for (const c0 of ver.align) {
      if (modules[r0][c0] !== null) continue
      for (let dr = -2; dr <= 2; dr++) {
        for (let dc = -2; dc <= 2; dc++) {
          modules[r0 + dr][c0 + dc] = Math.max(Math.abs(dr), Math.abs(dc)) !== 1
        }
      }
    }
  }

  // 时序图案
  for (let i = 8; i < size - 8; i++) {
    if (modules[6][i] === null) modules[6][i] = i % 2 === 0
    if (modules[i][6] === null) modules[i][6] = i % 2 === 0
  }

  // 固定暗模块 + 预留格式信息区域
  modules[size - 8][8] = true
  for (let i = 0; i < 9; i++) {
    if (i === 6) continue
    if (modules[8][i] === null) modules[8][i] = false
    if (modules[i][8] === null) modules[i][8] = false
  }
  for (let i = 0; i < 8; i++) {
    if (modules[8][size - 1 - i] === null) modules[8][size - 1 - i] = false
    if (modules[size - 1 - i][8] === null) modules[size - 1 - i][8] = false
  }

  // 预留版本信息区域（版本 >= 7）
  if (version >= 7) {
    for (let i = 0; i < 6; i++) {
      for (let j = 0; j < 3; j++) {
        if (modules[i][size - 11 + j] === null) modules[i][size - 11 + j] = false
        if (modules[size - 11 + j][i] === null) modules[size - 11 + j][i] = false
      }
    }
  }

  // 数据填充（右下角起蛇形走位，跳过第 6 列）
  const mask = 0
  const maskAt = (r: number, c: number): boolean => (r + c) % 2 === 0
  const totalBits = codewords.length * 8
  let bitIndex = 0
  let up = true
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5
    for (let i = 0; i < size; i++) {
      const r = up ? size - 1 - i : i
      for (let c = right; c >= right - 1; c--) {
        if (c < 0 || modules[r][c] !== null) continue
        let dark = false
        if (bitIndex < totalBits) {
          const byte = codewords[bitIndex >> 3]
          dark = ((byte >>> (7 - (bitIndex & 7))) & 1) === 1
          bitIndex++
        }
        modules[r][c] = dark !== maskAt(r, c)
      }
    }
    up = !up
  }

  // 写入格式信息
  const fmt = formatBits(mask)
  const fmtBit = (i: number): boolean => ((fmt >> i) & 1) === 1
  for (let i = 0; i < 15; i++) {
    const dark = fmtBit(i)
    if (i < 6) modules[i][8] = dark
    else if (i < 8) modules[i + 1][8] = dark
    else modules[size - 15 + i][8] = dark
  }
  for (let i = 0; i < 15; i++) {
    const dark = fmtBit(i)
    if (i < 8) modules[8][size - i - 1] = dark
    else if (i < 9) modules[8][15 - i] = dark
    else modules[8][15 - i - 1] = dark
  }
  modules[size - 8][8] = true

  // 写入版本信息
  if (version >= 7) {
    const vb = versionBits(version)
    for (let i = 0; i < 18; i++) {
      const dark = ((vb >> i) & 1) === 1
      modules[Math.floor(i / 3)][(i % 3) + size - 11] = dark
      modules[(i % 3) + size - 11][Math.floor(i / 3)] = dark
    }
  }

  return { size, modules: modules.map((row) => row.map((v) => Boolean(v))) }
}
