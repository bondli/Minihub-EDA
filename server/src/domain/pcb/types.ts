// 用途：服务端 PCB 文档类型（与前端 src/renderer/src/types/pcb.ts 同构）。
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
  x?: number
  y?: number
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
  pads: Pad[]
  silkscreen: SilkscreenPoly[]
}

export interface Trace {
  id: string
  net: string
  layer: CopperLayer
  width: number
  points: Point[]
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

export interface LibraryPadSpec {
  shape: PadShape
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

export interface LibraryComponent {
  id: string
  category: string
  refPrefix: string
  name: string
  value: string
  footprint: LibraryFootprint
  params: Record<string, string>
  tags: string[]
}

export interface AgentUiState {
  activeLayer: string
  grid: number
  mode?: string
  selection?: string[]
}

export interface AgentTestFinding {
  severity: 'info' | 'warn' | 'error'
  message: string
  ids: string[]
}

export interface AgentTestReport {
  ok: boolean
  findings: AgentTestFinding[]
  checkedAt: number
}

export interface AgentAction {
  type: string
  [key: string]: unknown
}

export interface BoardSummary {
  name: string
  layers: string[]
  activeLayer: string
  grid: number
  counts: Record<string, number>
  board: { width: number; height: number; x: number; y: number } | null
  nets: string[]
  rules: PcbRules
  selection: string[]
}
