// 用途：内置 Agent 聊天面板：流式回复、工具卡片（运行中/成功/失败）、只读计划模式、停止生成、撤销整轮修改、⚙ 模型设置、本地/远程两种模式。
import { useEffect, useRef, useState } from 'react'
import type { IAgentHost, AgentConfig, AgentTestReport, AgentChatMessage, AgentStreamEvent } from '@/agent/types'
import { loadAgentConfig, saveAgentConfig, isAgentConfigured, runRemoteTurn, runLocalTurn, AGENT_SYSTEM_PROMPT } from '@/agent/llm'
import { isReadOnlyTool } from '@/agent/tools'

interface AgentPanelProps {
  host: IAgentHost
  projectId: string
  onClose: () => void
}

interface UiMsg {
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
}

const QUICK = ['测试当前 PCB', '板子概况', '放一个电阻', '把板框外的元件移进来']

const uid = (): string => 'm-' + Date.now().toString(36) + '-' + Math.floor(Math.random() * 1e6).toString(36)

function normalizeSaved(ui: UiMsg[]): UiMsg[] {
  return ui.slice(-40).map((m) => ({ ...m, streaming: false, toolStatus: m.toolStatus === 'running' ? 'done' : m.toolStatus }))
}

function toolLabel(m: UiMsg): string {
  if (m.toolStatus === 'running') return '⏳'
  if (m.toolStatus === 'error') return '⚠'
  return '🔧'
}

