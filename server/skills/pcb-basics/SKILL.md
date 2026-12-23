---
name: pcb-basics
description: PCB 基础约定：坐标/层/网络/元件引用规则，工具调用顺序与修改安全边界
version: 1
tools: [get_board_summary, list_components, get_component, list_nets, list_traces]
---
# PCB 基础约定

## 工作原则
1. **先读后改**：修改前先 `get_board_summary`，需要细节时再按需查 `list_components` / `list_traces` / `list_vias` / `list_nets`。
2. **明确坐标**：单位毫米，原点在板框左上/设计原点。必须使用从工具结果中读到的真实坐标，不要凭空猜坐标。
3. **小步修改**：一次只做一类修改，改完用 `run_design_tests` 或对应查询复核。
4. **同错不过二**：同一工具连续失败两次时，停下来重新读数据/换思路，不要盲目重试。

## 数据模型
- 元件：`id` / `ref`（位号如 R1、U1）/ `value` / `x,y` / `rotation`（度，逆时针）/ `pads[]`。
- 焊盘：`id` / `pin` / `net` / `w,h`，位置相对元件中心。
- 走线：`id` / `net` / `layer` / `width` / `points[]`（至少 2 点）。
- 过孔：`id` / `net` / `x,y` / `drill` / `diameter`。
- 层：默认 `top` / `bottom`；多层为 `top, inner1...innerN, bottom`。
- 网络：`net` 为空表示未标注；未标注对象的间距检查会被跳过。

## 引用格式
- 元件：`R1` 或元件 `id`；具体焊盘：`R1.1` 或 `U1.2`。
- 走线：`trace:<id>`；过孔：`via:<id>`；整网：`net:<net>`。
- 删除：必须给出明确 `targets` 与可选 `ref`，不要空目标。

## 默认规则（来自板子 rules）
- 线宽默认 `defaultTraceWidth`；间距 `defaultClearance`；过孔 `defaultViaDrill/defaultViaDiameter`。
- 如需修改走线/过孔默认值，用 `set_design_rules` 并说明理由。
