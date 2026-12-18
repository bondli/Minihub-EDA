// 用途：17 个内置元件（封装/焊盘/丝印/参数/标签）+ findComponent(id)。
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

export const LIBRARY: LibraryComponent[] = [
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

export function findComponent(id: string): LibraryComponent | undefined {
  return LIBRARY.find((c) => c.id === id)
}