// 用途：云端项目接口（项目列表/新建/board/sch/重命名/删除 + 多人协作：开关、团队码、加入、成员权限）。
import { randomBytes } from 'node:crypto'
import { Router } from 'express'
import type { PoolConnection, RowDataPacket } from 'mysql2/promise'
import { charLen, connQuery, execute, nowUtcSql, parseJsonSafe, query, sqlDateToMs, withTransaction } from '../db/pool.js'
import { config } from '../config/env.js'
import { ApiError } from '../errors.js'
import { requireUser, uidOf } from '../middleware/auth.js'
import { createRateLimiter } from '../middleware/rateLimit.js'
import { defaultPcb, defaultSch } from '../domain/pcb/geo.js'

const router = Router()
const limiter = createRateLimiter(config.rateLimitPerMin).middleware
router.use(requireUser)

type Role = 'owner' | 'edit' | 'read'

function sliceChars(s: string, max: number): string {
  return [...s].slice(0, max).join('')
}

function projectOut(r: RowDataPacket, uid: number): Record<string, unknown> {
  const stats = parseJsonSafe<Record<string, unknown> | null>(r.stats, null)
  const preview = parseJsonSafe<Record<string, unknown> | null>(r.preview, null)
  const ownerId = Number(r.owner_id ?? r.user_id)
  const role: Role = ownerId === uid ? 'owner' : r.my_role === 'read' ? 'read' : 'edit'
  return {
    id: String(r.pid),
    name: String(r.name),
    updatedAt: sqlDateToMs(r.updated_at),
    stats: stats || { footprints: 0, traces: 0, vias: 0, copper: 0, outline: 0 },
    preview: preview || { outline: [], parts: [] },
    role,
    collab: Boolean(Number(r.collab || 0)),
    // 团队码只给所有者：成员的项目界面不展示团队码
    teamCode: role === 'owner' && r.team_code ? String(r.team_code) : null,
    ownerId,
    ownerName: r.owner_name ? String(r.owner_name) : undefined,
    memberCount: 1 + Number(r.member_count || 0)
  }
}

/** 当前用户对某项目的权限：所有者 owner / 协作成员 edit|read / 无权限 null */
async function accessOf(uid: number, pid: string): Promise<{ row: RowDataPacket; role: Role } | null> {
  const rows = await query<RowDataPacket[]>(
    "SELECT p.*, (SELECT m.role FROM mh_project_members m WHERE m.pid = p.pid AND m.user_id = ?) AS member_role FROM mh_projects p WHERE p.pid = ? LIMIT 1",
    [uid, pid]
  )
  return resolveAccess(rows[0], uid)
}

async function accessOnConn(conn: PoolConnection, uid: number, pid: string): Promise<{ row: RowDataPacket; role: Role } | null> {
  const rows = await connQuery<RowDataPacket[]>(
    conn,
    'SELECT p.*, (SELECT m.role FROM mh_project_members m WHERE m.pid = p.pid AND m.user_id = ?) AS member_role FROM mh_projects p WHERE p.pid = ? LIMIT 1',
    [uid, pid]
  )
  return resolveAccess(rows[0], uid)
}

function resolveAccess(row: RowDataPacket | undefined, uid: number): { row: RowDataPacket; role: Role } | null {
  if (!row) return null
  if (Number(row.user_id) === uid) return { row, role: 'owner' }
  if (Number(row.collab || 0) === 1 && row.member_role) return { row, role: row.member_role === 'read' ? 'read' : 'edit' }
  return null
}

