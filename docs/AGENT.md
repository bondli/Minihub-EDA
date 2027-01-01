# 内置 Agent（PCB 助手）

Agent 不是独立程序，也不做本地 LLM 推理：它是 **PCB 编辑器内的一个侧边面板** + 一套「读/改当前 PCB」的工具层；模型由外部提供（OpenAI 兼容接口，后续可指向你自己的服务器）。

## 在哪

- **应用内**：PCB 编辑器右上角 `✦` 图标 → 面板停靠在窗口最右侧（372px）。原理图页没有该按钮。
- **代码位置（GitHub 仓库内）**：
  - `src/renderer/src/agent/types.ts` —— 接口与类型（IAgentHost、AgentAction、报告、对话消息）
  - `src/renderer/src/agent/host.ts` —— IAgentHost 实现：读文档、执行动作、跑测试、缩放定位
  - `src/renderer/src/agent/drc.ts` —— 设计检查规则引擎
  - `src/renderer/src/agent/tools.ts` —— 39 个工具定义 + 执行器（PCB 22 个 + 原理图 11 个 + 通用读取/定位等）
  - `src/renderer/src/agent/llm.ts` —— 模型接入（配置、系统提示、/chat/completions、tool-calling 循环、本地指令模式）
  - `src/renderer/src/editor/AgentPanel.tsx` —— 面板 UI（消息、工具卡片、检查结果、⚙ 设置、快捷指令）
  - `src/renderer/src/editor/EditorView.tsx` —— 接线：创建 host（PCB + 原理图：getSch / dispatchSch / switchMode / syncSchToPcb）、持有原理图文档（切视图不丢）、渲染 AgentPanel（原理图 / PCB 两个视图都常驻，切换视图不卸载）

## 两种模式

| 模式 | 何时生效 | 说明 |
| --- | --- | --- |
| 在线模型 | ⚙ 里填了「服务地址 + 模型名」 | 请求 `地址 + /chat/completions`，OpenAI 兼容，带 `tools` 函数调用，最多 8 步工具循环 |
| 本地指令 | 未配置 | 用中文指令映射到同一套工具，不依赖网络 |

⚙ 设置三项：模型服务地址（如 `https://api.deepseek.com/`）、模型名（如 `deepseek-flash`）、API Key（可选）。
常见报错 `HTTP 400 invalid model` = 模型名写错，按报错里列出的可用模型名填写。配置文件保存在 localStorage `minihub.agent.config`。

## 工具（39 个）

PCB 读：`get_board_summary`、`list_components`（焊盘世界坐标）、`get_component`、`list_traces`（完整折线点）、`list_vias`、`list_nets`、`run_design_tests`、`search_library`

PCB 写：`place_component`、`move_component`、`rotate_component`、`update_component`（value/newRef/desc/side）、`add_trace`、`add_via`、`update_trace`（layer/width/net/desc）、`delete_objects`、`set_net_targets`、`auto_assign_nets`、`set_trace_point`、`set_trace_points`、`move_trace`、`set_board_outline`（rect 或 points）、`set_layer_count`（2–32 偶数）、`add_copper_region`（多边形铺铜）、`set_design_rules`（traceWidth/clearance/viaDrill/viaDiameter）

PCB 视图操作（只读）：`zoom_to`、`select_objects`、`set_active_layer`

原理图读：`get_schematic_summary`、`list_schematic_components`（引脚世界坐标）、`get_schematic_netlist`、`list_schematic_symbols`

原理图写：`place_schematic_component`（kind 或中文名 + x/y + 可选 rotation/ref/value）、`update_schematic_component`（value/newRef/x/y/rotation）、`add_schematic_wire`（from/to 引脚如 `R1.2`→`D1.1`，自动正交拐角；也可 points）、`add_net_label`（text + pin 或 x/y；同名标签合并网络）、`delete_schematic_objects`

视图与同步：`switch_view`（sch/pcb，只读）、`sync_schematic_to_pcb`（等价于「更新到 PCB」并切到 PCB 视图）

所有改动都走编辑器的 dispatch（PCB：`applyDispatch`；原理图：EditorView 持有的 `schReducer`），可 Ctrl+Z 撤销、会自动保存；Agent 每轮前做 PCB + 原理图双快照，支持整轮撤销和按消息回撤（原理图一起还原）。

## 设计检查（run_design_tests / drc.ts）

- 板框缺失（error）
- 元件焊盘 / 走线节点在板框外（warn）
- 走线宽 < rules.defaultTraceWidth（warn）
- 走线端点悬空（未连焊盘/过孔/其它走线）（warn）
- 同层走线间距 < rules.defaultClearance（warn/error）
- 走线与不同网络焊盘间距不足（warn）
- 有网络但未布线的焊盘（info）
- 未标网络的焊盘/走线：跳过间距检查并给出 info 提示（先 `auto_assign_nets` 或 `set_net_targets` 补全网再复查）

## 本地指令（未配置模型时）

`测试当前 PCB`、`板子概况`、`元件库`、`走线列表`、`自动分配网络`、`放一个电阻 在 30,10`、`移动 R1 到 20,20`、`旋转 R1`、`删除 R1`、`删除悬空走线`、`连线 (12,20) (30,20)`、`过孔 25,20`、`定位 R1`、`把板框外的元件移进来`。

