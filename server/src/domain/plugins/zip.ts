// 用途：插件压缩包读取（中央目录 + stored/deflate，纯 Node 实现，带路径/数量/大小限制，防目录穿越与 zip 炸弹）。
import { inflateRawSync } from 'node:zlib'

export interface RawZipEntry {
  name: string
  data: Buffer
}

export interface RawZipLimits {
  maxEntries: number
  maxEntrySize: number
  maxTotalSize: number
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

/** 读取 zip 内全部文件（保留目录结构、返回 Buffer），带数量/大小/路径安全限制。 */
export function readZipRaw(
  buf: Buffer,
  limits: RawZipLimits = { maxEntries: 200, maxEntrySize: 512 * 1024, maxTotalSize: 8 * 1024 * 1024 }
): RawZipEntry[] {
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
