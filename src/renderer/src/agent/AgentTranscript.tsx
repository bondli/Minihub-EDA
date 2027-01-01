// 用途：Agent 对话消息展示（对齐 nexa-work）：按轮分组、过程折叠、工具调用行、Markdown 回复、复制与回到底部。
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  AlertCircle,
  AlertTriangle,
  ArrowDown,
  Bot,
  Check,
  CheckCircle2,
  ChevronRight,
  Copy,
  Loader2,
  Pause,
  RotateCcw,
  Trash2,
  Wrench,
  XCircle
} from 'lucide-react'
import { Alert } from '@/components/ui/alert'
import { cn } from '@/lib/utils'
import logo from '@/assets/logo.png'
import type { PcbDocument } from '@/types/pcb'
import type { SchDocument } from '@/types/sch'
import type { AgentTestReport } from './types'

export interface UiMsg {
  id: string
  role: 'user' | 'assistant' | 'tool' | 'report'
  text?: string
  streaming?: boolean
  toolName?: string
  toolArgs?: string
  toolResult?: string
  toolStatus?: 'running' | 'done' | 'error'
  callId?: string
  report?: AgentTestReport
  createdAt?: number
  toolDurationMs?: number
  model?: string
  error?: boolean
  paused?: boolean
  /** 发送该条用户消息前的板子快照（用于回撤会话与操作） */
  boardSnapshot?: PcbDocument
  /** 发送该条用户消息前的原理图快照（用于回撤时一并还原原理图） */
  schSnapshot?: SchDocument
}

export const uid = (): string => 'm-' + Date.now().toString(36) + '-' + Math.floor(Math.random() * 1e6).toString(36)

// ---- 折叠状态记忆（会话内，用户手动切换优先于默认） ----
const disclosureChoices = new Map<string, boolean>()

function useAutoDisclosure(key: string, initiallyOpen: boolean): { open: boolean; toggle: () => void } {
  const [userOpen, setUserOpen] = useState<boolean | null>(() =>
    disclosureChoices.has(key) ? (disclosureChoices.get(key) as boolean) : null
  )
  const open = userOpen ?? initiallyOpen
  const toggle = (): void => {
    const next = !open
    disclosureChoices.set(key, next)
    setUserOpen(next)
  }
  return { open, toggle }
}

// ---- 展示格式化 ----
function formatRunDuration(ms: number | null | undefined): string {
  if (ms == null || !Number.isFinite(ms) || ms < 0) return '0s'
  const totalSec = Math.round(ms / 1000)
  const h = Math.floor(totalSec / 3600)
  const m = Math.floor((totalSec % 3600) / 60)
  const s = totalSec % 60
  if (h > 0) return h + 'h' + String(m).padStart(2, '0') + 'm'
  if (m > 0) return m + 'm' + String(s).padStart(2, '0') + 's'
  return s + 's'
}

function formatToolDuration(ms: number | null | undefined): string {
  if (ms == null || !Number.isFinite(ms) || ms < 0) return ''
  const s = ms / 1000
  return (s < 1 ? Math.max(s, 0.1) : s).toFixed(1) + 's'
}

function formatTime(ts?: number): string {
  if (!ts) return ''
  try {
    return new Date(ts).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false })
  } catch {
    return ''
  }
}

function pretty(value: unknown): string {
  if (value == null) return ''
  if (typeof value === 'string') {
    const t = value.trim()
    if (!t) return ''
    try {
      return JSON.stringify(JSON.parse(t), null, 2)
    } catch {
      return value
    }
  }
  try {
    return JSON.stringify(value, null, 2)
  } catch {
    return String(value)
  }
}