## 接自己的模型服务器

服务器实现 OpenAI 兼容的 `POST /chat/completions`，支持 `tools` / `tool_calls` 即可；返回的 `tool_calls[].function.name` 用上面 39 个工具名，`arguments` 是 JSON 字符串。
客户端把 `model`、`messages`（含 system）、`tools` 原样发出，收到 `role: tool` 的结果后继续对话。无需改前端代码，填地址/模型名即可。

## 扩展

1. 加读取类工具：在 `tools.ts` 的 `AGENT_TOOLS` 加 schema，并在 `executeTool` 的 `switch` 加分支。
2. 加修改类动作：`agent/types.ts` 的 `AgentAction` 加一个类型 → `agent/host.ts` 的 `applyActions` 加 case →（如需要）`store/pcbStore.ts` 的 reducer 加动作。
3. 加检查项：在 `agent/drc.ts` 的 `runDrc` 里 push finding（severity: info/warn/error）。
4. 本地指令：`agent/llm.ts` 的 `runLocalTurn` 里加中文正则分支。
## 服务器部署（server/）

`server/` 是 TypeScript + Express + MySQL 服务，模型接入使用 `@earendil-works/pi-ai` 与服务端 Agent 运行时 `@earendil-works/pi-agent-core`：上游模型密钥在服务器 `.env`（`UPSTREAM_API_KEY`），业务接口与 Agent 均要求用户登录 token（`Authorization: Bearer`），可按 IP/用户限流。部署与配置见 `server/README.md`，整体方案见 `docs/SERVER_TS_DESIGN.md`。
## 云端账号

客户端 `src/main/auth.ts` 调服务器的 `/v1/auth/register|login|me|logout`（MySQL 独立库 `minihub_eda`，表 `mh_users`/`mh_sessions`，专用账号只授权该库）。token 存 `data/session.json`；服务器不可达时沿用上次登录状态，401 时清本地 token。
## Agent 需要登录 + 云端聊天记录

- `/v1/chat/completions` 现在要求 `Authorization: Bearer <用户登录 token>`（渲染层 `llm.ts` 通过 `window.minihub.auth.token()` 取主进程保存的 token）；旧 ⚙ 里的 API Key 已不需要。
- 聊天记录存 MySQL 表 `mh_chats`（主键 user_id + project_id，每账号每项目一条，data JSON {ui, api}）；主进程 `src/main/chat.ts` 暴露 `window.minihub.chat.get/save/remove` IPC，`AgentPanel` 项目切换时从云端加载、变更后自动保存（debounce 600ms），本地 localStorage 只作离线兜底。
## 项目推荐（广场）与设置

- 首页左侧栏新增「项目」「推荐」两个图标（HomeView）：推荐页 `home/ExploreView.tsx`。
- 推荐页：GitHub 风格项目卡片列表 + 搜索 + 「发布项目」（选本机项目、名称、说明、标签、可选 Gerber 文件，走 `window.minihub.dialog.openFiles`）；点卡片进详情：项目预览框（SVG 渲染 PcbDocument，点击弹大图）+ 说明 + Gerber 文件列表（点击查看内容）；自己的发布可删除。
- 主进程 `src/main/showcase.ts`（/v1/showcase*）；MySQL 表 mh_pub_projects / mh_pub_gerbers。
- 账户页底部新增「设置」按钮 → 对话框：主题/背景 + Agent 模型服务地址与模型名（保存到 localStorage minihub.agent.config）。
- 发布时可勾选「允许他人下载 Gerber 文件」（allowDownload，默认允许）；关闭后服务端对非作者读取 Gerber 返回 403，详情页显示锁标记。
- 观看大图（DetailView 里的 Dialog）带工具栏：换层（全部/顶层/底层）+ 显示图层开关（板框、顶层走线、底层走线、焊盘、过孔、丝印、位号）；`BoardSvg` 接受 `view: BoardViewOptions`。
- 推荐列表为空时不再渲染空状态卡片。
- 项目数据已改存云端：`src/main/projects.ts` 调 `/v1/projects*`（MySQL 表 `mh_projects`，主键 user_id+pid）；首次 `projects:list` 会把本机旧 `data/projects` 一次性迁移上传（`data/.cloud-migrated` 标记）。IPC 接口不变（projects:list/create/load/save/load-sch/save-sch/rename/remove），渲染层无改动。
- 项目广场 Gerber 真正下载：`src/main/showcase.ts` 新增 `showcase:download`（保存单个文件，SaveDialog）与 `showcase:downloadAll`（选目录批量保存）；`ExploreView` 详情页的 Gerber 行有「下载」按钮，列表上方有「下载全部」，内容查看弹窗底部也有「下载到本地…」。
## 多层板（铜层栈）

