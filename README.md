# Minihub EDA

简约的板级 EDA 桌面应用：桌面端画 PCB / 原理图、导入导出 Gerber，账号与项目云端同步，还有能看到别人作品的项目广场。（积分系统当前已封存并显示「正在开发中」；Agent 只能使用你自备密钥的模型，服务端内置托管模型已停用，见下文）

- **桌面端**：Electron 44 + React 18 + TypeScript + electron-vite + Tailwind CSS / shadcn-ui
- **服务端**（`server/`，独立工程）：TypeScript + Express 5 + MySQL 8（mysql2）+ `@earendil-works/pi-agent-core` / `pi-ai`（服务端 Agent），SSE 流式
- **发布目标**：Windows（electron-builder，NSIS 安装包 + 便携 zip）；线上地址 `https://davebella.top/minihub-agent`

## 功能

### 账号与云端同步
- 注册 / 登录（scrypt + salt 密码哈希，会话 token 存本地 `data/session.json`）、退出、改名字、改密码（重名会被 409 拦下）
- 项目（PCB `board` + 原理图 `sch` + 项目元件库 `library`）、聊天记录、个人自定义元件库都存云端 MySQL `minihub_eda`，换电脑登录同一账号即同步；首页提示「数据保存在云端（随账号同步）」
- 积分与充值（**已封存**）：左侧「积分」按钮保留，点进去只显示「积分系统正在开发中」占位；服务端 `/v1/points/*`、支付页 `/pay/:token`、广场激励 `POST /v1/showcase/:itemId/tip` 统一返回 403 `POINTS_UNDER_DEVELOPMENT`，不读写积分账本、不创建支付单；客户端积分页不再请求任何积分接口
- 更新检测：设置里「检查更新」，先查自己服务器的更新源 `GET /v1/app-update`，失败回退 GitHub Releases API；显示版本说明 + 安装包下载（走自己服务器，国内直连）

### 多人协作
- 首页项目卡片标注「个人」或「合作 · N 人」；顶部可按 **全部 / 个人 / 合作项目** 筛选，旁边有**项目搜索框**（按名称/所有者即时过滤）
- 首页布局保持原样，仅移除了底部的三张功能卡（元件库 / Gerber / Agent）
- 首页按钮 **「加入多人项目」**（原「创建示例板」位置）：输入项目所有者给的 8 位团队码（大小写不敏感），服务端校验通过后项目出现在列表里（新成员**默认只读**，需所有者在成员列表里改为「可编辑」）
- 进入 PCB 项目后顶栏有 **「多人协作」**按钮（弹窗）：
  - 所有者：`转为多人开发`（生成唯一团队码）↔ `转为私有（清除成员）`；显示团队码（一键复制）与成员列表，可把成员权限设为 **可编辑 / 只读**，或移除成员
  - 成员：查看所有者与自己在该项目中的权限、可退出协作项目；**成员界面不显示团队码**（首页项目卡片与协作弹窗都不显示，服务端也只对所有者下发 `teamCode`，非所有者拿到 null）
- 只读成员：编辑器顶部出现只读提示条，PCB / 原理图改动被拦截（服务端 `PUT board/sch` 也返回 403），仍可查看、缩放、导出、看 DRC；服务端还会拦截只读成员的保存
- 接口：`POST /v1/projects/join`、`GET/POST /v1/projects/:pid/collab`、`PATCH|DELETE /v1/projects/:pid/members/:userId`；列表 `GET /v1/projects` 返回 `role / collab / teamCode / ownerName / memberCount`；服务端 Agent `/v1/agent/run` 也允许成员访问协作项目
- 数据：`mh_projects` 新增 `collab / team_code`，新表 `mh_project_members`（migration `005_project_collab.sql`）；`pid` 加唯一索引
- 排序规则修复：migration `009_project_members_collation.sql` 把 `mh_project_members` 自动对齐到 `mh_projects.pid` 的 collation（老库两表 `utf8mb4_general_ci` vs `utf8mb4_unicode_ci` 不一致时，协作关联查询会 500）
- 说明：多人同时改同一块板是「后保存覆盖先保存」（非实时协同编辑）；切回私有会清空成员并让团队码失效

### 首页 / 项目管理
- 项目卡片列表（新建 / 打开 / 重命名 / 删除，带 PCB 缩略图与 元件 / 走线 / 过孔 / 铜区 统计）、搜索
- 新建项目、创建示例板、导入 Gerber、我的（账户）、积分（保留按钮，页面显示开发中）、设置
- 主题：浅色（默认）/ 深色 / 跟随系统；窗口背景：纯色 / 半透明 / 玻璃

