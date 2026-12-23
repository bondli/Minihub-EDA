---
name: power-and-decoupling
description: 电源与去耦布局规范：电源走线宽度、去耦电容就近摆放、过孔与铺铜建议
version: 1
tools: [get_board_summary, list_components, place_component, place_array, move_component, set_net_targets, add_trace, add_via, run_design_tests]
---
# 电源与去耦规范

## 去耦电容
- 每个电源引脚附近放 100nF 去耦电容，距离尽量 < 3mm，地端就近打过孔或短走线回地。
- 多个电源引脚就多放几个电容，不要只放一个。
- 电容沿电源方向排列，避免跨过信号线。

## 电源走线
- 电源/地主干走线比信号线宽：普通 0.5mm 起，1A 以上建议 1mm 或铺铜。
- 电源走线尽量短直，避免长距离细线和大环路。
- 换层时在附近多打过孔（1~2 个）降低阻抗。

## 检查
- 用 `set_net_targets` 确认所有电源焊盘都标注了同一网络（如 `VCC`、`+3V3`、`GND`）。
- 完成后 `run_design_tests` 检查悬空、线宽与间距。
