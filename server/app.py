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
import re
import secrets
import time
from collections import defaultdict, deque
from datetime import datetime, timedelta, timezone

import httpx
import pymysql
from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, StreamingResponse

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
    """已废弃：不再校验内置客户端口令（X-Minihub-Client）。所有数据接口都要求用户登录 token（Authorization: Bearer）——由各接口的 _user_id_from_request 校验。"""
    return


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
            try:
                cur.execute('INSERT INTO mh_users (username, pass_hash, created_at) VALUES (%s,%s,%s)', (name, _hash_password(password), datetime.utcnow()))
            except pymysql.err.IntegrityError:
                raise HTTPException(status_code=409, detail='用户名已存在')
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


# ---------------- 项目广场（推荐）：用户发布项目，他人可读 ----------------
@app.get('/v1/showcase')
async def showcase_list(request: Request, q: str = ''):
    _check_auth(request)
    uid = _user_id_from_request(request)
    conn = _db()
    try:
        with conn.cursor() as cur:
            cur.execute('SELECT p.id, p.user_id, p.author, p.name, p.description, p.tags, p.preview, p.allow_download, p.created_at, p.updated_at, (SELECT COUNT(*) FROM mh_pub_gerbers g WHERE g.project_id=p.id) AS gerber_count FROM mh_pub_projects p ORDER BY p.updated_at DESC LIMIT 100')
            rows = cur.fetchall()
    finally:
        conn.close()
    kw = (q or '').strip().lower()
    out = []
    for r in rows:
        hay = (r['name'] + ' ' + (r['description'] or '') + ' ' + (r['tags'] or '') + ' ' + r['author']).lower()
        if kw and kw not in hay:
            continue
        pv = None
        if r.get('preview'):
            try:
                pv = json.loads(r['preview'])
            except Exception:
                pv = None
        out.append({'id': r['id'], 'author': r['author'], 'name': r['name'], 'description': r['description'], 'tags': [x.strip() for x in (r['tags'] or '').split(',') if x.strip()], 'preview': pv, 'gerberCount': int(r['gerber_count'] or 0), 'allowDownload': bool(r.get('allow_download', 1)), 'createdAt': _ms(r['created_at']), 'updatedAt': _ms(r['updated_at']), 'mine': r['user_id'] == uid})
    return {'projects': out}