- 类型：`types/pcb.ts` 的 `CopperLayer = string`，`PcbDocument.layers?: string[]`（顺序 top → inner1..N → bottom，缺省 ['top','bottom']），`copper: Record<layer, CopperRegion[]>`；工具函数在 `types/layers.ts`（stackOf/layersOf/layerLabel/layerColor）。
- 层数：图层面板「层数」2/4/6/8 层按钮 → `set-layers` action（减层会删掉被去掉层上的走线）；内层走线用 `drawTraces`/`drawCopper` 按 `layersOf(doc)` 逐层画，内层颜色由 layerColor 决定；`LayerVis` 改为 `{ copper: Record<string, boolean>, silkscreen, outline, drill }`。
- 编辑器：走线工具栏与图层面板显示所有铜层，走线层可切任意层；走线时按 W 在层栈里循环换层并打过孔。
- Gerber 导出：按层栈输出 GTL / G<N>（内层）/ GBL + GTO/GKO/TXT；DRC 同层间距比较对任意层成立（按 layer 相等）。
- 广场观看大图：换层按钮=全部+各铜层；显示图层=板框/走线/焊盘/过孔/丝印/位号。
- 项目只存云端：`src/main/projects.ts` 已删除本机迁移逻辑与本地目录读写（README 已更新）。
- 多层板：层数选择扩大到 2~32 层（偶数，LayersPanel 里下拉选）；铜层列表固定最大高度 230px 可滚动（滑条），不随层数把面板撑长；stackOf 上限 32。
- 项目广场「下载 ZIP」：主进程 `makeZip()` 纯 Node 实现的最小 ZIP（store 不压缩、UTF-8 文件名、crc32）把全部 Gerber 打成一个 <项目名>.zip；SaveDialog 保存，写失败（EPERM）退回 data/gerber-download/<项目名>.zip。单文件下载仍为单独文件 + 兜底目录。
## 自定义元件画布 + 云端元件库

- `LibraryPanel.tsx` 的 CustomModal 重写为 SVG 画布编辑器（单位 mm，viewBox 60×40/zoom，可 50%~400% 缩放）：工具「选择/拖动」「放焊盘」（矩形/圆形/椭圆 + 宽高孔径）「画丝印」（逐点点击，双击/右键结束一条）；选中焊盘 Delete 删除；下面仍是可编辑的焊盘数值表（点行选中、与画布联动）；保存时若没画丝印则自动用焊盘外框矩形作丝印。
- 元件库云端同步：服务器 `/v1/library`（GET/PUT {components}，表 mh_library(user_id PK, data, updated_at)，≤1MB）；主进程 `src/main/library.ts` → `window.minihub.library.get/save`；LibraryPanel 打开时从云端拉取（离线回落 localStorage），新增元件后保存到云端 + localStorage 缓存。
- 自定义元件画布扩展图形工具：选择/拖动、放焊盘、直线（拖拽）、矩形（拖拽）、圆/椭圆（拖拽）、多边形（逐点点击，双击/右键闭合）、折线（逐点，双击/右键结束）；图形都画在丝印层（footprint.silkscreen: Point[][]，闭合图形首尾点重合）；支持 Undo 上一笔 / 清空图形 / Esc 取消草稿 / 50%~400% 缩放。
- 自定义元件画布：滚轮缩放（native wheel listener，passive:false，0.5x~4x，每次 ×1.12）；右键点焊盘或图形弹出小菜单「删除焊盘 #n / 删除图形 / 取消」（命中测试：焊盘矩形外扩 0.25mm，图形按点到折线段距离 ≤0.45mm）；正在画多边形/折线时右键仍是结束该笔。
- 登录页：卡片 max-w 460px、头像 56px、标题 2xl、输入框 h-10、内边距 px-8/pt-8/pb-8，外层强制 height:100vh + flex 居中（垂直水平都居中）。
## 防重名 / 设置入口 / 改名字改密码 / 退出确认

- 防重名（服务端强制，409）：注册用户名（已有唯一索引 + IntegrityError 兜底）、新建项目与重命名项目（同用户同名）、广场发布（同用户同名）、改名（换成别人的用户名报错）；客户端自定义元件同名在 CustomModal 里校验。
- 设置做成全屏页面 `components/SettingsView.tsx`（fixed inset-0，顶部返回栏 + 居中内容 max-w-2xl：外观 + Agent 模型服务 + 账号改名字 + 账号改密码），从首页左侧栏底部的「设置」打开；「我的」也在左侧栏底部（AccountView）；首页右上角用户名按钮已去掉，没有右侧栏。
- `/v1/auth/change-name`、`/v1/auth/change-password`（校验原密码、scrypt 重哈希、注销该用户其它会话保留当前）；主进程 auth.ts 增加 auth:change-name / auth:change-password，preload 暴露 changeName/changePassword；改名后 App 的 user 状态即时更新。
- 编辑器返回按钮（←）现在弹确认框：取消 / 不保存退出 / 保存并退出（保存调 saveNow → PUT /v1/projects/{id}/board）。
- 首页 hero 徽章文案「板级 EDA · 轻量 · 本地」→「板级 EDA · 轻量 · 云端同步」。
## 取消内置公共令牌 / 默认浅色 / 背景命名

