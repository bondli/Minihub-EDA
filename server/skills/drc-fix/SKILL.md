---
name: drc-fix
description: 读取 DRC 报告并按严重级别做最小化修复，每次修复后复跑检查
version: 1
tools: [run_design_tests, list_traces, get_component, set_trace_points, set_trace_point, move_trace, move_component, add_via, delete_objects]
---
# DRC 修复流程

1. 先 `run_design_tests` 获取最新问题列表（每条含 severity / message / ids）。
2. 按 `error` → `warn` → `info` 排序处理：
   - **无板框 error**：用 `set_outline` 补板框，位置覆盖全部元件并留边距。
   - **走线点不足/悬空**：查看走线端点坐标，用 `set_trace_point` / `set_trace_points` 把端点吸附到焊盘中心（用 `get_component` 或元件列表获取焊盘世界坐标），或删掉无用短线。
   - **间距不足**：移动走线（`move_trace` / `set_trace_point`）或移动元件（`move_component`），必要时切层并加过孔。
   - **线宽小于规则**：用 `set_trace_points` 等调整或评估改规则是否合理。
   - **Info 未标网络**：能确定网络的用 `set_net_targets` 补全；不确定的在回复里说明。
3. 每修一类问题就再跑一次 `run_design_tests`，确认没有引入新问题。
4. 不要为了“清零”而大范围重写布局；保持用户已有设计意图。
5. 最终回复给出：修复前后问题数量、每项修复动作、仍存在的告警及原因。
