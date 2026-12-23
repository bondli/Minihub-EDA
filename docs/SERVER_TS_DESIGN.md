# Minihub EDA 服务端 TypeScript 重构技术方案

> 目标：用 **TypeScript + Express + MySQL** 替换现有 Python/FastAPI 服务端，并基于
> `@earendil-works/pi-agent-core` + `@earendil-works/pi-ai` 建设服务端 Agent 运行时，
> 内置面向 PCB/EDA 的工具与 Skills，同时保持现有桌面端接口兼容。

---

## 1. 现状与目标

### 1.1 现有 Python 服务端职责

`server/app.py`（FastAPI + PyMySQL + httpx）目前包含 6 类能力：

| 模块 | 接口 | 说明 |
| --- | --- | --- |
| 账号 | `POST /v1/auth/register` `login` `logout` `change-name` `change-password`，`GET /v1/auth/me` | MySQL `mh_users` / `mh_sessions`，scrypt 密码哈希，Bearer token |
| 项目 | `GET/POST /v1/projects*`、`board` / `sch` / `rename` / `DELETE` | 云端项目文档 `mh_projects` |
| 聊天记录 | `GET/PUT/DELETE /v1/chats/{projectId}` | `mh_chats`，每用户每项目一条 |
| 项目广场 | `GET/POST/DELETE /v1/showcase*`、`gerbers/{gid}` | `mh_pub_projects` / `mh_pub_gerbers` |
| 元件库 | `GET/PUT /v1/library` | `mh_library` |
| 积分 | `GET /v1/points/me`、`checkin`、`ledger`、`packages`，`POST /v1/points/redeem` | 签到、兑换码、token 计费、流水 |
| 模型代理 | `POST /v1/chat/completions`、`GET /v1/models` | OpenAI 兼容透传；目前由客户端执行工具循环 |
| 运维 | `/health`、`/v1/app-update`、`POST /v1/admin/upload` | 更新源与应用包上传 |
| 管理脚本 | `server/admin_points.py` | 生成兑换码、手动加积分、查询用户 |

### 1.2 痛点

1. 工具循环在 Electron 渲染层（`src/renderer/src/agent/tools.ts` + `llm.ts`），服务端只是透传，无法沉淀统一的 EDA 能力，也难做服务端审计、配额与多端复用。
2. Python 与客户端 TS 类型/几何/DRC 逻辑重复，工具能力难以共享。
3. 多个积分表在运行期按需建表，缺少统一迁移版本管理。
4. 想用 pi 生态（provider 抽象、usage/cost、tool calling、事件流、skills）重构 Agent。

### 1.3 目标与非目标

**目标**
- 全量业务接口迁移到 TypeScript，响应结构与现有 Electron 客户端保持兼容。
- 使用 pi-ai 统一模型接入（DeepSeek / 任意 OpenAI-compatible / 未来自训模型只改配置）。
- 使用 pi-agent-core 在服务端运行 Agent 循环，内置 PCB 读/写/DRC/元件库工具与 Skills。
- 保留并升级积分体系（按 token 计费、签到、兑换码），服务端 Agent 调用自动扣费。
- 可测试、可观测、可部署（systemd + nginx，沿用现有域名与路径）。

**非目标（一期不做）**
- 不做多人实时协同编辑。
- 不在服务端做完整自动布线器/信号完整性仿真；先提供基础 PCB 工具 + 可扩展 Skills。
- 不把 pi-coding-agent 的文件系统/bash 工具暴露给用户。

---

## 2. 总体架构

### 2.1 部署形态

```
                        ┌──────────────────────────────┐
 Electron 客户端         │  nginx (davebella.top)       │
  ├─ REST 业务接口 ─────▶ │  /minihub-agent/ → :8888     │
  ├─ SSE /v1/agent/run ─▶ │  proxy_buffering off (SSE)   │
  └─ (兼容) /chat/completions └──────────────────────────┘
                                   │
                                   ▼
                    ┌──────────────────────────────────────┐
                    │  minihub-server (Node 22 / Express)  │
                    │  ├─ middleware: cors/helmet/log/auth │
                    │  ├─ routes: auth/projects/points/... │
                    │  ├─ services: 业务逻辑                │
                    │  ├─ agent: pi-agent-core runtime     │
                    │  ├─ domain: PCB 核心/Drc/几何/元件库 │
                    │  └─ db: mysql2 连接池 + migrations   │
                    └──────────────┬───────────────────────┘
                                   │
                 ┌─────────────────┴──────────────────┐
                 ▼                                    ▼
      MySQL 8 (minihub_eda)              上游 LLM（DeepSeek / OpenAI-compatible）
      现有表 + 积分表 + 新增审计表        经由 @earendil-works/pi-ai
```

### 2.2 代码目录（替换现有 `server/`）

