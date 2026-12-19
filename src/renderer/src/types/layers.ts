// 用途：多层板层栈工具：层列表/层名/颜色/层数推导；层栈顺序 top → inner1..N → bottom。
export const DEFAULT_LAYERS = ['top', 'bottom']

export function stackOf(count: number): string[] {
  const n = Math.max(2, Math.min(16, Math.round(count)))
  if (n <= 2) return ['top', 'bottom']
  const mid: string[] = []
  for (let i = 1; i <= n - 2; i++) mid.push('inner' + i)
  return ['top', ...mid, 'bottom']
}

export function layersOf(doc: { layers?: unknown } | null | undefined): string[] {
  const l = doc ? doc.layers : undefined
  if (Array.isArray(l) && l.length >= 2 && l[0] === 'top' && l[l.length - 1] === 'bottom' && l.every((x) => typeof x === 'string')) return l as string[]
  return DEFAULT_LAYERS
}

export function layerLabel(id: string): string {
  if (id === 'top') return '顶层'
  if (id === 'bottom') return '底层'
  const m = /^inner(\d+)$/.exec(id)
  return m ? '内层' + m[1] : id
}

export function layerColor(id: string): string {
  if (id === 'top') return '#e07a5f'
  if (id === 'bottom') return '#4ea8a0'
  const m = /^inner(\d+)$/.exec(id)
  const n = m ? parseInt(m[1], 10) : 1
  const cols = ['#c678dd', '#e5c07b', '#61afef', '#98c379', '#d19a66', '#56b6c2']
  return cols[(n - 1 + cols.length) % cols.length]
}
