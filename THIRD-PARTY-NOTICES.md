# 第三方组件声明（Third-Party Notices）

本文件随 ComfyUI-QG-tools 一起分发，逐条列出本插件中含有的其他开源项目代码、
各自的许可证与修改情况。

> 由 `tools/gen_third_party_notices.py` 从 `ORIGINS.json` 生成，**请勿手改**；
> 要增删节点或改来源，改 `ORIGINS.json` 后重跑脚本。

- 本插件：ComfyUI-QG-tools · GPL-3.0-or-later · https://github.com/live1617/ComfyUI-QG-tools
- 依据：`ORIGINS.json`（更新于 2026-12-28）
- 规模：124 个节点 = **0 个搬运** + **124 个原创**

## 口径

- **搬运**：整段照抄上游代码，只改类名 / 节点 ID / 分类 / 显示名 / 中文文案，
  逻辑基本没动。下面按上游项目分组逐条列出。
- **原创**：代码由本插件作者自己写 —— 从零实现、参考上游思路后自己重写、
  或合并作者自己的插件，三种都算。参考对象集中列在文末，**不构成代码来源**。

## 统一改动

所有搬运节点都做了以下几件事：

- 节点 ID / 类名加 `QG_` 前缀，分类统一到 `QG-tools` 下
- 显示名去掉上游前缀；输入名、输出名、提示文案译为中文
- 代码注释与说明重写为中文
- 少量上游 bug 修复与行为调整，逐条写在对应源文件头部的 `QG changes` 段

每个搬运源文件的头部都写着 `Ported from <上游>（许可证）`、原作者署名，以及
`Modified for ComfyUI-QG-tools on <日期>` 的修改声明 —— GPL-3.0 §5(a) 要求
分发修改版时明确声明改动并给出日期。

## MIT 部分移植（算法 / 几何模块）

下列节点的节点层与前端界面由本插件自行实现，但包含来自 ComfyUI-AusBoss
（MIT，作者 ausboss）的算法 / 几何模块移植。移植文件头部保留了
`Copyright (c) 2026 ausboss · MIT` 与修改声明；MIT 全文见
`licenses/ComfyUI-AusBoss-LICENSE.txt`。

| 本插件节点 | 上游节点 | 移植文件 | 修改 / 保留说明 |
|---|---|---|---|
| `QG_EditLock` | ComfyUI-AusBoss「Edit Lock 🆎」 | `nodes/_qg_edit_lock_helpers.py`, `nodes/_qg_realign_helpers.py` | 节点层与界面自写；后端算法辅助模块移植自 AusBoss（MIT），已保留署名与修改声明。 |
| `QG_EditLockRestore` | ComfyUI-AusBoss「Edit Lock Restore 🆎」 | `nodes/_qg_edit_lock_helpers.py`, `nodes/_qg_edit_tint_helpers.py`, `nodes/_qg_realign_helpers.py` | 节点层与界面自写；后端算法辅助模块移植自 AusBoss（MIT），已保留署名与修改声明。 |
| `QG_KeepDetail` | ComfyUI-AusBoss「Keep Detail 🆎」 | `nodes/_qg_detail_helpers.py` | 节点层、前端卡片与实时预览自写；线性光细节分离与引导滤波辅助模块移植自 AusBoss（MIT）。 |
| `QG_CanvasSize` | ComfyUI-AusBoss「Latent Size 🆎」 | `web/qg_canvas_size/resolution_math.mjs` | 节点层与前端卡片自写；纯几何运算模块移植自 AusBoss（MIT），并已移除面板未使用的上游导出。 |
| `QG_AlignImage` | ComfyUI-AusBoss「Align Image 🆎」 | `nodes/_qg_align_helpers.py`, `nodes/_qg_pad_helpers.py` | 节点层与前端卡片自写；倍数对齐辅助模块移植自 AusBoss（MIT），复用本包填充原语。 |

此外，多节点共享的 `nodes/_qg_color_helpers.py` 含 ComfyUI-AusBoss
`nodes/_color_helpers.py`（MIT）的 LAB 转换与色彩匹配实现移植，
文件头已保留 `Copyright (c) 2026 ausboss · MIT` 与修改声明。

## GPL-3.0 来源

下列上游与本插件同为 GPL-3.0，按 GPL-3.0 §5 的要求：保留原作者署名、
声明修改、并以同一许可证分发。本项目根目录的 `LICENSE` 即 GPL-3.0 全文，
可直接作为这些组件的许可证副本。