// ---- 轻量 Markdown 渲染（标题 / 列表 / 代码 / 表格 / 引用 / 行内样式） ----
function renderInline(text: string): ReactNode[] {
  const nodes: ReactNode[] = []
  let last = 0
  let key = 0
  // 每次调用使用独立的 regex 实例：递归解析加粗/斜体时不会互相覆盖 lastIndex
  const re = /(`[^`\n]+`|\*\*[^*\n]+\*\*|__[^_\n]+__|~~[^~\n]+~~|\[[^\]]+\]\([^)\s]+\)|\*[^*\n]+\*|_[^_\n]+_)/g
  let m: RegExpExecArray | null
  while ((m = re.exec(text))) {
    if (m.index > last) nodes.push(text.slice(last, m.index))
    const tok = m[0]
    if (tok.startsWith('`')) {
      nodes.push(
        <code
          key={key++}
          className='rounded-[4px] bg-[color:var(--chip-bg)] px-1 py-0.5 font-mono text-xs'
        >
          {tok.slice(1, -1)}
        </code>
      )
    } else if (tok.startsWith('**') || tok.startsWith('__')) {
      nodes.push(<strong key={key++}>{renderInline(tok.slice(2, -2))}</strong>)
    } else if (tok.startsWith('~~')) {
      nodes.push(<del key={key++}>{renderInline(tok.slice(2, -2))}</del>)
    } else if (tok.startsWith('[')) {
      const mm = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(tok)
      const label = mm?.[1] ?? tok
      const href = mm?.[2] ?? ''
      if (/^(https?:|mailto:)/i.test(href)) {
        nodes.push(
          <a
            key={key++}
            href={href}
            target='_blank'
            rel='noreferrer'
            className='text-primary underline underline-offset-2 hover:opacity-80'
          >
            {label}
          </a>
        )
      } else {
        nodes.push(<span key={key++}>{label}</span>)
      }
    } else {
      nodes.push(<em key={key++}>{renderInline(tok.slice(1, -1))}</em>)
    }
    last = m.index + tok.length
  }
  if (last < text.length) nodes.push(text.slice(last))
  return nodes
}

