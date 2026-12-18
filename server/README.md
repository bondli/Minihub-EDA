# Minihub Agent Server（Python）

给 Minihub EDA 客户端的「内置 Agent」提供 `POST /v1/chat/completions`（OpenAI 兼容，支持 `tools` 函数调用）。
客户端只是把 `messages / tools / model` 发到这里；密钥与模型都在服务器侧，之后换成自训练模型只改环境变量即可。

## 接口

- `POST /v1/chat/completions` —— 透传到上游（默认 DeepSeek），`model: minihub-agent` 映射到 `UPSTREAM_MODEL`
- `GET /health` —— 检查：上游地址、模型、是否配置了 key
- `GET /v1/models` —— 模型列表（minihub-agent / UPSTREAM_MODEL）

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

## 客户端设置（Minihub EDA）

编辑器右上角 ✦ 打开 Agent → ⚙：

| 字段 | 值 |
| --- | --- |
| 模型服务地址 | `http://<服务器公网IP>:8000/v1` |
| 模型名 | `minihub-agent` |
| API Key | 若服务器设置了 `SERVER_API_KEY`，就填同一个值；否则留空 |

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