### PCB 编辑器（Canvas 2D 自绘）
- 滚轮以鼠标为中心缩放（0.5 ~ 400 px/mm）、按住拖动平移、F 适应画布、顶部/左侧 mm 标尺、栅格吸附（可选栅格）
- 工具：选择、放置元件、走线（45° / 直角 / 任意，拖动松手或逐点，右键/回车/双击结束，W 换层打过孔，Backspace 回退）、过孔、焊盘（矩形 / 圆形 / 椭圆，孔径 >0 为通孔）、板框（矩形 / 多边形）、**铺铜**（快捷键 7，矩形拖拽或多边形逐点闭合；可选铺铜层与所属网络，草稿按铜层颜色预览）
- 走线可拖顶点/关节；拖末端按拐角规则重布整条线；根节点锁定
- 右键对象菜单（删除；带封装的元件另有「加入个人元件库」，已在个人库时弹提示不重复添加）；Delete、方向键微移、R 旋转、**B 把选中元件翻到另一面（顶/底层）**、F 适应、Ctrl+Z/Y 撤销重做、Ctrl+S 保存；自动保存（防抖）；拖动/走线顶点手势合并为一步撤销；未保存退出/关窗会提醒
- 编辑器顶栏：项目名过长时省略号显示（悬停可见全名），「已保存」徽章和工具按钮不收缩、不折行；窗口宽度 ≤1560px 时绘制工具只显示图标（悬停 title 有名称和快捷键），按钮仍多到放不下时顶栏横向滚动
- 左右面板可收起：点面板标题栏的收起按钮变成 36px 竖条（竖排标题），点竖条重新展开，画布自动适应腾出的空间
- 多层板：2 ~ 32 层（顶 / 底 / inner1…），可切换当前工作层、单独开关每层显示
- 属性面板：选中元件可改 位号 / 值 / X / Y / 旋转 / **所在面（顶层正面 / 底层背面镜像）** / **简介**；选中导线可改 网络 / 层 / 线宽 / **简介**；选中铺铜可改 网络 / 层、查看层/面积/节点数、删除；另有板级规则（默认线宽、安全间距、过孔孔径/外径）
- 画布悬停提示：鼠标停在元件 / 导线 / 过孔 / 铜皮上显示「名称 + 简介」（简介未填时显示元件库资料或线宽/节点数）
- **3D 视图**（顶栏「3D 视图」按钮切换，只读预览）：Canvas 2D 自写轨道相机——板子厚度与侧壁、元件立体盒 + 位号、焊盘、丝印、当前面的走线/铜区、过孔/钻孔；鼠标拖动 **360° 环绕旋转**（水平无限转，上下可越过板边直达到背面）、滚轮缩放、双击复位。**正面 = 顶层（元件在这一面，显示元件盒/丝印/顶层走线/焊盘）**；**背面 = 底层（不画元件，显示底层走线/铜区/过孔/钻孔）**；左上角标注当前是正面还是背面，板面印 TOP/BOTTOM，右下角有 XYZ 坐标轴；再点顶栏按钮（此时显示「2D 编辑」）回到编辑器
- 元件库：**143 个内置元件**（电阻 0402/0603/0805/1206/2512、电容 0402~1206 与钽/电解电容、电感、二极管/LED、三极管/MOS、LDO/DC-DC/充电芯片、SOIC/TSSOP/QFP/QFN/DIP、排针/排母/端子/JST/Type-C、晶振、按键/拨码/编码器、保险丝、安装孔、CR2032、蜂鸣器/继电器/OLED 等）；**自定义元件**（画布式手绘：焊盘/直线/矩形/圆/多边形/折线，滚轮缩放，右键删除，同名校验），云端同步；支持导入/导出库
- **个人元件库与项目元件库分开**：个人库跟随账号（`/v1/library`，本机 localStorage 缓存兜底），项目库随项目存服务器（`GET/PUT /v1/projects/:pid/library`），**项目团队成员共用**（只读成员不能改），换项目不会带过去。左侧面板顶部按来源分「全部 / 内置 / 项目 / 个人」并显示数量，列表项带来源徽标（项目 / 个人）；「全部」按内置 > 项目 > 个人去重。**Gerber 导入反推的封装写入项目元件库**（团队共用），不会自动进个人库；在元件库条目或画布元件上右键「加入个人元件库」可复制一份到个人库（已在则弹「已在个人元件库」提示）。内置/项目/个人库统一查询：属性面板简介、画布悬停、3D 视图、原理图与 Agent「放置元件」都能识别。**项目里已有的元件自动归入项目元件库**：板上已放置、但不在内置库里的 footprint（包括旧项目里库条目已丢失的导入件）会按板上的焊盘/丝印还原成定义，以「项目·在用」徽标出现在项目页签（随项目共享，不需另存一份）。**支持删除**：个人库条目与项目库条目悬停右上角垃圾桶或右键「从个人/项目元件库删除」，确认后同步到账号云端/项目库（读云端最新再整表写回，避免覆盖队友的其它条目；读改写串行执行）；「项目·在用」的派生条目不能单独删（从板上移除对应元件后自动消失），只读成员不能删项目库条目（服务器同样拒绝）
- 导入 Gerber 对话框：自动识别图层映射（按扩展名优先：`.GTL/.GBL/.GTO/.GBO/.GKO/.GTS/.GBS/.GTP/.GBP`）、钻孔文件检测、文件多时列表可滚动；**导入时从焊盘 / 钻孔 / 丝印反推元件**（见下方 Gerber 章节），导入结果里的封装写入本项目的项目元件库（团队共用）

