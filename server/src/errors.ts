// 用途：统一业务错误与 Express 错误处理。
import type { NextFunction, Request, Response } from 'express'
import { ZodError } from 'zod'

export class ApiError extends Error {
  status: number
  detail: string
  code?: string
  extra?: Record<string, unknown>

  constructor(status: number, detail: string, code?: string, extra?: Record<string, unknown>) {
    super(detail)
    this.name = 'ApiError'
    this.status = status
    this.detail = detail
    this.code = code
    this.extra = extra
  }
}

export function badRequest(detail: string, code?: string): ApiError {
  return new ApiError(400, detail, code)
}

export function notFound(detail: string, code?: string): ApiError {
  return new ApiError(404, detail, code)
}

export function errorHandler(err: unknown, req: Request, res: Response, _next: NextFunction): void {
  if (res.headersSent) {
    if (!res.writableEnded) res.end()
    return
  }
  const reqId = (req as Request & { id?: string }).id
  if (err instanceof ApiError) {
    res.status(err.status).json({ detail: err.detail, ...(err.code ? { code: err.code } : {}), ...(err.extra || {}) })
    return
  }
  if (err instanceof ZodError) {
    const detail = err.issues.map((i) => `${i.path.join('.') || 'body'}: ${i.message}`).join('; ')
    res.status(400).json({ detail: detail || 'invalid request' })
    return
  }
  const e = err as { type?: string; status?: number; message?: string }
  if (e?.type === 'entity.parse.failed') {
    res.status(400).json({ detail: 'invalid json' })
    return
  }
  if (e?.type === 'entity.too.large') {
    res.status(413).json({ detail: 'request body too large' })
    return
  }
  if (typeof e?.status === 'number' && e.status >= 400 && e.status < 500) {
    res.status(e.status).json({ detail: e.message || 'request error' })
    return
  }
  console.error('[server:error]', reqId || '', err)
  res.status(500).json({ detail: '服务器内部错误' })
}