@app.post('/v1/showcase')
async def showcase_publish(request: Request):
    _check_auth(request)
    uid = _user_id_from_request(request)
    body = await _json_body(request)
    name = str(body.get('name') or '').strip()
    desc = str(body.get('description') or '').strip()
    tags = body.get('tags') or ''
    if isinstance(tags, list):
        tags = ','.join(str(x) for x in tags)
    tags = str(tags).strip()[:200]
    if not name or len(name) > 100:
        raise HTTPException(status_code=400, detail='项目名称需为 1-100 个字符')
    if len(desc) > 5000:
        raise HTTPException(status_code=400, detail='说明最多 5000 字')
    doc = body.get('doc')
    if not isinstance(doc, dict):
        raise HTTPException(status_code=400, detail='缺少项目数据（doc）')
    dtxt = json.dumps(doc, ensure_ascii=False)
    if len(dtxt) > 1024 * 1024:
        raise HTTPException(status_code=413, detail='项目数据超过 1MB')
    schv = body.get('sch')
    stxt = None
    if isinstance(schv, dict):
        stxt = json.dumps(schv, ensure_ascii=False)
        if len(stxt) > 2 * 1024 * 1024:
            raise HTTPException(status_code=413, detail='原理图数据超过 2MB')
    preview = body.get('preview')
    pv = json.dumps(preview, ensure_ascii=False) if isinstance(preview, dict) else None
    allow_download = 1 if body.get('allowDownload', True) else 0
    gerbers = body.get('gerbers') or []
    if not isinstance(gerbers, list):
        raise HTTPException(status_code=400, detail='gerbers 必须是数组')
    clean = []
    total = 0
    for g in gerbers[:40]:
        if not isinstance(g, dict):
            continue
        gn = str(g.get('name') or 'gerber.txt').replace('\\', '/').split('/')[-1][:150] or 'gerber.txt'
        gc = str(g.get('content') or '')
        if len(gc) > 4 * 1024 * 1024:
            raise HTTPException(status_code=413, detail='单个 Gerber 文件超过 4MB')
        total += len(gc)
        clean.append((gn, gc))
    if total > 8 * 1024 * 1024:
        raise HTTPException(status_code=413, detail='Gerber 总大小超过 8MB')
    now = datetime.utcnow()
    conn = _db()
    try:
        with conn.cursor() as cur:
            cur.execute('SELECT 1 FROM mh_pub_projects WHERE user_id=%s AND name=%s LIMIT 1', (uid, name))
            if cur.fetchone():
                raise HTTPException(status_code=409, detail='你已经发布过同名项目「' + name + '」')
            cur.execute('SELECT username FROM mh_users WHERE id=%s', (uid,))
            r = cur.fetchone()
            author = r['username'] if r else 'unknown'
            cur.execute('INSERT INTO mh_pub_projects (user_id, author, name, description, tags, doc, preview, allow_download, created_at, updated_at, sch) VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)',
                        (uid, author, name, desc, tags, dtxt, pv, allow_download, now, now, stxt))
            pid = cur.lastrowid
            for gn, gc in clean:
                cur.execute('INSERT INTO mh_pub_gerbers (project_id, name, size, content) VALUES (%s,%s,%s,%s)', (pid, gn, len(gc.encode('utf-8')), gc))
    finally:
        conn.close()
    return {'id': pid, 'createdAt': _ms(now)}


@app.get('/v1/showcase/{item_id}')
async def showcase_get(item_id: int, request: Request):
    _check_auth(request)
    uid = _user_id_from_request(request)
    conn = _db()
    try:
        with conn.cursor() as cur:
            cur.execute('SELECT * FROM mh_pub_projects WHERE id=%s', (item_id,))
            r = cur.fetchone()
            if not r:
                raise HTTPException(status_code=404, detail='项目不存在')
            cur.execute('SELECT id, name, size FROM mh_pub_gerbers WHERE project_id=%s ORDER BY id', (item_id,))
            gs = cur.fetchall()
    finally:
        conn.close()
    try:
        doc = json.loads(r['doc'])
    except Exception:
        doc = None
    pv = None
    if r.get('preview'):
        try:
            pv = json.loads(r['preview'])
        except Exception:
            pv = None
    schv = None
    if r.get('sch'):
        try:
            schv = json.loads(r['sch'])
        except Exception:
            schv = None
    return {'id': r['id'], 'author': r['author'], 'name': r['name'], 'description': r['description'], 'tags': [x.strip() for x in (r['tags'] or '').split(',') if x.strip()], 'preview': pv, 'doc': doc, 'sch': schv, 'gerbers': [{'id': g['id'], 'name': g['name'], 'size': int(g['size'] or 0)} for g in gs], 'allowDownload': bool(r.get('allow_download', 1)), 'createdAt': _ms(r['created_at']), 'updatedAt': _ms(r['updated_at']), 'mine': r['user_id'] == uid}


@app.get('/v1/showcase/{item_id}/gerbers/{gid}')
async def showcase_gerber(item_id: int, gid: int, request: Request):
    _check_auth(request)
    uid = _user_id_from_request(request)
    conn = _db()
    try:
        with conn.cursor() as cur:
            cur.execute('SELECT g.id, g.name, g.size, g.content, p.allow_download, p.user_id FROM mh_pub_gerbers g JOIN mh_pub_projects p ON p.id = g.project_id WHERE g.id=%s AND g.project_id=%s', (gid, item_id))
            g = cur.fetchone()
    finally:
        conn.close()
    if not g:
        raise HTTPException(status_code=404, detail='Gerber 文件不存在')
    if not int(g.get('allow_download', 1) or 0) and g['user_id'] != uid:
        raise HTTPException(status_code=403, detail='作者未允许下载该项目的 Gerber')
    return {'id': g['id'], 'name': g['name'], 'size': g['size'], 'content': g['content']}


