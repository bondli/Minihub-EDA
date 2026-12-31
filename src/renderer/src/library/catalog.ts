// 用途：内置元件库（0603 常用件 + 0402/1206 贴片阻容感、二极管、三极管、IC、排针、端子、开关、电源等）+ findComponent(id)。
import type { LibraryComponent, LibraryPadSpec } from '@/types/library'
import type { Point } from '@/types/pcb'

function rectPad(x: number, y: number, w: number, h: number, pin?: string): LibraryPadSpec {
  return { shape: 'rect', x, y, w, h, pin }
}

function circlePad(x: number, y: number, d: number, drill?: number, pin?: string): LibraryPadSpec {
  return { shape: 'circle', x, y, w: d, h: d, drill, pin }
}

function rectSilk(x: number, y: number, w: number, h: number): Point[] {
  return [
    { x: -w / 2, y: -h / 2 },
    { x: w / 2, y: -h / 2 },
    { x: w / 2, y: h / 2 },
    { x: -w / 2, y: h / 2 }
  ]
}

function twoPadChip(
  id: string,
  category: string,
  refPrefix: string,
  name: string,
  value: string,
  bodyW: number,
  bodyH: number,
  padW: number,
  padH: number,
  padCx: number,
  params: Record<string, string>,
  tags: string[]
): LibraryComponent {
  return {
    id,
    category,
    refPrefix,
    name,
    value,
    footprint: {
      name,
      pads: [rectPad(-padCx, 0, padW, padH, '1'), rectPad(padCx, 0, padW, padH, '2')],
      silkscreen: [rectSilk(0, 0, bodyW, bodyH)]
    },
    params,
    tags
  }
}

const SOIC8: LibraryComponent = {
  id: 'ic-soic8',
  category: 'ic',
  refPrefix: 'U',
  name: 'SOIC-8',
  value: 'IC',
  footprint: {
    name: 'SOIC-8',
    pads: [
      rectPad(-1.905, -1.75, 1.75, 0.6, '1'),
      rectPad(-0.635, -1.75, 1.75, 0.6, '2'),
      rectPad(0.635, -1.75, 1.75, 0.6, '3'),
      rectPad(1.905, -1.75, 1.75, 0.6, '4'),
      rectPad(1.905, 1.75, 1.75, 0.6, '5'),
      rectPad(0.635, 1.75, 1.75, 0.6, '6'),
      rectPad(-0.635, 1.75, 1.75, 0.6, '7'),
      rectPad(-1.905, 1.75, 1.75, 0.6, '8')
    ],
    silkscreen: [rectSilk(0, 0, 3.2, 2.6)]
  },
  params: { 封装: 'SOIC-8', 引脚间距: '1.27mm', 类型: 'SMD' },
  tags: ['ic', '运放', '逻辑']
}

const SOT23: LibraryComponent = {
  id: 'tr-sot23',
  category: 'transistor',
  refPrefix: 'Q',
  name: 'SOT-23',
  value: '三极管',
  footprint: {
    name: 'SOT-23',
    pads: [
      rectPad(0.95, -0.95, 0.8, 0.7, '1'),
      rectPad(0.95, 0.95, 0.8, 0.7, '2'),
      rectPad(-0.95, 0, 0.8, 0.7, '3')
    ],
    silkscreen: [
      [
        { x: -1.5, y: -1.2 },
        { x: 1.5, y: -1.2 },
        { x: 1.5, y: 1.2 },
        { x: -0.7, y: 1.2 }
      ]
    ]
  },
  params: { 封装: 'SOT-23', 引脚数: '3', 类型: 'SMD' },
  tags: ['mosfet', '三极管']
}

const SOT223: LibraryComponent = {
  id: 'pw-sot223',
  category: 'power',
  refPrefix: 'Q',
  name: 'SOT-223',
  value: '稳压器',
  footprint: {
    name: 'SOT-223',
    pads: [
      rectPad(-1.15, -1.5, 1.0, 1.4, '1'),
      rectPad(0, -1.5, 1.0, 1.4, '2'),
      rectPad(1.15, -1.5, 1.0, 1.4, '3'),
      rectPad(0, 1.8, 3.1, 1.9, '4')
    ],
    silkscreen: [rectSilk(0, 0, 3.3, 3.0)]
  },
  params: { 封装: 'SOT-223', 引脚数: '4', 类型: 'SMD' },
  tags: ['ldo', '稳压', 'mosfet']
}

const SOD123: LibraryComponent = {
  id: 'di-sod123',
  category: 'diode',
  refPrefix: 'D',
  name: 'SOD-123',
  value: '二极管',
  footprint: {
    name: 'SOD-123',
    pads: [rectPad(-1.55, 0, 1.2, 1.1, '1'), rectPad(1.55, 0, 1.2, 1.1, '2')],
    silkscreen: [
      rectSilk(0, 0, 2.6, 1.6),
      [{ x: -0.9, y: -0.55 }, { x: -0.9, y: 0.55 }]
    ]
  },
  params: { 封装: 'SOD-123', 类型: 'SMD' },
  tags: ['二极管', '整流']
}

const LED0603: LibraryComponent = {
  id: 'di-led0603',
  category: 'diode',
  refPrefix: 'D',
  name: 'LED 0603',
  value: 'LED',
  footprint: {
    name: 'LED-0603',
    pads: [rectPad(-0.85, 0, 0.85, 0.85, '1'), rectPad(0.85, 0, 0.85, 0.85, '2')],
    silkscreen: [
      rectSilk(0, 0, 1.6, 0.8),
      [
        { x: -0.45, y: -0.55 },
        { x: -0.15, y: -0.55 },
        { x: -0.15, y: 0.55 },
        { x: -0.45, y: 0.55 },
        { x: -0.45, y: -0.55 }
      ]
    ]
  },
  params: { 封装: '0603', 颜色: '任意', 类型: 'SMD' },
  tags: ['led', '指示灯']
}

function header(id: string, pins: number): LibraryComponent {
  const pads: LibraryPadSpec[] = []
  for (let i = 0; i < pins; i++) {
    pads.push(circlePad(-((pins - 1) / 2 - i) * 2.54, 0, 1.6, 1.0, String(i + 1)))
  }
  return {
    id,
    category: 'connector',
    refPrefix: 'J',
    name: '排针 2.54 ' + pins + 'P',
    value: pins + 'P 排针',
    footprint: {
      name: 'HDR-2.54-' + pins + 'P',
      pads,
      silkscreen: [rectSilk(0, 0, pins * 2.54 + 1.0, 2.0)]
    },
    params: { 封装: '2.54mm 排针', 引脚数: String(pins), 类型: 'THT' },
    tags: ['排针', '连接器', '2.54']
  }
}

