// 用途：全局声明 Window.minihub: MinihubAPI，并 re-export 类型。
import type { MinihubAPI } from '../../../preload/api'

declare global {
  interface Window {
    minihub: MinihubAPI
  }
}

export type { MinihubAPI, ProjectSummary, CollabInfo, CollabMember, OpenedFile, AuthUser, ShowcaseItem, ShowcaseDetail, ShowcasePreview, ShowcaseListResult, ShowcasePublishPayload, ShowcaseUpdatePayload, ShowcaseAuthor, ShowcaseUserProfile, UpdateInfo, UpdateAsset, PointsMe, PointPackage, PointsPackages, PointLedgerEntry, PointsCheckinResult, PointsRedeemResult, PointsPayOrder, PointsPayOrderResult, PluginVisibility, PluginManifest, PluginSource, InstalledPluginInfo, PluginSummary, PluginDetail, PluginVersion, PluginMetaInput, PluginUpdatePatch, PluginPublishVersionResult, PluginZipInspect, PluginDraft, PluginUploadResult } from '../../../preload/api'