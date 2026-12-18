// 用途：Agent 公共类型：IAgentHost、AgentAction、上下文/测试报告/结果、对话消息、AgentConfig、工具事件。
import type { PcbDocument, Point, CopperLayer } from '@/types/pcb'
import type { LibraryComponent } from '@/types/library'

// 内置 agent 的公开接口：agent 通过 IAgentHost 读取/修改当前 PCB，
// 不需要接触编辑器内部实现。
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
}

// 对话消息（OpenAI Chat Completions 兼容，后续接服务器模型直接复用）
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
  baseUrl: string
  apiKey: string
  model: string
}

export interface AgentToolEvent {
  name: string
  args: string
  result: string
  data?: unknown
}

export interface AgentTurnResult {
  text: string
  toolEvents: AgentToolEvent[]
}