async function collabInfo(pid: string): Promise<Record<string, unknown> | null> {
  const rows = await query<RowDataPacket[]>(
    'SELECT p.pid, p.name, p.collab, p.team_code, p.user_id AS owner_id, u.username AS owner_name FROM mh_projects p LEFT JOIN mh_users u ON u.id = p.user_id WHERE p.pid = ? LIMIT 1',
    [pid]
  )
  const p = rows[0]
  if (!p) return null
  const ms = await query<RowDataPacket[]>(
    'SELECT m.user_id, m.role, m.joined_at, u.username FROM mh_project_members m LEFT JOIN mh_users u ON u.id = m.user_id WHERE m.pid = ? ORDER BY m.joined_at ASC',
    [pid]
  )
  const members: { userId: number; name: string; role: Role; joinedAt: number | null }[] = [
    { userId: Number(p.owner_id), name: String(p.owner_name || '我'), role: 'owner', joinedAt: null }
  ]
  for (const m of ms) {
    members.push({ userId: Number(m.user_id), name: String(m.username || m.user_id), role: m.role === 'read' ? 'read' : 'edit', joinedAt: sqlDateToMs(m.joined_at) })
  }
  return {
    id: String(p.pid),
    name: String(p.name),
    collab: Number(p.collab || 0) === 1,
    teamCode: p.team_code ? String(p.team_code) : null,
    ownerId: Number(p.owner_id),
    ownerName: String(p.owner_name || ''),
    members
  }
}

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
function genTeamCode(): string {
  let s = ''
  for (let i = 0; i < 8; i++) s += CODE_CHARS[randomBytes(1)[0] % CODE_CHARS.length]
  return s
}
function normalizeCode(v: unknown): string {
  return String(v || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 16)
}

router.get('/', async (req, res, next) => {
  try {
    const uid = uidOf(req)
    const rows = await query<RowDataPacket[]>(
      `SELECT p.pid, p.name, p.stats, p.preview, p.updated_at, p.collab, p.team_code, p.user_id AS owner_id, u.username AS owner_name,
         (SELECT COUNT(*) FROM mh_project_members m WHERE m.pid = p.pid) AS member_count, m.role AS my_role
       FROM mh_projects p
       LEFT JOIN mh_users u ON u.id = p.user_id
       LEFT JOIN mh_project_members m ON m.pid = p.pid AND m.user_id = ?
       WHERE p.user_id = ? OR (p.collab = 1 AND m.user_id IS NOT NULL)
       ORDER BY p.updated_at DESC LIMIT 500`,
      [uid, uid]
    )
    res.json({ projects: rows.map((r) => projectOut(r, uid)) })
  } catch (e) {
    next(e)
  }
})

router.post('/', limiter, async (req, res, next) => {
  try {
    const uid = uidOf(req)
    const body = (req.body || {}) as Record<string, unknown>
    const rawName = String(body.name || '未命名项目').trim() || '未命名项目'
    const name = sliceChars(rawName, 120)
    const pid = 'p-' + randomBytes(6).toString('hex')
    const now = nowUtcSql()
    await withTransaction(async (conn) => {
      const dup = await connQuery<RowDataPacket[]>(conn, 'SELECT 1 FROM mh_projects WHERE user_id = ? AND name = ? LIMIT 1', [uid, name])
      if (dup[0]) throw new ApiError(409, `已有同名项目「${name}」，请换个名字`)
      try {
        await conn.query(
          'INSERT INTO mh_projects (user_id, pid, name, board, sch, stats, preview, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?)',
          [uid, pid, name, JSON.stringify(defaultPcb(name)), JSON.stringify(defaultSch(name)), null, null, now, now]
        )
      } catch (e) {
        if ((e as { code?: string }).code === 'ER_DUP_ENTRY') throw new ApiError(409, `已有同名项目「${name}」，请换个名字`)
        throw e
      }
    })
    res.json({ id: pid })
  } catch (e) {
    next(e)
  }
})

