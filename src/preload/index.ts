// 用途：contextBridge 暴露 window.minihub，把调用转成 ipcRenderer.invoke。
import { contextBridge, ipcRenderer } from 'electron'
import type { MinihubAPI } from './api'

const api: MinihubAPI = {
  projects: {
    list: () => ipcRenderer.invoke('projects:list'),
    create: (name) => ipcRenderer.invoke('projects:create', name),
    load: (id) => ipcRenderer.invoke('projects:load', id),
    save: (id, doc) => ipcRenderer.invoke('projects:save', id, doc),
    loadSch: (id) => ipcRenderer.invoke('projects:load-sch', id),
    saveSch: (id, doc) => ipcRenderer.invoke('projects:save-sch', id, doc),
    rename: (id, name) => ipcRenderer.invoke('projects:rename', id, name),
    remove: (id) => ipcRenderer.invoke('projects:remove', id)
  },
  dialog: {
    openFiles: () => ipcRenderer.invoke('dialog:open-files'),
    chooseDir: () => ipcRenderer.invoke('dialog:choose-dir')
  },
  fs: {
    writeFiles: (dir, files) => ipcRenderer.invoke('fs:write-files', dir, files)
  },
  windowCtl: {
    setBgMaterial: (material) => ipcRenderer.invoke('window:bg-material', material),
    setThemeSource: (theme) => ipcRenderer.invoke('window:theme', theme)
  },
  auth: {
    current: () => ipcRenderer.invoke('auth:current'),
    register: (name, password) => ipcRenderer.invoke('auth:register', name, password),
    login: (name, password) => ipcRenderer.invoke('auth:login', name, password),
    logout: () => ipcRenderer.invoke('auth:logout'),
    reset: () => ipcRenderer.invoke('auth:reset'),
    token: () => ipcRenderer.invoke('auth:token'),
    changeName: (name) => ipcRenderer.invoke('auth:change-name', name),
    changePassword: (oldPassword, newPassword) => ipcRenderer.invoke('auth:change-password', oldPassword, newPassword)
  },
  chat: {
    get: (projectId) => ipcRenderer.invoke('chat:get', projectId),
    save: (projectId, data) => ipcRenderer.invoke('chat:save', projectId, data),
    remove: (projectId) => ipcRenderer.invoke('chat:remove', projectId)
  },
  showcase: {
    list: (q) => ipcRenderer.invoke('showcase:list', q ?? ''),
    get: (id) => ipcRenderer.invoke('showcase:get', id),
    publish: (payload) => ipcRenderer.invoke('showcase:publish', payload),
    remove: (id) => ipcRenderer.invoke('showcase:remove', id),
    gerber: (id, gid) => ipcRenderer.invoke('showcase:gerber', id, gid),
    download: (id, gid) => ipcRenderer.invoke('showcase:download', id, gid),
    downloadAll: (id) => ipcRenderer.invoke('showcase:downloadAll', id)
  },
  library: {
    get: () => ipcRenderer.invoke('library:get'),
    save: (components) => ipcRenderer.invoke('library:save', components)
  },
  updater: {
    check: () => ipcRenderer.invoke('updater:check'),
    open: (url) => ipcRenderer.invoke('updater:open', url)
  }
}

contextBridge.exposeInMainWorld('minihub', api)