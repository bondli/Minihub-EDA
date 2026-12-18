import type { MinihubAPI } from '../../../preload/api'

declare global {
  interface Window {
    minihub: MinihubAPI
  }
}

export type { MinihubAPI, ProjectSummary, OpenedFile, AuthUser } from '../../../preload/api'