### 原理图编辑器（顶栏「原理图 / PCB」切换）
- 13 种内置符号：电阻、电容、电感、二极管、LED、GND、VCC、IC-8、排针 2P/4P、按键、晶振、测试点
- **添加自定义元件**：原理图左侧符号面板顶部「＋ 添加自定义元件」→ 填名称、位号前缀、默认值、引脚名称（逗号/换行分隔，1~2 脚画成横向元件，3 脚以上自动排成左右两列 IC）、可关联个人元件库里的 PCB 封装；保存到当前账号的自定义元件库（`PUT /v1/library`，带 `symbol` 定义），「保存并放置」后直接在画布上放置。关联了封装的自定义元件「更新到 PCB」时会按 `libraryId` 实例化对应封装；未关联封装的只用于原理图。原理图左右栏也可收起/展开（标题栏收起按钮 → 36px 竖条 → 点竖条展开）。**自定义原理图符号可删除**：悬停符号条目右上角垃圾桶 → 确认后同时从账号云端和本机个人库移除（已放置在原理图里的元件保留、不再画符号外观；若正在放置该符号则退出放置）
- 工具：选择、放置、导线（引脚/网格起线，正交拐角，拖动或逐点，右键/双击完成）、网络标签；导线可拖关节/末端
- **网络标签精准放置**：放置时按「引脚 → 最近导线点（垂足/端点）→ 栅格」吸附，标签锚点（左中小圆点）落在引脚或导线上即与该引脚/导线电气相连；放置前有半透明预览；选择工具下可直接拖动标签重新吸附微调；右键标签可删除
- **右键菜单**：在画布任意模式下（选择 / 放置 / 导线）右键点到元件、导线或网络标签都会选中并弹出菜单（元件 / 导线 / 网络标签 + 「删除」），点删除即移除；只读成员不能修改时不弹删除菜单
- **网表**：按「引脚 / 导线 / 网络标签 / 电源符号（GND、VCC 等）」自动提取网络（几何连通：导线端点落在另一段导线上算 T 型连接，交叉不算连接；同名标签/电源符号合并为同一网络；未命名的多引脚网络自动命名 N1、N2…），顶栏「网表」弹窗查看每个网络的引脚列表与告警
- **更新到 PCB**：把原理图元件按位号/封装映射成 PCB 元件并自动排布（已存在的位号跳过），同时把网表按「位号 + 引脚号」写入对应焊盘的 `net`（已有元件只更新焊盘网络）


### 网表 / 飞线 / 连通性检查（PCB）
- **网表**（顶栏按钮）：按焊盘 `net` 分组，检查焊盘 / 走线 / 过孔是否真实连通（同网络、同层、几何接触：走线-走线、走线-焊盘、过孔/通孔焊盘跨层）；弹窗列出每个网络的引脚、是否已连通、还差几条飞线
- **飞线**（顶栏开关，默认开）：未连通块之间画琥珀色虚线（每网络按最近连通块合并，逐条消除），开关可隐藏
- **铺铜参与连通**：带网络的多边形铜皮（顶/底/内层均可）与同网络焊盘、走线、过孔几何接触即视为连通，可用来把同网络焊盘连成一片、消除飞线
- **DRC 铺铜短路检查**：铺铜与不同网络的焊盘、同层走线、过孔、同层铜皮重叠时给出错误（报出冲突对象）；制造文件按多边形（G36/G37）输出铺铜
- 状态栏显示 `网络 N · 飞线 M`；**DRC / 制造前检查**对未连通网络给出警告（不阻塞导出）
- 制造文件包新增 `-NETLIST.csv`（Net,Reference,Pin,Footprint,Side，按网络/位号/引脚排序）


