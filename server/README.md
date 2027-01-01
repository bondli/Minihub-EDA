# Minihub EDA Server（TypeScript + Express + MySQL + pi-agent-core）

为 Minihub EDA 桌面端提供：

- 账号 / 项目 / 聊天记录 / 元件库 / 项目广场 / 积分 / 应用更新源 等业务接口（MySQL 库 `minihub_eda`）
- **服务端 Agent**：`POST /v1/agent/run`（SSE），基于 `@earendil-works/pi-agent-core` + `@earendil-works/pi-ai`，
  在服务端执行内置 EDA/PCB 工具与 Skills，并按 token 扣除积分
- 兼容旧版 `POST /v1/chat/completions`（OpenAI 兼容，供现有桌面端与第三方调用；同样扣积分）

整体设计见 [`docs/SERVER_TS_DESIGN.md`](../docs/SERVER_TS_DESIGN.md)。

## 目录结构

```
server/
├─ src/
│  ├─ index.ts / app.ts        # 启动与 Express 组装
│  ├─ config/env.ts            # 环境变量
│  ├─ db/                      # mysql2 连接池 / 事务 / migrations 执行器
│  ├─ middleware/              # 鉴权、限流
│  ├─ routes/                  # auth / points / projects / chats / showcase / library / agent / legacyChat / ops
│  ├─ services/                # 密码哈希、积分计费、签到、兑换码
│  ├─ domain/                  # PCB 类型、几何、动作、DRC、内置元件库
│  ├─ agent/                   # pi-ai provider、pi-agent-core runtime、工具、Skills 加载、历史转换
│  └─ cli/                     # migrate / admin（兑换码、加减积分、查询用户）
├─ migrations/*.sql            # 版本化表结构迁移
├─ skills/<name>/SKILL.md      # 内置 EDA Skills
├─ ecosystem.config.cjs        # PM2 配置
└─ .env.example
```

## 环境要求

- Node.js ≥ 20（推荐 22/24 LTS）
- MySQL 8，数据库 `minihub_eda`（账号、项目、积分等表由 migrations 自动维护）
- 可选的 OpenAI-compatible 上游模型（默认 DeepSeek）

## 本地开发

```bash
cd server
npm install
cp .env.example .env   # 填 DB_* 与 UPSTREAM_API_KEY；不填 UPSTREAM_API_KEY 时 /v1/agent/run 返回 503
npm run migrate        # 创建/升级表结构（服务启动时也会自动迁移）
npm run dev            # tsx watch src/index.ts
# 或构建后运行
npm run build && npm start
```

健康检查：`curl http://127.0.0.1:8888/health`（含 `points_tokens_per_point`、`agent_runtime` 等字段）。

## 环境变量

见 [`.env.example`](.env.example)。关键项：

| 变量 | 说明 |
| --- | --- |
| `UPSTREAM_BASE_URL` / `UPSTREAM_API_KEY` / `UPSTREAM_MODEL` | pi-ai 上游（OpenAI-compatible）；`minihub-agent` 映射到该模型 |
| `DB_HOST/DB_PORT/DB_USER/DB_PASSWORD/DB_NAME` | MySQL 连接 |
| `POINTS_TOKENS_PER_POINT`（默认 5000） | 1 积分对应 tokens（输入+输出，每次调用向上取整） |
| `POINTS_SIGNUP_BONUS`（500）/ `POINTS_CHECKIN_BASE`（20）/ `POINTS_CHECKIN_DAY7`（60） | 新用户赠送、每日签到、连签第 7 天奖励 |
| `AGENT_MAX_TURNS` / `AGENT_TIMEOUT_MS` / `AGENT_MAX_TOOL_CALLS` / `AGENT_MAX_OUTPUT_TOKENS` | Agent 限额 |
| `RATE_LIMIT_PER_MIN` / `AGENT_RUNS_PER_MIN` | 限流（0 为关闭） |
| `UPDATE_DIR` / `PUBLIC_BASE_URL` / `UPLOAD_TOKEN` | 应用更新源与上传 |

## 服务端 Agent

### `POST /v1/agent/run`（SSE）

请求头 `Authorization: Bearer <用户 token>`，`Content-Type: application/json`：

```jsonc
{
  "projectId": "p-xxxx",        // 可选：按云端项目读取板子
  "board": { /* PcbDocument */ }, // 可选：客户端当前最新板子快照；缺省读云端项目
  "ui": { "activeLayer": "top", "grid": 0.5, "selection": [] },
  "mode": "execute",            // execute | plan（只读规划，禁止写工具）
  "message": "放一个电阻 R3 在 30,10 并连到 N1",
  "history": [ /* 可选：当前会话历史（OpenAI 风格 messages） */ ],
  "skill": "drc-fix"            // 可选：强制加载某个 Skill
}
```

SSE 事件：`run_started`、`text_delta`、`thinking_delta`、`tool_start`、`tool_update`、`tool_end`、`usage`、`error`、`done`。
`done` 返回 `{message, boardChanged, board?, actions, usage, balanceAfter, finishReason}`：

- `board`：修改后的完整 PCB 文档（客户端作为一次可撤销修改应用）
- `actions`：`zoom_to` / `select_objects` / `set_active_layer` 等 UI 动作
- 积分在每轮 `message_end` 按 usage 通过 `chargeTokens` 扣除，`(user_id, run_id, turn_index)` 幂等

其他：`GET /v1/agent/skills` 返回内置 Skills 列表。

### 内置工具（`src/agent/tools.ts`）

