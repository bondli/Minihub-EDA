---
name: new-board-bringup
description: 从需求到可检查 PCB 的标准流程：板框→元件放置→网络分配→布线→DRC
version: 1
tools: [set_outline, search_library, get_library_component, place_component, place_array, auto_assign_nets, set_net_targets, add_trace, add_via, run_design_tests]
---
# 新板 Bring-up 流程

## 1. 明确需求
从用户描述提取：电源输入、主控、接口、指示灯、尺寸限制、层数（默认 2 层）。
若信息不足，先按常见最小系统假设，并在最终回复里列出假设。

## 2. 板框
- 没有板框时用 `set_outline` 设置矩形板框（留出至少 3mm 边距）。
- 板框一般放在原点 `(0,0)` 向右下延伸，例如 60×40mm。

## 3. 元件库与放置
- `search_library` 找器件（关键词：电阻/电容/LED/排针/稳压器/连接器/MCU 等）。
- 用 `get_library_component` 确认封装焊盘数与尺寸。
- 先放连接器/大器件/主控，再放射频/电源附近的去耦电容和电阻。
- 元件之间至少留 2~3mm 装配间距；有极性/方向要求的元件记录旋转角。
- 同类多个元件用 `place_array` 排列，位号自动递增。

## 4. 网络分配
- 用 `set_net_targets` 批量标注网络（格式：`R1.1`、`C1.2`、`U1.8`）。
- 电源/地网络单独命名（如 `VCC`、`GND`、`+3V3`）。
- `auto_assign_nets` 只能补齐局部能推断的网络，不可完全依赖。

## 5. 布线
- 每条线用 `add_trace` 指定 `net`、`layer`（默认 top）、`width`、`points`。
- 布线尽量短、直，优先顶层；必须交叉时打过孔 `add_via` 切到底层再走回。
- 线宽：普通信号用默认线宽，电源提高（如 0.5~1mm）。
- 走线端点必须落在焊盘中心或相邻走线/过孔上，避免悬空。

## 6. 自检
- `run_design_tests` 检查；error 必须处理，warn 尽量处理。
- 最终回复：列出新增/修改对象、连接关系、DRC 结果与未解决问题。