```
server/
├─ package.json                 # ESM；scripts: dev/build/start/migrate/admin/test
├─ tsconfig.json
├─ .env.example
├─ deploy/
│  └─ minihub-agent.service     # 改为 node dist/index.js
├─ migrations/
│  ├─ 001_baseline.sql          # 与现网表结构对齐（IF NOT EXISTS 幂等）
│  └─ 002_agent_audit.sql       # 新增 mh_agent_runs / usage 扩展字段
├─ skills/                      # 内置 EDA Skills（Markdown + frontmatter）
│  ├─ pcb-basics/SKILL.md
│  ├─ new-board-bringup/SKILL.md
│  ├─ drc-fix/SKILL.md
│  ├─ power-and-decoupling/SKILL.md
│  ├─ footprint-and-library/SKILL.md
│  └─ gerber-export-check/SKILL.md
├─ src/
│  ├─ index.ts                  # 启动 HTTP server、优雅退出
│  ├─ app.ts                    # Express app 组装（便于 supertest）
│  ├─ config/env.ts             # zod 校验环境变量、默认值
│  ├─ middleware/
│  │  ├─ auth.ts                # requireUser / optionalUser
│  │  ├─ rateLimit.ts
│  │  ├─ requestId.ts
│  │  └─ error.ts               # 统一错误体 { detail } / ApiError
│  ├─ db/
│  │  ├─ pool.ts                # mysql2/promise 连接池
│  │  ├─ tx.ts                  # withTransaction + 行锁封装
│  │  ├─ migrate.ts             # 版本化迁移（GET_LOCK 防并发）
│  │  └─ repositories/
│  │     ├─ users.ts sessions.ts projects.ts chats.ts
│  │     ├─ showcase.ts library.ts points.ts usage.ts agentRuns.ts
│  ├─ services/
│  │  ├─ authService.ts pointsService.ts projectService.ts
│  │  ├─ showcaseService.ts chatService.ts libraryService.ts
│  │  ├─ updateService.ts uploadService.ts
│  │  ├─ billingService.ts      # token → 积分、幂等扣费
│  │  └─ agentService.ts        # 组织一次 run
│  ├─ routes/
│  │  ├─ auth.ts points.ts projects.ts chats.ts showcase.ts
│  │  ├─ library.ts agent.ts legacyChat.ts ops.ts
│  ├─ agent/
│  │  ├─ provider.ts            # pi-ai Models/provider/model 注册
│  │  ├─ runtime.ts             # pi-agent-core Agent 装配与事件桥接
│  │  ├─ events.ts              # Agent Event → SSE 事件映射
│  │  ├─ prompt.ts              # 系统提示 + 快照 + skill 索引
│  │  ├─ boardSession.ts        # 单次 run 的工作副本、修改记录、UI actions
│  │  ├─ tools/                 # 服务端 EDA 工具（AgentTool）
│  │  │  ├─ index.ts readTools.ts writeTools.ts drcTools.ts
│  │  │  ├─ libraryTools.ts uiTools.ts skillTools.ts
│  │  ├─ skills.ts              # 加载/校验 skills 目录，按需返回内容
│  │  └─ history.ts             # 客户端历史 → pi messages 转换
│  ├─ domain/                   # 纯 TS EDA 领域逻辑（与客户端共享/同构）
│  │  ├─ pcb/{types,layers,geometry,actions,drc}.ts
│  │  └─ library/{builtin,search}.ts
│  ├─ sse.ts                    # SSE 写入、心跳、abort 关联
│  ├─ cli/
│  │  ├─ admin.ts               # gen-codes / add-points / user
│  │  └─ migrate.ts
│  └─ legacy/chatCompat.ts      # /v1/chat/completions 兼容桥
└─ tests/
   ├─ unit/                     # domain / billing / tools / skills
   ├─ integration/              # MySQL + supertest 业务接口
   └─ agent/                    # pi-ai faux provider + SSE 合约测试
```

> 共享策略：把 PCB 纯逻辑抽成独立 workspace 包（例如 `packages/pcb-core`，或先落在
> `src/domain` 由服务端与渲染层共同 import）。第一阶段可复制同构代码保证上线，
> 第二阶段统一到共享包，避免渲染层一次大改。

---

## 3. 技术选型

| 维度 | 选型 | 说明 |
| --- | --- | --- |
| 运行时 | Node.js 22 LTS，ESM | 与 Electron 主进程/前端同语言；原生 fetch/AbortController |
| Web 框架 | Express 5 | 路由清晰、生态成熟；SSE 直接操作 `res` |
| 语言 | TypeScript 5.x strict | 全量类型；zod 做边界校验 |
| 数据库 | MySQL 8 + `mysql2/promise` | 连接池、预处理语句、事务、FOR UPDATE |
| 模型接入 | `@earendil-works/pi-ai` | 统一 provider/model，流式事件与 usage/cost 统计 |
| Agent 循环 | `@earendil-works/pi-agent-core` | `Agent` + `AgentTool` + 事件流 + 工具审批钩子 |
| 工具 Schema | `@earendil-works/pi-schema` 或纯 JSON Schema | 与 pi 工具定义一致 |
| 日志 | pino + pino-http | JSON 日志，带 reqId / userId / runId，脱敏 |
| 校验 | zod | 请求体、环境变量、工具参数二次校验 |
| 安全 | helmet、cors、express-rate-limit（或自实现 Redis/内存计数） | 按 IP + 按用户限流 |
| 测试 | vitest + supertest + （可选）testcontainers MySQL | pi-ai 提供 faux provider 用于离线测试 |
| 构建/运行 | tsup（打包 ESM）或 tsc；`tsx watch` 开发 | systemd 运行 `node dist/index.js` |
| 包管理 | npm（沿用现有工程） | 如需共享包则用 npm workspaces |

