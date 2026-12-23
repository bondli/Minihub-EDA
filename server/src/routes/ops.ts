// 用途：运维接口（health / root / models / app-update / admin upload）。
import fs from 'node:fs'
import fsp from 'node:fs/promises'
import path from 'node:path'
import { timingSafeEqual } from 'node:crypto'
import { Router, type Request, type RequestHandler, type Response } from 'express'
import { config } from '../config/env.js'
import { ApiError } from '../errors.js'

const router = Router()

router.get('/', (_req, res) => {
  res.json({
    name: 'Minihub Agent Server',
    runtime: 'typescript-express',
    usage: 'POST /v1/agent/run, POST /v1/chat/completions (OpenAI compatible), POST /v1/auth/register|login, GET /v1/auth/me',
    health: '/health'
  })
})

router.get('/health', (_req, res) => {
  res.json({
    ok: true,
    upstream: config.upstreamBase,
    model: config.upstreamModel,
    upstream_key_configured: Boolean(config.upstreamKey),
    server_auth: false,
    client_token_configured: false,
    rate_limit_per_min: config.rateLimitPerMin,
    db_configured: config.dbConfigured,
    points_tokens_per_point: config.tokensPerPoint,
    agent_runtime: 'pi-agent-core',
    agent_max_turns: config.agentMaxTurns
  })
})

router.get('/v1/models', (_req, res) => {
  res.json({
    object: 'list',
    data: [
      { id: 'minihub-agent', object: 'model', owned_by: 'minihub' },
      { id: config.upstreamModel, object: 'model', owned_by: 'upstream' }
    ]
  })
})

router.get('/v1/app-update', async (_req, res, next) => {
  try {
    const file = path.join(config.updateDir, 'app-update.json')
    let data: unknown
    try {
      const raw = await fsp.readFile(file, 'utf8')
      data = JSON.parse(raw)
    } catch {
      throw new ApiError(404, '尚未发布更新信息')
    }
    if (data && typeof data === 'object' && !Array.isArray(data)) {
      const obj = data as Record<string, unknown>
      if (!obj.url) obj.url = 'https://github.com/bondli/Minihub-EDA/releases'
      if (Array.isArray(obj.assets)) {
        for (const a of obj.assets) {
          if (a && typeof a === 'object') {
            const asset = a as Record<string, unknown>
            if (asset.file && !asset.url) asset.url = config.publicBase + '/releases/' + String(asset.file)
          }
        }
      }
    }
    res.json(data)
  } catch (e) {
    next(e)
  }
})

function safeEqual(a: string, b: string): boolean {
  const ba = Buffer.from(a)
  const bb = Buffer.from(b)
  if (ba.length !== bb.length) return false
  return timingSafeEqual(ba, bb)
}

/** 原始请求体流式上传（不经过 JSON parser，挂在 express.json 之前）。 */
export const adminUploadHandler: RequestHandler = async (req: Request, res: Response, next) => {
  try {
    if (!config.uploadToken) throw new ApiError(503, '未配置 UPLOAD_TOKEN')
    const header = String(req.headers['x-upload-token'] || '')
    if (!safeEqual(header, config.uploadToken)) throw new ApiError(403, 'upload token invalid')
    const rawName = String((req.query.name as string | undefined) || '')
    const fn = path.basename(rawName)
    if (!fn || !/^[A-Za-z0-9._-]{1,120}$/.test(fn)) throw new ApiError(400, 'bad file name')
    await fsp.mkdir(config.updateDir, { recursive: true })
    const tmp = path.join(config.updateDir, '.' + fn + '.part')
    const maxBytes = 400 * 1024 * 1024
    let total = 0
    try {
      await new Promise<void>((resolve, reject) => {
        const ws = fs.createWriteStream(tmp)
        let failed = false
        const fail = (e: unknown): void => {
          if (failed) return
          failed = true
          ws.destroy()
          reject(e)
        }
        ws.on('error', fail)
        ws.on('finish', () => {
          if (!failed) resolve()
        })
        req.on('data', (chunk: Buffer) => {
          if (failed) return
          total += chunk.length
          if (total > maxBytes) {
            fail(new ApiError(413, 'file too large'))
            req.resume()
            return
          }
          if (!ws.write(chunk)) {
            req.pause()
            ws.once('drain', () => req.resume())
          }
        })
        req.on('end', () => {
          if (!failed) ws.end()
        })
        req.on('error', fail)
        req.on('aborted', () => fail(new ApiError(400, 'upload aborted')))
      })
      await fsp.rename(tmp, path.join(config.updateDir, fn))
    } finally {
      await fsp.rm(tmp, { force: true }).catch(() => undefined)
    }
    res.json({ ok: true, name: fn, size: total })
  } catch (e) {
    next(e)
  }
}

export default router
