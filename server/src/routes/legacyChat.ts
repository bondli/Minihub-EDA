// 用途：旧版 OpenAI 兼容 /v1/chat/completions 桥接（供现有客户端与第三方兼容调用），带积分扣费。
// 新客户端与服务端工具循环请使用 /v1/agent/run。
import { Router } from 'express'
import { config } from '../config/env.js'
import { ApiError } from '../errors.js'
import { requireUser, uidOf } from '../middleware/auth.js'
import { createRateLimiter } from '../middleware/rateLimit.js'
import { chargeTokens, estimatePromptTokens, estimateTokensChars, getPointsMe } from '../services/pointsService.js'
import { charLen } from '../db/pool.js'

const router = Router()
const limiter = createRateLimiter(config.rateLimitPerMin).middleware

// 服务端托管模型封存：不触达上游模型、不读写积分；Agent 只允许用户在客户端配置自己的模型直连
function rejectHostedModel(): void {
  throw new ApiError(503, '内置托管模型已停用，请在 Agent 设置中配置你自己的模型', 'AGENT_HOSTED_MODEL_DISABLED')
}

function modelFor(name: unknown): string {
  if (!name || name === 'minihub-agent' || name === 'minihub') return config.upstreamModel
  return String(name)
}

router.post('/v1/chat/completions', limiter, requireUser, async (req, res, next) => {
  try {
    rejectHostedModel()
    const uid = uidOf(req)
    if (!config.upstreamKey) throw new ApiError(503, 'server 未配置 UPSTREAM_API_KEY 环境变量')
    const rawBody = req.body
    if (!rawBody || typeof rawBody !== 'object' || Array.isArray(rawBody)) throw new ApiError(400, 'invalid body')
    const body = rawBody as Record<string, unknown>

    const me = await getPointsMe(uid)
    if (Number(me.balance || 0) <= 0) {
      throw new ApiError(402, '积分不足，请在「我的 → 积分」签到或充值，或开启自定义模型（不扣积分）')
    }

    body.model = modelFor(body.model)
    const billedModel = String(body.model || 'minihub-agent')
    const messagesSnapshot = body.messages || []
    const wantStream = Boolean(body.stream)
    body.stream = wantStream
    if (body.temperature === undefined) body.temperature = 0.2
    const headers: Record<string, string> = {
      Authorization: 'Bearer ' + config.upstreamKey,
      'Content-Type': 'application/json'
    }
    const url = config.upstreamBase + '/chat/completions'

    if (wantStream) {
      const so = body.stream_options && typeof body.stream_options === 'object' && !Array.isArray(body.stream_options) ? (body.stream_options as Record<string, unknown>) : {}
      so.include_usage = true
      body.stream_options = so

      res.status(200)
      res.setHeader('Content-Type', 'text/event-stream; charset=utf-8')
      res.setHeader('Cache-Control', 'no-cache')
      res.setHeader('X-Accel-Buffering', 'no')
      res.flushHeaders?.()

      const controller = new AbortController()
      const timeout = setTimeout(() => controller.abort('timeout'), 300_000)
      res.on('close', () => {
        if (!res.writableEnded && !controller.signal.aborted) controller.abort('client')
      })

      const usage = { prompt: 0, completion: 0 }
      let gotUsage = false
      let contentChars = 0
      let buf = ''
      const decoder = new TextDecoder('utf-8')

      const processLine = (line: string): void => {
        const t = line.trim()
        if (!t.startsWith('data:')) return
        const payloadTxt = t.slice(5).trim()
        if (!payloadTxt || payloadTxt === '[DONE]') return
        try {
          const j = JSON.parse(payloadTxt) as Record<string, any>
          const u = j?.usage
          if (u && typeof u === 'object') {
            usage.prompt = Number(u.prompt_tokens ?? u.input_tokens ?? 0) || 0
            usage.completion = Number(u.completion_tokens ?? u.output_tokens ?? 0) || 0
            gotUsage = true
          }
          const choices = j?.choices
          if (Array.isArray(choices) && choices[0] && typeof choices[0] === 'object') {
            const delta = choices[0].delta
            if (delta && typeof delta.content === 'string') contentChars += charLen(delta.content)
          }
        } catch {
          /* ignore malformed line */
        }
      }

      try {
        let upstream: Response
        try {
          upstream = await fetch(url, { method: 'POST', headers, body: JSON.stringify(body), signal: controller.signal })
        } catch (e) {
          const msg = e instanceof Error ? e.message : String(e)
          res.write('data: ' + JSON.stringify({ error: { message: 'upstream error: ' + msg.slice(0, 300), type: 'upstream_error' } }) + '\n\n')
          res.write('data: [DONE]\n\n')
          res.end()
          return
        }

        if (upstream.status !== 200) {
          const txt = await upstream.text().catch(() => '')
          let payload: unknown
          try {
            payload = JSON.parse(txt)
          } catch {
            payload = { error: { message: txt.slice(0, 300), type: 'upstream_error' } }
          }
          res.write('data: ' + JSON.stringify(payload) + '\n\n')
          res.write('data: [DONE]\n\n')
          res.end()
          return
        }

        const reader = upstream.body?.getReader()
        if (!reader) {
          res.write('data: ' + JSON.stringify({ error: { message: 'upstream returned empty stream', type: 'upstream_error' } }) + '\n\n')
          res.write('data: [DONE]\n\n')
          res.end()
          return
        }
        while (true) {
          const { done, value } = await reader.read()
          if (done) break
          if (!value || !value.length) continue
          try {
            buf += decoder.decode(value, { stream: true })
            const lines = buf.split('\n')
            buf = lines.pop() || ''
            for (const line of lines) processLine(line)
          } catch {
            /* parsing errors must not break proxying */
          }
          if (!res.writableEnded) res.write(Buffer.from(value))
        }
        try {
          buf += decoder.decode()
          for (const line of buf.split('\n')) processLine(line)
        } catch {
          /* ignore */
        }
        if (!res.writableEnded) res.end()
      } catch (e) {
        if (!res.writableEnded) {
          const msg = e instanceof Error ? e.message : String(e)
          try {
            res.write('data: ' + JSON.stringify({ error: { message: 'upstream error: ' + msg.slice(0, 300), type: 'upstream_error' } }) + '\n\n')
            res.write('data: [DONE]\n\n')
          } catch {
            /* client gone */
          }
          res.end()
        }
      } finally {
        clearTimeout(timeout)
        try {
          if (!gotUsage || (usage.prompt === 0 && usage.completion === 0)) {
            if (!usage.prompt) usage.prompt = estimatePromptTokens(messagesSnapshot)
            if (!usage.completion && contentChars > 0) usage.completion = Math.max(1, estimateTokensChars(contentChars))
          }
          await chargeTokens({ uid, model: billedModel, promptTokens: usage.prompt, completionTokens: usage.completion })
        } catch (e) {
          console.error('[legacy:chat] points charge failed:', e)
        }
      }
      return
    }

    // 非流式
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort('timeout'), 120_000)
    let r: Response
    try {
      r = await fetch(url, { method: 'POST', headers, body: JSON.stringify(body), signal: controller.signal })
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      throw new ApiError(502, 'upstream error: ' + msg.slice(0, 200))
    } finally {
      clearTimeout(timeout)
    }
    const rawText = await r.text()
    if (r.status !== 200) {
      let payload: unknown
      try {
        payload = JSON.parse(rawText)
      } catch {
        payload = { error: { message: rawText.slice(0, 300), type: 'upstream_error' } }
      }
      res.status(r.status).json(payload)
      return
    }
    let data: any
    try {
      data = JSON.parse(rawText)
    } catch {
      throw new ApiError(502, 'upstream error: invalid json')
    }
    try {
      const u = data && typeof data === 'object' ? data.usage : null
      let pt = Number(u?.prompt_tokens ?? u?.input_tokens ?? 0) || 0
      let ct = Number(u?.completion_tokens ?? u?.output_tokens ?? 0) || 0
      if (!pt && !ct) {
        pt = estimatePromptTokens(messagesSnapshot)
        ct = estimateTokensChars(charLen(rawText))
      }
      await chargeTokens({ uid, model: billedModel, promptTokens: pt, completionTokens: ct })
    } catch (e) {
      console.error('[legacy:chat] points charge failed:', e)
    }
    res.json(data)
  } catch (e) {
    next(e)
  }
})

export default router