- 删掉前后端所有内置的 `MINIHUB_CLIENT_TOKEN`（mh-…）与 `X-Minihub-Client` 头；服务端 `_check_auth` 改成 no-op，数据接口全部靠用户登录 token（Authorization: Bearer）校验（`_user_id_from_request`）。
- Agent 的 API Key：设置页与编辑器 ⚙ 都恢复「API Key / 访问口令（你自己的）」输入框；`llm.ts` 的 Authorization = cfg.apiKey（填了用自己的 Key，可直连任何 OpenAI 兼容服务）否则用登录 token（调本服务器）。
- 默认主题改浅色：App.tsx `useState<'dark'|'light'>('light')`。
- 背景选项文案「背景 · 原版黑」→「背景 · 纯色」（Home/Settings/Account 三处）。
- 导入 Gerber 对话框（ImportDialog）：modal 加 maxHeight 88vh + overflowY auto；文件表格包在 maxHeight 280px 的可滚动容器里（文件多时有滚动条，不挡底部按钮）。
- 广场观看大图（ExploreView BoardSvg）支持外部导入的 Gerber 文档：原来只画 doc.traces / footprints，而导入的铜箔全部在 doc.copper[layer]（polygon/trace/rect/oval/circle 的 CopperRegion）→ 现在按层渲染 copper regions（颜色：顶橙/底蓝/内层 layerColor），vias 之外也画 doc.drills；boundsOf 也把 copper regions 与 drills 计入包围盒，保证取景正确。
## 更新检测（GitHub Releases）

- `src/main/updater.ts`：`checkUpdate()` 请求 `https://api.github.com/repos/bondli/Minihub-EDA/releases/latest`（Accept: github+json），返回 `UpdateInfo {current, latest, hasUpdate, url, notes, publishedAt, assets[], error?}`；semver 比较 `isNewerVersion()`；IPC `updater:check` / `updater:open`（仅 https，shell.openExternal）。
- 渲染层：设置全屏页新增「更新」区块（当前版本 / 检查更新 / 新版本说明+下载安装包(Setup exe asset)/打开发布页）；HomeView 启动时静默检查，有新版本在顶栏显示「新版本 vX.Y.Z」按钮打开发布页。
- 注意：仓库目前是私有的，未认证的 GitHub API 会 404；更新检测已对 404/403 给出明确提示。仓库改为 Public 后即可自动检测。
## 服务器更新源（0.2.2 起）

- 服务端 `app.py`：`GET /v1/app-update` 读 `/opt/minihub-agent/releases/app-update.json`（给每个 asset 补 `url = https://davebella.top/minihub-agent/releases/<file>`）；`POST /v1/admin/upload?name=<file>`（header `X-Upload-Token` == 环境变量 `UPLOAD_TOKEN`，流式写入 `releases/<file>`，≤400MB，文件名 `[A-Za-z0-9._-]{1,120}`）。
- nginx：`/minihub-agent/` 的 location 加 `client_max_body_size 300m; proxy_request_buffering off; proxy_send_timeout/read_timeout 600s;`；新增 `location /minihub-agent/releases/ { alias /opt/minihub-agent/releases/; }` 直接静态提供安装包（备份 `/etc/nginx/nginx.conf.bak-update-feed`）。
- 客户端 `src/main/updater.ts`：`checkUpdate()` 先请求 `${MINIHUB_UPDATE_BASE:-https://davebella.top/minihub-agent}/v1/app-update`（10s 超时），有 `version` 就用它；失败/无 version 时回退 GitHub `releases/latest`。
- 发布脚本 `scripts/publish-update.mjs`：打包后运行，上传 Setup exe / 便携 zip 并生成+上传 app-update.json（上传口令读 `minihub-eda/.update-token`，该文件 gitignore；服务器上是 `.env` 的 `UPLOAD_TOKEN`）。
## 广场原理图
- 数据库：`mh_pub_projects` 新增 `sch LONGTEXT NULL` 列（已 ALTER）。
- 服务端 `POST /v1/showcase` 接受可选 `sch`（dict，≤2MB）存库；`GET /v1/showcase/{id}` 返回 `sch`（null 兼容老数据）。
- 客户端发布（ExploreView PublishDialog）调 `window.minihub.projects.loadSch(pid)` 取原理图，有内容时随 payload 的 `sch` 一起发布。
- 详情页新增「原理图」区块：`SchSvg` 只读 SVG 渲染（元件框体+引脚+位号/型号、导线、标签；viewBox 自动取景），点击弹「原理图」大图 Dialog（h-70vh）。
- 之前已发布的旧项目 `sch` 为 NULL，不显示该区块；重新发布后可看。
## Agent v2（重做：控制力 + 识别力）

- `agent/llm.ts`：
  - 每轮自动注入【当前 PCB 快照】（板名/板框包围盒/层与当前工作层/网格/数量/规则/元件速览/网络/选中）→ 模型不用先摸索就能理解板子；细节仍用工具查。
  - 流式 OpenAI 兼容 `/chat/completions`（`stream:true`，SSE 解析 `delta.content` 与 `delta.tool_calls` 增量；上游非流式时自动回落 JSON）。
  - tool-calling 循环上限 8 → 24 步；AbortSignal 随时中止；坏 JSON 参数/未知工具/只读模式下的写工具都以 `{ok:false,error}` 回给模型自纠；工具输出 >14000 字符截断。
  - `readOnly` 计划模式：只允许 READ_ONLY_TOOLS，写工具被拒绝。
  - `host.checkpoint()` 每轮开始记录快照。