> pi 两个包的具体版本与导出路径以安装后的类型声明为准（例如 provider 工厂子路径
> `@earendil-works/pi-ai/providers/deepseek` / `.../openai`，以及 `createProvider()`
> 的 `api: "openai-completions"`）。技术验证阶段先固化版本并写适配层。

---

## 4. 数据层设计

### 4.1 现有表盘点（保持兼容）

- `mh_users(id, username, pass_hash, created_at)`
- `mh_sessions(token_hash, user_id, created_at, expires_at)`
- `mh_projects(user_id, pid, name, board, sch, stats, preview, created_at, updated_at)`
- `mh_chats(user_id, project_id, data, created_at, updated_at)`
- `mh_pub_projects` / `mh_pub_gerbers`
- `mh_library(user_id, data, updated_at)`
- 积分：`mh_points_accounts`、`mh_points_ledger`、`mh_checkins`、`mh_redeem_codes`、`mh_ai_usage`

### 4.2 迁移策略

1. 用 `migrations/*.sql` 版本化，`mh_schema_migrations(version PK, applied_at)` 记录；启动时在
   `SELECT GET_LOCK('minihub_eda_migrate', 10)` 保护下执行，或通过 `npm run migrate` 单独执行。
2. `001_baseline.sql` 用 `CREATE TABLE IF NOT EXISTS` 对齐现网结构（从 production `SHOW CREATE TABLE`
   导出校对），绝不破坏已有数据。
3. 对现有列只做**兼容性新增**，不改名、不缩短。密码哈希格式保持
   `scrypt$<saltHex>$<derivedHex>`（Node `crypto.scrypt`：N=16384,r=8,p=1,keylen=32,salt 16B），
   验证用 `crypto.timingSafeEqual`，保证 Python 时代账号无缝登录。

### 4.3 建议新增/增强

- `mh_agent_runs`：`run_id CHAR(32) PK, user_id, project_id, mode, model, status,
  input_tokens, output_tokens, cache_read_tokens, cache_write_tokens, cost_usd,
  points, started_at, finished_at, error`，用于审计、用量分析、限流与排查。
- `mh_ai_usage` 增加：`run_id VARCHAR(64) NULL, turn_index INT NOT NULL DEFAULT 0,
  cache_read_tokens INT DEFAULT 0, cache_write_tokens INT DEFAULT 0, cost_usd DECIMAL(12,6) DEFAULT 0`，
  唯一键 `(user_id, run_id, turn_index)` 做扣费幂等；旧接口调用时用 `legacy:<requestId>` 填充。
- 连接池参数：`connectionLimit=10~20`、`waitForConnections`、`timezone='Z'`、
  `dateStrings` 按需；所有写操作走 `withTransaction(pool, async conn => ...)`。

### 4.4 积分与扣费事务

沿用已确认规则：1 积分 = 5,000 tokens（输入 + 输出，按模型调用向上取整）；新用户 +500；
签到 +20，连签第 7 天 +60；套餐与兑换码沿用现行 5 档；时区 Asia/Shanghai。

**服务端 Agent 扣费流程：**
1. 开始 run 前：事务内 `SELECT balance FOR UPDATE`，校验余额 > 0，否则返回 HTTP 402
   （JSON：`{ detail, code: "INSUFFICIENT_POINTS" }`；若已进入 SSE 则发送 `error` 事件）。
2. 余额决定本轮输出上限：`maxOutputTokens = min(配置上限, (balance * TOKENS_PER_POINT) 对应预算)`，
   避免单次调用产生大额透支；同时设置每 run 最大步数（如 24）、最大 wall-clock 时间（如 180s）。
3. pi-ai 每次模型返回的 `assistantMessage.usage` 记录 `input / output / cacheRead / cacheWrite / cost`；
   在每个 `message_end`（或 turn 结束）按 `ceil((input + output) / TOKENS_PER_POINT)` 计算积分，
   以 `(user_id, run_id, turnIndex)` 幂等写入 `mh_ai_usage` 与 `mh_points_ledger`（type=consume，
   ref_id=`run:<runId>:<turn>`）。事务内锁账户行、更新余额、写流水、更新 run 汇总。
4. 余额不足以支付某轮全额时，沿用现有策略 `charged = min(cost, balance)` 并在 note 注明；
   同时在下一轮开始前强制结束（`abort` 或 `finishTurn => end`），返回积分不足事件/提示。
5. 客户端断开连接/超时：`AbortController.abort()` → `agent.abort()`，已完成的模型调用仍记账，
   未完成的调用不扣费。

**旧版 `/v1/chat/completions`** 继续按响应 `usage`（或字符估算兜底）扣费，逻辑抽到
`services/billingService.ts` 共用。

---

## 5. REST API 兼容层

所有现有接口保持：**路径、方法、鉴权头、请求/响应字段名与类型、主要状态码**（Electron 主进程
`src/main/{auth,projects,chat,showcase,library,points}.ts` 无需改即可工作）。

