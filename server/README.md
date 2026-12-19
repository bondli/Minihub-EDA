# Minihub Agent Server（Python）

给 Minihub EDA 客户端的「内置 Agent」提供 `POST /v1/chat/completions`（OpenAI 兼容，支持 `tools` 函数调用）。
客户端只是把 `messages / tools / model` 发到这里；密钥与模型都在服务器侧，之后换成自训练模型只改环境变量即可。

## 接口

- `POST /v1/chat/completions` —— 透传到上游（默认 DeepSeek），`model: minihub-agent` 映射到 `UPSTREAM_MODEL`
- `GET /health` —— 检查：上游地址、模型、是否配置了 key
- `GET /v1/models` —— 模型列表（minihub-agent / UPSTREAM_MODEL）

## 云端账号接口（MySQL）

账号存在独立数据库 `minihub_eda`（表 `mh_users` / `mh_sessions`），专用账号 `minihub_app` 只被授权对该库操作，
与同一 MySQL 实例里的其他库（如 store_pos）完全隔离。

| 接口 | 说明 |
| --- | --- |
| `POST /v1/auth/register` | `{name, password}` → `{user:{id,name,createdAt}, token}`；用户名 2-24 字符、密码 ≥6 位 |
| `POST /v1/auth/login` | `{name, password}` → `{user, token}` |
| `GET /v1/auth/me` | `Authorization: Bearer <token>` → `{user}` |
| `POST /v1/auth/logout` | 删除当前 token 的会话 |

密码用 scrypt + 随机 salt 存哈希；token 只存 sha256 哈希；会话 30 天过期（`SESSION_TTL_DAYS`）。
需要 `.env` 里配置 `DB_HOST / DB_PORT / DB_USER / DB_PASSWORD / DB_NAME`（见 `.env.example`）。
客户端（Electron 主进程 `src/main/auth.ts`）默认请求 `https://davebella.top/minihub-agent/v1/auth/*`（可用环境变量 `MINIHUB_AUTH_BASE` 覆盖），token 存 `data/session.json`。

## 在服务器上部署（Ubuntu / Debian / Alibaba Cloud Linux 都适用）

```bash
# 1) 上传 server 目录（可以在 HexHub 的 SFTP 里新建 /opt/minihub-agent 后拖上去）
sudo mkdir -p /opt/minihub-agent && sudo chown $USER /opt/minihub-agent
# 把本目录所有文件放到 /opt/minihub-agent/（app.py、requirements.txt、.env.example、deploy/）

# 2) Python 虚拟环境 + 依赖（Python >= 3.9）
cd /opt/minihub-agent
python3 -m venv .venv
./.venv/bin/pip install -U pip -i https://mirrors.aliyun.com/pypi/simple
./.venv/bin/pip install -r requirements.txt

# 3) 配置密钥
cp .env.example .env
nano .env     # 填 UPSTREAM_API_KEY=你的 DeepSeek key；可选 SERVER_API_KEY

# 4) 前台试跑
set -a; . /opt/minihub-agent/.env; set +a
./.venv/bin/uvicorn app:app --host 0.0.0.0 --port 8000
curl -s http://127.0.0.1:8000/health

# 5) 注册成 systemd 服务（开机自启、挂了自动重启）
sudo cp deploy/minihub-agent.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now minihub-agent
sudo systemctl status minihub-agent --no-pager
```

## 放行端口

- 云服务器控制台的防火墙 / 安全组放行 **TCP 8000**（只对公网开 8000；服务器自己的 SSH 端口保持原样）；
- 想用 80/443 + 域名：用 Nginx 反代 `http://127.0.0.1:8000`（可选，加 HTTPS 更稳）。

## 访问控制（用户无需手动填 Key）

- App 内置了一个 `CLIENT_TOKEN`，每次请求自动带请求头 `X-Minihub-Client: <token>`；服务器 `.env` 里 `CLIENT_TOKEN` 填同一个值即可。
  这样外部扫描/陌生人直接 curl 会被 401 挡掉，而用户不用知道也不用填任何 Key。
- 轮换：改 `.env` 的 `CLIENT_TOKEN` 并同步改 `src/renderer/src/agent/llm.ts` 的 `MINIHUB_CLIENT_TOKEN`，重发版即可。
- 另有可选的 `SERVER_API_KEY`（Bearer）给管理员/自己调试用；两套任一对即可通过。
- `RATE_LIMIT_PER_MIN`：每 IP 每分钟最多请求数（默认 120），超出返回 429。

## 聊天记录接口（需用户登录 token）

`/v1/chat/completions` 与 `/v1/chats/*` 都要求 `Authorization: Bearer <用户登录 token>` + 客户端口令 `X-Minihub-Client`（缺任一 → 401）。

