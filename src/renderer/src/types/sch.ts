// 用途：原理图文档类型：SchPoint/SchKind/SchPin/SchComponent/SchWire/SchLabel/SchDocument。
export interface SchPoint {
  x: number
  y: number
}
export type SchKind = 'resistor' | 'capacitor' | 'inductor' | 'diode' | 'led' | 'gnd' | 'vcc' | 'ic' | 'connector2' | 'connector4' | 'switch' | 'crystal' | 'testpoint'
export interface SchPin {
  id: string
  name: string
  x: number
  y: number
}
export interface SchComponent {
  id: string
  kind: SchKind
  ref: string
  value: string
  x: number
  y: number
  rotation: number
  pins: SchPin[]
}
export interface SchWire {
  id: string
  points: SchPoint[]
}
export interface SchLabel {
  id: string
  text: string
  x: number
  y: number
}
export interface SchDocument {
  format: 'minihub-sch'
  version: number
  name: string
  updatedAt: number
  components: SchComponent[]
  wires: SchWire[]
  labels: SchLabel[]
}