| 分组 | 接口 | 关键兼容点 |
| --- | --- | --- |
| Auth | `/v1/auth/register|login|me|logout|change-name|change-password` | 用户名 2–24；密码 ≥6；scrypt 兼容；token 只存 sha256；`id` 返回字符串；时间戳为 ms |
| Points | `/v1/points/me|checkin|ledger|packages|redeem` | 字段与中文提示沿用；签到幂等；兑换码 sha256 + 行锁；402 文案 |
| Projects | `/v1/projects*` | board/sch ≤4MB；同名 409；删除级联行为一致 |
| Chats | `/v1/chats/{pid}` GET/PUT/DELETE | `data:{ui,api}`；≤512KB |
| Showcase | `/v1/showcase*` | 列表过滤 `q`、gerber 权限（allowDownload 非作者 403）、各种大小限制 |
| Library | `/v1/library` GET/PUT | data ≤1MB；按用户隔离 |
| Ops | `/health`、`/v1/app-update`、`/v1/admin/upload` | `/health` 保持 `points_tokens_per_point` 等字段；上传流式落盘、≤400MB、临时文件原子 rename、常量时间校验 `X-Upload-Token` |
| Models | `/v1/models` | 返回 `minihub-agent` 与实际上游模型 |
| Legacy Chat | `/v1/chat/completions` | OpenAI 兼容；auth + 积分；流式 SSE 透传 `tools/tool_calls` |

**统一约定**
- 错误响应保持 FastAPI 风格 `{ "detail": "..." }`（客户端已有错误解析），额外可带 `code`。
- 请求体大小按路由单独设置 `express.json({ limit })`，避免全局过大。
- 更新源上传接口使用原始 body 流（`req` 流写入 `.part` 文件），不使用 multipart。
- 中间件顺序：requestId → pino-http → cors → helmet → rateLimit → 路由级 auth → handler → error handler。

---

## 6. 服务端 Agent 设计（pi-agent-core + pi-ai）

### 6.1 模型接入层（pi-ai）

`agent/provider.ts`：

1. 使用 `createModels()` 创建集合（只注册需要的 provider，减小启动开销）。
2. 默认场景：从环境变量读取 `UPSTREAM_BASE_URL`、`UPSTREAM_API_KEY`、`UPSTREAM_MODEL`、可选 `UPSTREAM_PROVIDER`。
   - 预置 DeepSeek 时用 DeepSeek provider 工厂；
   - 自建/中转/任意 OpenAI-compatible 时通过 `createProvider()` 注册 `api: "openai-completions"` 的
     自定义 provider（`baseUrl`、`apiKey`、`models` 元数据：id/name/contextWindow/maxTokens/reasoning/input/cost）。
3. 对外模型名映射：客户端/接口传入 `minihub-agent` → 映射到配置的实际模型；`GET /v1/models` 暴露别名。
4. 认证：API Key 从环境变量读取，不写入数据库/日志；不使用全局 env 隐式发现，统一通过
   provider 配置或请求级 `getApiKey` 注入，便于后续扩展多模型。
5. Usage：读取 pi-ai 返回的 `usage`（input/output/cacheRead/cacheWrite/cost.total）供计费与
   `mh_ai_usage` / `mh_agent_runs` 记录。

### 6.2 Agent 运行时（pi-agent-core）

`agent/runtime.ts` 为每次请求创建一个 `Agent`（无状态、可水平扩展）：

```ts
const agent = new Agent({
  initialState: {
    systemPrompt,              // 基础提示 + EDA 约定 + skill 索引 + 安全边界
    model,                     // pi-ai Model
    tools,                     // 服务端 EDA AgentTool[]
  },
  streamFn: models.streamSimple.bind(models),
  toolExecution: 'sequential', // PCB 写入必须按依赖顺序，先保守串行
  transformContext: async (messages) => injectBoardSnapshot(messages, session), // 每轮注入最新 PCB 快照
  beforeToolCall: async ({ toolCall, args }) => {
    // 计划模式拦截写工具；参数边界；单 run 工具调用次数上限；危险批量删除保护
  },
  afterToolCall: async ({ toolCall, result, isError }) => {
    // 截断超长输出（如 >14000 字符）；记录审计；统计动作
  },
  getApiKey: async () => config.upstreamApiKey,
});
```

- **事件订阅**：`agent.subscribe(event => bridge.emit(event))`，把 pi-agent-core 事件映射为 SSE：
  - `message_update` + `assistantMessageEvent.text_delta` / `thinking_delta` → `text_delta` / `thinking_delta`
  - `tool_execution_start/update/end` → `tool_start/tool_update/tool_end`
  - `turn_end` → 统计该轮 usage、扣费、检查步数/余额/超时
  - `agent_end` → 汇总最终 `message`、working board、UI actions、usage，发 `done`
- **步数与时间控制**：在 `turn_end` 计数，超过 `AGENT_MAX_TURNS`（默认 24）调用 `agent.abort()`；
  或使用 `finishTurn` 返回 `{ action: 'end' }`。整体超时由 `setTimeout` + `AbortController` 驱动。
- **中断**：`req.on('close')` / `res.on('close')` 绑定 AbortController；触发 `agent.abort()`，
  停止后续工具执行与模型调用。
- **历史消息**：客户端把当前会话历史（`mh_chats` 中 `api` 消息）随请求发送；服务端由
  `agent/history.ts` 转成 pi-ai `Message[]`（user / assistant text+toolCall / toolResult）；
  服务端不维护长驻会话，方便重试与横向扩展。
- **错误处理**：pi-ai `error` 事件 / 上游 401/429/503 → 映射 SSE `error` 事件（含 code、message、
  retryable），HTTP 阶段错误用统一错误体。

### 6.3 板子工作副本与客户端交互

