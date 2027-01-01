// @ts-nocheck
// 用途：插件市场页：市场/我的插件/本机插件三栏、上传发布、编辑介绍、发布新版本、云端删除、卸载/启停、面板与命令、入口按钮，以及「创造模式」入口。（由 Minihub EDA 1.0.0 发布包中未压缩的 renderer bundle 原样还原，逻辑与发布版一致）。
import * as reactExports from 'react';
import * as jsxRuntimeExports from 'react/jsx-runtime';
import { Download, Lock, Trash, Check, RefreshCw, Upload, Pencil, Globe, Rocket, ArrowLeft, FileText, RotateCcwClock, CodeXml, Search, Puzzle, Sparkles, Wrench, Play, Eye, TriangleExclamationPoint, FileArchive, LoaderCircle } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Card, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from '@/components/ui/select'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Alert } from '@/components/ui/alert'
import OptionCard from '@/components/ui/option-card'
import ConfirmDialog from '@/components/ui/confirm-dialog'
import { Switch } from '@/components/ui/switch'
import PluginPanels from './PluginPanels'
import { subscribePlugins, getPluginsSnapshot, reloadPlugins, runPluginCommand, PANEL_PLACEMENT_LABELS } from './runtime'
import { PLUGIN_CATEGORIES } from './pluginManifest'
import { PLUGIN_CATEGORY_LABELS } from './pluginAgent'

