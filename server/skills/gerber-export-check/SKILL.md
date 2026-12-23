---
name: gerber-export-check
description: 导出 Gerber 前的检查清单：板框、DRC、层栈、网络、丝印与钻孔
version: 1
tools: [get_board_summary, run_design_tests, list_components, list_traces, list_vias, list_layers, list_copper]
---
# 导出前检查清单

1. **板框**：`get_board_summary` 确认 `board` 不为空、宽高合理、没有元件/走线在板框外。
2. **DRC**：`run_design_tests` 没有 `error`；`warn` 已处理或说明原因。
3. **层栈**：`list_layers` 确认铜层数正确（默认 2 层；4 层需确认内层用途）。
4. **网络**：`list_nets` 确认关键网络（电源、地、信号）都有走线和焊盘；对未标注网络做补全（`set_net_targets` / `auto_assign_nets`）后复查。
5. **布线**：`list_traces` 检查是否有悬空端点、极细线宽或异常绕线。
6. **过孔/钻孔**：`list_vias` 检查过孔尺寸是否接近规则默认值。
7. **输出**：向用户报告检查结果与未能自动解决的问题；服务端工具当前不直接生成 Gerber，提醒用户在桌面端使用导出功能。
