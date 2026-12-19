// 用途：window.minihub 对外 API 的 TypeScript 类型：projects / dialog / fs / auth / windowCtl。
export interface ProjectSummary {
  id: string
  name: string
  updatedAt: number
  stats: { footprints: number; traces: number; vias: number; copper: number; outline: number }
  preview: { outline: number[][][]; parts: number[][] }
}

export interface OpenedFile {
  name: string
  content: string
}

export interface AuthUser {
  id: string
  name: string
  createdAt: number
}

export interface MinihubAPI {
  projects: {
    list(): Promise<ProjectSummary[]>
    create(name: string): Promise<string>
    load(id: string): Promise<Record<string, unknown>>
    save(id: string, doc: unknown): Promise<boolean>
    loadSch(id: string): Promise<Record<string, unknown>>
    saveSch(id: string, doc: unknown): Promise<boolean>
    rename(id: string, name: string): Promise<boolean>
    remove(id: string): Promise<void>
  }
  dialog: {
    openFiles(): Promise<OpenedFile[]>
    chooseDir(): Promise<string | null>
  }
  fs: {
    writeFiles(dir: string, files: { name: string; content: string }[]): Promise<number>
  }
  windowCtl: {
    setBgMaterial(material: 'mica' | 'acrylic' | 'tabbed' | 'auto' | 'none'): Promise<boolean>
    setThemeSource(theme: 'dark' | 'light'): Promise<boolean>
  }
  auth: {
    current(): Promise<AuthUser | null>
    register(name: string, password: string): Promise<AuthUser>
    login(name: string, password: string): Promise<AuthUser>
    logout(): Promise<boolean>
    reset(): Promise<boolean>
    token(): Promise<string>
    changeName(name: string): Promise<AuthUser>
    changePassword(oldPassword: string, newPassword: string): Promise<boolean>
  }
  chat: {
    get(projectId: string): Promise<{ data: unknown | null; updatedAt: number | null }>
    save(projectId: string, data: unknown): Promise<boolean>
    remove(projectId: string): Promise<boolean>
  }
  showcase: {
    list(q?: string): Promise<ShowcaseListResult>
    get(id: number): Promise<ShowcaseDetail>
    publish(payload: ShowcasePublishPayload): Promise<{ id: number }>
    remove(id: number): Promise<boolean>
    gerber(id: number, gid: number): Promise<{ id: number; name: string; size: number; content: string }>
    download(id: number, gid: number): Promise<{ saved: boolean; path?: string }>
    downloadAll(id: number): Promise<{ saved: boolean; count?: number; path?: string; error?: string }>
  }
  library: {
    get(): Promise<unknown[]>
    save(components: unknown[]): Promise<boolean>
  }
  updater: {
    check(): Promise<UpdateInfo>
    open(url: string): Promise<boolean>
  }
}
export interface ShowcasePreview {
  outline: number[][][]
  parts: number[][]
}

export interface ShowcaseItem {
  id: number
  author: string
  name: string
  description: string
  tags: string[]
  preview: ShowcasePreview | null
  gerberCount: number
  allowDownload: boolean
  createdAt: number
  updatedAt: number
  mine: boolean
}

export interface ShowcaseListResult {
  projects: ShowcaseItem[]
}

export interface ShowcaseDetail {
  id: number
  author: string
  name: string
  description: string
  tags: string[]
  preview: ShowcasePreview | null
  doc: Record<string, unknown> | null
  sch: Record<string, unknown> | null
  gerbers: { id: number; name: string; size: number }[]
  allowDownload: boolean
  createdAt: number
  updatedAt: number
  mine: boolean
}

export interface ShowcasePublishPayload {
  name: string
  description: string
  tags: string
  doc: unknown
  sch?: unknown
  preview: ShowcasePreview | null
  gerbers: { name: string; content: string }[]
  allowDownload: boolean
}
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