服务端 Agent 需要真正“改板子”，但当前编辑状态与撤销栈在 Electron 渲染层。方案：

**推荐：服务端快照工作副本 + 最终整包/动作回传**
1. Electron 调 `POST /v1/agent/run` 时附带最新 `board`（若未带则由服务端按 `projectId` 从
   `mh_projects` 读取）、`ui { activeLayer, grid, selection }`、`projectId`、`mode`、`message`、`history`。
2. 服务端创建 `BoardSession`：深拷贝 `board` 作为 working doc；加载元件库（内置 + 该用户
   `mh_library` 自定义元件）。
3. 工具直接在 working doc 上执行纯函数修改；`ui` 类工具（`zoom_to`、`select_objects`、
   `set_active_layer`）不直接改 UI，而是把 UI action 入队，在 `done` 事件中返回。
4. 结束时 SSE `done` 返回：
   - `message`：最终助手文本（及新消息列表，供客户端写入会话）；
   - `board`：修改后的完整板子文档（或 JSON Patch；板子 ≤4MB，整包更简单可靠）与 `boardChanged`；
   - `actions`：UI actions 列表（zoom/select/setActiveLayer）；
   - `usage` / `pointsCost` / `balanceAfter`。
5. Electron 收到后：若 `boardChanged`，用现有 checkpoint/撤销机制把新文档一次性应用到编辑器
   （可 Ctrl+Z 撤销整轮）、再触发正常自动保存 `PUT /v1/projects/{pid}/board`；UI actions 依次执行。
6. 无头/服务端落库模式（可选 `persist: "server"`）：服务端在结束时原子更新 `mh_projects.board`，
   供后续 API/定时任务使用；默认 `persist: "client"`，避免覆盖用户未保存编辑。

**备选（不推荐一期做）**：服务端工具通过 SSE/WebSocket 反向 RPC 到 Electron 执行。
优点是直接复用现有 host/撤销栈；缺点是协议复杂、断线难恢复、工具无法脱离客户端复用。

### 6.4 新 Agent 接口协议

`POST /v1/agent/run`（`Authorization: Bearer <token>`，`Content-Type: application/json`，
响应 `text/event-stream`）

请求体：
```ts
{
  projectId?: string
  board?: PcbDocument           // 可选，默认读云端项目；客户端传当前最新文档
  ui?: { activeLayer?: string; grid?: number; selection?: string[] }
  mode?: 'execute' | 'plan'     // plan = 只读，只返回设计方案
  message: string               // 本轮用户输入
  history?: AgentHistoryMessage[] // 历史消息（可选，缺省仅本轮）
  skill?: string                // 可选，强制使用某个 skill
  clientRequestId?: string      // 幂等/日志
}
```

SSE 事件：
```text
event: run_started   data: {"runId":"...","model":"...","mode":"execute","balance":520}
event: text_delta    data: {"delta":"先读取板子..."}
event: thinking_delta data: {"delta":"..."}            # 模型支持时
event: tool_start    data: {"toolCallId":"...","name":"get_board_summary","args":{}}
event: tool_update   data: {"toolCallId":"...","partial":"..."}
event: tool_end      data: {"toolCallId":"...","name":"place_component","ok":true,"summary":"放置 R3 于 (30,10)"}
event: usage         data: {"turn":1,"input":1200,"output":300,"points":1,"balanceAfter":519}
event: done          data: {"message":{...},"board":{...},"boardChanged":true,"actions":[...],"usage":{...},"finishReason":"stop"}
event: error         data: {"code":"UPSTREAM_ERROR","message":"...","retryable":true}
```
- SSE 头：`Cache-Control: no-cache, no-transform`、`Connection: keep-alive`、`X-Accel-Buffering: no`；
  每 15s 发送 `: ping` 心跳。
- 客户端使用 `fetch` + `ReadableStream` 解析 SSE；`AbortController` 停止即断开连接，服务端自动取消。
- 预览/探测类接口：`POST /v1/agent/preview` 可选（只读 DRC/摘要，不调用模型）；`GET /v1/agent/skills` 返回
  可用 skills 列表供客户端展示/选择。

### 6.5 旧接口兼容与客户端迁移

- **阶段 A（服务端切换）**：保留 `/v1/chat/completions`，由 `legacy/chatCompat.ts` 基于 pi-ai 做
  OpenAI Chat Completions ↔ pi-ai Context/事件转换（含 `tools`、`tool_calls`、`role: tool`、SSE
  `data: [DONE]`），或在过渡期保留直通上游的轻量代理；客户端无需改动即可工作，积分照扣。
- **阶段 B（客户端接入新运行时）**：Electron `AgentPanel` 在内置模型下改调 `/v1/agent/run`，
  展示服务端工具卡片流、应用 `board/actions`；自定义模型继续走本地直连（不扣积分）；
  本地指令模式保留为离线兜底。
- **阶段 C**：旧 `/v1/chat/completions` 保留为兼容/第三方 OpenAI 客户端入口（文档标注 deprecated），
  或按发版情况最终下线。

---

## 7. 内置 EDA/PCB 工具与 Skills

### 7.1 工具设计原则

- 工具定义在服务端（`AgentTool`），参数使用 JSON Schema（`@earendil-works/pi-schema` 或等价），
  返回值统一字符串化 JSON：`{"ok":true,...}` / `{"ok":false,"error":"..."}`，失败不抛异常。
