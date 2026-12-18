// 用途：解析可写数据目录：MINIHUB_DATA_DIR → userData → exe 同级 data（带写入测试），供其它模块存取数据。
import { app } from 'electron'
import { mkdirSync, writeFileSync } from 'fs'
import { dirname, join } from 'path'

let cached: string | null = null

export function dataDir(): string {
  if (cached) return cached
  const candidates: string[] = []
  if (process.env.MINIHUB_DATA_DIR) candidates.push(process.env.MINIHUB_DATA_DIR)
  candidates.push(app.getPath('userData'))
  if (!app.isPackaged) candidates.push(join(app.getAppPath(), 'data'))
  candidates.push(join(dirname(app.getPath('exe')), 'data'))
  for (const c of candidates) {
    try {
      mkdirSync(c, { recursive: true })
      writeFileSync(join(c, '.write-test'), '')
      cached = c
      return c
    } catch {
      /* try next */
    }
  }
  cached = candidates[0]
  return cached
}