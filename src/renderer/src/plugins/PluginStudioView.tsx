// @ts-nocheck
// 用途：创造模式（插件生成）界面：对话生成插件、查看模板/草稿文件、校验并在本机安装或发布到云端。（由 Minihub EDA 1.0.0 发布包中未压缩的 renderer bundle 原样还原，逻辑与发布版一致）。
const SUGGESTIONS = [
  "做一个插件：统计每层走线的总长度",
  "做一个插件：列出所有没有标网络的焊盘",
  "做一个检查丝印是否超出板框的插件"
];
// 用途：创造模式：用 Agent 对话生成/修改插件源码草稿，本地校验、安装调试、导出 zip、发布到插件市场。（由 Minihub EDA 1.0.0 发布包中未压缩的 renderer bundle 原样还原，逻辑与发布版一致）。
import * as reactExports from 'react';
import * as jsxRuntimeExports from 'react/jsx-runtime';
import { FileCode, FileText, ArrowLeft, Sparkles, FilePlusCorner, Trash, Check, LoaderCircle, Download, Wrench, Upload, TriangleExclamationPoint, CircleCheck, Square, Send, Lock, Globe } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from '@/components/ui/select'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Alert } from '@/components/ui/alert'
import OptionCard from '@/components/ui/option-card'
import ConfirmDialog from '@/components/ui/confirm-dialog'
import AgentTranscript, { uid } from '@/agent/AgentTranscript'
import { isAgentConfigured, loadAgentConfig } from '@/agent/llm'
import { createTemplateFiles, safeRelPath, validateDraftFiles, PLUGIN_AGENT_SYSTEM_PROMPT, runPluginStudioTurn } from './pluginAgent'
import { reloadPlugins } from './runtime'

