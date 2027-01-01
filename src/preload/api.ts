// 用途：window.minihub 对外 API 的 TypeScript 类型：projects / dialog / fs / auth / windowCtl。
export interface ProjectSummary {
  id: string
  name: string
  updatedAt: number
  stats: { footprints: number; traces: number; vias: number; copper: number; outline: number }
  preview: { outline: number[][][]; parts: number[][] }
  role?: 'owner' | 'edit' | 'read'
  collab?: boolean
  teamCode?: string | null
  ownerId?: number
  ownerName?: string
  memberCount?: number
}

export interface CollabMember {
  userId: number
  name: string
  role: 'owner' | 'edit' | 'read'
  joinedAt?: number | null
}

export interface CollabInfo {
  id: string
  name: string
  collab: boolean
  teamCode: string | null
  ownerId: number
  ownerName: string
  members: CollabMember[]
  myRole?: 'owner' | 'edit' | 'read'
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
    collabInfo(id: string): Promise<CollabInfo>
    setCollab(id: string, enabled: boolean): Promise<CollabInfo>
    setMemberRole(id: string, userId: number, role: 'edit' | 'read'): Promise<CollabInfo>
    removeMember(id: string, userId: number): Promise<CollabInfo>
    join(code: string): Promise<{ id: string; name: string; role: string }>
    libraryGet(id: string): Promise<unknown[]>
    librarySave(id: string, components: unknown[]): Promise<boolean>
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
    setThemeSource(theme: 'dark' | 'light' | 'system'): Promise<boolean>
    /** 设置窗口 webContents 的缩放倍率（0.5~2，界面缩放插件使用） */
    setZoom(factor: number): Promise<boolean>
    setDirty(flag: boolean): void
  }
  auth: {
    current(): Promise<AuthUser | null>
    register(name: string, password: string): Promise<AuthUser>
    login(name: string, password: string): Promise<AuthUser>
    logout(): Promise<boolean>
    reset(): Promise<boolean>
    token(): Promise<string>
    serverBase(): Promise<string>
    changeName(name: string): Promise<AuthUser>
    changePassword(oldPassword: string, newPassword: string): Promise<boolean>
    /** 主进程发现登录态失效（401）时触发；返回取消订阅函数 */
    onExpired(cb: () => void): () => void
  }
  points: {
    me(): Promise<PointsMe>
    checkin(): Promise<PointsCheckinResult>
    ledger(limit?: number, beforeId?: number, kind?: 'consume' | 'earn'): Promise<{ entries: PointLedgerEntry[]; total: number; hasMore: boolean }>
    packages(): Promise<PointsPackages>
    redeem(code: string): Promise<PointsRedeemResult>
    createOrder(packageId: string): Promise<PointsPayOrderResult>
    getOrder(orderId: number): Promise<PointsPayOrderResult>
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
    like(id: number): Promise<{ liked: boolean; likeCount: number }>
    tip(id: number): Promise<{ ok: boolean; tipId: number; cost: number; fee: number; net: number; balance: number; tipCount: number; tipTotal: number }>
    follow(userId: number): Promise<{ following: boolean; followers: number }>
    unfollow(userId: number): Promise<{ following: boolean; followers: number }>
    followingList(): Promise<{ users: ShowcaseAuthor[] }>
    userProfile(userId: number): Promise<ShowcaseUserProfile>
    mine(): Promise<ShowcaseListResult>
    refresh(id: number): Promise<{ ok: boolean; id: number; sourceName: string; updatedAt: number }>
    update(id: number, payload: ShowcaseUpdatePayload): Promise<{ ok: boolean; id: number; name?: string; updatedAt: number }>
  }
  library: {
    get(): Promise<unknown[]>
    save(components: unknown[]): Promise<boolean>
  }
  plugins: {
    installed(): Promise<InstalledPluginInfo[]>
    pickZip(): Promise<PluginZipInspect | null>
    installZip(path: string): Promise<InstalledPluginInfo>
    /** 插件界面扩展：弹出系统文件框选一张本地图片（壁纸用），返回原始图片的 dataURL；取消返回 null */
    pickImage(): Promise<{ name: string; dataUrl: string } | null>
    uninstall(id: string): Promise<boolean>
    setEnabled(id: string, enabled: boolean): Promise<boolean>
    market(q?: string, category?: string, sort?: string): Promise<{ plugins: PluginSummary[] }>
    detail(id: number): Promise<PluginDetail>
    mine(): Promise<{ plugins: PluginSummary[] }>
    download(id: number): Promise<InstalledPluginInfo>
    publish(path: string, visibility: PluginVisibility, meta?: PluginMetaInput | null, changelog?: string): Promise<PluginUploadResult>
    updateMeta(id: number, patch: PluginUpdatePatch): Promise<{ ok: boolean; plugin: PluginDetail }>
    publishVersion(id: number, path: string, changelog?: string, version?: string): Promise<PluginPublishVersionResult>
    removeCloud(id: number): Promise<boolean>
    drafts(): Promise<PluginDraft[]>
    draftGet(id: string): Promise<PluginDraft | null>
    draftSave(draft: { id?: string; title: string; files: Record<string, string> }): Promise<PluginDraft>
    draftDelete(id: string): Promise<boolean>
    draftInstall(id: string): Promise<InstalledPluginInfo>
    draftPublish(id: string, visibility: PluginVisibility): Promise<PluginUploadResult>
    draftExport(id: string): Promise<{ saved: boolean; path?: string }>
  }
  updater: {
    check(): Promise<UpdateInfo>
    open(url: string): Promise<boolean>
  }
}
export interface PointsMe {
  balance: number
  totalEarned: number
  totalSpent: number
  checkedInToday: boolean
  streak: number
  todayReward: number
  nextReward: number
  tokensPerPoint: number
  signupBonus: number
  checkinBase: number
  checkinDay7: number
}