### Gerber / 钻孔
- 导入：ZIP 解包、RS-274X 解析（光圈、D01/D02/D03、G01/G02/G03、G36/G37、LPD/LPC）、Excellon 钻孔解析、导入对话框（图层映射、无钻孔文件告警）；导入的 Gerber 坐标与钻孔一样做 Y 翻转，与内部坐标系对齐（导出→导入可还原位置）
- 铜层线/弧（D01/G01/G02/G03 笔画链）导入为**可编辑导线**（`doc.traces`：可点选改线宽 / 网络 / 层、拖端点改路径、删除），多边形铜区（G36/G37）仍按铜皮处理；**旧项目迁移**：打开历史导入的项目时自动把铜层里 `shape: "trace"` 的走线铜区转成导线（保存后落库）。
- 点选优先级：当前层焊盘 → 当前层导线 → 过孔 → 当前层铜皮 → 当前层元件本体框 → 其它层对象；因此焊盘不会被压在下面的走线/铜皮抢走，元件可正常点选、拖动。
- **飞针真值优先（flyingProbe.ts）**：ZIP 里带有 EasyEDA 导出的 `FlyingProbeTesting.json`（飞针测试文件）时，元件位号、所在层、坐标、引脚号、焊盘尺寸/形状/钻孔、网络名直接取该文件的真值（mil 自动换算 mm；自动匹配 Y 轴方向；旋转过的 oval/rect 焊盘以 Gerber 上实际画出的朝向为准；同位置顶层/底层重复的通孔盘一起并入焊盘、不残留铜区）。实测 3 块带真值的板（17/15/5 个元件、81/43/18 个引脚）元件数与全部引脚（位号、坐标、尺寸、钻孔、网络）0 错误。没有该文件时回退到下面的几何推测；若飞针文件与 Gerber 焊盘对不上（命中率 < 40%，例如不是同一块板）也放弃真值
- **导入反推元件（importComponents.ts）**：把铜层 D03 闪绘焊盘（rect/circle/oval）、钻孔、丝印笔画按几何关系分组推测成元件封装——**只按焊盘几何聚类，不拿丝印分组**（真实 Gerber 的电阻丝印常拆成左右两个括号，每个只靠近一个焊盘，按丝印圈会把一颗电阻拆成两个单脚测试点）：
  - **先切等距连续段再配对**：每一行/列的焊盘先按「尺寸相近 + 间距一致（±8% 或 0.03mm）」切成连续的等距段（相邻段之间可以混着别的元件、间距不同就断开；第 1 脚方盘+其余圆盘这类尺寸接近的方形焊盘算同一种）。a4243e1 按整行配对，真实板上同一行混着多个元件，导致 TSSOP-20/SOIC-16 被拆成一堆假电阻、芯片丝印挂不上被丢；现在只拿等长、对齐、等距的两段配对
  - 四边引脚（QFP/QFN：左右两列等数等距引脚 + 上下整排引脚；上下排允许与侧边焊盘朝向相差 90°）→ 一个多脚元件
  - 双排同数、对齐、等距（SOIC/SOP/TSSOP/SOT-23-6）→ IC；一排比另一排多一个且间距成 2 倍（SOT-23-5 类 3+2）→ 5 脚 IC
  - 同排 2 个等大焊盘 + 对面正中 1 个，且丝印外框同时盖住 ≥2 个焊盘（SOT-23 类）→ 3 脚三极管；没有外框丝印的 T 形摆放留给两两配对，避免把两颗电阻误并成三极管
  - 均匀单排 ≥3 个：带钻孔或间距 ≥2.2mm 才当排针；SMD 小间距的一排（一排 0603/0805 电阻）留给配对
  - **带丝印外框的大焊盘（先于两两配对）**：两个 ≥1.9mm 的等大焊盘同排/同列，且有丝印岛把两盘整个包住且跨度 ≥ 间距×0.8（电池座的大矩形框），或丝印外形居中夹在两盘中点、尺寸比焊盘跨距小（轻触按键的圆形丝印）→ 合并成一个两脚器件。间距或外框 ≥20mm → 位号前缀 `BT`（电池座）；居中丝印 + 焊盘 ≥2.2mm → `SW`（按键/开关）；其余 → `J`。这一步必须早于按距离配对：两颗并排按键相邻的内侧焊盘只隔 6mm，按距离会被误配成一颗两脚件；外框丝印岛直接归该元件，不再参与后面的丝印归属
  - 两两配对：同排/同列、形状尺寸相同（±20%+0.08mm）、中心距 0.55~7mm（0603≈1.8、0805≈2.0、1206≈3.2）→ 2 脚元件（位号前缀 R）；并列时按位置从左到右配对；两个等大矩形贴片焊盘按中心距命名封装猜测（0402/0603/0805/1206，仅用于命名）；又大又远（短边 ≥1.6mm 且间距 ≥4mm）的焊盘不在这里按距离硬配，只认上一条的丝印框
  - 剩余单焊盘 → 测试点 TP；引脚带孔则从钻孔文件配对钻孔；小圆形带孔盘（≤1.35mm、孔≤0.75mm）识别为过孔，底层与顶层通孔重合只保留一份
  - **丝印归属**：丝印岛（连通笔画）按外框最近且几何相容原则整体挂到最接近的元件上（同一元件可挂多个岛，如电阻两端的括号）；已被电池座/按键认领的外框岛跳过；跨过 >4 个元件外框、比元件大出 2.5mm 以上、或总尺寸 >30mm 的丝印（板名/logo/定位线）丢弃