| 接口 | 说明 |
| --- | --- |
| `GET /v1/chats` | 当前用户有聊天记录的项目列表 `{projects:[{projectId, updatedAt, size}]}` |
| `GET /v1/chats/{projectId}` | 取该项目记录 `{projectId, data:{ui, api}, updatedAt}`；没有则 `data:null` |
| `PUT /v1/chats/{projectId}` | 保存整份记录 `{data:{ui, api}}`（UPSERT，≤512KB） |
| `DELETE /v1/chats/{projectId}` | 清空该项目记录 |

存储：表 `mh_chats(user_id, project_id, data, created_at, updated_at)`，主键 `(user_id, project_id)`——
**每个账号的每个项目各一行，互不影响**；不同账号也互相看不到（查询都带 `user_id`）。

## 项目推荐（广场）接口（需用户登录 token）

| 接口 | 说明 |
| --- | --- |
| `GET /v1/showcase?q=` | 公开项目列表（按更新时间倒序，最多 100 条）：id/author/name/description/tags/preview/gerberCount/createdAt/updatedAt/mine |
| `POST /v1/showcase` | 发布：`{name, description, tags, doc, preview, gerbers:[{name,content}], allowDownload}`；doc 是项目 JSON 快照（≤1MB），Gerber 每个 ≤4MB、合计 ≤8MB、最多 40 个；`allowDownload:false` 时只有作者能读 Gerber（其他人 403） |
| `GET /v1/showcase/{id}` | 详情：含 doc、preview、gerbers 列表（不含文件内容） |
| `GET /v1/showcase/{id}/gerbers/{gid}` | 读取某个 Gerber 文件内容；项目 `allow_download=0` 且非作者 → 403 |
| `DELETE /v1/showcase/{id}` | 仅发布者本人可删（级联删掉其 Gerber） |

表：`mh_pub_projects`（author、name、description、tags、doc、preview…）+ `mh_pub_gerbers`（project_id、name、size、content）；用户删除账号时级联删除。
客户端主进程 `src/main/showcase.ts` 暴露 `window.minihub.showcase.list/get/publish/remove/gerber`；首页左侧栏「推荐」→ `home/ExploreView.tsx`。

## 云端项目（板子/原理图数据）接口（需用户登录 token）

| 接口 | 说明 |
| --- | --- |
| `GET /v1/projects` | 当前用户的项目列表：id/name/updatedAt/stats/preview |
| `POST /v1/projects` | 新建 `{name}` → `{id}`（服务端生成默认板子/原理图文档） |
| `GET /v1/projects/{pid}/board` / `.../sch` | 读板子 / 原理图文档 |
| `PUT /v1/projects/{pid}/board` | 保存板子 `{doc, stats?, preview?}`（≤4MB） |
| `PUT /v1/projects/{pid}/sch` | 保存原理图 `{doc}`（≤4MB） |
| `POST /v1/projects/{pid}/rename` | 重命名 `{name}`（同时更新 board 里 name/updatedAt） |
| `DELETE /v1/projects/{pid}` | 删除项目 |

表 `mh_projects(user_id, pid, name, board, sch, stats, preview, created_at, updated_at)`，主键 `(user_id, pid)`——每个账号的项目互相隔离。
客户端主进程 `src/main/projects.ts` 全部走这套接口（仅云端，不读写本机项目目录）。默认板子文档带 `layers: ['top','bottom']`，可在图层面板切成 4/6/8 层，层栈随 doc 一起保存。

## 客户端设置（Minihub EDA）

编辑器右上角 ✦ 打开 Agent → ⚙：

| 字段 | 值 |
| --- | --- |
| 模型服务地址 | `http://<服务器公网IP>:8000/v1` |
| 模型名 | `minihub-agent` |
| API Key | 留空即可（App 自带 `X-Minihub-Client` 口令）；只有你自己用 SERVER_API_KEY 调试时才填 |

点保存后发「测试当前 PCB」「放一个电阻 在 30,10」等验证。

## 以后换成自己的模型

- 用 vLLM / llama.cpp server / Ollama 等起一个 OpenAI 兼容端点（例如 `http://127.0.0.1:9000/v1`）；
- 把 `.env` 里 `UPSTREAM_BASE_URL` 改成它、`UPSTREAM_MODEL` 改成对应模型名，`UPSTREAM_API_KEY` 随便填非空；
  `sudo systemctl restart minihub-agent` 即可，客户端不用改。
- 模型要支持 function calling（tools / tool_calls）才能驱动 18 个工具；不支持时只能当普通问答。

## 本机测试（可选）

```bash
python -m venv .venv && .venv/bin/pip install -r requirements.txt   # Windows: .venv\Scripts\pip
set UPSTREAM_API_KEY=...   # PowerShell: $env:UPSTREAM_API_KEY='sk-...'
.venv\Scripts\python app.py
# 另开一个终端
curl http://127.0.0.1:8000/health
```