// 用团队码加入多人项目（成功后该项目出现在成员的项目列表里）
router.post('/join', limiter, async (req, res, next) => {
  try {
    const uid = uidOf(req)
    const body = (req.body || {}) as Record<string, unknown>
    const code = normalizeCode(body.code)
    if (!code) throw new ApiError(400, '请输入团队码')
    const rows = await query<RowDataPacket[]>('SELECT pid, user_id, name FROM mh_projects WHERE team_code = ? AND collab = 1 LIMIT 1', [code])
    const p = rows[0]
    if (!p) throw new ApiError(404, '团队码无效，或该项目已关闭多人协作')
    const pid = String(p.pid)
    if (Number(p.user_id) === uid) return res.json({ id: pid, name: String(p.name), role: 'owner' })
    const ex = await query<RowDataPacket[]>('SELECT role FROM mh_project_members WHERE pid = ? AND user_id = ? LIMIT 1', [pid, uid])
    if (ex[0]) return res.json({ id: pid, name: String(p.name), role: ex[0].role === 'read' ? 'read' : 'edit' })
    // 新加入的成员默认只读，所有者可在成员列表里再授予「可编辑」
    await execute('INSERT INTO mh_project_members (pid, user_id, role, joined_at) VALUES (?,?,?,?)', [pid, uid, 'read', nowUtcSql()])
    res.json({ id: pid, name: String(p.name), role: 'read' })
  } catch (e) {
    next(e)
  }
})

// 协作信息：开关、团队码、成员列表（所有者或成员可看）
router.get('/:pid/collab', async (req, res, next) => {
  try {
    const uid = uidOf(req)
    const pid = String(req.params.pid)
    const acc = await accessOf(uid, pid)
    if (!acc) throw new ApiError(404, '项目不存在')
    const info = await collabInfo(pid)
    if (!info) throw new ApiError(404, '项目不存在')
    // 非所有者不下发团队码
    res.json({ ...info, teamCode: acc.role === 'owner' ? info.teamCode : null, myRole: acc.role })
  } catch (e) {
    next(e)
  }
})

// 转为多人开发 / 转回私有（仅所有者）
router.post('/:pid/collab', async (req, res, next) => {
  try {
    const uid = uidOf(req)
    const pid = String(req.params.pid)
    const acc = await accessOf(uid, pid)
    if (!acc) throw new ApiError(404, '项目不存在')
    if (acc.role !== 'owner') throw new ApiError(403, '只有项目所有者可以切换协作状态')
    const body = (req.body || {}) as Record<string, unknown>
    const enabled = body.enabled !== false
    if (enabled) {
      let code = acc.row.team_code ? String(acc.row.team_code) : ''
      if (!code) {
        for (let i = 0; i < 6; i++) {
          const c = genTeamCode()
          const hit = await query<RowDataPacket[]>('SELECT 1 FROM mh_projects WHERE team_code = ? AND pid <> ? LIMIT 1', [c, pid])
          if (!hit[0]) { code = c; break }
        }
        if (!code) throw new ApiError(500, '生成团队码失败，请重试')
      }
      await execute('UPDATE mh_projects SET collab = 1, team_code = ? WHERE pid = ?', [code, pid])
    } else {
      await withTransaction(async (conn) => {
        await conn.query('DELETE FROM mh_project_members WHERE pid = ?', [pid])
        await conn.query('UPDATE mh_projects SET collab = 0, team_code = NULL WHERE pid = ?', [pid])
      })
    }
    const info = await collabInfo(pid)
    res.json({ ...info, myRole: 'owner' as Role })
  } catch (e) {
    next(e)
  }
})

// 修改成员权限：edit（可编辑）/ read（只读）；仅所有者
router.patch('/:pid/members/:userId', async (req, res, next) => {
  try {
    const uid = uidOf(req)
    const pid = String(req.params.pid)
    const target = Number(req.params.userId)
    if (!Number.isInteger(target) || target <= 0) throw new ApiError(400, '成员无效')
    const acc = await accessOf(uid, pid)
    if (!acc) throw new ApiError(404, '项目不存在')
    if (acc.role !== 'owner') throw new ApiError(403, '只有项目所有者可以调整成员权限')
    if (Number(acc.row.user_id) === target) throw new ApiError(400, '不能修改所有者的权限')
    const body = (req.body || {}) as Record<string, unknown>
    const role = body.role === 'read' ? 'read' : 'edit'
    const r = await execute('UPDATE mh_project_members SET role = ? WHERE pid = ? AND user_id = ?', [role, pid, target])
    if (!r.affectedRows) throw new ApiError(404, '该成员不在项目中')
    const info = await collabInfo(pid)
    res.json({ ...info, myRole: 'owner' as Role })
  } catch (e) {
    next(e)
  }
})