- 反推得到的封装按镜像无关的规范键去重，写入**当前项目的项目元件库**（随项目存服务器、团队共用：`GET/PUT /v1/projects/:pid/library`；不写个人库），并在板上按推测位号（R / Q / U / J / TP / SW / BT）实例化、设好所在面；原焊盘铜区与匹配钻孔从铜层/钻孔表移除（转由元件焊盘承载），丝印升级为元件丝印；导入结果对话框显示识别到的元件/封装数量。项目库条目在元件面板「项目」分类可见，需要复用到其它项目时右键「加入个人元件库」
- 局限（**没有** `FlyingProbeTesting.json` 时）：Gerber 不含位号、器件值、引脚定义，所以位号前缀、封装名（`Gerber 导入 nP 0603 宽×高mm`）、引脚号（按行排序，双排蛇形）都是推测，可在编辑器属性面板改名；仅靠几何分不出 R/C/L/D（两脚贴片统一按 R 命名）；电池座/按键/连接器按丝印外框与焊盘尺寸推测，外形不典型的可能认错前缀，但焊盘与丝印归属仍正确；45° 斜放的阵列/带散热焊盘的 QFN 散热盘可能识别不完整；旧版本导入时已拆错的元件不会自动合并，需要重新导入一次 Gerber
- 导出（顶栏「导出制造文件」）：支持 **完整制造文件包（推荐，可打样）** 或仅 Gerber + 钻孔；RS-274X（X1）与 Gerber X2 两种格式都可打完整包：
  - 铜层 `.GTL` / `.GBL` / 内层 `.G1` `.G2` …（按元件所在面分顶/底层，底层焊盘/丝印镜像输出）
  - 阻焊 `.GTS` / `.GBS`（焊盘单边外扩 0.05mm，通孔两面开窗，过孔盖油）、钢网 `.GTP` / `.GBP`（仅 SMD 非通孔焊盘）
  - 丝印 `.GTO` / `.GBO`（按元件所在面拆分）、板框 `.GKO`
  - Excellon 钻孔 `.TXT`（金属化 PTH）+ `-NPTH.TXT`（非金属化，有才输出，KiCad 风格小数格式）
  - 贴装文件：`-BOM.csv`（Reference,Value,Footprint,Side,Description）、`-CPL.csv`（Designator,Val,Package,Mid X,Mid Y,Rotation,Layer，Y 与 Gerber 同向翻转）、`-NETLIST.csv`（Net,Reference,Pin,Footprint,Side，由 PCB 焊盘网络标注导出）、**飞针测试文件 `FlyingProbeTesting.json`**（mm，元件位号/层/坐标/角度 + 每引脚坐标/层/类型/网络/焊盘形状尺寸/钻孔，Y 与 Gerber 同向；重新导入本制造包时按它还原位号、引脚号、网络与封装）与 `README.txt` 文件清单/工艺约定
  - **制造前检查**：导出前自动跑板框/焊盘/钻孔/线宽/位号检查 + DRC，问题按错误/警告列出，可「返回修改」或「仍然导出」

### 项目广场（推荐）
- 列表 + 搜索；发布自己的项目（选项目、名称、说明、标签、可选 Gerber、是否允许下载；同用户同名发布 409）；删除、关注 / 取关、用户主页
- 详情页：**板图预览**（与编辑器同一套 `canvasRenderer`，同配色/网格/标尺/层；点击进入**全屏查看**）
  - 全屏：以鼠标为中心的滚轮缩放、按住拖动平移、双击或「适配窗口」复位；换层（全部 / 各铜层）、板框、钻孔开关
  - 悬停：与编辑器同一套 `hoverInfo` 文案（元件 / 导线 / 过孔 / 铜皮 的名称 + 简介）
- **原理图预览**：已发布项目带 `sch` 时显示，只读 SVG，点击全屏查看（元件/导线带悬停说明）
- **广场 3D 视图**：详情页「项目预览」标题旁有「**3D 预览**」按钮，全屏观看工具栏里也能在「2D 平面 ↔ 3D 立体」间切换；3D 里同样支持 360° 拖动旋转（可转到背面看底层）、滚轮缩放、双击复位
- Gerber 文件：查看内容、单文件下载、下载全部 ZIP（`makeZip` store，UTF-8）；作者不允许下载时仅作者可下、其他人 403

### 广场点赞与激励
- **列表卡片上可直接点赞 / 激励**（不用点进详情）：点赞后按钮变成红底白字「已点赞 · N」并带爱心粒子；激励按钮保留但显示「激励 · 正在开发」/「激励作者 · 正在开发」，点击只弹出「积分系统正在开发中」提示，不再发起激励请求
- **点赞**：详情页「点赞 · N」按钮，点一下点赞、再点取消（切换）；列表卡片显示赞数
- **激励作者（已封存）**：按钮保留、点击弹「积分系统正在开发中」；服务端 `POST /v1/showcase/:itemId/tip` 返回 403 `POINTS_UNDER_DEVELOPMENT`（封存前规则：读者扣 15 积分，平台手续费 6，作者到账 9，事务内写 `mh_pub_tips` 与两笔流水）
- 详情/列表仍返回 `liked / likeCount / tipCount / tipTotal`（历史数据只读展示：此前已收到的激励次数/净额）
- **粒子动效**（`components/ParticleBurst.tsx` + `home.css`）：点赞成功 → 爱心粒子扩散上浮（激励封存期间不再触发金币粒子，纯 CSS 动画播完自动消散）
- 数据表：`mh_pub_likes(project_id,user_id)`、`mh_pub_tips`（migration `006_showcase_likes_tips.sql`）；接口 `POST /v1/showcase/:id/like`（可用）、`POST /v1/showcase/:id/tip`（已封存，403）