export interface PointPackage {
  id: string
  name: string
  priceCents: number
  price: number
  points: number
  bonus: number
}

export interface PointsPackages {
  packages: PointPackage[]
  redeemEnabled: boolean
  tokensPerPoint: number
}

export interface PointLedgerEntry {
  id: number
  delta: number
  balanceAfter: number
  type: string
  note: string
  createdAt: number
}

export interface PointsCheckinResult {
  ok: boolean
  alreadyCheckedIn: boolean
  reward: number
  streak: number
  balance: number
}

export interface PointsRedeemResult {
  ok: boolean
  points: number
  balance: number
}

export interface PointsPayOrder {
  id: number
  orderNo: string
  packageId: string
  packageName: string
  priceCents: number
  price: number
  points: number
  status: 'pending' | 'paid' | 'expired' | 'closed'
  qrUrl: string
  createdAt: number
  expiresAt: number
  paidAt: number | null
}

export interface PointsPayOrderResult {
  order: PointsPayOrder
  balance: number
}

export interface ShowcasePreview {
  outline: number[][][]
  parts: number[][]
}

export interface ShowcaseItem {
  id: number
  authorId: number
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
  following: boolean
  liked?: boolean
  likeCount?: number
  tipCount?: number
  tipTotal?: number
  views: number
}

export interface ShowcaseListResult {
  projects: ShowcaseItem[]
}

export interface ShowcaseAuthor {
  id: number
  name: string
  followers: number
  projectCount: number
  following: boolean
  mine: boolean
}

export interface ShowcaseUserProfile {
  user: ShowcaseAuthor
  projects: ShowcaseItem[]
}

export interface ShowcaseDetail {
  id: number
  authorId: number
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
  following: boolean
  liked?: boolean
  likeCount?: number
  tipCount?: number
  tipTotal?: number
  views: number
}

export interface ShowcasePublishPayload {
  /** 源云端项目 id（用于「更新到目前项目」定位原项目） */
  projectId?: string
  name: string
  description: string
  tags: string
  doc: unknown
  sch?: unknown
  preview: ShowcasePreview | null
  gerbers: { name: string; content: string }[]
  allowDownload: boolean
}

/** 修改已发布项目（个人项目管理 → 修改）：不传的字段保持不变 */
export interface ShowcaseUpdatePayload {
  name?: string
  description?: string
  tags?: string
  allowDownload?: boolean
  /** 传了就整体替换该项目的 Gerber 文件列表 */
  gerbers?: { name: string; content: string }[]
  /** true：同时把板图 / 原理图 / 预览刷新为云端项目的最新内容 */
  refresh?: boolean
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

export type PluginVisibility = 'public' | 'private'

export interface PluginManifest {
  id: string
  name: string
  version: string
  description?: string
  author?: string
  icon?: string
  category?: string
  tags?: string[]
  entry?: string
  minAppVersion?: string
  homepage?: string
}

export type PluginSource = 'local' | 'market' | 'cloud' | 'dev'

export interface InstalledPluginInfo {
  /** 插件清单里的 id（pluginKey） */
  id: string
  version: string
  manifest: PluginManifest
  entrySource: string
  source: PluginSource
  installedAt: number
  enabled: boolean
}

export interface PluginSummary {
  id: number
  pluginKey: string
  name: string
  version: string
  description: string
  author: string
  category: string
  tags: string[]
  iconDataUrl: string | null
  downloads: number
  visibility: PluginVisibility
  mine: boolean
  createdAt: number
  updatedAt: number
  zipSize: number
}

export interface PluginVersion {
  version: string
  /** 该版本的更新内容介绍 */
  changelog: string
  zipSize: number
  createdAt: number
}

export interface PluginDetail extends PluginSummary {
  manifest: PluginManifest | null
  readme: string
  versions: PluginVersion[]
}

/** 上传/编辑插件时可覆盖的详情字段（不传则使用 zip 清单里的值） */
export interface PluginMetaInput {
  name?: string
  /** 版本号（上传表单里手写；不传用 zip 清单里的 version） */
  version?: string
  description?: string
  category?: string
  tags?: string[]
  readme?: string
  homepage?: string
}

export interface PluginUpdatePatch extends PluginMetaInput {
  visibility?: PluginVisibility
}

export interface PluginPublishVersionResult {
  ok: boolean
  updated: boolean
  version: string
  plugin: PluginDetail
}

export interface PluginZipInspect {
  path: string
  manifest: PluginManifest
  fileCount: number
  files: string[]
  size: number
  readme: string
  iconDataUrl: string | null
}

export interface PluginDraft {
  id: string
  title: string
  files: Record<string, string>
  createdAt: number
  updatedAt: number
}

export interface PluginUploadResult {
  plugin: PluginSummary
  updated: boolean
  installed: InstalledPluginInfo
}