（无）

## 原创节点里的参考对象

下面列出原创节点的参考对象；其中部分节点含上节标注的上游 MIT 算法移植，
其余代码均由本插件作者实现。列出参考对象只是说明思路来源，便于溯源。

| 本插件节点 | 显示名 | 参考对象 | 许可证 | 关系 |
|---|---|---|---|---|
| `QG_FreeMemory` | 释放显存 | ComfyUI-AusBoss「Free Memory 🆎」 | MIT | 参考思路，代码自行实现 |
| `QG_RemoveBGByMask` | 按遮罩抠图 | ComfyUI-QG-Multipack v0.1.0「QG_RemoveBGByMask」 | GPL-3.0-or-later | 作者自有插件，合并进来 |
| `QG_MaskBlend` | 遮罩混合运算 | ComfyUI-QG-Multipack v0.1.0「QG_MaskBlend」 | GPL-3.0-or-later | 作者自有插件，合并进来 |
| `QG_MaskAnalysis` | 遮罩分析 | ComfyUI-QG-Multipack v0.1.0「QG_MaskAnalysis」 | GPL-3.0-or-later | 作者自有插件，合并进来 |
| `QG_MaskDetect` | 遮罩检测 | ComfyUI-QG-Multipack v0.1.0「QG_MaskDetect」 | GPL-3.0-or-later | 作者自有插件，合并进来 |
| `QG_MaskRefine` | 遮罩精修 | ComfyUI-AusBoss「Mask Refine 🆎」 | MIT | 参考思路，代码自行实现 |
| `QG_LoraLoader` | LoRA 加载器 | ComfyUI-AusBoss「LoRA Loader 🆎」 | MIT | 参考思路，代码自行实现 |
| `QG_ImageCropRotatePad` | 图像裁剪 + 旋转 + 补边 | ComfyUI-AusBoss「Image Crop + Rotate + Pad 🆎」 | MIT | 参考思路，代码自行实现 |
| `QG_OutpaintBoard` | 扩图画板（可视化） | 孤海工具箱 Goohaitools-comfyui「外补画板（可视化）」 | GPL-3.0 | 参考思路，代码自行实现 |
| `QG_WorkflowNote` | 工作流说明卡 | ComfyUI-AusBoss「Workflow Note 🆎」 | MIT | 参考思路，代码自行实现 |
| `QG_WorkflowSwitches` | 工作流开关 | ComfyUI-AusBoss「Workflow Switches 🆎」 | MIT | 参考思路，代码自行实现 |
| `QG_RunTimer` | 运行计时器 | ComfyUI-QG-Multipack v0.1.0「QG_Timer」 | GPL-3.0-or-later | 作者自有插件，合并进来 |
| `QG_ImageCompare` | 图像对比 | ComfyUI-AusBoss「Image Compare A/B 🆎」 | MIT | 参考思路，代码自行实现 |
| `QG_Seed` | 种子 | ComfyUI-AusBoss + rgthree-comfy「Seed 🆎 / Seed」 | MIT | 参考思路，代码自行实现 |
| `QG_TextEditOutput` | 文本 | ComfyUI_Muye「Text Edit Output」 | MIT | 参考思路，代码自行实现 |
| `QG_AddWatermark` | 添加水印 | ComfyUI-QG-Multipack v0.1.0「QG_AddWatermark」 | GPL-3.0-or-later | 作者自有插件，合并进来 |
| `QG_ImageGrid` | 宫格图像拼接 | ComfyUI_Muye「MuyeGridImageConcat」 | MIT | 参考思路，代码自行实现 |
| `QG_MaskColorize` | 遮罩上色 | ComfyUI_Muye「MaskColorize」 | MIT | 参考思路，代码自行实现 |
| `QG_MaskConcat` | 遮罩拼接 | ComfyUI_Muye「MaskConcatenate」 | MIT | 参考思路，代码自行实现 |
| `QG_TextSplit` | 文本按分隔符分割 | ComfyUI_Muye「TextSplitByDelimiterEnhanced」 | MIT | 参考思路，代码自行实现 |
| `QG_SizeSelector` | 尺寸选择器 | ComfyUI_Muye「MuyeSizeSelector」 | MIT | 参考思路，代码自行实现 |
| `QG_EmptyLatentResolution` | 空 Latent 分辨率 | ComfyUI-EmptyLatentResolution「EmptyLatentResolution」 | MIT | 作者自有插件，合并进来 |
| `QG_TextConcat` | 文本合并 | ComfyUI_Comfyroll_CustomNodes「CR_TextConcatenate」 | MIT | 参考思路，代码自行实现 |
| `QG_ImageScaleRange` | 图像缩放（范围） | Goohaitools-comfyui「图像缩放（范围）孤海」 | GPL-3.0-or-later | 参考思路，代码自行实现 |
| `QG_ColorImage` | 纯色图像 | ComfyUI_LayerStyle「LayerUtility: ColorImage V2」 | GPL-3.0-or-later | 参考思路，代码自行实现 |
| `QG_ImageMergeMask` | 图像合并（遮罩） | Goohaitools-comfyui「孤海-图像合并（遮罩）」 | GPL-3.0-or-later | 参考思路，代码自行实现 |
| `QG_StringConstant` | 字符串常量 | ComfyUI-KJNodes「StringConstant」 | GPL-3.0-or-later | 参考思路，代码自行实现 |
| `QG_StringConstantMultiline` | 字符串常量（多行） | ComfyUI-KJNodes「StringConstantMultiline」 | GPL-3.0-or-later | 参考思路，代码自行实现 |
| `QG_TextReplace` | 文本替换 | ComfyUI_Comfyroll_CustomNodes「CR_TextReplace」 | MIT | 参考思路，代码自行实现 |
| `QG_ColorCorrect` | 颜色校正 | comfyui-art-venture「ColorCorrect」 | MIT | 参考思路，代码自行实现 |
| `QG_ImageScale` | 图像缩放 | ComfyUI-QG-Multipack v0.1.0「QG_ImageScale」 | GPL-3.0-or-later | 作者自有插件，合并进来 |
| `QG_ImageOrLatentSize` | 图像或 Latent 尺寸 | rgthree-comfy「Image or Latent Size」 | MIT | 参考思路，代码自行实现 |
| `QG_RatioResolution` | 比例与分辨率 | ComfyUI-QG-Multipack v0.1.0「QG_RatioResolution」 | GPL-3.0-or-later | 作者自有插件，合并进来 |
| `QG_AnySwitch` | 任意切换 | 孤海工具箱 Goohaitools-comfyui「GoohaiAnySwitch」 | GPL-3.0 | 参考思路，代码自行实现 |
| `QG_DisplayAny` | 展示任意 | 孤海工具箱 Goohaitools-comfyui「GoohaiDisplayAny」 | GPL-3.0 | 参考思路，代码自行实现 |
| `QG_RouteBlocker` | 路由阻断 | 孤海工具箱 Goohaitools-comfyui「GoohaiRouteBlocker」 | GPL-3.0 | 参考思路，代码自行实现 |
| `QG_IfElse` | 是否判断 | ComfyUI-Easy-Use「easy ifElse」 | GPL-3.0 | 参考思路，代码自行实现 |
| `QG_MDReader` | 加载文档 | ComfyUI-MD-Reader「MarkdownFileReader」 | MIT | 作者自有插件，合并进来 |
| `QG_TripleLoader` | 模型加载器 | ComfyUI-TripleLoader「TripleLoader」 | MIT | 作者自有插件，合并进来 |
| `QG_StringSwitch` | 字符串切换 | ComfyUI-Crystools「Switch string [Crystools]」 | GPL-3.0 | 参考思路，代码自行实现 |
| `QG_DualMath` | 双式数学运算 | 孤海工具箱 Goohaitools-comfyui「数学运算 孤海」 | GPL-3.0 | 参考思路，代码自行实现 |
| `QG_LoadImage` | 加载图像 | Goohaitools-comfyui「加载图像」 | GPL-3.0 | 参考思路，代码自行实现 |
| `QG_MaskCrop` | 遮罩裁剪 | 孤海工具箱 Goohaitools-comfyui「GH_MaskCropV2」 | GPL-3.0 | 参考思路，代码自行实现 |
| `QG_CropRestore` | 裁剪恢复 | 孤海工具箱 Goohaitools-comfyui「GH_CropRestore」 | GPL-3.0 | 参考思路，代码自行实现 |
| `QG_MaskAlign` | 遮罩对齐 | 孤海工具箱 Goohaitools-comfyui「孤海-遮罩对齐」 | GPL-3.0 | 参考思路，代码自行实现 |
| `QG_CropForInpaint` | 重绘裁剪 | ComfyUI-AusBoss「Crop For Inpaint 🆎」 | MIT | 参考思路，代码自行实现 |
| `QG_StitchInpaint` | 重绘缝合 | ComfyUI-AusBoss「Stitch Inpaint 🆎」 | MIT | 参考思路，代码自行实现 |
| `QG_PromptLine` | 提示词行 | ComfyUI-QG-Multipack v0.1.0「QG_PromptLine」 | GPL-3.0-or-later | 作者自有插件，合并进来 |
| `QG_ImageNormalize` | 图片标准化 | ComfyUI-QG-Multipack v0.1.0「QG_ImageNormalize」 | GPL-3.0-or-later | 作者自有插件，合并进来 |
| `QG_Note` | 注释 | ComfyUI-QG-Multipack v0.1.0「QG_Note」 | GPL-3.0-or-later | 作者自有插件，合并进来 |
| `QG_LongShortSide` | 长短边 | 孤海工具箱 Goohaitools-comfyui「长边短边」 | GPL-3.0 | 参考思路，代码自行实现 |
| `QG_LoraSwitchStack` | QG LoRA堆 | ComfyUI-AusBoss「LoRA Loader 🆎」 | MIT | 参考思路，代码自行实现 |
| `QG_ImageFitResize` | 图像适配缩放 | ComfyUI-AusBoss「Image Resize」 | MIT | 参考思路，代码自行实现 |
| `QG_BatchSplit` | 批次拆分 | ComfyUI-AusBoss「Split Batch」 | MIT | 参考思路，代码自行实现 |
| `QG_BatchMerge` | 批次合并 | ComfyUI-AusBoss「Merge Batches」 | MIT | 参考思路，代码自行实现 |
| `QG_BatchEveryNth` | 批次抽帧 | ComfyUI-AusBoss「Select Every Nth」 | MIT | 参考思路，代码自行实现 |
| `QG_RealignToSource` | 编辑对位回源 | ComfyUI-AusBoss「Realign to Source (EXPERIMENTAL) 🆎」 | MIT | 参考思路，代码自行实现 |
| `QG_TiledUpscale` | 切块(像素) | ComfyUI-AusBoss「Tiled Upscale 🆎」 | MIT | 参考思路，代码自行实现 |
| `QG_TiledUpscaleStitch` | 切块拼回 | ComfyUI-AusBoss「Tiled Upscale Stitch 🆎」 | MIT | 参考思路，代码自行实现 |
| `QG_StringSelect` | 字符串选择 | ComfyUI-Impact-Pack「ImpactStringSelector / String Selector」 | MIT | 参考思路，代码自行实现 |
| `QG_BatchCount` | 批次计数 | ComfyUI_essentials「BatchCount+ / Batch Count」 | GPL-3.0 | 参考思路，代码自行实现 |
| `QG_ForLoopStart` | 循环开始 | ComfyUI-Easy-Use「For循环-起始 / easy forLoopStart」 | GPL-3.0 | 参考思路，代码自行实现 |
| `QG_ForLoopEnd` | 循环结束 | ComfyUI-Easy-Use「For循环-结束 / easy forLoopEnd」 | GPL-3.0 | 参考思路，代码自行实现 |
| `QG_ColorPicker` | 取色器 | ComfyUI-QG-Multipack v2.22.13「QG 取色器」 | GPL-3.0-or-later | 作者自有插件，合并进来 |
| `QG_DualColorPicker` | 双色取色器 | ComfyUI-QG-Multipack v2.22.13「QG 双色取色器」 | GPL-3.0-or-later | 作者自有插件，合并进来 |
| `QG_ColorConvert` | 颜色转换 | ComfyUI-QG-Multipack v2.22.13「QG 颜色转换」 | GPL-3.0-or-later | 作者自有插件，合并进来 |
| `QG_CustomColor` | 自定义颜色 | ComfyUI-QG-Multipack v2.22.13「QG 自定义颜色」 | GPL-3.0-or-later | 作者自有插件，合并进来 |
| `QG_DominantColor` | 主色提取 | ComfyUI-QG-Multipack v2.22.13「QG 主色提取」 | GPL-3.0-or-later | 作者自有插件，合并进来 |
| `QG_ImageBatchBuilder` | 图像批次组合 | ComfyUI-QG-Multipack v2.22.13「QG 图像批次组合」 | GPL-3.0-or-later | 作者自有插件，合并进来 |
| `QG_ImageComposite` | 图像合成 | ComfyUI-QG-Multipack v2.22.13「QG 图像合成」 | GPL-3.0-or-later | 作者自有插件，合并进来 |
| `QG_MaskOrderFilter` | 遮罩次序过滤 | ComfyUI-QG-Multipack v2.22.13「QG 遮罩次序过滤」 | GPL-3.0-or-later | 作者自有插件，合并进来 |
| `QG_ImageMaskPreview` | 图像与遮罩预览 | ComfyUI-QG-Multipack v2.22.13「QG 图像与遮罩预览」 | GPL-3.0-or-later | 作者自有插件，合并进来 |
| `QG_BatchFrame` | 批次取帧 | ComfyUI-KJNodes「GetImagesFromBatchIndexed」 | GPL-3.0-or-later | 参考思路，代码自行实现 |
| `QG_LoadImageFolder` | 加载图像文件夹 | ComfyUI-KJNodes「LoadImagesFromFolderKJ」 | GPL-3.0-or-later | 参考思路，代码自行实现 |
| `QG_ImageSmartSharpen` | 图像智能锐化 | ComfyUI_essentials「ImageSmartSharpen+」 | MIT | 参考思路，代码自行实现 |
| `QG_Levels` | 色阶 | ComfyUI_LayerStyle「LayerColor: Levels」 | MIT | 参考思路，代码自行实现 |
| `QG_ClearCache` | 清理缓存 | 第三方单文件节点（用户提供）「清理缓存-Heihe」 | 未标注 | 参考思路，代码自行实现 |
| `QG_SetAlpha` | 设置 Alpha | ItsGemTools「Set Image Alpha / Set Masked Alpha」 | MIT | 参考思路，代码自行实现 |
| `QG_SkinBeauty` | 皮肤美颜 | ItsGemTools「Skin Beauty」 | MIT | 参考思路，代码自行实现 |
| `QG_ColorCalibrator` | 颜色校准器 | ItsGemTools「GemColorCalibrator」 | MIT | 参考思路，代码自行实现 |
| `QG_ImageBlend` | 图像混合 | W3C Compositing and Blending Level 1「blend modes (multiply / screen / overlay / soft-light ...)」 | W3C Specification | 参考思路，代码自行实现 |
| `QG_ChannelMerge` | 通道合并 | ComfyUI_LayerStyle「LayerUtility: ImageChannelSplit / ImageChannelMerge」 | GPL-3.0-or-later | 参考思路，代码自行实现 |
| `QG_ChannelSplit` | 通道拆分 | ComfyUI_LayerStyle「LayerUtility: ImageChannelSplit / ImageChannelMerge」 | GPL-3.0-or-later | 参考思路，代码自行实现 |
| `QG_AspectRatioScale` | 按宽高比缩放 | ComfyUI_LayerStyle「LayerUtility: ImageScaleByAspectRatio V2」 | GPL-3.0-or-later | 参考思路，代码自行实现 |
| `QG_LayoutBox` | 布局框（画板） | ComfyUI-QG-LayoutBox「QG 布局框（画板·四输出）」 | GPL-3.0-or-later | 作者自有插件，合并进来 |
| `QG_TiledSquareUpscale` | 切块(分辨率) | ItsGemTools「Tiled Square Upscale (ItsGemTools)」 | MIT | 参考思路，代码自行实现 |
| `QG_TileMerge` | 切块拼回(高级) | ComfyUI-AusBoss「Tiled Upscale Stitch 🆎」 | MIT | 参考思路，代码自行实现 |
| `QG_EditLock` | 编辑锁定 | ComfyUI-AusBoss「Edit Lock 🆎」 | MIT | 参考思路；含上游 MIT 算法移植（见上节） |
| `QG_EditLockRestore` | 编辑锁定还原 | ComfyUI-AusBoss「Edit Lock Restore 🆎」 | MIT | 参考思路；含上游 MIT 算法移植（见上节） |
| `QG_KeepDetail` | 保留细节 | ComfyUI-AusBoss「Keep Detail 🆎」 | MIT | 参考思路；含上游 MIT 算法移植（见上节） |
| `QG_CanvasSize` | 画布尺寸 | ComfyUI-AusBoss「Latent Size 🆎」 | MIT | 参考思路；含上游 MIT 算法移植（见上节） |
| `QG_AlignImage` | 对齐图像 | ComfyUI-AusBoss「Align Image 🆎」 | MIT | 参考思路；含上游 MIT 算法移植（见上节） |
| `QG_IgnoreGroups` | 忽略多组 | Goohaitools-comfyui「忽略多组 孤海」 | GPL-3.0 | 参考思路，代码自行实现 |
| `QG_TiledRedraw` | 切块重绘 | ComfyUI-TiledUpscale「TiledUpscale」 | MIT | 参考思路，代码自行实现 |
| `QG_ConditionalResize` | 条件缩放（只缩不放） | ComfyUI-QG-Retouch v0.2.6「QG_ConditionalResize」 | GPL-3.0-or-later | 作者自有插件，合并进来 |
| `QG_RetouchPrompt` | 修图指令构造器 | ComfyUI-QG-Retouch v0.2.6「QG_RetouchPrompt」 | GPL-3.0-or-later | 作者自有插件，合并进来 |
| `QG_FrequencyDetailRestore` | 高/低频细节恢复 | ComfyUI_LayerStyle「LayerUtility: HLFrequencyDetailRestore」 | MIT | 参考思路，代码自行实现 |
| `QG_FolderQueueNext` | 逐张队列 | ComfyUI-FolderQueue「FolderQueueNext」 | MIT | 参考思路，代码自行实现 |

