# 文件说明（逐文件用途）

> 说明：GitHub 文件列表里每行显示的是「最后一次改动该文件的提交信息」，不是文件用途。
> 每个文件在源码顶部第一行都写了 `// 用途：…`（CSS 为 `/* 用途：… */`），本表是同一份说明的汇总。

## 根目录

| 文件 | 用途 |
| --- | --- |
| `package.json` / `package-lock.json` | 依赖与脚本（dev / build / typecheck / dist:win） |
| `electron.vite.config.ts` | electron-vite 配置：main/preload/renderer、@ 别名、renderer PostCSS 挂 Tailwind |
| `electron-builder.yml` | 打包：NSIS 中文安装包、图标、afterPack、extraResources、mac/linux 目标 |
| `tailwind.config.cjs` | Tailwind 配置：颜色/圆角/字体/动画映射到主题 CSS 变量，关闭 preflight |
| `components.json` | shadcn/ui CLI 配置（别名、tailwind 配置路径、css 变量） |
| `tsconfig.json` | TypeScript 配置（jsx、路径别名 @） |
| `.gitignore` | 忽略 node_modules / out / dist / data / *.log |
| `启动-已构建版.cmd` / `启动-开发模式.cmd` | Windows 启动脚本（已构建产物 / 开发模式，带 --no-sandbox） |
| `README.md` | 项目总览、功能、运行构建方式 |
| `docs/FILES.md` | 本文件：逐文件用途 |
| `docs/AGENT.md` | 内置 Agent 说明：结构、位置、工具、模型接入、扩展方法 |

## build/

| 文件 | 用途 |
| --- | --- |
| `afterPack.js` | 打包后钩子：用 rcedit 写入 exe 图标与版本信息 |
| `icon.ico` | 应用图标（16/24/32/48/64/128/256 多尺寸） |
| `icon.png` | 256px PNG 图标（窗口图标 / extraResources） |
| `icon-1024.png` | 867px 母版（透明圆角） |
| `rcedit-x64.exe` | rcedit 工具，afterPack 写 exe 资源用 |

## src/main（主进程）

| 文件 | 用途 |
| --- | --- |
| `index.ts` | 主进程入口：创建窗口、Win11 背景材质（亚克力）、主题同步 nativeTheme、注册 IPC |
| `projects.ts` | 项目存储：列表(统计/预览)、新建、加载、保存、重命名、删除；board/sch 两个 json |
| `auth.ts` | 本地离线账户：注册/登录/登出/重置；scrypt+salt 哈希；users.json、session.json |
| `dataDir.ts` | 可写数据目录解析（env → userData → exe 同级 data） |
| `files.ts` | 文件对话框 IPC：打开 Gerber/ZIP、选输出目录、批量写文件 |
| `zip.ts` | 无依赖 ZIP 读取（stored/deflate），Gerber 导入解包用 |
| `updater.ts` | 更新检测接入缝（占位 no-op） |

## src/preload（预加载）

| 文件 | 用途 |
| --- | --- |
| `api.ts` | window.minihub API 类型（projects/dialog/fs/auth/windowCtl） |
| `index.ts` | contextBridge 暴露 window.minihub → ipcRenderer.invoke |

## src/renderer/src（渲染层）