@app.delete('/v1/showcase/{item_id}')
async def showcase_delete(item_id: int, request: Request):
    _check_auth(request)
    uid = _user_id_from_request(request)
    conn = _db()
    try:
        with conn.cursor() as cur:
            cur.execute('DELETE FROM mh_pub_projects WHERE id=%s AND user_id=%s', (item_id, uid))
            n = cur.rowcount
    finally:
        conn.close()
    if not n:
        raise HTTPException(status_code=404, detail='项目不存在或不是你的')
    return {'ok': True, 'deleted': int(n)}


# ---------------- 云端项目（板子/原理图数据）：每个用户的每个项目一行 ----------------
def _default_pcb(name):
    return {'format': 'minihub-pcb', 'version': 1, 'name': name, 'updatedAt': int(time.time() * 1000), 'outline': [], 'layers': ['top', 'bottom'], 'copper': {'top': [], 'bottom': []}, 'footprints': [], 'traces': [], 'vias': [], 'drills': [], 'rules': {'defaultTraceWidth': 0.3, 'defaultClearance': 0.2, 'defaultViaDrill': 0.4, 'defaultViaDiameter': 0.8}}


def _default_sch(name):
    return {'format': 'minihub-sch', 'version': 1, 'name': name, 'updatedAt': int(time.time() * 1000), 'components': [], 'wires': [], 'labels': []}


def _pj_out(r):
    st = json.loads(r['stats']) if r.get('stats') else None
    pv = json.loads(r['preview']) if r.get('preview') else None
    return {'id': r['pid'], 'name': r['name'], 'updatedAt': _ms(r['updated_at']), 'stats': st or {'footprints': 0, 'traces': 0, 'vias': 0, 'copper': 0, 'outline': 0}, 'preview': pv or {'outline': [], 'parts': []}}


@app.get('/v1/projects')
async def projects_list(request: Request):
    _check_auth(request)
    uid = _user_id_from_request(request)
    conn = _db()
    try:
        with conn.cursor() as cur:
            cur.execute('SELECT pid, name, stats, preview, updated_at FROM mh_projects WHERE user_id=%s ORDER BY updated_at DESC LIMIT 500', (uid,))
            rows = cur.fetchall()
    finally:
        conn.close()
    return {'projects': [_pj_out(r) for r in rows]}


@app.post('/v1/projects')
async def projects_create(request: Request):
    _check_auth(request)
    uid = _user_id_from_request(request)
    _rate_limit(request)
    body = await _json_body(request)
    name = (str(body.get('name') or '未命名项目').strip() or '未命名项目')[:120]
    pid = 'p-' + secrets.token_hex(6)
    now = datetime.utcnow()
    conn = _db()
    try:
        with conn.cursor() as cur:
            cur.execute('SELECT 1 FROM mh_projects WHERE user_id=%s AND name=%s LIMIT 1', (uid, name))
            if cur.fetchone():
                raise HTTPException(status_code=409, detail='已有同名项目「' + name + '」，请换个名字')
            cur.execute('INSERT INTO mh_projects (user_id, pid, name, board, sch, stats, preview, created_at, updated_at) VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s)',
                        (uid, pid, name, json.dumps(_default_pcb(name), ensure_ascii=False), json.dumps(_default_sch(name), ensure_ascii=False), None, None, now, now))
    finally:
        conn.close()
    return {'id': pid}


def _get_project(cur, uid, pid):
    cur.execute('SELECT * FROM mh_projects WHERE user_id=%s AND pid=%s', (uid, pid))
    return cur.fetchone()


