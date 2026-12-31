// 用途：13 种内置原理图符号定义（引脚坐标/前缀/默认值）、自定义元件符号推导、符号→PCB 封装 映射表。
import type { SchKind } from '@/types/sch'
import type { LibraryComponent, LibrarySymbol } from '@/types/library'
import { getCustomComponents } from '@/library/custom'

export interface SchSymbolDef {
  kind: SchKind
  name: string
  refPrefix: string
  value: string
  width: number
  height: number
  pins: { name: string; x: number; y: number }[]
}

export const SCH_SYMBOLS: SchSymbolDef[] = [
  { kind: 'resistor', name: '电阻', refPrefix: 'R', value: '10k', width: 8, height: 4, pins: [{ name: '1', x: -6.5, y: 0 }, { name: '2', x: 6.5, y: 0 }] },
  { kind: 'capacitor', name: '电容', refPrefix: 'C', value: '100nF', width: 4, height: 5, pins: [{ name: '1', x: -6.5, y: 0 }, { name: '2', x: 6.5, y: 0 }] },
  { kind: 'inductor', name: '电感', refPrefix: 'L', value: '10uH', width: 8, height: 4, pins: [{ name: '1', x: -6.5, y: 0 }, { name: '2', x: 6.5, y: 0 }] },
  { kind: 'diode', name: '二极管', refPrefix: 'D', value: '1N4148', width: 5, height: 4, pins: [{ name: '1', x: -6.5, y: 0 }, { name: '2', x: 6.5, y: 0 }] },
  { kind: 'led', name: 'LED', refPrefix: 'D', value: 'LED', width: 5, height: 4, pins: [{ name: '1', x: -6.5, y: 0 }, { name: '2', x: 6.5, y: 0 }] },
  { kind: 'gnd', name: '地 GND', refPrefix: 'GND', value: 'GND', width: 6, height: 4, pins: [{ name: '1', x: 0, y: -2.5 }] },
  { kind: 'vcc', name: '电源 VCC', refPrefix: 'VCC', value: 'VCC', width: 4, height: 4, pins: [{ name: '1', x: 0, y: 2.5 }] },
  { kind: 'ic', name: '芯片 IC 8脚', refPrefix: 'U', value: 'IC', width: 14, height: 26, pins: [{ name: '1', x: -10, y: -9 }, { name: '2', x: -10, y: -3 }, { name: '3', x: -10, y: 3 }, { name: '4', x: -10, y: 9 }, { name: '5', x: 10, y: 9 }, { name: '6', x: 10, y: 3 }, { name: '7', x: 10, y: -3 }, { name: '8', x: 10, y: -9 }] },
  { kind: 'connector2', name: '排针 2P', refPrefix: 'J', value: '2P', width: 6, height: 10, pins: [{ name: '1', x: -6.5, y: -3 }, { name: '2', x: -6.5, y: 3 }] },
  { kind: 'connector4', name: '排针 4P', refPrefix: 'J', value: '4P', width: 6, height: 16, pins: [{ name: '1', x: -6.5, y: -6 }, { name: '2', x: -6.5, y: -2 }, { name: '3', x: -6.5, y: 2 }, { name: '4', x: -6.5, y: 6 }] },
  { kind: 'switch', name: '按键开关', refPrefix: 'SW', value: 'SW', width: 8, height: 4, pins: [{ name: '1', x: -6.5, y: 0 }, { name: '2', x: 6.5, y: 0 }] },
  { kind: 'crystal', name: '晶振', refPrefix: 'Y', value: '8MHz', width: 4, height: 6, pins: [{ name: '1', x: -6.5, y: 0 }, { name: '2', x: 6.5, y: 0 }] },
  { kind: 'testpoint', name: '测试点', refPrefix: 'TP', value: 'TP', width: 4, height: 4, pins: [{ name: '1', x: -6.5, y: 0 }] }
]

/** 自定义元件没有 symbol 时，按引脚数生成一个通用矩形符号（1~2 脚横向，3 脚以上左右两列 IC 形）。 */
export function symbolLayout(pinNames: string[]): LibrarySymbol {
  const n = Math.max(1, pinNames.length)
  if (n <= 2) {
    const pins = pinNames.map((name, i) => ({ name, x: n === 1 ? 0 : i === 0 ? -6.5 : 6.5, y: 0 }))
    return { width: n === 1 ? 6 : 8, height: 5, pins }
  }
  const rows = Math.ceil(n / 2)
  const left = Math.ceil(n / 2)
  const height = Math.max(8, rows * 3 + 4)
  const yOf = (row: number): number => (row - (rows - 1) / 2) * 3
  const pins: LibrarySymbol['pins'] = []
  for (let i = 0; i < n; i++) {
    if (i < left) pins.push({ name: pinNames[i], x: -10, y: yOf(i) })
    else pins.push({ name: pinNames[i], x: 10, y: yOf(left - 1 - (i - left)) })
  }
  return { width: 14, height, pins }
}

/** 从自定义库元件得到原理图符号定义（优先用保存的 symbol，否则按封装焊盘/默认引脚生成）。 */
export function customSymbolDef(lib: LibraryComponent): SchSymbolDef {
  let sym = lib.symbol
  if (!sym || !Array.isArray(sym.pins) || sym.pins.length === 0) {
    const names = lib.footprint?.pads?.length ? lib.footprint.pads.map((p, i) => p.pin ?? String(i + 1)) : ['1', '2']
    sym = symbolLayout(names)
  }
  return {
    kind: lib.id,
    name: lib.name,
    refPrefix: lib.refPrefix || 'U',
    value: lib.value || '',
    width: sym.width,
    height: sym.height,
    pins: sym.pins.map((p) => ({ name: p.name, x: p.x, y: p.y }))
  }
}

/** 内置 + 自定义（带 symbol 或作为封装元件）统一查找原理图符号。 */
export function findSymbol(kind: SchKind): SchSymbolDef | undefined {
  const builtin = SCH_SYMBOLS.find((s) => s.kind === kind)
  if (builtin) return builtin
  const lib = getCustomComponents().find((c) => c.id === kind)
  return lib ? customSymbolDef(lib) : undefined
}

/** 自定义元件里可作为原理图符号放置的条目。 */
export function customSymbolDefs(): SchSymbolDef[] {
  return getCustomComponents()
    .filter((c) => c.symbol || (c.footprint?.pads?.length ?? 0) > 0)
    .map(customSymbolDef)
}

const KIND_TO_PCB: Record<string, string | null> = {
  resistor: 'r-0603',
  capacitor: 'c-0603',
  inductor: 'l-0805',
  diode: 'di-sod123',
  led: 'di-led0603',
  ic: 'ic-soic8',
  connector2: 'cn-2p',
  connector4: 'cn-4p',
  switch: 'sw-6x6',
  crystal: 'xt-3225',
  testpoint: 'ot-testpoint',
  gnd: null,
  vcc: null
}

export function schKindToPcbLibId(kind: SchKind): string | null {
  if (kind in KIND_TO_PCB) return KIND_TO_PCB[kind]
  // 自定义符号：kind 就是自定义库元件 id
  return getCustomComponents().some((c) => c.id === kind) ? kind : null
}