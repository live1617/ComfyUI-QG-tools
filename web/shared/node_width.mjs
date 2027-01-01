/**
 * QG 节点尺寸表（前端）—— **唯一真相源**
 *
 * 为什么要这张表：ComfyUI 的节点默认宽度**不在 Python 里**，是前端按控件类型给的
 * （带多行文本框的节点会被撑到 400，普通节点是 270，某些只有两个控件的算出来只有 159）。
 * Python 侧 grep 不到宽度，也没法声明。所以统一在这里钉一遍。
 *
 * 规模：**124 个节点全部在表里**，一个都不漏（`tools/verify_node_sizes.py` 会核对
 * 表里的条目与 `nodes/*.py` 注册的 QG_ 节点一一对应，漏一个、多一个都报红）。
 * 改尺寸只改这一处，别再往节点文件里写数字。
 *
 * 字段：
 *   w      默认宽。数字 = 照这个钉；null = 宽度跟内容算（按文字撑开的标签类）。
 *   minW   允许拖到的最小宽。缺省 = w。
 *   h      新建时的默认高，**实测值**（`_probe_sizes_vs_table.cjs` 的 computeSize）；
 *          `pinNodeSize` 会在 onNodeCreated 把它写进 `node.size[1]`，所以写小了
 *          会裁掉底部输出槽，必须按实测回填，不能估。
 *   minH   允许拖到的最小高；不填就没有下限（高度由面板内容决定）。
 *   own    true = 节点自带布局逻辑；它自己的最小宽等常量也从这张表取（标记用，不改变钉宽）。
 *
 * 两条生效路径（都读同一张表，改表两路一起变）：
 *   A. 所有节点：`pinNodeWidth` 在 onNodeCreated 里把**新建节点**的宽度钉成 w；
 *      `w: null` 的（按文字算宽的标签类）不钉。
 *   B. `own: true` 的节点：它自己 `web/<节点>/index.js` 里的最小宽 / 布局常量
 *      也改成 `sizeFor("QG_Xxx")` 取值，所以拖到多窄也跟着表走。
 *
 * 🔴 「钉宽」只发生在新建那一刻。节点自己通常只把宽度当**最小宽**用（`minNodeSize`），
 * 初始宽仍由 LiteGraph 的默认值给 —— 所以不钉的话，表里把 300 改成 260 会出现
 * 「表变了、节点还是 270」的假象（实测踩过）。
 *
 * 🔴 只影响新建：存档里已有宽度的节点由 onConfigure 覆盖回来，不动用户手调过的尺寸。
 */

import { chainCallback } from "./index.mjs?v=202701011340";

