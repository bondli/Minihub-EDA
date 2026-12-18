# Minihub EDA

简约新式的板级 EDA 桌面应用。Electron + React + TypeScript + Vite（electron-vite），Windows 优先。

## 功能

### 项目管理（首页）
- 本地项目的新建 / 打开 / 重命名 / 删除；卡片带 PCB 缩略预览与统计（元件 / 走线 / 过孔 / 铜区）。
- 数据保存在 Electron userData 目录（写不进去时退到 exe 同目录 `data/`）；每个项目两个文件：`board.minihub.json`（PCB）与 `sch.minihub.json`（原理图）。
- 内置「创建示例板」；支持网络导入 Gerber。
- 背景可切换：原版黑 / 半透明 / 高透明（Win11 亚克力），深浅色主题。

### PCB 编辑器
- Canvas 2D 自绘：滚轮缩放、中键平移、栅格吸附、顶部/左侧 mm 标尺。
- 工具：选择、放置元件、走线（45°/直角/任意拐角，拖动松手或逐点点击，右键/回车/双击在光标处结束，W 换层打过孔，Backspace 回退）、过孔、焊盘（矩形/圆形/椭圆，孔径 >0 为通孔）、板框（矩形/多边形）。
- 走线可拖顶点/关节；**拖末端（头）会按当前拐角规则重新布线整条线**；根节点锁定。
- 右键对象弹出菜单（删除）；Delete、方向键微移、R 旋转、F 适应画布、Ctrl+Z/Y 撤销重做、Ctrl+S 保存。
- 图层显示开关、属性面板（元件参数 / 规则：默认线宽、间距、过孔孔径等）。
- 元件库：内置电阻/电容/电感/二极管/LED/三极管/IC/连接器/电源/晶振/按键/保险丝/测试点等示例封装，支持搜索与分类；**自定义元件**（填名称/位号前缀，逐个添加焊盘的形状/宽高/坐标/孔径），保存到本地库。
- 自动保存（700ms 防抖）。

### 原理图编辑器
- 顶部标签切换「原理图 / PCB」，每个项目两者都有。
- 符号库 13 种：电阻、电容、电感、二极管、LED、GND、VCC、IC-8、排针 2P/4P、按键、晶振、测试点。
- 工具：选择、放置、导线（引脚/网格起线，正交拐角，拖动松手或点击逐点，右键/双击完成，Backspace 回退，Esc 退出）、网络标签。
- 导线可拖关节/末端（末端拖动会按正交重排）。
- **更新到 PCB**：把原理图元件按位号/封装映射成 PCB 元件，自动排布（已存在的位号跳过）。

### Gerber / 钻孔
- 导入：ZIP 解包（主进程）、RS-274X 解析（光圈、D01/D02/D03、G01/G02/G03、G36/G37、LPD/LPC）、Excellon 钻孔解析、图层映射对话框、无钻孔文件时告警。
- 导出：RS-274X（X1）与 Gerber X2 两种格式，输出 .GTL/.GBL/.GTO/.GKO + Excellon 钻孔 .TXT。

### 内置 Agent（PCB 助手）
- 编辑器右上角 ✦ 打开，停靠在窗口最右侧；聊天面板 + 工具调用卡片 + 设计检查结果。
- **工具（18 个）**：`get_board_summary`、`list_components`（含焊盘世界坐标）、`list_traces`、`list_vias`、`list_nets`、`run_design_tests`、`search_library`、`place_component`、`move_component`、`rotate_component`、`add_trace`、`add_via`、`delete_objects`、`set_net_targets`、`auto_assign_nets`、`set_trace_point`、`set_trace_points`、`move_trace`、`zoom_to`。
- **设计检查**：板框缺失、元件/走线出板框、线宽小于规则、走线端点悬空、同层走线间距、走线与焊盘间距、有网络未布线的焊盘；未标网络的焊盘/走线跳过间距检查并提示。
- **模型接入**：面板 ⚙ 里填 OpenAI 兼容地址（`地址 + /chat/completions`）、模型名、API Key；带 `tools` 做多步 tool-calling（最多 8 步）。未配置时使用内置指令模式（测试 / 放元件 / 移动 / 旋转 / 删除 / 连线 / 过孔 / 自动分配网络 / 走线列表 等）。
- 所有改动走编辑器 dispatch，可 Ctrl+Z 撤销；聊天记录按项目存 localStorage。

### 账户与设置
- 本地离线账户：注册 / 登录，密码 scrypt + salt 哈希存 `users.json`，会话持久化自动登录（预留服务器登录替换位置）。
- 更新检测：`src/main/updater.ts` 预留接口（后续接 electron-updater + GitHub Releases）。
- Agent 占位与接口：`src/renderer/src/agent/`。

### 本版不做
- 生产制造相关（无 DRC 制造检查/拼板/贴片坐标/钢网）；不做本地 LLM 推理，模型由服务器提供。

## 技术栈 / 目录

- Electron 44 + React 18 + TypeScript 5 + electron-vite 2；打包 electron-builder（NSIS 安装包 + 便携 zip）。
- `src/main/`：主进程（窗口、项目存储 IPC、Gerber 文件对话框 + ZIP、本地认证、数据目录、updater 缝）。
- `src/preload/`：contextBridge 暴露 `window.minihub`。
- `src/renderer/src/`：
  - `home/` 项目管理首页；`auth/` 登录/我的；
  - `editor/` PCB 编辑（EditorView/EditorCanvas/canvasRenderer/tools/面板/AgentPanel）；
  - `sch/` 原理图（SchView/SchCanvas/symbols/schStore）；
  - `agent/` Agent 接口、host、DRC、工具定义与执行、LLM 客户端/本地指令；
  - `store/pcbStore.ts`、`types/`、`library/`、`gerber/`、`styles/`。
- `build/`：图标、afterPack（rcedit 写入 exe 图标与版本信息）、rcedit 工具。

## 运行与构建

```bash
npm install
npm run dev          # 开发模式（electron-vite dev）
npm run typecheck    # tsc --noEmit
npm run build        # electron-vite build → out/
npm run dist:win     # 构建 + 打 Windows 安装包/绿色包（dist/）
```

Windows 下若 Electron 沙箱启动报错，可用 `electron . --no-sandbox`（仓库内 `启动-已构建版.cmd` / `启动-开发模式.cmd` 已带该参数）。

## License

MIT

## 目录与文件说明

- 逐文件用途：[docs/FILES.md](docs/FILES.md)（每个源码文件顶部也有一行 `// 用途：…` 注释）
- 内置 Agent 说明：[docs/AGENT.md](docs/AGENT.md)

### Agent 在哪里

- 应用里：PCB 编辑器右上角 `✦` 按钮，面板停靠在窗口最右侧
- 代码：`src/renderer/src/agent/`（types / host / drc / tools / llm）+ `src/renderer/src/editor/AgentPanel.tsx`
- 支持两种模式：⚙ 填「服务地址 + 模型名」走 OpenAI 兼容 `/chat/completions`（带 tools 函数调用）；未配置时为内置中文指令模式
