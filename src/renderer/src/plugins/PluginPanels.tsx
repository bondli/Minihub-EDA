// @ts-nocheck
// 用途：插件面板渲染：把插件返回的 blocks（统计/表格/列表/图表/进度/按钮等）画成界面，支持拖动调整位置。（由 Minihub EDA 1.0.0 发布包中未压缩的 renderer bundle 原样还原，逻辑与发布版一致）。
import * as reactExports from 'react';
import * as jsxRuntimeExports from 'react/jsx-runtime';
import { LoaderCircle, Check, TriangleExclamationPoint } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { subscribePlugins, getPluginsSnapshot, subscribePanelPlacement, getPanelPlacementOverrides, effectivePlacement } from './runtime'

function asView(raw) {
  if (!raw || typeof raw !== "object") return { error: "面板返回了无效数据", blocks: [] };
  const o = raw;
  return {
    status: typeof o.status === "string" ? o.status : void 0,
    error: typeof o.error === "string" ? o.error : void 0,
    blocks: Array.isArray(o.blocks) ? o.blocks : []
  };
}
function previewOf(o, isDark) {
  return isDark && o.previewDark || o.preview || "";
}
function actionVariant(v) {
  if (v === "primary" || v === "default") return "default";
  if (v === "destructive") return "destructive";
  if (v === "ghost") return "ghost";
  if (v === "secondary") return "secondary";
  return "outline";
}
function statTone(tone) {
  if (tone === "ok") return "text-primary";
  if (tone === "warn") return "text-amber-600";
  if (tone === "error") return "text-destructive";
  if (tone === "muted") return "text-muted-foreground";
  return "text-foreground";
}
function dotTone(tone) {
  if (tone === "ok") return "bg-primary";
  if (tone === "warn") return "bg-amber-500";
  if (tone === "error") return "bg-destructive";
  if (tone === "info") return "bg-sky-500";
  return "bg-muted-foreground/60";
}
function badgeTone(tone) {
  if (tone === "ok") return "bg-[color:var(--accent-soft)] text-primary";
  if (tone === "warn") return "bg-amber-500/15 text-amber-600";
  if (tone === "error") return "bg-destructive/15 text-destructive";
  if (tone === "info") return "bg-sky-500/15 text-sky-600";
  return "bg-[color:var(--chip-bg)] text-muted-foreground";
}
function cellText(v) {
  if (v === null || v === void 0) return "—";
  if (typeof v === "number") return Number.isFinite(v) ? String(v) : "—";
  if (typeof v === "boolean") return v ? "是" : "否";
  const s = String(v);
  return s === "" ? "—" : s;
}
function PluginPanels({
  pluginId,
  panelId,
  placement = "appearance",
  bare = false,
  refreshKey = 0,
  className
}) {
  const runtime = reactExports.useSyncExternalStore(subscribePlugins, getPluginsSnapshot);
  const overrides2 = reactExports.useSyncExternalStore(subscribePanelPlacement, getPanelPlacementOverrides);
  const panels = reactExports.useMemo(() => {
    const out = [];
    for (const p of runtime) {
      for (const panel of p.panels || []) {
        if (effectivePlacement(panel, overrides2) !== placement) continue;
        if (pluginId && panel.pluginId !== pluginId) continue;
        if (panelId && panel.id !== panelId) continue;
        out.push(panel);
      }
    }
    return out.sort((a, b) => a.order - b.order || a.pluginName.localeCompare(b.pluginName));
  }, [runtime, overrides2, pluginId, panelId, placement]);
  const [views, setViews] = reactExports.useState({});
  const [msgs, setMsgs] = reactExports.useState({});
  const [busy, setBusy] = reactExports.useState(null);
  const [nonce, setNonce] = reactExports.useState(0);
  reactExports.useEffect(() => {
    let alive = true;
    const next = {};
    for (const p of panels) {
      const key = p.pluginId + ":" + p.id;
      try {
        next[key] = asView(p.describe());
      } catch (e) {
        next[key] = { error: e instanceof Error ? e.message : String(e), blocks: [] };
      }
    }
    if (alive) setViews(next);
    return () => {
      alive = false;
    };
  }, [panels, nonce, refreshKey]);
  reactExports.useEffect(() => {
    const alive = new Set(panels.map((p) => p.pluginId + ":" + p.id));
    setMsgs((prev) => {
      const next = {};
      for (const k of Object.keys(prev)) if (alive.has(k)) next[k] = prev[k];
      return next;
    });
  }, [panels]);
  if (panels.length === 0) return null;
  const isDark = typeof document !== "undefined" && document.documentElement.getAttribute("data-theme") === "dark";
  const interact = async (panelKey, panel, blockId, itemId) => {
    if (busy) return;
    setBusy(panelKey + "|" + blockId + "|" + itemId);
    try {
      const r = await panel.interact(blockId, itemId);
      let text = "";
      let ok2 = true;
      if (typeof r === "string") text = r.trim();
      else if (r && typeof r === "object") {
        const o = r;
        if (typeof o.ok === "boolean") ok2 = o.ok;
        if (typeof o.text === "string") text = o.text.trim();
        else if (typeof o.message === "string") text = o.message.trim();
      }
      if (text) setMsgs((prev) => ({ ...prev, [panelKey]: { ok: ok2, text } }));
      else setMsgs((prev) => {
        const next = { ...prev };
        delete next[panelKey];
        return next;
      });
    } catch (e) {
      setMsgs((prev) => ({ ...prev, [panelKey]: { ok: false, text: "操作失败：" + (e instanceof Error ? e.message : String(e)) } }));
    } finally {
      setBusy(null);
      setNonce((n) => n + 1);
    }
  };
  const renderBlock = (panelKey, panel, block, idx) => {
    const blockId = typeof block.id === "string" && block.id ? block.id : "block-" + idx;
    const kind = block.kind || "choices";
    const label = block.label ? /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "mb-1.5 text-xs font-medium text-muted-foreground", children: block.label }) : null;
    if (kind === "stats") {
      const items = (Array.isArray(block.items) ? block.items : []).slice(0, 8);
      return /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { children: [
        label,
        /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "grid gap-2", style: { gridTemplateColumns: "repeat(auto-fit, minmax(112px, 1fr))" }, children: items.map((it, i) => /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "min-w-0 rounded-lg border border-border bg-[color:var(--bg-panel)] px-3 py-2", children: [
          /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "truncate text-[11px] text-muted-foreground", title: it.label, children: it.label || "" }),
          /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: cn("mt-0.5 truncate text-xl font-semibold tabular-nums", statTone(it.tone)), title: String(it.value ?? ""), children: String(it.value ?? "—") }),
          it.hint && /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "mt-0.5 truncate text-[11px] text-muted-foreground", title: it.hint, children: it.hint })
        ] }, it.id || i)) })
      ] }, blockId);
    }
    if (kind === "table") {
      const cols = Array.isArray(block.columns) ? block.columns : [];
      const rows = Array.isArray(block.rows) ? block.rows : [];
      const alignOf = (c) => c.align === "right" ? "text-right tabular-nums" : c.align === "center" ? "text-center" : "text-left";
      return /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { children: [
        label,
        rows.length === 0 || cols.length === 0 ? /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "rounded-lg border border-dashed border-border px-3 py-4 text-center text-xs text-muted-foreground", children: block.empty || "没有数据" }) : /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "max-h-[42vh] overflow-auto rounded-lg border border-border", children: /* @__PURE__ */ jsxRuntimeExports.jsxs("table", { className: "w-full border-collapse text-xs", children: [
          /* @__PURE__ */ jsxRuntimeExports.jsx("thead", { className: "sticky top-0 z-10", children: /* @__PURE__ */ jsxRuntimeExports.jsx("tr", { className: "bg-[color:var(--bg-elev)]", children: cols.map((c) => /* @__PURE__ */ jsxRuntimeExports.jsx("th", { className: cn("whitespace-nowrap border-b border-border px-2.5 py-1.5 font-medium text-muted-foreground", alignOf(c)), children: c.label || c.key }, c.key)) }) }),
          /* @__PURE__ */ jsxRuntimeExports.jsx("tbody", { children: rows.map((r, i) => /* @__PURE__ */ jsxRuntimeExports.jsx("tr", { className: "border-b border-border last:border-b-0 hover:bg-[color:var(--accent-soft)]", children: cols.map((c) => {
            const text = cellText(r ? r[c.key] : "");
            return /* @__PURE__ */ jsxRuntimeExports.jsx("td", { className: cn("whitespace-nowrap px-2.5 py-1.5 text-foreground", alignOf(c)), title: text.length > 18 ? text : void 0, children: c.key === "refs" || c.key === "net" || c.key === "value" || c.key === "ref" ? /* @__PURE__ */ jsxRuntimeExports.jsx("span", { className: "font-medium", children: text }) : text }, c.key);
          }) }, i)) })
        ] }) }),
        block.note && /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "mt-1.5 text-[11px] text-muted-foreground", children: block.note })
      ] }, blockId);
    }
    if (kind === "list") {
      const items = Array.isArray(block.items) ? block.items : [];
      return /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { children: [
        label,
        items.length === 0 ? /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "rounded-lg border border-dashed border-border px-3 py-3 text-center text-xs text-muted-foreground", children: block.empty || "没有内容" }) : /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "flex flex-col gap-1.5", children: items.map((it, i) => /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "flex items-start gap-2 rounded-lg border border-border px-2.5 py-2 text-xs", children: [
          /* @__PURE__ */ jsxRuntimeExports.jsx("span", { className: cn("mt-[5px] h-2 w-2 shrink-0 rounded-full", dotTone(it.tone)) }),
          /* @__PURE__ */ jsxRuntimeExports.jsxs("span", { className: "min-w-0 flex-1 leading-relaxed", children: [
            /* @__PURE__ */ jsxRuntimeExports.jsx("span", { className: "font-medium text-foreground", children: it.title || it.label || "" }),
            it.detail && /* @__PURE__ */ jsxRuntimeExports.jsxs("span", { className: "text-muted-foreground", children: [
              " · ",
              it.detail
            ] })
          ] }),
          it.badge && /* @__PURE__ */ jsxRuntimeExports.jsx("span", { className: cn("shrink-0 rounded-full px-2 py-0.5 text-[10.5px] font-medium", badgeTone(it.tone)), children: it.badge })
        ] }, it.id || i)) })
      ] }, blockId);
    }
    if (kind === "text") {
      return /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { children: [
        label,
        /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "whitespace-pre-wrap break-words rounded-lg border border-border bg-[color:var(--bg-panel)] px-3 py-2 text-xs leading-relaxed text-foreground", children: String(block.text ?? "") })
      ] }, blockId);
    }
    if (kind === "gallery") {
      const cols = Math.max(2, Math.min(6, Math.floor(Number(block.columns) || 4)));
      return /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { children: [
        label,
        /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "grid gap-2", style: { gridTemplateColumns: "repeat(" + cols + ", minmax(0, 1fr))" }, children: (block.options || []).map((o) => {
          const selected = block.value === o.id;
          const preview = previewOf(o, isDark);
          const bk = panelKey + "|" + blockId + "|" + o.id;
          return /* @__PURE__ */ jsxRuntimeExports.jsxs(
            "button",
            {
              type: "button",
              title: o.hint || o.label,
              disabled: !!busy,
              onClick: () => void interact(panelKey, panel, blockId, o.id || ""),
              className: cn(
                "group overflow-hidden rounded-lg border bg-card p-0 text-left transition disabled:opacity-60",
                selected ? "border-primary ring-2 ring-primary/40" : "border-border hover:border-primary/60"
              ),
              children: [
                /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "h-16 w-full", style: { backgroundImage: preview || void 0, backgroundSize: "cover", backgroundPosition: "center" } }),
                /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "flex items-center justify-between gap-1 px-2 py-1.5 text-[11px]", children: [
                  /* @__PURE__ */ jsxRuntimeExports.jsx("span", { className: "truncate font-medium", children: o.label || o.id }),
                  busy === bk ? /* @__PURE__ */ jsxRuntimeExports.jsx(LoaderCircle, { className: "h-3 w-3 shrink-0 animate-spin text-primary" }) : selected ? /* @__PURE__ */ jsxRuntimeExports.jsx(Check, { className: "h-3 w-3 shrink-0 text-primary" }) : null
                ] })
              ]
            },
            o.id
          );
        }) })
      ] }, blockId);
    }
    if (kind === "swatches") {
      return /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { children: [
        label,
        /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "flex flex-wrap gap-2", children: (block.options || []).map((o) => {
          const selected = block.value === o.id;
          const preview = previewOf(o, isDark);
          const bk = panelKey + "|" + blockId + "|" + o.id;
          return /* @__PURE__ */ jsxRuntimeExports.jsxs(
            "button",
            {
              type: "button",
              title: o.hint || o.label,
              disabled: !!busy,
              onClick: () => void interact(panelKey, panel, blockId, o.id || ""),
              className: cn(
                "flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs transition disabled:opacity-60",
                selected ? "border-primary bg-[color:var(--accent-soft)] font-medium text-foreground ring-2 ring-primary/30" : "border-border bg-card hover:border-primary/60"
              ),
              children: [
                /* @__PURE__ */ jsxRuntimeExports.jsx("span", { className: "h-4 w-4 shrink-0 rounded-full border border-black/10 shadow-sm", style: { backgroundImage: preview || void 0, backgroundSize: "cover" } }),
                /* @__PURE__ */ jsxRuntimeExports.jsx("span", { children: o.label || o.id }),
                busy === bk ? /* @__PURE__ */ jsxRuntimeExports.jsx(LoaderCircle, { className: "h-3 w-3 animate-spin text-primary" }) : selected ? /* @__PURE__ */ jsxRuntimeExports.jsx(Check, { className: "h-3 w-3 text-primary" }) : null
              ]
            },
            o.id
          );
        }) })
      ] }, blockId);
    }
    if (kind === "actions") {
      const items = (block.items || []).filter((it) => it.id !== void 0);
      return /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { children: [
        label,
        /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "flex flex-wrap items-center gap-2", children: items.map((it) => {
          const bk = panelKey + "|" + blockId + "|" + it.id;
          return /* @__PURE__ */ jsxRuntimeExports.jsxs(
            Button,
            {
              size: "sm",
              variant: actionVariant(it.variant),
              title: it.description || it.hint || it.label,
              disabled: !!busy,
              className: "h-8 gap-1.5 text-xs",
              onClick: () => void interact(panelKey, panel, blockId, it.id || ""),
              children: [
                busy === bk && /* @__PURE__ */ jsxRuntimeExports.jsx(LoaderCircle, { className: "h-3.5 w-3.5 animate-spin" }),
                it.label || it.id
              ]
            },
            it.id
          );
        }) }),
        items.some((it) => it.description) && /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "mt-1.5 flex w-full flex-wrap gap-x-4 gap-y-1 text-[11px] text-muted-foreground", children: items.filter((it) => it.description).map((it) => /* @__PURE__ */ jsxRuntimeExports.jsxs("span", { children: [
          /* @__PURE__ */ jsxRuntimeExports.jsx("b", { className: "font-medium text-foreground", children: it.label }),
          "：",
          it.description
        ] }, it.id)) })
      ] }, blockId);
    }
    const options = block.options || block.items || [];
    return /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { children: [
      label,
      /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "flex flex-wrap items-center gap-1.5", children: options.map((o) => {
        const selected = block.value === o.id;
        const bk = panelKey + "|" + blockId + "|" + o.id;
        return /* @__PURE__ */ jsxRuntimeExports.jsxs(
          Button,
          {
            size: "sm",
            variant: selected ? "default" : "outline",
            title: o.hint || o.description || o.label,
            disabled: !!busy,
            className: "h-7 gap-1 px-2.5 text-xs",
            onClick: () => void interact(panelKey, panel, blockId, o.id || ""),
            children: [
              busy === bk && /* @__PURE__ */ jsxRuntimeExports.jsx(LoaderCircle, { className: "h-3 w-3 animate-spin" }),
              o.label || o.id
            ]
          },
          o.id
        );
      }) })
    ] }, blockId);
  };
  const content = (panel) => {
    const key = panel.pluginId + ":" + panel.id;
    const view = views[key];
    const msg = msgs[key];
    const body = !view ? /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "flex items-center gap-1.5 text-xs text-muted-foreground", children: [
      /* @__PURE__ */ jsxRuntimeExports.jsx(LoaderCircle, { className: "h-3.5 w-3.5 animate-spin" }),
      "加载中…"
    ] }) : view.error ? /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "flex items-start gap-1.5 rounded-lg border border-destructive/40 px-2.5 py-1.5 text-xs text-destructive", children: [
      /* @__PURE__ */ jsxRuntimeExports.jsx(TriangleExclamationPoint, { className: "mt-0.5 h-3.5 w-3.5 shrink-0" }),
      /* @__PURE__ */ jsxRuntimeExports.jsxs("span", { children: [
        "面板出错：",
        view.error
      ] })
    ] }) : /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "flex flex-col gap-3", children: (view.blocks || []).map((b, i) => renderBlock(key, panel, b, i)) });
    return /* @__PURE__ */ jsxRuntimeExports.jsxs(jsxRuntimeExports.Fragment, { children: [
      bare && view?.status && /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "mb-2 inline-flex w-fit items-center rounded-full bg-[color:var(--accent-soft)] px-2.5 py-0.5 text-[11px] font-medium text-primary", children: view.status }),
      body,
      msg && /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: cn("mt-2.5 whitespace-pre-wrap rounded-md border px-2.5 py-1.5 text-[11px]", bare ? msg.ok ? "border-primary/40 bg-[color:var(--accent-soft)] text-foreground" : "border-destructive/40 text-destructive" : msg.ok ? "border-border text-foreground" : "border-destructive/40 text-destructive"), children: [
        msg.ok && bare ? /* @__PURE__ */ jsxRuntimeExports.jsx(Check, { className: "mr-1 inline h-3 w-3 text-primary" }) : null,
        msg.text
      ] })
    ] });
  };
  if (bare) {
    return /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: cn("flex flex-col gap-3", className), children: panels.map((panel) => /* @__PURE__ */ jsxRuntimeExports.jsx("div", { children: content(panel) }, panel.pluginId + ":" + panel.id)) });
  }
  return /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: cn("flex flex-col gap-3", className), children: panels.map((panel) => {
    const key = panel.pluginId + ":" + panel.id;
    const view = views[key];
    return /* @__PURE__ */ jsxRuntimeExports.jsxs("section", { className: "rounded-xl border border-border bg-card p-4", children: [
      /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "flex flex-wrap items-baseline gap-x-2 gap-y-1", children: [
        /* @__PURE__ */ jsxRuntimeExports.jsx("h3", { className: "m-0 text-sm font-semibold", children: panel.title }),
        view?.status && /* @__PURE__ */ jsxRuntimeExports.jsx("span", { className: "rounded-full bg-[color:var(--accent-soft)] px-2 py-0.5 text-[11px] font-medium text-primary", children: view.status })
      ] }),
      panel.description && /* @__PURE__ */ jsxRuntimeExports.jsx("p", { className: "mb-3 mt-1 text-xs leading-relaxed text-muted-foreground", children: panel.description }),
      content(panel)
    ] }, key);
  }) });
}

export default PluginPanels;
export { asView, previewOf, actionVariant, statTone, dotTone, badgeTone, cellText };