// 移除成员（所有者）/ 成员自己退出协作
router.delete('/:pid/members/:userId', async (req, res, next) => {
  try {
    const uid = uidOf(req)
    const pid = String(req.params.pid)
    const target = Number(req.params.userId)
    if (!Number.isInteger(target) || target <= 0) throw new ApiError(400, '成员无效')
    const acc = await accessOf(uid, pid)
    if (!acc) throw new ApiError(404, '项目不存在')
    if (target === Number(acc.row.user_id)) throw new ApiError(400, '所有者不能退出自己的项目')
    if (target !== uid && acc.role !== 'owner') throw new ApiError(403, '没有权限移除成员')
    await execute('DELETE FROM mh_project_members WHERE pid = ? AND user_id = ?', [pid, target])
    const info = await collabInfo(pid)
    // 退出协作的成员拿不到团队码
    res.json({ ok: true, ...(info || {}), teamCode: acc.role === 'owner' ? info?.teamCode ?? null : null })
  } catch (e) {
    next(e)
  }
})

router.get('/:pid/board', async (req, res, next) => {
  try {
    const uid = uidOf(req)
    const acc = await accessOf(uid, String(req.params.pid))
    if (!acc) throw new ApiError(404, '项目不存在')
    res.json({ doc: JSON.parse(String(acc.row.board || '{}')) })
  } catch (e) {
    next(e)
  }
})

router.get('/:pid/sch', async (req, res, next) => {
  try {
    const uid = uidOf(req)
    const acc = await accessOf(uid, String(req.params.pid))
    if (!acc) throw new ApiError(404, '项目不存在')
    res.json({ doc: JSON.parse(String(acc.row.sch || '{}')) })
  } catch (e) {
    next(e)
  }
})

router.put('/:pid/board', async (req, res, next) => {
  try {
    const uid = uidOf(req)
    const body = (req.body || {}) as Record<string, unknown>
    const doc = body.doc
    if (!doc || typeof doc !== 'object' || Array.isArray(doc)) throw new ApiError(400, 'doc 必须是项目数据对象')
    const txt = JSON.stringify(doc)
    if (charLen(txt) > 4 * 1024 * 1024) throw new ApiError(413, '项目数据超过 4MB')
    const now = nowUtcSql()
    const docObj = doc as Record<string, unknown>
    const rawName = String(docObj.name || '未命名项目') || '未命名项目'
    const name = sliceChars(rawName, 120)
    const statsObj = body.stats
    const previewObj = body.preview
    const stats = statsObj && typeof statsObj === 'object' && !Array.isArray(statsObj) ? JSON.stringify(statsObj) : null
    const preview = previewObj && typeof previewObj === 'object' && !Array.isArray(previewObj) ? JSON.stringify(previewObj) : null
    await withTransaction(async (conn) => {
      const acc = await accessOnConn(conn, uid, String(req.params.pid))
      if (!acc) throw new ApiError(404, '项目不存在')
      if (acc.role === 'read') throw new ApiError(403, '你是只读成员，不能修改该项目')
      await conn.query(
        'UPDATE mh_projects SET board = ?, name = ?, stats = COALESCE(?, stats), preview = COALESCE(?, preview), updated_at = ? WHERE pid = ?',
        [txt, name, stats, preview, now, req.params.pid]
      )
    })
    res.json({ ok: true, updatedAt: sqlDateToMs(now) })
  } catch (e) {
    next(e)
  }
})