const XTAL3225: LibraryComponent = {
  id: 'xt-3225',
  category: 'crystal',
  refPrefix: 'Y',
  name: '晶振 3225',
  value: '8MHz',
  footprint: {
    name: 'XTAL-3225',
    pads: [
      rectPad(-1.1, -1.25, 1.0, 1.2, '1'),
      rectPad(1.1, -1.25, 1.0, 1.2, '2'),
      rectPad(1.1, 1.25, 1.0, 1.2, '3'),
      rectPad(-1.1, 1.25, 1.0, 1.2, '4')
    ],
    silkscreen: [rectSilk(0, 0, 3.2, 2.5)]
  },
  params: { 封装: '3225', 引脚数: '4', 类型: 'SMD' },
  tags: ['晶振', '时钟']
}

const SW6X6: LibraryComponent = {
  id: 'sw-6x6',
  category: 'switch',
  refPrefix: 'SW',
  name: '轻触开关 6×6',
  value: '按键',
  footprint: {
    name: 'SW-6x6',
    pads: [
      circlePad(-3.25, -2.25, 1.5, 1.1, '1'),
      circlePad(3.25, -2.25, 1.5, 1.1, '2'),
      circlePad(3.25, 2.25, 1.5, 1.1, '3'),
      circlePad(-3.25, 2.25, 1.5, 1.1, '4')
    ],
    silkscreen: [rectSilk(0, 0, 6.5, 6.5)]
  },
  params: { 封装: '6×6mm', 引脚数: '4', 类型: 'THT' },
  tags: ['按键', '轻触']
}

const TESTPOINT: LibraryComponent = {
  id: 'ot-testpoint',
  category: 'other',
  refPrefix: 'TP',
  name: '测试点',
  value: 'TP',
  footprint: {
    name: 'TESTPOINT',
    pads: [circlePad(0, 0, 1.0, undefined, '1')],
    silkscreen: [
      [
        { x: -0.8, y: -0.8 },
        { x: 0.8, y: -0.8 },
        { x: 0.8, y: 0.8 },
        { x: -0.8, y: 0.8 }
      ]
    ]
  },
  params: { 类型: 'SMD' },
  tags: ['测试点']
}

const BASE_LIBRARY: LibraryComponent[] = [
  twoPadChip('r-0603', 'resistor', 'R', '贴片电阻 0603', '10k', 1.6, 0.8, 0.95, 0.85, 0.9, { 封装: '0603', 额定功率: '0.1W', 容差: '±1%' }, ['电阻', '0603']),
  twoPadChip('r-0805', 'resistor', 'R', '贴片电阻 0805', '1k', 2.0, 1.25, 1.2, 0.95, 1.05, { 封装: '0805', 额定功率: '0.125W', 容差: '±1%' }, ['电阻', '0805']),
  twoPadChip('c-0603', 'capacitor', 'C', '贴片电容 0603', '100nF', 1.6, 0.8, 0.85, 0.85, 0.85, { 封装: '0603', 耐压: '50V', 介质: 'X7R' }, ['电容', '0603']),
  twoPadChip('c-0805', 'capacitor', 'C', '贴片电容 0805', '10uF', 2.0, 1.25, 1.0, 0.95, 1.0, { 封装: '0805', 耐压: '25V', 介质: 'X5R' }, ['电容', '0805']),
  twoPadChip('l-0805', 'inductor', 'L', '贴片电感 0805', '10uH', 2.0, 1.25, 1.0, 0.95, 1.0, { 封装: '0805', 额定电流: '500mA' }, ['电感', '0805']),
  twoPadChip('f-1206', 'fuse', 'F', '贴片保险丝 1206', '1A', 3.2, 1.6, 1.4, 1.2, 1.5, { 封装: '1206', 额定电流: '1A' }, ['保险丝', '1206']),
  LED0603,
  SOD123,
  SOT23,
  SOIC8,
  SOT223,
  header('cn-2p', 2),
  header('cn-3p', 3),
  header('cn-4p', 4),
  XTAL3225,
  SW6X6,
  TESTPOINT
]

// ---- 扩充内置元件：通用封装工厂 ----
function smdIC(id: string, name: string, pins: number, pitch: number, rowSpan: number, padW: number, padH: number, bodyW: number, bodyH: number, kind: string): LibraryComponent {
  const perRow = pins / 2
  const pads: LibraryPadSpec[] = []
  for (let i = 0; i < perRow; i++) {
    pads.push(rectPad(-((perRow - 1) / 2 - i) * pitch, -rowSpan / 2, padW, padH, String(i + 1)))
  }
  for (let i = 0; i < perRow; i++) {
    pads.push(rectPad(((perRow - 1) / 2 - i) * pitch, rowSpan / 2, padW, padH, String(perRow + i + 1)))
  }
  return {
    id, category: 'ic', refPrefix: 'U', name, value: 'IC',
    footprint: { name, pads, silkscreen: [rectSilk(0, 0, bodyW, bodyH)] },
    params: { 封装: name, 引脚数: String(pins), 引脚间距: pitch + 'mm', 类型: 'SMD' },
    tags: ['ic', '芯片', kind]
  }
}

function quadIC(id: string, name: string, perSide: number, pitch: number, span: number, padLong: number, padThin: number, body: number, kind: string): LibraryComponent {
  const pads: LibraryPadSpec[] = []
  const n = perSide
  for (let i = 0; i < n; i++) {
    const off = ((n - 1) / 2 - i) * pitch
    pads.push(rectPad(-span / 2, -off, padLong, padThin, String(i + 1)))
    pads.push(rectPad(off, span / 2, padThin, padLong, String(n + i + 1)))
    pads.push(rectPad(span / 2, off, padLong, padThin, String(2 * n + i + 1)))
    pads.push(rectPad(-off, -span / 2, padThin, padLong, String(3 * n + i + 1)))
  }
  return {
    id, category: 'ic', refPrefix: 'U', name, value: 'IC',
    footprint: { name, pads, silkscreen: [rectSilk(0, 0, body, body)] },
    params: { 封装: name, 引脚数: String(n * 4), 引脚间距: pitch + 'mm', 类型: 'SMD' },
    tags: ['ic', '芯片', kind]
  }
}

function dipIC(id: string, pins: number, rowGap: number): LibraryComponent {
  const perRow = pins / 2
  const pads: LibraryPadSpec[] = []
  for (let i = 0; i < perRow; i++) {
    const off = ((perRow - 1) / 2 - i) * 2.54
    pads.push(circlePad(-rowGap / 2, -off, 1.6, 0.8, String(i + 1)))
    pads.push(circlePad(rowGap / 2, off, 1.6, 0.8, String(perRow + i + 1)))
  }
  return {
    id, category: 'ic', refPrefix: 'U', name: 'DIP-' + pins, value: 'IC',
    footprint: { name: 'DIP-' + pins, pads, silkscreen: [rectSilk(0, 0, rowGap + 1.8, perRow * 2.54 + 0.8)] },
    params: { 封装: 'DIP-' + pins, 引脚数: String(pins), 引脚间距: '2.54mm', 类型: 'THT' },
    tags: ['ic', '芯片', '直插', 'dip']
  }
}

