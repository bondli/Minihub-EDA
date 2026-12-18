// 用途：更新检测接入缝（后续接 electron-updater + GitHub Releases），当前为占位 no-op。
// 更新检测：由他人提供源码，后续合并到本模块。
// 预期接入方式（electron-updater，配合 electron-builder.yml 的 publish: github）：
//   import { autoUpdater } from 'electron-updater'
//   autoUpdater.checkForUpdatesAndNotify()
// 合并前请勿移除 initUpdater() 的调用点（src/main/index.ts）。
export function initUpdater(): void {
  // TODO(minihub): 待合并更新检测源码
}