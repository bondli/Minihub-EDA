"""Minihub Agent 服务器端（OpenAI 兼容）+ 云端账号（MySQL）

接口：
- POST /v1/chat/completions   OpenAI 兼容，透传 tools 给上游模型（默认 DeepSeek）
- POST /v1/auth/register      注册 {name, password} -> {user, token}
- POST /v1/auth/login         登录 {name, password} -> {user, token}
- GET  /v1/auth/me            用 Bearer token 取当前用户
- POST /v1/auth/logout        删除当前 token 对应会话
- GET  /health, /v1/models

账号库：独立的 database `minihub_eda`（表 mh_users / mh_sessions），专用账号只对这个库有权限；
不会读写同一 MySQL 实例里的其他库（如 store_pos）。
"""
import hashlib
import hmac
import json
import os
import secrets
import time
from collections import defaultdict, deque
from datetime import datetime, timedelta, timezone

import httpx
import pymysql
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

# ---- 云端账号：独立数据库 minihub_eda（只对它有权限）----
DB_HOST = os.environ.get('DB_HOST') or ''
DB_PORT = int(os.environ.get('DB_PORT') or '3306')
DB_USER = os.environ.get('DB_USER') or ''
DB_PASSWORD = os.environ.get('DB_PASSWORD') or ''
DB_NAME = os.environ.get('DB_NAME') or 'minihub_eda'
SESSION_TTL_DAYS = int(os.environ.get('SESSION_TTL_DAYS') or '30')
DB_CONFIGURED = bool(DB_HOST and DB_USER)

app = FastAPI(title='Minihub Agent Server', version='0.2.0')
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


async def _json_body(request: Request):
    try:
        body = await request.json()
    except Exception:
        raise HTTPException(status_code=400, detail='invalid json')
    if not isinstance(body, dict):
        raise HTTPException(status_code=400, detail='invalid body')
    return body


# ---------------- 云端账号（MySQL） ----------------
def _db():
    if not DB_CONFIGURED:
        raise HTTPException(status_code=503, detail='账号服务未配置数据库')
    try:
        return pymysql.connect(host=DB_HOST, port=DB_PORT, user=DB_USER, password=DB_PASSWORD, database=DB_NAME,
                               charset='utf8mb4', connect_timeout=8, read_timeout=10, write_timeout=10,
                               autocommit=True, cursorclass=pymysql.cursors.DictCursor)
    except Exception as e:  # noqa: BLE001
        raise HTTPException(status_code=503, detail='账号数据库连接失败: ' + str(e)[:120])


def _hash_password(password, salt_hex=None):
    if salt_hex is None:
        salt_hex = secrets.token_hex(16)
    dk = hashlib.scrypt(password.encode('utf-8'), salt=bytes.fromhex(salt_hex), n=16384, r=8, p=1, dklen=32)
    return 'scrypt$' + salt_hex + '$' + dk.hex()


def _verify_password(password, stored):
    try:
        scheme, salt_hex, _ = stored.split('$')
    except Exception:
        return False
    if scheme != 'scrypt':
        return False
    return hmac.compare_digest(_hash_password(password, salt_hex), stored)


def _tok_hash(tok):
    return hashlib.sha256(tok.encode('utf-8')).hexdigest()


def _user_out(row):
    ca = row.get('created_at')
    if isinstance(ca, datetime):
        ms = int(ca.replace(tzinfo=timezone.utc).timestamp() * 1000)
    else:
        ms = 0
    return {'id': str(row['id']), 'name': row['username'], 'createdAt': ms}


def _bearer(request):
    auth = request.headers.get('authorization', '')
    if auth.lower().startswith('bearer '):
        return auth[7:].strip()
    return ''


def _create_session(cur, user_id):
    token = secrets.token_urlsafe(32)
    now = datetime.utcnow()
    cur.execute('INSERT INTO mh_sessions (token_hash, user_id, created_at, expires_at) VALUES (%s,%s,%s,%s)',
                (_tok_hash(token), user_id, now, now + timedelta(days=SESSION_TTL_DAYS)))
    return token