@app.get('/v1/projects/{pid}/board')
async def project_get_board(pid: str, request: Request):
    _check_auth(request)
    uid = _user_id_from_request(request)
    conn = _db()
    try:
        with conn.cursor() as cur:
            r = _get_project(cur, uid, pid)
    finally:
        conn.close()
    if not r:
        raise HTTPException(status_code=404, detail='项目不存在')
    return {'doc': json.loads(r['board'])}


@app.get('/v1/projects/{pid}/sch')
async def project_get_sch(pid: str, request: Request):
    _check_auth(request)
    uid = _user_id_from_request(request)
    conn = _db()
    try:
        with conn.cursor() as cur:
            r = _get_project(cur, uid, pid)
    finally:
        conn.close()
    if not r:
        raise HTTPException(status_code=404, detail='项目不存在')
    return {'doc': json.loads(r['sch'])}


@app.put('/v1/projects/{pid}/board')
async def project_save_board(pid: str, request: Request):
    _check_auth(request)
    uid = _user_id_from_request(request)
    body = await _json_body(request)
    doc = body.get('doc')
    if not isinstance(doc, dict):
        raise HTTPException(status_code=400, detail='doc 必须是项目数据对象')
    txt = json.dumps(doc, ensure_ascii=False)
    if len(txt) > 4 * 1024 * 1024:
        raise HTTPException(status_code=413, detail='项目数据超过 4MB')
    now = datetime.utcnow()
    name = (str(doc.get('name') or '未命名项目') or '未命名项目')[:120]
    stats = json.dumps(body['stats'], ensure_ascii=False) if isinstance(body.get('stats'), dict) else None
    preview = json.dumps(body['preview'], ensure_ascii=False) if isinstance(body.get('preview'), dict) else None
    conn = _db()
    try:
        with conn.cursor() as cur:
            r = _get_project(cur, uid, pid)
            if not r:
                raise HTTPException(status_code=404, detail='项目不存在')
            cur.execute('UPDATE mh_projects SET board=%s, name=%s, stats=COALESCE(%s, stats), preview=COALESCE(%s, preview), updated_at=%s WHERE user_id=%s AND pid=%s', (txt, name, stats, preview, now, uid, pid))
    finally:
        conn.close()
    return {'ok': True, 'updatedAt': _ms(now)}


@app.put('/v1/projects/{pid}/sch')
async def project_save_sch(pid: str, request: Request):
    _check_auth(request)
    uid = _user_id_from_request(request)
    body = await _json_body(request)
    doc = body.get('doc')
    if not isinstance(doc, dict):
        raise HTTPException(status_code=400, detail='doc 必须是原理图数据对象')
    txt = json.dumps(doc, ensure_ascii=False)
    if len(txt) > 4 * 1024 * 1024:
        raise HTTPException(status_code=413, detail='原理图数据超过 4MB')
    conn = _db()
    try:
        with conn.cursor() as cur:
            cur.execute('UPDATE mh_projects SET sch=%s, updated_at=%s WHERE user_id=%s AND pid=%s', (txt, datetime.utcnow(), uid, pid))
            n = cur.rowcount
    finally:
        conn.close()
    if not n:
        raise HTTPException(status_code=404, detail='项目不存在')
    return {'ok': True}


@app.post('/v1/projects/{pid}/rename')
async def project_rename(pid: str, request: Request):
    _check_auth(request)
    uid = _user_id_from_request(request)
    body = await _json_body(request)
    name = (str(body.get('name') or '').strip() or '未命名项目')[:120]
    now = datetime.utcnow()
    conn = _db()
    try:
        with conn.cursor() as cur:
            r = _get_project(cur, uid, pid)
            if not r:
                raise HTTPException(status_code=404, detail='项目不存在')
            cur.execute('SELECT 1 FROM mh_projects WHERE user_id=%s AND name=%s AND pid<>%s LIMIT 1', (uid, name, pid))
            if cur.fetchone():
                raise HTTPException(status_code=409, detail='已有同名项目「' + name + '」，请换个名字')
            doc = json.loads(r['board'])
            doc['name'] = name
            doc['updatedAt'] = int(time.time() * 1000)
            cur.execute('UPDATE mh_projects SET name=%s, board=%s, updated_at=%s WHERE user_id=%s AND pid=%s', (name, json.dumps(doc, ensure_ascii=False), now, uid, pid))
    finally:
        conn.close()
    return {'ok': True}


