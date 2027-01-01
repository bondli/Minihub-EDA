// 用途：Agent 工具注册表（OpenAI function schema + 只读/修改标记）+ executeTool 执行器。
// 约定：每个工具返回 { text: JSON, data?, ok? }；失败返回 { ok:false, error } 而不是抛异常。
import type { PcbDocument, Point } from '@/types/pcb'
import type { SchDocument, SchComponent } from '@/types/sch'
import type { IAgentHost, AgentAction, AgentSchAction, AgentTestReport, AgentActionResult } from './types'
import { padWorldPosition } from '@/editor/tools'
import { pointToSegDist } from '@/lib/geo'
import { layersOf, stackOf } from '@/types/layers'
import { SCH_SYMBOLS, findSymbol, customSymbolDefs, schKindToPcbLibId } from '@/sch/symbols'
import { extractNetlist } from '@/netlist/schNetlist'
import { runDrc } from './drc'
import { getPluginToolDefs, findPluginTool, executePluginTool, isPluginReadOnlyTool } from '@/plugins/runtime'

export interface AgentToolDef {
  type: 'function'
  function: {
    name: string
    description: string
    parameters: { type: 'object'; properties: Record<string, unknown>; required?: string[] }
  }
}

export interface AgentToolResult {
  text: string
  data?: unknown
  ok?: boolean
}

const num = (v: number): number => Math.round(v * 1000) / 1000
const pt = { type: 'object', properties: { x: { type: 'number' }, y: { type: 'number' } }, required: ['x', 'y'] }
const ptArr = { type: 'array', items: pt }
const strArr = { type: 'array', items: { type: 'string' } }