def _ms(dt):
    if isinstance(dt, datetime):
        return int(dt.replace(tzinfo=timezone.utc).timestamp() * 1000)
    return 0


def _user_id_from_request(request: Request):
    """要求带有效的用户登录 token（Authorization: Bearer <user token>），返回 user_id；无效则 401。"""
    token = _bearer(request)
    if not token:
        raise HTTPException(status_code=401, detail='请先登录（缺少用户 token）')
    conn = _db()
    try:
        with conn.cursor() as cur:
            cur.execute('SELECT u.id FROM mh_sessions s JOIN mh_users u ON u.id = s.user_id WHERE s.token_hash=%s AND s.expires_at > UTC_TIMESTAMP()', (_tok_hash(token),))
            row = cur.fetchone()
    finally:
        conn.close()
    if not row:
        raise HTTPException(status_code=401, detail='登录已过期，请重新登录')
    return row['id']


@app.post('/v1/auth/register')
async def auth_register(request: Request):
    _rate_limit(request)
    _check_auth(request)
    body = await _json_body(request)
    name = str(body.get('name') or body.get('username') or '').strip()
    password = str(body.get('password') or '')
    if len(name) < 2 or len(name) > 24:
        raise HTTPException(status_code=400, detail='用户名长度需为 2-24 个字符')
    if len(password) < 6:
        raise HTTPException(status_code=400, detail='密码至少 6 位')
    conn = _db()
    try:
        with conn.cursor() as cur:
            cur.execute('SELECT id FROM mh_users WHERE username=%s', (name,))
            if cur.fetchone():
                raise HTTPException(status_code=409, detail='用户名已存在')
            cur.execute('INSERT INTO mh_users (username, pass_hash, created_at) VALUES (%s,%s,%s)', (name, _hash_password(password), datetime.utcnow()))
            uid = cur.lastrowid
            token = _create_session(cur, uid)
            cur.execute('SELECT id, username, created_at FROM mh_users WHERE id=%s', (uid,))
            row = cur.fetchone()
    finally:
        conn.close()
    return {'user': _user_out(row), 'token': token}


@app.post('/v1/auth/login')
async def auth_login(request: Request):
    _rate_limit(request)
    _check_auth(request)
    body = await _json_body(request)
    name = str(body.get('name') or body.get('username') or '').strip()
    password = str(body.get('password') or '')
    conn = _db()
    try:
        with conn.cursor() as cur:
            cur.execute('SELECT id, username, pass_hash, created_at FROM mh_users WHERE username=%s', (name,))
            row = cur.fetchone()
            if not row or not _verify_password(password, row['pass_hash']):
                raise HTTPException(status_code=401, detail='用户名或密码错误')
            token = _create_session(cur, row['id'])
    finally:
        conn.close()
    return {'user': _user_out(row), 'token': token}


@app.get('/v1/auth/me')
async def auth_me(request: Request):
    _check_auth(request)
    token = _bearer(request)
    if not token:
        raise HTTPException(status_code=401, detail='missing token')
    conn = _db()
    try:
        with conn.cursor() as cur:
            cur.execute('SELECT u.id, u.username, u.created_at FROM mh_sessions s JOIN mh_users u ON u.id = s.user_id WHERE s.token_hash=%s AND s.expires_at > UTC_TIMESTAMP()', (_tok_hash(token),))
            row = cur.fetchone()
            if not row:
                raise HTTPException(status_code=401, detail='session expired or invalid')
            cur.execute('UPDATE mh_sessions SET last_seen_at = UTC_TIMESTAMP() WHERE token_hash=%s', (_tok_hash(token),))
    finally:
        conn.close()
    return {'user': _user_out(row)}


@app.post('/v1/auth/logout')
async def auth_logout(request: Request):
    _check_auth(request)
    token = _bearer(request)
    if token:
        conn = _db()
        try:
            with conn.cursor() as cur:
                cur.execute('DELETE FROM mh_sessions WHERE token_hash=%s', (_tok_hash(token),))
        finally:
            conn.close()
    return {'ok': True}


