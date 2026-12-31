// 用途：元件库类型：LibraryComponent / LibraryPadSpec / footprint / params / tags。
import type { Point } from './pcb'

export type LibraryPadShape = 'rect' | 'circle' | 'oval'

export interface LibraryPadSpec {
  shape: LibraryPadShape
  x: number
  y: number
  w: number
  h: number
  drill?: number
  pin?: string
}

export interface LibraryFootprint {
  name: string
  pads: LibraryPadSpec[]
  silkscreen: Point[][]
}

export interface LibrarySymbol {
  width: number
  height: number
  pins: { name: string; x: number; y: number }[]
}

export interface LibraryComponent {
  id: string
  category: string
  refPrefix: string
  name: string
  value: string
  footprint: LibraryFootprint
  params: Record<string, string>
  tags: string[]
  /** 原理图符号（自定义元件可选）：引脚坐标为相对元件原点、旋转前的原理图单位 */
  symbol?: LibrarySymbol
}

export interface LibraryCategory {
  id: string
  name: string
}