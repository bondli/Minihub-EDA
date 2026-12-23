// 用途：发布 Minihub EDA 更新到自建更新源（默认 https://davebella.top/minihub-agent）。
// 用法：node scripts/publish-update.mjs --version 0.2.3 --file "dist/Minihub EDA Setup 0.2.3.exe"
//        [--portable "dist/Minihub-EDA-0.2.3-win-x64-portable.zip"] [--notes "更新说明"]
//        [--notes-file notes.txt] [--release https://github.com/bondli/Minihub-EDA/releases/tag/0.2.3]
// 上传口令：默认读项目根目录 .update-token，也可用 MINIHUB_UPLOAD_TOKEN 或 --token 传入。
import { createReadStream, existsSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { parseArgs } from 'node:util'

const root = path.resolve(import.meta.dirname, '..')

function usage() {
  console.log(`用法：node scripts/publish-update.mjs --version <x.y.z> --file <setup.exe> [选项]

选项：
  --version <ver>       版本号（必填，可带 v 前缀）
  --file <path>         NSIS Setup exe 路径（必填）
  --portable <path>     便携 zip 路径（可选）
  --notes <text>        更新说明
  --notes-file <path>   从文件读取更新说明
  --release <url>       GitHub Release 页面 URL
  --base <url>          更新源地址（默认 MINIHUB_UPDATE_BASE 或 https://davebella.top/minihub-agent）
  --token <token>       上传口令（默认 MINIHUB_UPLOAD_TOKEN 或 .update-token）
  -h, --help            显示帮助`)
}

async function uploadFile(base, token, displayName, filePath, storedName) {
  const size = statSync(filePath).size
  const url = base + '/v1/admin/upload?name=' + encodeURIComponent(storedName)
  console.log('uploading ' + displayName + ' (' + size + ' bytes) ...')
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'X-Upload-Token': token,
      'Content-Type': 'application/octet-stream',
      'Content-Length': String(size)
    },
    body: createReadStream(filePath),
    duplex: 'half',
    signal: AbortSignal.timeout(30 * 60 * 1000)
  })
  const body = await res.text()
  if (!res.ok) throw new Error('上传失败 HTTP ' + res.status + '：' + body.slice(0, 500))
  console.log('  uploaded ' + storedName + ' ' + size + ' -> ' + body.slice(0, 200))
}

async function main() {
  let parsed
  try {
    parsed = parseArgs({
      options: {
        version: { type: 'string' },
        file: { type: 'string' },
        portable: { type: 'string', default: '' },
        notes: { type: 'string', default: '' },
        'notes-file': { type: 'string', default: '' },
        release: { type: 'string', default: '' },
        base: { type: 'string' },
        token: { type: 'string' },
        help: { type: 'boolean', short: 'h', default: false }
      },
      allowPositionals: false
    })
  } catch (e) {
    console.error(e instanceof Error ? e.message : String(e))
    usage()
    process.exit(1)
  }

  const a = parsed.values
  if (a.help) {
    usage()
    return
  }
  if (!a.version || !a.file) {
    console.error('缺少必填参数 --version 或 --file')
    usage()
    process.exit(1)
  }

  const setupPath = path.resolve(a.file)
  if (!existsSync(setupPath)) throw new Error('找不到安装包：' + setupPath)

  const base = (a.base || process.env.MINIHUB_UPDATE_BASE || 'https://davebella.top/minihub-agent').replace(/\/+$/, '')
  let token = a.token || process.env.MINIHUB_UPLOAD_TOKEN || ''
  if (!token) {
    const tokenFile = path.join(root, '.update-token')
    if (existsSync(tokenFile)) token = readFileSync(tokenFile, 'utf8').trim()
  }
  if (!token) {
    throw new Error('缺少上传口令：把服务器 .env 里的 UPLOAD_TOKEN 写到 minihub-eda/.update-token，或用 --token 传入')
  }

  const notes = a['notes-file'] ? readFileSync(path.resolve(a['notes-file']), 'utf8') : a.notes
  const ver = a.version.replace(/^v/i, '')
  const assets = []

  await uploadFile(base, token, path.basename(setupPath), setupPath, 'Minihub-EDA-Setup-' + ver + '.exe')
  assets.push({ name: path.basename(setupPath), file: 'Minihub-EDA-Setup-' + ver + '.exe', size: statSync(setupPath).size })

  if (a.portable && existsSync(path.resolve(a.portable))) {
    const portablePath = path.resolve(a.portable)
    const stored = 'Minihub-EDA-' + ver + '-win-x64-portable.zip'
    await uploadFile(base, token, path.basename(portablePath), portablePath, stored)
    assets.push({ name: path.basename(portablePath), file: stored, size: statSync(portablePath).size })
  }

  const manifest = {
    version: ver,
    notes,
    publishedAt: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
    url: a.release || 'https://github.com/bondli/Minihub-EDA/releases',
    assets
  }
  const manifestPath = path.join(path.dirname(setupPath), 'app-update.json')
  writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), 'utf8')
  await uploadFile(base, token, 'app-update.json', manifestPath, 'app-update.json')

  console.log('done. manifest:')
  console.log(JSON.stringify(manifest, null, 2))
  console.log('check: ' + base + '/v1/app-update')
}

main().catch((e) => {
  console.error('[publish-update] 失败：' + (e instanceof Error ? e.message : String(e)))
  process.exit(1)
})