### 广场「个人项目管理」与浏览数
- 推荐页右上角「发布项目」左侧的「**个人项目管理**」按钮 → 列出我发布到广场的全部项目
- 顶部 4 个汇总卡：总浏览数 / 总点赞数 / 总激励数 / 激励到账积分；每个项目显示缩略图、名称、描述、发布日期、Gerber 数、下载权限，以及 `浏览 N`、`点赞 N`、`激励 N 次`、`到账 N 积分` 徽章，可「查看」「更新到目前项目」或「删除」
- **更新到目前项目**：把广场上的 `doc / sch / preview / updatedAt` 刷新为云端里对应项目的最新内容（发布时记录 `source_pid`；旧发布按同用户同名项目匹配）；原项目已被删除或改名时弹出「更新失败」提示框说明原因；接口 `POST /v1/showcase/:itemId/refresh`，migration `008_showcase_source_pid.sql`（`mh_pub_projects.source_pid`）
- 浏览数口径：**其他登录用户打开项目详情**才计 1 次；**作者本人查看不计**；**同一用户对同一项目每天最多计 1 次**（`mh_pub_views` 主键 `(project_id, viewer_id, day)` 去重 + `INSERT IGNORE`）；详情页元信息显示「N 次浏览」
- 接口：`GET /v1/showcase/mine`（我的发布，含统计）；列表 / 用户主页 / 详情响应均带 `views`；migration `007_showcase_views.sql`（`mh_pub_projects.views`、`mh_pub_views`）

### Agent（仅自备模型；内置托管模型已停用）
- 编辑器顶栏 ✦ 按钮打开 Agent 面板：支持流式对话、工具卡片（运行中/成功/失败）、只读计划模式、停止生成、撤销整轮修改（22 个工具、快照注入保留不变）
- **只能使用你自备的模型**：在 设置 → Agent 模型（或面板右上角 ⋯ → 设置）填写自己的 OpenAI 兼容服务 Base URL、API Key，探测并选择默认模型；三项均必填，`enabled` 恒为真。请求由客户端**直连**你填写的 Base URL（`{baseUrl}/models`、`{baseUrl}/chat/completions`），不经过 Minihub 服务器、不使用登录账号 token，也不回退到服务端托管模型或本地离线兜底
- 未配置时面板显示「未配置模型」，发送只给出配置引导、不发任何网络请求；**Agent 与积分无关**：面板与设置不显示积分/余额/扣费文案，对话过程不调用任何积分/激励 IPC
- 服务端内置托管模型（`UPSTREAM_API_KEY`）已停用：`POST /v1/agent/run` 与 `POST /v1/chat/completions` 在触达上游、积分校验与扣费之前直接返回 503 `AGENT_HOSTED_MODEL_DISABLED`（文案不含积分）；`GET /v1/agent/skills` 仍返回静态技能列表。积分系统封存（`/v1/points/*`、`/pay/:token`、广场激励均 403 `POINTS_UNDER_DEVELOPMENT`）与 Agent 停用相互独立
- API Key 仅保存在本机（`minihub.agent.config`）；`src/renderer/src/agent/llm.ts` 中 `probeModels` / `callModel` 只读取配置里的用户 API Key

### 插件生态（插件市场 / 外观 / 创造模式）
- 侧栏「插件」进入插件生态：「插件市场」（公开插件，可按名称/作者/标签搜索、按分类筛选、按最近更新/最热/名称排序，查看详情与版本历史后下载安装到本机）、「已安装」（启用/停用、卸载、运行插件命令、查看注册的 Agent 工具与面板按钮）、「我的插件」（私有与公开）、「已上传市场」
- 上传插件 ZIP（≤3 MB，内含 `minihub-plugin.json` 清单、入口 `src/index.js`（可用 .mjs/.cjs）与可选 README/图标）：服务端校验清单、入口语法与 ZIP 路径，拦截非法路径；同一账号同一插件 ID 再次上传为覆盖更新并记录版本；已公开插件可发布新版本（版本号必须大于当前版本，保留已编辑的名称/简介/分类/标签）
- 「Agent 开发插件」= 创造模式：左侧对话、右侧草稿文件（`minihub-plugin.json` / `src/index.js` / `README.md`），可用自备模型让 Agent 生成/修改，也可手动编辑；支持新建模板草稿、校验、导出 ZIP、安装到本机（dev）与上传到云端（公开/私有）。未配置模型时仍可手动编写、校验、安装
- 插件运行时：安装包写入数据目录 `plugins/installed/<插件ID>/`，入口 `module.exports = { apply(ctx) }` 可注册 Agent 工具（自动并入内置 Agent 的工具列表与只读判定）、命令与前端面板（编辑器插件栏、顶栏按钮、侧栏/区域/浮层等）；停用后不再加载
- 外观页：「外观美化」汇总界面类插件提供的壁纸/风格/护眼/缩放等面板，并保留「主题与背景设置」入口
- 服务端接口 `/v1/plugins`（需登录）：`GET /market`、`GET /mine`、`GET /:id`、`GET /:id/download`、`POST /`（上传/覆盖）、`PATCH /:id`（作者编辑展示信息/可见性）、`POST /:id/versions`（发布新版本）、`DELETE /:id`；数据表 `mh_plugins` 与 `mh_plugin_versions`（migration `011_plugins.sql`、`012_plugin_versions.sql`，老库重启服务端时自动建表）

