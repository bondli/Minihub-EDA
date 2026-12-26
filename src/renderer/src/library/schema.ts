// 用途：元件分类 schema 与 categoryName()。
import type { LibraryCategory } from '@/types/library'

export const CATEGORIES: LibraryCategory[] = [
  { id: 'resistor', name: '电阻' },
  { id: 'capacitor', name: '电容' },
  { id: 'inductor', name: '电感' },
  { id: 'diode', name: '二极管' },
  { id: 'transistor', name: '三极管 / MOSFET' },
  { id: 'ic', name: '集成电路' },
  { id: 'connector', name: '连接器' },
  { id: 'power', name: '电源器件' },
  { id: 'crystal', name: '晶振' },
  { id: 'switch', name: '按键 / 开关' },
  { id: 'fuse', name: '保险丝' },
  { id: 'other', name: '其他' }
]

export function categoryName(id: string): string {
  if (id === 'custom') return '自定义'
  return CATEGORIES.find((c) => c.id === id)?.name ?? id
}