## 完全原创（无上游参考）

26 个节点从零实现，没有对应的上游项目：`QG_ColorMatch`、`QG_ColorMatchPro`、`QG_BoolToggle`、`QG_Number`、`QG_Slider`、`QG_Math`、`QG_Exists`、`QG_ExportImage`、`QG_StepPreview`、`QG_BoolToInt`、`QG_ImageToMask`、`QG_MaskInvert`、`QG_LatentScale`、`QG_LatentCrop`、`QG_TextCondition`、`QG_KandinskyUpscale`、`QG_KandinskyMaskedDual`、`QG_BackgroundRemove`、`QG_IdeogramMagicPrompt`、`QG_ColorMatchExact`、`QG_ResizeImageMask`、`QG_TileSeamMetrics`、`QG_Text`、`QG_KandinskyWholeUpscale`、`QG_LoadImageList`、`QG_ExportImageList`。

另有 26 个节点合并自作者自己的插件（`QG_RemoveBGByMask`、`QG_MaskBlend`、`QG_MaskAnalysis`、`QG_MaskDetect`、`QG_RunTimer`、`QG_AddWatermark`、`QG_EmptyLatentResolution`、`QG_ImageScale`、`QG_RatioResolution`、`QG_MDReader`、`QG_TripleLoader`、`QG_PromptLine`、`QG_ImageNormalize`、`QG_Note`、`QG_ColorPicker`、`QG_DualColorPicker`、`QG_ColorConvert`、`QG_CustomColor`、`QG_DominantColor`、`QG_ImageBatchBuilder`、`QG_ImageComposite`、`QG_MaskOrderFilter`、`QG_ImageMaskPreview`、`QG_LayoutBox`、`QG_ConditionalResize`、`QG_RetouchPrompt`），版权同属作者。

> 合并自自有插件不等于整包搬过来：随包资源按许可与体积另作判断。例如 ComfyUI-QG-Multipack 的 `assets/fonts/`（54 MB，含苹方、华文细黑等商业授权字体）不进本仓库，`QG_ImageMaskPreview` 因此改成读系统字体与插件自己的 `fonts/` 目录，与 `QG_AddWatermark` 的口径一致。

## 许可兼容性

MIT 与 GPL-3.0 兼容（MIT 允许再许可为 GPL-3.0），因此本项目整体以
GPL-3.0-or-later 分发是合规的。被搬运部分的原始版权仍归各上游作者所有；
MIT 来源的许可证全文一并保留在 `licenses/` 目录。

## 如何复核

- `ORIGINS.json` —— 机器可读的逐节点来源清单，本文件的唯一真相源
- `NODE-ORIGINS.md` —— 由同一份清单渲染的人读版（README 里是短引用）
- 源文件头部 —— 每个搬运文件都写明上游、许可证、原作者与修改声明