@app.delete('/v1/projects/{pid}')
async def project_delete(pid: str, request: Request):
    _check_auth(request)
    uid = _user_id_from_request(request)
    conn = _db()
    try:
        with conn.cursor() as cur:
            cur.execute('DELETE FROM mh_projects WHERE user_id=%s AND pid=%s', (uid, pid))
            n = cur.rowcount
    finally:
        conn.close()
    return {'ok': True, 'deleted': int(n or 0)}


# ---------------- 云端元件库（自定义元件，每账号一份） ----------------
@app.get('/v1/library')
async def library_get(request: Request):
    _check_auth(request)
    uid = _user_id_from_request(request)
    conn = _db()
    try:
        with conn.cursor() as cur:
            cur.execute('SELECT data FROM mh_library WHERE user_id=%s', (uid,))
            r = cur.fetchone()
    finally:
        conn.close()
    items = []
    if r:
        try:
            items = json.loads(r['data'])
        except Exception:
            items = []
    return {'components': items if isinstance(items, list) else []}


@app.put('/v1/library')
async def library_put(request: Request):
    _check_auth(request)
    uid = _user_id_from_request(request)
    body = await _json_body(request)
    comps = body.get('components')
    if not isinstance(comps, list):
        raise HTTPException(status_code=400, detail='components 必须是数组')
    txt = json.dumps(comps, ensure_ascii=False)
    if len(txt) > 1024 * 1024:
        raise HTTPException(status_code=413, detail='元件库数据超过 1MB')
    conn = _db()
    try:
        with conn.cursor() as cur:
            cur.execute('INSERT INTO mh_library (user_id, data, updated_at) VALUES (%s,%s,%s) ON DUPLICATE KEY UPDATE data=VALUES(data), updated_at=VALUES(updated_at)', (uid, txt, datetime.utcnow()))
    finally:
        conn.close()
    return {'ok': True}


@app.post('/v1/auth/change-name')
async def auth_change_name(request: Request):
    _check_auth(request)
    uid = _user_id_from_request(request)
    body = await _json_body(request)
    name = str(body.get('name') or '').strip()
    if len(name) < 2 or len(name) > 24:
        raise HTTPException(status_code=400, detail='用户名长度需为 2-24 个字符')
    conn = _db()
    try:
        with conn.cursor() as cur:
            cur.execute('SELECT id FROM mh_users WHERE username=%s AND id<>%s', (name, uid))
            if cur.fetchone():
                raise HTTPException(status_code=409, detail='用户名已存在')
            cur.execute('UPDATE mh_users SET username=%s WHERE id=%s', (name, uid))
            cur.execute('SELECT id, username, created_at FROM mh_users WHERE id=%s', (uid,))
            row = cur.fetchone()
    finally:
        conn.close()
    return {'user': _user_out(row)}


@app.post('/v1/auth/change-password')
async def auth_change_password(request: Request):
    _check_auth(request)
    uid = _user_id_from_request(request)
    body = await _json_body(request)
    old_pw = str(body.get('oldPassword') or '')
    new_pw = str(body.get('newPassword') or '')
    if len(new_pw) < 6:
        raise HTTPException(status_code=400, detail='新密码至少 6 位')
    conn = _db()
    try:
        with conn.cursor() as cur:
            cur.execute('SELECT pass_hash FROM mh_users WHERE id=%s', (uid,))
            row = cur.fetchone()
            if not row or not _verify_password(old_pw, row['pass_hash']):
                raise HTTPException(status_code=403, detail='原密码不正确')
            cur.execute('UPDATE mh_users SET pass_hash=%s WHERE id=%s', (_hash_password(new_pw), uid))
            token = _bearer(request)
            if token:
                cur.execute('DELETE FROM mh_sessions WHERE user_id=%s AND token_hash<>%s', (uid, _tok_hash(token)))
    finally:
        conn.close()
    return {'ok': True}


