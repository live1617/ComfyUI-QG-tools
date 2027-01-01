// QG 节点的英文搜索别名。
//
// 为什么需要这层：节点标题是英文（「Image Compare」），中文界面下由语言包翻成
// 「图像对比」，但 ComfyUI 的节点搜索只按三个字段建 Fuse 索引 —— name（节点 ID）/
// display_name / search_aliases。光靠 ID 搜不到 "compare"、"watermark" 这类口语词，
// 中文界面下更要靠这层把英文叫法留住。
//
// 这里给每个节点配一组英文叫法，由 web/node_aliases/index.js 在
// beforeRegisterVueAppNodeDefs 阶段写进节点定义的 search_aliases。
// 字段名必须是 search_aliases（下划线），前端的 ComfyNodeDefImpl 直接透传；
// 写成 searchAliases 前端不认。
//
// 每条都带上「连写形式」（imagecompare / watermark 这种），因为节点 ID 里的下划线
// 在搜索里不一定当分隔符处理，连写更稳。
//
// 🔴 中文别名也要加，别以为「中文本来就能搜」：Fuse 只按字面子串比，
// 中文名里带空格（`空 Latent 分辨率`）时，用户敲 `空latent` 是搜不到的
// （2026-10-24 实测：`空 latent` 命中，`空latent` / `空Latent` 都不命中）。
// 所以每个中文名含空格或中英混排的节点，都要补「无空格写法」。

