// @ts-nocheck
// 用途：插件运行时：加载/沙箱执行已安装插件、注册面板与命令、桥接编辑器宿主、向 Agent 暴露插件工具。（由 Minihub EDA 1.0.0 发布包中未压缩的 renderer bundle 原样还原，逻辑与发布版一致）。
import { setPluginStyle, removePluginStyle, clearPluginStyles, applyPluginWallpaper, clearPluginWallpaper, setPluginZoom, pickPluginImage, resetPluginUi, clearPluginUi, createPluginStorage } from './uiHost'

const PAGE_REGIONS = [
  { id: "editor.bar", label: "编辑器插件栏", page: "editor", kind: "bar" },
  { id: "editor.topbar", label: "编辑器顶栏", page: "editor", kind: "inline" },
  { id: "editor.tools", label: "编辑器工具选项栏", page: "editor", kind: "inline" },
  { id: "editor.left", label: "编辑器左侧面板", page: "editor", kind: "block" },
  { id: "editor.right", label: "编辑器右侧面板", page: "editor", kind: "block" },
  { id: "editor.canvas", label: "编辑器画布", page: "editor", kind: "overlay" },
  { id: "home.bar", label: "主界面插件栏", page: "home", kind: "bar" },
  { id: "home.topbar", label: "主界面顶栏", page: "home", kind: "inline" },
  { id: "home.main", label: "主界面内容区", page: "home", kind: "block" },
  { id: "home.sidebar", label: "主界面侧边导航", page: "home", kind: "sidebar" }
];
const APPEARANCE_PLACEMENT = "appearance";
const PANEL_PLACEMENTS = [
  ...PAGE_REGIONS.map((r) => ({ id: r.id, label: r.label })),
  { id: APPEARANCE_PLACEMENT, label: "外观页" }
];
const PANEL_PLACEMENT_LABELS = Object.fromEntries(PANEL_PLACEMENTS.map((p) => [p.id, p.label]));
function regionInfo(id) {
  return PAGE_REGIONS.find((r) => r.id === id);
}
function placementLabel(p) {
  return PANEL_PLACEMENT_LABELS[p] || p;
}
const REGION_ALIASES = {
  editor: "editor.bar",
  toolbar: "editor.bar",
  "editor-toolbar": "editor.bar",
  "editor-bar": "editor.bar",
  "editor-topbar": "editor.topbar",
  "editor-top": "editor.topbar",
  topbar: "editor.topbar",
  "editor-tools": "editor.tools",
  "tool-options": "editor.tools",
  "editor-left": "editor.left",
  left: "editor.left",
  "left-panel": "editor.left",
  "editor-right": "editor.right",
  right: "editor.right",
  "right-panel": "editor.right",
  "editor-canvas": "editor.canvas",
  canvas: "editor.canvas",
  home: "home.bar",
  "home-toolbar": "home.bar",
  "home-bar": "home.bar",
  main: "home.bar",
  "home-topbar": "home.topbar",
  "main-topbar": "home.topbar",
  "home-main": "home.main",
  "main-content": "home.main",
  "home-sidebar": "home.sidebar",
  sidebar: "home.sidebar",
  "side-bar": "home.sidebar",
  nav: "home.sidebar",
  appearance: APPEARANCE_PLACEMENT,
  panel: APPEARANCE_PLACEMENT
};
function normalizeRegion(raw) {
  const s = String(raw).trim().toLowerCase().replace(/[\s_]+/g, "-");
  if (!s) return null;
  if (REGION_ALIASES[s]) return REGION_ALIASES[s];
  if (s === APPEARANCE_PLACEMENT || PAGE_REGIONS.some((r) => r.id === s)) return s;
  return null;
}
const CUSTOM_ANCHORS = [
  "top-left",
  "top-center",
  "top-right",
  "center-left",
  "center",
  "center-right",
  "bottom-left",
  "bottom-center",
  "bottom-right"
];
function isCustomAnchor(s) {
  return CUSTOM_ANCHORS.includes(s);
}
function anchorFromName(name) {
  if (isCustomAnchor(name)) return name;
  const v = name.includes("top") ? "top" : name.includes("bottom") ? "bottom" : "center";
  const h = name.includes("left") ? "left" : name.includes("right") ? "right" : name.includes("center") || name.includes("middle") ? "center" : v === "center" ? "right" : "center";
  return v === "center" && h === "center" ? "center" : v + "-" + h;
}
function px(v) {
  return typeof v === "number" && Number.isFinite(v) ? Math.round(v) : void 0;
}
function resolvePlacement(raw, hasButton) {
  const fallback = { placement: hasButton ? "editor.bar" : APPEARANCE_PLACEMENT };
  if (raw === void 0 || raw === null) return fallback;
  if (typeof raw === "object") {
    const o = raw;
    const direction = o.direction === "column" || o.direction === "col" || o.direction === "vertical" ? "column" : "row";
    const at = o.at;
    const regionRaw = typeof o.region === "string" ? o.region : typeof o.where === "string" ? o.where : typeof o.in === "string" ? o.in : "";
    let region2 = normalizeRegion(regionRaw);
    if (!region2 && typeof at === "string") region2 = normalizeRegion(at);
    const placement = region2 || "editor.canvas";
    if (placement === APPEARANCE_PLACEMENT) return { placement };
    const info = regionInfo(placement);
    if (!info || info.kind !== "overlay") return { placement, custom: { direction } };
    let anchor;
    let offsets;
    if (typeof at === "string") anchor = anchorFromName(at.trim().toLowerCase());
    else if (at && typeof at === "object") {
      const a = at;
      const next = { left: px(a.left), top: px(a.top), right: px(a.right), bottom: px(a.bottom) };
      if (next.left !== void 0 || next.top !== void 0 || next.right !== void 0 || next.bottom !== void 0) offsets = next;
    }
    return { placement, custom: { direction, anchor: offsets ? void 0 : anchor || "top-left", offsets } };
  }
  const region = normalizeRegion(String(raw));
  if (region) {
    if (region === APPEARANCE_PLACEMENT) return { placement: region };
    return { placement: region, custom: { direction: "row" } };
  }
  return { placement: "editor.bar" };
}
const OVERRIDE_KEY = "minihub.pluginPanelPlacement.v1";
let overrides = loadOverrides();
const overrideListeners = /* @__PURE__ */ new Set();
function loadOverrides() {
  try {
    const j = JSON.parse(localStorage.getItem(OVERRIDE_KEY) || "{}");
    const out = {};
    for (const k of Object.keys(j)) {
      const p = j[k];
      if (typeof p === "string" && (p === APPEARANCE_PLACEMENT || !!regionInfo(p))) out[k] = p;
    }
    return out;
  } catch {
    return {};
  }
}
function subscribePanelPlacement(listener) {
  overrideListeners.add(listener);
  return () => {
    overrideListeners.delete(listener);
  };
}
function getPanelPlacementOverrides() {
  return overrides;
}
function effectivePlacement(panel, map = overrides) {
  return map[panel.pluginId + ":" + panel.id] || panel.placement;
}
function setPanelPlacementOverride(pluginId, panelId, placement) {
  const key = pluginId + ":" + panelId;
  const next = { ...overrides };
  if (placement) next[key] = placement;
  else delete next[key];
  overrides = next;
  try {
    localStorage.setItem(OVERRIDE_KEY, JSON.stringify(overrides));
  } catch {
  }
  for (const l of overrideListeners) l();
}
const TOOL_NAME_RE = /^[a-z][a-z0-9_]{2,39}$/;
let boardHost = null;
let lastDocSnapshot = null;
let snapshot = [];
let loadSeq = 0;
let loadedOnce = false;
const listeners = /* @__PURE__ */ new Set();
function emit() {
  for (const l of listeners) l();
}
function subscribePlugins(listener) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
function getPluginsSnapshot() {
  return snapshot;
}
function setPluginBoardHost(host) {
  if (host) {
    try {
      lastDocSnapshot = JSON.parse(JSON.stringify(host.getContext().doc));
    } catch {
    }
  }
  boardHost = host;
}
function currentDoc() {
  if (boardHost) return { doc: boardHost.getContext().doc, live: true };
  return lastDocSnapshot ? { doc: lastDocSnapshot, live: false } : null;
}
function cloneDoc() {
  const cur = currentDoc();
  if (!cur) return null;
  try {
    return JSON.parse(JSON.stringify(cur.doc));
  } catch {
    return null;
  }
}
function boardSummary() {
  const cur = currentDoc();
  if (!cur) return null;
  const doc = cur.doc;
  const footprints = doc.footprints ?? [];
  const traces = doc.traces ?? [];
  const vias = doc.vias ?? [];
  const nets = /* @__PURE__ */ new Set();
  for (const t of traces) if (t.net) nets.add(t.net);
  for (const f of footprints) for (const p of f.pads ?? []) if (p.net) nets.add(p.net);
  return {
    name: doc.name,
    footprints: footprints.length,
    traces: traces.length,
    vias: vias.length,
    nets: [...nets]
  };
}
function makeCtx(info, entry) {
  const pluginId = info.id;
  const pluginName = info.manifest.name;
  const registerPanel = (def) => {
    if (!def || typeof def !== "object") throw new Error("registerPanel 需要一个对象参数");
    const d = def;
    const title = typeof d.title === "string" ? d.title.trim() : "";
    if (!title) throw new Error("界面面板缺少 title");
    if (typeof d.describe !== "function") throw new Error("界面面板 " + title + " 缺少 describe 函数");
    if (typeof d.interact !== "function") throw new Error("界面面板 " + title + " 缺少 interact 函数");
    const id = typeof d.id === "string" && d.id.trim() ? d.id.trim() : "panel-" + (entry.panels.length + 1);
    const buttonRaw = typeof d.button === "string" ? d.button.trim() : "";
    const iconRaw = typeof d.icon === "string" ? d.icon.trim().toLowerCase() : "";
    const resolved = resolvePlacement(d.placement, !!buttonRaw || !!iconRaw);
    entry.panels.push({
      pluginId,
      pluginName,
      pluginVersion: String(info.manifest.version || ""),
      id,
      title,
      description: typeof d.description === "string" ? d.description.trim() : "",
      order: typeof d.order === "number" && Number.isFinite(d.order) ? d.order : 100,
      placement: resolved.placement,
      custom: resolved.custom,
      button: (buttonRaw || title).slice(0, 12),
      icon: iconRaw || "puzzle",
      describe: () => d.describe(),
      interact: (blockId, itemId) => d.interact(blockId, itemId)
    });
  };
  return {
    plugin: { id: info.id, name: info.manifest.name, version: info.manifest.version },
    registerTool(def) {
      if (!def || typeof def !== "object") throw new Error("registerTool 需要一个对象参数");
      const d = def;
      const name = typeof d.name === "string" ? d.name.trim() : "";
      if (!TOOL_NAME_RE.test(name)) throw new Error("工具名不合法：" + name + "（需 3~40 位小写字母/数字/下划线，以字母开头）");
      if (typeof d.execute !== "function") throw new Error("工具 " + name + " 缺少 execute 函数");
      let parameters = { type: "object", properties: {} };
      if (d.parameters && typeof d.parameters === "object") parameters = { type: "object", ...d.parameters };
      entry.tools.push({
        pluginId,
        pluginName,
        name,
        description: typeof d.description === "string" && d.description.trim() ? d.description.trim() : "插件 " + pluginName + " 提供的工具",
        parameters,
        readOnly: d.readOnly === true,
        execute: (args) => d.execute(args)
      });
    },
    registerCommand(def) {
      if (!def || typeof def !== "object") throw new Error("registerCommand 需要一个对象参数");
      const d = def;
      const title = typeof d.title === "string" ? d.title.trim() : "";
      if (!title) throw new Error("命令缺少 title");
      if (typeof d.run !== "function") throw new Error("命令 " + title + " 缺少 run 函数");
      const id = typeof d.id === "string" && d.id.trim() ? d.id.trim() : "cmd-" + (entry.commands.length + 1);
      entry.commands.push({
        id,
        title,
        description: typeof d.description === "string" ? d.description.trim() : "",
        run: () => d.run()
      });
    },
    registerPanel,
    board: {
      getDoc: () => cloneDoc(),
      summary: () => boardSummary(),
      applyActions: (actions) => {
        if (!boardHost) return { applied: [], errors: ["当前没有打开的项目"] };
        return boardHost.applyActions(Array.isArray(actions) ? actions : []);
      }
    },
    ui: {
      setStyle: (styleId, css) => {
        setPluginStyle(pluginId, typeof styleId === "string" && styleId.trim() ? styleId.trim() : "style", String(css ?? ""));
      },
      removeStyle: (styleId) => {
        removePluginStyle(pluginId, typeof styleId === "string" && styleId.trim() ? styleId.trim() : "style");
      },
      clearStyles: () => {
        clearPluginStyles(pluginId);
      },
      setWallpaper: (spec) => applyPluginWallpaper(pluginId, spec),
      clearWallpaper: () => {
        clearPluginWallpaper(pluginId);
      },
      setZoom: (factor) => setPluginZoom(pluginId, Number(factor)),
      /** 把一段文字复制到系统剪贴板（插件前端里的「复制 CSV / 复制文字」按钮用）；返回是否复制成功 */
      copyText: async (text) => {
        try {
          await navigator.clipboard.writeText(String(text ?? ""));
          return true;
        } catch {
          return false;
        }
      },
      pickImage: async (options) => await pickPluginImage(options),
      registerPanel
    },
    storage: createPluginStorage(pluginId),
    log: (...args) => {
      console.log("[plugin:" + pluginId + "]", ...args);
    }
  };
}
function runPlugin(info) {
  const entry = { info, tools: [], commands: [], panels: [] };
  try {
    const ctx = makeCtx(info, entry);
    const mod = { exports: {} };
    const fn = new Function("module", "exports", "ctx", "console", '"use strict";\n' + info.entrySource);
    fn(mod, mod.exports, ctx, console);
    const exported = mod.exports;
    if (typeof exported === "function") exported(ctx);
    else if (exported && typeof exported.apply === "function") {
      ;
      exported.apply(ctx);
    }
  } catch (e) {
    entry.error = e instanceof Error ? e.message : String(e);
    entry.tools = [];
    entry.commands = [];
    entry.panels = [];
    clearPluginUi(info.id);
  }
  return entry;
}
async function reloadPlugins() {
  const seq = ++loadSeq;
  let list = [];
  try {
    list = await window.minihub.plugins.installed();
  } catch {
    list = [];
  }
  if (seq !== loadSeq) return;
  resetPluginUi();
  const next = [];
  for (const info of list) {
    if (!info.enabled) continue;
    next.push(runPlugin(info));
  }
  snapshot = next;
  emit();
}
async function ensurePluginsLoaded() {
  if (loadedOnce) return;
  loadedOnce = true;
  await reloadPlugins();
}
function allTools() {
  const out = [];
  const seen = /* @__PURE__ */ new Set();
  for (const p of snapshot) {
    for (const t of p.tools) {
      if (seen.has(t.name)) continue;
      seen.add(t.name);
      out.push(t);
    }
  }
  return out;
}
function getPluginToolDefs() {
  return allTools().map((t) => ({
    type: "function",
    function: {
      name: t.name,
      description: t.description + "（来自插件「" + t.pluginName + "」）",
      parameters: t.parameters
    }
  }));
}
function findPluginTool(name) {
  return allTools().find((t) => t.name === name);
}
function isPluginReadOnlyTool(name) {
  const t = findPluginTool(name);
  return !!t && t.readOnly;
}
async function executePluginTool(tool, rawArgs) {
  try {
    const args = rawArgs && typeof rawArgs === "object" ? rawArgs : {};
    const result = await tool.execute(args);
    if (typeof result === "string") {
      return { text: result, data: { ok: true, result }, ok: true };
    }
    if (result === void 0 || result === null) {
      return { text: JSON.stringify({ ok: true }), data: { ok: true }, ok: true };
    }
    const okFlag = typeof result.ok === "boolean" ? result.ok : true;
    return { text: JSON.stringify(result), data: result, ok: okFlag };
  } catch (e) {
    const error = e instanceof Error ? e.message : String(e);
    const data = { ok: false, error: "插件工具执行异常：" + error };
    return { text: JSON.stringify(data), data, ok: false };
  }
}
async function runPluginCommand(pluginId, commandId) {
  const p = snapshot.find((x) => x.info.id === pluginId);
  const cmd = p?.commands.find((c) => c.id === commandId);
  if (!cmd) return { ok: false, text: "命令不存在（插件可能已停用）" };
  try {
    const r = await cmd.run();
    const text = typeof r === "string" ? r : JSON.stringify(r ?? null);
    return { ok: true, text };
  } catch (e) {
    return { ok: false, text: e instanceof Error ? e.message : String(e) };
  }
}

export { PAGE_REGIONS, APPEARANCE_PLACEMENT, PANEL_PLACEMENTS, PANEL_PLACEMENT_LABELS, regionInfo, placementLabel, REGION_ALIASES, normalizeRegion, CUSTOM_ANCHORS, isCustomAnchor, anchorFromName, px, resolvePlacement, OVERRIDE_KEY, overrides, overrideListeners, loadOverrides, subscribePanelPlacement, getPanelPlacementOverrides, effectivePlacement, setPanelPlacementOverride, TOOL_NAME_RE, boardHost, lastDocSnapshot, snapshot, loadSeq, loadedOnce, listeners, emit, subscribePlugins, getPluginsSnapshot, setPluginBoardHost, currentDoc, cloneDoc, boardSummary, makeCtx, runPlugin, reloadPlugins, ensurePluginsLoaded, allTools, getPluginToolDefs, findPluginTool, isPluginReadOnlyTool, executePluginTool, runPluginCommand };
