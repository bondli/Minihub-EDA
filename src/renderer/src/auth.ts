// 用途：渲染层认证的旧接入点（已被 IPC auth + LoginView/AccountView 取代，保留占位）。
// 登录接入缝：后续接入服务器登录后在此实现。
export interface AuthUser {
  id: string
  name: string
}

export function useAuth(): { user: AuthUser | null; ready: boolean } {
  return { user: null, ready: false }
}