### 更新源与发版
- 服务器托管更新源：`GET /v1/app-update`（读 `releases/app-update.json` 并补全下载 URL）、nginx 静态 `/minihub-agent/releases/`、`POST /v1/admin/upload`（header `X-Upload-Token` = `.env` 的 `UPLOAD_TOKEN`，流式写盘）
- 一键发版：双击 `发布更新.cmd` → `scripts/release.mjs`（手填版本号与说明 → 改版本号 → 构建 → 打包 → `tar.exe` 压便携 zip → 上传 exe/zip/清单 → 本地 git commit）
- 只上传更新源：`node scripts/publish-update.mjs --version x.y.z --file "dist/…Setup x.y.z.exe" --portable "dist/….zip"`（上传口令读 `minihub-eda/.update-token`，已 gitignore）
- 发布记录：GitHub Releases <https://github.com/bondli/Minihub-EDA/releases>

### 本版不做
- 拼板（Panelization）、阻抗控制/盲埋孔、3D 模型；不做本地 LLM 推理，模型由上游 API 提供

## 目录结构

```
minihub-eda/
├─ src/main/             Electron 主进程：窗口、项目 / 聊天 / 广场 / 元件库 / 积分 / 插件 IPC、认证、更新检测、ZIP；plugins.ts（插件 ZIP 解析校验、本机安装/启停/卸载、草稿、插件市场与上传转发）
├─ src/preload/          contextBridge 暴露 window.minihub（API 类型在 api.ts）
├─ src/renderer/src/
│  ├─ home/              首页（项目列表、推荐广场 ExploreView、积分 PointsView）
│  ├─ auth/              登录页、我的（Account）
│  ├─ editor/            PCB 编辑：EditorView / EditorCanvas（指针交互）/ canvasRenderer（绘制）/ tools（命中测试）/
│  │                     PropertiesPanel / LayersPanel / LibraryPanel / AgentPanel / BoardCanvasView（广场只读查看）/ hoverInfo
│  ├─ sch/               原理图：SchView / SchCanvas / symbols / schStore
│  ├─ agent/             Agent：types / host（IAgentHost + checkpoint/rollback）/ tools（内置工具 + 插件工具）/ llm（流式引擎）/ drc / suggestions / chatHistory
│  ├─ plugins/           插件生态：uiHost（样式/壁纸/缩放/存储）、runtime（加载已安装插件、注册工具与命令、面板布局）、PluginPanels、pluginAgent（创造模式提示词、草稿校验与工具）、pluginManifest、PluginsView（市场/已安装/我的/已上传）、PluginFrontendBar、PluginStudioView（创造模式）
│  ├─ gerber/            Gerber 274X 解析导出、完整制造文件包（铜/阻焊/钢网/丝印/钻孔/BOM/CPL/NETLIST/README）、制造前检查 presubmit、Excellon、importGerber（含 Y 翻转/焊盘/丝印提取）、flyingProbe（FlyingProbeTesting.json 真值反推）、importComponents（无真值时的几何反推）、ImportDialog
│  ├─ netlist/           schNetlist（原理图按几何/标签/电源符号提取网表）、connectivity（PCB 焊盘/走线/过孔/铺铜连通判定 + 飞线生成）
│  ├─ store/             pcbStore（reducer + 全部 PcbAction）
│  ├─ library/           内置元件库 catalog（143 个）/ schema、custom（个人/项目元件库运行时：个人云端+缓存、项目随项目加载；添加/删除串行读改写、板上在用的自动归入项目库、订阅与 findAnyComponent / listAllComponents）、projectComponents（板上已有 footprint → 元件库定义还原）
│  ├─ components/        shadcn 组件（button/card/input/dialog/select/tabs…）+ SettingsDialog
│  ├─ types/             pcb / sch / library / layers / ipc
│  ├─ styles/            app.css / editor.css / home.css / theme.css（含原生 select 深/浅色适配）/ tailwind.css
│  ├─ lib/               几何工具 geo / utils
│  └─ App.tsx            路由（登录门 → 首页 / 编辑器）、主题与背景
├─ server/               服务端独立工程（见下）
│  ├─ src/               index / app（Express 装配）/ config/env / db（pool、migrate）/ middleware / routes / services / domain / agent / cli
│  ├─ migrations/        版本化 SQL 表结构（mh_users / mh_projects（010 起含 library 项目元件库列）/ mh_chats / mh_library / mh_pub_* / mh_points_* …）
│  ├─ skills/            内置 EDA Skills（SKILL.md）
│  ├─ tests/             vitest 测试
│  ├─ .env.example       环境变量样例（DB_*、UPSTREAM_*、PORT、UPLOAD_TOKEN、UPDATE_DIR、PUBLIC_BASE_URL…）
│  ├─ ecosystem.config.cjs   PM2 配置
│  └─ README.md          服务端说明
├─ scripts/              start-local.mjs（一键启动：dev 连本地服务端、built 连线上服务器）/ release.mjs（一键发版）/ publish-update.mjs（上传更新源）
├─ build/                图标、afterPack（rcedit 写 exe 图标与版本）、rcedit
├─ docs/                 AGENT.md / FILES.md / PRODUCT.md / SERVER_TS_DESIGN.md 等
├─ 启动-已构建版.cmd     用已构建的桌面端连接线上服务器（scripts/start-local.mjs built）
├─ 启动-开发模式.cmd     起本地服务端 + 桌面端开发模式（tsx watch + electron-vite dev）
└─ 发布更新.cmd          一键发版（见上）
```