export const NODE_ALIASES = {
    QG_LoraLoader: [
        "lora loader", "loraloader", "load lora", "lora stack", "apply lora", "lora", "LoRA加载器", "加载LoRA", "罗拉",
    ],
    QG_TripleLoader: [
        "triple loader", "tripleloader", "model loader", "modelloader", "checkpoint loader", "unet clip vae", "load checkpoint", "model", "loader", "模型加载器", "加载模型", "加载checkpoint", "三合一加载",
    ],
    QG_MDReader: [
        "md reader", "mdreader", "markdown", "markdown reader", "read markdown", "document reader", "load markdown", "document", "doc", "加载文档", "文档阅读", "读文档", "Markdown阅读",
    ],
    QG_TextEditOutput: [
        "text", "text box", "textbox", "text edit", "prompt box", "文本", "文本框", "编辑文本", "输入框",
    ],
    QG_TextReplace: [
        "text replace", "textreplace", "find and replace", "search replace", "string replace", "literal replace", "regex replace", "regex", "replace text", "text", "文本替换", "替换", "查找替换", "批量替换",
    ],
    QG_TextSplit: [
        "text split", "textsplit", "split text", "split by delimiter", "string split", "chunk text", "text", "文本按分隔符分割", "分割文本", "拆分文本", "切分", "打散",
    ],
    QG_ImageScaleRange: [
        "image scale range", "scale to range", "resize range", "limit size", "scale range",
        "图像缩放范围", "范围缩放", "图像缩放", "限制尺寸", "长边缩放",
    ],
    QG_ColorImage: [
        "solid color image", "color image", "solid color", "blank image", "fill color",
        "纯色图像", "纯色图", "生成纯色", "颜色图像", "纯色底",
    ],
    QG_ImageMergeMask: [
        "image merge mask", "merge image", "image composite", "mask overlay", "paste by mask",
        "图像合并", "遮罩合并", "叠加图像", "按遮罩合成",
    ],
    QG_StringConstant: [
        "string constant", "stringconstant", "text constant", "string value", "fixed text",
        "字符串常量", "字符串", "文本常量", "常量",
    ],
    QG_StringConstantMultiline: [
        "string constant multiline", "multiline string constant", "multiline text constant",
        "多行字符串常量", "多行文本常量", "多行常量",
    ],
    QG_TextConcat: [
        "text concat", "textconcat", "concatenate", "concat text", "merge text", "join text", "combine text", "string concat", "text", "文本合并", "合并文本", "拼接文本", "连接文本",
    ],
    QG_PromptLine: [
        "prompt line", "promptline", "prompt rows", "lines", "string list", "combo list",
        "prompt list", "split lines", "多行文本", "提示词行", "提示词列表", "按行拆分", "行列表",
        "组合列表", "字符串列表",
    ],
    QG_AnySwitch: [
        "any switch", "anyswitch", "switch", "type switch", "merge inputs", "任意切换", "切换", "通路切换", "选择器",
    ],
    QG_IfElse: [
        "if else", "ifelse", "conditional", "condition", "branch", "if then else", "是否判断", "判断", "条件", "分支",
    ],
    QG_Exists: [
        "exists", "exist", "existence", "has value", "hasvalue", "presence", "is none", "not none", "none", "null", "nil", "empty", "is empty", "missing", "optional", "passthrough", "pass through", "check", "is connected", "connected", "存在判断", "存在", "判空", "是否为空",
    ],
    QG_RouteBlocker: [
        "route blocker", "routeblocker", "block", "blocker", "blocked", "mute", "muted", "gate", "bypass", "cut", "skip", "stop", "disable branch", "silence", "execution blocker", "switch off", "路由阻断", "阻断", "拦截", "阻断器",
    ],
    QG_BoolToggle: [
        "bool switch", "boolswitch", "boolean switch", "boolean", "bool", "toggle", "switch", "on off", "master switch", "flag", "gate", "label", "caption", "named switch", "布尔开关", "开关", "开关按钮", "拨动开关",
    ],
    QG_Number: [
        "number", "value", "constant", "primitive", "int", "integer", "float", "decimal", "whole number", "double", "steps", "seed", "cfg", "strength", "denoise", "scale", "intconstant", "int constant", "num", "数值", "数字", "常量", "整数", "浮点数",
    ],
    QG_Slider: [
        "slider", "range", "range slider", "sliders", "number slider", "numberslider", "value slider", "valueslider", "slide", "number", "value", "constant", "int", "integer", "float", "decimal", "steps", "cfg", "strength", "denoise", "scale", "weight", "数值滑条", "滑条", "滑块", "拖动条", "拉杆",
    ],
    // 这个节点也能拼文本（0.9.8 起），把 text/string/format 这层叫留住，
    // 别让人非去接 TextConcat。
    QG_Math: [
        "math", "maths", "mathematics", "calculate", "calculator", "calculation", "expression", "formula", "arithmetic", "compute", "equation", "eval", "add", "subtract", "multiply", "divide", "sum", "average", "percent", "number", "value", "text", "string", "textmath", "stringmath", "format", "formatstring", "concat", "concatenate", "join", "template", "prefix", "suffix", "simplemath", "simple math", "simplemath+", "数学运算", "算式", "计算", "表达式", "加减乘除",
    ],
    QG_StringSwitch: [
        "string switch", "stringswitch", "switch string", "text switch", "prompt switch", "prompt ab", "ab test", "variant", "string", "字符串切换", "文本切换", "二选一", "切换文本",
    ],
    QG_Seed: [
        "seed", "random seed", "seed control", "seed history", "种子", "随机种子", "随机数",
    ],
    QG_DisplayAny: [
        "display any", "displayany", "show any", "debug", "preview any", "inspect", "show text", "showtext", "show anything", "showanything", "showany", "展示任意", "显示任意", "显示文本", "显示内容", "预览任意", "调试显示",
    ],
    QG_RunTimer: [
        "run timer", "runtimer", "timer", "elapsed time", "stopwatch", "execution time", "运行计时器", "计时器", "计时", "耗时",
    ],
    QG_WorkflowNote: [
        "workflow note", "workflownote", "note", "comment", "sticky note", "annotation", "workflow", "工作流说明卡", "说明卡", "说明", "注释",
    ],
    QG_Note: [
        "note", "sticky note", "stickynote", "comment", "annotation", "label", "title",
        "text card", "callout", "便签", "注释", "备注", "标题", "说明卡", "画布便签", "孤海注释",
    ],
    QG_WorkflowSwitches: [
        "workflow switches", "workflowswitches", "switch group", "toggles", "bypass switches", "workflow", "工作流开关", "开关组", "开关",
    ],
    QG_MaskDetect: [
        "mask detect", "maskdetect", "detect mask", "mask detection", "has mask", "mask exists", "mask area", "mask coverage", "area ratio", "threshold", "mask", "遮罩检测", "蒙版检测", "检测遮罩", "遮罩面积", "有效面积", "遮罩占比", "阈值", "判断遮罩",
    ],
    QG_MaskColorize: [
        "mask colorize", "maskcolorize", "color mask", "mask to color", "colorize mask", "mask", "遮罩上色", "遮罩着色", "上色", "遮罩预览",
    ],
    QG_MaskBlend: [
        "mask blend", "maskblend", "blend masks", "mask math", "mask boolean", "mask ops",
        "union", "subtract", "intersect", "exclude", "nor", "mask bbox", "bounding box",
        "mask rect", "mask region", "遮罩混合运算", "遮罩混合", "遮罩运算", "遮罩布尔",
        "相交", "相减", "排除", "外接矩形", "遮罩外接框",
    ],
    QG_MaskConcat: [
        "mask concat", "maskconcat", "concat mask", "merge masks", "join masks", "mask combine", "mask", "遮罩拼接", "遮罩合并", "合并遮罩",
    ],
    QG_MaskAnalysis: [
        "mask analysis", "maskanalysis", "analyze mask", "mask bbox", "mask bounds",
        "mask size", "mask center", "mask expand", "mask grow", "mask shrink",
        "遮罩分析", "遮罩尺寸", "遮罩范围", "遮罩外接框", "扩展遮罩", "收缩遮罩", "遮罩中心",
    ],
    QG_MaskCrop: [
        "mask crop", "maskcrop", "crop by mask", "crop to mask", "crop around mask", "mask bounding box", "mask bbox",
        "遮罩裁剪", "按遮罩裁剪", "裁图", "裁切", "框选裁剪", "裁剪",
    ],
    QG_CropRestore: [
        "crop restore", "croprestore", "paste back", "paste crop back", "stitch crop", "restore crop",
        "裁剪恢复", "贴回", "贴回原位", "缝合", "还原裁剪", "接回",
    ],
    QG_MaskAlign: [
        "mask align", "maskalign", "align mask", "center mask", "centre mask", "mask position", "move mask", "mask bbox",
        "遮罩对齐", "遮罩居中", "居中", "对齐", "位置对齐", "遮罩定位",
    ],
    QG_CropForInpaint: [
        "crop for inpaint", "cropforinpaint", "inpaint crop", "context crop", "crop and stitch",
        "masked region", "zoom inpaint", "outpaint", "extend image", "inpaint",
        "重绘裁剪", "扩图裁剪", "上下文裁剪", "重绘", "扩图", "外扩",
    ],
    QG_StitchInpaint: [
        "stitch inpaint", "stitchinpaint", "paste back", "paste inpaint", "recompose", "stitch back",
        "seam", "inpaint", "stitch",
        "重绘缝合", "缝合", "贴回", "贴回原位", "接缝", "接回去",
    ],
    QG_ImageCropRotatePad: [
        "crop", "rotate", "pad", "crop rotate pad", "croprotatepad", "outpaint", "canvas", "straighten", "deskew", "image", "图像裁剪旋转补边", "裁剪旋转补边", "裁剪", "旋转", "补边", "扩图",
    ],
    QG_LayoutBox: [
        "layout box", "layoutbox", "bounding box", "bounding boxes", "layout", "draw boxes",
        "canvas", "frame", "region", "mask", "prompt layout", "qg",
        "布局框", "布局框画板", "画框", "画板", "布局", "框选布局", "画布",
    ],
    QG_OutpaintBoard: [
        "outpaint", "outpainting", "outpaint board", "outpaintboard", "outpaint canvas", "extend canvas", "grow canvas", "expand canvas", "canvas", "pad", "padding", "board", "visual", "image", "扩图画板", "扩图", "外扩", "外补", "补边", "扩边", "扩画布", "加画布", "可视化扩图",
    ],
    QG_ColorCorrect: [
        "color correct", "colour correct", "color corrector", "color correction", "colour correction", "colorcorrection", "color grade", "colour grade", "color grading", "grading", "color adjust", "color balance", "temperature", "white balance", "tint", "hue", "hue rotate", "brightness", "contrast", "saturation", "desaturate", "gamma", "exposure", "image", "颜色校正", "校色", "色彩校正", "调色",
    ],
    QG_ColorMatchPro: [
        "color match pro", "colour match pro", "colormatchpro", "color match", "color transfer",
        "mkl", "hm", "reinhard", "mvgd", "histogram match", "wavelet", "adain",
        "keep luma", "mask feather", "颜色匹配 Pro", "颜色匹配", "颜色迁移", "配色", "保留明暗", "蒙版羽化",
    ],
    QG_ColorMatch: [
        "color match", "colour match", "color matching", "colour matching", "color transfer", "colour transfer", "colortransfer", "match color", "match colour", "match reference color", "recolor", "recolour", "palette transfer", "color harmonization", "colour harmonization", "color harmonisation", "reinhard", "mkl", "histogram match", "hist match", "reference color", "color palette", "image", "color", "颜色匹配", "配色", "色彩匹配", "统一色调",
    ],
    QG_ImageScale: [
        "image scale", "imagescale", "resize", "scale image", "image resize",
        "upscale", "downscale", "rescale", "image", "mask scale",
        "图像缩放", "缩放", "图像", "遮罩缩放", "改尺寸", "放大", "缩小", "拉伸", "填充", "等比例",
    ],
    QG_ImageNormalize: [
        "image normalize", "imagenormalize", "normalize image", "standardize", "bucket",
        "resolution bucket", "model resolution", "qwen image", "sdxl", "sd 1.5", "flux",
        "aspect bucket", "图片标准化", "图像标准化", "标准化", "分辨率桶", "模型档位",
        "档位对齐", "对齐分辨率", "统一尺寸",
    ],
    QG_LoadImage: [
        "load image", "open image", "image input", "upload image", "image source", "rgba", "alpha", "transparent", "cutout", "png alpha", "filename", "keep alpha", "transparent channel", "mask", "mask editor", "paint mask", "draw mask", "brush mask", "inpaint mask", "加载图像", "上传图像", "选图", "透明通道", "保留透明通道", "抠图", "遮罩", "遮罩编辑器", "编辑遮罩", "画遮罩", "涂遮罩", "画笔遮罩", "局部重绘遮罩", "加载图片", "读图",
    ],
    QG_ImageOrLatentSize: [
        "image size", "latent size", "get size", "resolution", "width height", "dimensions", "size info", "image", "size", "图像或Latent尺寸", "读尺寸", "取尺寸", "宽高",
    ],
    QG_AddWatermark: [
        "add watermark", "watermark", "image watermark", "text watermark", "water mark", "watermark text", "tile watermark", "logo", "stamp", "image", "添加水印", "图像添加水印", "图像水印", "文字水印", "水印", "加水印", "平铺水印", "文字叠加图像", "图上加字",
    ],
    QG_ImageGrid: [
        "image grid", "imagegrid", "grid", "tile images", "contact sheet", "collage", "mosaic", "image", "宫格图像拼接", "宫格", "拼图", "九宫格", "拼接图像",
    ],
    QG_RatioResolution: [
        "ratio", "resolution", "aspect", "aspect ratio", "megapixel", "mp", "size", "latent size",
        "ratio and resolution", "比例", "分辨率", "比例与分辨率", "宽高", "百万像素", "尺寸", "倍数取整",
    ],
    QG_SizeSelector: [
        "size selector", "sizeselector", "resolution preset", "aspect ratio", "size picker", "megapixel", "megapixels", "mp", "preset ratio", "adopt ratio", "ratio preset", "ratio", "size", "尺寸选择器", "选尺寸", "尺寸预设",
    ],
    // 中文名是「空 Latent 分辨率」，中间那个空格会让「空latent」搜不到 ——
    // 中文用户基本不会敲空格，所以中英文两种写法的无空格变体都要登记。
    QG_EmptyLatentResolution: [
        "空latent", "空 latent", "空latent分辨率", "空 latent 分辨率", "空latent图像", "宽高比", "百万像素", "出图尺寸", "empty latent", "emptylatent", "empty latent resolution", "emptylatentresolution", "empty latent image", "latent", "latent resolution", "resolution", "resolution selector", "resolutions", "aspect ratio", "ratio", "preset ratio", "megapixel", "megapixels", "mp", "width height", "dimensions", "batch size", "multiple", "size", "image", "空Latent分辨率", "空Latent", "分辨率", "空画布",
    ],
    QG_ImageCompare: [
        "image compare", "imagecompare", "compare", "ab compare", "before after", "diff", "slide compare", "image", "image comparer", "comparer", "side by side", "compare images", "图像对比", "对比图", "前后对比", "对比", "左右对比",
    ],
    QG_ExportImage: [
        "save image", "saveimage", "export image", "exportimage", "save", "export", "write image", "jpg", "jpeg", "png", "webp", "quality", "compress", "image", "导出图像", "导出", "保存图片", "输出图片",
    ],
    QG_FreeMemory: [
        "free memory", "freememory", "free vram", "vram", "unload models", "unload", "offload",
        "empty cache", "clear cache", "purge", "cleanup", "release memory", "clean memory",
        "释放显存", "清显存", "显存清理", "清理显存", "清空显存", "腾显存", "显存不足", "爆显存",
        "卸载模型", "清缓存", "清理缓存",
    ],
    QG_StepPreview: [
        "step preview", "steppreview", "sampler preview", "live preview", "preview steps",
        "latent preview", "preview", "taesd", "latent2rgb", "quick preview", "no preview",
        "采样预览", "步预览", "中间预览", "实时预览", "过程预览", "预览开关", "预览方式",
        "关闭预览", "打开预览", "开预览", "关预览", "taesd 预览",
    ],
    QG_RemoveBGByMask: [
        "remove bg by mask", "removebg", "remove background", "cutout", "mask cutout",
        "alpha", "rgba", "transparent", "stroke", "outline", "crop to mask", "background removal",
        "抠图", "去背景", "移除背景", "按遮罩抠图", "遮罩抠图", "透明底", "描边", "裁边",
    ],
    QG_MaskRefine: [
        "mask refine", "maskrefine", "refine mask", "grow mask", "shrink mask", "expand mask",
        "feather", "blur mask", "fill holes", "smooth mask", "levels", "guided filter",
        "alpha matting", "mask fix", "mask cleanup", "edge refine",
        "遮罩精修", "精修遮罩", "遮罩羽化", "羽化遮罩", "遮罩扩缩", "扩张遮罩", "收缩遮罩",
        "补洞", "填洞", "遮罩补洞", "遮罩平滑", "平滑遮罩", "去锯齿", "边缘精修", "导向滤波",
        "抠像", "色阶", "黑白场", "修遮罩", "遮罩修边",
    ],
    QG_DualMath: [
        "dual math", "two expressions", "double expression", "math expression",
        "calculate", "formula", "variables", "expression", "dualmath",
        "双式数学", "双表达式", "数学运算", "表达式", "计算", "公式", "变量", "运算", "qg",
    ],

    QG_LongShortSide: [
        "long short side", "long side", "short side", "aspect ratio",
        "image size", "width height", "dimension", "measure", "ratio",
        "长边", "短边", "长短边", "宽高比", "比值", "图像尺寸", "尺寸", "qg",
    ],
    QG_LoraSwitchStack: [
        "lora switch stack", "switchable lora", "boolean lora", "lora 开关", "lora 开关堆", "qg",
        // 11-11 改叫「QG LoRA堆」，新旧叫法都留着，老工作流/老习惯照样搜得到。
        "qg lora", "qg lora堆", "lora堆", "lora stack",
    ],
    QG_ImageFitResize: [
        "image fit resize", "fit resize", "megapixels", "budget resize", "图像适配缩放", "按预算缩放", "适配画布", "qg",
    ],
    QG_BatchSplit: [
        "batch split", "split frames", "拆分", "批次拆分", "切分", "qg",
    ],
    QG_BatchMerge: [
        "batch merge", "merge frames", "合并", "批次合并", "拼接", "qg",
    ],
    QG_BatchEveryNth: [
        "select every nth", "batch nth", "抽帧", "批次抽帧", "间隔", "跳帧", "qg",
    ],
    QG_RealignToSource: [
        "realign", "align to source", "register", "zoom drift", "shift", "对齐", "回贴", "对位", "漂移", "编辑对齐", "qg",
    ],
    QG_TiledUpscale: [
        "tiled upscale", "tile upscale", "tiles", "split into tiles", "megapixels", "upscale", "切块", "切块(像素)", "切块像素", "切块超分", "分块", "放大", "超分", "qg",
    ],
    QG_TiledUpscaleStitch: [
        "tiled upscale stitch", "join tiles", "merge tiles", "tiled upscale", "拼接", "拼回", "切块拼回", "切块超分拼回", "融合", "qg",
    ],
    QG_BoolToInt: [
        "bool to int", "booltoint", "boolean to integer", "true false", "1 0", "布尔到整数", "布尔转整数", "布尔转数字", "qg",
    ],
    QG_StringSelect: [
        "string select", "string selector", "select string", "pick line", "line picker", "字符串选择", "字符串选择器", "选字符串", "取第几行", "qg",
    ],
    QG_BatchCount: [
        "batch count", "batchcount", "count batch", "batch size", "frame count", "批次计数", "批次数量", "批次", "数批次", "qg",
    ],
    QG_ForLoopStart: [
        "for loop start", "forloop", "循环开始", "for循环", "qg",
    ],
    QG_ForLoopEnd: [
        "for loop end", "forloop", "循环结束", "for循环", "qg",
    ],
    // ---- 2026-11-25 从 Multipack v2.22.13 搬入的 9 个节点 ----
    QG_ColorPicker: [
        "color picker", "colour picker", "swatch", "color", "colour", "hex", "取色器", "取色", "颜色", "色板", "qg",
    ],
    QG_DualColorPicker: [
        "dual color picker", "dual colour", "two colors", "color pair", "gradient colors", "双色取色器", "双色", "主色辅色", "两个颜色", "qg",
    ],
    QG_ColorConvert: [
        "color convert", "colour convert", "color converter", "hex to rgb", "rgb to hsl", "颜色转换", "色值转换", "转颜色", "hex转rgb", "qg",
    ],
    QG_CustomColor: [
        "custom color", "custom colour", "solid color", "gradient background", "color canvas", "自定义颜色", "纯色", "渐变", "底图", "qg",
    ],
    QG_DominantColor: [
        "dominant color", "dominant colour", "main color", "average color", "color extract", "主色提取", "主色", "取主色", "平均色", "qg",
    ],
    QG_ImageBatchBuilder: [
        "image batch builder", "batch builder", "combine images", "gather images", "merge images", "图像批次组合", "批次组合", "多图合并", "合批", "qg",
    ],
    QG_ImageComposite: [
        "image composite", "composite", "paste image", "overlay image", "place image", "图像合成", "合成", "贴图", "叠加", "qg",
    ],
    QG_MaskOrderFilter: [
        "mask order filter", "mask sort", "seg filter", "segs filter", "mask order", "遮罩次序过滤", "次序过滤", "遮罩排序", "过滤遮罩", "qg",
    ],
    QG_ImageMaskPreview: [
        "image mask preview", "mask preview", "mask overlay", "mask tint", "mask index", "图像与遮罩预览", "遮罩预览", "遮罩上色", "遮罩序号", "qg",
    ],
    QG_BatchFrame: [
        "batch frame", "get frame", "frame from batch", "image from batch", "index image", "batch index", "pick frame", "select frame", "批次取帧", "取帧", "从批次取图", "按索引取图", "帧", "qg",
    ],
    QG_LoadImageFolder: [
        "load image folder", "folder images", "load folder", "image batch load", "batch from folder", "load images", "directory images", "加载图像文件夹", "加载文件夹", "文件夹图片", "批量加载", "目录图片", "qg",
    ],
    QG_ImageSmartSharpen: [
        "smart sharpen", "image sharpen", "sharpen", "bilateral sharpen", "noise reduction sharpen", "智能锐化", "锐化", "噪波锐化", "护边锐化", "qg",
    ],
    QG_Levels: [
        "levels", "color levels", "adjust levels", "tone levels", "black point white point", "gamma levels", "色阶", "调整色阶", "图层色阶", "黑白场", "qg",
    ],
    QG_ClearCache: [
        "clear cache", "free cache", "purge cache", "unload models", "清理缓存", "清除缓存", "清缓存", "qg",
    ],
    QG_SetAlpha: [
        "alpha", "opacity", "transparent", "rgba", "set alpha", "透明度", "通道", "遮罩", "qg",
    ],
    QG_SkinBeauty: [
        "beauty", "skin", "retouch", "smooth", "whiten", "blemish", "face", "美颜", "磨皮", "美白", "皮肤", "祛斑", "qg",
    ],
    QG_ColorCalibrator: [
        "calibrate", "colour", "match", "reference", "changed", "restore", "校色", "校准", "颜色", "改图", "qg",
    ],
    QG_ImageToMask: [
        "image to mask", "luminance mask", "alpha mask", "color range", "chroma key", "图像转遮罩", "亮度遮罩", "通道遮罩", "抠图", "色差", "qg",
    ],
    QG_MaskInvert: [
        "invert", "invert mask", "reverse mask", "negative mask", "flip mask", "反相", "遮罩反相", "反转遮罩", "选区反选", "qg",
    ],
    QG_ImageBlend: [
        "blend", "blend modes", "multiply", "screen", "overlay", "soft light", "composite", "mix", "混合", "混合模式", "正片叠底", "滤色", "叠加", "qg",
    ],
    QG_ChannelMerge: [
        "channel merge", "merge channels", "combine channels", "rgb merge", "add alpha", "通道合并", "合并通道", "合成通道", "写入透明", "rgba", "qg",
    ],
    QG_ChannelSplit: [
        "channel split", "split channels", "rgb split", "extract alpha", "alpha channel", "通道拆分", "拆分通道", "提取通道", "提取透明", "qg",
    ],
    QG_LatentScale: [
        "latent scale", "latent upscale", "latent resize", "upscale latent", "缩放 latent", "潜空间缩放", "放大潜变量", "qg",
    ],
    QG_LatentCrop: [
        "latent crop", "crop latent", "latent slice", "裁剪 latent", "潜空间裁剪", "裁剪潜变量", "qg",
    ],
    QG_TextCondition: [
        "text condition", "string condition", "text contains", "string match", "regex text", "if text contains", "文本判断", "字符串判断", "包含判断", "正则判断", "qg",
    ],
    QG_AspectRatioScale: [
        "aspect ratio scale", "scale by aspect ratio", "image scale aspect ratio", "letterbox resize", "fit to aspect ratio", "resize to ratio", "按宽高比缩放", "宽高比缩放", "比例缩放", "letterbox", "qg",
    ],
    QG_KandinskyUpscale: [
        "kandinsky", "kandinsky upscale", "imagesr", "sr2", "image super resolution", "超分", "放大", "图像超分", "kandinsky 超分", "生成式超分", "qg",
    ],
    QG_KandinskyMaskedDual: [
        "kandinsky", "kandinsky masked", "imagesr", "sr2", "masked upscale", "dual creativity", "超分", "遮罩超分", "遮罩双创造力", "kandinsky 遮罩", "保护区域", "qg",
    ],
    QG_BackgroundRemove: [
        "background removal", "bg remove", "one click cutout", "cutout", "alpha", "matting", "抠图", "去背景", "一键抠图", "背景移除", "qg",
    ],
    QG_IdeogramMagicPrompt: [
        "ideogram", "ideogram 4.6", "magic prompt", "lora", "caption", "json", "prompt expand", "text encoder", "qwen3 vl", "qlora", "ideogram 提示词", "魔法提示词", "扩写", "字幕", "提示词", "qg",
    ],
    QG_ColorMatchExact: [
        "color match", "colour match", "precise color match", "exact color match", "local color match", "color fit", "optical flow color", "reference color", "recolor", "颜色匹配", "精确匹配", "局部匹配", "追色", "换色", "取色", "qg",
    ],
    QG_ResizeImageMask: [
        "resize", "resize image", "resize mask", "scale", "scale image", "scale mask", "image resize", "change size", "dimensions", "shrink", "enlarge", "调整大小", "缩放图像", "缩放遮罩", "图像缩放", "尺寸", "qg",
    ],
    QG_TiledSquareUpscale: [
        "tiled square upscale", "square tiles", "fixed tile size", "tile size", "square upscale", "qwen tiled upscale", "tiled upscale", "tiles", "切块", "切块(分辨率)", "切块分辨率", "方形切块", "方形切块超分", "正方形切块", "固定边长切块", "分块", "超分", "qg",
    ],
    QG_TileMerge: [
        "seam tile merge", "tile merge", "seam merge", "advanced stitch", "multi band blend", "dp seam", "seam score", "拼回", "切块拼回", "切块拼回(高级)", "切块拼回高级", "接缝拼回", "接缝融合", "接缝", "融合", "多频段", "qg",
    ],
    QG_TileSeamMetrics: [
        "seam metrics", "seam score", "seam check", "seam quality", "tile seams", "seam evaluation", "接缝评估", "接缝评分", "接缝质量", "接缝指标", "评估", "接缝", "qg",
    ],
    QG_Text: [
        "text", "text card", "text node", "text box", "multiline text", "prompt", "caption", "shared text", "string", "文本卡片", "文本", "文本节点", "多行文本", "文本框", "提示词", "字幕", "共用文字", "qg",
    ],
    QG_EditLock: [
        "edit lock", "pixel drift", "pixel shift", "color shift", "consistency", "keep unchanged", "preserve original", "no drift edit", "编辑锁定", "锁定", "防漂移", "保持原图", "局部编辑", "qg",
    ],
    QG_EditLockRestore: [
        "edit lock restore", "restore original pixels", "paste back", "keep unchanged", "编辑锁定还原", "还原", "回贴原图", "去偏色", "qg",
    ],
    QG_KeepDetail: [
        "keep detail", "frequency separation", "restore texture", "skin texture", "detail transfer", "high pass", "fine detail", "guided filter", "保留细节", "细节还原", "纹理", "高频分离", "皮肤纹理", "细节大小", "qg",
    ],
    QG_CanvasSize: [
        "canvas size", "resolution", "aspect ratio", "size", "width height", "canvas", "empty latent", "ratio chips", "megapixels", "画布尺寸", "尺寸", "比例", "分辨率", "空 latent", "百万像素", "qg",
    ],
    QG_AlignImage: [
        "align", "align image", "multiple of 8", "multiple of 16", "divisible", "divisible by", "snap size", "resize to multiple", "image resize", "对齐图像", "倍数", "整除", "尺寸对齐", "qg",
    ],
    QG_IgnoreGroups: [
        "ignore groups", "group toggle", "bypass group", "disable group", "group switch", "ignore group", "multi groups", "忽略多组", "编组开关", "分组开关", "绕过编组", "禁用编组", "多组控制", "qg",
    ],
    QG_TiledRedraw: [
        "tiled redraw", "tileredraw", "tile redraw", "tiled sampling", "tile sampling", "tiled resample", "tile resample", "tiled resampling", "tiled refine", "tile refine", "切块重绘", "分块重绘", "分块采样", "切块采样", "逐块采样", "切块精修", "分块精修", "分块细化", "qg",
    ],
    QG_ConditionalResize: [
        "conditional resize", "resize if larger", "shrink to max", "max size", "long side", "short side", "downscale", "条件缩放", "只缩不放", "长边缩放", "短边缩放", "尺寸上限", "qg",
    ],
    QG_RetouchPrompt: [
        "retouch prompt", "retouch prompt builder", "edit prompt", "inpaint prompt", "修图指令", "修图提示词", "修图指令构造器", "提示词", "qg",
    ],
    QG_FrequencyDetailRestore: [
        "frequency detail restore", "hl frequency detail restore", "h/l frequency detail restore", "high low frequency", "high-low frequency", "hf detail", "detail restore", "frequency separation", "detail recovery", "texture restore", "高低频", "高/低频细节恢复", "高低频细节恢复", "高频细节", "细节恢复", "细节还原", "qg",
    ],
    QG_KandinskyWholeUpscale: [
        "kandinsky", "imagesr", "sr2", "whole upscale", "no tile", "no tiling", "single pass", "整图超分", "不分块", "整图", "无分块", "超分", "放大", "kandinsky 超分", "qg",
    ],
    QG_LoadImageList: [
        "load image list", "image list", "load folder list", "mixed size images", "folder image list", "load images original size", "batch list", "加载图像列表", "图像列表", "混合尺寸", "逐张加载", "原尺寸加载", "qg",
    ],
    QG_ExportImageList: [
        "export image list", "save image list", "export list", "save list", "batch save", "keep original names", "export images as list", "导出图像列表", "列表导出", "整表导出", "批量保存", "原名保存", "按原名保存", "导出", "保存", "qg",
    ],
    QG_FolderQueueNext: [
        "folder queue", "queue next", "queue next image", "one prompt per image", "sequential batch", "auto queue folder", "逐张队列", "文件夹队列", "自动排队", "循环结束", "qg",
    ],
};