- 每个工具标记元数据：`readOnly` / `mutatesBoard` / `uiOnly` / `executionMode`，供计划模式、
  审计和 SSE 展示使用。
- 纯领域函数放在 `domain/`：工具只做参数校验 + 调领域函数 + 记录变更，便于单元测试。
- 安全限额：单次请求工具调用上限（如 64）、单轮批量对象上限（如 200 个元件/走线点）、
  字符串/数组长度校验、禁止路径/命令/网络类工具。

### 7.2 工具清单

**P0：迁移现有 22 个工具（与 `src/renderer/src/agent/tools.ts` 对齐）**

| 类别 | 工具 |
| --- | --- |
| 读 | `get_board_summary`、`list_components`、`get_component`、`list_traces`、`list_vias`、`list_nets`、`run_design_tests`、`search_library` |
| 网络/布线 | `set_net_targets`、`auto_assign_nets`、`add_trace`、`move_trace`、`set_trace_points`、`set_trace_point`、`add_via` |
| 元件 | `place_component`、`move_component`、`rotate_component` |
| 删除 | `delete_objects`（位号/trace/via/net/selected/dangling-traces） |
| UI | `zoom_to`、`select_objects`、`set_active_layer`（返回 action，客户端执行） |

**P1：增强 EDA 能力（服务端实现，建议一期/二期）**

| 工具 | 作用 |
| --- | --- |
| `create_outline` / `set_outline` | 设置矩形/圆角/多边形板框（含尺寸校验、自动把超出元件提示） |
| `set_layer_stack` | 设置 2~32 偶数铜层（联动层名与现有走线） |
| `list_copper` / `add_copper_zone` / `delete_copper_zone` | 读取/添加/删除铺铜区 |
| `duplicate_component` | 复制元件（保持封装/网络/旋转） |
| `place_array` | 按行列/间距批量放置同封装元件（排针、LED 阵列、去耦电容阵列） |
| `list_layers` | 列出当前层栈、当前层、各层元素统计 |
| `get_net_connectivity` | 给定 net，返回焊盘连通性/孤岛/未布线统计（复用 DRC 逻辑） |
| `get_design_rules` / `set_design_rules` | 读取/修改线宽、间距、过孔默认值（带范围校验） |
| `rename_net` | 网络整体重命名 |
| `get_library_component` | 查看封装焊盘/丝印详情，供放置前确认 |
| `save_custom_footprint` | 将自定义封装写入用户 `mh_library`（需显式参数与大小校验） |
| `export_gerber` | （P2）服务端生成 Gerber 文件并返回下载/项目记录；一期可先做 preflight 检查 |

**P2：高阶能力（按迭代）**
- 拓扑辅助：基于网络表的简易曼哈顿/45° 两点布线建议（不直接承诺通用自动布线）。
- 布局建议：按功能块/接口位置给出摆放方案并生成 `place_component` 计划。
- 版图审查：综合 DRC + 线宽/过孔/铜区/丝印的可读性报告。

### 7.3 Skills（知识/流程层）

Skills 与工具解耦：**工具负责“能做什么”，Skills 负责“怎么做、按什么规范做”**。
存放在 `server/skills/<name>/SKILL.md`，带 frontmatter：

```markdown
---
name: drc-fix
description: 读取 DRC 报告并按严重级别最小化修复 PCB 问题
version: 1
tools: [run_design_tests, list_traces, get_component, set_trace_points, move_component, add_via]
---
（步骤、检查清单、常见错误、验收标准）
```

加载方式：
- 启动时扫描校验（名称唯一、描述必填、大小限制），生成 skill 索引注入系统提示；
- 工具 `load_skill(name)` 按需返回完整正文（渐进披露，节省 token）；请求指定 `skill` 时直接预加载；
- 纯 Markdown 知识，不执行任意代码；后续如需“带脚本的 skill”，只能由服务端内置 TS 函数注册，
  绝不加载用户上传脚本。

**内置 Skills（一期）**
1. `pcb-basics`：坐标/层/网络/封装约定，工具使用顺序，修改安全规则。
2. `new-board-bringup`：从需求到板框→元件放置→网络分配→布线→DRC 的完整流程。
3. `drc-fix`：按 error→warn→info 修复，每次修复后复跑 DRC，禁止大范围重写。
4. `power-and-decoupling`：电源走线宽度、去耦电容就近摆放、过孔/铺铜建议。
5. `footprint-and-library`：如何搜索内置库、检查焊盘、自定义封装注意事项。
6. `plan-mode`：只读方案输出格式（元件清单、网络表、布局/布线步骤、风险）。
7. `gerber-export-check`：导出前检查清单（板框、DRC、层栈、丝印、钻孔）。

**扩展机制**：新增 skill 只需加目录与 Markdown；新增工具在 `agent/tools/` 注册并补充测试，
系统提示中的工具/技能索引自动生成，避免手工维护两份清单。

### 7.4 系统提示与上下文

- 基础系统提示：角色、单位/坐标约定、先读后改再复核、工具失败自纠（同错≤2 次）、
  计划模式限制、最终回复中文简洁列出修改与 DRC 结果。
- 每轮通过 pi-agent-core `transformContext` 注入最新【当前 PCB 快照】（板框、层栈、规则、
  数量、元件速览、网络、选中），避免模型凭空猜坐标。
