// 用途：一键发版脚本：改版本号 → tsc + electron-vite build → electron-builder 打包 → 压便携 zip → publish-update.mjs 上传到自己的更新源 → git 提交并推送 → gh 发布 GitHub Release。
// 用法：双击 发布更新.cmd，或命令行：node scripts/release.mjs --version 0.2.3 --notes "更新说明"
// 前置条件：已安装 GitHub CLI（gh）并执行 gh auth login。
import { readFileSync, writeFileSync, existsSync, rmSync, mkdirSync } from 'fs'
import { spawnSync, execFileSync } from 'child_process'
import { createInterface } from 'readline'
import path from 'path'

const root = path.resolve(import.meta.dirname, '..')
// 让 node_modules\.bin 下的 .cmd（tsc / electron-vite / electron-builder）能找得到 node.exe
const nodeDir = path.dirname(process.execPath)
process.env.PATH = nodeDir + ';' + (process.env.PATH || '')
const args = process.argv.slice(2)
const arg = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : '' }

function run(cmd, argv, opts = {}) {
  console.log('\n> ' + cmd + ' ' + argv.join(' '))
  const r = spawnSync(cmd, argv, { cwd: root, stdio: 'inherit', shell: opts.shell !== false, env: { ...process.env, ...(opts.env || {}) } })
  if (r.status !== 0) { console.error('失败：' + cmd + ' 退出码 ' + r.status); process.exit(r.status || 1) }
}

