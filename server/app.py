"""Minihub Agent 服务器端（OpenAI 兼容）

作用：给 Minihub EDA 客户端的内置 Agent 提供 /v1/chat/completions。
- 请求体：标准 OpenAI Chat Completions（messages / tools / tool_choice ...），原样转给上游模型；
- 上游：任何 OpenAI 兼容服务（默认 DeepSeek），密钥只放在服务器环境变量里，客户端不接触；
- 客户端 ⚙ 里填：服务地址 http://<服务器IP>:8000/v1 ，模型名 minihub-agent（或任意已支持的模型名）；
- 之后如果换成自训练模型，只要把 UPSTREAM_BASE_URL 指到本地推理服务（vLLM / llama.cpp 等 OpenAI 兼容端口）即可。
"""
import os
import time
from collections import defaultdict, deque

import httpx
from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

UPSTREAM_BASE = (os.environ.get('UPSTREAM_BASE_URL') or 'https://api.deepseek.com/v1').rstrip('/')
UPSTREAM_KEY = os.environ.get('UPSTREAM_API_KEY') or os.environ.get('DEEPSEEK_API_KEY') or ''
UPSTREAM_MODEL = os.environ.get('UPSTREAM_MODEL') or 'deepseek-flash'
SERVER_API_KEY = os.environ.get('SERVER_API_KEY') or ''
# 客户端内置的访问口令（App 自动带 X-Minihub-Client 头，用户无需知道）；留空则不校验
CLIENT_TOKEN = os.environ.get('CLIENT_TOKEN') or ''
# 每 IP 每分钟最多请求数（0 表示不限）
RATE_LIMIT_PER_MIN = int(os.environ.get('RATE_LIMIT_PER_MIN') or '120')
_hits = defaultdict(deque)

app = FastAPI(title='Minihub Agent Server', version='0.1.0')
app.add_middleware(CORSMiddleware, allow_origins=['*'], allow_credentials=False, allow_methods=['*'], allow_headers=['*'])


def _model_for(name):
    """minihub-agent 别名 -> 上游实际模型名"""
    if not name or name in ('minihub-agent', 'minihub'):
        return UPSTREAM_MODEL
    return name


def _check_auth(request: Request) -> None:
    """校验顺序：Bearer SERVER_API_KEY（管理员/手动） 或 X-Minihub-Client CLIENT_TOKEN（App 自动带）"""
    if not SERVER_API_KEY and not CLIENT_TOKEN:
        return
    auth = request.headers.get('authorization', '')
    if SERVER_API_KEY and auth == 'Bearer ' + SERVER_API_KEY:
        return
    if CLIENT_TOKEN and request.headers.get('x-minihub-client', '') == CLIENT_TOKEN:
        return
    raise HTTPException(status_code=401, detail='unauthorized: 缺少或错误的访问凭据')


def _rate_limit(request: Request) -> None:
    if RATE_LIMIT_PER_MIN <= 0:
        return
    ip = request.client.host if request.client else 'unknown'
    now = time.time()
    q = _hits[ip]
    while q and now - q[0] > 60:
        q.popleft()
    if len(q) >= RATE_LIMIT_PER_MIN:
        raise HTTPException(status_code=429, detail='rate limit exceeded')
    q.append(now)



@app.get('/')
async def root():
    return {'name': 'Minihub Agent Server', 'usage': 'POST /v1/chat/completions (OpenAI compatible)', 'health': '/health'}


@app.get('/health')
async def health():
    return {'ok': True, 'upstream': UPSTREAM_BASE, 'model': UPSTREAM_MODEL, 'upstream_key_configured': bool(UPSTREAM_KEY), 'server_auth': bool(SERVER_API_KEY), 'client_token_configured': bool(CLIENT_TOKEN), 'rate_limit_per_min': RATE_LIMIT_PER_MIN}


@app.get('/v1/models')
async def models():
    return {'object': 'list', 'data': [
        {'id': 'minihub-agent', 'object': 'model', 'owned_by': 'minihub'},
        {'id': UPSTREAM_MODEL, 'object': 'model', 'owned_by': 'upstream'}
    ]}


@app.post('/v1/chat/completions')
async def chat_completions(request: Request):
    _rate_limit(request)
    _check_auth(request)
    if not UPSTREAM_KEY:
        raise HTTPException(status_code=503, detail='server 未配置 UPSTREAM_API_KEY 环境变量')
    try:
        body = await request.json()
    except Exception:
        raise HTTPException(status_code=400, detail='invalid json')
    if not isinstance(body, dict):
        raise HTTPException(status_code=400, detail='invalid body')
    body['model'] = _model_for(body.get('model'))
    body['stream'] = False
    body.setdefault('temperature', 0.2)
    headers = {'Authorization': 'Bearer ' + UPSTREAM_KEY, 'Content-Type': 'application/json'}
    try:
        async with httpx.AsyncClient(timeout=httpx.Timeout(120.0, connect=15.0)) as client:
            r = await client.post(UPSTREAM_BASE + '/chat/completions', json=body, headers=headers)
    except Exception as e:  # noqa: BLE001
        raise HTTPException(status_code=502, detail='upstream error: ' + str(e)[:200])
    if r.status_code != 200:
        try:
            payload = r.json()
        except Exception:
            payload = {'error': {'message': r.text[:300], 'type': 'upstream_error'}}
        return JSONResponse(payload, status_code=r.status_code)
    return JSONResponse(r.json())


if __name__ == '__main__':
    import uvicorn
    uvicorn.run('app:app', host='0.0.0.0', port=int(os.environ.get('PORT', '8000')))