# ---------------- 应用更新源：服务器托管 Release 资源（/v1/app-update + 上传） ----------------
UPDATE_DIR = os.environ.get('UPDATE_DIR') or os.path.join(os.path.dirname(os.path.abspath(__file__)), 'releases')
UPLOAD_TOKEN = os.environ.get('UPLOAD_TOKEN') or ''
PUBLIC_BASE = (os.environ.get('PUBLIC_BASE_URL') or 'https://davebella.top/minihub-agent').rstrip('/')


@app.get('/v1/app-update')
async def app_update_manifest():
    path = os.path.join(UPDATE_DIR, 'app-update.json')
    try:
        with open(path, 'r', encoding='utf-8') as f:
            data = json.load(f)
    except Exception:
        raise HTTPException(status_code=404, detail='尚未发布更新信息')
    if isinstance(data, dict):
        data.setdefault('url', 'https://github.com/bondli/Minihub-EDA/releases')
        for a in data.get('assets', []) or []:
            if isinstance(a, dict) and a.get('file') and not a.get('url'):
                a['url'] = PUBLIC_BASE + '/releases/' + a['file']
    return JSONResponse(data)


@app.post('/v1/admin/upload')
async def admin_upload(request: Request, name: str = ''):
    if not UPLOAD_TOKEN:
        raise HTTPException(status_code=503, detail='未配置 UPLOAD_TOKEN')
    if not hmac.compare_digest(request.headers.get('x-upload-token', ''), UPLOAD_TOKEN):
        raise HTTPException(status_code=403, detail='upload token invalid')
    fn = os.path.basename(name or '')
    if not fn or not re.match(r'^[A-Za-z0-9._-]{1,120}$', fn):
        raise HTTPException(status_code=400, detail='bad file name')
    os.makedirs(UPDATE_DIR, exist_ok=True)
    tmp = os.path.join(UPDATE_DIR, '.' + fn + '.part')
    total = 0
    max_bytes = 400 * 1024 * 1024
    try:
        with open(tmp, 'wb') as f:
            async for chunk in request.stream():
                if not chunk:
                    continue
                total += len(chunk)
                if total > max_bytes:
                    raise HTTPException(status_code=413, detail='file too large')
                f.write(chunk)
        os.replace(tmp, os.path.join(UPDATE_DIR, fn))
    finally:
        if os.path.exists(tmp):
            try:
                os.remove(tmp)
            except Exception:
                pass
    return {'ok': True, 'name': fn, 'size': total}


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
    want_stream = bool(body.get('stream'))
    body['stream'] = want_stream
    body.setdefault('temperature', 0.2)
    headers = {'Authorization': 'Bearer ' + UPSTREAM_KEY, 'Content-Type': 'application/json'}
    if want_stream:
        async def _sse():
            async with httpx.AsyncClient(timeout=httpx.Timeout(300.0, connect=15.0)) as client:
                async with client.stream('POST', UPSTREAM_BASE + '/chat/completions', json=body, headers=headers) as r:
                    if r.status_code != 200:
                        raw = await r.aread()
                        txt = raw.decode('utf-8', 'replace')
                        try:
                            payload = json.loads(txt)
                        except Exception:
                            payload = {'error': {'message': txt[:300], 'type': 'upstream_error'}}
                        yield ('data: ' + json.dumps(payload, ensure_ascii=False) + '\n\n').encode('utf-8')
                        yield b'data: [DONE]\n\n'
                        return
                    async for chunk in r.aiter_bytes():
                        if chunk:
                            yield chunk
        return StreamingResponse(_sse(), media_type='text/event-stream', headers={'Cache-Control': 'no-cache', 'X-Accel-Buffering': 'no'})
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