- 上下文控制：历史裁剪（保留最近 N 轮 + 工具结果截断）、工具输出 >14k 字符截断并提示。
- Skills 索引 + `load_skill` 避免一次性塞入全部流程造成 token 浪费。

---

## 8. 安全、配额与可观测性

1. **鉴权**：除 `/health`、`/`、`/v1/auth/register|login`、`/v1/app-update` 外，业务与 Agent
   接口一律 `requireUser`；所有查询带 `user_id` 防越权。
2. **速率限制**：IP 级（沿用 `RATE_LIMIT_PER_MIN`，内存滑动窗口，多实例时换 Redis）+ 用户级
   （Agent run 次数/并发，如单用户同时 1~2 个 run）；超限 429。
3. **输入校验**：zod 校验所有请求体；限制字符串长度、数组大小、文档大小；工具参数二次校验。
4. **上传安全**：`/v1/admin/upload` 常量时间校验 token、文件名白名单 `[A-Za-z0-9._-]{1,120}`、
   流式写临时文件、超 400MB 立即中止并清理、`fs.rename` 原子替换。
5. **密钥与日志**：API Key/Token 不入日志（pino redact）；请求日志记录 reqId、userId、status、
   耗时；Agent 日志记录 runId、工具名、耗时、usage，不记录完整板子内容。
6. **Agent 安全边界**：不启用任何 bash/文件读写工具；工具白名单；plan 模式 `beforeToolCall`
   拒绝写工具；单 run 步数/时长/token 上限；删除类工具要求目标明确（禁止空 targets/通配全部），
   `delete_objects` 大批量删除前可要求模型二次确认或限制单次数量。
7. **可观测性**：`/health` 返回 DB 连通性、上游配置状态、版本；`mh_agent_runs` 可查失败率、
   平均耗时与 token 消耗；可选 pino 日志采集 + 简单统计脚本（admin CLI 子命令）。
8. **优雅退出**：收到 SIGTERM 停止接收新连接，等待进行中的 SSE run 收尾/超时后关闭连接池。

---

## 9. 部署与运维

### 9.1 环境变量（沿用并补充）

```dotenv
# 服务
PORT=8888
NODE_ENV=production
CORS_ORIGINS=*
LOG_LEVEL=info

# 模型（pi-ai 上游）
UPSTREAM_BASE_URL=https://api.deepseek.com/v1
UPSTREAM_API_KEY=sk-...
UPSTREAM_MODEL=deepseek-flash
# 可选：UPSTREAM_PROVIDER=deepseek | openai-compat
AGENT_MAX_TURNS=24
AGENT_TIMEOUT_MS=180000

# MySQL
DB_HOST=127.0.0.1
DB_PORT=3306
DB_USER=minihub_app
DB_PASSWORD=...
DB_NAME=minihub_eda
DB_POOL_LIMIT=10
SESSION_TTL_DAYS=30

# 积分
POINTS_TOKENS_PER_POINT=5000
POINTS_SIGNUP_BONUS=500
POINTS_CHECKIN_BASE=20
POINTS_CHECKIN_DAY7=60

# 限流/运维
RATE_LIMIT_PER_MIN=120
AGENT_RUNS_PER_MIN=10
UPDATE_DIR=/opt/minihub-agent/releases
PUBLIC_BASE_URL=https://davebella.top/minihub-agent
UPLOAD_TOKEN=...
```

### 9.2 构建与 systemd

```bash
cd /opt/minihub-agent
npm ci --omit=dev=false   # 若在服务器构建需要 devDependencies；推荐 CI 构建后上传 dist
npm run migrate           # 版本化迁移（或启动时自动执行）
npm run build
```

`deploy/minihub-agent.service` 改为：

```ini
[Service]
Type=simple
WorkingDirectory=/opt/minihub-agent
EnvironmentFile=/opt/minihub-agent/.env
ExecStart=/usr/bin/node /opt/minihub-agent/dist/index.js
Restart=always
RestartSec=3
```

### 9.3 nginx 注意点

- 新增/修改 streaming location：
  ```nginx
  location /minihub-agent/ {
    proxy_pass http://127.0.0.1:8888/;
    proxy_http_version 1.1;
    proxy_buffering off;          # SSE 关键
    proxy_cache off;
    proxy_read_timeout 600s;
    proxy_send_timeout 600s;
    client_max_body_size 300m;
    proxy_request_buffering off;
  }
  location /minihub-agent/releases/ { alias /opt/minihub-agent/releases/; }
  ```
- 保持原有 `/v1/app-update`、上传与静态更新包路径不变，客户端无需调整。

### 9.4 管理 CLI

`server/admin_points.py` 替换为 `npm run admin -- <cmd>`：
- `gen-codes --points 600 --count 10 --batch test [--expires 2027-01-01]`
- `add-points --user <name> --points 200 --note "活动赠送"`
- `user --user <name>`（查看余额/累计/最近签到）
- 可选 `cleanup-usage --before 2026-01-01`、`stats --days 7`。

---

## 10. 测试方案

