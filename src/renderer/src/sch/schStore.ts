// 用途：原理图 reducer：元件/导线/标签 增删改、导线折线改写、newSchDocument、instantiateSchComp。
import type { SchDocument, SchComponent, SchWire, SchLabel, SchPoint } from '@/types/sch'
import { uid } from '@/lib/geo'

export type SchAction =
  | { type: 'load'; doc: SchDocument }
  | { type: 'add-component'; comp: SchComponent }
  | { type: 'move-component'; id: string; x: number; y: number }
  | { type: 'rotate-component'; id: string; delta: number }
  | { type: 'update-component'; id: string; ref?: string; value?: string }
  | { type: 'add-wire'; wire: SchWire }
  | { type: 'set-wire-point'; id: string; index: number; point: SchPoint }
  | { type: 'reshape-wire-tail'; id: string; keep: number; points: SchPoint[] }
  | { type: 'add-label'; label: SchLabel }
  | { type: 'move-label'; id: string; x: number; y: number }
  | { type: 'delete-ids'; ids: string[] }

const touch = (doc: SchDocument): SchDocument => ({ ...doc, updatedAt: Date.now() })

export function newSchDocument(name: string): SchDocument {
  return { format: 'minihub-sch', version: 1, name, updatedAt: Date.now(), components: [], wires: [], labels: [] }
}

export function schReducer(state: SchDocument, action: SchAction): SchDocument {
  switch (action.type) {
    case 'load':
      return action.doc
    case 'add-component':
      return touch({ ...state, components: [...state.components, action.comp] })
    case 'move-component':
      return touch({ ...state, components: state.components.map((c) => (c.id === action.id ? { ...c, x: action.x, y: action.y } : c)) })
    case 'rotate-component':
      return touch({ ...state, components: state.components.map((c) => (c.id === action.id ? { ...c, rotation: (c.rotation + action.delta + 360) % 360 } : c)) })
    case 'update-component':
      return touch({ ...state, components: state.components.map((c) => (c.id === action.id ? { ...c, ref: action.ref ?? c.ref, value: action.value ?? c.value } : c)) })
    case 'add-wire':
      return touch({ ...state, wires: [...state.wires, action.wire] })
    case 'set-wire-point':
      return touch({
        ...state,
        wires: state.wires.map((w) =>
          w.id === action.id ? { ...w, points: w.points.map((p, i) => (i === action.index ? action.point : p)) } : w
        )
      })
    case 'reshape-wire-tail':
      return touch({
        ...state,
        wires: state.wires.map((w) => (w.id === action.id ? { ...w, points: [...w.points.slice(0, action.keep), ...action.points] } : w))
      })
    case 'add-label':
      return touch({ ...state, labels: [...state.labels, action.label] })
    case 'move-label':
      return touch({ ...state, labels: state.labels.map((l) => (l.id === action.id ? { ...l, x: action.x, y: action.y } : l)) })
    case 'delete-ids': {
      const s = new Set(action.ids)
      return touch({
        ...state,
        components: state.components.filter((c) => !s.has(c.id)),
        wires: state.wires.filter((w) => !s.has(w.id)),
        labels: state.labels.filter((l) => !s.has(l.id))
      })
    }
    default:
      return state
  }
}

export function instantiateSchComp(def: { kind: SchComponent['kind']; refPrefix: string; value: string; pins: { name: string; x: number; y: number }[] }, x: number, y: number, rotation: number, ref: string): SchComponent {
  return {
    id: uid('sc-'),
    kind: def.kind,
    ref,
    value: def.value,
    x,
    y,
    rotation,
    pins: def.pins.map((p, i) => ({ id: uid('pin-'), name: p.name, x: p.x, y: p.y }))
  }
}