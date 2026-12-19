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
  }
  chat: {
    get(projectId: string): Promise<{ data: unknown | null; updatedAt: number | null }>
    save(projectId: string, data: unknown): Promise<boolean>
    remove(projectId: string): Promise<boolean>
  }
}