- `agent/tools.ts`：重构为注册表（只读/修改标记），统一 `{ok:true,...}` / `{ok:false,error}`；新增 `get_component`、`select_objects`、`set_active_layer`；`list_components` 支持 `query`、`list_traces` 支持 `net/layer` 过滤；校验加强（数值坐标、走线≥2点、libraryId 存在）。
- `agent/host.ts`：新增 `checkpoint/rollback`（深拷贝文档回滚整轮修改）、`getUiState`、`selectIds`、`setActiveLayer`；EditorView 提供 restoreDoc/selectIds/setActiveLayer/getUiState。
- `AgentPanel.tsx`：流式气泡 + 光标；工具卡片状态（运行中/完成/失败，失败高亮）；**停止**按钮（abort）；📋 计划模式切换；↩ 撤销本轮修改；⚙ 设置不变。
- 服务端 `server/`：旧版 `/v1/chat/completions` 保留 OpenAI 兼容 SSE 透传与 token 扣费（`src/routes/legacyChat.ts`）；新版服务端 Agent 入口 `POST /v1/agent/run` 使用 pi-agent-core 在服务端执行 EDA 工具与 Skills（`src/routes/agent.ts`、`src/agent/`），SSE 关闭 `X-Accel-Buffering`，并返回最终板子、UI actions 与 usage。桌面端内置模型切换到新接口属于后续阶段，当前仍通过旧接口执行本地工具循环。

## 广场个人项目管理 + 浏览数（migration 007）

- 服务端 `server/src/routes/showcase.ts`：`showcaseOut()` 增加 `views`；新增 `recordView(projectId, ownerId, viewerId)`（作者本人返回 false；`INSERT IGNORE INTO mh_pub_views(project_id, viewer_id, day, created_at) VALUES (?,?,UTC_DATE(),?)` 命中新行才 `UPDATE mh_pub_projects SET views = views + 1`）；`GET /v1/showcase/mine` 返回当前用户全部发布（含 like_count/tip_count/tip_total/views）；列表、用户主页、详情的 SELECT 增加 `views`，详情内调用 `recordView` 并在响应里 `views = db.views + (本次计数 ? 1 : 0)`（失败不影响查看）。
- 数据库 `server/migrations/007_showcase_views.sql`：`mh_pub_projects.views INT NOT NULL DEFAULT 0`；`mh_pub_views(project_id, viewer_id, day DATE, created_at, PRIMARY KEY(project_id, viewer_id, day))`。
- 客户端：主进程 `showcase:mine` IPC → 预加载 `window.minihub.showcase.mine()`；`ShowcaseItem/ShowcaseDetail` 增加 `views: number`；`ExploreView.tsx` 新增 `ExploreNav` 的 `mine`、`MyProjectsView`（4 个汇总卡 + 每项统计徽章 + 查看/删除）、推荐页头部「个人项目管理」按钮、详情返回文案「返回个人项目管理」、详情元信息「N 次浏览」。
- 浏览数口径：他人打开详情、同一用户每天同一项目计 1 次、作者自己不计。线上部署：ECS `/root/Minihub-EDA`（pm2 `minihub-agent`，node v20.19.5，origin 为 SSH 的 git@github.com:bondli/Minihub-EDA.git）`git fetch/reset` → `server/` 内 `npm ci && npm run build && node dist/cli/migrate.js` → `pm2 restart minihub-agent --update-env`。

## 插件生态（插件市场 + Agent 开发插件 + 云端个人插件）