# ---------------- 聊天记录（每个用户、每个项目独立一行） ----------------
# 表 mh_chats(user_id, project_id, data JSON{ui, api}, created_at, updated_at)，主键 (user_id, project_id)
@app.get('/v1/chats')
async def chat_list(request: Request):
    _check_auth(request)
    uid = _user_id_from_request(request)
    conn = _db()
    try:
        with conn.cursor() as cur:
            cur.execute('SELECT project_id, updated_at, CHAR_LENGTH(data) AS size FROM mh_chats WHERE user_id=%s ORDER BY updated_at DESC LIMIT 200', (uid,))
            rows = cur.fetchall()
    finally:
        conn.close()
    return {'projects': [{'projectId': r['project_id'], 'updatedAt': _ms(r['updated_at']), 'size': r['size']} for r in rows]}


@app.get('/v1/chats/{project_id}')
async def chat_get(project_id: str, request: Request):
    _check_auth(request)
    uid = _user_id_from_request(request)
    conn = _db()
    try:
        with conn.cursor() as cur:
            cur.execute('SELECT data, updated_at FROM mh_chats WHERE user_id=%s AND project_id=%s', (uid, project_id))
            row = cur.fetchone()
    finally:
        conn.close()
    if not row:
        return {'projectId': project_id, 'data': None, 'updatedAt': None}
    try:
        data = json.loads(row['data'])
    except Exception:
        data = None
    return {'projectId': project_id, 'data': data, 'updatedAt': _ms(row['updated_at'])}


@app.put('/v1/chats/{project_id}')
async def chat_put(project_id: str, request: Request):
    _check_auth(request)
    uid = _user_id_from_request(request)
    if not project_id or len(project_id) > 128:
        raise HTTPException(status_code=400, detail='invalid project id')
    body = await _json_body(request)
    data = body.get('data')
    if not isinstance(data, dict):
        raise HTTPException(status_code=400, detail='data must be an object {ui, api}')
    text = json.dumps(data, ensure_ascii=False)
    if len(text) > 512 * 1024:
        raise HTTPException(status_code=413, detail='chat too large')
    now = datetime.utcnow()
    conn = _db()
    try:
        with conn.cursor() as cur:
            cur.execute('INSERT INTO mh_chats (user_id, project_id, data, created_at, updated_at) VALUES (%s,%s,%s,%s,%s) ON DUPLICATE KEY UPDATE data=VALUES(data), updated_at=VALUES(updated_at)',
                        (uid, project_id, text, now, now))
    finally:
        conn.close()
    return {'ok': True, 'updatedAt': _ms(now)}


@app.delete('/v1/chats/{project_id}')
async def chat_delete(project_id: str, request: Request):
    _check_auth(request)
    uid = _user_id_from_request(request)
    conn = _db()
    try:
        with conn.cursor() as cur:
            cur.execute('DELETE FROM mh_chats WHERE user_id=%s AND project_id=%s', (uid, project_id))
            n = cur.rowcount
    finally:
        conn.close()
    return {'ok': True, 'deleted': int(n or 0)}


# ---------------- 基础信息 ----------------
@app.get('/')
async def root():
    return {'name': 'Minihub Agent Server', 'usage': 'POST /v1/chat/completions (OpenAI compatible), POST /v1/auth/register|login, GET /v1/auth/me', 'health': '/health'}


@app.get('/health')
async def health():
    return {'ok': True, 'upstream': UPSTREAM_BASE, 'model': UPSTREAM_MODEL, 'upstream_key_configured': bool(UPSTREAM_KEY), 'server_auth': bool(SERVER_API_KEY), 'client_token_configured': bool(CLIENT_TOKEN), 'rate_limit_per_min': RATE_LIMIT_PER_MIN, 'db_configured': DB_CONFIGURED}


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
    _user_id_from_request(request)  # 必须带有效的用户登录 token（Bearer）
    if not UPSTREAM_KEY:
        raise HTTPException(status_code=503, detail='server 未配置 UPSTREAM_API_KEY 环境变量')
    body = await _json_body(request)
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