function errText(e) {
  return e instanceof Error ? e.message : String(e);
}
function fileIcon(path) {
  if (path.endsWith(".json")) return /* @__PURE__ */ jsxRuntimeExports.jsx(FileCode, { className: "h-3.5 w-3.5 shrink-0 text-amber-500" });
  if (path.endsWith(".md")) return /* @__PURE__ */ jsxRuntimeExports.jsx(FileText, { className: "h-3.5 w-3.5 shrink-0 text-sky-500" });
  return /* @__PURE__ */ jsxRuntimeExports.jsx(FileCode, { className: "h-3.5 w-3.5 shrink-0 text-primary" });
}
function PluginStudioView({ onBack }) {
  const [drafts, setDrafts] = reactExports.useState([]);
  const [draftId, setDraftId] = reactExports.useState("");
  const [title, setTitle] = reactExports.useState("");
  const [files, setFiles] = reactExports.useState({});
  const [selectedFile, setSelectedFile] = reactExports.useState("");
  const [saveState, setSaveState] = reactExports.useState("saved");
  const [loading, setLoading] = reactExports.useState(true);
  const [uiMsgs, setUiMsgs] = reactExports.useState([]);
  const [input, setInput] = reactExports.useState("");
  const [busy, setBusy] = reactExports.useState(false);
  const [cfgOk, setCfgOk] = reactExports.useState(() => isAgentConfigured(loadAgentConfig()));
  const [error, setError] = reactExports.useState("");
  const [notice, setNotice] = reactExports.useState("");
  const [validateResult, setValidateResult] = reactExports.useState(null);
  const [uploadOpen, setUploadOpen] = reactExports.useState(false);
  const [uploadVisibility, setUploadVisibility] = reactExports.useState("private");
  const [uploadBusy, setUploadBusy] = reactExports.useState(false);
  const [newFileOpen, setNewFileOpen] = reactExports.useState(false);
  const [newFilePath, setNewFilePath] = reactExports.useState("");
  const [newFileErr, setNewFileErr] = reactExports.useState("");
  const [deleteDraftOpen, setDeleteDraftOpen] = reactExports.useState(false);
  const [actionBusy, setActionBusy] = reactExports.useState("");
  const filesRef = reactExports.useRef({});
  filesRef.current = files;
  const draftIdRef = reactExports.useRef("");
  draftIdRef.current = draftId;
  const titleRef = reactExports.useRef("");
  titleRef.current = title;
  const apiRef = reactExports.useRef([]);
  const abortRef = reactExports.useRef(null);
  const skipSaveRef = reactExports.useRef(false);
  const chatStoreKey = (id) => "minihub.plugin.studio.chat." + id;
  const loadDraft = reactExports.useCallback(async (id) => {
    const d = await window.minihub.plugins.draftGet(id);
    if (!d) return;
    skipSaveRef.current = true;
    draftIdRef.current = d.id;
    setDraftId(d.id);
    setTitle(d.title);
    titleRef.current = d.title;
    filesRef.current = d.files || {};
    setFiles(d.files || {});
    const first = ["minihub-plugin.json", "src/index.js", ...Object.keys(d.files || {})].find((f) => (d.files || {})[f] !== void 0) || "";
    setSelectedFile(first);
    setValidateResult(null);
    setError("");
    apiRef.current = [];
    setUiMsgs([]);
    try {
      const raw = localStorage.getItem(chatStoreKey(d.id));
      if (raw) {
        const j = JSON.parse(raw);
        if (Array.isArray(j.api) && j.api.length > 0) apiRef.current = j.api;
        if (Array.isArray(j.ui)) setUiMsgs(j.ui);
      }
    } catch {
    }
  }, []);
  const initStartedRef = reactExports.useRef(false);
  const init = reactExports.useCallback(async () => {
    if (initStartedRef.current) return;
    initStartedRef.current = true;
    setLoading(true);
    try {
      let list = await window.minihub.plugins.drafts();
      if (list.length === 0) {
        await window.minihub.plugins.draftSave({ title: "示例插件：板子统计报告", files: createTemplateFiles() });
        list = await window.minihub.plugins.drafts();
      }
      setDrafts(list);
      await loadDraft(list[0].id);
    } catch (e) {
      setError(errText(e));
    } finally {
      setLoading(false);
    }
  }, [loadDraft]);
  reactExports.useEffect(() => {
    void init();
    return () => {
      if (abortRef.current) abortRef.current.abort();
    };
  }, [init]);
  reactExports.useEffect(() => {
    const onFocus = () => setCfgOk(isAgentConfigured(loadAgentConfig()));
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, []);
  const saveDraftNow = reactExports.useCallback(async () => {
    const id = draftIdRef.current;
    if (!id) return;
    setSaveState("saving");
    try {
      const saved = await window.minihub.plugins.draftSave({ id, title: titleRef.current || "未命名插件", files: filesRef.current });
      setDrafts((prev) => [saved, ...prev.filter((d) => d.id !== saved.id)].sort((a, b) => b.updatedAt - a.updatedAt));
      setSaveState("saved");
    } catch (e) {
      setSaveState("dirty");
      setError(errText(e));
    }
  }, []);
  reactExports.useEffect(() => {
    if (!draftId) return;
    if (skipSaveRef.current) {
      skipSaveRef.current = false;
      return;
    }
    setSaveState("dirty");
    const t = window.setTimeout(() => {
      void saveDraftNow();
    }, 800);
    return () => window.clearTimeout(t);
  }, [files, title, draftId, saveDraftNow]);
  reactExports.useEffect(() => {
    if (!draftId) return;
    try {
      localStorage.setItem(chatStoreKey(draftId), JSON.stringify({ ui: uiMsgs.filter((m) => !m.streaming && m.toolStatus !== "running"), api: apiRef.current }));
    } catch {
    }
  }, [uiMsgs, draftId]);
  const switchDraft = async (id) => {
    if (busy || id === draftId) return;
    await saveDraftNow();
    await loadDraft(id);
  };
  const createDraft = async () => {
    if (busy) return;
    await saveDraftNow();
    try {
      const suffix = Math.random().toString(36).slice(2, 5);
      const saved = await window.minihub.plugins.draftSave({ title: "新插件", files: createTemplateFiles(suffix) });
      const list = await window.minihub.plugins.drafts();
      setDrafts(list);
      await loadDraft(saved.id);
      setNotice("已新建草稿。在左侧告诉 Agent 你想要什么插件，或直接编辑右侧源码。");
    } catch (e) {
      setError(errText(e));
    }
  };
  const deleteDraft = async () => {
    const id = draftId;
    setDeleteDraftOpen(false);
    if (!id) return;
    try {
      await window.minihub.plugins.draftDelete(id);
      try {
        localStorage.removeItem(chatStoreKey(id));
      } catch {
      }
      let list = await window.minihub.plugins.drafts();
      if (list.length === 0) {
        await window.minihub.plugins.draftSave({ title: "示例插件：板子统计报告", files: createTemplateFiles() });
        list = await window.minihub.plugins.drafts();
      }
      setDrafts(list);
      await loadDraft(list[0].id);
      setNotice("草稿已删除");
    } catch (e) {
      setError(errText(e));
    }
  };
  const updateFile = (path, content) => {
    setFiles((prev) => ({ ...prev, [path]: content }));
  };
  const confirmNewFile = () => {
    const p = safeRelPath(newFilePath);
    if (!p) {
      setNewFileErr("路径不合法：请用相对路径，如 src/utils.js");
      return;
    }
    if (files[p] !== void 0) {
      setNewFileErr("文件已存在：" + p);
      return;
    }
    if (Object.keys(files).length >= 60) {
      setNewFileErr("文件数已达上限（60）");
      return;
    }
    updateFile(p, "");
    setSelectedFile(p);
    setNewFileOpen(false);
    setNewFilePath("");
    setNewFileErr("");
  };
  const removeSelectedFile = () => {
    if (!selectedFile || selectedFile === "minihub-plugin.json") return;
    setFiles((prev) => {
      const next = { ...prev };
      delete next[selectedFile];
      return next;
    });
    setSelectedFile("minihub-plugin.json");
  };
  const validation = reactExports.useMemo(() => validateDraftFiles(files), [files]);
  const runValidate = () => {
    const v = validateDraftFiles(filesRef.current);
    setValidateResult({ ok: v.ok, errors: v.errors });
    if (v.ok) setNotice("校验通过：" + (v.manifest?.name || "") + " v" + (v.manifest?.version || "") + "，可以安装或上传。");
  };
  const installLocal = async () => {
    if (!draftId || actionBusy) return;
    setError("");
    setNotice("");
    setActionBusy("install");
    try {
      await saveDraftNow();
      const v = validateDraftFiles(filesRef.current);
      if (!v.ok) {
        setValidateResult({ ok: false, errors: v.errors });
        throw new Error("插件校验未通过：" + v.errors.join("；"));
      }
      const info = await window.minihub.plugins.draftInstall(draftId);
      await reloadPlugins();
      setValidateResult({ ok: true, errors: [] });
      setNotice("已安装到本机：" + info.manifest.name + " v" + info.version + "（到「插件生态 → 已安装」启用；注册了插件前端的，编辑器插件工具栏会多出对应按钮；内置 Agent 也能调用插件工具）");
    } catch (e) {
      setError(errText(e));
    } finally {
      setActionBusy("");
    }
  };
  const exportZip = async () => {
    if (!draftId || actionBusy) return;
    setError("");
    setNotice("");
    setActionBusy("export");
    try {
      await saveDraftNow();
      const r = await window.minihub.plugins.draftExport(draftId);
      if (r.saved) setNotice("已导出插件源码 ZIP：" + (r.path || ""));
    } catch (e) {
      setError(errText(e));
    } finally {
      setActionBusy("");
    }
  };
  const openUpload = () => {
    const v = validateDraftFiles(filesRef.current);
    setValidateResult({ ok: v.ok, errors: v.errors });
    if (!v.ok) {
      setError("插件校验未通过：" + v.errors.join("；"));
      return;
    }
    setError("");
    setUploadVisibility("private");
    setUploadOpen(true);
  };
  const confirmUpload = async () => {
    if (!draftId || uploadBusy) return;
    setUploadBusy(true);
    setError("");
    try {
      await saveDraftNow();
      const r = await window.minihub.plugins.draftPublish(draftId, uploadVisibility);
      await reloadPlugins();
      setUploadOpen(false);
      setNotice(
        uploadVisibility === "public" ? "已发布到插件市场并安装到本机：" + (r.plugin?.name || title) + " v" + (r.plugin?.version || "") : "已上传到你的云端账号（仅自己使用，不上传市场）并安装到本机：" + (r.plugin?.name || title) + " v" + (r.plugin?.version || "") + "。换设备登录时会检测到未安装并显示下载标志。"
      );
    } catch (e) {
      setError(errText(e));
    } finally {
      setUploadBusy(false);
    }
  };
  const push = (m) => setUiMsgs((prev) => [...prev, m]);
  const stop = () => {
    if (abortRef.current) abortRef.current.abort();
  };
  const send = async (raw) => {
    const text = (raw ?? input).trim();
    if (!text || busy || !draftId) return;
    const cfg = loadAgentConfig();
    const configured = isAgentConfigured(cfg);
    setCfgOk(configured);
    if (!configured) {
      push({
        id: uid(),
        role: "assistant",
        text: "还没有配置可用的模型：请先回到首页，在左侧栏「设置 → Agent 模型」里填写你自己的 Base URL、API Key 并选择模型。配置好后我就能帮你写插件代码了。（你也可以直接编辑右侧源码，再点「安装到本机」或「上传」。）",
        error: true,
        createdAt: Date.now()
      });
      return;
    }
    if (raw === void 0) setInput("");
    setError("");
    push({ id: uid(), role: "user", text, createdAt: Date.now() });
    setBusy(true);
    const ac = new AbortController();
    abortRef.current = ac;
    if (apiRef.current.length === 0) apiRef.current.push({ role: "system", content: PLUGIN_AGENT_SYSTEM_PROMPT });
    const apiLenBefore = apiRef.current.length;
    const draftIdAtSend = draftId;
    const env = {
      draftId: draftIdAtSend,
      getFiles: () => filesRef.current,
      writeFile: (path, content) => {
        filesRef.current = { ...filesRef.current, [path]: content };
        setFiles(filesRef.current);
        setSelectedFile((cur) => cur || path);
      },
      deleteFile: (path) => {
        const next = { ...filesRef.current };
        delete next[path];
        filesRef.current = next;
        setFiles(next);
        setSelectedFile((cur) => cur === path ? "minihub-plugin.json" : cur);
      },
      install: async () => {
        await window.minihub.plugins.draftSave({ id: draftIdAtSend, title: titleRef.current || "未命名插件", files: filesRef.current });
        const info = await window.minihub.plugins.draftInstall(draftIdAtSend);
        await reloadPlugins();
        return info;
      },
      upload: async (visibility) => {
        await window.minihub.plugins.draftSave({ id: draftIdAtSend, title: titleRef.current || "未命名插件", files: filesRef.current });
        const r = await window.minihub.plugins.draftPublish(draftIdAtSend, visibility);
        await reloadPlugins();
        return r;
      }
    };
    let draftMsgId = null;
    let sawDeltaInStep = false;
    const toolStarts = /* @__PURE__ */ new Map();
    const toolMsgIds = /* @__PURE__ */ new Map();
    const finalizeDraft = () => {
      if (!draftMsgId) return;
      const id = draftMsgId;
      draftMsgId = null;
      setUiMsgs((prev) => prev.map((m) => m.id === id ? { ...m, streaming: false, createdAt: m.createdAt ?? Date.now() } : m));
    };
    const onEvent = (ev) => {
      if (ev.type === "assistant-start") {
        finalizeDraft();
        sawDeltaInStep = false;
      } else if (ev.type === "delta") {
        sawDeltaInStep = true;
        if (!draftMsgId) {
          const id = uid();
          draftMsgId = id;
          setUiMsgs((prev) => [...prev, { id, role: "assistant", text: ev.text, streaming: true, createdAt: Date.now() }]);
        } else {
          const id = draftMsgId;
          setUiMsgs((prev) => prev.map((m) => m.id === id ? { ...m, text: (m.text ?? "") + ev.text } : m));
        }
      } else if (ev.type === "tool-start") {
        finalizeDraft();
        toolStarts.set(ev.id, Date.now());
        const msgId = "tool-" + uid();
        toolMsgIds.set(ev.id, msgId);
        setUiMsgs((prev) => [...prev, { id: msgId, role: "tool", callId: ev.id, toolName: ev.name, toolArgs: ev.args, toolStatus: "running", createdAt: Date.now() }]);
      } else if (ev.type === "tool-end") {
        const msgId = toolMsgIds.get(ev.id) ?? "tool-" + ev.id;
        const startedAt = toolStarts.get(ev.id);
        const toolDurationMs = startedAt ? Math.max(0, Date.now() - startedAt) : void 0;
        toolStarts.delete(ev.id);
        setUiMsgs(
          (prev) => prev.map(
            (m) => m.id === msgId ? { ...m, toolResult: ev.result, toolStatus: ev.ok ? "done" : "error", toolDurationMs, createdAt: Date.now() } : m
          )
        );
        if (ev.name === "install_plugin" && ev.ok) setNotice("Agent 已把插件安装到本机（「插件生态 → 已安装」可查看）。");
        if (ev.name === "upload_plugin" && ev.ok) setNotice("Agent 已上传插件并安装到本机（「插件生态 → 我的插件」可查看）。");
      }
    };
    try {
      const finalText = await runPluginStudioTurn(cfg, env, apiRef.current, text, { signal: ac.signal, onEvent });
      const finalDraftId = draftMsgId;
      draftMsgId = null;
      const finishedAt = Date.now();
      setUiMsgs((prev) => {
        let next = prev.map((m) => m.streaming ? { ...m, streaming: false, createdAt: finishedAt } : m);
        if (finalDraftId) next = next.map((m) => m.id === finalDraftId ? { ...m, model: cfg.model.trim(), createdAt: finishedAt } : m);
        if (finalText && !sawDeltaInStep) {
          return [...next, { id: uid(), role: "assistant", text: finalText, createdAt: finishedAt, model: cfg.model.trim() }];
        }
        return next;
      });
    } catch (e) {
      const aborted = e instanceof DOMException && e.name === "AbortError" || e instanceof Error && /abort/i.test(e.name);
      apiRef.current = apiRef.current.slice(0, apiLenBefore);
      setUiMsgs((prev) => prev.map((m) => m.streaming ? { ...m, streaming: false } : m));
      if (aborted) push({ id: uid(), role: "assistant", text: "已停止本轮。", paused: true, createdAt: Date.now() });
      else push({ id: uid(), role: "assistant", text: "出错了：" + errText(e), error: true, createdAt: Date.now() });
    } finally {
      abortRef.current = null;
      setBusy(false);
    }
  };
  const onKey = (e) => {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      void send();
    }
  };
  const selectedContent = selectedFile ? files[selectedFile] ?? "" : "";
  const fileNames = Object.keys(files).sort((a, b) => {
    if (a === "minihub-plugin.json") return -1;
    if (b === "minihub-plugin.json") return 1;
    return a.localeCompare(b);
  });
  const lineCount = selectedContent ? selectedContent.split("\n").length : 0;
  return /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "fixed inset-0 z-[80] flex flex-col bg-[var(--bg-elev)] text-foreground", children: [
    /* @__PURE__ */ jsxRuntimeExports.jsxs("header", { className: "flex h-14 shrink-0 items-center gap-2 border-b border-border px-3", children: [
      /* @__PURE__ */ jsxRuntimeExports.jsxs(Button, { variant: "ghost", size: "sm", className: "h-8 gap-1.5 px-2 text-xs", onClick: onBack, children: [
        /* @__PURE__ */ jsxRuntimeExports.jsx(ArrowLeft, { className: "h-4 w-4" }),
        "返回插件生态"
      ] }),
      /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "mx-1 h-5 w-px bg-border" }),
      /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "flex items-center gap-1.5", children: [
        /* @__PURE__ */ jsxRuntimeExports.jsx("span", { className: "grid h-7 w-7 place-items-center rounded-lg bg-[color:var(--accent-soft)] text-primary", children: /* @__PURE__ */ jsxRuntimeExports.jsx(Sparkles, { className: "h-4 w-4" }) }),
        /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { children: [
          /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "text-sm font-semibold leading-tight", children: "Agent 开发插件" }),
          /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "text-[10px] leading-tight text-muted-foreground", children: "创造模式 · 写代码 → 校验 → 安装 → 上传" })
        ] })
      ] }),
      /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "mx-1 h-5 w-px bg-border" }),
      /* @__PURE__ */ jsxRuntimeExports.jsxs(Select, { value: draftId, onValueChange: (v) => void switchDraft(v), disabled: busy || loading, children: [
        /* @__PURE__ */ jsxRuntimeExports.jsx(SelectTrigger, { className: "h-8 w-[210px] text-xs", children: /* @__PURE__ */ jsxRuntimeExports.jsx(SelectValue, { placeholder: "选择草稿" }) }),
        /* @__PURE__ */ jsxRuntimeExports.jsx(SelectContent, { children: drafts.map((d) => /* @__PURE__ */ jsxRuntimeExports.jsx(SelectItem, { value: d.id, className: "text-xs", children: d.title || "未命名插件" }, d.id)) })
      ] }),
      /* @__PURE__ */ jsxRuntimeExports.jsx(
        Input,
        {
          className: "h-8 w-[170px] text-xs",
          value: title,
          placeholder: "草稿名称",
          onChange: (e) => setTitle(e.target.value)
        }
      ),
      /* @__PURE__ */ jsxRuntimeExports.jsxs(Button, { variant: "outline", size: "sm", className: "h-8 gap-1 px-2 text-xs", disabled: busy, onClick: () => void createDraft(), children: [
        /* @__PURE__ */ jsxRuntimeExports.jsx(FilePlusCorner, { className: "h-3.5 w-3.5" }),
        "新建草稿"
      ] }),
      /* @__PURE__ */ jsxRuntimeExports.jsx(Button, { variant: "ghost", size: "sm", className: "h-8 w-8 p-0 text-muted-foreground hover:text-destructive", title: "删除当前草稿", disabled: busy || !draftId, onClick: () => setDeleteDraftOpen(true), children: /* @__PURE__ */ jsxRuntimeExports.jsx(Trash, { className: "h-3.5 w-3.5" }) }),
      /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "flex-1" }),
      /* @__PURE__ */ jsxRuntimeExports.jsx("span", { className: "hidden text-[11px] text-muted-foreground sm:inline", children: saveState === "saved" ? "已保存" : saveState === "saving" ? "保存中…" : "有未保存修改" }),
      /* @__PURE__ */ jsxRuntimeExports.jsxs(Button, { variant: "outline", size: "sm", className: "h-8 gap-1 px-2.5 text-xs", onClick: runValidate, children: [
        /* @__PURE__ */ jsxRuntimeExports.jsx(Check, { className: "h-3.5 w-3.5" }),
        "校验"
      ] }),
      /* @__PURE__ */ jsxRuntimeExports.jsxs(Button, { variant: "outline", size: "sm", className: "h-8 gap-1 px-2.5 text-xs", disabled: !!actionBusy, onClick: () => void exportZip(), children: [
        actionBusy === "export" ? /* @__PURE__ */ jsxRuntimeExports.jsx(LoaderCircle, { className: "h-3.5 w-3.5 animate-spin" }) : /* @__PURE__ */ jsxRuntimeExports.jsx(Download, { className: "h-3.5 w-3.5" }),
        "导出 ZIP"
      ] }),
      /* @__PURE__ */ jsxRuntimeExports.jsxs(Button, { variant: "outline", size: "sm", className: "h-8 gap-1 px-2.5 text-xs", disabled: !!actionBusy, onClick: () => void installLocal(), children: [
        actionBusy === "install" ? /* @__PURE__ */ jsxRuntimeExports.jsx(LoaderCircle, { className: "h-3.5 w-3.5 animate-spin" }) : /* @__PURE__ */ jsxRuntimeExports.jsx(Wrench, { className: "h-3.5 w-3.5" }),
        "安装到本机"
      ] }),
      /* @__PURE__ */ jsxRuntimeExports.jsxs(Button, { size: "sm", className: "h-8 gap-1 px-2.5 text-xs", disabled: !!actionBusy, onClick: openUpload, children: [
        /* @__PURE__ */ jsxRuntimeExports.jsx(Upload, { className: "h-3.5 w-3.5" }),
        "上传…"
      ] })
    ] }),
    (error || notice || validateResult) && /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "flex shrink-0 flex-col gap-1 border-b border-border px-3 py-2", children: [
      error && /* @__PURE__ */ jsxRuntimeExports.jsxs(Alert, { variant: "destructive", className: "cursor-pointer py-1.5", onClick: () => setError(""), children: [
        /* @__PURE__ */ jsxRuntimeExports.jsx(TriangleExclamationPoint, {}),
        /* @__PURE__ */ jsxRuntimeExports.jsx("span", { children: error })
      ] }),
      notice && /* @__PURE__ */ jsxRuntimeExports.jsxs(Alert, { className: "cursor-pointer py-1.5", onClick: () => setNotice(""), children: [
        /* @__PURE__ */ jsxRuntimeExports.jsx(CircleCheck, {}),
        /* @__PURE__ */ jsxRuntimeExports.jsx("span", { children: notice })
      ] }),
      validateResult && !validateResult.ok && /* @__PURE__ */ jsxRuntimeExports.jsxs(Alert, { variant: "destructive", className: "cursor-pointer py-1.5", onClick: () => setValidateResult(null), children: [
        /* @__PURE__ */ jsxRuntimeExports.jsx(TriangleExclamationPoint, {}),
        /* @__PURE__ */ jsxRuntimeExports.jsxs("span", { children: [
          "校验未通过：",
          validateResult.errors.join("；")
        ] })
      ] })
    ] }),
    /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "flex min-h-0 flex-1", children: [
      /* @__PURE__ */ jsxRuntimeExports.jsxs("section", { className: "flex w-[400px] shrink-0 flex-col border-r border-border max-xl:w-[340px]", children: [
        !cfgOk && /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "shrink-0 border-b border-border bg-[color:var(--accent-soft)] px-3 py-2 text-[11px] leading-relaxed text-muted-foreground", children: "尚未配置模型：请回到首页「设置 → Agent 模型」填写你自己的 Base URL / API Key / 模型。你也可以直接编辑右侧源码并安装或上传。" }),
        /* @__PURE__ */ jsxRuntimeExports.jsx(
          AgentTranscript,
          {
            msgs: uiMsgs,
            busy,
            emptyTitle: "描述你想要的插件",
            emptyHint: "我会读写右侧草稿（清单 + 源码 + README），校验后可以安装到本机，或上传到插件市场 / 仅自己使用的云端。"
          }
        ),
        /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "flex shrink-0 flex-col gap-2 border-t border-border px-3 py-2.5", children: [
          /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "flex flex-wrap gap-1.5", children: SUGGESTIONS.map((q) => /* @__PURE__ */ jsxRuntimeExports.jsx(
            "button",
            {
              type: "button",
              disabled: busy,
              onClick: () => void send(q),
              className: "inline-flex max-w-full cursor-pointer items-center gap-1 rounded-md border-0 bg-[color:var(--chip-bg)] px-2 py-1 text-left text-[11px] text-muted-foreground transition hover:bg-[color:var(--accent-soft)] hover:text-foreground disabled:cursor-not-allowed disabled:opacity-50",
              children: /* @__PURE__ */ jsxRuntimeExports.jsx("span", { className: "truncate", children: q })
            },
            q
          )) }),
          /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "relative", children: [
            /* @__PURE__ */ jsxRuntimeExports.jsx(
              Textarea,
              {
                rows: 2,
                className: "max-h-[120px] min-h-[56px] w-full resize-none pb-9 pl-2.5 pr-11 text-xs",
                placeholder: "比如：做一个统计每层走线长度的插件，并安装到本机",
                value: input,
                onChange: (e) => setInput(e.target.value),
                onKeyDown: onKey
              }
            ),
            /* @__PURE__ */ jsxRuntimeExports.jsx(
              Button,
              {
                variant: "default",
                size: "icon",
                className: "absolute bottom-2 right-2 h-7 w-7 rounded-full p-0",
                title: busy ? "停止生成" : "发送",
                "aria-label": busy ? "停止生成" : "发送",
                disabled: !busy && !input.trim(),
                onClick: busy ? stop : () => void send(),
                children: busy ? /* @__PURE__ */ jsxRuntimeExports.jsx(Square, { className: "h-3 w-3" }) : /* @__PURE__ */ jsxRuntimeExports.jsx(Send, { className: "h-3.5 w-3.5" })
              }
            )
          ] })
        ] })
      ] }),
      /* @__PURE__ */ jsxRuntimeExports.jsxs("aside", { className: "flex w-[200px] shrink-0 flex-col border-r border-border", children: [
        /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "flex shrink-0 items-center justify-between border-b border-border px-3 py-2", children: [
          /* @__PURE__ */ jsxRuntimeExports.jsxs("span", { className: "text-xs font-medium text-muted-foreground", children: [
            "草稿文件（",
            fileNames.length,
            "）"
          ] }),
          /* @__PURE__ */ jsxRuntimeExports.jsx(Button, { variant: "ghost", size: "sm", className: "h-6 w-6 p-0 text-muted-foreground", title: "新建文件", onClick: () => {
            setNewFilePath("");
            setNewFileErr("");
            setNewFileOpen(true);
          }, children: /* @__PURE__ */ jsxRuntimeExports.jsx(FilePlusCorner, { className: "h-3.5 w-3.5" }) })
        ] }),
        /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "min-h-0 flex-1 overflow-y-auto p-1.5", children: fileNames.map((name) => /* @__PURE__ */ jsxRuntimeExports.jsxs(
          "button",
          {
            type: "button",
            onClick: () => setSelectedFile(name),
            title: name,
            className: cn(
              "flex w-full cursor-pointer items-center gap-1.5 rounded-md border-0 bg-transparent px-2 py-1.5 text-left text-xs transition",
              selectedFile === name ? "bg-[color:var(--accent-soft)] text-primary" : "text-foreground hover:bg-[color:var(--chip-bg)]"
            ),
            children: [
              fileIcon(name),
              /* @__PURE__ */ jsxRuntimeExports.jsx("span", { className: "min-w-0 flex-1 truncate font-mono text-[11px]", children: name })
            ]
          },
          name
        )) }),
        /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "shrink-0 border-t border-border px-3 py-2 text-[11px] leading-relaxed text-muted-foreground", children: validation.ok ? /* @__PURE__ */ jsxRuntimeExports.jsxs("span", { className: "flex items-center gap-1 text-emerald-500", children: [
          /* @__PURE__ */ jsxRuntimeExports.jsx(CircleCheck, { className: "h-3.5 w-3.5" }),
          "清单有效 · ",
          validation.manifest?.name,
          " v",
          validation.manifest?.version
        ] }) : /* @__PURE__ */ jsxRuntimeExports.jsxs("span", { className: "flex items-start gap-1 text-amber-500", children: [
          /* @__PURE__ */ jsxRuntimeExports.jsx(TriangleExclamationPoint, { className: "mt-0.5 h-3.5 w-3.5 shrink-0" }),
          /* @__PURE__ */ jsxRuntimeExports.jsx("span", { children: validation.errors[0] })
        ] }) })
      ] }),
      /* @__PURE__ */ jsxRuntimeExports.jsx("main", { className: "flex min-w-0 flex-1 flex-col", children: selectedFile ? /* @__PURE__ */ jsxRuntimeExports.jsxs(jsxRuntimeExports.Fragment, { children: [
        /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "flex h-10 shrink-0 items-center gap-2 border-b border-border px-3", children: [
          fileIcon(selectedFile),
          /* @__PURE__ */ jsxRuntimeExports.jsx("span", { className: "font-mono text-xs", children: selectedFile }),
          /* @__PURE__ */ jsxRuntimeExports.jsxs(Badge, { variant: "secondary", className: "h-4 px-1.5 text-[10px] font-normal text-muted-foreground", children: [
            lineCount,
            " 行"
          ] }),
          /* @__PURE__ */ jsxRuntimeExports.jsx("span", { className: "flex-1" }),
          selectedFile !== "minihub-plugin.json" && /* @__PURE__ */ jsxRuntimeExports.jsxs(Button, { variant: "ghost", size: "sm", className: "h-7 gap-1 px-2 text-[11px] text-muted-foreground hover:text-destructive", onClick: removeSelectedFile, children: [
            /* @__PURE__ */ jsxRuntimeExports.jsx(Trash, { className: "h-3 w-3" }),
            "删除文件"
          ] })
        ] }),
        /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "min-h-0 flex-1 p-3", children: /* @__PURE__ */ jsxRuntimeExports.jsx(
          "textarea",
          {
            value: selectedContent,
            spellCheck: false,
            onChange: (e) => updateFile(selectedFile, e.target.value),
            onKeyDown: (e) => {
              if (e.key === "Tab") {
                e.preventDefault();
                const el = e.currentTarget;
                const start = el.selectionStart;
                const end = el.selectionEnd;
                const next = selectedContent.slice(0, start) + "  " + selectedContent.slice(end);
                updateFile(selectedFile, next);
                window.requestAnimationFrame(() => {
                  el.selectionStart = el.selectionEnd = start + 2;
                });
              }
            },
            className: "h-full w-full resize-none rounded-lg border border-border bg-[var(--bg-panel)] p-3 font-mono text-xs leading-relaxed outline-none focus:border-primary",
            placeholder: "// 在这里编辑源码"
          }
        ) })
      ] }) : /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "flex flex-1 items-center justify-center text-xs text-muted-foreground", children: "选择左侧文件查看或编辑" }) })
    ] }),
    uploadOpen && /* @__PURE__ */ jsxRuntimeExports.jsx(Dialog, { open: true, onOpenChange: (o) => {
      if (!o && !uploadBusy) setUploadOpen(false);
    }, children: /* @__PURE__ */ jsxRuntimeExports.jsxs(DialogContent, { className: "sm:max-w-lg", children: [
      /* @__PURE__ */ jsxRuntimeExports.jsxs(DialogHeader, { children: [
        /* @__PURE__ */ jsxRuntimeExports.jsx(DialogTitle, { children: "上传插件" }),
        /* @__PURE__ */ jsxRuntimeExports.jsxs(DialogDescription, { children: [
          "把当前草稿（",
          validation.manifest?.name || title,
          " v",
          validation.manifest?.version || "?",
          "，含 manifest、源码与 README）打包上传。"
        ] })
      ] }),
      /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "grid grid-cols-1 gap-2 sm:grid-cols-2", children: [
        /* @__PURE__ */ jsxRuntimeExports.jsx(
          OptionCard,
          {
            selected: uploadVisibility === "private",
            onSelect: () => setUploadVisibility("private"),
            label: "不上传市场，仅自己使用",
            description: "上传到你的账号云端，服务器记下源码与插件；换设备登录检测到未安装时显示下载标志。",
            children: /* @__PURE__ */ jsxRuntimeExports.jsx(Lock, { className: "h-5 w-5 text-primary" })
          }
        ),
        /* @__PURE__ */ jsxRuntimeExports.jsx(
          OptionCard,
          {
            selected: uploadVisibility === "public",
            onSelect: () => setUploadVisibility("public"),
            label: "发布到插件市场",
            description: "所有人可见、可搜索、可安装。",
            children: /* @__PURE__ */ jsxRuntimeExports.jsx(Globe, { className: "h-5 w-5 text-primary" })
          }
        )
      ] }),
      /* @__PURE__ */ jsxRuntimeExports.jsxs(DialogFooter, { children: [
        /* @__PURE__ */ jsxRuntimeExports.jsx(Button, { variant: "outline", disabled: uploadBusy, onClick: () => setUploadOpen(false), children: "取消" }),
        /* @__PURE__ */ jsxRuntimeExports.jsxs(Button, { disabled: uploadBusy, onClick: () => void confirmUpload(), children: [
          uploadBusy ? /* @__PURE__ */ jsxRuntimeExports.jsx(LoaderCircle, { className: "h-3.5 w-3.5 animate-spin" }) : /* @__PURE__ */ jsxRuntimeExports.jsx(Upload, { className: "h-3.5 w-3.5" }),
          uploadVisibility === "public" ? "发布并安装" : "上传云端并安装"
        ] })
      ] })
    ] }) }),
    newFileOpen && /* @__PURE__ */ jsxRuntimeExports.jsx(Dialog, { open: true, onOpenChange: (o) => {
      if (!o) setNewFileOpen(false);
    }, children: /* @__PURE__ */ jsxRuntimeExports.jsxs(DialogContent, { className: "sm:max-w-md", children: [
      /* @__PURE__ */ jsxRuntimeExports.jsxs(DialogHeader, { children: [
        /* @__PURE__ */ jsxRuntimeExports.jsx(DialogTitle, { children: "新建草稿文件" }),
        /* @__PURE__ */ jsxRuntimeExports.jsx(DialogDescription, { children: "使用相对路径，例如 src/utils.js、icon.svg。" })
      ] }),
      /* @__PURE__ */ jsxRuntimeExports.jsx(Input, { autoFocus: true, value: newFilePath, placeholder: "src/utils.js", className: "font-mono text-xs", onChange: (e) => {
        setNewFilePath(e.target.value);
        setNewFileErr("");
      }, onKeyDown: (e) => {
        if (e.key === "Enter") confirmNewFile();
      } }),
      newFileErr && /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "text-xs text-destructive", children: newFileErr }),
      /* @__PURE__ */ jsxRuntimeExports.jsxs(DialogFooter, { children: [
        /* @__PURE__ */ jsxRuntimeExports.jsx(Button, { variant: "outline", onClick: () => setNewFileOpen(false), children: "取消" }),
        /* @__PURE__ */ jsxRuntimeExports.jsx(Button, { disabled: !newFilePath.trim(), onClick: confirmNewFile, children: "创建" })
      ] })
    ] }) }),
    /* @__PURE__ */ jsxRuntimeExports.jsx(
      ConfirmDialog,
      {
        open: deleteDraftOpen,
        onOpenChange: setDeleteDraftOpen,
        title: "删除草稿",
        description: "确定删除草稿「" + (title || "未命名插件") + "」？草稿里的源码会被删除，已安装到本机或上传到云端的插件不受影响。",
        confirmText: "删除",
        destructive: true,
        onConfirm: () => void deleteDraft()
      }
    )
  ] });
}

export default PluginStudioView;
export { errText, fileIcon };
