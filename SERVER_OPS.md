# Minihub EDA 服务端运维说明

服务端为 TypeScript + Express + MySQL + pi-agent-core 的 Node 服务，线上通过 PM2 管理，nginx 提供 `/minihub-agent/` 反向代理和更新包下载。

相关文件：

- [server/ecosystem.config.cjs](server/ecosystem.config.cjs)：PM2 配置
- [server/.env.example](server/.env.example)：环境变量模板
- [server/README.md](server/README.md)：接口与本地开发说明
- [scripts/release.mjs](scripts/release.mjs)：一键发版脚本入口
- [scripts/publish-update.mjs](scripts/publish-update.mjs)：更新包上传脚本
- [docs/SERVER_TS_DESIGN.md](docs/SERVER_TS_DESIGN.md)：服务端设计文档

> **线上实际部署（核对于 2026-12-26）**：ECS `43.137.13.146` 上 pm2 进程 `minihub-agent` 的实际 `exec cwd` 是 `/root/Minihub-EDA/server`，入口 `/root/Minihub-EDA/server/dist/index.js`（node v20.19.5）；`/root/Minihub-EDA` 是 git 克隆（origin `git@github.com:bondli/Minihub-EDA.git`，SSH key 可用）。`/opt/minihub-agent/` 下实际只有 `releases/`（更新包与 `app-update.json`）。
>
> 线上更新流程（在 `/root/Minihub-EDA` 执行）：`git fetch origin master && git reset --hard origin/master` → `cd server && npm ci && npm run build && node dist/cli/migrate.js` → `pm2 restart minihub-agent --update-env` → `curl -s http://127.0.0.1:8888/health`。`.env` 不在 git 里，reset 不会覆盖它。
>
## 1. 线上目录与进程

| 项目 | 说明 |
| --- | --- |
| 服务端目录 | `/opt/minihub-agent` |
| 进程名 | `minihub-agent`（PM2） |
| 监听端口 | `8888`（可在 `.env` 或 PM2 配置中修改） |
| 入口文件 | `dist/index.js` |
| 数据库 | MySQL 库 `minihub_eda` |
| 更新包目录 | `/opt/minihub-agent/releases/` |
| 上传口令 | `.env` 中的 `UPLOAD_TOKEN`，与本地 `.update-token` 对应 |
| 对外地址 | `https://davebella.top/minihub-agent/` |

服务器上常用的文件：

```text
/opt/minihub-agent/
├─ ecosystem.config.cjs
├─ .env
├─ dist/
├─ migrations/
├─ skills/
├─ releases/
│  ├─ app-update.json
│  ├─ Minihub-EDA-Setup-<版本>.exe
│  └─ Minihub-EDA-<版本>-win-x64-portable.zip
├─ package.json
└─ node_modules/
```

## 2. 首次部署

前提：Node.js ≥ 20、MySQL 8、PM2、nginx。

```bash
# 准备目录
sudo mkdir -p /opt/minihub-agent/releases
# 将项目 server 目录内容同步到 /opt/minihub-agent

cd /opt/minihub-agent
npm ci

# 配置环境变量（不要提交到 Git）
cp .env.example .env
nano .env

# 创建/升级数据库表
npm run migrate

# 构建
npm run build

# 用 PM2 启动
pm2 start ecosystem.config.cjs
pm2 save

# 如需开机自启
pm2 startup
# 按输出提示执行对应的 sudo 命令，然后再次执行：
pm2 save
```

检查服务：

```bash
pm2 status
curl -s http://127.0.0.1:8888/health
```

## 3. 配置项

配置写在 `/opt/minihub-agent/.env`，权限建议 `600`：

```bash
chmod 600 /opt/minihub-agent/.env
```

主要变量：

| 变量 | 用途 |
| --- | --- |
| `PORT` | 服务监听端口，默认 `8888` |
| `NODE_ENV` | 运行环境，生产填 `production` |
| `LOG_LEVEL` | 日志级别，默认 `info` |
| `UPSTREAM_BASE_URL` / `UPSTREAM_API_KEY` / `UPSTREAM_MODEL` | 上游模型配置 |
| `DB_HOST` / `DB_PORT` / `DB_USER` / `DB_PASSWORD` / `DB_NAME` | MySQL 连接配置 |
| `POINTS_TOKENS_PER_POINT` | 积分与 token 换算；默认 `5000` |
| `POINTS_SIGNUP_BONUS` / `POINTS_CHECKIN_BASE` / `POINTS_CHECKIN_DAY7` | 注册赠送与签到奖励 |
| `AGENT_MAX_TURNS` / `AGENT_TIMEOUT_MS` / `AGENT_MAX_TOOL_CALLS` / `AGENT_MAX_OUTPUT_TOKENS` | Agent 限额 |
| `RATE_LIMIT_PER_MIN` / `AGENT_RUNS_PER_MIN` | 限流配置 |
| `UPDATE_DIR` | 更新包目录，线上为 `/opt/minihub-agent/releases` |
| `PUBLIC_BASE_URL` | 对外基础地址，线上为 `https://davebella.top/minihub-agent` |
| `UPLOAD_TOKEN` | 更新包上传口令，不能为空 |

修改 `.env` 后需要重启 PM2 进程使配置生效：

```bash
cd /opt/minihub-agent
pm2 restart ecosystem.config.cjs --update-env
```

## 4. PM2 日常操作

