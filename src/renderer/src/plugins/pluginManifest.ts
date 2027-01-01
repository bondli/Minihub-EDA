// @ts-nocheck
// 用途：插件清单（minihub-plugin.json）常量与校验（与主进程插件格式校验同源）。（由 Minihub EDA 1.0.0 发布包中未压缩的 renderer bundle 原样还原，逻辑与发布版一致）。

const PLUGIN_MANIFEST_FILE = "minihub-plugin.json";
const MAX_PLUGIN_ZIP_BYTES = 3 * 1024 * 1024;
const MAX_DRAFT_FILES = 60;
const MAX_DRAFT_FILE_BYTES = 200 * 1024;
const PLUGIN_CATEGORIES = ["agent", "pcb", "library", "drc", "productivity", "other"];
const ID_RE = /^[a-z0-9][a-z0-9._-]{1,47}$/;
const VERSION_RE$1 = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;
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
  if (!VERSION_RE$1.test(version)) return { ok: false, error: "version 必须是 x.y.z 形式的版本号（如 1.0.0）" };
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

export { PLUGIN_MANIFEST_FILE, MAX_PLUGIN_ZIP_BYTES, MAX_DRAFT_FILES, MAX_DRAFT_FILE_BYTES, PLUGIN_CATEGORIES, ID_RE, VERSION_RE$1, PLUGIN_ICON_MIME, normalizeZipPath, validatePluginManifest };