export const NODE_ALIAS_COUNT = Object.keys(NODE_ALIASES).length;

// 给节点定义数组补 search_aliases。defs 是 /object_info 的对象数组（前端注册前那份），
// 也可能已经是 ComfyNodeDefImpl 实例 —— 两种都是普通对象，直接写字段即可。
// 返回注入成功的节点数，便于日志里核对。
export function applyNodeAliases(defs) {
    if (!Array.isArray(defs)) return 0;
    let count = 0;
    for (const def of defs) {
        const aliases = NODE_ALIASES[def?.name];
        if (!aliases) continue;
        const current = Array.isArray(def.search_aliases) ? def.search_aliases : [];
        // 用 Set 去重，避免重复执行时越堆越多（这个函数可能被调用多次）
        def.search_aliases = [...new Set([...current, ...aliases])];
        count++;
    }
    return count;
}

// 把「别名精确命中」的 QG 节点往前提，最多提 MAX_PIN 个。
//
// 为什么需要：NodeSearchService.calcAuxScores 的打分是
// [匹配等级 a, 位置 o, 文本长度 s, fuse 分]，字典序比较。中文界面下 display_name 是「文本」，
// 英文词只能从 name（QG_TextEditOutput）拿到 a=2；而几十个原生节点叫 `Text xxx`，a=1（前缀命中），
// 于是搜 text 时 QG 文本在全量 481 条里排第 159 —— UI 只取前 64 条，等于搜不到。
//
// 克制规则（用户 2026-10-18：「不要太抢位」）：
//   • 每次最多提前 2 个，不是所有命中项一起拎到前面；
//   • 优先提「别名里排序更靠前」的那个（英文名本身排第一 → 最相关）；
//   • 没被提的命中项保持它原来的名次，不会被额外抬高；
//   • 只认精确相等（aliases.includes(q)），模糊蹭上的不动。
const MAX_PIN = 2;

