// @ts-nocheck
// 用途：插件生态主进程（由 Minihub EDA 1.0.0 发布包 main bundle 原样还原）：插件压缩包解析校验、安装/卸载/启停、草稿、插件服务 API 代理与 IPC。
import * as electron from 'electron'
import * as fs from 'fs'
import * as path from 'path'
import * as crypto from 'crypto'
import { dataDir } from './dataDir'
import { AUTH_BASE, currentToken, notifyUnauthorized } from './auth'
import { readZipRaw, safeZipPath, makeZip } from './zip'
const PLUGIN_MANIFEST_FILE = "minihub-plugin.json";
const MAX_PLUGIN_ZIP_BYTES = 3 * 1024 * 1024;
const MAX_PLUGIN_README_BYTES = 100 * 1024;
const MAX_PLUGIN_ICON_BYTES = 48 * 1024;
const PLUGIN_CATEGORIES = ["agent", "pcb", "library", "drc", "productivity", "other"];
const ID_RE = /^[a-z0-9][a-z0-9._-]{1,47}$/;
const VERSION_RE = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;
const PLUGIN_ICON_MIME = { svg: "image/svg+xml", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp" };
function normalizeZipPath(raw) {
  const p = String(raw).replace(/\\/g, "/").replace(/^\.\/+/, "");
  if (!p || p.startsWith("/") || /^[A-Za-z]:/.test(p)) return null;
  const parts = p.split("/");
  for (const seg of parts) if (!seg || seg === "." || seg === "..") return null;
  return parts.join("/");
}
function validatePluginManifest(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { ok: false, error: "插件清单必须是 JSON 对象" };
  const o = raw;
  const id = typeof o.id === "string" ? o.id.trim() : "";
  if (!ID_RE.test(id)) return { ok: false, error: "id 不合法：需要 2~48 位小写字母/数字/._-，且以字母或数字开头" };
  const name = typeof o.name === "string" ? o.name.trim() : "";
  if (!name || name.length > 60) return { ok: false, error: "name 必填，且不超过 60 个字符" };
  const version = typeof o.version === "string" ? o.version.trim() : "";
  if (!VERSION_RE.test(version)) return { ok: false, error: "version 必须是 x.y.z 形式的版本号（如 1.0.0）" };
  const description = typeof o.description === "string" ? o.description.trim() : "";
  if (description.length > 500) return { ok: false, error: "description 不超过 500 个字符" };
  const author = typeof o.author === "string" ? o.author.trim().slice(0, 60) : "";
  let category = "other";
  if (typeof o.category === "string" && o.category.trim()) {
    const c = o.category.trim();
    if (!PLUGIN_CATEGORIES.includes(c)) return { ok: false, error: "category 只能是：" + PLUGIN_CATEGORIES.join(" / ") };
    category = c;
  }
  let tags = [];
  if (o.tags !== void 0) {
    if (!Array.isArray(o.tags) || o.tags.some((t) => typeof t !== "string")) return { ok: false, error: "tags 必须是字符串数组" };
    tags = [...new Set(o.tags.map((t) => t.trim()).filter(Boolean))];
    if (tags.length > 8) return { ok: false, error: "tags 最多 8 个" };
    if (tags.some((t) => t.length > 20)) return { ok: false, error: "单个 tag 不超过 20 个字符" };
  }
  let entry = "src/index.js";
  if (o.entry !== void 0) {
    if (typeof o.entry !== "string" || !o.entry.trim()) return { ok: false, error: "entry 必须是文件路径字符串" };
    const norm = normalizeZipPath(o.entry.trim());
    if (!norm) return { ok: false, error: "entry 路径不合法" };
    entry = norm;
  }
  if (!/\.(js|mjs|cjs)$/i.test(entry)) return { ok: false, error: "entry 必须是 .js / .mjs / .cjs 文件" };
  const manifest = { id, name, version, description, author, category, tags, entry };
  if (typeof o.icon === "string" && o.icon.trim()) {
    const icon = normalizeZipPath(o.icon.trim());
    if (icon && PLUGIN_ICON_MIME[icon.split(".").pop()?.toLowerCase() ?? ""]) manifest.icon = icon;
  }
  if (typeof o.minAppVersion === "string" && o.minAppVersion.trim()) manifest.minAppVersion = o.minAppVersion.trim().slice(0, 20);
  if (typeof o.homepage === "string" && /^https?:\/\//i.test(o.homepage.trim())) manifest.homepage = o.homepage.trim().slice(0, 300);
  return { ok: true, manifest };
}
function checkEntrySyntax(source) {
  try {
    new Function("module", "exports", "ctx", "console", source);
    return null;
  } catch (e) {
    return e instanceof Error ? e.message : String(e);
  }
}
function parsePluginZip(buf) {
  if (buf.length > MAX_PLUGIN_ZIP_BYTES) throw new Error("插件压缩包不能超过 3MB");
  const entries = readZipRaw(buf);
  const manifestEntries = entries.filter((e) => e.name === PLUGIN_MANIFEST_FILE || e.name.endsWith("/" + PLUGIN_MANIFEST_FILE)).sort((a, b) => a.name.split("/").length - b.name.split("/").length);
  if (manifestEntries.length === 0) throw new Error("压缩包里没有 " + PLUGIN_MANIFEST_FILE + "（插件清单）");
  const manifestPath = manifestEntries[0].name;
  const prefix = manifestPath.slice(0, manifestPath.length - PLUGIN_MANIFEST_FILE.length);
  const files = {};
  let totalSize = 0;
  for (const e of entries) {
    if (prefix && !e.name.startsWith(prefix)) continue;
    const rel = e.name.slice(prefix.length);
    if (!rel || rel === PLUGIN_MANIFEST_FILE) continue;
    files[rel] = e.data;
    totalSize += e.data.length;
  }
  let rawManifest;
  try {
    rawManifest = JSON.parse(manifestEntries[0].data.toString("utf8"));
  } catch {
    throw new Error(PLUGIN_MANIFEST_FILE + " 不是合法的 JSON");
  }
  const checked = validatePluginManifest(rawManifest);
  if (!checked.ok) throw new Error("插件清单有误：" + checked.error);
  const manifest = checked.manifest;
  const entryBuf = files[manifest.entry];
  if (!entryBuf) throw new Error("入口文件不存在：" + manifest.entry);
  const entrySource = entryBuf.toString("utf8");
  const syn = checkEntrySyntax(entrySource);
  if (syn) throw new Error("入口文件语法错误：" + syn);
  let readme = "";
  const readmeKey = Object.keys(files).find((k) => k.toLowerCase() === "readme.md");
  if (readmeKey) readme = files[readmeKey].toString("utf8").slice(0, MAX_PLUGIN_README_BYTES);
  let iconDataUrl = null;
  const iconKey = manifest.icon && files[manifest.icon] ? manifest.icon : void 0;
  if (iconKey) {
    const mime = PLUGIN_ICON_MIME[iconKey.split(".").pop()?.toLowerCase() ?? ""];
    const data = files[iconKey];
    if (mime && data.length <= MAX_PLUGIN_ICON_BYTES) iconDataUrl = "data:" + mime + ";base64," + data.toString("base64");
  }
  return {
    manifest,
    files,
    fileNames: Object.keys(files).sort(),
    fileCount: Object.keys(files).length,
    totalSize,
    readme,
    iconDataUrl,
    entrySource
  };
}
function filesToBuffers(files) {
  const map = /* @__PURE__ */ new Map();
  for (const [rawPath, content] of Object.entries(files || {})) {
    const p = safeZipPath(rawPath);
    map.set(p, Buffer.from(String(content ?? ""), "utf8"));
  }
  return map;
}
const pluginsRoot = () => path.join(dataDir(), "plugins");
const installedRoot = () => path.join(pluginsRoot(), "installed");
const registryFile = () => path.join(pluginsRoot(), "installed.json");
const devRoot = () => path.join(dataDir(), "plugin-dev");
async function readRegistry() {
  try {
    const j = JSON.parse(await fs.promises.readFile(registryFile(), "utf8"));
    return j && typeof j === "object" ? j : {};
  } catch {
    return {};
  }
}
async function writeRegistry(reg) {
  await fs.promises.mkdir(pluginsRoot(), { recursive: true });
  await fs.promises.writeFile(registryFile(), JSON.stringify(reg, null, 2), "utf8");
}
function entryOf(manifest) {
  return manifest.entry || "src/index.js";
}
async function installParsed(parsed, source) {
  const id = parsed.manifest.id;
  const dir = path.join(installedRoot(), id);
  await fs.promises.rm(dir, { recursive: true, force: true });
  await fs.promises.mkdir(dir, { recursive: true });
  await fs.promises.writeFile(path.join(dir, "minihub-plugin.json"), JSON.stringify(parsed.manifest, null, 2), "utf8");
  for (const [rel, data] of Object.entries(parsed.files)) {
    const target = path.join(dir, rel);
    await fs.promises.mkdir(path.join(target, ".."), { recursive: true });
    await fs.promises.writeFile(target, data);
  }
  const reg = await readRegistry();
  const prev = reg[id];
  const item = {
    id,
    manifest: parsed.manifest,
    source,
    installedAt: Date.now(),
    enabled: prev ? prev.enabled !== false : true
  };
  reg[id] = item;
  await writeRegistry(reg);
  return {
    id,
    version: parsed.manifest.version,
    manifest: parsed.manifest,
    entrySource: parsed.entrySource,
    source,
    installedAt: item.installedAt,
    enabled: item.enabled
  };
}
async function listInstalled() {
  const reg = await readRegistry();
  const out = [];
  for (const item of Object.values(reg)) {
    try {
      const entrySource = await fs.promises.readFile(path.join(installedRoot(), item.id, entryOf(item.manifest)), "utf8");
      out.push({
        id: item.id,
        version: item.manifest.version,
        manifest: item.manifest,
        entrySource,
        source: item.source || "local",
        installedAt: item.installedAt || 0,
        enabled: item.enabled !== false
      });
    } catch {
    }
  }
  return out.sort((a, b) => b.installedAt - a.installedAt);
}
async function readZipFile(filePath) {
  const stat = await fs.promises.stat(filePath);
  if (stat.size > MAX_PLUGIN_ZIP_BYTES) throw new Error("插件压缩包不能超过 3MB");
  return await fs.promises.readFile(filePath);
}
async function pluginApi(method, path2, body, timeoutMs = 6e4) {
  const token = await currentToken();
  if (!token) throw new Error("请先登录后使用插件生态");
  let res;
  try {
    res = await fetch(AUTH_BASE + path2, {
      method,
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
      body: body === void 0 ? void 0 : JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs)
    });
  } catch {
    throw new Error("无法连接服务器（插件生态）");
  }
  const text = await res.text();
  if (!res.ok) {
    if (res.status === 401) await notifyUnauthorized();
    let detail = "";
    try {
      const j = JSON.parse(text);
      if (typeof j.detail === "string") detail = j.detail;
    } catch {
    }
    throw new Error(detail || "插件服务错误（HTTP " + res.status + "）");
  }
  try {
    return JSON.parse(text);
  } catch {
    return {};
  }
}
function zipWithVersion(parsed, version) {
  const manifest = { ...parsed.manifest, version };
  const files = Object.entries(parsed.files).map(([name, data]) => ({ name, data }));
  files.push({ name: "minihub-plugin.json", data: Buffer.from(JSON.stringify(manifest, null, 2) + "\n", "utf8") });
  return makeZip(files);
}
async function uploadZip(buf, visibility, meta, changelog) {
  const parsed = parsePluginZip(buf);
  const zipVersion = parsed.manifest.version;
  const m = { ...parsed.manifest };
  if (meta?.name) m.name = meta.name;
  if (meta?.version && meta.version.trim()) m.version = meta.version.trim();
  if (meta?.description !== void 0) m.description = meta.description;
  if (meta?.category) m.category = meta.category;
  if (meta?.tags) m.tags = meta.tags;
  if (meta?.homepage !== void 0) {
    if (meta.homepage) m.homepage = meta.homepage;
    else delete m.homepage;
  }
  parsed.manifest = m;
  const uploadBuf = m.version !== zipVersion ? zipWithVersion(parsed, m.version) : buf;
  const body = { zip: uploadBuf.toString("base64"), visibility };
  if (meta) for (const k of ["name", "version", "description", "category", "tags", "readme", "homepage"]) {
    if (meta[k] !== void 0) body[k] = meta[k];
  }
  if (changelog && changelog.trim()) body.changelog = changelog.trim();
  const r = await pluginApi("POST", "/v1/plugins", body);
  const installed = await installParsed(parsed, visibility === "public" ? "market" : "cloud");
  return { plugin: r.plugin || {}, updated: !!r.updated, installed };
}
function newDraftId() {
  return "draft-" + Date.now().toString(36) + "-" + crypto.randomBytes(3).toString("hex");
}
async function listDrafts() {
  const dir = devRoot();
  let names = [];
  try {
    names = (await fs.promises.readdir(dir)).filter((n) => n.endsWith(".json"));
  } catch {
    return [];
  }
  const out = [];
  for (const n of names) {
    try {
      const d = JSON.parse(await fs.promises.readFile(path.join(dir, n), "utf8"));
      if (d && typeof d.id === "string" && d.files && typeof d.files === "object") out.push(d);
    } catch {
    }
  }
  return out.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
}
async function getDraft(id) {
  if (!/^[a-zA-Z0-9_-]{1,80}$/.test(id)) return null;
  try {
    const d = JSON.parse(await fs.promises.readFile(path.join(devRoot(), id + ".json"), "utf8"));
    return d && typeof d.id === "string" ? d : null;
  } catch {
    return null;
  }
}
async function saveDraft(input) {
  const now = Date.now();
  const prev = input.id ? await getDraft(input.id) : null;
  const id = prev ? prev.id : newDraftId();
  const files = {};
  for (const [k, v] of Object.entries(input.files || prev?.files || {})) files[k] = String(v ?? "");
  const draft = {
    id,
    title: String(input.title ?? prev?.title ?? "未命名插件").slice(0, 80),
    files,
    createdAt: prev?.createdAt || now,
    updatedAt: now
  };
  await fs.promises.mkdir(devRoot(), { recursive: true });
  await fs.promises.writeFile(path.join(devRoot(), id + ".json"), JSON.stringify(draft, null, 2), "utf8");
  return draft;
}
function draftToZip(draft) {
  const map = filesToBuffers(draft.files);
  const files = [...map.entries()].map(([name, data]) => ({ name, data }));
  if (!files.some((f) => f.name === "minihub-plugin.json")) throw new Error("草稿里缺少 minihub-plugin.json（插件清单）");
  return makeZip(files);
}
function registerPluginIpc() {
  electron.ipcMain.handle("plugins:installed", async () => await listInstalled());
  electron.ipcMain.handle("plugins:pick-zip", async () => {
    const res = await electron.dialog.showOpenDialog({
      title: "选择插件源码压缩包（zip）",
      defaultPath: dataDir(),
      properties: ["openFile"],
      filters: [{ name: "Minihub 插件压缩包", extensions: ["zip"] }]
    });
    if (res.canceled || res.filePaths.length === 0) return null;
    const filePath = res.filePaths[0];
    const buf = await readZipFile(filePath);
    const parsed = parsePluginZip(buf);
    return {
      path: filePath,
      manifest: parsed.manifest,
      fileCount: parsed.fileCount,
      files: parsed.fileNames,
      size: buf.length,
      readme: parsed.readme,
      iconDataUrl: parsed.iconDataUrl
    };
  });
  electron.ipcMain.handle("plugins:install-zip", async (_e, filePath) => {
    const buf = await readZipFile(String(filePath));
    const parsed = parsePluginZip(buf);
    return await installParsed(parsed, "local");
  });
  electron.ipcMain.handle("plugins:pick-image", async () => {
    const res = await electron.dialog.showOpenDialog({
      title: "选择壁纸图片",
      defaultPath: dataDir(),
      properties: ["openFile"],
      filters: [{ name: "图片", extensions: ["png", "jpg", "jpeg", "webp", "gif", "bmp"] }]
    });
    if (res.canceled || res.filePaths.length === 0) return null;
    const filePath = res.filePaths[0];
    const stat = await fs.promises.stat(filePath);
    if (stat.size > 25 * 1024 * 1024) throw new Error("图片不能超过 25MB，请换一张更小的图片");
    const ext = filePath.split(".").pop()?.toLowerCase() ?? "";
    const mime = ext === "png" ? "image/png" : ext === "webp" ? "image/webp" : ext === "gif" ? "image/gif" : ext === "bmp" ? "image/bmp" : "image/jpeg";
    const buf = await fs.promises.readFile(filePath);
    return { name: path.basename(filePath), dataUrl: "data:" + mime + ";base64," + buf.toString("base64") };
  });
  electron.ipcMain.handle("plugins:uninstall", async (_e, id) => {
    const key = String(id);
    const reg = await readRegistry();
    delete reg[key];
    await writeRegistry(reg);
    await fs.promises.rm(path.join(installedRoot(), key), { recursive: true, force: true });
    return true;
  });
  electron.ipcMain.handle("plugins:set-enabled", async (_e, id, enabled) => {
    const reg = await readRegistry();
    const item = reg[String(id)];
    if (!item) throw new Error("插件未安装");
    item.enabled = !!enabled;
    await writeRegistry(reg);
    return true;
  });
  electron.ipcMain.handle("plugins:market", async (_e, q, category, sort) => {
    const params = new URLSearchParams();
    if (q && String(q).trim()) params.set("q", String(q).trim());
    if (category && String(category) !== "all") params.set("category", String(category));
    if (sort) params.set("sort", String(sort));
    const qs = params.toString();
    return await pluginApi("GET", "/v1/plugins/market" + (qs ? "?" + qs : ""));
  });
  electron.ipcMain.handle("plugins:detail", async (_e, id) => {
    return await pluginApi("GET", "/v1/plugins/" + encodeURIComponent(String(id)));
  });
  electron.ipcMain.handle("plugins:mine", async () => {
    return await pluginApi("GET", "/v1/plugins/mine");
  });
  electron.ipcMain.handle("plugins:download", async (_e, id) => {
    const r = await pluginApi("GET", "/v1/plugins/" + encodeURIComponent(String(id)) + "/download");
    if (!r.zip) throw new Error("服务器没有返回插件内容");
    const buf = Buffer.from(r.zip, "base64");
    const parsed = parsePluginZip(buf);
    if (r.manifest && typeof r.manifest === "object") parsed.manifest = { ...parsed.manifest, ...r.manifest };
    return await installParsed(parsed, r.visibility === "public" ? "market" : "cloud");
  });
  electron.ipcMain.handle("plugins:publish", async (_e, filePath, visibility, meta, changelog) => {
    const vis = visibility === "public" ? "public" : "private";
    const buf = await readZipFile(String(filePath));
    return await uploadZip(buf, vis, meta || null, changelog || "");
  });
  electron.ipcMain.handle("plugins:update-meta", async (_e, id, patch) => {
    return await pluginApi("PATCH", "/v1/plugins/" + encodeURIComponent(String(id)), patch || {});
  });
  electron.ipcMain.handle("plugins:publish-version", async (_e, id, filePath, changelog, version) => {
    const buf = await readZipFile(String(filePath));
    const parsed = parsePluginZip(buf);
    const ver = version && String(version).trim() ? String(version).trim() : "";
    const uploadBuf = ver && ver !== parsed.manifest.version ? zipWithVersion(parsed, ver) : buf;
    const body = { zip: uploadBuf.toString("base64"), changelog: String(changelog || "").trim() };
    if (ver) body.version = ver;
    const r = await pluginApi("POST", "/v1/plugins/" + encodeURIComponent(String(id)) + "/versions", body);
    const plugin = r.plugin || {};
    const remoteManifest = plugin.manifest;
    if (remoteManifest && typeof remoteManifest === "object") parsed.manifest = { ...parsed.manifest, ...remoteManifest };
    const installed = await installParsed(parsed, plugin.visibility === "public" ? "market" : "cloud");
    return { ...r, installed };
  });
  electron.ipcMain.handle("plugins:remove-cloud", async (_e, id) => {
    await pluginApi("DELETE", "/v1/plugins/" + encodeURIComponent(String(id)));
    return true;
  });
  electron.ipcMain.handle("plugins:drafts", async () => await listDrafts());
  electron.ipcMain.handle("plugins:draft-get", async (_e, id) => await getDraft(String(id)));
  electron.ipcMain.handle("plugins:draft-save", async (_e, draft) => await saveDraft(draft || {}));
  electron.ipcMain.handle("plugins:draft-delete", async (_e, id) => {
    const key = String(id);
    if (!/^[a-zA-Z0-9_-]{1,80}$/.test(key)) return false;
    await fs.promises.rm(path.join(devRoot(), key + ".json"), { force: true });
    return true;
  });
  electron.ipcMain.handle("plugins:draft-install", async (_e, id) => {
    const draft = await getDraft(String(id));
    if (!draft) throw new Error("草稿不存在");
    const buf = draftToZip(draft);
    const parsed = parsePluginZip(buf);
    return await installParsed(parsed, "dev");
  });
  electron.ipcMain.handle("plugins:draft-publish", async (_e, id, visibility) => {
    const draft = await getDraft(String(id));
    if (!draft) throw new Error("草稿不存在");
    const buf = draftToZip(draft);
    return await uploadZip(buf, visibility === "public" ? "public" : "private");
  });
  electron.ipcMain.handle("plugins:draft-export", async (_e, id) => {
    const draft = await getDraft(String(id));
    if (!draft) throw new Error("草稿不存在");
    const buf = draftToZip(draft);
    const safe = (draft.title || draft.id).replace(/[\\/:*?"<>|]/g, "_").trim().slice(0, 60) || draft.id;
    const res = await electron.dialog.showSaveDialog({
      title: "导出插件源码压缩包",
      defaultPath: path.join(dataDir(), safe + ".zip"),
      filters: [{ name: "Minihub 插件压缩包", extensions: ["zip"] }]
    });
    if (res.canceled || !res.filePath) return { saved: false };
    await fs.promises.writeFile(res.filePath, buf);
    return { saved: true, path: res.filePath };
  });
}
export { parsePluginZip, validatePluginManifest, checkEntrySyntax, listInstalled, listDrafts, registerPluginIpc };
