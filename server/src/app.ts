// 用途：Express 应用组装（中间件、原始上传、JSON 解析、路由挂载、统一错误处理）。
import express from 'express'
import cors from 'cors'
import helmet from 'helmet'
import pino from 'pino'
import { pinoHttp } from 'pino-http'
import { config } from './config/env.js'
import { ApiError, errorHandler } from './errors.js'
import authRouter from './routes/auth.js'
import pointsRouter from './routes/points.js'
import projectsRouter from './routes/projects.js'
import chatsRouter from './routes/chats.js'
import showcaseRouter from './routes/showcase.js'
import libraryRouter from './routes/library.js'
import agentRouter from './routes/agent.js'
import legacyChatRouter from './routes/legacyChat.js'
import opsRouter, { adminUploadHandler } from './routes/ops.js'
import payPageRouter from './routes/payPage.js'

export function createApp() {
  const app = express()
  app.disable('x-powered-by')

  const logger = pino({
    level: config.logLevel,
    redact: {
      paths: ['req.headers.authorization', 'req.headers["x-upload-token"]', 'res.headers["set-cookie"]'],
      censor: '[redacted]'
    }
  })
  app.use(
    pinoHttp({
      logger,
      autoLogging: { ignore: (req: any) => req.url === '/health' || req.url === '/v1/points/me' }
    })
  )

  app.use(helmet())
  const allowed = config.corsOrigins
  app.use(
    cors({
      origin: (origin, cb) => {
        if (!origin || allowed.includes('*') || allowed.includes(origin)) cb(null, true)
        else cb(null, false)
      },
      credentials: false
    })
  )

  // 上传接口必须挂在 express.json 之前，保持原始流
  app.post('/v1/admin/upload', adminUploadHandler)

  app.use(express.json({ limit: '32mb' }))

  // 积分系统封存中：所有积分相关入口（积分接口、支付页、广场激励）在路由前统一拦截，不读写账本
  const pointsSealed = (_req: express.Request, _res: express.Response, next: express.NextFunction): void => {
    next(new ApiError(403, '积分系统正在开发中，敬请期待', 'POINTS_UNDER_DEVELOPMENT'))
  }
  app.use('/v1/points', pointsSealed)
  app.use('/pay', pointsSealed)

  // Agent 已停用：内置托管模型与自定义模型都不再提供，不触达上游模型、与积分无关
  const agentDisabled = (_req: express.Request, _res: express.Response, next: express.NextFunction): void => {
    next(new ApiError(503, 'Agent 功能已停用', 'AGENT_DISABLED'))
  }
  app.use('/v1/agent', agentDisabled)
  app.use('/v1/chat/completions', agentDisabled)

  app.use('/v1/auth', authRouter)
  app.use('/v1/points', pointsRouter)
  app.use('/v1/projects', projectsRouter)
  app.use('/v1/chats', chatsRouter)
  app.use('/v1/showcase', showcaseRouter)
  app.use('/v1/library', libraryRouter)
  app.use('/v1/agent', agentRouter)
  app.use(legacyChatRouter)
  app.use(opsRouter)
  app.use(payPageRouter)

  app.use((_req, res) => {
    res.status(404).json({ detail: 'Not Found' })
  })
  app.use(errorHandler)
  return app
}
