#!/usr/bin/env python3
"""发布 Minihub EDA 更新到自己的服务器更新源（https://davebella.top/minihub-agent）。

用法（在 minihub-eda 目录下，先打包：npm run dist ）：
  python scripts/publish-update.py --version 0.2.3 ^
      --file "dist/Minihub EDA Setup 0.2.3.exe" ^
      --portable "dist/Minihub-EDA-0.2.3-win-x64-portable.zip" ^
      --notes "本次更新说明" ^
      --release "https://github.com/bondli/Minihub-EDA/releases/tag/0.2.3"

上传口令：默认读上一级目录的 .update-token 文件（内容 = 服务器 .env 里的 UPLOAD_TOKEN），
也可用环境变量 MINIHUB_UPLOAD_TOKEN 或 --token 传入。
"""
import argparse, json, os, sys, urllib.parse, urllib.request
from datetime import datetime, timezone


def post_file(base, token, name, path):
    url = base + '/v1/admin/upload?name=' + urllib.parse.quote(name)
    size = os.path.getsize(path)
    with open(path, 'rb') as f:
        req = urllib.request.Request(url, data=f, method='POST', headers={
            'X-Upload-Token': token,
            'Content-Type': 'application/octet-stream',
            'Content-Length': str(size),
        })
        with urllib.request.urlopen(req, timeout=1800) as resp:
            body = resp.read().decode('utf-8', 'replace')
    print('  uploaded', name, size, '->', body[:200])


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--version', required=True)
    ap.add_argument('--file', required=True, help='NSIS Setup exe 路径')
    ap.add_argument('--portable', default='', help='便携 zip 路径（可选）')
    ap.add_argument('--notes', default='')
    ap.add_argument('--notes-file', default='')
    ap.add_argument('--release', default='', help='GitHub Release 页面 URL（可选）')
    ap.add_argument('--base', default=os.environ.get('MINIHUB_UPDATE_BASE', 'https://davebella.top/minihub-agent'))
    ap.add_argument('--token', default=os.environ.get('MINIHUB_UPLOAD_TOKEN', ''))
    a = ap.parse_args()
    base = a.base.rstrip('/')
    token = a.token
    if not token:
        tokfile = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '.update-token')
        if os.path.exists(tokfile):
            token = open(tokfile, encoding='utf-8').read().strip()
    if not token:
        sys.exit('缺少上传口令：把服务器 .env 里的 UPLOAD_TOKEN 写到 minihub-eda/.update-token，或用 --token 传入')
    notes = a.notes
    if a.notes_file:
        notes = open(a.notes_file, encoding='utf-8').read()
    ver = a.version.lstrip('v')
    assets = []
    def up(display, path, stored):
        print('uploading', display, os.path.getsize(path), 'bytes ...')
        post_file(base, token, stored, path)
        assets.append({'name': display, 'file': stored, 'size': os.path.getsize(path)})
    up(os.path.basename(a.file), a.file, 'Minihub-EDA-Setup-' + ver + '.exe')
    if a.portable and os.path.exists(a.portable):
        up(os.path.basename(a.portable), a.portable, 'Minihub-EDA-' + ver + '-win-x64-portable.zip')
    manifest = {
        'version': ver,
        'notes': notes,
        'publishedAt': datetime.now(timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ'),
        'url': a.release or 'https://github.com/bondli/Minihub-EDA/releases',
        'assets': assets,
    }
    mf = os.path.join(os.path.dirname(os.path.abspath(a.file)), 'app-update.json')
    open(mf, 'w', encoding='utf-8').write(json.dumps(manifest, ensure_ascii=False, indent=2))
    up('app-update.json', mf, 'app-update.json')
    print('done. manifest:')
    print(json.dumps(manifest, ensure_ascii=False, indent=2))
    print('check:', base + '/v1/app-update')


if __name__ == '__main__':
    main()
