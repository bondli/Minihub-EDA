// 用途：SSE 写入封装（事件格式、心跳、客户端断开检测）。
import type { Response } from 'express'

export class SseStream {
  private res: Response
  private closed = false
  private heartbeat: NodeJS.Timeout | null = null

  constructor(res: Response) {
    this.res = res
    res.status(200)
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8')
    res.setHeader('Cache-Control', 'no-cache, no-transform')
    res.setHeader('Connection', 'keep-alive')
    res.setHeader('X-Accel-Buffering', 'no')
    res.flushHeaders?.()
    this.heartbeat = setInterval(() => {
      if (!this.closed) {
        try {
          res.write(': ping\n\n')
        } catch {
          this.closed = true
        }
      }
    }, 15_000)
  }

  get isClosed(): boolean {
    return this.closed || this.res.writableEnded
  }

  send(event: string, data: unknown): void {
    if (this.isClosed) return
    try {
      this.res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)
    } catch {
      this.closed = true
    }
  }

  end(): void {
    if (this.heartbeat) {
      clearInterval(this.heartbeat)
      this.heartbeat = null
    }
    if (!this.closed && !this.res.writableEnded) {
      try {
        this.res.end()
      } catch {
        /* ignore */
      }
    }
    this.closed = true
  }
}