1. **领域单测**：几何/旋转/焊盘世界坐标/网络分配/DRC/动作纯函数，与现有客户端行为对齐。
2. **工具单测**：每个 EDA 工具正常路径 + 非法参数 + 只读拦截 + 输出结构 `{ok}`。
3. **积分单测**：token→积分取整、余额不足截断、幂等键不重复扣费、签到跨天/连签第 7 天。
4. **接口集成测试**：supertest + 测试 MySQL，覆盖注册/登录/改密/项目/广场/元件库/聊天/积分/
   兑换码，重点校验与现网响应字段一致；上传大小限制与原子落盘。
5. **Agent 合约测试**：
   - 用 pi-ai faux provider / mock stream 驱动 pi-agent-core：验证事件顺序、SSE 格式、
     tool_start/tool_end、board 变更回传、plan 模式拒绝写工具、步数/超时/中断、扣费与 `usage`。
   - 真实模型联调（可选 nightly）：DeepSeek 跑典型指令（板概况、放电阻、连线、DRC、导出前检查）。
6. **兼容回归**：用当前 Electron 客户端连本地 TS 服务端跑通登录、项目、Agent（旧接口）与积分页。

---

## 11. 迁移实施阶段

| 阶段 | 内容 | 验收标准 |
| --- | --- | --- |
| P0 方案验证 | 安装 pi 包、验证 provider/Agent/事件/usage API；抽样导出生产表结构；搭 TS 服务端骨架 | 最小 demo 用 pi-agent-core 跑通一次工具调用 + 流式 SSE；类型检查通过 |
| P1 基础设施与账号 | env/zod、Express app、MySQL 池、migrations、auth、health、错误处理、日志、限流 | 现有账号可登录；token 校验一致；health 字段兼容 |
| P2 业务接口迁移 | projects/chats/showcase/library/points/app-update/admin-upload/admin CLI | 现有客户端主流程全部走通；集成测试通过 |
| P3 Agent 运行时 | pi-ai provider + pi-agent-core runtime + 旧 chat/completions 桥 + 计费幂等 | 旧接口流式/tool_calls 正常，积分正确扣减 |
| P4 EDA 工具与 Skills | 共享 domain 抽取、22 工具迁移、P1 工具、6+ Skills、`/v1/agent/run` SSE | 模型可独立完成“读板→放元件→连线→DRC”；plan 模式只读；客户端联调通过 |
| P5 客户端切换与上线 | AgentPanel 改用新接口并应用 board/actions；灰度部署 TS 服务；监控；下线 Python | 线上无 5xx 异常；积分对账一致；回滚预案验证 |
| P6 清理 | 删除 `server/app.py`、`requirements.txt`、`admin_points.py`、`__pycache__`；更新 README/AGENTS 文档与脚本 | 仓库不再依赖 Python 运行服务端 |

**回滚预案**：切换初期保留原 Python systemd unit 与 venv/代码副本；数据库只做向后兼容新增列/表，
TS 服务端异常时可快速切回 Python 服务；确保旧服务忽略新增字段。

---

## 12. 风险与待确认点

| 风险/决策 | 说明 | 建议 |
| --- | --- | --- |
| 客户端 Agent 请求协议变化 | 旧 `/chat/completions` 由客户端执行工具；新 `/v1/agent/run` 由服务端执行工具 | 保留旧接口兼容；Electron 侧单独阶段接入新接口 |
| 模型内工具执行与编辑器撤销 | 服务端改 board 后如何融入现有撤销栈 | 返回整包 board + UI actions，客户端作为一次 checkpoint 应用 |
| pi 包版本/API 变化 | 包迭代较快（当前 README API 为 Agent/streamFn/createProvider 等） | 锁定版本、集中封装 provider/runtime，类型声明驱动开发 |
| 独立提取共享 domain 的改动量 | 客户端 `agent/tools.ts`、`drc.ts`、`store` 已有实现 | 先服务端同构实现 + 行为对齐测试，后续再抽 workspace 包 |
| SSE 经过 nginx 缓冲 | 默认 proxy buffering 会导致流式卡顿 | 明确关闭 `proxy_buffering` 与设置长超时 |
| 积分并发/透支 | 流式过程中实际 token 未知 | turn 级 usage 扣费 + 行锁 + 幂等键 + 余额上限约束输出 |
| 模型输出对 PCB 的破坏性修改 | 误删/批量覆盖 | 单轮撤销 + plan 模式 + 工具限额 + 删除需明确目标 + beforeToolCall 审计 |
| 探索项：`/v1/agent/run` 是否复用 `mh_chats` 持久化 | 当前聊天记录由客户端保存 | 一期客户端保存；二期可迁移服务端会话表 |

---

## 13. 一期交付物清单

- [ ] `server/` TypeScript/Express 工程（可构建、可测试、可部署）
- [ ] MySQL migrations + 兼容现有数据的校验脚本
- [ ] 全部现有 REST 接口 + 管理 CLI
- [ ] pi-ai provider 配置（DeepSeek/OpenAI-compatible 可切换）
- [ ] pi-agent-core 运行时 + SSE 事件流 + 取消/超时/步数/计划模式
- [ ] 服务端 EDA 工具（22 个迁移工具 + 首批增强工具）
- [ ] 6~7 个内置 EDA Skills 及加载机制
- [ ] `/v1/agent/run` 接口 + 旧 `/v1/chat/completions` 兼容
- [ ] 积分扣费幂等、usage 审计、兑换码管理
- [ ] 部署配置（systemd/nginx/.env.example）与测试报告
- [ ] 文档更新（`server/README.md`、`docs/AGENT.md`、本方案）
