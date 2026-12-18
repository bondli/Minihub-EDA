// 登录接入缝：后续接入服务器登录后在此实现。
export interface AuthUser {
  id: string
  name: string
}

export function useAuth(): { user: AuthUser | null; ready: boolean } {
  return { user: null, ready: false }
}
