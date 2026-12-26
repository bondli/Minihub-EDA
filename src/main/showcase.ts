// 用途：项目广场（推荐）：发布/列表/详情/Gerber 读取/删除（服务器 /v1/showcase*，带用户登录 token）。
import { dialog, ipcMain } from 'electron'
import { promises as fs } from 'fs'
import { join } from 'path'
import { AUTH_BASE, currentToken, notifyUnauthorized } from './auth'
import { dataDir } from './dataDir'

async function showApi(method: string, path: string, body?: unknown): Promise<unknown> {
  const token = await currentToken()
  if (!token) throw new Error('请先登录后使用项目广场')
  let res: Response
  try {
    res = await fetch(AUTH_BASE + path, {
      method,
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(60000)
    })
  } catch {
    throw new Error('无法连接服务器（项目广场）')
  }
  const text = await res.text()
  if (!res.ok) {
    if (res.status === 401) await notifyUnauthorized()
    let detail = ''
    try {
      const j = JSON.parse(text) as { detail?: unknown }
      if (typeof j.detail === 'string') detail = j.detail
    } catch {
      /* ignore */
    }
    throw new Error(detail || '项目广场服务错误（HTTP ' + res.status + '）')
  }
  try {
    return JSON.parse(text)
  } catch {
    return {}
  }
}

interface ZipFile {
  name: string
  data: Buffer
}

function crc32(buf: Buffer): number {
  let c = 0xffffffff
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i]
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1))
  }
  return (c ^ 0xffffffff) >>> 0
}

// 纯 Node 实现的最小 ZIP（store 不压缩 + UTF-8 文件名），不依赖第三方库
function makeZip(files: ZipFile[]): Buffer {
  const parts: Buffer[] = []
  const central: Buffer[] = []
  let offset = 0
  for (const f of files) {
    const nameBuf = Buffer.from(f.name, 'utf8')
    const crc = crc32(f.data)
    const size = f.data.length
    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50, 0)
    local.writeUInt16LE(20, 4)
    local.writeUInt16LE(0x0800, 6)
    local.writeUInt16LE(0, 8)
    local.writeUInt16LE(0, 10)
    local.writeUInt16LE(0x21, 12)
    local.writeUInt32LE(crc, 14)
    local.writeUInt32LE(size, 18)
    local.writeUInt32LE(size, 22)
    local.writeUInt16LE(nameBuf.length, 26)
    local.writeUInt16LE(0, 28)
    parts.push(local, nameBuf, f.data)
    const cd = Buffer.alloc(46)
    cd.writeUInt32LE(0x02014b50, 0)
    cd.writeUInt16LE(20, 4)
    cd.writeUInt16LE(20, 6)
    cd.writeUInt16LE(0x0800, 8)
    cd.writeUInt16LE(0, 10)
    cd.writeUInt16LE(0, 12)
    cd.writeUInt16LE(0x21, 14)
    cd.writeUInt32LE(crc, 16)
    cd.writeUInt32LE(size, 20)
    cd.writeUInt32LE(size, 24)
    cd.writeUInt16LE(nameBuf.length, 28)
    cd.writeUInt16LE(0, 30)
    cd.writeUInt16LE(0, 32)
    cd.writeUInt16LE(0, 34)
    cd.writeUInt16LE(0, 36)
    cd.writeUInt32LE(0, 38)
    cd.writeUInt32LE(offset, 42)
    central.push(cd, nameBuf)
    offset += 30 + nameBuf.length + size
  }
  const centralBuf = Buffer.concat(central)
  const eocd = Buffer.alloc(22)
  eocd.writeUInt32LE(0x06054b50, 0)
  eocd.writeUInt16LE(0, 4)
  eocd.writeUInt16LE(0, 6)
  eocd.writeUInt16LE(files.length, 8)
  eocd.writeUInt16LE(files.length, 10)
  eocd.writeUInt32LE(centralBuf.length, 12)
  eocd.writeUInt32LE(offset, 16)
  eocd.writeUInt16LE(0, 20)
  return Buffer.concat([...parts, centralBuf, eocd])
}

