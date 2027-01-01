// @ts-nocheck
// 用途：创造模式（插件生成）Agent：系统提示、API 指南、模板文件、草稿校验、STUDIO_TOOLS 工具执行与多步对话循环。（由 Minihub EDA 1.0.0 发布包中未压缩的 renderer bundle 原样还原，逻辑与发布版一致）。
import { PLUGIN_MANIFEST_FILE, validatePluginManifest, normalizeZipPath, MAX_DRAFT_FILES, MAX_DRAFT_FILE_BYTES, MAX_PLUGIN_ZIP_BYTES } from './pluginManifest'
import { callModel } from '@/agent/llm'

const PLUGIN_CATEGORY_LABELS = {
  agent: "智能体",
  pcb: "布线设计",
  library: "元件封装",
  drc: "设计检查",
  productivity: "效率工具",
  other: "其他"
};
const PLUGIN_API_GUIDE = `# Minihub EDA 插件开发指南

## 插件目录结构
- minihub-plugin.json：插件清单（必需）
- src/index.js：入口文件（默认），导出 apply(ctx)；也可以直接在顶层调用 ctx.registerTool / ctx.registerCommand
- README.md：使用说明（推荐）
- 其它资源文件：图标（如 icon.svg / icon.png，≤48KB）等

## minihub-plugin.json
{
  "id": "board-report",              // 必填，2~48 位小写字母/数字/._-，以字母或数字开头；全局唯一标识
  "name": "板子统计报告",             // 必填，≤60 字
  "version": "1.0.0",                // 必填，x.y.z；每次改动功能后递增
  "description": "一句话说明",         // ≤500 字
  "author": "作者名",                 // 可选
  "category": "productivity",        // agent / pcb / library / drc / productivity / other
  "tags": ["统计", "示例"],           // 最多 8 个
  "entry": "src/index.js",           // 可选，默认 src/index.js，必须是 .js/.mjs/.cjs
  "icon": "icon.svg",                // 可选，相对路径
  "minAppVersion": "1.0.0"           // 可选
}

## 入口文件写法（普通脚本，不支持 import/export）
module.exports = {
  apply(ctx) {
    ctx.registerTool({
      name: 'count_components',       // 3~40 位小写字母/数字/下划线，字母开头；不能与内置工具重名
      description: '统计当前 PCB 上各元件值的数量',
      parameters: { type: 'object', properties: { prefix: { type: 'string' } } },  // JSON Schema
      readOnly: true,                 // 可选：只读工具在计划模式下也允许被 Agent 调用
      execute(args) {                 // 同步执行，返回对象或字符串（不要返回 Promise）
        const doc = ctx.board.getDoc()
        if (!doc) return { ok: false, error: '当前没有打开的项目' }
        return { ok: true, total: doc.footprints.length }
      }
    })

    ctx.registerCommand({
      id: 'report',
      title: '生成板子统计',
      description: '在「插件生态 → 已安装」里点击运行',
      run() {                          // 返回字符串（也可以是 async 函数返回 Promise<string>）
        const s = ctx.board.summary()
        return s ? ('元件 ' + s.footprints + ' · 走线 ' + s.traces + ' · 过孔 ' + s.vias) : '当前没有打开的项目'
      }
    })

    // 给用户直接用的功能：注册 toolbar 前端 → 编辑器顶栏下方的插件工具栏多出「板子统计」按钮，点开是插件自己的界面
    ctx.ui.registerPanel({
      id: 'stats',
      title: '板子统计',
      description: '当前板子的元件 / 走线 / 过孔 / 网络数量',
      placement: 'editor.bar',         // 放在哪个页面区域由你决定：'editor.bar' 编辑器插件栏 / 'editor.topbar' 编辑器顶栏 / 'editor.tools' 工具选项栏 / 'editor.left' 左侧面板 / 'editor.right' 右侧面板 / 'editor.canvas' 画布上（可给 at 方位或 px 偏移）/ 'home.bar' / 'home.topbar' / 'home.main' / 'home.sidebar' / 'appearance'；不写时写了 button/icon 就当 'editor.bar'
      button: '板子统计',               // 工具栏按钮文字（2~6 个字）
      icon: 'chart',                   // 图标：table / list / check / card / chart / drill / ruler / net / doc / layers / calc / info / puzzle
      order: 10,
      describe() {                     // 每次打开 / 刷新时调用，返回纯数据
        const s = ctx.board.summary()
        if (!s) return { status: '未打开项目', blocks: [{ id: 'empty', kind: 'text', text: '先打开一个项目再来看统计' }] }
        return {
          status: '元件 ' + s.footprints + ' · 走线 ' + s.traces + ' · 过孔 ' + s.vias,
          blocks: [
            { id: 'stats', kind: 'stats', items: [{ label: '元件', value: s.footprints }, { label: '网络', value: s.nets.length }] },
            { id: 'nets', kind: 'list', items: s.nets.map(function (n) { return { title: n, tone: 'info' } }) }
          ]
        }
      },
      interact(blockId, itemId) { return '' }   // 用户点了面板里的按钮/选项时调用；return 的字符串会提示在面板下方
    })
  }
}
也可以用函数式导出：function apply(ctx) { ... }；module.exports = { apply }

## ctx API
- ctx.plugin：{ id, name, version }
- ctx.registerTool(def)：给内置 PCB Agent 增加工具。模型会自动发现并调用；execute(args) 同步返回结果对象。
- ctx.registerCommand(def)：注册命令。用户在「插件生态 → 已安装」点击运行，返回值（字符串）展示给用户；run 可以写成 async 函数返回 Promise<string>。命令只是快捷动作（如"换一种风格"）；凡是用户要拿来用的功能（清单 / 报告 / 检查 / 统计 / 导出），都要像下面那样用 ctx.ui.registerPanel 写插件前端，让应用里多出属于这个插件的按钮和界面，不要只注册命令。
- ctx.board.getDoc()：当前打开项目的 PCB 文档克隆；没有打开项目时为 null。
  文档结构：{ name, outline:[ [{x,y},...], ... ], footprints:[ { id, ref, value, libraryId, x, y, rotation, pads:[ { id, pin, net, x, y, width, height } ] } ],
  traces:[ { id, net, layer, width, points:[{x,y}] } ], vias:[ { id, net, x, y, drill, diameter } ], copper, rules, layers }
- ctx.board.summary()：{ name, footprints, traces, vias, nets } 或 null
- ctx.board.applyActions(actions)：执行编辑器修改动作（与内置 Agent 同一套 AgentAction），返回 { applied:[], errors:[] }：
  place-footprint{libraryId,x,y,rotation?,ref?} / move-footprint{id,x,y} / rotate-footprint{id,delta} / add-trace{net?,layer,width?,points} /
  add-via{net?,x,y,drill?,diameter?} / delete{ids} / set-trace-points{id,points} / set-trace-point{id,index,point} / set-net{target,id,net}
- ctx.log(...args)：输出调试日志

## 界面扩展（ctx.ui / ctx.storage）
插件沙箱里没有 window/document，想让插件改变界面外观（换壁纸、改配色风格、护眼遮罩、缩放等）一律通过 ctx.ui：
- ctx.ui.setStyle(styleId, css)：向整个界面注入一段全局 CSS；同一 styleId 再次调用会覆盖内容。多个 styleId 互不影响。
- ctx.ui.removeStyle(styleId) / ctx.ui.clearStyles()：移除一段 / 全部由本插件注入的样式。
- ctx.ui.setWallpaper(spec)：设置铺在界面底层的壁纸（宿主创建固定图层，位于页面内容之下、可透过卡片/面板空白处看到）。
  spec 可以是字符串（CSS 背景图，如 'linear-gradient(...)'），也可以是对象：
  { image: 'linear-gradient(...) 或 url(...) 或 data:image/... 或 https://...', color?: '#0b1020'（底色）, size?: 'cover'（支持多背景逗号分隔）,
    position?: 'center', repeat?: 'no-repeat' | 'repeat', blur?: 0~40（模糊 px）, dim?: 0~1（压暗遮罩）, opacity?: 0~1, tint?: 'rgba(...)'（自定义遮罩色）,
    dark?: {同名字段...}（仅深色主题生效的覆盖项）, light?: {同名字段...}（仅浅色主题生效的覆盖项） }
  壁纸会按 html 的 data-theme 自动选深/浅主题覆盖项，切换主题时实时重绘；给浅色主题配浅色壁纸、深色主题配深色壁纸，页面文字才清晰。
- ctx.ui.clearWallpaper()：清除本插件设置的壁纸。
- ctx.ui.setZoom(factor)：调整整个窗口的缩放倍率（0.5~2，1 为 100%）。
- ctx.ui.pickImage(options?)：弹出系统文件框选一张本地图片，返回 Promise<{ name, dataUrl, width, height } | null>（已压缩成 JPEG dataURL，可直接传给 setWallpaper 的 image）；用户取消返回 null。options 可传 { maxSide: 1920 }。
- ctx.ui.registerPanel(def)：注册插件前端（插件自己的界面）。placement 不强制、不限制：写「页面区域」的名字即可；按钮会像原生按钮一样嵌进那个区域的布局里，随页面布局、滚动、切换页面变化（只属于那个页面）。用户之后也能在按钮弹窗的「显示位置」里改。
  · 不写 placement：写了 button 或 icon → 当作 'editor.bar'（编辑器插件栏）；都没写 → 当作 'appearance'（常驻设置面板，渲染在左侧「外观」页和「插件生态 → 已安装」的插件卡片里）。
  · 页面区域（PAGE_REGIONS，直接写这些名字，或者用对象 { region, at?, direction? }）：
    - 'editor.bar'：编辑器（项目画板界面）顶栏下方插件栏，读当前打开的板子（旧名 'editor' / 'toolbar' 等价）；BOM、设计审查、板子名片、钻孔表、各种清单/报告/检查这类板级工具放这里最自然；
    - 'editor.topbar'：并进编辑器顶栏右侧（和 飞线 / 网表 / 导出制造文件 排在一起，旧名 'editor-topbar' 等价）；
    - 'editor.tools'：并进画布上方的工具选项栏（走线层 / 线宽 / 栅格 那一行）；
    - 'editor.left'：编辑器左侧面板（元件库）顶部，一块流式按钮区；
    - 'editor.right'：编辑器右侧（属性与图层）面板顶部，一块流式按钮区；
    - 'editor.canvas'：覆盖在画布区里（相对画布容器定位：默认左上角，可用 at 给九宫格方位或 px 偏移，见下）；
    - 'home.bar'：主界面（首页 / 广场 / 插件 / 外观 各页）顶栏下方插件栏，不依赖项目，适合随时能用的工具（旧名 'home' 等价）；
    - 'home.topbar'：并进主界面顶栏右侧；
    - 'home.main'：主界面内容区顶部，随页面内容一起滚动；
    - 'home.sidebar'：主界面左侧导航栏（和 首页 / 广场 / 插件 / 外观 并排的导航项）；
    - 'appearance'：外观页常驻面板（壁纸、配色风格、护眼遮罩、缩放这类设置）。
    别名：'sidebar' → 'home.sidebar'，'canvas' → 'editor.canvas'，'left' → 'editor.left'，'right' → 'editor.right'，'topbar' → 'editor.topbar' 等。
  · 自定义位置：placement: { region, at?, direction? }
    - region：上面任意页面区域名（或别名）；不写 region 时，如果 at 是区域名就用它，否则默认 'editor.canvas'；
    - at：只对覆盖型区域 'editor.canvas' 有效 —— 九宫格方位 'top-left' | 'top-center' | 'top-right' | 'center-left' | 'center' | 'center-right' | 'bottom-left' | 'bottom-center' | 'bottom-right'（默认 'top-left'），
      或 px 偏移 at: { left?: 12, top?: 12, right?: 12, bottom?: 12 } —— 单位 px，相对「画布容器」的四条边（left/top 从画布左上角量起，right/bottom 从画布右下角量起；同方向两边都给时取 left / top）；画布大小变了按钮跟着画布走；
    - direction：'row'（横排，默认）或 'column'（竖排）。
    例：ctx.ui.registerPanel({ id: 'quick-pad', title: '速算器', button: '速算', icon: 'calc', placement: { region: 'editor.canvas', at: 'bottom-right', direction: 'column' }, describe() { ... }, interact() { ... } })
    例：placement: 'editor.right'（直接写区域名）
  def = { id?, title（必填）, description?, order?（数字，小的排前面）, placement?: 页面区域名 | { region, at?, direction? } | 'appearance'（可不写）, button?: 按钮文字（2~6 个字，默认用 title）, icon?: 图标名（table / list / check / card / chart / drill / ruler / net / doc / layers / calc / info / puzzle）, describe(), interact(blockId, itemId) }
  - describe() 每次打开 / 刷新 / 每次点选后调用，返回纯数据：{ status?: '一句话状态', blocks: [区块…] }。没有打开项目时不要抛错，返回一个 text 区块提示即可。
  - interact(blockId, itemId) 在用户点选时调用（可 async，可返回 Promise），返回字符串或 { ok, text } 会显示在面板下方作为提示；随后宿主会重新调用 describe() 刷新。
  - 区块（每个区块都要有 id 和 kind）：
    stats：指标卡。{ id, kind: 'stats', items: [{ label, value, hint?, tone?: 'ok' | 'warn' | 'error' | 'muted' }] }（最多 8 个）
    table：数据表格（可滚动，表头吸顶）。{ id, kind: 'table', label?, columns: [{ key, label, align?: 'left' | 'right' | 'center' }], rows: [{ [key]: 字符串或数字 }], empty?: '没有数据时的提示', note?: '表下注释' }
    list：逐条列表（问题项 / 检查项）。{ id, kind: 'list', label?, items: [{ id?, title, detail?, badge?: '右侧短标签', tone?: 'ok' | 'warn' | 'error' | 'info' }], empty? }
    text：一段文字（可含换行）。{ id, kind: 'text', label?, text }
    actions：操作按钮（复制 CSV / 重新检查…）。{ id, kind: 'actions', items: [{ id, label, description?, variant?: 'primary' | 'outline' | 'destructive' | 'ghost' }] }
    choices：分段选项按钮。{ id, kind: 'choices', label?, value?: 当前选中项 id, options: [{ id, label, hint? }] }
    gallery：图片/壁纸画廊。{ id, kind: 'gallery', label?, columns?: 4, value?: 当前选中项 id, options: [{ id, label, preview: 'CSS background-image 值（linear-gradient(...) 或 url(...)）', previewDark?: '深色主题下用的预览' }] }
    swatches：配色色板。{ id, kind: 'swatches', label?, value?, options: [{ id, label, preview: 'linear-gradient(...)', hint? }] }
  示例（工具/清单类插件的前端）：ctx.ui.registerPanel({ id: 'bom', title: 'BOM 物料清单', description: '按元件值汇总数量与位号', placement: 'editor', button: 'BOM', icon: 'table', order: 10, describe() { const doc = ctx.board.getDoc(); if (!doc) return { status: '未打开项目', blocks: [{ id: 'empty', kind: 'text', text: '先打开一个项目' }] }; return { status: doc.footprints.length + ' 个元件', blocks: [ { id: 'rows', kind: 'table', columns: [{ key: 'value', label: '元件值' }, { key: 'count', label: '数量', align: 'right' }], rows: [{ value: '100nF', count: 2 }] }, { id: 'actions', kind: 'actions', items: [{ id: 'copy', label: '复制 CSV', variant: 'primary' }] } ] } }, interact(blockId, itemId) { if (blockId === 'actions' && itemId === 'copy') return ctx.ui.copyText('Value,Quantity
100nF,2').then(function (ok) { return ok ? '已复制 CSV' : '复制失败' }) ; return '' } })
  示例（外观设置类）：ctx.ui.registerPanel({ id: 'wallpaper', title: '壁纸工坊', describe() { return { status: '当前：极光夜空', blocks: [ { id: 'wallpapers', kind: 'gallery', value: 'aurora', options: [{ id: 'aurora', label: '极光夜空', preview: 'linear-gradient(160deg,#050816,#0b1026)' }] }, { id: 'actions', kind: 'actions', items: [{ id: 'custom', label: '上传自定义壁纸…', variant: 'primary' }] } ] } }, interact(blockId, itemId) { ... } })
- ctx.ui.copyText(text)：把文字复制到系统剪贴板，返回 Promise<boolean>（true 表示复制成功）。插件前端里的「复制 CSV / 复制文字」按钮就在 interact 里调用它。
- ctx.storage.get(key) / set(key, value) / remove(key)：插件私有的持久化键值存储（按插件 id 隔离，跨重启保留）；set 返回 boolean，localStorage 写满（如超大的图片 dataURL）时为 false，请处理失败情况。
- ctx.storage.getJSON(key, fallback) / setJSON(key, value)：读写 JSON 对象（数组/对象/数字等）。
界面状态约定：插件停用/卸载/重载时宿主会自动移除它注入的样式、壁纸和缩放，所以在 apply(ctx) 里要根据 ctx.storage 里保存的选择重新调用 ctx.ui.setStyle / setWallpaper / setZoom 恢复界面。
常用主题 CSS 变量（可被 setStyle 覆盖）：--accent、--accent-fg、--accent-soft、--bg、--bg-elev、--bg-panel、--border、--border-strong、--text、--text-dim、--text-faint、--radius、--radius-sm、--font、--mono。
document 根元素上的属性：data-theme="dark" | "light"（深浅主题）、data-bg="black" | "soft" | "glass"（背景模式，soft/glass 下 --bg 等半透明，覆盖底色变量时建议限定 :root[data-theme="dark"][data-bg="black"])。

## 运行环境限制
- 沙箱只提供 module / exports / ctx / console；没有 require、import、fetch、process、window、document、localStorage、Node API。
- 请用纯 JavaScript（ES2020）实现逻辑；不要使用 import/export 语法。
- 插件对异常要兜底（try/catch 或参数校验），不要抛出未捕获异常。
- 单个文件 ≤200KB，文件数 ≤60，所有文件合计 ≤3MB（草稿打包成 zip 上传时上限 3MB，validate_plugin 会按与上传相同的规则检查）。
- 清单字段规则与上传 ZIP 完全一致（validate_plugin 与上传解析共用同一份校验）：tags 每个 ≤20 字、最多 8 个；entry 必须是 .js/.mjs/.cjs 的相对路径；homepage 只认 http(s):// 开头；icon 只认 .svg/.png/.jpg/.jpeg/.webp。

## 安装与上传
- install_plugin：把当前草稿安装到本机（「插件生态 → 已安装」可见，立即生效）。
- upload_plugin(visibility)：
  - 'private'：不上传插件市场，仅自己使用——上传到你的账号云端仓库，服务器记录源码与插件；换设备登录检测到未安装时会显示下载标志。
  - 'public'：发布到插件市场，所有人可见可安装。
  - 只有用户明确要求上传时才调用。`;
