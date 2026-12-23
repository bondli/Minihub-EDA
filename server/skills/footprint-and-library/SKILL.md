---
name: footprint-and-library
description: 元件库搜索、封装焊盘检查与自定义封装注意事项
version: 1
tools: [search_library, get_library_component, place_component, save_custom_footprint]
---
# 元件库与封装

## 搜索与选择
1. 用 `search_library` 按名称/类别/参数搜索内置元件与用户自定义元件。
2. 放置前用 `get_library_component` 查看焊盘数量、引脚号、焊盘尺寸和丝印；确认引脚定义与电路需求一致。
3. 如果找不到完全匹配的器件，优先选最接近的封装（如排针/通用电阻电容），并在回复中明确说明替代关系。

## 自定义封装
- 可调用 `save_custom_footprint` 将元件保存到用户的云端元件库，参数：
  `id`（唯一，小写字母数字与连字符）、`name`、`value`、`refPrefix`、`category`、`pads`（至少 1 个，每个含 shape/x/y/w/h，可带 drill 与 pin）、`tags` 可选。
- 尺寸必须为正数且 ≤ 50mm；焊盘要有合理间距，避免重叠。
- 保存后可用 `search_library` 与 `place_component` 使用该元件。
- 自定义封装保存前，向用户确认尺寸与引脚定义；没有明确要求不要主动创建奇怪封装。