- 首页左侧栏新增「插件」入口（`HomeView`，Puzzle 图标）：`plugins/PluginsView.tsx` 三个标签页——「插件市场」（公开插件：搜索/分类/排序/卡片/详情 README/安装/更新）、「已安装」（本机插件：启停、卸载、查看注册的 Agent 工具、运行插件命令）、「我的插件」（云端仓库：公开 + 仅自己使用）。
- 插件格式：源码 zip 内含 `minihub-plugin.json`（id/name/version/description/author/category/tags/entry/icon 等）+ 入口 JS（默认 `src/index.js`，普通脚本 `module.exports = { apply(ctx) {...} }`）+ 可选 README.md / 图标。`ctx.registerTool({name,description,parameters,readOnly?,execute})` 给内置 PCB Agent 增加工具（`agent/tools.ts` 的 `allAgentTools()` 合并插件工具、`executeTool` 优先分发插件工具、`isReadOnlyTool` 识别插件只读工具）；`ctx.registerCommand({id,title,run})` 注册命令（`run` 可为 async，返回字符串或 `Promise<string>`）；`ctx.board.getDoc()/summary()/applyActions()` 访问当前板子（`EditorView` 通过 `setPluginBoardHost(host)` 注入，离开编辑器后保留最后一块板子的只读快照）。
- 插件界面扩展（`plugins/uiHost.ts` + `runtime.ts` 的 ctx.ui / ctx.storage）：沙箱没有 window/document，插件改界面一律走宿主 API——`ctx.ui.setStyle(id, css)/removeStyle/clearStyles` 注入全局 CSS；`ctx.ui.setWallpaper(spec)/clearWallpaper` 设置铺在页面底层的壁纸图层（`#minihub-plugin-wallpaper`，`z-index:0`，`theme.css` 把 `#root` 抬到 `z-index:1`；spec 支持 `image/color/size/position/repeat/blur/dim/opacity/tint`，image 可为 CSS 渐变、url(...)、data:/https 地址）；`ctx.ui.setZoom(factor)` 调 `window.minihub.windowCtl.setZoom`（主进程 `window:zoom` → `webContents.setZoomFactor`，0.5~2，启动时重置为 1）；`ctx.ui.pickImage({maxSide?})` 经主进程 `plugins:pick-image` 选本地图片并在渲染层压缩成 JPEG dataURL；`ctx.storage.get/set/remove/getJSON/setJSON` 为按插件 id 隔离的 localStorage 键值存储。`reloadPlugins()` 开头调用 `resetPluginUi()` 撤掉全部插件的样式/壁纸/缩放，再由启用中的插件按存储状态重新应用；插件加载出错时 `clearPluginUi(id)` 兜底。插件开发指南（`pluginAgent.ts` 的 `PLUGIN_API_GUIDE`）已同步这些 API。
- 界面类插件（`plugins-catalog/`，category=other，tags 含「界面美化」）：`wallpaper-studio` 壁纸工坊（8 套 CSS 壁纸 + 本地图片壁纸 + 遮罩 + 关闭）、`theme-styles` 界面风格包（10 套配色/圆角/字体风格，覆盖 `--accent` 等主题变量，底色类变量只在 `data-bg="black"` 下覆盖）、`eye-care-mode` 护眼模式（暖色柔光遮罩，三档强度）、`ui-zoom` 界面缩放（90%~140% 五档）。
- 可视界面面板 / 插件前端（`ctx.ui.registerPanel`，`plugins/PluginPanels.tsx`）：插件可注册声明式面板——`describe()` 返回 `{ status?, blocks }`（`gallery` 画廊 / `swatches` 色板 / `choices` 分段选项 / `actions` 操作按钮 / `stats` 指标卡 / `table` 表格 / `list` 列表 / `text` 文本），`interact(blockId, itemId)` 响应用户点选；`ctx.ui.copyText(text)` 复制到剪贴板（「复制 CSV」按钮用）。**插件前端**（配 `button` 短文字、`icon` 图标名、`order`）的 `placement` = **页面区域**（`runtime.ts` 的 `PAGE_REGIONS` / `resolvePlacement`）：不强制、不限制，不写时——写了 button / icon 当 `'editor.bar'`，否则当 `'appearance'`（外观页常驻面板，`home/AppearanceView.tsx`；「外观」页与「插件生态 → 已安装」插件卡片都只渲染 `appearance` 位置的面板）。区域：`'editor.bar'`（旧名 `editor` / `toolbar` 等价；编辑器顶栏下方插件栏，`<PluginFrontendBar placement='editor.bar' />`，`.plugin-bar`，原理图 / PCB 都在）/ `'editor.topbar'`（并进编辑器顶栏，`<PluginTopbarButtons placement='editor.topbar' />`）/ `'editor.tools'`（工具选项栏）/ `'editor.left'`、`'editor.right'`（左 / 右侧面板顶部流式区块 `<PluginRegion region='editor.left' />`，`.plugin-region-block`）/ `'editor.canvas'`（覆盖在 `.canvas-wrap` 里 `position: absolute`，相对画布容器：`at` 九宫格方位默认 top-left，或 px 偏移 `{ left?, top?, right?, bottom? }`）/ `'home.bar'`（旧名 `home` 等价）/ `'home.topbar'` / `'home.main'`（主界面内容区顶部，随 `.home-main` 滚动）/ `'home.sidebar'`（主界面侧边导航项，`.plugin-region-sidebar`）/ `'appearance'`。别名（`REGION_ALIASES`）：`sidebar`→`home.sidebar`、`canvas`→`editor.canvas`、`left`→`editor.left`、`right`→`editor.right`、`topbar`→`editor.topbar` 等；不认识的 placement 名字按 `'editor.bar'` 处理。也支持对象 `placement: { region, at?, direction? }`（`region` 缺省时若 `at` 是区域名就用它，否则默认 `editor.canvas`）。每个区域的按钮组由 `PluginRegion` / `PluginFrontendBar` / `PluginTopbarButtons`（`plugins/PluginFrontendBar.tsx` 的 `PluginFrontendLauncher`，按 `regionInfo(region).kind` 渲染 bar / inline / block / sidebar / overlay）直接嵌在对应页面的 JSX 里 —— 像原生按钮一样随页面布局、滚动、切换页面变化（只属于那个页面，不再有全局窗口浮层）。插件栏只有按钮本身，不加「插件」标题前缀。**用户改位置**：弹窗底部「显示位置」下拉（`PANEL_PLACEMENTS` + 「跟随插件默认」），按 `pluginId:panelId` 存在 localStorage `minihub.pluginPanelPlacement.v1`（`effectivePlacement(panel, overrides)` 生效于 `PluginPanels` 与各栏过滤），改到别处后弹窗自动关闭、按钮立刻出现在新位置，选回「跟随插件默认」即清除覆盖。任何已安装并启用的插件（含「Agent 开发插件」里创建的草稿通过 `plugins:draft-install` 安装的）走同一套 `runPlugin` → snapshot → 工具栏，无需区分来源。
- 插件格式校验唯一实现：`src/shared/pluginManifest.ts`（`validatePluginManifest` / `PLUGIN_CATEGORIES` / 大小上限 / `normalizeZipPath`）——主进程上传解析 `src/main/pluginFormat.ts` 原样转出，渲染层创造模式草稿校验 `plugins/pluginAgent.ts` 的 `validateDraftFiles` 直接调用同一函数，再额外检查：文件路径合法、文件数 ≤60、单文件 ≤200KB（比上传解析的 512KB/文件更严，方向安全）、所有文件合计 ≤3MB−8KB（store-only zip 上限 3MB）、入口存在且语法正确。`/tmp/mh/format_consistency_test.ts` 的用例对 30 组清单/文件逐一比对草稿校验与 `parsePluginZip` 结果一致（草稿通过 ⇒ 上传解析必通过，且规范化清单逐字节相同）。`pluginAgent.ts` 的开发指南/模板/提示已同步：placement 可不写、页面区域名（`editor.bar` / `editor.topbar` / `editor.tools` / `editor.left` / `editor.right` / `editor.canvas` / `home.bar` / `home.topbar` / `home.main` / `home.sidebar` / `appearance`）、对象 `{ region, at?, direction? }`（`at` 相对画布容器）、别名，以及用户也能在弹窗里改、新块类型、`ctx.ui.copyText` 与大小限制。
- v1.1.0 起 10 个目录插件带上了工具栏前端：bom-export（BOM：表格 + 复制 CSV）、design-review-kit（设计审查）、board-card（板子名片）、board-health-score（健康评分）、drill-table（钻孔表）、trace-length-stats（走线长度）、net-list-report（网络清单）、component-inventory（元件清单 + 复制 CSV）、preflight-checklist（出图自检）、fabrication-notes（打样备注 + 复制）。界面类插件 v1.1.0 起都注册了面板：壁纸工坊=8 张壁纸缩略图 + 醒目的「上传自定义壁纸…」按钮 + 随机一张 / 关闭壁纸 + 压暗遮罩；界面风格包=11 个配色色板；护眼模式=开启/关闭 + 三档强度；界面缩放=五档比例。
- 上传 ZIP：`PluginsView` 的「上传插件 ZIP」对话框（`plugins:pick-zip` 选包校验 → 填写插件详情：名称/版本号（必填，手写，覆盖 zip 清单里的 version）/分类/标签/简介（必填，手写）/更新内容介绍（必填，手写）/主页 → 选择「发布到插件市场」public 或「不上传市场，仅自己使用」private → `plugins:publish` 上传并安装到本机；也支持仅安装到本机不上传）。插件简介、使用说明（文字介绍，写入 readme）、更新内容介绍都不放在 zip / README.md 里，全部在表单里手写（「使用说明 / 文字介绍」文本域，可选；「修改介绍」对话框里也能编辑）；版本号同样在表单里手写（`POST /v1/plugins` 的 `version` 字段，格式 `x.y.z[-pre]`），主进程在表单版本号与 zip 清单不一致时用 `zipWithVersion()` 重新打包清单再上传（兼容未升级的旧服务端）；发布新版本（`POST /v1/plugins/:id/versions` 的 `version`）同样以表单填写的版本号为准并校验必须大于当前版本。插件详情页「使用说明」区展示手写的文字介绍。
- 「Agent 开发插件」按钮 → 全屏创造模式工作区 `plugins/PluginStudioView.tsx`：左侧与插件开发 Agent 对话（`plugins/pluginAgent.ts` 的工具 `get_plugin_guide/list_files/read_file/write_file/delete_file/validate_plugin/install_plugin/upload_plugin`，复用 `callModel` 流式 tool-calling 与 `AgentTranscript`），中间草稿文件列表，右侧源码编辑器（可手动编辑），顶部校验/导出 ZIP/安装到本机/上传（public|private）。草稿存在 `data/plugin-dev/<draftId>.json`；首次进入自动创建示例插件「板子统计报告」。
- 仅自己使用（不上传市场）也会上传到服务器：`mh_plugins`（migration 011）按 (user_id, plugin_key) 保存 zip 源码、manifest、readme、图标、visibility、downloads；`POST /v1/plugins` 传 `{zip: base64, visibility}`。`server/src/domain/plugins/{zip,manifest}.ts` 负责 zip 解包（路径穿越/大小/数量限制）、清单校验与入口语法检查。
- 下载量与市场去重：`GET /v1/plugins/:id/download` 每次下载（安装 / 更新）都 `downloads + 1`，作者自己下载也计入（不再排除 owner）；插件卡片/详情安装成功后 `PluginsView.doDownload` 会把列表里该插件的 downloads 立即 +1 并刷新详情，不用手动刷新。同一 `plugin_key` 只应保留一条市场记录（目录插件统一由 admin 账号上传 / seed），重复条目会导致「已安装却显示 0 下载」的错觉。
- 异地登录下载标志：`HomeView` 登录后拉取 `plugins:mine` 与本机 `plugins:installed` 比对（pluginKey/version），未安装/版本不同的云端插件在侧栏「插件」按钮显示数字角标，并在「插件市场 / 我的插件」卡片图标上显示下载标志、按钮变「下载到本机」，「我的插件」顶部显示「检测到云端 N 个插件尚未安装到本机 · 全部下载」；详情页也有未安装提示。点击下载 → `plugins:download` 拉取 zip → 解到 `data/plugins/installed/<id>/` → 写入 `data/plugins/installed.json` → `reloadPlugins()` 立即生效。
- 主进程：`src/main/plugins.ts`（IPC `plugins:*`）、`src/main/pluginFormat.ts`（与服务器一致的清单/zip 校验）、`src/main/zip.ts`（新增 `makeZip`/`readZipRaw`/`safeZipPath`，`showcase.ts` 改为复用）。预加载 `window.minihub.plugins.*`。
- 测试：`server/tests/plugins.test.ts`（清单校验 / zip 解析 / 路径穿越 / 语法检查）、`server/tests/pluginsRoute.test.ts`（内存 DB 的路由测试：上传、市场、我的、私有可见性、下载计数、更新、删除、错误输入）。
- 插件详情与版本（发布者能力）：
  - 上传 ZIP 对话框（`PluginsView` → `UploadDialog`）选包后不再是纯文件传输：可编辑/确认插件详情（名称、简介、分类、标签、主页、更新内容介绍、README），随 ZIP 一起提交；`POST /v1/plugins` 接受顶层 `name/description/category/tags/readme/homepage/changelog` 覆盖清单里的展示字段（`server/src/domain/plugins/store.ts` 的 `parsePluginMeta` / `mergeManifest` / `upsertUploadedPlugin`），并把本次版本写入 `mh_plugin_versions`。
  - 新增 mh_plugin_versions（migration 012）：记录每个 plugin_id 每个 version 的源码 zip、zip_size、changelog、created_at；`GET /v1/plugins/:id` 返回 `versions`（更新日志，按时间倒序）。
  - 发布者接口：`PATCH /v1/plugins/:id`（仅所有者；编辑名称/简介/分类/标签/README/主页/可见性，合并进 manifest）、`POST /v1/plugins/:id/versions`（仅所有者；新 zip 的 plugin_key 必须一致，版本号必须大于当前版本，`{zip, changelog}`；更新 zip/version/readme/icon 并写入版本历史；保留已编辑的名称/简介/分类/标签）。主进程 IPC：`plugins:update-meta`、`plugins:publish-version`（成功后同时安装新版本到本机）。
  - 「插件生态」第 4 个标签页「已上传市场」（发布者工作台，只列 visibility=public 的插件；仅自己使用的在「我的插件」里）：卡片与详情页提供「修改介绍」（`EditIntroDialog`）与「发布新版本」（`PublishVersionDialog`：选新版本 ZIP、表单里手写新版本号（校验 id 一致且版本号大于当前版本）、填写更新内容介绍），插件详情页展示「更新日志」。