export const SIZES = {
    // ══════════════════════════════════════════════════════════════
    // A 组：没有自己的尺寸逻辑，宽度照表钉
    // ══════════════════════════════════════════════════════════════

    // —— 270：主体宽度，一屏并排最整齐 ——
    QG_ColorCorrect: { w: 270, minW: 140, h: 322, minH: 322 },
    QG_ColorMatch: { w: 270, minW: 140, h: 286, minH: 286 },
    // 3 输入槽 + 6 控件，真机 computeSize 210x218（pinNodeWidth 钉到 280 宽只会更矮）。
    QG_ColorMatchPro: { w: 280, minW: 140, h: 218, minH: 218 },
    QG_EmptyLatentResolution: { w: 210, minW: 140, h: 194, minH: 194 },
    QG_Exists: { w: 210, minW: 140, h: 46, minH: 46 },
    QG_FreeMemory: { w: 210, minW: 140, h: 26, minH: 26 },
    // 预览面板：标题 30 + 两个控件 92 + 画布 150 + 状态条 22 + 内边距。
    // 高度给不够时，CSS 的 overflow:hidden 会把状态条连 STOP 一起裁掉（实测过）。
    QG_StepPreview: { w: 320, minW: 270, h: 360, minH: 240 },
    QG_IfElse: { w: 210, minW: 140, h: 78, minH: 78 },
    QG_ImageGrid: { w: 270, minW: 140, h: 130, minH: 130 },
    // 1 输入 + 3 输出（WIDTH / HEIGHT / COUNT），实测 computeSize 159x66
    QG_ImageOrLatentSize: { w: 210, minW: 140, h: 66, minH: 66 },
    // 9 控件 + 1 输入槽 + 3 输出，实测 computeSize 210x170；旧默认 290 底部大片空白，
    // 2026-11-24 收紧到 170，migrateH 让老存档也跟着收；前端 shrinkNodeHeight 按模式显隐再压。
    QG_RatioResolution: { w: 270, minW: 160, h: 170, minH: 170, migrateH: 290 },
    QG_ImageScale: { w: 270, minW: 160, h: 334, minH: 334 },
    // ↑ h 是实测的：computeSize 给 210x334（16 槽 / 10 控件），按「10 控件 + 4 输出」
    //   估成 320 会裁掉最下面那十几个像素。别估，跑 _probe_sizes_vs_table.cjs。
    // 3 控件 + 1 输入槽 + 5 输出（标准化的尺寸由「模型档位」决定，不是用户填的）。
    // h 实测：computeSize 给 210x162。
    QG_ImageNormalize: { w: 270, minW: 160, h: 162, minH: 162 },
    QG_AddWatermark: { w: 270, minW: 160, h: 366, minH: 366 },  // 13 控件 + 2 输入 + 1 输出
    QG_MaskColorize: { w: 270, minW: 140, h: 170, minH: 170 },
    QG_MaskConcat: { w: 270, minW: 140, h: 102, minH: 102 },
    // 3 下拉 + 2 可选输入 + 3 输出；真机 computeSize 210x146，按内容收紧避免底部大片空白。
    // migrateH：旧默认高度 200 的已存工作流加载时顺带收紧；手拖过的其它尺寸不动。
    QG_MaskBlend: { w: 270, minW: 160, h: 150, minH: 150, migrateH: 200 },
    QG_MaskAnalysis: { w: 270, minW: 160, h: 250, minH: 250 },
    QG_MaskDetect: { w: 270, minW: 140, h: 58, minH: 58 },  // 1 输入 + 1 滑块 + 1 输出
    // ↑ h 是实测的：computeSize 给 210x250（12 槽 / 4 控件），写 230 会裁掉最下面
    //   那行输出槽。别按「5 个输入 + 7 个输出」估，槽是 20px 一条算的。
    QG_MaskRefine: { w: 270, minW: 140, h: 342, minH: 342 },
    // 2 输入 + 5 控件 + 3 输出，实测 computeSize 210x194；旧 240 空白约 46px。
    QG_RemoveBGByMask: { w: 270, minW: 160, h: 194, minH: 194, migrateH: 240 },  // 按遮罩抠图
    // 12 个控件（尺寸四件套 + 四方向扩展 + 倍数 + 补洞 + 填充）铺满 315 高。
    QG_MaskCrop: { w: 270, minW: 160, h: 315, minH: 315 },
    QG_CropRestore: { w: 270, minW: 160, h: 170, minH: 170 },
    QG_MaskAlign: { w: 270, minW: 160, h: 150, minH: 150 },
    // 18 个控件（3 必填 + 15 可选），没有面板，高度就是控件叠起来。
    QG_CropForInpaint: { w: 270, minW: 160, h: 460, minH: 460 },
    // 5 个控件（2 必填 + 3 可选）。
    QG_StitchInpaint: { w: 270, minW: 160, h: 198, minH: 198 },
    QG_RouteBlocker: { w: 210, minW: 140, h: 82, minH: 82 },
    QG_SizeSelector: { w: 270, minW: 140, h: 310, minH: 310 },
    // 实测 computeSize 210x78；前端旧 fitHeight 估算撑到 102 留白，已改为实测优先。
    // migrateH=102 让老存档里被撑高的节点加载时收紧到 78。
    QG_TextConcat: { w: 270, minW: 140, h: 78, minH: 78, migrateH: 102 },
    // 1 控件 + 1 输出，真机 computeSize 210x58；pinNodeWidth 钉宽只会更矮。
    // 3 输入槽 + 6 控件（透明度滑条 / 扩展 / 模糊 / 匹配开关 / 图像×2），实测 computeSize 210x194；
    // 旧 210 空白约 16px。
    QG_ImageMergeMask: { w: 270, minW: 160, h: 194, minH: 194, migrateH: 210 },
    // 4 控件 + 1 输入 + 1 输出，真机 computeSize 210x130（同 ImageGrid 的布局）。
    // 原来是「待测」估值 190，底部空了约 60px（用户 2026-11-23 截图报），改 130。
    QG_ColorImage: { w: 270, minW: 160, h: 130, minH: 130 },
    // 2 可选输入槽 + 4 控件 + 2 输出槽，实测 computeSize 210x150；旧 190 空白约 40px。
    QG_ImageScaleRange: { w: 270, minW: 160, h: 150, minH: 150, migrateH: 190 },


    QG_StringConstant: { w: 270, minW: 140, h: 58, minH: 58 },
    // 多行控件 + 布尔开关 + 1 输出，真机 computeSize 210x112。
    QG_StringConstantMultiline: { w: 270, minW: 140, h: 112, minH: 112 },
    QG_TextReplace: { w: 270, minW: 140, h: 202, minH: 202 },

    // —— 400：带多行输入框，270 打不动字 ——
    QG_TextEditOutput: { w: 400, minW: 140, h: 200, minH: 200 },  // 显示名「文本」
    QG_TextSplit: { w: 270, minW: 140, h: 272, minH: 272 },
    QG_StringSwitch: { w: 270, minW: 140, h: 200, minH: 200 },
    // 1 多行文本 + 2 数字 + 1 开关 + 1 个「从 COMBO 链接中获取值」按钮 + 2 输出。
    // h 实测：加完「从 COMBO 链接中获取值」按钮后 computeSize 是 210x204
    // （探针只数普通控件时给 180，少算按钮那一行 —— 真机新建出来是 204）。
    QG_PromptLine: { w: 270, minW: 140, h: 204, minH: 204 },

    // ══════════════════════════════════════════════════════════════
    // B 组：自带布局，宽度 / 最小宽由节点自己从表里读
    // ══════════════════════════════════════════════════════════════

    QG_AnySwitch: { w: 210, minW: 140, h: 46, minH: 46, own: true },  // 胶囊开关，宽度跟内容走
    QG_BoolToggle: { w: 210, minW: 210, h: 58, minH: 58, own: true },  // 整张节点就是一枚开关
    QG_Number: { w: 210, minW: 210, h: 96, minH: 60, own: true },  // 一行「值」+ 可拖数字框
    QG_Slider: { w: 270, minW: 270, h: 58, minH: 58, own: true },  // 经典模式 canvas 自绘 320×58
    QG_Math: { w: 270, minW: 270, h: 156, minH: 60, own: true },  // 表达式行 + 两行变量
    QG_DisplayAny: { w: 270, minW: 250, h: 270, minH: 96, own: true },  // 预览区跟着图片比例
    // 导出图像：常驻黑色预览舞台 + 底栏齿轮弹出 6 行设置浮层（web/export_image，同「图像对比」）。
    // 默认尺寸与「图像对比」完全对齐；6 行原 widget 收起不占高；
    // DOM 面板常驻黑框（空态提示 + 运行后预览图 + 尺寸字 / 文件名格式 / 齿轮）。
    QG_ExportImage: { w: 430, minW: 220, h: 645, minH: 220, own: true },
    QG_ImageCompare: { w: 430, minW: 220, h: 645, minH: 220, own: true },  // 对比台
    // 高度随预览图比例浮动（实测经典 677 / Vue 732，注释旧范围 692~726 已过时），h 只是新建时的名义值
    QG_ImageCropRotatePad: { w: 430, minW: 330, h: 696, minH: 456, own: true },  // 三个并列面板
    QG_LoadImage: { w: 430, minW: 250, h: 645, minH: 312, own: true },  // 选择行 + 舞台 + 底栏，2:3
    // LoRA 面板：新建实测 430x210（settleHeight 按 computeSize 收敛后的高度）
    QG_LoraLoader: { w: 430, minW: 320, h: 210, minH: 160, own: true },  // LoRA 面板
    QG_MDReader: { w: 400, minW: 140, h: 360, minH: 360, own: true },  // 文档预览（最小宽不额外限制）
    // 画板 + 底栏。预览面板是画布，压到 220 以下不能操作（见 index.js 的 PANEL_MIN_H），
    // 所以节点地板 = 面板地板 + 标题/底栏，由面板自报，表里只给新建时的高度。
    // 默认 430x645，与「加载图像」同尺寸，并排摆时上下边对得上。
    QG_OutpaintBoard: { w: 430, minW: 380, h: 645, minH: 470, own: true },
    // 画板节点（合并自作者自有插件 ComfyUI-QG-LayoutBox）。默认 430×645，与
    // 「加载图像」同尺寸，并排摆时上下边对得上（同 QG_OutpaintBoard）；minW 420
    // 保留画板自身的最小绘制宽度，h 是 _fitNodeHeight 在 430 宽下的实测高度。
    QG_LayoutBox: { w: 430, minW: 420, h: 645, own: true },
    QG_RunTimer: { w: 270, minW: 270, h: 90, minH: 90, own: true },  // 计时器深色面板（Capture it 字体），2026-11-23 改 270x90
    // 紧凑档面板只有 70 高（完整 178）：minH 取 70，否则 pinNodeSize 的
    // minHeight=120 会把紧凑节点卡在 120（高度下不去）。默认（h）仍是完整档。
    QG_Seed: { w: 320, minW: 300, h: 216, minH: 70, own: true },  // 种子卡片
    QG_TripleLoader: { w: 430, minW: 140, h: 218, minH: 218, own: true },  // 三联加载器，实测 computeSize 210x218，与 LoRA 加载器等宽
    QG_WorkflowNote: { w: 520, minW: 300, h: 620, minH: 120, own: true },  // 说明卡
    // 便签：没有面板，尺寸就是用户拖的那块矩形。默认 560x120 与类里的 size 一致。
    QG_Note: { w: 560, minW: 120, h: 120, minH: 60, own: true },
    QG_WorkflowSwitches: { w: 300, minW: 210, h: 134, minH: 60, own: true },  // 开关条
    // 设置点 / 获取点（一对虚拟节点）。节点自己的 constructor 也写 [210, 60]，
    // 但表里必须登记：pinNodeSize 对「QG_ 开头却不在表里」的会回落 270，
    // 一登记这两块小方块就会被拉宽。own 不加 —— 它们没有自己的布局逻辑。
    // 双式数学运算：两个单行表达式 + 5 个输入槽 + 5 个输出槽，纯后端原生控件。
    // h 为真机 computeSize 实测值，见 tools/_probe_sizes_vs_table.cjs。
    QG_DualMath: { w: 270, minW: 220, h: 187, minH: 60 },
    // 长短边：3 个输入槽 + 3 个输出槽、无控件，纯后端。h 为真机 computeSize 实测值。
    QG_LongShortSide: { w: 270, minW: 220, h: 66, minH: 60 },
    // QG LoRA堆：动态高度节点（行数 = SLOT_COUNT = 24，可零行）。
    // 新建空堆按零行自然高 102 给紧凑默认 120；加行时前端 fitHeight() 自行长高，
    // 24 行全展开实测 678，不需要在尺寸表里预占 678（否则空堆下方一大片空白）。
    // 宽度 430 = 与 QG_LoraLoader（LoRA 加载器）同宽（用户 2026-11-22 要求）。
    // 行绘制宽度按 nodeWidth 算，加宽后行/强度条/× 会自动铺满，不用另调。
    QG_LoraSwitchStack: { w: 430, minW: 430, h: 120, minH: 120 },
    // 图像适配缩放：h 是占位值，必须用 tools/_probe_sizes_vs_table.cjs 实测后回填。
    // h 是「全部 10 个控件都可见」时的实测高度（334）。这是动态显隐节点：
    // 前端在 onNodeCreated 里按目标模式收起无关控件，新建默认 megapixels 实测 190；
    // 切到宽高 / 补边会按内容增高（最多 262），切换时节点自己重算高度。
    QG_ImageFitResize: { w: 300, minW: 280, h: 190, minH: 120 },
    // 批次拆分：h 是占位值，必须用 tools/_probe_sizes_vs_table.cjs 实测后回填。
    QG_BatchSplit: { w: 300, minW: 280, h: 78, minH: 78 },
    // 批次合并：h 是占位值，必须用 tools/_probe_sizes_vs_table.cjs 实测后回填。
    QG_BatchMerge: { w: 300, minW: 280, h: 78, minH: 78 },
    // 批次抽帧：h 是占位值，必须用 tools/_probe_sizes_vs_table.cjs 实测后回填。
    QG_BatchEveryNth: { w: 300, minW: 280, h: 102, minH: 102 },
    // 编辑对位回源：h 是占位值，必须用 tools/_probe_sizes_vs_table.cjs 实测后回填。
    QG_RealignToSource: { w: 300, minW: 280, h: 146, minH: 146 },
    // 切块(像素)：实测 computeSize 210x278（2 输入 + 6 控件 + 6 输出）
    QG_TiledUpscale: { w: 300, minW: 280, h: 278, minH: 278 },
    // 切块拼回：h 是占位值，必须用 tools/_probe_sizes_vs_table.cjs 实测后回填。
    // 11-29 追加 align/color_match 两个控件后实测 210x126（原 78）。
    QG_TiledUpscaleStitch: { w: 300, minW: 280, h: 198, minH: 198 },
    // 布尔到整数：1 强制接线输入 + 1 输出，无控件；真机 computeSize 140x26。
    QG_BoolToInt: { w: 210, minW: 140, h: 26, minH: 26 },
    // 字符串选择：多行文本框 + 2 控件，真机 computeSize 210x136。
    QG_StringSelect: { w: 270, minW: 220, h: 136, minH: 120 },
    // 批次计数：1 任意类型接线输入 + 1 输出，无控件；真机 computeSize 140x26。
    QG_BatchCount: { w: 210, minW: 140, h: 26, minH: 26 },
    // 循环开始：12-22 P0/P1 增强后 9 输入 + 4 控件 + 9 输出，实测 computeSize 210x290。
    QG_ForLoopStart: { w: 270, minW: 220, h: 290, minH: 290 },
    // 循环结束：增强后 9 输入 + 2 控件 + 4 输出，实测 computeSize 210x182。
    QG_ForLoopEnd: { w: 270, minW: 220, h: 182, minH: 182 },
    // ---- 2026-11-25 从 Multipack v2.22.13 搬入的 9 个节点 ----
    // h 全部按真机 computeSize() 实测（_probe_all_sizes 建节点读数），
    // 各 +2px 余量防主题字体偏大时裁末行 —— 不是按控件数估的。
    QG_ColorPicker: { w: 270, minW: 240, h: 104, minH: 104 },
    QG_DualColorPicker: { w: 290, minW: 260, h: 148, minH: 148 },
    QG_ColorConvert: { w: 270, minW: 240, h: 104, minH: 104 },
    QG_CustomColor: { w: 300, minW: 270, h: 204, minH: 204 },
    QG_DominantColor: { w: 290, minW: 260, h: 84, minH: 84 },
    // 动态槽节点：高度由 web/image_batch_builder/index.js 的 fitNodeHeight 自己管，
    // 这里的 h 是 1 槽状态的自然高度（实测 78）。
    QG_ImageBatchBuilder: { w: 300, minW: 260, h: 78, minH: 78 },
    QG_ImageComposite: { w: 300, minW: 270, h: 172, minH: 172 },
    QG_MaskOrderFilter: { w: 330, minW: 300, h: 224, minH: 224 },
    QG_ImageMaskPreview: { w: 320, minW: 290, h: 248, minH: 248 },
    // 批次取帧：h 已按实测 computeSize=102 回填
    QG_BatchFrame: { w: 270, minW: 240, h: 102, minH: 102 },
    // 加载图像文件夹：卡片式（web/load_image_folder，5 行：文件夹+选择/尺寸/缩放/张数/子文件夹），
    // 实测 computeSize=260x280（卡片 166 + 外壳 114）。
    QG_LoadImageFolder: { w: 320, minW: 260, h: 280, minH: 280, own: true },
    // 图像智能锐化：实测 computeSize=210x130（6 槽 / 4 控件），h 取实测值。
    QG_ImageSmartSharpen: { w: 300, minW: 260, h: 130, minH: 120 },
    // 色阶：实测 computeSize=210x178（8 槽 / 6 控件），h 取实测值。
    QG_Levels: { w: 300, minW: 260, h: 178, minH: 140 },
    // 清理缓存：h 是占位值，必须用 tools/_probe_sizes_vs_table.cjs 实测后回填。
    QG_ClearCache: { w: 210, minW: 180, h: 82, minH: 60 },
    // 设置 Alpha：h 是占位值，必须用 tools/_probe_sizes_vs_table.cjs 实测后回填。
    QG_SetAlpha: { w: 270, minW: 220, h: 122, minH: 90 },
    // 皮肤美颜：h 是占位值，必须用 tools/_probe_sizes_vs_table.cjs 实测后回填。
    QG_SkinBeauty: { w: 330, minW: 280, h: 294, minH: 200 },
    // 颜色校准器：h 是占位值，必须用 tools/_probe_sizes_vs_table.cjs 实测后回填。
    QG_ColorCalibrator: { w: 330, minW: 280, h: 242, minH: 180 },
    // 图像转遮罩：h 是占位值，必须用 tools/_probe_sizes_vs_table.cjs 实测后回填。
    QG_ImageToMask: { w: 300, minW: 240, h: 240, minH: 160 },
    // 遮罩反相：h 是占位值，必须用 tools/_probe_sizes_vs_table.cjs 实测后回填。
    QG_MaskInvert: { w: 260, minW: 220, h: 90, minH: 60 },
    // 图像混合：h 是占位值，必须用 tools/_probe_sizes_vs_table.cjs 实测后回填。
    QG_ImageBlend: { w: 300, minW: 240, h: 180, minH: 130 },
    // 通道合并：h 是占位值，必须用 tools/_probe_sizes_vs_table.cjs 实测后回填。
    QG_ChannelMerge: { w: 280, minW: 230, h: 180, minH: 130 },
    // 通道拆分：h 是占位值，必须用 tools/_probe_sizes_vs_table.cjs 实测后回填。
    QG_ChannelSplit: { w: 260, minW: 220, h: 120, minH: 90 },
    // Latent 缩放：h 是占位值，必须用 tools/_probe_sizes_vs_table.cjs 实测后回填。
    QG_LatentScale: { w: 300, minW: 240, h: 290, minH: 200 },
    // Latent 裁剪：h 是占位值，必须用 tools/_probe_sizes_vs_table.cjs 实测后回填。
    QG_LatentCrop: { w: 300, minW: 240, h: 310, minH: 210 },
    // 文本条件判断：h 是占位值，必须用 tools/_probe_sizes_vs_table.cjs 实测后回填。
    QG_TextCondition: { w: 300, minW: 240, h: 220, minH: 160 },
    // 按宽高比缩放：h 是占位值，必须用 tools/_probe_sizes_vs_table.cjs 实测后回填。
    QG_AspectRatioScale: { w: 210, minW: 180, h: 330, minH: 260 },
    // Kandinsky SR2 超分：新增 kernels 下拉后实测 computeSize 210x394（16 输入 + 15 控件 + 1 输出）
    QG_KandinskyUpscale: { w: 320, minW: 260, h: 394, minH: 394 },
    // Kandinsky SR2 遮罩双创造力：h 是占位值，必须用 tools/_probe_sizes_vs_table.cjs 实测后回填。
    QG_KandinskyMaskedDual: { w: 320, minW: 260, h: 320, minH: 240 },
    // 一键抠图：2026-12-10 实测 computeSize()=210x102。
    QG_BackgroundRemove: { w: 270, minW: 220, h: 102, minH: 60 },
    // Ideogram 魔法提示词：h 由 tools/_probe_sizes_vs_table.cjs 实测回填（computeSize 210x336，13 槽 / 8 控件）。
    QG_IdeogramMagicPrompt: { w: 320, minW: 280, h: 336, minH: 200 },
    // 颜色匹配（精确）：h 是占位值，必须用 tools/_probe_sizes_vs_table.cjs 实测后回填。
    QG_ColorMatchExact: { w: 320, minW: 280, h: 190, minH: 120 },
    // 调整图像/遮罩大小：h 是占位值，必须用 tools/_probe_sizes_vs_table.cjs 实测后回填。
    QG_ResizeImageMask: { w: 340, minW: 300, h: 154, minH: 120 },
    // 切块(分辨率)：2 输入 + 5 控件 + 6 输出，实测 computeSize 210x254
    QG_TiledSquareUpscale: { w: 300, minW: 280, h: 254, minH: 254 },
    // 切块拼回(高级)（折叠收起态）：2 输入 + 10 控件（默认只显示 2 行 + 高级选项开关）+ 3 输出，
    // 实测 computeSize 210x146（宽钉 300 后仍是 3 行控件）；展开时前端自行按自然高度放大。
    QG_TileMerge: { w: 300, minW: 280, h: 146, minH: 146 },
    // 接缝评估：无折叠，高度即 computeSize（210x122，槽 7 / 控件 2）。
    QG_TileSeamMetrics: { w: 300, minW: 280, h: 122, minH: 122 },
    // 文本卡片：对齐参考卡片节点外观（宽 340 / 高 190，文本框随高度撑开）
    QG_ConditionalResize: { w: 320, minW: 300, h: 354, minH: 216, own: true },  // 条件缩放自绘卡片（实测 computeSize 210x354）
    QG_RetouchPrompt: { w: 320, minW: 300, h: 312, minH: 274, own: true },  // 修图指令自绘卡片（实测 computeSize 210x312）
    QG_Text: { w: 340, minW: 300, h: 190, minH: 160 },
    // 编辑锁定：h 为 8199 实测值（computeSize 210x142）。
    QG_EditLock: { w: 320, minW: 280, h: 160, minH: 142 },
    // 编辑锁定还原：h 为 8199 实测值（computeSize 210x122）。
    QG_EditLockRestore: { w: 320, minW: 280, h: 140, minH: 122 },
    // 保留细节：实测 computeSize 210x264（标题/插槽 88 + 卡片净高 148 + DOM wrapper 余量）；
    // 打开预览时前端自动增高到约 352，不会在底部留大片空白。
    QG_KeepDetail: { w: 320, minW: 280, h: 264, minH: 264 },
    // 画布尺寸：实测 computeSize=320x531（节点自己按面板净高定高，新建即收敛到 531）。
    QG_CanvasSize: { w: 340, minW: 320, h: 531, minH: 320 },
    // 对齐图像：实测 computeSize=210x188（宽度被 pinNodeWidth 钉成 320）；默认 resize 模式
    // floorHeight = CHROME_H(96) + 卡片(82) + 6 = 184，按实测回填 188 防裁底；卡片按模式自适应加高（crop/pad 220、pad+color 256）。
    QG_AlignImage: { w: 320, minW: 280, h: 188, minH: 184 },
    // 忽略多组：空面板根元素 88（外框 16 + 提示区 60 + 底部留白 12），节点高 = 根元素 + 22
    // （DOM 包装内缩 16 + 经典画布行距 6）= 110；1 组时根元素 62 → 节点 84（minH），
    // 随编组数自动增高（5 组：根元素 230 → 节点 252）。改高度公式要同步这里。
    QG_IgnoreGroups: { w: 350, minW: 280, h: 110, minH: 84, own: true },
    // 切块重绘：实测 computeSize 210x450（宽度会被钉成 330），h 取 450 贴合全部 14 个控件。
    QG_TiledRedraw: { w: 330, minW: 280, h: 450, minH: 300 },
    // 高/低频细节恢复：自绘卡片（web/qg_frequency_detail_restore），3 行数字框；
    // 卡片净高 112 + 标题/插槽 88 = 200，外加 DOM wrapper 余量实测 computeSize 210x210，按实测回填。
    QG_FrequencyDetailRestore: { w: 320, minW: 280, h: 210, minH: 210 },
    // Kandinsky SR2 整图超分：实测 computeSize 210x322（13 输入 + 12 控件 + 1 输出），h 取实测值。
    QG_KandinskyWholeUpscale: { w: 320, minW: 260, h: 322, minH: 322 },
    // 加载图像列表：卡片式（web/load_image_list，3 行：文件夹+选择/张数/子文件夹），
    // 实测 computeSize=260x218（卡片 104 + 外壳 114）。
    QG_LoadImageList: { w: 320, minW: 260, h: 218, minH: 218, own: true },
    // 导出图像列表：与「导出图像」同款常驻黑色预览舞台 + 底栏齿轮弹出 7 行设置浮层
    // （web/export_image_list，共用 shared/export_panel.mjs）；默认尺寸与「图像对比」完全对齐。
    QG_ExportImageList: { w: 430, minW: 220, h: 645, minH: 220, own: true },
    // 逐张队列：9 输入 / 0 输出，无前端卡片；实测 computeSize=210x226，h 留 14px 余量。
    QG_FolderQueueNext: { w: 300, minW: 260, h: 240, minH: 226 },
};

