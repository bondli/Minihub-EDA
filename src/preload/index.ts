// 用途：contextBridge 暴露 window.minihub，把调用转成 ipcRenderer.invoke（统一清理跨进程错误前缀）。
import { contextBridge, ipcRenderer } from 'electron'
import type { MinihubAPI } from './api'

// Electron 跨进程抛错会自动加上「Error invoking remote method 'xxx': Error: 」英文前缀，这里剥掉只保留业务提示
function cleanIpcError(e: unknown): string {
  const raw = e instanceof Error ? e.message : String(e)
  return (
    raw
      .replace(/^Error invoking remote method '[^']+':\s*/, '')
      .replace(/^Error:\s*/, '')
      .trim() || '操作失败'
  )
}

async function invoke<T = any>(channel: string, ...args: unknown[]): Promise<T> {
  try {
    return (await ipcRenderer.invoke(channel, ...args)) as T
  } catch (e) {
    throw new Error(cleanIpcError(e))
  }
}

const api: MinihubAPI = {
  projects: {
    list: () => invoke('projects:list'),
    create: (name) => invoke('projects:create', name),
    load: (id) => invoke('projects:load', id),
    save: (id, doc) => invoke('projects:save', id, doc),
    loadSch: (id) => invoke('projects:load-sch', id),
    saveSch: (id, doc) => invoke('projects:save-sch', id, doc),
    rename: (id, name) => invoke('projects:rename', id, name),
    remove: (id) => invoke('projects:remove', id),
    collabInfo: (id) => invoke('projects:collab-info', id),
    setCollab: (id, enabled) => invoke('projects:set-collab', id, enabled),
    setMemberRole: (id, userId, role) => invoke('projects:set-member-role', id, userId, role),
    removeMember: (id, userId) => invoke('projects:remove-member', id, userId),
    join: (code) => invoke('projects:join', code),
    libraryGet: (id) => invoke('projects:library-get', id),
    librarySave: (id, components) => invoke('projects:library-save', id, components)
  },
  dialog: {
    openFiles: () => invoke('dialog:open-files'),
    chooseDir: () => invoke('dialog:choose-dir')
  },
  fs: {
    writeFiles: (dir, files) => invoke('fs:write-files', dir, files)
  },
  windowCtl: {
    setBgMaterial: (material) => invoke('window:bg-material', material),
    setZoom: (factor) => invoke('window:zoom', factor),
    setThemeSource: (theme) => invoke('window:theme', theme),
    setDirty: (flag) => ipcRenderer.send('window:set-dirty', flag)
  },
  auth: {
    current: () => invoke('auth:current'),
    register: (name, password) => invoke('auth:register', name, password),
    login: (name, password) => invoke('auth:login', name, password),
    logout: () => invoke('auth:logout'),
    reset: () => invoke('auth:reset'),
    token: () => invoke('auth:token'),
    serverBase: () => invoke('auth:server-base'),
    changeName: (name) => invoke('auth:change-name', name),
    changePassword: (oldPassword, newPassword) => invoke('auth:change-password', oldPassword, newPassword),
    onExpired: (cb) => {
      const listener = (): void => cb()
      ipcRenderer.on('auth:expired', listener)
      return () => {
        ipcRenderer.removeListener('auth:expired', listener)
      }
    }
  },
  points: {
    me: () => invoke('points:me'),
    checkin: () => invoke('points:checkin'),
    ledger: (limit, beforeId, kind) => invoke('points:ledger', limit, beforeId, kind),
    packages: () => invoke('points:packages'),
    redeem: (code) => invoke('points:redeem', code),
    createOrder: (packageId) => invoke('points:create-order', packageId),
    getOrder: (orderId) => invoke('points:get-order', orderId)
  },
  chat: {
    get: (projectId) => invoke('chat:get', projectId),
    save: (projectId, data) => invoke('chat:save', projectId, data),
    remove: (projectId) => invoke('chat:remove', projectId)
  },
  showcase: {
    list: (q) => invoke('showcase:list', q ?? ''),
    get: (id) => invoke('showcase:get', id),
    publish: (payload) => invoke('showcase:publish', payload),
    remove: (id) => invoke('showcase:remove', id),
    gerber: (id, gid) => invoke('showcase:gerber', id, gid),
    download: (id, gid) => invoke('showcase:download', id, gid),
    downloadAll: (id) => invoke('showcase:downloadAll', id),
    like: (id) => invoke('showcase:like', id),
    tip: (id) => invoke('showcase:tip', id),
    follow: (userId) => invoke('showcase:follow', userId),
    unfollow: (userId) => invoke('showcase:unfollow', userId),
    followingList: () => invoke('showcase:following'),
    userProfile: (userId) => invoke('showcase:user', userId),
    mine: () => invoke('showcase:mine'),
    refresh: (id) => invoke('showcase:refresh', id),
    update: (id, payload) => invoke('showcase:update', id, payload)
  },
  library: {
    get: () => invoke('library:get'),
    save: (components) => invoke('library:save', components)
  },
  plugins: {
    installed: () => invoke('plugins:installed'),
    pickZip: () => invoke('plugins:pick-zip'),
    installZip: (path) => invoke('plugins:install-zip', path),
    pickImage: () => invoke('plugins:pick-image'),
    uninstall: (id) => invoke('plugins:uninstall', id),
    setEnabled: (id, enabled) => invoke('plugins:set-enabled', id, enabled),
    market: (q, category, sort) => invoke('plugins:market', q ?? '', category ?? '', sort ?? ''),
    detail: (id) => invoke('plugins:detail', id),
    mine: () => invoke('plugins:mine'),
    download: (id) => invoke('plugins:download', id),
    publish: (path, visibility, meta, changelog) => invoke('plugins:publish', path, visibility, meta ?? null, changelog ?? ''),
    updateMeta: (id, patch) => invoke('plugins:update-meta', id, patch),
    publishVersion: (id, path, changelog, version) => invoke('plugins:publish-version', id, path, changelog ?? '', version ?? ''),
    removeCloud: (id) => invoke('plugins:remove-cloud', id),
    drafts: () => invoke('plugins:drafts'),
    draftGet: (id) => invoke('plugins:draft-get', id),
    draftSave: (draft) => invoke('plugins:draft-save', draft),
    draftDelete: (id) => invoke('plugins:draft-delete', id),
    draftInstall: (id) => invoke('plugins:draft-install', id),
    draftPublish: (id, visibility) => invoke('plugins:draft-publish', id, visibility),
    draftExport: (id) => invoke('plugins:draft-export', id)
  },
  updater: {
    check: () => invoke('updater:check'),
    open: (url) => invoke('updater:open', url)
  }
}

contextBridge.exposeInMainWorld('minihub', api)