- 内置插件目录 `plugins-catalog/`（44 个插件源码目录：统计/检查/布线/封装/智能体/界面美化/其他，每个含 `minihub-plugin.json`、`src/index.js`、`icon.svg`；zip 里不带简介与 README.md，简介/更新简介记在 `plugins-catalog/catalog.json`，上传时作为表单字段提交）：`node scripts/build-plugins-catalog.mjs` 打包到 `plugins-catalog/zips/*.zip`；`node scripts/upload-plugins.mjs`（读取本机登录 session 或 `--token`）逐个 POST `/v1/plugins` 上传；服务器侧也可直接写库：`cd server && npm run seed:plugins -- --user admin`（`server/src/cli/seedPlugins.ts`）。`GET /v1/plugins/:id/download` 会带回合并了简介/分类/标签的 `manifest`，本机安装后卡片能显示编辑过的简介。`server/tests/pluginsCatalog.test.ts` 会校验所有 zip 能通过服务端解析且每个工具/命令在沙箱里可执行。
- 测试：`server/tests/plugins.test.ts`（清单校验 / zip 解析 / 路径穿越 / 语法检查）、`server/tests/pluginsRoute.test.ts`（内存 DB 的路由测试：上传、市场、我的、私有可见性、下载计数、更新、删除、错误输入、详情覆盖与 changelog、PATCH 编辑、新版本发布与版本号规则）、`server/tests/pluginsCatalog.test.ts`（插件目录自检）。
- 广场个人项目管理：新增「修改」按钮 → `EditPublishDialog`（重新编辑名称/说明/标签/是否允许下载 Gerber/Gerber 文件，可勾选「同时更新板图与原理图为云端项目的最新内容」）；服务端 `PATCH /v1/showcase/:itemId`（仅作者；重名校验 409；`gerbers` 传入则整体替换；`refresh: true` 时复用 `loadProjectSnapshot` 刷新 doc/sch/preview）；主进程 IPC `showcase:update`。同时去掉了「激励」统计项（个人项目管理的总激励数/激励到账、每项的激励次数/到账积分、卡片上的「N 次激励」与详情里的「此前已收到 N 次激励」）。