/** 不在表里的节点用这个（新节点忘了登记也有兜底）。 */
export const DEFAULT_WIDTH = 270;
export const DEFAULT_MIN_WIDTH = 220;

/** 这个节点在表里的原始条目；没有就是 null。 */
export function entryFor(nodeName) {
    if (!nodeName) return null;
    return SIZES[nodeName] ?? null;
}

/**
 * 取默认尺寸：`{ w, minW, h }`。
 * 表里没有的 QG_ 节点退回 `DEFAULT_WIDTH`；`w: null` 原样返回（宽度跟内容算）。
 */
export function sizeFor(nodeName) {
    if (!nodeName || !String(nodeName).startsWith("QG_")) {
        return { w: null, minW: null, h: null, minH: null };
    }
    const entry = SIZES[nodeName];
    if (!entry) return { w: DEFAULT_WIDTH, minW: DEFAULT_MIN_WIDTH, h: null, minH: null };
    const w = entry.w ?? null;
    return {
        w,
        minW: entry.minW ?? w ?? DEFAULT_MIN_WIDTH,
        h: entry.h ?? null,
        minH: entry.minH ?? null,
        migrateH: entry.migrateH ?? null,
    };
}

/** 这个节点该钉多宽；返回 null = 不碰（表里 w 为 null，即宽度跟内容算）。 */
export function widthFor(nodeName) {
    const { w } = sizeFor(nodeName);
    if (!w) return null;
    return w;
}