## 快速开始

### 环境
- Node.js ≥ 20（推荐 22 / 24 LTS）与 npm
- MySQL 8，库名 `minihub_eda`（表结构由 `server/migrations` 自动维护）
- 可选：OpenAI 兼容上游（默认 DeepSeek `https://api.deepseek.com/v1`，`UPSTREAM_API_KEY`）

### 服务端（`server/`）
```bash
cd server
npm install
cp .env.example .env     # 填 DB_HOST/DB_PORT/DB_USER/DB_PASSWORD/DB_NAME、UPSTREAM_API_KEY（或用自己的 key）、PORT=8888 等
npm run migrate          # 建表 / 升级表结构（服务启动时也会自动迁移）
npm run dev              # tsx watch src/index.ts → http://127.0.0.1:8888/health
# 生产：npm run build && npm start（或 pm2 start ecosystem.config.cjs）
```

- 管理命令：`npm run admin -- user --user <名>`（查用户/积分）、`add-points`、`gen-codes`、**`reset-password --user <名> --password <新密码>`**（管理员重置密码：写入新的 scrypt 哈希并清掉该用户会话，需重新登录）

`.env` 关键项：`PORT`、`DB_*`（`mysql2` 连接池已开启 `allowPublicKeyRetrieval` 以支持 MySQL 8 的 `caching_sha2_password`）、`UPSTREAM_BASE_URL` / `UPSTREAM_API_KEY` / `UPSTREAM_MODEL`、`UPLOAD_TOKEN`（更新源上传口令）、`UPDATE_DIR`、`PUBLIC_BASE_URL`。

### 桌面端（仓库根目录）
```bash
npm install
npm run dev              # electron-vite dev
npm run typecheck        # tsc --noEmit
npm run build            # electron-vite build → out/
npm run dist:win         # 打 Windows 安装包（dist/）；平时改代码只需 build，不必打包
```
- Windows 一键启动（需要 Node 在 PATH）：`启动-开发模式.cmd`（起本地服务端 8888 + 开发模式）/ `启动-已构建版.cmd`（已构建产物，连接线上服务器，与安装版同源）
- 默认服务端地址：`https://davebella.top/minihub-agent`（可用环境变量 `MINIHUB_AUTH_BASE` 指向本地，例如 `http://127.0.0.1:8888`）；更新源默认同域 `/v1/app-update`（可用 `MINIHUB_UPDATE_BASE` 覆盖）
- 本机数据目录：`data/`（可用 `MINIHUB_DATA_DIR` 指定）——`session.json` 登录态、下载兜底 `gerber-download/` 等；已构建版与安装版共用默认用户数据目录（`%APPDATA%\minihub-eda`），登录态互通
- **macOS 打包**：Windows 本机无法打 mac 包，改走 GitHub Actions 工作流 `.github/workflows/build-mac.yml`（Actions → Build macOS package → Run workflow）：在 macos-15 上分别打 arm64（Apple Silicon）与 x64（Intel）的 `.dmg` + `.zip`，DMG 自动挂到 GitHub Release 同名 tag（工作流里的版本号/artifact 名当前写死为 0.3.2，发新版需同步改）；CI 临时安装 electron-builder 26（24.x 不兼容 Electron 44 的 helper plist 结构），并显式下载 darwin 的 Electron zip 作 `electronDist`（Electron 44 已取消 npm postinstall 下载，本地新 `npm ci` 后需 `npx install-electron` 还原 Windows 的 `node_modules/electron/dist`）。产物只做 ad-hoc 签名（`mac.identity: '-'`、`hardenedRuntime: false`，无 Apple 开发者证书、未公证）：首次打开若提示「无法验证开发者/已损坏」，右键 → 打开，或在终端执行 `xattr -cr "/Applications/Minihub EDA.app"` 后再打开

## 发版流程（维护者）
1. 改代码、确认 `tsc` 与构建通过
2. 双击 `发布更新.cmd`（或 `node scripts/release.mjs --version 1.0.0 --notes "更新说明"`），手填版本号与说明；脚本自动：改版本号 → 构建 → electron-builder 打包 → 压便携 zip → 上传到服务器更新源（`app-update.json` 立即指向新版） → 本地 `git commit`
3. `git push`；可选在 GitHub Releases 挂同名 tag 与安装包
4. 客户端「检查更新」或启动时静默检查即可看到新版本（需 ≥0.2.2 的客户端）

## 文档
- [docs/AGENT.md](docs/AGENT.md)：内置 Agent 细节（工具、引擎、事件流、计划模式、撤销）
- [docs/FILES.md](docs/FILES.md)：逐文件用途索引
- [docs/PRODUCT.md](docs/PRODUCT.md)：产品说明与用户旅程
- [docs/SERVER_TS_DESIGN.md](docs/SERVER_TS_DESIGN.md)：服务端（TS / Express / MySQL / pi-agent-core）设计
- [server/README.md](server/README.md)：服务端本地开发、目录、环境变量、接口
- [SERVER_OPS.md](SERVER_OPS.md)：服务器部署与运维（pm2 / nginx / 更新源）

## License

MIT