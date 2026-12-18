// 用途：13 种原理图符号定义（引脚坐标/前缀/默认值）与 符号→PCB 封装 映射表。
import type { SchKind } from '@/types/sch'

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

export function findSymbol(kind: SchKind): SchSymbolDef | undefined {
  return SCH_SYMBOLS.find((s) => s.kind === kind)
}

const KIND_TO_PCB: Record<SchKind, string | null> = {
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
  return KIND_TO_PCB[kind] ?? null
}