/** 这个节点允许拖到的最小宽。 */
export function minWidthFor(nodeName) {
    return sizeFor(nodeName).minW;
}

/** 这个节点写死的默认高；没填就是 null，高度交给节点自己算。 */
export function heightFor(nodeName) {
    return sizeFor(nodeName).h;
}

/**
 * 把尺寸钉在 nodeType 上：新建时按表设宽高，并守住最小宽高。
 *
 * 三件事：
 *   1. **默认宽 / 默认高**：onNodeCreated 末尾一次性设好（覆盖节点自己给的临时尺寸）；
 *   2. **最小宽 / 最小高**：写 `minWidth` / `minHeight` 给 LiteGraph 自己的拖拽夹取用，
 *      同时追加一层 `onResize` 兜底 —— 只加严不降低，节点自带的硬地板（`minNodeSize`）更大时听它的；
 *   3. `w: null` 的节点（宽度按文字算）整条跳过。
 *
 * 🔴 只影响新建：存档里已有尺寸的节点由 onConfigure 覆盖回来，不动用户调过的尺寸。
 */
export function pinNodeSize(nodeType, nodeData) {
    const { w, h, minW, minH, migrateH } = sizeFor(nodeData?.name);
    if (!w) return;

    const clamp = (node) => {
        if (minW && node.size[0] < minW) node.size[0] = minW;
        if (minH && node.size[1] < minH) node.size[1] = minH;
    };

    chainCallback(nodeType.prototype, "onNodeCreated", function () {
        if (typeof this.size?.[0] === "number" && Math.abs(this.size[0] - w) > 0.5) {
            this.size[0] = w;
        }
        if (h && typeof this.size?.[1] === "number" && Math.abs(this.size[1] - h) > 0.5) {
            this.size[1] = h;
        }
        // 只加严：节点自己（widget 的 minNodeSize）已经给了更大的地板就听它的
        if (minW) this.minWidth = Math.max(Number(this.minWidth) || 0, minW);
        if (minH) this.minHeight = Math.max(Number(this.minHeight) || 0, minH);
        this.setDirtyCanvas?.(true, true);
    });

    // 旧默认高度的存量节点：加载存档时只收紧「正好还是旧默认值」的节点，
    // 用户自己拖成别的高度一律保留（不拿新默认值覆盖用户布局）。
    if (migrateH && h) {
        chainCallback(nodeType.prototype, "onConfigure", function () {
            if (Math.abs(this.size[1] - migrateH) < 0.5) {
                this.size[1] = h;
                this.setDirtyCanvas?.(true, true);
            }
        });
    }

    // LiteGraph 各版本对 minWidth / minHeight 的处理不一致（有的只在拖拽时读，setSize 不读），
    // 所以既写属性给拖拽用，也在 setSize / onResize 之后直接把 size 夹回来。
    // 🔴 chainCallback 是**后置**执行（原函数跑完再跑我们的），所以这里改的是 this.size，不是参数。
    // 🔴 1.58.5 起 node.size 是 Float64Array，而且来自前端另一个 JS realm：
    //    Array.isArray / ArrayBuffer.isView 实测两者皆 false，按类型判断会整条失效。
    //    不看类型，只看能不能按下标读到两个数字（普通数组 / 跨 realm 类数组都认）。
    const isSizeLike = (value) => Boolean(value)
        && typeof value.length === "number"
        && typeof value[0] === "number"
        && typeof value[1] === "number";
    chainCallback(nodeType.prototype, "onResize", function () {
        if (isSizeLike(this.size)) clamp(this);
    });
    chainCallback(nodeType.prototype, "setSize", function () {
        if (isSizeLike(this.size)) clamp(this);
    });
}

/** 旧名，保持调用方不变。 */
export const pinNodeWidth = pinNodeSize;

// 调试用：探针（tools/_probe_verify_sizes.cjs）直接读这张表做比对。
// `__QG_SIZE_TABLE__` 是给外部插件读的公开名字 —— ComfyUI-QG-NodeMeasure
// （右键「测量尺寸」）靠它显示节点的「默认」尺寸，没装 QG-tools 时那一行自动降级。
// 同一个对象挂两个名字，省得两边口径不一。
globalThis.__QG_SIZES__ = SIZES;
globalThis.__QG_SIZE_TABLE__ = SIZES;