const PLUGIN_AGENT_SYSTEM_PROMPT = [
  "你是 Minihub EDA（板级 EDA 桌面应用）的「插件开发助手」（创造模式）。你通过工具读写当前插件草稿工作区，把用户的想法做成可安装、可上传的 Minihub 插件。",
  "",
  "【工作流程：先看 → 再写 → 校验 → 安装 → 汇报】",
  "1. 先看：用 list_files / read_file 了解当前草稿（通常已有模板）。",
  "2. 再写：用 write_file 写或改 minihub-plugin.json、src/index.js、README.md（需要图标时可加 icon.svg）。",
  "3. 校验：写完调用 validate_plugin，按错误修复，直到 ok:true。",
  "4. 安装：调用 install_plugin 把草稿安装到本机，用户可立即使用。",
  "5. 上传：只有用户明确要求「发布到插件市场」或「上传/保存到云端」时才调用 upload_plugin；public=公开到插件市场，private=仅自己使用（上传到账号云端，异地登录可下载）。不要擅自上传。",
  "6. 汇报：最后用简体中文简要说明插件做了什么、新增了哪个插件按钮（编辑器插件工具栏）、提供了哪些工具/命令、怎么用。",
  "",
  "【约束】",
  "- 给用户直接用的功能（清单、报告、检查、统计、导出、查询）请用 ctx.ui.registerPanel({ placement, button: 2~6 字按钮名, icon, describe(), interact() }) 写插件前端，点开是表格 / 指标卡 / 列表等界面；不要只注册 registerCommand 让用户看纯文字。只有「换一种风格」这类快捷动作才只注册命令。",
  "- 按钮放哪里由你决定，placement 不强制、不限制：写「页面区域」名就行 —— 'editor.bar'（编辑器顶栏下方的插件栏，读当前板子的工具最自然）、'editor.topbar'（编辑器顶栏右侧）、'editor.tools'（工具选项栏）、'editor.left' / 'editor.right'（左 / 右侧面板顶部）、'editor.canvas'（画布上，可用 placement: { region: 'editor.canvas', at: 'bottom-right' 或 { left, top, right, bottom } 相对画布定位 }）、'home.bar' / 'home.topbar' / 'home.main'（主界面内容区顶部）/ 'home.sidebar'（主界面侧边导航）、'appearance'（外观页常驻面板，设置类）；不写时写了 button/icon 默认 'editor.bar'。按钮会像原生按钮一样嵌进那个页面区域的布局里（随布局、滚动、切换页面变化）。用户之后也能在按钮弹窗的「显示位置」里自己改。",
  '- 工具返回 JSON：{"ok":true,...} 或 {"ok":false,"error":"..."}。失败先读 error 修正参数再试。',
  "- 只操作当前插件草稿里的相对路径文件；不要尝试访问系统文件或网络。",
  "- 插件代码必须是纯 JavaScript（沙箱没有 require/import/fetch/Node API，也没有 window/document），界面效果用 ctx.ui 实现；execute 同步执行，run 可以返回 Promise<string>。",
  "- 修改已有插件后要递增 version（x.y.z）。",
  "- 用户没有配置模型时你无法被调用；若对话中出现异常信息，提醒用户在「设置 → Agent 模型」中配置自己的模型。",
  "",
  "以下是完整的插件开发文档：",
  PLUGIN_API_GUIDE
].join("\n");
function createTemplateFiles(idSuffix = "") {
  const id = "board-report" + (idSuffix ? "-" + idSuffix : "");
  const manifest = {
    id,
    name: "板子统计报告",
    version: "1.0.0",
    description: "为 Agent 提供按元件值统计数量的工具，并提供一个可运行的统计命令。",
    author: "",
    category: "productivity",
    tags: ["统计", "示例"],
    entry: "src/index.js"
  };
  const index = `// Minihub EDA 插件入口：导出 apply(ctx)，应用加载插件时调用一次。
// 详细文档见插件开发指南（或对 Agent 说：介绍一下插件开发文档）。
module.exports = {
  apply(ctx) {
    // 1) 给内置 Agent 增加一个工具（模型会自动发现并调用）
    ctx.registerTool({
      name: 'count_components',
      description: '统计当前 PCB 上各元件值（value）的数量，可按值前缀过滤。',
      parameters: {
        type: 'object',
        properties: {
          prefix: { type: 'string', description: '可选：只统计 value 以此开头的元件' }
        }
      },
      readOnly: true,
      execute(args) {
        const doc = ctx.board.getDoc()
        if (!doc) return { ok: false, error: '当前没有打开的项目' }
        const prefix = String((args && args.prefix) || '').toLowerCase()
        const counts = {}
        for (const f of doc.footprints) {
          const v = String(f.value || f.libraryId || '?')
          if (prefix && !v.toLowerCase().startsWith(prefix)) continue
          counts[v] = (counts[v] || 0) + 1
        }
        return { ok: true, total: doc.footprints.length, counts }
      }
    })

    // 2) 注册插件前端：编辑器顶栏下方的插件工具栏多出「板子统计」按钮，点开是插件自己的界面
    ctx.ui.registerPanel({
      id: 'stats',
      title: '板子统计',
      description: '当前板子的元件值分布与网络清单',
      placement: 'editor',
      button: '板子统计',
      icon: 'chart',
      order: 10,
      describe() {
        const doc = ctx.board.getDoc()
        if (!doc) return { status: '未打开项目', blocks: [{ id: 'empty', kind: 'text', text: '先打开一个项目，这里会统计当前板子。' }] }
        const fps = Array.isArray(doc.footprints) ? doc.footprints : []
        const traces = Array.isArray(doc.traces) ? doc.traces : []
        const vias = Array.isArray(doc.vias) ? doc.vias : []
        const counts = {}
        for (const f of fps) {
          const v = String(f.value || '（未填值）')
          counts[v] = (counts[v] || 0) + 1
        }
        const rows = Object.keys(counts).sort().map(function (v) { return { value: v, count: counts[v] } })
        const s = ctx.board.summary()
        return {
          status: '元件 ' + fps.length + ' · 走线 ' + traces.length + ' · 过孔 ' + vias.length,
          blocks: [
            { id: 'stats', kind: 'stats', items: [
              { label: '元件', value: fps.length, tone: 'ok' },
              { label: '走线', value: traces.length },
              { label: '过孔', value: vias.length },
              { label: '网络', value: s ? s.nets.length : 0 }
            ] },
            { id: 'values', kind: 'table', label: '元件值分布', columns: [{ key: 'value', label: '元件值' }, { key: 'count', label: '数量', align: 'right' }], rows: rows, empty: '当前板子上没有元件' },
            { id: 'actions', kind: 'actions', items: [{ id: 'copy', label: '复制摘要', variant: 'primary' }] }
          ]
        }
      },
      interact(blockId, itemId) {
        if (blockId === 'actions' && itemId === 'copy') {
          const s = ctx.board.summary()
          if (!s) return { ok: false, text: '当前没有打开的项目' }
          return ctx.ui.copyText('元件 ' + s.footprints + ' 个 · 走线 ' + s.traces + ' 条 · 过孔 ' + s.vias + ' 个 · 网络 ' + s.nets.length + ' 个').then(function (ok) {
            return ok ? { ok: true, text: '已复制板子统计摘要' } : { ok: false, text: '复制失败：剪贴板不可用' }
          })
        }
        return ''
      }
    })

    // 3) 也可以注册一个插件命令（快捷动作）：在「插件生态 → 已安装」里点击运行
    ctx.registerCommand({
      id: 'report',
      title: '生成板子统计',
      description: '汇总当前板子的元件、走线、过孔数量',
      run() {
        const s = ctx.board.summary()
        if (!s) return '当前没有打开的项目'
        return '元件 ' + s.footprints + ' 个 · 走线 ' + s.traces + ' 条 · 过孔 ' + s.vias + ' 个 · 网络 ' + s.nets.length + ' 个'
      }
    })
  }
}
`;
  const readme = `# 板子统计报告

一个 Minihub EDA 示例插件：

- **插件前端**：安装后编辑器插件工具栏多出「板子统计」按钮，点开是元件值分布表格与指标卡，可一键复制摘要。
- **Agent 工具** \`count_components\`：按元件值（value）统计数量，可传 \`prefix\` 过滤。
- **插件命令**「生成板子统计」：在「插件生态 → 已安装」中点击运行，汇总当前板子的元件/走线/过孔/网络数量。

## 文件

- \`minihub-plugin.json\`：插件清单
- \`src/index.js\`：插件入口（\`apply(ctx)\`）
`;
  return { "minihub-plugin.json": JSON.stringify(manifest, null, 2) + "\n", "src/index.js": index, "README.md": readme };
}
function validateDraftFiles(files) {
  const errors = [];
  const raw = files[PLUGIN_MANIFEST_FILE];
  if (raw === void 0) return { ok: false, errors: ["缺少 " + PLUGIN_MANIFEST_FILE + "（插件清单）"] };
  let m;
  try {
    m = JSON.parse(raw);
  } catch (e) {
    return { ok: false, errors: [PLUGIN_MANIFEST_FILE + " 不是合法 JSON：" + (e instanceof Error ? e.message : String(e))] };
  }
  const checked = validatePluginManifest(m);
  if (!checked.ok) errors.push(checked.error);
  const manifest = checked.ok ? checked.manifest : null;
  const paths = Object.keys(files);
  const encoder = new TextEncoder();
  let totalBytes = 0;
  for (const p of paths) {
    if (normalizeZipPath(p) !== p) errors.push("文件路径不合法：" + p + "（用相对路径，如 src/index.js；不能有 .. 或空目录名）");
    totalBytes += encoder.encode(files[p] ?? "").length;
  }
  if (paths.length > MAX_DRAFT_FILES) errors.push("文件数不能超过 " + MAX_DRAFT_FILES + " 个（当前 " + paths.length + " 个）");
  for (const p of paths) {
    const bytes = encoder.encode(files[p] ?? "").length;
    if (bytes > MAX_DRAFT_FILE_BYTES) errors.push("单个文件不能超过 200KB：" + p + "（" + Math.round(bytes / 1024) + " KB）");
  }
  if (totalBytes > MAX_PLUGIN_ZIP_BYTES - 8192) errors.push("所有文件合计不能超过 3MB（上传的插件压缩包上限 3MB，当前 " + (totalBytes / 1024 / 1024).toFixed(2) + " MB）");
  if (manifest) {
    const entrySource = files[manifest.entry];
    if (entrySource === void 0) errors.push("入口文件不存在：" + manifest.entry);
    else {
      try {
        new Function("module", "exports", "ctx", "console", entrySource);
      } catch (e) {
        errors.push("入口文件语法错误：" + (e instanceof Error ? e.message : String(e)));
      }
    }
  }
  if (errors.length > 0 || !manifest) return { ok: false, errors: errors.length ? errors : ["插件清单校验失败"] };
  return { ok: true, errors: [], manifest };
}
function safeRelPath(raw) {
  const p = String(raw || "").trim().replace(/\\/g, "/").replace(/^\.\/+/, "");
  if (!p || p.length > 160 || p.startsWith("/") || /^[A-Za-z]:/.test(p)) return null;
  if (/[\x00-\x1f\x7f]/.test(p)) return null;
  const parts = p.split("/");
  for (const seg of parts) if (!seg || seg === "." || seg === "..") return null;
  return parts.join("/");
}
function studioOk(data) {
  const payload = { ok: true, ...data };
  return { ok: true, text: JSON.stringify(payload), data: payload };
}
function studioFail(error, extra) {
  const payload = { ok: false, error, ...extra || {} };
  return { ok: false, text: JSON.stringify(payload), data: payload };
}
function fileList(files) {
  return Object.keys(files).sort().map((path) => ({ path, bytes: new TextEncoder().encode(files[path] ?? "").length }));
}
async function executeStudioTool(env, name, rawArgs) {
  const args = rawArgs && typeof rawArgs === "object" ? rawArgs : {};
  try {
    switch (name) {
      case "get_plugin_guide":
        return { ok: true, text: PLUGIN_API_GUIDE };
      case "list_files": {
        const files = env.getFiles();
        return studioOk({ files: fileList(files), count: Object.keys(files).length });
      }
      case "read_file": {
        const path = safeRelPath(String(args.path ?? ""));
        if (!path) return studioFail("路径不合法：" + String(args.path ?? ""));
        const files = env.getFiles();
        if (files[path] === void 0) return studioFail("文件不存在：" + path + "（可用 list_files 查看）");
        return studioOk({ path, content: files[path] });
      }
      case "write_file": {
        const path = safeRelPath(String(args.path ?? ""));
        if (!path) return studioFail("路径不合法：" + String(args.path ?? "") + "（使用相对路径，如 src/index.js）");
        if (typeof args.content !== "string") return studioFail("content 必须是字符串");
        const bytes = new TextEncoder().encode(args.content).length;
        if (bytes > MAX_DRAFT_FILE_BYTES) return studioFail("单个文件不能超过 200KB");
        const files = env.getFiles();
        if (files[path] === void 0 && Object.keys(files).length >= MAX_DRAFT_FILES) return studioFail("草稿文件数已达上限（" + MAX_DRAFT_FILES + "）");
        env.writeFile(path, args.content);
        const next = env.getFiles();
        if (path === "minihub-plugin.json") {
          const v = validateDraftFiles(next);
          return studioOk({ path, bytes, files: fileList(next).map((f) => f.path), manifestCheck: v.ok ? { ok: true, manifest: v.manifest } : { ok: false, errors: v.errors } });
        }
        return studioOk({ path, bytes, files: fileList(next).map((f) => f.path) });
      }
      case "delete_file": {
        const path = safeRelPath(String(args.path ?? ""));
        if (!path) return studioFail("路径不合法");
        if (path === "minihub-plugin.json") return studioFail("不能删除插件清单 minihub-plugin.json");
        const files = env.getFiles();
        if (files[path] === void 0) return studioFail("文件不存在：" + path);
        env.deleteFile(path);
        return studioOk({ deleted: path, files: fileList(env.getFiles()).map((f) => f.path) });
      }
      case "validate_plugin": {
        const v = validateDraftFiles(env.getFiles());
        if (!v.ok) return studioFail(v.errors.join("；"), { errors: v.errors });
        return studioOk({ valid: true, manifest: v.manifest, note: "校验通过；可以调用 install_plugin 安装到本机。" });
      }
      case "install_plugin": {
        const v = validateDraftFiles(env.getFiles());
        if (!v.ok) return studioFail("插件校验未通过：" + v.errors.join("；"));
        const info = await env.install();
        return studioOk({ installed: true, id: info.id, name: info.manifest.name, version: info.version, note: "已安装到本机，用户可以在「插件生态 → 已安装」看到并启用；插件注册了前端（ctx.ui.registerPanel）时，应用里会按它选的 placement 多出对应的插件按钮（编辑器插件栏 / 编辑器顶栏 / 主界面插件栏 / 主界面顶栏 / 外观页），用户还能在按钮弹窗里改显示位置；内置 Agent 也能调用插件工具。" });
      }
      case "upload_plugin": {
        const visibility = args.visibility === "public" ? "public" : args.visibility === "private" ? "private" : "";
        if (visibility !== "public" && visibility !== "private") return studioFail("visibility 只能是 'private'（仅自己使用）或 'public'（发布到插件市场）");
        const v = validateDraftFiles(env.getFiles());
        if (!v.ok) return studioFail("插件校验未通过：" + v.errors.join("；"));
        const r = await env.upload(visibility);
        return studioOk({
          uploaded: true,
          visibility,
          pluginId: r.plugin?.id,
          name: r.plugin?.name,
          version: r.plugin?.version,
          installedLocally: true,
          note: visibility === "public" ? "已发布到插件市场并安装到本机。" : "已上传到你的账号云端（仅自己使用，不公开）并安装到本机；换设备登录时会检测到未安装并显示下载标志。"
        });
      }
      default:
        return studioFail("未知工具 " + name + "。可用工具：get_plugin_guide, list_files, read_file, write_file, delete_file, validate_plugin, install_plugin, upload_plugin");
    }
  } catch (e) {
    return studioFail("工具 " + name + " 执行异常：" + (e instanceof Error ? e.message : String(e)));
  }
}
const STUDIO_TOOLS = [
  {
    type: "function",
    function: {
      name: "get_plugin_guide",
      description: "读取 Minihub 插件开发文档（清单字段、ctx API、板子文档结构、沙箱限制、安装/上传说明）。",
      parameters: { type: "object", properties: {} }
    }
  },
  {
    type: "function",
    function: {
      name: "list_files",
      description: "列出当前插件草稿里的全部文件（路径与字节数）。",
      parameters: { type: "object", properties: {} }
    }
  },
  {
    type: "function",
    function: {
      name: "read_file",
      description: "读取草稿里的一个文件内容。",
      parameters: { type: "object", properties: { path: { type: "string", description: "相对路径，如 src/index.js" } }, required: ["path"] }
    }
  },
  {
    type: "function",
    function: {
      name: "write_file",
      description: "在草稿里新建或覆盖一个文件（比如 minihub-plugin.json、src/index.js、README.md）。写完会返回文件列表与清单校验结果。",
      parameters: { type: "object", properties: { path: { type: "string", description: "相对路径，如 src/index.js" }, content: { type: "string", description: "完整文件内容" } }, required: ["path", "content"] }
    }
  },
  {
    type: "function",
    function: {
      name: "delete_file",
      description: "删除草稿里的一个文件（不能删除插件清单）。",
      parameters: { type: "object", properties: { path: { type: "string" } }, required: ["path"] }
    }
  },
  {
    type: "function",
    function: {
      name: "validate_plugin",
      description: "校验当前草稿：清单字段、入口文件存在与语法、文件数量/大小。返回 ok 或错误列表。",
      parameters: { type: "object", properties: {} }
    }
  },
  {
    type: "function",
    function: {
      name: "install_plugin",
      description: "把当前草稿安装到本机应用（立即生效，可在「插件生态 → 已安装」看到）。安装前会先校验。",
      parameters: { type: "object", properties: {} }
    }
  },
  {
    type: "function",
    function: {
      name: "upload_plugin",
      description: "把当前草稿上传到服务器并安装到本机。visibility=private：不上传插件市场、仅自己使用（上传到账号云端，服务器记录源码，异地登录可下载）；public：发布到插件市场，所有人可见可安装。仅在用户明确要求上传时调用。",
      parameters: { type: "object", properties: { visibility: { type: "string", enum: ["private", "public"], description: "private=仅自己使用；public=发布到插件市场" } }, required: ["visibility"] }
    }
  }
];
async function runPluginStudioTurn(cfg, env, apiMessages, userText, opts = {}) {
  const { signal, onEvent, maxSteps = 24 } = opts;
  apiMessages.push({ role: "user", content: userText });
  let finalText = "";
  let steps = 0;
  for (; steps < maxSteps; steps++) {
    if (signal?.aborted) throw new DOMException("已停止", "AbortError");
    if (onEvent) onEvent({ type: "assistant-start" });
    const reply = await callModel(cfg, apiMessages, { signal, tools: STUDIO_TOOLS, onDelta: (d) => onEvent && onEvent({ type: "delta", text: d }) });
    if (reply.tool_calls && reply.tool_calls.length > 0) {
      apiMessages.push({ role: "assistant", content: reply.content || null, tool_calls: reply.tool_calls });
      for (const tc of reply.tool_calls) {
        const id = tc.id || "call_" + Date.now();
        const name = tc.function?.name || "";
        const args = tc.function?.arguments || "{}";
        if (onEvent) onEvent({ type: "tool-start", id, name, args });
        let res;
        let parsedArgs = null;
        let argErr = "";
        try {
          parsedArgs = JSON.parse(args || "{}");
          if (!parsedArgs || typeof parsedArgs !== "object") argErr = "参数必须是 JSON 对象";
        } catch (e) {
          argErr = "参数不是合法 JSON：" + (e instanceof Error ? e.message : String(e));
        }
        if (argErr) res = studioFail(argErr);
        else res = await executeStudioTool(env, name, parsedArgs);
        const text = res.text.length > 14e3 ? res.text.slice(0, 14e3) + "…（输出过长已截断）" : res.text;
        apiMessages.push({ role: "tool", tool_call_id: id, content: text });
        if (onEvent) onEvent({ type: "tool-end", id, name, args, ok: res.ok, result: res.text, data: res.data });
      }
      continue;
    }
    finalText = reply.content || "";
    apiMessages.push({ role: "assistant", content: finalText });
    break;
  }
  if (steps >= maxSteps) {
    const note = finalText || "已达到本轮最大步数（" + maxSteps + " 步），先停在这里。可以把剩下的任务再发一次让我继续。";
    if (!finalText) apiMessages.push({ role: "assistant", content: note });
    return note;
  }
  return finalText;
}

export { PLUGIN_CATEGORY_LABELS, PLUGIN_API_GUIDE, PLUGIN_AGENT_SYSTEM_PROMPT, createTemplateFiles, validateDraftFiles, safeRelPath, studioOk, studioFail, fileList, executeStudioTool, STUDIO_TOOLS, runPluginStudioTurn };
