// @ts-nocheck
// 用途：插件界面宿主：注入插件样式/壁纸/护眼/缩放、插件存储与图片处理。（由 Minihub EDA 1.0.0 发布包中未压缩的 renderer bundle 原样还原，逻辑与发布版一致）。

const styleEls = /* @__PURE__ */ new Map();
let wallpaperRoot = null;
let wallpaperPicture = null;
let wallpaperOverlay = null;
let wallpaperOwner = null;
let wallpaperSpec = null;
let themeObserver = null;
let zoomOwner = null;
function hasDom() {
  return typeof document !== "undefined" && !!document.head;
}
function styleKey(pluginId, styleId) {
  return pluginId + "::" + styleId;
}
function clamp(n, min, max) {
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : min;
}
function setPluginStyle(pluginId, styleId, css) {
  if (!hasDom()) return;
  const sid = String(styleId || "style").slice(0, 64);
  const key = styleKey(pluginId, sid);
  let el = styleEls.get(key);
  if (!el) {
    el = document.createElement("style");
    el.setAttribute("data-mh-plugin", pluginId);
    el.setAttribute("data-mh-style", sid);
    document.head.appendChild(el);
    styleEls.set(key, el);
  }
  el.textContent = String(css ?? "");
}
function removePluginStyle(pluginId, styleId) {
  const sid = String(styleId || "style").slice(0, 64);
  const key = styleKey(pluginId, sid);
  const el = styleEls.get(key);
  if (el) {
    el.remove();
    styleEls.delete(key);
  }
}
function clearPluginStyles(pluginId) {
  const prefix = pluginId + "::";
  for (const [key, el] of [...styleEls]) {
    if (key.startsWith(prefix)) {
      el.remove();
      styleEls.delete(key);
    }
  }
}
function ensureWallpaperLayer() {
  if (wallpaperRoot || typeof document === "undefined" || !document.body) return;
  const root = document.createElement("div");
  root.id = "minihub-plugin-wallpaper";
  root.setAttribute("aria-hidden", "true");
  root.style.cssText = "position:fixed;inset:0;z-index:0;pointer-events:none;overflow:hidden;display:none;";
  const pic = document.createElement("div");
  pic.style.cssText = "position:absolute;left:0;top:0;right:0;bottom:0;background-position:center;background-size:cover;background-repeat:no-repeat;";
  const overlay = document.createElement("div");
  overlay.style.cssText = "position:absolute;left:0;top:0;right:0;bottom:0;";
  root.appendChild(pic);
  root.appendChild(overlay);
  document.body.appendChild(root);
  wallpaperRoot = root;
  wallpaperPicture = pic;
  wallpaperOverlay = overlay;
}
function normalizeImage(raw) {
  const v = String(raw || "").trim();
  if (!v) return "";
  if (/^(url\(|none$|(repeating-)?(linear|radial|conic)-gradient\()/i.test(v)) return v;
  if (/^(data:|https?:\/\/|blob:|file:|\/)/i.test(v)) return 'url("' + v.replace(/"/g, "%22") + '")';
  return v;
}
function currentTheme() {
  try {
    return document.documentElement.getAttribute("data-theme") === "dark" ? "dark" : "light";
  } catch {
    return "light";
  }
}
function resolveWallpaperSpec(spec) {
  const base = { ...spec };
  const override = base[currentTheme()];
  delete base.dark;
  delete base.light;
  if (override && typeof override === "object") return { ...base, ...override };
  return base;
}
function observeTheme() {
  if (themeObserver || typeof MutationObserver === "undefined" || typeof document === "undefined") return;
  themeObserver = new MutationObserver(() => {
    if (!wallpaperSpec || !wallpaperRoot || wallpaperRoot.style.display === "none") return;
    renderWallpaper(resolveWallpaperSpec(wallpaperSpec));
  });
  themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
}
function renderWallpaper(spec) {
  if (!wallpaperRoot || !wallpaperPicture || !wallpaperOverlay) return;
  const image = normalizeImage(spec.image || spec.gradient || "");
  const color = typeof spec.color === "string" ? spec.color : "";
  const pic = wallpaperPicture;
  const overlay = wallpaperOverlay;
  const blur = clamp(Number(spec.blur) || 0, 0, 40);
  pic.style.backgroundImage = image || "none";
  pic.style.backgroundColor = color || "transparent";
  pic.style.backgroundSize = typeof spec.size === "string" && spec.size.trim() ? spec.size : "cover";
  pic.style.backgroundPosition = typeof spec.position === "string" && spec.position.trim() ? spec.position : "center";
  pic.style.backgroundRepeat = typeof spec.repeat === "string" && spec.repeat.trim() ? spec.repeat : "no-repeat";
  pic.style.filter = blur > 0 ? "blur(" + blur + "px)" : "";
  pic.style.inset = blur > 0 ? "-" + Math.ceil(blur * 2.5) + "px" : "0px";
  pic.style.opacity = spec.opacity === void 0 ? "1" : String(clamp(Number(spec.opacity), 0, 1));
  const dim = clamp(Number(spec.dim) || 0, 0, 1);
  overlay.style.background = typeof spec.tint === "string" && spec.tint.trim() ? spec.tint : dim > 0 ? "rgba(0,0,0," + dim + ")" : "transparent";
}
function applyWallpaper(pluginId, spec) {
  if (typeof document === "undefined" || !document.body) return;
  ensureWallpaperLayer();
  if (!wallpaperRoot || !wallpaperPicture || !wallpaperOverlay) return;
  const resolved = resolveWallpaperSpec(spec);
  const image = normalizeImage(resolved.image || resolved.gradient || "");
  const color = typeof resolved.color === "string" ? resolved.color : "";
  if (!image && !color) {
    clearPluginWallpaper(pluginId);
    return;
  }
  wallpaperOwner = pluginId;
  wallpaperSpec = spec;
  observeTheme();
  wallpaperRoot.style.display = "block";
  renderWallpaper(resolved);
}
function applyPluginWallpaper(pluginId, rawSpec) {
  try {
    const spec = typeof rawSpec === "string" ? { image: rawSpec } : rawSpec && typeof rawSpec === "object" ? rawSpec : {};
    applyWallpaper(pluginId, spec);
    return true;
  } catch {
    return false;
  }
}
function clearPluginWallpaper(pluginId) {
  if (!wallpaperRoot) return;
  if (pluginId && wallpaperOwner !== pluginId) return;
  wallpaperRoot.style.display = "none";
  wallpaperSpec = null;
  if (wallpaperPicture) {
    wallpaperPicture.style.backgroundImage = "none";
    wallpaperPicture.style.backgroundColor = "transparent";
    wallpaperPicture.style.filter = "";
    wallpaperPicture.style.inset = "0px";
  }
  if (wallpaperOverlay) wallpaperOverlay.style.background = "transparent";
  wallpaperOwner = null;
}
function setPluginZoom(pluginId, factor) {
  const f = clamp(Number(factor) || 1, 0.5, 2);
  try {
    const wc = window.minihub?.windowCtl;
    if (!wc || typeof wc.setZoom !== "function") return false;
    zoomOwner = pluginId;
    void wc.setZoom(f);
    return true;
  } catch {
    return false;
  }
}
function clearPluginZoom(pluginId) {
  if (pluginId && zoomOwner && zoomOwner !== pluginId) return;
  zoomOwner = null;
  try {
    const wc = window.minihub?.windowCtl;
    if (wc && typeof wc.setZoom === "function") void wc.setZoom(1);
  } catch {
  }
}
function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("图片无法解码"));
    img.src = src;
  });
}
async function compressWallpaperImage(dataUrl, name, maxSide) {
  const img = await loadImage(dataUrl);
  const naturalMax = Math.max(img.naturalWidth || 1, img.naturalHeight || 1);
  let side = Math.round(clamp(Number(maxSide) || 1920, 640, 2560));
  let target = Math.min(side, naturalMax);
  let last = "";
  for (let attempt = 0; attempt < 4; attempt++) {
    const scale = Math.min(1, target / naturalMax);
    const w = Math.max(1, Math.round((img.naturalWidth || target) * scale));
    const h = Math.max(1, Math.round((img.naturalHeight || target) * scale));
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const c2d = canvas.getContext("2d");
    if (!c2d) throw new Error("无法处理图片");
    c2d.fillStyle = "#0b0e13";
    c2d.fillRect(0, 0, w, h);
    c2d.drawImage(img, 0, 0, w, h);
    last = canvas.toDataURL("image/jpeg", attempt === 0 ? 0.84 : 0.74);
    if (last.length <= 14e5 || attempt === 3) return { name, dataUrl: last, width: w, height: h };
    target = Math.max(640, Math.round(target * 0.8));
  }
  return { name, dataUrl: last, width: img.naturalWidth, height: img.naturalHeight };
}
async function pickPluginImage(options) {
  const picked = await window.minihub.plugins.pickImage();
  if (!picked) return null;
  return await compressWallpaperImage(picked.dataUrl, picked.name, options?.maxSide);
}
function resetPluginUi() {
  for (const [key, el] of [...styleEls]) {
    el.remove();
    styleEls.delete(key);
  }
  clearPluginWallpaper();
  clearPluginZoom();
}
function clearPluginUi(pluginId) {
  clearPluginStyles(pluginId);
  clearPluginWallpaper(pluginId);
  clearPluginZoom(pluginId);
}
function createPluginStorage(pluginId) {
  const prefix = "minihub.plugin." + pluginId + ".";
  const memory = /* @__PURE__ */ new Map();
  const ls = () => {
    try {
      return typeof localStorage !== "undefined" ? localStorage : null;
    } catch {
      return null;
    }
  };
  const get = (key) => {
    const k = prefix + String(key);
    const store = ls();
    if (store) {
      try {
        return store.getItem(k);
      } catch {
      }
    }
    return memory.has(k) ? memory.get(k) : null;
  };
  const set = (key, value) => {
    const k = prefix + String(key);
    const s = typeof value === "string" ? value : JSON.stringify(value);
    memory.set(k, s);
    const store = ls();
    if (!store) return false;
    try {
      store.setItem(k, s);
      return true;
    } catch {
      return false;
    }
  };
  const remove = (key) => {
    const k = prefix + String(key);
    memory.delete(k);
    const store = ls();
    if (store) {
      try {
        store.removeItem(k);
      } catch {
      }
    }
  };
  return {
    get,
    set,
    remove,
    getJSON(key, fallback) {
      const raw = get(key);
      if (raw === null) return fallback;
      try {
        return JSON.parse(raw);
      } catch {
        return fallback;
      }
    },
    setJSON(key, value) {
      return set(key, JSON.stringify(value));
    }
  };
}

export { styleEls, wallpaperRoot, wallpaperPicture, wallpaperOverlay, wallpaperOwner, wallpaperSpec, themeObserver, zoomOwner, hasDom, styleKey, clamp, setPluginStyle, removePluginStyle, clearPluginStyles, ensureWallpaperLayer, normalizeImage, currentTheme, resolveWallpaperSpec, observeTheme, renderWallpaper, applyWallpaper, applyPluginWallpaper, clearPluginWallpaper, setPluginZoom, clearPluginZoom, loadImage, compressWallpaperImage, pickPluginImage, resetPluginUi, clearPluginUi, createPluginStorage };
