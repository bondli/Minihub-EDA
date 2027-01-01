// 用途：打包后钩子：用 rcedit（Windows 宿主）或 resedit（macOS / Linux 宿主，纯 JS）写入 exe 图标与版本信息（ProductName/FileDescription/Company/版本）。
const { execFileSync } = require('child_process')
const fs = require('fs')
const path = require('path')

async function afterPack(context) {
  if (context.electronPlatformName !== 'win32') return
  const exe = path.join(context.appOutDir, context.packager.appInfo.productFilename + '.exe')
  const icon = path.join(__dirname, 'icon.ico')
  const ver = context.packager.appInfo.version
  const meta = {
    ProductName: 'Minihub EDA',
    FileDescription: 'Minihub EDA',
    CompanyName: 'Minihub',
    LegalCopyright: 'Minihub'
  }

  if (process.platform === 'win32') {
    const rcedit = path.join(__dirname, 'rcedit-x64.exe')
    const args = [exe, '--set-icon', icon, '--set-file-version', ver, '--set-product-version', ver]
    for (const [k, v] of Object.entries(meta)) args.push('--set-version-string', k, v)
    execFileSync(rcedit, args, { stdio: 'inherit' })
    console.log('[afterPack] rcedit applied icon & metadata to ' + exe)
    return
  }

  // 非 Windows 宿主（如 macOS 上打 Windows 包）：用纯 JS 的 resedit 写 PE 资源
  const ResEdit = require('resedit')
  const PE = require('pe-library')
  const peFile = PE.NtExecutable.from(fs.readFileSync(exe), { ignoreCert: true })
  const res = PE.NtExecutableResource.from(peFile)

  // 图标：替换第一个图标组（Electron 默认图标组 ID 为 1）
  const iconFile = ResEdit.Data.IconFile.from(fs.readFileSync(icon))
  ResEdit.Resource.IconGroupEntry.replaceIconsForResource(res.entries, 1, 1033, iconFile.icons.map((i) => i.data))

  // 版本信息
  const vi = ResEdit.Resource.VersionInfo.fromEntries(res.entries)[0] || ResEdit.Resource.VersionInfo.createEmpty()
  const parts = ver.split('.').map((n) => parseInt(n, 10) || 0)
  while (parts.length < 4) parts.push(0)
  vi.setStringValues({ lang: 1033, codepage: 1200 }, { ...meta, FileVersion: ver, ProductVersion: ver, OriginalFilename: 'Minihub EDA.exe', InternalName: 'Minihub EDA' }, true)
  vi.setFileVersion(parts[0], parts[1], parts[2], parts[3], 1033)
  vi.setProductVersion(parts[0], parts[1], parts[2], parts[3], 1033)
  vi.outputToResourceEntries(res.entries)
  res.outputResource(peFile)
  fs.writeFileSync(exe, Buffer.from(peFile.generate()))
  console.log('[afterPack] resedit applied icon & metadata to ' + exe)
}
module.exports = afterPack
module.exports.default = afterPack
