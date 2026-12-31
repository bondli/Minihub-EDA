// 用途：服务端 Agent 接口（/v1/agent/run SSE、/v1/agent/skills），使用 pi-agent-core 运行时。
import { randomBytes } from 'node:crypto'
import { Router } from 'express'
import type { RowDataPacket } from 'mysql2/promise'
import { config } from '../config/env.js'
import { ApiError } from '../errors.js'
import { charLen, execute, nowUtcSql, parseJsonSafe, query } from '../db/pool.js'
import { requireUser, uidOf } from '../middleware/auth.js'
import { createRateLimiter } from '../middleware/rateLimit.js'
import { SseStream } from '../sse.js'
import { getPointsMe } from '../services/pointsService.js'
import { BoardSession, normalizeDoc } from '../agent/boardSession.js'
import { runAgent } from '../agent/runtime.js'
import { skillsListOut } from '../agent/skills.js'
import type { LibraryComponent, PcbDocument } from '../domain/pcb/types.js'

const router = Router()
const limiter = createRateLimiter(config.agentRunsPerMin, 'agent:').middleware

// 服务端托管模型封存：只保留历史实现供日后恢复，当前所有运行请求在触达上游/积分之前被拒绝
function rejectHostedModel(): void {
  throw new ApiError(503, '内置托管模型已停用，请在 Agent 设置中配置你自己的模型', 'AGENT_HOSTED_MODEL_DISABLED')
}

router.get('/skills', limiter, requireUser, (_req, res, next) => {
  try {
    res.json(skillsListOut())
  } catch (e) {
    next(e)
  }
})