function MarkdownBlocks({ content }: { content: string }): JSX.Element {
  const lines = content.replace(/\r\n/g, '\n').split('\n')
  const blocks: ReactNode[] = []
  let i = 0
  let key = 0

  while (i < lines.length) {
    const line = lines[i]
    if (!line.trim()) {
      i++
      continue
    }

    const fence = /^\s*```(\w+)?\s*$/.exec(line)
    if (fence) {
      i++
      const codeLines: string[] = []
      while (i < lines.length && !/^\s*```\s*$/.test(lines[i])) {
        codeLines.push(lines[i])
        i++
      }
      if (i < lines.length) i++
      blocks.push(
        <pre
          key={key++}
          className='my-2 overflow-x-auto rounded-md border border-border bg-[color:var(--bg)] p-2.5'
        >
          <code className='font-mono text-xs leading-relaxed'>{codeLines.join('\n')}</code>
        </pre>
      )
      continue
    }

    const heading = /^(#{1,6})\s+(.*)$/.exec(line)
    if (heading) {
      const level = heading[1].length
      blocks.push(
        <div
          key={key++}
          className={cn(
            'font-semibold',
            level <= 2 ? 'mb-1.5 mt-3 text-sm first:mt-0' : 'mb-1 mt-2 text-xs first:mt-0'
          )}
        >
          {renderInline(heading[2])}
        </div>
      )
      i++
      continue
    }

    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) {
      blocks.push(<hr key={key++} className='my-3 border-border' />)
      i++
      continue
    }

    if (
      line.includes('|') &&
      i + 1 < lines.length &&
      /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)+\|?\s*$/.test(lines[i + 1])
    ) {
      const parseRow = (row: string): string[] =>
        row.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim())
      const headers = parseRow(line)
      i += 2
      const rows: string[][] = []
      while (i < lines.length && lines[i].trim() && lines[i].includes('|')) {
        rows.push(parseRow(lines[i]))
        i++
      }
      blocks.push(
        <div key={key++} className='my-2 overflow-x-auto'>
          <table className='w-full border-collapse text-xs'>
            <thead>
              <tr>
                {headers.map((c, ci) => (
                  <th
                    key={ci}
                    className='border border-border bg-[color:var(--chip-bg)] px-2 py-1 text-left font-medium'
                  >
                    {renderInline(c)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r, ri) => (
                <tr key={ri}>
                  {headers.map((_, ci) => (
                    <td key={ci} className='border border-border px-2 py-1 align-top'>
                      {renderInline(r[ci] ?? '')}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )
      continue
    }

    if (/^\s*>\s?/.test(line)) {
      const quoted: string[] = []
      while (i < lines.length && /^\s*>\s?/.test(lines[i])) {
        quoted.push(lines[i].replace(/^\s*>\s?/, ''))
        i++
      }
      blocks.push(
        <blockquote
          key={key++}
          className='my-2 whitespace-pre-wrap border-l-2 border-border pl-3 text-muted-foreground'
        >
          {renderInline(quoted.join('\n'))}
        </blockquote>
      )
      continue
    }

    const ulRe = /^(\s*)([-*+])\s+(.*)$/
    const olRe = /^(\s*)(\d+)\.\s+(.*)$/
    if (ulRe.test(line) || olRe.test(line)) {
      const ordered = olRe.test(line)
      const re = ordered ? olRe : ulRe
      const items: { text: string; checked?: boolean }[] = []
      while (i < lines.length) {
        const m = re.exec(lines[i])
        if (!m) break
        let text = m[3]
        const task = /^\[([ xX])\]\s*(.*)$/.exec(text)
        if (task) {
          items.push({ text: task[2], checked: task[1].toLowerCase() === 'x' })
        } else {
          items.push({ text })
        }
        i++
      }
      const listCls = 'mb-2 space-y-0.5 pl-4'
      blocks.push(
        ordered ? (
          <ol key={key++} className={cn('list-decimal', listCls)}>
            {items.map((it, idx) => (
              <li key={idx}>{renderInline(it.text)}</li>
            ))}
          </ol>
        ) : (
          <ul key={key++} className={cn('list-disc', listCls)}>
            {items.map((it, idx) => (
              <li key={idx}>
                {it.checked !== undefined && (
                  <input
                    type='checkbox'
                    checked={it.checked}
                    readOnly
                    className='mr-1 h-3 w-3 align-middle'
                  />
                )}
                {renderInline(it.text)}
              </li>
            ))}
          </ul>
        )
      )
      continue
    }

    const para = [line]
    i++
    while (
      i < lines.length &&
      lines[i].trim() &&
      !/^\s*(```|#{1,6}\s|>|([-*+])\s+|\d+\.\s+)/.test(lines[i]) &&
      !(
        lines[i].includes('|') &&
        i + 1 < lines.length &&
        /^\s*\|?\s*:?-{2,}:?/.test(lines[i + 1])
      )
    ) {
      para.push(lines[i])
      i++
    }
    blocks.push(
      <p key={key++} className='mb-2 whitespace-pre-wrap break-words last:mb-0'>
        {renderInline(para.join('\n'))}
      </p>
    )
  }

  return <div className='text-xs leading-relaxed text-foreground'>{blocks}</div>
}

export function TranscriptProse({ content, streaming }: { content: string; streaming?: boolean }): JSX.Element | null {
  if (!content) return null
  if (streaming) {
    return (
      <div className='whitespace-pre-wrap break-words text-xs leading-relaxed text-foreground'>
        {content}
        <span className='ml-0.5 inline-block h-3.5 w-[3px] translate-y-0.5 animate-pulse bg-muted-foreground align-middle' />
      </div>
    )
  }
  return (
    <div className='agent-fade-in'>
      <MarkdownBlocks content={content} />
    </div>
  )
}

function CopyButton({ text }: { text: string }): JSX.Element {
  const [copied, setCopied] = useState(false)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(
    () => () => {
      if (timerRef.current) clearTimeout(timerRef.current)
    },
    []
  )
  const handleCopy = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
      if (timerRef.current) clearTimeout(timerRef.current)
      timerRef.current = setTimeout(() => setCopied(false), 1500)
    } catch {
      /* 剪贴板不可用时静默失败 */
    }
  }
  return (
    <button
      type='button'
      onClick={() => void handleCopy()}
      className='inline-flex h-4 w-4 shrink-0 -translate-y-[1px] cursor-pointer items-center justify-center rounded border-0 bg-transparent p-0 text-muted-foreground transition hover:bg-[color:var(--chip-bg)] hover:text-foreground'
      title={copied ? '已复制' : '复制'}
      aria-label={copied ? '已复制' : '复制'}
    >
      {copied ? <Check className='block h-3 w-3 text-emerald-500' /> : <Copy className='block h-3 w-3' />}
    </button>
  )
}

function MessageMeta({ model, createdAt }: { model?: string; createdAt?: number }): JSX.Element | null {
  if (!model && !createdAt) return null
  return (
    <div className='flex h-4 items-center gap-1.5 text-xs leading-4 text-[color:var(--text-faint)]'>
      {model && <span className='leading-4'>{model}</span>}
      {model && createdAt && <span className='leading-4'>·</span>}
      {createdAt && <span className='leading-4 tabular-nums'>{formatTime(createdAt)}</span>}
    </div>
  )
}

// ---- 消息块 ----
function UserBubble({
  message,
  busy,
  onDelete,
  onRevert
}: {
  message: UiMsg
  busy: boolean
  onDelete?: (id: string) => void
  onRevert?: (id: string) => void
}): JSX.Element {
  const canRevert = !!message.boardSnapshot && !busy
  return (
    <div className='flex justify-end'>
      <div className='group relative w-fit max-w-[80%] pb-[18px]'>
        {message.text && (
          <div className='whitespace-pre-wrap break-words rounded-2xl rounded-br-sm bg-primary px-3.5 py-2 text-xs leading-relaxed text-[color:var(--bg-elev)]'>
            {message.text}
          </div>
        )}
        <div className='pointer-events-none absolute bottom-0 right-0 flex items-center justify-end gap-2 whitespace-nowrap opacity-0 transition group-hover:pointer-events-auto group-hover:opacity-100'>
          {message.createdAt && (
            <span className='text-xs text-[color:var(--text-faint)]'>{formatTime(message.createdAt)}</span>
          )}
          <CopyButton text={message.text ?? ''} />
          {onRevert && (
            <button
              type='button'
              disabled={!canRevert}
              onClick={() => onRevert(message.id)}
              className='inline-flex h-4 w-4 cursor-pointer items-center justify-center rounded border-0 bg-transparent p-0 text-muted-foreground transition hover:bg-[color:var(--chip-bg)] hover:text-primary disabled:cursor-not-allowed disabled:opacity-35'
              title={message.boardSnapshot ? '回撤到这条消息之前并回填输入框' : '该历史消息缺少板子快照，无法回撤操作'}
              aria-label='回撤消息'
            >
              <RotateCcw className='h-3 w-3' />
            </button>
          )}
          {onDelete && (
            <button
              type='button'
              disabled={busy}
              onClick={() => onDelete(message.id)}
              className='inline-flex h-4 w-4 cursor-pointer items-center justify-center rounded border-0 bg-transparent p-0 text-muted-foreground transition hover:bg-[rgba(229,96,107,0.10)] hover:text-destructive disabled:cursor-not-allowed disabled:opacity-35'
              title='删除这条消息及对应回复'
              aria-label='删除消息'
            >
              <Trash2 className='h-3 w-3' />
            </button>
          )}
        </div>
      </div>
    </div>
  )
}

function ToolCallRow({ message }: { message: UiMsg }): JSX.Element {
  const pending = message.toolStatus === 'running'
  const failed = message.toolStatus === 'error'
  const disclosure = useAutoDisclosure('tool:' + message.id, false)
  const argsText = pretty(message.toolArgs)
  const resultText = pretty(message.toolResult)
  const duration = formatToolDuration(message.toolDurationMs)

  return (
    <div>
      <button
        type='button'
        onClick={disclosure.toggle}
        className='flex w-full cursor-pointer items-center gap-1.5 rounded-md border-0 bg-transparent px-2 py-1.5 text-left text-xs text-muted-foreground transition hover:bg-[color:var(--accent-soft)] hover:text-foreground'
      >
        <ChevronRight
          className={cn('h-3.5 w-3.5 shrink-0 transition-transform', disclosure.open && 'rotate-90')}
        />
        <Wrench className='h-3.5 w-3.5 shrink-0' />
        <span className='truncate font-mono text-foreground'>{message.toolName}</span>
        <span className='ml-auto flex shrink-0 items-center gap-2 text-xs text-[color:var(--text-faint)]'>
          {duration ? <span>{duration}</span> : null}
          {pending ? (
            <Loader2 className='h-3 w-3 animate-spin text-primary' />
          ) : failed ? (
            <XCircle className='h-3 w-3 text-destructive' />
          ) : (
            <Check className='h-3 w-3 text-emerald-500' />
          )}
        </span>
      </button>
      {disclosure.open && (
        <div className='space-y-2 px-2 py-1.5'>
          {argsText && (
            <div>
              <div className='mb-1 text-xs uppercase tracking-wide text-[color:var(--text-faint)]'>入参</div>
              <pre className='max-h-48 overflow-auto whitespace-pre-wrap break-all rounded border border-border bg-[color:var(--bg)] p-2 font-mono text-xs leading-relaxed'>
                {argsText}
              </pre>
            </div>
          )}
          {resultText && (
            <div>
              <div className='mb-1 text-xs uppercase tracking-wide text-[color:var(--text-faint)]'>结果</div>
              <pre
                className={cn(
                  'max-h-60 overflow-auto whitespace-pre-wrap break-all rounded border border-border bg-[color:var(--bg)] p-2 font-mono text-xs leading-relaxed',
                  failed && 'text-destructive'
                )}
              >
                {resultText}
              </pre>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

function ErrorBubble({ content }: { content: string }): JSX.Element {
  return (
    <div className='flex items-start gap-2 rounded-lg border border-[color:var(--danger)] bg-[rgba(229,96,107,0.10)] px-3 py-2 text-xs text-[color:var(--danger)]'>
      <AlertTriangle className='mt-0.5 h-3.5 w-3.5 shrink-0' />
      <span className='whitespace-pre-wrap break-words'>{content || '执行出错'}</span>
    </div>
  )
}

function ReportView({ report }: { report: AgentTestReport }): JSX.Element {
  return (
    <div className='space-y-1.5 px-2 py-1'>
      <div
        className={cn(
          'flex items-center gap-1.5 text-xs font-semibold',
          report.ok ? 'text-[color:var(--ok)]' : 'text-destructive'
        )}
      >
        {report.ok ? <CheckCircle2 className='h-3.5 w-3.5' /> : <XCircle className='h-3.5 w-3.5' />}
        {report.ok ? '设计检查：没有阻断错误' : '设计检查：存在错误'} · {report.findings.length} 条结果
      </div>
      {report.findings.length === 0 && <div className='text-xs text-muted-foreground'>没有发现问题。</div>}
      {report.findings.map((f, i) => (
        <Alert
          key={i}
          variant={f.severity === 'error' ? 'destructive' : f.severity === 'warn' ? 'warning' : 'default'}
          className='py-1.5 text-xs'
        >
          {f.severity === 'error' ? '错误' : f.severity === 'warn' ? '警告' : '提示'} · {f.message}
        </Alert>
      ))}
    </div>
  )
}

// ---- turn 投影 ----
type Part =
  | { kind: 'text'; msg: UiMsg }
  | { kind: 'tool'; msg: UiMsg }
  | { kind: 'report'; msg: UiMsg }
  | { kind: 'error'; msg: UiMsg }

interface Turn {
  id: string
  user: UiMsg | null
  parts: Part[]
  answer: UiMsg | null
  running: boolean
  status: 'running' | 'completed' | 'failed' | 'paused'
  startedAt: number | null
  endedAt: number | null
  toolCount: number
}

function buildTurns(msgs: UiMsg[], busy: boolean): Turn[] {
  const groups: { user: UiMsg | null; items: UiMsg[] }[] = []
  for (const m of msgs) {
    if (m.role === 'user') {
      groups.push({ user: m, items: [] })
    } else {
      if (groups.length === 0) groups.push({ user: null, items: [] })
      groups[groups.length - 1].items.push(m)
    }
  }

  return groups.map((g, idx) => {
    const isLast = idx === groups.length - 1
    const running = busy && isLast
    const streamingAnswer = [...g.items]
      .reverse()
      .find((m) => m.role === 'assistant' && m.streaming && (m.text ?? '').trim())
    const lastNormal = [...g.items]
      .reverse()
      .find((m) => m.role === 'assistant' && !m.error && !m.paused && (m.text ?? '').trim())
    const lastPaused = [...g.items]
      .reverse()
      .find((m) => m.role === 'assistant' && m.paused && (m.text ?? '').trim())
    const answer = streamingAnswer ?? lastNormal ?? lastPaused ?? null

    const parts: Part[] = []
    for (const m of g.items) {
      if (m === answer) continue
      if (m.role === 'tool') parts.push({ kind: 'tool', msg: m })
      else if (m.role === 'report' && m.report) parts.push({ kind: 'report', msg: m })
      else if (m.role === 'assistant' && m.error) parts.push({ kind: 'error', msg: m })
      else if (m.role === 'assistant' && (m.text ?? '').trim()) parts.push({ kind: 'text', msg: m })
    }

    const hasError = parts.some((p) => p.kind === 'error') || !!answer?.error
    const paused = !running && !!lastPaused
    const status: Turn['status'] = running ? 'running' : paused ? 'paused' : hasError ? 'failed' : 'completed'
    const times = [g.user?.createdAt, ...g.items.map((m) => m.createdAt)].filter(
      (x): x is number => typeof x === 'number'
    )
    const startedAt = g.user?.createdAt ?? (times.length ? Math.min(...times) : null)
    const endedAt = times.length ? Math.max(...times) : null

    return {
      id: g.user?.id ?? 'turn-' + idx,
      user: g.user,
      parts,
      answer,
      running,
      status,
      startedAt,
      endedAt,
      toolCount: parts.filter((p) => p.kind === 'tool').length
    }
  })
}

function PhaseIcon({ phase }: { phase: Turn['status'] | 'working' | 'thinking' | 'generating' }): JSX.Element {
  switch (phase) {
    case 'completed':
      return <Check className='h-3.5 w-3.5 shrink-0 text-emerald-500' />
    case 'failed':
      return <AlertCircle className='h-3.5 w-3.5 shrink-0 text-destructive' />
    case 'paused':
      return <Pause className='h-3.5 w-3.5 shrink-0 text-muted-foreground' />
    default:
      return <Loader2 className='h-3.5 w-3.5 shrink-0 animate-spin text-primary' />
  }
}

function TurnProcess({ turn }: { turn: Turn }): JSX.Element | null {
  const hasError = turn.parts.some((p) => p.kind === 'error')
  const disclosure = useAutoDisclosure('turn:' + turn.id, hasError)

  const [, force] = useState(0)
  useEffect(() => {
    if (!turn.running) return
    const t = window.setInterval(() => force((n) => n + 1), 1000)
    return () => window.clearInterval(t)
  }, [turn.running])

  const hasProcess = turn.parts.length > 0 || turn.running
  if (!hasProcess) return null

  const pendingTool = turn.parts.some((p) => p.kind === 'tool' && p.msg.toolStatus === 'running')
  const streamingAnswer = !!turn.answer?.streaming
  const label = turn.running
    ? pendingTool
      ? '执行中'
      : streamingAnswer
        ? '生成中'
        : '思考中'
    : turn.status === 'paused'
      ? '已暂停'
      : turn.status === 'failed'
        ? '失败'
        : '已完成'
  const phase = turn.running
    ? pendingTool
      ? 'working'
      : streamingAnswer
        ? 'generating'
        : 'thinking'
    : turn.status
  const elapsed = turn.running
    ? turn.startedAt
      ? Date.now() - turn.startedAt
      : 0
    : turn.startedAt && turn.endedAt
      ? Math.max(0, turn.endedAt - turn.startedAt)
      : null

  return (
    <div>
      <button
        type='button'
        onClick={disclosure.toggle}
        className='flex w-full cursor-pointer items-center gap-2 border-0 border-b border-border bg-transparent px-0 py-1 pb-2 text-left text-muted-foreground transition-colors hover:text-foreground'
      >
        <PhaseIcon phase={phase} />
        <span className={cn('text-xs font-medium', turn.running && 'agent-shimmer')}>{label}</span>
        {elapsed !== null && <span className='text-xs'>{formatRunDuration(elapsed)}</span>}
        {turn.toolCount > 0 && <span className='text-xs'>· {turn.toolCount} 次工具调用</span>}
        <ChevronRight
          className={cn(
            'ml-auto h-3.5 w-3.5 shrink-0 opacity-80 transition-transform',
            disclosure.open && 'rotate-90'
          )}
        />
      </button>
      {disclosure.open && (
        <div className='mt-1 flex flex-col gap-1 pb-0.5 pl-0.5'>
          {turn.parts.map((part, i) => {
            if (part.kind === 'tool') return <ToolCallRow key={part.msg.id} message={part.msg} />
            if (part.kind === 'error') {
              return <ErrorBubble key={part.msg.id} content={part.msg.text ?? ''} />
            }
            if (part.kind === 'report' && part.msg.report) {
              return <ReportView key={part.msg.id} report={part.msg.report} />
            }
            if (part.kind === 'text') {
              return (
                <div key={part.msg.id + '-' + i} className='px-2 py-0.5 text-xs'>
                  <TranscriptProse content={part.msg.text ?? ''} streaming={part.msg.streaming} />
                </div>
              )
            }
            return null
          })}
        </div>
      )}
    </div>
  )
}

function AssistantTurn({
  turn,
  busy,
  onDeleteUser,
  onRevertUser
}: {
  turn: Turn
  busy: boolean
  onDeleteUser?: (id: string) => void
  onRevertUser?: (id: string) => void
}): JSX.Element {
  return (
    <div className='flex flex-col gap-2.5'>
      {turn.user && <UserBubble message={turn.user} busy={busy} onDelete={onDeleteUser} onRevert={onRevertUser} />}
      <div className='flex flex-col gap-2'>
        <div className='flex items-center gap-2'>
          <div className='flex h-6 w-6 shrink-0 items-center justify-center overflow-hidden rounded-full bg-[color:var(--chip-bg)]'>
            <img src={logo} alt='' className='h-4 w-4 object-contain' />
          </div>
          <span className='text-xs font-medium text-foreground'>Minihub Agent</span>
        </div>
        <div className='min-w-0'>
          <TurnProcess turn={turn} />
          {turn.answer && (turn.answer.text ?? '').trim() && (
            <div className={cn(turn.parts.length > 0 || turn.running ? 'mt-2' : '')}>
              <TranscriptProse content={turn.answer.text ?? ''} streaming={turn.answer.streaming} />
              {!turn.answer.streaming && (
                <div className='mt-1.5 flex h-4 items-center gap-2.5'>
                  <CopyButton text={turn.answer.text ?? ''} />
                  <MessageMeta model={turn.answer.model} createdAt={turn.answer.createdAt} />
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

export default function AgentTranscript({
  msgs,
  busy,
  onDeleteUser,
  onRevertUser,
  emptyTitle = '发送消息开始对话',
  emptyHint = '可以让我检查当前 PCB、放置元件、调整布线或运行设计规则检查。'
}: {
  msgs: UiMsg[]
  busy: boolean
  onDeleteUser?: (id: string) => void
  onRevertUser?: (id: string) => void
  /** 空状态文案（插件开发等场景可自定义） */
  emptyTitle?: string
  emptyHint?: string
}): JSX.Element {
  const scrollRef = useRef<HTMLDivElement>(null)
  const stickRef = useRef(true)
  const [showJump, setShowJump] = useState(false)
  const turns = useMemo(() => buildTurns(msgs, busy), [msgs, busy])

  useEffect(() => {
    const last = msgs[msgs.length - 1]
    if (last?.role === 'user') {
      stickRef.current = true
      setShowJump(false)
    }
    if (!stickRef.current) return
    const el = scrollRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [msgs, busy])

  const onScroll = (): void => {
    const el = scrollRef.current
    if (!el) return
    const dist = el.scrollHeight - el.scrollTop - el.clientHeight
    const near = dist < 80
    stickRef.current = near
    setShowJump(!near && turns.length > 0)
  }

  const jumpToLatest = (): void => {
    stickRef.current = true
    setShowJump(false)
    const el = scrollRef.current
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' })
  }

  return (
    <div className='relative flex min-h-0 flex-1'>
      <div
        ref={scrollRef}
        onScroll={onScroll}
        data-agent-scroll
        className='flex-1 overflow-y-auto px-3.5 py-3'
      >
        {turns.length === 0 ? (
          <div className='flex h-full flex-col items-center justify-center gap-2 py-16 text-center'>
            {busy ? (
              <>
                <Loader2 className='h-8 w-8 animate-spin text-muted-foreground' />
                <p className='text-sm text-muted-foreground'>等待回复中...</p>
              </>
            ) : (
              <>
                <Bot className='h-8 w-8 text-muted-foreground' />
                <p className='text-sm text-muted-foreground'>{emptyTitle}</p>
                <p className='max-w-[260px] text-xs leading-relaxed text-[color:var(--text-faint)]'>
                  {emptyHint}
                </p>
              </>
            )}
          </div>
        ) : (
          <div className='relative mx-auto flex w-full flex-col gap-6 pb-4'>
            {turns.map((t) => (
              <AssistantTurn
                key={t.id}
                turn={t}
                busy={busy}
                onDeleteUser={onDeleteUser}
                onRevertUser={onRevertUser}
              />
            ))}
          </div>
        )}
      </div>
      {showJump && (
        <button
          type='button'
          onClick={jumpToLatest}
          className='absolute bottom-3 right-4 z-10 flex h-7 w-7 cursor-pointer items-center justify-center rounded-full border border-border bg-[color:var(--bg-elev)] p-0 text-muted-foreground shadow-md transition hover:text-foreground'
          title='回到底部'
          aria-label='回到底部'
        >
          <ArrowDown className='h-3.5 w-3.5' />
        </button>
      )}
    </div>
  )
}
