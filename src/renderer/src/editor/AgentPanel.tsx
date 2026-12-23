// 用途：内置 Agent 聊天面板：流式回复、工具卡片（运行中/成功/失败）、只读计划模式、停止生成、撤销整轮修改、模型设置、本地/远程两种模式。
import { useEffect, useMemo, useRef, useState } from 'react'
import type { IAgentHost, AgentConfig, AgentTestReport, AgentChatMessage, AgentStreamEvent } from '@/agent/types'
import { loadAgentConfig, saveAgentConfig, isAgentConfigured, runRemoteTurn, runLocalTurn, probeModels, AGENT_SYSTEM_PROMPT } from '@/agent/llm'
import { isReadOnlyTool } from '@/agent/tools'
import AgentTranscript, { uid, type UiMsg } from '@/agent/AgentTranscript'
import { removeUserTurn, truncateBeforeUser, restoreChat, trimUiByTurns, trimApiHistory } from '@/agent/chatHistory'
import { suggestPrompts } from '@/agent/suggestions'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { Alert } from '@/components/ui/alert'
import { Switch } from '@/components/ui/switch'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import ConfirmDialog from '@/components/ui/confirm-dialog'
import { Settings, Trash2, X, Send, Loader2, ArrowUpRight, Bot, XCircle, RefreshCw, MoreHorizontal } from 'lucide-react'
import { cn } from '@/lib/utils'

interface AgentPanelProps {
  host: IAgentHost
  projectId: string
  onClose: () => void
}

const PANEL_DEFAULT_WIDTH = 420
const PANEL_MIN_WIDTH = 340
const PANEL_MAX_WIDTH = 760
const PANEL_WIDTH_KEY = 'minihub.agent.panelWidth'