router.post('/run', limiter, requireUser, async (req, res, next) => {
  let sse: SseStream | null = null
  let runId = ''
  let runStartedAt = nowUtcSql()
  try {
    rejectHostedModel()
    const uid = uidOf(req)
    const body = (req.body || {}) as Record<string, unknown>
    const mode: 'execute' | 'plan' = body.mode === 'plan' ? 'plan' : 'execute'
    const message = String(body.message || '').trim()
    if (!message) throw new ApiError(400, '缺少 message')
    if ([...message].length > 4000) throw new ApiError(400, 'message 最多 4000 字')
    const forcedSkill = body.skill ? String(body.skill).trim() : undefined

    if (!config.upstreamKey) {
      throw new ApiError(503, '服务端尚未配置内置模型（UPSTREAM_API_KEY）', 'UPSTREAM_NOT_CONFIGURED')
    }

    // 积分预检（同时确保账户已初始化并发放注册赠送积分）
    const me = await getPointsMe(uid)
    const balance = Number(me.balance || 0)
    if (balance <= 0) {
      throw new ApiError(402, '积分不足：内置模型按 token 消耗积分，请每日签到或使用兑换码充值', 'INSUFFICIENT_POINTS', {
        balance,
        tokensPerPoint: config.tokensPerPoint,
        checkinReward: config.checkinBase
      })
    }

    const projectId = body.projectId ? String(body.projectId).slice(0, 128) : null
    let projectRow: RowDataPacket | null = null
    if (projectId) {
      const rows = await query<RowDataPacket[]>('SELECT p.pid, p.name, p.board FROM mh_projects p WHERE p.pid = ? AND (p.user_id = ? OR (p.collab = 1 AND EXISTS (SELECT 1 FROM mh_project_members m WHERE m.pid = p.pid AND m.user_id = ?)))', [projectId, uid, uid])
      projectRow = rows[0] || null
      if (!projectRow) throw new ApiError(404, '项目不存在')
    }

    let doc: PcbDocument
    if (body.board && typeof body.board === 'object' && !Array.isArray(body.board)) {
      const txt = JSON.stringify(body.board)
      if (charLen(txt) > 6 * 1024 * 1024) throw new ApiError(413, 'board 数据超过 6MB')
      doc = normalizeDoc(body.board, projectRow ? String(projectRow.name) : '未命名项目')
    } else if (projectRow) {
      doc = normalizeDoc(parseJsonSafe(projectRow.board, {}), String(projectRow.name))
    } else {
      doc = normalizeDoc({}, '未命名项目')
    }

    // 用户自定义元件库
    const libRows = await query<RowDataPacket[]>('SELECT data FROM mh_library WHERE user_id = ?', [uid])
    const rawLib = libRows[0] ? parseJsonSafe<unknown>(libRows[0].data, []) : []
    const customLibrary = (Array.isArray(rawLib) ? rawLib : []).filter(
      (c): c is LibraryComponent =>
        Boolean(c && typeof c === 'object' && typeof (c as LibraryComponent).id === 'string' && (c as LibraryComponent).footprint && Array.isArray((c as LibraryComponent).footprint.pads))
    )
    const uiRaw = body.ui && typeof body.ui === 'object' && !Array.isArray(body.ui) ? (body.ui as Record<string, unknown>) : {}
    const session = new BoardSession(
      doc,
      customLibrary,
      {
        activeLayer: typeof uiRaw.activeLayer === 'string' ? uiRaw.activeLayer : 'top',
        grid: typeof uiRaw.grid === 'number' ? uiRaw.grid : 0.5,
        mode: typeof uiRaw.mode === 'string' ? uiRaw.mode : undefined,
        selection: Array.isArray(uiRaw.selection) ? uiRaw.selection.map((x) => String(x)).slice(0, 200) : []
      },
      async (comps) => {
        const text = JSON.stringify(comps)
        if (charLen(text) > 1024 * 1024) throw new Error('元件库数据超过 1MB，无法保存')
        await execute(
          'INSERT INTO mh_library (user_id, data, updated_at) VALUES (?,?,?) ON DUPLICATE KEY UPDATE data=VALUES(data), updated_at=VALUES(updated_at)',
          [uid, text, nowUtcSql()]
        )
      }
    )

    runId = 'run-' + randomBytes(8).toString('hex')
    runStartedAt = nowUtcSql()
    try {
      await execute(
        'INSERT INTO mh_agent_runs (run_id, user_id, project_id, mode, model, status, started_at) VALUES (?,?,?,?,?,?,?)',
        [runId, uid, projectId, mode, config.upstreamModel, 'running', runStartedAt]
      )
    } catch (e) {
      // 审计表未迁移时不阻断主流程
      console.error('[agent:run] insert mh_agent_runs failed', runId, e)
    }

    sse = new SseStream(res)
    const controller = new AbortController()
    const timeoutMs = config.agentTimeoutMs
    const timer = setTimeout(() => {
      if (!controller.signal.aborted) controller.abort('timeout')
    }, timeoutMs)
    res.on('close', () => {
      if (!res.writableEnded && !controller.signal.aborted) controller.abort('client')
    })

    sse.send('run_started', {
      runId,
      model: config.upstreamModel,
      mode,
      balance,
      tokensPerPoint: config.tokensPerPoint
    })

    let result
    try {
      result = await runAgent({
        uid,
        runId,
        mode,
        session,
        message,
        history: body.history,
        forcedSkill,
        signal: controller.signal,
        send: (event, data) => sse!.send(event, data)
      })
    } finally {
      clearTimeout(timer)
    }

    const clientGone = res.writableEnded || res.destroyed
    const status = !clientGone && !result.error ? 'completed' : result.error?.code === 'TIMEOUT' ? 'timeout' : result.error?.code === 'ABORTED' || clientGone ? 'cancelled' : 'error'
    try {
      await execute(
        'UPDATE mh_agent_runs SET status = ?, input_tokens = ?, output_tokens = ?, cache_read_tokens = ?, cache_write_tokens = ?, cost_usd = ?, points = ?, finished_at = ?, error = ? WHERE run_id = ?',
        [
          status,
          result.usage.input,
          result.usage.output,
          result.usage.cacheRead,
          result.usage.cacheWrite,
          0,
          result.usage.points,
          nowUtcSql(),
          result.error ? result.error.message.slice(0, 500) : null,
          runId
        ]
      )
    } catch (e) {
      console.error('[agent:run] update mh_agent_runs failed', runId, e)
    }

    if (!clientGone) {
      if (result.error) sse.send('error', result.error)
      sse.send('done', {
        runId,
        message: { role: 'assistant', content: result.finalText },
        boardChanged: result.boardChanged,
        ...(result.boardChanged ? { board: session.doc } : {}),
        actions: session.actions,
        usage: result.usage,
        balanceAfter: result.usage.balanceAfter,
        finishReason: result.stopReason || (result.error ? 'error' : 'stop')
      })
      sse.end()
    }
  } catch (e) {
    const clientGone = res.writableEnded || res.destroyed
    if (sse) {
      if (!clientGone) {
        const message = e instanceof ApiError ? e.detail : e instanceof Error ? e.message : String(e)
        sse.send('error', { code: e instanceof ApiError ? e.code || 'BAD_REQUEST' : 'INTERNAL_ERROR', message, retryable: false })
        sse.end()
      }
      if (runId) {
        execute("UPDATE mh_agent_runs SET status = 'error', finished_at = ?, error = ? WHERE run_id = ?", [
          nowUtcSql(),
          (e instanceof Error ? e.message : String(e)).slice(0, 500),
          runId
        ]).catch(() => undefined)
      }
      return
    }
    next(e)
  }
})

export default router