function readVersion() { return JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8')).version }

// 读取可用代理：优先环境变量，其次 Windows 系统代理（给 git push / gh 使用，避免直连 GitHub 超时）
function detectProxyUrl() {
  for (const k of ['HTTPS_PROXY', 'https_proxy', 'HTTP_PROXY', 'http_proxy']) {
    if (process.env[k]) return process.env[k]
  }
  if (process.platform !== 'win32') return ''
  try {
    const out = execFileSync('powershell.exe', [
      '-NoProfile', '-Command',
      "$s = Get-ItemProperty 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings'; if ($s.ProxyEnable -eq 1) { $s.ProxyServer }"
    ], { encoding: 'utf8', timeout: 5000 }).trim()
    if (!out) return ''
    let addr = out
    if (out.includes('=')) {
      const map = {}
      for (const part of out.split(';')) {
        const i = part.indexOf('=')
        if (i > 0) map[part.slice(0, i).trim().toLowerCase()] = part.slice(i + 1).trim()
      }
      addr = map.https || map.http || ''
    }
    if (!addr) return ''
    return /^https?:\/\//i.test(addr) ? addr : 'http://' + addr
  } catch {
    return ''
  }
}

async function ask(q, def) {
  const rl = createInterface({ input: process.stdin, output: process.stdout })
  return await new Promise((res) => rl.question(q + (def ? ' [' + def + ']' : '') + ': ', (a) => { rl.close(); res(a.trim() || def) }))
}

const oldVer = readVersion()
let ver = arg('--version')
let notes = arg('--notes')
if (!ver) {
  ver = await ask('新版本号（当前 ' + oldVer + '）自己填，例如 0.3.0', '')
  if (!ver) { console.error('必须填一个版本号（格式 x.y.z）'); process.exit(1) }
}
ver = ver.replace(/^v/i, '')
if (!/^\d+\.\d+\.\d+$/.test(ver)) { console.error('版本号格式应为 x.y.z'); process.exit(1) }
if (!notes) notes = await ask('更新说明（一行，可留空）', '')
notes = notes.replace(/\\n/g, '\n')

// 前置检查：GitHub Release 通过 gh CLI 发布，提前确认命令存在，避免构建到一半才失败
const ghCheck = spawnSync('gh', ['--version'], { cwd: root, stdio: 'ignore', shell: false })
if (ghCheck.error || ghCheck.status !== 0) {
  console.error('\n未找到 GitHub CLI（gh）。请先安装 gh 并执行 gh auth login，再重新运行发布脚本。')
  process.exit(1)
}

// 1) 改版本号
console.log('\n[1/8] 版本 ' + oldVer + ' -> ' + ver)
const pjPath = path.join(root, 'package.json')
const pj = JSON.parse(readFileSync(pjPath, 'utf8')); pj.version = ver
writeFileSync(pjPath, JSON.stringify(pj, null, 2) + '\n', 'utf8')
const lockPath = path.join(root, 'package-lock.json')
if (existsSync(lockPath)) {
  // 只替换前两处（根与 packages['']）
  let cnt = 0
  writeFileSync(lockPath, readFileSync(lockPath, 'utf8').replace(/"version": "[^"]+"/g, (m) => { cnt++; return cnt <= 2 ? '"version": "' + ver + '"' : m }), 'utf8')
}
for (const rel of ['src/renderer/src/components/SettingsDialog.tsx', 'src/renderer/src/home/HomeView.tsx', 'src/renderer/src/gerber/exportGerber.ts']) {
  const f = path.join(root, rel)
  if (!existsSync(f)) continue
  const s = readFileSync(f, 'utf8')
  if (s.includes(oldVer)) { writeFileSync(f, s.split(oldVer).join(ver), 'utf8'); console.log('  改版本串:', rel) }
}

// 2) 构建
console.log('\n[2/8] 类型检查 + 构建')
run('node_modules\\.bin\\tsc.cmd', ['--noEmit'])
run('node_modules\\.bin\\electron-vite.cmd', ['build'])

// 3) 打包
console.log('\n[3/8] electron-builder 打包（NSIS 安装包）')
const unpackedDir = path.join(root, 'dist', 'win-unpacked')
const unpackedData = path.join(unpackedDir, 'data')
if (existsSync(unpackedData)) rmSync(unpackedData, { recursive: true, force: true })
const ebEnv = {}
const ebCache = path.resolve(root, '..', 'tools', 'eb-cache')
if (existsSync(ebCache)) ebEnv.ELECTRON_BUILDER_CACHE = ebCache
ebEnv.ELECTRON_BUILDER_BINARIES_MIRROR = 'https://npmmirror.com/mirrors/electron-builder-binaries/'
// 系统临时目录偶尔会让 NSIS 的 !tempfile 失败（Unable to create temporary file），
// 这里改用每次打包新建的独立临时目录，打包结束即清理
const nsisTmp = path.join(root, 'dist', '.nsis-tmp')
rmSync(nsisTmp, { recursive: true, force: true })
mkdirSync(nsisTmp, { recursive: true })
ebEnv.TEMP = nsisTmp
ebEnv.TMP = nsisTmp
run('node_modules\\.bin\\electron-builder.cmd', ['--win', '--publish', 'never'], { env: ebEnv })
rmSync(nsisTmp, { recursive: true, force: true })

// 4) 便携 zip
const setupName = 'Minihub EDA Setup ' + ver + '.exe'
const setupPath = path.join(root, 'dist', setupName)
if (!existsSync(setupPath)) { console.error('找不到安装包：' + setupPath); process.exit(1) }
console.log('\n[4/8] 压缩便携版')
if (existsSync(unpackedData)) rmSync(unpackedData, { recursive: true, force: true })
const zipName = 'Minihub-EDA-' + ver + '-win-x64-portable.zip'
const zipFull = path.join(root, 'dist', zipName)
const systemTar = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe')
run(existsSync(systemTar) ? systemTar : 'tar.exe', ['-a', '-c', '-f', zipFull, '-C', unpackedDir, '.'], { shell: false })
if (!existsSync(zipFull)) { console.error('便携 zip 生成失败：' + zipFull); process.exit(1) }

// 5) 上传到更新源
console.log('\n[5/8] 上传到更新源（davebella.top）')
const upArgs = [path.join(root, 'scripts', 'publish-update.mjs'), '--version', ver, '--file', path.join(root, 'dist', setupName), '--portable', path.join(root, 'dist', zipName), '--release', 'https://github.com/bondli/Minihub-EDA/releases/tag/' + ver]
if (notes) upArgs.push('--notes', notes)
run(process.execPath, upArgs, { shell: false })

// 6) git 提交
console.log('\n[6/8] git 提交')
run('git', ['add', '-A'], { shell: false })
const cm = spawnSync('git', ['commit', '-m', 'chore(release): 版本升级到 ' + ver], { cwd: root, stdio: 'inherit', shell: false })
if (cm.status !== 0) console.log('（没有需要提交的改动，跳过）')

// 网络命令（git push / gh）统一注入代理
const proxyUrl = detectProxyUrl()
const netEnv = proxyUrl
  ? { HTTPS_PROXY: proxyUrl, HTTP_PROXY: proxyUrl, https_proxy: proxyUrl, http_proxy: proxyUrl }
  : {}

// 7) git 推送
console.log('\n[7/8] git 推送')
if (proxyUrl) console.log('  使用代理: ' + proxyUrl)
run('git', ['push', 'origin', 'HEAD'], { shell: false, env: netEnv })

// 8) GitHub Release（tag 与 app-update.json 的 url 保持一致：不带 v）
console.log('\n[8/8] 发布 GitHub Release')
const ghRepo = 'bondli/Minihub-EDA'
const releaseUrl = 'https://github.com/' + ghRepo + '/releases/tag/' + ver
const releaseNotes = notes || ('Minihub EDA ' + ver)
const ghEnv = { ...process.env, ...netEnv }
const releaseView = spawnSync('gh', ['release', 'view', ver, '--repo', ghRepo], { cwd: root, stdio: 'ignore', shell: false, env: ghEnv })
if (releaseView.status === 0) {
  console.log('  Release ' + ver + ' 已存在，更新说明并覆盖上传资产')
  if (notes) run('gh', ['release', 'edit', ver, '--repo', ghRepo, '--notes', releaseNotes], { shell: false, env: netEnv })
  run('gh', ['release', 'upload', ver, setupPath, zipFull, '--repo', ghRepo, '--clobber'], { shell: false, env: netEnv })
} else {
  run('gh', [
    'release', 'create', ver, setupPath, zipFull,
    '--repo', ghRepo,
    '--title', 'Minihub EDA ' + ver,
    '--notes', releaseNotes,
    '--latest'
  ], { shell: false, env: netEnv })
}

console.log('\n✅ 完成：v' + ver)
console.log('   安装包: dist\\' + setupName)
console.log('   便携包: dist\\' + zipName)
console.log('   更新源: https://davebella.top/minihub-agent/v1/app-update')
console.log('   GitHub Release: ' + releaseUrl)