function gridHeader(id: string, cols: number, rows: number, label: string): LibraryComponent {
  const pitch = 2.54
  const pads: LibraryPadSpec[] = []
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const x = -((cols - 1) / 2 - c) * pitch
      const y = -((rows - 1) / 2 - r) * pitch
      pads.push(circlePad(x, y, 1.8, 1.0, String(r * cols + c + 1)))
    }
  }
  const name = label + ' 2.54 ' + cols + '×' + rows
  return {
    id, category: 'connector', refPrefix: 'J', name, value: cols * rows + 'P ' + label,
    footprint: { name: label.replace(/\s/g, '') + '-2.54-' + cols + 'x' + rows, pads, silkscreen: [rectSilk(0, 0, cols * pitch + 1.2, rows * pitch + 1.2)] },
    params: { 封装: '2.54mm ' + label, 引脚数: String(cols * rows), 类型: 'THT' },
    tags: [label, '连接器', '2.54']
  }
}

function thtLine(id: string, category: string, refPrefix: string, name: string, value: string, count: number, pitch: number, padD: number, drill: number, bodyW: number, bodyH: number, params: Record<string, string>, tags: string[]): LibraryComponent {
  const pads: LibraryPadSpec[] = []
  for (let i = 0; i < count; i++) pads.push(circlePad(-((count - 1) / 2 - i) * pitch, 0, padD, drill, String(i + 1)))
  return {
    id, category, refPrefix, name, value,
    footprint: { name, pads, silkscreen: [rectSilk(0, 0, bodyW, bodyH)] },
    params, tags
  }
}

function comp(id: string, category: string, refPrefix: string, name: string, value: string, footprintName: string, pads: LibraryPadSpec[], silk: Point[][], params: Record<string, string>, tags: string[]): LibraryComponent {
  return { id, category, refPrefix, name, value, footprint: { name: footprintName, pads, silkscreen: silk }, params, tags }
}

function smdSwitch(id: string, name: string, bodyW: number, bodyH: number, px: number, py: number): LibraryComponent {
  return comp(id, 'switch', 'SW', name, '按键', name, [rectPad(-px, -py, 1.0, 1.5, '1'), rectPad(px, -py, 1.0, 1.5, '2'), rectPad(px, py, 1.0, 1.5, '3'), rectPad(-px, py, 1.0, 1.5, '4')], [rectSilk(0, 0, bodyW, bodyH)], { 封装: bodyW + '×' + bodyH + 'mm', 引脚数: '4', 类型: 'SMD' }, ['按键', '轻触'])
}

function dipSwitch(id: string, n: number): LibraryComponent {
  const pads: LibraryPadSpec[] = []
  for (let i = 0; i < n; i++) {
    const y = ((n - 1) / 2 - i) * 2.54
    pads.push(circlePad(-3.81, y, 1.5, 0.9, String(i + 1)))
    pads.push(circlePad(3.81, y, 1.5, 0.9, String(i + 1 + n)))
  }
  return comp(id, 'switch', 'SW', '拨码开关 ' + n + 'P', n + 'P', 'DIP-SW-' + n + 'P', pads, [rectSilk(0, 0, 9.8, (n - 1) * 2.54 + 2.6)], { 封装: 'DIP 拨码 ' + n + 'P', 引脚数: String(n * 2), 类型: 'THT' }, ['拨码', '开关', 'dip'])
}

