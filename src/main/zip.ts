// 用途：无依赖 ZIP 读取（中央目录 + stored/deflate），给 Gerber 导入解包用。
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