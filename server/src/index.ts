// 用途：服务入口：数据库迁移、启动 Express、优雅关闭。
import { createApp } from './app.js'
import { config } from './config/env.js'
import { closePool } from './db/pool.js'
import { runMigrations } from './db/migrate.js'

async function main(): Promise<void> {
  if (config.dbConfigured) {
    try {
      await runMigrations()
    } catch (e) {
      console.error('[startup] 数据库迁移失败（服务仍将启动，数据接口会返回错误）:', e)
    }
  } else {
    console.warn('[startup] 未配置 DB_HOST/DB_USER，账号与项目接口不可用')
  }

  const app = createApp()
  const server = app.listen(config.port, '0.0.0.0', () => {
    console.log(
      `Minihub server (TypeScript/Express + pi-agent-core) listening on :${config.port} | upstream=${config.upstreamBase} model=${config.upstreamModel} key=${config.upstreamKey ? 'yes' : 'no'}`
    )
  })

  let closing = false
  const shutdown = async (signalName: string): Promise<void> => {
    if (closing) return
    closing = true
    console.log(`[shutdown] ${signalName} received, closing server...`)
    server.close(() => {
      void closePool().finally(() => process.exit(0))
    })
    setTimeout(() => process.exit(0), 5_000).unref()
  }
  process.on('SIGINT', () => void shutdown('SIGINT'))
  process.on('SIGTERM', () => void shutdown('SIGTERM'))
}

main().catch((e) => {
  console.error('[startup] fatal:', e)
  process.exit(1)
})