function fmtDate$2(ts) {
  if (!ts) return "—";
  const d = new Date(ts);
  const pad = (n) => String(n).padStart(2, "0");
  return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()) + " " + pad(d.getHours()) + ":" + pad(d.getMinutes());
}
function fmtSize(bytes) {
  if (!bytes) return "—";
  if (bytes < 1024) return bytes + " B";
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + " KB";
  return (bytes / 1024 / 1024).toFixed(2) + " MB";
}
function categoryLabel(c) {
  return PLUGIN_CATEGORY_LABELS[c] || c || "其他";
}
const SOURCE_LABEL = {
  local: "本机 ZIP",
  market: "插件市场",
  cloud: "我的云端",
  dev: "Agent 开发"
};
function errText$1(e) {
  return e instanceof Error ? e.message : String(e);
}
function splitTagInput(raw) {
  const out = [];
  for (const part of raw.split(/[,，]/)) {
    const t = part.trim();
    if (t && !out.includes(t)) out.push(t);
  }
  return out.slice(0, 8);
}
const VERSION_RE = /^\d+(\.\d+){0,2}(-[0-9A-Za-z.-]+)?$/;
function compareVersion(a, b) {
  const parse = (v) => {
    const dash = v.indexOf("-");
    const core = dash >= 0 ? v.slice(0, dash) : v;
    const pre = dash >= 0 ? v.slice(dash + 1) : "";
    const nums = core.split(".").map((x) => Number(x) || 0);
    while (nums.length < 3) nums.push(0);
    return { nums, pre };
  };
  const pa = parse(a);
  const pb = parse(b);
  for (let i = 0; i < 3; i++) if (pa.nums[i] !== pb.nums[i]) return pa.nums[i] - pb.nums[i];
  if (pa.pre === pb.pre) return 0;
  if (!pa.pre) return 1;
  if (!pb.pre) return -1;
  return pa.pre < pb.pre ? -1 : 1;
}
function needsDownload(p, inst) {
  return !inst || inst.version !== p.version;
}
function PluginIcon({ icon, name, size = 42, missing }) {
  return /* @__PURE__ */ jsxRuntimeExports.jsxs("span", { className: "relative inline-flex shrink-0", style: { width: size, height: size }, children: [
    icon ? /* @__PURE__ */ jsxRuntimeExports.jsx("img", { src: icon, alt: "", className: "h-full w-full rounded-xl border border-border bg-[var(--bg-elev)] object-cover" }) : /* @__PURE__ */ jsxRuntimeExports.jsx(
      "span",
      {
        className: "grid h-full w-full place-items-center rounded-xl border border-border bg-[color:var(--accent-soft)] font-semibold text-primary",
        style: { fontSize: Math.max(12, size * 0.42) },
        children: (name || "?").slice(0, 1).toUpperCase()
      }
    ),
    missing && /* @__PURE__ */ jsxRuntimeExports.jsx(
      "span",
      {
        title: "尚未安装到本机，点击下载",
        className: "absolute -right-1.5 -top-1.5 grid h-5 w-5 place-items-center rounded-full bg-primary text-primary-foreground shadow ring-2 ring-[var(--bg-elev)]",
        children: /* @__PURE__ */ jsxRuntimeExports.jsx(Download, { className: "h-3 w-3" })
      }
    )
  ] });
}
function PluginCard({
  p,
  inst,
  busy,
  highlightMissing,
  onOpen,
  onInstall,
  onRemove
}) {
  const missing = highlightMissing && needsDownload(p, inst);
  const upToDate = !!inst && inst.version === p.version;
  return /* @__PURE__ */ jsxRuntimeExports.jsxs(
    Card,
    {
      className: cn(
        "group flex cursor-pointer flex-col p-4 transition-all duration-200 hover:-translate-y-0.5 hover:border-primary hover:shadow-lg",
        missing && "border-primary/50"
      ),
      onClick: onOpen,
      children: [
        /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "flex items-start gap-3", children: [
          /* @__PURE__ */ jsxRuntimeExports.jsx(PluginIcon, { icon: p.iconDataUrl, name: p.name, missing }),
          /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "min-w-0 flex-1", children: [
            /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "flex items-center gap-1.5", children: [
              /* @__PURE__ */ jsxRuntimeExports.jsx(CardTitle, { className: "min-w-0 truncate text-sm transition-colors group-hover:text-primary", children: p.name }),
              p.mine && /* @__PURE__ */ jsxRuntimeExports.jsx(Badge, { variant: "secondary", className: "shrink-0 font-normal", children: "我的" }),
              p.visibility === "private" && /* @__PURE__ */ jsxRuntimeExports.jsxs(Badge, { variant: "secondary", className: "shrink-0 gap-1 font-normal text-muted-foreground", children: [
                /* @__PURE__ */ jsxRuntimeExports.jsx(Lock, { className: "h-3 w-3" }),
                "仅自己"
              ] })
            ] }),
            /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "mt-0.5 truncate text-xs text-muted-foreground", children: [
              "v",
              p.version,
              " · ",
              p.author || "匿名",
              " · ",
              categoryLabel(p.category)
            ] })
          ] })
        ] }),
        /* @__PURE__ */ jsxRuntimeExports.jsx("p", { className: "mt-2.5 line-clamp-2 min-h-[2.7em] whitespace-pre-wrap text-xs leading-snug text-muted-foreground", children: p.description || "—" }),
        /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "mt-2 flex min-h-[22px] flex-wrap items-center gap-1", children: p.tags.slice(0, 4).map((t) => /* @__PURE__ */ jsxRuntimeExports.jsx(Badge, { variant: "secondary", className: "font-normal text-primary", children: t }, t)) }),
        /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "mt-3 flex items-center gap-3 text-xs text-muted-foreground", children: [
          /* @__PURE__ */ jsxRuntimeExports.jsxs("span", { className: "flex items-center gap-1", title: "下载/安装次数", children: [
            /* @__PURE__ */ jsxRuntimeExports.jsx(Download, { className: "h-3.5 w-3.5" }),
            p.downloads
          ] }),
          /* @__PURE__ */ jsxRuntimeExports.jsxs("span", { className: "truncate", title: "更新于 " + fmtDate$2(p.updatedAt), children: [
            fmtDate$2(p.updatedAt).slice(0, 10),
            " 更新"
          ] })
        ] }),
        /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "mt-2.5 flex items-center gap-1.5 border-t border-border pt-2.5", onClick: (e) => e.stopPropagation(), children: [
          missing && /* @__PURE__ */ jsxRuntimeExports.jsxs("span", { className: "flex items-center gap-1 text-xs font-medium text-primary", children: [
            /* @__PURE__ */ jsxRuntimeExports.jsx(Download, { className: "h-3.5 w-3.5" }),
            inst ? "可更新" : "未安装"
          ] }),
          /* @__PURE__ */ jsxRuntimeExports.jsx("span", { className: "flex-1" }),
          onRemove && /* @__PURE__ */ jsxRuntimeExports.jsx(Button, { size: "sm", variant: "ghost", className: "h-7 w-7 p-0 text-muted-foreground hover:text-destructive", title: "删除（同时从插件市场/云端移除）", onClick: onRemove, children: /* @__PURE__ */ jsxRuntimeExports.jsx(Trash, { className: "h-3.5 w-3.5" }) }),
          upToDate ? /* @__PURE__ */ jsxRuntimeExports.jsxs(Button, { size: "sm", variant: "secondary", className: "h-7 gap-1 px-2.5 text-xs", disabled: true, children: [
            /* @__PURE__ */ jsxRuntimeExports.jsx(Check, { className: "h-3.5 w-3.5" }),
            "已安装"
          ] }) : inst ? /* @__PURE__ */ jsxRuntimeExports.jsxs(Button, { size: "sm", className: "h-7 gap-1 px-2.5 text-xs", disabled: busy, onClick: onInstall, children: [
            busy ? /* @__PURE__ */ jsxRuntimeExports.jsx(LoaderCircle, { className: "h-3.5 w-3.5 animate-spin" }) : /* @__PURE__ */ jsxRuntimeExports.jsx(RefreshCw, { className: "h-3.5 w-3.5" }),
            "更新到 v",
            p.version
          ] }) : /* @__PURE__ */ jsxRuntimeExports.jsxs(Button, { size: "sm", variant: highlightMissing ? "default" : "outline", className: "h-7 gap-1 px-2.5 text-xs", disabled: busy, onClick: onInstall, children: [
            busy ? /* @__PURE__ */ jsxRuntimeExports.jsx(LoaderCircle, { className: "h-3.5 w-3.5 animate-spin" }) : /* @__PURE__ */ jsxRuntimeExports.jsx(Download, { className: "h-3.5 w-3.5" }),
            highlightMissing ? "下载到本机" : "安装"
          ] })
        ] })
      ]
    }
  );
}
function CategorySelect({ value, onChange, id }) {
  return /* @__PURE__ */ jsxRuntimeExports.jsxs(Select, { value: value || "other", onValueChange: onChange, children: [
    /* @__PURE__ */ jsxRuntimeExports.jsx(SelectTrigger, { id, children: /* @__PURE__ */ jsxRuntimeExports.jsx(SelectValue, {}) }),
    /* @__PURE__ */ jsxRuntimeExports.jsx(SelectContent, { children: PLUGIN_CATEGORIES.map((c) => /* @__PURE__ */ jsxRuntimeExports.jsx(SelectItem, { value: c, children: PLUGIN_CATEGORY_LABELS[c] || c }, c)) })
  ] });
}
function UploadDialog({ onClose, onDone }) {
  const [inspect, setInspect] = reactExports.useState(null);
  const [visibility, setVisibility] = reactExports.useState("public");
  const [name, setName] = reactExports.useState("");
  const [description, setDescription] = reactExports.useState("");
  const [category, setCategory] = reactExports.useState("other");
  const [tags, setTags] = reactExports.useState("");
  const [homepage, setHomepage] = reactExports.useState("");
  const [version, setVersion] = reactExports.useState("");
  const [readme, setReadme] = reactExports.useState("");
  const [changelog, setChangelog] = reactExports.useState("");
  const [busy, setBusy] = reactExports.useState("");
  const [err, setErr] = reactExports.useState("");
  const pick = async () => {
    setErr("");
    setBusy("pick");
    try {
      const r = await window.minihub.plugins.pickZip();
      if (r) {
        setInspect(r);
        setName(r.manifest.name);
        setVersion(r.manifest.version || "");
        setDescription("");
        setCategory(r.manifest.category || "other");
        setTags((r.manifest.tags || []).join(", "));
        setHomepage(r.manifest.homepage || "");
        setReadme(r.readme || "");
        setChangelog("");
      }
    } catch (e) {
      setErr(errText$1(e));
    } finally {
      setBusy("");
    }
  };
  const publish = async () => {
    if (!inspect) return;
    if (!name.trim()) {
      setErr("请填写插件名称");
      return;
    }
    if (!VERSION_RE.test(version.trim())) {
      setErr("请填写版本号（形如 1.0.0，可带 -beta.1 这类后缀）");
      return;
    }
    if (!description.trim()) {
      setErr("请填写插件简介");
      return;
    }
    if (!changelog.trim()) {
      setErr("请填写更新内容介绍");
      return;
    }
    setErr("");
    setBusy("publish");
    try {
      const r = await window.minihub.plugins.publish(
        inspect.path,
        visibility,
        { name: name.trim(), version: version.trim(), description: description.trim(), category, tags: splitTagInput(tags), homepage: homepage.trim(), readme: readme.trim() },
        changelog.trim()
      );
      await reloadPlugins();
      onDone(
        (visibility === "public" ? "已发布到插件市场" : "已上传到你的云端（仅自己使用）") + "并安装到本机：" + (r.plugin?.name || name.trim()) + " v" + (r.plugin?.version || version.trim())
      );
    } catch (e) {
      setErr(errText$1(e));
    } finally {
      setBusy("");
    }
  };
  const installLocal = async () => {
    if (!inspect) return;
    setErr("");
    setBusy("local");
    try {
      const info = await window.minihub.plugins.installZip(inspect.path);
      await reloadPlugins();
      onDone("已仅在本机安装：" + info.manifest.name + " v" + info.version + "（未上传服务器）");
    } catch (e) {
      setErr(errText$1(e));
    } finally {
      setBusy("");
    }
  };
  return /* @__PURE__ */ jsxRuntimeExports.jsx(Dialog, { open: true, onOpenChange: (o) => {
    if (!o && !busy) onClose();
  }, children: /* @__PURE__ */ jsxRuntimeExports.jsxs(DialogContent, { className: "max-h-[90vh] overflow-y-auto sm:max-w-2xl", children: [
    /* @__PURE__ */ jsxRuntimeExports.jsxs(DialogHeader, { children: [
      /* @__PURE__ */ jsxRuntimeExports.jsx(DialogTitle, { children: "上传插件 ZIP" }),
      /* @__PURE__ */ jsxRuntimeExports.jsx(DialogDescription, { children: "选择插件源码压缩包（含 minihub-plugin.json 清单），确认或修改插件详情后上传。可以发布到插件市场，也可以不上传市场、仅自己使用。" })
    ] }),
    !inspect ? /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "flex flex-col items-center gap-3 rounded-xl border border-dashed border-border px-4 py-8 text-center", children: [
      /* @__PURE__ */ jsxRuntimeExports.jsx(FileArchive, { className: "h-8 w-8 text-muted-foreground" }),
      /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "text-xs leading-relaxed text-muted-foreground", children: [
        "压缩包根目录（或单层目录内）只需包含 ",
        /* @__PURE__ */ jsxRuntimeExports.jsx("code", { className: "rounded bg-[color:var(--chip-bg)] px-1", children: "minihub-plugin.json" }),
        "、 入口文件（默认 ",
        /* @__PURE__ */ jsxRuntimeExports.jsx("code", { className: "rounded bg-[color:var(--chip-bg)] px-1", children: "src/index.js" }),
        "），图标可选，不需要 README.md； 版本号、插件简介、使用说明（文字介绍）、更新内容介绍都在下一步的表单里手写。"
      ] }),
      /* @__PURE__ */ jsxRuntimeExports.jsxs(Button, { size: "sm", disabled: busy === "pick", onClick: () => void pick(), children: [
        busy === "pick" ? /* @__PURE__ */ jsxRuntimeExports.jsx(LoaderCircle, { className: "h-3.5 w-3.5 animate-spin" }) : /* @__PURE__ */ jsxRuntimeExports.jsx(Upload, { className: "h-3.5 w-3.5" }),
        "选择 ZIP 文件…"
      ] })
    ] }) : /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "flex flex-col gap-3", children: [
      /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "flex items-start gap-3 rounded-xl border border-border p-3", children: [
        /* @__PURE__ */ jsxRuntimeExports.jsx(PluginIcon, { icon: inspect.iconDataUrl, name: name || inspect.manifest.name, size: 44 }),
        /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "min-w-0 flex-1", children: [
          /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "flex flex-wrap items-center gap-1.5", children: [
            /* @__PURE__ */ jsxRuntimeExports.jsx("span", { className: "truncate text-sm font-semibold", children: name || inspect.manifest.name }),
            /* @__PURE__ */ jsxRuntimeExports.jsxs(Badge, { variant: "secondary", className: "font-normal", children: [
              "v",
              version.trim() || inspect.manifest.version
            ] }),
            /* @__PURE__ */ jsxRuntimeExports.jsx(Badge, { variant: "secondary", className: "font-normal", children: categoryLabel(category) })
          ] }),
          /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "mt-0.5 truncate font-mono text-[11px] text-muted-foreground", children: inspect.manifest.id }),
          /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-[11.5px] text-muted-foreground", children: [
            /* @__PURE__ */ jsxRuntimeExports.jsxs("span", { children: [
              "文件 ",
              inspect.fileCount,
              " 个"
            ] }),
            /* @__PURE__ */ jsxRuntimeExports.jsxs("span", { children: [
              "大小 ",
              fmtSize(inspect.size)
            ] }),
            /* @__PURE__ */ jsxRuntimeExports.jsxs("span", { children: [
              "入口 ",
              inspect.manifest.entry || "src/index.js"
            ] })
          ] })
        ] })
      ] }),
      /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "flex max-h-[54px] flex-wrap gap-1 overflow-y-auto", children: [
        inspect.files.slice(0, 40).map((f) => /* @__PURE__ */ jsxRuntimeExports.jsx("span", { className: "rounded bg-[color:var(--chip-bg)] px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground", children: f }, f)),
        inspect.files.length > 40 && /* @__PURE__ */ jsxRuntimeExports.jsxs("span", { className: "text-[11px] text-muted-foreground", children: [
          "…共 ",
          inspect.files.length,
          " 个"
        ] })
      ] }),
      /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "rounded-lg border border-border p-3", children: [
        /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "mb-2.5 flex items-center gap-1.5 text-xs font-medium text-muted-foreground", children: [
          /* @__PURE__ */ jsxRuntimeExports.jsx(Pencil, { className: "h-3.5 w-3.5" }),
          "插件详情（上传前可修改）"
        ] }),
        /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "grid gap-3", children: [
          /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "grid gap-3 sm:grid-cols-[1fr_150px]", children: [
            /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "grid gap-1.5", children: [
              /* @__PURE__ */ jsxRuntimeExports.jsx(Label, { htmlFor: "up-name", children: "插件名称" }),
              /* @__PURE__ */ jsxRuntimeExports.jsx(Input, { id: "up-name", value: name, maxLength: 60, placeholder: "插件展示名称", onChange: (e) => setName(e.target.value) })
            ] }),
            /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "grid gap-1.5", children: [
              /* @__PURE__ */ jsxRuntimeExports.jsx(Label, { htmlFor: "up-ver", children: "版本号（必填）" }),
              /* @__PURE__ */ jsxRuntimeExports.jsx(Input, { id: "up-ver", value: version, maxLength: 32, placeholder: "如 1.0.0", onChange: (e) => setVersion(e.target.value) })
            ] })
          ] }),
          /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "grid gap-3 sm:grid-cols-2", children: [
            /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "grid gap-1.5", children: [
              /* @__PURE__ */ jsxRuntimeExports.jsx(Label, { htmlFor: "up-cat", children: "分类" }),
              /* @__PURE__ */ jsxRuntimeExports.jsx(CategorySelect, { id: "up-cat", value: category, onChange: setCategory })
            ] }),
            /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "grid gap-1.5", children: [
              /* @__PURE__ */ jsxRuntimeExports.jsx(Label, { htmlFor: "up-tags", children: "标签（逗号分隔，最多 8 个）" }),
              /* @__PURE__ */ jsxRuntimeExports.jsx(Input, { id: "up-tags", value: tags, placeholder: "统计, 报告", onChange: (e) => setTags(e.target.value) })
            ] })
          ] }),
          /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "grid gap-1.5", children: [
            /* @__PURE__ */ jsxRuntimeExports.jsx(Label, { htmlFor: "up-desc", children: "插件简介（必填）" }),
            /* @__PURE__ */ jsxRuntimeExports.jsx(Textarea, { id: "up-desc", rows: 2, className: "min-h-[56px]", maxLength: 500, value: description, placeholder: "在这里手写插件简介：一句话说明这个插件能做什么（显示在插件市场和插件详情里）", onChange: (e) => setDescription(e.target.value) })
          ] }),
          /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "grid gap-1.5", children: [
            /* @__PURE__ */ jsxRuntimeExports.jsx(Label, { htmlFor: "up-home", children: "主页地址（可选）" }),
            /* @__PURE__ */ jsxRuntimeExports.jsx(Input, { id: "up-home", value: homepage, placeholder: "https://…", onChange: (e) => setHomepage(e.target.value) })
          ] }),
          /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "grid gap-1.5", children: [
            /* @__PURE__ */ jsxRuntimeExports.jsx(Label, { htmlFor: "up-readme", children: "使用说明 / 文字介绍（可选，直接在这里手写）" }),
            /* @__PURE__ */ jsxRuntimeExports.jsx(
              Textarea,
              {
                id: "up-readme",
                rows: 5,
                className: "min-h-[110px]",
                value: readme,
                placeholder: "在这里手写插件的详细文字介绍：功能特点、使用方法、命令说明、注意事项等（支持换行）。\n不需要在压缩包里放 README.md，写的内容会显示在插件详情页的「使用说明」里。",
                onChange: (e) => setReadme(e.target.value)
              }
            )
          ] }),
          /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "grid gap-1.5", children: [
            /* @__PURE__ */ jsxRuntimeExports.jsx(Label, { htmlFor: "up-log", children: "更新内容介绍（必填）" }),
            /* @__PURE__ */ jsxRuntimeExports.jsx(Textarea, { id: "up-log", rows: 2, className: "min-h-[56px]", value: changelog, placeholder: "填写本次更新的内容：这个版本新增 / 修复了什么，会显示在插件详情的「更新日志」里", onChange: (e) => setChangelog(e.target.value) })
          ] })
        ] })
      ] }),
      /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "grid grid-cols-1 gap-2 sm:grid-cols-2", children: [
        /* @__PURE__ */ jsxRuntimeExports.jsx(
          OptionCard,
          {
            selected: visibility === "public",
            onSelect: () => setVisibility("public"),
            label: "发布到插件市场",
            description: "所有人可见、可搜索、可安装到自己的应用。",
            children: /* @__PURE__ */ jsxRuntimeExports.jsx(Globe, { className: "h-5 w-5 text-primary" })
          }
        ),
        /* @__PURE__ */ jsxRuntimeExports.jsx(
          OptionCard,
          {
            selected: visibility === "private",
            onSelect: () => setVisibility("private"),
            label: "不上传市场，仅自己使用",
            description: "上传到你的账号云端并记录源码与插件；换设备登录检测到未安装时会显示下载标志。",
            children: /* @__PURE__ */ jsxRuntimeExports.jsx(Lock, { className: "h-5 w-5 text-primary" })
          }
        )
      ] }),
      /* @__PURE__ */ jsxRuntimeExports.jsxs(Button, { variant: "ghost", size: "sm", className: "w-fit gap-1 text-xs text-muted-foreground", disabled: !!busy, onClick: () => {
        setInspect(null);
        setErr("");
      }, children: [
        /* @__PURE__ */ jsxRuntimeExports.jsx(FileArchive, { className: "h-3.5 w-3.5" }),
        "重新选择 ZIP"
      ] })
    ] }),
    err && /* @__PURE__ */ jsxRuntimeExports.jsxs(Alert, { variant: "destructive", children: [
      /* @__PURE__ */ jsxRuntimeExports.jsx(TriangleExclamationPoint, {}),
      /* @__PURE__ */ jsxRuntimeExports.jsx("span", { children: err })
    ] }),
    /* @__PURE__ */ jsxRuntimeExports.jsxs(DialogFooter, { className: "flex-wrap gap-2", children: [
      /* @__PURE__ */ jsxRuntimeExports.jsx(Button, { variant: "outline", disabled: !!busy, onClick: onClose, children: "取消" }),
      inspect && /* @__PURE__ */ jsxRuntimeExports.jsxs(jsxRuntimeExports.Fragment, { children: [
        /* @__PURE__ */ jsxRuntimeExports.jsxs(Button, { variant: "outline", disabled: !!busy, title: "不经过服务器，只装到这台电脑", onClick: () => void installLocal(), children: [
          busy === "local" ? /* @__PURE__ */ jsxRuntimeExports.jsx(LoaderCircle, { className: "h-3.5 w-3.5 animate-spin" }) : null,
          "仅安装到本机"
        ] }),
        /* @__PURE__ */ jsxRuntimeExports.jsxs(Button, { disabled: !!busy, onClick: () => void publish(), children: [
          busy === "publish" ? /* @__PURE__ */ jsxRuntimeExports.jsx(LoaderCircle, { className: "h-3.5 w-3.5 animate-spin" }) : /* @__PURE__ */ jsxRuntimeExports.jsx(Upload, { className: "h-3.5 w-3.5" }),
          visibility === "public" ? "发布并安装" : "上传云端并安装"
        ] })
      ] })
    ] })
  ] }) });
}
function EditIntroDialog({ pluginId, onClose, onDone }) {
  const [loading, setLoading] = reactExports.useState(true);
  const [loadErr, setLoadErr] = reactExports.useState("");
  const [name, setName] = reactExports.useState("");
  const [description, setDescription] = reactExports.useState("");
  const [category, setCategory] = reactExports.useState("other");
  const [tags, setTags] = reactExports.useState("");
  const [homepage, setHomepage] = reactExports.useState("");
  const [readme, setReadme] = reactExports.useState("");
  const [visibility, setVisibility] = reactExports.useState("public");
  const [busy, setBusy] = reactExports.useState(false);
  const [err, setErr] = reactExports.useState("");
  reactExports.useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setLoadErr("");
    window.minihub.plugins.detail(pluginId).then((d) => {
      if (cancelled) return;
      setName(d.name);
      setDescription(d.description || "");
      setCategory(d.category || "other");
      setTags((d.tags || []).join(", "));
      setHomepage(d.manifest?.homepage || "");
      setReadme(d.readme || "");
      setVisibility(d.visibility);
    }).catch((e) => {
      if (!cancelled) setLoadErr(errText$1(e));
    }).finally(() => {
      if (!cancelled) setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [pluginId]);
  const save = async () => {
    if (busy) return;
    if (!name.trim()) {
      setErr("请填写插件名称");
      return;
    }
    setErr("");
    setBusy(true);
    try {
      const r = await window.minihub.plugins.updateMeta(pluginId, {
        name: name.trim(),
        description: description.trim(),
        category,
        tags: splitTagInput(tags),
        homepage: homepage.trim(),
        readme: readme.trim(),
        visibility
      });
      onDone(r.plugin);
    } catch (e) {
      setErr(errText$1(e));
    } finally {
      setBusy(false);
    }
  };
  return /* @__PURE__ */ jsxRuntimeExports.jsx(Dialog, { open: true, onOpenChange: (o) => {
    if (!o && !busy) onClose();
  }, children: /* @__PURE__ */ jsxRuntimeExports.jsxs(DialogContent, { className: "max-h-[90vh] overflow-y-auto sm:max-w-2xl", children: [
    /* @__PURE__ */ jsxRuntimeExports.jsxs(DialogHeader, { children: [
      /* @__PURE__ */ jsxRuntimeExports.jsxs(DialogTitle, { className: "flex items-center gap-2", children: [
        /* @__PURE__ */ jsxRuntimeExports.jsx(Pencil, { className: "h-4 w-4" }),
        "修改插件介绍"
      ] }),
      /* @__PURE__ */ jsxRuntimeExports.jsx(DialogDescription, { children: "作为插件发布者修改市场里展示的插件详情。修改后所有访问插件市场的人都会看到新的介绍。" })
    ] }),
    loading ? /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "py-8 text-center text-xs text-muted-foreground", children: "加载插件详情…" }) : loadErr ? /* @__PURE__ */ jsxRuntimeExports.jsxs(Alert, { variant: "destructive", children: [
      /* @__PURE__ */ jsxRuntimeExports.jsx(TriangleExclamationPoint, {}),
      /* @__PURE__ */ jsxRuntimeExports.jsx("span", { children: loadErr })
    ] }) : /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "grid gap-3", children: [
      /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "grid gap-1.5", children: [
        /* @__PURE__ */ jsxRuntimeExports.jsx(Label, { htmlFor: "ed-name", children: "插件名称" }),
        /* @__PURE__ */ jsxRuntimeExports.jsx(Input, { id: "ed-name", value: name, maxLength: 60, onChange: (e) => setName(e.target.value) })
      ] }),
      /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "grid gap-3 sm:grid-cols-2", children: [
        /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "grid gap-1.5", children: [
          /* @__PURE__ */ jsxRuntimeExports.jsx(Label, { htmlFor: "ed-cat", children: "分类" }),
          /* @__PURE__ */ jsxRuntimeExports.jsx(CategorySelect, { id: "ed-cat", value: category, onChange: setCategory })
        ] }),
        /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "grid gap-1.5", children: [
          /* @__PURE__ */ jsxRuntimeExports.jsx(Label, { htmlFor: "ed-tags", children: "标签（逗号分隔，最多 8 个）" }),
          /* @__PURE__ */ jsxRuntimeExports.jsx(Input, { id: "ed-tags", value: tags, placeholder: "统计, 报告", onChange: (e) => setTags(e.target.value) })
        ] })
      ] }),
      /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "grid gap-1.5", children: [
        /* @__PURE__ */ jsxRuntimeExports.jsx(Label, { htmlFor: "ed-desc", children: "插件简介" }),
        /* @__PURE__ */ jsxRuntimeExports.jsx(Textarea, { id: "ed-desc", rows: 4, className: "min-h-[84px]", maxLength: 500, value: description, placeholder: "插件简介：一句话说明这个插件能做什么（显示在插件市场和插件详情里）", onChange: (e) => setDescription(e.target.value) })
      ] }),
      /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "grid gap-1.5", children: [
        /* @__PURE__ */ jsxRuntimeExports.jsx(Label, { htmlFor: "ed-home", children: "主页地址（可选）" }),
        /* @__PURE__ */ jsxRuntimeExports.jsx(Input, { id: "ed-home", value: homepage, placeholder: "https://…", onChange: (e) => setHomepage(e.target.value) })
      ] }),
      /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "grid gap-1.5", children: [
        /* @__PURE__ */ jsxRuntimeExports.jsx(Label, { htmlFor: "ed-readme", children: "使用说明 / 文字介绍（可选，直接在这里手写）" }),
        /* @__PURE__ */ jsxRuntimeExports.jsx(Textarea, { id: "ed-readme", rows: 5, className: "min-h-[110px]", value: readme, placeholder: "在这里手写插件的详细文字介绍：功能特点、使用方法、命令说明、注意事项等（支持换行）。\n显示在插件详情页的「使用说明」里。", onChange: (e) => setReadme(e.target.value) })
      ] }),
      /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "grid grid-cols-1 gap-2 sm:grid-cols-2", children: [
        /* @__PURE__ */ jsxRuntimeExports.jsx(OptionCard, { selected: visibility === "public", onSelect: () => setVisibility("public"), label: "公开发布到插件市场", description: "所有人可见、可搜索、可安装。", children: /* @__PURE__ */ jsxRuntimeExports.jsx(Globe, { className: "h-5 w-5 text-primary" }) }),
        /* @__PURE__ */ jsxRuntimeExports.jsx(OptionCard, { selected: visibility === "private", onSelect: () => setVisibility("private"), label: "撤回市场，仅自己使用", description: "从插件市场隐藏，只保留在你的账号云端（换设备登录可下载）。", children: /* @__PURE__ */ jsxRuntimeExports.jsx(Lock, { className: "h-5 w-5 text-primary" }) })
      ] })
    ] }),
    err && /* @__PURE__ */ jsxRuntimeExports.jsxs(Alert, { variant: "destructive", children: [
      /* @__PURE__ */ jsxRuntimeExports.jsx(TriangleExclamationPoint, {}),
      /* @__PURE__ */ jsxRuntimeExports.jsx("span", { children: err })
    ] }),
    /* @__PURE__ */ jsxRuntimeExports.jsxs(DialogFooter, { children: [
      /* @__PURE__ */ jsxRuntimeExports.jsx(Button, { variant: "outline", disabled: busy, onClick: onClose, children: "取消" }),
      /* @__PURE__ */ jsxRuntimeExports.jsx(Button, { disabled: busy || loading || !!loadErr, onClick: () => void save(), children: busy ? "保存中…" : "保存修改" })
    ] })
  ] }) });
}
function PublishVersionDialog({ plugin, onClose, onDone }) {
  const [inspect, setInspect] = reactExports.useState(null);
  const [version, setVersion] = reactExports.useState("");
  const [changelog, setChangelog] = reactExports.useState("");
  const [busy, setBusy] = reactExports.useState("");
  const [err, setErr] = reactExports.useState("");
  const pick = async () => {
    setErr("");
    setBusy("pick");
    try {
      const r = await window.minihub.plugins.pickZip();
      if (r) {
        setInspect(r);
        setVersion(r.manifest.version || "");
      }
    } catch (e) {
      setErr(errText$1(e));
    } finally {
      setBusy("");
    }
  };
  const idOk = !!inspect && inspect.manifest.id === plugin.pluginKey;
  const ver = version.trim();
  const verFormatOk = VERSION_RE.test(ver);
  const cmp = ver ? compareVersion(ver, plugin.version) : 0;
  const hasChangelog = changelog.trim().length > 0;
  const canPublish = !!inspect && idOk && verFormatOk && cmp > 0 && hasChangelog && !busy;
  const publish = async () => {
    if (!inspect || !canPublish) return;
    setErr("");
    setBusy("publish");
    try {
      const r = await window.minihub.plugins.publishVersion(plugin.id, inspect.path, changelog.trim(), ver);
      await reloadPlugins();
      onDone("已发布新版本：" + (r.plugin?.name || plugin.name) + " v" + (r.version || ver) + "，并更新到本机");
    } catch (e) {
      setErr(errText$1(e));
    } finally {
      setBusy("");
    }
  };
  return /* @__PURE__ */ jsxRuntimeExports.jsx(Dialog, { open: true, onOpenChange: (o) => {
    if (!o && !busy) onClose();
  }, children: /* @__PURE__ */ jsxRuntimeExports.jsxs(DialogContent, { className: "max-h-[90vh] overflow-y-auto sm:max-w-xl", children: [
    /* @__PURE__ */ jsxRuntimeExports.jsxs(DialogHeader, { children: [
      /* @__PURE__ */ jsxRuntimeExports.jsxs(DialogTitle, { className: "flex items-center gap-2", children: [
        /* @__PURE__ */ jsxRuntimeExports.jsx(Rocket, { className: "h-4 w-4" }),
        "发布新版本"
      ] }),
      /* @__PURE__ */ jsxRuntimeExports.jsxs(DialogDescription, { children: [
        "为「",
        plugin.name,
        "」上传新版本的源码 ZIP（清单 id 需为 ",
        /* @__PURE__ */ jsxRuntimeExports.jsx("code", { className: "rounded bg-[color:var(--chip-bg)] px-1", children: plugin.pluginKey }),
        "），在下面手写新版本号（必须大于当前 v",
        plugin.version,
        "）和更新内容介绍。"
      ] })
    ] }),
    /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "flex flex-col gap-3", children: [
      /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "flex items-center gap-2 rounded-lg border border-border px-3 py-2 text-xs", children: [
        /* @__PURE__ */ jsxRuntimeExports.jsx("span", { className: "text-muted-foreground", children: "当前版本" }),
        /* @__PURE__ */ jsxRuntimeExports.jsxs(Badge, { variant: "secondary", className: "font-normal", children: [
          "v",
          plugin.version
        ] }),
        /* @__PURE__ */ jsxRuntimeExports.jsx("span", { className: "min-w-0 flex-1 truncate text-muted-foreground", children: plugin.name })
      ] }),
      !inspect ? /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "flex flex-col items-center gap-3 rounded-xl border border-dashed border-border px-4 py-7 text-center", children: [
        /* @__PURE__ */ jsxRuntimeExports.jsx(FileArchive, { className: "h-7 w-7 text-muted-foreground" }),
        /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "text-xs text-muted-foreground", children: "选择新版本的插件源码压缩包（zip）" }),
        /* @__PURE__ */ jsxRuntimeExports.jsxs(Button, { size: "sm", disabled: busy === "pick", onClick: () => void pick(), children: [
          busy === "pick" ? /* @__PURE__ */ jsxRuntimeExports.jsx(LoaderCircle, { className: "h-3.5 w-3.5 animate-spin" }) : /* @__PURE__ */ jsxRuntimeExports.jsx(Upload, { className: "h-3.5 w-3.5" }),
          "选择新版本 ZIP…"
        ] })
      ] }) : /* @__PURE__ */ jsxRuntimeExports.jsxs(jsxRuntimeExports.Fragment, { children: [
        /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "flex items-start gap-3 rounded-xl border border-border p-3", children: [
          /* @__PURE__ */ jsxRuntimeExports.jsx(PluginIcon, { icon: inspect.iconDataUrl, name: inspect.manifest.name, size: 40 }),
          /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "min-w-0 flex-1", children: [
            /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "flex flex-wrap items-center gap-1.5", children: [
              /* @__PURE__ */ jsxRuntimeExports.jsx("span", { className: "truncate text-sm font-semibold", children: inspect.manifest.name }),
              /* @__PURE__ */ jsxRuntimeExports.jsxs(Badge, { variant: "secondary", className: "font-normal", children: [
                "v",
                plugin.version
              ] }),
              /* @__PURE__ */ jsxRuntimeExports.jsx("span", { className: "text-muted-foreground", children: "→" }),
              /* @__PURE__ */ jsxRuntimeExports.jsxs(Badge, { variant: "secondary", className: "font-normal text-primary", children: [
                "v",
                ver || "?"
              ] })
            ] }),
            /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "mt-0.5 truncate font-mono text-[11px] text-muted-foreground", children: [
              inspect.manifest.id,
              " · ",
              inspect.fileCount,
              " 个文件 · ",
              fmtSize(inspect.size)
            ] })
          ] }),
          /* @__PURE__ */ jsxRuntimeExports.jsx(Button, { variant: "ghost", size: "sm", className: "h-7 shrink-0 px-2 text-xs text-muted-foreground", disabled: !!busy, onClick: () => {
            setInspect(null);
            setErr("");
          }, children: "重选" })
        ] }),
        !idOk && /* @__PURE__ */ jsxRuntimeExports.jsxs(Alert, { variant: "destructive", children: [
          /* @__PURE__ */ jsxRuntimeExports.jsx(TriangleExclamationPoint, {}),
          /* @__PURE__ */ jsxRuntimeExports.jsxs("span", { children: [
            "新版本的插件 id 必须与原插件一致（",
            plugin.pluginKey,
            "），当前包是 ",
            inspect.manifest.id,
            "。"
          ] })
        ] }),
        /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "grid gap-1.5", children: [
          /* @__PURE__ */ jsxRuntimeExports.jsx(Label, { htmlFor: "ver-num", children: "新版本号（必填）" }),
          /* @__PURE__ */ jsxRuntimeExports.jsx(Input, { id: "ver-num", value: version, maxLength: 32, placeholder: "大于 v" + plugin.version + "，如 1.1.0", onChange: (e) => setVersion(e.target.value) }),
          !verFormatOk ? /* @__PURE__ */ jsxRuntimeExports.jsx("p", { className: "text-[11.5px] text-destructive", children: "请填写版本号，形如 1.1.0（可带 -beta.1 这类后缀）。" }) : cmp <= 0 ? /* @__PURE__ */ jsxRuntimeExports.jsxs("p", { className: "text-[11.5px] text-destructive", children: [
            "新版本号必须大于当前版本 v",
            plugin.version,
            "（填的是 v",
            ver,
            "）。"
          ] }) : /* @__PURE__ */ jsxRuntimeExports.jsxs("p", { className: "text-[11.5px] text-muted-foreground", children: [
            "v",
            plugin.version,
            " → v",
            ver
          ] })
        ] }),
        /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "grid gap-1.5", children: [
          /* @__PURE__ */ jsxRuntimeExports.jsx(Label, { htmlFor: "ver-log", children: "更新内容介绍（必填）" }),
          /* @__PURE__ */ jsxRuntimeExports.jsx(
            Textarea,
            {
              id: "ver-log",
              rows: 4,
              className: "min-h-[96px]",
              value: changelog,
              placeholder: "这次更新改了什么？\n例如：\n- 新增：按元件前缀过滤\n- 修复：空板时统计报错",
              onChange: (e) => setChangelog(e.target.value)
            }
          ),
          /* @__PURE__ */ jsxRuntimeExports.jsxs("p", { className: "text-[11.5px] text-muted-foreground", children: [
            "会记录在该版本的版本历史里，显示在插件详情的「更新日志」中（最多 4000 字）。",
            !hasChangelog && /* @__PURE__ */ jsxRuntimeExports.jsx("span", { className: "text-destructive", children: " 请填写更新内容介绍后再发布。" })
          ] })
        ] })
      ] })
    ] }),
    err && /* @__PURE__ */ jsxRuntimeExports.jsxs(Alert, { variant: "destructive", children: [
      /* @__PURE__ */ jsxRuntimeExports.jsx(TriangleExclamationPoint, {}),
      /* @__PURE__ */ jsxRuntimeExports.jsx("span", { children: err })
    ] }),
    /* @__PURE__ */ jsxRuntimeExports.jsxs(DialogFooter, { children: [
      /* @__PURE__ */ jsxRuntimeExports.jsx(Button, { variant: "outline", disabled: !!busy, onClick: onClose, children: "取消" }),
      /* @__PURE__ */ jsxRuntimeExports.jsxs(Button, { disabled: !canPublish, onClick: () => void publish(), children: [
        busy === "publish" ? /* @__PURE__ */ jsxRuntimeExports.jsx(LoaderCircle, { className: "h-3.5 w-3.5 animate-spin" }) : /* @__PURE__ */ jsxRuntimeExports.jsx(Rocket, { className: "h-3.5 w-3.5" }),
        "发布 v",
        ver || "新版本",
        " 并安装"
      ] })
    ] })
  ] }) });
}
function PluginDetailView({
  id,
  from,
  inst,
  busy,
  reloadKey,
  onBack,
  onInstall,
  onRemove,
  onEdit,
  onPublishVersion
}) {
  const [detail, setDetail] = reactExports.useState(null);
  const [loading, setLoading] = reactExports.useState(true);
  const [err, setErr] = reactExports.useState("");
  reactExports.useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setErr("");
    window.minihub.plugins.detail(id).then((d) => {
      if (!cancelled) setDetail(d);
    }).catch((e) => {
      if (!cancelled) setErr(errText$1(e));
    }).finally(() => {
      if (!cancelled) setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [id, reloadKey]);
  const backLabel = from === "mine" ? "返回我的插件" : from === "dev" ? "返回已上传市场" : "返回插件市场";
  const back = /* @__PURE__ */ jsxRuntimeExports.jsxs(Button, { variant: "ghost", size: "sm", className: "mb-3 w-fit gap-1.5 px-2 text-xs text-muted-foreground", onClick: onBack, children: [
    /* @__PURE__ */ jsxRuntimeExports.jsx(ArrowLeft, { className: "h-3.5 w-3.5" }),
    backLabel
  ] });
  if (loading && !detail) return /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { children: [
    back,
    /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "py-12 text-center text-xs text-muted-foreground", children: "加载插件详情…" })
  ] });
  if (err || !detail) {
    return /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { children: [
      back,
      /* @__PURE__ */ jsxRuntimeExports.jsxs(Alert, { variant: "destructive", children: [
        /* @__PURE__ */ jsxRuntimeExports.jsx(TriangleExclamationPoint, {}),
        /* @__PURE__ */ jsxRuntimeExports.jsx("span", { children: err || "插件不存在" })
      ] })
    ] });
  }
  const missing = needsDownload(detail, inst);
  const versions = detail.versions ?? [];
  return /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { children: [
    back,
    /* @__PURE__ */ jsxRuntimeExports.jsxs(Card, { className: "p-5", children: [
      /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "flex flex-wrap items-start gap-4", children: [
        /* @__PURE__ */ jsxRuntimeExports.jsx(PluginIcon, { icon: detail.iconDataUrl, name: detail.name, size: 60, missing }),
        /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "min-w-0 flex-1", children: [
          /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "flex flex-wrap items-center gap-2", children: [
            /* @__PURE__ */ jsxRuntimeExports.jsx("h2", { className: "text-lg font-semibold", children: detail.name }),
            /* @__PURE__ */ jsxRuntimeExports.jsxs(Badge, { variant: "secondary", className: "font-normal", children: [
              "v",
              detail.version
            ] }),
            /* @__PURE__ */ jsxRuntimeExports.jsx(Badge, { variant: "secondary", className: "font-normal", children: categoryLabel(detail.category) }),
            detail.mine && /* @__PURE__ */ jsxRuntimeExports.jsx(Badge, { variant: "secondary", className: "font-normal", children: "我的" }),
            detail.visibility === "private" && /* @__PURE__ */ jsxRuntimeExports.jsxs(Badge, { variant: "secondary", className: "gap-1 font-normal text-muted-foreground", children: [
              /* @__PURE__ */ jsxRuntimeExports.jsx(Lock, { className: "h-3 w-3" }),
              "仅自己使用 · 不上传市场"
            ] })
          ] }),
          /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "mt-1 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground", children: [
            /* @__PURE__ */ jsxRuntimeExports.jsxs("span", { children: [
              "作者 ",
              detail.author || "匿名"
            ] }),
            /* @__PURE__ */ jsxRuntimeExports.jsx("span", { className: "font-mono", children: detail.pluginKey }),
            /* @__PURE__ */ jsxRuntimeExports.jsxs("span", { className: "flex items-center gap-1", children: [
              /* @__PURE__ */ jsxRuntimeExports.jsx(Download, { className: "h-3.5 w-3.5" }),
              detail.downloads,
              " 次下载"
            ] }),
            /* @__PURE__ */ jsxRuntimeExports.jsxs("span", { children: [
              "更新于 ",
              fmtDate$2(detail.updatedAt)
            ] }),
            /* @__PURE__ */ jsxRuntimeExports.jsxs("span", { children: [
              "安装包 ",
              fmtSize(detail.zipSize)
            ] })
          ] }),
          detail.description && /* @__PURE__ */ jsxRuntimeExports.jsx("p", { className: "mt-2.5 whitespace-pre-wrap text-[13px] leading-relaxed", children: detail.description }),
          /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "mt-2 flex flex-wrap gap-1.5", children: detail.tags.map((t) => /* @__PURE__ */ jsxRuntimeExports.jsx(Badge, { variant: "secondary", className: "font-normal text-primary", children: t }, t)) })
        ] }),
        /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "flex shrink-0 flex-col items-end gap-2", children: [
          !inst ? /* @__PURE__ */ jsxRuntimeExports.jsxs(Button, { disabled: busy, onClick: () => onInstall(detail), children: [
            busy ? /* @__PURE__ */ jsxRuntimeExports.jsx(LoaderCircle, { className: "h-3.5 w-3.5 animate-spin" }) : /* @__PURE__ */ jsxRuntimeExports.jsx(Download, { className: "h-3.5 w-3.5" }),
            missing ? "下载到本机" : "安装"
          ] }) : inst.version === detail.version ? /* @__PURE__ */ jsxRuntimeExports.jsxs(Button, { variant: "secondary", disabled: true, children: [
            /* @__PURE__ */ jsxRuntimeExports.jsx(Check, { className: "h-3.5 w-3.5" }),
            "已安装 v",
            inst.version
          ] }) : /* @__PURE__ */ jsxRuntimeExports.jsxs(Button, { disabled: busy, onClick: () => onInstall(detail), children: [
            busy ? /* @__PURE__ */ jsxRuntimeExports.jsx(LoaderCircle, { className: "h-3.5 w-3.5 animate-spin" }) : /* @__PURE__ */ jsxRuntimeExports.jsx(RefreshCw, { className: "h-3.5 w-3.5" }),
            "更新到 v",
            detail.version
          ] }),
          detail.mine && onEdit && /* @__PURE__ */ jsxRuntimeExports.jsxs(Button, { variant: "outline", size: "sm", className: "h-7 gap-1 px-2.5 text-xs", onClick: () => onEdit(detail), children: [
            /* @__PURE__ */ jsxRuntimeExports.jsx(Pencil, { className: "h-3.5 w-3.5" }),
            "修改介绍"
          ] }),
          detail.mine && onPublishVersion && /* @__PURE__ */ jsxRuntimeExports.jsxs(Button, { variant: "outline", size: "sm", className: "h-7 gap-1 px-2.5 text-xs", onClick: () => onPublishVersion(detail), children: [
            /* @__PURE__ */ jsxRuntimeExports.jsx(Rocket, { className: "h-3.5 w-3.5" }),
            "发布新版本"
          ] }),
          detail.mine && onRemove && /* @__PURE__ */ jsxRuntimeExports.jsxs(Button, { variant: "ghost", size: "sm", className: "h-7 gap-1 px-2 text-xs text-muted-foreground hover:text-destructive", onClick: () => onRemove(detail), children: [
            /* @__PURE__ */ jsxRuntimeExports.jsx(Trash, { className: "h-3.5 w-3.5" }),
            "删除（撤回）"
          ] })
        ] })
      ] }),
      missing && /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "mt-4 flex items-center gap-2 rounded-lg border border-primary/40 bg-[color:var(--accent-soft)] px-3 py-2 text-xs text-foreground", children: [
        /* @__PURE__ */ jsxRuntimeExports.jsx(Download, { className: "h-4 w-4 text-primary" }),
        /* @__PURE__ */ jsxRuntimeExports.jsx("span", { children: inst ? "本机安装的版本（v" + inst.version + "）与云端不一致，点击右上角按钮更新到 v" + detail.version + "。" : "检测到该插件已保存在你的云端账号，但本机还没有安装——点击右上角「下载到本机」即可安装。" })
      ] }),
      detail.readme && /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "mt-5 border-t border-border pt-4", children: [
        /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "mb-2 flex items-center gap-1.5 text-xs font-medium text-muted-foreground", children: [
          /* @__PURE__ */ jsxRuntimeExports.jsx(FileText, { className: "h-3.5 w-3.5" }),
          "使用说明"
        ] }),
        /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "whitespace-pre-wrap break-words rounded-lg border border-border bg-[var(--bg-panel)] p-3 text-[12.5px] leading-relaxed text-foreground", children: detail.readme })
      ] }),
      versions.length > 0 && /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "mt-5 border-t border-border pt-4", children: [
        /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "mb-2 flex items-center gap-1.5 text-xs font-medium text-muted-foreground", children: [
          /* @__PURE__ */ jsxRuntimeExports.jsx(RotateCcwClock, { className: "h-3.5 w-3.5" }),
          "更新日志（",
          versions.length,
          " 个版本）"
        ] }),
        /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "flex flex-col gap-2", children: versions.map((v, i) => /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "rounded-lg border border-border px-3 py-2", children: [
          /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "flex flex-wrap items-center gap-2 text-xs", children: [
            /* @__PURE__ */ jsxRuntimeExports.jsxs(Badge, { variant: "secondary", className: "font-normal", children: [
              "v",
              v.version
            ] }),
            i === 0 && /* @__PURE__ */ jsxRuntimeExports.jsx(Badge, { variant: "secondary", className: "font-normal text-primary", children: "当前版本" }),
            /* @__PURE__ */ jsxRuntimeExports.jsx("span", { className: "text-muted-foreground", children: fmtDate$2(v.createdAt) }),
            /* @__PURE__ */ jsxRuntimeExports.jsxs("span", { className: "text-muted-foreground", children: [
              "· ",
              fmtSize(v.zipSize)
            ] })
          ] }),
          v.changelog ? /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "mt-1.5 whitespace-pre-wrap break-words text-[12.5px] leading-relaxed", children: v.changelog }) : /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "mt-1.5 text-[12px] text-muted-foreground", children: "（没有填写更新说明）" })
        ] }, v.version + "-" + i)) })
      ] }),
      detail.manifest && /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "mt-5 border-t border-border pt-4", children: [
        /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "mb-2 flex items-center gap-1.5 text-xs font-medium text-muted-foreground", children: [
          /* @__PURE__ */ jsxRuntimeExports.jsx(CodeXml, { className: "h-3.5 w-3.5" }),
          "插件清单"
        ] }),
        /* @__PURE__ */ jsxRuntimeExports.jsx("pre", { className: "overflow-x-auto rounded-lg border border-border bg-[var(--bg-panel)] p-3 font-mono text-[11px] leading-relaxed text-muted-foreground", children: JSON.stringify(detail.manifest, null, 2) })
      ] })
    ] })
  ] });
}
function PluginsView({ onOpenStudio, onCloudMissingChange, refreshToken = 0 }) {
  const [tab, setTab] = reactExports.useState("market");
  const [market, setMarket] = reactExports.useState([]);
  const [mine, setMine] = reactExports.useState([]);
  const [installed, setInstalled] = reactExports.useState([]);
  const [loading, setLoading] = reactExports.useState(true);
  const [error, setError] = reactExports.useState("");
  const [notice, setNotice] = reactExports.useState("");
  const [q, setQ] = reactExports.useState("");
  const [category, setCategory] = reactExports.useState("all");
  const [sort, setSort] = reactExports.useState("updated");
  const [busyKey, setBusyKey] = reactExports.useState(null);
  const [detail, setDetail] = reactExports.useState(null);
  const [detailReload, setDetailReload] = reactExports.useState(0);
  const [uploadOpen, setUploadOpen] = reactExports.useState(false);
  const [editTarget, setEditTarget] = reactExports.useState(null);
  const [versionTarget, setVersionTarget] = reactExports.useState(null);
  const [uninstallTarget, setUninstallTarget] = reactExports.useState(null);
  const [removeTarget, setRemoveTarget] = reactExports.useState(null);
  const [cmdResults, setCmdResults] = reactExports.useState({});
  const runtime = reactExports.useSyncExternalStore(subscribePlugins, getPluginsSnapshot);
  const refresh = reactExports.useCallback(async () => {
    setLoading(true);
    const [m, mineR, inst] = await Promise.allSettled([
      window.minihub.plugins.market(),
      window.minihub.plugins.mine(),
      window.minihub.plugins.installed()
    ]);
    if (inst.status === "fulfilled") setInstalled(inst.value);
    if (mineR.status === "fulfilled") setMine(mineR.value.plugins ?? []);
    if (m.status === "fulfilled") {
      setMarket(m.value.plugins ?? []);
      setError("");
    } else {
      setError(errText$1(m.reason));
    }
    setLoading(false);
  }, []);
  reactExports.useEffect(() => {
    void refresh();
  }, [refresh, refreshToken]);
  reactExports.useEffect(() => {
    let cancelled = false;
    window.minihub.plugins.installed().then((list) => {
      if (!cancelled) setInstalled(list);
    }).catch(() => {
    });
    return () => {
      cancelled = true;
    };
  }, [runtime]);
  const installedMap = reactExports.useMemo(() => new Map(installed.map((i) => [i.id, i])), [installed]);
  const runtimeMap = reactExports.useMemo(() => new Map(runtime.map((r) => [r.info.id, r])), [runtime]);
  const marketMine = reactExports.useMemo(() => mine.filter((p) => p.visibility === "public"), [mine]);
  const missing = reactExports.useMemo(() => mine.filter((p) => needsDownload(p, installedMap.get(p.pluginKey))), [mine, installedMap]);
  reactExports.useEffect(() => {
    onCloudMissingChange?.(missing.length);
  }, [missing.length, onCloudMissingChange]);
  const categories = reactExports.useMemo(() => {
    const set = /* @__PURE__ */ new Set();
    for (const p of market) if (p.category) set.add(p.category);
    return [...set];
  }, [market]);
  const filtered = reactExports.useMemo(() => {
    const kw = q.trim().toLowerCase();
    let list = market.filter((p) => {
      if (category !== "all" && p.category !== category) return false;
      if (!kw) return true;
      return (p.name + " " + p.description + " " + p.author + " " + p.tags.join(" ") + " " + p.pluginKey).toLowerCase().includes(kw);
    });
    if (sort === "downloads") list = [...list].sort((a, b) => b.downloads - a.downloads);
    else if (sort === "name") list = [...list].sort((a, b) => a.name.localeCompare(b.name, "zh-CN"));
    else list = [...list].sort((a, b) => b.updatedAt - a.updatedAt);
    return list;
  }, [market, q, category, sort]);
  const doDownload = async (p) => {
    setBusyKey("p-" + p.id);
    setError("");
    setNotice("");
    try {
      const info = await window.minihub.plugins.download(p.id);
      await reloadPlugins();
      setInstalled((prev) => [info, ...prev.filter((x) => x.id !== info.id)]);
      setMarket((prev) => prev.map((x) => x.id === p.id ? { ...x, downloads: (x.downloads || 0) + 1 } : x));
      setMine((prev) => prev.map((x) => x.id === p.id ? { ...x, downloads: (x.downloads || 0) + 1 } : x));
      const hasPanel = getPluginsSnapshot().some((r) => r.info.id === info.id && (r.panels || []).length > 0);
      setNotice("已安装 " + info.manifest.name + " v" + info.version + " 到本机" + (hasPanel ? "，可到左侧「外观」页直接使用" : ""));
      return true;
    } catch (e) {
      setError(errText$1(e));
      return false;
    } finally {
      setBusyKey(null);
    }
  };
  const downloadAllMissing = async () => {
    let ok2 = 0;
    for (const p of missing) {
      const done = await doDownload(p);
      if (done) ok2++;
    }
    if (ok2 > 0) setNotice("已下载并安装 " + ok2 + " 个云端插件");
  };
  const toggleEnabled = async (info, enabled) => {
    setError("");
    try {
      await window.minihub.plugins.setEnabled(info.id, enabled);
      setInstalled((prev) => prev.map((x) => x.id === info.id ? { ...x, enabled } : x));
      await reloadPlugins();
    } catch (e) {
      setError(errText$1(e));
    }
  };
  const confirmUninstall = async () => {
    const t = uninstallTarget;
    setUninstallTarget(null);
    if (!t) return;
    try {
      await window.minihub.plugins.uninstall(t.id);
      await reloadPlugins();
      setInstalled((prev) => prev.filter((x) => x.id !== t.id));
      setNotice("已卸载 " + t.manifest.name + "（云端记录不受影响，可随时重新下载）");
    } catch (e) {
      setError(errText$1(e));
    }
  };
  const confirmRemoveCloud = async () => {
    const t = removeTarget;
    setRemoveTarget(null);
    if (!t) return;
    setError("");
    try {
      await window.minihub.plugins.removeCloud(t.id);
      setMine((prev) => prev.filter((x) => x.id !== t.id));
      setMarket((prev) => prev.filter((x) => x.id !== t.id));
      if (detail && detail.id === t.id) setDetail(null);
      setNotice("已删除云端插件「" + t.name + "」" + (t.visibility === "public" ? "并从插件市场撤回" : ""));
    } catch (e) {
      setError(errText$1(e));
    }
  };
  const runCommand = async (pluginId, commandId) => {
    const key = pluginId + ":" + commandId;
    const r = await runPluginCommand(pluginId, commandId);
    setCmdResults((prev) => ({ ...prev, [key]: r }));
  };
  const handleUploadDone = (msg) => {
    setUploadOpen(false);
    setNotice(msg);
    void reloadPlugins();
    void refresh();
  };
  const handleEditDone = (p, fallbackName) => {
    setEditTarget(null);
    setNotice("已保存插件介绍：" + (p?.name || fallbackName || ""));
    void refresh();
    setDetailReload((k) => k + 1);
  };
  const handleVersionDone = (msg) => {
    setVersionTarget(null);
    setNotice(msg);
    void refresh();
    setDetailReload((k) => k + 1);
  };
  const tabBtn = (key, icon, label, count, extra) => /* @__PURE__ */ jsxRuntimeExports.jsxs(Button, { size: "sm", variant: tab === key ? "default" : "ghost", className: "h-7 gap-1.5 px-3 text-xs", onClick: () => setTab(key), children: [
    icon,
    label,
    /* @__PURE__ */ jsxRuntimeExports.jsx("span", { className: "opacity-70", children: count }),
    extra
  ] });
  if (detail) {
    const detailBusy = busyKey === "p-" + detail.id;
    const known = market.find((p) => p.id === detail.id) || mine.find((p) => p.id === detail.id);
    const inst = known ? installedMap.get(known.pluginKey) : void 0;
    return /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { children: [
      notice && /* @__PURE__ */ jsxRuntimeExports.jsx(Alert, { className: "mb-3 cursor-pointer", onClick: () => setNotice(""), children: /* @__PURE__ */ jsxRuntimeExports.jsx("span", { children: notice }) }),
      error && /* @__PURE__ */ jsxRuntimeExports.jsxs(Alert, { variant: "destructive", className: "mb-3 cursor-pointer", onClick: () => setError(""), children: [
        /* @__PURE__ */ jsxRuntimeExports.jsx(TriangleExclamationPoint, {}),
        /* @__PURE__ */ jsxRuntimeExports.jsx("span", { children: error })
      ] }),
      /* @__PURE__ */ jsxRuntimeExports.jsx(
        PluginDetailView,
        {
          id: detail.id,
          from: detail.from,
          inst,
          busy: detailBusy,
          reloadKey: detailReload,
          onBack: () => setDetail(null),
          onInstall: async (p) => {
            const done = await doDownload(p);
            if (done) {
              setDetailReload((k) => k + 1);
              void refresh();
            }
          },
          onRemove: detail.from !== "market" && known ? () => setRemoveTarget(known) : void 0,
          onEdit: (p) => setEditTarget(p),
          onPublishVersion: (p) => setVersionTarget(p)
        }
      ),
      /* @__PURE__ */ jsxRuntimeExports.jsx(
        ConfirmDialog,
        {
          open: !!removeTarget,
          onOpenChange: (o) => {
            if (!o) setRemoveTarget(null);
          },
          title: "删除云端插件",
          description: "确定删除「" + (removeTarget?.name ?? "") + "」？" + (removeTarget?.visibility === "public" ? "它会从插件市场撤回，" : "") + "服务器上保存的源码会被删除，本机已安装的副本不受影响。",
          confirmText: "删除",
          destructive: true,
          onConfirm: () => void confirmRemoveCloud()
        }
      ),
      editTarget && /* @__PURE__ */ jsxRuntimeExports.jsx(EditIntroDialog, { pluginId: editTarget.id, onClose: () => setEditTarget(null), onDone: (p) => handleEditDone(p, editTarget.name) }),
      versionTarget && /* @__PURE__ */ jsxRuntimeExports.jsx(PublishVersionDialog, { plugin: versionTarget, onClose: () => setVersionTarget(null), onDone: handleVersionDone })
    ] });
  }
  return /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { children: [
    /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "mb-4 flex flex-wrap items-center gap-3", children: [
      /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { children: [
        /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "flex items-center gap-2 text-base font-semibold", children: [
          /* @__PURE__ */ jsxRuntimeExports.jsx(Puzzle, { className: "h-4 w-4 text-primary" }),
          "插件生态"
        ] }),
        /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "mt-0.5 text-xs text-muted-foreground", children: "安装插件扩展 Agent 工具与命令；也可以让 Agent 帮你开发插件，上传到插件市场或仅自己使用" })
      ] }),
      /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "flex-1" }),
      /* @__PURE__ */ jsxRuntimeExports.jsxs(Button, { size: "sm", variant: "outline", onClick: () => setUploadOpen(true), children: [
        /* @__PURE__ */ jsxRuntimeExports.jsx(Upload, {}),
        "上传插件 ZIP"
      ] }),
      /* @__PURE__ */ jsxRuntimeExports.jsxs(Button, { size: "sm", onClick: onOpenStudio, children: [
        /* @__PURE__ */ jsxRuntimeExports.jsx(Sparkles, {}),
        "Agent 开发插件"
      ] })
    ] }),
    notice && /* @__PURE__ */ jsxRuntimeExports.jsx(Alert, { className: "mb-3 cursor-pointer", onClick: () => setNotice(""), children: /* @__PURE__ */ jsxRuntimeExports.jsx("span", { children: notice }) }),
    error && /* @__PURE__ */ jsxRuntimeExports.jsxs(Alert, { variant: "destructive", className: "mb-3 cursor-pointer", onClick: () => setError(""), children: [
      /* @__PURE__ */ jsxRuntimeExports.jsx(TriangleExclamationPoint, {}),
      /* @__PURE__ */ jsxRuntimeExports.jsx("span", { children: error })
    ] }),
    /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "mb-4 flex flex-wrap items-center gap-2", children: [
      /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "flex flex-wrap items-center gap-0.5 rounded-lg border border-border bg-card p-0.5", children: [
        tabBtn("market", /* @__PURE__ */ jsxRuntimeExports.jsx(Puzzle, { className: "h-3.5 w-3.5" }), "插件市场", market.length),
        tabBtn("installed", /* @__PURE__ */ jsxRuntimeExports.jsx(Check, { className: "h-3.5 w-3.5" }), "已安装", installed.length),
        tabBtn("mine", /* @__PURE__ */ jsxRuntimeExports.jsx(Lock, { className: "h-3.5 w-3.5" }), "我的插件", mine.length, missing.length > 0 ? /* @__PURE__ */ jsxRuntimeExports.jsx("span", { className: "ml-0.5 inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-primary px-1 text-[10px] font-semibold text-primary-foreground", title: "云端有 " + missing.length + " 个插件尚未安装到本机", children: missing.length }) : void 0),
        tabBtn("dev", /* @__PURE__ */ jsxRuntimeExports.jsx(Globe, { className: "h-3.5 w-3.5" }), "已上传市场", marketMine.length)
      ] }),
      /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "flex-1" }),
      tab === "market" && /* @__PURE__ */ jsxRuntimeExports.jsxs(jsxRuntimeExports.Fragment, { children: [
        /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "relative w-56", children: [
          /* @__PURE__ */ jsxRuntimeExports.jsx(Search, { className: "pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" }),
          /* @__PURE__ */ jsxRuntimeExports.jsx(Input, { className: "h-8 pl-8 text-xs", placeholder: "搜索插件 / 作者 / 标签", value: q, onChange: (e) => setQ(e.target.value) })
        ] }),
        /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "flex items-center gap-0.5 rounded-lg border border-border bg-card p-0.5", children: [["updated", "最近更新"], ["downloads", "最热"], ["name", "名称"]].map(([k, label]) => /* @__PURE__ */ jsxRuntimeExports.jsx(Button, { size: "sm", variant: sort === k ? "default" : "ghost", className: "h-7 px-2.5 text-xs", onClick: () => setSort(k), children: label }, k)) })
      ] }),
      (tab === "installed" || tab === "dev" || tab === "mine") && /* @__PURE__ */ jsxRuntimeExports.jsxs(Button, { size: "sm", variant: "ghost", className: "h-7 text-xs text-muted-foreground", onClick: () => void refresh(), children: [
        /* @__PURE__ */ jsxRuntimeExports.jsx(RefreshCw, { className: cn("h-3.5 w-3.5", loading && "animate-spin") }),
        "刷新"
      ] })
    ] }),
    tab === "market" && /* @__PURE__ */ jsxRuntimeExports.jsxs(jsxRuntimeExports.Fragment, { children: [
      categories.length > 0 && /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "mb-4 flex flex-wrap items-center gap-1.5", children: [
        /* @__PURE__ */ jsxRuntimeExports.jsx(Button, { size: "sm", variant: category === "all" ? "default" : "outline", className: "h-7 px-2.5 text-xs", onClick: () => setCategory("all"), children: "全部" }),
        categories.map((c) => /* @__PURE__ */ jsxRuntimeExports.jsx(Button, { size: "sm", variant: category === c ? "default" : "outline", className: "h-7 px-2.5 text-xs", onClick: () => setCategory(c), children: categoryLabel(c) }, c))
      ] }),
      loading && market.length === 0 ? /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "py-10 text-center text-xs text-muted-foreground", children: "加载插件市场…" }) : filtered.length === 0 ? /* @__PURE__ */ jsxRuntimeExports.jsxs(Card, { className: "flex flex-col items-center gap-2 border-dashed border-border bg-transparent px-6 py-14 text-center", children: [
        /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "grid h-12 w-12 place-items-center rounded-xl bg-[color:var(--accent-soft)] text-primary", children: /* @__PURE__ */ jsxRuntimeExports.jsx(Puzzle, { className: "h-6 w-6" }) }),
        /* @__PURE__ */ jsxRuntimeExports.jsx("p", { className: "text-sm font-medium", children: market.length === 0 ? "插件市场还没有插件" : "没有匹配的插件" }),
        /* @__PURE__ */ jsxRuntimeExports.jsx("p", { className: "max-w-md text-xs leading-relaxed text-muted-foreground", children: market.length === 0 ? "点右上角「Agent 开发插件」让 Agent 帮你写一个，或「上传插件 ZIP」发布已有插件。" : "换个关键词或分类试试。" })
      ] }) : /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "grid grid-cols-[repeat(auto-fill,minmax(290px,1fr))] gap-4", children: filtered.map((p) => {
        const inst = installedMap.get(p.pluginKey);
        return /* @__PURE__ */ jsxRuntimeExports.jsx(
          PluginCard,
          {
            p,
            inst,
            busy: busyKey === "p-" + p.id,
            highlightMissing: p.mine && !inst,
            onOpen: () => setDetail({ id: p.id, from: "market" }),
            onInstall: () => void doDownload(p),
            onRemove: p.mine ? () => setRemoveTarget(p) : void 0
          },
          p.id
        );
      }) })
    ] }),
    tab === "installed" && /* @__PURE__ */ jsxRuntimeExports.jsx(jsxRuntimeExports.Fragment, { children: installed.length === 0 ? /* @__PURE__ */ jsxRuntimeExports.jsxs(Card, { className: "flex flex-col items-center gap-2 border-dashed border-border bg-transparent px-6 py-14 text-center", children: [
      /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "grid h-12 w-12 place-items-center rounded-xl bg-[color:var(--accent-soft)] text-primary", children: /* @__PURE__ */ jsxRuntimeExports.jsx(Puzzle, { className: "h-6 w-6" }) }),
      /* @__PURE__ */ jsxRuntimeExports.jsx("p", { className: "text-sm font-medium", children: "还没有安装插件" }),
      /* @__PURE__ */ jsxRuntimeExports.jsx("p", { className: "max-w-md text-xs leading-relaxed text-muted-foreground", children: "到「插件市场」挑一个安装，或者用「Agent 开发插件」创造你自己的插件。" }),
      /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "mt-2 flex gap-2", children: [
        /* @__PURE__ */ jsxRuntimeExports.jsx(Button, { size: "sm", variant: "outline", onClick: () => setTab("market"), children: "去插件市场" }),
        /* @__PURE__ */ jsxRuntimeExports.jsxs(Button, { size: "sm", onClick: onOpenStudio, children: [
          /* @__PURE__ */ jsxRuntimeExports.jsx(Sparkles, {}),
          "Agent 开发插件"
        ] })
      ] })
    ] }) : /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "flex flex-col gap-3", children: installed.map((info) => {
      const rt = runtimeMap.get(info.id);
      const cmds = rt?.commands ?? [];
      return /* @__PURE__ */ jsxRuntimeExports.jsxs(Card, { className: "p-4", children: [
        /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "flex flex-wrap items-start gap-3", children: [
          /* @__PURE__ */ jsxRuntimeExports.jsx(PluginIcon, { icon: null, name: info.manifest.name, size: 44 }),
          /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "min-w-0 flex-1", children: [
            /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "flex flex-wrap items-center gap-1.5", children: [
              /* @__PURE__ */ jsxRuntimeExports.jsx("span", { className: "truncate text-sm font-semibold", children: info.manifest.name }),
              /* @__PURE__ */ jsxRuntimeExports.jsxs(Badge, { variant: "secondary", className: "font-normal", children: [
                "v",
                info.version
              ] }),
              /* @__PURE__ */ jsxRuntimeExports.jsx(Badge, { variant: "secondary", className: "font-normal text-muted-foreground", children: SOURCE_LABEL[info.source] || info.source }),
              /* @__PURE__ */ jsxRuntimeExports.jsx(Badge, { variant: "secondary", className: "font-normal text-muted-foreground", children: categoryLabel(info.manifest.category || "other") }),
              !info.enabled && /* @__PURE__ */ jsxRuntimeExports.jsx(Badge, { variant: "secondary", className: "font-normal text-muted-foreground", children: "已停用" })
            ] }),
            /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "mt-0.5 font-mono text-[11px] text-muted-foreground", children: [
              info.id,
              " · 安装于 ",
              fmtDate$2(info.installedAt)
            ] }),
            info.manifest.description && /* @__PURE__ */ jsxRuntimeExports.jsx("p", { className: "mt-1.5 text-xs leading-relaxed text-muted-foreground", children: info.manifest.description })
          ] }),
          /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "flex shrink-0 items-center gap-2", children: [
            /* @__PURE__ */ jsxRuntimeExports.jsx(Switch, { checked: info.enabled, onCheckedChange: (v) => void toggleEnabled(info, v), "aria-label": "启用插件", title: info.enabled ? "点击停用" : "点击启用" }),
            /* @__PURE__ */ jsxRuntimeExports.jsx(Button, { size: "sm", variant: "ghost", className: "h-7 w-7 p-0 text-muted-foreground hover:text-destructive", title: "卸载", onClick: () => setUninstallTarget(info), children: /* @__PURE__ */ jsxRuntimeExports.jsx(Trash, { className: "h-3.5 w-3.5" }) })
          ] })
        ] }),
        info.enabled && rt?.error && /* @__PURE__ */ jsxRuntimeExports.jsxs(Alert, { variant: "destructive", className: "mt-3", children: [
          /* @__PURE__ */ jsxRuntimeExports.jsx(TriangleExclamationPoint, {}),
          /* @__PURE__ */ jsxRuntimeExports.jsxs("span", { children: [
            "插件加载失败：",
            rt.error
          ] })
        ] }),
        info.enabled && /* @__PURE__ */ jsxRuntimeExports.jsx(PluginPanels, { pluginId: info.id, className: "mt-3" }),
        info.enabled && rt && rt.panels.some((p) => p.placement !== "appearance") && /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "mt-3 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground", children: [
          /* @__PURE__ */ jsxRuntimeExports.jsx(Puzzle, { className: "h-3.5 w-3.5" }),
          "插件按钮：",
          rt.panels.filter((p) => p.placement !== "appearance").map((p) => /* @__PURE__ */ jsxRuntimeExports.jsxs(Badge, { variant: "secondary", className: "font-normal text-primary", title: p.title + (p.description ? "：" + p.description : "") + "（默认位置：" + (PANEL_PLACEMENT_LABELS[p.placement] || p.placement) + "，可在按钮弹窗里改）", children: [
            p.button,
            /* @__PURE__ */ jsxRuntimeExports.jsxs("span", { className: "ml-1 font-normal text-muted-foreground", children: [
              "· ",
              PANEL_PLACEMENT_LABELS[p.placement] || p.placement
            ] })
          ] }, p.id))
        ] }),
        info.enabled && rt && /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "mt-3 flex flex-col gap-2 border-t border-border pt-3", children: [
          rt.tools.length > 0 && /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { children: [
            /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "mb-1.5 flex items-center gap-1.5 text-xs font-medium text-muted-foreground", children: [
              /* @__PURE__ */ jsxRuntimeExports.jsx(Wrench, { className: "h-3.5 w-3.5" }),
              "注册的 Agent 工具（",
              rt.tools.length,
              "）"
            ] }),
            /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "flex flex-col gap-1.5", children: rt.tools.map((t) => /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "flex flex-wrap items-baseline gap-x-2 rounded-md bg-[color:var(--chip-bg)] px-2.5 py-1.5 text-xs", children: [
              /* @__PURE__ */ jsxRuntimeExports.jsx("code", { className: "font-mono font-medium text-foreground", children: t.name }),
              t.readOnly && /* @__PURE__ */ jsxRuntimeExports.jsx(Badge, { variant: "secondary", className: "h-4 px-1.5 text-[10px] font-normal text-muted-foreground", children: "只读" }),
              /* @__PURE__ */ jsxRuntimeExports.jsx("span", { className: "min-w-0 flex-1 text-muted-foreground", children: t.description })
            ] }, t.name)) })
          ] }),
          cmds.length > 0 && /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { children: [
            /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "mb-1.5 flex items-center gap-1.5 text-xs font-medium text-muted-foreground", children: [
              /* @__PURE__ */ jsxRuntimeExports.jsx(Play, { className: "h-3.5 w-3.5" }),
              "插件命令（",
              cmds.length,
              "）"
            ] }),
            /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "flex flex-col gap-1.5", children: cmds.map((c) => {
              const key = info.id + ":" + c.id;
              const res = cmdResults[key];
              return /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "rounded-md bg-[color:var(--chip-bg)] px-2.5 py-1.5", children: [
                /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "flex flex-wrap items-center gap-2 text-xs", children: [
                  /* @__PURE__ */ jsxRuntimeExports.jsx("span", { className: "font-medium text-foreground", children: c.title }),
                  c.description && /* @__PURE__ */ jsxRuntimeExports.jsx("span", { className: "min-w-0 flex-1 truncate text-muted-foreground", children: c.description }),
                  /* @__PURE__ */ jsxRuntimeExports.jsxs(Button, { size: "sm", variant: "outline", className: "ml-auto h-6 gap-1 px-2 text-[11px]", onClick: () => void runCommand(info.id, c.id), children: [
                    /* @__PURE__ */ jsxRuntimeExports.jsx(Play, { className: "h-3 w-3" }),
                    "运行"
                  ] })
                ] }),
                res && /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: cn("mt-1.5 whitespace-pre-wrap break-words rounded border px-2 py-1 text-[11px]", res.ok ? "border-border text-foreground" : "border-destructive/40 text-destructive"), children: res.text })
              ] }, c.id);
            }) })
          ] }),
          rt.tools.length === 0 && cmds.length === 0 && /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "text-xs text-muted-foreground", children: "该插件加载成功，但没有注册 Agent 工具或命令。" })
        ] })
      ] }, info.id);
    }) }) }),
    tab === "mine" && /* @__PURE__ */ jsxRuntimeExports.jsxs(jsxRuntimeExports.Fragment, { children: [
      missing.length > 0 && /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "mb-4 flex flex-wrap items-center gap-2 rounded-lg border border-primary/40 bg-[color:var(--accent-soft)] px-3 py-2.5 text-xs", children: [
        /* @__PURE__ */ jsxRuntimeExports.jsx(Download, { className: "h-4 w-4 shrink-0 text-primary" }),
        /* @__PURE__ */ jsxRuntimeExports.jsxs("span", { className: "min-w-0 flex-1", children: [
          "检测到云端有 ",
          /* @__PURE__ */ jsxRuntimeExports.jsx("b", { children: missing.length }),
          " 个插件尚未安装到本机（换了设备登录时会自动检测），带下载标志的插件点击即可安装：",
          missing.slice(0, 3).map((p) => p.name).join("、"),
          missing.length > 3 ? " 等" : "",
          "。"
        ] }),
        /* @__PURE__ */ jsxRuntimeExports.jsxs(Button, { size: "sm", className: "h-7 gap-1 px-2.5 text-xs", disabled: !!busyKey, onClick: () => void downloadAllMissing(), children: [
          busyKey ? /* @__PURE__ */ jsxRuntimeExports.jsx(LoaderCircle, { className: "h-3.5 w-3.5 animate-spin" }) : /* @__PURE__ */ jsxRuntimeExports.jsx(Download, { className: "h-3.5 w-3.5" }),
          "全部下载"
        ] })
      ] }),
      loading && mine.length === 0 ? /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "py-10 text-center text-xs text-muted-foreground", children: "加载我的插件…" }) : mine.length === 0 ? /* @__PURE__ */ jsxRuntimeExports.jsxs(Card, { className: "flex flex-col items-center gap-2 border-dashed border-border bg-transparent px-6 py-14 text-center", children: [
        /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "grid h-12 w-12 place-items-center rounded-xl bg-[color:var(--accent-soft)] text-primary", children: /* @__PURE__ */ jsxRuntimeExports.jsx(Lock, { className: "h-6 w-6" }) }),
        /* @__PURE__ */ jsxRuntimeExports.jsx("p", { className: "text-sm font-medium", children: "你的云端还没有插件" }),
        /* @__PURE__ */ jsxRuntimeExports.jsx("p", { className: "max-w-md text-xs leading-relaxed text-muted-foreground", children: "上传插件 ZIP 或让 Agent 开发插件：可以发布到插件市场，也可以不上传市场、仅自己使用——插件与源码会记在你的账号下，换设备登录检测到没安装时会出现下载标志。" }),
        /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "mt-2 flex gap-2", children: [
          /* @__PURE__ */ jsxRuntimeExports.jsxs(Button, { size: "sm", variant: "outline", onClick: () => setUploadOpen(true), children: [
            /* @__PURE__ */ jsxRuntimeExports.jsx(Upload, {}),
            "上传插件 ZIP"
          ] }),
          /* @__PURE__ */ jsxRuntimeExports.jsxs(Button, { size: "sm", onClick: onOpenStudio, children: [
            /* @__PURE__ */ jsxRuntimeExports.jsx(Sparkles, {}),
            "Agent 开发插件"
          ] })
        ] })
      ] }) : /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "grid grid-cols-[repeat(auto-fill,minmax(290px,1fr))] gap-4", children: mine.map((p) => {
        const inst = installedMap.get(p.pluginKey);
        return /* @__PURE__ */ jsxRuntimeExports.jsx(
          PluginCard,
          {
            p,
            inst,
            busy: busyKey === "p-" + p.id,
            highlightMissing: true,
            onOpen: () => setDetail({ id: p.id, from: "mine" }),
            onInstall: () => void doDownload(p),
            onRemove: () => setRemoveTarget(p)
          },
          p.id
        );
      }) })
    ] }),
    tab === "dev" && /* @__PURE__ */ jsxRuntimeExports.jsxs(jsxRuntimeExports.Fragment, { children: [
      /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "mb-4 rounded-lg border border-border bg-[color:var(--bg-panel)] px-3 py-2.5 text-xs leading-relaxed text-muted-foreground", children: [
        /* @__PURE__ */ jsxRuntimeExports.jsx("span", { className: "text-foreground", children: "这是你已发布到插件市场的插件：" }),
        "点「修改介绍」更新市场里展示的名称、简介、分类与标签；点「发布新版本」上传新版本源码 ZIP，在表单里手写新版本号和更新内容介绍，更新记录会显示在插件详情的「更新日志」里，旧版本源码保留在服务器上。仅自己使用的插件在「我的插件」里。"
      ] }),
      loading && mine.length === 0 ? /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "py-10 text-center text-xs text-muted-foreground", children: "加载已上传市场的插件…" }) : marketMine.length === 0 ? /* @__PURE__ */ jsxRuntimeExports.jsxs(Card, { className: "flex flex-col items-center gap-2 border-dashed border-border bg-transparent px-6 py-14 text-center", children: [
        /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "grid h-12 w-12 place-items-center rounded-xl bg-[color:var(--accent-soft)] text-primary", children: /* @__PURE__ */ jsxRuntimeExports.jsx(Rocket, { className: "h-6 w-6" }) }),
        /* @__PURE__ */ jsxRuntimeExports.jsx("p", { className: "text-sm font-medium", children: "你还没有上传到插件市场的插件" }),
        /* @__PURE__ */ jsxRuntimeExports.jsx("p", { className: "max-w-md text-xs leading-relaxed text-muted-foreground", children: "用「Agent 开发插件」写一个，或「上传插件 ZIP」发布已有插件到插件市场 —— 之后就能在这里修改介绍、发布新版本并填写更新内容。" }),
        /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "mt-2 flex gap-2", children: [
          /* @__PURE__ */ jsxRuntimeExports.jsxs(Button, { size: "sm", variant: "outline", onClick: () => setUploadOpen(true), children: [
            /* @__PURE__ */ jsxRuntimeExports.jsx(Upload, {}),
            "上传插件 ZIP"
          ] }),
          /* @__PURE__ */ jsxRuntimeExports.jsxs(Button, { size: "sm", onClick: onOpenStudio, children: [
            /* @__PURE__ */ jsxRuntimeExports.jsx(Sparkles, {}),
            "Agent 开发插件"
          ] })
        ] })
      ] }) : /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "grid grid-cols-[repeat(auto-fill,minmax(330px,1fr))] gap-4", children: marketMine.map((p) => {
        const inst = installedMap.get(p.pluginKey);
        return /* @__PURE__ */ jsxRuntimeExports.jsxs(Card, { className: "flex flex-col p-4", children: [
          /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "flex cursor-pointer items-start gap-3", onClick: () => setDetail({ id: p.id, from: "dev" }), children: [
            /* @__PURE__ */ jsxRuntimeExports.jsx(PluginIcon, { icon: p.iconDataUrl, name: p.name }),
            /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "min-w-0 flex-1", children: [
              /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "flex flex-wrap items-center gap-1.5", children: [
                /* @__PURE__ */ jsxRuntimeExports.jsx(CardTitle, { className: "min-w-0 truncate text-sm", children: p.name }),
                /* @__PURE__ */ jsxRuntimeExports.jsxs(Badge, { variant: "secondary", className: "shrink-0 font-normal", children: [
                  "v",
                  p.version
                ] }),
                /* @__PURE__ */ jsxRuntimeExports.jsxs(Badge, { variant: "secondary", className: "shrink-0 gap-1 font-normal text-primary", children: [
                  /* @__PURE__ */ jsxRuntimeExports.jsx(Globe, { className: "h-3 w-3" }),
                  "已发布市场"
                ] })
              ] }),
              /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "mt-0.5 truncate text-xs text-muted-foreground", children: [
                p.author || "匿名",
                " · ",
                categoryLabel(p.category),
                " · 更新于 ",
                fmtDate$2(p.updatedAt)
              ] })
            ] })
          ] }),
          /* @__PURE__ */ jsxRuntimeExports.jsx("p", { className: "mt-2.5 line-clamp-2 min-h-[2.7em] whitespace-pre-wrap text-xs leading-snug text-muted-foreground", children: p.description || "—" }),
          /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "mt-2 flex min-h-[22px] flex-wrap items-center gap-1", children: p.tags.slice(0, 4).map((t) => /* @__PURE__ */ jsxRuntimeExports.jsx(Badge, { variant: "secondary", className: "font-normal text-primary", children: t }, t)) }),
          /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "mt-3 flex items-center gap-3 text-xs text-muted-foreground", children: [
            /* @__PURE__ */ jsxRuntimeExports.jsxs("span", { className: "flex items-center gap-1", title: "下载/安装次数", children: [
              /* @__PURE__ */ jsxRuntimeExports.jsx(Download, { className: "h-3.5 w-3.5" }),
              p.downloads
            ] }),
            /* @__PURE__ */ jsxRuntimeExports.jsxs("span", { children: [
              "安装包 ",
              fmtSize(p.zipSize)
            ] }),
            inst && inst.version === p.version && /* @__PURE__ */ jsxRuntimeExports.jsxs("span", { className: "flex items-center gap-1 text-primary", children: [
              /* @__PURE__ */ jsxRuntimeExports.jsx(Check, { className: "h-3.5 w-3.5" }),
              "本机已安装"
            ] })
          ] }),
          /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "mt-3 flex flex-wrap items-center gap-1.5 border-t border-border pt-3", children: [
            /* @__PURE__ */ jsxRuntimeExports.jsxs(Button, { size: "sm", variant: "outline", className: "h-7 gap-1 px-2.5 text-xs", onClick: () => setEditTarget(p), children: [
              /* @__PURE__ */ jsxRuntimeExports.jsx(Pencil, { className: "h-3.5 w-3.5" }),
              "修改介绍"
            ] }),
            /* @__PURE__ */ jsxRuntimeExports.jsxs(Button, { size: "sm", className: "h-7 gap-1 px-2.5 text-xs", onClick: () => setVersionTarget(p), children: [
              /* @__PURE__ */ jsxRuntimeExports.jsx(Rocket, { className: "h-3.5 w-3.5" }),
              "发布新版本"
            ] }),
            /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "flex-1" }),
            /* @__PURE__ */ jsxRuntimeExports.jsxs(Button, { size: "sm", variant: "ghost", className: "h-7 gap-1 px-2 text-xs text-muted-foreground", title: "查看详情与更新日志", onClick: () => setDetail({ id: p.id, from: "dev" }), children: [
              /* @__PURE__ */ jsxRuntimeExports.jsx(Eye, { className: "h-3.5 w-3.5" }),
              "详情"
            ] }),
            /* @__PURE__ */ jsxRuntimeExports.jsx(Button, { size: "sm", variant: "ghost", className: "h-7 w-7 p-0 text-muted-foreground hover:text-destructive", title: "删除（同时从插件市场/云端移除）", onClick: () => setRemoveTarget(p), children: /* @__PURE__ */ jsxRuntimeExports.jsx(Trash, { className: "h-3.5 w-3.5" }) })
          ] })
        ] }, p.id);
      }) })
    ] }),
    uploadOpen && /* @__PURE__ */ jsxRuntimeExports.jsx(UploadDialog, { onClose: () => setUploadOpen(false), onDone: handleUploadDone }),
    editTarget && /* @__PURE__ */ jsxRuntimeExports.jsx(EditIntroDialog, { pluginId: editTarget.id, onClose: () => setEditTarget(null), onDone: (p) => handleEditDone(p, editTarget.name) }),
    versionTarget && /* @__PURE__ */ jsxRuntimeExports.jsx(PublishVersionDialog, { plugin: versionTarget, onClose: () => setVersionTarget(null), onDone: handleVersionDone }),
    /* @__PURE__ */ jsxRuntimeExports.jsx(
      ConfirmDialog,
      {
        open: !!uninstallTarget,
        onOpenChange: (o) => {
          if (!o) setUninstallTarget(null);
        },
        title: "卸载插件",
        description: "确定从本机卸载「" + (uninstallTarget?.manifest.name ?? "") + "」？" + (uninstallTarget?.source === "cloud" ? "云端保存的插件不受影响，之后可在「我的插件」重新下载。" : ""),
        confirmText: "卸载",
        destructive: true,
        onConfirm: () => void confirmUninstall()
      }
    ),
    /* @__PURE__ */ jsxRuntimeExports.jsx(
      ConfirmDialog,
      {
        open: !!removeTarget,
        onOpenChange: (o) => {
          if (!o) setRemoveTarget(null);
        },
        title: "删除云端插件",
        description: "确定删除「" + (removeTarget?.name ?? "") + "」？" + (removeTarget?.visibility === "public" ? "它会从插件市场撤回，" : "") + "服务器上保存的源码会被删除，本机已安装的副本不受影响。",
        confirmText: "删除",
        destructive: true,
        onConfirm: () => void confirmRemoveCloud()
      }
    )
  ] });
}

export default PluginsView;
export { fmtDate$2, fmtSize, categoryLabel, SOURCE_LABEL, errText$1, splitTagInput, VERSION_RE, compareVersion, needsDownload, PluginIcon, PluginCard, CategorySelect, UploadDialog, EditIntroDialog, PublishVersionDialog, PluginDetailView };