```bash
# 查看状态
pm2 status
pm2 describe minihub-agent

# 查看日志
pm2 logs minihub-agent
pm2 logs minihub-agent --lines 200

# 重启 / 平滑重启
pm2 restart ecosystem.config.cjs --update-env
pm2 reload ecosystem.config.cjs

# 停止 / 启动 / 删除
pm2 stop minihub-agent
pm2 start minihub-agent
pm2 delete minihub-agent

# 保存当前进程列表
pm2 save
```

PM2 默认日志目录为 `~/.pm2/logs/`，如长期运行建议配置 `pm2-logrotate`。

## 5. 更新服务端代码

将新的 `server` 代码同步到 `/opt/minihub-agent` 后执行：

```bash
cd /opt/minihub-agent
npm ci
npm run migrate
npm run build
pm2 restart ecosystem.config.cjs --update-env
curl -s http://127.0.0.1:8888/health
```

服务启动时也会执行数据库迁移，但发布前手动执行一次 `npm run migrate` 更便于确认结果。

## 6. 应用发版与更新包上传

本地项目发布流程：

```bash
# 在项目根目录双击 发布更新.cmd，或使用命令行
node scripts/release.mjs --version <版本号> --notes "更新说明"
```

前置条件：

- 安装 GitHub CLI：`gh`，并完成 `gh auth login`
- 当前网络访问 GitHub 需要代理时，先配置代理环境变量或 `gh` 的代理设置
- 更新说明同时作为 GitHub Release 的 Release Notes

脚本流程：

1. 修改 `package.json` / `package-lock.json` 和客户端版本字符串
2. 类型检查 + 构建桌面端
3. electron-builder 生成 NSIS 安装包
4. 生成便携 ZIP
5. 上传到服务器 `https://davebella.top/minihub-agent/v1/admin/upload`
6. 自动执行 git add / commit
7. 执行 `git push origin HEAD` 推送到 GitHub
8. 调用 `gh release create <版本号>` 创建 GitHub Release（tag 不带 `v`，与 `app-update.json` 的 `url` 保持一致），并上传 Setup 安装包和便携 ZIP；如果同 tag Release 已存在，则更新说明并覆盖上传资产

上传后服务器目录为：

```text
/opt/minihub-agent/releases/
├─ app-update.json
├─ Minihub-EDA-Setup-<版本>.exe
└─ Minihub-EDA-<版本>-win-x64-portable.zip
```

更新包下载地址：

```text
https://davebella.top/minihub-agent/releases/<文件名>
```

更新源检查：

```bash
curl -s https://davebella.top/minihub-agent/v1/app-update
```

发布前确认：

- 本地 `.update-token` 内容与服务器 `.env` 的 `UPLOAD_TOKEN` 一致
- 已安装 `gh` 并完成 `gh auth login`，且当前分支可推送到 `origin`
- nginx 已关闭请求缓冲并放行足够的上传体积
- 不要将 `.env`、`.update-token` 提交到 Git

## 7. nginx 配置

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

location /minihub-agent/releases/ {
  alias /opt/minihub-agent/releases/;
}
```

修改配置后检查并重载：

```bash
sudo nginx -t
sudo systemctl reload nginx
```

注意 `/minihub-agent/` 反代必须关闭 `proxy_buffering`，否则 Agent 的 SSE 流式输出可能无法实时显示。

## 8. 数据库与备份

```bash
# 备份
mysqldump -u root -p minihub_eda > /root/minihub_eda-$(date +%F).sql

# 查看/升级迁移
cd /opt/minihub-agent
npm run migrate
```

积分管理 CLI：

```bash
npm run admin -- user --user <用户名>
npm run admin -- add-points --user <用户名> --points 200 --note "活动赠送"
npm run admin -- gen-codes --points 600 --count 10 --batch 2026-12
```

## 9. 健康检查与排障

常用检查：

```bash
pm2 status
pm2 logs minihub-agent --lines 100
sudo ss -ltnp | grep -E ':8000|:8888'
curl -s http://127.0.0.1:8888/health
curl -s https://davebella.top/minihub-agent/v1/app-update
ls -lh /opt/minihub-agent/releases/
```

常见问题：

- **8888 未监听**：查看 `pm2 logs minihub-agent`；确认 `dist/index.js` 存在且已 `npm run build`。
- **数据库未配置**：检查 `/opt/minihub-agent/.env` 的 `DB_*`，修改后执行 `pm2 restart ecosystem.config.cjs --update-env`。
- **上传返回 403**：本地 `.update-token` 与服务器 `UPLOAD_TOKEN` 不一致。
- **上传返回 413**：检查 nginx `client_max_body_size`（例如调大到 `300m` 或更高，服务端限制 400MB）。
- **更新源返回 404**：确认 `releases/app-update.json` 已上传且 nginx `/releases/` alias 路径正确。
- **Agent 回复一次性出现/卡住**：检查 nginx 是否关闭 `proxy_buffering`，以及超时是否为 600s。
- **8000 仍被占用**：旧 Python 服务残留；确认并停止旧进程/旧 systemd 服务后重启服务器或清理自启配置。

## 10. 安全事项

- 服务器 `.env` 不要提交 Git，权限保持 `600`。
- `.update-token` 只保存在本地，不随项目提交。
- MySQL 不需要对公网开放，只给本机 Node 服务访问。
- 云服务器安全组/防火墙只需放行 SSH 和 80/443（或实际需要的对外端口），不要再放行旧 Python 的 8000 端口。
- 旧 Python 文件清理前先备份，且不要删除 `.env`、`releases/`、`migrations/` 和 Node 的 `dist/`、`node_modules/`。