export default function AgentPanel({ host, projectId, onClose }: AgentPanelProps): JSX.Element {
  const [config, setConfig] = useState<AgentConfig>(() => loadAgentConfig())
  const [draft, setDraft] = useState<AgentConfig>(() => loadAgentConfig())
  const [panelWidth, setPanelWidth] = useState<number>(() => {
    try {
      const raw = localStorage.getItem(PANEL_WIDTH_KEY)
      const n = raw ? Number(raw) : NaN
      if (Number.isFinite(n)) return Math.min(PANEL_MAX_WIDTH, Math.max(PANEL_MIN_WIDTH, n))
    } catch {
      /* ignore */
    }
    return PANEL_DEFAULT_WIDTH
  })
  const [resizing, setResizing] = useState(false)
  const panelRef = useRef<HTMLDivElement>(null)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const [clearOpen, setClearOpen] = useState(false)
  const menuRef = useRef<HTMLDivElement>(null)
  const [pendingAction, setPendingAction] = useState<{ type: 'delete' | 'revert'; msgId: string } | null>(null)
  const [probing, setProbing] = useState(false)
  const [probeErr, setProbeErr] = useState('')
  const [cfgErr, setCfgErr] = useState('')
  const [pointsBalance, setPointsBalance] = useState<number | null>(null)
  const [tokensPerPoint, setTokensPerPoint] = useState(5000)
  const [uiMsgs, setUiMsgs] = useState<UiMsg[]>([])
  const [input, setInput] = useState('')
  const [busy, setBusy] = useState(false)
  const [planMode, setPlanMode] = useState(false)
  const [canRollback, setCanRollback] = useState(false)
  const apiRef = useRef<AgentChatMessage[]>([])
  const abortRef = useRef<AbortController | null>(null)
  const storeKey = 'minihub.agent.chat.' + projectId
  const loadedRef = useRef(false)
  const justClearedRef = useRef(false)

  useEffect(() => {
    let cancelled = false
    loadedRef.current = false
    apiRef.current = []
    setUiMsgs([])
    setCanRollback(false)
    const local = ((): { ui?: UiMsg[]; api?: AgentChatMessage[] } | null => {
      try {
        const raw = localStorage.getItem(storeKey)
        return raw ? (JSON.parse(raw) as { ui?: UiMsg[]; api?: AgentChatMessage[] }) : null
      } catch {
        return null
      }
    })()
    const apply = (j: { ui?: UiMsg[]; api?: AgentChatMessage[] } | null): void => {
      if (cancelled) return
      const restored = restoreChat(j?.ui, j?.api, AGENT_SYSTEM_PROMPT)
      setUiMsgs(restored.ui)
      apiRef.current = restored.api
      loadedRef.current = true
    }
    // 云端记录为准（每个账号、每个项目独立一条）；取不到（离线/未登录）时用本机缓存兜底
    window.minihub.chat
      .get(projectId)
      .then((r) => {
        const d = r.data as { ui?: UiMsg[]; api?: AgentChatMessage[] } | null
        if (d) apply(d)
        else apply(local)
      })
      .catch(() => apply(local))
    return () => {
      cancelled = true
      if (abortRef.current) abortRef.current.abort()
    }
  }, [projectId, storeKey])

  useEffect(() => {
    if (!loadedRef.current) return
    if (justClearedRef.current && uiMsgs.length === 0 && apiRef.current.length === 0) return
    justClearedRef.current = false
    const payload = {
      ui: trimUiByTurns(uiMsgs.filter((m) => !m.streaming && m.toolStatus !== 'running')),
      api: trimApiHistory(apiRef.current)
    }
    try {
      localStorage.setItem(storeKey, JSON.stringify(payload))
    } catch {
      /* ignore */
    }
    const t = window.setTimeout(() => {
      window.minihub.chat.save(projectId, payload).catch(() => {
        /* 离线时本机缓存已存，等下次保存再同步 */
      })
    }, 700)
    return () => window.clearTimeout(t)
  }, [uiMsgs, projectId, storeKey])

  const refreshPoints = async (): Promise<void> => {
    try {
      const me = await window.minihub.points.me()
      setPointsBalance(me.balance)
      setTokensPerPoint(me.tokensPerPoint || 5000)
    } catch {
      /* 离线/失败时保持未知 */
    }
  }

  useEffect(() => {
    void refreshPoints()
  }, [])

  useEffect(() => {
    if (!menuOpen) return
    const onPointerDown = (e: PointerEvent): void => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenuOpen(false)
    }
    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') setMenuOpen(false)
    }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [menuOpen])

  const push = (m: UiMsg): void => setUiMsgs((prev) => [...prev, m])

  const stop = (): void => {
    if (abortRef.current) abortRef.current.abort()
  }

  const maxPanelWidth = (): number => {
    const root = panelRef.current
    const parent = root?.parentElement
    if (!root || !parent) return PANEL_MAX_WIDTH
    const others = Array.from(parent.children)
      .filter((el) => el !== root && !el.classList.contains('canvas-wrap'))
      .reduce((sum, el) => sum + (el as HTMLElement).offsetWidth, 0)
    return Math.max(PANEL_MIN_WIDTH, Math.min(PANEL_MAX_WIDTH, parent.clientWidth - others - 280))
  }

  useEffect(() => {
    try {
      localStorage.setItem(PANEL_WIDTH_KEY, String(Math.round(panelWidth)))
    } catch {
      /* ignore */
    }
  }, [panelWidth])

  useEffect(() => {
    const clamp = (): void => {
      const max = maxPanelWidth()
      setPanelWidth((w) => Math.min(w, max))
    }
    const t = window.setTimeout(clamp, 0)
    window.addEventListener('resize', clamp)
    return () => {
      window.clearTimeout(t)
      window.removeEventListener('resize', clamp)
    }
  }, [])

  const startResize = (e: React.PointerEvent<HTMLDivElement>): void => {
    if (e.button !== 0) return
    e.preventDefault()
    e.stopPropagation()
    const startX = e.clientX
    const startW = panelWidth
    const maxW = maxPanelWidth()
    const onMove = (ev: PointerEvent): void => {
      const next = Math.min(maxW, Math.max(PANEL_MIN_WIDTH, startW + (startX - ev.clientX)))
      setPanelWidth(next)
    }
    const onUp = (): void => {
      setResizing(false)
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      document.body.style.removeProperty('cursor')
      document.body.style.removeProperty('user-select')
    }
    setResizing(true)
    document.body.style.cursor = 'col-resize'
    document.body.style.userSelect = 'none'
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
  }

  const resetPanelWidth = (): void => {
    setPanelWidth(Math.min(PANEL_DEFAULT_WIDTH, maxPanelWidth()))
  }

  const send = async (raw?: string): Promise<void> => {
    const text = (raw ?? input).trim()
    if (!text || busy) return
    if (raw === undefined) setInput('')
    const custom = isAgentConfigured(config)
    const modelLabel = custom ? config.model.trim() : 'Minihub 内置'
    if (!custom && pointsBalance !== null && pointsBalance <= 0) {
      push({
        id: uid(),
        role: 'assistant',
        text: '积分不足：请到首页「我的 → 积分」每日签到或充值兑换，或在「设置 → Agent 模型」中开启自定义模型（不扣积分）。',
        error: true,
        createdAt: Date.now()
      })
      return
    }
    let boardSnapshot: UiMsg['boardSnapshot']
    try {
      boardSnapshot = host.captureSnapshot
        ? host.captureSnapshot()
        : (JSON.parse(JSON.stringify(host.getContext().doc)) as UiMsg['boardSnapshot'])
    } catch {
      boardSnapshot = undefined
    }
    push({ id: uid(), role: 'user', text, createdAt: Date.now(), boardSnapshot })
    setBusy(true)
    const ac = new AbortController()
    abortRef.current = ac
    let changed = false
    let sawAnyOutput = false
    let apiLenBefore = 0
    try {
      // 自定义模型直连用户自备服务；否则走 Minihub 服务器托管的内置模型（按 token 扣积分）
      let effectiveCfg = config
      if (!custom) {
        const serverBase = await window.minihub.auth.serverBase()
        effectiveCfg = { enabled: true, baseUrl: serverBase.replace(/\/+$/, '') + '/v1', apiKey: '', model: 'minihub-agent', models: [] }
      }
      if (apiRef.current.length === 0) apiRef.current.push({ role: 'system', content: AGENT_SYSTEM_PROMPT })
      apiLenBefore = apiRef.current.length
      let draftId: string | null = null
      let sawDeltaInStep = false
      const toolStarts = new Map<string, number>()
      const toolMsgIds = new Map<string, string>()
      const finalizeDraft = (): void => {
        if (!draftId) return
        const id = draftId
        draftId = null
        setUiMsgs((prev) =>
          prev.map((m) => (m.id === id ? { ...m, streaming: false, createdAt: m.createdAt ?? Date.now() } : m))
        )
      }
      const onEvent = (ev: AgentStreamEvent): void => {
        if (ev.type === 'assistant-start') {
          finalizeDraft()
          sawDeltaInStep = false
        } else if (ev.type === 'delta') {
          sawDeltaInStep = true
          sawAnyOutput = true
          if (!draftId) {
            const id = uid()
            draftId = id
            setUiMsgs((prev) => [
              ...prev,
              { id, role: 'assistant', text: ev.text, streaming: true, createdAt: Date.now() }
            ])
          } else {
            const id = draftId
            setUiMsgs((prev) => prev.map((m) => (m.id === id ? { ...m, text: (m.text ?? '') + ev.text } : m)))
          }
        } else if (ev.type === 'tool-start') {
          sawAnyOutput = true
          finalizeDraft()
          toolStarts.set(ev.id, Date.now())
          const msgId = 'tool-' + uid()
          toolMsgIds.set(ev.id, msgId)
          setUiMsgs((prev) => [
            ...prev,
            {
              id: msgId,
              role: 'tool',
              callId: ev.id,
              toolName: ev.name,
              toolArgs: ev.args,
              toolStatus: 'running',
              createdAt: Date.now()
            }
          ])
        } else if (ev.type === 'tool-end') {
          if (ev.ok && !isReadOnlyTool(ev.name)) changed = true
          const msgId = toolMsgIds.get(ev.id) ?? 'tool-' + ev.id
          const startedAt = toolStarts.get(ev.id)
          const toolDurationMs = startedAt ? Math.max(0, Date.now() - startedAt) : undefined
          toolStarts.delete(ev.id)
          setUiMsgs((prev) =>
            prev.map((m) =>
              m.id === msgId
                ? {
                    ...m,
                    toolResult: ev.result,
                    toolStatus: ev.ok ? 'done' : 'error',
                    toolDurationMs,
                    createdAt: Date.now()
                  }
                : m
            )
          )
          if (ev.name === 'run_design_tests' && ev.data && typeof ev.data === 'object') {
            push({ id: uid(), role: 'report', report: ev.data as AgentTestReport, createdAt: Date.now() })
          }
        }
      }
      const finalText = await runRemoteTurn(effectiveCfg, host, apiRef.current, text, {
        signal: ac.signal,
        readOnly: planMode,
        onEvent
      })
      const finalDraftId = draftId
      draftId = null
      const finishedAt = Date.now()
      setUiMsgs((prev) => {
        let next = prev.map((m) => (m.streaming ? { ...m, streaming: false, createdAt: finishedAt } : m))
        if (finalDraftId) {
          next = next.map((m) =>
            m.id === finalDraftId ? { ...m, model: modelLabel, createdAt: finishedAt } : m
          )
        }
        if (finalText && !sawDeltaInStep) {
          return [
            ...next,
            { id: uid(), role: 'assistant', text: finalText, createdAt: finishedAt, model: modelLabel }
          ]
        }
        return next
      })
      if (changed) setCanRollback(true)
    } catch (e) {
      const aborted = (e instanceof DOMException && e.name === 'AbortError') || (e instanceof Error && /abort/i.test(e.name))
      const rawMsg = e instanceof Error ? e.message : String(e)
      // 异常/中止时回滚本轮未完成的 API 对话历史，避免下一轮消息序列不合法
      apiRef.current = apiRef.current.slice(0, apiLenBefore)
      setUiMsgs((prev) => prev.map((m) => (m.streaming ? { ...m, streaming: false } : m)))
      const offlineCandidate = !custom && !aborted && !sawAnyOutput && (/HTTP 503/.test(rawMsg) || /HTTP 502/.test(rawMsg) || /连接模型服务失败|Failed to fetch|Load failed|NetworkError/i.test(rawMsg))
      if (offlineCandidate) {
        try {
          const res = await runLocalTurn(host, text)
          const now = Date.now()
          for (const ev of res.toolEvents) {
            push({
              id: 'tool-' + uid(),
              role: 'tool',
              toolName: ev.name,
              toolArgs: ev.args,
              toolResult: ev.result,
              toolStatus: ev.ok === false ? 'error' : 'done',
              createdAt: now
            })
            if (ev.name === 'run_design_tests' && ev.data && typeof ev.data === 'object') {
              push({ id: uid(), role: 'report', report: ev.data as AgentTestReport, createdAt: now })
            }
          }
          push({
            id: uid(),
            role: 'assistant',
            text: '【离线指令模式】服务器内置模型暂不可用，已用本地指令模式处理：\n' + res.text,
            createdAt: Date.now(),
            model: '本地指令模式'
          })
          setCanRollback(true)
        } catch (e2) {
          push({
            id: uid(),
            role: 'assistant',
            text: '出错了：' + (e2 instanceof Error ? e2.message : String(e2)),
            error: true,
            createdAt: Date.now()
          })
        }
      } else {
        if (aborted) {
          push({ id: uid(), role: 'assistant', text: '已停止本轮。', paused: true, createdAt: Date.now() })
        } else {
          const friendly = /积分不足|HTTP 402/.test(rawMsg)
            ? '积分不足：请到首页「我的 → 积分」每日签到或充值兑换，或在「设置 → Agent 模型」中开启自定义模型（不扣积分）。'
            : '出错了：' + rawMsg
          push({ id: uid(), role: 'assistant', text: friendly, error: true, createdAt: Date.now() })
        }
      }
    } finally {
      abortRef.current = null
      setBusy(false)
      void refreshPoints()
    }
  }

  const requestDeleteUser = (msgId: string): void => {
    if (busy) return
    setPendingAction({ type: 'delete', msgId })
  }

  const requestRevertUser = (msgId: string): void => {
    if (busy) return
    const target = uiMsgs.find((m) => m.role === 'user' && m.id === msgId)
    if (!target?.boardSnapshot) return
    setPendingAction({ type: 'revert', msgId })
  }

  const executePendingAction = (): void => {
    const action = pendingAction
    setPendingAction(null)
    if (!action || busy) return
    const target = uiMsgs.find((m) => m.role === 'user' && m.id === action.msgId)
    if (!target) return
    if (action.type === 'delete') {
      const next = removeUserTurn(uiMsgs, apiRef.current, action.msgId)
      apiRef.current = next.api
      setUiMsgs(next.ui)
      return
    }
    const next = truncateBeforeUser(uiMsgs, apiRef.current, action.msgId)
    if (target.boardSnapshot && host.restoreSnapshot) host.restoreSnapshot(target.boardSnapshot)
    apiRef.current = next.api
    setUiMsgs(next.ui)
    setCanRollback(false)
    setInput(target.text ?? '')
  }

  const clearChat = (): void => {
    if (busy) return
    justClearedRef.current = true
    window.minihub.chat.remove(projectId).catch(() => {
      /* ignore */
    })
    try {
      localStorage.removeItem(storeKey)
    } catch {
      /* ignore */
    }
    apiRef.current = []
    setUiMsgs([])
    setClearOpen(false)
  }

  const onKey = (e: React.KeyboardEvent<HTMLTextAreaElement>): void => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault()
      void send()
    }
  }

  const detectModels = async (): Promise<void> => {
    if (!draft.baseUrl.trim()) {
      setProbeErr('请先填写 Base URL')
      return
    }
    setProbing(true)
    setProbeErr('')
    setCfgErr('')
    try {
      const list = await probeModels(draft.baseUrl, draft.apiKey)
      setDraft((prev) => ({ ...prev, models: list, model: list.includes(prev.model.trim()) ? prev.model.trim() : list[0] }))
    } catch (e) {
      setProbeErr(e instanceof Error ? e.message : String(e))
    } finally {
      setProbing(false)
    }
  }

  const saveCfg = (): void => {
    if (draft.enabled && (!draft.baseUrl.trim() || !draft.model.trim())) {
      setCfgErr('启用自定义模型后，需要填写 Base URL 并探测选择一个默认模型')
      return
    }
    const c = {
      enabled: draft.enabled,
      baseUrl: draft.baseUrl.trim(),
      apiKey: draft.apiKey.trim(),
      model: draft.model.trim(),
      models: draft.models ?? []
    }
    saveAgentConfig(c)
    setConfig(c)
    setSettingsOpen(false)
  }

  const modelOptions = Array.from(new Set([...(draft.models ?? []), ...(draft.model.trim() ? [draft.model.trim()] : [])]))
  const suggestions = useMemo(
    () => suggestPrompts(uiMsgs, { busy, canRollback, host }),
    [uiMsgs, busy, canRollback, host]
  )

  return (
    <div
      ref={panelRef}
      className={cn('agent-panel', resizing && 'is-resizing')}
      style={{ width: panelWidth, flexBasis: panelWidth }}
    >
      <div
        role='separator'
        aria-orientation='vertical'
        aria-label='拖动调整 Agent 面板宽度'
        title='拖动调整宽度，双击重置'
        className='agent-resizer'
        onPointerDown={startResize}
        onDoubleClick={resetPanelWidth}
      />
      <div className='flex items-start justify-between gap-2 border-b border-border px-4 py-3'>
        <div className='min-w-0'>
          <div className='flex items-center gap-2 text-sm font-semibold'><Bot className='h-4 w-4 text-primary' />Minihub Agent</div>
          <div className='mt-1 flex flex-wrap items-center gap-1.5 text-[11.5px] text-muted-foreground' title={isAgentConfigured(config) ? config.baseUrl : '由 Minihub 服务器托管的模型，按 token 自动扣积分；可在 设置 → Agent 模型 中开启自定义模型'}>
            <span className={cn('h-1.5 w-1.5 rounded-full', isAgentConfigured(config) ? 'bg-[#3ecf8e] shadow-[0_0_6px_rgba(62,207,142,0.7)]' : 'bg-primary shadow-[0_0_6px_var(--accent-soft)]')} />
            {isAgentConfigured(config)
              ? '自定义模型 · ' + config.model
              : '内置模型 · 1 积分/' + tokensPerPoint.toLocaleString() + ' tokens' + (pointsBalance !== null ? ' · 余额 ' + pointsBalance : '')}
            {planMode && <Badge className='px-1.5 py-0 text-[10px]'>计划模式 · 只读</Badge>}
          </div>
        </div>
        <div ref={menuRef} className='relative shrink-0'>
          <Button
            variant={menuOpen ? 'secondary' : 'ghost'}
            size='icon'
            className='h-7 w-7'
            title='更多操作'
            aria-label='更多操作'
            aria-haspopup='menu'
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen((v) => !v)}
          >
            <MoreHorizontal />
          </Button>
          {menuOpen && (
            <div
              role='menu'
              className='absolute right-0 top-full z-50 mt-1 w-40 rounded-lg border border-border bg-popover p-1 shadow-xl animate-fade-in'
            >
              <Button
                role='menuitem'
                variant='ghost'
                size='sm'
                className='h-8 w-full justify-start px-2 text-xs'
                onClick={() => {
                  setMenuOpen(false)
                  onClose()
                }}
              >
                <X />
                关闭面板
              </Button>
              <Button
                role='menuitem'
                variant='ghost'
                size='sm'
                className='h-8 w-full justify-start px-2 text-xs'
                disabled={busy}
                onClick={() => {
                  setMenuOpen(false)
                  setClearOpen(true)
                }}
              >
                <Trash2 />
                清空消息
              </Button>
              <Button
                role='menuitem'
                variant='ghost'
                size='sm'
                className='h-8 w-full justify-start px-2 text-xs'
                onClick={() => {
                  setMenuOpen(false)
                  setDraft(config)
                  setProbeErr('')
                  setCfgErr('')
                  setSettingsOpen((v) => !v)
                }}
              >
                <Settings />
                设置
              </Button>
            </div>
          )}
        </div>
      </div>

      {settingsOpen && (
        <div className='space-y-1.5 border-b border-border bg-card px-4 py-3'>
          <div className='flex items-center justify-between gap-2 pb-1'>
            <div>
              <div className='text-xs font-medium'>自定义模型</div>
              <div className='mt-0.5 text-[11px] text-muted-foreground'>关闭时使用内置模型</div>
            </div>
            <Switch checked={draft.enabled} aria-label='启用自定义模型' onCheckedChange={(checked) => setDraft({ ...draft, enabled: checked })} />
          </div>
          <Label htmlFor='agent-baseurl'>Base URL（OpenAI 兼容）</Label>
          <Input id='agent-baseurl' className='h-7 text-xs' placeholder='https://api.deepseek.com' disabled={!draft.enabled} value={draft.baseUrl} onChange={(e) => { setDraft({ ...draft, baseUrl: e.target.value, models: [] }); setProbeErr(''); setCfgErr('') }} />
          <Label htmlFor='agent-apikey'>API Key</Label>
          <Input id='agent-apikey' type='password' className='h-7 text-xs' placeholder='留空 = 用你登录账号的 token 调本服务器' disabled={!draft.enabled} value={draft.apiKey} onChange={(e) => setDraft({ ...draft, apiKey: e.target.value })} />
          <div className='flex items-center justify-between gap-2 pt-1'>
            <Label htmlFor='agent-model'>默认模型</Label>
            <Button variant='outline' size='sm' className='h-7 px-2 text-xs' disabled={!draft.enabled || probing || !draft.baseUrl.trim()} onClick={() => void detectModels()}>
              <RefreshCw className={cn('h-3.5 w-3.5', probing && 'animate-spin')} />
              {probing ? '探测中…' : '探测可用模型'}
            </Button>
          </div>
          <Select value={draft.model} onValueChange={(v) => { setDraft({ ...draft, model: v }); setCfgErr('') }} disabled={!draft.enabled || probing}>
            <SelectTrigger id='agent-model' className='h-7 text-xs'><SelectValue placeholder={probing ? '正在探测…' : '填写 Base URL 后探测并选择'} /></SelectTrigger>
            <SelectContent>
              {modelOptions.map((id) => (
                <SelectItem key={id} value={id}>{id}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <p className='pt-1 text-[11.5px] leading-relaxed text-muted-foreground'>
            探测请求 <code className='rounded bg-[color:var(--accent-soft)] px-1 py-0.5 font-mono text-[11px] text-primary'>Base URL + /models</code> 获取可用模型，对话请求发往 <code className='rounded bg-[color:var(--accent-soft)] px-1 py-0.5 font-mono text-[11px] text-primary'>/chat/completions</code>。API Key 留空则用登录账号 token 调 Minihub 服务器。
          </p>
          {probeErr && <Alert variant='destructive' className='py-1.5 text-[11px]'><XCircle className='h-3.5 w-3.5' /><span>{probeErr}</span></Alert>}
          {cfgErr && <Alert variant='destructive' className='py-1.5 text-[11px]'><XCircle className='h-3.5 w-3.5' /><span>{cfgErr}</span></Alert>}
          <div className='flex justify-end gap-2 pt-1'>
            <Button variant='outline' size='sm' onClick={() => setSettingsOpen(false)}>取消</Button>
            <Button size='sm' onClick={saveCfg}>保存</Button>
          </div>
        </div>
      )}

      <AgentTranscript
        msgs={uiMsgs}
        busy={busy}
        onDeleteUser={requestDeleteUser}
        onRevertUser={requestRevertUser}
      />

      <div className='flex shrink-0 flex-col gap-2 border-t border-border px-3 py-2.5'>
        <div className='flex flex-wrap gap-1.5'>
          {suggestions.map((q) => (
            <button
              key={q}
              type='button'
              disabled={busy}
              onClick={() => void send(q)}
              className='inline-flex max-w-full cursor-pointer items-center gap-1 rounded-md border-0 bg-[color:var(--chip-bg)] px-2 py-1 text-left text-[11px] text-muted-foreground transition hover:bg-[color:var(--accent-soft)] hover:text-foreground disabled:cursor-not-allowed disabled:opacity-50'
            >
              <span className='truncate'>{q}</span>
              <ArrowUpRight className='h-3 w-3 shrink-0' />
            </button>
          ))}
        </div>
        <div className='relative'>
          <Textarea
            rows={2}
            className='max-h-[120px] min-h-[56px] w-full resize-none pb-9 pl-2.5 pr-11 text-xs'
            placeholder='告诉 Agent 要做什么，Enter 发送'
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={onKey}
          />
          <Select value={planMode ? 'plan' : 'standard'} onValueChange={(v) => setPlanMode(v === 'plan')} disabled={busy}>
            <SelectTrigger
              aria-label='对话模式'
              className='absolute bottom-2 left-2 z-10 h-6 w-auto gap-1 rounded-full border-0 bg-[color:var(--chip-bg)] px-2 py-0 text-[11px] text-muted-foreground shadow-none hover:text-foreground focus-visible:border-0 focus-visible:ring-0'
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value='standard'>标准模式</SelectItem>
              <SelectItem value='plan'>计划模式</SelectItem>
            </SelectContent>
          </Select>
          <Button
            variant='default'
            size='icon'
            className='absolute bottom-2 right-2 h-7 w-7 rounded-full p-0'
            title={busy ? '停止生成' : '发送'}
            aria-label={busy ? '停止生成' : '发送'}
            disabled={!busy && !input.trim()}
            onClick={busy ? stop : () => void send()}
          >
            {busy ? <Loader2 className='h-3 w-3 animate-spin' /> : <Send className='h-3.5 w-3.5' />}
          </Button>
        </div>
      </div>

      <ConfirmDialog
        open={clearOpen}
        onOpenChange={setClearOpen}
        title='清空对话记录'
        description='清空本项目的对话记录？此操作不可恢复。'
        confirmText='清空'
        destructive
        onConfirm={clearChat}
      />
      <ConfirmDialog
        open={!!pendingAction}
        onOpenChange={(open) => {
          if (!open) setPendingAction(null)
        }}
        title={pendingAction?.type === 'revert' ? '回撤到这条消息之前' : '删除这条消息'}
        description={
          pendingAction?.type === 'revert'
            ? '将移除这条消息及其之后的全部对话，把 PCB 恢复到发送这条消息之前的状态，并把消息回填到输入框。'
            : '将删除这条消息及对应的 Agent 回复（不会回滚 PCB 修改）。'
        }
        confirmText={pendingAction?.type === 'revert' ? '回撤' : '删除'}
        destructive
        onConfirm={executePendingAction}
      />
    </div>
  )
}
