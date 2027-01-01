// 用途：Agent 公共类型：IAgentHost、AgentAction、上下文/测试报告、对话消息、AgentConfig、流式事件。
import type { PcbDocument, Point, CopperLayer } from '@/types/pcb'
import type { SchDocument } from '@/types/sch'
import type { LibraryComponent } from '@/types/library'

// 内置 agent 的公开接口：agent 通过 IAgentHost 读取/修改当前 PCB 与原理图，不需要接触编辑器内部实现。
export type AgentAction =
  | { type: 'place-footprint'; libraryId: string; x: number; y: number; rotation?: number; ref?: string }
  | { type: 'move-footprint'; id: string; x: number; y: number }
  | { type: 'rotate-footprint'; id: string; delta: number }
  | { type: 'add-trace'; net?: string; layer: CopperLayer; width?: number; points: Point[] }
  | { type: 'add-via'; net?: string; x: number; y: number; drill?: number; diameter?: number }
  | { type: 'delete'; ids: string[] }
  | { type: 'set-trace-point'; id: string; index: number; point: Point }
  | { type: 'set-trace-points'; id: string; points: Point[] }
  | { type: 'set-net'; target: 'pad' | 'via' | 'trace' | 'copper'; id: string; net: string }
  | { type: 'set-outline'; polys: Point[][] }
  | { type: 'set-layer-count'; count: number }
  | { type: 'add-copper'; layer: CopperLayer; points: Point[]; net?: string }
  | { type: 'update-footprint'; id: string; patch: { ref?: string; value?: string; desc?: string; side?: 'top' | 'bottom' } }
  | { type: 'update-trace'; id: string; patch: { net?: string; layer?: CopperLayer; width?: number; desc?: string } }
  | { type: 'set-rule'; key: 'defaultTraceWidth' | 'defaultClearance' | 'defaultViaDrill' | 'defaultViaDiameter'; value: number }

// 原理图（SchDocument）修改动作：由编辑器侧的 applySchActions 翻译成 schReducer 的动作。
export type AgentSchAction =
  | { type: 'place-component'; kind: string; x: number; y: number; rotation?: number; ref?: string; value?: string }
  | { type: 'update-component'; id: string; ref?: string; value?: string; x?: number; y?: number; rotation?: number }
  | { type: 'delete'; ids: string[] }
  | { type: 'add-wire'; points: Point[] }
  | { type: 'add-label'; text: string; x: number; y: number }

export interface AgentViewport {
  center: Point
  scale: number
}

export interface AgentUiState {
  activeLayer: string
  grid: number
  mode: 'pcb' | 'sch'
}

export interface AgentContext {
  doc: PcbDocument
  /** 当前项目的原理图文档（与 PCB 同属一个项目） */
  sch: SchDocument
  viewport: AgentViewport
  selection: string[]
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

export interface AgentActionResult {
  applied: string[]
  errors: string[]
  /** 需要回传给工具的附加结果（如新放置对象的 id/位号），与 applied 一一对应时按序排列 */
  results?: Record<string, unknown>[]
}

export interface IAgentHost {
  getContext(): AgentContext
  applyActions(actions: AgentAction[]): AgentActionResult
  runTests(): Promise<AgentTestReport>
  subscribe(listener: (doc: PcbDocument) => void): () => void
  zoomTo(points: Point[]): void
  listLibrary(): LibraryComponent[]
  // 以下为可选能力：编辑器侧提供时，Agent 能做「撤销整轮修改 / 读当前工作层与栅格 / 选中对象 / 切换工作层」
  checkpoint?(): void
  rollback?(): void
  /** 捕获当前板子深拷贝快照（用于按用户消息回撤） */
  captureSnapshot?(): PcbDocument
  /** 恢复到指定板子快照（用于按用户消息回撤） */
  restoreSnapshot?(doc: PcbDocument): void
  getUiState?(): AgentUiState
  selectIds?(ids: string[]): void
  setActiveLayer?(layer: string): void
  // ---- 原理图能力（编辑器提供时，Agent 可以读写原理图、切换视图、同步到 PCB）----
  applySchActions?(actions: AgentSchAction[]): AgentActionResult
  /** 切换编辑器视图：'sch' 原理图 / 'pcb' PCB */
  switchMode?(mode: 'pcb' | 'sch'): void
  /** 把当前原理图（元件 + 网络）同步到 PCB，等价于点右上角「更新到 PCB」 */
  syncSchToPcb?(): AgentActionResult
  captureSchSnapshot?(): SchDocument
  restoreSchSnapshot?(doc: SchDocument): void
}

// 对话消息（OpenAI Chat Completions 兼容）
export interface AgentToolCall {
  id: string
  type: 'function'
  function: { name: string; arguments: string }
}

export interface AgentChatMessage {
  role: 'system' | 'user' | 'assistant' | 'tool'
  content: string | null
  tool_calls?: AgentToolCall[]
  tool_call_id?: string
}

export interface AgentConfig {
  /** 是否启用个人自定义模型；Agent 只直连用户自备的模型服务 */
  enabled: boolean
  baseUrl: string
  apiKey: string
  model: string
  /** 最近一次探测到的可用模型列表（缓存展示用） */
  models?: string[]
}

export interface AgentToolEvent {
  id?: string
  name: string
  args: string
  result: string
  data?: unknown
  ok?: boolean
}

// 流式事件：面板据此实时显示文字与工具卡片状态
export type AgentStreamEvent =
  | { type: 'assistant-start' }
  | { type: 'delta'; text: string }
  | { type: 'tool-start'; id: string; name: string; args: string }
  | { type: 'tool-end'; id: string; name: string; args: string; ok: boolean; result: string; data?: unknown }

export interface AgentTurnResult {
  text: string
  toolEvents: AgentToolEvent[]
}
