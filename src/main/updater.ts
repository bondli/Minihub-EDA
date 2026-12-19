// 用途：更新检测：查 GitHub Releases（bondli/Minihub-EDA）的 latest 版本并与当前 app 版本比较；提供 IPC（updater:check / updater:open）。
import { app, ipcMain, shell } from 'electron'

export interface UpdateAsset {
  name: string
  url: string
  size: number
}

export interface UpdateInfo {
  current: string
  latest: string
  hasUpdate: boolean
  url: string
  notes: string
  publishedAt: string
  assets: UpdateAsset[]
  error?: string
}

const REPO = 'bondli/Minihub-EDA'

function parseVer(v: string): number[] {
  return String(v || '').replace(/^v/i, '').split('-')[0].split('.').map((x) => parseInt(x, 10) || 0)
}

export function isNewerVersion(latest: string, current: string): boolean {
  const a = parseVer(latest)
  const b = parseVer(current)
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const x = a[i] ?? 0
    const y = b[i] ?? 0
    if (x !== y) return x > y
  }
  return false
}

export async function checkUpdate(): Promise<UpdateInfo> {
  const current = app.getVersion()
  const base: UpdateInfo = { current, latest: current, hasUpdate: false, url: 'https://github.com/' + REPO + '/releases', notes: '', publishedAt: '', assets: [] }
  try {
    const res = await fetch('https://api.github.com/repos/' + REPO + '/releases/latest', {
      headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'minihub-eda/' + current },
      signal: AbortSignal.timeout(12000)
    })
    if (res.status === 404) throw new Error('GitHub 返回 404：仓库未公开（私有仓库未登录读不到 Releases）')
    if (res.status === 403) throw new Error('GitHub 返回 403：API 请求次数超限，稍后再试')
    if (!res.ok) throw new Error('GitHub HTTP ' + res.status)
    const j = (await res.json()) as { tag_name?: string; body?: string; html_url?: string; published_at?: string; assets?: { name?: string; browser_download_url?: string; size?: number }[] }
    const latest = String(j.tag_name || '').replace(/^v/i, '') || current
    const assets = (j.assets ?? [])
      .map((a) => ({ name: String(a.name || ''), url: String(a.browser_download_url || ''), size: Number(a.size || 0) }))
      .filter((a) => a.url)
    return {
      ...base,
      latest,
      hasUpdate: isNewerVersion(latest, current),
      url: String(j.html_url || base.url),
      notes: String(j.body || ''),
      publishedAt: String(j.published_at || ''),
      assets
    }
  } catch (e) {
    return { ...base, error: e instanceof Error ? e.message : String(e) }
  }
}

export function initUpdater(): void {
  ipcMain.handle('updater:check', async (): Promise<UpdateInfo> => await checkUpdate())
  ipcMain.handle('updater:open', async (_e, url: string): Promise<boolean> => {
    const u = String(url || '')
    if (!/^https:\/\//i.test(u)) return false
    await shell.openExternal(u)
    return true
  })
}