export default function AgentPanel({ host, projectId, onClose }: AgentPanelProps): JSX.Element {
  const [config, setConfig] = useState<AgentConfig>(() => loadAgentConfig())
  const [draft, setDraft] = useState<AgentConfig>(() => loadAgentConfig())
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [uiMsgs, setUiMsgs] = useState<UiMsg[]>([])
  const [input, setInput] = useState('')
  const [busy, setBusy] = useState(false)
  const [planMode, setPlanMode] = useState(false)
  const [canRollback, setCanRollback] = useState(false)
  const apiRef = useRef<AgentChatMessage[]>([])
  const abortRef = useRef<AbortController | null>(null)
  const bodyRef = useRef<HTMLDivElement>(null)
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
      if (j && Array.isArray(j.ui)) setUiMsgs(normalizeSaved(j.ui))
      if (j && Array.isArray(j.api)) apiRef.current = j.api.slice(-60)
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
    const payload = { ui: uiMsgs.filter((m) => !m.streaming && m.toolStatus !== 'running').slice(-40), api: apiRef.current.slice(-60) }
    try {
      localStorage.setItem(storeKey, JSON.stringify({ ui: uiMsgs.slice(-40), api: apiRef.current.slice(-60) }))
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

  useEffect(() => {
    const el = bodyRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [uiMsgs, busy])

  const push = (m: UiMsg): void => setUiMsgs((prev) => [...prev, m])

  const stop = (): void => {
    if (abortRef.current) abortRef.current.abort()
  }

  const rollback = (): void => {
    if (busy || !host.rollback) return
    host.rollback()
    setCanRollback(false)
    push({ id: uid(), role: 'assistant', text: '↩ 已恢复到本轮 Agent 修改前的 PCB 状态。' })
  }

  const send = async (raw?: string): Promise<void> => {
    const text = (raw ?? input).trim()
    if (!text || busy) return
    if (raw === undefined) setInput('')
    push({ id: uid(), role: 'user', text })
    setBusy(true)
    const cfg = config
    const ac = new AbortController()
    abortRef.current = ac
    let changed = false
    try {
      if (isAgentConfigured(cfg)) {
        if (apiRef.current.length === 0) apiRef.current.push({ role: 'system', content: AGENT_SYSTEM_PROMPT })
        let draftId: string | null = null
        let sawDelta = false
        const onEvent = (ev: AgentStreamEvent): void => {
          if (ev.type === 'assistant-start') {
            draftId = null
          } else if (ev.type === 'delta') {
            sawDelta = true
            if (!draftId) {
              const id = uid()
              draftId = id
              setUiMsgs((prev) => [...prev, { id, role: 'assistant', text: ev.text, streaming: true }])
            } else {
              const id = draftId
              setUiMsgs((prev) => prev.map((m) => (m.id === id ? { ...m, text: (m.text ?? '') + ev.text } : m)))
            }
          } else if (ev.type === 'tool-start') {
            setUiMsgs((prev) => [...prev, { id: 'tool-' + ev.id, role: 'tool', callId: ev.id, toolName: ev.name, toolArgs: ev.args, toolStatus: 'running' }])
          } else if (ev.type === 'tool-end') {
            if (ev.ok && !isReadOnlyTool(ev.name)) changed = true
            setUiMsgs((prev) => prev.map((m) => (m.id === 'tool-' + ev.id ? { ...m, toolResult: ev.result, toolStatus: ev.ok ? 'done' : 'error' } : m)))
            if (ev.name === 'run_design_tests' && ev.data && typeof ev.data === 'object') {
              push({ id: uid(), role: 'report', report: ev.data as AgentTestReport })
            }
          }
        }
        const finalText = await runRemoteTurn(cfg, host, apiRef.current, text, { signal: ac.signal, readOnly: planMode, onEvent })
        setUiMsgs((prev) => {
          const next = prev.map((m) => (m.streaming ? { ...m, streaming: false } : m))
          if (finalText && !sawDelta) return [...next, { id: uid(), role: 'assistant', text: finalText }]
          return next
        })
        if (changed) setCanRollback(true)
      } else {
        const res = await runLocalTurn(host, text)
        for (const ev of res.toolEvents) {
          push({ id: 'tool-' + uid(), role: 'tool', toolName: ev.name, toolArgs: ev.args, toolResult: ev.result, toolStatus: ev.ok === false ? 'error' : 'done' })
          if (ev.name === 'run_design_tests' && ev.data && typeof ev.data === 'object') push({ id: uid(), role: 'report', report: ev.data as AgentTestReport })
        }
        push({ id: uid(), role: 'assistant', text: res.text })
        setCanRollback(true)
      }
    } catch (e) {
      const aborted = (e instanceof DOMException && e.name === 'AbortError') || (e instanceof Error && /abort/i.test(e.name))
      setUiMsgs((prev) =>
        prev
          .map((m) => (m.streaming ? { ...m, streaming: false } : m))
          .concat([{ id: uid(), role: 'assistant', text: aborted ? '⏹ 已停止本轮。' : '⚠ ' + (e instanceof Error ? e.message : String(e)) }])
      )
    } finally {
      abortRef.current = null
      setBusy(false)
    }
  }

  const clearChat = (): void => {
    if (busy) return
    if (!window.confirm('清空本项目的对话记录？')) return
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
  }

  const onKey = (e: React.KeyboardEvent<HTMLTextAreaElement>): void => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault()
      void send()
    }
  }

  const saveCfg = (): void => {
    const c = { baseUrl: draft.baseUrl.trim(), apiKey: draft.apiKey.trim(), model: draft.model.trim() }
    saveAgentConfig(c)
    setConfig(c)
    setSettingsOpen(false)
  }

  return (
    <div className='agent-panel'>
      <div className='agent-head'>
        <div style={{ minWidth: 0 }}>
          <div className='agent-title'>Minihub Agent</div>
          <div className='agent-sub' title={isAgentConfigured(config) ? config.baseUrl : '在 ⚙ 里填服务器模型地址（OpenAI 兼容接口）'}>
            <span className={'agent-dot' + (isAgentConfigured(config) ? ' online' : '')} />
            {isAgentConfigured(config) ? '在线模型 · ' + config.model : '内置指令模式 · 未接服务器模型'}
            {planMode && <span style={{ color: 'var(--accent)' }}> · 计划模式（只读）</span>}
          </div>
        </div>
        <div className='agent-head-actions'>
          <button className={'icon-btn' + (settingsOpen ? ' active' : '')} title='模型设置' onClick={() => { setDraft(config); setSettingsOpen(!settingsOpen) }}>⚙</button>
          <button className='icon-btn' title='清空本项目对话' disabled={busy} onClick={clearChat}>🗑</button>
          <button className='icon-btn' title='关闭' onClick={onClose}>✕</button>
        </div>
      </div>

      {settingsOpen && (
        <div className='agent-settings'>
          <label>模型服务地址（OpenAI 兼容）</label>
          <input type='text' placeholder='http://服务器地址/v1' value={draft.baseUrl} onChange={(e) => setDraft({ ...draft, baseUrl: e.target.value })} />
          <label>模型名</label>
          <input type='text' list='agent-model-options' placeholder='例如 deepseek-flash' value={draft.model} onChange={(e) => setDraft({ ...draft, model: e.target.value })} />
          <label>API Key / 访问口令（你自己的）</label>
          <input type='password' placeholder='留空 = 用你登录账号的 token 调本服务器' value={draft.apiKey} onChange={(e) => setDraft({ ...draft, apiKey: e.target.value })} />
          <datalist id='agent-model-options'>
            <option value='deepseek-flash' />
            <option value='deepseek-v4-pro' />
          </datalist>
          <div className='agent-settings-note'>请求发往 <code>地址 + /chat/completions</code>，带 tools（函数调用）、流式输出。API Key 填你自己的（可直连 DeepSeek 等）；留空则用你登录账号的 token 调本服务器。地址留空则用内置指令模式。</div>
          <div className='row' style={{ justifyContent: 'flex-end', gap: 8, marginTop: 6 }}>
            <button className='btn' onClick={() => setSettingsOpen(false)}>取消</button>
            <button className='btn primary' onClick={saveCfg}>保存</button>
          </div>
        </div>
      )}

      <div className='agent-body' ref={bodyRef}>
        {uiMsgs.length === 0 && (
          <div className='agent-empty'>
            <div className='agent-empty-title'>📐 板子检查 / 修改，交给 Agent</div>
            <div className='agent-empty-sub'>
              可以直接说：<br />
              · 测试当前 PCB<br />
              · 放一个 电阻 在 20,20<br />
              · 移动 R1 到 30,15<br />
              · 删除悬空走线<br />
              · 把板框外的元件移进来<br />
              · 帮我给 R1 和 R2 之间连一根线<br />
              配置服务器模型后可自由对话：每轮自动带上当前 PCB 快照（板框/层/元件/规则），流式输出、随时可停、改动可一键撤销。
            </div>
          </div>
        )}
        {uiMsgs.map((m) => {
          if (m.role === 'user') return <div key={m.id} className='agent-msg user'>{m.text}</div>
          if (m.role === 'assistant') {
            return (
              <div key={m.id} className='agent-msg assistant'>
                {m.text}
                {m.streaming && <span className='agent-cursor'>▍</span>}
              </div>
            )
          }
          if (m.role === 'tool') {
            return (
              <details key={m.id} className={'agent-tool' + (m.toolStatus === 'error' ? ' tool-error' : m.toolStatus === 'running' ? ' tool-running' : '')} open={m.toolStatus === 'running'}>
                <summary>
                  {toolLabel(m)} {m.toolName}
                  <span className='agent-tool-state'>{m.toolStatus === 'running' ? '运行中…' : m.toolStatus === 'error' ? '失败' : '完成'}</span>
                </summary>
                <pre>{'参数: ' + (m.toolArgs ?? '') + (m.toolResult ? '\n结果: ' + m.toolResult.slice(0, 1600) : '')}</pre>
              </details>
            )
          }
          if (m.role === 'report' && m.report) {
            const rep = m.report
            return (
              <div key={m.id} className='agent-report'>
                <div className={'agent-report-head ' + (rep.ok ? 'ok' : 'bad')}>{rep.ok ? '✓ 设计检查：没有阻断错误' : '✗ 设计检查：存在错误'} · {rep.findings.length} 条结果</div>
                {rep.findings.length === 0 && <div className='agent-report-ok'>没有发现问题。</div>}
                {rep.findings.map((f, i) => (
                  <div key={i} className={'finding finding-' + f.severity}>{f.severity === 'error' ? '错误' : f.severity === 'warn' ? '警告' : '提示'} · {f.message}</div>
                ))}
              </div>
            )
          }
          return null
        })}
        {busy && <div className='agent-thinking'>正在思考…（点「停止」可随时中断）</div>}
      </div>

      <div className='agent-footer'>
        <div className='agent-quick'>
          {QUICK.map((q) => (
            <button key={q} className='agent-chip' disabled={busy} onClick={() => void send(q)}>{q}</button>
          ))}
          <button className={'agent-chip' + (planMode ? ' active' : '')} title='只读/计划模式：只分析、给步骤计划，不改 PCB' onClick={() => setPlanMode((v) => !v)} disabled={busy}>📋 计划模式</button>
          {canRollback && (
            <button className='agent-chip rollback' title='撤销本轮 Agent 对 PCB 的全部修改' onClick={rollback} disabled={busy}>↩ 撤销本轮修改</button>
          )}
        </div>
        <div className='agent-input-row'>
          <textarea
            rows={2}
            placeholder='告诉 Agent 要做什么（Enter 发送，Shift+Enter 换行）…'
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={onKey}
          />
          {busy ? (
            <button className='btn danger' onClick={stop}>停止</button>
          ) : (
            <button className='btn primary' disabled={!input.trim()} onClick={() => void send()}>发送</button>
          )}
        </div>
      </div>
    </div>
  )
}