export const AGENT_TOOLS: AgentToolDef[] = [
  {
    type: 'function',
    function: {
      name: 'get_board_summary',
      description: '读取当前 PCB 概况：板名、板框包围盒与尺寸、铜层层数与当前工作层/网格、元件/走线/过孔/铜区/钻孔数量、网络名、设计规则、当前选中对象 id。',
      parameters: { type: 'object', properties: {} }
    }
  },
  {
    type: 'function',
    function: {
      name: 'list_components',
      description: '列出当前 PCB 上的元件：位号 ref、值 value、库 id、坐标、旋转角度、每个焊盘的 id、编号、网络、世界坐标 world(x,y)、尺寸、孔径。可用 query 过滤（匹配位号/值/库 id）。',
      parameters: { type: 'object', properties: { query: { type: 'string' } } }
    }
  },
  {
    type: 'function',
    function: {
      name: 'get_component',
      description: '读取单个元件的完整信息（位号或 id 均可）：坐标、旋转、库 id、所有焊盘的世界坐标/网络/尺寸/孔径。',
      parameters: { type: 'object', properties: { ref: { type: 'string' } }, required: ['ref'] }
    }
  },
  {
    type: 'function',
    function: {
      name: 'list_traces',
      description: '列出走线：id、net、layer、width、完整折线坐标 points（mm）。可用 net / layer 过滤。修改或删除走线前先用它拿 id 与坐标。',
      parameters: { type: 'object', properties: { net: { type: 'string' }, layer: { type: 'string' } } }
    }
  },
  {
    type: 'function',
    function: {
      name: 'list_vias',
      description: '列出所有过孔：id、net、x、y、drill、diameter。',
      parameters: { type: 'object', properties: {} }
    }
  },
  {
    type: 'function',
    function: {
      name: 'list_nets',
      description: '按网络汇总连接：每个 net 下的焊盘（位号.引脚）、走线 id、过孔 id，以及没标网络的焊盘/走线/过孔数量。',
      parameters: { type: 'object', properties: {} }
    }
  },
  {
    type: 'function',
    function: {
      name: 'run_design_tests',
      description: '对当前 PCB 做设计检查（DRC）：板框缺失、元件/走线出板框、线宽、悬空走线端点、同层走线间距、走线与焊盘间距、有网络未布线的焊盘。返回 ok 与 findings（severity: info/warn/error, message, ids）。',
      parameters: { type: 'object', properties: {} }
    }
  },
  {
    type: 'function',
    function: {
      name: 'search_library',
      description: '按名字/类别/关键字搜索元件库，返回可用的 libraryId（放置元件时用）。空字符串返回前 10 个。',
      parameters: { type: 'object', properties: { query: { type: 'string', description: '关键字，如 电阻 / LED / SOIC / 排针' } }, required: ['query'] }
    }
  },
  {
    type: 'function',
    function: {
      name: 'zoom_to',
      description: '把编辑器视图定位到指定对象上：refs 列表（位号/走线 id/网络名）或 all=true 或 points 坐标。只影响视图，不改数据。',
      parameters: { type: 'object', properties: { refs: strArr, all: { type: 'boolean' }, points: ptArr } }
    }
  },
  {
    type: 'function',
    function: {
      name: 'select_objects',
      description: '在编辑器里选中对象：targets 可写位号（R1）、走线 id、过孔 id、或 "net:<网络名>"（选中该网络的所有走线）。用于让用户看到 Agent 关注的对象。',
      parameters: { type: 'object', properties: { targets: strArr }, required: ['targets'] }
    }
  },
  {
    type: 'function',
    function: {
      name: 'set_active_layer',
      description: '切换编辑器当前工作铜层（top / bottom / inner1 / inner2 …，必须是板子已有的层）。',
      parameters: { type: 'object', properties: { layer: { type: 'string' } }, required: ['layer'] }
    }
  },
  {
    type: 'function',
    function: {
      name: 'set_net_targets',
      description: '给一批对象设置网络 net。targets 可写："R1.2"（位号.引脚）、"via:<id>"、"trace:<id>"、对象 id、或 "net:<旧网络名>"（把该网络下所有焊盘/走线/过孔改名）。',
      parameters: { type: 'object', properties: { targets: strArr, net: { type: 'string' } }, required: ['targets', 'net'] }
    }
  },
  {
    type: 'function',
    function: {
      name: 'auto_assign_nets',
      description: '自动补全网络：走线端点落在焊盘上时把走线的 net 写到焊盘；焊盘有 net 而走线没 net 且只接触一个 net 时写给走线；过孔落在走线上则跟随走线 net。',
      parameters: { type: 'object', properties: {} }
    }
  },
  {
    type: 'function',
    function: {
      name: 'move_trace',
      description: '整体平移一条走线：traceId + dx,dy（mm）。',
      parameters: { type: 'object', properties: { traceId: { type: 'string' }, dx: { type: 'number' }, dy: { type: 'number' } }, required: ['traceId', 'dx', 'dy'] }
    }
  },
  {
    type: 'function',
    function: {
      name: 'set_trace_points',
      description: '整条改写一条走线的折线坐标（points 至少 2 个点，mm），用来改道/拉直/重新布线。',
      parameters: { type: 'object', properties: { traceId: { type: 'string' }, points: ptArr }, required: ['traceId', 'points'] }
    }
  },
  {
    type: 'function',
    function: {
      name: 'set_trace_point',
      description: '把某条走线的第 index 个节点移动到 (x, y) mm（index 从 0 开始；0 是锁定起点，不能改）。先用 list_traces 看 points 数组。',
      parameters: { type: 'object', properties: { traceId: { type: 'string' }, index: { type: 'number' }, x: { type: 'number' }, y: { type: 'number' } }, required: ['traceId', 'index', 'x', 'y'] }
    }
  },
  {
    type: 'function',
    function: {
      name: 'place_component',
      description: '在 PCB 上放置一个元件（封装）。坐标单位 mm，原点在板框左上、Y 轴向下。先用 search_library 查 libraryId。',
      parameters: {
        type: 'object',
        properties: {
          libraryId: { type: 'string', description: '元件库 id，例如 r-0603、c-0603、ic-soic8' },
          x: { type: 'number' },
          y: { type: 'number' },
          rotation: { type: 'number', description: '旋转角度（度），默认 0' },
          ref: { type: 'string', description: '可选，指定位号如 R5；不填自动编号' }
        },
        required: ['libraryId', 'x', 'y']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'move_component',
      description: '把指定元件（按位号 ref 或 id）移动到新坐标 (x, y) mm。',
      parameters: { type: 'object', properties: { ref: { type: 'string' }, x: { type: 'number' }, y: { type: 'number' } }, required: ['ref', 'x', 'y'] }
    }
  },
  {
    type: 'function',
    function: {
      name: 'rotate_component',
      description: '把指定元件（位号 ref）旋转 delta 度（默认 90）。',
      parameters: { type: 'object', properties: { ref: { type: 'string' }, delta: { type: 'number' } }, required: ['ref'] }
    }
  },
  {
    type: 'function',
    function: {
      name: 'add_trace',
      description: '添加一条走线（折线）。points 为坐标数组 mm（至少 2 个点），可带 net、layer(top/bottom/inner1…)、width(mm)。',
      parameters: {
        type: 'object',
        properties: { net: { type: 'string' }, layer: { type: 'string', description: '铜层：top / bottom / inner1 / inner2 …' }, width: { type: 'number' }, points: ptArr },
        required: ['points']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'add_via',
      description: '在 (x, y) mm 处放过孔，可指定 net（以及可选的 drill / diameter，mm，默认取规则值）。',
      parameters: { type: 'object', properties: { x: { type: 'number' }, y: { type: 'number' }, net: { type: 'string' }, drill: { type: 'number' }, diameter: { type: 'number' } }, required: ['x', 'y'] }
    }
  },
  {
    type: 'function',
    function: {
      name: 'delete_objects',
      description: '删除对象。targets 可写元件位号（如 R1）、走线 id、过孔 id、网络名、selected（当前选中）或 dangling-traces（所有悬空走线）。',
      parameters: { type: 'object', properties: { targets: strArr }, required: ['targets'] }
    }
  },
  // ---------- PCB 扩展：板框 / 层数 / 铺铜 / 元件与走线属性 / 规则 ----------
  {
    type: 'function',
    function: {
      name: 'set_board_outline',
      description: '设置板框（会覆盖原有板框）。两种写法：rect={x,y,w,h}（左上角坐标 + 宽高，mm）；或 points=[[{x,y},…], …]（一个或多个多边形，每个至少 3 个点）。',
      parameters: {
        type: 'object',
        properties: {
          rect: { type: 'object', properties: { x: { type: 'number' }, y: { type: 'number' }, w: { type: 'number' }, h: { type: 'number' } }, required: ['x', 'y', 'w', 'h'] },
          points: { type: 'array', items: ptArr }
        }
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'set_layer_count',
      description: '设置铜层数（2–32 的偶数，如 2 / 4 / 6 / 8 … 32）：层栈按 顶层 → 内层1…内层N-2 → 底层 生成。',
      parameters: { type: 'object', properties: { count: { type: 'number' } }, required: ['count'] }
    }
  },
  {
    type: 'function',
    function: {
      name: 'add_copper_region',
      description: '添加铺铜（多边形铜皮）：points 至少 3 个点（mm），layer 为铜层（默认 top），可带 net（如 GND；同网络的焊盘/走线/过孔落在铜皮内即视为连通）。',
      parameters: { type: 'object', properties: { points: ptArr, layer: { type: 'string' }, net: { type: 'string' } }, required: ['points'] }
    }
  },
  {
    type: 'function',
    function: {
      name: 'update_component',
      description: '修改 PCB 元件属性：按 ref（位号）指定，可改 value（值/型号）、newRef（改位号）、desc（元件简介，悬停显示）、side（贴装面 top/bottom）。',
      parameters: { type: 'object', properties: { ref: { type: 'string' }, value: { type: 'string' }, newRef: { type: 'string' }, desc: { type: 'string' }, side: { type: 'string', enum: ['top', 'bottom'] } }, required: ['ref'] }
    }
  },
  {
    type: 'function',
    function: {
      name: 'update_trace',
      description: '修改一条走线的属性：traceId，可改 layer（换到其它铜层）、width（线宽 mm）、net（网络）、desc（简介）。改折线坐标用 set_trace_points。',
      parameters: { type: 'object', properties: { traceId: { type: 'string' }, layer: { type: 'string' }, width: { type: 'number' }, net: { type: 'string' }, desc: { type: 'string' } }, required: ['traceId'] }
    }
  },
  {
    type: 'function',
    function: {
      name: 'set_design_rules',
      description: '修改设计规则：traceWidth（默认线宽 mm）、clearance（安全间距 mm）、viaDrill（过孔钻孔 mm）、viaDiameter（过孔外径 mm）。只传要改的项。',
      parameters: { type: 'object', properties: { traceWidth: { type: 'number' }, clearance: { type: 'number' }, viaDrill: { type: 'number' }, viaDiameter: { type: 'number' } } }
    }
  },
  // ---------- 原理图：读取 / 放置符号 / 连线 / 网络标签 / 网表 / 同步到 PCB ----------
  {
    type: 'function',
    function: {
      name: 'get_schematic_summary',
      description: '读取当前项目原理图的概况：元件/导线/标签/网络数量、网络列表（网络名 + 引脚，auto 表示自动命名）、警告、元件与导线/标签的 id 速览、当前视图（pcb 或 sch）。',
      parameters: { type: 'object', properties: {} }
    }
  },
  {
    type: 'function',
    function: {
      name: 'list_schematic_components',
      description: '列出原理图里的符号：id、位号 ref、符号类型 kind、符号名称 symbol、值 value、画布坐标 x,y、旋转 rotation、每个引脚 name 与画布坐标 (x,y)。可用 query 按位号/值/类型过滤。连线或改属性前先用它拿位号和引脚坐标。',
      parameters: { type: 'object', properties: { query: { type: 'string' } } }
    }
  },
  {
    type: 'function',
    function: {
      name: 'get_schematic_netlist',
      description: '从当前原理图提取网表：每个网络 net 的连接引脚（ref.pin，如 R1.2）、是否自动命名 auto、警告 warnings（如悬空标签、一网多名）。',
      parameters: { type: 'object', properties: {} }
    }
  },
  {
    type: 'function',
    function: {
      name: 'list_schematic_symbols',
      description: '列出原理图可用符号：kind（放置时传给 place_schematic_component）、name（中文名）、pins（引脚数）、refPrefix（位号前缀）、defaultValue（默认值）、pcbLibraryId（能否同步到 PCB 及对应封装，null 表示只用于原理图，如 GND/VCC 电源符号）。可用 query 按名称/kind 过滤。',
      parameters: { type: 'object', properties: { query: { type: 'string' } } }
    }
  },
  {
    type: 'function',
    function: {
      name: 'place_schematic_component',
      description: '在原理图上放置一个符号。kind 可写符号 kind（resistor/capacitor/inductor/diode/led/gnd/vcc/ic/connector2/connector4/switch/crystal/testpoint）或中文名（电阻/LED/电源 VCC/地 GND/芯片 IC 8脚/排针 2P/排针 4P/按键开关/晶振/测试点）；x,y 是原理图画布坐标（mm，Y 向下，常用范围 x −45…45、y −35…35，放在 2.5 的格点上更整齐）；可带 rotation（0/90/180/270）、ref（位号如 R5，不填自动编号）、value（值，如 330Ω、10kΩ、100nF/50V）。',
      parameters: {
        type: 'object',
        properties: {
          kind: { type: 'string', description: '符号 kind 或中文名，如 resistor / 电阻 / LED / 电源 VCC' },
          x: { type: 'number' },
          y: { type: 'number' },
          rotation: { type: 'number', description: '旋转角度（度），默认 0' },
          ref: { type: 'string', description: '可选：指定位号如 R5；不填自动编号' },
          value: { type: 'string', description: '可选：元件值，如 330Ω / 10kΩ / 100nF/50V' }
        },
        required: ['kind', 'x', 'y']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'update_schematic_component',
      description: '修改原理图元件：用 ref（位号，如 R1）或 id 指定；可改 value（值，如 10k → 330Ω）、newRef（改位号）、x,y（移动）、rotation（绝对角度 0/90/180/270）。',
      parameters: { type: 'object', properties: { ref: { type: 'string' }, id: { type: 'string' }, value: { type: 'string' }, newRef: { type: 'string' }, x: { type: 'number' }, y: { type: 'number' }, rotation: { type: 'number' } } }
    }
  },
  {
    type: 'function',
    function: {
      name: 'add_schematic_wire',
      description: '在原理图上画导线：推荐用 from / to 写两个引脚（如 "R1.2" 和 "D1.1"，引脚坐标由 list_schematic_components 给出），会自动按正交拐角（先水平后垂直）连到引脚精确坐标；也可直接给 points 折线坐标（≥2 个点，mm）。',
      parameters: { type: 'object', properties: { from: { type: 'string', description: '起点引脚，如 R1.2' }, to: { type: 'string', description: '终点引脚，如 D1.1' }, points: ptArr } }
    }
  },
  {
    type: 'function',
    function: {
      name: 'add_net_label',
      description: '在原理图放置网络标签：text 为网络名（同名标签 / 电源符号自动合并成同一网络）。可写 pin（如 "R1.1"，标签吸附到该引脚）或 x,y 坐标。',
      parameters: { type: 'object', properties: { text: { type: 'string' }, pin: { type: 'string' }, x: { type: 'number' }, y: { type: 'number' } }, required: ['text'] }
    }
  },
  {
    type: 'function',
    function: {
      name: 'delete_schematic_objects',
      description: '删除原理图对象：targets 可写位号（如 R1）或符号 / 导线 / 标签的 id。',
      parameters: { type: 'object', properties: { targets: strArr }, required: ['targets'] }
    }
  },
  {
    type: 'function',
    function: {
      name: 'switch_view',
      description: '切换编辑器视图：view = "sch"（原理图）或 "pcb"（PCB）。改完原理图后用它把界面切到原理图让用户直接看到。',
      parameters: { type: 'object', properties: { view: { type: 'string', enum: ['pcb', 'sch'] } }, required: ['view'] }
    }
  },
  {
    type: 'function',
    function: {
      name: 'sync_schematic_to_pcb',
      description: '把当前原理图的元件与网络同步到 PCB（等价于点右上角「更新到 PCB」）：按位号新增缺的封装、把网表写进焊盘网络，完成后切换到 PCB 视图。',
      parameters: { type: 'object', properties: {} }
    }
  }
]

// 只读工具：只查询/定位，不改动 PCB/原理图数据（计划模式下也允许调用）
const READ_ONLY_TOOLS = new Set([
  'get_board_summary', 'list_components', 'get_component', 'list_traces', 'list_vias', 'list_nets', 'run_design_tests', 'search_library', 'zoom_to',
  'get_schematic_summary', 'list_schematic_components', 'get_schematic_netlist', 'list_schematic_symbols', 'switch_view'
])
export function isReadOnlyTool(name: string): boolean {
  return READ_ONLY_TOOLS.has(name) || isPluginReadOnlyTool(name)
}
const BUILTIN_TOOL_NAMES = new Set(AGENT_TOOLS.map((t) => t.function.name))
// 内置工具 + 已启用插件注册的工具（插件工具与内置工具重名时以内置为准）
export function allAgentTools(): AgentToolDef[] {
  const builtin = new Set(AGENT_TOOLS.map((t) => t.function.name))
  return [...AGENT_TOOLS, ...getPluginToolDefs().filter((t) => !builtin.has(t.function.name))] as AgentToolDef[]
}
export function toolNames(): string[] {
  return allAgentTools().map((t) => t.function.name)
}

function ok(data: Record<string, unknown>): AgentToolResult {
  return { text: JSON.stringify({ ok: true, ...data }), data: { ok: true, ...data }, ok: true }
}
function fail(error: string, extra?: Record<string, unknown> | AgentActionResult): AgentToolResult {
  const data = { ok: false, error, ...(extra || {}) }
  return { text: JSON.stringify(data), data, ok: false }
}

function boardBBox(doc: PcbDocument): { minX: number; minY: number; maxX: number; maxY: number } | null {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity
  for (const poly of doc.outline) {
    for (const p of poly) {
      minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x)
      minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y)
    }
  }
  return isFinite(minX) ? { minX, minY, maxX, maxY } : null
}

export function buildSummary(host: IAgentHost): Record<string, unknown> {
  const ctx = host.getContext()
  const doc = ctx.doc
  const bbox = boardBBox(doc)
  const ui = host.getUiState ? host.getUiState() : { activeLayer: 'top', grid: 0.5, mode: 'pcb' as const }
  const nets = new Set<string>()
  for (const t of doc.traces) if (t.net) nets.add(t.net)
  for (const f of doc.footprints) for (const p of f.pads) if (p.net) nets.add(p.net)
  for (const v of doc.vias) if (v.net) nets.add(v.net)
  return {
    name: doc.name,
    layers: layersOf(doc),
    activeLayer: ui.activeLayer,
    grid: ui.grid,
    counts: {
      footprints: doc.footprints.length,
      traces: doc.traces.length,
      vias: doc.vias.length,
      copperRegions: Object.values(doc.copper).reduce((s, arr) => s + (Array.isArray(arr) ? arr.length : 0), 0),
      outlinePolygons: doc.outline.length,
      drills: (doc.drills ?? []).length
    },
    board: bbox ? { width: num(bbox.maxX - bbox.minX), height: num(bbox.maxY - bbox.minY), x: num(bbox.minX), y: num(bbox.minY) } : null,
    nets: [...nets],
    rules: doc.rules,
    selection: ctx.selection
  }
}

function nextRef(host: IAgentHost, prefix: string): string {
  const doc = host.getContext().doc
  let max = 0
  for (const fp of doc.footprints) {
    const m = /^([A-Za-z]+)(\d+)$/.exec(fp.ref)
    if (m && m[1].toUpperCase() === prefix.toUpperCase()) max = Math.max(max, parseInt(m[2], 10))
  }
  return prefix + (max + 1)
}

function findFootprintByRef(host: IAgentHost, ref: string): { id: string; ref: string } | null {
  const doc = host.getContext().doc
  const q = ref.trim().toLowerCase()
  const fp = doc.footprints.find((f) => f.ref.toLowerCase() === q) ?? doc.footprints.find((f) => f.id === ref.trim())
  return fp ? { id: fp.id, ref: fp.ref } : null
}

// ---------- 原理图辅助（符号 / 引脚坐标） ----------
function schSymbolList(): { kind: string; name: string; refPrefix: string; value: string; pins: { name: string; x: number; y: number }[]; width: number; height: number }[] {
  return [...SCH_SYMBOLS, ...customSymbolDefs()]
}
function normName(s: string): string {
  return String(s || '').toLowerCase().replace(/\s+/g, '')
}
function resolveSchSymbol(input: string): { kind: string; name: string; refPrefix: string; value: string; pins: { name: string; x: number; y: number }[] } | null {
  const q = String(input || '').trim()
  if (!q) return null
  const qn = normName(q)
  const all = schSymbolList()
  return (
    all.find((s) => s.kind === q) ??
    all.find((s) => normName(s.kind) === qn) ??
    all.find((s) => normName(s.name) === qn) ??
    all.find((s) => normName(s.name).includes(qn) || qn.includes(normName(s.name))) ??
    null
  )
}
function schPinWorld(comp: SchComponent, pinName: string): Point | null {
  const pin = (comp.pins || []).find((p) => p.name === pinName)
  if (!pin) return null
  const r = ((comp.rotation || 0) * Math.PI) / 180
  const c = Math.cos(r)
  const s = Math.sin(r)
  return { x: num(comp.x + pin.x * c - pin.y * s), y: num(comp.y + pin.x * s + pin.y * c) }
}
function resolveSchPin(sch: SchDocument, pinRef: string): { comp: SchComponent; pin: string; at: Point } | null {
  const m = /^(.+?)\.([^.]+)$/.exec(String(pinRef || '').trim())
  if (!m) return null
  const ref = m[1].trim()
  const pin = m[2].trim()
  const comp = sch.components.find((c) => c.ref.toLowerCase() === ref.toLowerCase() || c.id === ref)
  if (!comp) return null
  const at = schPinWorld(comp, pin)
  return at ? { comp, pin, at } : null
}

export function searchLibrary(host: IAgentHost, query: string): Record<string, unknown>[] {
  const q = query.trim().toLowerCase()
  const all = host.listLibrary()
  const hits = all.filter((c) => {
    if (!q) return true
    return (
      c.id.toLowerCase().includes(q) ||
      c.name.toLowerCase().includes(q) ||
      c.value.toLowerCase().includes(q) ||
      c.category.toLowerCase().includes(q) ||
      c.tags.some((t) => t.toLowerCase().includes(q))
    )
  })
  return hits.slice(0, 10).map((c) => ({
    libraryId: c.id,
    name: c.name,
    value: c.value,
    refPrefix: c.refPrefix,
    category: c.category,
    pads: c.footprint.pads.length
  }))
}

function componentOut(doc: PcbDocument, f: PcbDocument['footprints'][number]): Record<string, unknown> {
  return {
    id: f.id, ref: f.ref, value: f.value, libraryId: f.libraryId ?? null,
    x: num(f.x), y: num(f.y), rotation: f.rotation,
    pads: f.pads.map((p) => {
      const w = padWorldPosition(f, p)
      return { id: p.id, pin: p.pin ?? '', net: p.net ?? null, world: { x: num(w.x), y: num(w.y) }, w: p.w, h: p.h, drill: p.drill ?? null }
    })
  }
}

function awaitTests(host: IAgentHost): AgentTestReport {
  return runDrc(host.getContext().doc)
}

/** 执行工具：插件注册的工具优先按插件执行；其余走内置工具（同步逻辑包成 Promise）。 */
export async function executeTool(host: IAgentHost, name: string, rawArgs: unknown): Promise<AgentToolResult> {
  if (!BUILTIN_TOOL_NAMES.has(name)) {
    const pluginTool = findPluginTool(name)
    if (pluginTool) return await executePluginTool(pluginTool, rawArgs)
  }
  return executeBuiltinTool(host, name, rawArgs)
}

/** 只执行内置工具（本地指令模式同步调用）。 */
export function executeBuiltinTool(host: IAgentHost, name: string, rawArgs: unknown): AgentToolResult {
  try {
    return runTool(host, name, rawArgs)
  } catch (e) {
    return fail('工具 ' + name + ' 执行异常：' + (e instanceof Error ? e.message : String(e)))
  }
}

function runTool(host: IAgentHost, name: string, rawArgs: unknown): AgentToolResult {
  const args = (rawArgs && typeof rawArgs === 'object' ? rawArgs : {}) as Record<string, unknown>
  const doc = host.getContext().doc
  switch (name) {
    case 'get_board_summary':
      return ok(buildSummary(host))
    case 'list_components': {
      const q = String(args.query ?? '').trim().toLowerCase()
      const list = doc.footprints
        .filter((f) => !q || f.ref.toLowerCase().includes(q) || (f.value ?? '').toLowerCase().includes(q) || (f.libraryId ?? '').toLowerCase().includes(q))
        .map((f) => componentOut(doc, f))
      return ok({ components: list })
    }
    case 'get_component': {
      const key = String(args.ref ?? '').trim()
      const f = doc.footprints.find((x) => x.ref.toLowerCase() === key.toLowerCase() || x.id === key)
      if (!f) return fail('找不到元件 ' + key + '（可用 list_components 查看所有位号）')
      return ok({ component: componentOut(doc, f) })
    }
    case 'list_traces': {
      const fnet = typeof args.net === 'string' && args.net.trim() ? args.net.trim() : ''
      const flayer = typeof args.layer === 'string' && args.layer.trim() ? args.layer.trim() : ''
      const list = doc.traces
        .filter((t) => (!fnet || t.net === fnet) && (!flayer || t.layer === flayer))
        .map((t) => ({ id: t.id, net: t.net, layer: t.layer, width: t.width, points: t.points.map((p) => ({ x: num(p.x), y: num(p.y) })) }))
      return ok({ traces: list })
    }
    case 'list_vias':
      return ok({ vias: doc.vias.map((v) => ({ id: v.id, net: v.net, x: num(v.x), y: num(v.y), drill: v.drill, diameter: v.diameter })) })
    case 'list_nets': {
      const map = new Map<string, { net: string; pads: string[]; traces: string[]; vias: string[] }>()
      const get = (n: string): { net: string; pads: string[]; traces: string[]; vias: string[] } => {
        let e = map.get(n)
        if (!e) { e = { net: n, pads: [], traces: [], vias: [] }; map.set(n, e) }
        return e
      }
      let padsNoNet = 0
      for (const f of doc.footprints) {
        f.pads.forEach((p, i) => {
          const label = f.ref + '.' + (p.pin ?? String(i + 1))
          if (p.net) get(p.net).pads.push(label + ' (' + p.id + ')')
          else padsNoNet++
        })
      }
      for (const t of doc.traces) if (t.net) get(t.net).traces.push(t.id)
      for (const v of doc.vias) if (v.net) get(v.net).vias.push(v.id)
      return ok({ nets: [...map.values()], padsWithoutNet: padsNoNet, tracesWithoutNet: doc.traces.filter((t) => !t.net).length, viasWithoutNet: doc.vias.filter((v) => !v.net).length })
    }
    case 'run_design_tests': {
      const report = awaitTests(host)
      return { text: JSON.stringify(report), data: report, ok: report.ok }
    }
    case 'search_library': {
      const res = searchLibrary(host, String(args.query ?? ''))
      return { text: JSON.stringify({ results: res }), data: res, ok: true }
    }
    case 'zoom_to': {
      const pts: Point[] = []
      const refs = Array.isArray(args.refs) ? (args.refs as string[]) : []
      for (const r of refs) {
        const fp = findFootprintByRef(host, r)
        if (fp) {
          const f = doc.footprints.find((x) => x.id === fp.id)
          if (f) {
            pts.push({ x: f.x, y: f.y })
            for (const p of f.pads) pts.push({ x: f.x + p.x, y: f.y + p.y })
          }
          continue
        }
        const tr = doc.traces.find((t) => t.id === r || t.net === r)
        if (tr) pts.push(...tr.points)
        const via = doc.vias.find((v) => v.id === r)
        if (via) pts.push({ x: via.x, y: via.y })
      }
      if (args.all) {
        for (const f of doc.footprints) pts.push({ x: f.x, y: f.y })
        for (const t of doc.traces) pts.push(...t.points)
        for (const v of doc.vias) pts.push({ x: v.x, y: v.y })
      }
      if (Array.isArray(args.points)) for (const p of args.points as Point[]) pts.push(p)
      if (pts.length === 0) return fail('没有可定位的点：请给 refs / all=true / points')
      host.zoomTo(pts)
      return ok({ zoomedPoints: pts.length })
    }
    case 'select_objects': {
      if (!host.selectIds) return fail('当前编辑器不支持选中对象')
      const targets = Array.isArray(args.targets) ? (args.targets as string[]) : []
      const ids: string[] = []
      const notes: string[] = []
      for (const raw of targets) {
        const t = String(raw).trim()
        if (!t) continue
        if (t === 'selected') continue
        const fp = findFootprintByRef(host, t)
        if (fp) { ids.push(fp.id); continue }
        if (doc.traces.some((tr) => tr.id === t)) { ids.push(t); continue }
        if (doc.vias.some((v) => v.id === t)) { ids.push(t); continue }
        if (t.startsWith('net:')) {
          const n = t.slice(4)
          const tr = doc.traces.filter((x) => x.net === n).map((x) => x.id)
          if (tr.length) { ids.push(...tr); continue }
        }
        notes.push('找不到对象 ' + t)
      }
      host.selectIds(ids)
      return ok({ selected: ids, notes, count: ids.length })
    }
    case 'set_active_layer': {
      if (!host.setActiveLayer) return fail('当前编辑器不支持切换工作层')
      const layer = String(args.layer ?? '').trim()
      const stack = layersOf(doc)
      if (!stack.includes(layer)) return fail('没有铜层 ' + layer + '，可用层：' + stack.join(' / '))
      host.setActiveLayer(layer)
      return ok({ activeLayer: layer })
    }
    case 'set_net_targets': {
      const targets = Array.isArray(args.targets) ? (args.targets as string[]) : []
      const net = String(args.net ?? '')
      const actions: AgentAction[] = []
      const notes: string[] = []
      const add = (target: 'pad' | 'via' | 'trace' | 'copper', id: string): void => {
        if (!actions.some((a) => a.type === 'set-net' && a.id === id && a.target === target)) actions.push({ type: 'set-net', target, id, net })
      }
      for (const raw of targets) {
        const t = String(raw).trim()
        if (!t) continue
        if (t.startsWith('net:')) {
          const old = t.slice(4)
          for (const tr of doc.traces) if (tr.net === old) add('trace', tr.id)
          for (const v of doc.vias) if (v.net === old) add('via', v.id)
          for (const f of doc.footprints) for (const p of f.pads) if (p.net === old) add('pad', p.id)
          continue
        }
        if (t.startsWith('via:')) { add('via', t.slice(4)); continue }
        if (t.startsWith('trace:')) { add('trace', t.slice(4)); continue }
        if (t.startsWith('pad:')) { add('pad', t.slice(4)); continue }
        const m = /^([A-Za-z]+[A-Za-z0-9_-]*)\.(\w+)$/.exec(t)
        if (m) {
          const fp = doc.footprints.find((f) => f.ref.toLowerCase() === m[1].toLowerCase())
          if (fp) {
            const pad = fp.pads.find((p) => (p.pin ?? '') === m[2]) ?? fp.pads[parseInt(m[2], 10) - 1]
            if (pad) { add('pad', pad.id); continue }
          }
        }
        if (doc.traces.some((tr) => tr.id === t)) { add('trace', t); continue }
        if (doc.vias.some((v) => v.id === t)) { add('via', t); continue }
        if (doc.footprints.some((f) => f.pads.some((p) => p.id === t))) { add('pad', t); continue }
        if (Object.values(doc.copper).some((arr) => arr.some((r) => r.id === t))) { add('copper', t); continue }
        notes.push('找不到 ' + t)
      }
      if (actions.length === 0) return fail('没有任何对象被设置网络（' + notes.join('；') + '）', { applied: [], notes })
      const r = host.applyActions(actions)
      if (r.errors.length) return fail(r.errors.join('；'), { applied: r.applied, errors: r.errors, notes, count: actions.length })
      return ok({ applied: r.applied, notes, net, count: actions.length })
    }
    case 'auto_assign_nets': {
      const actions: AgentAction[] = []
      const padHasAction = new Set<string>()
      const traceNetOverride = new Map<string, string>()
      const conflicts: string[] = []
      const padInfo = doc.footprints.flatMap((f) =>
        f.pads.map((p, i) => ({ fp: f, pad: p, label: f.ref + '.' + (p.pin ?? String(i + 1)), wc: padWorldPosition(f, p) }))
      )
      for (const tr of doc.traces) {
        const touch: typeof padInfo = []
        for (const pi of padInfo) {
          for (const end of [tr.points[0], tr.points[tr.points.length - 1]]) {
            if (Math.abs(end.x - pi.wc.x) <= pi.pad.w / 2 + tr.width / 2 + 0.2 && Math.abs(end.y - pi.wc.y) <= pi.pad.h / 2 + tr.width / 2 + 0.2) {
              touch.push(pi)
              break
            }
          }
        }
        if (tr.net) {
          for (const pi of touch) {
            if (!pi.pad.net && !padHasAction.has(pi.pad.id)) {
              padHasAction.add(pi.pad.id)
              actions.push({ type: 'set-net', target: 'pad', id: pi.pad.id, net: tr.net })
            } else if (pi.pad.net && pi.pad.net !== tr.net) {
              conflicts.push(tr.id + ' (' + tr.net + ') 端点落在 ' + pi.label + '（net ' + pi.pad.net + '）上，未改动')
            }
          }
        } else {
          const assigned = touch.map((pi) => pi.pad.net).filter(Boolean) as string[]
          const uniq = [...new Set(assigned)]
          if (uniq.length === 1) {
            actions.push({ type: 'set-net', target: 'trace', id: tr.id, net: uniq[0] })
            traceNetOverride.set(tr.id, uniq[0])
          }
        }
      }
      for (const v of doc.vias) {
        if (v.net) continue
        let found: string | null = null
        for (const tr of doc.traces) {
          const net = traceNetOverride.get(tr.id) ?? tr.net
          if (!net) continue
          let hit = false
          for (let i = 0; i < tr.points.length - 1; i++) {
            if (pointToSegDist({ x: v.x, y: v.y }, tr.points[i], tr.points[i + 1]) <= tr.width / 2 + v.diameter / 2) { hit = true; break }
          }
          if (hit) { found = net; break }
        }
        if (found) actions.push({ type: 'set-net', target: 'via', id: v.id, net: found })
      }
      if (actions.length === 0) return ok({ applied: [], conflicts, note: '没有需要补全的网络' })
      const r = host.applyActions(actions)
      if (r.errors.length) return fail(r.errors.join('；'), { applied: r.applied, conflicts, count: actions.length })
      return ok({ applied: r.applied, conflicts, count: actions.length })
    }
    case 'move_trace': {
      const tr = doc.traces.find((t) => t.id === String(args.traceId ?? ''))
      if (!tr) return fail('找不到走线 ' + String(args.traceId ?? '') + '（先用 list_traces 查看 id）')
      const dx = Number(args.dx) || 0, dy = Number(args.dy) || 0
      const pts = tr.points.map((p) => ({ x: num(p.x + dx), y: num(p.y + dy) }))
      const r = host.applyActions([{ type: 'set-trace-points', id: tr.id, points: pts }])
      return r.errors.length ? fail(r.errors.join('；'), r) : ok({ applied: r.applied, traceId: tr.id })
    }
    case 'set_trace_points': {
      const points = Array.isArray(args.points) ? (args.points as Point[]) : []
      const r = host.applyActions([{ type: 'set-trace-points', id: String(args.traceId ?? ''), points }])
      return r.errors.length ? fail(r.errors.join('；'), r) : ok({ applied: r.applied })
    }
    case 'set_trace_point': {
      const r = host.applyActions([{ type: 'set-trace-point', id: String(args.traceId ?? ''), index: Number(args.index) || 0, point: { x: Number(args.x) || 0, y: Number(args.y) || 0 } }])
      return r.errors.length ? fail(r.errors.join('；'), r) : ok({ applied: r.applied })
    }
    case 'place_component': {
      const lib = host.listLibrary().find((c) => c.id === String(args.libraryId ?? ''))
      if (!lib) return fail('元件库没有 ' + String(args.libraryId ?? '') + '，请先用 search_library 查 libraryId')
      const ref = args.ref && String(args.ref).trim() ? String(args.ref).trim() : nextRef(host, lib.refPrefix)
      const x = Number(args.x), y = Number(args.y)
      if (!isFinite(x) || !isFinite(y)) return fail('place_component 需要数值坐标 x, y（mm）')
      const act: AgentAction = { type: 'place-footprint', libraryId: lib.id, x, y, rotation: typeof args.rotation === 'number' ? args.rotation : 0, ref }
      const r = host.applyActions([act])
      if (r.errors.length) return fail(r.errors.join('；'), { ref, errors: r.errors })
      return ok({ ref, libraryId: lib.id, applied: r.applied })
    }
    case 'move_component': {
      const fp = findFootprintByRef(host, String(args.ref ?? ''))
      if (!fp) return fail('找不到元件 ' + String(args.ref ?? '') + '（位号如 R1）')
      const x = Number(args.x), y = Number(args.y)
      if (!isFinite(x) || !isFinite(y)) return fail('move_component 需要数值坐标 x, y（mm）')
      const r = host.applyActions([{ type: 'move-footprint', id: fp.id, x, y }])
      return r.errors.length ? fail(r.errors.join('；'), r) : ok({ applied: r.applied, ref: fp.ref, x, y })
    }
    case 'rotate_component': {
      const fp = findFootprintByRef(host, String(args.ref ?? ''))
      if (!fp) return fail('找不到元件 ' + String(args.ref ?? '') + '（位号如 R1）')
      const delta = typeof args.delta === 'number' ? args.delta : 90
      const r = host.applyActions([{ type: 'rotate-footprint', id: fp.id, delta }])
      return r.errors.length ? fail(r.errors.join('；'), r) : ok({ applied: r.applied, ref: fp.ref, delta })
    }
    case 'add_trace': {
      const points = Array.isArray(args.points) ? (args.points as Point[]) : []
      if (points.length < 2) return fail('add_trace 需要至少 2 个点的 points 数组')
      const bad = points.some((p) => !p || typeof p.x !== 'number' || typeof p.y !== 'number' || !isFinite(p.x) || !isFinite(p.y))
      if (bad) return fail('points 里的每个点都要有数值 x、y')
      const r = host.applyActions([{
        type: 'add-trace',
        net: typeof args.net === 'string' && args.net.trim() ? args.net.trim() : undefined,
        layer: typeof args.layer === 'string' && args.layer.trim() ? args.layer.trim() : 'top',
        width: typeof args.width === 'number' && args.width > 0 ? args.width : undefined,
        points
      }])
      return r.errors.length ? fail(r.errors.join('；'), r) : ok({ applied: r.applied })
    }
    case 'add_via': {
      const r = host.applyActions([{
        type: 'add-via',
        x: Number(args.x) || 0,
        y: Number(args.y) || 0,
        net: typeof args.net === 'string' && args.net.trim() ? args.net.trim() : undefined,
        drill: typeof args.drill === 'number' && args.drill > 0 ? args.drill : undefined,
        diameter: typeof args.diameter === 'number' && args.diameter > 0 ? args.diameter : undefined
      }])
      return r.errors.length ? fail(r.errors.join('；'), r) : ok({ applied: r.applied })
    }
    case 'delete_objects': {
      const targets = Array.isArray(args.targets) ? (args.targets as string[]) : []
      const ctx = host.getContext()
      const ids = new Set<string>()
      const notes: string[] = []
      for (const tRaw of targets) {
        const t = String(tRaw).trim()
        if (!t) continue
        if (t === 'selected') { for (const id of ctx.selection) ids.add(id); continue }
        if (t === 'dangling-traces') {
          const rep = awaitTests(host)
          for (const f of rep.findings) {
            if (f.message.includes('悬空')) for (const id of f.ids) if (doc.traces.some((tr) => tr.id === id)) ids.add(id)
          }
          continue
        }
        const fp = findFootprintByRef(host, t)
        if (fp) { ids.add(fp.id); continue }
        if (doc.traces.some((tr) => tr.id === t)) { ids.add(t); continue }
        if (doc.vias.some((v) => v.id === t)) { ids.add(t); continue }
        const byNet = doc.traces.filter((tr) => tr.net === t).map((tr) => tr.id)
        if (byNet.length > 0) { for (const id of byNet) ids.add(id); continue }
        notes.push('找不到对象 ' + t)
      }
      if (ids.size === 0) return fail('没有可删除的对象（' + notes.join('；') + '）', { deleted: 0, notes })
      const r = host.applyActions([{ type: 'delete', ids: [...ids] }])
      if (r.errors.length) return fail(r.errors.join('；'), { applied: r.applied, notes })
      return ok({ deleted: ids.size, applied: r.applied, notes })
    }
    // ---------- PCB 扩展工具 ----------
    case 'set_board_outline': {
      let polys: Point[][] = []
      const rc = args.rect as { x?: unknown; y?: unknown; w?: unknown; h?: unknown } | undefined
      if (rc && [rc.x, rc.y, rc.w, rc.h].every((v) => typeof v === 'number' && isFinite(v as number))) {
        const x = Number(rc.x), y = Number(rc.y), w = Number(rc.w), h = Number(rc.h)
        if (w <= 0 || h <= 0) return fail('rect 的宽高必须大于 0')
        polys = [[{ x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }]]
      } else if (Array.isArray(args.points)) {
        polys = (args.points as unknown[])
          .map((poly) => (Array.isArray(poly) ? (poly as Point[]).filter((p) => p && typeof p.x === 'number' && typeof p.y === 'number').map((p) => ({ x: num(p.x), y: num(p.y) })) : []))
          .filter((poly) => poly.length >= 3)
      }
      if (polys.length === 0) return fail('set_board_outline 需要 rect={x,y,w,h} 或 points=[[{x,y},…],…]（每个多边形至少 3 个点）')
      const r = host.applyActions([{ type: 'set-outline', polys }])
      if (r.errors.length) return fail(r.errors.join('；'), r)
      return ok({ applied: r.applied, polygons: polys.length })
    }
    case 'set_layer_count': {
      const count = Math.round(Number(args.count))
      const r = host.applyActions([{ type: 'set-layer-count', count }])
      if (r.errors.length) return fail(r.errors.join('；'), r)
      return ok({ applied: r.applied, layers: stackOf(count) })
    }
    case 'add_copper_region': {
      const points = Array.isArray(args.points) ? (args.points as Point[]) : []
      if (points.length < 3) return fail('add_copper_region 需要至少 3 个点的 points（多边形铜皮）')
      const bad = points.some((p) => !p || typeof p.x !== 'number' || typeof p.y !== 'number' || !isFinite(p.x) || !isFinite(p.y))
      if (bad) return fail('points 里的每个点都要有数值 x、y')
      const r = host.applyActions([{
        type: 'add-copper',
        layer: typeof args.layer === 'string' && args.layer.trim() ? args.layer.trim() : 'top',
        net: typeof args.net === 'string' && args.net.trim() ? args.net.trim() : undefined,
        points
      }])
      if (r.errors.length) return fail(r.errors.join('；'), r)
      return ok({ applied: r.applied })
    }
    case 'update_component': {
      const fp = findFootprintByRef(host, String(args.ref ?? ''))
      if (!fp) return fail('找不到元件 ' + String(args.ref ?? '') + '（位号如 R1）')
      const patch: { ref?: string; value?: string; desc?: string; side?: 'top' | 'bottom' } = {}
      if (typeof args.value === 'string') patch.value = args.value
      if (typeof args.newRef === 'string' && args.newRef.trim()) patch.ref = args.newRef.trim()
      if (typeof args.desc === 'string') patch.desc = args.desc
      if (args.side === 'top' || args.side === 'bottom') patch.side = args.side
      if (Object.keys(patch).length === 0) return fail('update_component 需要至少一个要改的字段：value / newRef / desc / side')
      const r = host.applyActions([{ type: 'update-footprint', id: fp.id, patch }])
      if (r.errors.length) return fail(r.errors.join('；'), r)
      return ok({ applied: r.applied, ref: patch.ref ?? fp.ref })
    }
    case 'update_trace': {
      const patch: { net?: string; layer?: string; width?: number; desc?: string } = {}
      if (typeof args.layer === 'string' && args.layer.trim()) patch.layer = args.layer.trim()
      if (typeof args.width === 'number') patch.width = args.width
      if (typeof args.net === 'string') patch.net = args.net.trim()
      if (typeof args.desc === 'string') patch.desc = args.desc
      if (Object.keys(patch).length === 0) return fail('update_trace 需要至少一个要改的字段：layer / width / net / desc')
      const r = host.applyActions([{ type: 'update-trace', id: String(args.traceId ?? ''), patch }])
      if (r.errors.length) return fail(r.errors.join('；'), r)
      return ok({ applied: r.applied })
    }
    case 'set_design_rules': {
      const pairs: [string, 'defaultTraceWidth' | 'defaultClearance' | 'defaultViaDrill' | 'defaultViaDiameter'][] = [
        ['traceWidth', 'defaultTraceWidth'], ['clearance', 'defaultClearance'], ['viaDrill', 'defaultViaDrill'], ['viaDiameter', 'defaultViaDiameter']
      ]
      const actions: AgentAction[] = []
      const merged = { ...host.getContext().doc.rules }
      for (const [argKey, key] of pairs) {
        const v = args[argKey]
        if (typeof v === 'number' && isFinite(v)) { actions.push({ type: 'set-rule', key, value: v }); merged[key] = v }
      }
      if (actions.length === 0) return fail('set_design_rules 需要至少一个数值参数：traceWidth / clearance / viaDrill / viaDiameter')
      const r = host.applyActions(actions)
      if (r.errors.length) return fail(r.errors.join('；'), r)
      return ok({ applied: r.applied, rules: merged })
    }
    // ---------- 原理图工具 ----------
    case 'get_schematic_summary': {
      const ctx = host.getContext()
      const sch = ctx.sch
      const nl = extractNetlist(sch)
      const ui = host.getUiState ? host.getUiState() : { activeLayer: 'top', grid: 0.5, mode: 'pcb' as const }
      const comps = sch.components.map((c) => c.ref + '(' + (findSymbol(c.kind)?.name ?? c.kind) + ' ' + (c.value || '') + ')@(' + num(c.x) + ',' + num(c.y) + ')' + (c.rotation ? 'r' + c.rotation : ''))
      const wires = sch.wires.map((w) => ({ id: w.id, points: w.points.map((p) => ({ x: num(p.x), y: num(p.y) })) }))
      const labels = sch.labels.map((l) => ({ id: l.id, text: l.text, x: num(l.x), y: num(l.y) }))
      return ok({
        name: sch.name,
        view: ui.mode,
        counts: { components: sch.components.length, wires: sch.wires.length, labels: sch.labels.length, nets: nl.nets.length },
        nets: nl.nets.map((n) => ({ name: n.name, auto: n.auto, pins: n.pins.map((p) => p.ref + '.' + p.pin) })),
        warnings: nl.warnings,
        components: comps,
        wires: wires.slice(0, 120),
        labels: labels.slice(0, 120),
        truncated: wires.length > 120 || labels.length > 120
      })
    }
    case 'list_schematic_components': {
      const sch = host.getContext().sch
      const q = String(args.query ?? '').trim().toLowerCase()
      const list = sch.components
        .filter((c) => !q || c.ref.toLowerCase().includes(q) || (c.value || '').toLowerCase().includes(q) || c.kind.toLowerCase().includes(q) || (findSymbol(c.kind)?.name ?? '').toLowerCase().includes(q))
        .map((c) => ({
          id: c.id,
          ref: c.ref,
          kind: c.kind,
          symbol: findSymbol(c.kind)?.name ?? c.kind,
          value: c.value,
          x: num(c.x),
          y: num(c.y),
          rotation: c.rotation,
          pins: c.pins.map((p) => {
            const w = schPinWorld(c, p.name) ?? { x: c.x + p.x, y: c.y + p.y }
            return { name: p.name, x: num(w.x), y: num(w.y) }
          })
        }))
      return ok({ components: list })
    }
    case 'get_schematic_netlist': {
      const nl = extractNetlist(host.getContext().sch)
      return ok({ nets: nl.nets.map((n) => ({ name: n.name, auto: n.auto, pins: n.pins.map((p) => p.ref + '.' + p.pin) })), warnings: nl.warnings })
    }
    case 'list_schematic_symbols': {
      const q = String(args.query ?? '').trim().toLowerCase()
      const all = schSymbolList()
      const qn = normName(q)
      const rows = all
        .filter((s) => !q || s.kind.toLowerCase().includes(q) || s.name.toLowerCase().includes(q) || normName(s.name).includes(qn))
        .slice(0, 40)
        .map((s) => ({ kind: s.kind, name: s.name, pins: s.pins.length, refPrefix: s.refPrefix, defaultValue: s.value, pcbLibraryId: schKindToPcbLibId(s.kind) }))
      return ok({ symbols: rows, total: all.length })
    }
    case 'place_schematic_component': {
      if (!host.applySchActions) return fail('当前编辑器不支持原理图操作')
      const def = resolveSchSymbol(String(args.kind ?? ''))
      if (!def) return fail('找不到原理图符号 ' + String(args.kind ?? '') + '，可用：' + schSymbolList().map((s) => s.kind).join(' / '))
      const x = Number(args.x), y = Number(args.y)
      if (!isFinite(x) || !isFinite(y)) return fail('place_schematic_component 需要数值坐标 x, y（原理图坐标 mm）')
      const act: AgentSchAction = {
        type: 'place-component',
        kind: def.kind,
        x,
        y,
        rotation: typeof args.rotation === 'number' ? args.rotation : 0,
        ref: typeof args.ref === 'string' && args.ref.trim() ? args.ref.trim() : undefined,
        value: typeof args.value === 'string' ? args.value : undefined
      }
      const r = host.applySchActions([act])
      if (r.errors.length) return fail(r.errors.join('；'), r)
      return ok({ applied: r.applied, component: r.results && r.results[0] ? r.results[0].component : undefined })
    }
    case 'update_schematic_component': {
      if (!host.applySchActions) return fail('当前编辑器不支持原理图操作')
      const sch = host.getContext().sch
      const key = String(args.ref ?? args.id ?? '').trim()
      if (!key) return fail('update_schematic_component 需要 ref（位号如 R1）或 id')
      const comp = sch.components.find((c) => c.ref.toLowerCase() === key.toLowerCase() || c.id === key)
      if (!comp) return fail('找不到原理图元件 ' + key + '（可用 list_schematic_components 查看位号）')
      const act: AgentSchAction = { type: 'update-component', id: comp.id }
      if (typeof args.value === 'string') act.value = args.value
      if (typeof args.newRef === 'string' && args.newRef.trim()) act.ref = args.newRef.trim()
      if (typeof args.x === 'number' && isFinite(args.x)) act.x = args.x
      if (typeof args.y === 'number' && isFinite(args.y)) act.y = args.y
      if (typeof args.rotation === 'number' && isFinite(args.rotation)) act.rotation = args.rotation
      if (act.value === undefined && act.ref === undefined && act.x === undefined && act.y === undefined && act.rotation === undefined) {
        return fail('update_schematic_component 需要至少一个要改的字段：value / newRef / x / y / rotation')
      }
      const r = host.applySchActions([act])
      if (r.errors.length) return fail(r.errors.join('；'), r)
      return ok({ applied: r.applied })
    }
    case 'add_schematic_wire': {
      if (!host.applySchActions) return fail('当前编辑器不支持原理图操作')
      const sch = host.getContext().sch
      let pts: Point[] = []
      if (typeof args.from === 'string' && typeof args.to === 'string' && args.from.trim() && args.to.trim()) {
        const a = resolveSchPin(sch, args.from)
        const b = resolveSchPin(sch, args.to)
        if (!a) return fail('找不到引脚 ' + args.from + '（写成 位号.引脚，如 R1.2；可用 list_schematic_components 查引脚）')
        if (!b) return fail('找不到引脚 ' + args.to + '（写成 位号.引脚，如 D1.1）')
        pts = [a.at, b.at]
      } else if (Array.isArray(args.points)) {
        pts = (args.points as Point[]).filter((p) => p && typeof p.x === 'number' && typeof p.y === 'number').map((p) => ({ x: p.x, y: p.y }))
      }
      if (pts.length < 2) return fail('add_schematic_wire 需要 from + to（引脚，如 "R1.2" 和 "D1.1"）或 points（≥2 个点）')
      const r = host.applySchActions([{ type: 'add-wire', points: pts }])
      if (r.errors.length) return fail(r.errors.join('；'), r)
      return ok({ applied: r.applied })
    }
    case 'add_net_label': {
      if (!host.applySchActions) return fail('当前编辑器不支持原理图操作')
      const text = String(args.text ?? '').trim()
      if (!text) return fail('add_net_label 需要 text（网络名，如 GND / VCC / LED_A）')
      const sch = host.getContext().sch
      let x = Number(args.x), y = Number(args.y)
      if (typeof args.pin === 'string' && args.pin.trim()) {
        const p = resolveSchPin(sch, args.pin)
        if (!p) return fail('找不到引脚 ' + args.pin + '（写成 位号.引脚，如 R1.1）')
        x = p.at.x
        y = p.at.y
      }
      if (!isFinite(x) || !isFinite(y)) return fail('add_net_label 需要 pin（如 "R1.1"）或数值坐标 x, y')
      const r = host.applySchActions([{ type: 'add-label', text, x, y }])
      if (r.errors.length) return fail(r.errors.join('；'), r)
      return ok({ applied: r.applied, text, x: num(x), y: num(y) })
    }
    case 'delete_schematic_objects': {
      if (!host.applySchActions) return fail('当前编辑器不支持原理图操作')
      const sch = host.getContext().sch
      const targets = Array.isArray(args.targets) ? (args.targets as string[]) : []
      const ids = new Set<string>()
      const notes: string[] = []
      for (const tRaw of targets) {
        const t = String(tRaw).trim()
        if (!t) continue
        const comp = sch.components.find((c) => c.ref.toLowerCase() === t.toLowerCase() || c.id === t)
        if (comp) { ids.add(comp.id); continue }
        if (sch.wires.some((w) => w.id === t)) { ids.add(t); continue }
        if (sch.labels.some((l) => l.id === t)) { ids.add(t); continue }
        if (t.startsWith('label:') || t.startsWith('net:')) {
          const name = t.slice(t.indexOf(':') + 1)
          const ls = sch.labels.filter((l) => l.text === name)
          if (ls.length) { for (const l of ls) ids.add(l.id); continue }
        }
        notes.push('找不到原理图对象 ' + t)
      }
      if (ids.size === 0) return fail('没有可删除的原理图对象（' + notes.join('；') + '）', { deleted: 0, notes })
      const r = host.applySchActions([{ type: 'delete', ids: [...ids] }])
      if (r.errors.length) return fail(r.errors.join('；'), { applied: r.applied, notes })
      return ok({ deleted: ids.size, applied: r.applied, notes })
    }
    case 'switch_view': {
      if (!host.switchMode) return fail('当前编辑器不支持切换视图')
      const v = String(args.view ?? '').trim()
      if (v !== 'sch' && v !== 'pcb') return fail('switch_view 的 view 只能是 "sch" 或 "pcb"')
      host.switchMode(v)
      return ok({ view: v })
    }
    case 'sync_schematic_to_pcb': {
      if (!host.syncSchToPcb) return fail('当前编辑器不支持原理图同步到 PCB')
      const r = host.syncSchToPcb()
      if (r.errors.length) return fail(r.errors.join('；'), r)
      return ok({ applied: r.applied })
    }
    default:
      return fail('未知工具 ' + name + '。可用工具：' + toolNames().join(', '))
  }
}
