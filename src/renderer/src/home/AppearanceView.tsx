// @ts-nocheck
// 用途：外观美化页：展示所有已启用插件的界面美化面板（壁纸、配色风格、护眼、缩放），并引导前往主题设置或插件市场。（由 Minihub EDA 1.0.0 发布包中未压缩的 renderer bundle 原样还原，逻辑与发布版一致）。
import * as reactExports from 'react';
import * as jsxRuntimeExports from 'react/jsx-runtime';
import { Palette, Settings, Puzzle } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import PluginPanels from '@/plugins/PluginPanels'
import { subscribePlugins, getPluginsSnapshot } from '@/plugins/runtime'

function AppearanceView({ onOpenSettings, onOpenPlugins }) {
  const runtime = reactExports.useSyncExternalStore(subscribePlugins, getPluginsSnapshot);
  const panelCount = runtime.reduce((n, p) => n + (p.panels ? p.panels.length : 0), 0);
  return /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "mx-auto flex max-w-[980px] flex-col gap-4", children: [
    /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "flex flex-wrap items-start justify-between gap-3", children: [
      /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { children: [
        /* @__PURE__ */ jsxRuntimeExports.jsxs("h1", { className: "m-0 flex items-center gap-2 text-xl font-semibold", children: [
          /* @__PURE__ */ jsxRuntimeExports.jsx(Palette, { className: "h-5 w-5 text-primary" }),
          "外观美化"
        ] }),
        /* @__PURE__ */ jsxRuntimeExports.jsx("p", { className: "mb-0 mt-1 text-xs leading-relaxed text-muted-foreground", children: "换壁纸、换配色风格、护眼柔光与界面缩放——都由界面类插件提供，在这里直接点选，修改立即生效并自动记住。" })
      ] }),
      /* @__PURE__ */ jsxRuntimeExports.jsxs(Button, { size: "sm", variant: "outline", className: "h-8 gap-1.5 text-xs", onClick: onOpenSettings, children: [
        /* @__PURE__ */ jsxRuntimeExports.jsx(Settings, { className: "h-3.5 w-3.5" }),
        "主题与背景设置"
      ] })
    ] }),
    panelCount === 0 ? /* @__PURE__ */ jsxRuntimeExports.jsxs(Card, { className: "flex flex-col items-center gap-2 border-dashed border-border bg-transparent px-6 py-14 text-center", children: [
      /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "grid h-12 w-12 place-items-center rounded-xl bg-[color:var(--accent-soft)] text-primary", children: /* @__PURE__ */ jsxRuntimeExports.jsx(Palette, { className: "h-6 w-6" }) }),
      /* @__PURE__ */ jsxRuntimeExports.jsx("p", { className: "m-0 text-sm font-medium", children: "还没有可用的界面美化插件" }),
      /* @__PURE__ */ jsxRuntimeExports.jsx("p", { className: "m-0 max-w-md text-xs leading-relaxed text-muted-foreground", children: "到「插件」→「插件市场」安装「壁纸工坊」「界面风格包」「护眼模式」「界面缩放」等界面类插件后，这里会出现对应的壁纸画廊、配色色板和按钮。" }),
      /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "mt-2 flex gap-2", children: /* @__PURE__ */ jsxRuntimeExports.jsxs(Button, { size: "sm", className: "gap-1.5", onClick: onOpenPlugins, children: [
        /* @__PURE__ */ jsxRuntimeExports.jsx(Puzzle, { className: "h-3.5 w-3.5" }),
        "去插件市场"
      ] }) })
    ] }) : /* @__PURE__ */ jsxRuntimeExports.jsx(PluginPanels, {})
  ] });
}

export default AppearanceView;
