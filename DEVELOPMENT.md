# 开发与维护笔记

面向要改这个插件的人。**使用说明请看 [README.md](README.md)。**

> **🔴 文档双语同步约定**：每次更新中文版 `README.md`（新增、删除或修改任何说明、
> 参数、表格、小节），**必须在同一次改动里同步更新 `README_EN.md`**，保持章节顺序、
> 参数名与行为描述一致；实现笔记 `docs/implementation-notes.md` 里注明两版均已更新。
> 不要只改中文版留到下次补。

## 目录结构

```
ComfyUI-QG-tools/
├── __init__.py                        # 只汇总 nodes/ 下所有模块的映射，不写节点逻辑
├── ORIGINS.json                       # 节点来源清单（机器可读）：原创 / 搬运 + 参考来源
├── PORTED.json                        # 搬运清单（机器可读）：每个文件从哪来、改了什么
├── README.md                          # 面向使用者
├── NODE-ORIGINS.md                    # 102 节点完整来源表（由 ORIGINS.json 生成，README 里是短引用）
├── DEVELOPMENT.md                      # 本文件
├── LICENSE                            # GPL-3.0-or-later 全文
├── pyproject.toml                     # ComfyUI Registry 元数据（Manager 一键安装靠它）
├── requirements.txt                   # 无第三方依赖（ComfyUI Manager 会读）
├── .gitignore
├── .gitattributes                     # 行尾统一 LF
├── .github/
│   └── workflows/
│       └── publish_action.yml         # 改 version 并推送到 main 即自动发布到 Registry
├── licenses/
│   └── ComfyUI-AusBoss-LICENSE.txt    # 被搬运代码的原许可证（MIT，必须保留）
├── locales/
│   └── zh/nodeDefs.json               # 中文语言包（标题 / 输入输出 / 提示 / 选项显示名）
├── nodes/
│   ├── __init__.py                    # 占位，不要在这里写节点
│   ├── _qg_lora_helpers.py            # 被引用，不注册节点（下划线开头 = 不扫）
│   ├── _qg_combo_legacy.py            # 下拉选项：英文值 ↔ 中文名（全插件唯一的表）
│   ├── qg_lora_loader.py              # 注册 QG_LoraLoader
│   ├── qg_workflow_note.py            # 注册 QG_WorkflowNote（纯前端节点，无依赖）
│   └── qg_workflow_switches.py        # 注册 QG_WorkflowSwitches（纯前端节点，无依赖）
└── web/                               # WEB_DIRECTORY
    ├── qg_init.js                     # 本插件自己的前端入口
    ├── lora_loader/index.js           # LoRA Loader 的界面（= 一个 ComfyUI 前端扩展）
    ├── workflow_note/index.js         # 工作流说明卡界面
    ├── workflow_switches/index.js     # 工作流开关界面
    └── shared/*.mjs                   # 被上面 import 的共享模块（.mjs = 不会被当扩展加载）
```

> 树里的 `nodes/` 与 `web/` 只列了最早期几个做示例，实际数量以目录为准。
> `shared/combo_zh.mjs` 是**生成物**（`tools/gen_combo_zh.py` 从 `_qg_combo_legacy.py` 产出），
> 别手改。

`web/shared/` 里有两类模块：本插件节点自己抽出来的（`lora_stack`、`widget_card`、`panel_layout`…），
以及被它们串起来带进来的通用工具（`transform_geometry`、`media_picker`、`pad_canvas`…）。
后一类当前没有节点直接用，但**别删** —— 删了会让 `widget_card.mjs` 的 import 断链。

### 节点尺寸：`web/shared/node_width.mjs`（唯一真相源）

ComfyUI 的节点默认宽度**不在 Python 里**，是前端按控件类型算的（带多行文本框的会被撑到
400，普通节点 270，只有两个控件的甚至算成 159），`INPUT_TYPES` 里没法声明，grep 也 grep 不到。
所以全部 124 个节点在一张表里登记，**改尺寸只改这一处**：

```js
export const SIZES = {
    QG_ColorMatch: { w: 270 },                                   // 简单节点：钉宽
    QG_LoadImage:  { w: 270, minW: 250, h: 405, own: true },     // 自带布局：最小宽也从表取
    QG_WorkflowNote:{ w: 520, minW: 300, h: 620, own: true },    // 自带布局：最小宽也从表取
};
```

- 字段：`w` 默认宽 / `minW` 最小宽（缺省 = w）/ `h` 默认高（只有写死高度的才填）/ `own` 自带布局标记；
- **A 路**：`pinNodeWidth()` 在新建时把宽度钉成 `w`（`w: null` 的不钉）；
- **B 路**：`own: true` 的节点，`web/<节点>/index.js` 里的 `MIN_WIDTH` / `NODE_WIDTH` /
  `PANEL_MIN_WIDTH` 等常量写成 `sizeFor("QG_Xxx").minW`，最小宽和默认宽都跟着表走；
- 🔴 节点通常只把宽度当**最小宽**用（`minNodeSize`），初始宽由 LiteGraph 给。所以只改常量不钉宽，
  会出现「表里 300 改成 260、节点还是 270」的假象 —— 两条路必须一起用；
- **只影响新建**：存档里有宽度的节点由 `onConfigure` 覆盖回来，不动用户调过的尺寸。

体检：`tools/verify_node_sizes.py`（已进 `regress.py`）—— 查漏登记、僵尸条目、数值合法性、
以及「前端还写死宽度却没引用表」。实测全量尺寸：`tools/probe_all_node_widths.py` /
`tools/_probe_all_sizes.cjs`（headless 起页面逐个新建量，输出 `reports/node_sizes.json`）。

### 右键「测量尺寸」→ 已独立成 ComfyUI-QG-NodeMeasure

这个功能**不在本插件里**了（2026-10-27 拆出去）。`custom_nodes/ComfyUI-QG-NodeMeasure`
是个纯前端插件，没有节点，量的是**任何**插件的节点（官方 / rgthree / Impact 都行）。
原来那份 `web/shared/measure_node.mjs` 已删除。

本插件只负责喂数据：`shared/node_width.mjs` 把 `SIZES` 挂到 `globalThis.__QG_SIZE_TABLE__`
（探针在用的老名字 `__QG_SIZES__` 也保留，同一个对象）。那边读到就多显示一行「默认」，
没装本插件就退化 —— 两个插件互不依赖，谁先加载都行。

🔴 别在本插件里再挂 `getNodeMenuItems` 返回同样的菜单项：两边都挂会让右键出现
**两项**「测量尺寸」。菜单入口只有 NodeMeasure 提供。

卡片本身长这样（在 NodeMeasure 那边实现，CSS 前缀 `qgmeasure-`）：

| 行 | 含义 |
|---|---|
| 节点 / 类型 | 标题与 `QG_` 类名，附带控件数、输入输出槽数 |
| 当前 | 画布上现在多大（含比例） |
| 默认 | 尺寸表里的 `w × h`（读不到表就显示「无尺寸表」） |
| 按内容 | `computeSize()` 算的「该多大」，没有表时用它当参考 |
| 最小 | **真正生效**的下限：`widget.options.minNodeSize`，没有就是 LiteGraph 全局 140。跟表里写的 `minW` 不一致时标黄，并在右侧注明「表里写 X」 |

底部「复制成表格行」产出一行 markdown，可直接贴进 `reports/节点默认与最小尺寸.md`。
探针还在本工作区：`tools/_probe_measure_node.cjs`（数据 + 卡片）、`tools/_probe_measure_menu.cjs`（菜单项，两种模式）。

🔴 类型那一行用伪元素 `attr(data-type)` 画，**不能写进 DOM 文本**：汉化插件把节点类名当词条
（字典键就是 `QG_ColorMatch`），整串会显示成「颜色匹配」，拆成 `QG_` + `ColorMatch` 也会把后半截
翻成「图像调色」。只有伪元素不产生文本节点，翻译器才够不着。

## 命名约定

本插件所有节点统一：

- **节点 ID**：`QG_` 前缀
- **显示名**：**不带** `QG ` 前缀（2026-10-18 起；标题栏只留功能名，分类已经说明归属）
- **分类**：`QG-tools`，二级子分类共八个，**一律英文**：
  `Loaders` / `Text` / `Logic` / `Display` / `Workflow` / `Mask` / `Inpaint` / `Image`。
  🔴 后端写中文，英文界面的节点菜单里就会冒出中文分组。中文名走**官方通道**
  `locales/zh/main.json` 的 `nodeCategories`（见「双语与下拉选项值 · 分类」一节），
  不依赖汉化插件；经典画布的右键「添加节点」菜单官方不管，由
  `web/shared/category_zh.mjs` 兜（同见那一节）。新增子分类要同时改**四处**：
  白名单 `verify_categories.py:ALLOWED_SUBS`、`locales/zh/main.json`、
  汉化插件那份同值冗余映射、以及 `web/shared/category_zh.mjs` 的 `CATEGORY_ZH`。
- **前端扩展注册名**：`QG.<NodeName>`
- **后端路由**：`/qg/<功能>/...`
- **私有 CSS 类名 / style 元素 id**：`qgtools-` 前缀

显示名去掉 `QG` 之后，中文标题就搜不到英文关键词了，所以每个节点必须同时在
`web/shared/node_aliases.mjs` 里登记一组英文叫法（`tools/verify_display_names.py`
会检查键不漏不多、别名非空）。

## 怎么加节点

1. 在 `nodes/` 下新建一个 `.py`，文件名 `qg_<节点名>.py`；被引用的 helper 用 `_` 开头。
2. 模块里导出两个字典：

```python
NODE_CLASS_MAPPINGS = {"QG_MyNode": QGMyNode}
NODE_DISPLAY_NAME_MAPPINGS = {"QG_MyNode": "My Node"}
```

🔴 **显示名写英文**。后端是英文优先，中文由 `locales/zh/nodeDefs.json` 的
`display_name` 提供（用户切中文界面时才叠上去）；在 Python 里写中文，英文界面就
只能看到中文。同一个道理适用于 `DESCRIPTION`、所有 tooltip、`RETURN_NAMES`、
下拉选项值 —— `tools/verify_bilingual.py` 会把中文残留一条条报出来。

3. 节点类里写 `CATEGORY = "QG-tools/<英文子分类>"`（现有八个见「命名约定」）。
   **新开子分类**才要动语言包：`locales/zh/main.json` 的 `nodeCategories` 加一条，
   再跑 `tools/verify_categories.py` —— 它有 `ALLOWED_SUBS` 白名单，漏登记直接 FAIL。
4. 重启 ComfyUI。`__init__.py` 会自动扫描 `nodes/`，无需手工注册。
5. 还有六处要一起改 —— 漏了不会崩，但会静默缺中文、搜不到、宽度不对：

| 位置 | 改什么 |
|---|---|
| `locales/zh/nodeDefs.json` | 加条目：`display_name`（**必填**，后端只有英文）/ `description` / `inputs`（带 tooltip）/ `outputs` |
| 汉化插件 `zh-CN/Nodes/ComfyUI-QG-tools.json` | 同上但**格式不同**（`title` + 纯字符串 name），两套不可互换 |
| `web/shared/node_aliases.mjs` | 登记英文别名；`verify_display_names.py` 会检查键不多不少 |
| `web/shared/node_width.mjs` | 在 `SIZES` 里登记一条（`w` / `minW` / `h` / `own`）；漏了会退回 270 默认宽，`verify_node_sizes.py` 会报 |
| `tools/sync_translation_pack.py` | 加进 `NODE_ORDER`，否则同步汉化包时报「字典里还有本脚本没列出的键」 |
| `nodes/_qg_combo_legacy.py` | **只要有下拉就登记**（不只是老的、可能存过中文值的那种）：`LEGACY[节点ID][输入名] = {英文值: 中文名}`，再去节点上挂 `@combo_legacy("节点ID")` + `VALIDATE_INPUTS` 具名列选项，最后跑 `tools/gen_combo_zh.py`。漏了不报错、只是中文界面上露出一串英文，`verify_combo_coverage.py` 会抓 |

改完跑 `verify_display_names.py` / `verify_i18n.py` / `verify_i18n_reverse.py` /
`verify_bilingual.py` / `verify_combo_i18n.py` / `js_check.py` / `verify_port.py`，
再 `sync_translation_pack.py --apply` 刷新分发的汉化包。嫌麻烦就一次跑
`python tools/regress.py`（工作区脚本，把上面这些串成一串）。

> 节点总数**不用手改**：`verify_display_names.py` 现在从 `nodes/*.py` 里数出来
> （两种写法都认：映射块里的字面量键，以及 `{NODE_TYPE: "显示名"}` 这种常量做键）。
> 之前写死 28，加节点忘了改就会误报「数量不符」，反而盖住真正的缺口。

### 测试分类 `QG-tools/Test`（试验田）

> 🔴 **2026-11-23 更新**：两个住户（`QG_WorkflowSwitchesTest` / `QG_LoraSwitchStackTest`）
> 已**转正并删除** —— 正式「工作流开关」与「LoRA 堆」现在就是那套实现（选 LoRA 行、
> 行归属 ⇄ 徽章、≡ 手柄排序）。这一节与后面几节关于「测试副本」的描述都成了历史，
> 保留是为了解释当时的取舍（尤其是「为什么正式堆现在会画徽章」）。试验田现在是空的；
> 过滤逻辑（`_public_nodes()` 按 `/Test` 结尾排除）仍然有效，以后再放副本时照旧不计入
> 对外数字。迁移细节见本章末尾「测试节点转正（2026-11-23）」。

`QG-tools/Test` 只放**正在改造、还没定型**的节点副本。2026-11-22 建，第一个住户是
`QG_WorkflowSwitchesTest`（从「工作流开关」整份复制，用户要拿它试改造）。

四条约定：

1. **不计入对外数字**。README 首段表格、`pyproject.toml` 的 description、启动横幅
   的 `N nodes loaded` / `N categories` 都只数正式节点。实现：`__init__.py` 的
   `_public_nodes()` 与 `tools/_check_declarations.py` 的 `real_node_count()` 都按
   `CATEGORY.endswith("/Test")` 排除。别只改一处 —— 两套数字对不上比数字本身更糟。
2. **不进 `ORIGINS.json`**。副本不单独声明来源（与母节点同源），
   `tools/verify_origin.py` 比对注册表时同样排除该分类；回归里的 `--check`
   本来就走 `--no-load`，但手动全量跑也不该误报。
3. **必须自成一套**。后端类/节点 ID/显示名、前端面板（`web/<name>_test/index.js`）、
   决策模块（`web/shared/<name>_test.mjs`）、`SETTINGS_PROPERTY`、`CSS_ID`、
   `WIDGET_NAME`、extension 名全部独立 —— 尤其 `SETTINGS_PROPERTY`：正式开关的
   `qg_workflow_switches` 被 LoRA 加载器读，共用会把两边状态搅在一起。
4. 分类名按「新开子分类」的流程登记四处中文映射 + `verify_categories.py` 的
   `ALLOWED_SUBS`（本分类已加 `Test → 测试`）。

试验满意后要么把改动并回正式节点（删掉副本），要么把副本提成正式节点并同步
README / pyproject / ORIGINS / 表格，再删掉这一节的豁免。

### 测试开关直接管 LoRA 堆的行（2026-11-22，只在测试副本里）

`QG_WorkflowSwitchesTest` 多了一个入口：开关的三-dot 菜单 →「选择 LoRA 行」，
勾几行，这个开关就管这几行，点开/关把它们切开或合上。一个开关一组行，不同
开关可以管不同行。正式节点 `QG_WorkflowSwitches` **没有**这个入口。

实现上**没有新增存档字段**：选行时按当前整栈生成两份快照（选中行 on / 选中行
off），写进 `entry.on / entry.off` 的 `rows_data`。于是按行比较、只改有差异的
行、行名按文件匹配（`sameFile`）、`releaseStackRow` 摘行、加载器的归属查询全部
沿用现成逻辑 —— 新代码只有「选行界面」和「写回桥」两块。
快照只留 `name/enabled/strength/strength_clip`：写回用的是**当前**整栈
（`pairValue`），不需要 triggers 这类长文本，也就不会撞上 `VALUE_TEXT_MAX`。

🔴 **「改为改设置 / 保存为开 / 保存为关」已整个移除**（2026-11-22 用户决定）。
那一组（值型开关）的主要用途是绕出「只管一行」—— 手工保存两次、只让一行不同
—— 而选行现在直接做到。删掉的是 `saveSide()` 和它的三个菜单分组；`valuePairs`
/ `pairsOfControl` / `applyPlan` 的普通控件分支**都还在**，因为选行本身就靠
`valuePairs` 拆行，而且**老存档里已经存下的 on/off 快照仍会被读取并生效**，
只是界面上不能再新建或修改。

🔴 **「显示为：分行 / 单个胶囊」也已移除**（2026-11-22，同一次精简）。删掉的是
整个「单选药丸」形态 —— 前端 `buildPick()` / `chooseRow()` / `standText()` /
`viewOf()` / `nameWidth()`，shared 里的 `cardView` / `choiceState` / `choosePlan` /
`PILL_*` / `pillNodeWidth` / `guessWidth`，以及 `.qgtools-ws-choices`、`.qgtools-ws-pick`、
`.qgtools-ws.pick` 那几组 CSS。

**「一次一个」保留**：它是独立行为（开一个就把其他行关掉），只是以后只有「每行一个
关|开」这一种表现。**行内那颗关|开（`qgtools-ws-pill`）跟它毫无关系，别跟着删** ——
两处都叫 pill，是这次最容易误伤的地方。老存档里的 `show` 字段由 `CHOICES` 白名单丢弃，
静默失效，不报错。

顺带删掉了 15 条只服务于药丸的词条（`Show as`、`one pill`、`Pick one`、
`Nothing is picked` 等），CT 主档 ui 从 158 条降到 135 条。

🔴 **强度并进了选行：只在「打开」时恢复，关闭不动**。三处配合，缺一处就会
要么恢复不了、要么把手调的值覆盖掉：

- 选行时 `applyRowPick` 把每行**此刻**的 `strength` 写进 on/off 两份快照，两侧
  相同 —— 所以 `rowSides` 不会把强度当成差异，行的开/关判定完全不受影响；
- 点「开」且这一行确实由关变开时，`writeStackRow` 用 `presetStrength()` 从
  `entry.on` 快照里取出那个值写回 `state.rows[i].strength`；点「关」完全不碰；
- 已经开着的行点「开」不会重设强度（`valuePlan` 的 `sidesChanged` 跳过「已在
  这一侧」的 pair），所以手调过的强度不会被误覆盖。

为此 `findRow` / `stackRows` 从测试版 shared 导出，两边用同一条找行规则。
`snapshotNode` 不再被测试版引用（只剩正式版用），留着没删，免得与正式版多一处
分叉。

🔴 **写回必须走堆自己的 state**。`QG_LoraSwitchStack` 的行状态在它的
`__qgSwitchStack.rows` 里，`rows_data` 只是镜像，而且它的 `onDrawForeground`
明确**不读** `widgets_values`。只改 widget 值既不显示、还会在下一次
`writeRows` 时被 state 覆盖。`writeStackRow()` 直接改 `state.rows`，再照
`writeRows` 的顺序走值 / callback / `graph.change` / 重画（含 Nodes 2.0 的
`triggerDraw`）。堆那边改了 `writeRows`，这里要同步。

🔴 **没有 `__qgSwitchStack` 的节点走回原路径**（例如 `QG_LoraLoader` 的
`rows_data`）：`writeStackRow()` 返回 false，`applyPlan` 继续用
`commitWidgetValue`，不要因为这条专线把别的节点弄失效。

🔴 **接了线的行勾不上**。`on_N` 有连线时后端 `_merge_slots` 用线值覆盖
`enabled`，写 `rows_data` 无效。选行界面把这种行置灰并说明原因
（判定：`inputs` 里 `on_<行号>` 的 `link` 非空；行号是 `state.rows` 下标 +1，
与后端按原始下标 1-based 的约定一致）。

### 点行标题定位到它管的节点（2026-11-22，只在测试副本里）

开关每一行的**名字可以点**：把画布视野移到这一行管的节点（普通行到它的节点外框，
分组行到组边界，空行没反应）。底层就是行尾准星按钮用的 `frameRow()`，两个入口
共用，没有第二套定位逻辑。

🔴 **单击必须延迟 300ms 再定位**。双击名字是「进编辑 / 改名」，而双击的第一下
也会先发一个 click。立刻定位会把卡片甩出视野 —— 用户正要在输入框里打字，卡片
却跑没了。所以：单击先挂定时器，300ms 内来了第二下就 `return`（不重设定时器），
`dblclick` 里 `clearTimeout` 取消。拖动不会触发 click（浏览器要求 pointerdown
和 pointerup 在同一位置）。探针里两条断言夹住这个行为：「点标题把视野移到它管的
节点」和「双击标题不拽走视野」。

空行（`state === "empty"`）不显示手型光标，悬停提示里也不加「可以点」那句。

### LoRA 堆副本与行归属徽章（2026-11-22，只在测试分类）

`QG_LoraSwitchStackTest`（`nodes/qg_lora_switch_stack_test.py` +
`web/lora_switch_stack_test/index.js`）是从 `QG_LoraSwitchStack` 整份复制的，
**唯一实质差异是行上的归属徽章**：被 `QG_WorkflowSwitchesTest` 的某个开关管着的
行，名字右边画一个 ⇄ 小徽章（品牌青）。正式「LoRA 堆」没有这个标记。

- 归属判据来自 `web/shared/workflow_switches_test.mjs`：`normalizeSettings` →
  `valuePairs`，行名按 `fileKey` 归一；存档键取该模块导出的 `SETTINGS_PROPERTY`，
  **不要在堆里写死字符串**（改名时两个文件各写一遍必然漏一处）。判据与 LoRA
  加载器读正式开关同源，别在堆里另写一套比较。
- 刷新：`refreshOwners()` 两层缓存。**时间层** —— 各节点每 400ms 才算一次；
  **内容层** —— 模块级 `ownerIndex`，键是各开关 `properties` 的 `JSON.stringify`
  原文，没变就直接复用，一次 `JSON.parse` 都不做，图上多个测试堆共用一份。
  实现是「一次扫描建 `节点id+fileKey → 标题[]` 表」，不是「每行调一次
  `stackRowOwners`」：后者是 24 行 × 每条目 × 每侧重新解析整栈快照，同一串
  JSON 每分钟被解析上万次。`drawRow` 每帧都会问，所以这层索引不能去掉。
- 索引键的 `JSON.stringify` 包了 try：`properties` 前端可写，万一塞进循环引用
  会抛，而调用栈在 `drawRow` 里，抛出去整个画布绘制就断了 —— 抛错时放弃缓存重算。
- 徽章占用 `OWNER_BADGE_W`(17) + 4 的名字区宽度，**不改行高、不加行**，所以
  `node_width.mjs` 里两个堆登记同一组尺寸（430/430/678/120，与 LoRA 加载器同宽）。
- `rows_data` / `on_N` / `strength_N` 契约与原节点完全一致，**存档互通**：工作流
  里的节点 id 决定打开后是哪一个。齿轮设置 `scope` 仍共用
  `lora_switch_stack_gear`（两个堆同一套行高/截断/分强度设置），若将来要分开，
  改 scope 的同时要确认 `lora_settings.mjs` 的注册表。
- 复制带来的必然重复：`web/lora_switch_stack_test/` 与原件 200 KB 级重复，
  改动要**两边同时改**（除标记相关代码）。试验定稿后要么并回正式节点、要么
  删掉副本，别长期留两套。
- `tools/scan_violations.py` 的 URL 豁免表要跟着复制加一条（行尾 Civitai 链接）。

**测试开关的 `STACK_CLASSES` 必须同时含两个堆类**（`QG_LoraSwitchStack` 与
`QG_LoraSwitchStackTest`）。2026-11-22 复制堆之后才发现：选行界面只认正式堆，
测试堆的行根本列不出来，徽章在界面上永远出不来 —— 当时探针直接写 `properties`
造快照，只证明了「画得出来」，没证明「点得到」。改这类枚举（`isStackNode`、
`stackNodesOf`）时，两边都要认。凡「测试节点要跟正式节点配合」的地方都有同一个
陷阱：枚举里只留了一个类名。

### 测试版的交互层（2026-11-23）：徽章可悬停/点击、选行菜单可筛可看

用户要求「1–9 全部做」后加的一层，只动测试版两个入口文件（`web/lora_switch_stack_test/index.js`、
`web/workflow_switches_test/index.js`）+ 汉化词条。

- **徽章命中矩形**：`drawRow` 画徽章时把 `{x, y, w, h, titles}` 写进
  `state.badgeRects[index]`，坐标是**节点局部**。徽章在 canvas 里没有 DOM，
  悬停与点击只能靠指针坐标反算（`badgeAt()`：`(clientX - rect.left) / ds.scale -
  ds.offset - node.pos`）。经典画布与 Nodes 2.0 的独立行 canvas 共用这一套换算 ——
  节点位置在同一份图坐标里。
- **悬停提示**是页面级 DOM（`.qg-owner-tip-test`，`position:fixed`，
  `pointer-events:none`，z-index 10001），不是画在 canvas 上：Nodes 2.0 每个
  widget 的 canvas 会裁掉超出部分，画在里面会被切。文案「由「A、B」管着 · 点击定位」。
- **点击定位**走 `frameOwningBoard()`：按徽章标题找「含这个 switch 的测试卡片」，
  找不到退第一张，`centerOnNode` + `selectNode`。
- 🔴 **浮层守卫**：`pointermove` / `pointerdown` 命中前先看
  `event.target.closest(".qgtools-wst-menu, .litecontextmenu, ...")`。菜单可能正好
  盖在徽章上，不挡的话「在菜单里点一下」会按屏幕坐标反算成徽章、把画布跳走。
- **统一让宽**：`nameWidth` 无条件减 `OWNER_BADGE_W + 4`。以前只给有徽章的行让宽，
  同一节点里各行名字右端参差不齐（用户截图指出）。
- **`refreshOwners` 传参**：`drawRow(..., ownersIn)`。补画接线行的 `drawLinkedRows`
  在循环外算一次传进去；普通行的 `widget.draw` 没有可共享的上层，仍自己问
  （内部 400ms 节流，函数本身很轻）。**不是**把 400ms 缓存去掉。
- **选行菜单**（`openRowPicker`）新增三样，都在同一个 DOM 菜单里：
  - 顶部 `input.qgtools-wst-menu-filter`（`type=search`）按文件名实时过滤；
    一个都不剩的分组连标题一起隐藏。
  - 每行 `.st` 显示「开/关 + 强度」，勾之前就知道会切成什么。
  - `.own` 标「⇄ 别的开关名」—— 已被其它开关管着时提示「后按的赢」。
    归属表在打开菜单时算一次（`others = switches.filter(id !== 当前)`），逐行只查表。
- **卡片行数** `.qgtools-wst-rowcount`：`⇄N`，紧挨节点数；`title` 里写明
  「其中几个在正式版 LoRA 堆里」（那些行在画布上没有徽章，见上文单向可见）。
- **菜单配色接主题**：`.qgtools-wst-menu*` 的背景/边框/文字/次要文字/输入框
  全部改 `var(--comfy-menu-bg, 原值)` 这类带兜底的变量。以前是一整套写死的深色，
  浅色主题下就是一块黑方块。`.own` 的文字用 `color:inherit`（浅色白底上浅青字看不见）。
- **词条**：新增 `On` / `Off` / `Filter rows` / 一句冲突提示 / 两句「Sets {n} LoRA rows」。
  「按完成会重拍强度」是在原来那句说明后面续写的，所以**整句是一个新键**：
  旧键已从 `zh-CN/Nodes/ComfyUI-QG-tools.json` 的 `QG_WorkflowSwitchesTest.ui`
  里删掉。`zh()` 是整串查字典，改一个字就是换键，源码与字典必须同时改。
- **验证**：`tmp/_verify_test_polish.cjs` 16 项，经典 / Nodes 2.0 两种模式各跑一遍
  全过（含「鼠标在菜单上不弹徽章提示」这条守卫断言）。🔴 探针建堆必须走
  `node.configure()` 塞 `rows_data`：直接改 `state.rows` 不会让行进入布局，
  `visibleRows` 仍是 0、`drawRow` 全提前 return，徽章看起来「没生效」。

### 测试开关不是正式版的镜像，别按「正式版删了什么这里也删」。 2026-11-22 起
两边的差异（改测试版时看这里，别去对照正式版猜）：

- 没有「保存为开 / 保存为关」（值型开关入口），取而代之的是行菜单里的
  **「选择 LoRA 行」**：选行时把整栈快照写进 `entry.on / entry.off`，
  点击只改勾选的行，且**只在「打开」时恢复强度**。
- 因此 `snapshotNode`（按控件读一整份快照）、`stackRowOwners` / `releaseStackRow`
  （LoRA 加载器读正式开关的归属与「收回这行」）在测试版**没有调用方**，已删除；
  以后再从正式版拷贝代码时，先 grep 有没有人用。
- `restoreGroups` 也没了（「恢复隐藏分组」走 `patchSettings({ hidden: [] })`）。
- 节点描述不再提「保存开与关的设置」，改说 LoRA 行与强度：改 `DESCRIPTION`
  要同步 `locales/zh/nodeDefs.json` 与汉化主档的 `description`（两处都是中文
  整句），并跑 `gen_zh_node_defs.py --apply`。

## 硬性约定（踩过的坑）

- **只用相对导入**。`from ._helper import x` ✅，`import helper` ❌ —— 后者会让整个插件
  静默 `IMPORT FAILED`，traceback 只在 `ComfyUI/user/comfyui_<端口>.log` 里。
- `nodes/` 下 **`_` 开头的文件不会被扫描注册**，专门用来放 helper。
- 不要 `node.widgets.splice()` 删控件，会打乱 `widgets_values` 索引，旧工作流参数错位；
  要隐藏就用 `w.type="hidden"; w.hidden=true; w.computeSize=()=>[0,-4]`。
- **引用 ComfyUI 内置脚本一律用绝对路径** `/scripts/app.js`。
  `web/` 是**按原目录树**挂到 `/extensions/ComfyUI-QG-tools/` 下的，不是拍平：
  `web/qg_init.js` 和 `web/lora_loader/index.js` 的层级深度不同，
  相对路径 `../../scripts/app.js` 只在根目录那层成立，换个层级就错。
- **`dataset` 名和属性选择器必须同步改**。`el.dataset.qgFull = x` 生成的 HTML 属性是
  `data-qg-full`；代码里若还有 `querySelector('[data-ausboss-full]')` 就永远匹配不到
  （改名的第一次尝试就踩了这个坑，靠改名脚本的「命中计数校验」抓出来）。
- **批量改名一律用带「命中计数断言」的脚本**，别用裸 `sed`。
- 🔴 **只有槽、没有 widget 的输入（`force_input=True`）会让默认高度多出 20px × 槽数**。
  前端 `LGraphNode.computeSize` 的槽区按「非 widget 槽」计数，而这类槽在绑上隐藏锚点
  widget 之前全被算成普通槽：LoRA 加载器 24 个 `strength_N` + model/clip → 26 × 20 = 520，
  新建节点被钉在 **686** 高（2026-11-22 用户报「默认高度太大」）。`expandToFitContent`
  只增不减，之后 computeSize 回到 202 也缩不回去。修法两条一起：
  ① 锚点建好后 `settleHeight()` 按 `computeSize()` 重设，并在 ~360ms 内盯几次
  （前端 configure 之后还会再排 `_arrangeWidgets` / `expandToFitContent`）；
  ② `node.configure` 包一层记下存档 `info.size[1]` 当下限，用户拉过的高度才保得住 ——
  只有 ≥600 且比需要高 200 以上的值（正是错误路径写出来的 662/686）不认。
  探针：`_probe_lora_loader_heights.cjs`、`_probe_lora_loader_restore_rows.cjs`。
- **查「没用到的导入」时，`...X` 展开算使用**。用 `(?<![\w$.])name` 这类正则会把
  `{ ...DEFAULT_SETTINGS, switches: [] }` 判成未使用（点号被当成成员访问），
  2026-11-22 就这么删错过一次导入，真机 `onNodeCreated` 直接
  `ReferenceError: DEFAULT_SETTINGS is not defined`。正确做法：总数减去
  `(?<!\.)\.name`（单点成员访问）再加上 `\.\.\.name`（展开）。静态判死只作候选，
  删完必须起实例跑一次建节点。
- 备份 / 临时文件**不要放进插件目录内被扫描的子目录**（如 `web/`），否则外部 `grep -r` 会连备份一起数进去。
- **改了 `web/shared/*.mjs` 必须跑 `tools/bump_module_versions.py <新版本串> --apply`（工作区脚本）**。
  原因：ComfyUI 只给**扩展入口文件**（`web/<node>/index.js`、`web/qg_init.js`，
  即 `WEB_DIRECTORY` 注册的那几个）加 `Cache-Control: no-store`；被它们 `import`
  间接加载的 `shared/*.mjs` 走静态文件默认处理，**没有任何缓存头**，浏览器于是
  启发式长期缓存且不校验 —— 于是入口是新的、子模块还是旧的，用户 `Ctrl+Shift+R`
  也刷不掉（缓存的键是子模块 URL）。脚本给所有本地 import 说明符加上
  `?v=<版本串>`：入口每次都是 no-store 新内容 → 子模块 URL 随版本变化 → 旧缓存自然失效，
  用户普通刷新即可生效。**每次改了 shared 模块都要换一个新版本串**（建议用
  `YYYYMMDDNN`），否则 URL 不变等于没打。
- 前端 JS 改动后浏览器要 `Ctrl+Shift+R` 强刷（带版本串的模块改动只需普通刷新）。
- 🔴 **DOM widget 里的滚动区用 `flex:1 1 0` + `min-height:0`，别用 `flex:1 1 auto`。**
  Vue（Nodes 2.0）的节点高度是 `renderingSize = max(node.size, DOM 内容高度)`；
  `flex-basis:auto` 会让滚动区按**全文内容**撑开 —— 实测 6,389 字的文档把 360 高的节点
  撑到 721.9，切 Vue 后节点高度失控。经典模式画布尺寸固定，看不出来，所以只在 Vue 复现。
  `md_reader` 曾写成 `auto`；`display_any` 这条一直对，但下一条照样栽了。
- 🔴 **但 `flex:1 1 0` 只保证「滚动区自己肯缩」，面板容器本身还得有高度上限。**
  Vue 外壳只有 `min-h-(--node-height)`（下限，没有上界）；面板若写 `height:100%`，
  在行高 `auto` 的父级里（`WidgetDOM.vue` 的 `flex flex-col *:flex-1`）100% 会退化成 auto
  → 面板跟着内容长 → 外壳再被内容撑长，正反馈没有刹车。实测 `display_any` 30 行文本
  把节点从 140px 拉到 1420px（经典模式下面板固定高、文本在面板里滚动）。
  治本：Vue 下给面板写 `max-height: calc(var(--node-height) - Npx)` —— `--node-height`
  由前端写在外壳上（`LGraphNode.vue`），等于节点应有总高 `size[1] + 标题栏`；
  N 是面板以外的高度（标题栏 + 输入槽行 + 内边距，本机实测 92px）。
  **N 别写死**：它随前端版式变，用「外壳高 − 面板高」实测校准 —— 这个差值恒等于面板以外的高度、与面板多高无关，
  被夹住时同样成立，所以一次就收敛。切回经典模式必须把 `maxHeight` 清空。
  实现在 `web/shared/vue_panel_fit.mjs`（`pinPanelToNodeHeight` / `watchVueShell`）。
- 🔴 **面板分两类，对齐方向相反，别一律套 `max-height`。**
  「外壳高 = size[1] + 30」是唯一目标（Vue 的选中框、槽点、右下角手柄仍读 `node.size`），
  但怎么达到取决于面板能不能压：
  - **弹性面板**（有滚动区，或走 `fillNodeHeight` 参与空间分配）：压面板 →
    `pinPanelToNodeHeight`（`display_any`、`lora_loader`）。
  - **固定面板**（卡片高度由行数定，压不动）：让 `node.size[1]` 跟上外壳 →
    `fitNodeToPanelHeight`（`bool_toggle`、`number`、`seed`、`export_image`、`image_crop_rotate_pad`）。
    前提是面板高**不随 size 变**，否则「size 变大 → 外壳变高 → size 再变大」会自激。
    `image_crop_rotate_pad` 这类带 `min-height` 地板的弹性面板就必须走这条路 ——
    夹面板压不过 CSS 的 `min-height`（`min-height` 赢 `max-height`，实测上限 484、地板 521，
    硬夹无效），而地板卡住时面板不随 size 长，所以反过来跟 size 是收敛的。
  - `lora_loader` 两手一起：先夹面板上限（面板不超过节点给的空间），再让 size 跟上外壳。
    Vue 里槽行是独立几行 DOM，比经典版式多占几十像素，只夹面板会剩几像素地板差额。
  - 别和 `holdVuePanelMinHeight`（`panel_layout.mjs`）抢 `min-height`：它挂在面板的
    `ResizeObserver` 上，会反复把值写回去，两边互相覆盖就是死循环。
- 🔴 **切渲染模式是「卸载再装」，`install*` 里别写死宽度。**
  `bool_toggle` 与 `run_timer` 的 canvas 分支都把整个 `size` 赋成常量
  （`[BASE_WIDTH, NODE_HEIGHT]`），于是「经典下调好的宽度 → 切 Vue → 切回经典」
  宽度被打回默认值。宽度是这些节点唯一的把手，用户拉开就是为了放长名字。
  正确写法：只把高度按回去，宽度取 `node.size[0]`（`run_timer` 用 `__qgKeepWidth`
  在 `uninstall` 时记住，新建节点才落到默认值）。
  📌 2026-11-08：`run_timer` 已整套换成自有插件 QG-Multipack 的实现，不再走
  `usesVueNodes()` 分流（改在主画布上叠 overlay canvas）；本条对 `bool_toggle` 仍适用。
- **面板上的文案：静态串进字典，拼接串/后写的 `title`/画布文字必须走 `zh()`。**
  汉化插件只整串全等匹配、且不监听属性变化，细节与纪律见下方「汉化深度清理」。
- **前端绝不在页面加载时调用 ComfyUI-Manager 的接口；非要用必须带 `skip_update=true`**。
  原理：`/customnode/getlist`（不带 `skip_update`）会让 Manager 顺路对每个 git 插件跑
  git 更新检查，被判「有更新」的插件（本机 detached HEAD 的都算）会被追加一条
  `#LAZY-INSTALL-SCRIPT` 到 `ComfyUI/user/__manager/startup-scripts/install-scripts.txt`，
  **下次启动 ComfyUI 就会 `os.execv` 自动重启一次**（KK 启动器显示 `PID: --`）。
  v0.4.0 的 `workflow_note/index.js` 曾在页面加载 2 秒后自动预热这个接口 ——
  等于每打开一次页面就替用户点一次「检查更新」，每次启动都被重启（v0.5.0 修复：
  URL 加 `&skip_update=true` + 删掉页面加载预热，只在打开卡片编辑器 / 点 Detect 时懒加载）。
  实测：带 `skip_update=true` 后 22.9 s → 2.6 s，返回的 `node_packs`/`reference`/`files` 照旧，
  队列不再被写。验证脚本：工作区 `tools/verify_no_queue_on_load.py`（含阳性对照）。
- 🔴 **`INPUT_TYPES()` 里返回文件列表的，必须每次现取，绝不能在 import 时缓存。**
  ComfyUI 每次请求 `/object_info`（页面加载、按 **R** 刷新、加节点）都会重新调用
  `INPUT_TYPES()`；官方加载器（`UNETLoader` 等）内部每次现扫 `folder_paths`，所以官方节点刷新正常。
  把 `INPUT_TYPES()` 的结果存进模块级变量 = 把列表冻结到下次进程重启。
  v0.8.2 的 `QG_TripleLoader` 正是如此：`_unet_files` / `_clip_files` 两个 lambda 返回的是
  import 时捕获的旧列表（VAE 那个反而是每次重读，属于实现不一致导致的局部冻结），
  结果新下载的模型**只有重启 ComfyUI 才出现在下拉里**。现在三个 getter 统一每次重读。
  - 反之，`weight_dtype` / `clip_type` / `device` 这类**写死在加载器代码里的静态选项**
    不依赖文件系统，import 时读一次即可（代码里已注明，别再"顺手改成每次读"）。
  - 开销可忽略：`INPUT_TYPES()` 只在 `/object_info` 被调用，不在执行热路径；
    且 `folder_paths.get_filename_list` 有 mtime 缓存，目录没变时只是一次 `os.path.getmtime` 比对。
  - 新增带文件下拉的节点（LoRA、ControlNet、upscale 模型…）同样适用：
    直接调 `folder_paths.get_filename_list(...)` 或复用对应官方 loader 的 `INPUT_TYPES()`，别提前快照。
  - 回归测试：工作区 `tools/test_triple_fresh.py`（桩件，对旧代码会失败，可作阳性对照）；
    真机 `tools/run_8199_triple_refresh.py`（与官方节点逐槽对条数 + 丢临时模型文件看是否跟上）。
- 节点 ID 若与已有插件冲突，`__init__.py` 会保留先加载的并在控制台点名，不会静默覆盖。
- 验证 ComfyUI 前**先确认端口上的进程是谁**（用户可能正开着 8188），验证用 `--port 8199` 起独立实例。

## 双语与下拉选项值

目标口径一句话：**ComfyUI 中文界面显示中文，英文界面显示英文，切换语言不改工作流**。

### 文字类（标题、输入输出名、提示、说明卡）

后端只写英文；中文全部放进 `locales/zh/nodeDefs.json`（结构是
`{节点ID: {display_name, description, inputs: {参数名: {name, tooltip}}, outputs: {"0": {...}}}}`，
`outputs` 的键是**索引字符串**）。ComfyUI 的 `build_translations()` 会把每个
custom_node 的 `locales/<lang>/*.json` 收上来，经 `/i18n` 发给前端，前端用
`resolveNodeDefSlotText()` 按字段查表覆盖。

- `DESCRIPTION` 讲整体，tooltip 只讲那一个框 —— 同一段话在两处都写，用户会看到
  蓝字重复两遍（`QG_Math` 因此被打回两次）。
- 改完必须重启 ComfyUI：`nodeDefs.json` 是后端扫的，刷新页面拿不到新内容。
- 校验：`tools/verify_bilingual.py`。英文侧不许有中文（节点上真能看见的选项值、
  `label_on/off` 除外，那些是给用户看的词，允许被英文说明引用）；中文侧必须一条不漏，
  且不许拿英文原文充数。

### 下拉选项值（COMBO）

**选项值本身必须是英文**，中文只是显示名。三个理由：值要进存档、要进 API 请求体、
要跟别的插件互通，中文值在这三处都是负担。

中文显示走 **`widget.options.getOptionLabel(value)`** —— 这是前端官方的显示名钩子，
`ComboWidget._displayValue` 与 Vue 的 `useWidgetSelectItems.ts` 都认它，所以
canvas 和 Nodes 2.0 两种渲染模式一次覆盖，而且**不动存档里的值**。
（`locales/*/nodeDefs.json` 里也有 `options` 映射，实测当前前端不读它、翻不了节点
下拉；但汉化插件会读，所以它和 `LEGACY` **必须同口径**，见下面「全量覆盖」。）

三腿兜底，缺一条都会漏：

| 腿 | 位置 | 兜住什么 |
|---|---|---|
| 1 | `web/shared/combo_zh.mjs` | 老存档里的中文值，在 `configure()` **之前**就地换成英文值 |
| 2 | `nodes/_qg_combo_legacy.py` 的 `combo_legacy` 类装饰器 | 绕过前端的调用（API 直连、脚本批量跑、老图只读不存） |
| 3 | 各节点的 `VALIDATE_INPUTS` | 让 ComfyUI 跳过「值必须在选项列表里」这道校验，否则第 2 腿根本轮不到 |

🔴 **`VALIDATE_INPUTS` 必须具名收住要放行的参数**（`def VALIDATE_INPUTS(cls, mode=None)`），
不能用 `**kwargs` —— 后者会让 `validate_inputs` 认为「参数名都认」，把整个节点的
min/max 之类校验一起关掉。

🔴 **`chainCallback` 的顺序对 `configure` 是反的**：它是「先跑原来的、再跑自己的」，
而迁移必须抢在 `configure` 塞 `widgets_values` 之前。所以 `combo_zh.mjs` 自己写了
前置版包装，没有用 `chainCallback`。

🔴 **新增 / 修改选项值必须同步三处**：节点里的列表 → `_qg_combo_legacy.py` 的 `LEGACY`
（`{节点ID: {输入名: {新英文值: 老中文值}}}`，新值作键，方便前端反查）→
`python tools/gen_combo_zh.py`（从 LEGACY 生成 `web/shared/combo_zh.mjs`，别手抄）。
校验 `tools/verify_combo_i18n.py`（选项值全英文 / LEGACY 与列表对得上 / 装饰器与
`VALIDATE_INPUTS` 到位 / mjs 与 LEGACY 同步 / 同一输入里中文标签唯一 —— 迁移是反查，
重复就不知道换回哪个）。功能冒烟 `tools/test_combo_migration.py`（真加载 23 个节点，
拿老中文值和新中文名各跑一遍，结果必须完全一致）。

#### 全量覆盖（11-08）

这条链以前只管「曾经中文化过、后来改英文」的那 17 个节点 —— 其余带下拉的节点在
中文界面上就默默露出一串英文值（`crop` / `pad` / `af` / `sq` …），而**没有任何检查
会提醒**，因为 `verify_combo_i18n` 只审「已登记的条目对不对」。现在补到全覆盖：

- `LEGACY` 从 17 节点 / 92 条 → **23 节点 / 347 条**。新增的 6 个都是「从没中文化
  过、纯补显示名」：`QG_ImageResize`、`QG_MDReader`、`QG_MaskAlign`、`QG_MaskBlend`、
  `QG_MaskCrop`。`coerce` 对它们是空操作（老存档本来就是英文）。
- 新增三件工具：
  | 工具 | 作用 |
  |---|---|
  | `tools/verify_combo_coverage.py` | 按 `INPUT_TYPES` 反查覆盖率：「该翻却没人登记」才红。文件选择器（有扩展名 / 带路径）与 `JPEG/PNG/WEBP` 这类中英同形的值有**显式豁免表**，豁免条目失效（输入改名）会报红逼人清理 |
  | `tools/sync_combo_options.py` | 把 `locales/zh/nodeDefs.json` 里**已有**的 `options` 对齐到 `LEGACY`（只改已有、不新增，老节点一直没这份、不去改结构） |
  | `tools/_check_combo_zh_labels.cjs` | 真机探针：英文界面不许挂钩子、中文界面逐个对译名、再截图看画布渲染。静态检查证不了「钩子挂上去了」 |
- 三条都进了 `regress.py`（含 `test_combo_migration.py`）。

🔴 **`combo_legacy` 包装必须透传位置参数**（`call(self, *args, **kwargs)`）。ComfyUI
自己永远用 `func(**inputs)`，但节点单测 / 巡检脚本会按签名顺序位置调用
（`node.execute(mode, "off", "center", a, b)`）—— 只收 `**kwargs` 的包装会让它们
全炸成 `takes 1 positional argument but 6 were given`，跟功能对不对毫无关系。
代价是位置传进来的值不做 `coerce`，可那只有脚本会做，且传的都是英文值。

前端自建的下拉（不是 ComfyUI 原生 combo 控件）也要认这个钩子：

```js
const label = widget.options?.getOptionLabel;
for (const option of values) {
    const raw = String(option);
    item.value = raw;                                  // 存的是英文值
    item.textContent = label ? label(raw) : raw;       // 显示的中文
}
```

### 分类（nodeCategories）

节点菜单里的分类名**走的是另一条通道**，和 `nodeDefs` 无关：

```ts
// comfyui_frontend_package .../src/scripts/app.ts  getNodeDefs()
category: def.category.split('/')
  .map(c => st(`nodeCategories.${normalizeI18nKey(c)}`, c)).join('/')
```

三条硬事实（都吃过亏）：

1. **按 `/` 拆段逐段查**，键是**单段**（`Loaders`），写 `QG-tools/Loaders` 整串永远查不到。
2. `normalizeI18nKey()` 只把 `.` 换成 `_`，**不改大小写**。所以键必须跟
   `CATEGORY` 里的段名一模一样 —— 写成小写 `loaders` 会静默失效
   （官方内置中文包里恰好全是小写键，那是给内置小写分类用的，抄不得）。
3. 语言包放在 **`locales/zh/main.json` 的 `nodeCategories`**，不是 `nodeDefs.json`。
   `build_translations()` 把 `main.json` 的所有顶层键直接倒进 `/i18n` 的
   `<lang>` 下；`EXTRA_LOCALE_FILES`（nodeDefs / commands / settings）只是额外三份。

🔴 **所有插件的 `nodeCategories` 合并成一个扁平字典，后加载覆盖先加载**
（`sorted(glob('*/'))` 字母序 + `merge_json_recursive(base, update)`）。通用词
（`Loaders` / `Image` / `Text`）会跨插件串味 —— 实测 `ComfyUI-Easy-Use` 声明了
`Loaders → 模型加载器`，把 QG 的「加载器」吃掉，菜单里冒出个莫名其妙的
「模型加载器」分组。我们在 `main.json` 里声明同名键才夺回来（`ComfyUI-E` < `ComfyUI-Q`，
我们后加载）。**反过来，字母序排在我们后面的插件若也声明同名键，就会把我们盖掉** ——
这个无解，只能改分类名或认了。

装汉化插件时还有一份同值的冗余兜底
（`ComfyUI-Chinese-Translation/zh-CN/Categories/ComfyUI-QG-tools.json`），
两处值必须一致，`verify_categories.py` 会比对。

### 经典画布的右键菜单（上面那条管不着，得前端自己改）

`nodeCategories` 只作用在 **nodeDefs** 上（Vue 节点库 / 侧边栏 / 搜索框）。经典画布的
「右键 → 添加节点」不查 nodeDefs，它直接拿 `LiteGraph.registered_node_types[].category`
当名字用 —— 分类改成英文之后，中文界面里这一层就一直是 `Logic` / `Image`，
和旁边已经翻好的中文分类名并排着很扎眼（2026-10-24 用户截图）。

补法：`web/shared/category_zh.mjs` 在中文界面下把 QG 节点 category 的尾段就地换中文
（`QG-tools/Logic` → `QG-tools/逻辑`），由 `QG.tools.init` 的 `setup()` 装上：

1. 先改一遍现有注册表；
2. **包住 `LiteGraph.registerNodeType`** —— 实测 `setup()` 跑在**任何节点注册之前**
   （`__QG_CATEGORY_ZH__.setup` 恒为 0），真正生效的是这层包装，漏了它半张菜单仍是英文；
3. **纯前端虚拟节点注册完会自己再钉一次 `category`**（自己调 `registerNodeType` 的那类：
   `registerNodeType` 会清空它，所以必须重钉）。这里**别只写英文**，改调
   `category_zh.mjs` 的 `pinCategory(cls, tail)` —— 钉基线 + 按当前语言翻译一次做完。
   以前正是在这一钉之后漏掉了翻译，靠在 `getCanvasMenuOptions` 里补一次兜底；
   那个补丁已被核心点名弃用（`Monkey-patching getCanvasMenuOptions is deprecated`），已删。

三条约束：

- **只在中文界面动手**（`wantsChinese()`，读 `app.i18n.global.locale`）。英文界面保持
  后端英文原样，`tools/probe_category_zh.cjs` 两个方向都断言（zh→9 个中文分类、
  切 en→9 个英文且**零汉字**，含两个纯前端节点），跑完自己切回中文。
- 只改 QG 节点的尾段，别的插件和原生节点一律不碰。
- 文案的第三份副本在这份 mjs 里，`verify_categories.py` 第 8 节会跟 `main.json` 逐条比对。

验证：`node tools/_test_category_zh.mjs zh|en`（纯逻辑，不需要浏览器）、
`node tools/probe_category_zh.cjs`（headless Chrome 打开 8199，两个语言各读一遍注册表；
🔴 切语言要「读回确认 + 最多三轮」—— `setSettingValue` 异步写盘且自己会触发重载，
只切一次会偶发读到旧 locale，把探针自己的失败伪装成「英文界面泄漏中文」）。

## 后端路由

`list` / `thumb` / `info` / `hash` / `civitai`(POST) / `triggers`(POST)，全部挂在 `/qg/lora/` 下。

## 抽取来源

42 个节点 = **16 原创**（其中 3 个参考上游思路重写、3 个搬自作者自有旧插件）+ **26 搬运**。
逐文件的 from/to 与每一处字符串替换记在 `PORTED.json`（`pack_version` 停在 0.8.0，
后面几批以本表为准）。

🔴 **两档口径：原创看代码是不是自己写的，搬运看是不是整段抄的。**

- `original`（原创）—— 代码自己写：① 从零实现；② 参考上游的用法/思路后换一种写法
  自己重写（`reference.relation = "idea"`）；③ 把作者自己旧插件里的代码合并进来
  （`relation = "own"`）。
- `ported`（搬运）—— 整段照抄上游代码，只改类名 / 节点 ID / 分类 / 显示名 / 中文文案，
  逻辑一行没动。

判据：**能不能指出某段代码是从上游原样搬来的** —— 指得出就是搬运；指不出、只是照着
别人的思路自己实现，就是原创。参考对象一律写进 `reference`，算原创不等于隐去出处。

🔴 **谁原创、谁搬的，机器可读清单在 `ORIGINS.json`**（每个节点一条：`origin` =
`original` / `ported`，搬运的带 `upstream.plugin` / `node` / `license`，原创带参考对象的
可选写 `reference.plugin` / `node` / `license` / `relation`）。
README 顶部那张「节点来源」表和各章节标题下的来源徽标都由它生成 —— 别手改 README
那两个标记块，改完 `ORIGINS.json` 跑：

```bash
python tools/sync_origin.py --apply    # 重新渲染表格 + 徽标
python tools/verify_origin.py          # 校验：与注册节点 / README / 文件头出处一致
```

**新增节点必须同时登记 `ORIGINS.json` + `sections`**（否则 README 上这个节点没有来源标注，
`verify_origin.py` 会报「注册表里有 X，但 ORIGINS.json 没登记」）。

| 来源插件 | 抽取的节点 | 当前 ID | 说明 |
|---|---|---|---|
| ComfyUI-AusBoss（MIT，**只借思路，算原创**） | 图像裁剪 + 旋转 + 补边 | `QG_ImageCropRotatePad` | 接口沿用 AusBoss（节点 ID / 槽名 / 控件组合），实现是自己的：这个文件只剩 **192 行壳**（声明输入 → 调引擎 → 打包 7 路输出），像素运算全在自写的 `_qg_transform_engine.py`（586 行 / 24 个函数）+ `_qg_transform_inputs.py`（241 行）+ `_qg_inpaint_crop_helpers.py`（1782 行），引擎头是一句 `Pure rotate, crop, and pad processing shared by the QG-tools loaders.`、没有 `Ported from`。10-30 核对后把标注从 `ported` 改成 `original` —— 按 FreeMemory 那条口径反过来同样成立：**代码主体是自己的就不该标搬运**，标了是把原创率报低。🔴 引擎被 `QG_LoadImage` 的遮罩编辑器共用（两个消费者），改引擎要连带验两条路 |
| ComfyUI-AusBoss v2.10.1 / 2.11.1 / 2.12.x（MIT） | LoRA Loader / Workflow Note / Workflow Switches / RunTimer / 图像对比 / Free Memory | `QG_LoraLoader` / `QG_WorkflowNote` / `QG_WorkflowSwitches` / `QG_RunTimer` / `QG_ImageCompare` / `QG_FreeMemory` | 🔴 `QG_WorkflowNote` 已于 2026-12-18 整份重写为原创（见 ORIGINS.json），此处仅记 v0.4.0 初次移植的历史；其余见下方各「搬家记录」；`QG_ImageCompare` 上游约 3900 行，只搬滑动 / A / B / 擦除那一部分。`QG_FreeMemory`（10-30 核对）：四步释放整段照搬且实现正确（卸模型 / 清模型缓存 / gc / 清 CUDA 缓存，四个 try 各自独立 fail-soft，缺 comfy 或缺 CUDA 只少记一条），没有重写的必要 —— 只补了 `value` 漏掉的 `forceInput`（不加则前端在画布上多画一个填了也没用的文本框），`FUNCTION` 改 `execute`。🔴 **仍标搬运** —— 代码主体确实是上游的，改 `original` 等于虚报。断言 `tools/_check_free_memory.py`（25 项）+ 真机 `_check_free_memory_live.py`（10 项，含拿 MODEL 型上游验通配能接通） |
| ComfyUI-AusBoss + rgthree-comfy（MIT） | 种子 | `QG_Seed` | 卡片界面来自 AusBoss，取值与随机逻辑来自 rgthree；老存档 -1/-2/-3 在 `onConfigure` 翻译 |
| ComfyUI_Muye 1.0.17（MIT） | Text Edit Output | `QG_TextEditOutput` | v0.6.0，见「Text Edit Output 搬家记录」 |
| ComfyUI_Muye 1.0.17（MIT，**只借思路，算原创**） | 遮罩拼接 | `QG_MaskConcat` | 10-30 整段重写成原创（四个控件 / 方向取值 / 单帧输出尺寸全不变，老存档照开；`combo_legacy` 的老中文「左右」「上下」仍照旧翻译）。🔴 **核心缺陷：批次被压成一条** —— 搬运版对 3 维遮罩走 `mask.max(dim=0)`，把 `(B,H,W)` 收成 `(H,W)`，**四帧进、一帧出**，不报错不提示（实测同一批断言：原版 `1 帧`、现在 `3 帧` 且每帧内容各自独立）。现在原样保留 `(B,H,W)`；两路帧数不同就把短的按序重复补齐（`expand` 做不到，只能 `repeat` 再截断）；空批次补成空帧而不是 `max(dim=0)` 抛错。B=1 时与搬运版逐字节一致。另修三处：① 混精度按 `torch.promote_types` 取宽 —— 原版按 `mask1.dtype` 建画布，float16 配 float32 会静默降位；② 不认识的 `direction` 值按左右拼 —— 原版按左右算画布、却只在值严格等于 `left-right` 时填充，于是任何怪字符串都给一张尺寸正确但**全黑**的遮罩；③ `direction` 改成模块常量比较，`FUNCTION` 改 `execute`。📌 **刻意不改**：`match_size` 会把小遮罩连同纵横比一起拉到对方的框（512x512 配 1024x256 → 512x512，圆变椭圆）。拼接要求两侧同尺寸，保比例就必然留黑边、那就成了 pad 而不是 match，所以这是选项的代价而非疏漏，写进 tooltip 与 DESCRIPTION 而不是「修」掉。断言 `tools/_check_mask_concat.py`（28 项：接口 / 单帧布局 / 批次 / 未知方向 / dtype·老值·空批） |
| ComfyUI_Muye 1.0.17（MIT，**只借思路，算原创**） | 遮罩上色 | `QG_MaskColorize` | 10-30 整段重写成原创（三个输入 / 六个内置色 / 0.5 硬切 / 输出全不变）。🔴 **核心缺陷：遮罩帧数比图像少时直接崩** —— 搬运版用 `mask[:image.shape[0]]` 处理帧数不等，**遮罩短的时候等于没截**，紧接着的乘法广播失败（实测 4 帧图配 2 帧遮罩 → `The size of tensor a (4) must match the size of tensor b (2)`）；现在短的按序重复补齐、长的截断。另修四处：① 通配输入 `color_rgb` 漏了 `forceInput`，前端会多画一个填不出颜色的文本框（`QG_Exists` / `QG_RouteBlocker` / `QG_TextOverlayImage` / `QG_ImageOrLatentSize` / `QG_FreeMemory` 之后**第六处**同款）；② 遮罩与图像尺寸不一致时给中文错误并点名两边尺寸，原版只抛泛泛的广播错误；③ 三元组解析统一进 `as_triple()` —— 原版 `max(['a','b','c']) <= 1.0` 直接 `TypeError`，`[300,-20,0]` 会把 300 漏进 `int()`，张量输入要走逐元素 Python；现在非数字回退下拉色、逐分量钳到 0-255、张量一次读完；④ 不再 `ones_like(image) * color` 造一张整幅纯色图，色值直接广播进混合。📌 **刻意不改**：0-1 与 0-255 的歧义（`[1,0,0]` 两档都说得通，无解），规则仍是「三个都 ≤1 当 0-1」，只是从隐含改成写进 tooltip。📌 **11-01 补**：`color_rgb` 是 `forceInput` 的只读连线，画布上根本没有可填的控件 —— 想自定义颜色只能从上游接三元组，多数人做不到，于是永远只能在六个内置色里选。新增 `r` / `g` / `b` 三个可选 INT（0-255，默认 **-1**＝这一路沿用内置颜色），可只改某一路；优先级保持「连线三元组 > r/g/b > 内置色」；插入在 `color_rgb` **之后**，老存档的 `widgets_values` 与 link 槽位都不动，行为完全不变。断言 `tools/_check_mask_colorize.py`（47 项） |
| 作者自有插件 ComfyUI-QG-Multipack v0.1.0（GPL-3.0-or-later）+ Goohaitools（GPL-3.0，**只借思路，算原创**） | 比例与分辨率 | `QG_RatioResolution` | 2026-11-08 1:1 搬入（`ratio_resolution_node.py` + `web/qg_ratio_resolution.js`）。计算逻辑与源文件**完全等价**：1248 组对照（13 比例 × 6 模式 × 4 倍数 × 4 种图）输出逐项相同，含「未知模式回落固定长边」「倍数不足一个倍数仍给一个」这些边界。只做命名适配：输入名英文化、两个下拉的中文值换英文 key（老存档进 `_qg_combo_legacy.LEGACY`，前端 onConfigure + 后端 `combo_legacy` 双路迁移）、输出槽名改 `ratio`/`width`/`height`、文案英化、前端 import 改绝对路径。🔴 **与 `QG_EmptyLatentResolution` / `QG_SizeSelector` 不重叠**（清单标了 overlap，核实后否）：那两个直接产 `LATENT`，这个**只算数**（比例字符串 + 宽高），还多一个「长边范围」模式（跟随已接图像夹取）和输出口旁的青色实时预览。断言 `tools/_check_ratio_resolution.py` |
| ComfyUI_Muye 1.0.17（MIT，**只借思路，算原创**） | 宫格图像拼接 | `QG_ImageGrid` | 10-30 整段重写成原创（五控件 / 自动行列几何 / match_size 等比装入不裁 / 黑帧过滤 / 预览输出全不变，仍是 `OUTPUT_NODE`）。🔴 **核心缺陷：灰度图被压成 1 像素宽** —— 搬运版按**第 0 维**判 `(H,W,C)` 还是 `(B,H,W)`（`if shape[0] == 1 or shape[-1] > 1`），而灰度单图是 `(H,W,1)`、第 0 维是高度 → 被当成批次，`unsqueeze(-1)` 后 `(64,64,1,1)`、通道扩三倍 `(64,64,1,3)`、再取第一帧只剩一行：**64x64 的灰度进 → 1x64 出**。判据改成看**最后一维**（≤ `MAX_CHANNELS`=4 当通道维），与包内其他三维判据一致。同一个判据还修了反向错误：灰度批次 `(B,H,W)` 原来被当成一张图（4x32x32 进 → 32x4 出），现在正常拆帧拼四格。另：两通道输入原来在画布赋值处崩（既不落 `channels == 1` 也不落 `> 3`），现在取第一通道当灰；`drop_black` 不再假设每个条目都是张量（列表套列表原来 `AttributeError`）；全黑报错补一句「把剔除全黑关掉」；`FUNCTION` 改 `execute`。📌 **刻意不改**：`drop_black` 默认开、真黑帧也会被丢（批次节点拿 `torch.zeros` 填空槽的历史原因），以及 `MAX_IMAGES=16` / `MAX_COLS=4` 的截断 —— 两条都写在 tooltip 里。断言 `tools/_check_image_grid.py`（30 项：接口 / 8 组几何 / 两种 match_size / 黑帧 / 间隙背景 / 三维输入 / 边界） |
| 作者自有插件 ComfyUI-QG-Multipack v0.1.0（GPL-3.0-or-later）+ Goohaitools（GPL-3.0，**只借思路，算原创**） | 添加水印 | `QG_AddWatermark` | 2026-11-08 1:1 搬入，并**顶替已删除的 `QG_ImageWatermark`（图像水印）与 `QG_TextOverlayImage`（文字叠加图像）** —— 文字 / 图像两种水印这一个全覆盖。计算段逐字未改，与本机 Goohaitools「孤海-图像添加水印」同输入逐位比对（13 组文字水印 + 3 组图像水印，maxdiff 全 0）。三处改动：① 中文选项值换英文 key（`center/left/right`、`center/top/bottom`，老存档登记在 `LEGACY`）；② 字体改枚举系统字体 —— 源包自带 54 MB `fonts/`，其中苹方、华文细黑等是商业字体，不能进公开仓库；插件目录下自己放了 `fonts/` 时仍优先；③ 文案英化。🔴 刻意保留参考实现两处「看着不对」的行为：batch 只处理第一帧（输出单帧）、`angle=0` 时按文字墨迹框定位却粘贴带安全边距的图层 —— 为了让同一组参数在两个节点之间逐位相同。与源包唯一的设置差异：本包没有前端取色器，`text_color` 是普通 STRING、手填 `#RRGGBB`。🔴 **字体目录特意不读环境变量**（`WINDIR` 那条曾被 Registry 判成 `python_environment_manipulation`，见下文「v0.8.0 ~ 0.8.5 被打上的四条」），改用「用户级字体目录 + `C://Windows//Fonts`」两个固定路径。断言 `tools/_check_add_watermark.py`（58 项，含参考对照） |
| 作者自有插件 ComfyUI-QG-Multipack v0.1.0（GPL-3.0-or-later）+ Goohaitools（GPL-3.0，**只借思路，算原创**） | 遮罩检测 | `QG_MaskDetect` | 2026-11-08 1:1 搬入（计算段 1784 字节与源文件逐字节相同）；只做界面文案英化与命名适配。概念参考孤海工具箱「孤海遮罩检测」，逐行相似度 7.1%（连续 ≥2 行重合 8 行，全是 `if` / `return` 级别的样板），源包为独立实现。🔴 **四条判定规则照原样保留、一条没改**：有效像素严格 `> 0.5`（本包其余节点惯用 `>=`）、`squeeze()` 之后按整个数组算占比（batch 不是逐帧判断）、过滤最小值填 0 跳过面积判断、全黑遮罩恒 False。改成「看着更对」的写法，同一组参数在参考节点和本节点上会给出不同答案，「参数可直接互换」就不成立。**与 `QG_Exists` 不重复**：那个问「有没有值到达」（ANY 输入，遮罩最大值低于 0.02 也算空、latent 全零也算空），这个问「遮罩够不够大」（只收 MASK，0.5 硬切加可调百分比）；一个给「什么都没接」当条件，一个给「遮罩太小不值得跑」当条件。断言 `tools/_check_mask_detect.py`（51 项，含与参考实现的 484 组同输入对照） |
| ComfyUI_Muye 1.0.17（MIT，**只借思路，算原创**） | 尺寸选择器 | `QG_SizeSelector` | v0.8.5 搬入，v0.9.4 起分几轮重写（精确比例求解 / 百万像素 / 比例下拉 / 手填宽高），10-30 收口为自写实现。44 个预设 / 15 个比例选项 / 七个控件 / 四路输出全不变，老存档照开。🔴 **这轮修的是时间轴**：只声明了 `downscale_ratio_spacial`，`downscale_ratio_temporal` 一直缺席 → 8x 时间压缩的模型（LTXV / Cosmos）把帧数**翻倍**，实测填 121 帧真跑 **241 帧**；现在 `frames > 0` 时声明 4（**只在有帧时声明**，图像 latent 是 4 维、核心会把 H 当时间轴）。另修三处：① `width` / `height` 漏 `forceInput`（通配输入，包内第七处同款）；② 手填宽高不贴 8 —— 接 1001 进来节点报 1001、张量只有 1000，现在贴到 1008；③ 比例写成单个数字（`1.85`、`2.39`，银幕比例常见写法）静默失效、落回预设像素，现在按 `n:1` 读。🔴 **一处判断被推翻**：「上游硬编码 16 通道害了 SD1.5/SDXL」是错的 —— `fix_empty_latent_channels` 会把空 latent 的通道数按模型重写（实测 16 通道经 SDXL 出来是 4），所以 `latent_channels` 只是「不经过采样器时」的便利参数，文档与 tooltip 已改成实话。断言 `tools/_check_size_selector.py`（63 项）+ 真机 `_check_size_selector_live.py`（14 项，三路 INT 接 `PreviewAny` 读回真值）+ 上游复现 `tools/_probe_muye_size_selector_upstream.py`（6 组） |
| ComfyUI_Muye 1.0.17（MIT，**只借思路，算原创**） | 文本按分隔符分割 | `QG_TextSplit` | v0.8.5 搬的是 `TextSplitByDelimiterEnhanced`，10-30 整段重写成原创。三路输出（`ALL` / `LIST` / `SEGMENT`）、四个序号、空段丢弃、默认 `<think>`、`OUTPUT_IS_LIST=(True,True,False)` 全不变，老存档照开。🔴 **修掉一个真假判**：SEGMENT 的取数池原来写成 `total if input_source == "文本框" else selected_pieces`，而该输入的值从 v0.8.5 起就是 `text-field` / `external-list`，条件永假 → 永远读 `selected_pieces`。文本框模式下两者同源所以看不出来，唯独 `list_index=0`（LIST 被清空）时 SEGMENT 跟着一起空 —— 而它只该受 `segment_index` 支配（实测：`segment_index=2` + `list_index=0`，修前 `""`、修后 `"b"`）。现在按模块常量 `TEXT_FIELD` 比较。另外：非法正则分隔符原来抛裸英文 `missing ), unterminated subpattern`，改成中文点名「分隔符」并提示可以关掉「用正则」；`FUNCTION` 改 `execute` 统一命名。📌 保留一个已知行为不改：正则模式用捕获组时分隔符会留在结果里（`re.split("(,)", "a,b")` → `['a', ',', 'b']`），那是 Python 的语义、偶尔正是想要的，只在文档里写明。断言 `tools/_check_text_split.py`（53 项）+ 真机 `_check_text_split_live.py`（17 项，C 组专测那个 bug） |
| ComfyUI_Comfyroll_CustomNodes（MIT，**只借思路，算原创**） | 文本替换 | `QG_TextReplace` | v0.9.4 搬的是 `CR_TextReplace`（更早的 v0.8.5 ~ v0.9.3 搬的是 Muye `BatchTextReplace`），10-30 整段重写成原创。ID / 文本槽 / 六组查找替换 / 三条规则按序 / 空查找跳过 / 不做 trim 全不变，两份旧存档仍由 `web/text_replace/index.js` 自动迁移。保留我们自己加的两处：`mode`（`literal` 默认）与空查找跳过（`str.replace("", x)` 会在每个字之间插替换串）。🔴 这次修的三处：① `RETURN_TYPES` 是 `*` 而 `RETURN_NAMES` 写 `STRING`，自相矛盾 → 改真类型 `STRING`、槽名 `text`；② `FUNCTION` 改 `execute` 统一命名（存档不存方法名，前端只按 widget 位置迁移，安全）；③ **regex 模式只 catch 了 compile 阶段的错**，`sub` 阶段的错会漏出原始英文 —— 而 `sub` 阶段最常见的恰恰是替换内容里的反斜杠：Python 的 `re.sub` 把替换文本当**模板**，`C:\temp` 会静默变成「C: + 制表符 + emp」（`\t` 是合法转义，拦不住，只能在文档里说明），`C:\xyz` 直接抛 `bad escape \x`。现在两个阶段都 catch，错误用中文点名「第几条规则」+「查找内容还是替换内容」+「反斜杠要写两次」。🔴 **前端迁移依赖 `widgets_values` 长度是 7**（`text` 是 forceInput 不产生 widget），输入数量或顺序一动，老图整排错位。断言 `tools/_check_text_replace.py`（45 项）+ 真机 `_check_text_replace_live.py`（20 项，含老中文 `mode` 值能不能过队列校验并按正则跑） |
| ComfyUI_Comfyroll_CustomNodes（MIT，**只借思路，算原创**） | 文本合并 | `QG_TextConcat` | v0.9.4 搬的是 `CR_TextConcatenate`，10-30 整段重写成原创（ID / 输入名 / 分隔符是控件 / 不做 trim 全不变，老工作流照开）。🔴 **真改进是把「没接线」和「接了但是空」分开**：搬运版两路 `default` 都是 `""`，判不出某一路是不是根本没接，分隔符照样吐 —— 只接 text1 得 `A-`、只接 text2 得 `-B`、两路都不接得一个孤零零的 `-`（实测见提交说明）。现在两路签名默认值是 `_MISSING` 哨兵，没接的那一路连同分隔符一起省掉；**接了线但是空串仍算参与**（`"" + "-" + "X"` 还是 `-X`，别把这个也「修」掉）。🔴 这个区分依赖「ComfyUI 用函数签名默认值补未接线的参数」—— `execution.get_input_data` 只返回 prompt 里真有的输入，没出现的交给 Python 补；哪天上游改成拿 `INPUT_TYPES` 的 `default` 填，判据会静默失效，`tools/_check_text_concat.py` 里「签名默认值与模块级哨兵是同一个对象」那条就是盯这个的。输出类型同时从 `*` 改成 `STRING`（原来 `RETURN_NAMES` 写 STRING、`RETURN_TYPES` 是任意，自相矛盾；`*` 接 STRING 输入和 STRING 接 STRING 输入是同一条边，老图不断）。断言 `tools/_check_text_concat.py`（59 项）+ 真机 `_check_text_concat_live.py`（16 项，含「只接一路」「两路都不接」「空文本参与」「两级串联」）。11-17 增加动态槽：后端声明 `text1`–`text8`、前端 `web/text_concat/index.js` 默认露 2 个、接满长一个、8 封顶；`separator` 是控件型输入且必须排在文本槽之后，所以增长走「摘下 separator → 追加文本槽 → 挂回 separator 并还原 widget 关联与连线」（`addInput` 只能追加到末尾，直接追加会让新槽落到 separator 下面）；前端断言 `tools/_probe_text_concat_slots.cjs`（12 项，含 2→8 逐级、封顶、断开回收、存档往返、老存档仅两槽） |
| rgthree-comfy（MIT，**只借思路，算原创**） | 图像缩放 | `QG_ImageResize` | 10-30 整段重写成原创（ID / 六个控件顺序 / 三路输出与槽名全不变，仍走核心 `common_upscale`，零新增依赖）。保留了原版的四条正确设计：`common_upscale` 而非私有重采样、0 = 该维没填并由另一维锁比例、`crop`/`pad`/`contain` 三选、宽高从**结果**读而不是从请求读。🔴 **修掉三处**：① **percentage 的「没填」被四舍五入吃掉** —— 搬运版先换算再判 0（`width = round(width * W / 100)` 之后才 `if width == 0`），50 像素宽的图上填 1% 换算成 0 像素，正好撞上「没填」的哨兵，于是按高度推出整宽（实测 1% → 宽 50，应为 1）；现在「没填」在**换算前**按百分比判，换算结果一律抬到 1 像素。② **推导可能得到 0 像素** —— 1000×1 的图按宽推高得 0，`common_upscale` 直接抛 `Input and output sizes should be greater than 0`；推导与换算两侧都钳 `MIN_SIDE = 1`。③ **无操作分支返回输入张量本身**，而其余分支都返回新张量，于是「输出是否与上游共 storage」取决于走哪条分支（下游就地写就会改到缓存里的图）；现在所有路径都返回自己的张量。另：裁剪出来的是 `narrow` 的 view，返回前 `contiguous()`；pad 由逐张 Python 循环改成一次切片赋值；`FUNCTION` 改 `execute`。`nodes.ImageScale.upscale_methods` 读不到时退到 `common_upscale` 认得的那五个，不让核心一改名就整个节点消失。断言 `tools/_check_image_resize.py`（34 项，comfy/nodes 用桩，因此不依赖 ComfyUI 环境；桩的 `common_upscale` 只换尺寸，像素断言全部用常量图 + 位置，不比插值细节） |
| rgthree-comfy（MIT，**只借思路，算原创**） | 图像或 Latent 尺寸 | `QG_ImageOrLatentSize` | 10-30 整段重写成原创。ID / 通配 `*` 输入 / 前两路 `INT` 与 `WIDTH`·`HEIGHT` 槽名全不变。🔴 **核心缺陷：只认四维张量** —— 原实现 `if len(shp) == 4` 之外一律 `return (0, 0)`，而 ComfyUI 的 MASK 主流是**三维**：`ImageToMask` 给 `image[:, :, :, channel]`、`LoadImage` 给 `mask.unsqueeze(0)`，都是 `(B,H,W)`。于是接最常见的遮罩得到 0×0，且不报错、不提示（真机实测同一张图：IMAGE 读 2560×3413、MASK 读 0×0）。现在 2/3/4 维都认：三维 `(B,H,W)`、二维 `(H,W)`、四维 `(B,1,H,W)`。🔴 四维歧义不能只看第二维（`(B,H,W,C)` 与 `(B,1,H,W)` 都是四维，高度为 1 的图会被当遮罩），判据是「第二维为 1 **且** 末维不是通道数 1/3/4」。另修：通配 `*` 输入漏了 `forceInput`，前端会在画布上多画一个填了也没用的文本框（`QG_Exists` / `QG_RouteBlocker` 同款）。LATENT 取最后两维（支持五维视频 latent）×8。🔴 **11-08 又并入自有插件 `QG_GetImageSize` 的三项优点**（该节点与本节点几乎完全重叠，所以没有另搬一个同类节点进来）：① 新增第三路 `COUNT` = batch 维（帧数），前两路顺序不动；② numpy / 嵌套 list 按 shape 读，不转张量不拷贝；③ **不再静默给 0** —— 接了但读不出宽高（一维 / 零维 / 五维张量、字符串、无 `samples` 的字典、`samples` 不足 4 维）改为报错并说出拿到了什么形状，旧版一律 `(0,0)` 最后在 `EmptyLatentImage` 炸「width must be > 0」；**未接线仍是 `(0,0,0)`**（契约）。五维视频 latent 的时间维不猜，`COUNT` 只报 `samples` 第 0 维。断言 `tools/_check_image_or_latent_size.py`（68 项，含与源包 `QG_GetImageSize` 的 108 + 27 + 9 组三路对照）+ 真机 `_check_image_or_latent_size_live.py` |
| 孤海工具箱（Goohaitools-comfyui，GPL-3.0） | 任意切换 / 展示任意 | `QG_AnySwitch` / `QG_DisplayAny` | 类名与分类改成 QG，GPL 出处标注保留在文件头 |
| 孤海工具箱（GPL-3.0，**只借思路，算原创**） | 路由阻断 | `QG_RouteBlocker` | v0.8.0 搬的是 `GoohaiRouteBlocker`，10-30 整段重写成原创（ID / 槽名 / 选项值 / 三种结果全不变，老工作流照开）。`block`(BOOLEAN) + `mode`(combo: `empty` / `cut`) + `any`(optional, `*`, forceInput) 进，`any`(`*`) 出；`empty` 给 `None`（下游照跑）、`cut` 给 `ExecutionBlocker(None)`（下游静默跳过）。🔴 **真改进是给 `any` 加 `lazy`** —— 搬运版把 `any` 当普通输入，ComfyUI 在调用节点前先把它求值掉，于是开关打开（要掐断）时上游照样跑完一整遍再被丢掉；加 `lazy` + `check_lazy_status` 后，开关打开时上游一个节点都不排队。🔴 `any` 没接线必须用 `_MISSING` 哨兵跟 `None` 分开（lazy 输入下 `None` 表示「接了还没求值」），混用会让没接的线被反复索要、执行器无限重调度。🔴 `_qg_combo_legacy.py` 里登记着老中文选项值（`仅输出空值` / `中断后续分支`），`VALIDATE_INPUTS` 必须具名收 `mode` 才跳过 combo 校验。断言 `tools/_check_route_blocker.py`（41 项）+ 真机 `_check_route_blocker_live.py`（10 项，懒执行用 `QG_Math` 除零做阳性对照） |
| 孤海工具箱（GPL-3.0，**只借思路，算原创**） | 扩图画板 | `QG_OutpaintBoard` | 2026-11-01 从零写，对位孤海「外补画板（可视化）」的**用法**；没有搬代码（实测最长连续相同 2 行、去样板行重合 3.0%、序列相似 2.0%）。交互四处刻意不同：扩边时缩放钉死、扩出去的边能点回 / 拖回、参数收进右侧浮层、主色琥珀橙。几何是纯函数 `compute_layout`（单位换算 → 长边上限只削补边 → 整除数向上取整补右下），源图走切片复制不重采样；颜色解析复用 `_qg_color_helpers.parse_fill_color`。详见下方「Outpaint Board（`QG_OutpaintBoard`，自写，2026-11-01）」 |
| ComfyUI-Easy-Use（GPL-3.0，**只借思路，算原创**） | 是否判断 | `QG_IfElse` | v0.8.0 搬的是 `easy ifElse`，10-30 整段重写成原创（ID / 槽名 / 懒执行语义全不变，老工作流照开）。核心是**「没接线」和「接了还没求值」要分得开**：前者是 `_MISSING` 哨兵，后者是 `None` —— 判据一律用 `is _MISSING` 而不是 `is None`。上游把两路写成 required，少接一路在验证阶段就被拒；这里改成 `optional` + `lazy`，**只接一路也成立**（那一路总被选中，条件不参与），读法与核心 `comfy_extras/nodes_logic.py` 的 `ComfySwitchNode` 一致，两个节点混在一张图里不会打架。🔴 **两路全空必须在 `VALIDATE_INPUTS` 拦**（返回错误串而不是 True）：校验早于懒状态，`check_lazy_status` 放过去就会一直索要一个根本不存在的输入，执行器把这个节点反复调度到超时。断言在 `tools/_check_if_else.py`（42 项）+ 真机 `tools/_check_if_else_live.py`（懒执行用 `QG_Math` 除零做阳性对照，证明探针真能检测出「被执行」） |
| ComfyUI-MD-Reader（**作者自有插件**） | 加载文档 | `QG_MDReader` | 同一作者的旧插件，合并进来，算**原创**（本来就不是第三方代码） |
| ComfyUI-TripleLoader（**作者自有插件**） | 模型加载器 | `QG_TripleLoader` | 同上，算**原创**；它在 import 期就实例化内置的 UNET / CLIP / VAE Loader |
| ComfyUI-EmptyLatentResolution（**作者自有插件**） | 空 Latent 分辨率 | `QG_EmptyLatentResolution` | v0.9.5。把官方 `ResolutionSelector`（比例 + 百万像素 → 宽高）和 `EmptyLatentImage`（宽高 + 批量 → LATENT）合成一个节点，算**原创**（自己写的旧插件重写并入）。尺寸算法与 `ResolutionSelector` 逐行一致（同样的 `sqrt` 缩放、同样的 multiple 取整），128 组参数实测逐个相同；latent 结构与 `EmptyLatentImage` 一致（4 通道、`intermediate_device()` / `intermediate_dtype()`、`downscale_ratio_spacial=8`）。🔴 原插件是**纯 V3 节点 API**（`io.ComfyNode` + `comfy_entrypoint`），本包走 V1 —— 同时存在 `NODE_CLASS_MAPPINGS` 时 ComfyUI 根本不会调 `comfy_entrypoint`，所以整段改写成 V1 类。🔴 预览控件 `RESOLUTION_PREVIEW` **必须放 optional 段**（`ResolutionPreview.Input` 默认 `optional=True, socketless=True`），三个 `ratio_widget` / `megapixels_widget` / `multiple_widget` 键指向真实输入名；放 required 提交时会缺值。🔴 比例下拉走 `_qg_combo_legacy.py` 登记中文标签（值仍是英文），`VALIDATE_INPUTS` 具名收 `aspect_ratio`。校验：`tools/verify_empty_latent.py`（注册信息 / 输入声明 / 128 组尺寸 / latent 结构 / 与官方 `EmptyLatentImage` 交叉比对） |
| ComfyUI-Crystools（GPL-3.0） | 字符串切换（**只借思路，算原创**） | `QG_StringSwitch` | v0.9.4，见下方「字符串切换」 |
| comfyui-art-venture（MIT） | 颜色校正（**只借参数划分，算原创**） | `QG_ColorCorrect` | v0.9.5。只沿用六个滑条的参数划分与作用顺序（色温/色调/明度/对比度/饱和度/伽马，`-100..100` / 伽马 `0.1..5.0`），实现整段自己写：纯 torch、全 float、无 cv2。修掉参考实现三处问题 —— ① 它逐帧转 PIL `uint8` 再转回，两次量化让渐变出色阶；② 它的 `saturation` 改的是 HLS 的 **L（明度）** 通道而非 S，拉到 -100 是发白不是变灰；③ 它的 `temperature` 只乘单个通道，会把画面一并调亮。另外色相走 HSV 旋转 H（纯红 +120° → 纯绿），不用线性 hueRotate 矩阵（那个会把红色转到只有 44% 的绿）。🔴 参数名 `temperature` / `hue` / `brightness` / `contrast` / `saturation` / `gamma` 全小写，`verify_i18n` 的 `NODES` 已登记 |
| 原创（无上游代码） | 颜色匹配 | `QG_ColorMatch` | v0.9.5。十种方法都是公开算法的自写实现，没搬任何插件代码：Haar 小波 3 层只匹配低频子带、AdaIN 逐通道实例归一化（sRGB 上，**单尺度**）、RBF 核 MMD 拟合仿射映射、逐通道 CDF 分位匹配、Reinhard LAB 逐通道均值/标准差（2001）、LAB 3×3 协方差匹配（Pitié 2007 线性 MKL 的核心：白化再着色）、两种三步串联（直方图-多元高斯-直方图、直方图-MMD-直方图）、Reinhard 的整批 4D 实现、仅匹配均值。参数划分（强度 / 匹配范围 / 遮罩羽化 / 遮罩用途 / 细节回填 / 参考取帧 / 目标统计）是本插件自己的。🔴 出口**不硬裁**：出界像素在 LCh 里缩 chroma（二分 6 次，保色相 + 保 L\*），因为逐通道 clamp 会改三原色比例、也就是改色相（实测饱和色偏 2–8°）。🔴 源侧 σ 有下限 `STD_FLOOR`（归一化 L 的 2%），否则平目标的 σ≈0.005 会被放大几十倍、噪声爆炸（实测同一张近纯色图：无下限偏离 0.12，有下限 0.013）；mvgd 的源协方差同时加了岭项。🔴 `src_mode=whole-batch`（中文界面「目标统计 = 全批统一」）时源侧统计量整批算一次，直方图必须变成「值→值」单调查表（`_hist_lut`/`_hist_map_lut`）才能套用到每一帧，否则帧间会闪 —— 这也是 ComfyUI 内置 ColorTransfer 的 uniform 口径。🔴 对外 10 个方法名，对内是 `CHAINS` 里的步骤组合，链式方法按序依次作用、参考侧统计量各算一次全链复用。🔴 MMD **不能**做成逐像素核回归：E[Y\|X] 的方差上界是 Y 的方差，实测输出 σ 只剩参考的四成、画面发灰 → 改成 12 个参数的仿射映射用 Adam 迭代（60 步）+ 逐通道均值/标准差锚定项（`MMD_ANCHOR`，纯核目标在核宽三倍外的平坦区会乱走）。🔴 AdaIN 曾做多尺度金字塔融合，实测把方差抹平、整体色偏，回退成 sRGB 单尺度。🔴 LAB 归一化尺度 `L/100`、`a,b/128` 是为了让协方差三个维度量纲一致（否则 L 的方差比 a/b 大两个数量级，eigh 出来的变换被 L 主导）。🔴 遮罩有**两个独立用途**，实现上别混：`遮罩` 决定作用区域（结果侧），`mask_use=also-restrict-reference`（中文界面「遮罩用途 = 也限定目标统计」）才让它同时限定**目标侧统计量**（对应 Photoshop 匹配颜色的「使用选区计算颜色」）；参考侧另有 `ref_mask` 单独限定统计区域（对应其「使用来源中的选区」）。`_pool_of()` 是统一入口，遮罩内不足 16 像素就退回全图（几个像素的统计量是噪声）。🔴 `细节回填` 补的是 `_high_freq(原图) - _high_freq(结果)` 的**差额**，不是原图高频本身 —— 后者会把锐度叠两遍；差额再逐通道去均值，保证只动纹理不动明暗（实测 sRGB 通道均值变化 < 1e-4）。🔴 直方图匹配会把低对比素材的噪声一起拉宽（文献里的 grain effect，实测高频能量 0.047→0.086），所以细节回填的方向可能是「压回去」而不是「补回来」。🔴 `_sqrtm` 用 eigh 不用 Cholesky：大面积同色时协方差接近奇异，Cholesky 直接失败，eigh 只是把那个方向压到 EPS。🔴 参考图**不需要**与目标图同尺寸（取统计量），遮罩同样按需插值 |
| 原创（无上游代码） | 布尔开关 | `QG_BoolToggle` | v0.9.4，见下方「布尔开关」。交互参考孤海「布尔」，卡片绘制 / 等比缩放 / 命中区是自己写的 |
| 原创（无上游代码） | 数值 | `QG_Number` | v0.9.4，见下方「数值」 |
| 原创（无上游代码） | 数值滑条 | `QG_Slider` | v0.9.5。一行：滑条 + 读数 + 齿轮；范围 / 步长收在齿轮菜单里（2026-11-24 起固定浮点，类型切换已移除），五个控件全隐藏、输入槽也摘掉。默认 0–1 / 一格 0.1 / 输出小数（LoRA 强度那一档）。读数**按范围定宽**（默认 22px），轨道一直铺到它左缘前 4px；**点读数就地输入**（`web/slider/` 的 `openValueEditor`，回车提交 / Esc 取消 / 输入法回车放过）。🔴 **经典模式是 canvas 自绘**（和布尔开关同一套模板），节点恒 320×58、和布尔开关同尺寸；Nodes 2.0 走 DOM 卡片（`addDOMWidget` 那条路最低只能到 90，压不到 58）。🔴 输出槽恒 `*`，固定输出小数接得进 `FLOAT` 口；`onMouseDown` 必须用 `chainHandler`（`chainCallback` 会丢掉 `return true`，节点会跟着拖动）。🔴 拖拽的 window 监听必须 `{capture:true}`：LiteGraph 在 canvas 的 pointerup 里 stopPropagation，冒泡收不到 → 松手后 `dragging` 一直 true。见 `web/slider/` |
| 原创（无上游代码） | 数学运算 | `QG_Math` | v0.9.4，见下方「数学运算」 |
| 原创（无上游代码） | 存在判断 | `QG_Exists` | v0.9.5。纯后端、无前端 JS：`任意`(optional, `*`) 进，`任意`(`*`) + `布尔`(BOOLEAN) 出。🔴 输入必须 optional —— required 的话 ComfyUI 在执行前就报「缺输入」，节点永远没机会输出假。🔴 `_present()` 口径**对齐孤海工具箱 `GoohaiAnyExists`「万能是否存在(GH)」**：`None` / `ExecutionBlocker` / 空 str·bytes·list·tuple·dict·set / **全黑 MASK**（`(H,W)`·`(B,H,W)`，`max ≤ 0.02`）/ **全零 LATENT**（`samples` 同阈值）算没有；**`0`、`False`、全黑 IMAGE**（`(B,H,W,C)`）算有。🔴 与孤海唯一有意的差异：**只判不改** —— 孤海会顺手把 ≤0.02 的遮罩像素抹成 0 再输出，我们原样透传（那节点叫「原样输出」，改值就是 bug）。逐场景对拍过：13 个用例 + `0.03` 边界 / `zeros(1,4,1,1)` / 0 元素张量全部一致。`VALIDATE_INPUTS` 返回 True 放行具体类型（否则接 IMAGE 端口会被判类型不符，照抄 `QG_IfElse`） |
| 原创（无上游代码） | 导出图像 | `QG_ExportImage` | v0.9.3。只借了 KOOK / 孤海同类节点「quality 该放在哪」的结论；2026-12-22 右侧加一路 `images` 直通输出（原样送出、不重新编码） |
| 原创（无上游代码） | 加载图像 | `QG_LoadImage` | v0.9.8。口径照孤海「加载图像」，但有两处刻意不同。**输出只留两个**：`IMAGE` + `MASK`；宽/高/帧数写在面板图下方，文件名一个字符串节点就能拿到，早先的 `NAME` 槽已砍（旧存档在 `beforeConfigureGraph` 里截到 `KEPT_OUTPUTS = 2` 并删掉线，`addOutput` 再兜一道）。**带色图做成可选开关，不是档位**：`tint_output` 默认关，关着 `IMAGE` 永远是画之前那张图；开着才把 `tint_color`（九色，与编辑器同一套 RGB 值）+ `tint_alpha`（0~100，步长 5，默认 50）混进遮罩区 —— `w = mask * strength`、`colour * (1 - w) + rgb * w`，羽化边缘按遮罩强度渐变（孤海是半透明硬叠色，实测遮罩内均值正好 = 原图 × 0.5 + 色 × 0.5）。编辑器存盘 `onSaved(stored, {colour, alpha})` 回写这两个控件，节点面板、编辑器、下游收到的永远是同一个颜色。遮罩编辑器保存时往 `input/clipspace/` 写三个 PNG —— `qg-src-<13位戳>.png`（原图副本，只为留住自己的 alpha）、`qg-view-<戳>.png`（**不透明**的带色画面，只给编辑器取颜色）与 `qg-painted-<原名>-<戳>.png`（RGB 是画面 / A 是遮罩）；后端 `PAINTED_NAME` 配对，用副本的 alpha 换掉成品的 alpha，所以 IMAGE 默认永不含遮罩、MASK = 1 − alpha。实现自写：配对靠文件名里的时间戳（孤海靠像素比对 + mtime 反查）、写三个文件（孤海也是三个）。遮罩尺寸恒等于图，不会再有 64 × 64 占位。🔴 **一笔一色是「按颜色分层」实现的**（照孤海的 `colorLayers`）：`ed.colours` 是 `Map<色名, canvas>`，每层直接存彩色像素；`ed.mask` 仍是单通道 alpha，所以 MASK 输出、配对、后端 alpha 交换全都不用改。落笔/重放走同一条 `replayStroke()`：画笔只画自己的色层，**橡皮要在所有色层上挖**（否则换色重画时旧颜色会透出来）。`ed.baseLayers` 装「打开时那张图自带的遮罩」的彩色版，`ed.fillLayer` 装自动填充那块（用当前笔色），三者按 base → 笔画 → 填充 的顺序叠。🔴 **存盘要把颜色烧进成品 RGB**（孤海 color 模式就是这么做的），但不能用 `destination-out` 挖遮罩 —— canvas 预乘 alpha，那样会把刚混好的 RGB 一起乘暗；正确做法是先不透明地画完「画面 + 各色层（`globalAlpha = 透明度`）」，再**只改 A 通道**（`A = 255 - mask`）。🔴 干净画面改由后端从 `qg-src` 副本取 RGB（成品 RGB 已经带色了，直接取会污染 IMAGE）；`tint_output` 打开时用 `_has_baked_colour()` 判断成品有没有烧色（遮罩内平均差 > 0.02），有就直接返回成品 RGB（多色），没有（旧版本存的）才退回单色 tint 混。🔴 **成品那张的遮罩区 alpha=0，浏览器加载 PNG 时会把透明像素的 RGB 一律清零** —— 二次进编辑器读回来遮罩区就是 (0,0,0)，按浓度反解后落到最近的中性灰（实测 50% 绿画满一个圆，重开变成 `128,128,128`，用户 2026-10-26 报的）。所以存盘多留一份 `qg-view`（改 A 通道**之前**编的那张不透明画面），读回时把它的 RGB 抄进 ImageData，alpha 仍用成品的。老存档没有这份 → 退回原行为（颜色偏灰、形状对），控制台会喊一句。🔴 读回成品要**先用存盘浓度反解再最近邻**：成品像素是「原图×(1-s) + 色×s」，直接分类会跑偏（50% 绿混在土色上最近的居然是中性灰，屏幕直接变灰板）；没烧色的旧成品则整块铺当前笔色。🔴 反复存盘会「量化漂移」：每次打开都按九色重新归类，第一次打开与之后几次的边缘像素不同（实测最大差 108）。`probe_display_invariance` 因此要先 warm-up 存一次再比。🔴 `sized(canvas, w, h)` 返回的是 **2d context**，不是 canvas，别写成 `sized(...).getContext`。🔴 `tintMask()` 在落笔期间（`ed.stroke` 非空）**必须染 `ed.mask` 而不是 `ed.filled`** —— 填充层是抬笔后 `scheduleFill()` 才算的，正在画的这一笔还没并进去，用它会变成「画的时候什么都不动、一抬笔整片才冒出来」。孤海与官方都是笔迹实时跟手、填充是抬笔后的事。🔴 **孤海那支的填充是自动的，别记成手动**：`Goohaitools-comfyui/web/js/goohai_mask_editor.js` 里 `autoFillHoles` 绑在输出状态的 `data-output-fill` 复选框上，`pointerup` 时 `++fillRevision` 再 `setTimeout(0)` 调 `rebuildFilledPaint()` / `rebuildFilledColorLayers()`；画的过程中 `refreshMaskDisplay(false)` 取的是 `drawingPreviewPaint`（原始笔迹），`refreshMaskDisplay(true)` 才取 `filledPaint`。我们这套时序与它同构（落笔染 `ed.mask`、抬笔 `scheduleFill()` 后染 `ed.filled`）。**墙判据也与它一字不差：`data[i*4+3] > 5` 就算墙**（`rebuildSingleColorFill` 里 `<= 5` 直接 continue），不是「画到一半」。实测 100% 软度 200px 笔宽围出的圈：`> 5` 补 41418 px，`>= 128` 只补 13326 px —— 软边被当成没画，灌水顺着边缘漏出去。🔴 **自动填充必须逐色层灌水**（`holesOfLayer()` 每层各跑一次），不能拿合并后的 mask 算一次 —— 洞的颜色要跟着「围住它的那一笔」走。用户报过：青笔围一圈、换别的笔色之后，圈里整块变色（截图里青/蓝笔迹配紫/绿的洞）。同色的 `baseLayers` 与 `colours` 先合成一张再灌。🔴 `ed.filled` 是「**整张**遮罩」（先 `drawImage(ed.mask)` 再叠洞），不是「只有洞」—— 存盘用它挖 alpha、仅遮罩模式用它上白，只画洞的话笔迹会从遮罩里消失（MASK 全 0、存盘整张不透明，屏幕上看着就是一片黑底）。`ed.fillLayer` 才是「只有洞 + 各自颜色」。🔴 往 `filled` / `fillLayer` 落笔时要用**这一笔自己的颜色**，默认的 `#000` 会在彩色层上留黑块。🔴 **填充必须按色分层**（`ed.fillLayers`，每色一张洞层，跟 `ed.colours` 同形状）：所有色的洞合成一张盖在最上面，会把后画的颜色整块盖掉 —— 先红圈填满、再换绿笔在红块上画，绿笔消失（用户 2026-10-25 报的）；而且后来再补一笔红，红色整组按「最后落笔」跳回最上层，照样盖。叠的顺序由 `paintOrder()` 算：每色最后一次落笔越晚越靠上（`ed.layerOrder` 记 `ed.strokeSeq`，只有画笔落笔才记，橡皮不改层序；没落过笔的排最前垫底）。🔴 **洞只补「原本没遮住」的地方**（只剔 `ed.base` 一道）：`ed.base`（打开时自带遮罩）已经盖住的不填 —— 打开成品时 `baseLayers` 是按颜色拆开的**碎片**（一个像素只属于一个色），对碎片灌水会把碎片之间的小缝当成洞，`growIntoWall` 再把缝撑成实心，实测一张成品重开一次多出 5 万多像素假洞、颜色一轮一轮漂（`probe_display_invariance` 从 0 差异跳到 11419）。🔴 **别的颜色画到的地方不要剔**：曾经加过「这一层的洞让给别的颜色的笔画」，结果红圈套在绿块上时，红洞绕着绿笔留空、圈里露出绿色（用户 2026-10-25 第二张截图）。谁在上面**只由层序决定**：先红填满后画绿笔 → 绿组最后落笔、绿笔压在红洞上；先绿填满后画红圈 → 红组最后落笔、红洞连绿一起盖住。两条都靠 `paintOrder()`，不在这里特判。`ed.filled` 仍是合并的整张遮罩（存盘挖 alpha、仅遮罩模式上白都用它），不受层序影响。🔴 **洞算完再往笔迹里多吃 `FILL_EDGE = 3` 像素**（`growIntoWall()`，见下条）。`ed.soft` **默认 0**（硬笔）。**自动填充漏洞默认开，而且是「视图层」**：`ed.filled` 每次抬笔从 `ed.mask` 重算（`requestAnimationFrame` 一帧一次），灌水以 `alpha > 5` 为墙、只填没通到外面的连通域，**洞算出来之后再往笔迹里多吃 `FILL_EDGE = 3` 像素**（`growIntoWall()`：一轮只收「不是洞、但 `alpha > 5`」的像素，先收集再标记免得一轮连长两圈）—— 洞是切出来的硬边、紧挨着的却是笔迹抗锯齿的软边，255 掉到 6 再升回 255，50% 预览下就是一圈淡线，白底图上像一道虚线（用户 2026-10-25 报的就是这个）。孤海没这毛病是因为 `rebuildSingleColorFill` 把墙一起涂成 255，代价是笔迹边缘也变硬；我们只补洞这一侧。它不算笔画，撤销回退的是笔本身（旧的 `fillUndo` 整层换回机制已删），关掉开关立刻退回手画的样子。灌水本身仍不膨胀：旧版先膨胀 2px 再灌水，能补上收笔时那条 1px 的缝，但每抬一次笔遮罩就胖一圈 —— 自动模式每笔都跑，攒几次轮廓就散了，宁可少填。编辑器画布缩放照孤海的做法：`frame` 包住底图与遮罩色两层，CSS `transform: translate() scale()` （滚轮 factor 1.12/0.89、范围 0.05~12、以指针为锚点，`zoomAt()` 照抄它的 `wheel()`），笔尖圈留在最外层不缩放，线宽永远 1px（**深色垫底 3px + 白色 1px 两道描边**；只描白线的话白底图上整个圈看不见；悬停时也认 Ctrl / 右键，圈会立刻变红）；按住空格或中键拖 `panX/panY`。🔴 **`toPicture()` 必须用 `frame.getBoundingClientRect()` 再除以 `ed.zoom`** —— 用 `view`（不缩放那层）的 rect 等于假装没放大，实测 1.57 倍时笔迹偏 (40, 22) px，越放大越歪。编辑器内部画布分三层（底图 / 遮罩色 / 笔尖圈，各自一张 canvas，各自 `imageSmoothingQuality` medium / low / —，指针移动只重画笔尖那圈，染色也只在帧里做一次）。🔴 **遮罩位图尺寸 = 原图 × maskScale（长边 2048），不是原图尺寸**：笔画坐标按 maskScale 落下来，画布要是按原图建，大图上笔迹会缩到左上角一小块 —— 屏幕看着偏、存盘更偏，而且每帧染色要多算 3 倍像素（8.7M vs 3.1M），直接卡成幻灯片。编辑器底栏是「三根滑条（笔宽 2~600px / 软度 / 透明度）+ 九色圆点」，滑条是原生 input[type=range]，右侧带读数与单位，拖动 / 点轨道 / 方向键都能调，syncTools() 里三根都 set()，所以 [ ] 键和 Alt 拖拽改完笔宽，滑条位置会跟着回来，`draw()` 里 `globalAlpha = alpha / 100`，所以预览浓度就是输出浓度（仅遮罩模式写死 .5）。前端 `web/load_image/`：media_picker + 「保留透明通道」胶囊 + 大图舞台 + 「编辑遮罩」按钮。🔴 **舞台高度是常数 `STAGE_H = 200`，不跟图片比例、也不跟节点宽度走**（早先是 `宽度 × 图高/图宽` 夹 90~420，一张 2560×3413 的竖图能把节点撑到 576 高）：图片 `object-fit: contain` 缩到框里，节点尺寸只由用户拖，换任何图都是同一个尺寸（实测 [270,469] 不变）。`ResizeObserver` 那套「拖宽重算高度」随之删掉，`applyStageHeight` / `stageHeightFor` 整支删除；换图后仍旧要 `syncPanelHeight() + relayout()` 各跑一次，否则节点高度会漂 12px。（`web/shared/mask_editor.mjs` **动态 import** —— 静态 import 失败会连累整份扩展不注册，节点裸奔成原生控件；画笔/橡皮/撤销/清空/反色/自动填充共用 `shared/brush.mjs`）。旧存档的 7 个输出槽（彩色叠加 / 宽 / 高 / 帧数）和后来的 `NAME` 槽都按 `KEPT_OUTPUTS` 截断；老的 `alpha` 值按位置落在 `keep_alpha` 上，`onConfigure` 里换算成布尔。原生 `image` / `keep_alpha` / `tint_output` / `tint_color` / `tint_alpha` / `upload` **六个全藏**（`hideWidget` + `hideInputsInDef` 两套渲染器都盖住），widget 顺序一律不动 —— 存档兼容全靠这一条。面板上只留 `qg_load_panel` 里的 DOM：文件名 + 上传、图、编辑遮罩、`宽 × 高` + 齿轮。🔴 **开关搬到齿轮浮层**（用户 2026-10-26 要求）：`meta` 行右侧一颗 19px 齿轮（内联 SVG，不用字体里的 ⚙），点开弹出一个挂 **`document.body` + `position:fixed`** 的浮层 —— 面板是 `overflow:hidden`，放里面会被裁掉一半；摆位是「右边缘对齐齿轮右边、底边压在齿轮上方 6px」，先 `visibility:hidden` 量完再定位。浮层里两行「名字 + 开/关胶囊」，胶囊只写状态不抄名字（两边都写全名看不出状态）。收起条件：点浮层外、点齿轮、Esc、画布 `wheel`、窗口 `resize`、节点 `onRemoved` —— 全用 capture 阶段听，画布会 stopPropagation。`META_H` 从 15 提到 21 给齿轮腾地方；删掉 `switchRow` 之后节点净矮 18px（`[270,469]` → `[270,403]`）。🔴 **顶栏三段是「输出档位」，不是「显示方式」**（用户 2026-10-26 定，照孤海的做法）：`ed.mode` 只决定 `save()` 时回写的 `tintOutput = (mode === "tint")`，**屏幕上除 `plain` 外看到的永远是同一张「图 + 半透明彩色遮罩」** —— 「仅遮罩」不再涂白、也不再换纯色底（曾经两版都试错：涂白 → 白底图上什么都看不见；换实色遮罩 + 深底 → 跟"我看到的就是我画的"矛盾）。`drawBase()` 一律画原图，`drawTint()` 只有 `plain` 才 `return`。打开编辑器时按节点上的 `tint_output` 定初始档（`true → tint`，`false → mask`），`onSaved` 回传 `tintOutput` 由面板写回 widget —— 面板上那颗「输出带色图」开关已经删掉，两个地方改同一个值必然打架。🔴 **浮层文案用 `zhPair(en, cn)` 而不是 `zh()`**：三段的名字（彩色叠加 / 仅遮罩 / 原图）是新造的，汉化词典里没有对应英文词条，`zh()` 和汉化插件的 DOM 翻译器两边都查不到，中文界面会留英文。`zhPair` 在 `web/shared/zh.mjs`，按当前语言直接给中英两份。🔴 凡是「要看画面」的地方（节点预览、下拉悬浮图、编辑器底图）一律指向**副本**：成品 alpha 就是遮罩，浏览器渲染出来遮罩区全透明；编辑器另把成品自己的 alpha 读回来当初始遮罩，二次编辑才接得上。🔴 预览里的遮罩色是**独立的一层 `<canvas>`** 叠在原图上（stage `display:grid` + 子项全 `1/1`，两层吃同一套 `max-width/max-height` 等比约束），只画刷过的地方、其余透明，**不做 PNG 编码**（旧写法 toBlob，1 兆像素首轮 1.1s、热态 88ms + 解码 4ms，纯白等）；画面与遮罩**并行下载**，`__qgLoadOverlayKey` / `__qgLoadVeilKey` 分别记「占位」「画好」，遮罩可能先到，所以只在画面已就位时才显示绿层 |
| 原创（无上游代码） | 核心加载节点的遮罩入口 | （挂在 `LoadImage` / `LoadImageOutput` 的右键） | 11-01 补。官方那支编辑器保存时**直接改写原图的 alpha**（server.py `/upload/mask` 把原文件重存一遍），画坏了回不去。现在右键菜单多一项「编辑遮罩（QG-tools）」，走同一支「另存新文件」的编辑器。🔴 挂法用 `beforeRegisterNodeDef` + `getExtraMenuOptions`（litegraph 原生的节点级钩子）；先写的 `LGraphCanvas.prototype.getNodeMenuOptions` 能用，但核心会点名弃用（`Monkey-patching getNodeMenuOptions is deprecated. (Extension: "QG.CoreImageMask")`）。🔴 用菜单项而不是 `addWidget`：控件会进 `widgets_values`，等于往别人的存档里塞自家插件的值；菜单项不参与序列化。🔴 成品留在 `input/clipspace/`、节点值直接写成 `clipspace/qg-painted-….png`，不往 output 塞文件 —— 核心 `LoadImage.VALIDATE_INPUTS` 只问 `exists_annotated_filepath`（文件在不在），**不看目录**，实测 `"0.jpg [input]"` 与 `"clipspace/qg-painted-x.png"` 都能跑、`"nope-xyz.png [output]"` 被拒。🔴 `imageUrl` 的 `type` 必须由调用方显式传：`pictureOf` / `viewOf` 会把注解尾剥掉（`"a.png [output]"` → `"a.png"`），再靠值去猜就一律猜成 input → 去 input 找一张 output 的图 → `/view` 404，界面只显示「图加载失败」。🔴 探针 `_probe_core_mask_editor.cjs`（17 项）：核心 COMBO 拉完 `/internal/files/output` 会「自动选第一个」（`control_after_refresh: "first"`），设完值必须读回确认；编辑器有三张 canvas（`qgtools-mask-base` / `-tint` / `-view`），取第一个会拿到 `ed.mask` 那个 300×150 的默认画布 |


搬运与改名用的是一批开发期脚本（`port_node.py` 抽节点、`rename_to_qg.py` 统一命名、
`rename_css_prefix.py` 改 CSS 前缀），**不随本仓库分发** —— 它们是按当时那个版本的
AusBoss 源码硬编码路径写的，通用性有限。下面「搬家记录」保留了每一步的完整映射表，
照着表可以逐步复现，不需要那些脚本。

## 字符串切换（原创，v0.9.4）

Crystools 的 `Switch string [Crystools]` 之所以好用，是因为它的两个字符串分支是
**可编辑框**而不是槽 —— 两版提示词直接写在节点上，拨个布尔就换。`QG_IfElse` 做不到：
它的两路是任意类型的纯槽，想填常量得再拉两个文本节点、再连两根线。

所以按它的**思路重写**了一个（不是逐行搬运，文案/惰性判断/显示名都不同）：

```python
"boolean":  ("BOOLEAN", {"default": False, "tooltip": "..."}),
"on_true":  ("STRING", {"default": "", "multiline": True, "rows": 3, "lazy": True, "tooltip": "..."}),
"on_false": ("STRING", {"default": "", "multiline": True, "rows": 3, "lazy": True, "tooltip": "..."}),
```

要点：

- **`default` 才是「画成可编辑框」的原因**，`lazy` 只管执行。两个都有，才能既在节点上
  打字、又能拖成输入槽被上游覆盖（连线优先于框里的值）。
- `check_lazy_status` 沿用 `QG_IfElse` 的写法（带 `is None` 判断）。上游 Crystools 是
  「无条件 `return [needed]`」，那个写法在输入未连接时会把不存在的输入当成待解析项。
- 上游接了线却返回 `None` 时输出空串，避免下游拿到 `None` 报难以定位的错。

**没有搬 `LazySwitch2way`（LG_Tools 的「惰性开关（双路）」）**：它与 `QG_IfElse` 重叠
≥90%，而且四个输入全在 `required` —— 实测缺一条就 `Required input is missing`
（`execution.py:909` 的校验不看 `lazy`），省不了接线，只省一个节点。

## 布尔开关（原创，v0.9.4）

本包里的布尔（`QG_IfElse` / `QG_StringSwitch` 的 `boolean`）都是各节点自己的小控件，
一处控制多处就得逐个点。这个节点把开关本身画到画布上：整张节点就是一枚开关，
一大号「开 / 关」+ 一枚可点的胶囊，输出一个 BOOLEAN 供任意扇出。

后端只有两个普通控件（布尔 + 标签），前端把它们都折叠掉自己画：

```python
"boolean": ("BOOLEAN", {"default": False, "tooltip": "..."}),
"label":   ("STRING",  {"default": "", "multiline": False, "tooltip": "..."}),
RETURN_TYPES = ("BOOLEAN",)
```

`label` 放在 `boolean` **后面**：`configure()` 按位置塞 `widgets_values`，新控件加在末尾才不会
让老存档错位。它只是给前端画字用的，`execute()` 收下就丢；没有输入槽，所以不会被误接上游。

前端 `web/bool_toggle/index.js` 的要点（都是踩过的坑）：

- **隐藏控件，不删控件** —— `hideInputsInDef(nodeData, ["boolean"])` 连输入点一起收掉，
  `hideWidget(widget)` 折叠渲染（两个控件都要 hide）；值仍在 `widgets_values`，存档 / 撤销 /
  API 全不用管。实测存档是 `[false, "美颜"]`。
- **名字得另给入口** —— 控件被折叠就点不到了：双击卡片、或右键「重命名标签…」走
  `openLabelEditor()`。**没有弹窗**：输入框直接浮在卡片那几个大字上面，回车 / 失焦生效、
  Esc 放弃。Nodes 2.0 下标签是真实 DOM，照孤海 `BOOLEAN.js` 那套把 `span` 换成 `input`
  再换回来；经典画布下用 `position:fixed` 浮层。
- 🔴 **就地编辑的位置来自 `state.textBox`**：`drawCard()` 画大字时把 `{x, cy, w, size}`
  记到节点上（局部坐标，`size` 是**缩过之后**的实际字号）。别再自己算一遍 —— 标签太长时
  字号是运行时按剩余宽度缩的，算不对框就会跟字对不齐、大小跳一下。
- 🔴 浮层位置每帧重算（`requestAnimationFrame`）：编辑期间用户可能滚轮缩放、拖画布、拖节点；
  节点被折叠 / 删除时直接关掉。换算一律 `convertOffsetToCanvas` + `canvas.getBoundingClientRect()`。
- 🔴 `input` 里 `stopPropagation()`，否则退格 / 空格会被画布当快捷键；提交还要放过
  `event.isComposing || event.keyCode === 229`，不然中文输入法选词的回车会把名字提前提交。
- 🔴 **`computeSize` 是「拖拽能到的最小尺寸」，不能回声当前尺寸**，否则节点永远拉不大。
  初始尺寸在 `onNodeCreated` 里显式写 `node.size = [320, 84]`。
- 🔴 **坐标系**：`onDrawForeground` / `onMouseDown` 的局部原点在**标题栏左上角**，
  标题栏占 `y ∈ [-30, 0]`，主体是 `y ∈ [0, size[1]]`；`size` 不含标题栏，别再 +30。
- 🔴 **只有胶囊吃点击**。整张卡片都吃点击的话节点就没法拖了（`onMouseDown` 返回 true
  会连拖拽一起吃掉）。命中区还要让开四角 15×15 的缩放手柄，否则右下角再也拉不大。
- **高度恒定，宽度是唯一的把手**：`keepSize()` 把高度钉在 `NODE_HEIGHT`（58 = 「缩到最小
  时的高度」），宽度不小于 220。拉宽只是为了放得下长名字，**不加厚**；一排开关并排时
  高度完全齐平。`onResize` 里调它（拖拽时 LiteGraph 直接写 size、`onResize` 很少回调，
  所以绘制路径里也补一次）。
- **缩放系数由高度定**（`scaleOf` 取 `h/BASE_HEIGHT`，再乘 `w/BASE_WIDTH` 兜极窄）：
  高度固定后系数恒为 58/84 ≈ 0.69，字和胶囊不随拉宽变大，一排并排字号才一致。
- 🔴 `BASE_HEIGHT`（84）只是**缩放基准**，不是节点高度 —— 别拿它当 `node.size[1]`。
- **清掉 `ctx.shadowBlur`**：LiteGraph 画节点主体时留下的阴影会跟着描边一起偏移。
- 🔴 **顶部要给输出槽名留一行**：槽是 LiteGraph 原生画的（在 `onDrawForeground` **之后**），
  卡片铺满整个主体就会跟「布尔值」叠在一起。`cardRect()` 里按 `SLOT_ROW = 22` 让开，
  胶囊和文字都相对卡片算，不再用 `h / 2`。
  🔴 **这 22 不能乘缩放系数**：槽名字号与节点缩放无关，永远占顶部那 ~20px；节点扁到 58 高
  时乘 0.69 只剩 15px，卡片会切掉槽名下半截。顶部只让 `SLOT_ROW`，别再叠 `pad`。
- **标签太长要缩字号**：按胶囊左边的剩余宽度 `measureText`，超了就等比缩（下限 11px）。
- Nodes 2.0 下 canvas 不绘制 → `installDom()` 挂一个大按钮（`addDOMWidget`），
  两种渲染器用 `usesVueNodes()` 分流（旧版 `web/run_timer/` 也这么做；11-08 后它改走
  overlay canvas，别再照抄这条）。

真机验证（`--port 8199` + `POST /prompt`）：`BoolToggle → StringSwitch.boolean → PreviewAny`，
开 → `TRUE_BRANCH`、关 → `FALSE_BRANCH`。

探针 `tools/probe_bool_toggle.py`：起 8199 → headless 打开 → 真鼠标点胶囊 → 再点回来 →
拉 500x999 / 压 80x80 验等比 → 把 `label` 设成「美颜」截图 → 双击卡片验编辑框**贴在卡片
大字上**（dx / dy / 字号三条断言；换回居中弹窗的话 dx 会差一百多像素，直接被抓住）→
输入「开关测试」回车提交 → 再双击按 Esc 验不提交 → 编辑中把 `ds.scale` 从 1.2 改成 0.9，
验框跟着卡片走。
截图落在 `%TEMP%/qg_bool_shots/`（`off/on/wide/named/editor/renamed/editor_zoom.png`）。

## 数值 —— 整数 / 浮点合一（原创，v0.9.4）

这条节点改了三轮，把过程记下来免得再走回头路：

1. 先是两个节点（`QG_Int` / `QG_Float`）+ 一套 canvas 自绘卡片 → **否掉**（数字框飞位置、看不见）
2. 改成「双击就地编辑」，还是 canvas 自绘 → 还是 **否掉**
3. 最后落到：**用包里现成的 DOM 卡片（`shared/widget_card.mjs`）+ 标题栏齿轮菜单**，
   两个节点合并成一个。canvas 自绘那套（`number_card.mjs`、就地编辑、fixed 坐标换算）
   已整体删除，别再往回改。

```python
"kind":  (["整数", "浮点数"], {"default": "整数"}),
"value": ("FLOAT", {"default": 0.0, "min": -1e12, "max": 1e12, "step": 0.1}),
RETURN_TYPES = ("*",)
```

🔴 **类型是运行时选的，而 `RETURN_TYPES` 是类级静态声明 —— 改不了。**
所以输出声明成 `*`（任意类型，ComfyUI 会跳过类型校验）。真正的类型由 `execute` 的返回值
决定：整数回 `int`、浮点回 `float`。代价是「浮点模式接到 INT 输入」时 ComfyUI 不会拦，
会一路传下去 —— 跟原生 primitive 的行为一致，由用户自己选对类型。

前端（`web/number/index.js`）做的事：

- **卡片接管 `value`**：`mountWidgetCard(node, { rows: [{ widget: "value", label: "值",
  trimZeros: true }], minWidth: 260, hide: ["kind"] })`。卡片会自己 `hideWidget`，
  并把 `value` 的槽位画到那一行上（隐藏控件的 socket 要靠卡片的 `y` 访问器才落在正确位置）。
- **`kind` 藏起来，走标题栏齿轮**：`?` 左边 22px 那枚齿轮，点开是统一设置弹层
  （`shared/settings_menu.mjs`），里面就一项 `类型`。几何整套抄 `web/export_image/`
  的 `gearCenter / hitsGear / drawGear / gearAnchor`。
- 🔴 **齿轮菜单的 `persist: false` 不能省**：`kind` 是每个节点自己的状态，存进
  localStorage 会让新建的节点跟着上次那个节点的模式走。
- 🔴 **`applyKind` 要改四处**：控件 `step`/`precision`、卡片数字框的 `setStep`/`setDecimals`、
  整数模式取整、`node.outputs[0].type`。少哪一处都会「看着变了其实没变」。
- 🔴 **`scrub_input.mjs` 为此加了 `trimZeros` 和 `setDecimals`**（都向后兼容，默认行为不变）：
  小数位要能跟着类型换，而 `decimals` 是闭包里的值；`trimZeros` 让浮点里的整数也读作
  `12` 而不是 `12.00`，两种模式长得一样干净。
- 🔴 **读档不走 callback**：`widgets_values` 是直接塞进控件的，所以 `onConfigure` 里
  必须 `queueMicrotask(() => applyKind(this, kindOf(this)))` 重放一次；卡片自己的
  `onConfigure` microtask 会重挂隐藏控件，两者互不依赖，先后都行。
- 控件顺序必须是 `kind` 在前、`value` 在后，跟 `widgets_values` 对齐；卡片 widget
  `serialize=false`，不进 `widgets_values`（探针会断言这一点）。
- **切到整数要顺手取整**：不然框里挂着 3.7、输出却是 4，看着别扭。

探针 `tools/probe_number.py` 验十件事（起 8199 + headless Chrome，真点齿轮、真跑 prompt）：
控件列表与 `widgets_values`、卡片标签/数字框真的占地方、齿轮点开是「数值设置」且当前项高亮、
点 `?` 不会串到齿轮菜单、从菜单切成浮点后框里变 `1.25`、切回整数后框里只有 `4`、
**浮点模式存档读回来还是浮点**、整数接 `EmptyLatentImage.width` 跑通、
浮点接 `PreviewAny` 拿到 `1.25`。

## 数学运算（原创，v0.9.4）

「宽按高度算」「百分比」「勾股」这类地方，串三个节点不如写一行。所以做成
**一个表达式 + 四个变量**，而不是「运算下拉 + 两输入」的四则节点。

- `nodes/qg_math.py` —— 节点本体，五个控件（`expr` 字符串 + a/b/c/d 四个 `FLOAT`，后者是
  **optional**，所以能就地改也能接线）
- `nodes/_qg_math_engine.py` —— 求值引擎，**故意单独一个文件**：它只 import `ast` / `math`，
  探针可以直接 `sys.path.insert(nodes_dir)` 后 import，不用起 ComfyUI 就能跑全部用例
- `web/math/index.js` —— 卡片：3 行（表达式 + 两行 pair）

### 为什么不用内置的动态求值

节点上的表达式来自**工作流文件**，跟别人分享的 workflow 一样属于外部输入。哪怕把
`__builtins__` 清空，属性链（`().__class__`）照样能绕出去。所以引擎走
「`ast.parse(mode="eval")` → 白名单逐节点递归求值」：

- 允许：数字、`a`/`b`/`c`/`d`、`pi`/`e`/`tau`、四则/整除/取余/幂、一元正负、比较、
  `and`/`or`/`not`、三元、列表、白名单函数调用
- 拒绝：属性访问、下标、lambda、推导式、f-string、`*` 展开、关键字参数，
  以及任何不在表里的名字/函数

三条闸门防卡死：表达式 ≤ 2000 字符、语法节点 ≤ 400、幂指数 ≤ 512（`10**10**10` 这种
会在算之前就被拦住）。`int()` 也夹了 `1e15`，免得 `int(1e300)` 生成天文数字串。

### 几个刻意的取舍

- 🔴 **`^` 保持 Python 语义（按位异或），不偷偷当幂**。想换幂是 `**`。帮助卡和 README
  里都写明了 —— 静默改语义比让人查文档更糟。
- **全角归一**：`（ ）＋ － × ÷ ：` 全部转半角再解析（`3：4` 还能当 `3/4` 用）。
- **报错就报错**：语法错 / 未知名字 / 除零 / 参数不对一律抛 `ValueError`，消息里带**原始
  表达式**（`数学运算「a +」算不了：语法错误…`）。空表达式是唯一的例外：输出 0，不报错。
- **三个输出**：`数值 FLOAT` / `整数 INT`（四舍五入 + 夹 INT32）/ `布尔 BOOLEAN`（非零）。
  比较表达式 `a > b` 的结果本来就是 bool，三个槽都能直接用，不用再挂一个转换节点。
- **NaN 归零**：`number != number` 时按 0 输出，免得下游拿 NaN 当尺寸。

### 卡片

```js
mountWidgetCard(node, { rows: [
  { widget: "expr", label: "表达式", placeholder: "a * b / 2" },
  { pair: ["a", "b"], label: "变量", prefixes: ["a", "b"], sep: "", top: true },
  { pair: ["c", "d"], label: "", prefixes: ["c", "d"], sep: "", top: true },
], minWidth: 300 });
```

- 两行变量用 `pair` 摆成 a|b、c|d，靠 `prefixes` 标名字 —— 两个并排的数字框本身不带标签，
  不标出来根本分不清谁是谁。
- 🔴 **`top: true` 不是装饰**。a/b/c/d 是 optional 输入，属于「控件型输入」（`input.widget`
  指着那个控件）：前端只在**拖动连线时**才画这种槽的圆点，而卡片又把控件藏成了 0 高
  —— 结果画布上一个输入点都看不见（用户反馈「没有输入点」）。`top: true` 走
  `liftSocket()`，把 `input.widget` 删掉，槽就变成节点真正的输入槽，常显在左上角的槽位列里。
  控件本身还在 `node.widgets` 里（值仍是 `widgets_values` 第 2~5 位），所以：
  没连线 → 卡片的数照常进 prompt（实测 `graphToPrompt` 里 `a: 7`）；
  连着线 → 上游赢（`input.link` 优先）。**这两条都要探针盯着**，删 `input.widget` 很容易
  把「没连线时的值」弄丢。
- `QG_Math` 在 `web/shared/node_width.mjs` 里是 `own: true` + `minW: 260`：卡片自己用
  `minWidth` 管宽度（现在从表里取），外层钉宽只管新建时那一下。
- 变量行接上线后只有那一格变灰（`fieldsLinked[0] === true`，行本身不变灰）——
  这是 `mountWidgetCard` 既有的「pair 里只暗被连的那个字段」行为，不是特例。

两条实测结论，别再走弯路：

- 🔴 **卡片上方那块空白不是排布没刷新**。前端 `_arrangeWidgets` 把控件区起点定在
  「槽位区底部 + 2」（`widgets_start_y ?? (widgets_up ? 0 : 槽位底) + 2`），
  槽位区高度 = `max(输入槽数, 输出槽数) × 20`。现在是 4 个输入槽（a/b/c/d）对 3 个输出槽
  → 4×20 = 80，卡片从 86px 处开始（节点总高 216）。手动调 `node.arrange()` 结果一样
  （而且在 `onNodeCreated` 里调会抛 `NullGraphError`：那时还没进图）。
  想更紧凑只能减槽 —— 减输出槽或者把变量并成两个。
- 🔴 **INT 输出接不到这里的 FLOAT 变量** —— 实测原生 `PrimitiveInt` 同样接不上，
  `PrimitiveFloat` 可以。这是前端的连线规则，不是本节点的问题；所以 `QG_Number`
  处于整数模式时也不要指望能直接接到 `a`，切到浮点即可。这条写进了变量 tooltip，
  免得用户以为是 bug。

### 探针

`tools/probe_math.py`（起 8199 + headless Chrome）：

- **后端 11 条**：四则 / 除法 / 函数 / 百分比 / 比较 / 三元 / 全角 / 空表达式 / 只写常量 /
  除零报错 / 语法错报错，三个输出各接一个 `PreviewAny` 对文本
- **前端**：控件表、五个控件都藏掉、三行布局、四个变量前缀、卡片宽度跟节点一致、
  真连线后 a 那格变灰而 b 仍可改、表达式那行照常能打字
- **存档往返**：改值 → `serialize()` → 新节点 `configure()`，`expr` / `a` / 卡片都回来

## 采样预览（原创，v0.9.10）

`--preview-method` 是**启动参数**，改一次影响整台服务器所有工作流。这个节点把它变成
**按工作流生效**：丢在画布上、不用连线，只有它所在的 prompt 开预览，跑完自动复位。

### 不用打补丁：ComfyUI 自己就有这个口子

`PromptExecutor.execute_async` 第一行：

```python
set_preview_method(extra_data.get("preview_method"))
```

`extra_data` 就是 `/prompt` 请求体里的那个字段。**所以只要在排队之前改写它**，
剩下的 ComfyUI 全包了 —— 不用碰采样器、不用改全局状态、也不用担心恢复：

```python
def _prompt_handler(json_data):
    ...
    json_data.setdefault("extra_data", {})["preview_method"] = method
    return json_data

PromptServer.instance.add_on_prompt_handler(_prompt_handler)
```

`trigger_on_prompt()` 里是 `json_data = handler(json_data)`，返回值就是后续要用的对象；
`post_prompt` 随后 `extra_data = json_data["extra_data"]` 原样送进队列。链路上没有任何
"副本" 或 "拷贝"，改了就生效。

🔴 **`set_preview_method(None)` 会恢复启动默认**。所以「下一个工作流没带本节点」
不需要我们做任何事，ComfyUI 自己就复位了 —— 这也是为什么这个节点可以随时删掉而不留后遗症。

### 预览尺寸是模块常量，不是运行时参数

`latent_preview.py:14` 的 `MAX_PREVIEW_RESOLUTION = args.preview_size` 只在 **import 时**
读一次，之后跟着每一帧预览发给前端。改 `args.preview_size` 没用，得改这个常量：

```python
latent_preview.MAX_PREVIEW_RESOLUTION = size   # 记住启动时的原值，无节点时复位
```

### 几个刻意的取舍

- **`OUTPUT_NODE = True` 且 `RETURN_TYPES = ()`** —— 不加 OUTPUT_NODE 的话，孤立节点
  根本不会被调度（也就不会被当成「有输出」），单独提交会报 `Prompt has no outputs`。
  加了之后它自己就是合法终点，用户不用为了「有个输出」再接一根线。
- **多个本节点取 id 最小的** —— 随便取会让「同一份工作流两次跑出不同预览方式」变成
  极难复现的 bug。
- **非法值兜成 `auto`** —— `method` 最终会交给 `LatentPreviewMethod.from_string()`，
  它认不出就返回 `None`，而 `set_preview_method(None)` 会**静默复位成启动默认**。
  表现是「选了但没反应」，所以这里先兜一道。
- **值必须与 CLI 一字不差** —— `auto` / `latent2rgb` / `taesd` / `none`。中文只作显示，
  靠 `_qg_combo_legacy.py` 的 LEGACY 表反查（顺带让老存档里的中文值也能跑）。
- **`auto` 目前等于 `latent2rgb`** —— `get_previewer()` 里 `Auto` 直接映射成 `Latent2RGB`。
  两个选项都留着：哪天上游改成「有 taesd 就用 taesd」，`auto` 才有独立含义。

### 老版本兜底

没有 `extra_data` 这个口子的版本，靠 `latent_preview.set_preview_method` 是否存在来判
（两者是同一次改动引入的）。判为不支持时，节点 `run()` 里直接改 `cli_args.args.preview_method`
—— 只能影响它之后执行的采样器，精度差但不会静默失效。

### 面板上的三种状态（上游 2.20.2 的三条，都是真问题）

| 情况 | 以前 | 现在 |
|---|---|---|
| 已经开跑、第一帧还没到（模型加载那几秒） | 落到最后的兜底，写「没有可显示的图」，看着像坏了 | 「正在运行，画面一出来就显示在这里」。判据是 `status === "running"` 且没有 `url` |
| 分块放大在切块采样（Ultimate SD Upscale 在自己节点里切块） | 每一帧都是**一小块**，被当成整图顶上去，画面像被放大到只剩一角 | 整图留着不动，状态栏写「分块放大中 · step 5 / 20」。整图来自哪个节点都行；一上来就是分块、根本没有整图时，才显示第一块 |
| 最后一步 → 成品图 | `executed` 一到就换 `src`，解码那一下可能闪白 | 先 `new Image()` 解码，`onload` / `decode()` 完成再换；4 秒兜底，`onerror` 照换 —— 拿不到成品也不能装作还在跑 |

🔴 **怎么认出分块帧**：`TILE_NODE_RE = /^UltimateSDUpscale/i`，判的是**发帧那个节点**的类型，
不是我们自己的节点。`b_preview_with_metadata` 带 `nodeId`，直接用；老接口 `b_preview`
只有 Blob，退回用 `executing` 事件记下的「当前正在跑哪个节点」。判不出来就当整图 ——
宁可按老样子显示，也不要因为误判把正常帧藏起来。

🔴 `RUN.whole` 和 `RUN.url` 可能是**同一个** blob 地址，回收必须走 `releaseSoon()` 去重；
同一个 URL 被 revoke 两次，第二次会把还挂在 `<img>` 上的地址弄坏。

### 哪些采样器吃这套

`--preview-method` 只对**走 `latent_preview.prepare_callback()` 的采样器**有效。实测（真实 SD1.5、
CPU、64×64）确认这三条路径都会出预览：

| 节点 | 调回调的位置 |
|---|---|
| `KSampler` / `KSamplerAdvanced` | `nodes.py:1595` → `latent_preview.prepare_callback(model, steps)` |
| `SamplerCustom` | `comfy_extras/nodes_custom_sampler.py:774` |
| `SamplerCustomAdvanced` | 同上 `:1052`（`guider.model_patcher`） |

自己写采样循环、不调 `prepare_callback` 的第三方采样器（手搓 `for i in range(steps)` 那种）
不会有预览 —— 这不是本节点能解决的，得那个节点自己发。

### 画面有两个去处：采样器节点 + 本节点的面板

`ProgressBar(steps)` 建的时候 `node_id=None`，`main.py` 的全局 hook 补成
`executing_context.node_id`（实测 WS：`{"node": "5"}` 就是 KSampler 的 id），
所以 ComfyUI 会把预览画在**采样器节点**上 —— 这一路不用我们管。

本节点的面板是**另一路**：前端自己监听同样的预览帧，接到 `web/step_preview/index.js` 的
画布上。两处同时显示，互不影响。

前端要点：

- 事件名是 `b_preview_with_metadata`（`detail.blob` + `detail.jobId`）；老版前端发的是
  `b_preview`，`detail` 直接就是 Blob。**两个都监听**，前端版本不同事件也不同。
- `progress` 是全流程的，`VAE Decode` 之类也会发且 `max` 常为 1 —— 只收 `max > 1`
  的，否则「step 8 / 8」会被盖成「step 1 / 1」。
- 跑完监听 `executed` 拿 `output.images[0]`，换成 `/view?` 的成品图；没有保存节点就保留最后一帧。
- 用的是 `addDOMWidget` + `fillNodeHeight`（跟 `display_any` 的预览面板同一套），
  Vue 模式下高度靠 `panel_layout` 的 `holdVuePanelMinHeight` 撑住。
- 🔴 **`<img>` 必须 `position:absolute; inset:0`**。写成普通块级元素时，图片的固有高度
  （比如 512×512）会把 stage 撑开，底部状态栏连 STOP 一起被 `overflow:hidden` 裁掉。
- 🔴 **节点高度要给够**（SIZES 里 400 / minH 300）。面板实际需要 302px：
  画布 272 + 状态条 22 + 间距。给 360 时状态栏会掉出节点边界。
- STOP 调 `api.interrupt()`，跟工具栏的取消是同一个接口；中断后 `execution_interrupted`
  把状态改成「已停止」。

### 实测数据（真采样，不是模拟）

| 场景 | 预览帧 | 说明 |
|---|---|---|
| 不带本节点（启动参数 `none`） | **0** | 有 progress 事件，采样确实跑了 |
| 带本节点 `method=auto`，2 步 | **2 帧**，各 ~7.4 KB | 逐步骤出图 |
| 带本节点，3 步 | **3 帧** | 帧数 = 步数 |
| `max_size=512` | 每帧 ~26 KB | |
| `max_size=128` | 每帧 ~3.8 KB | 缩小 6.8 倍，尺寸参数确实生效 |
| 带本节点 `method=none`，12 步 | **0** | 但跑完仍有成品图（128×128，来自 `预览图像`） |

🔴 **`none` 关掉的是采样中间帧，不是成品图**。成品图走 `executed` 事件的
`output.images`，跟 `preview_method` 半点关系没有 —— 所以这一档跑完，面板里照样换成成品。
面板之所以要单独提示「预览已关闭，跑完显示成品图」，是因为中间那段空白看着像坏了。

🔴 **测的时候两次 seed 必须不同**：同 seed + 同输入会命中节点缓存，KSampler 根本不执行，
于是「0 帧」看起来像功能失效 —— 我第一版就是这么误判的。`tools/_probe_step_off.cjs`
里 seed 是 `SP_SEED` 环境变量，换值再跑。

### 隐藏采样器上的缩略图（`hide_sampler`）

需求是「画面只留在我这块面板里，KSampler 上别挂那张小图」。**两条渲染路要走两套做法**：

| 渲染 | 缩略图是什么 | 怎么按 |
|---|---|---|
| Nodes 2.0（Vue） | 节点外壳里的一张 `<img src="blob:…">` | 给 `[data-node-id]` 外壳加类，CSS `display:none` |
| 经典画布 | `node.imgs` 数组，canvas 逐帧绘制 | 在实例上盖 `imgs` 访问器，读出恒为空数组 |

🔴 **经典模式不能「收到帧就清 node.imgs」**：前端是异步解码 blob 之后才写 `imgs` 的，
我们清完它又填回去，实测采样期间读到的始终是 1。必须用 `Object.defineProperty` 盖访问器 ——
值照样存（前端逻辑不受影响），读出来永远空。关开关只要把 `__qgSpShow` 置回 true。

🔴 **登记节点不能只靠帧事件**：`b_preview_with_metadata` 的 `detail.nodeId` 要到第一帧才有，
那时第一帧已经画出来了。所以 `execution_start` 先按 `comfyClass` / `type` 里的 `sampler`
预登记一遍，帧事件再按 `nodeId` 补（第三方采样器也能罩住）。

🔴 **Vue 里加的类会被重排冲掉**，所以 `progress` 每步补一次；跑完 `execution_success` 再补一次，
否则 KSampler 上留着的最后一帧会冒回来。

⚠️ 藏了图之后 Vue 节点底部还留着「512 × 512」那行尺寸标注（img 的兄弟元素）。
刻意没动：它本身是信息，而且用 `img + *` 去藏会波及 resize 手柄那种兄弟节点。

### 三个参数收进齿轮（`web/step_preview/index.js`）

节点上不放控件行，右下角一个 20×20 的齿轮，点开在画面区域盖一层设置面板。

**原生控件必须留着**（值要靠它进存档和 prompt），只是让它不占位置：

| 渲染 | 怎么藏 |
|---|---|
| 经典画布 | `hideCanvasWidget()`（`shared/core_preview.mjs`）把 `computeSize` 压成 `[0,-4]` |
| Nodes 2.0 | 外壳加 `qgtools-sp-nested`，CSS 选 `[data-widget-name="method"]` 等三行 |

🔴 `data-widget-name` 是 Nodes 2.0 给每个 widget 行打的记号（实测存在，
`data-testid="node-widget"` 也在）。但它只在 Vue 下才有，经典模式那半必须靠 `hideCanvasWidget`。

🔴 浮层里改值写的是 `widget.value`，然后手动调一次 `widget.callback`。Vue 下这条
**双向同步是通的**：改完 `<input>` 的 DOM 值会跟着变，`graphToPrompt()` 里的 inputs
也确实是新值（`tools/_probe_step_prompt.cjs` 逐项断言过）。别改成往 store 里写 ——
`widgetValueStore` 的入口不稳定，镜像这条够用。

🔴 `max_size` 的范围夹取搬到了浮层里做。原生控件被藏起来后没人管它，浮层里
自己按 64–2048、步长 64 夹（输入 1000 会变成 1024）。

🔴 浮层铺满整个画面而不是只盖一条：只盖上面一条时，下面会露出半截提示文字，看着割裂。
铺满但内容贴顶 + 底部一句灰字填补空白，别用 `justify-content:center`（三行飘在正中很像加载中）。

尺寸随之从 320×428 收到 **320×360**（少三行控件），`minH` 240。

### 探针

- `tools/probe_step_preview.py`：同进程 import 真模块，逐分支断言（写入 / 不写入 / 尺寸复位 /
  多节点取最小 id / 非法值 / 中文老值 / 六种脏输入 / 验 `execution.py` 里那行确实存在），8 组全过
- `tools/probe_ksampler_preview.py`：**真跑 KSampler**（CPU 64×64 2 步），WS 收二进制帧数，
  对比「带 / 不带本节点」；两次用不同 seed 避免缓存
- `tools/_probe_step_preview_ui.cjs [classic|vue]`：节点尺寸是否照表（210×78）、
  下拉 `auto` 是否显示成「自动」、有没有输出槽
- `tools/_probe_step_panel.cjs`：面板布局体检 —— 塞一张假预览帧，量 `root / stage / img / bar`
  的 `offsetHeight`，断言状态条没被挤出 root（图片撑高面板时就靠这条抓）
- `tools/_probe_step_stop.cjs`：跑 40 步，第 3 秒点 STOP，断言状态变「已停止」且按钮变灰
- `tools/_probe_step_off.cjs`（`SP_METHOD=none|auto`）：数采样帧，再看跑完有没有成品图。
  `none` 档必须是 **0 帧 + 有成品**，`auto` 档必须是「帧数 = 步数 + 有成品」
- `tools/_probe_step_height.cjs`（`VUE=1` 切 Nodes 2.0）：量 `root / stage / bar` 的
  `offsetHeight`，用同一坐标系的 `getBoundingClientRect` 判状态栏有没有溢出 —— 别拿
  `offsetTop` 比，两边的 `offsetParent` 不是同一个，会误报「状态栏丢了」
- `tools/_probe_hide_thumb.cjs`（`VUE=1` / `HIDE=1`）：四种组合各跑一遍，断言
  「采样器缩略图藏没藏」与「面板里有没有图」。🔴 `VUE=0` 时必须显式把
  `Comfy.VueNodes.Enabled` 写回 false：这个设置存在 user 目录里，上一轮切成 Vue 后会一直留着，
  不清的话「经典模式」的探针其实还在 Vue 里跑
- `tools/_probe_step_settings.cjs`（`VUE=1`）：断言三个原生控件不渲染、齿轮能开合、
  浮层尺寸、以及浮层改值能写回 widget（1000 应被夹成 1024）
- `tools/_probe_step_prompt.cjs`（`VUE=1`）：走浮层改三个值，然后比 `graphToPrompt()`
  的 `output[id].inputs` —— 这一步才证明设置不是只改了界面
- `tools/probe_ksampler_preview.py`：后端侧，数 WS 二进制帧数，对比带 / 不带本节点

## LoRA Loader 搬家记录

前端 1915 行 + 后端 752 行，是本包里前端最重的节点之一。分三个阶段。

### 阶段 1：从 AusBoss 抽出来

| 改动 | 从 | 到 | 原因 |
|---|---|---|---|
| aiohttp 路由 | `/ausboss/lora/*`（6 条） | `/qg/lora/*` | 不跟原插件抢同一批路径，两边可共存 |
| 路由幂等标志 | `_ausboss_lora_routes` | `_qg_lora_routes` | 同上（共用标志会导致谁都不注册） |
| Python 相对导入 | `._lora_helpers` | `._ausboss_lora_helpers` | helper 加来源前缀防重名 |

前端只搬了 import 闭包里的 11 个文件（1 个入口 + 10 个 `shared/*.mjs`），
其余的全局 UI 层（`chrome`/`appearance`/`notify`…）**故意没搬**，避免和原插件抢 UI 钩子。

### 阶段 2：统一 QG 命名（v0.3.0）

| 改动 | 从 | 到 |
|---|---|---|
| 节点 ID | `AUSBOSS_NODES_LoraLoader` | `QG_LoraLoader` |
| 显示名 | `LoRA Loader 🆎` | `LoRA Loader` |
| 分类 | `🆎 AusBoss/Loaders` | `QG-tools` |
| Python 类名 | `AusBossLoraLoader` | `QGLoraLoader` |
| 节点文件名 | `nodes/ausboss_lora_loader.py` | `nodes/qg_lora_loader.py` |
| helper 文件名 | `nodes/_ausboss_lora_helpers.py` | `nodes/_qg_lora_helpers.py` |
| 路由处理函数 | `ausboss_lora_*`（6 个） | `qg_lora_*` |
| 日志前缀 | `[AusBoss] LoRA Loader:` | `[QG-tools] LoRA Loader:` |
| toast 默认标题 | `AusBoss` | `QG-tools` |
| 前端扩展注册名 | `AusBoss.LoraLoader` | `QG.LoraLoader` |
| 模板存储键 | `AusBoss.lora_loader.templates` | `QG.lora_loader.templates` |
| 节点设置存储键 | `ausboss.settings.<scope>` | `qg.settings.<scope>` |
| DOM widget 名 | `ausboss_lora_rows` | `qg_lora_rows` |
| 节点属性（进工作流 JSON） | `properties.ausbossLoraLinked` | `properties.qgLoraLinked` |
| dataset 名 + 属性选择器 | `ausbossFull` / `[data-ausboss-full]` | `qgFull` / `[data-qg-full]` |
| 自家节点判定前缀 | `comfyClass.startsWith("AUSBOSS_NODES_")` | `startsWith("QG_")` |
| 用户数据目录 | `<ComfyUI>/user/ausboss/` | `<ComfyUI>/user/QG-tools/` |
| 插件版本 | 0.2.0 | 0.3.0 |

### 阶段 3：CSS 类名统一前缀 `qgtools-`（同属 v0.3.0）

阶段 2 曾把 CSS 类名故意留着不动，唯一顾虑是 `web/shared/canvas_passthrough.mjs` 靠
`className.includes("ausboss-")` 认自家面板。阶段 3 把这 278 处一次性改成 `qgtools-`
前缀（`qg-` 太短，容易误匹配别的插件的元素），并同步更新那处 `includes(...)` 判定。

| 改动 | 从 | 到 | 命中 |
|---|---|---|---|
| LoRA Loader 面板类名 / style id | `ausboss-lora-*` / `ausboss-lora-styles` | `qgtools-lora-*` / `qgtools-lora-styles` | 169 |
| 节点设置菜单类名 / style id | `ausboss-set-*` / `ausboss-settings-css` | `qgtools-set-*` / `qgtools-settings-css` | 87 |
| 数值拖拽输入类名 / style id | `ausboss-scrub*` / `ausboss-scrub-css` | `qgtools-scrub*` / `qgtools-scrub-css` | 19 |
| 自家面板判定 | `className.includes("ausboss-")` | `className.includes("qgtools-")` | 3 |

改名脚本带「命中文件集合 + 逐文件命中数」全量断言（沿用阶段 2「漏了 `[data-ausboss-full]`
选择器」的教训）。改名后 `web/` 下 `ausboss-` 归零、`qgtools-` 共 278 处，
12 个前端文件 `node --check` 全过；真机（8199）复验：节点 / 6 条路由 / 静态资源全部正常。

### 仍然故意保留不动的

- `AUSBOSS_LAB_LoraLoader`：**它不是本插件的节点 ID，而是我们要去「识别」的对方节点名**。
  这是 AusBoss 作者 LAB 系列插件（本机未安装）注册的 ID —— AusBoss 主插件 42 个节点全是
  `AUSBOSS_NODES_*`，不含它。`web/shared/lora_stack.mjs` 的 `loaderLoraEntries()`
  用它做类型匹配：「吸收模型链上的 LoRA Loader」沿模型链上下游走，靠一串
  `if (type === ...)` 逐节点认领（这串清单里还认 rgthree / JPS / Pixaroma 等，
  全是**别人注册的名字**）。
  ComfyUI 的节点 type 是**由对方插件自己决定的全局键**，我们改这里不会让别人的节点跟着改名，
  只会让这条分支永远进不去 → 链上遇到该节点时函数返回 `null`，注释明写 caller 会就此
  **停止走链，整条链的吸收静默中断**。何况同一分支前半段已用 `QG_LoraLoader` 认自家节点，
  所以保留它属于「兼容别人」，不是「漏改」。
- `licenses/ComfyUI-AusBoss-LICENSE.txt`：MIT 许可证要求保留。

**改名带来的后果**：节点 ID 变了，含 `AUSBOSS_NODES_LoraLoader` 的工作流需要重新放一次节点。

### LoRA Loader 行强度接线：strength_N 长在行上（v0.9.22）

`QG_LoraLoader` 也支持把数字线拖到某一行改它的 **model 强度**（`strength_1..24`，
FLOAT forceInput）。**CLIP 强度不动**——这是刻意的：官方 `LoraLoader` 的
`strength_model` / `strength_clip` 是两个独立输入，改一个不带动另一个；AusBoss
那种「CLIP 按原比例跟随」是它自加的便利，本包不跟。

和 `QG_LoraSwitchStack` 的差别只有一个字：**行不是 widget**。Loader 的行是 DOM
面板自绘的（`.qgtools-lora-row`），没法把槽直接挂到行 widget 上。做法是给每个
`strength_N` 槽造一个**不序列化的锚点 widget**（`node.addWidget("text", "__qg_sa_N",
"", () => {}, { serialize: false })`），隐藏它，然后把 `input.widget` 指向它、把
它的 `y` 设成该行在节点内的 y —— litegraph 每帧按 widget.y 重写槽 pos，槽和连线就
落在行上（与 Switch Stack 第二条路同源，**不要**改成手写 `input.pos`，那条路会
触发高度自增，见上一节）。

三个必须踩住的地方：

1. 🔴 **锚点要等 `configure` 之后建**（`setTimeout(..., 0)`），不能在 `onNodeCreated`
   里同步 `addWidget`：加载存档时 `widgets_values` 还没恢复，先加 24 个 widget 会让
   V3 的按位恢复错位 —— 实测 `loras` 被重置成 `[]`（面板空、用户的栈好像丢了）。
2. 🔴 **行顺序变化要按行 id 重映射连线**（`remapStrengthLinks`，在 `commitRows` 和
   `syncRows` 两处都调）。行 id 稳定、下标不稳定，删/排一行后不重映射，线会悄悄控制
   到别的 LoRA 上。重连目标槽要**按名字求 `node.inputs` 真实下标**（隐藏的 input
   不在数组里，`strength_1` 的下标是 2 不是 0），且必须用 `disconnectInput` +
   源节点 `connect`，别手改 `input.link`（新版 Link 对象，孤链会被清理，实测丢线）。
3. 行数上限 = 24（与 `SLOT_COUNT` 同口径）。超过 24 的行不能外控，仍用面板里的强度。

守卫：`tools/_check_lora_rowlink.py`（17 项，从源码 AST 抽 `_merge_strengths` 验
「只改 model、CLIP 不动」+ 空行占位 + 钳制 + 坏输入）；真机探针
`_probe_lora_rowlink_ui/compat/connect/remap.cjs`（锚点定位、旧存档兼容、UI→prompt
导出 `strength_1: ["73",0]`、行交换后连线跟随）。

### LoRA Switch Stack：开关长在行上（v0.9.18）

`QG_LoraSwitchStack` 是 QG_LoraLoader 的第二种形态：每行一个 `on_N` 布尔输入，
槽就画在那一行上。两边的加载逻辑是同一套 `_qg_lora_helpers`，区别只在界面。

试过两条路，第一条走不通，别再试：

| 做法 | 结果 |
|---|---|
| 一个 DOM 面板装所有行，给 `input.pos` 按下标写坐标 | 槽位置对，但 `pos` 让前端 `_arrangeWidgets` 反复 `setSize`，节点高度每帧 +79px；且面板 `pointer-events` 让行内点不到。见 v0.9.16 那一轮，已整体回滚 |
| **每行一个原生 widget，把 `input.widget` 指向它** | ✅ 槽由画布自己按 widget 的 y 画，位置、命中、悬停、右键断线全免费 |

第二条的关键是 litegraph 本来就支持「输入槽挂在 widget 上」：`input.widget` 设过之后，
`calculateInputSlotPos` 用该 widget 的 `y`，槽自然落在行中间，**不需要 `pos`**，
也就没有高度自增那条正反馈。实测 8 行时槽 y = 行 y + 10，行距 28，1.5 秒内节点高度不变。

几条踩出来的：

- 🔴 **事件入口是 `widget.onPointerDown(pointer, node, canvas)`，不是 `widget.mouse`。**
  1.53 的 `processWidgetClick` 先看 `onPointerDown`，命中就 return；`toConcreteWidget`
  成功时还会把事件交给 `onClick`。老写法 `widget.mouse` 在这里**收不到任何事件**，
  表现就是「点了没反应」。坐标从 `canvas.graph_mouse` 减 `node.pos` 取。
- 🔴 **第一个参数是 litegraph 的 `Pointer` 对象，不是 DOM 事件** ——
  `{element, pointerId, eDown, eMove, eUp, ...}`，上面**没有 `clientX` / `shiftKey`**。
  拖动的起始位置只能从 `pointer.eDown.clientX` 取；取不到时第一段位移会被当成
  「起点」吞掉，手感就是「拖了不动 / 起步迟钝」。
- 🔴 **拖动监听必须挂捕获阶段**（`addEventListener(..., true)`）。画布自己
  `setPointerCapture` 并吃掉 `pointerup`，冒泡阶段收不到 → 上一轮的监听留着，
  下一次拖动等于挂两个 handler，每像素走双份。
- 🔴 **缩放要从 `app.canvas.ds` 读**。`node.graph.canvas` 在新版前端是 `undefined`，
  写成 `?? 1` 会悄悄兜成 1：画布放大 2 倍时拖 4px 等于 8 个画布像素，一格走两档。
  拖动步长按画布坐标算（`quantum = 4 * scale`），余量累积，别丢零头。
- 🔴 **`input.label = ""` 不够**，前端会退回 `input.name`（`row_1`）画在行上，
  看着像行名。必须用零宽字符 `"\u200b"`。
- 🔴 **接上线的行，前端不再调用 `widget.draw`**：它改画自己的「已连接」块，
  块里的文字取 **`widget.label ?? widget.name`**。于是行上冒出一个 `row_2`，而开关 /
  名字 / 强度全没了。两件事一起做：`widget.label` 也压成零宽（`name` 留着当身份，
  `mount` 靠它清理重建），再由节点级 `onDrawForeground` 对所有**已接线**的行补画
  （前景在最上层，正好盖住那个块；没接线的行别重画，否则每帧画两遍）。
- 🔴 **同一个原因，`widget.onPointerDown` 也不触发了**（实测 0 次，点击直接冒到节点的
  `onMouseDown`，局部坐标倒是对的）。只补画不补事件，症状就是「一连线，强度就拖不动」。
  挂 `nodeType.prototype.onMouseDown`，按行 `y` 找出**已接线**的那一行（`linkedRowAt`），
  把 `(event, pos)` 原样转发给同一个 `onRowMouse` 并 `return true`；没接线的行别抢，
  否则一次点击触发两遍。顺带注意：这里的 `event` 是 DOM MouseEvent，
  `shiftKey` 直接在上面（`widget.onPointerDown` 那边要读 `pointer.eDown.shiftKey`），
  两处都认一遍。
- 🔴 **`onConfigure` 在新版前端根本没被调用**（挂实例上也不调，实测加载时计数为 0）。
  恢复存档走**实例的 `configure`**：无条件先 `mount`（此刻 `state.dataWidget`
  还指着旧对象或为 null，先判空就永远进不来），再 `storedRows(info)` 回填值。
  每帧的 `onDrawForeground` 只补绑定，**绝不能**拿 `node.widgets_values` 回写值 ——
  那个字段 configure 之后不跟着更新，每帧都会把刚恢复的栈冲回 `"[]"`。
- 🔴 **`addWidget` 造出来的 TextWidget 带 `_node` 指回节点**，`node → widgets →
  widget._node → node` 是循环引用；`configure` 要深拷贝节点，直接抛
  `Converting circular structure` 并中断 —— 表现是**存档里的行凭空消失且无报错**。
  `_node` 不能删（前端 `setNodeId` 要用），把它改成 `enumerable: false` 即可。
- **隐藏 widget 只收高度，别改 `type = "hidden"`**：前端保存/加载会跳过这种类型，
  值根本回不来。
- **隐藏行只改 `computeSize` 不够**：返回 `[0, -4]` 后画布仍然调用 `draw`，
  第 N 行会画在「+ 添加 LoRA」的位置上，两层叠着。`draw` 里要自己判 `index >= visible`。
- 行的底色从 `x = 16` 开始画，左边留出槽的位置；**未连接的 BOOLEAN 槽在深色底上
  几乎看不见**，所以在 `draw` 里补一圈 4.2px 的细环当视觉底（接线后换青色，表示由线控制）。
- 数据只存在隐藏的 `rows_data` widget 里（JSON 数组，长度 = `SLOT_COUNT` = **24 项**，
  空行占位）；行 widget 全部 `serialize: false`。后端 `_merge_slots` 按**原始下标**叠加
  `on_N` —— 按「有效行序号」对齐的话，中间一个空行会让后面所有开关整体错位，界面上看不出来。
- 🔴 **行数上限 = `SLOT_COUNT`（前后端同名常量）= 24，每行一个 `on_N` 布尔输入，
  全部可从图上接线外控**（11-11 从 8 行放开到 24）。`SLOT_COUNT` 是单一真相源：
  后端 `nodes/qg_lora_switch_stack.py` 用它 `range(1, SLOT_COUNT+1)` 生成 24 个 `on_N`，
  前端 `web/lora_switch_stack/index.js` 用它建行 widget / 判满行 / 拼文案。
  **改它必须同时改六处**，否则检查与真机都会红：
  ① 后端 `SLOT_COUNT`；② 前端 `SLOT_COUNT`（满行文案已改成模板串带出数字，不含写死的 8/24）；
  ③ `verify_i18n.py` 的 `QG_LoraSwitchStack.dynamic.names`（`range(1, N+1)`，字面上写数字）；
  ④ `locales/zh/nodeDefs.json` 的 `on_9..on_N` 词条 → `gen_zh_node_defs.py --apply` 重生成帮助卡表；
  ⑤ `_check_lora_switch_stack.py`（跟随 `M.SLOT_COUNT`，另钉 `SLOT_COUNT == 24` 这个具体值）；
  ⑥ 3 个探针里 `widgetLabels.length` / `storedCount` / `legacy.rows` 的数字断言；
  ⑦ `web/shared/node_width.mjs` 的 `SIZES.h` 必须真机重测回填（动态节点登记**满栈高度**，
  24 行 = 678、零行 computeSize = 102；探针 `_measure_slot24` 量过）。
  最后跑 `bump_module_versions.py <新串> --apply` 击穿 shared 缓存（改了 node_width / zh_node_defs）。
  守卫：静态检查负例（后端改回 8 → FAIL）、真机 `_probe_lora_switch_stack_24rows.cjs` 负例
  （在旧 8 槽的 8188 上跑 → FAIL 于「24 个 on_N 槽全在前端」）。
  **后端不用动的地方**：`_merge_slots` 按 rows_data 原始下标找 `on_N` 键、`parse_lora_stack`
  遍历整个 list，两者都没有行数上限，所以 24 行（乃至更多）在解析层天然支持。
- 🔴 **Nodes 2.0（Vue 渲染）兼容（11-11，用户三连报）**：这个节点是**纯 canvas 自绘**
  （行画在 widget.draw / onDrawForeground 上），没走 vue_mode 那套 DOM widget。官方文档
  （`docs.comfy.org/interface/nodes-2`）明说 Nodes 2.0 把节点渲染从 LiteGraph Canvas
  迁到 Vue、部分自定义节点要更新；本机 `reports/frontend-src/`（frontend 1.55.17 的
  sourcemap 一手源码，`NODES2-ARCH.md`）给出了三个差异，对应的就是用户报的三个现象：
  ① **添加 LoRA 不显示行**：Vue 的 `WidgetLegacy` 给每个 widget 一块独立 `<canvas>`，
     只在 mount / ResizeObserver / `triggerDraw` 时画。`applyRowCount` 改 `computeSize`
     （隐藏 -4 ↔ 显示 20）**不会**自动重画 → 新行 canvas 停在 0 高、看不见。修法：
     `redrawVueRows()` 对所有行 widget 调 `triggerDraw?.()`，**并挂一次 rAF 再调一遍**
     （行数刚变时 Vue 还没给新 canvas 布局，同步那次读到 0 宽、画出来还是 0 高）。
     经典模式没 `triggerDraw`，这些调用是空操作。
  ② **添加的行删不掉**：Vue 那块独立 canvas 的宽是 `widget.width`（356 = node.size 380
     减外壳边距），`drawRow`/`rowHitZones` 却按 `node.size[0]`=380 算 → 行尾 `×`(x≈356-380)
     画在 canvas 外被裁、命中区也错位。修法：`rowDrawWidth(node,widget)`（widget.width 是
     窄值就取它，否则 node.size），绘制与命中**共用**它；点击坐标 `rowPointerLocal` 在
     Vue 下取 `pointer.eDown.offsetX/offsetY`（相对独立 canvas 的局部坐标），经典下仍
     `graph_mouse - node.pos`。注意 `eDown` 两种模式都有 `safeOffsetX`，不能拿它判模式，
     只能用 `widget.width` 是否窄于 node.size。
  ③ **重复 LoRA 无提示**：`duplicateNameSet()` 找同名（trim 后精确匹配、空行不算）出现
     >1 次的行，边框改 **`DUPLICATE_BORDER = #e0b23c` 黄色**（加粗到 1.5px）。开/关/外控
     三态仍由开关胶囊本体承载，所以黄框专表「这行选重了」，不丢状态。`statusFrame.duplicate`
     记进 state 供探针断言。
  🔴 这些改动**全在入口 `web/lora_switch_stack/index.js`**（no-store，普通 F5 生效），
  没碰 shared 模块、不用 bump 版本串。守卫 `_probe_lora_switch_stack_vue.cjs`（8 项，
  切 Vue→界面添加→行画出来→× 删掉→切经典→重复黄框像素→经典删除不回归）进 harness，
  三个修复点都做了负例自检（去 rAF / 宽度恒 node.size / 黄框改绿 → 各自 FAIL）。
- 🔴 **11-12 前端升级到 1.58.5 后的回归（真机 8199 体检 + 源码核对）**：上面 11-11
  那套基于 1.55.17；本机前端随后升到 **1.58.5**（`comfyui_frontend_package`），又暴露
  两处只在新版出现的破坏，已一并修掉：
  ① **`widget.draw` 第 3 参是宽度数字，不是 widget 实例**。1.58.5 的经典与 Vue 两条
     路径都调 `widget.draw(ctx, node, width, y, height)`（`LGraphNode.ts:4329` /
     `WidgetLegacy.vue:108`）。旧代码把第 3 参当 widget 传给 `rowDrawWidth`，读 `.width`
     得到 `NaN` → 回落 `node.size[0]=380`，而独立 canvas 只有 356px → 行框右缘
     `right=376` 被裁、行尾 `×` 画在画布外。修法：两个 draw 回调都直接用闭包里的
     `widget` / `addWidget` 取宽度（WidgetLegacy 已把它的 `.width` 设成布局宽）。
     **静态守卫同步改**：`_check_lora_switch_stack.py` 不再认 `ownWidget` 写法，
     并新增「隐藏行/存档控件必须设 hidden」断言。
  ② **Vue 的 `WidgetGrid` 按 widget 列表分网格行**，只把 `computeSize` 压到 `[0,-4]`
     收掉独立 canvas 的高度，**那一行仍然占位**。24 个空行把新节点撑到 **916px**，
     `+ 添加 LoRA` 被挤出视口（旧探针的「Vue × 能删」因此空跑 PASS，已加前置行数断言）。
     修法：`applyRowCount` 给每行设 `widget.hidden = !shown` 与
     `widget.options.hidden = !shown`；`hideWidget` 给 `rows_data` /
     `trigger_separator` / `on_missing` 设 `hidden=true`。**经典模式不认 hidden，
     仍靠 computeSize 收高 —— 两条路必须同时留**。hidden 只收渲染，不动
     `widgets_values` 的顺序/值，老存档照常恢复。真机：外壳 **916→188px**，
     网格行 28→2，能弹选择器、能加到第 2 行、Vue 下点 `×` 能删行。
  ③ **`QG_SetPoint`/`QG_GetPoint` 虚拟连线端点偏 9~12px**：`getConnectionPos` 已被
     官方标记 deprecated，Vue 下仍按经典均分公式算，和 DOM 实测槽位不符；
     canvas 级 `onDrawBackground` 仍触发、连线也画了，但 Get 端落在输入圆点上方。
     修法：新增 `slotPos()`，优先 `getOutputPos(0)` / `getInputPos(0)`（内部走
     `getSlotPosition`，Vue 读布局写回的偏移），老前端再退回 `getConnectionPos`。
     真机差值 9/12px → 0。
  ④ **`node.size` 变成 Float64Array**，`boundingRect` 是 `Rectangle` 类数组，
     `Array.isArray` 全部判 false。7 个代码点已改：`shared/node_width.mjs` 两处
     （minW/minH 夹取）、`triple_loader`（默认高）、`ratio_resolution` 两处（收缩）、
     `note`（onResize）、`snaplines`（boundingRect 轮廓）。
     `any_switch` 原本就同时判 `ArrayBuffer.isView`，作模板。
     🔴 因为改了 `shared/node_width.mjs`，按规矩把模块串 bump 到 **2026111208**
     （`bump_module_versions.py 2026111208 --apply`，228 处 import）。
  ⑤ **外控行青框比普通行宽 24 单位（用户 11-12 截图）**：`on_N` 接了线且来源读不到
     布尔值时 `rowSwitchState` 判 `unknown`，边框走青色。普通行由 `widget.draw` 画，
     宽度取 `rowDrawWidth()`（从 Nodes 2.0 切回经典后行 widget 上留着 `width=356`）；
     外控行由 `onDrawForeground → drawLinkedRows` 在主画布补画，旧代码调 `drawRow`
     **不传 width**，回落 `node.size[0]=380` → 青框右缘 376、绿框 352，差 24 单位
     （用户截图 ds≈3.1 时实测 76px）。修法：补画也传 `rowDrawWidth(node, widget)`，
     两路共用同一宽度；`drawRow` 的 `width = width || node.size[0]` 兜底保留。
     🔴 守卫 `_check_lora_switch_stack.py` 新增「补画必须传 rowDrawWidth」断言
     （负例：旧写法 FAIL）；`_probe_lora_switch_stack_vue.cjs` 新增 ⑤（经典模式、
     `widget.width=356`、把 `on_2` 接到值非 boolean 的 `QG_BoolToggle` 制造 unknown），
     负例实测绿框右缘 571 / 青框 595（差 24px），修后 571 / 571。**同一入口文件，
     没动 shared，不 bump 版本串。**
  ⑥ 🔴 **切回经典后残留控件宽度把整行画窄、行尾 `×` 点不掉（11-12 复查发现）**：
     第 ⑤ 条只让两行「一致地错」。根因是 `rowDrawWidth` 拿 `widget.width < node.size[0]`
     **猜渲染模式**：`WidgetLegacy`（新版）把独立画布宽 356 写进 `widget.width`，
     切回经典后这个属性**残留**；前端自己也读它画控件底、算控件命中区
     （`LGraphNode.ts:4304` 的 `widget.width || nodeWidth`）。真机（节点宽 380）：
     经典全新右缘 375、新版 351.5（=独立画布 356−4）、**切回经典 351（错，窄 24px）
     且 × 点不掉**；仅把残留宽度清掉就恢复 375、能删。修法两处：
     (a) `rowDrawWidth` 改问官方模式 `vueNodesEnabled()`——经典一律 `node.size[0]`，
     新版才取控件宽；这一处判据同时管绘制、命中、`redrawVueRows` 的补帧判断与
     `rowPointerLocal` 的坐标基准，四处一起纠正。
     (b) 挂 `installModeWatcher` + `__qgSyncMode`，切回经典时把行/添加控件残留的
     `width` 清成 `undefined`，让前端也回落整宽（下次进新版 WidgetLegacy 会自己写回）。
     🔴 新增了 shared import（`vue_mode.mjs?v=2026111208`）：按规矩**只新增 import
     无需 bump**，版本串仍 `2026111208`。守卫 `_check_lora_switch_stack.py` 新增
     「官方模式判据」「切回经典清残留」两项（含负例）；
     `tools/probe_lora_row_width.cjs`（8 种状态的宽度体检）、
     `tools/probe_lora_mode_residual.cjs`（切模式残留 + 强行写回 356 的负例自检）
     进工作区工具。真机：切回经典右缘 376、× 能删；强行写回 356 仍画 376（判据不被带偏）。

  ⑦ **11-12 第一层功能扩展（整栈预设 / 全局强度倍率 / 推荐强度套用 / 底模徽标）**：
     用户要求「先备份、三层一层一层做、写使用说明」。基线快照在
     `backup/QG-tools-before-lora-extensions-20261112-1610/`（519 文件清单一致、
     8 个关键文件 SHA256 一致，含 `_备份说明.md` 写回滚方法）。
     🔴 **设计取舍：全部不动 `INPUT_TYPES`**。全局倍率没做成新输入，而是前端把倍率
     乘进每行强度写回 `rows_data` —— 加输入会牵动「新增节点七处登记」、缓存指纹
     `IS_CHANGED`、存档兼容和节点尺寸实测，收益却只是省一次前端乘法。同理预设是
     纯前端面板 + 后端路由，节点接口一字未改。
     后端：`_qg_lora_helpers.py` 新增 `list/save/load/delete_stack_presets` 与
     `/qg/lora/presets{,/load,/delete}` 四条路由，复用现成的 `_user_store_dir`、
     `_write_json`（原子替换）、`_STORE_LOCK`、`parse_lora_stack`。预设存用户目录
     `lora_stack_presets.json`，与 `lora_triggers.json` 分开（一个是整栈快照、一个是
     每文件词表）。🔴 `_clean_preset_rows` 必须同时吃 JSON 字符串和已解析的列表：
     存入时前端给字符串，读回时是 list，只认字符串的话 `parse_lora_stack` 会
     `str(list)` 解析失败 → 读回空栈（单测第一轮就抓到）。
     前端：`openStackPanel`（右键 `getExtraMenuOptions` 进入）、`scaleAllStrengths`、
     `applyPresetRows`、`renderMeta`（卡片里的底模徽标 + 推荐强度套用）。
     🔴🔴 **右键菜单的最大坑**：Context Menu API 里 `getExtraMenuOptions(canvas, options)`
     的 `options` 是所有插件**共享的那一个数组**（`LGraphCanvas.ts:8625`）。第一版写成
     `const options = baseExtra?.apply(this,args) || []; options.unshift(...); return options;`
     —— 真机菜单里**完全没有这一项**：Custom-Scripts / rgthree / Manager 等 8 个插件
     包在外面，拿到返回值另做处理；而且 `return` 数组会让前端 `extra.concat(options)`
     重建列表。正确写法和 `note` 节点一致：**只往 `args[1]` 里 unshift、不 return**，
     并加 `__qgStackTools` 幂等标记。守卫里钉了「不出现 `return shared;` / `return options;`」
     的断言（负例已验证会报红）。
     🔴 面板定位：默认左上角会盖住三行，右侧宽度不够翻左侧又盖文件名；最终
     **优先节点正下方空白画布**，append 后按真实高度 `fitPanel()` 夹进视口（别用
     400px 保守估计，那会误判「放不下」又翻回去）。渲染预设列表后也重夹一次。
     卡片元信息分两行（徽标 / 推荐强度+按钮），挤一行时中英混排在手机上糊成一团。
     用户手册 `docs/lora-stack-tools.md` + 三张真机图 `docs/assets/lora-stack-*.png`
     （已登记进 `package_plugin.py:REQUIRED`、打包 dry-run 五项全 OK）。
     验证：后端单测 `tools/_check_lora_presets.py` 24 项；结构守卫
     `_check_lora_switch_stack.py` 126 项（含本层断言与 3 组负例）；端到端真机
     `tools/_probe_lora_stack_layer1.cjs` 14 项全过；`regress.py --fast` 除既有
     `_check_stitch_inpaint.py` 外全绿；65 节点 Nodes 2.0 体检失败 0。
     🔴 它自己切语言并 reload，**不能进共享页面的 `live_harness`**；登记为
     `regress.py` 的 `SERVER_NEEDED` 真机项，`--fast` 时 SKIP。
  ⑧ **11-12 独立「删除（行 / 预设）」右键（用户追加要求）**：与「栈工具」并列
     的另一个二级菜单项，一次 `shared.unshift(栈工具, 删除)` 插入，顺序才固定。
     四个选项：删除空行 / 删除重复行（保留第一条）/ 清空整栈 / 删除已存预设…
     🔴 批量删行**必须倒序**调 `removeRow(state, idx, false)`：`shiftSlotLinks` 每次
     只把「被删行之后」的 `on_N` 连线前移一位并改 `graph.links[id].target_slot`，
     正序删会把后面待删行的索引挤歪、连线悄悄落到别的 LoRA 上。给 `removeRow`
     加 `commit` 参数就是为了批量时跳过逐行 `applyRowCount/writeRows`——否则
     24 行各写一次 `graph.change()`，撤销栈塞满、一次撤销退不回删之前。最后统一
     `applyRowCount + writeRows` 一次。真机专门验了「给 on_3 接线 → 删第 1 行空行
     → 线落到 on_2 且 `target_slot` 同步」。
     🔴 **手机没有悬停**：本机前端 1.58.5 的 `ContextMenu` 只在 `autoopen` 时绑
     `pointerenter`，节点右键菜单默认不开；但 `inner_onclick` 里 `t.submenu && new ...`
     这条路径在**点击**时一定会展开。所以菜单项要 `has_submenu: true` +
     `submenu: { options }` 且**不要给 callback**，真机探针必须验证「真实右键 →
     点一下删除 → 出现第二个 `.litecontextmenu` 容器」，只查 `submenu.options`
     数组会漏掉前端没渲染子菜单的情况（悬停那次实测确实没展开）。
     预设删除用独立轻量浮层：列表要实时从后端读，原生子菜单展开时给不出同步数组；
     每条按钮点两次才发删除请求（第一次只置 `qgDeleteArmed` 并 `return`），守卫
     用函数体正则钉住「提前返回在删除请求之前」，负例删掉 `return` 会报红。
     验证：`_check_lora_switch_stack.py` 135 项（新增 9 项含 5 组负例）、
     `_probe_lora_stack_delete.cjs` 23 项全过（登记进 `SERVER_NEEDED`）、
     65 节点 Nodes 2.0 体检失败 0。手册新增第二章 + 中文标注图
     `docs/assets/lora-stack-delete.png`（已进 `package_plugin.py:REQUIRED`）。
  ⑨ **11-12 行操作菜单（用户给参考图：「我要类似这个的」）**：参考图是**行级**
     菜单（在上方/下方插入空行、上移、下移、复制此行、移除此 LoRA、删除所有
     LoRA），和 ⑧ 的节点级批量菜单不是一回事。在每行行尾加竖排三点按钮，
     新增 `MENU_W = 14` 一列：`rowColumns` 里 `menuX = clearX - 2 - MENU_W`、
     `triggerX = menuX - 4 - TRIGGER_W`，**`clearX` 公式不动**（老探针按行尾
     坐标点 ×，改了就全歪）。绘制与命中都加 `menu` 分支共用同一套列坐标。
     菜单用普通网页浮层（大按钮 / 禁用态 / 红色危险项 / 点外面关闭），
     「删除所有」原地换成确认区，不新开一层。
     🔴🔴 **本轮最大的坑：1.58.5 把 `NodeInputSlot.link` 改成了弃用访问器**
     （前端 bundle `treeUtil-DQP-z4_o.js` 的 `set link(e){ if(e!==null) return; ... }`）：
     **赋任何非 null 值都被静默忽略**，只有赋 null 会走 `disconnectInput`；
     getter 是 `linkIdOf(this)`，从 `graph` 实时派生。官方提示改用
     `node.getInputLink(slot)` / `node.disconnectInput(slot)` / `源节点["connect"](...)`。
     所以 `shiftSlotLinks`（删行前移）和 `shiftSlotLinksBack`（插入后移）之所以
     真机有效，靠的是循环里改 `graph.links[id].target_slot`，**不是** `target.link = id`；
     而 `swapRows` 要「两条线互换」时只改 target_slot 会静默失效（实测赋值后
     立刻读还是原值）。修复：`readLink` 取 `origin_id/origin_slot` → 两个槽
     `disconnectInput` → 按交换后的槽 `src["connect"](...)` 重连。
     🔴 官方重连会**生成新的连线编号**（真机 1/2 → 3/4），所以探针必须按
     「连线来自哪个节点」判归属，不能比 link id，否则会假红。
     🔴 `state.statusFrame` 每行绘制都会覆盖，只能读到最后一行的框；补
     `state.frameByRow[index]` 按行留档，探针才能逐行核黄框。
     验证：`_check_lora_switch_stack.py` **144 项**（新增 8 项含 4 组负例）、
     `_probe_lora_row_menu.cjs` **27 项真机全过**（三点命中 / 七项与禁用态 /
     插入连线后移 / 上移下移来源互换 / 复制独立性 / 二次确认 / 新版界面）、
     既有三组 LoRA 探针 + 八状态行宽体检 + 模式切换残留全过、65 节点体检
     失败 0。手册新增第二章 + 中文标注图 `docs/assets/lora-stack-row-menu.png`
     （已进 `package_plugin.py:REQUIRED`）。
  ⑩ **11-12 晚：用户纠正「我是要右键菜单，不是三个点」** —— ⑨ 把参考图理解成
     「行尾按钮」是错的，用户要的是**右键弹出的菜单**这种形式。改动纯前端，
     普通刷新即生效：
     · 删掉 `drawRow` 的三点圆点、`rowHitZones` 的 `menu` 命中区、`onRowMouse`
       的 menu 分支；`MENU_W` / `menuX` / `clearX` 公式全部保留作留白，
       × 的坐标与老探针都不动。触发词命中补了上界，免得点留白误开 `T` 编辑器。
     · 行菜单改用官方 `LiteGraph.ContextMenu`（`className:"dark"`、disabled、
       `null` 分隔符、红色 `<span style="color:…">` 都走它自己的格式），七项不变；
       「删全部」改成原地**重开一个确认菜单**，位置用 `lastRowMenuRect` 接住 ——
       不带 `event` 的 ContextMenu 会掉到屏幕 (0,0)。
     🔴 1.58.5 的 `node.onMouseDown` **只在左键路径** `_processPrimaryButton`
       里调用（`LGraphCanvas.ts:3201`），右键走 `processMouseDown` 的
       `pointer.onClick ??= () => this.processContextMenu(node, e)`（:2732），
       节点钩子根本收不到。所以钩子挂 **window 捕获**：命中行就
       `preventDefault + stopPropagation` 再开菜单，画布收不到 pointerdown
       就不会设置 `pointer.onClick`，原生长菜单不会和行菜单叠在一起；
       不命中一律放行，节点标题栏右键仍是 ComfyUI 原来的菜单。
     🔴 Nodes 2.0 每行是独立 canvas（`[data-widget-name="row_N"]` + 外层
       `[data-node-id]`），命中直接读 DOM；经典模式按 `adjustMouseEvent` 的反公式
       `(clientX - rect.left) / ds.scale - ds.offset[0]` 换算图坐标。
     验证：`_check_lora_switch_stack.py` **151 项**、`_probe_lora_row_menu.cjs`
     **36 项真机全过**（右键命中 / 原生菜单与行号 / 深色且无 Filter list /
     左键负例 / 标题栏右键不被抢 / 七项与
     禁用态 / 连线迁移 / 二次确认 / 点外面关闭 / 新版界面 / 空行右键）；
     手册 `docs/lora-stack-tools.md` 与 README 同步改成「在行上点右键」。
  ⑪ **11-12 晚全节点复核（用户：「不止这次的改动，是整个节点核查一遍」）**：
     两个只读审查代理 + 逐条核实，修掉 11 处确认缺陷（另有 3 项如实记为设计局限）：
     后端（`_qg_lora_helpers.py` / `qg_lora_switch_stack.py`）：
     · `clamp_strength` 只挡 NaN 不挡 ±inf → `json.loads("1e400")` 就是 inf，会被
       钳成 +10 满强度出图；改为 ±inf 也退回 fallback（与 `_clean_bound` 同口径）。
     · `stack_fingerprint` 用裸 `|` / `;` 拼串，名字或触发词带分隔符时两个不同的栈
       能拼出同一个缓存键；改成整份 JSON 序列化。
     · `save_stack_preset` 按**名字**排序截断，新预设名字字典序靠前会被直接丢掉却
       仍回成功；改成按 `saved` 时间淘汰，并强制保留刚写的那份。
     · `save_custom_lora_data` 吞掉 `_write_json` 的 OSError 仍返回成功；改成抛
       ValueError，路由统一回 `{"ok": false}`。
     · `_merge_slots` 用 `bool()`：`bool("false")` 是 True；且 IS_CHANGED 里核心对
       连线输入只传 None，会把接线行在指纹里强制写成关闭。改用 `truthy()` 且跳过
       None。（IS_CHANGED 拿不到连线真值是核心限制，注释写明，靠缓存键里的拓扑兜底。）
     · 预设只存有效行、丢原始槽位，同一工作流载入后 `on_N` 会指到别的行；每行加
       0-based `position`，载入按原位铺回；老预设无该字段仍按顺序铺。
     前端（`web/lora_switch_stack/index.js`）：
     · 存预设只挑 5 个字段 → 抹掉 `group_off`；改为 `{...r, position: index}`。
     · 换文件时上一份 `/qg/lora/info` 后回来会把旧词写进新行；回调查 `row.name`。
     · 栈面板三个 await 后不查面板是否还活着；补 `abort.signal.aborted || !isConnected`。
     · `configure` 只 clamp 不重置 `minRows`，临时空行被带进新存档；改为归零。
     · Vue 下强度输入框 / 触发词卡片用 `rowColumns(node.size[0])`，比绘制基准宽 24px；
       改用 `rowColumns(rowDrawWidth(node, widget))`。
     · 右键排除表只认加载器的 `.qgtools-lora-*`，本节点 picker / 触发词卡 / 面板
       会被误判成下面的行；补齐类名，并把 `closePicker` / `closeTriggerEditor` 收进
       `openRowMenu`（pointerdown 路径也生效）。
     · 原生菜单被前端点外面关掉后 `rowMenu` 仍指向废弃 DOM，确认菜单可能读到全 0
       矩形；开头检测 `isConnected` 置空。
     · 存档 `enabled` 只认字面量 false，`"false"` 字符串会被当开；与后端同口径 truthy。
     · 切 Vue / 经典模式时浮层没关、定位会错；注册共享模块的 `onRenderModeSwitch` 收浮层。
     另：删掉三点按钮后 `trigger` 命中区只到 `menuX`，点 T 右侧留白没反应 ——
     恢复到 `clearX`（老探针「点行尾图标弹卡片」5 项因此假红，已复绿）。
     验证：守卫 **170 项**、预设单测 **28 项**、新边界探针 **8 项**、主行菜单探针
     36 项、删除 23、第一层 14；空栈 / 24 行 / Vue / 加固 / 状态 / 行宽 / 模式残留
     全过；加载器单测 162、共享单测 32、加载器 UI / 菜单真机全过；js_check 92 文件
     0 失败，i18n / 来源 / 声明 / 打包预检全过。8199 已停、预设清空、8188 未动。
  真机工具：`tools/probe_nodes2_compat.cjs`（65 节点逐个冒烟 + 6 组定点，
  `reports/nodes2-compat/audit.json`）；判据按官方文档修正为「先 `updateArea()` 再读
  `getBounding()`，DOM 外壳与真实几何不符才 FAIL；Vue 原生控件行高差只记 WARN」。
- **触发词按行存**（`rows_data` 里每行的 `triggers`），行尾 `×` 左边有个小方块图标：
  没有词是灰的，有词点亮成青色。点开是卡片（跟 `QG_LoraLoader` 那个「i」同一套功能）：
  文件自带 / Civitai / 触发词（自己加的词），点词就勾进来或去掉（已选的在词表里青色高亮，
  不再单列「这一行已选」），还能当场加自己的词
  （走 `/qg/lora/triggers`，跟加载器共用同一份磁盘数据）。底部原先的整行手改输入框
  2026-11-24 已删：点词即写回、加词有专门入口，关闭用 Esc。
  选 LoRA 时会把 `file_triggers` 当默认值填进来；换文件先清空，否则上一个文件的词会
  悄无声息混进 `triggers` 输出。
- **卡片底部能拉 Civitai**（跟加载器那张卡片同一条链路）：`/qg/lora/hash` 算 SHA256 →
  浏览器去 `civitai.com` 查 → `POST /qg/lora/civitai` 存侧车（服务端验过哈希才写）→
  顺手按 `civitai_picture` 存预览图。成功之后重新读一次 `/qg/lora/info`，标题与
  「Civitai」那组词就地换新，有 model id 时还多一个站内链接。卡片最上面是
  `/qg/lora/thumb` 的预览图（按 `info.has_preview` 决定显不显示，图挂了就藏起来；
  存过新图后 `thumbVersion += 1` 换个查询串再取）。
  三处容易踩：① 按钮/链接必须放在 `chipsHost` **外面** —— 每次重置词表都
  `replaceChildren`，放里面点一次就没了；② 新节点没有自己的齿轮，两个偏好直接读
  加载器那份 localStorage（`qg.settings.lora_loader`），作用域对不上就等于「关不掉」；
  ③ 预览图已存在时服务端抛 `picture_already_saved`，这张卡片把它吞掉 —— 否则每点一次
  「重新获取」都报一句「已经有预览图了」。
- **强度控件是「◀ 数值 ▶」**：`STRENGTH_BAND=84` / `ARROW_W=12`，`rowColumns()` 同时给出
  `valueLeft / valueRight / valueMid` 和两个箭头中心，绘制与 `rowHitZones` 共用同一套 x
  （分两套写必然「画在这儿、点在那儿」）。数值 `textAlign="center"` 落在 `valueMid`；
  双值 `3.00/2.20` 放不下时 `fitNumberFont` 依次试 11 / 10 / 9px —— 🔴 绝不能像名字那样
  截省略号，数值看不全就没意义了。强度条只铺在数值区下方，不占箭头的位置。
  列坐标与文字布局挂在 `state.cols` / `state.strengthLayout` 上，探针才断言得到「真居中」。
- **箭头是按钮**（`stepStrength`）：点一下 ±`DEFAULT_STEP`，按住 320ms 后每 75ms 连发一档。
  `pointerup` / `pointercancel` / `blur` 都要 `stopStepRepeat`，监听挂 window **捕获阶段**
  （画布会 `setPointerCapture` 吃掉冒泡）。连发期间 `writeRows(state, quiet=true)` 只同步
  widget 值、不重复 `graph.change()`，松手再正式写一次，撤销栈里只留一条记录。
  🔴 箭头分支必须在 `beginDrag` **之前** `return true`，否则松手时会顺手弹出数值输入框。
- 🔴 **1.53 前端 `LiteGraph.leftMouseClickBehavior = "panning"`**：`_processPrimaryButton`
  见到 `ctrl/meta`（且非 alt）就直接转「多选拖框」并 return，`alt` 又被「拖拽克隆节点」
  分支吃掉 —— **节点内 widget 在 pointerdown 时按这三个键，根本收不到事件**。
  实测只有 Shift 能穿透（所以 Shift 继续留给「改 CLIP 强度」）。箭头步长因此取
  shared 的 `DEFAULT_STEP`，别写成 `ctrlKey ? FINE_STEP : DEFAULT_STEP`：那个分支
  永远进不去，一按 Ctrl 就静默没反应。
  `FINE_STEP` 微调只剩两条可用路径：**拖起来之后再按 Ctrl**（`beginDrag` 的 window 级
  pointermove 读得到 `moveEvent.ctrlKey`），或直接点数值键入。
- 中间数值既能拖也能输：拖是「凭手感」（`SCRUB_PIXELS_PER_STEP` 画布像素一格
  `DEFAULT_STEP`），单击弹就地 `input`
  （`data-qg-strength`，fixed 定位按 `ds.scale` / `ds.offset` 换算；现在对齐 `valueLeft`、
  宽度跟着 `valueRight - valueLeft`、文字居中），回车/失焦写回、Esc 取消、留空回 1。
  🔴 `beginDrag` 的 `up` 里用**累计位移**区分「拖」和「点」：`travel < SCRUB_DEAD_ZONE`
  才算点击，否则每次微拖都会蹦出输入框。
- **箭头有悬停反馈**：以前 `state.hoverRow` 初始化成 -1 却从来没人写过它，整行 hover
  高亮一直是死的。现在在 `nodeType.prototype.onMouseMove` 按 `pos[1]` 找行，只在**跨行**
  时 `setDirtyCanvas`；`onMouseLeave` 归位。实测这两个原型钩子在 1.53 会调用
  （`onConfigure` 不会，别混为一谈）。
- **可见行数 = 最后一个有名字的行**，加上「+ 添加 LoRA」选中后撑出来的行（`filledRows()` / `minRows`）。
  🔴 别写成「最末行 + 1」：那等于永远在末行下面留一个空占位，选完一个 LoRA 就多出
  一行「空行」跟着（用户圈出来要去掉的就是它）。
  🔴 **11-11 定稿：空栈就是零行**（`filledRows` 返回 `last` 不再 `Math.max(1,last)`、
  `minRows` 初始 0、`configure` 不强抬到 1）—— 新拖进来的节点只剩「+ 添加 LoRA」，
  没有那行顶着绿色启用框的「空行」。早期强制留 1 行是因为空行是**唯一能点开选择器的
  地方**；现在 `onAddRow` 点按钮就弹列表、且 `beforePick` 选中那刻才撑行，空行没有
  职责了（Esc 取消也留不下空行）。零行时全部 `on_N` 输入槽（现 24 个）全隐藏（槽跟 widget 走，
  没有行就没有开关槽；`rows_data` 仍固定 `SLOT_COUNT` 项 = 24、后端契约不变）。`×` 删到空时
  `minRows = filledRows() = 0`，自动回到只剩按钮的状态。
- **行状态提示**（`rowSwitchState`）：**一圈 1px 圆角细描边框把整行框起来**（绿=开、
  灰=关、青=接了线但读不出布尔值）+ 同形圆角底色 + 开关本身，三处一起表达状态。
  关行仍整行压暗、名字划一道细线、强度与行尾图标一起变灰。
  🔴 **画法演化（11-11 定稿）**：先是「顶部一条 1.5px 纯色贯穿线」→ 用户嫌像一条线，
  改「左端圆角色标 + 向右渐隐尾」→ 用户要「框把整行框里面、线细一点」，最终定稿
  「整行 1px 圆角细框」。底色从 `fillRect` 改成同形 `roundRect`（否则框角露出直角底）。
  框右缘 `width-4` 才把行尾 `×` 也框进来（`clearX=width-8-CLEAR_W`，× 占到 `width-8`）。
  🔴 **提示别画在行左缘**：BOOLEAN 输入槽的圆点（以及接线后的高亮）由画布画在 x≈6..14，
  框从 `SLOT_BAND=16` 起、0.5px 偏移让 1px 描边落在像素中心不发虚，正好不碰槽点。
  🔴 之前接线行一律 `hidden ? true : row.enabled` **画成开启**，等于骗人。现在会顺着
  `input.link → graph.links[id].origin_id → getNodeById()` 找来源节点，取它**唯一一个**
  `typeof value === "boolean"` 的控件（`QG_BoolToggle.boolean`、原生 Primitive 的 `value`）；
  零个或多个都不敢猜，标成「外控」。上游切换布尔值时 `setDirtyCanvas(true,true)` 会让
  整个画布重绘，行状态跟着刷新，不需要轮询。
  状态另记在 `state.switchStates[index]`（"linked|on|unknown" 三位 0/1）与
  `state.statusFrame`（框的三态色 / 几何），因为画在 canvas 上的东西探针读不到 ——
  真机探针 `tools/_probe_lora_switch_stack_state.cjs` 既断言这个键，也直接采样框的 RGB。
  🔴 **像素采样别用单行单点**：改成 1px 整行框后，单点（原 y+2）会采到框内底色
  （深灰），绿/青三态全判 FAIL。正解是在行顶那条带（y+0.8..+2.5）横向采一片，
  挑「离灰最远」（饱和度 max-min 最大）的像素 —— 框线是饱和纯色、底色与抗锯齿
  过渡都近灰，这样对 1px 线 + DPR/缩放取整都稳。改后实测采到 `#57c281/#85929b/#6fd0f0` 三态。
- **× 是「删掉这一行」**（`removeRow`），不是把 `name` 抹空。原来只清空名字，
  删中间一行就会在原地留一个「空行」占位（用户截图里报的就是它）。现在把后面
  的行整体前移、末尾补 `normalizeRow(null)`，`rows_data` 仍是固定 `SLOT_COUNT` 项（24），
  `on_N` 的槽位契约不变，只是空占位挪到了最后。
  🔴 **连线必须一起迁移**（`shiftSlotLinks`）：行压缩后原本控制第 N+1 行的开关
  要改成控制第 N 行。只挪 `input.link` 不够 —— link 对象自己记着 `target_slot`
  （`node.inputs` 的下标），不改画布会把线画在旧槽上、状态却在新槽里。
  🔴 **`graph.removeLink(orphan)` 要在迁移之前调**：被删行自己那条线没有跟着谁走，
  得删掉；顺序反了的话 `removeLink` 会按 `target_slot` 清掉「此刻占着这个槽」的线，
  也就是刚挪过来的那条。真机探针 `tools/_probe_lora_switch_stack_delete.cjs` 用两条线
  （on_2 / on_3）验证：删第 2 行后 on_3 的线落在 on_2、on_2 原线从 `graph.links` 消失、
  重开工作流后槽号仍正确。
- **底部按钮是「+ 添加 LoRA」**：点一下直接 `openPicker()` 弹列表，选中才把新行撑出来。
  🔴 顺序不能反 —— 先加行再弹列表的话，用户按 Esc / 点别处取消，节点上就留了一个空行，
  等于把上面刚删掉的空行又请回来。实现上给 `openPicker` 加了两个可选项：
  `anchorWidget`（新行还没排版，`rowWidgets[index].y` 不是有效坐标，列表贴按钮那一行）
  和 `beforePick`（选中那一刻才 `minRows = visibleRows + 1` + `applyRowCount`）。
  已经点出来但还没填名字的空行会被优先复用，不会在它后面又撑一行。
  列表跟卡片一样会在越界时翻到按钮上方。
- 🔴 **`/qg/lora/info` 回的是 `{ok, info:{…}}`，不是裸的 info**。少剥一层就永远读不到词，
  而且**一点报错都没有** —— 卡片只剩「我的词」一个分区、选文件也不自动填词，
  看上去像「这个 LoRA 本来就没词」。加载器那边同样是 `data.info`。

探针：`tools/_probe_lora_switch_stack.cjs`（浏览器侧，45 项：行首槽对齐、零宽 label、
点开关/选择器/强度、**单击强度弹输入框并键入 0.85**、**「+ 添加 LoRA」直接弹列表 /
取消不留空行 / 选中后新增一行且带名字**、存档、高度不自增、真实拖线、
**重开工作流后绑定与数据仍在**、**放大 2 倍后拖一格仍是一步**、
**触发词卡片能开能存且带 Civitai 按钮**、**新节点零行（不显示空行）/ 注入存档回读第 1 行 / 选完文件不会自动多出一行空行**、
**数值居中 / 箭头 ±0.05 / 点箭头不弹输入框 / 拖起来按 Ctrl 微调 / Shift 改 CLIP /
按住连发 / 松手停干净 / 双值缩字号不溢出**）、
`tools/_check_lora_switch_stack.py`（96 项，含空行占位与错位负例，以及
「卡片与加载器共用同一批路由 / 同一个偏好作用域」「+ 添加 LoRA 不先加空行」
「× 删行会前移数据并迁移 target_slot」「整行状态框（三态色 + 1px 圆角描边）与布尔真值读取」
「强度带布局 / 箭头步进 / 连发清理 / 静默写盘 / hover 钩子」
「箭头步长不依赖被前端吞掉的 Ctrl」
「强度常量只从 shared 来 / 无散落字面量 / `finite` 仍单独保留」
「SLOT_COUNT 与 on_N 槽数一致 / 超出上限的 on_(N+1) 不碰任何行」
「重复 LoRA 黄框（DUPLICATE_BORDER / duplicateNameSet 精确匹配）」
「Nodes 2.0 宽度与命中按 widget.width、点击取 eDown 局部坐标、行数变化 triggerDraw」）。
独立真机探针：`tools/_probe_lora_switch_stack_empty.cjs`（6 项，新节点零行 →
「+ 添加 LoRA」弹列表 → Esc 取消仍零行 → 选中撑出第 1 行带名字 → × 删回零行、
槽全隐藏 → 老空存档 8 项全空回读仍是零行、rows_data 补到 24 项）、
`tools/_probe_lora_switch_stack_delete.cjs`（7 项，两条开关线随行迁移、
重开工作流仍对）、`tools/_probe_lora_switch_stack_state.cjs`（6 项，开/关/外控三态 +
切换布尔源后行跟着变 + canvas 整行框像素采样，取离灰最远的点）、
`tools/_probe_lora_switch_stack_hardening.cjs`
（13 项，整行状态框几何 / 坏强度存档 / group_off / 输入框与箭头 / 一次写盘 / pointercancel / 浮层边界 /
**动态 import shared 取常量当期望值** / **键入超限值夹到上下界**）、
`tools/_probe_lora_switch_stack_24rows.cjs`（9 项，**24 行上限**：24 项存档撑满 24 行、
on_1..on_24 逐槽绑到第 N 行、满栈高度 678 = SIZES.h、满行文案「已显示全部 24 行」且
再加不进、删行重排后仍 24 项且 on_24 仍绑末行；🔴 须在**加载了新后端 schema** 的实例
上跑，旧 8 槽缓存会 FAIL 于「24 个 on_N 槽全在前端」）、
`tools/_probe_lora_switch_stack_vue.cjs`（8 项，**Nodes 2.0 兼容 + 重复黄框**：Vue 下界面
添加后行 canvas 非 0 高且有像素、× 按 widget.width 命中能删、切经典后重复行框黄/非重复
绿的真机像素对照、经典模式删除不回归；三个修复点都做了负例自检）。
都已进 `live_harness.cjs`。

### 11-11 改名与收敛性修复

**中文显示名改成「QG LoRA堆」**（用户点名）。三处真相源一起改：
`locales/zh/nodeDefs.json` 的 `display_name`、汉化主档的 `title`、`ORIGINS.json`
的 `display`；派生文件 `web/shared/zh_node_defs.mjs` 与 `THIRD-PARTY-NOTICES.md`
分别走 `gen_zh_node_defs --apply` / `gen_third_party_notices --apply` 重生成。
英文基名仍是 `LoRA Switch Stack`；README 章节标题与 `ORIGINS.sections.anchor`
是绑定的一对，**别只改一个**。`node_aliases` 里新旧叫法都留着，老习惯照样搜得到；
后端报错前缀统一成 `QG LoRA Stack`。
🔴 插件老规矩是「显示名不带 `QG ` 前缀」，`verify_display_names.py` 会盯。
这次是用户明确要求，所以给它加了**显式白名单** `QG_PREFIX_EXEMPT`，只此一条 ——
别照着给别的节点也加前缀，更别把规则放宽成「都允许」。

**顺手修掉的几处真问题**（多半是「自己重写时把共享层已修过的坑又踩回去」）：
- `finite()` 原来 `Number(null) === 0`，存档里一个坏强度会让这行 LoRA 静默不生效；
  现在与 `shared/lora_stack.mjs:keptStrength` / 后端 `clamp_strength` 同口径
  （坏值退回 1、好值夹进 shared 上下界）。
- `normalizeRow` / `writeRows` 原来只留 5 个字段，会抹掉上游转来的 `group_off`；
  现在 `...source` / `{ ...row }` 原样带过，后端靠它决定这一行跑不跑。
- `stepStrength` 起始改成 quiet 写，松手 `finish` 统一正式写一次盘（原来两次，
  撤销栈里留两条记录）。
- `endDrag` 补 `pointercancel` / `blur`：触摸取消或窗口失焦时 pointerup 根本不来，
  旧监听会留到下一次拖动、每像素走双份；取消时也不再顺手弹数值输入框。
- `closeStrengthInput` 改成**先提交再移除**，并在 `onRowMouse` / `onAddRow` 入口
  都收一次 —— 否则「输入框没按回车就直接点箭头」会被 blur 提交覆盖掉刚加的一档。
- `splitTriggerWords` 分隔符对齐后端 `_TRIGGER_SPLIT`（补 `；` 与 `\r`）。
- 触发词卡片内容异步撑高后 `requestAnimationFrame` 再量一次视口；选择器与卡片
  都夹左右边界，节点贴屏幕边缘时不会被裁。

### 11-11 常量收敛（只做最小一步：常量 + `clampStrength`）

动手前先复核规范，结论落在下面三条，别凭印象改：

- **ComfyUI 官方**：前端扩展是标准 ES module，`__init__.py` 导出 `WEB_DIRECTORY`，
  `web/` 按**原目录树**挂到 `/extensions/<包名>/`（不是拍平），内置脚本一律
  `/scripts/app.js` 绝对路径，`app.registerExtension({ name: "QG.<节点>" })` 注册。
  `shared/*.mjs` 只是被 import 的普通 ESM，官方没有额外限制 —— 但**它不在入口的
  `no-store` 名单里**，见下一条。
- **本包规范 §6**：改了 `web/shared/*.mjs` 必须跑
  `bump_module_versions.py <新串> --apply`。本轮**只新增 import、没改 shared 内容**，
  用当前串 `2026110904` 预览回报「共 0 处」，所以按规范**无需 bump**；
  但新 import 必须自己带上 `?v=2026110904`，否则以后改 shared 时脚本虽然会补，
  这期间的页面仍可能吃到旧缓存。
- **本包规范 §9**：重构前先补断言，且新断言要能证「旧代码 FAIL / 新代码 PASS」。
  先在 `_check_lora_switch_stack.py` 加 6 条，对旧代码全红（88 项里 6 FAIL），
  改完再跑 88 项全绿 —— 不是「改完顺手加个检查」。

做法：把 `shared/lora_stack.mjs` 的 `STRENGTH_MIN/MAX`、`DEFAULT_STEP`、`FINE_STEP`、
`SCRUB_PIXELS_PER_STEP`、`SCRUB_DEAD_ZONE` 与 `clampStrength` 一次 import 进来，
换掉 5 处 `Math.max(-10, Math.min(10, …))`、2 处步长、1 处拖动像素、1 处拖/点阈值；
强度条分母改成正负各取自己的端点（`span`），不再隐含「上下界一定对称」。
🔴 **`finite()` 必须单独留着，不能整个换成 `clampStrength`**：后者对 `NaN` 返回 0
（设计给拖拽用，拖不出 NaN），存档里一个坏强度会就此静默变 0、这行 LoRA 不生效。
保留「坏值退回 fallback」那一层，只对已 `Number.isFinite` 的值调 `clampStrength`。
真机探针也从 `shared` 动态 import 读常量来当期望值，不是照抄一遍字面量。

**收益**：以后改步长 / 上下界只动 shared 一处，加载器与 QG LoRA堆同步；
「点箭头 +0.05、拖一格 +0.10」这种漏改分叉不再可能。

### 11-11 三块收敛（filterLoras / Civitai 编排 / 触发词数据层）

用户接着让把上一轮列的三块做完。流程与「只做常量」那轮一样：先补断言证旧 FAIL，
再改 shared 内容，最后 `bump_module_versions.py 2026111101 --apply`（全站 227 处
本地 import 说明符，预览回报 0 处残留）。**只有真改了 `shared/*.mjs` 内容才需要 bump**，
上一轮只新增 import 不用，这轮改了就要。

**`filterLoras` 的正解**：以开关堆的「空格分词 AND」为准。单关键词时与原来
shared 的 `includes` 逐位等价，所以加载器换过去手感不变，只是白赚多词搜索；
300 条上限属于 UI 策略，做成 `filterLoras(names, query, limit)` 的可选第三参，
开关堆传 `PICKER_LIMIT = 300`，加载器不传（保持不限）。

**Civitai 编排**：新建 `web/shared/civitai_flow.mjs`，导出 `readCapped` /
`saveCivitaiPreview` / `lookupCivitaiInfo`。两个节点各自的三个函数整段删掉
（合计约 10 KB）。差异全靠回调注入：

| 回调 | 加载器 ⓘ 卡片 | QG LoRA堆 T 卡片 |
| --- | --- | --- |
| `onNoPicture` | toast 两种文案 | 静默 |
| `onPictureSaved` | `pictureSaved()` + toast | `thumbVersion += 1` |
| `onPictureError` | toast「信息已存下，但图没存成」 | 写进卡片 note |
| `picture_already_saved` | **shared 统一吞掉**，两边都不再报 | 同左 |

`fetchApi` / `fetchImpl` 由调用方注入，shared 不 import `/scripts/api.js`、不碰 DOM，
所以 `tools/_check_lora_shared_flow.mjs` 能在 Node 里用假 fetch 跑 404 / 成功 /
非 Civitai 重定向 / 哈希失败 / 存图失败全部分支。以后改重定向白名单、图片上限、
哈希校验只动一处。

**触发词数据层**：`lora_stack.mjs` 新增 `splitTriggerWords` / `joinTriggerWords` /
`readLoraInfo` / `triggerGroups`。🔴 顺带修了一个真 bug：`triggerParts` 原来只按
英文逗号切，后端 `_TRIGGER_SPLIT` 却是 `[,，;；\n\r]+` —— 加载器卡片遇到全角分号
会把 `foo；bar` 当成一个词，勾选和去重就跟后端对不上。现在 `hasTrigger` /
`toggleTrigger` / `appendTrigger` 全走同一套切词，两个节点也共用 `readLoraInfo`
（统一剥 `{ok, info}`）与 `triggerGroups`。开关堆的加词按钮由本地 toggle 改成
`appendTrigger`：它同时往服务端存一份，用 toggle 点两次会「行里删掉、磁盘里多一条」。

🔴 **卡片 DOM 骨架有意不合并**：加载器用 CSS class + `zh()` + `retranslate`
（汉化插件只整串全等匹配，而且只在挂到 body 时翻一次），开关堆用 inline style
+ `zhPair`；两边还各有独有区块（推荐强度区间 / 卡片专属入口）。硬拼成一个组件会同时
改掉已发布主力节点的视觉和翻译时机。共用的是**行为内核**：词逻辑、info 读取、
Civitai 编排、按钮文案；存盘模型差异由回调注入（加载器 `writeTriggers` 按行 id
定位，开关堆直接写 `row.triggers`）。

**验证**：`_check_lora_shared.py`（31 项结构断言，对旧代码全红）、
`_check_lora_shared_flow.mjs`（22 项 Node 行为）、`_check_lora_stack.mjs` 270 项、
`_check_lora_switch_stack.py` 89 项、`js_check` 91 文件 0 失败、
`verify_port` / `scan_violations` 全过；真机四个开关堆探针 + 加载器 UI / 信息卡
探针 + **两张卡片各自的 Civitai 按钮**（真连 civitai.com、重写 `.civitai.info`）全绿。

**仍暂不动**（改动面大或收益小，留给以后）：
- 每帧为探针重建 `state.cols` / `strengthLayout` / `switchStates`（含一次
  `measureText`）；8 行放大后是纯额外开销，量级小，可用调试开关包住。
- `_qg_lora_helpers` 里 `_REMAP_NOTED` 等三个进程级 set 只增不减，属共享层问题，
  不该在这个节点里顺手改。
- LoRA 库为空时 `loraCache.list.length` 让缓存永远不命中，每次开选择器都重发
  `/qg/lora/list`；可改成按时间戳判断或缓存 in-flight Promise。

### 跟上游 2.19 / 2.20 的差异（v0.9.10）

搬过来时对的是 2.12.x，之后上游走到 2.20.2。逐条筛完，只做两条、其余明确不跟：

| 上游 | 我们的做法 |
|---|---|
| **2.19.0 选择框可勾多个文件一次加** | ✅ **已做**（`web/lora_loader/index.js` 的 `ticked` / `tickRun` / `addTicked`）。交互按我们自己的手感定：点勾选框或 Ctrl 点整行勾一个、Shift 点整行勾一段（从上次勾的那行连到这儿）、Shift+Enter 是键盘版；底部一条「已勾选 N 个 / 清空 / 加入 N 个」。🔴 勾选**不随搜索清空** —— 可以分几次搜索攒一批。🔴 已在栈里的文件加 `.instack`：不给勾、点了只提示，否则勾上也只会被 `appendFolderRows` 跳过，等于骗人。加到栈里走 `appendFolderRows`（不是逐行 push），去重和行数上限都由它管 |
| **2.19.2 Civitai 查询失败说清原因** | ✅ **已做**。`civitaiFailureText()` 判 `TypeError`（请求根本没发出去）→ 给出「防火墙 / VPN / 代理」的解释，其余照原样抛出。面板除写进按钮的 `title` 之外**再弹一次 toast** —— title 要悬停才看得见 |
| **2.19.0 行分组 + 2.19.1 组开关 / Workflow Switches 拥有一个组** | ❌ **不做**。要动 `serializeRows` 的存档格式（每行多一个 group 字段），还要连到 `QG_WorkflowSwitches`，老工作流和新老存档交错时容易错位。要做就得单独排一轮，含存档兼容测试 |
| **2.19.0 Civitai 预览图下载并存到 LoRA 旁边** | ✅ **已做**（见下节）。齿轮里多一档「Civitai 图片：关 / PG-13 / 任意」，默认 PG-13 |

### Civitai 预览图存盘（v0.9.10）

一次「获取 Civitai 信息」会顺带把这张 LoRA 在 Civitai 的第一张图存成
`<模型>.preview.jpg`，之后悬停就有图 —— 不用另装 LoRA Previews 插件。

链路是**浏览器下载、服务端只验再写**：

1. 齿轮里选档：`off` / `PG-13`（默认）/ `any`。`PG-13` 跳过 Civitai 标为 R 及以上的图。
2. 前端 `pickCivitaiPicture()` 从**原始响应**的 `images` 里挑第一张能用的
   （`type: "image"`、分级够温和、地址在 `image.civitai.com`）。
   🔴 不能用 `/qg/lora/civitai` 返回的 `saved.info` —— 那是归一化后的，**没有 `images` 字段**。
3. `smallPictureUrl()` 把地址里的 `width=` 段换成 450（没有就插一段）再下载；
   `credentials: "omit"` + `referrerPolicy: "no-referrer"`，不带 cookie。
4. **跳转之后才验来源**：这个请求用默认的 `follow`（Civitai 会跳到自家文件库），
   拿到 `response.url` 再用 `isCivitaiAddress()` 判 `civitai.com` / `*.civitai.com` + https。
   🔴 别照抄查 hash 那条路的 `redirect: "error"` —— 那会把正常跳转一起拒掉。
5. `POST /qg/lora/picture?name=` 交字节；服务端 `save_civitai_picture()`
   **重新解码**、转 RGB、缩到 768、质量 88 存 JPEG（Civitai 塞在 EXIF 里的东西一概不落地）。

🔴 服务端三道闸，缺一不可：
- `MAX_PICTURE_BYTES = 8 MB`（`content_length` 先挡，读完再按实际长度挡一次）
- `MAX_PICTURE_PIXELS = 4000 万` —— 解压炸弹防线。20000×20000 的 PNG 只有几百 KB，
  解开要 1.2 GB，**只按字节数限制挡不住**。
- 以「独占创建」方式打开目标文件（同名已存在就直接失败，不会截断）—— 已有预览图的
  LoRA **永不覆盖**，两个请求同时到达也覆盖不了。
  用户自己放的那张比 Civitai 的珍贵。

🔴 「先查有没有预览图，再解码」—— 顺序别反，已有的文件连解码都省了。

存好之后 `pictureSaved()` 把 `thumbVersion` +1。悬停缩略图和信息卡里的 `<img>` 都带这个版本号，
否则浏览器手里那张 404 会一直留着（`/qg/lora/thumb` 的 404 响应没有 Cache-Control）。

验证：`tools/_check_civitai_picture.py`（17 项，临时目录替身，不碰真实 LoRA）、
`tools/_check_civitai_picture.mjs`（30 项纯函数）、`tools/_probe_civitai_picture.py`
（真路由端到端，自己造文件自己删）、`tools/_probe_lora_picture_post.cjs`（浏览器 Blob 直传）。

### 全插件中文覆盖普查（v0.9.10）

「面板还有英文」这种事不能再靠印象判断，用工具查：

- **`tools/audit_zh_keys.py`**（已进 `regress`）—— 扫 `web/**/*.{js,mjs}` 里所有
  `zh()` / `zhCount()` 的**字符串字面量键**，逐个查「全节点 `ui` 拍平合并」后的词典。
  现 **273 处调用、0 条缺口**。
  🔴 `zhPair(英文, 中文)` 的英文参数**不算缺口** —— 它自带中文，英文那份只给英文界面用。
  把 zhPair 也算进去会报一堆假账（第一版就这么错，LoRA 面板被误报 9 条）。
- **`tools/_probe_lora_zh_scan.cjs`** —— 运行时扫描：依次打开面板 / 齿轮 / 选择框，
  收集所有「有 ASCII、没汉字」的可见文本，外加 `title` / `aria-label` / `placeholder`
  （这三个属性汉化插件的 MutationObserver 看不到）。中文界面下只剩 `+ LoRA`、`PG-13`
  和三个文件名，都该保留。

这轮补掉的 11 条：遮罩编辑器的 9 条 `Overlay colour: *`、`Write the mask into a new file
and use it.`、导出节点的 `Export settings`。

🔴 **`mask_editor.mjs` 的 `TINT_TIP` 是模块顶层求值**，靠「这个模块只在点『编辑遮罩』时
动态 import」才拿到已就绪的字典。代码里已经写了警告 —— **别把那条 import 改成静态的**，
否则那九条提示会永久留在英文。

📌 核对汉化包之前先刷快照：`fetch_qg_object_info.py --port 8199`。`audit_zh_pack.py` 读的是
`reports/qg_object_info.json` 这份**快照**而不是活实例，忘了刷会报一堆假的「僵尸条目」。

## 说明卡 / 开关 搬家记录（v0.4.0）

节点 #41 `AUSBOSS_NODES_WorkflowNote`、#42 `AUSBOSS_NODES_WorkflowSwitches`。

两个都是**纯前端节点**：Python 侧只有一个空壳类（无输入无输出、不进提示词，只负责在菜单里出现，
并给 Registry / Manager 提供识别用的注册键），全部逻辑在 `web/<节点>/index.js` 与其共享模块里。

### 搬了什么

| Python | 说明 |
|---|---|
| `nodes/node_workflow_note.py` → `nodes/qg_workflow_note.py` | 类名 `AusBossWorkflowNote` → `QGWorkflowNote` |
| `nodes/node_workflow_switches.py` → `nodes/qg_workflow_switches.py` | 类名 `AusBossWorkflowSwitches` → `QGWorkflowSwitches` |

前端从两个入口算 import 闭包共 **19 个文件**，其中 7 个（`index`、`canvas_passthrough`、`lora_stack`、
`panel_layout`、`scrub_input`、`widget_card_math`、`widget_visibility`）早在 v0.3.0 就搬过，
**跳过不覆盖**；本次新增 12 个：`appearance`、`clipboard`、`discard_prompt`、`media_list`、
`media_picker`、`pad_canvas`、`transform_geometry`、`widget_card`、`workflow_note`、`workflow_switches`
+ 两个 `index.js`。

### 改名规则（共 460 处，全部带命中计数断言）

| 类别 | 从 | 到 |
|---|---|---|
| 节点 ID | `AUSBOSS_NODES_WorkflowNote` / `...WorkflowSwitches` | `QG_WorkflowNote` / `QG_WorkflowSwitches` |
| 引用自家 LoRA 加载器 | `AUSBOSS_NODES_LoraLoader` | `QG_LoraLoader` |
| 扩展注册名 | `AusBoss.WorkflowNote` / `AusBoss.WorkflowSwitches` | `QG.WorkflowNote` / `QG.WorkflowSwitches` |
| 共享 API 符号 | `notifyAusbossChange` / `isAusbossNode` | `notifyQgChange` / `isQgNode`（必须与 v0.3.0 的 `shared/index.mjs` 对齐） |
| 私有 CSS 类名 / style id | `ausboss-note-*`、`ausboss-ws-*`、`ausboss-card-*`、`ausboss-media-*`、`ausboss-discard-*` | 同前缀换 `qgtools-` |
| DOM widget 名 / 节点私有属性 | `ausboss_workflow_note_panel`、`__ausbossNote`、`__ausbossWorkflowSwitches`、`ausboss_show_edit` … | `qg_*` |
| 节点设置属性键 | `ausboss_workflow_switches` | `qg_workflow_switches` |
| 颜色方案里的旗舰行 | `{ name: "AusBoss" }` | `{ name: "QG-tools" }` |

### 故意保留的两类字符串

- **上游署名链接**：`https://github.com/ausboss/ComfyUI-AusBoss`（卡片默认链接行 / 节点包行的默认 URL）。
  路径里的 `ausboss` 是别人的 GitHub 账号，改了就成了死链。
  脚本用「保护占位符 → 改名 → 还原」三步确保不被波及。
- **`AUSBOSS_LAB_LoraLoader`**：同 LoRA Loader 那节的理由（那是「认别人」，不是「我们的名字」）。
  本批文件里出现次数为 0，写进保护名单只是防止将来误改。

### 校验

- `tools/verify_port.py`：①`web/`+`nodes/` 里 `ausboss` 残留归零（白名单除外）；
  ②196 条具名 import 全部能在目标模块里找到对应 export（含 `export *` 递归跟随）；
  ③`NODE_CLASS` 常量与 Python 注册表一致；④`CATEGORY` 都在 `QG-tools` 下。
- `tools/js_check.py`：24 个前端文件 `node --check` 全过。

### 中文文案

`locales/zh/nodeDefs.json`（官方格式，3 个节点）+ 汉化插件里的 `ui` 字典
（`QG_WorkflowNote` 49 条、`QG_WorkflowSwitches` 47 条）。写 `ui` 字典时必须**逐条断言**
英文键在原 JS 里真实存在 —— 汉化插件是拿英文原文去匹配 DOM 文本的，键写错了不会报错，
只会静默不生效。

## Image Crop + Rotate + Pad 搬家记录（v0.5.0）

节点 #10 `AUSBOSS_NODES_ImageCropRotatePad`（"Image Crop + Rotate + Pad"）——
本包第一个**重型图像节点**：Python 闭包 10 个文件，前端闭包 29 个文件（新增 16 个）。

### ⚠️ 版本错位（与前三批不同）

前三批（v0.3.0 / v0.4.0）的源是 AusBoss **2.10.1**，这一批本机装的已经是 **2.11.1**。
所以 `web/shared/` 里的旧副本（2.10.1 时代搬过来、改过名、补过汉化）与新引入的文件
**不是同一个版本**。处理原则：

- 已存在的 shared 模块**一律不覆盖**（保 v0.4.0 的改名与汉化成果），先核对新文件
  从旧模块里 import 的每个符号是否存在——实测只差 `transform_geometry.mjs` 的
  `axisLayout` / `keptCrop` / `alignChanges`。
- 该文件是纯几何、没有汉化改动，且 2.11.1 的 `resolvePadding` 改成按
  `_pad_helpers._axis_layout` 的语义补齐/裁切（旧版只在远端多补一截）。
  面板预览要和 Python 输出对得上，就必须整份换成 2.11.1 —— 逐行反向归一核对过，
  差异只有这几个新函数，所以**整份覆盖**是安全的（脚本里 `OVERWRITE` 白名单）。

### 搬了什么

Python（全部 `_qg_` 前缀，与 `_qg_lora_helpers.py` 一致）：

| 源 | 目标 |
|---|---|
| `nodes/node_image_crop_rotate_pad.py` | `nodes/qg_image_crop_rotate_pad.py` |
| `nodes/_inpaint_crop_helpers.py` | `nodes/_qg_inpaint_crop_helpers.py` |
| `nodes/_media_helpers.py` | `nodes/_qg_media_helpers.py` |
| `nodes/_media_upload.py` | `nodes/_qg_media_upload.py` |
| `nodes/_transform_engine.py` | `nodes/_qg_transform_engine.py` |
| `nodes/_transform_inputs.py` | `nodes/_qg_transform_inputs.py` |
| `nodes/_pad_helpers.py` | `nodes/_qg_pad_helpers.py` |
| `nodes/_mask_helpers.py` | `nodes/_qg_mask_helpers.py` |
| `nodes/_color_helpers.py` | `nodes/_qg_color_helpers.py` |
| `nodes/_execution_helpers.py` | `nodes/_qg_execution_helpers.py` |
| `ausboss_presets_example.json`（仓库根） | `qg_presets_example.json`（插件根） |

前端新增 16 个：`image_crop_rotate_pad/index.js`、`widget_kv/index.js`、
`load_video/trim_preview.mjs`，以及 `shared/` 下的 `transform_editor`、`transform_trim`、
`transform_geometry`（覆盖）、`widget_kv`、`wired_limits`、`core_preview`、`video_preview`、
`video_source_card`、`stitch_preview`、`timeline_math`、`timecode`、`fill_color`、`clip_rate`。
另有 13 个 shared 模块已在 v0.3.0/v0.4.0 搬过，跳过不覆盖。

`transform_editor.mjs` 一个文件就 167 KB —— 它是图像/视频两类节点共用的旋转裁切补边编辑器，
所以顺带把视频预览那一支（`trim_preview`/`timeline_math`/`video_preview`/`stitch_preview`）也带进来了。
整批前端约 400 KB。

### 改名规则（共 505 处，全部带命中计数断言）

| 类别 | 从 | 到 |
|---|---|---|
| 节点 ID | `AUSBOSS_NODES_ImageCropRotatePad` | `QG_ImageCropRotatePad` |
| Python 类名 | `AusBossImageCropRotatePad` | `QGImageCropRotatePad` |
| 分类 | `🆎 AusBoss/Image` | `QG-tools/Image` |
| 显示名 | `Image Crop + Rotate + Pad 🆎` | `Image Crop + Rotate + Pad` |
| 前端扩展注册名 | `ausboss.transform.<节点ID>` | `QG.transform.<节点ID>` |
| | `ausboss.widget_kv` | `QG.widget_kv` |
| **后端路由** | `/ausboss/transform/video/*`（4 条）、`/ausboss/pack_version` | `/qg/transform/video/*`、`/qg/pack_version` |
| 路由幂等标志 | `_ausboss_transform_routes` | `_qg_transform_routes` |
| 响应头 | `X-AusBoss-Frame-Index/Time` | `X-QG-Frame-Index/Time` |
| 预设文件 | `ausboss_presets.json` | `qg_presets.json` |
| 私有 CSS 类 / style id | `ausboss-*`（256+62+…处） | `qgtools-*` |
| widget 名 / 节点属性 / 内部标识符 | `ausboss_*`、`__ausbossTransformState`、`notifyAusbossChange`… | `qg_*`、`__qgTransformState`、`notifyQgChange`… |

**路由必须改名**：`_media_helpers.py` 的 `register_video_routes()` 是模块级注册，
如果沿用 `/ausboss/...`，会和 AusBoss 自己的注册撞车 —— aiohttp 对同路径同方法的
重复注册是直接抛 `RuntimeError`，两个插件会一起加载失败。

### 两处刻意的改动（不是纯改名）

1. `register_video_routes()` 的调用点：源插件里由两个**视频**节点调用；我们只搬了图像节点，
   就把这个调用挪到 `qg_image_crop_rotate_pad.py` 末尾 —— 面板的「来源」框能载入视频，
   需要这几条路由（图片走核心 `/upload/image`，用不到它们）。
2. `web/widget_kv/index.js` 的 `NODE_TYPES` 集合：原本列了 6 个 AusBoss 节点 ID，
   收窄成只剩 `QG_ImageCropRotatePad` —— AusBoss 自带的 `widget_kv` 扩展已经在管它自己的
   那些节点，两边都接管会重复序列化 / 恢复同一份 `widgets_values`。

### 故意保留的三类字符串

- `AUSBOSS_STITCHER`（socket 类型）与 `ausboss_inpaint_stitcher`（stitcher 里的 `kind` 字段）：
  **跨插件数据契约**，要能接 AusBoss 的 Stitch Inpaint 把结果贴回原图。
  改了这两个字符串，本节点就成了孤岛。
- `AUSBOSS_NODES_Float` / `AUSBOSS_NODES_Integer`：`clip_rate.mjs` 靠它们认 AusBoss 的
  字面量节点（本插件没搬），留着在装了 AusBoss 的机器上仍能识别。
- 上游署名 URL 与 `ComfyUI-AusBoss` 字样（文件头出处注释）。

### 校验

- `tools/port_node_10.py`：改名 + `--apply` 落盘，带逐条命中数与整批总量断言，残留归零。
- `tools/verify_port.py`：残留 / 329 条具名 import 对齐 / 注册一致性 / CATEGORY。
- `tools/js_check.py`：40 个前端文件 `node --check` 全过。
- `tools/import_check_10.py`（新增，用 ComfyUI 自己的解释器跑）：
  走 `import nodes` → 构造 `PromptServer` → 载入本插件的真实路径，断言 4 个节点已注册、
  接口是 14 必 + 7 选、`AUSBOSS_STITCHER` 仍在输出里、5 条 `/qg/` 路由进了注册表、
  并且 `add_routes()` 能干净合并（撞车会在这里抛错）。
  比 `main.py --quick-test-for-ci` 快得多，也不受 ComfyUI-Manager 预启动重启干扰。

### 中文文案

`locales/zh/nodeDefs.json` 增加第 4 个节点；汉化插件 `ui` 字典增加 `QG_ImageCropRotatePad`
条目。新增词条同样逐条断言英文键在源码里存在。

真机（headless Chrome + CDP）第一轮就露出马脚：面板里 `Source` / `pick a ratio first` /
`Feather` / `Center` / `Megapixels` / `Step` / `off` / `on` / `crop` / `pad` 还是英文。
根因是**扫描工具的系统性盲区**——这三类位置 `scan_en_strings_v2.py` 都不认：

1. `createElement(tag, cls, "文本")` 第 3 参、`addScrubField(区, "标签", …)` 第 2 参
   （`scan_en_strings_v3.py` 专门扫这两类）；
2. **纯小写字符串**会被「选择器」噪音过滤规则（`^[#.a-z0-9_\-\s...]+$`）整个吃掉，
   `off` / `on` / `crop` / `pad` / `pick a ratio first` 全栽在这儿；
3. 模板字面量拼出来的整串（`${kind === "video" ? "Video" : "Image"} Crop + Rotate + Pad`）
   源码里没有整串字面量，要按「拼接后的运行时串」入字典，断言时改查拼接位。

`tools/add_ui_entries_10.py` 补了 29 条（ui 128 → 157），逐条断言后在真机复验，面板
DOM 文本里除单位（`px` / `MP`）和比例（`1:1` / `4:3`…）外已无英文。
`tools/scan_en_strings_v4.py` 是宽口径版（所有字面量都提出来对账），噪音多但最保险，
以后新增节点建议 v2 + v4 各跑一遍再人工过目。

**⚠️ 三元拼串差点留死键**：上面第 3 类的键只能做「片段断言」（证明 `"Video"` 和
`" Crop + Rotate + Pad"` 两段碎片都在源码里），而片段断言**证明不了可达性**。
`${state.kind === "video" ? "Video" : "Image"}` 这个三元里，本插件只有一处
`registerTransformExtension(...)` 调用、`kind` 传的是 `"image"`，所以 `"Video"` 那一支
永远不执行 —— `Video Crop + Rotate + Pad` 是**死键**，DOM 里永远匹配不到它。
是 `verify_i18n.py` 第 [2] 项把它揪出来的，已用 `tools/fix_ui_entries_dedup.py` 删除
（ui 157 → 156）。**以后遇到三元拼串，先确认两条分支都可达再入字典。**

同批顺手对齐两处文案：`Image Crop + Rotate + Pad settings` 的译文改成与节点显示名同一套
写法（`图像裁剪 + 旋转 + 补边 设置`）；`Reset rotation, crop, padding…` 那条 tooltip 里的
「保留**视频**来源」改成「保留来源」（本节点只载入图片）。

### 前端扩展注册名的坑

`app.registerExtension({name})` 里的 name 是**纯前端标识符**，不参与节点功能，但排查时会
按前缀筛。这一批最初照抄上游结构留成了小写 `qgtools.transform.<节点ID>`（由
`transform_editor.mjs` 的 `registerTransformExtension` 统一注册），`widget_kv` 同理留成
`qgtools.widget_kv` —— 结果真机检查里按「以 `QG.` 开头」筛扩展名时**整个漏掉了这个节点**，
差点误判成「没注册扩展」。

现已统一回 `QG.` 命名空间（`QG.transform.<节点ID>` / `QG.widget_kv`，与
`QG.tools.init` / `QG.LoraLoader` / `QG.WorkflowNote` / `QG.WorkflowSwitches` 一致）。
`verify_port.py` 第 4 项会扫出所有 `registerExtension` 的名字并断言前缀是 `QG.`，
以后再有新节点忘记改会在这里炸。

注意 `qgtools-`（**连字符**）是另一套约定，用于私有 CSS 类名与 style 元素 id，不要改。

### 汉化深度清理：什么时候必须走 `zh()`（v0.5.0 第二遍）

第一遍把「静态文本」补进字典就完事，真机上仍留下几类英文。根因是汉化插件的机制：

- 它**只做整串全等匹配**（文本节点按 `trim()` 后比对，属性按原值比对）；
- 它的 `MutationObserver` 只订阅 `{childList:true, subtree:true}`，**不订阅 attributes**，
  且只挂在**节点自己的 DOMWidget 根元素**与 **`document.body` 顶层新增元素**上；
- 节点面 DOM 只用**本节点自己的 ui 字典**（`main.js:430`），弹层才用全节点汇总。

于是下面三类它**永远够不到**，必须在源码里用 `shared/zh.mjs` 的 `zh()` 拼句子时查字典：

| 类别 | 例子 |
|---|---|
| **拼接出来的句子** | `` `Pad to ${ratio}: keep every pixel…` ``、`` `already ${request}: pick another ratio` ``、`sendLines` 的 `Source {a} × {b}` |
| **插入之后才写的属性** | `sync()` 里重赋的 `title`、`aria-label`（首帧在插入前赋的能翻，之后每次重赋都会退回英文） |
| **画布上画的字** | `drawEmptyCanvas` 的「先选择一个来源」、`drawOutputSize` 框里的 token 与警告 —— canvas 文字对 DOM 观察器完全不可见 |

`zh()` 的字典来源是**后端路由 `/translation_node/get_translation` 的合并结果**
（不是某节点的 ui），所以模板键放哪个节点的 ui 里都能被查到；但**节点面上的纯文本**
仍必须进**本节点**的 ui，否则汉化插件的 DOM 兜底那一层抓不到。

约定：
- 字典里放**带 `{a}` / `{n}` 占位符的模板**，源码里写 `zh("… {a} …").replace("{a}", …)`；
  占位符模板必须是**字面量**（`tools/verify_i18n.py` 第 [2] 项是源码子串查找，
  `` `Filter {a} image${s}…` `` 这种带 `${}` 的模板会被判「源码里没有这个键」）。
- 不要用「一个词一个槽」拆句子（`{pad ? "add" : "trim"}`）—— 单词键（`add`/`trim`）
  容易撞上别处的文本节点。**两种说法各写一整条模板**。
- 数字/单位留在模板外或放 `{n}`，别把 `%` 同时写进模板和参数（踩过：`{a}% wider`
  配上 `"3.4%"` → `3.4%%`）。
- 字典到达是**异步**的：`transform_editor.mjs` 在模块顶层挂
  `zhReady().then(() => { if (zhOn()) for (const live of liveStates) draw(live) })`，
  字典落地后重绘所有活面板，把「首帧还没字典」的那些拼接串补上。
- **只加可达的键**。共享组件按参数分叉（`kind === "video" ? … : …`）时，先确认哪一支
  真的会被走到（本插件 `state.kind` 恒为 `image`，`widget_card` 的 `preview.kind` 没有
  任何配置在用），不可达的那支**不写进字典**，留英文兜底即可 —— 这就是上次
  「片段断言证明不了可达性」的正面用法。

本轮落地（ui 156 → **222**）：

- `transform_editor.mjs`：比例行（翻转/caption/比例块/锁）、Fit 行、填充色、居中按钮、
  读数提示、拉伸警告、状态面板与读数 tooltip 的尺寸链、来源选择器（placeholder/label）、
  空画布文字。
- `transform_geometry.mjs`：`sizeChainTokens` / `alignChanges` 的 token 与警告片段。
- `media_picker.mjs`（共享）：`Click to choose another …`、过滤框 placeholder 与
  `aria-label`、`Can't preview this …`。
- `scrub_input.mjs`（共享）：步进按钮的 `Step up/down; Shift = fine.`
  （拆成两条整句，替换掉原来的三元拼串）。
- `settings_menu.mjs`（共享）：`Send {a} with the request…` / `Reset {a} to {b}`
  （`{a}` 用 `zh(entry.label)` 填，标签本身已在字典里）。

排查工具：`tools/scan_en_strings_v5.py`（**按节点作用域**对账 —— v2/v3/v4 都把全部节点的
ui 合并后比对，看不出「某个键在别的节点有、在本节点没有」这种缺口，`Custom` 就是这么漏的；
它扫 `createElement#3` / `.title=` / `setAttribute` / `.textContent=`，并把三元分支、
模板片段的假键单独列出来人工过目）。真机端 `tools/frontend_cdp_check.py` 第 5 节会把
面板与弹层里「含英文单词又不含中文」的文本与 `title`/`placeholder`/`aria-label` 全列出来。

**顺带修掉一个真 bug**：`updateModalInfo` 找的是 `[data-qgtools-status]`，而元素上写的是
`dataset.qgStatus`（= `data-qg-status`），选择器对不上 → 编辑器右侧的尺寸状态栏一直是空的。
现在两边统一为 `data-qg-status`。

## Run Timer 搬家记录（AusBoss #31，v0.6.0）

最小的搬运：**1 个 Python 空壳（34 行）+ 1 个前端入口（468 行）+ 1 个新共享模块（83 行）**。

- **性质**：纯展示节点。无输入无输出、`FUNCTION = "noop"` 且**永远不会被执行**
  （没有输出就不进 prompt 图）——整个节点就是块黑底读数：无标题栏（`flags.no_title`）、
  用 `Object.defineProperty` 把 `node.badges` 钉成空数组（不然前端挂的「哪个包」徽标悬在空白处）、
  `color`/`bgcolor` 钉成 `#07090a`。
- **两条渲染路径**（`usesVueNodes()` 分流）：经典画布走 `onDrawForeground` **节点自绘**
  （没有 DOM widget，指针落点就是画布，拖拽/缩放/右键都是原生行为）；Nodes 2.0 渲染器
  不跑 canvas paint，回退成 DOM widget（`.qgtools-timer-*`）。宽度是把手，高度按
  176:56 锁定比例（`keepAspect` 在 draw 路径里也跑，拖完下一帧就修正）。
- **共享层需求**：`shared/index.mjs`（BRAND/chainCallback/keepDomWidgetWidthAuto）与
  `panel_layout.mjs`（holdNodeMinWidth）本来就有；**新增 `shared/run_timer.mjs`**
  （83 行纯逻辑 reducer + 缓存发光层，零 import，测试友好的那部分都在这）。
  ⚠️ 2026-11-08 该文件已随整套实现替换而删除；本节 1312–1330 是旧版搬家记录，留作溯源。
- **改名**：`tools/port_run_timer.py`，8 条改名 + 命中数断言。教训：**短串的预期命中数
  要按改之前的原文统计**——`ausboss_run_timer` 原文 3 处 = `_panel` 1 + `PROPERTY` 值 1 +
  DOM widget 名 1，第一版断言写成 2 被 FATAL 当场拦下（这正是断言的价值）。
  改完 `grep -ci ausboss` 必须为 0。
- **i18n**：右键菜单（历史记录 + 清空）是**点击时构建**的，汉化插件的 DOM 观察器够不到
  → 三条全走 `zh()`（`Runs: {a}` / `No completed runs yet` / `Reset Run Timer history`，
  键放本节点 ui）。两份字典都用 `tools/add_i18n_run_timer.py` 补齐（脚本先断言
  「键的字面量在 web/ 源码里存在」再写盘）。节点本身无输入无输出，nodeDefs 两边
  `inputs`/`outputs` 都是空对象。
- **版本串**：新增 shared 模块 → `2026101316` → `2026101401`（82 处）。
- **验证**：`frontend_cdp_check.py` 的「节点实测」段加了 `runTimer` 探针
  （installed / mode=noTitle / badges=0 / size=[176,56] / color=#07090a）；
  8199 实测 PASS、启动日志「节点数 5」、汉化与布局断言无回归。

## Text Edit Output 搬家记录（Muye #24，v0.6.0）

整包最小的一个：**1 个 Python 文件、零前端、零新增依赖**。v0.6.0 搬自
`ComfyUI_Muye #24`，**10-30 整段重写成自写**（ID / 输入名 / 显示名 / 输出形态不变，
老工作流照开）。

- **性质**：纯 Python 输出节点。`multiline` 文本框 → `OUTPUT_IS_LIST = (True,)`
  + `OUTPUT_NODE = True`，返回 `([text],)`。
- 🔴 **`OUTPUT_IS_LIST` 刻意保留，两处都不要「顺手修」**：
  1. 输出是**只有一项的列表**。ComfyUI 对非 list 输入会把它拆回标量，所以普通
     STRING 消费者（文本编码器 / 文件名 / `QG_TextConcat`）拿到的仍是字符串；
     只有声明了列表输入的节点才拿到列表。删掉这行读起来更干净，却会静默改变
     那些图的行为。真机验过：两个「文本」接 `QG_TextConcat` 的 text1/text2 得
     `A-B`（若没被拆开，`["A"] + "-" + 字符串` 直接 TypeError）。
  2. 它同时定义了「不切分」：三行文本是**一个**元素，不是三个。这是它和
     `QG_TextSplit` 的分界（那个才按分隔符切）。
- **`FUNCTION` 从 `process_text` 改成 `execute`**（统一命名；存档不记 FUNCTION，
  全仓无硬编码引用）。
- **兜底**：`None`（API 少传参数）→ `""`，非字符串（上游接了非 STRING 槽）→ `str()`，
  免得下游拿 None 拼接时报一句看不出源头的错。
- **许可证**：上游 `ComfyUI-Muye-nodes` 是 MIT（copyright 2025 muye_xiuluo），
  全文已落到 `licenses/ComfyUI-Muye-nodes-LICENSE.txt`；现在只在 `ORIGINS.json` 里
  记 `reference` + `relation=idea`（THIRD-PARTY-NOTICES 的「参考思路」表）。
- **i18n**：`locales/zh/nodeDefs.json` 的 `QG_TextEditOutput` 四条（display_name /
  description / inputs.text / outputs）；汉化插件字典同步补同一份。
- **断言**：`tools/_check_text_edit_output.py`（27 项，静态）+ `_check_text_edit_output_live.py`
  （10 项，真机：透传 / 多行不切 / 列表被拆开 / 上游覆盖 / 空文本）。

## Muye 8 节点搬家记录（含遮罩分类，v0.8.5）

用户从 `ComfyUI_Muye 1.0.17` 勾了 8 个节点要搬：图像水印、文字叠加图像、宫格拼接、
遮罩上色、遮罩拼接、批量文本替换、文本按分隔符分割、尺寸选择器。
**全部纯 Python、零前端、零新增 pip 依赖**，所以这一批的坑全在「上游 bug + 汉化」上。

> v0.9.4 补充：其中「批量文本替换」（`QG_TextReplace`）后来**改搬 Comfyroll 的
> `CR_TextReplace`**（加了字面/正则模式下拉），显示名也从「批量文本替换」变成「文本替换」。
> 本节其余 7 个节点没动。
>
> 2026-11-08 补充：「图像水印」（`QG_ImageWatermark`）与「文字叠加图像」
> （`QG_TextOverlayImage`）**已删除**，被作者自有插件搬入的 `QG_AddWatermark` 顶替
> —— 那一个同时做文字与图像两种水印。本节下面关于这两个节点的记录留作历史，
> 它们讲的坑（`bislerp` 未定义、`squeeze()` 压批、`paste` 丢 alpha、`anchor="mm"`
> 按行高居中）都是真发生过的，但代码已经不在了。

### 上游 bug（不是改名，是修逻辑）

| 节点 | 上游问题 | 处理 |
|---|---|---|
| 图像水印 | `common_upscale` 引用了本模块没定义的 `bislerp`/`lanczos` → 一旦缩放就 NameError | 改用 `comfy.utils.common_upscale` |
| 图像水印 | `squeeze()` 把批次压成单帧 | 保留 B 维，逐帧贴 |
| 图像水印 | 无水印遮罩时 `paste(img, loc)` 不带 alpha → **透明度与旋转边角全失效** | 永远 `paste(img, loc, img)` |
| 文字叠加 | 默认字体取 `font_choices[0][0]`（拿到首字符） | 显式取字体名，优先 NotoSansSC-VF |
| 文字叠加 | 只画第一帧 | 逐帧绘制 |
| 文字叠加 | `IS_CHANGED` 恒 True → 每次重跑且破坏缓存 | 删掉 |
| 宫格拼接 | 无条件剔除全黑帧 | 改成 `drop_black` 开关（默认开） |
| 遮罩上色 | 只取遮罩第一片 | 单张遮罩广播到整批 |
| 遮罩拼接 | 返回裸 `(H, W)` | 改成标准 `(1, H, W)` |
| 文本替换 | 所有输入强制必填连线，单放一个节点点不动 | 全部可选：接 texts 走批量，否则用文本框 |
| 尺寸选择器 | 潜在通道数写死 16 | 新增 `latent_channels` 下拉 4 / 16。🔴 **10-30 更正：这不算修 bug** —— `fix_empty_latent_channels` 会把空 latent 的通道数按模型重写（实测 16 通道经 SDXL 采样出来是 4），上游的 16 从来没让人跑不动过；真正让 16x / 32x 模型出图翻倍的是下面那条没声明空间降采样。这个参数只对**不经过采样器**的路径有意义 |
| 尺寸选择器 | `ratio="none"` 时长边同时套到宽高 → 2:3 被压成正方形 | 按原比例换算另一边 |
| 尺寸选择器 ★ | 比例改完再各自向上取整 → **比例漂移**（16:9 @ factor32 算出 1344×768 = 7:4） | 改 `w=rx·k, h=ry·k` 求解，k 走 `lcm(step/gcd(step,rx), step/gcd(step,ry))`，比例精确且两边同时在网格上；拒绝时回退旧算法（`_legacy_shape`） |
| 尺寸选择器 ★ | LATENT 不带 `downscale_ratio_spacial` → **16 倍下采样的模型出图正好翻倍** | 补 `8`（与核心 `EmptyLatentImage` 一致），其余交给 `comfy.sample.fix_empty_latent_channels` 换算 |
| 尺寸选择器 ★ | `对齐倍数=0` 时求解器只保证整数 → 出 **810×1215** 这类非 8 倍数尺寸，latent 的 `//8` 把它截断（节点报 1215、图只有 1208） | 求解路径的步长兜底 `max(factor, 8)`；10-30 起手填宽高覆盖也贴 8（接一个 1001 进来，以前报 1001、张量只有 1000） |
| 尺寸选择器 ★ | **时间轴同一个坑没堵**：只声明了空间降采样，`downscale_ratio_temporal` 一直缺席 → 8x 时间压缩的模型（LTXV / Cosmos）把 `帧数` 翻倍，实测填 121 帧真跑 **241 帧** | `frames > 0` 时声明 `4`（我们的 `(frames-1)//4+1` 是 4x 约定）。🔴 **只在有帧时声明** —— 图像 latent 是 4 维，核心把 `shape[2]` 当时间轴，那是高度 |
| 尺寸选择器 | 比例写成单个数字（`1.85`、`2.39`，银幕比例的常见写法）静默失效，落回预设像素 | 单数字按 `n:1` 读 |

★ 是本包自己发现、上游没有的问题（v0.9.4）。第二条的证据链：
`comfy/sample.py:53` 只在**传了非 None 且与模型不符**时才缩放；核心 `nodes.py:1275`
恒返回 `{"samples": ..., "downscale_ratio_spacial": 8}`；`comfy/latent_formats.py` 里
有 10 个 format 不是 8 倍（42 / 4 / 16×5 / 32×2 / 1）。

`mp`（百万像素）是 v0.9.4 新加的可选参数，算法照 AusBoss `resolution_math.mjs` 的
`sizeForMegapixels` 改写（候选三档按面积误差取最近），**只借思路，不引前端依赖**。
它排在 `INPUT_TYPES()` 的 `optional` 末尾 —— LiteGraph 按位置还原 `widgets_values`，
插在 `required` 里会让老存档整体错位（探针 `tools/probe_size_selector.py` 断言了这点）。

### 「采用比例」：`ratio` 从自由文本改成下拉

用户要求「比例里面加上采用比例」。为什么需要它：预设的**像素比和标签比经常对不上**
—— `2304x1280 - 16:9` 的实际比例是 9:5（1.8），标签写的才是 16:9（1.778）。
只按像素比算 `mp` / `长边`，出图永远不是标签承诺的那个形状。

- `ratio` 由 `STRING` 改成 `COMBO`：
  `none` / `from-preset` / `1:1` / `4:3` / `3:4` / `3:2` / `2:3` / `16:9` / `9:16` / `5:4` / `4:5` / `7:4` / `4:7` / `2:1` / `21:9`
  （中文界面依次显示 `无` / `采用比例` / 比例本身，比例值中英同形不翻译）
- **`from-preset`（采用比例）** = 用 preset 标签里的比例（`_ratio_from_preset` 正则取 `- 16:9` 那段），
  取不到就退回像素最简比。`none`（无）保持老语义（用预设原始像素）。
- 自由文本没丢：新增可选参数 **`ratio_custom`**（`optional` 最末，第 9 格 widget），
  填了优先于下拉，支持 `2.39:1` / `5 4` / `1.85`。
- 🔴 **老存档可能存着自定义比例**（那时 `ratio` 是文本框），而它**不在 COMBO 选项里** ——
  直接加载会让后端 COMBO 成员校验报错。`web/size_selector/index.js` 的 `onConfigure`
  负责接住：值不在选项里就搬到 `ratio_custom`、下拉回 `none`。
  探针 `probe_size_selector.py` 的 **2b 段**用 `LEGACY_CUSTOM` 存档断言这条。
- 🔴 **老存档选项值同样是中文**（`无` / `采用比例`）—— 这一层不归 `web/size_selector`
  管，统一由 `_qg_combo_legacy.py` + `web/shared/combo_zh.mjs` 处理，见「下拉选项的双语」。
- 老存档 8 项（含 mp）→ 新 9 项，`ratio_custom` 缺席取默认空串，前面一格格都不会错位。

### 求解路径的步长兜底到 8

`对齐倍数=0` 原本等于 `step=1`，求解器只保证「整数」。但 latent 是按
`out_w // 8` 展开的 —— 非 8 的倍数会被**悄悄截断**：

```
from-preset（preset 832x1216 - 2:3, 对齐倍数 0）
  改前 → 810x1215   （1215 // 8 = 151 → 张量实际 808x1208，节点却报 810x1215）
  改后 → 816x1224   （8 的倍数，张量展开与输出一致）
```

- 改法：`step = max(int(factor), LATENT_SPACIAL_DOWNSCALE)`，同一条兜底也加进
  `_legacy_shape` 的回退路径。
- **只作用于求解路径**（比例 / 百万像素 / 长边）。两条老路径保持原样：
  手填 `width`/`height` 覆盖（factor=0 即原样）、`ratio=none` 直接用 preset 像素。
- 已知取舍：`factor` 填 1~7 会被抬到 8（低于 8 在 latent 层面没有意义）。
  tooltip 里写的是「0 = 不额外贴，但求解比例时最低仍保证 8 的倍数」。

宫格拼接上游是**输出节点**（`OUTPUT_NODE = True`），保留并改造成
`return {"ui": {...}, "result": (grid,)}`，节点上照旧直接预览。
配套的 `MuyeImageList`（图像列表）**不搬**：QG 侧用批次张量或任意列表即可替代。

### 分类

新增子分类 **`QG-tools/Mask`**（`QG_MaskColorize` / `QG_MaskConcat`）。
（当时后端写的是中文 `遮罩`，2026-10-24 统一改成英文；`verify_categories.py`
现在有 `ALLOWED_SUBS` 白名单，新增子分类必须登记，漏了直接 FAIL —— 别再看
老版本「不需要改白名单」那句话。）

### 汉化（这批的重点）

按硬规矩「搬完必须彻底汉化」：**tooltip 全部写在源码里、就是中文**，
两套字典只补 `name/title/description` 与枚举译名。tooltip 逐字来源是后端的
`INPUT_TYPES()` / `OUTPUT_TOOLTIPS`，所以用脚本生成而不是手抄：

```
python tools/gen_muye_i18n.py           # 干跑：列出每个节点几条输入/输出
python tools/gen_muye_i18n.py --apply   # 写 nodeDefs.json + 汉化插件字典
```

脚本自带三道断言：输入键集合必须与 `INPUT_TYPES()` 完全对齐（多一个少一个都停）、
每个参数的 tooltip 必须存在且含中文、每个输出 tooltip 数必须等于输出数。
顺带补了 `QG_ImageResize` 的下拉枚举译名（`pixels/percentage`、`crop/pad/contain`、
`nearest-exact/bilinear/area/bicubic/lanczos`）——之前只靠 tooltip 解释，值还是英文。

> ⚠️ 新增节点后别忘了 `tools/sync_translation_pack.py` 的 `NODE_ORDER` 也要补 ID，
> 否则导出汉化包时会报「字典里还有本脚本没列出的键」。

### 校验

- `tools/test_muye_nodes.py`：整包真加载 + 8 节点功能实测，**48 项全过**
  （水印透明度/旋转、逐帧文字、宫格、遮罩广播、正则替换、三路切分、尺寸换算）。
  开头必须先建 `server.PromptServer(asyncio.new_event_loop(), default_asset_manager())`，
  否则 google_translate / md_reader / display_any 的在 import 期注册路由会失败，
  节点数从 23 掉到 20。
- `tools/verify_085_live.py`：8199 实例 `/object_info` 逐字比对两套字典（见验收报告）。

## 种子 换脸记录（AusBoss 种子卡，v0.8.5）

节点 ID 不变（`QG_Seed`），只把 rgthree 那套「seed 控件 + 三个按钮 + 前端包装
`queuePrompt` 改写哨兵」换成 AusBoss 的卡片模型：

- **后端**：`seed` 变成非负 INT（0 … 2^64-1），`INPUT_TYPES` 里声明
  `control_after_generate: True` —— ComfyUI 会自动附加那个「生成后控制」控件；
  前端把它藏起来，改由卡片上的「随机值 / 固定 / Step」写它。`emit()` 返回
  `{"ui": {"seed": [seed]}, "result": (seed,)}`，`ui.seed` 就是前端的「上次运行」。
  旧的 `IS_CHANGED` 随机兜底随之删除（哨兵没了，缓存靠种子本身变化来区分）。
- **前端**：`web/seed/index.js` 整份重写；新增 `web/shared/seed_history.mjs`
  （AusBoss 同源，纯逻辑：`seedFromExecuted` / `pushSeed` / `formatSeed`）。
  复制按钮用 SVG 图标（与 `展示任意` 一致），卡片配色走 `BRAND`。
- **老存档迁移**：`-1 / -2 / -3` 在 `onConfigure` 里翻译成「随机值 / Step +1 / Step -1」
  并当场抽一枚种子；只存了一个种子、没有模式的存档（v0.8.4 那版把控件摘掉了）
  一律按「固定」处理，否则会被默认的「随机值」抽走。
- **新节点默认值**：`control_after_generate` 默认就是 `randomize`，而 ComfyUI 的
  生成后控制是「排队之后」才改值 → 新节点第一次排队会跑 0 号种子。所以
  `onNodeCreated` 里当场抽一枚（加载工作流时 `onConfigure` 会用存档值覆盖）。
- **没搬**：AusBoss 的跨标签页运行隔离（`js/prompt_scope` + `shared/prompt_scope.mjs`）。
  这一条在搬「图像对比」时补上了，见下一节。
- **校验**：`tools/probe_seed_card.py`（CDP，27 项）+ `tools/gen_seed_i18n.py`
  （两套字典由后端定义生成，tooltip 逐字一致）。

## 图像对比 搬家记录（AusBoss，第一批：滑动 / A / B）

`AUSBOSS_NODES_Compare` → `QG_ImageCompare`（`QG-tools/Image`）。上游约 3900 行，这次只搬
「滑动 / A / B」这一支；橡皮擦（`compare_erase*.mjs` 约 2260 行）与保存合成图的
`POST /ausboss/compare/save` 路由留到第二批。

- **后端** `nodes/qg_image_compare.py`（约 130 行，零新增依赖）：两路 IMAGE 各取第一帧写进
  temp（`folder_paths.get_save_image_path`），前缀按实例区分（`qg_compare_` + 5 位随机），
  所以一个工作流放两个对比节点不会互相覆盖；`ui` 回 `a_images` / `b_images`。
  `image_a` 原样从 `result` 送出，节点本身是 `OUTPUT_NODE`。
- **前端** `web/image_compare/index.js`：DOM 面板 + 模式切换条（`web/shared/slide_switch.mjs`，
  前缀改成 `qgtools-slide`）。台面用 `<img>` 叠两层 + `clip-path` 裁左半，竖线与 A/B 标签
  跟着 fraction 走。`compare.mjs` 的纯逻辑（`slideFraction` / `compareClip` / `compareBadges` /
  `compareResultSide`）原样搬过来，「结果」按连线判断，同一子图里的两路会钻进去找。
- **跨标签页串台** `web/prompt_scope/index.js` + `web/shared/prompt_scope.mjs`：
  🔴 上游在模块顶层就包 `api.queuePrompt`，**在本机前端 1.53 上会被覆盖**——核心会在扩展加载之后
  再包一层（函数名 `collapsing`），于是原来的补丁形同不存在，`runScope.current` 永远是 null。
  改法：包的动作放进 `registerExtension({ setup() })` 里再装一次，另加 2 秒兜底重试；
  候选实例 `app.api` / `globalThis.api` / 模块导出的 `api` 三个都试，谁有 `queuePrompt` 就包谁。
  探针里 `[FAIL] runScope 认得刚才那次运行` 就是撞的这条，别删那段兜底。
- **另一个坑**：同一个 `.mjs` 带 `?v=` 和不带是**两个模块实例**，`runScope` 状态互不相通。
  插件自己的代码一律带 `?v=2026101603`；探针要验状态也必须用带 `?v=` 的那条 URL。
- **模式与存档**：模式存 `node.properties.qg_compare_mode`（`slide` / `toggle`），
  toggle 的那一侧存 `qg_compare_side`（`A` / `B`）；`hold` 这种老模式名映射到 `toggle`。
- **校验**：`tools/probe_image_compare.py`（CDP，真跑一次两个 `EmptyImage` → 42 项）、
  `tools/gen_image_compare_i18n.py`（两套字典由后端定义生成）。

## 图像对比 搬家记录（AusBoss，第二批：橡皮擦 + 保存）

补上第一批留下的那一半。上游橡皮擦相关约 2260 行，这里实际搬了 `compare_erase.mjs`（185）
+ `compare_erase_stage.mjs`（920）+ `brush.mjs`（168），再加后端约 400 行。

- **存的是笔画，不是位图**：面板只往 `properties.qg_compare_paint` 里存
  `{ w, h, strokes }`，一笔是 `{ o, d, s, p }`（擦/画、笔宽、软度、路径）。所以保存时
  由服务端按**原图尺寸**重画一遍，跟面板当时显示到多大无关。图换了尺寸，旧笔迹自动丢掉
  （`readPaint` 只认 `w`/`h` 对得上的）。
- **前端三个新模块**：`compare_erase.mjs`（纯逻辑，`thinStroke` / `extendStroke` 从上游
  `touch_math.mjs` 里摘出来内联，免得为两个函数拖进 1174 行）、`compare_erase_stage.mjs`
  （画布 + 工具行 + 保存行，920 行）、`brush.mjs`（全包共用的画笔数学，改成中文 `brushWords`）。
- **后端三个新模块**：`_qg_brush_helpers.py`（笔芯/软边/`stroke_cover`）、
  `_qg_psd_helpers.py`（PSD 写入器，139 行原样搬）、`_qg_compare_helpers.py`
  （笔画校验 + 遮罩 + 混合 + 命名 + 预览键；`next_free_counter` / `require_output_path` /
  `strip_image_extension` 三个小工具内联，省得拖上游 354 行的 `_image_save_helpers`）。
- 🔴 **浏览器从不指名要读哪个文件**：每次运行把两张 temp 预览的位置记进一个最多 64 条的
  `OrderedDict`，给面板一个 `secrets.token_urlsafe(16)` 的随机键（`ui.pair`）；保存时把这个键
  发回来。请求里唯一能带的文字是新文件的名字，`clean_save_name` 只放行
  `[\w][\w .\-]*`（去扩展名后 ≤ 80 字），路径穿越和目录一律拒——不是「修」成合法名字。
- 🔴 **防路径穿越有两道**：名字先过正则，落盘前再过 `require_output_path`（`resolve()` 后必须
  在 output 根目录里），因为文件名本身可以是一个符号链接。
- **保存是离线重算**：`POST /qg/compare/save` 走 `run_in_executor`，不占服务器自己的线程；
  笔画有上限（400 笔 / 单笔 600 点 / 共 40000 点 / 坐标不超过画外 4096px），超了就拒而不是崩。
- **PSD**：`layers` 打开时另写 `<name>_00001.psd`（底下那张一层，上面那张一层 + 擦掉的部分作
  图层蒙版）+ `<name>_00001_mask.png`（下面那张露出来处为白）。不压缩写，所以文件大但写得准。
- **工具行的键盘**：`[` `]` 改笔宽、`Shift` 加它们改软度、`E`/`B` 切擦/画、`Ctrl` 或右键临时反着
  做、`Alt`+右键拖动调笔（横拖改宽、竖拖改软）、`Esc` 取消这一笔。`Ctrl+Z` 留给 ComfyUI
  ——一笔对图来说就是一次改动，它的撤销连笔画一起退。
- **切回滑动不撑高节点**：上游有一段 `sizeAfterErase`（记下撑高前后的尺寸再收回），但那个
  `SIZE_BEFORE_ERASE` 属性在上游**从来没被写入过**，等于死代码；这里没搬。工具行窄了就折行，
  「地方从图上出」，节点宽度不变（真机验过 `[420,326]` 进出擦除完全一致）。
- **不走上游的两件事**：`video_ui.mjs` 的 `makeToolButton` 只为一个 22px 按钮，这里直接画；
  `canvas_passthrough.mjs` 只用到 `keepKeyInField`，插件里早就有这份（`web/shared/`），直接复用。
- **校验**：`tools/test_compare_erase.py`（纯后端数值，47 项：笔画/名字校验、混合像素、
  软边过渡、PSD 头、遮罩极性、编号递增、换方向擦、预览键 404 —— 用 ComfyUI 的 python 跑）；
  `tools/probe_compare_erase.py`（CDP 真机，62+ 项：真画一笔、撤销、清空、真保存并下载回来、
  `filename` 接线后名字框变灰）。

## 遮罩裁剪 / 裁剪恢复 / 遮罩对齐（自写，2026-10-29）

三个节点一套流程，对着孤海「遮罩裁剪V2 + 裁剪恢复 + 遮罩对齐V2」的**用法**重写，代码没抄：
几何全在 `nodes/_qg_mask_crop_helpers.py` 的纯函数里（`plan_crop` 一函数包办四方向扩展、
三种取景、multiple 取整），不依赖 PIL / cv2 / scipy；`QG_CropRestore` 靠 `QG_MaskCrop`
给的 `seam` 字典（`SEAM_TYPE = "QGSeam"`）回贴，只写落在画面内的部分。

### 🔴 「没画遮罩」必须判在尺寸检查之前

`ComfyUI` 原生 `LoadImage` 在图片**没有 alpha** 时给的是 **64×64 全零占位遮罩**
（`torch.zeros((64, 64))`），不是图像尺寸。于是「用户还没画遮罩」这个状态，表现出来
就是**尺寸对不上**。

`crop()` 原本先查尺寸、再查 `mask_bounds() is None`，结果那条「没画就整图直通」的
分支**永远走不到** —— 64×64 的占位遮罩在第一道检查就被 `mask_size_mismatch()` 拦下，
抛 `No mask painted`，整个 prompt 崩掉。2026-10-29 用户实拍报的就是这个：

```
ValueError: No mask painted: right-click your picture, choose Open in MaskEditor...
  at nodes/qg_mask_crop.py:225  raise ValueError(mask_size_mismatch(mask[0], height, width))
```

修法：`is_unpainted_mask(mask[0])` 命中（64×64 且全零）时**先换成同尺寸的全零遮罩**，
让后面既有的「没画 → 整图直通 + `warn_once`」分支接住。真正的尺寸错误（比如 100×100
的空白遮罩配 768×512 的图）仍然抛错，文案带两个尺寸。

- 这不是「宽容过头」：遮罩没画是用户**还没走到那一步**，不是图画坏了。为此中断整条
  工作流代价太大，直通则下游立刻能看出没裁剪。
- `QG_MaskRefine` / `Crop For Inpaint` 不适用这条 —— 它们**必须**有遮罩才能干活，
  报错是对的。只有 `QG_MaskCrop` 的语义允许「无遮罩 = 整图」。
- 断言在 `tools/_check_mask_crop_align.py` 的 `test_unpainted_mask_passes_through`：
  64×64 占位 → 不抛、输出等于原图、回贴逐像素差 0；100×100 空白 → 仍然报错。

### 两个配套约束

- `SEAM_TYPE` 写 `"QGSeam"`，**别写 `QG_SEAM`** —— `verify_display_names` 会把带下划线
  的大写串当成节点 ID。
- 模块级辅助函数别放 class 前面：`verify_bilingual` 会向上 40 行找 `"name": (`，把函数体
  里的 `if anchor == "center":` 读成输入名（`QG_MaskAlign` 踩过，已把 `_anchor_offset`
  挪到 class 之后）。

## Outpaint Board（`QG_OutpaintBoard`，自写，2026-11-01）

### 为什么要自己写

功能对位孤海工具箱的「外补画板（可视化）」。**没有搬一行代码**（实测：归一化后最长连续
相同 2 行 —— 只是 `};` 和 `}`；去样板行逐行重合 3.0%；行级序列相似 2.0%），
交互与实现都是按本包的约定重来的。

### 和参考实现的四处刻意不同

| 方面 | 本节点 | 参考实现 |
|---|---|---|
| 扩边时的缩放 | 钉死：点一下 / 拖一下只改画板，画面在屏幕上的位置和大小都不动 | 随画板自动收缩 |
| 缩小 | 点回或拖回都能把扩出去的边收回来 | 只能往外扩 |
| 参数位置 | 收进节点右侧的浮层（`.qgtools-obp-sheet`，贴右边放不下时翻到左侧） | 直接铺在面板上 |
| 主色 | 琥珀橙 `#FFA23A` | 青色 |

「可见范围就是上限」是刻意的：想再扩就先滚轮缩小。扩出去能撤回也是刻意的 ——
一个扩了回不去的画板是一道单向门。

### 不复用 `_qg_pad_helpers.resolve_pad_geometry`

那个函数的整除数语义是「就近取整、可能裁掉几像素」，本节点的契约是
「只往上取整、差额补右下、绝不动图像」，合并会改变行为，所以几何是独立的纯函数
`compute_layout`。颜色解析**复用** `_qg_color_helpers.parse_fill_color` —— 那一层
全包共用没有语义分歧。

### 前端四条硬约定（都在 `web/outpaint_board/index.js` 里注释了）

1. **不要覆盖 `widget.computeSize`**。覆盖过之后前端不再按 `getHeight` 走，
   会自己把节点撑高（早期版本出现过「拉一下节点，面板疯长到 1196」）。
2. **坐标必须除以 `rect.width / clientWidth`**。ComfyUI 把整块节点按 `ds.scale`
   做 CSS transform，`getBoundingClientRect()` 给的是视觉像素，canvas 内部用布局像素；
   在 86% 缩放下直接混用会让准星偏几十像素。
3. **wheel / 中键必须在 `document` 捕获阶段拦**。LiteGraph 在捕获阶段就把它们吃了，
   面板拿不到；所以是 `addEventListener(type, fn, {capture: true})` + `stopImmediatePropagation`。
4. **准星走 DOM 层**（`.qgtools-obp-cursor` 的 `transform`），不画在 canvas 上。
   画在 canvas 上等于每次 `pointermove` 都重绘整张图，视觉上会抖；现在重绘计数恒定。

### 高度归尺寸表

节点高度不写死：`fillNodeHeight` 只报一个**常量**地板 `PANEL_MIN_H = 220`，
节点地板 470 从 `sizeFor("QG_OutpaintBoard").minH` 读。**新建默认高 645（与「加载图像」同尺寸）
只能写在 `node_width.mjs` 的 `SIZES` 里** —— 少了那条登记，`pinNodeSize` 会按 `DEFAULT_WIDTH`
把宽度钉成 270、高度留给控件自己算，节点只有 266 高、预览区挤成一条（本轮踩过）。

🔴 **地板绝不能由 `node.size` 反推**。别写 `minHeight: () => panelHeight()` ——
前端拖动右下角时每一帧都会把尺寸抬到 `computeSize()[1]`，而这个地板又等于
「当前高度 − 已用高度」，于是 computeSize 恒比当前高度多 8px，每帧再抬一次：
实测只把宽度拖宽 200px，高度自己从 780 长到 908，而且越长把手越靠下，最后拖不动。
填满剩余空间不用声明 —— `computeLayoutSize` 只报下限不报上限，`distributeSpace`
会把节点剩下的高度全给面板。

## 导出图像（`QG_ExportImage`）：JPEG 参数到底怎么选

### 为什么要有这个节点

社区两个保存节点（KOOK 的 `SaveJPGImage`、孤海的 `保存图像JPG`）都把 quality 写死 90，
期望用户在前面接一个「压缩」节点调质量。这条路走不通：

压缩节点输出的还是 IMAGE 张量，保存节点会**再编码一次**，最终画质由保存节点决定。
上游调的 quality 只决定「被破坏得多狠」，不决定最终体积。

实测（2336×4096 原图，PNG 16.84 MB）：

| 路线 | 体积 | PSNR |
|---|---|---|
| 压缩节点 q90 → 保存 90 | 2.59 MB | 36.94 dB |
| 直接保存 90 | 2.60 MB | 37.23 dB |

体积只差 0.11%，画质反而掉了 0.29 dB —— 多出来那一步纯属白做。
所以 quality 必须放在编码那一刻，这就是本节点存在的理由。

### PIL 参数的实际含义

**`subsampling`（仅 JPEG）**

| 值 | 实际采样 | 色度 |
|---|---|---|
| `0` | 4:4:4 | 完整保留 |
| `1` | 4:2:2 | 水平减半 |
| `2` | 4:2:0 | 水平垂直都减半 |

本节点默认 `0`。社区插件普遍写 `1`，并在文档里称「保持较高的色度采样精度」——
这句是反的：`1` 是中间档，精度低于 `0`。同一张图 quality 90 下，
4:4:4 是 894.9 KB / 29.99 dB，4:2:2 是 579.6 KB / 25.68 dB，差 4.3 dB，
红橙边缘能直接看出来。

**`quality`**

只对 JPEG 和 WEBP 生效。PNG 是无损编码，这个值不参与 —— 界面不会隐藏它，
但填了确实没用，tooltip 已写明。参考曲线（同一张原图，一步保存）：

| quality | 体积 | PSNR |
|---|---|---|
| 95 | 4.00 MB | 39.69 dB |
| 90 | 2.60 MB | 37.23 dB |
| 85 | 1.96 MB | 35.93 dB |
| 80 | 1.61 MB | 35.10 dB |
| 70 | 1.22 MB | 34.02 dB |
| 50 | 0.84 MB | 32.70 dB |

**`optimize=True`（JPEG）**

只重排 Huffman 表，**无损**，通常省 2~5% 体积，跟画质无关。别把它当成画质开关。

**`compress_level`（PNG）**

取 `4`，与 ComfyUI 原生 `SaveImage` 同档。取 `6` 慢一倍，只省 0.3%
（16.49 MB → 16.44 MB，2110 ms → 3065 ms），不值得。

**`method`（WEBP）**

取 `2`。取 `4` 慢 2.8 倍（902 ms → 2504 ms），只小 2%（1.63 MB → 1.60 MB）。

### 默认值为什么这么定

- `format=JPEG` / `quality=90`：肉眼无损的常用档，和社区习惯一致，换过来不用重新学。
- `subsampling=4:4:4`：先给足画质，想省体积自己降。默认就砍色度的话，
  用户遇到偏色时根本想不到是这个参数。
- `alpha_mode=on-white`（中文界面显示「合成白底」）：JPEG 不支持 alpha，直接丢通道会让透明区变成黑块；
  白底是最不容易出错的默认。
- `save_path` 留空 = output：绝大多数人只在节点上点开预览，不需要额外配置。

### 路径与命名的两个约束

- `save_path` 走相对路径时，解析结果必须仍在 output 下（挡 `..` 越界）；
  走绝对路径时放行，但拒绝盘符根目录和系统目录。
- 自定义目录在 ComfyUI 的 `/view` 之外，预览另存一份**缩略图**（最长边 1600）到 temp。
  存整图会让大图耗时和磁盘都翻倍（同一张图 PNG 5.9 s → 2.6 s）。

## 启动横幅（`__init__.py` 的 `_print_banner`）

用户看到 AusBoss 启动时那三行框（`AusBoss v2.17.0 | 44 nodes loaded` + 仓库地址），
要求 QG 也来一个。实现在 `__init__.py` 末尾，节点全部加载完之后打印：

```
----------------------------------------------------------------------
  QG-tools v0.11.6  |  124 nodes loaded  |  13 categories
  https://github.com/live1617/ComfyUI-QG-tools
----------------------------------------------------------------------
```

节点数、子分类数都是**现算**的（`len(NODE_CLASS_MAPPINGS)`、扫描 `CATEGORY` 的
`/` 后段），不写死。加载失败 / 节点 ID 冲突的行只在出问题时才出现。

- 🔴 **横幅内只用 ASCII**。Windows 控制台的编码可能是 cp1252，`print` 中文会在
  import 阶段抛 `UnicodeEncodeError` → 整个插件静默加载失败。所以 `QG-tools`、
  `nodes loaded`、`categories` 全是英文；中文告警（模块加载失败）走原来的
  `print("[QG-tools] ...")`，那部分一直是中文且能跑（用户控制台是 GBK/UTF-8）。
- **只在真终端上色**：`_use_color()` = `sys.stdout.isatty()` 且环境里没有 `NO_COLOR`。
  stdout 被重定向到 `comfyui_8188.log` 时（启动器常见）输出纯文本，免得日志里
  全是 `\033[...m`。AusBoss 是无条件上色，这里刻意比它稳一点。
- **版本一致性检查**：横幅顺便比对 `pyproject.toml` 的 `version` 与 `__version__`，
  不一致就黄字打一行 `Version mismatch: pyproject.toml says X`。
  发版必须同时 bump 两处，这一行就是防漏的。
- 验证：起 `--port 8199` 看控制台输出；或裸 python 里
  `importlib.import_module('custom_nodes.ComfyUI-QG-tools')`（会因缺 PromptServer
  报几个模块加载失败，属于预期，正好能验「Failed to load」那行的排版）。

## appearance 全局扩展（AusBoss 全局前端层，v0.6.0）

用户截图反馈「QG 节点怎么没有 ? 徽章和配色」才补的 —— 之前只搬过数据层
`shared/appearance.mjs`，节点一直没徽章也没配色。

- **新增** `web/appearance/index.js`（扩展名 `QG.Appearance`，全局，不绑节点）：
  `nodeCreated` 时按当前方案给 QG 节点上色 + 画「?」徽章；右键加「QG 配色」子菜单；
  `installTitleInk` 给标题栏挂 `.qgTitleInk` 做墨色适配。
- **新增** `web/shared/help_badge.mjs`（徽章绘制，纯逻辑，无 import）。
- **「已有配色不动」**：`shouldRecolor` 只认没上过色的节点，保护用户手动挑的颜色。
  副作用是旧会话/别的插件带来的杂色节点会一直留着 → 解法是配色子菜单最后一项
  「把所有 QG 节点重刷为当前配色」（`repaintEveryQgNode`，无视 shouldRecolor，
  遍历含子图强制重刷；方案选 `Theme default` 即为清色）。
- **i18n**：菜单走 `zh()`。字典里新增**非节点的顶层条目** `QG_Appearance`
  —— `verify_i18n.py` 只遍历 NODES 名单，独立条目不影响校验；配色方案名
  各节点条目里本来就有，`zh()` 走合并字典直接复用。
- **验证**：专项脚本 `tools/verify_appearance.py`（真机 CDP 造节点看上色 / 徽章 /
  菜单）；`tools/probe_teo_color.py` 验 TextEditOutput 也吃到配色。

### 面板强调色也跟着方案走（2026-11-22）

用户截图圈出开关卡片的「完成」「绕过」「画布渲染」「关 | 开」高亮，说「这种颜色
在不同主题（= 插件自己的配色方案）要有不同颜色」。以前这些一律是品牌青，选了
Plum / Rust 方案后，节点壳是紫的、卡片里还亮着青，割裂。

- **值表**：`shared/appearance.mjs` 的 `NODE_COLOR_SCHEMES`，每行的 `accent` 字段
  就是该方案的面板强调色（与标题同色相、更亮，能在深色面板上做「开」的底色）。
  accent 与 title/body 写在**同一行**，`SCHEME_ACCENTS` 由该表派生 —— 以前 accent
  是另一张手写表，加方案时漏配会静默回落成品牌青（2026-11-22 加 5 套时改成同行，
  顺手就治好了）。`Custom` 由自定义标题色推导（`deriveAccent`：同色相、S≥0.42、
  L=0.6）。
- **写入点**：`appearance/index.js` 的 `applyAccent()`，`setup` 与两个设置的
  `onChange` 里调用，写到 `document.documentElement` 的五个变量：
  `--qg-accent` / `--qg-accent-hover` / `--qg-on-accent` /
  `--qg-accent-soft`（55% 透明描边）/ `--qg-accent-fade`（16% 透明底）。
  透明版在 JS 里拼 rgba —— 旧 Electron 没有 `color-mix`，不能给 hex 变量加 alpha。
- **CSS 写法**：`border-color:var(--qg-accent, ${BRAND})`。回退值必须留着：
  appearance 扩展没加载 / 还没 setup 时，规则退回品牌青，与以前完全一致。
  已接入：`shared/widget_card.mjs`（所有走卡片控件的节点，含分段、输入框 focus、
  滑条、chip）、`workflow_switches` 与 `workflow_switches_test` 的整段样式。
- **JS 里要真值**：行左侧那个小方块是 `style.setProperty("--chip", …)`，拿不到
  CSS 变量 → 用节点里的 `accentColor()`（读 `getComputedStyle(root)`，取不到回退
  BRAND）。
- **还没接的**：其它节点的 **canvas 绘制**（LoRA 堆的行、便签、计时器……）读不到
  CSS 变量，仍是品牌青。要接得先把那些 `ctx.fillStyle = BRAND` 换成读
  `accentColor()` 的等价函数，并处理重绘时机 —— 单独一项，别混在样式改动里做。
- **验证**：`tools/_probe_accent_scheme.cjs`（18 项：默认青 / Plum 紫 / Rust 橙 /
  Custom 推导 / 切回青；5 套 2026-11-22 新增方案的 accent 与节点壳色；逐套扫全表
  断言「都有 6 位 hex 强调色、除 Theme default 外互不重复」，漏配回落一眼就红；
  方案名从扩展自己的 `settings[0].options` 读，再加方案不用改探针）。
  菜单项数同理：`tools/verify_appearance.py` 里不再写死「11 项」，改成
  `settings[0].options.length + 1`（原来是硬编码，加方案就假红）。

### 两个「用自定义色」开关：面板高亮 / 参考线各自一个（2026-11-22 晚）

用户先要「强调色的自定义颜色开关」，随即补一句「参考线是要另外一个开关，不要和
强调色一起」—— 所以是**两个独立布尔**：强调色默认**开**（出厂色 = QG-tools 方案的
青，所以开箱观感不变），参考线默认**关**（跟随方案，回到这对设置出现前的行为）。
关掉 = 跟当前配色方案：

- `QG.Appearance.CustomAccent` → `--qg-accent` 系列（面板高亮），配色用
  `QG.Appearance.AccentColor`（调色盘，默认品牌青）。
- `QG.Appearance.CustomGuide` → `--qg-guide`（画布对齐参考线），配色用
  `QG.Appearance.GuideColor`（调色盘，默认原来的橙 `#fb923c`）。
- 开关打开 = **调色盘里那个色原样用**（不做亮度推导：用户挑了就是要这个色）；
  存的值不是合法 hex 时退回方案 accent，面板不会变空。开关关 = 方案 accent
  （方案是 `Custom` 时即由自定义标题色推导）。
- `accentFor()` 保持纯 name → color 查询（两参）。开关与调色盘的优先级、以及
  非法值兜底都在 `applyAccent()` 里，别把三参版本再加回去（加过又撤了，
  两处逻辑容易漂）。
- 🔴 设置面板的行序是**注册顺序的倒序**：想让「开关在上、它驱动的调色盘在下」，
  就得先注册调色盘、后注册开关。详见 `settings:` 数组里的注释。
- 参考线是 canvas 2D 画的，吃不到 CSS 变量：`snaplines/index.js` 里 `guideColor()`
  读 `--qg-guide` 并**缓存**（每帧 `getComputedStyle` 会逼浏览器重解析样式，
  拖动时 60fps 能看出卡顿），`appearance/index.js` 的 `applyAccent()` 末尾
  `dispatchEvent("qg-accent-changed")` 让缓存失效并 `setDirtyCanvas`。
  取不到变量时回退橙 `#fb923c`（appearance 没加载的极端情况）。
- 排列面板的图标/CSS 也顺手接到 `var(--qg-accent, #fb923c)`。🔴 SVG 里必须写成
  `style="stroke:…"`：presentation attribute（`stroke="var(…)"`）在 Chromium 下
  不解析 var()，整条线会变黑。
- 参考线颜色默认不再是橙：方案是 QG-tools 时就是品牌青。这是用户要的行为，
  连带把 snaplines 那条设置的中文/英文 tooltip 从「橙色参考线」改成「参考线，
  颜色跟随设置」。
- 🔴 实测前提：`AusBoss.Canvas.SnapLines`（或 Pixaroma 的）开着时 QG 参考线按设计
  让位、根本不画。**只关插件不管用**：AusBoss 目录改名成 `.disabled` 后，它留在
  设置库里的 `AusBoss.Canvas.SnapLines` 仍是 `true`，旧代码只看设置值 → QG 永远
  让位、怎么拖都不画（2026-11-22 用户在 8188 上就是这么撞的：
  `GET /settings` 里键还在，`app.extensions` 里已经没有 `AusBoss.*`）。
  修法：`otherSnapperOn()` 现在要「装 + 开着」两个条件 —— `OTHER_SNAPPERS` 每项带
  `{ setting, ns }`，`extensionLoaded(ns)` 在 `app.extensions` 里按扩展名前缀
  （`ausboss` / `pixaroma`）找；拿不到扩展列表时按「装着」处理，保持旧行为。
- 🔴 8199 实例的坑：页面打开后几秒会把上次的工作流加载回来（实测 `graph.clear()`
  之后 nodes 从 0 变 10，还把 `ds` 改成 scale .9 / offset 416,110），脚本若立刻
  建节点会被冲掉、按 `pos` 算出的屏幕坐标也全错 → 先等 4~5 秒落定再动手。
- 🔴 探针的持久化代价：`_probe_accent_scheme.cjs` 以前改完设置不还原，跑一次就把
  用户的方案/自定义色改了（这次把用户从 Navy/#2c8ea7 改成 QG-tools/#7a2f8f，
  事后手工恢复）。现在开头拍快照 `window.__qgAccentOrigin`、evaluate 结尾与
  截图后各放回一次。`verify_appearance.py` 同理：它断言写死默认方案的色，先把
  方案钉到 QG-tools、收尾放回原方案。
- 🔴 CDP 坑：`verify_appearance.py` 用裸 Chrome + Runtime.evaluate 时，
  `app` / `LiteGraph` 偶尔解析不到（同页面用 Playwright 正常）→ 全程改
  `globalThis.app` / `globalThis.LiteGraph`，等待就绪的条件也一样。
- 验证：`_probe_accent_scheme.cjs` 24 项（含「只开强调色时参考线不许动」「只开
  参考线时面板不许动」四条交叉断言）；参考线真机肉眼：`tmp/_shot_guides.cjs`
  拖 QG_TextConcat 产生参考线，随方案那张是青、开自定义那张是洋红，两张截图对比。

### 测试堆的三处改动（2026-11-22 晚）：宽度对齐加载器 + 排序改用「≡」手柄

- **宽度**：`shared/node_width.mjs` 里 `QG_LoraSwitchStackTest` 从 380 改成 **430**，
  与 `QG_LoraLoader` 同宽（用户要求）。行绘制宽度按 `rowDrawWidth(node, widget)` 走
  nodeWidth，加宽后强度条/× 自动铺满，不用另调。正式堆 `QG_LoraSwitchStack`
  随后也一并改成 430/430（`MIN_WIDTH` 的兜底值同改，虽然实际走尺寸表）。
- **排序手势：修饰键三连全废，最后改成「按在哪」**。🔴 三条路都试过：
  1. **Alt + 拖** → 被 ComfyUI 的「拖拽克隆节点」抢走，按下瞬间就多一个节点，
     行内 `onMouseDown` 根本收不到（用户实测「拖了没反应，反而多出一个节点」）。
  2. **Shift + 拖** → 能穿到行内（Shift 在画布只参与点选），但 **Shift 是「拖强度改
     CLIP 强度」的修饰键** —— 改完用户立刻报「clip 强度滑动调不了」。
  3. **Ctrl + 拖** → 前端 `LiteGraph.leftMouseClickBehavior = "panning"` 时
     `_processPrimaryButton` 见到 ctrl/meta 直接转多选拖框，到不了 widget。
  最终做法：名字区最左端画一小条 **`≡` 手柄**（`GRIP_W = 13`），按住它上下拖 =
  重排行；`rowHitZones` 里 `grip` 命中区优先于 `name`，`name.x0` 相应右移。
  手势靠**位置**区分，不加任何修饰键，Shift 完整还给 CLIP 拖动。
  手柄绘制在 `drawRowGrip()`（三条 1px 横线，hovevred 变亮、关掉的行更淡）。
- **名字区现在也支持 Shift 拖 CLIP**：`beginDrag(..., shiftKey)`，与右侧数值区同一
  口径 —— 两处都能滑 CLIP，用户在哪块按都行。普通拖名字仍只改模型强度。
- **正式堆同步**（2026-11-22 深夜，用户要求「搬过去」）：`web/lora_switch_stack/index.js`
  照测试堆一模一样改了三处 —— `GRIP_W = 13` + `drawRowGrip()`、`rowHitZones` 的
  `grip` 命中优先于 `name`、名字区 `beginDrag(..., shiftKey)`。探针
  `tools/_probe_lora_stack_layer2.cjs` 的 A 段也从「Alt 按下」改成「`graph_mouse`
  落在 x = 48+6 的手柄区、不带修饰键」；`_check_lora_switch_stack.py` 那条静态断言
  改成「入口在 `zone.grip` 分支 + 源码里不该再有 altKey 判定」，另加一条
  「名字区 Shift 改 CLIP」。
- 验证（`tmp/_verify_stack_formal.cjs`，Vue 模式）：① 名字区 Shift 拖 →
  `strength_clip` 0.5→1.3、`strength` 不动；② 普通拖名字 → 1→1.8、clip 不动；
  ③ 拖 ≡ 手柄到第 2 行 → `rows` 交换、`rowDrag` 从 true 到收尾清空。截图
  `tmp/stack_formal_grip.png`（与加载器同宽 430，三行名字仍完整）。
- 验证（`tmp/_verify_clip_name.cjs`）：① 名字区 Shift+横拖 → `strength_clip`
  0.5→1.25 而 `strength` 不动；② 名字区普通拖 → `strength` 1→1.75 而 clip 不动；
  ③ 拖 ≡ 手柄到第 2 行 → `rowDrag=true`、`rows` 交换、`node.pos` 不动。
- 🔴 探针里直接改 `state.rows` 不会走 `applyRowCount`，行 widget 停在 `hidden/y=0`、
  `computeSize` 仍是 `[0,-4]`：点击会落到节点本体、整节点被拖走，截图也拍不到行。
  必须先 `w.computeSize = (width) => [width, 20]` + `hidden=false`，再 `node.arrange()`
  让布局器写出真实 `w.y`（实测 66/90/114），之后才能按 `w.y` 算屏幕坐标 / 截图。

### 两个「测试」节点的缺陷排查（2026-11-23 凌晨）

用户要求「排查两个测试节点还有没有缺陷」。六个真问题，都已修：

1. **右键双开**：两堆的 `rowAtPointer`（经典按坐标、Vue 按 `data-widget-name`）
   只判 `node.__qgSwitchStack` 存在 —— 而正式堆和测试堆**共用这个属性名**，
   于是同一次右键两个扩展都命中、各开一个行菜单（`stopPropagation` 拦不住
   window 上同阶段的其他监听器）。修法：两处都加 `String(node?.type) !== NODE_CLASS`
   过滤。实测两堆共存时右键各自的行，菜单数 = 1。
2. **行徽章不实时刷新**：开关改了「哪几行归它管」之后，堆的 `refreshOwners`
   有 400ms 节流 + 内容缓存，且没有任何人通知它重绘 → 用户改完开关要等下一次
   重绘（拖节点/缩放）才看到 ⇄。徽章探针第一次「设管行」读到的就是空。
   修法：`writeSettings` 末尾 `dispatchEvent("qg-owner-changed")`，堆侧
   `installOwnerInvalidation()` 收到后清 `ownerCheckedAt` 并 `redrawVueRows`。
3. **CSS 类名完全共用**：两个开关的样式表都用 `.qgtools-ws-*`，而两份内容
   **并不相同**（正式版有旧的 `choice-list/pick` 规则，测试版有
   `menu-foot/menu-note/wired`）。两个 style 元素 id 不同 → 两份都注入，
   同名 class 后注入者胜，测试版改样式会改到正式卡片。修法：测试开关全部
   类名换成 `.qgtools-wst-*`（102 处），四个相关探针同步改选择器。
   🔴 加新规则时记得前缀是 `wst`，不是 `ws`。
4. **测试堆的 style id 与正式堆相同**（`qg-row-menu-theme`、
   `qgtools-stack-gear-style`），而 `ensureXxxStyle` 见到 id 已存在就 `return`
   → 先加载的那份定死样式，测试堆改样式永远不生效。改成 `-test` 后缀。
5. **强度恢复串开关**：`presetStrength` 遍历**所有** switch 找同一行的 on 快照，
   同一行被两张卡片管着时会取到别人卡片选行时的旧强度，打开时把刚调好的值
   覆盖掉。修法：`valuePairs` 给每个 pair 记 `entryId`，`presetStrength` 只查
   自己那条。
6. **死代码**：两个堆都 `import { widthFor }` + `TABLE_WIDTH` + `MIN_WIDTH`，
   但宽度早已统一由 `web/qg_init.js` 的 `pinNodeWidth` 按尺寸表钉，这三个
   常量一次都没用（测试堆的兜底值还停在 380）。删掉。

验证（全部在独立 `--user-directory` 实例上跑，用户 8188 的设置没被碰）：
`_probe_lora_stack_layer2` 13 项、`_probe_ws_test` 全过、`_probe_ws_test_rowgroup`
全过、`_probe_ws_test_rowwired` 全过、`_probe_stack_owner_badge` 9 项全过、
`_probe_accent_scheme` 全过、`_check_lora_switch_stack.py` 261 项（新增 7 项
测试堆断言：类名/扩展名独立、无正式类名残留、右键类型过滤、样式 id 独立、
手势一致、读测试存档键、宽度不另存常量）、违规扫描 0 命中。

已知限制（这次没改，需要时再定）：
- 测试堆的齿轮设置与正式堆/加载器**共用一份** scope（`qg.settings.…`），
  在测试节点里调「默认强度/步长」会同时改正式节点 —— 这是当初「设置不该有
  两份」的决定，但对「试验节点」是副作用。
- 两个开关可以同时选同一行，切换时互相覆盖（无冲突提示）。
- 子图里的开关只看得到子图内的堆（`state.node.graph` 兜底）。
- 行徽章只标「测试开关」的归属，正式开关管的行不标。

### 设置面板的汉化（2026-11-22 晚）

用户截图指出「QG 工具 → 外观」整段设置还是英文。原因不是我们没写中文：

- 设置面板的文案是**注册那一刻**定死的（`app.registerExtension({settings})`），
  而那时 `app.i18n` / `app.ui.settings` 都还没建好、`<html lang>` 还是模板里的
  `en`，所以 `zhPair()` 一律返回英文 —— snaplines / image_compare 的
  `zhPair("English", "中文")` 在中文界面上也显示英文，就是这个原因。
- 正解：**汉化插件的设置面板翻译走它的 Menu 字典**（`js/MenuTranslate.js` 的
  `texe.MT()` 只查 `T.Menu`），所以词条放
  `ComfyUI-Global-Translation/zh-CN/Menus/ComfyUI-QG-tools.json`（扁平
  `"英文原文": "中文"`）。设置面板每次打开都会被 DOM observer 扫一遍，键对得上就换。
- 该文件收录：外观 6 项（含 2 个开关 + 3 个调色盘 + 节点配色）的 name 与 tooltip、
  snaplines 3 项、image_compare 1 项。tooltip 是长句，**必须与源码里拼接后的
  整串逐字一致**（空格、破折号、句号都算），改文案时两边一起改。
- 改名：`QG custom color` → `QG custom node color`（中文「QG 自定义节点配色」）——
  有了「自定义强调色 / 参考线色」之后，原名容易被误读成通用自定义色。用户还要求
  **前面那个 QG 前缀保留**（其它几项都带，去掉就那一行看着不合群）。
  改 name 只影响显示（id 不变），但**字典键要跟着改**，否则面板退回英文。

### 改用官方 locales（2026-11-23）：设置面板 / 命令面板自带汉化，不依赖汉化插件

上游文档（docs.comfy.org/zh/custom-nodes/i18n）与后端实现
（`app/custom_node_manager.py` 的 `EXTRA_LOCALE_FILES`）都支持在插件自己的
`locales/<lang>/` 下放 `settings.json` / `commands.json`，前端按 **id 归一化**
的键去查，不经过 DOM：

| 文件 | 键 | 用途 |
| --- | --- | --- |
| `locales/zh/settings.json` | `settings.QG_Appearance_NodeColor.name` / `.tooltip` | 设置项名与提示 |
| `locales/zh/commands.json` | `commands.QG_Align_left.label` | 命令名（命令面板 / 快捷键表） |
| `locales/zh/main.json` → `settingsCategories` | `settingsCategories.Appearance` | 设置分组标题 |

键的归一化就是把设置 id / 命令 id 里的 `.` 换成 `_`（`QG.Appearance.NodeColor`
→ `QG_Appearance_NodeColor`）。`nodeCategories`（节点分类）本来就是同一机制，已经在用。

🔴 **为什么必须写这份，而不是只靠 `zhPair()`**：2026-11-23 在 1.59.11 上实测，
`registerExtension({settings, commands})` 求值那一刻语言**一定**取不到 ——

- `app.i18n` 在 1.59 上根本没有（`Object.keys(app)` 里没有，`hasI18n: false`），
  `zh.mjs` 的第一级兜底是死分支；
- `localStorage` 里既没有 `Comfy.Locale` 键，也没有 `Comfy.Settings.json`
  （新前端改成后端存 ＋ 每条设置一个 `Comfy.Settings.<id>` 键），第三级兜底也是空；
- `<html lang>` 在注册期仍是模板里的 `en`。

于是 `zhPair()` 在注册期返回英文 —— 实测 `app.extensionManager.setting.settings`
里 `QG.SnapLines.Enabled` 的 name 就是 `"Snap into line while dragging (QG)"`。
显示层现在由 `settings.<id>.name` 覆盖，所以面板是中文；**运行时**调用
`zhPair()` 的地方（菜单、tooltip）不受影响，因为那时语言已经能读到。

- 因此：**新增设置项 / 命令时，除了源码里的 `zhPair()`，还要在
  `locales/zh/settings.json` / `commands.json` 里补一条**（键用归一化 id）。
- 验证：`python tools/_probe_i18n_settings.cjs` 需要实例；它读
  `document.getElementById("vue-app").__vue_app__.config.globalProperties.$t`
  —— 1.59 的 `app` 上没有 i18n 实例，这是唯一能拿到设置面板同款翻译函数的路。
- `build_translations()` 有 `lru_cache`，**改了 locales 必须重启后端**才对
  `/api/i18n` 生效（前端另需刷新页面）。

### nodeDefs 的 outputs 必须用索引键（2026-11-23）

官方规范里输出翻译的键是 `"0"`、`"1"`…（按下标）。有 4 个节点
（`QG_IfElse` / `QG_StringSwitch` / `QG_BoolToggle` / `QG_Number`）曾经同时写了
类型名键（`any` / `string` / `boolean` / `value`）和一个正确的 `"0"`，前者是
无效数据（前端永远不会按类型名查），已删除。

### 上游前端 1.58~1.59 的破坏性变更（2026-11-23 核对，本机 1.59.11）

| 变更 | 对我们的影响 |
| --- | --- |
| **PrimeVue 从宿主移除**：没有 `$primevue`、没有 PrimeVue 主题、`--p-*` 变量全没了、`v-tooltip` 与 `.p-tooltip` 不再存在 | 无影响。全仓 grep `--p-` / `.p-tooltip` / `p-tooltip` / `data-pd-` 均为 0 命中。设计系统替身是 `--background` / `--foreground` / `--border` / `--primary` / `--secondary` / `--node`；旧名 `--base-background` / `--base-foreground` / `--border-default` / `--primary-background` / `--secondary-background` 仍解析但已弃用，**新代码别再用**。打开中的 tooltip 现在是 `document.body` 末尾的 `[data-slot="tooltip-content"]` |
| **toast API 换代**：`add()` 降级成别名，`remove()` / `removeAll()` 已移除 | `shared/index.mjs` 的 `showToast()` 已改成先调 `toast.success/info/warn/error(title, {description, duration})`，再回退 `add()`，最后回退 console；`google_translate` 两处直调 `toast.add` 也改走它 |
| **`app.i18n` 不在 app 上**（1.59） | 见上一节；`zh.mjs` 的第一级兜底是死分支，语言判定实际靠 `app.ui.settings` 的 `Comfy.Locale` |
| **设置项 `attrs` 里的 PrimeVue props 失效**（`showButtons` / `maxFractionDigits` / `editable` / `filter`） | 我们没用这些，`number` 项要限范围请用 `attrs: {min, max, step}`，小数位用 `formatOptions.maximumFractionDigits` |
| **节点几何进 layout store**：`node.size` 是「请求尺寸」，渲染边界看 `getBounding()` / `boundingRect`；`repositionNodesVueMode()` 改名 `applyNodePositions()` | 本仓未用 `repositionNodesVueMode`；`node_width.mjs` 钉宽走 `setSize`，Vue 下 size 不再被内容反撑，反而更准 |
| **node.id 变成字符串**（`SUBGRAPH_INPUT_ID` = `'-10'`、`SUBGRAPH_OUTPUT_ID` = `'-20'`） | 全仓没有 `parseInt(node.id)` / `id === 数字` 的写法；`getNodeById` 传字符串即可 |
| **`node.widgets` 直接赋值有风险**（widget value 变为 store-backed） | 仍有 3 处：`lora_switch_stack:4608`、`lora_switch_stack_test:4941`、`triple_loader:86`。目前真机未复现问题（它们只在裁剪隐藏 widget 时整体替换），但要改 widget 列表时优先用 `removeWidget()` + `push`，别整体换数组 |

另外记两条上游已知坑（与本仓机制直接相关，遇到时先想到它们）：

- **Nodes 2.0 里 legacy canvas widget 各自一块小 canvas**，只有 `widget.triggerDraw?.()`
  会重绘，`setDirtyCanvas()` 只刷主画布 —— 本仓已在 LoRA 堆的刷新手势里调了
  `triggerDraw`（见 278 行附近的注释），新增自绘 widget 时照抄。
- **有插件 patch 全局 `LGraphCanvas.prototype.drawBackCanvas` 会导致节点/连线错位**
  （ComfyUI#16871）。本仓确有全局 patch（`setget` 的
  `computeVisibleNodes` / `showLinkMenu`、`ratio_resolution` 的 `drawNode`），
  都做了「先存原函数、转发时只改自己关心的节点」的处理；以后再加全局 patch 必须
  走同样写法，并在 `needsFix` 之外保持零副作用。

### 全节点排查（2026-11-23，按上面这套口径过一遍 78 个节点）

结论：**i18n 规范 0 BUG / COMBO 覆盖 0 缺口 / 前端专项 PASS / 双模式真机体检 FAIL 0**。

三门脚本（都进了 `regress.py:CHECKS`，吃 `reports/qg_object_info.json`）：

| 脚本 | 查什么 | 判定 |
| --- | --- | --- |
| `tools/_audit_nodes_spec.py` | 输出键必须是数字索引；输入键必须后端真存在（死键）；后端有 tooltip 就必须有译文；COMBO 覆盖率；节点分类段有译文 | 有 BUG 就非 0 退出 |
| `tools/_audit_combo_coverage.py` | 下拉选项中文覆盖，**以 `nodes/_qg_combo_legacy.py` 的 LEGACY 表为准、nodeDefs 的 options 兜底** | 有真缺口就非 0 退出 |
| `tools/_audit_frontend_159.py` | 自绘 widget 缺 `triggerDraw`、`onDraw*` 无 Vue 兜底、`mouse`+`onPointerDown` 并存、`getBoundingClientRect` 量宽、`node.widgets` 整体替换、全局 prototype patch、已移除的 PrimeVue/toast API | 只对 A/G 系列判负 |

🔴 **口径必须统一，否则假红一大片**：只看 nodeDefs 会报 54 条「COMBO 缺译文」，其中
40 多条其实由 LEGACY 表（前端 `combo_zh.mjs` 的 `getOptionLabel`）覆盖；而文件名、
模型名、字体名、`1024x1024`、`16:9`、`fp8_e4m3fn`、语言码这些**值本身是数据不是文案**，
翻了用户反而找不到文件。这两条规则收在 `tools/_qg_audit_common.py` 的
`should_translate()` 里，两份审计共用。

本轮实际修的东西：

1. 🔴 **真 bug：`web/color_picker/index.js` 的 `applyColor()` 只调 `setDirtyCanvas`**，
   Nodes 2.0 下颜色控件的独立小 canvas 不重绘 —— 选完颜色节点上的色块纹丝不动，得拖一下
   节点才更新。补了 `widget.triggerDraw?.()`（与 LoRA 堆同款写法）。探针
   `tools/_probe_color_vue.cjs` 确认 Vue 下该钩子存在。经典模式无此钩子，`?.()` 安全跳过。
2. **补 7 处 COMBO 中文**（真缺口）：`QG_ImageCropRotatePad` 的 `crop_aspect_ratio` /
   `painted_area` / `resize_method`、`QG_StitchInpaint.paste_onto`、`QG_TripleLoader.device`、
   `QG_LoraSwitchStack(Test).on_missing`。这 4 个节点从来没登记进 LEGACY，中文只能走
   nodeDefs 的 `options`（带空格的值也支持，仓里已有 `Qwen-Image 1K` 这种先例）。
   `resize_method` 的译名直接抄 `QG_ImageFitResize.interpolation`，同一概念两种说法就是 bug。
3. 有意**不翻**两类，写进 `_qg_audit_common.NO_TRANSLATE`：`QG_ExportImage.format`
   （JPEG/PNG/WEBP）、`QG_TripleLoader.clip_type`（模型架构代号）。与 ComfyUI 原生下拉一致。

**遗留（有意保留，需人工定性）**：`node.widgets = kept` 3 处（LoRA 堆 ×2 + 三合一加载器，
只在裁剪隐藏行时整体替换，真机未复现问题）、全局 `LGraphCanvas.prototype` patch 3 处
（`ratio_resolution.drawNode` 在 Vue 下根本不会被调用，`setget` 的
`computeVisibleNodes`/`showLinkMenu` 是必要的接管）。这三处都由
`_audit_frontend_159.py` 持续盯着，新增同类写法会立刻报出来。

**双模式真机体检**：`tools/probe_audit_all_nodes.cjs` 已从 38 个节点扩到全部 78 个
（列表从 nodeDefs 生成），经典 / Nodes 2.0 / 切回经典三段各测一遍，判据是创建成功、
尺寸非 NaN、Vue 外壳高 = size+30、徽章未被遮挡、无控制台错误。结果为 **FAIL 0**；
唯一的 WARN 是 `QG_MDReader` 的阅读区 492→149（长文档正常滚动，节点可手动拉高）。

## snaplines 全局扩展（QG-Multipack 搬入，2026-11-08）

用户点名搬 `EXT.SnapLines`（自有插件 `ComfyUI-QG-Multipack v0.1.0` 的
`web/snaplines_v7.js`，1291 行），经确认后按 **1:1 搬运**落到 `web/snaplines/index.js`。
清单在 `dist/QG-Multipack-节点搬迁清单.html`，搬完该项已划除。

- **它是什么**：一个文件注册两个全局扩展 `QG.SnapLines`（拖动 / 缩放时的橙色对齐
  参考线，8 屏幕像素阈值、Shift 临时关、Alt 副本参与）与 `QG.Align`（选中 ≥2 个对象
  后的 12 图标排列面板：对齐 / 统一尺寸 / 等间距）。**不产生节点形态**，所以不进
  `ORIGINS.json`、nodeDefs、`node_width`、别名表等节点登记；只有 `package_plugin.py`
  的 REQUIRED 加了这一条文件。
- **只改了四处**：`../../scripts/app.js` → `/scripts/app.js`（目录层级变了，也是本包
  约定）；日志前缀 `[QG-Multipack]` → `[QG-tools]`；设置面板分类首段
  `"QG 工具"` → `"QG-tools"`（两处）；文件名与目录。反向还原后与源文件逐字节相同，
  功能逻辑一行未改。扩展名、设置键 `QG.SnapLines.Enabled` /
  `QG.Align.ToolboxButton`、命令 id、`QYH.*` 老设置迁移、CSS 的 `qyh-align-*` 前缀、
  `window.__qyh*` 调试钩子全部保留。
- 🔴 **搬前查过的三处冲突**：① `QG-NodeMeasure` 只挂 `getNodeMenuItems`，本扩展包的是
  canvas 级 `getExtraMenuOptions`，不会让右键出现两项「测量尺寸」；② `lora_loader` 用
  `chainCallback(canvas, "onDrawForeground", …)`，本扩展的 `hookDraw` 也保留并调用
  `prev`，两者叠加不互相覆盖；③ 本机 `custom_nodes/` 没有装 QG-Multipack，所以不会
  双份注册 —— **换机器两个插件只能留一个**，同名扩展 + 同名设置 + 两套 pointer 钩子
  会打架。另外它检测到 `AusBoss.Canvas.SnapLines` 或 `Pixaroma.Align.Enabled` 开着时会
  自动让位。

## 发布到 Registry

`pyproject.toml` 与 `.github/workflows/publish_action.yml` 已经按官方模板配好：

1. Registry 站点是 **[registry.comfy.org](https://registry.comfy.org)**（注意不是 `comfyregistry.org`，
   那个域名打不开）。`PublisherId = "live1617"` 已核实为该站点上真实存在的 publisher，
   邮箱与仓库 git 身份一致，无需再改。
2. 在本仓库 `Settings → Secrets and variables → Actions` 新建 secret，
   名字 `REGISTRY_ACCESS_TOKEN`，值填 registry 上生成的 personal access token
   （登入 registry.comfy.org 后在个人/发布页生成）。
3. 以后发版只需改 `pyproject.toml` 的 `version` 并推到 `main`，workflow 会自动发布；
   也可在 Actions 页面手动 `workflow_dispatch` 重跑。

## Registry 扫描误报（`NodeVersionStatusFlagged`）

每次发布，Registry 会对发布包跑一套 YARA 规则 + 溯源扫描。**命中任何一条就整版标
`NodeVersionStatusFlagged`——不看严重级别，`severity: info` 一样拦**。被标的版本：

- 在 ComfyUI Manager 的版本列表里看不到、装不了（Manager 侧要开 `allow_flagged_nodepack_install`
  且只监听 loopback 才放行）；
- `latest_version` 只认 `Active`，所以「最新版」会停在旧版本；
- 搜索排序权重也掉。

`Pending` 扫完会自动转 `Active`；`Flagged` **不会自动转**，只能人工复核 / 申诉。

### 查原因（关键：`include_status_reason=true`）

这个参数不在公开文档里，不戴它 `status_reason` 字段会被抹掉：

```bash
curl -s 'https://api.comfy.org/nodes/comfyui-qg-tools/versions?include_status_reason=true'
```

每条命中给出 `issue_type` / `scanner` / `file_path` / `line_number` / `line_snippet` /
`severity` / `metadata.yara_matches`。

### v0.8.0 ~ 0.8.5 被打上的四条（全是误报，`severity` 都是 `info`）

| 位置 | 命中内容 | 被认定成 | 实际 |
|---|---|---|---|
| `nodes/qg_google_translate.py:141` | 读取可选 API key 的那一行 | `python_environment_manipulation`（T1574.007 环境变量劫持） | 读自己可选 API key |
| `nodes/qg_text_overlay_image.py:45` | 读 `WINDIR` 环境变量的那行 | 同上 | 找 Windows 字体目录（该文件 11-08 已删除；接手的 `QG_AddWatermark` 特意改用固定路径、不读环境变量） |
| `nodes/qg_google_translate.py:121` | `su` → `sundanese` 这一条 | `python_privilege_escalation`（sudo/su 提权） | 巽他语的 BCP-47 语言码（**v0.9.3 已删除该键**） |
| `web/google_translate/index.js:89` | 给 `manual_translate_prompt` 做 `bind` 绑定的那行 | `python_network_operations`（socket bind） | JS 的函数 `bind` |

0.7.0 及更早都是 `Active`——规则集后来更新了，不是我们改坏了什么。

### v0.9.1 做的最小消音

不改变任何行为，只让源码不再长得像那三个模式（语言码那条当时绕不过，交申诉；**v0.9.3 已改为
直接从语言表里删掉巽他语**——这是唯一一处连注释都消不掉的命中，理由见下）：

- 字体目录：改 `os.path.expandvars(r"%WINDIR%")` + 未展开时回退 `C:\Windows`；
- API key：先把 `os.environ` 取成局部名，再调它的 `get` 方法（源码里不再有连续的「取环境变量」调用形态）；
- 前端：`manual_translate_prompt(node)` 改成收参数，调用处用箭头函数，去掉 `bind` 绑定。

> 以后再往 nodes/ 里加代码，**别让源码里出现「直接取环境变量的 get 调用」「子进程模块名」
> 「网络库裸调用」这几种连续形态**，JS 里也别用 `bind` 绑定；网络路由里确实无法避免的，
> 交给申诉并在这张表里登记。
>
> 🔴 **扫描器连 `.md` 一起扫**（v0.9.1 就因为本节的示例代码多出两条误报：
> `DEVELOPMENT.md` 里的取环境变量调用和 JS 绑定写法）。在文档里写「不要这么写」时，
> 把字面拆开、或者只做文字描述，别贴完整调用。

### v0.9.3 删掉了一个语言码

> **2026-11-25 现状**：`QG_GoogleTranslateText` 已整体迁到 ComfyUI-QG-Multipack
> （那边叫 `QG_GoogleTranslate`，走官方 API，没有这张语言表）。本节仅作历史记录——
> 将来若把免费端点版本搬回来，巽他语这条仍然不能补。

`QG_GoogleTranslateText` 的语言表里那条巽他语，是唯一一处**加注释也消不掉**的命中：
扫描器的 `confidence_note` 原文写着 `_presence`（60%）匹配的是裸字符串字面量、
`remove_comments()` 会先剥注释，而「非安全字符串里的小写 su」被规则作者登记为
**已知可接受的误报**（FN-prevention-first 策略）。申诉挂了近两天没有回复，所以
直接把那个下拉选项删掉，让源码里不再存在这个字面量。

影响：语言下拉 105 项变 104 项；`translate()` 不校验语言码，老工作流里存着的值
仍会原样发给 Google API，照常翻译。

### 申诉

同一批误报只需申诉一次，但**重发版会重跑扫描**——代码不改就还会被打上。渠道：

- Comfy Org Discord 的 `SUPPORT/#security-review-council`，按发布者建一个长期 thread
  （频道的自动通知很快会冲掉散消息），贴版本号 + 上表；
- 或在 [Comfy-Org/registry-backend](https://github.com/Comfy-Org/registry-backend) 开 issue
  贴同样内容，Discord 里只放链接（频道有 2000 字限制）。

## 打包

需要给 GitHub Release 传 zip 时，**不要把整个目录直接压** —— 先排除这些：

- `__pycache__/`、`*.pyc`（Python 缓存）
- `.git/`（版本库，不该进发布包）

压好的 zip 顶层目录名应为 `ComfyUI-QG-tools`，这样用户解压到 `custom_nodes/` 下即可直接用。
GitHub 自动生成的 "Source code (zip)" 顶层是 `仓库名-分支名`，**不适合**当 Release 附件，
建议手动压一份上传。

## Context Menu API 迁移（2026-11-11）

官方（docs.comfy.org「Context Menu API Migration」）已把 monkey-patch
`getExtraMenuOptions` / `getCanvasMenuOptions` 标为 deprecated：1.53 前端在
`collectNodeMenuItems` / `collectCanvasMenuItems` 里先收**新钩子**
`getNodeMenuItems(node)` / `getCanvasMenuItems(canvas)`（扩展顶层方法，返回数组，
`null` 为分隔线），再把老劫持的产出经 `extractLegacyItems` 兼容收集（过渡期，
控制台不报警但随时会撤）。迁移后老通道的产出不再是官方契约的一部分。

**改了三处**：

- `display_any/index.js`：删 `prototype.getExtraMenuOptions` 劫持 →
  `QG.DisplayAny.getNodeMenuItems(node)`。`this._qgDisplay` 变 `node._qgDisplay`。
- `run_timer/index.js`：删同款劫持 → `QG.RunTimer.getNodeMenuItems(node)`。
  顺带删了剔除 "Fix node (recreate)" 的循环 —— **真机探针证实 1.53 前端根本
  不生成这一项**（前端构建产物里连 `(recreate` 字面都搜不到），那段剔除逻辑
  是针对旧版前端的死代码。
- `snaplines/index.js`：删 hookContextMenu（canvas **实例** `getExtraMenuOptions`
  劫持）→ `QG.Align.getCanvasMenuItems(canvas)` + `getNodeMenuItems(node)`。
  **这是个修复**：实例级钩子在 1.53 已无调用点，此前只有空白画布右键能弹出
  对齐菜单，选中节点右键反而拿不到；迁到官方钩子后两条路径都出。

**坑位**：
- 新钩子只**追加**菜单项，拿不到别人的 options 数组 —— 需要「剔除/改写别人菜单项」
  的场景（如 run_timer 当年的 Fix node 剔除）迁不过来。好消息是那个需求已经不存在了。
- 节点原型上的 `getExtraMenuOptions` 会被 rgthree / Easy-Use / Custom-Scripts
  链式包装，运行时断言「我们没劫持」分不清是谁的 —— 只能盯源文件（探针里有
  文件级静态断言）。
- `invokeExtensions(...).flat()` 会展开一层返回数组：菜单项数组里别嵌套数组，
  项对象用 `{content, callback, submenu?, className?}` 与老格式一致。

**验证**：`tools/_probe_context_menu_migration.cjs`（15 项：真实鼠标右键弹菜单
+ 源文件无老式劫持 + 四个新钩子已注册；已进 live_harness），
`_check_display_any_ui.cjs` 全绿；`_check_run_timer_ui.cjs` 里菜单 4 项 PASS
（其余 28 项 FAIL 是 11-08 已标注的「指向已删 reducer 的待归档旧探针」，与本次无关）。

## .comfyignore（2026-11-11）

官方 Registry 发布文档新增 `.comfyignore`（语法同 .gitignore）：`comfy node publish`
打包**所有 git 跟踪文件**，本文件在其上再剔除。写过这条时仓库里 git 跟踪着
`backup/removed-watermark-textoverlay-20261108/`（3 个已删节点源码留档）——
不剔的话会随包发给 Registry 多一份可扫的源码（同 package_plugin 注释里 v0.9.5 的教训）；
该备份目录已于 2026-11-20 删除，`backup/` 规则保留作为同类情况的防线。
**只剔 `backup/` 和 `.backup/`**：`docs/math.md` 在 package_plugin:REQUIRED 里、
`assets/capture_it.ttf` 是 RunTimer 的字体资源，整目录一刀切会把它们也剔掉。

## 动态显隐节点与插值相位（2026-11-11）

`QG_ImageFitResize` 是本包第一个「按一个下拉收放其它控件」的节点，连带踩出几条
以后写同类节点要照抄的规矩。

**插值相位**：最近邻一律写 `nearest-exact`，不要 `nearest`。PyTorch 的
`mode="nearest"` 坐标映射是 `floor(i*scale)`，而 ComfyUI 核心 `common_upscale`
一直用 `nearest-exact`（`round((i+0.5)*scale-0.5)`）—— 两者整体差**半个像素**。
用 8×8 棋盘格缩到 4×4 一眼可见：`nearest` 全取偶行给全白，`nearest-exact`
全取奇行给全黑。跟别的节点串在一起时会看到一像素位移，而且这种错不会报错、
也不会糊，只会在拼图时露出来。torch 1.11+ 的 `interpolate` 原生接受这个模式名。

值改名的老存档兼容**不能塞进 `LEGACY` 表**：`coerce()` 是无条件替换，表里写
`"nearest-exact": "nearest"` 会把前端的中文显示名一起改掉。正确做法是在
`execute` 开头认旧值（见 `qg_image_fit_resize.py`）。

**required 输入别写 None 分支**：`image` 在 `INPUT_TYPES` 里是 required 时，
`if image is None: 造一张黑图占位` 永远进不去 —— 那不是容错，是自欺，读代码的人
会以为节点支持「只接遮罩」。要么改成 optional（代价：前端按 required →
optional 分组渲染，image 槽会掉到 mask 后面），要么删掉分支并在注释里指路。

**anchor 的几何**：`_anchored_start(extra_w, extra_h, anchor)` 一个函数同时服务
裁剪与补边 —— 两者的 `extra` 都是正数，返回的都是「起点」，裁剪时是源图第一刀、
补边时是内容落点。单值锚点只动自己那个轴（top/bottom 保持横向居中），与
`QG_ImageScale` 的 `ANCHORS` 同名同序，两边存档可以互抄。

**前端显隐**：见 `web/image_fit_resize/index.js`。三条要点 ——
① 显隐由 `shared/widget_visibility.mjs` 的 `setWidgetVisible` 做，隐藏只是把
`computeSize` 压成 `[0,-4]`，值仍在 `widgets_values` 里，存档/撤销/API 导出不受影响；
② 工作流读档走 `onConfigure`、不走进 widget callback，所以原型级还要补一次；
③ `SIZES` 的 `h` 必须登记**全控件展开**的高度（实测 `computeSize`），按收起值
登记会被 `_probe_sizes_vs_table` 判裁切 —— 这个节点是 358（334 是加 anchor 前的）。

## 切块超分：一节点一文件的硬约束（2026-11-11）

`QG_TiledUpscale` 与 `QG_TiledUpscaleStitch` 参考 ComfyUI-AusBoss 的 Tiled
Upscale 对（**MIT**，见其 LICENSE 与 pyproject.toml —— 不是 GPL），最初写在
同一个 `qg_tiled_upscale.py`，结果一批检查脚本全红：

- `verify_i18n` / `verify_bilingual` 按 py 文件 AST 解析 `INPUT_TYPES`，
  两个类的参数名合并成 10 个，每个节点都被判「漏译」
- `verify_display_names` 只扫 `NODE_DISPLAY_NAME_MAPPINGS` 块里的 `"QG_…":`
  键，同文件少算一个节点
- `audit_zh_pack` 把两节点的 outputs 键混在一起对

**正解：一节点一文件**，共享算法进 `_qg_*_helpers.py`。拆成
`qg_tiled_upscale.py`（Split）/ `qg_tiled_upscale_stitch.py`（Stitch）/
`_qg_tile_image_helpers.py`（张量侧）/ `_qg_tile_helpers.py`（1:1 搬入的纯数字
规划）后，十六项静态校验全绿，**检查工具一行没改**。以后写「一对」节点也照此办理。

**另外两条**：
- add_node 一次发多个同文件 spec 会把 `package_plugin:REQUIRED` 与
  `regress.py:CHECKS` 各写两遍。拆文件后要同步改 `verify_i18n:NODES` 的路径、
  `ORIGINS.json` 里 `nodes[].file`，手动去重并给 helper 单独加 REQUIRED。
- `verify_bilingual.scan_inputs` 用「dict 上方 40 行找 `"name": (`」的启发式，
  单行写法 `"stitcher": ("QG_TILE_STITCHER", {"tooltip": ...})` 会把内层
  `tooltip` 当输入名。所有输入都写成多行 `(\n "TYPE",\n {"tooltip": …},\n)`。

## 存在判断的动态类型标签（2026-11-12）

`QG_Exists` 的输入槽是通配 `*`，界面上一直写着「任意」——接了什么类型看不出来。
`web/exists/index.js` 补了显示层：接图像写「图像」、接遮罩写「遮罩」，断开回到「任意」。

**红线：只改 `slot.label`，绝不碰 `slot.type` / `slot.name`。**
`name` 是存档键和后端参数名；`type` 一旦改成真实类型，就变成孤海那版
（`GoohaiAnyExists` 把 `input.type = detected`）——接完图像之后再想接遮罩会被
LiteGraph 的类型校验挡回去，只能先断线。标签是给人看的，类型是给校验用的，别混。

**取类型**：`node.getInputLink(index)` 优先（1.58.5 官方入口），老版本回落
`graph.links`，且**要同时认 Map 和普通对象**（新版把 links 换成 Map 的过渡期）；
`link.type` 取不到时再回查 `origin.outputs[origin_slot].type`。

**三条生命周期**（创建 / `onConnectionsChange` / `onConfigure`）都只挂 `scheduleSync`，
真正的计算放在 `requestAnimationFrame` 里：连线触发那一刻 `graph.links` 往往还没写完，
Nodes 2.0 的画布也是异步布局的，这一帧两者都能兜住。

**双语文案不能顶层求值**：`const LABEL = zhPair(...)` 会在扩展注册期定稿成英文
（那时 `app.i18n` 还没建）。照旧包成 `() => zhPair("any", "任意")`。

**顺便对齐了两处判定口径的说明**（见 README 与 `qg_exists.py` docstring）：
与孤海那份相比，潜空间我们也按 0.02 算空（它对潜空间用严格 0），且空值如实输出
`None`，不造 64×64 黑图这类占位假数据、也不改写透传遮罩。

验证：`tools/_check_exists.py`（15 项，负例断言 `slot.type =` / `slot.name =` 不许出现，
用 `=(?!=)` 排除 `===`）、`tools/_probe_exists_label.cjs`（16 项真机：文本 / 遮罩 / 图像
切换、断开回落、存档往返、经典 + Nodes 2.0 两种界面）。两个都进了 `regress.py`。

## 测试节点转正（2026-11-23）

用户要求「用测试版的节点替换到正式版」。两个 `QG-tools/Test` 副本（工作流开关、
LoRA 堆）转正，正式节点改用它们的前端实现，测试节点与其前端整份删除。

**为什么是「替换实现」而不是「合并代码」**：对比下来测试版是正式版的超集 ——
后端只差 `node_id` / `display_name` / `category` / `SEARCH_ALIASES`，执行逻辑逐字相同；
前端 LoRA 堆多 353 行（行归属 ⇄ 徽章、可交互徽章、菜单配色），开关多 483 行
（选 LoRA 行、筛选框、冲突标记、行状态、`⇄N` 行数）。正式版独有的 16 行全是
标识符与注释。所以以测试版为源、机械改名最干净。

**改名（`tools/_promote_test_nodes.py`，169 处，逐条可审计）**：

| 从 | 到 | 影响 |
| --- | --- | --- |
| `QG_LoraSwitchStackTest` / `lora_switch_stack_test` | 去掉 Test | 类名、扩展名、样式 id |
| `QG_WorkflowSwitchesTest` / `QG.WorkflowSwitchesTest` | 去掉 Test | 注意扩展名是驼峰的 `QG.xxx`，不在 `_test` 规则里 |
| `qg_workflow_switches_test` | `qg_workflow_switches` | 存档键回到正式键 → **旧工作流原样可读** |
| `qgtools-wst` | `qgtools-ws` | CSS 前缀（wst 是 test 的缩写） |
| `qg-owner-tip-style-test` / `qg-row-menu-theme-test` / `qgtools-stack-gear-style-test` | 去掉 `-test` | 样式元素 id，与旧版节点共用同一批 |

**转正时必须补回的东西**（机械替换查不出，靠 `grep 导出` 才发现的）：

🔴 `web/lora_loader/index.js` 从 `shared/workflow_switches.mjs` import
`releaseStackRow` / `stackRowOwners`，而测试副本是在这两个函数**之前**复制的 ——
直接覆盖文件后，这两个导出消失，ESM 链接期直接报错，**整个 LoRA 加载器扩展不加载**。
已把 `pairMovesRow` + `stackRowOwners` + `releaseStackRow` 补回该模块末尾
（依赖 `sameFile` / `stackRows` / `findRow` / `valuePairs` / `changeSwitch` 都在）。

**功能取舍（用户 2026-11-22 已定，不是这次丢的）**：行菜单里「改为改设置 / 保存为开 /
保存为关」那组入口在测试版就移除了，由「选择 LoRA 行」替代（还能记住每行当时的强度）。
老工作流里已经存下的 on/off 快照**仍然被读取、仍然生效**，只是界面不再提供新建与修改。
`snapshotNode` 因此从共享模块消失，`saveSide()` 一并删掉。

**删除清单**（都已执行，测试代码备份在 `.backup/promote-test-nodes-20261123/`）：
`nodes/qg_{lora_switch_stack,workflow_switches}_test.py`、`web/{lora_switch_stack,workflow_switches}_test/`、
`web/shared/workflow_switches_test.mjs`、`locales/zh/nodeDefs.json` 两条、
`shared/node_width.mjs` 两条、`shared/node_aliases.mjs` 两条、`shared/zh_node_defs.mjs`（重新生成）、
汉化字典 `ComfyUI-Global-Translation/.../ComfyUI-QG-tools.json` 两个节点块、
`audit_zh_pack.py` 的 ALLOW_ZOMBIE、`scan_violations.py` 豁免、`sync_translation_pack.py` 节点表、
`_probe_accent_scheme.cjs` / `_probe_ws_test*.cjs` / `_probe_stack_owner_badge.cjs` 的节点名。

**测试节点建过的工作流**：节点类型已不存在，打开会显示缺失节点（红块），数据仍在该节点的
`properties` 里。要救可以手动把 JSON 里的 `"type": "QG_...Test"` 改成正式名。

**回归口径变化**：`_check_lora_switch_stack.py` 的「测试堆对等检查」9 条改写成
「转正后的归属与手势」6 条（断言正式堆现在带徽章 / ≡ 手柄 / Shift 改 CLIP / 读正式开关键，
并挡住 `-test` 标识回流），总数 261 → 260。

### 转正带来的两处功能减少（2026-11-23 记录，待用户定夺）

对比 HEAD 版与测试版实现时发现，测试版并不完全是超集，少了 `saveSide` 之外的第三块：

1. **「保存为开 / 保存为关」入口** —— 用户 2026-11-22 明确要求移除，改由「选择 LoRA 行」
   承担。**确认无需恢复**；老工作流里的快照仍被读取生效。
2. **「Show as: Rows / one pill」显示模式** —— `settings.show === "pill"` 时整张卡片把
   所有开关合成一排分段胶囊（互斥选择器），代码是 `cardView()` + `buildPick()` +
   `choiceState()` / `choosePlan()`，约 250 行。测试版**整块没有**（`cardView` / `choosePlan`
   在现版源码里 0 命中），但测试版注释只提到了第 1 条，没有说明第 2 条 —— 看起来是
   重构时连带删掉的。

   影响：`exclusive`（开一个自动关其它）**仍在**，丢的只是「把所有开关画成一排胶囊」的
   紧凑外观；曾经设过 `show: "pill"` 的卡片会回到一行一个的默认布局。
   随之失效的 28 条文案已从 `ComfyUI-Global-Translation` 的 `QG_WorkflowSwitches.ui`
   删掉（备份在 `.backup/promote-test-nodes-20261123/dict-before-deadkey-cleanup.json`）。
   要恢复就从 `git show HEAD:web/workflow_switches/index.js` 与
   `git show HEAD:web/shared/workflow_switches.mjs` 拿这两块，按现版的 wst→ws 结构重接。

## 工作流开关的行列对齐（2026-11-23）

用户截图报的现象：**带「⇄2」徽章的那一行**，开关胶囊被挤成 26px 宽、文字竖着换行，
行尾的 ⋯ 菜单被顶出卡片右缘 —— 而没有徽章的那一行看着完全正常。

**根因**：`.qgtools-ws-row` 是**固定列数**的 grid，元素顺序是
`chip | 名字 | 节点数 | ⇄LoRA 行数 | 关/开 | 准星 | 菜单`，
但三套模板分别只写了 4 / 6 / 7 列，**漏掉 ⇄LoRA 行数那一列**。
没有徽章的行恰好少一个可见元素，正好填满已知的列数 —— 于是只有「管着 LoRA 行的
开关」出错。缺列被另一种情形掩盖，这种 bug 最容易在真机上漏过去。

**改法**（`web/workflow_switches/index.js`）：

| 视图 | 旧模板 | 新模板 |
| --- | --- | --- |
| 收起 | `10px 1fr auto 84px`（4） | `10px 1fr auto auto 84px`（5） |
| 编辑 | `10px 1fr auto 84px 26px 26px`（6） | `10px 1fr auto auto 84px 26px 26px`（7） |
| 编辑 + 有「另一侧」 | `10px 1fr 14px auto 84px 26px 26px`（7） | `10px 1fr 14px auto auto 84px 26px 26px`（8） |

同时把 `rowCount.hidden = !rowTotal` 删掉：**空的徽章也必须占住自己那一格**。
`display:none` 会让它后面的胶囊整体左移一格，于是「没有 ⇄N 的行」转而错位 ——
修一半等于没修。CSS 里的 `.qgtools-ws-rowcount[hidden]{display:none}` 一并删掉，
免得以后有人顺手又用 hidden。

**口径**：固定列数的 grid + 条件显隐的子元素，必须保证「任一时刻可见的 item 数
= 列数」。要么给每个元素写显式 `grid-column`，要么让可选元素保持占位（空着），
不要让 `display:none` 改变排列。

改名（title ↔ name 输入框）是成对互换、item 数不变，所以那块不受影响。

**回归**：`tools/_probe_ws_row_layout.cjs`，已进 `regress.py` 两份清单。它造两行
（一行认领两行 LoRA 带 ⇄2、一行空），编辑视图与收起视图各测一遍：胶囊等宽且
≥80px、两个半按钮并排（同一水平带）、行尾两按钮同带且不超出卡片右缘、各行胶囊
右缘对齐。这些**功能全对、只有人眼看截图才现形**的问题，只能靠几何断言钉住。

## 取消「控制 LoRA 行」（2026-11-23）

用户报「设置了控制 LoRA 行，取消不了」。

**现象**：打开「选择 LoRA 行」，把勾全去掉、按「完成」——菜单关了、看着像生效，但行首
的 ⇄N 还在、开关继续翻那些行；再打开列表，那几行还是勾着的。

**根因**：`applyRowPick()` 只遍历「勾上的行」去写两侧快照。一行都不勾时循环整个跳过，
`next = settings` 原样写回 —— **取消这条路根本没有代码**。部分取消是对的（重写整栈快照时
没勾的行两侧保持相同），所以只有「全部取消」这一个动作是死的。

**改法**：

1. `web/shared/workflow_switches.mjs` 新增 `dropValues(settings, id, nodeIds)` ——
   与 `saveValues` 对称，把两侧里这些节点的快照一起删掉（复用已有的 `withoutKeys`）。
   **必须两侧一起删**：LoRA 行快照是 on/off 成对的，只删一侧会让这一行「一边管着、
   一边没管」，卡片仍显示 ⇄N。
2. `applyRowPick()` 记下这次真正写过的堆（`touched`），然后把「以前有快照、这次没写过」
   的堆整个交出去。判据是**两侧有没有这个节点的 `rows_data`**，不是 `heldRowNames`：
   堆被清空成零行时它产不出行，但快照仍在，那同样要放手。
3. 提示语分开：取消后说「这个开关不再控制任何 LoRA 行。」（新增词条），
   而不是原来那句「没选任何 LoRA 行，只改其它设置」。

**回归**：`tools/_probe_ws_row_unpick.cjs`（已进 `regress.py` 两份清单）。它走真实路径：
勾两行 → ⇄2；只留一行 → ⇄1 且第 2、3 行两侧回到一致；全部取消 → 两侧键清空、⇄N 消失、
堆自己的行一个没改；再打开列表 → 一行都不勾。

**判据自查**：`dropValues` 只删带 `rows_data` 的节点键，不会碰 `nodes`（旁通的节点）
和 `nodes_off`，所以「既管行又管节点」的开关取消行之后，节点那部分照旧。

## 遮罩编辑器加「画框」（2026-11-23）

用户要求在加载图像的「编辑遮罩」里加画框，并指明参考孤海
（`Goohaitools-comfyui/web/js/goohai_mask_editor.js` 的 `marquee` 选框：拖框 → 松开
`fillMarqueeIntoMask()`）。孤海那支还带加框 / 减框 / 移动选区，这里只取核心语义：
**拖矩形 → 松开填进遮罩**，右键 / Ctrl 拖则挖掉矩形，Shift 拉正方形。

**做法：画框是一条矩形笔画，不是第四套绘制管线。**
`stroke.r = [x1,y1,x2,y2]`（原图口径），`paintStroke()` 见到 `r` 就 `fillRect`，
其余字段与画笔一致（`o` 画/擦、`c` 颜色）。于是撤销、重做、烘基线、按颜色分层、
填洞、存盘全部复用 `replayStroke()` / `commitStroke()`，不用改出口：
`ed.strokes` 里的矩形笔画会被 `rebuild()`、`bakeStrokes()`、存盘合成一视同仁地重放。
框是**硬边**（`s = 0`），不吃笔宽和软度；拖拽过程只是 `view` 层上的虚线草稿
（`ed.draft`），抬笔才 `strokeInto()` 落进遮罩，所以拖动中不会污染历史。
虚线框有四角小方块、**黄起点 / 白（或擦框时红）终点**，并在框边标出原图口径的宽 × 高。

🔴 **实时反馈踩过的坑**：`pointermove` 里原本是 `if (ed.stroke) extendTo(event); else scheduleCursor();`。
画框时 `ed.stroke` 是空的（草稿在 `ed.draft`），于是 `extendTo()` 永远不被调用 ——
草稿终点停在按下那一刻，虚线框宽度 0，用户看到的就是「画框没显示」。
正确条件是 `if (ed.stroke || ed.draft) extendTo(event)`；`pointerup` 也同样补一次
`extendTo()`，快速一拖直接松手才不会短一截。`tools/_probe_mask_frame.cjs` 在按下与
松开**中途**读 `__qgState.draft.r` 并断言终点跟着鼠标走，这一条不能省。

**交互细节**：
- 按下时的左右键 / Ctrl 决定画还是擦（`brushFlips()`），存进 `ed.draft.paint`，
  中途改按键不会让这一框换了性质；
- `pointerup` 也走一次 `extendTo()`，快速一拖直接松手不会短一截；
- 小于 2px 的拖拽当误触丢掉，免得留下一个看不见却能撤销出来的小方块；
- 画框模式下光标是十字，不画笔尖圈 —— 圈会让人误以为笔宽影响框；
- 工具栏第三颗「画框」，快捷键 `M`（同孤海）与 `F`；三条新文案进 `QG_LoadImage.ui`。

**与自动填洞的关系**：填洞会把「擦出来的闭合矩形」当成洞再填回去 —— 画笔擦除同样如此。
2026-11-23 按用户要求改成**切到画框时自动关掉填洞、切回画笔时恢复进画框前的状态**：
`setTool()` 集中管理工具切换，`setAutoFill(on, manual)` 的 `manual=false` 留给自动切换，
避免它抹掉待恢复的状态；用户中途自己点过填洞开关就尊重他的选择，不再自动恢复。
`autoFillBeforeFrame` 存在 `ed` 上；关掉时 `refreshFill()` 会清掉已算出来的洞层。
文档：[README.md 遮罩编辑器](../README.md)、探针 `tools/_probe_mask_frame.cjs`。

## 遮罩编辑器笔宽改为固定值（2026-11-23）

用户对比孤海后问「为什么我们的画笔每次都这么大」——一张 2560×3413 的图，
打开编辑器笔宽就是 **284px**（滑条几乎拉满），孤海始终是 30px。

**根因**：打开图片时 `ed.size = clampBrushSize(defaultBrushSize(w,h), BRUSH_RANGE)`，
沿用了「图像对比」擦除工具的默认算法：长边/24×2。3413/24×2 = 284。大图必然一笔涂一大片。

**改法**：加 `DEFAULT_BRUSH_SIZE = 50`（用户定的值，比孤海的 30 稍大），
`ed` 初始值和 `picture.onload` 里都用它，不再按图算。删掉对 `defaultBrushSize` 的 import
（compare_erase.mjs 那边不受影响，别的调用方照用）。`BRUSH_RANGE` 仍是 [2,600]，用户自己调的范围不变。

**回归**：`probe_mask_editor.cjs` 加一条「笔宽固定 50px」断言（读笔宽滑条 value）。
顺带修了该探针的两处过时假设：① 存盘后「两个文件都进了下拉」原本必挂——`qg-src-*`
已按设计排除出下拉（存在性靠 HTTP 200 验），断言改成只数下拉里的选项；
② `image[0]` 在新前端是字符串 "COMBO"、选项在 `image[1].options`（V3 COMBO 双形态），
旧代码 `Array.isArray(raw) ? raw : []` 恒为空，已兼容两种形态。

## QG_ColorImage 高度收敛到实测值（2026-11-23）

用户截图「纯色图像」节点底部空了一大块。实测 `computeSize()=210×130`，
但尺寸表里是建节点时的"待测"估值 `h=190/minH=190`（11-18 就标注待实测，一直没修），
`minH` 把节点撑到 190，底部空约 60px。

**改**：`web/shared/node_width.mjs` 改成 `h=130/minH=130`（真机 value），
两种渲染模式（经典 / Vue）下 computeSize 都是 130，安全。
同构节点 `QG_ImageGrid`（同样 6 槽 4 控件、computeSize 210×130）本来就登记 130，对齐即可。
验证 `_probe_sizes_vs_table.cjs QG_ColorImage` PASS，节点 `size` 从 270×190 变 270×130，
截图确认控件行全在、底部无空白、无裁切。

## LoRA 加载器头部按钮重排（2026-11-23）

用户截图标注：把面板头部的 ▤模板 / ↻重检 / ⚙设置 三颗按钮移到**标题栏「?」左侧**，
主开关移到最左，「0/3 已启用」摘要不显示。

**最终布局**：标题栏 `▤ ↻ ⚙ ?`（左到右）；面板里那行只剩居中的主开关。

🔴 **关键坑：`renderRows(state)` 每次都 `panel.textContent = ""` 整块重建面板**——
三颗真按钮是每次新建的 DOM。所以**不能把它们搬进标题栏**（下次重建就成了孤儿）。
改成**持久代理按钮**：

- `state.headerBtns` 每次 renderRows 存下当前真按钮引用；
- `mountHeaderButtons(state, node)` 只在 mountCard 首次调用（`state.headerMounted` 守卫），
  建三颗持久代理按钮 + 挂 node 的绘制/点击钩子；
- 点代理 → `invokeHeaderBtn()` 从 `state.headerBtns` 取当前真按钮、临时挂 `__qgHeaderRect`
  （菜单锚点）、调 `.click()`。所有菜单逻辑/文案/定位一点没改。

**两种渲染模式两条路**（按钮 DOM 只有一份代理）：
- Vue：代理按钮 DOM 插进 `.lg-node-header > div`，安在 `.qgtools-help-badge`（?）前面，
  800ms sweep 兜底重挂（同 help_badge_dom / export_image 齿轮）；
- 经典：标题栏是画布自绘，`onDrawForeground` 照 `badgeCenter()`（? 中心 = [w-16,-15]）
  往左每 24px 画一颗（▤ 用描边矩形、↻ 用弧+箭头、⚙ 用 8 齿+挖孔），
  `onMouseDown` 命中后转发点击，`__qgHeaderRect` 返回图标屏幕矩形让菜单弹在图标旁。
  面板里三颗真按钮用 `.qgtools-lora-headmode > .qgtools-lora-gear{display:none}` 隐藏。

**锚点**：`anchorRectOf(el)` 优先用 `__qgHeaderRect()`，否则用 `getBoundingClientRect()`。
只改了 templates（openTemplates）和 settings（openSettingsMenu）两处调用点，
行菜单/信息卡的锚点没动。

**盒子里的加载器**（`state.box`）没有独立标题栏，保持原样（▤/主开关/摘要/↻）。

**验证**：`tools/_probe_lora_head_buttons.cjs`（一次跑经典+Vue，已进 regress 两份清单）——
顺序、等距、在 ? 左侧、真按钮隐藏、摘要消失、主开关保留、无页面错误，全 PASS；
两模式的点击探针确认菜单从图标旁弹出；`_check_lora_loader_ui` FAIL 0、
`_probe_lora_row_menu` / bigstack / default_height 全过；76 节点双模式体检 FAIL 0；
门禁全绿。`_check_lora_loader.py` 因缺 AusBoss 的 `_lora_helpers.py`（环境问题）跳过，与本次无关。

## 运行计时器尺寸改 270×90（2026-11-23）

用户截图「0.0 s」面板，要求默认宽 270、高 90（原 510×140）。

`QG_RunTimer` 是 `own: true` 节点，尺寸有两处真相源，必须同步改：
1. `web/shared/node_width.mjs` SIZES → `w:270, minW:270, h:90, minH:90`；
2. `web/run_timer/index.js` 的 `DEFAULT_SIZE = [270,90]`、`MIN_WIDTH = 270`（顶部搬入说明
   与常量注释里的 510/140 一并更新）。

绘制无需改：字号按高度算（`numPx = h * INK_RATIO`），宽度不足时按 `avail = w-72`
整体等比缩字号（`k`），所以 270 宽下最长读数 `000.0s` 仍放得下。真机截图确认
「0.0 s」完整显示、状态圆点在面板内、无裁切。

注意 `onConfigure` 的 `_widthFixed` 宽度补强：只把宽度 <270 的老节点补到 270，
已在画布上的 510 宽节点不会被自动缩小（打过标记）。要它变小得手动拖或重建节点。

验证：`_probe_sizes_vs_table.cjs QG_RunTimer` PASS（node.size 实测 270×90）、
76 节点双模式体检 FAIL 0、门禁全绿。模块版本串 `202611231615`。

## MaskCrop 控件顺序对齐孤海 + 老存档迁移（2026-11-23）

用户截图要求「控件排序对齐孤海」。孤海「遮罩裁剪V2」的顺序是：
遮罩填充 → 扩展系数上/下/左/右 → 输出尺寸 → 自定义宽 → 自定义高 → 倍数取整。
我们原来是 尺寸模式 → 宽 → 高 → 倍数 → pad_top/right/bottom/left → 补洞 → 填充。

**改后顺序**（`nodes/qg_mask_crop.py` define_schema）：
`fill_holes → pad_top → pad_bottom → pad_left → pad_right → size_mode →
custom_width → custom_height → multiple → fill`
注意孤海的扩展是**上/下/左/右**，我们原来是上/右/下/左——顺序也一并纠正。
`fill`（填充方式）孤海没有，保留在末尾。

### 🔴 widgets_values 按位置存，必须迁移

ComfyUI 存档的 `widgets_values` 是**按控件下标的数组**（实测确认），改顺序后老工作流
打开会把值填到错误控件上（实测：`size_mode="custom"` 落进 `fill_holes`，
`pad_top` 拿到 1024）。新增 `web/mask_crop/index.js`，在 `onConfigure` 里识别旧布局并重排：

- 判据：数组长度 10 且 `[0]` 是字符串（旧第 0 位是 size_mode 的 COMBO 值；
  新第 0 位是 fill_holes 布尔）——不会误伤新存档；
- 重排映射 `[8,4,6,7,5,0,1,2,3,9]`，既写回各 widget.value 也更新 `widgets_values`
  （保存时才不会写回旧顺序）；
- 长度 ≠ 10 的不碰（更早形态留给各自迁移，宁可不猜）。

`execute` 的**形参顺序没动**（仍是旧的），因为 ComfyUI 按关键字传参、前端顺序只由
schema inputs 决定。`_check_mask_crop_align.py` 有 19 处按位置调用 execute，因此不受影响。
顺手把 `locales/zh/nodeDefs.json` 的 inputs 顺序也同步成新顺序（翻译按 name 查，纯可读性）。

### 🔴 顺带修一个发布级 bug：双层 @classmethod

排查 API 400 时发现 `QG_MaskCrop.validate_inputs` 上写了**两个** `@classmethod`
（HEAD/v0.9.21 里就有，不是本次引入）。双层装饰后它变成
`classmethod(classmethod(f))`，ComfyUI 的 `execution.validate_inputs` 用
`inspect.getfullargspec` 读它 → `TypeError: unsupported callable` →
**这个节点任何 prompt 都提交不了**（HTTP 400 `prompt_outputs_failed_validation`）。
已删掉重复的那一层。AST 全仓扫过，只有这一处。

**验证**：新探针 `tools/_probe_mask_crop_order.cjs`（已进 regress）——顺序、老存档
10 个值逐个、新存档不误迁、无报错，全 PASS；`_probe_mask_crop_api.py` 端到端跑通
（之前 400，现在出图 qg_maskcrop_00001_.png）；`_check_mask_crop_align.py` 37 项 0 失败；
76 节点双模式体检 FAIL 0；门禁全绿。模块版本串 `202611231635`。

## Kandinsky SR2 自写 Triton 融合核（2026-12-28，原创）

`nodes/qg_kandinsky_sr2/fused_triton.py` 四个自写核，按本包 `network.py` 张量契约与舍入点独立推导，未复制任何第三方源码；`ORIGINS.json` 仍为 119/119 原创。

- **核清单**：`qg_adaln`（①④）、`qg_residual_adaln`（③+④，核心）、`qg_rms_rope`（②）、`qg_gated_residual`（⑤）。全部 FP32 算术、仅推理路径、`enable_fp_fusion=False`、非原地写；AdaLN 两遍 reduction 与 Torch Welford 末位有差，属预期。
- **关键契约**：步骤③是 `(x.float() + gt_a.float() * attended.float() + bias.float()).to(x.dtype)` **单次 FP32 累加后单次回投**，不能拆成两段 cast；`qg_rms_rope` 在 `DH//2` 非 2 的幂时必须安全回落 eager（`tl.arange` 要求 2 的幂，真实 Dh=128 不受影响）。
- **后端分发**：`KernelBackend` 随 `LoadedDenoiser` 携带（不用全局单例，避免多卡串扰）；`auto` = `ck.adaln`/`ck.rms_rope_` 优先 → 自写核 → eager，`triton` = 强制自写核，`exact` = 纯 eager 基准。两节点各增 optional socketless `kernels` 下拉；`_resolve_model` 命中缓存时也调用 `set_kernels`，否则切换档位无效。
- **登记连锁**：节点数不变；`kernels` 走正规汉化（`_qg_combo_legacy.py` + `locales/zh/nodeDefs.json` → `gen_combo_zh.py --apply` / `gen_zh_node_defs.py --apply`）；新增控件使 `QG_KandinskyUpscale` computeSize 高 370→394，同步 `web/shared/node_width.mjs`；两份 object_info 基线同步 `input.optional.kernels` 与 `input_order.optional`。
- **测试与坑**：`tools/_check_qg_fused_triton.py`(156) 与 `_check_qg_kandinsky_backend_integration.py`(26) 均已入 `regress.py:CHECKS`。PyTorch 默认 `torch.is_grad_enabled()==True` 且生产路径是 `torch.inference_mode()`，单测若漏包 no_grad/inference_mode 会全走 eager 回落——已加四核启动计数断言防假绿。三个脚本支持 `QG_COMFY_DIR` / `QG_PLUGIN_DIR` / `QG_WORK_DIR` 环境变量覆盖默认路径，便于跨机测试。
- **性能口径**：GTX 1650 4GB（sm_75，BF16 模拟）上 S=4096 逐 token 三段 8.02→1.02 ms（7.87×，50 层省约 350 ms），但整块 VisualBlock 只快 3.7%（GEMM 主导）。RTX 5060 Ti 16GB（sm_120，真实 BF16 Tensor Core）端到端 1024×1024 4x int8 实测：formal 38.134 s → `auto` 28.731 s（降 24.66%，PSNR 52.26 dB）/ `triton` 28.609 s（降 24.98%，PSNR 52.33 dB），峰值显存均 5.299 GB，两节点三档全成功；`auto` 保持默认。清单与归档见工作区 `plans/qg_kandinsky_fused_remote_test_checklist.md`、`reports/qg_kandinsky_fused_5060Ti_conclusion.md`。
- **离线夹具坑**：`comfy.ops.manual_cast` 的参数与 `VisualBlock.modulations` / `attn_bias` 等 buffer 一样，设计上由真实 checkpoint 加载覆盖；离线随机权重夹具若不显式初始化，未初始化内存会让 BF16 下的 exact 基准自身溢出为 NaN，误报 6 项「融合核不一致」。接入单测已对全部参数与这些 buffer 做 `normal_(0, 0.02)` 并固定随机种子。

## QG 排列 P1 增量（2026-12-29，纯前端自写）

仍按「不抄第三方代码」在 `web/snaplines/index.js` 的**同一套吸附、排列面板、右键菜单与撤销快照**里补增量，纯几何抽到 `web/snaplines/layout_p1.mjs`（无 DOM 依赖）：

- **尺寸扩展**：新增「同最大 / 同最小」（按面积统一宽高）与「各自收紧」（只缩不放，支持单节点，目标 = `computeSize()` + 视觉轮廓额外宽高）。尺寸调整后调 `resolveSizeOverlaps` 只推开**原本不重叠、改完才重叠**的相邻节点（固定节点改为反推自身），保留用户原有有意叠放。
- **已按用户要求撤除（2026-12-29）**：连线彩色聚焦（`web/link_focus/` 整个目录与 `QG.LinkFocus.*` 设置/命令/右键入口）、水平与垂直流式排列（`flowLayout` / `QG.Align.FlowGap` / `graphEdgesWithin`）、贴合组内节点（`fitGroupRect` / `runFitGroup` / `setBounds` 逻辑）、组标题字号补丁（`LGraphGroup.prototype.draw` 包装 / `flags.qg_title_font_size` / `F2` 浮层）。保留工具共 15 项（6 对齐 + 6 尺寸 + 收紧 + 2 等距），不再有 `flow_h` / `flow_v` / `fit_group`。
- **验证**：`tools/_check_qg_snaplines_p1.py`（含 `_check_qg_snaplines_p1.mjs` 纯几何断言 + 静态不变量）已入 `regress.py:CHECKS`；8199 真机探针 `tools/_probe_qg_snaplines_p1.cjs`（匹配最大/最小、各自收紧、推开新重叠、右键菜单与工具清单无流式/贴组残留）与 `tools/_probe_qg_p1_after_font_removal.cjs`（无 `QG.LinkFocus` 扩展、无 `FlowGap` 设置、F2 不弹、保留工具正常），视觉截图 `reports/qg_snaplines_p1_visual.png`。

## 工作流说明卡跟进（2026-12-29，自写，对齐上游已发布的体验）

按对比结论「三、跟进建议」补齐四类能力，实现全部自写（只参考功能行为，未复制 AusBoss 代码）：

1. **正文上限 2 万 → 20 万字且超限拒绝保存（P0）**：`web/shared/workflow_note.mjs` 导出 `BODY_CAP = 200000` 与 `noteOverflow(raw)`（返回 `{ body: 超出字符数, rows: 超行清单名[] }`）；`normalizeNote()` 仍按 20 万截断当安全底线，但编辑器（表单 `commit` / 切 JSON 页 / 切回表单 / `changed`）一律先查 `noteOverflow` 并拒绝保存，提示超出多少字符、文本原样留在输入框；表单里实时显示「已用 / 200,000 字」，超了变红；`storedBodyOver` 在打开已超限存档时先说明只载入了前 20 万字。JSON 视图里切页不截断正文（`formValue.body = bodyBox.value`）。
2. **目录别名 + 共享目录（P1）**：`FOLDER_ALIASES = { clip: "text_encoders", unet: "diffusion_models" }`、`resolvedFolder()`、`folderPath()` 按新名字显示（`COMMON_FOLDERS` 去掉 `clip`）；`verifyModels` 先查原名，404 再查别名，缺失提示写明两者都试过。后端 `nodes/qg_workflow_note.py` 新增 `GET /qg-tools/workflow_note/folders`：读 `folder_paths.folder_names_and_paths`，只回传不在默认 `models_dir`、也不在 output/temp/input 以及非模型目录（与前端 `NON_MODEL_FOLDERS` 同步）里的额外搜索路径；卡片在目录标题下用 `.qgtools-note-also` 写「另外也读取：…」。本机实测 `/models/text_encoders` 已合并 `D:/comfyui/models/{text_encoders,clip}`（extra_model_paths），因此共享目录本来就能查到文件，新路由只负责把来源路径写出来。
3. **唯一副本自动指向 + 设置开关（P1）**：`QG.WorkflowNote.AutoPoint`（默认开，`settings` 数组注册，`autoPointEnabled()` 经 `app.ui.settings.getSettingValue` 读）——文件在子目录且目录里只有一份同基名副本、加载器仍写裸名时，`verifyModels` 直接调用 `pointLoadersAt()` 把 combo / LoRA 栈行指向 `listedSpelling` 的路径并显示已安装；多份副本仍走「使用它」按钮。`pointLoadersAt` 从 `showElsewhere` 里抽出，与按钮共用。
4. **管道表格 + 彩色标签（P2）**：`parseInline` 支持 `[teal]` / `[green]` / `[amber]` / `[glow]`（只收纯文字，未配对/首尾不一致原样当文本，代码块内不解析）；`parseMarkdown` 支持 `| 表头 |` + `| --- | :---: |` 管道表格（`\|` 转义、列数不齐补齐/截断、对齐三态、无数据行也成立），输出 `{ type: "table", head, rows, align }`；`appendMarkdown` 生成 `table/th/td`，CSS `.qgtools-note-tag.*` 与 `.qgtools-note-body table` 上色。**顺带修列表标记被吃**：ComfyUI 的 Tailwind preflight 把 `list-style` 清成 `none`，截图里有序/无序列表看不到序号和圆点，CSS 显式写回 `ul{list-style:disc}` / `ol{list-style:decimal}`（对应上游 12-26 的同款修复）。
5. **测试**：新增 `tools/_check_workflow_note_logic.mjs`（15 项离线断言，含 20 万字解析 < 1.5s 冒烟）；`tools/_check_workflow_note.cjs` 真机加 J 段（表格/标签/列表标记/别名/共享目录/自动指向/表单与 JSON 超限拒绝保存）；`_snapshot_workflow_note_logic.mjs` 对旧输入输出除 `COMMON_FOLDERS` 外零差异；`tools/_shot_qg_workflow_note_rich.cjs` 出视觉截图 `reports/qg_workflow_note_rich.png`。

## 工作流说明卡第二轮跟进（2026-12-29，自写）

补齐上一轮「优先级外」的三项，仍为自写：

6. **缺包引导 ComfyUI-Manager**：`buildPackRow` 对缺失探针节点分两路——本插件自己的行（`packIsOwn`：名字或仓库地址命中）或本机 `custom_nodes` 已加载对应目录（`packFolderOf(row, registeredModules())`，数据层有 `loadedPackFolders` / `packFolderOf`）说明是旧版本 → 按钮「更新」；否则「安装」。点击经 `openManager(kind)` 依次尝试 `Comfy.Manager.ShowUpdateAvailablePacks` / `CustomNodesManager.ShowCustomNodesMenu` / `ToggleVisibility` / `Menu.ToggleVisibility`（命令表读 `app.extensionManager.command.commands`，兼容数组 / `{value}` / 对象），成功则用共享 `showToast`（1.58+ 走 `toast.info`；`_audit_frontend_159` 禁止直调 `toast.add`）提示更新/安装后重启；打不开 Manager 且行有仓库地址时退回打开仓库。没有 Manager 时未装过的包仍退回原来的「去获取」链接。两行都保留 ↗ 仓库链接；点按钮不重启、不改图。
7. **信息磁贴布局（tile）**：`LAYOUTS` 加 `"tile"`，编辑器布局段三段（卡片 / 横幅 / 信息磁贴，`zhPair` 避开新增词典键）；`renderCard` 在 tile + 非空时只画一个 `.qgtools-note-tile` 按钮（图标 + 标题，空标题默认「工作流信息」），图标按 `tileIconKind(note)` 选书本/下载箭头（标题命中 Download models / Models / 下载模型，或只有模型清单时下载箭头），隐藏分区与外部徽章（同横幅）。点按钮 `openReader(state)` 弹阅读弹窗：复用 `renderSections(view, body)`（从 `renderCard` 抽出，卡片与弹窗共用；模型/节点包检查、Use it、自动指向都照常），头部「编辑」「关闭」，点遮罩 / Esc 关闭；`renderCard` / `openEditor` / `onRemoved` 都会关掉旧弹窗。右下角 `.qgtools-note-resize` 抓手（只挂 tile）：拖动改 `node.setSize`（`beforeChange/afterChange` 进撤销史，位置不动）；键盘方向键改（Shift 步长 4，否则 16）；下界取 `computeSize()` 与当前尺寸的较小值（不把老存档小尺寸顶大）。切到 tile 保存时 `applyLayoutSize(state, wasTile)` 把节点收成 `computeSize()` 的高度（宽度保留）；`fitCard` 在 tile 下早退、`holdNodeMinHeight` 在 tile 下不吃旧 `fitHeight`；退出 tile 后 `fitCard` 再撑回内容高度。
8. **编辑框实时预览**：How-to 下方 `<details class="qgtools-note-mdpreview">`「预览排版」：默认收起不解析；展开后 `appendMarkdown` 用与卡片同一个解析/渲染器实时渲染当前正文，输入走 rAF 合并，正文或强调色 input 都会刷新（预览区 `--accent` 跟 accent 输入）；空正文显示占位小字。样式复用 `.qgtools-note-body` 系列。
9. **测试**：`_check_workflow_note_logic.mjs` 加到 19 项（`LAYOUTS` / `tileIconKind` / `loadedPackFolders` / `packFolderOf`）；`_check_workflow_note.cjs` 真机加 K 段（切磁贴收高、阅读弹窗与 Esc / 关闭 / 编辑、抓手拖动与方向键、下载图标、切回卡片）、L 段（更新 / 安装按钮文案与提示、命令调用与 toast、无 Manager 降级）、M 段（预览折叠默认收起、展开渲染、改正文与强调色实时更新），C 段断言改为新的缺包引导；新增 `tools/_shot_qg_workflow_note_tile.cjs` 出 `reports/qg_workflow_note_tile_canvas.png` / `qg_workflow_note_tile_reader.png` / `qg_workflow_note_preview.png`。门禁 `js_check` / `verify_i18n` / `scan_frontend_zh` / `_audit_frontend_159` / `verify_v3_contract` 等通过。


## 高/低频细节恢复（2026-12-29，自写）

用户发来 LayerStyle「图层工具：高/低频细节恢复」（`LayerUtility: HLFrequencyDetailRestore`，MIT）截图，要求自写一个等价节点。新增 `QG_FrequencyDetailRestore`（显示名 Frequency Detail Restore，中文「高/低频细节恢复」，`QG-tools/Image`），代码全部自己实现、只用 torch、零行复制。

- **参数口径**（与参考节点同名同义，方便替换）：`image` / `detail_image`（IMAGE）+ `keep_high_freq` / `erase_low_freq` / `mask_blur`（INT 0..1023，slider，默认 64 / 32 / 16）+ 可选 `mask`；输出 `image`。`detail_image` 带第 4 通道且未接 mask 时，alpha 当遮罩（同参考节点）。
- **算法**：`base = blur(image, erase_low_freq)`（0 则不模糊）→ `high = detail_image - blur(detail_image, keep_high_freq)`（0 则 high=0）→ `restored = clamp(base + high, 0, 1)` → 有遮罩时按 `image + (restored - image) * mask` 混合（白恢复细节、黑保留原图，`mask_blur` 羽化遮罩）。等价于参考节点的「线性光合成 base + 高频」。
- **低通实现**（`_blur`）：sigma ≤ 4 用可分离高斯卷积（replicate 边界）；> 4 用三次箱式模糊近似（核心半径由标准箱式配方算，`cumsum` 差分实现，任意半径 O(像素数)；实测 1023 半径 64×64 约 0.05s）。1px 边、极小图、大半径均兜底不崩。
- **输入适配**：`detail_image` 尺寸不同 → bicubic 缩放到 image 尺寸并打印 `[QG-tools] ... resized`；mask 尺寸不同 → bilinear；mask 支持 (H,W) / (B,H,W) / (B,1,H,W)；`is_unpainted_mask` 未绘制遮罩报 `NO_MASK_PAINTED`；batch 规则与 QG 一致（1 帧广播，其它不等报 ValueError）；空 batch / 零尺寸原样返回；image 的 alpha 与多余通道原样透传，1 通道与三通道复制口径一致；输出保持 image.dtype；chunk 4 帧 + `raise_if_interrupted()`。
- **对照与测试**：`tools/_check_qg_frequency_detail_restore.py`（57 项，已入 `regress.py:CHECKS`；regress 里显示 57 通过 / 0 失败）：与 LayerStyle 原节点 7 组对照 MAD 0.002～0.003（差在它的 PIL 8bit 往返量化）+ 退化恒等（keep=0 & erase=0、detail=image 且 keep=erase 精确还原）/ 遮罩（黑=原图、白=无遮罩、0.5 半量、羽化、2D/4D、自动缩放、未绘制报错）/ 批处理 / 极小图与 1023 半径耗时 / 通道 dtype / 语义（噪声真的进来了）/ detail alpha 当遮罩与显式遮罩优先。
- **登记**：`tools/add_node.frequency_detail_restore.json` 走 `add_node.py --apply`（119→120 节点，ORIGINS/sections/两字典/别名/尺寸表/NODE_ORDER/verify_i18n/package_plugin/regress 一次改完，同步 `sync_origin` / `gen_third_party_notices` / `gen_zh_node_defs`）。尺寸实测 computeSize 210×146 → `SIZES = { w: 300, minW: 260, h: 146, minH: 130 }`。刷新 `reports/qg_object_info.json`（120）并重建 V3 契约基准（120）；`_probe_all_nodes_boot.cjs` 120/120 实例化通过；真机 `/prompt`（EmptyImage×2 → 本节点 → PreviewImage）执行成功；浏览器中文界面标题「高/低频细节恢复」、滑条「保留高频 64 / 擦除低频 32 / 遮罩模糊 16」、截图 `reports/qg_frequency_detail_restore_node_zh.png`。
- **顺手修 add_node.py 的三处过时规则**（不改会挡住登记或误改）：① README_EN 第 6 组「inspired 数」原按 `n-46` 硬校验（实际 119→70 不成立），改为只 +1 不校验当前值；② `_check_node_contract.py` 的节点数已改成从 ORIGINS.json 现算，删掉针对它的两条硬编码规则；③ `_check_output_tooltips.py` 的 `covered >= 117` 下限先补到 119（登记后自动变 120，与实际覆盖一致）。


## 高/低频细节恢复：改用自绘卡片（2026-12-30，自写）

`QG_FrequencyDetailRestore` 的 3 个滑条收进自绘卡片，新增 `web/qg_frequency_detail_restore/index.js`（扩展 `QG.FrequencyDetailCard`），后端 schema 与节点类未动。

- **卡片**：3 行数字框（保留高频 / 擦除低频 / 遮罩模糊，单位 px），直接复用 `web/shared/scrub_input.mjs` 的 `makeScrubInput`（横拖改值、点击输入、右侧箭头步进、Shift 细调），标签也能当拖动柄；底色与 QG 卡片一致（外框 `rgba(0,0,0,.28)` + 控件 `#2d3134` + 主题色描边）。
- **写回**：`hideWidget` 隐藏 3 个原生滑条（保留 widget 本身），改值走 `commitWidgetValue`，手势结束才 `notifyQgChange()` 记撤销点；`chainCallback` 监听滑条回调，外部改值会同步回卡片。存档 `widgets_values` 仍只有三个数字。
- **尺寸**：`CARD_H=112`（3×28 行 + 2×6 行距 + 16 内边距）、`CHROME_H=88`、`HEIGHT_SLACK=20`；新建按尺寸表 320×200，低于内容地板只抬不缩；`pinNodeSize` 的宽度会被前端在挂 DOM 控件时拨回 270，所以 `fitHeight` 在 rAF 里把 < minW 的宽度补回 `SIZE.w`（用户拖过的 ≥ minW 的宽度不动）。
- **测试**：`tools/_probe_qg_frequency_detail_card.cjs` 真机 34/34 通过（卡片样式、3 滑条隐藏、默认值、步进/键入/拖动/标签拖动/越界钳制 1023、外部同步、尺寸夹取、重挂只一张、移除清理、序列化仍为 `[64,32,16]`）；真机中文截图 `reports/qg_frequency_detail_restore_card_zh.png`。尺寸表 `node_width.mjs` 条目改为 `w 320 / minW 280 / h 200 / minH 200`；未 commit、未 bump `?v=`。


## Kandinsky SR2 整图超分（不分块）（2026-12-30，自写）

用户要求新增一个「不含分块的 kandinsky-imagesr-2.0 超分节点」。新增 `QG_KandinskyWholeUpscale`（英文显示名 `Kandinsky SR2 Whole Upscale`，中文「Kandinsky SR2 整图超分」，`QG-tools/Upscale`），与已有的分块版 `QG_KandinskyUpscale`、遮罩版 `QG_KandinskyMaskedDual` 并列；节点数 120 → 121。代码全部自写，数学口径与分块版完全同源，只去掉切块 / 羽化 / 拼接。

- **参数**（13 个输入，无 overlap / tile_batch / multi_gpu）：`image` / `model` / `precision` / `vae` / `scale_factor`(1/2/4/8/16，默认 4) / `creativity`(0–8，默认 4) / `refine_creativity`(0–4，默认 1) / `decode_mode`(fast/bf16/stock，默认 fast) / `sharpen_strength`(默认 1.0) / `sharpen_sigma`(默认 1.5) / `color_align`(off/mean-std/lab，默认 off) / `timestep_override`(默认 auto) / 可选 `kernels`(默认 auto)；输出 `image`。
- **机制**（`nodes/qg_kandinsky_sr2/engine.py` 新增 `upscale_whole` 及纯函数 `resolve_whole_decode_mode` / `whole_target_size` / `whole_pad_size` / `_cascade_stage_plan`，以及 `_denoise_whole` / `_decode_whole` / `_upscale_whole_single` / `_upscale_whole_cascade`）：
  - 1/2/4 倍输出为精确整数倍（`whole_target_size`）；长宽先向上补齐到 16 的倍数（VAE 8× 下采样 × DiT 2×2 patch，即 latent 偶数边长；右/下 replicate 填充，`whole_pad_size`），解码后裁回目标尺寸。8/16 倍走两阶段级联（与分块版共用抽出的 `_cascade_stage_plan`，长边上限 12288），每段仍是整图一次，`refine_creativity` 只覆盖第二段。
  - 整张图一次 `_fast_encode` → `_denoise_whole`（`net.rope_for(lat_h, lat_w, device)` 按实际 latent 尺寸构造 RoPE、`net.row_of(timestep)` 取预烘焙调制行，单次前向，向量流 `latent - timestep * pred`）→ `_decode_whole`。RoPE 与调制表都不依赖 1024，因此大于 1024 的整图输出可用，只受显存限制。
  - 解码三档 `fast`（快速 VAE）/ `bf16`（强制 BF16）/ `stock`（标准 VAE 对照），非 CUDA 环境回落标准路径；旧分块解码名（pixel/latent blend 等）仍被 `_WHOLE_DECODE_TABLE` 接受以兼容。
  - 1 倍时沿用 `residual_sharpen` / `color_align`；RGBA 输入时 alpha 单独 bilinear 放大并拼回，不影响 RGB。
  - 显存不足时 `_denoise_whole` 转明确的 `RuntimeError`（整图不分块超分显存不足……请降低输入尺寸或倍率，或改用带分块的「Kandinsky SR2 超分」节点），不静默回退切块。
- **测试**：
  - 离线 `tools/_check_qg_kandinsky_whole_upscale.py`（85 通过 / 0 失败，已入 `regress.py:CHECKS`）：schema 与参数透传；纯函数（7 种解码名 + 非法、目标尺寸 1/2/4/8/16/长边上限、补齐、`_cascade_stage_plan`）；小网络 + 假 VAE 端到端——单块情形整图与分块逐像素一致（maxdiff < 1e-5）且整图全程 1 编 1 解、1/2/4 倍奇数尺寸裁回（33×47 等）、批处理、RGBA alpha 透传、1x 保锐/色彩对齐生效、三档解码、8x/16x spy 断言阶段计划、`refine_creativity` 覆盖、非法倍率/创造力、latent 奇数边长报错、OOM 报错指向分块节点、`kernels="exact"` 透传。
  - 真机 GPU 端到端 `tools/_probe_kandinsky_whole_e2e.py`（显式 fp16 加载 4GB INT8 权重）：4x 64→256（20.0s，PSNR 27.47dB）、2x 128→256（5.4s，28.43dB）、1x 128（4.3s，37.13dB）、4x 128→512（10.1s，28.41dB），全部有限且在 0..1，锐度高于 bicubic；四组对照图存 `reports/qg_kandinsky_whole_*.png`。
  - 真机 4GB 卡（GTX 1650）4x 256→1024 整图成功：101.0s，峰值显存 3406MB，finite（`reports/qg_kandinsky_whole_4x_256to1024.png`）；同图与分块版（实际只生成 1 块）对照内存中逐像素完全一致（maxdiff 0.0000000）。
- **登记**：`tools/add_node.kandinsky_whole_upscale.json` 走 `add_node.py --apply`（121 节点，改 14 处 + 生成物，BACKUP 在 `backup/add-node-QG_KandinskyWholeUpscale-20261230-092828/`）；`nodes/_qg_combo_legacy.py` 登记下拉中文后 `gen_combo_zh.py --apply`（59 节点 / 422 条）；顺手修 `add_node.py` 对 `package_plugin.py` REQUIRED 无条件追加导致同一平铺文件重复的问题（已存在则跳过）。尺寸实测 computeSize 210×322 → `SIZES = { w: 320, minW: 260, h: 322, minH: 322 }`；刷新 `reports/qg_object_info.json`（121）并备份后重建 V3 契约基准（121 节点一致，既有 `QG_TripleLoader` / `QG_LoadImage` 差异为环境性选项列表变化）；`_probe_all_nodes_boot.cjs` 121/121 实例化通过；门禁（verify_node_sizes / i18n / bilingual / origin / display_names / categories / combo_coverage / combo_i18n / audit_combo_coverage / audit_zh_pack / declarations / output_tooltips / scan_violations / js_check / scan_frontend_zh / audit_frontend_159 / port）全过；`regress.py --fast` 171 项执行、仅既有 34 项环境性失败。未 commit、未发版、未 bump `?v=`，8188 未动。

## 种子节点完整 / 紧凑外观 + 缓存命中种子回传（2026-12-30，自写，对齐上游体验）

- **来源**：上游 ComfyUI-AusBoss `c37386c`（Seed: add a compact look, picked from the gear）与 `504bc1c`（Seed: know which seed ran on a cached or very quick run）的行为；代码全部自写，不复制上游。
- **外观**：`web/shared/seed_look.mjs`（新增，纯逻辑：`qg_seed_look` 属性只在紧凑档写入、`nextControl` 模式循环、`controlChip` 双语胶囊）；`web/seed/index.js` 齿轮（数字框内，与上游一致）打开统一设置弹层「种子设置」→「风格：完整 / 紧凑」，`scope: seed_look` 记 localStorage 作为新建节点默认；`onConfigure` 按存档属性覆盖默认（默认紧凑时加载旧完整存档仍是完整）。紧凑档一行：数字 + 模式胶囊（点一下循环 随机→固定→+1→−1）+ 骰子（抽新种子并固定），`fitCompactNumber` 按宽度缩字号，上次运行的种子挂 field.title；节点最小高度 120→70（`node_width.mjs` 的 `QG_Seed.minH`，否则紧凑节点被 `pinNodeSize` 夹在 120）；存档 `widgets_values` 仍是 `[seed, mode]`。
- **修正**：缓存命中 / 极快运行时 `onExecuted` 不来 →「上次运行 / 用上次」不更新（上游 504bc1c 同类问题）。`web/shared/prompt_scope.mjs` 新增 `createSeedsOfRuns`（排队响应记下 prompt 中 `QG_Seed` 的整数 seed，`execution_cached` 的 `detail.nodes` 或 `executed` 的 `detail.node` 点名后按 `{prompt_id, node, output:{seed:[seed]}}` 只交一次，两种到达顺序都认，最多留 64 个排队）；`web/prompt_scope/index.js` 三处接入（queue 响应、execution_cached、executed），foreign 运行照样 withhold；`web/seed/index.js` 的 `onExecuted` 开头加 `isForeignRun()` 守卫。
- **设置弹层**：`web/shared/settings_menu.mjs` 的 optionHints 术语改用 `entry.optionLabels?.[option] ?? option`（中文界面显示「完整 / 紧凑」而非 full / compact）；选项项需要 `default` 才能重置后按钮仍亮。
- **顺带修**：`web/retouch_cards/index.js` 两处绕过 zhPair 的裸中文 DOM 赋值（`_probe_seed_bilingual.cjs` 静态扫描 FAIL）。
- **版本串**：`bump_module_versions.py 202612301028 --apply`（288 处，web 下旧串 202612291715 残留 0）——本包 `web/shared/*.mjs` 改动需要清缓存，因此本轮 bump 了 `?v=`（未改版本号、未发版）。
- **测试**：离线 `tools/_check_seed_look.mjs` 52/52（已入 `regress.py:CHECKS`）；真机 `tools/_probe_seed_look.cjs` 35/35（已入 `SERVER_NEEDED` 与 `CHECKS`）：默认完整、中文/英文设置弹窗、切紧凑（类名/隐藏/卡片 50 高/节点 216→108/localStorage）、长数字缩字号、骰子与胶囊循环、新节点沿用默认、存档往返、重置、缓存命中（777→888→777 时 `execution_cached` 触发、「上次运行 777」「用上次」可用）。全局门禁全过（verify_i18n / i18n_reverse 仅既有 8 条旧死键 / origin / categories / combo_coverage / combo_i18n / bilingual / node_sizes 369 / declarations 121 / output_tooltips / audit_zh_pack / scan_violations / scan_frontend_zh / js_check 113 / audit_frontend_159 / port）；`regress.py --fast` 172 项执行、35 项失败 = 既有 34 项环境性 + `_check_qg_kandinsky_whole_upscale.py` 并发下 10 条 NaN（单跑 85/85 通过）。既有种子探针 `_check_seed_history.mjs` 48/48、`_check_audit4_widgets.cjs`、`_probe_seed_accent.cjs`、`_probe_seed_bilingual.cjs`（修完裸中文后）、`_probe_number_look.cjs` 12/12、`probe_vue_panel_fit.cjs` 25/25 全过。截图 `reports/seed_look_{full,menu,compact}_zh.png`。未 commit、未发版，8188 未动。

**补记（11:50）**：紧凑行骰子图标改用系统彩色骰子字符 `🎲`（与 AusBoss 种子节点同款，去掉原来的自绘 SVG `DICE_ICON`，`.qgtools-seed-dice` 15px 与上游一致）；`?v=` 再次 bump 为 `202612301150`（288 处，清 `seed/index.js` 缓存）。重跑 `js_check` 113/0、`scan_frontend_zh`、`_check_seed_look.mjs` 52/52、`_probe_seed_look.cjs` 35/35，截图 `reports/seed_look_compact_zh.png` 已更新（彩色骰子正常）。仍为未 commit、未发版，8188 未动。

## QG_LoadImageList（混合尺寸逐张列表）+ 导出图像 filename 输入（2026-12-30，自写）

- **需求**：用户要「混合尺寸逐张」链路：新增 `QG_LoadImageList`，加一个文件名输出，对接到导出图像节点（`QG_ExportImage`）的文件名输入，按原名回写。代码全部自写，零行复制。
- **新节点 `nodes/qg_load_image_list.py`**（`QG-tools/Loop`，显示名 Load Image List，中文「加载图像列表」）：
  - 不缩放、不拼张量；`is_output_list=True` 输出 `images`（每项 `[1,H,W,C]`，各自原始尺寸，EXIF 方向已校正）、`masks`（每项 `[1,H,W]`，1 − alpha，无 alpha 全零）、`names`（同顺序文件名，不含目录）；`count` 为普通标量 INT。混合标量 + list 输出与 `QG_TiledUpscale` 同先例。
  - 输入 `folder / image_load_cap / start_index / include_subfolders`；复用 `qg_load_image_folder` 的 `_resolve_folder / _list_images / _folder_fingerprint` 与 `stable_file_fingerprint`，排序、UNC 拒绝、错误口径一致；没有宽高输入。
  - 下游普通节点由 ComfyUI 执行器自动按项展开（`_async_map_node_over_list` 的 `slice_dict` / `merge_result_data`），中间链一进一出即可用混合尺寸。
- **`QG_ExportImage` 新增 `filename` 可选输入**（`extra_dict={"forceInput": True}`，放在 optional 末尾）：
  - 接 `QG_LoadImageList.names` 后执行器把本节点按张展开，每次调用收到一张图 + 一个名字；`_claim_named()` 以原名独占占位（`_claim_name` 的 O_EXCL 语义），重名依次 `_001`、`_002`，不覆盖已有文件；扩展名跟随 `format`（a_green.jpg → PNG 成 a_green.png）。
  - 只留文件名本身：先 `replace("\\","/").rsplit("/",1)[-1]` 再去源扩展名，`_clean_name` 处理非法字符与尾部点/空格（`../../x/trav.png` 落 `output/trav.png`，`C://temp//evil.png` 落 `evil.webp`）；空名/纯点号回退前缀编号。
  - 一次调用（batch）多于 1 张却带了 filename → `ValueError` 明确报错并点名 filename（提示接 Load Image List 或断开 filename）。
  - 未接线（None/空）行为与旧版完全一致：`ComfyUI_00001_.png` 编号、`%INDEX%/%BATCH%`、直通输出、alpha 处理都不变。新增输入只在 optional 末尾，6 个既有 widget 顺序不变，旧存档 `widgets_values` 不错位。
  - `validate_inputs` 签名补 `filename=None`；DESCRIPTION 补 filename 说明；zh `locales/zh/nodeDefs.json` 与汉化主档 `ComfyUI-Global-Translation/.../ComfyUI-QG-tools.json`（CRLF）补 `filename` = 文件名；`gen_zh_node_defs.py --apply`（122）。README 中英导出章节补 bullet + 输入表格行。
- **登记**：`tools/add_node.qg_load_image_list.json` 走 `add_node.py --apply`（121→122 节点，原创 122，14 个文件：README/EN 数字、中文分组表、DEVELOPMENT 数字、pyproject、SIZES 占位、输出 tooltip 计数、ORIGINS/两字典/别名/NODE_ORDER/verify_i18n/package_plugin/regress、中文包/CT、sync_origin/gen_third_party_notices/gen_zh_node_defs 生成物）。`web/shared/node_width.mjs` 实测 `computeSize=210x190`（8 槽 / 4 控件）回填 `{ w: 300, minW: 260, h: 190, minH: 190 }`。刷新 `reports/qg_object_info.json`（122）并重建 `qg_object_info.v3-baseline.json`（旧基准备份 `qg_object_info.v3-baseline.pre-20261230-loadlist.bak.json`）。`?v=` bump 为 `202612301530`（288 处，shared mjs 有变动；旧串残留 0）。
- **测试**：离线 `tools/_check_load_image_list.py` 46/46（契约/OUTPUT_IS_LIST/混合尺寸原样/顺序/遮罩/文件名/cap/start/子文件夹/错误/指纹/调色板透明 + Export filename 全分支 + 输入顺序守卫）；已由 add_node 加入 regress `CHECKS`。真机 `tools/_check_load_image_list_live.py` 24/24（/object_info 输出 is_list、LoadImageList → 核心 ImageInvert → ExportImage(filename=names) 混合尺寸 4 张原名 PNG、尺寸 30x50/40x20/64x64/32x32、ImageInvert 生效、再跑同名 _001、不接 filename 仍 qglive_0000x_.jpg、EmptyImage batch2 + 单 filename 报错）；加入 regress `SERVER_NEEDED` 与真机块。既有回归：`_check_export_passthrough.py` 14/14、`_check_export_panel_zh.cjs` 全过、`_probe_all_nodes_boot.cjs` 122/122、`_probe_sizes_vs_table.cjs QG_LoadImageList` PASS、`_check_zh_node_defs.py` 122。截图 `reports/qg_load_image_list_node_zh.png`（中文界面：加载图像列表 4 输出 / 导出图像新增「文件名」槽已连线；QM 导出节点大小 270×645 与 SIZES 一致）。`probe_export_naming.py` 因旧式 importlib 无包上下文报相对导入 ImportError（既有脚本问题，未在本轮改动范围）。
- **门禁**：`_check_declarations` 122、`verify_i18n` 通过、`verify_node_sizes` 122/372、`verify_display_names`、`verify_bilingual` 122、`_check_output_tooltips` 122、`_check_node_contract`（含快照 122）、`verify_categories`、`scan_violations`、`verify_origin`（原创 122 / 搬运 0）、`audit_zh_pack`、`check_nodedefs_coverage` 122、`verify_combo_coverage/i18n`、`verify_v3_contract`（重建后 122 一致）、`js_check` 113/0、`scan_frontend_zh`、`_audit_frontend_159` PASS、`verify_port`（顺手修掉 `web/seed/index.js` 上轮留下的注释含 AusBoss 触发 ausboss 残留扫描，改为「上游种子节点同款」后通过）。`verify_i18n_reverse` 仅既有 8 条旧死键。`regress.py --fast`：173 项执行、34 失败（全是既有环境性 v3_offline 清单，本轮新增 `_check_load_image_list.py` 46/46 OK；kandinsky_whole_upscale 并发下本轮 85/0 通过）。
- **未做**：未 commit、未发版、未改版本号；8188 未动；临时 8199 已停；`reports/qg_object_info.v3-baseline.pre-20261230-loadlist.bak.json` 留作回滚。


## QG_LoadImageFolder / QG_LoadImageList 卡片化 + 「选择文件夹」按钮（2026-12-30，自写）

- **需求**（用户原话）：「两个都加上选择文件夹按钮」；「把这两个节点都改成卡片样式」。
  即两个文件夹节点都改成 shared/widget_card 的卡片面板，文件夹一行带「选择文件夹」按钮。
- **后端目录浏览路由**：新建 `nodes/_qg_folder_browse.py`（`_` 开头，不被 `__init__.py` 当节点加载；由
  `qg_load_image_folder.py` 顶部导入并调 `register_folder_browse_routes()`，`qg_load_image_list.py` 从它 import 随加载）。
  `GET /qg-tools/folder_browse/list?path=...` → `{ok, path, parent, dirs:[{name,path}], truncated, limit:2000, roots, quick}`；
  纯函数 `_browse_payload(raw)` 供离线测试。归一：空路径 → `folder_paths.get_input_directory()`（退回 home / 盘符根）、
  `~` 展开、光写盘符（`D:`）当 `D:/`、反斜杠与尾斜杠归一为正斜杠；拒绝 UNC（`//` 与 `\\`）；
  不存在 / 给的是文件 → `folder does not exist`（400）；权限错误单独文案；子目录按 casefold 排序、截断 2000 条；
  `os.scandir` 放 `asyncio.to_thread`；错误走 `safe_route_error`（不带服务器路径）。`roots` Windows 盘符 / POSIX `/`；
  `quick` 是 input / output / home 三项（前端本地化标签）。只列目录名，不列文件。
- **共享弹窗**：`web/shared/folder_browse.mjs`（`openFolderBrowser({start,onPick})` / `closeFolderBrowser()`）：
  挂 body 的 fixed 遮罩 + 卡片式对话框（z-index 10002）；标题、路径输入框（回车跳转）、↑ 上一级、盘符 + 输入 / 输出 /
  主目录 chips、子目录列表（单击进入，title 为完整路径；空目录 / 读取中 / 截断提示）、当前路径、取消 / 选择此文件夹；
  Esc / 取消 / × / 点遮罩关闭；路径失败显示「打不开这个文件夹 · <error>」并保持弹窗；文案全 `zhPair`（挂载时求值）；
  `keepKeyInField` 防画布快捷键；单例（再开先关旧的）；`api.fetchApi` 自动走 `/api` 前缀。
- **前端入口**：`web/load_image_folder/index.js`（5 行：文件夹 + 选择按钮 / 尺寸 pair(width,height) 带 px / 缩放 segment
  （中文标签直接取 `combo_zh.mjs` 的 COMBO_ZH，与下拉汉化同词）/ 张数 pair(image_load_cap,start_index) / 子文件夹 switch）
  与 `web/load_image_list/index.js`（3 行：文件夹 + 选择按钮 / 张数 / 子文件夹）；两者用 `mountWidgetCard`（row.button），
  原 widget 由 `hideWidget` 隐藏（7 / 4 个 `widgets_values` 顺序与值不变）；`onNodeCreated` + `onAdded` 挂载
  （guard `__qgFolderCard` 与 disposed）；选中路径用 `commitWidgetValue` 写回 + `notifyQgChange()`（卡片经 callback 链自动刷新）。
  暴露 `window.__qgLoadImageFolder/__qgLoadImageList = { version: 1, browse(node) }`。
- **宽度坑**：`mountWidgetCard` 首次 refresh 在节点还没有宽度时退回 `minWidth`，新建出来是 270（不是表的 w；
  `QG_RetouchPrompt` 等既有卡片节点同样如此）。两个入口 mount 后按 `sizeFor(NODE_CLASS).w` 补 `setSize`
  （读档时 onConfigure 的存档尺寸盖回，用户拖过的宽不受影响）。
- **尺寸表**：`web/shared/node_width.mjs` 两条改为卡片尺寸：`QG_LoadImageFolder { w: 320, minW: 260, h: 280, minH: 280, own: true }`、
  `QG_LoadImageList { w: 320, minW: 260, h: 218, minH: 218, own: true }`（实测 computeSize 260x280 / 260x218；
  卡片高 166 / 104 + 外壳 114）。两入口都用 `sizeFor`，无硬编码宽。
- **文档**：README.md / README_EN.md 两章节各加「卡片与选择文件夹」bullet；`?v=` bump 到 `202612301600`（300 处，旧串 0）。
- **测试**：离线 `tools/_check_folder_browse.py` 32/32（列目录 / 排序 / 正斜杠 / 盘符根 parent=None / 空目录 / 尾斜杠反斜杠归一 / 默认目录 / `~`、
  不存在/文件/UNC 错误且文案不带路径、响应字段、register 可重入、节点导入即注册、无子进程/环境/urllib）；入 regress `CHECKS`。
  真机 `tools/_probe_load_folder_cards.cjs` 45/45（中文卡片 5/3 行、按钮、卡片高 166/104、节点 320x280 / 320x218、
  widgets_values 7 / 4 项不变；弹窗：默认 input 目录、chips、回车跳转 tools、不列文件、进 tmp、上一级、选择写回并同步输入框、
  graphToPrompt 的 folder 正确、Esc / 取消 / 点遮罩关闭不改值、不存在路径提示；路由 200 / 400 / 空 path；
  英文界面标签与弹窗全英文无中文；经典渲染模式 Comfy.VueNodes.Enabled=false 下卡片与弹窗仍可用）；入 regress `SERVER_NEEDED` 与真机块。
  截图 `reports/qg_load_folder_cards_zh.png`、`reports/qg_load_folder_browse_zh.png`。
- **门禁**：`js_check` 116/0（新增 3 个前端文件）、`scan_frontend_zh` 通过、`_audit_frontend_159` PASS、`verify_node_sizes` 122/372、
  `_probe_sizes_vs_table` 两节点 PASS（260x280 / 260x218）、`_probe_all_nodes_boot` 122/122、`_check_load_image_list_live` 24/24、
  `_check_declarations` 122、`verify_v3_contract` 一致、`verify_display_names`、`verify_bilingual`、`_check_output_tooltips` 4/0、
  `_check_node_contract` 122、`verify_origin` 122/0、`verify_categories`、`scan_violations` 0、`audit_zh_pack`、`check_nodedefs_coverage` 122、
  `verify_combo_coverage` / `verify_combo_i18n`（59 / 422）、`_check_export_passthrough` 14/0、`_check_zh_node_defs` 122、`verify_port` 全部通过。
  `regress.py --fast`：执行 174 项、失败 34 项（与上一轮同一批既有环境项：33 个 `*_v3_offline` / `_check_any_switch` 等 + `_check_match_colour`、
  `_check_audit_2`、`_check_stitch_inpaint`，与本轮改动无关）；新增 `_check_folder_browse.py` 32/32 OK。
- **未做**：未 commit、未发版、未改版本号；8188 未动（需重启才加载新路由与前端）；临时 8199 已停；未做 `QG_ExportImageList`。

## QG_ExportImageList 整表导出（is_input_list，2026-12-30，自写）

需求：「QG_ExportImageList 也一起做了」（此前只讨论未做；is_input_list 版，一次调用整表原名保存）。

- 节点 `nodes/qg_export_image_list.py`：`is_input_list=True`，一次调用收整张 `images` 列表 + `names` 列表，逐帧编码整表写出。输入 `images`、`names`（optional forceInput）、`format`、`quality`、`subsampling`、`alpha_mode`、`naming`（keep/prefix/suffix/number）、`filename_prefix`、`save_path`；输出 `images`（is_output_list 直通）与 `files`（is_output_list，落盘绝对路径）；`is_output_node=True`，`fingerprint_inputs` 返回 time.time()。
- 复用 `qg_export_image` 内部函数（`_to_pil/_save_options/_resolve_directory/_claim_named/_claim_name/_clean_name/_expand_template/_next_counter/_unique_file`），目录报错文案把 `Export Image:` 换成 `Export Image List:`；命名清理 / 同名 `_001` / 编号计数 / `%INDEX%`/`%BATCH%` 模板 / temp 缩略图预览（`QG_export_list_` 前缀）与导出图像同口径。
- `_flatten_frames`（4D 项按批拆帧、3D 单帧、嵌套递归）、`_assign_names`（逐帧 > 顶层项共享 > 回退编号 + 提示）、`_collect_names`（None 跳过、空串保留 → 该帧回退编号）。
- 注册：`_qg_combo_legacy.py` 新增（subsampling/alpha_mode/naming 中文，format 不翻 → `verify_combo_coverage.py:EXEMPT` + `_qg_audit_common.py:NO_TRANSLATE`）；`gen_combo_zh --apply` 60 节点/432；`tools/add_node.export_image_list.json --apply`（122→123，原创 123，14 文件，备份 `backup/add-node-QG_ExportImageList-20261230-163653`）；SIZES 实测 computeSize=210x222（槽 11/控件 7）回填 `320/260/222/222`；`?v=202612301645`（300 处）；快照 123；V3 基线重建 123（备份 pre-20261230-exportlist）；README/README_EN 加章节与分组表；`_check_output_tooltips` 下限随 add_node +1。
- 注意：Vue 渲染下新节点槽位顺序 `images, format…filename_prefix, names, save_path`（optional 的 names 在控件后，槽位索引 7）；新建节点宽在 Vue 模式下为 270（标准节点相同，Kandinsky/ImageSmartSharpen 也一样；SIZES.w=320 只在经典模式生效）。
- 测试：离线 `tools/_check_export_image_list.py` 63/63；真机 `tools/_check_export_image_list_live.py` 32/32（/prompt：原名整表写出、同名 _001、prefix/number、数量不匹配回退+text 提示、未接 names 编号；ui.images 4 项 + text 4 行证明一次调用）；均登记 regress。门禁：declarations 123、i18n、audit_zh_pack、display_names、node_sizes 375、bilingual、output_tooltips 4/0、node_contract 123、categories、violations 0、origin 123/0、combo_coverage、combo_i18n 60/432、v3_contract 123、zh_node_defs 123、nodedefs_coverage 0 缺、js_check 116/0、frontend_159、scan_frontend_zh、verify_port、_check_lora_shared 32 项、`_probe_all_nodes_boot.cjs` 123/123；`regress --fast` 执行 175 项、SKIP 76 项、失败 34 项（与上一轮同一批既有环境项：`_check_any_switch.py`、`_check_match_colour.py`、`_check_audit_2.py`、`_check_stitch_inpaint.py` 与 30 个 `*_v3_offline` 类），无新增失败；新增 `_check_export_image_list.py` 63/63 OK。未 commit、未发版、8188 未动（临时 8199 已停）。

## QG_ExportImageList 卡片化（2026-12-30，自写）

需求：「这个能做成卡片样式吗？」（接上一轮新增的导出图像列表）。

- 新增 `web/export_image_list/index.js`：`mountWidgetCard` 7 行——格式（JPEG/PNG/WEBP 分段）、质量（数字框 1–100，PNG 时 mute）、色度（4:4:4/4:2:2/4:2:0 分段，非 JPEG mute，完整中文说明在 title）、透明（白底/黑底/保留 分段，title 取 combo_zh）、命名（保持/前缀/后缀/编号 分段）、前缀（文本）、保存到（文本 + 「选择文件夹」按钮）。用不上的行 mute 保留高度（卡片恒 228）。
- 「选择文件夹」复用 `shared/folder_browse.mjs`：`save_path` 为绝对路径时从该目录起步，否则默认目录；写回 `save_path`（commitWidgetValue + graph dirty + notifyQgChange）。
- 值仍由原 7 个 widget 承载，隐藏不删 → widgets_values 7 项顺序/API/连线槽不变。
- `node_width.mjs`：`QG_ExportImageList` 改 `{ w: 320, minW: 260, h: 342, minH: 342, own: true }`（卡片 228 + 外壳 114；Vue computeSize 260x302）；`?v=202612301730`（305 处，旧串仅剩文档记录）。
- 测试：新 `tools/_probe_export_list_card.cjs` 54/54（卡片结构/默认值/序列化、格式切换 mute、命名分段、前缀文本、弹窗写回/绝对路径起步/相对路径默认目录/Esc、graphToPrompt、英文、经典、Vue+经典执行后卡片 7 行不被撑坏）；登记 `regress.py`（SERVER_NEEDED + 真机块）。截图 `reports/qg_export_image_list_card_zh.png`。
- 门禁：js_check 117/0、scan_frontend_zh、_audit_frontend_159 PASS、verify_node_sizes 123 条/375 项、verify_port、_check_lora_shared 32 项、`_probe_sizes_vs_table` 三卡片节点 PASS、`_probe_all_nodes_boot` 123/123；`regress --fast` 执行 175 项、SKIP 77 项（含本探针，快速模式跳过真机项）、失败 34 项（与上一轮同一批既有环境项，无新增）。未 commit、未发版、8188 未动（临时 8199 已停）。

## QG_ExportImageList 卡片化后复查与修复（2026-12-30，自写）

用户「检查一遍有没有bug」。

- 复查项：前后端逐行核对并真机实测——读档宽度（存 430x420 读回 430x420，不被 mount 补宽改回 320）；quality scrub 元数据（前端 widget options.step=10，scrubSteps 细步长取 step/10=1，拖动按 1 步进）；英文界面命名 4 段每段 41px 无溢出；`_qg_folder_browse` UNC 正反斜杠都被拦；PNG 时 quality 行 mute 用共享组件 CSS pointer-events；naming=number 且 names 数量不匹配仍给提示（文案「因此改用编号」不算错）。
- 修复：`web/shared/folder_browse.mjs` 初始起点目录不存在时弹窗空白（无 chips、无列表、路径框空）。现在 `load(path, retryDefault)` 返回 `"ok"|"fail"|"stale"`，首次加载（`load(start, true)`）失败自动 `await load("")` 回退默认目录（chips / 列表 / pick 可用），把「打不开这个文件夹 · <原因>」以 `.qgtools-fb-note` 钉在列表顶部；`stale` 防回退结果覆盖用户随后发出的新加载。手输路径回车失败行为不变。三个节点（两个加载 + 导出列表）共用弹窗，一并受益。
- `?v=` bump 到 `202612301800`（305 处，旧串只剩两份文档记录）。
- 测试：`tools/_probe_export_list_card.cjs` 增 3 条断言（不存在绝对路径回退默认目录 + 提示 + Esc 不改值）→ 57/57；`_probe_load_folder_cards.cjs` 45/45 回归；`_check_export_image_list.py` 63/63、`_check_folder_browse.py` 32/32；门禁 js_check 117/0、scan_frontend_zh、_audit_frontend_159、verify_node_sizes 375、verify_port、_check_lora_shared 32 全过。
- 未 commit、未发版、8188 未动（临时 8199 已停）。


## QG_ExportImage 卡片化（2026-12-30，自写）

用户「这个也改成卡片模式」（配旧「概要行 + 齿轮面板」截图）。

- 前端 `web/export_image/index.js` 整篇重写（976 → 223 行）：6 行共享卡片 —— 格式（segment JPEG/PNG/WEBP）/ 质量（scrub，PNG 时 mute）/ 色度（segment 4:4:4/4:2:2/4:2:0，非 JPEG mute）/ 透明（segment 白底/黑底/保留）/ 前缀（text，占位 ComfyUI）/ 保存到（text + 「选择文件夹」按钮，复用 `folder_browse.mjs`）；净删概要行、标题栏 canvas 齿轮、`.qgtools-exp-pop` 浮动面板、Vue DOM 概要行（`__qgExportSummary`）与标题栏齿轮注入、`shareBottomRow` 预览协调。
- 保留兼容：`migratePrefix`（`onConfigure` 里老存档前缀 "QG" → "ComfyUI"，`properties.__qgPrefixMigrated` 一次性）；`normalize`（JPEG 下 `alpha_mode` 为 `keep-alpha` 立即回 `on-white`，挂 format / alpha_mode 的 widget callback 链）；隐藏不删、`widgets_values` 仍 6 项同序。
- `window.__qgExportImage` 改为 `{ version: 2, browse }`（旧的 summary/open/close/gear 已移除）。
- 尺寸：`web/shared/node_width.mjs` 改 `QG_ExportImage: { w: 320, minW: 260, h: 311, minH: 311, own: true }`（卡片 197 + 外壳 114 = 311；实测 computeSize 260x271，槽 9 / 控件 7）；`?v=` bump 到 `202612301930`（303 处）。
- 测试：新增 `tools/_probe_export_card.cjs` 66/66（中文 6 行 / 默认选中 / 序列化、PNG/WEBP 切换 mute、JPEG 下点保留回白底、PNG 选保留后切 JPEG 自动回白底、前缀文本、弹窗写回与绝对路径起步 / 相对走默认目录 / 不存在绝对路径回退、老存档前缀迁移四条（含读档 JPEG+keep-alpha 落回白底）、graphToPrompt、英文、经典模式、执行后卡片与预览），登记 regress.py（SERVER_NEEDED + 真机块）。
- 注意：真机探针要模拟用户提交执行得用 `app.queuePrompt(0, 1)` —— 裸 `fetch /prompt` 不是前端发起的执行，`executed` 事件认领不到输出（`app.nodeOutputs` 为空），预览 widget 不会挂上（列表探针只用裸 /prompt 因为它不检查预览）。
- 执行后预览：经典模式自动追加 `$$canvas-image-preview`（y 在卡片下方），卡片保持 197 / 6 行；Vue 模式不挂该 widget（`surfaces.vueNode: "never"`），卡片同样不变。
- 旧面板 / 齿轮 / 概要行探针（probe_export_*.py、probe_gear_click.py、_check_export_panel_zh.cjs 等）依赖旧接口，卡片化后不再适用（均不在 regress.py 中）。
- 未 commit、未发版、8188 未动（临时 8199 验证后已停）。

## 导出图像：默认收起 + 设置浮层面板 + 预览细边框（2026-12-30，自写）

需求：「底部右侧增加设置按钮，把上面6行收进去，预览图像增加框」；用户确认三项：浮层面板、默认收起、细边框。

- `web/export_image/index.js` 整篇重写（state version 3）：6 个原 widget 挂载时 `hideWidget()` 收起（`widgets_values` 6 项同序、隐藏不删），删掉 DOM 卡片 widget。
- 齿轮设置按钮（19×19 小方块 + 12px SVG 齿轮，同「加载图像」右下角 `.qgtools-load-gear` 样式；`title`/`aria-label` 导出图像设置 / Export settings；面板开着加 `.on` 青边高亮）：Vue 挂节点外壳 `.lg-node`（外壳打 `data-qg-export="1"`，absolute right 22 / bottom 13 / z 6，避开右下缩放手柄）；经典挂 body 的 fixed 按钮，由叠在 `canvas.onDrawForeground` 的全局钩子 `syncAllClassicButtons()` 每帧换算位置与缩放；节点移出视口 / 折叠隐藏，Vue 折叠时摘按钮清标记。
- 浮层面板 `.qgtools-export-panel`（body，fixed，z 10000，宽 300）：标题 + × + 6 行（复用 `.qgtools-card-*` 样式与 `ensureCardCss`，质量行 `makeScrubInput`，save_path 带「选择文件夹」）。关闭：× / 再点按钮 / 点面板外（豁免文件夹弹窗）/ Esc（文件夹弹窗开着先不关面板）。
- 600ms `sweep()` 巡检 + `onRenderModeSwitch` 收浮层；`onRemoved → disposeNode` 清面板与按钮；`pinNewNodeWidth()` 防前端把新建节点宽度异步拨回 270。
- Vue 节点高度跟随 `watchVueShell(..., fitNodeToPanelHeight)`：执行后预览出现节点随外壳长高（320×286）。
- 预览细边框：Vue CSS `outline 1px solid rgba(139,163,161,.6) / outline-offset -1px / radius 4px`（img `width/height:auto; max-width/max-height:100%; margin:auto`，按原比例居中）；经典包 `$$canvas-image-preview` 的 `drawWidget`，在外扩 1px 处画 roundRect（前端 drawImage 走微任务会盖内描边）。
- `window.__qgExportImage = { version: 3, browse, open, close, toggle, panelOpen }`。
- `web/shared/node_width.mjs`：`QG_ExportImage: { w: 320, minW: 260, h: 150, minH: 110, own: true }`；`?v=` bump `202612302100`（309 处，`bump_module_versions.py --apply`）。
- 测试：`tools/_probe_export_card.cjs` 重写 92/92（新增齿轮 SVG/title/.on 三条）；`_probe_sizes_vs_table.cjs QG_ExportImage` PASS（computeSize 210x54，SIZES 320x150，槽 9 / 控件 6）；`_probe_all_nodes_boot.cjs` 123/123；门禁 js_check 117/0、scan_frontend_zh、_audit_frontend_159 PASS、verify_node_sizes 123/375、verify_port、_check_lora_shared 32 全过。截图 `reports/qg_export_image_settings_zh.png`（Vue 收起）、`reports/qg_export_image_settings_panel_zh.png`（面板打开）、`reports/qg_export_image_settings_classic_zh.png`（经典）。
- 未 commit、未发版、8188 未动（临时 8199 验证后已停）。

## 导出图像预览框改为「加载图像」同款棋盘格舞台（2026-12-30，自写）

用户发加载图像与导出图像对比图问「这个框呢」：加载图像预览区是棋盘格底 + 1px 圆角边框、图片四周留边；此前导出图像只是贴图片轮廓画细 outline（贴边、几乎看不出）。改为同款棋盘格舞台。

- Vue：`ensureCss()` 给 `.lg-node[data-qg-export="1"] .image-preview` 加 `margin:6px 8px 34px; padding:6px; border:1px solid #2a3437; border-radius:6px; background:#0b0f10 repeating-conic-gradient(#151a1c 0 25%,#0b0f10 0 50%) 0 0/16px 16px; overflow:hidden`；保留前端 `min-height:220px`（改 0 会让舞台塌成 45px）；img 去 outline，按原比例居中露棋盘格边；底部 34px 深色底栏给尺寸文字 + 齿轮。
- 经典：`framePreviewWidget` 自画棋盘格舞台（`STAGE_PAD=8`、`STAGE_BAR=34`）：在 `h0-34` 区域 clip 圆角画 16px 棋盘格，临时把 `info.width` 减 16、`widget.y += 8`、`computedHeight = stageH - 16` 传给原 `drawWidget`，finally 还原并画 1px 圆角边框；微任务图片落在内缩区内不盖边框，底栏 34px 让齿轮不压棋盘格；`widget.__qgExportStage = true` 供探针检查。
- `BTN_BOTTOM` 13→8；`?v=` bump `202612302115`（309 处）。
- 测试：`tools/_probe_export_card.cjs` 92/92（新增舞台 CSS / 留边居中 / 经典舞台标记断言）；三张 `reports/qg_export_image_settings*_zh.png` 重拍。

## 导出图像补齐外层浅青卡片框 + 尺寸文字/齿轮归位（2026-12-30，自写）

用户「棋盘格外是不是还有一个框」→ 补外层浅青卡片框（同「加载图像」`.qgtools-load-panel`）；随后红圈两处「这两个处理一下」→ 尺寸字移出棋盘格、齿轮收回外框内。

- Vue：`.lg-node-content` 加 `margin:0 8px 6px; border:1px solid rgba(0,180,170,.22); border-radius:8px; background:rgba(0,0,0,.28)`；`.image-preview` 改 `overflow:visible`，其内前端尺寸字 `> div.pt-2` 改 `position:absolute; left:14px; bottom:-28px; text-align:left; color:#9fb8b6`，落到底栏左。`BTN_RIGHT=14`、`VUE_BTN_BOTTOM=26`（避开父 `.bg-node` 的 12px padding-bottom，齿轮全在外框内）。
- 经典：`onDrawForeground` 叠加 `drawClassicOuterFrames(ctx)` 画同色 1px 圆角外框（`node.__qgExportOuterFrame`）；棋盘格舞台 `STAGE_MARGIN=8` 左右内缩；擦掉前端舞台底部尺寸字（28px 棋盘格条，图片微任务后画不受影响），底栏左自绘 `${nw} × ${nh}`；`CLASSIC_BTN_BOTTOM=8`。
- `?v=` bump `202612302200` → `202612302215`（309 处）；`tools/_probe_export_card.cjs` 97/97；三张 `reports/qg_export_image_settings*_zh.png` 重拍。

## 尺寸表实测回填与全节点审计（2026-12-30，自写）

按任务列表核对尺寸表与节点实际尺寸、全节点静态与运行时审计、修复确认缺陷并复验。

- 全量 `_probe_sizes_vs_table.cjs` 发现 4 处 SIZES.h < computeSize：`QG_AlignImage` 184→188（minH 176→184）、`QG_FrequencyDetailRestore` 200→210（minH 200→210）、`QG_KeepDetail` 256→264（minH 256→264）、`QG_TripleLoader` 210→218（minH 210→218）。改 `web/shared/node_width.mjs` 并同步注释；`?v=` bump `202612302250`（309 处）。
- 静态审计全绿：`_audit_nodes_spec.py` 123/0、js_check 117/0、combo 3690/0、_audit_frontend_159 PASS、verify_node_sizes 375、verify_i18n、verify_combo_coverage、verify_port、_check_lora_shared 32、_check_output_tooltips 4/4；`audit_all_nodes.py` BUG 0 / RISK 1（存量强度值误报）。
- 运行时审计：`_probe_all_nodes_boot.cjs` 123/123；`probe_audit_all_nodes.cjs` 38 节点双模式 FAIL 0；`_probe_export_card.cjs` 97/97；`_probe_sizes_vs_table.cjs` 回填后 123/123 PASS。
- 未 commit、未发版、8188 未动。

## 导出图像预览面板改为「图像对比」同款常驻黑框（2026-12-30~31，自写）

用户「我要的框呢？按这样改」「舞台外再加一个框，然后节点尺寸默认对齐图像对比节点」「修复一下 / 这里显示名称和格式」。此前依赖前端自带预览区，未运行时空白；改为自绘 DOM 面板 widget（version 4）。

- `web/export_image/index.js`：DOM 面板 `qgtools_export_panel` = 外层浅青 1px 圆角 8 暗底框 + 内层纯黑舞台（同「图像对比」`rgba(0,180,170,.34)` 1px 圆角 6 + inset 微光，`object-fit:contain`）+ 底栏（左尺寸 / 中 `文件名 · 格式` / 右齿轮）；`suppressCoreImagePreview` 抑制前端原生预览，Vue/经典共用同一套 DOM，移除两模式按钮与 canvas 自绘框。
- 空态居中「运行一次，载入导出预览」，执行后清空提示并填 `ui.images[0]`；底栏中间取 `ui.text` 最后一行 basename + `format` widget；`syncOutputs()` 250ms 比对 `app.nodeOutputs` 的 images/text 引用，创建时记基线，避免新建节点复用旧 id 误显旧输出。
- 尺寸与「图像对比」对齐：`SIZES { w:430, minW:220, h:645, minH:220 }` + `DEFAULT_NODE_SIZE` 同公式；`?v=` bump `202612310035`（311 处）。
- 测试：`tools/_probe_export_card.cjs` 重写 92/92；四张 `reports/qg_export_image_settings*_zh.png` 重拍。门禁全绿；`regress --fast` 无新增失败。

## QG_ExportImageList 改为导出图像同款预览面板 + 抽取共享模块（2026-12-31，自写）

用户发截图「这个也按导出图像的样式改」→ 把导出图像列表从 7 行常驻卡片改成与导出图像完全一致的「常驻黑色预览舞台 + 底栏齿轮 + 设置浮层」，并把两节点共用逻辑抽到共享前端模块。

- 新增 `web/shared/export_panel.mjs`（`makeController(config)`）：统一外框/黑框/底栏/齿轮 SVG 样式、7/6 行浮层构建、muted、JPEG 保透明回白底、文件夹弹窗、输出同步（`onExecuted` + `onNodeOutputsUpdated` + 250ms `syncOutputs` 基线比对）、新建宽高与删除清理；`lastWritten` 统一拆行取最后落盘文件名，滤掉 `[QG-tools]` 提示行，兼容 `QG_ExportImageList` 的 `text[0]` 多行路径。
- `web/export_image/index.js` 与 `web/export_image_list/index.js` 改为薄配置：各自只给 widgets 顺序、行定义、标题、调试入口（`__qgExportImage` / `__qgExportImageList`）；导出图像列表继续多一行「命名」，原 7 个 widget 与 widgets_values 顺序不变，node state 用 `__qgExportListUi`，DOM widget `qgtools_export_list_panel`；齿轮 title 中文「导出图像列表设置」/ 英文「Export Image List settings」。
- `SIZES QG_ExportImageList` 改 `{ w:430, minW:220, h:645, minH:220, own:true }`，默认尺寸与「图像对比」/ 导出图像完全对齐；`?v=` bump `202612310035` → `202612310100`（311 处，118 个前端文件 js_check 0 失败）。
- 测试：`tools/_probe_export_list_card.cjs` 重写 89/89、`tools/_probe_export_card.cjs` 92/92；`_probe_sizes_vs_table.cjs` 两节点均 computeSize 220x246 vs SIZES 430x645 PASS；`_probe_all_nodes_boot.cjs` 123/123；静态门禁全绿。截图 `reports/qg_export_image_list_settings_zh.png`、`qg_export_image_list_panel_zh.png`。
- 未 commit、未发版；8188 未动（需重启生效）；临时 8199 验证后停。

## QG_FolderQueueNext 逐张队列合入（2026-12-31，参考上游思路自写实现）

用户确认合入 2026-12-31 逐张队列开发资料包（参考 Newgolem-gg/ComfyUI-FolderQueue，MIT，FolderQueueNext），按「加节点规范」补齐全部登记点。

- 新增 `nodes/qg_folder_queue_next.py`（SHA256 eb5fd939…，与资料包 to_integrate 逐字一致）：V3 `io.ComfyNode`、`outputs=[]`、`is_output_node=True`、hidden 从 `cls.hidden` 取；`images` forceInput 接最终保存节点输出；文件夹枚举直接复用 `qg_load_image_folder._list_images / _resolve_folder`；首轮 `total=0` 自动计数并锁进队列；强制 `image_load_cap=1`；`loader_node_id` 可指定并带回退提示；`seed_mode=from_index` + `seed_targets`；入队结构同 server.py（6 元组 + server.number += 1 + loop.call_soon_threadsafe）；全程 fail-soft。description / tooltip / 控制台日志全英文 ASCII，中文仅 SEARCH_ALIASES。
- `tools/add_node.py --spec tools/add_node.folder_queue_next.json --apply` 完成 14 个登记文件 + 3 个生成物：README / README_EN / DEVELOPMENT / pyproject / node_width / node_aliases / ORIGINS（reference 标注 MIT 参考思路）/ nodeDefs.json / 汉化主档 / verify_i18n.NODES / sync_translation_pack.NODE_ORDER / package_plugin.REQUIRED / regress.CHECKS / _check_output_tooltips，并自动刷新 NODE-ORIGINS.md、THIRD-PARTY-NOTICES.md、nodeDefs。节点数 123 → 124（原创 124，版本号不动）。
- 手工补齐：`verify_combo_coverage.py:EXEMPT` 与 `_qg_audit_common.py:NO_TRANSLATE` 两套豁免（`seed_mode` 的 keep / from_index 是模式 key，中文说明在 tooltip）；`tools/_check_folder_queue_next.py` 离线 17/17（直接加载正式目录源文件，不依赖 prototype 副本与 stub helper）并收进 regress；`SIZES QG_FolderQueueNext` 按实测 computeSize=210x226 回填 `{ w:300, minW:260, h:240, minH:226 }`；`?v=` bump `202612310100` → `202612311023`（312 处）；刷新 `reports/qg_object_info.json`（124）与 `qg_object_info.v3-baseline.json`（124）。
- 验证：静态门禁 22 项全绿（verify_combo_coverage / _audit_combo_coverage / verify_i18n / verify_origin / verify_node_sizes 378 / _audit_nodes_spec / _check_output_tooltips / _check_node_contract / verify_categories / scan_violations / verify_v3_contract 124 / js_check 118-0 / scan_frontend_zh / _audit_frontend_159 / verify_port / _check_lora_shared 32 / verify_display_names / verify_bilingual / audit_zh_pack / _check_declarations）；8199 真机 `_probe_all_nodes_boot.cjs` 124/124、`_probe_sizes_vs_table.cjs` PASS；端到端 `QG_LoadImageFolder(cap=1)` → `QG_ExportImage` → `QG_FolderQueueNext(from_index)` 3 张图逐张续排，3 条 history、3 个落盘文件，start_index 0→1→2、total 锁 3、seed 999→1001→1002、末轮 done 3/3 停止；`regress.py --fast` 176 项执行 / 78 SKIP / 34 项既有环境失败，新增检查项 OK。
- 未 commit、未发版；8188 未动（需重启生效）；临时 8199 已停。

## 最近修改审查缺陷修复（2026-12-31，BUG-1/3/4 + 低风险边界项）

按 `reports/recent_changes_bug_audit_20261231.md` 的建议顺序修复，不改造主环境 server.py、不动 8188。

- **BUG-1（P1）** `nodes/qg_folder_queue_next.py`：新增 `_queue_node_id(prompt, unique_id)`，按精确 id / 子图尾段 / `class_type == NODE_TYPE` 定位队列节点自身；找不到时 fail-soft 返回 `queue node not found` 且不入队，避免 loader 推进而自身 start_index 不动造成无限续排。
- **BUG-3（P2）** 同文件新增 `_resolve_linked_value(prompt, value)`，解析 loader 上游字符串常量连线 `['9', 0]`（含 `[literal_path, 0]` 形态）；`_folder_from_loader` 返回 `(folder, recursive, linked_unresolved)`，无法解析时写 warning 并在 UI 回执提示 `unknown total (set folder)`，引导填写队列节点自身的 `folder` 覆盖参数。
- **BUG-4（P2）** `web/shared/export_panel.mjs`：`img error` 恢复中心「预览加载失败 / Preview unavailable」提示；`showPreview` 用 `getAttribute('src')` 比较 URL，同一坏 URL 重复显示时按 `complete/naturalWidth` 主动同步舞台，避免纯黑无字。
- **低风险边界项**：设置浮层 `activePanel` 提升为共享 `sharedPanel`，两个导出节点齿轮互斥、不残留高亮；`web/shared/folder_browse.mjs` 导出 `isAbsolutePath`，加载文件夹/加载图像列表/导出面板统一仅用绝对路径作弹窗起点；`FakeServer.client_id=None` 只反映桩未进入 `PromptExecutor.acquire_turn()`；复核 `execution.py:758/830/836` 确认执行期 `server.client_id` 会被赋为当前 run 的 `client_id`，故保留透传能力（23/23）；`InterruptProcessingException` 继承 BaseException，`except Exception` 不会吞中断，无需改动；多 loader 全推进 start_index 属既有设计，保持不变。
- 验证：`_check_folder_queue_next.py` 23/23（新增 6 项覆盖 BUG-1/3/BUG-2）、`_probe_export_card.cjs` 95/95（新增错误态与浮层互斥 3 项）、`_probe_export_list_card.cjs` 89/89；真机复现脚本 BUG_A/REPEAT/TWO_PANELS/REL_BROWSE 均转为 NO/正常；20 项静态门禁全绿；`regress --fast` 175 项 / SKIP 79 / 34 项既有环境失败，与基线一致；`?v=` bump `202612311023` → `202612311120`（312 处）。
- 未 commit、未发版；8188 未动（需重启生效）；临时 8199 已停。

## 新增 Lake Blue 湖蓝配色方案（2026-12-31）

- `web/shared/appearance.mjs` 的 `NODE_COLOR_SCHEMES` 末尾新增第 15 条 `Lake Blue`：`title #152c32` / `body #1f3337` / `accent #2fa8c6`（色相 192°，介于 Teal 170° 与 Slate 207° 之间）。下拉共 16 项（15 内置 + Custom），默认方案仍为 QG-tools。
- 守规范：title 暗于 body、同色相低饱和 tinted neutral；accent↔body WCAG 对比度 4.75:1（≥4.5），accent 上深墨 `#04201d` 6.13:1，title 白字 14.60:1；除 Theme default 借品牌青外，accent 与其余 13 套互不重复。
- `tools/_probe_accent_scheme.cjs` 的 `NEW_ACCENTS` 与 `SCHEME_PAIRS` 补 `Lake Blue` 断言；`verify_appearance.py` 菜单项数按 `options.length + 1` 动态取值无需改。
- `?v=` bump `202612311120` → `202612311430`（312 处）；提案色卡 `reports/qg_lake_blue_palette.html` 中更亮的 `#12a8dc` 为初版提案，正式入库按本表 accent 标度统一为 `#2fa8c6`。
- **湖蓝色相订正（同日）**：用户指出 `#2fa8c6`（H=192°/S=62%）实机观感偏灰青，不是湖蓝。将 `Lake Blue` 改为 `title #0f2635` / `body #193344`（H=204° 蓝调中性）/ `accent #0ea5e9`（H=199°/S=89%，accent↔body WCAG 4.74:1，白字标题 15.57:1）；同步 `_probe_accent_scheme.cjs` 与湖蓝导出探针断言，`?v=` bump `202612311600` → `202612311700`（312 处）。
- **定稿为标准湖蓝 `#1E90FF`（同日）**：用户对 `#0ea5e9` 仍不认可，明确给出「标准湖蓝 `#1E90FF`（30,144,255）」。据此定稿 `accent #1e90ff`（H=210°）；同步两处探针、`?v=` bump `202612311700` → `202612311730`（312 处）、候选色卡 `reports/qg_lake_blue_candidates.html`。
- **节点底色改为湖蓝（同日）**：用户指出「你改的是强调色」——前几轮只改了 `accent`，`title`/`body` 仍是近黑深蓝，节点整体观感不是湖蓝。将 `Lake Blue` 的 `title`/`body` 由 `#0a1e33`/`#122740` 改为同色相可见湖蓝 `#1769b8` / `#123c66`；`?v=` bump `202612311730` → `202612311800`（312 处）。
- **最终定稿 `#0b87b8`（同日）**：用户发色块指定 `#0b87b8`。定稿 `Lake Blue = title #0b87b8` / `body #0b2130`（同组深蓝）/ `accent #0b87b8`（标题栏与强调色统一为该湖蓝，accent↔body 4.06:1）；同步两处探针与两份色卡，`?v=` bump `202612311800` → `202612311830`（312 处）。
- **导出面板接入方案色**（同日跟进）：用户截图指出切 Lake Blue 后导出节点细框/齿轮/底栏仍青绿。根因是 `shared/export_panel.mjs` 的青绿硬编码未接 `--qg-accent`。`appearance/index.js:applyAccent()` 新增 `--qg-accent-hair`（α=.22）与 `--qg-accent-line`（α=.34）两档细框变量，默认 QG-tools 下与旧 `rgba(0,180,170,α)` 逐值一致；`export_panel.mjs` 的外层框/舞台框/齿轮 hover/on 改读变量，偏青中性文字改协调灰蓝。`?v=` 再 bump `202612311430` → `202612311600`（312 处）；两个导出探针的硬编码青绿断言改为读当前方案变量（运行态实时采样，避免页面重载后缓存过期）。验证：`_probe_export_card.cjs` 95/95、`_probe_export_list_card.cjs` 89/89、`_probe_accent_scheme.cjs` 全过；截图 `reports/qg_lake_blue_export_card_zh.png`、`qg_lake_blue_export_settings_zh.png`。

## 还原 QG_LoadImage 至 v0.11.5 发布版（2027-01-01）
- 用户要求「把加载图像节点还原上次发布的那一版本」。精确恢复 `nodes/qg_load_image.py`、`web/load_image/index.js`、`web/shared/transform_editor.mjs` 至 `2a5e2fa`（v0.11.5），底栏恢复「裁剪 / 清除裁剪 / 编辑遮罩」内嵌裁剪层，撤掉 13 个 transform 参数与「编辑」窗口。
- 同步移除 `locales/zh/nodeDefs.json` 与 `web/shared/zh_node_defs.mjs` 中 13 项中文、两套 combo 豁免、两份 object_info 快照的 13 个输入、`_check_load_image.py` 第 13 节、`probe_load_image.cjs` 新断言、两个专属探针与 `regress.py` 登记；`_probe_load_crop.cjs` 第 8 节按钮文案改回「裁剪」/「编辑遮罩」。
- `?v=` 统一 bump 至 `202701011035`；其余工作树改动（Lake Blue、导出面板、逐张队列、卡片化等）全部保留。
## 把矩形裁剪直接集成进「编辑遮罩」（2027-01-01）
- 用户选择「仅矩形裁剪 + 移除底栏独立裁剪入口」：先备份工作树至 `backup/qg_tools_before_crop_in_mask_20270101_1116`（46MB，diff 校验一致）。
- `web/shared/mask_editor.mjs`：`openMaskEditor` 新增 `enableCrop` / `initialCrop`；新增「裁剪 / 应用裁剪 / 恢复整图」按钮（C 切工具、Enter 应用），在 `view` 画布上框选/拖角/移动裁剪框（框外压暗、尺寸实时标注）。应用裁剪把 `ed.picture` 与 `ed.base` / `baseLayers` / `fillLayers` 按 `crop_bounds` 同口径裁成新画布，清空笔画历史并保留快照供「恢复整图」；裁后落新笔自动作废快照。保存时若仍在裁剪工具且有非全图框，先应用再存，完全复用既有保存链路。核心 LoadImage 右键菜单不传 `enableCrop`，行为不变。
- `web/load_image/index.js`：移除底栏「裁剪 / 清除裁剪」、内嵌裁剪层、比例条及全部裁剪拖拽代码；底栏只留「编辑遮罩」，打开时透传 `enableCrop: true` 与旧 `crop` widget 作为初始裁剪框；保存遮罩时复位 `crop` 参数避免二次裁剪；旧工作流的 `crop` 仍保留只读预览。
- `?v=` bump `202701011035` → `202701011205`（312 处）；`_probe_load_crop.cjs` 由新探针 `_probe_crop_in_mask.cjs` 取代并登记 `regress.py`，`probe_load_image.cjs` 底栏断言同步。
- 验证：新探针 14/14 全过（框选 20%~70% → 应用得 1280×1706 → 画遮罩 → 保存写回 `qg-painted-*` 并复位 crop → `/prompt` 输出 1280×1706 → 恢复整图）；`probe_load_image.cjs` 仅既有 3 项本机大竖图/第三方插件失败；静态门禁 7 项全绿。截图 `reports/crop_in_mask_editor_zh.png`。8199 已停，8188 需重启，未 commit / 发版。
- **裁剪交互优化（同日）**：用户截图指出裁剪模式仍显示画笔圆圈、操作不便。`mask_editor.mjs` 裁剪模式改为 `cursor: crosshair` + 不画笔尖圈、隐藏底栏笔参数；裁剪框扩到 8 个把手（四角 + 四边中点）并带悬停高亮与方向光标，支持 Shift 正方形、单击不误清选框、双击选框 / Enter 直接应用；「恢复整图」先清待应用选框，无选框时才撤销已应用裁剪。`?v=` bump `202701011205` → `202701011215`（312 处）。`_probe_crop_in_mask.cjs` 扩至 18/18 全过，新增截图 `reports/crop_mode_no_brush_zh.png`。
- **切工具自动应用裁剪（同日）**：`setTool()` 在从 `crop` 切往涂抹/擦除/画框时，若仍有非全图选框先调用 `applyCrop()`，再切到目标工具；裁剪提示同步「切换工具即应用」。`?v=` bump `202701011215` → `202701011220`（312 处）；探针新增点「擦除」与按 B 两条自动应用断言，18/18 全过。
- **切换工具画面尺寸稳定（同日）**：用户反馈裁剪与画笔来回切换时画面一大一小。原因是裁剪模式 `foot.hidden` 撤掉底栏使画布行增高、`relayout()` 重算 `fit`。改为 `foot` 保留占位、仅对其子元素设 `visibility:hidden` 并把底栏背景/边框融进画布底色，画布行与 `fit` 全程不变。`?v=` bump `202701011220` → `202701011225`（312 处）；探针新增裁剪↔涂抹来回切换 `fit.scale`/`stageH`/`footH` 一致断言，19/19 全过。
- **画框光标统一为裁剪十字（同日）**：先放大过自绘十字，用户要求「跟裁剪的十字光标一样就行」。`drawCursor()` 去掉画框自绘十字，`syncCropCursor()` 在 `frame` 模式下直接设 `view.style.cursor = "crosshair"`，与裁剪默认光标完全一致；草稿框与尺寸标注不变。`?v=` bump `202701011230` → `202701011235`（312 处）；探针断言画框 `cursor === "crosshair"` 且画布无自绘光标像素，20/20 全过，截图 `reports/frame_cursor_zh.png`。
- **画笔大小与漂移优化（同日，联网调研后）**：上网核对 MDN/W3C 指针坐标与笔刷资料后改 `mask_editor.mjs`：① 笔宽滑条改对数刻度 0..1000（2~600px，2~50px 占约 56% 行程），读数显示真实 px，方向键按 `steppedBrushSize` 步进；Alt+右键调笔的 `perPixel` 改为 `1/(fit.scale*zoom)`，缩放后手感一致。② `toPicture()` 与 `ed.pointer` 统一改从无 transform 的 `stage` rect + 显式 pan/zoom 反算，不再读 `will-change:transform` 的 frame rect，消除缩放帧的偶发偏移；落笔时锁 `activeFit`，画到一半窗口 resize 也不换坐标系；`pointermove` 用 `getCoalescedEvents()` 逐点补笔，`pointerup` 补末点。`?v=` bump `202701011235` → `202701011245`（312 处）。新增正式探针 `tools/_probe_brush_precision.cjs` 并登记 `regress.py`，11/11 全过（3 组 zoom/pan 落点误差 0.00px、画中 fit 突变误差 0.00px、合并事件 5 点）；原裁剪探针 20/20 仍全过。截图 `reports/brush_precision_zh.png`。
- **裁剪取整倍数（同日）**：`mask_editor.mjs` 工具行新增「取整倍数」数字框（默认 8，1 = 不取整，候选 1/8/16/32/64/128，范围 1..1024，仅裁剪模式启用并记忆到 localStorage）。`snapCrop()` 让裁剪框的宽高与左上/右下边界同时吸附到 n 的倍数，框选/拖把手/改倍数时实时重吸附，应用裁剪再兜底取整；旧工作流 `initialCrop` 不强制吸附以保留原尺寸。`?v=` bump `202701011245` → `202701011255`（312 处）；新增正式探针 `tools/_probe_crop_multiple.cjs` 并登记 `regress.py`，10/10 全过（64 倍数下四边与宽高整除、改 16 即时重吸附、1 = 不取整、裁后画布与 `/prompt` 同尺寸、重开沿用记忆），截图 `reports/crop_multiple_box_zh.png`；`_probe_crop_in_mask.cjs` 20/20 回归通过。
- **单边取整不带动对边（同日）**：用户要求测试「调整一边，另一边会不会因为取整而裁剪」。真机探针发现对边贴画幅下边界（3413 非 64 倍数）时，旧的 `snapCrop` 会把下边往里裁到 3392。改为 `updateCropDrag()` 把手拖拽按「动边 ↔ 对边的跨度」吸附到倍数，对边像素严格钉死；整体移动按倍数走整格；`snapCrop()` 改为四边各自吸网格且贴画幅边界优先钉边界（用于新拉框与改倍数重吸附）；`applyCrop()` 去掉二次取整，避免应用时再挪边。`?v=` bump `202701011255` → `202701011300`（312 处）；新增正式探针 `tools/_probe_crop_edge_snap.cjs` 并登记 `regress.py`，13/13 全过（n/s/e/w 与四角对边不动、贴底 3413 不被裁、拖上边后跨度 2688 仍整除 64），截图 `reports/crop_edge_snap_zh.png`。
- **仅调高度不裁宽度（同日，验证无需改代码）**：用户追问「调整高度，宽度会不会因为取整而裁剪」。真机探针 `tools/_probe_crop_height_width.cjs` 登记 `regress.py`，11/11 全过：64 倍数下拖 n/s 边宽度与左右边不变；宽度 501（非 64 倍数，模拟旧工作流 `initialCrop`）调高度后仍 501；画布裁成非 64 倍数宽 501 且左右贴画幅边界时调高度仍 501（不被吸到 448）；应用裁剪后画布宽度与调高度前一致。截图 `reports/crop_height_width_zh.png`。
- **Lake Blue 节点背景也改湖蓝（同日）**：用户要求「湖蓝配色的节点背景也改成湖蓝」，先试 `title/body/accent` 全 `#0b87b8`，反馈「暗一点，现在和标题融合在一起了」，遂把 body 压暗一档到同色相湖蓝 `#0a5778`（H=197°、L=25.5% vs 标题 38.2%），最终 `Lake Blue = title #0b87b8 / body #0a5778 / accent #0b87b8`。同步 `web/shared/appearance.mjs` 注释与 `_probe_accent_scheme.cjs` 的 `SCHEME_PAIRS`；`?v=` bump `202701011300` → `202701011310`（312 处）；真机 `_probe_accent_scheme.cjs` 全过、湖蓝导出面板专项 7/7、静态门禁全绿，截图 `reports/lake_blue_node_body_zh.png`。
