// 用途：PCB 文档类型：Point/CopperRegion/Pad/Footprint/Trace/Via/Drill/PcbRules/PcbDocument。
export type CopperLayer = string

export interface Point {
  x: number
  y: number
}

export type RegionShape = 'polygon' | 'trace' | 'circle' | 'rect' | 'oval'

export interface CopperRegion {
  id: string
  layer: CopperLayer
  shape: RegionShape
  points: Point[]
  w?: number
  h?: number
  width?: number
  net?: string
}

export type PadShape = 'rect' | 'circle' | 'oval'

export interface Pad {
  id: string
  shape: PadShape
  x: number
  y: number
  w: number
  h: number
  drill?: number
  net?: string
  pin?: string
}

export interface SilkscreenPoly {
  points: Point[]
}

export interface Footprint {
  id: string
  libraryId?: string
  ref: string
  value: string
  x: number
  y: number
  rotation: number
  /** 贴装面：缺省为顶层（正面）；底层元件在正面视角下水平镜像 */
  side?: 'top' | 'bottom'
  pads: Pad[]
  silkscreen: SilkscreenPoly[]
  /** 元件简介（用户在属性面板填写；悬停画布时显示） */
  desc?: string
}

export interface Trace {
  id: string
  net: string
  layer: CopperLayer
  width: number
  points: Point[]
  /** 导线简介（属性面板可编辑；悬停画布时显示） */
  desc?: string
}

export interface Via {
  id: string
  net: string
  x: number
  y: number
  drill: number
  diameter: number
}

export interface Drill {
  id: string
  x: number
  y: number
  diameter: number
  plated: boolean
}

export interface PcbRules {
  defaultTraceWidth: number
  defaultClearance: number
  defaultViaDrill: number
  defaultViaDiameter: number
}

export interface PcbDocument {
  format: 'minihub-pcb'
  version: number
  name: string
  updatedAt: number
  outline: Point[][]
  copper: Record<string, CopperRegion[]>
  layers?: string[]
  footprints: Footprint[]
  traces: Trace[]
  vias: Via[]
  drills: Drill[]
  rules: PcbRules
}