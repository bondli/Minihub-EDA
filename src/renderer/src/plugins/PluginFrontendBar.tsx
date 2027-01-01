// @ts-nocheck
// 用途：插件前端入口：工具栏按钮、顶栏按钮、各页面/编辑器区域的插件面板与自定义位置选择。（由 Minihub EDA 1.0.0 发布包中未压缩的 renderer bundle 原样还原，逻辑与发布版一致）。
import * as reactExports from 'react';
import * as jsxRuntimeExports from 'react/jsx-runtime';
import { Table2, ListChecks, ShieldCheck, Contact, Gauge, CircleDot, Ruler, Network, FileText, Layers, Calculator, Activity, Puzzle, RefreshCw } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog'
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from '@/components/ui/select'
import PluginPanels from './PluginPanels'
import { subscribePlugins, getPluginsSnapshot, subscribePanelPlacement, getPanelPlacementOverrides, effectivePlacement, regionInfo, setPanelPlacementOverride, placementLabel, PANEL_PLACEMENTS } from './runtime'

const ICONS = {
  table: Table2,
  list: ListChecks,
  check: ShieldCheck,
  card: Contact,
  chart: Gauge,
  drill: CircleDot,
  ruler: Ruler,
  net: Network,
  doc: FileText,
  layers: Layers,
  calc: Calculator,
  info: Activity,
  puzzle: Puzzle
};
function panelIcon(name) {
  return ICONS[name] || Puzzle;
}
const AUTO = "__auto__";
function overlayStyle(c) {
  const style = { flexDirection: c?.direction === "column" ? "column" : "row" };
  const o = c?.offsets;
  if (o) {
    if (o.left !== void 0) style.left = o.left;
    else if (o.right !== void 0) style.right = o.right;
    if (o.top !== void 0) style.top = o.top;
    else if (o.bottom !== void 0) style.bottom = o.bottom;
    return style;
  }
  const anchor = c?.anchor || "top-left";
  const [v, h] = (anchor === "center" ? "center-center" : anchor).split("-");
  const pad = 12;
  const transforms = [];
  if (h === "left") style.left = pad;
  else if (h === "center") {
    style.left = "50%";
    transforms.push("translateX(-50%)");
  } else style.right = pad;
  if (v === "top") style.top = pad;
  else if (v === "bottom") style.bottom = pad;
  else {
    style.top = "50%";
    transforms.push("translateY(-50%)");
  }
  if (transforms.length) style.transform = transforms.join(" ");
  return style;
}
function PluginFrontendLauncher({ placement }) {
  const runtime = reactExports.useSyncExternalStore(subscribePlugins, getPluginsSnapshot);
  const overrides2 = reactExports.useSyncExternalStore(subscribePanelPlacement, getPanelPlacementOverrides);
  const [active, setActive] = reactExports.useState(null);
  const [refreshKey, setRefreshKey] = reactExports.useState(0);
  const items = reactExports.useMemo(() => {
    const out = [];
    for (const r of runtime) for (const p of r.panels || []) if (effectivePlacement(p, overrides2) === placement) out.push(p);
    return out.sort((a, b) => a.order - b.order || a.pluginName.localeCompare(b.pluginName, "zh-CN"));
  }, [runtime, overrides2, placement]);
  reactExports.useEffect(() => {
    if (!active) return;
    if (!items.some((p) => p.pluginId + ":" + p.id === active)) setActive(null);
  }, [items, active]);
  if (items.length === 0) return null;
  const info = regionInfo(placement);
  const kind = info?.kind || "bar";
  const current = active ? items.find((p) => p.pluginId + ":" + p.id === active) || null : null;
  const CurIcon = current ? panelIcon(current.icon) : Puzzle;
  const curKey = current ? current.pluginId + ":" + current.id : "";
  const curOverride = curKey ? overrides2[curKey] : void 0;
  const tipOf = (p) => p.title + " · 来自插件「" + p.pluginName + "」" + (p.description ? "：" + p.description : "") + " · 点开后可在弹窗底部改显示位置";
  const makeButtons = (list) => list.map((p) => {
    const Icon = panelIcon(p.icon);
    const key = p.pluginId + ":" + p.id;
    return /* @__PURE__ */ jsxRuntimeExports.jsxs(
      Button,
      {
        size: "sm",
        variant: active === key ? "default" : kind === "inline" || kind === "block" ? "ghost" : "outline",
        className: cn("h-7 gap-1.5 px-2.5 text-xs [&_svg]:h-3.5 [&_svg]:w-3.5", kind !== "inline" && "plugin-bar-btn", kind === "block" && "border border-border"),
        title: tipOf(p),
        onClick: () => {
          setRefreshKey(0);
          setActive(key);
        },
        children: [
          /* @__PURE__ */ jsxRuntimeExports.jsx(Icon, {}),
          /* @__PURE__ */ jsxRuntimeExports.jsx("span", { children: p.button })
        ]
      },
      key
    );
  });
  const buttons = makeButtons(items);
  const sidebarButtons = items.map((p) => {
    const Icon = panelIcon(p.icon);
    const key = p.pluginId + ":" + p.id;
    const on = active === key;
    return /* @__PURE__ */ jsxRuntimeExports.jsxs(
      Button,
      {
        variant: "ghost",
        className: cn("h-auto w-12 flex-col gap-1 rounded-lg py-2 text-[11px] leading-tight [&_svg]:h-[18px] [&_svg]:w-[18px]", on ? "bg-[color:var(--accent-soft)] text-primary hover:bg-[color:var(--accent-soft)]" : "text-muted-foreground"),
        title: tipOf(p),
        onClick: () => {
          setRefreshKey(0);
          setActive(key);
        },
        children: [
          /* @__PURE__ */ jsxRuntimeExports.jsx(Icon, {}),
          /* @__PURE__ */ jsxRuntimeExports.jsx("span", { className: "block w-full truncate px-0.5", children: p.button })
        ]
      },
      key
    );
  });
  const dialog = current && /* @__PURE__ */ jsxRuntimeExports.jsx(Dialog, { open: true, onOpenChange: (o) => {
    if (!o) setActive(null);
  }, children: /* @__PURE__ */ jsxRuntimeExports.jsxs(DialogContent, { className: "sm:max-w-[880px]", children: [
    /* @__PURE__ */ jsxRuntimeExports.jsxs(DialogHeader, { children: [
      /* @__PURE__ */ jsxRuntimeExports.jsxs(DialogTitle, { className: "flex flex-wrap items-center gap-2 pr-8", children: [
        /* @__PURE__ */ jsxRuntimeExports.jsx(CurIcon, { className: "h-4 w-4 text-primary" }),
        /* @__PURE__ */ jsxRuntimeExports.jsx("span", { children: current.title }),
        /* @__PURE__ */ jsxRuntimeExports.jsxs(Badge, { variant: "secondary", className: "gap-1 font-normal text-muted-foreground", children: [
          /* @__PURE__ */ jsxRuntimeExports.jsx(Puzzle, { className: "h-3 w-3" }),
          current.pluginName !== current.title ? current.pluginName + " " : "",
          "v",
          current.pluginVersion
        ] })
      ] }),
      /* @__PURE__ */ jsxRuntimeExports.jsx(DialogDescription, { children: current.description || "来自插件「" + current.pluginName + "」的前端界面，内容读取当前打开的项目。" })
    ] }),
    /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "min-h-[120px]", children: /* @__PURE__ */ jsxRuntimeExports.jsx(PluginPanels, { pluginId: current.pluginId, panelId: current.id, placement, bare: true, refreshKey }) }),
    /* @__PURE__ */ jsxRuntimeExports.jsxs(DialogFooter, { className: "items-center gap-2 sm:justify-between", children: [
      /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "flex items-center gap-2 text-xs text-muted-foreground", children: [
        /* @__PURE__ */ jsxRuntimeExports.jsx("span", { className: "shrink-0", children: "显示位置" }),
        /* @__PURE__ */ jsxRuntimeExports.jsxs(
          Select,
          {
            value: curOverride || AUTO,
            onValueChange: (v) => setPanelPlacementOverride(current.pluginId, current.id, v === AUTO ? null : v),
            children: [
              /* @__PURE__ */ jsxRuntimeExports.jsx(SelectTrigger, { className: "h-7 w-[240px] text-xs", title: "把按钮放到别的页面区域（你改过之后就以你选的为准，可随时改回跟随插件默认）", children: /* @__PURE__ */ jsxRuntimeExports.jsx(SelectValue, {}) }),
              /* @__PURE__ */ jsxRuntimeExports.jsxs(SelectContent, { children: [
                /* @__PURE__ */ jsxRuntimeExports.jsxs(SelectItem, { value: AUTO, children: [
                  "跟随插件默认（",
                  placementLabel(current.placement),
                  "）"
                ] }),
                PANEL_PLACEMENTS.map((p) => /* @__PURE__ */ jsxRuntimeExports.jsx(SelectItem, { value: p.id, children: p.label }, p.id))
              ] })
            ]
          }
        )
      ] }),
      /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "flex items-center gap-2", children: [
        /* @__PURE__ */ jsxRuntimeExports.jsxs(Button, { variant: "outline", size: "sm", className: "h-7 gap-1.5 text-xs", onClick: () => setRefreshKey((k) => k + 1), children: [
          /* @__PURE__ */ jsxRuntimeExports.jsx(RefreshCw, { className: "h-3.5 w-3.5" }),
          "刷新"
        ] }),
        /* @__PURE__ */ jsxRuntimeExports.jsx(Button, { size: "sm", className: "h-7 text-xs", onClick: () => setActive(null), children: "关闭" })
      ] })
    ] })
  ] }) });
  if (kind === "inline") {
    return /* @__PURE__ */ jsxRuntimeExports.jsxs(jsxRuntimeExports.Fragment, { children: [
      buttons,
      dialog
    ] });
  }
  if (kind === "block") {
    return /* @__PURE__ */ jsxRuntimeExports.jsxs(jsxRuntimeExports.Fragment, { children: [
      /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "plugin-region-block", "data-region": placement, style: { flexDirection: items[0]?.custom?.direction === "column" ? "column" : "row" }, children: buttons }),
      dialog
    ] });
  }
  if (kind === "sidebar") {
    return /* @__PURE__ */ jsxRuntimeExports.jsxs(jsxRuntimeExports.Fragment, { children: [
      /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "plugin-region-sidebar", "data-region": placement, children: sidebarButtons }),
      dialog
    ] });
  }
  if (kind === "overlay") {
    const groups = /* @__PURE__ */ new Map();
    for (const p of items) {
      const c = p.custom;
      const posKey = c?.offsets ? "o:" + ["left", "top", "right", "bottom"].map((k) => c.offsets[k] ?? "").join(",") : "a:" + (c?.anchor || "top-left");
      const key = posKey + "|" + (c?.direction || "row");
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(p);
    }
    return /* @__PURE__ */ jsxRuntimeExports.jsxs(jsxRuntimeExports.Fragment, { children: [
      [...groups.values()].map((g) => /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "plugin-region-overlay", "data-region": placement, role: "toolbar", "aria-label": "插件按钮：" + placementLabel(placement), style: overlayStyle(g[0].custom), children: makeButtons(g) }, g[0].pluginId + ":" + g[0].id)),
      dialog
    ] });
  }
  return /* @__PURE__ */ jsxRuntimeExports.jsxs(jsxRuntimeExports.Fragment, { children: [
    /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "plugin-bar", role: "toolbar", "aria-label": placement === "home.bar" ? "主界面插件栏" : "编辑器插件栏", children: /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "plugin-bar-btns", children: buttons }) }),
    dialog
  ] });
}
function PluginFrontendBar({ placement = "editor.bar" }) {
  return /* @__PURE__ */ jsxRuntimeExports.jsx(PluginFrontendLauncher, { placement });
}
function PluginTopbarButtons({ placement }) {
  return /* @__PURE__ */ jsxRuntimeExports.jsx(PluginFrontendLauncher, { placement });
}
function PluginRegion({ region }) {
  return /* @__PURE__ */ jsxRuntimeExports.jsx(PluginFrontendLauncher, { placement: region });
}

export { ICONS, panelIcon, AUTO, overlayStyle, PluginFrontendLauncher, PluginFrontendBar, PluginTopbarButtons, PluginRegion };
export default PluginFrontendBar;
