// 用途：打包后钩子：用 rcedit 写入 exe 图标与版本信息（ProductName/FileDescription/Company/版本）。
const { execFileSync } = require('child_process')
const path = require('path')

async function afterPack(context) {
  if (context.electronPlatformName !== 'win32') return
  const exe = path.join(context.appOutDir, context.packager.appInfo.productFilename + '.exe')
  const rcedit = path.join(__dirname, 'rcedit-x64.exe')
  const icon = path.join(__dirname, 'icon.ico')
  const ver = context.packager.appInfo.version
  const args = [
    exe,
    '--set-icon', icon,
    '--set-file-version', ver,
    '--set-product-version', ver,
    '--set-version-string', 'ProductName', 'Minihub EDA',
    '--set-version-string', 'FileDescription', 'Minihub EDA',
    '--set-version-string', 'CompanyName', 'Minihub',
    '--set-version-string', 'LegalCopyright', 'Minihub'
  ]
  execFileSync(rcedit, args, { stdio: 'inherit' })
  console.log('[afterPack] rcedit applied icon & metadata to ' + exe)
}
module.exports = afterPack
module.exports.default = afterPack