- 读取：`get_board_summary`、`list_components`、`get_component`、`list_traces`、`list_vias`、`list_nets`、`run_design_tests`、`search_library`、`get_library_component`、`list_layers`、`list_copper`、`get_design_rules`、`get_net_connectivity`、`list_skills`、`load_skill`
- 修改：`set_net_targets`、`auto_assign_nets`、`add_trace`、`move_trace`、`set_trace_points`、`set_trace_point`、`add_via`、`place_component`、`move_component`、`rotate_component`、`delete_objects`、`set_outline`、`set_layer_stack`、`set_design_rules`、`add_copper_zone`、`delete_copper_zone`、`rename_net`、`duplicate_component`、`place_array`、`save_custom_footprint`
- UI 动作：`zoom_to`、`select_objects`、`set_active_layer`

安全边界：不暴露 bash/文件系统工具；`plan` 模式通过 `beforeToolCall` 拦截写入；单 run 有工具调用次数/步数/超时上限。

### 内置 Skills（`skills/`）

`pcb-basics`、`new-board-bringup`、`drc-fix`、`power-and-decoupling`、`footprint-and-library`、`plan-mode`、`gerber-export-check`。
启动时加载 `SKILL.md`（frontmatter + Markdown），索引注入系统提示，模型通过 `load_skill` 按需读取全文。

## 旧版兼容接口

`POST /v1/chat/completions`：保留原 OpenAI 兼容协议（`stream`、`tools`、`tool_calls`），用于当前桌面端内置模型与第三方调用；
仍要求用户 Bearer token、预先校验积分（≤0 返回 402），并按上游 `usage` 或字符估算扣费。

## 其他业务接口

保持与旧 Python 服务完全一致的路径与响应结构：

| 分组 | 接口 |
| --- | --- |
| 账号 | `POST /v1/auth/register|login|logout|change-name|change-password`，`GET /v1/auth/me` |
| 积分 | `GET /v1/points/me`、`GET /v1/points/ledger`、`GET /v1/points/packages`，`POST /v1/points/checkin`、`POST /v1/points/redeem` |
| 项目 | `GET/POST /v1/projects`、`GET/PUT /v1/projects/:pid/board|sch`、`POST /v1/projects/:pid/rename`、`DELETE /v1/projects/:pid` |
| 聊天 | `GET/PUT/DELETE /v1/chats/:projectId`、`GET /v1/chats` |
| 广场 | `GET/POST /v1/showcase`、`GET /v1/showcase/mine`（我的发布）、`GET/DELETE /v1/showcase/:id`、`PATCH /v1/showcase/:id`（作者修改发布：名称/说明/标签/allowDownload/gerbers，`refresh:true` 同时用云端当前项目内容刷新板图与原理图）、`GET /v1/showcase/:id/gerbers/:gid`、`POST /v1/showcase/:id/like|tip`、`POST /v1/showcase/:id/refresh`（用云端当前项目内容刷新发布；原项目不存在 404）、关注 `POST/DELETE /v1/showcase/users/:id/follow` |
| 元件库 | `GET/PUT /v1/library` |
| 插件生态 | `GET /v1/plugins/market?q=&category=&sort=`（公开插件市场）、`GET /v1/plugins/mine`（我的云端插件，含仅自己使用）、`GET /v1/plugins/:id`（详情：清单 + README + versions 更新日志）、`GET /v1/plugins/:id/download`（zip base64，非作者计下载数）、`POST /v1/plugins`（`{ zip: base64, visibility: 'public' \| 'private', name?, description?, category?, tags?, readme?, homepage?, changelog? }`，zip 含 `minihub-plugin.json` 清单与源码，同用户同 plugin_key 覆盖更新并记录版本）、`PATCH /v1/plugins/:id`（作者编辑插件详情/可见性）、`POST /v1/plugins/:id/versions`（作者发布新版本 `{ zip, changelog? }`，版本号必须递增）、`DELETE /v1/plugins/:id`（撤回/删除）；目录导入：`npm run seed:plugins -- --user <用户名>` |
| 运维 | `GET /`、`GET /health`、`GET /v1/models`、`GET /v1/app-update`、`POST /v1/admin/upload`（原始流上传） |

密码仍使用 `scrypt$salt$hash`（N=16384,r=8,p=1,dklen=32），历史 Python 账号可直接登录；token 仅存 sha256 哈希。

## 积分管理 CLI

```bash
# 生成兑换码（需要 DB_* 环境变量或 .env；输出 JSON 含 codes）
npm run admin -- gen-codes --points 600 --count 10 --batch 2026-12 [--expires 2027-01-01]

# 手动加减积分
npm run admin -- add-points --user alice --points 200 --note "活动赠送"

# 查看用户积分与最近流水
npm run admin -- user --user alice
```

## 部署（pm2 + nginx）

```bash
# 服务器目录 /opt/minihub-agent
cd /opt/minihub-agent
npm ci
npm run migrate
npm run build
pm2 start ecosystem.config.cjs
pm2 save
pm2 startup    # 如尚未配置 pm2 开机自启
curl -s http://127.0.0.1:8888/health
```

更新代码后：`npm run build && pm2 restart ecosystem.config.cjs --update-env`。

nginx 反代时 SSE 需关闭缓冲：

```nginx
location /minihub-agent/ {
  proxy_pass http://127.0.0.1:8888/;
  proxy_http_version 1.1;
  proxy_buffering off;
  proxy_cache off;
  proxy_read_timeout 600s;
  proxy_send_timeout 600s;
  proxy_request_buffering off;
  client_max_body_size 300m;
}
location /minihub-agent/releases/ { alias /opt/minihub-agent/releases/; }
```

更新包上传：`curl -X POST -H "x-upload-token: $UPLOAD_TOKEN" --data-binary @app.exe "https://.../minihub-agent/v1/admin/upload?name=app.exe"`（≤400MB）。
