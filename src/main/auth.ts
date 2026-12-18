// 用途：本地离线账户：注册/登录/登出/重置会话；密码 scrypt+salt 哈希；读写 users.json 与 session.json。
import { ipcMain } from 'electron'
import { promises as fs } from 'fs'
import { join } from 'path'
import { randomBytes, scryptSync, timingSafeEqual } from 'crypto'
import { dataDir } from './dataDir'

export interface PublicUser {
  id: string
  name: string
  createdAt: number
}

interface UserRecord extends PublicUser {
  salt: string
  hash: string
}

interface Session {
  userId: string | null
}

const usersFile = (): string => join(dataDir(), 'users.json')
const sessionFile = (): string => join(dataDir(), 'session.json')

async function readUsers(): Promise<UserRecord[]> {
  try {
    const raw = await fs.readFile(usersFile(), 'utf8')
    const arr = JSON.parse(raw) as UserRecord[]
    return Array.isArray(arr) ? arr : []
  } catch {
    return []
  }
}

async function saveUsers(list: UserRecord[]): Promise<void> {
  await fs.writeFile(usersFile(), JSON.stringify(list, null, 2), 'utf8')
}

async function readSession(): Promise<Session> {
  try {
    return JSON.parse(await fs.readFile(sessionFile(), 'utf8')) as Session
  } catch {
    return { userId: null }
  }
}

async function saveSession(s: Session): Promise<void> {
  await fs.writeFile(sessionFile(), JSON.stringify(s), 'utf8')
}

function hashPassword(password: string, salt: string): string {
  return scryptSync(password, salt, 32).toString('hex')

}

export function registerAuthIpc(): void {
  ipcMain.handle('auth:current', async (): Promise<PublicUser | null> => {
    const sess = await readSession()
    if (!sess.userId) return null
    const users = await readUsers()
    const u = users.find((x) => x.id === sess.userId)
    return u ? { id: u.id, name: u.name, createdAt: u.createdAt } : null
  })

  ipcMain.handle('auth:register', async (_e, name: string, password: string): Promise<PublicUser> => {
    const n = String(name || '').trim()
    const p = String(password || '')
    if (n.length < 2) throw new Error('用户名至少 2 个字符')
    if (n.length > 24) throw new Error('用户名最多 24 个字符')
    if (p.length < 6) throw new Error('密码至少 6 位')
    const users = await readUsers()
    if (users.some((u) => u.name === n)) throw new Error('用户名已存在')
    const salt = randomBytes(16).toString('hex')
    const rec: UserRecord = { id: 'u-' + Date.now().toString(36), name: n, createdAt: Date.now(), salt, hash: hashPassword(p, salt) }
    users.push(rec)
    await saveUsers(users)
    await saveSession({ userId: rec.id })
    return { id: rec.id, name: rec.name, createdAt: rec.createdAt }
  })

  ipcMain.handle('auth:login', async (_e, name: string, password: string): Promise<PublicUser> => {
    const n = String(name || '').trim()
    const p = String(password || '')
    const users = await readUsers()
    const u = users.find((x) => x.name === n)
    if (!u) throw new Error('用户名或密码错误')
    const h = Buffer.from(hashPassword(p, u.salt), 'hex')
    const stored = Buffer.from(u.hash, 'hex')
    if (h.length !== stored.length || !timingSafeEqual(h, stored)) throw new Error('用户名或密码错误')
    await saveSession({ userId: u.id })
    return { id: u.id, name: u.name, createdAt: u.createdAt }
  })

  ipcMain.handle('auth:logout', async (): Promise<boolean> => {
    await saveSession({ userId: null })
    return true
  })

  ipcMain.handle('auth:reset', async (): Promise<boolean> => {
    await fs.rm(usersFile(), { force: true })
    await fs.rm(sessionFile(), { force: true })
    return true
  })
}