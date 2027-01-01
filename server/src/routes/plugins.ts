// 用途：插件生态路由（/v1/plugins）：市场、我的插件、详情、下载、上传、修改介绍、发布新版本、删除。全部需要登录。
import { Router } from 'express'
import { ApiError } from '../errors.js'
import { requireUser, uidOf } from '../middleware/auth.js'
import { createRateLimiter } from '../middleware/rateLimit.js'
import {
  decodePluginZip,
  downloadPlugin,
  getPluginDetail,
  listMarketPlugins,
  listMyPlugins,
  patchPlugin,
  publishPluginVersion,
  removePlugin,
  uploadPlugin,
  type PluginPatchInput,
  type PluginUploadInput
} from '../domain/plugins/store.js'

const router = Router()
router.use(requireUser)
// 按 IP 限流：插件接口包含上传/下载，统一给一个宽松窗口，防止异常刷接口
router.use(createRateLimiter(300, 'plugins:').middleware)

function bodyOf(req: { body?: unknown }): Record<string, unknown> {
  return req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? (req.body as Record<string, unknown>) : {}
}

// 插件市场（公开插件）
router.get('/market', async (req, res, next) => {
  try {
    const q = typeof req.query.q === 'string' ? req.query.q : ''
    const category = typeof req.query.category === 'string' ? req.query.category : ''
    const sort = typeof req.query.sort === 'string' ? req.query.sort : 'updated'
    const plugins = await listMarketPlugins(uidOf(req), q, category, sort)
    res.json({ plugins })
  } catch (e) {
    next(e)
  }
})

// 我的云端插件（含私有）
router.get('/mine', async (req, res, next) => {
  try {
    const plugins = await listMyPlugins(uidOf(req))
    res.json({ plugins })
  } catch (e) {
    next(e)
  }
})

// 下载插件（返回 zip base64 + 清单 + 可见性；下载计数 +1）
router.get('/:id/download', async (req, res, next) => {
  try {
    const out = await downloadPlugin(uidOf(req), req.params.id)
    res.json(out)
  } catch (e) {
    next(e)
  }
})

// 插件详情（含 manifest、readme、版本历史）
router.get('/:id', async (req, res, next) => {
  try {
    const plugin = await getPluginDetail(uidOf(req), req.params.id)
    res.json(plugin)
  } catch (e) {
    next(e)
  }
})

// 上传插件（同一用户同一插件 ID 覆盖更新）
router.post('/', async (req, res, next) => {
  try {
    const b = bodyOf(req)
    const input: PluginUploadInput = {
      zip: decodePluginZip(b.zip),
      visibility: b.visibility,
      name: b.name,
      version: b.version,
      description: b.description,
      category: b.category,
      tags: b.tags,
      readme: b.readme,
      homepage: b.homepage,
      changelog: b.changelog
    }
    const out = await uploadPlugin(uidOf(req), input)
    res.json(out)
  } catch (e) {
    next(e)
  }
})

// 修改插件介绍 / 可见性（仅作者）
router.patch('/:id', async (req, res, next) => {
  try {
    const b = bodyOf(req)
    const patch: PluginPatchInput = {
      name: b.name,
      description: b.description,
      category: b.category,
      tags: b.tags,
      readme: b.readme,
      homepage: b.homepage,
      visibility: b.visibility
    }
    const out = await patchPlugin(uidOf(req), req.params.id, patch)
    res.json(out)
  } catch (e) {
    next(e)
  }
})

// 发布新版本（仅作者；版本号严格大于当前版本；插件 ID 必须一致）
router.post('/:id/versions', async (req, res, next) => {
  try {
    const b = bodyOf(req)
    const out = await publishPluginVersion(uidOf(req), req.params.id, {
      zip: decodePluginZip(b.zip),
      changelog: b.changelog,
      version: b.version
    })
    res.json(out)
  } catch (e) {
    next(e)
  }
})

// 删除云端插件（仅作者）
router.delete('/:id', async (req, res, next) => {
  try {
    await removePlugin(uidOf(req), req.params.id)
    res.json({ ok: true })
  } catch (e) {
    next(e)
  }
})

// 占位：防止未使用的 ApiError 导入在严格模式下报错（路由里错误统一由 store 抛出）
void ApiError

export default router