router.put('/:pid/sch', async (req, res, next) => {
  try {
    const uid = uidOf(req)
    const body = (req.body || {}) as Record<string, unknown>
    const doc = body.doc
    if (!doc || typeof doc !== 'object' || Array.isArray(doc)) throw new ApiError(400, 'doc 必须是原理图数据对象')
    const txt = JSON.stringify(doc)
    if (charLen(txt) > 4 * 1024 * 1024) throw new ApiError(413, '原理图数据超过 4MB')
    const acc = await accessOf(uid, String(req.params.pid))
    if (!acc) throw new ApiError(404, '项目不存在')
    if (acc.role === 'read') throw new ApiError(403, '你是只读成员，不能修改该项目')
    await execute('UPDATE mh_projects SET sch = ?, updated_at = ? WHERE pid = ?', [txt, nowUtcSql(), req.params.pid])
    res.json({ ok: true })
  } catch (e) {
    next(e)
  }
})

// 项目元件库（团队共用）：所有成员可读；所有者与可编辑成员可写，只读成员 403。
router.get('/:pid/library', async (req, res, next) => {
  try {
    const acc = await accessOf(uidOf(req), String(req.params.pid))
    if (!acc) throw new ApiError(404, '项目不存在')
    const items = parseJsonSafe<unknown>(acc.row.library, [])
    res.json({ components: Array.isArray(items) ? items : [] })
  } catch (e) {
    next(e)
  }
})

router.put('/:pid/library', async (req, res, next) => {
  try {
    const uid = uidOf(req)
    const pid = String(req.params.pid)
    const body = (req.body || {}) as Record<string, unknown>
    const comps = body.components
    if (!Array.isArray(comps)) throw new ApiError(400, 'components 必须是数组')
    const txt = JSON.stringify(comps)
    if (charLen(txt) > 1024 * 1024) throw new ApiError(413, '项目元件库数据超过 1MB')
    const acc = await accessOf(uid, pid)
    if (!acc) throw new ApiError(404, '项目不存在')
    if (acc.role === 'read') throw new ApiError(403, '你是只读成员，不能修改项目元件库')
    await execute('UPDATE mh_projects SET library = ?, updated_at = ? WHERE pid = ?', [txt, nowUtcSql(), pid])
    res.json({ ok: true })
  } catch (e) {
    next(e)
  }
})

router.post('/:pid/rename', async (req, res, next) => {
  try {
    const uid = uidOf(req)
    const pid = String(req.params.pid)
    const body = (req.body || {}) as Record<string, unknown>
    const rawName = String(body.name || '').trim() || '未命名项目'
    const name = sliceChars(rawName, 120)
    const now = nowUtcSql()
    await withTransaction(async (conn) => {
      const acc = await accessOnConn(conn, uid, pid)
      if (!acc) throw new ApiError(404, '项目不存在')
      if (acc.role !== 'owner') throw new ApiError(403, '只有项目所有者可以重命名')
      const r = acc.row
      const dup = await connQuery<RowDataPacket[]>(
        conn,
        'SELECT 1 FROM mh_projects WHERE user_id = ? AND name = ? AND pid <> ? LIMIT 1',
        [uid, name, pid]
      )
      if (dup[0]) throw new ApiError(409, `已有同名项目「${name}」，请换个名字`)
      const doc = parseJsonSafe<Record<string, unknown>>(r.board, {})
      doc.name = name
      doc.updatedAt = Date.now()
      await conn.query('UPDATE mh_projects SET name = ?, board = ?, updated_at = ? WHERE pid = ?', [name, JSON.stringify(doc), now, pid])
    })
    res.json({ ok: true })
  } catch (e) {
    next(e)
  }
})

router.delete('/:pid', async (req, res, next) => {
  try {
    const uid = uidOf(req)
    const pid = String(req.params.pid)
    const acc = await accessOf(uid, pid)
    if (!acc) throw new ApiError(404, '项目不存在')
    if (acc.role !== 'owner') throw new ApiError(403, '只有项目所有者可以删除项目')
    await withTransaction(async (conn) => {
      await conn.query('DELETE FROM mh_project_members WHERE pid = ?', [pid])
      await conn.query('DELETE FROM mh_projects WHERE pid = ?', [pid])
    })
    res.json({ ok: true, deleted: 1 })
  } catch (e) {
    next(e)
  }
})

export default router