const EXTRA_LIBRARY: LibraryComponent[] = [
  // ---- 电阻 ----
  twoPadChip('r-0402', 'resistor', 'R', '贴片电阻 0402', '10k', 1.0, 0.5, 0.6, 0.6, 0.5, { 封装: '0402', 额定功率: '0.063W', 容差: '±1%' }, ['电阻', '0402']),
  twoPadChip('r-1206', 'resistor', 'R', '贴片电阻 1206', '10k', 3.2, 1.6, 1.4, 1.2, 1.5, { 封装: '1206', 额定功率: '0.25W', 容差: '±1%' }, ['电阻', '1206']),
  twoPadChip('r-2010', 'resistor', 'R', '贴片电阻 2010', '10k', 5.0, 2.5, 1.5, 2.6, 2.35, { 封装: '2010', 额定功率: '0.75W', 容差: '±1%' }, ['电阻', '2010']),
  twoPadChip('r-2512', 'resistor', 'R', '贴片电阻 2512', '10k', 6.3, 3.2, 1.8, 3.3, 3.0, { 封装: '2512', 额定功率: '1W', 容差: '±1%' }, ['电阻', '2512']),
  // ---- 电容 ----
  twoPadChip('c-0402', 'capacitor', 'C', '贴片电容 0402', '100nF', 1.0, 0.5, 0.55, 0.55, 0.48, { 封装: '0402', 耐压: '16V', 介质: 'X5R' }, ['电容', '0402']),
  twoPadChip('c-1206', 'capacitor', 'C', '贴片电容 1206', '10uF', 3.2, 1.6, 1.4, 1.2, 1.5, { 封装: '1206', 耐压: '25V', 介质: 'X5R' }, ['电容', '1206']),
  twoPadChip('c-1210', 'capacitor', 'C', '贴片电容 1210', '22uF', 3.2, 2.5, 1.4, 2.5, 1.5, { 封装: '1210', 耐压: '25V', 介质: 'X5R' }, ['电容', '1210']),
  twoPadChip('c-1812', 'capacitor', 'C', '贴片电容 1812', '10uF', 4.5, 3.2, 1.6, 3.4, 2.15, { 封装: '1812', 耐压: '50V', 介质: 'X7R' }, ['电容', '1812']),
  twoPadChip('c-tant-a', 'capacitor', 'C', '钽电容 A 型 3216', '10uF', 3.2, 1.6, 1.4, 1.6, 1.45, { 封装: '钽 A (3216)', 耐压: '16V' }, ['钽电容', '3216']),
  twoPadChip('c-tant-b', 'capacitor', 'C', '钽电容 B 型 3528', '22uF', 3.5, 2.8, 1.5, 2.8, 1.6, { 封装: '钽 B (3528)', 耐压: '16V' }, ['钽电容', '3528']),
  twoPadChip('c-tant-c', 'capacitor', 'C', '钽电容 C 型 6032', '47uF', 6.0, 3.2, 1.6, 3.2, 2.7, { 封装: '钽 C (6032)', 耐压: '16V' }, ['钽电容', '6032']),
  twoPadChip('c-tant-d', 'capacitor', 'C', '钽电容 D 型 7343', '100uF', 7.3, 4.3, 1.8, 4.3, 3.3, { 封装: '钽 D (7343)', 耐压: '10V' }, ['钽电容', '7343']),
  thtLine('c-elec-5x7', 'capacitor', 'C', '直插电解电容 5×7', '10uF', 2, 2.0, 1.8, 0.9, 5.2, 5.2, { 封装: '直插电解 5×7', 耐压: '25V', 类型: 'THT' }, ['电解电容', '直插']),
  thtLine('c-elec-63x11', 'capacitor', 'C', '直插电解电容 6.3×11', '100uF', 2, 2.5, 2.0, 1.0, 6.6, 6.6, { 封装: '直插电解 6.3×11', 耐压: '25V', 类型: 'THT' }, ['电解电容', '直插']),
  thtLine('c-elec-8x12', 'capacitor', 'C', '直插电解电容 8×12', '470uF', 2, 3.5, 2.2, 1.1, 8.3, 8.3, { 封装: '直插电解 8×12', 耐压: '25V', 类型: 'THT' }, ['电解电容', '直插']),
  // ---- 电感 / 磁珠 ----
  twoPadChip('l-0402', 'inductor', 'L', '贴片电感 0402', '10nH', 1.0, 0.5, 0.6, 0.6, 0.5, { 封装: '0402', 额定电流: '200mA' }, ['电感', '0402']),
  twoPadChip('l-0603', 'inductor', 'L', '贴片电感 0603', '1uH', 1.6, 0.8, 0.85, 0.85, 0.85, { 封装: '0603', 额定电流: '300mA' }, ['电感', '0603']),
  twoPadChip('l-1206', 'inductor', 'L', '贴片电感 1206', '10uH', 3.2, 1.6, 1.4, 1.2, 1.5, { 封装: '1206', 额定电流: '500mA' }, ['电感', '1206']),
  twoPadChip('l-1210', 'inductor', 'L', '贴片电感 1210', '22uH', 3.2, 2.5, 1.4, 2.5, 1.5, { 封装: '1210', 额定电流: '1A' }, ['电感', '1210']),
  twoPadChip('l-power-7x7', 'inductor', 'L', '贴片功率电感 7×7', '10uH', 7.0, 7.0, 1.8, 2.2, 2.9, { 封装: '7×7mm', 额定电流: '2A' }, ['功率电感', '7x7']),
  twoPadChip('l-power-10x10', 'inductor', 'L', '贴片功率电感 10×10', '22uH', 10.0, 10.0, 2.2, 3.0, 4.2, { 封装: '10×10mm', 额定电流: '4A' }, ['功率电感', '10x10']),
  thtLine('l-cd54', 'inductor', 'L', '直插工字电感 5×5', '10uH', 2, 5.0, 2.0, 1.0, 5.5, 5.5, { 封装: '工字电感', 额定电流: '1A', 类型: 'THT' }, ['电感', '直插']),
  twoPadChip('fb-0603', 'inductor', 'FB', '磁珠 0603', '600Ω@100MHz', 1.6, 0.8, 0.85, 0.85, 0.85, { 封装: '0603', 阻抗: '600Ω@100MHz' }, ['磁珠', '0603']),
  twoPadChip('fb-0805', 'inductor', 'FB', '磁珠 0805', '600Ω@100MHz', 2.0, 1.25, 1.0, 0.95, 1.0, { 封装: '0805', 阻抗: '600Ω@100MHz' }, ['磁珠', '0805']),
  // ---- 二极管 / LED ----
  twoPadChip('di-sod323', 'diode', 'D', 'SOD-323', '二极管', 1.7, 1.25, 0.9, 0.9, 1.05, { 封装: 'SOD-323', 类型: 'SMD' }, ['二极管', 'sod323']),
  twoPadChip('di-sod523', 'diode', 'D', 'SOD-523', '二极管', 1.2, 0.8, 0.7, 0.7, 0.7, { 封装: 'SOD-523', 类型: 'SMD' }, ['二极管', 'sod523']),
  twoPadChip('di-sma', 'diode', 'D', 'SMA (DO-214AC)', '二极管', 4.0, 2.6, 1.6, 2.5, 2.0, { 封装: 'SMA', 类型: 'SMD' }, ['二极管', 'sma']),
  twoPadChip('di-smb', 'diode', 'D', 'SMB (DO-214AA)', '二极管', 4.5, 3.5, 2.0, 3.2, 2.4, { 封装: 'SMB', 类型: 'SMD' }, ['二极管', 'smb']),
  twoPadChip('di-smc', 'diode', 'D', 'SMC (DO-214AB)', '二极管', 6.0, 5.2, 2.3, 4.8, 3.4, { 封装: 'SMC', 类型: 'SMD' }, ['二极管', 'smc']),
  thtLine('di-do41', 'diode', 'D', 'DO-41 直插二极管', '1N4007', 2, 10.0, 2.0, 1.0, 5.0, 3.2, { 封装: 'DO-41', 类型: 'THT' }, ['二极管', '直插', '整流']),
  twoPadChip('di-led0805', 'diode', 'D', 'LED 0805', 'LED', 2.0, 1.25, 1.0, 0.95, 0.95, { 封装: '0805', 颜色: '任意', 类型: 'SMD' }, ['led', '0805', '指示灯']),
  twoPadChip('di-led1206', 'diode', 'D', 'LED 1206', 'LED', 3.2, 1.6, 1.5, 1.3, 1.55, { 封装: '1206', 颜色: '任意', 类型: 'SMD' }, ['led', '1206', '指示灯']),
  comp('di-led5050', 'diode', 'D', 'RGB LED 5050', 'RGB', 'LED-5050', [rectPad(-1.8, -1.7, 1.5, 1.3, '1'), rectPad(-1.8, 1.7, 1.5, 1.3, '2'), rectPad(1.8, 1.7, 1.5, 1.3, '3'), rectPad(1.8, -1.7, 1.5, 1.3, '4')], [rectSilk(0, 0, 4.8, 4.8)], { 封装: '5050', 引脚数: '4', 类型: 'SMD' }, ['led', 'rgb', '5050']),
  comp('di-mb6s', 'diode', 'D', '整流桥 MB6S', '0.5A 600V', 'MB6S', [rectPad(-1.5, -1.3, 1.3, 1.4, '1'), rectPad(1.5, -1.3, 1.3, 1.4, '2'), rectPad(1.5, 1.3, 1.3, 1.4, '3'), rectPad(-1.5, 1.3, 1.3, 1.4, '4')], [rectSilk(0, 0, 4.6, 4.6)], { 封装: 'MBS (MB6S)', 引脚数: '4', 类型: 'SMD' }, ['整流桥', '二极管']),
  // ---- 三极管 / MOSFET ----
  comp('tr-sot323', 'transistor', 'Q', 'SOT-323', '三极管', 'SOT-323', [rectPad(0.65, -0.65, 0.7, 0.6, '1'), rectPad(0.65, 0.65, 0.7, 0.6, '2'), rectPad(-0.65, 0, 0.7, 0.6, '3')], [rectSilk(0, 0, 2.1, 1.8)], { 封装: 'SOT-323', 引脚数: '3', 类型: 'SMD' }, ['三极管', 'mosfet', 'sot323']),
  comp('tr-sot23-5', 'transistor', 'Q', 'SOT-23-5', '三极管/稳压', 'SOT-23-5', [rectPad(-1.1, -0.95, 0.75, 0.6, '1'), rectPad(-1.1, 0, 0.75, 0.6, '2'), rectPad(-1.1, 0.95, 0.75, 0.6, '3'), rectPad(1.1, -0.475, 0.75, 0.6, '4'), rectPad(1.1, 0.475, 0.75, 0.6, '5')], [rectSilk(0, 0, 2.9, 1.8)], { 封装: 'SOT-23-5', 引脚数: '5', 类型: 'SMD' }, ['三极管', 'mosfet', 'sot23-5', 'ldo']),
  comp('tr-sot23-6', 'transistor', 'Q', 'SOT-23-6', '三极管/稳压', 'SOT-23-6', [rectPad(-1.1, -0.95, 0.75, 0.6, '1'), rectPad(-1.1, 0, 0.75, 0.6, '2'), rectPad(-1.1, 0.95, 0.75, 0.6, '3'), rectPad(1.1, 0.95, 0.75, 0.6, '4'), rectPad(1.1, 0, 0.75, 0.6, '5'), rectPad(1.1, -0.95, 0.75, 0.6, '6')], [rectSilk(0, 0, 2.9, 1.8)], { 封装: 'SOT-23-6', 引脚数: '6', 类型: 'SMD' }, ['三极管', 'mosfet', 'sot23-6', 'dc-dc']),
  comp('tr-sot89', 'transistor', 'Q', 'SOT-89', '三极管/稳压', 'SOT-89', [rectPad(-1.5, -0.75, 0.9, 0.8, '1'), rectPad(-1.5, 0.75, 0.9, 0.8, '2'), rectPad(1.4, 0, 2.2, 3.0, '3')], [rectSilk(0, 0, 4.5, 4.2)], { 封装: 'SOT-89', 引脚数: '3', 类型: 'SMD' }, ['三极管', '稳压', 'sot89']),
  thtLine('tr-to92', 'transistor', 'Q', 'TO-92', '三极管', 3, 1.27, 1.1, 0.7, 4.6, 3.4, { 封装: 'TO-92', 引脚数: '3', 引脚间距: '1.27mm', 类型: 'THT' }, ['三极管', 'mosfet', 'to92']),
  comp('tr-to252', 'transistor', 'Q', 'TO-252 (DPAK)', 'MOSFET/稳压', 'TO-252', [rectPad(-2.28, -2.0, 1.3, 2.4, '1'), rectPad(2.28, -2.0, 1.3, 2.4, '2'), rectPad(0, 2.3, 5.8, 5.2, '3')], [rectSilk(0, 0, 10.0, 10.6)], { 封装: 'TO-252 (DPAK)', 引脚数: '3', 类型: 'SMD' }, ['mosfet', 'dpak', '稳压']),
  comp('tr-to263', 'transistor', 'Q', 'TO-263 (D2PAK)', 'MOSFET/稳压', 'TO-263', [rectPad(-2.54, -2.8, 1.4, 2.8, '1'), rectPad(2.54, -2.8, 1.4, 2.8, '2'), rectPad(0, 2.8, 9.0, 5.4, '3')], [rectSilk(0, 0, 10.6, 11.8)], { 封装: 'TO-263 (D2PAK)', 引脚数: '3', 类型: 'SMD' }, ['mosfet', 'd2pak', '稳压']),
  comp('tr-to220', 'transistor', 'Q', 'TO-220', 'MOSFET/NPN', 'TO-220', [circlePad(-2.54, 0, 1.8, 1.0, '1'), circlePad(0, 0, 1.8, 1.0, '2'), circlePad(2.54, 0, 1.8, 1.0, '3'), { shape: 'rect', x: 0, y: 2.4, w: 8.5, h: 5.2 }], [rectSilk(0, 0.8, 10.2, 11.2)], { 封装: 'TO-220', 引脚数: '3', 类型: 'THT' }, ['mosfet', '三极管', 'to220']),
  // ---- 集成电路 ----
  smdIC('ic-soic14', 'SOIC-14', 14, 1.27, 5.4, 1.8, 0.6, 8.62, 3.9, 'soic'),
  smdIC('ic-soic16', 'SOIC-16', 16, 1.27, 5.4, 1.8, 0.6, 9.89, 3.9, 'soic'),
  smdIC('ic-tssop8', 'TSSOP-8', 8, 0.65, 4.4, 1.4, 0.42, 2.95, 3.6, 'tssop'),
  smdIC('ic-tssop14', 'TSSOP-14', 14, 0.65, 4.4, 1.4, 0.42, 5.2, 3.6, 'tssop'),
  smdIC('ic-tssop16', 'TSSOP-16', 16, 0.65, 4.4, 1.4, 0.42, 5.85, 3.6, 'tssop'),
  smdIC('ic-tssop20', 'TSSOP-20', 20, 0.65, 4.4, 1.4, 0.42, 6.85, 3.6, 'tssop'),
  smdIC('ic-tssop28', 'TSSOP-28', 28, 0.65, 4.4, 1.4, 0.42, 9.45, 3.6, 'tssop'),
  smdIC('ic-msop8', 'MSOP-8', 8, 0.65, 4.4, 1.4, 0.42, 3.0, 3.0, 'msop'),
  smdIC('ic-msop10', 'MSOP-10', 10, 0.5, 4.4, 1.4, 0.38, 3.0, 3.0, 'msop'),
  quadIC('ic-qfn16', 'QFN-16', 4, 0.65, 3.4, 0.8, 0.3, 4.0, 'qfn'),
  quadIC('ic-qfn20', 'QFN-20', 5, 0.65, 3.4, 0.8, 0.3, 4.0, 'qfn'),
  quadIC('ic-qfn24', 'QFN-24', 6, 0.5, 3.4, 0.8, 0.28, 4.0, 'qfn'),
  quadIC('ic-qfn32', 'QFN-32', 8, 0.5, 4.4, 0.8, 0.28, 5.0, 'qfn'),
  quadIC('ic-qfn40', 'QFN-40', 10, 0.5, 5.2, 0.8, 0.28, 6.0, 'qfn'),
  quadIC('ic-qfn48', 'QFN-48', 12, 0.5, 6.2, 0.85, 0.28, 7.0, 'qfn'),
  quadIC('ic-qfp32', 'LQFP-32', 8, 0.8, 8.9, 1.6, 0.45, 7.0, 'lqfp'),
  quadIC('ic-qfp44', 'LQFP-44', 11, 0.8, 11.2, 1.7, 0.45, 10.0, 'lqfp'),
  quadIC('ic-lqfp48', 'LQFP-48', 12, 0.5, 8.9, 1.5, 0.3, 7.0, 'lqfp'),
  quadIC('ic-lqfp64', 'LQFP-64', 16, 0.5, 11.2, 1.6, 0.3, 10.0, 'lqfp'),
  quadIC('ic-lqfp100', 'LQFP-100', 25, 0.5, 15.8, 1.6, 0.28, 14.0, 'lqfp'),
  dipIC('ic-dip8', 8, 7.62),
  dipIC('ic-dip14', 14, 7.62),
  dipIC('ic-dip16', 16, 7.62),
  dipIC('ic-dip18', 18, 7.62),
  dipIC('ic-dip20', 20, 7.62),
  dipIC('ic-dip28', 28, 15.24),
  dipIC('ic-dip40', 40, 15.24),
  // ---- 连接器 ----
  header('cn-5p', 5),
  header('cn-6p', 6),
  header('cn-8p', 8),
  header('cn-10p', 10),
  header('cn-12p', 12),
  header('cn-16p', 16),
  header('cn-20p', 20),
  gridHeader('cn-2x4', 4, 2, '排针'),
  gridHeader('cn-2x6', 6, 2, '排针'),
  gridHeader('cn-2x10', 10, 2, '排针'),
  gridHeader('cn-2x20', 20, 2, '排针'),
  gridHeader('cn-f-4p', 4, 1, '排母'),
  gridHeader('cn-f-8p', 8, 1, '排母'),
  gridHeader('cn-f-2x4', 4, 2, '排母'),
  comp('jst-ph-2p', 'connector', 'J', 'JST PH 2.0 2P', '2P', 'JST-PH-2P', [rectPad(-1.0, 0, 1.2, 2.0, '1'), rectPad(1.0, 0, 1.2, 2.0, '2')], [rectSilk(0, 0, 4.8, 4.4)], { 封装: 'JST PH 2.0', 引脚数: '2', 类型: 'SMD' }, ['jst', 'ph2.0', '连接器']),
  comp('jst-ph-3p', 'connector', 'J', 'JST PH 2.0 3P', '3P', 'JST-PH-3P', [rectPad(-2.0, 0, 1.2, 2.0, '1'), rectPad(0, 0, 1.2, 2.0, '2'), rectPad(2.0, 0, 1.2, 2.0, '3')], [rectSilk(0, 0, 6.8, 4.4)], { 封装: 'JST PH 2.0', 引脚数: '3', 类型: 'SMD' }, ['jst', 'ph2.0', '连接器']),
  comp('jst-ph-4p', 'connector', 'J', 'JST PH 2.0 4P', '4P', 'JST-PH-4P', [rectPad(-3.0, 0, 1.2, 2.0, '1'), rectPad(-1.0, 0, 1.2, 2.0, '2'), rectPad(1.0, 0, 1.2, 2.0, '3'), rectPad(3.0, 0, 1.2, 2.0, '4')], [rectSilk(0, 0, 8.8, 4.4)], { 封装: 'JST PH 2.0', 引脚数: '4', 类型: 'SMD' }, ['jst', 'ph2.0', '连接器']),
  comp('jst-xh-2p', 'connector', 'J', 'JST XH 2.54 2P', '2P', 'JST-XH-2P', [rectPad(-1.27, 0, 1.4, 2.2, '1'), rectPad(1.27, 0, 1.4, 2.2, '2')], [rectSilk(0, 0, 5.4, 4.8)], { 封装: 'JST XH 2.54', 引脚数: '2', 类型: 'THT' }, ['jst', 'xh2.54', '连接器']),
  comp('jst-xh-3p', 'connector', 'J', 'JST XH 2.54 3P', '3P', 'JST-XH-3P', [rectPad(-2.54, 0, 1.4, 2.2, '1'), rectPad(0, 0, 1.4, 2.2, '2'), rectPad(2.54, 0, 1.4, 2.2, '3')], [rectSilk(0, 0, 7.9, 4.8)], { 封装: 'JST XH 2.54', 引脚数: '3', 类型: 'THT' }, ['jst', 'xh2.54', '连接器']),
  comp('jst-xh-4p', 'connector', 'J', 'JST XH 2.54 4P', '4P', 'JST-XH-4P', [rectPad(-3.81, 0, 1.4, 2.2, '1'), rectPad(-1.27, 0, 1.4, 2.2, '2'), rectPad(1.27, 0, 1.4, 2.2, '3'), rectPad(3.81, 0, 1.4, 2.2, '4')], [rectSilk(0, 0, 10.5, 4.8)], { 封装: 'JST XH 2.54', 引脚数: '4', 类型: 'THT' }, ['jst', 'xh2.54', '连接器']),
  thtLine('cn-term-508-2p', 'connector', 'J', '接线端子 5.08 2P', '2P', 2, 5.08, 2.4, 1.3, 11.4, 5.8, { 封装: '5.08mm 接线端子', 引脚数: '2', 类型: 'THT' }, ['接线端子', '5.08']),
  thtLine('cn-term-508-3p', 'connector', 'J', '接线端子 5.08 3P', '3P', 3, 5.08, 2.4, 1.3, 16.6, 5.8, { 封装: '5.08mm 接线端子', 引脚数: '3', 类型: 'THT' }, ['接线端子', '5.08']),
  thtLine('cn-term-35-2p', 'connector', 'J', '接线端子 3.5 2P', '2P', 2, 3.5, 1.9, 1.0, 8.2, 4.4, { 封装: '3.5mm 接线端子', 引脚数: '2', 类型: 'THT' }, ['接线端子', '3.5']),
  thtLine('cn-term-35-3p', 'connector', 'J', '接线端子 3.5 3P', '3P', 3, 3.5, 1.9, 1.0, 11.8, 4.4, { 封装: '3.5mm 接线端子', 引脚数: '3', 类型: 'THT' }, ['接线端子', '3.5']),
  comp('cn-usbc16', 'connector', 'J', 'USB Type-C 16P 母座', 'USB-C', 'USB-C-16P', [
    rectPad(-1.75, -2.2, 0.3, 1.3, '1'), rectPad(-1.25, -2.2, 0.3, 1.3, '2'), rectPad(-0.75, -2.2, 0.3, 1.3, '3'), rectPad(-0.25, -2.2, 0.3, 1.3, '4'), rectPad(0.25, -2.2, 0.3, 1.3, '5'), rectPad(0.75, -2.2, 0.3, 1.3, '6'), rectPad(1.25, -2.2, 0.3, 1.3, '7'), rectPad(1.75, -2.2, 0.3, 1.3, '8'),
    rectPad(1.75, 2.2, 0.3, 1.3, '9'), rectPad(1.25, 2.2, 0.3, 1.3, '10'), rectPad(0.75, 2.2, 0.3, 1.3, '11'), rectPad(0.25, 2.2, 0.3, 1.3, '12'), rectPad(-0.25, 2.2, 0.3, 1.3, '13'), rectPad(-0.75, 2.2, 0.3, 1.3, '14'), rectPad(-1.25, 2.2, 0.3, 1.3, '15'), rectPad(-1.75, 2.2, 0.3, 1.3, '16'),
    rectPad(-4.32, -1.6, 1.1, 1.7, '17'), rectPad(4.32, -1.6, 1.1, 1.7, '18'), rectPad(4.32, 1.6, 1.1, 1.7, '19'), rectPad(-4.32, 1.6, 1.1, 1.7, '20')
  ], [rectSilk(0, 0, 8.9, 4.6)], { 封装: 'Type-C 16P', 引脚数: '16 + 4 外壳', 类型: 'SMD' }, ['usb', 'type-c', '连接器']),
  comp('cn-dc005', 'connector', 'J', 'DC 电源座 DC-005', '5.5×2.1', 'DC-005', [circlePad(0, 0, 2.6, 1.3, '1'), rectPad(3.2, -1.6, 1.8, 1.6, '2'), rectPad(3.2, 1.6, 1.8, 1.6, '3')], [rectSilk(0, 0, 9.2, 4.6)], { 封装: 'DC-005', 引脚数: '3', 类型: 'THT' }, ['dc', '电源座', '连接器']),
  // ---- 电源器件 ----
  { ...SOT223, id: 'pw-ams1117', name: 'AMS1117 稳压器', value: 'AMS1117-3.3', params: { 封装: 'SOT-223', 输出: '3.3V', 类型: 'SMD' }, tags: ['ldo', '稳压', 'ams1117'] },
  { ...SOT223, id: 'pw-78m05', name: '78M05 稳压器', value: '5V', params: { 封装: 'SOT-223', 输出: '5V', 类型: 'SMD' }, tags: ['稳压', '7805', '5v'] },
  comp('pw-lm7805', 'power', 'U', '7805 三端稳压', '5V', 'TO-220', [circlePad(-2.54, 0, 1.8, 1.0, '1'), circlePad(0, 0, 1.8, 1.0, '2'), circlePad(2.54, 0, 1.8, 1.0, '3'), { shape: 'rect', x: 0, y: 2.4, w: 8.5, h: 5.2 }], [rectSilk(0, 0.8, 10.2, 11.2)], { 封装: 'TO-220', 输出: '5V', 引脚数: '3', 类型: 'THT' }, ['稳压', '5v', 'to220', '7805']),
  comp('pw-lm317', 'power', 'U', 'LM317 可调稳压', '1.25-37V', 'TO-220', [circlePad(-2.54, 0, 1.8, 1.0, '1'), circlePad(0, 0, 1.8, 1.0, '2'), circlePad(2.54, 0, 1.8, 1.0, '3'), { shape: 'rect', x: 0, y: 2.4, w: 8.5, h: 5.2 }], [rectSilk(0, 0.8, 10.2, 11.2)], { 封装: 'TO-220', 输出: '可调', 引脚数: '3', 类型: 'THT' }, ['稳压', 'lm317', 'to220']),
  comp('pw-lm2596', 'power', 'U', 'LM2596S-5.0 降压模块', '5V 3A', 'TO-263-5', [rectPad(-3.4, -2.4, 0.9, 2.4, '1'), rectPad(-1.7, -2.4, 0.9, 2.4, '2'), rectPad(0, -2.4, 0.9, 2.4, '3'), rectPad(1.7, -2.4, 0.9, 2.4, '4'), rectPad(3.4, -2.4, 0.9, 2.4, '5'), rectPad(0, 2.6, 9.6, 4.6, '6')], [rectSilk(0, 0, 10.4, 10.0)], { 封装: 'TO-263-5', 引脚数: '5 + 散热焊盘(6)', 类型: 'SMD' }, ['降压', 'dc-dc', 'lm2596']),
  // ---- 晶振 ----
  comp('xt-2016', 'crystal', 'Y', '晶振 2016', '32.768kHz', 'XTAL-2016', [rectPad(-0.75, -0.65, 0.8, 0.9, '1'), rectPad(0.75, -0.65, 0.8, 0.9, '2'), rectPad(0.75, 0.65, 0.8, 0.9, '3'), rectPad(-0.75, 0.65, 0.8, 0.9, '4')], [rectSilk(0, 0, 2.0, 1.6)], { 封装: '2016', 引脚数: '4', 类型: 'SMD' }, ['晶振', '时钟']),
  comp('xt-2520', 'crystal', 'Y', '晶振 2520', '16MHz', 'XTAL-2520', [rectPad(-0.95, -0.8, 1.0, 1.1, '1'), rectPad(0.95, -0.8, 1.0, 1.1, '2'), rectPad(0.95, 0.8, 1.0, 1.1, '3'), rectPad(-0.95, 0.8, 1.0, 1.1, '4')], [rectSilk(0, 0, 2.5, 2.0)], { 封装: '2520', 引脚数: '4', 类型: 'SMD' }, ['晶振', '时钟']),
  comp('xt-5032', 'crystal', 'Y', '晶振 5032', '8MHz', 'XTAL-5032', [rectPad(-1.9, -1.3, 1.3, 1.5, '1'), rectPad(1.9, -1.3, 1.3, 1.5, '2'), rectPad(1.9, 1.3, 1.3, 1.5, '3'), rectPad(-1.9, 1.3, 1.3, 1.5, '4')], [rectSilk(0, 0, 5.0, 3.2)], { 封装: '5032', 引脚数: '4', 类型: 'SMD' }, ['晶振', '时钟']),
  thtLine('xt-hc49s', 'crystal', 'Y', 'HC-49S 直插晶振', '8MHz', 2, 4.88, 1.8, 0.8, 11.4, 4.6, { 封装: 'HC-49S', 类型: 'THT' }, ['晶振', '直插']),
  // ---- 按键 / 开关 ----
  smdSwitch('sw-3x4', '轻触开关 3×4 SMD', 3.2, 4.2, 2.1, 1.15),
  smdSwitch('sw-3x6', '轻触开关 3×6 SMD', 3.6, 6.0, 2.5, 1.5),
  comp('sw-12x12', 'switch', 'SW', '轻触开关 12×12', '按键', 'SW-12x12', [circlePad(-5, -3.75, 2.0, 1.1, '1'), circlePad(5, -3.75, 2.0, 1.1, '2'), circlePad(5, 3.75, 2.0, 1.1, '3'), circlePad(-5, 3.75, 2.0, 1.1, '4')], [rectSilk(0, 0, 12.0, 12.0)], { 封装: '12×12mm', 引脚数: '4', 类型: 'THT' }, ['按键', '轻触', '12x12']),
  comp('sw-ss12d00', 'switch', 'SW', '滑动开关 SS-12D00', '1P2T', 'SS-12D00', [rectPad(-2.5, 0, 1.5, 1.4, '1'), rectPad(0, 0, 1.5, 1.4, '2'), rectPad(2.5, 0, 1.5, 1.4, '3')], [rectSilk(0, 0, 9.0, 4.4)], { 封装: 'SS-12D00', 引脚数: '3', 类型: 'SMD' }, ['滑动开关', '拨动开关']),
  dipSwitch('sw-dip4', 4),
  dipSwitch('sw-dip8', 8),
  comp('sw-ec11', 'switch', 'SW', '旋转编码器 EC11', '带按压', 'EC11', [circlePad(-2.5, -3.0, 1.5, 0.8, '1'), circlePad(0, -3.0, 1.5, 0.8, '2'), circlePad(2.5, -3.0, 1.5, 0.8, '3'), circlePad(-4.0, 3.5, 1.5, 0.8, '4'), circlePad(4.0, 3.5, 1.5, 0.8, '5')], [rectSilk(0, 0, 12.0, 12.0)], { 封装: 'EC11', 引脚数: '5', 类型: 'THT' }, ['编码器', '旋钮']),
  // ---- 保险丝 ----
  twoPadChip('f-0603', 'fuse', 'F', '贴片保险丝 0603', '0.5A', 1.6, 0.8, 0.8, 0.8, 0.8, { 封装: '0603', 额定电流: '0.5A' }, ['保险丝', '0603']),
  twoPadChip('f-0805', 'fuse', 'F', '贴片保险丝 0805', '1A', 2.0, 1.25, 1.0, 1.1, 1.0, { 封装: '0805', 额定电流: '1A' }, ['保险丝', '0805']),
  twoPadChip('f-1812', 'fuse', 'F', '贴片保险丝 1812', '2A', 4.5, 3.2, 1.5, 3.2, 2.15, { 封装: '1812', 额定电流: '2A' }, ['保险丝', '1812']),
  twoPadChip('f-2410', 'fuse', 'F', '贴片保险丝 2410', '4A', 6.1, 2.5, 1.6, 2.5, 2.8, { 封装: '2410', 额定电流: '4A' }, ['保险丝', '2410']),
  twoPadChip('f-ptc1206', 'fuse', 'F', '自恢复保险丝 1206', '0.5A', 3.2, 1.6, 1.4, 1.2, 1.5, { 封装: '1206', 保持电流: '0.5A' }, ['自恢复保险丝', 'ptc']),
  twoPadChip('f-ptc1812', 'fuse', 'F', '自恢复保险丝 1812', '1.1A', 4.5, 3.2, 1.6, 3.4, 2.15, { 封装: '1812', 保持电流: '1.1A' }, ['自恢复保险丝', 'ptc']),
  // ---- 其他：安装孔、跳线、蜂鸣器、电池、继电器、显示模块 ----
  comp('ot-mount-m2', 'other', 'MH', '安装孔 M2', '2.2mm', 'MOUNT-M2', [circlePad(0, 0, 3.6, 2.2)], [rectSilk(0, 0, 3.6, 3.6)], { 封装: 'M2 安装孔', 孔径: '2.2mm', 类型: '机械孔' }, ['安装孔', 'm2']),
  comp('ot-mount-m25', 'other', 'MH', '安装孔 M2.5', '2.7mm', 'MOUNT-M2.5', [circlePad(0, 0, 4.2, 2.7)], [rectSilk(0, 0, 4.2, 4.2)], { 封装: 'M2.5 安装孔', 孔径: '2.7mm', 类型: '机械孔' }, ['安装孔', 'm2.5']),
  comp('ot-mount-m3', 'other', 'MH', '安装孔 M3', '3.2mm', 'MOUNT-M3', [circlePad(0, 0, 5.0, 3.2)], [rectSilk(0, 0, 5.0, 5.0)], { 封装: 'M3 安装孔', 孔径: '3.2mm', 类型: '机械孔' }, ['安装孔', 'm3']),
  comp('ot-mount-m4', 'other', 'MH', '安装孔 M4', '4.3mm', 'MOUNT-M4', [circlePad(0, 0, 6.4, 4.3)], [rectSilk(0, 0, 6.4, 6.4)], { 封装: 'M4 安装孔', 孔径: '4.3mm', 类型: '机械孔' }, ['安装孔', 'm4']),
  comp('ot-jumper', 'other', 'JP', '贴片跳线 2P', 'JUMPER', 'SJ-2P', [rectPad(-0.6, 0, 1.0, 1.0, '1'), rectPad(0.6, 0, 1.0, 1.0, '2')], [rectSilk(0, 0, 2.6, 1.8)], { 封装: 'SMD 跳线', 引脚数: '2', 类型: 'SMD' }, ['跳线', '短接']),
  thtLine('ot-buzzer-12', 'other', 'BZ', '蜂鸣器 12×9.5', '5V', 2, 7.5, 2.2, 1.0, 12.0, 12.0, { 封装: '12×9.5mm', 类型: 'THT' }, ['蜂鸣器', '5v']),
  comp('ot-cr2032', 'other', 'BT', '纽扣电池座 CR2032', '3V', 'CR2032-HOLDER', [rectPad(-9.5, 0, 2.4, 2.4, '1'), rectPad(9.5, 0, 2.4, 2.4, '2')], [rectSilk(0, 0, 24.0, 24.0)], { 封装: 'CR2032', 引脚数: '2', 类型: 'SMD' }, ['电池', 'cr2032']),
  comp('ot-relay-srd', 'other', 'K', '继电器 SRD-05VDC', '5V', 'SRD-05VDC', [circlePad(-7.6, -2.5, 2.0, 1.0, '1'), circlePad(-7.6, 2.5, 2.0, 1.0, '2'), circlePad(2.0, -2.5, 2.0, 1.0, '3'), circlePad(4.0, 0, 2.0, 1.0, '4'), circlePad(2.0, 2.5, 2.0, 1.0, '5')], [rectSilk(0, 0, 19.2, 15.5)], { 封装: 'SRD-05VDC', 引脚数: '5', 类型: 'THT' }, ['继电器', '5v']),
  comp('ot-oled096', 'other', 'U', 'OLED 0.96 寸 I2C 模块', 'SSD1306', 'OLED-0.96-4P', [circlePad(-3.81, -13.0, 1.6, 0.9, '1'), circlePad(-1.27, -13.0, 1.6, 0.9, '2'), circlePad(1.27, -13.0, 1.6, 0.9, '3'), circlePad(3.81, -13.0, 1.6, 0.9, '4')], [rectSilk(0, -3.0, 27.5, 27.5), rectSilk(0, -3.0, 23.0, 17.0)], { 封装: '27.5×27.5mm 4P', 引脚数: '4', 类型: 'THT' }, ['oled', 'ssd1306', '显示'])
]

export const LIBRARY: LibraryComponent[] = [...BASE_LIBRARY, ...EXTRA_LIBRARY]

export function findComponent(id: string): LibraryComponent | undefined {
  return LIBRARY.find((c) => c.id === id)
}