| 文件 | 用途 |
| --- | --- |
| `main.tsx` | 渲染入口：挂载 React、样式引入顺序（Tailwind 最后） |
| `App.tsx` | 根组件：登录门、视图路由（home/editor/account）、主题与背景样式状态 |
| `env.d.ts` | 允许 import *.png |
| `auth.ts` | 旧认证接入点（占位） |
| `assets/logo.png` | 应用 Logo |
| `home/HomeView.tsx` | 首页：项目卡片、统计、新建/重命名/导入/删除、功能卡（shadcn 组件） |
| `home/sample.ts` | 「示例板」文档生成（7 元件 / 5 走线 / 2 过孔 / 60×40 板框） |
| `auth/LoginView.tsx` | 登录/注册页 |
| `auth/AccountView.tsx` | 「我的」账户页 |
| `editor/EditorView.tsx` | PCB 编辑器外壳：状态、撤销重做、快捷键、自动保存、Agent host 接线、原理图/PCB 切换 |
| `editor/EditorCanvas.tsx` | PCB 画布交互：选择/拖动/走线/过孔/焊盘/板框、缩放平移、右键菜单、顶点/端头拖动 |
| `editor/canvasRenderer.ts` | PCB 渲染：网格/板框/走线/过孔/焊盘/元件/选中/预览/标尺；documentBounds |
| `editor/tools.ts` | 命中测试、焊盘世界坐标、bend45、nextNet |
| `editor/LibraryPanel.tsx` | 元件库面板 + 自定义元件编辑器 |
| `editor/PropertiesPanel.tsx` | 属性面板 + 板级规则 |
| `editor/LayersPanel.tsx` | 图层面板：层显隐、走线层、栅格 |
| `editor/AgentPanel.tsx` | **内置 Agent 聊天面板**（停靠最右）：消息、工具卡片、检查结果、模型设置、快捷指令 |
| `agent/types.ts` | Agent 类型：IAgentHost / AgentAction / 测试报告 / 对话消息 / AgentConfig |
| `agent/host.ts` | IAgentHost 实现：读 PCB、applyActions、runTests、zoomTo、listLibrary |
| `agent/drc.ts` | 设计检查规则（板框/出界/线宽/悬空/间距/未布线网络） |
| `agent/tools.ts` | 18 个工具定义（OpenAI function schema）+ executeTool 执行器 |
| `agent/llm.ts` | LLM 接入：配置、系统提示、OpenAI 兼容调用、tool-calling 循环、本地指令模式 |
| `sch/SchView.tsx` | 原理图工作区（工具栏/符号库/属性/撤销重做/更新到 PCB） |
| `sch/SchCanvas.tsx` | 原理图画布（符号、导线、标签、选择/拖动、顶点/端头拖动、标尺） |
| `sch/symbols.ts` | 13 种原理图符号 + 符号→PCB 封装映射 |
| `sch/schStore.ts` | 原理图 reducer |
| `store/pcbStore.ts` | PCB reducer（全部文档动作）+ newDocument + instantiateFootprint |
| `types/pcb.ts` | PCB 文档类型 |
| `types/sch.ts` | 原理图文档类型 |
| `types/library.ts` | 元件库类型 |
| `types/ipc.ts` | Window.minihub 全局声明 |
| `library/catalog.ts` | 17 个内置元件 + findComponent |
| `library/schema.ts` | 元件分类 schema 与 categoryName |
| `gerber/parse.ts` | RS-274X 解析 + Excellon 钻孔解析 + 文件类型识别 |
| `gerber/importGerber.ts` | Gerber 导入：分类、图层猜测、转 PCB 铜区/钻孔/板框/焊盘 |
| `gerber/exportGerber.ts` | Gerber 导出：RS-274X / Gerber X2 + Excellon（5 个文件） |
| `gerber/ImportDialog.tsx` | Gerber 导入对话框（图层映射、钻孔检测） |
| `lib/geo.ts` | 几何工具：uid/rotate/fpPoint/dist/pointToSegDist/snap/pointInPolygon 等 |
| `lib/utils.ts` | shadcn 的 cn() |
| `components/ui/*.tsx` | shadcn/ui 组件：button、card、badge、input、textarea、label、separator、tabs、dialog、select |
| `styles/theme.css` | 主题变量（深/浅）、背景模式（半透明/玻璃）、玻璃高光、基础 reset |
| `styles/app.css` | 通用组件样式（btn、card、panel、modal、field…） |
| `styles/home.css` | 首页样式（hero、统计、项目卡、预览、功能卡） |
| `styles/editor.css` | 编辑器布局与面板、Agent 面板、工具条样式 |
| `styles/auth.css` | 登录/账户页样式 |
| `styles/tailwind.css` | Tailwind 入口 + 关闭 preflight 后的最小边框重置 |
