// 用途：Agent 公共类型：IAgentHost、AgentAction、上下文/测试报告、对话消息、AgentConfig、流式事件。
import type { PcbDocument, Point, CopperLayer } from '@/types/pcb'
import type { LibraryComponent } from '@/types/library'

// 内置 agent 的公开接口：agent 通过 IAgentHost 读取/修改当前 PCB，不需要接触编辑器内部实现。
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
