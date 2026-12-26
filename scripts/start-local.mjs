// 用途：一键启动脚本。
//   node scripts/start-local.mjs dev   启动本地服务端（tsx watch）+ 桌面端开发服务，并连接本地服务端
//   node scripts/start-local.mjs built 构建桌面端 JS 产物 + 用本地 Electron 启动，并连接线上服务器（与安装版一致）
import { spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync } from 'node:fs'
import path from 'node:path'

const root = path.resolve(import.meta.dirname, '..')
const serverDir = path.join(root, 'server')
const port = Number(process.env.PORT || 8888)
const baseUrl = 'http://127.0.0.1:' + port
const mode = process.argv[2]
const useLocalServer = mode === 'dev'
const remoteUrl = (process.env.MINIHUB_AUTH_BASE || 'https://davebella.top/minihub-agent').replace(/\/+$/, '')

const electronViteBin = path.join(root, 'node_modules', 'electron-vite', 'bin', 'electron-vite.js')
const electronExe = path.join(root, 'node_modules', 'electron', 'dist', process.platform === 'win32' ? 'electron.exe' : 'electron')

const log = (msg) => console.log('[start-local] ' + msg)
const fail = (msg) => { throw new Error(msg) }

if (mode !== 'dev' && mode !== 'built') {
  console.error('用法：node scripts/start-local.mjs <dev|built>')
  process.exit(1)
}

let desktopChild = null
let serverChild = null
let shuttingDown = false

function killTree(child) {
  if (!child || child.exitCode !== null) return
  if (process.platform === 'win32') {
    spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' })
  } else {
    child.kill('SIGTERM')
  }
}

function shutdown(code = 0) {
  if (shuttingDown) return
  shuttingDown = true
  killTree(desktopChild)
  killTree(serverChild)
  process.exitCode = code
  setTimeout(() => process.exit(code), 300)
}

for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
  process.on(sig, () => shutdown(0))
}

/** 桌面端环境：清掉 Electron 专用变量；dev 连本地服务端并用项目 data 目录，built 连线上服务器并用默认数据目录（与安装版一致）。 */
function desktopEnv() {
  const env = { ...process.env }
  delete env.ELECTRON_RUN_AS_NODE
  delete env.ELECTRON_RENDERER_URL
  env.PATH = path.dirname(process.execPath) + path.delimiter + (env.PATH || '')
  env.MINIHUB_AUTH_BASE = useLocalServer ? baseUrl : remoteUrl
  if (useLocalServer) {
    env.MINIHUB_DATA_DIR = env.MINIHUB_DATA_DIR || path.join(root, 'data')
    mkdirSync(env.MINIHUB_DATA_DIR, { recursive: true })
  }
  return env
}

function serverEnv() {
  const env = { ...process.env }
  delete env.ELECTRON_RUN_AS_NODE
  env.PATH = path.dirname(process.execPath) + path.delimiter + (env.PATH || '')
  env.PORT = String(port)
  return env
}

async function serverHealth() {
  try {
    const res = await fetch(baseUrl + '/health', { signal: AbortSignal.timeout(1000) })
    if (!res.ok) return null
    const j = await res.json()
    return j && j.ok === true ? j : null
  } catch {
    return null
  }
}

async function waitForServer(timeoutMs = 30_000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const health = await serverHealth()
    if (health) return health
    await new Promise((r) => setTimeout(r, 300))
  }
  return null
}

function runSync(cmd, argv, cwd) {
  log('执行：' + [path.basename(cmd), ...argv].join(' '))
  const r = spawnSync(cmd, argv, { cwd, stdio: 'inherit', env: desktopEnv() })
  if (r.error) fail(r.error.message)
  if (r.status !== 0) fail('命令退出码 ' + r.status)
}

function buildServerIfNeeded() {
  const entry = path.join(serverDir, 'dist', 'index.js')
  if (existsSync(entry)) return
  const tsc = path.join(serverDir, 'node_modules', 'typescript', 'bin', 'tsc')
  if (!existsSync(tsc)) fail('服务端未构建且找不到 TypeScript：' + tsc)
  runSync(process.execPath, [tsc, '-p', 'tsconfig.json'], serverDir)
}

async function ensureLocalServer() {
  const existing = await serverHealth()
  if (existing) {
    log('检测到本地服务端已在运行：' + baseUrl)
    if (!existing.db_configured) log('警告：服务端未配置数据库（检查 server/.env 的 DB_HOST / DB_PASSWORD）')
    return
  }

  log('启动本地服务端：' + baseUrl)
  if (mode === 'dev') {
    const tsx = path.join(serverDir, 'node_modules', 'tsx', 'dist', 'cli.mjs')
    if (!existsSync(tsx)) fail('找不到 tsx：' + tsx)
    serverChild = spawn(process.execPath, [tsx, 'watch', 'src/index.ts'], { cwd: serverDir, stdio: 'inherit', env: serverEnv() })
  } else {
    buildServerIfNeeded()
    serverChild = spawn(process.execPath, [path.join(serverDir, 'dist', 'index.js')], { cwd: serverDir, stdio: 'inherit', env: serverEnv() })
  }

  serverChild.on('exit', (code, signal) => {
    if (shuttingDown) return
    console.error('[start-local] 本地服务端已退出（code=' + (code ?? 'null') + ', signal=' + (signal ?? '') + '）')
    shutdown(code || 1)
  })

  const health = await waitForServer()
  if (!health) fail('本地服务端启动超时：' + baseUrl + '/health 未就绪')
  if (!health.db_configured) log('警告：服务端未配置数据库（检查 server/.env 的 DB_HOST / DB_PASSWORD）')
  log('本地服务端已就绪')
}

function startDesktop() {
  const env = desktopEnv()
  log((useLocalServer ? '桌面端连接本地服务端：' : '桌面端连接线上服务器：') + env.MINIHUB_AUTH_BASE)

  if (mode === 'built') {
    if (!existsSync(electronViteBin)) fail('找不到 electron-vite：' + electronViteBin)
    runSync(process.execPath, [electronViteBin, 'build'], root)
    if (!existsSync(electronExe)) fail('找不到本地 Electron：' + electronExe)
    log('启动本地 Electron（使用已构建产物）')
    desktopChild = spawn(electronExe, ['.', '--no-sandbox'], { cwd: root, stdio: 'inherit', env })
  } else {
    if (!existsSync(electronViteBin)) fail('找不到 electron-vite：' + electronViteBin)
    log('启动桌面端开发服务（electron-vite dev）')
    desktopChild = spawn(process.execPath, [electronViteBin, 'dev', '--noSandbox'], { cwd: root, stdio: 'inherit', env })
  }

  desktopChild.on('exit', (code, signal) => {
    if (shuttingDown) return
    log('桌面端已退出（code=' + (code ?? 'null') + ', signal=' + (signal ?? '') + '）')
    shutdown(code || 0)
  })
}

async function main() {
  try {
    if (useLocalServer) await ensureLocalServer()
    startDesktop()
  } catch (e) {
    console.error('[start-local] 启动失败：' + (e instanceof Error ? e.message : String(e)))
    shutdown(1)
  }
}

void main()