// 该词在别名数组里的位置：越小越相关（英文名本身在最前）
function aliasRank(def, query) {
    const aliases = NODE_ALIASES[def?.name];
    if (!Array.isArray(aliases)) return 999;
    const i = aliases.findIndex((a) => String(a).toLowerCase() === query);
    return i === -1 ? 999 : i;
}

// 所有别名的小写形态。查询词不是其中之一时，提权根本无从谈起 —— 用它来跳过
// 那次「不限条数的补搜」。这一步很关键：装了 3500+ 个节点的环境里，补搜一次要
// 100ms 上下，而它每个按键都会跑，等于把输入框拖成幻灯片。
const EXACT_ALIASES = new Set();
for (const list of Object.values(NODE_ALIASES)) {
    for (const alias of list) EXACT_ALIASES.add(String(alias).toLowerCase());
}

export function pinExactAliasHits(store) {
    const service = store?.nodeSearchService;
    if (!service) return false;

    // 打原型补丁，不包实例：nodeDef store 里的 nodeSearchService 是 computed，
    // 节点定义一变就 new 一个新实例，包在旧实例上的方法会跟着作废（实测会时灵时不灵）。
    const proto = Object.getPrototypeOf(service);
    const original = proto?.searchNode;
    if (typeof original !== "function") return false;
    if (proto.__qgPatched) return true;      // 已经打过了，算完成（扩展重载时会走到这里）

    let currentQuery = "";      // 闭包存当前查询词（写 Pinia store 的临时属性读不回来）
    const isHit = (def) => {
        const aliases = NODE_ALIASES[def?.name];
        return (
            Array.isArray(aliases) &&
            aliases.some((alias) => String(alias).toLowerCase() === currentQuery)
        );
    };

    proto.searchNode = function (query, filters = [], options, extra = {}) {
        currentQuery = typeof query === "string" ? query.trim().toLowerCase() : "";

        const out = original.call(this, query, filters, options, extra);
        if (!currentQuery) return out;

        // 命中项按「别名里的位置」排，最相关的那个排最前；sort 是稳定的，同分保持原顺序
        const rank = (d) => aliasRank(d, currentQuery);

        const hit = out.filter(isHit);
        if (hit.length) {
            // 已经在结果里：只把前 MAX_PIN 个往前提，其余留在原地
            const pinned = hit.slice().sort((a, b) => rank(a) - rank(b)).slice(0, MAX_PIN);
            const pinnedSet = new Set(pinned);
            return [...pinned, ...out.filter((d) => !pinnedSet.has(d))];
        }

        // 一个都没进前 N 条。只有整个词真的等于某个别名时才值得再搜一遍全量 ——
        // 否则（"a"、"mask c" 这种半截词）补搜一次要 100ms 上下、每个按键都跑，
        // 用户看到的就是「输入框卡住，半天才出字」。
        if (!EXACT_ALIASES.has(currentQuery)) return out;
        const all = original.call(this, query, filters, undefined, extra);
        const pinned = all
            .filter(isHit)
            .sort((a, b) => rank(a) - rank(b))
            .slice(0, MAX_PIN);
        if (!pinned.length) return out;

        // 底用 out（已截断的那批），不要拿全量结果去拼，避免列表突然变长
        const pinnedSet = new Set(pinned);
        const merged = [...pinned, ...out.filter((d) => !pinnedSet.has(d))];
        return options?.limit ? merged.slice(0, options.limit) : merged;
    };

    proto.__qgPatched = true;
    return true;
}

// LiteGraph 侧的兜底：老式右键「添加节点」菜单读的是 registered_node_types，
// 那份定义和后端 /object_info 不是同一个对象，得单独补一次。
export function applyNodeAliasesToLiteGraph(liteGraph) {
    const types = liteGraph?.registered_node_types;
    if (!types) return 0;
    let count = 0;
    for (const [name, aliases] of Object.entries(NODE_ALIASES)) {
        const nodeClass = types[name];
        if (!nodeClass || Array.isArray(nodeClass.search_aliases)) continue;
        nodeClass.search_aliases = aliases.slice();
        count++;
    }
    return count;
}
