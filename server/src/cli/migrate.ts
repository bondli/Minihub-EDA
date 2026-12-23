// 用途：命令行执行数据库迁移（npm run migrate）。
import { runMigrations } from '../db/migrate.js'
import { closePool } from '../db/pool.js'

runMigrations()
  .then(async () => {
    console.log('[migrate] done')
    await closePool()
    process.exit(0)
  })
  .catch(async (e) => {
    console.error('[migrate] failed:', e)
    await closePool().catch(() => undefined)
    process.exit(1)
  })
