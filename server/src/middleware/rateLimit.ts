// 用途：按 IP 的滑动窗口限流（与 Python 版行为一致：RATE_LIMIT_PER_MIN=0 时不限）。
import type { NextFunction, Request, Response } from 'express'
import { ApiError } from '../errors.js'

interface Limiter {
  middleware: (req: Request, res: Response, next: NextFunction) => void
}

export function createRateLimiter(limitPerMin: number, keyPrefix = ''): Limiter {
  const hits = new Map<string, number[]>()
  return {
    middleware(req, res, next) {
      if (limitPerMin <= 0) {
        next()
        return
      }
      const ip = req.ip || req.socket.remoteAddress || 'unknown'
      const key = keyPrefix + ip
      const now = Date.now()
      const arr = hits.get(key) || []
      const cutoff = now - 60_000
      let start = 0
      while (start < arr.length && arr[start] <= cutoff) start++
      const recent = start > 0 ? arr.slice(start) : arr
      if (recent.length >= limitPerMin) {
        hits.set(key, recent)
        next(new ApiError(429, 'rate limit exceeded'))
        return
      }
      recent.push(now)
      hits.set(key, recent)
      // 偶尔清理过期 key，避免长时间运行内存增长
      if (hits.size > 10_000) {
        for (const [k, v] of hits) {
          if (!v.length || v[v.length - 1] <= cutoff) hits.delete(k)
        }
      }
      next()
    }
  }
}
