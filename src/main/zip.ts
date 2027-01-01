// 用途：无依赖 ZIP 读写：读取（中央目录 + stored/deflate）给 Gerber 导入与插件安装用；写入（store 不压缩 + UTF-8 文件名）给下载/插件打包用。
import { inflateRawSync } from 'zlib'

export interface ZipEntry {
  name: string
  content: string
}

const SKIP_EXT = ['png', 'jpg', 'jpeg', 'bmp', 'gif', 'webp', 'pdf', 'doc', 'docx', 'xls', 'xlsx', 'zip', 'rar', '7z', 'exe', 'dll', 'mp4', 'mp3']

export function extractZipEntries(buf: Buffer): ZipEntry[] {
  let eocd = -1
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 66000); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocd = i
      break
    }
  }
  if (eocd < 0) throw new Error('不是有效的 zip 文件')

  const total = buf.readUInt16LE(eocd + 10)
  const cdOffset = buf.readUInt32LE(eocd + 16)
  const entries: ZipEntry[] = []
  let p = cdOffset

  for (let i = 0; i < total; i++) {
    if (p + 46 > buf.length || buf.readUInt32LE(p) !== 0x02014b50) break
    const method = buf.readUInt16LE(p + 10)
    const compSize = buf.readUInt32LE(p + 20)
    const nameLen = buf.readUInt16LE(p + 28)
    const extraLen = buf.readUInt16LE(p + 30)
    const commentLen = buf.readUInt16LE(p + 32)
    const localOffset = buf.readUInt32LE(p + 42)
    const name = buf.toString('utf8', p + 46, p + 46 + nameLen)
    p += 46 + nameLen + extraLen + commentLen

    if (name.endsWith('/')) continue
    const ext = name.split('.').pop()?.toLowerCase() ?? ''
    if (SKIP_EXT.includes(ext)) continue
    if (compSize > 30 * 1024 * 1024) continue
    if (localOffset + 30 > buf.length || buf.readUInt32LE(localOffset) !== 0x04034b50) continue

    const lNameLen = buf.readUInt16LE(localOffset + 26)
    const lExtraLen = buf.readUInt16LE(localOffset + 28)
    const dataStart = localOffset + 30 + lNameLen + lExtraLen
    const data = buf.subarray(dataStart, dataStart + compSize)

    let content: Buffer
    if (method === 0) content = data
    else if (method === 8) {
      try {
        content = inflateRawSync(data)
      } catch {
        continue
      }
    } else continue

    entries.push({ name: name.split('/').pop() ?? name, content: content.toString('utf8') })
  }
  return entries
}

export interface RawZipEntry {
  name: string
  data: Buffer
}

/** 规范化并校验 zip 内路径：统一斜杠、拒绝绝对路径与 `..` 段。非法时抛错。 */
export function safeZipPath(raw: string): string {
  const p = raw.replace(/\\/g, '/').replace(/^\.\/+/, '')
  if (!p || p.startsWith('/') || /^[A-Za-z]:/.test(p)) throw new Error('压缩包内包含非法路径：' + raw)
  const parts = p.split('/')
  for (const seg of parts) {
    if (!seg || seg === '.' || seg === '..') throw new Error('压缩包内包含非法路径：' + raw)
  }
  return parts.join('/')
}

export interface RawZipLimits {
  maxEntries: number
  maxEntrySize: number
  maxTotalSize: number
}

/** 读取 zip 内全部文件（保留目录结构、返回 Buffer），带数量/大小/路径安全限制。 */
export function readZipRaw(buf: Buffer, limits: RawZipLimits = { maxEntries: 200, maxEntrySize: 512 * 1024, maxTotalSize: 8 * 1024 * 1024 }): RawZipEntry[] {
  if (buf.length < 22) throw new Error('不是有效的 zip 文件')
  let eocd = -1
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 66000); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocd = i
      break
    }
  }
  if (eocd < 0) throw new Error('不是有效的 zip 文件')
  const total = buf.readUInt16LE(eocd + 10)
  const cdOffset = buf.readUInt32LE(eocd + 16)
  if (total > limits.maxEntries) throw new Error('压缩包内文件过多（最多 ' + limits.maxEntries + ' 个）')
  const entries: RawZipEntry[] = []
  let totalSize = 0
  let p = cdOffset
  for (let i = 0; i < total; i++) {
    if (p + 46 > buf.length || buf.readUInt32LE(p) !== 0x02014b50) throw new Error('zip 中央目录损坏')
    const method = buf.readUInt16LE(p + 10)
    const compSize = buf.readUInt32LE(p + 20)
    const uncompSize = buf.readUInt32LE(p + 24)
    const nameLen = buf.readUInt16LE(p + 28)
    const extraLen = buf.readUInt16LE(p + 30)
    const commentLen = buf.readUInt16LE(p + 32)
    const localOffset = buf.readUInt32LE(p + 42)
    const rawName = buf.toString('utf8', p + 46, p + 46 + nameLen)
    p += 46 + nameLen + extraLen + commentLen
    if (rawName.endsWith('/')) continue
    const name = safeZipPath(rawName)
    if (uncompSize > limits.maxEntrySize) throw new Error('压缩包内单个文件过大：' + name)
    if (localOffset + 30 > buf.length || buf.readUInt32LE(localOffset) !== 0x04034b50) throw new Error('zip 本地文件头损坏：' + name)
    const lNameLen = buf.readUInt16LE(localOffset + 26)
    const lExtraLen = buf.readUInt16LE(localOffset + 28)
    const dataStart = localOffset + 30 + lNameLen + lExtraLen
    if (dataStart + compSize > buf.length) throw new Error('zip 数据不完整：' + name)
    const data = buf.subarray(dataStart, dataStart + compSize)
    let content: Buffer
    if (method === 0) content = Buffer.from(data)
    else if (method === 8) {
      try {
        content = inflateRawSync(data, { maxOutputLength: limits.maxEntrySize })
      } catch {
        throw new Error('zip 解压失败：' + name)
      }
    } else throw new Error('不支持的 zip 压缩方式：' + name)
    totalSize += content.length
    if (totalSize > limits.maxTotalSize) throw new Error('压缩包解压后总大小超过限制')
    entries.push({ name, data: content })
  }
  return entries
}

export interface ZipFile {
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

/** 纯 Node 实现的最小 ZIP 写入（store 不压缩 + UTF-8 文件名），不依赖第三方库。 */
export function makeZip(files: ZipFile[]): Buffer {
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