export function registerShowcaseIpc(): void {
  ipcMain.handle('showcase:list', async (_e, q: string): Promise<unknown> => {
    return await showApi('GET', '/v1/showcase' + (q && q.trim() ? '?q=' + encodeURIComponent(q.trim()) : ''))
  })
  ipcMain.handle('showcase:get', async (_e, id: number): Promise<unknown> => {
    return await showApi('GET', '/v1/showcase/' + encodeURIComponent(String(id)))
  })
  ipcMain.handle('showcase:publish', async (_e, payload: unknown): Promise<unknown> => {
    return await showApi('POST', '/v1/showcase', payload)
  })
  ipcMain.handle('showcase:remove', async (_e, id: number): Promise<unknown> => {
    return await showApi('DELETE', '/v1/showcase/' + encodeURIComponent(String(id)))
  })
  ipcMain.handle('showcase:like', async (_e, id: number): Promise<unknown> => {
    return await showApi('POST', '/v1/showcase/' + encodeURIComponent(String(id)) + '/like')
  })
  ipcMain.handle('showcase:tip', async (_e, id: number): Promise<unknown> => {
    return await showApi('POST', '/v1/showcase/' + encodeURIComponent(String(id)) + '/tip')
  })
  ipcMain.handle('showcase:follow', async (_e, userId: number): Promise<unknown> => {
    return await showApi('POST', '/v1/showcase/users/' + encodeURIComponent(String(userId)) + '/follow')
  })
  ipcMain.handle('showcase:unfollow', async (_e, userId: number): Promise<unknown> => {
    return await showApi('DELETE', '/v1/showcase/users/' + encodeURIComponent(String(userId)) + '/follow')
  })
  ipcMain.handle('showcase:following', async (): Promise<unknown> => {
    return await showApi('GET', '/v1/showcase/following')
  })
  ipcMain.handle('showcase:user', async (_e, userId: number): Promise<unknown> => {
    return await showApi('GET', '/v1/showcase/users/' + encodeURIComponent(String(userId)))
  })
  ipcMain.handle('showcase:mine', async (): Promise<unknown> => {
    return await showApi('GET', '/v1/showcase/mine')
  })
  ipcMain.handle('showcase:refresh', async (_e, id: number): Promise<unknown> => {
    return await showApi('POST', '/v1/showcase/' + encodeURIComponent(String(id)) + '/refresh')
  })
  ipcMain.handle('showcase:gerber', async (_e, id: number, gid: number): Promise<unknown> => {
    return await showApi('GET', '/v1/showcase/' + encodeURIComponent(String(id)) + '/gerbers/' + encodeURIComponent(String(gid)))
  })
  ipcMain.handle('showcase:download', async (_e, id: number, gid: number): Promise<{ saved: boolean; path?: string }> => {
    const g = (await showApi('GET', '/v1/showcase/' + encodeURIComponent(String(id)) + '/gerbers/' + encodeURIComponent(String(gid)))) as { name?: string; content?: string }
    const name = String(g.name || 'gerber.txt').replace(/[\\/:*?"<>|]/g, '_')
    const outDir = join(dataDir(), 'gerber-download')
    try { await fs.mkdir(outDir, { recursive: true }) } catch { /* ignore */ }
    // 默认落到应用数据目录（本应用对桌面/文档/下载等受保护目录没有写权限）
    const res = await dialog.showSaveDialog({ title: '保存 Gerber 文件（默认：应用数据目录 gerber-download）', defaultPath: join(outDir, name) })
    if (res.canceled || !res.filePath) return { saved: false }
    try {
      await fs.writeFile(res.filePath, String(g.content ?? ''), 'utf8')
      return { saved: true, path: res.filePath }
    } catch (e) {
      // 目标文件夹不可写（被系统/安全软件拦截）：退回应用数据目录，保证能下载成功
      try {
        const fbDir = join(dataDir(), 'gerber-download')
        await fs.mkdir(fbDir, { recursive: true })
        const fbPath = join(fbDir, name)
        await fs.writeFile(fbPath, String(g.content ?? ''), 'utf8')
        return { saved: true, path: fbPath }
      } catch {
        throw new Error('写入失败：' + (e instanceof Error ? e.message : String(e)) + '（' + res.filePath + '）')
      }
    }
  })
  ipcMain.handle('showcase:downloadAll', async (_e, id: number): Promise<{ saved: boolean; count?: number; path?: string; error?: string }> => {
    const d = (await showApi('GET', '/v1/showcase/' + encodeURIComponent(String(id)))) as { name?: string; gerbers?: { id: number; name?: string }[] }
    const gs = d.gerbers ?? []
    if (gs.length === 0) return { saved: false, count: 0 }
    const files: ZipFile[] = []
    for (const g of gs) {
      const data = (await showApi('GET', '/v1/showcase/' + encodeURIComponent(String(id)) + '/gerbers/' + encodeURIComponent(String(g.id)))) as { name?: string; content?: string }
      const name = String(data.name || g.name || ('gerber-' + g.id + '.txt')).replace(/[\\/:*?"<>|]/g, '_')
      files.push({ name, data: Buffer.from(String(data.content ?? ''), 'utf8') })
    }
    const zip = makeZip(files)
    const base = String(d.name || 'gerber').replace(/[\\/:*?"<>|]/g, '_').trim().slice(0, 60) || 'gerber'
    const outDir = join(dataDir(), 'gerber-download')
    try { await fs.mkdir(outDir, { recursive: true }) } catch { /* ignore */ }
    const res = await dialog.showSaveDialog({ title: '保存 Gerber 压缩包（默认：应用数据目录 gerber-download）', defaultPath: join(outDir, base + '.zip'), filters: [{ name: 'ZIP 压缩包', extensions: ['zip'] }] })
    if (res.canceled || !res.filePath) return { saved: false }
    try {
      await fs.writeFile(res.filePath, zip)
      return { saved: true, count: files.length, path: res.filePath }
    } catch (e) {
      try {
        const fbDir = join(dataDir(), 'gerber-download')
        await fs.mkdir(fbDir, { recursive: true })
        const fbPath = join(fbDir, base + '.zip')
        await fs.writeFile(fbPath, zip)
        return { saved: true, count: files.length, path: fbPath, error: '所选文件夹不可写，已改存到应用数据目录' }
      } catch {
        throw new Error('写入失败：' + (e instanceof Error ? e.message : String(e)) + '（' + res.filePath + '）')
      }
    }
  })
}