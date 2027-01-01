// 下拉选项的中文标签（英文值 → 中文），由 tools/gen_combo_zh.py 生成，别手改。
//
// 为什么需要这一层：选项值本身必须保持英文（它存进工作流的 widgets_values，
// 是数据不是文案），中文界面要让用户看到「不缩放」而不是 "none"，只能靠前端
// 把显示名换掉。litegraph 的 combo 本来就带 getOptionLabel 钩子 ——
// ComboWidget._displayValue 和 useWidgetSelectItems 都认它，canvas 与 Vue 两种
// 渲染模式一并覆盖，不用自己画控件、也不动存的值。
//
// 老工作流里存的还是中文值（"不缩放" 这类）。这里两手都兜：
//   · configure 之前把存档里的中文值就地换成英文（新存档从此干净）
//   · getOptionLabel 认不出英文值时原样返回 —— 没迁干净的老图也不会显示成空白
//
// 数据源：nodes/_qg_combo_legacy.py 的 LEGACY 表（Python 侧执行期兜底用的是同一张表）。

import { wantsChinese } from "./zh.mjs?v=202701011340";
import { chainCallback } from "./index.mjs?v=202701011340";

export const COMBO_ZH = {
    QG_ImageScaleRange: {
        limit_mode: {
            "long": "长边",
            "short": "短边",
            "width": "宽度",
            "height": "高度",
            "both": "宽度与高度",
        },
    },
    QG_ColorImage: {
        size: {
            "custom": "自定义",
            "256x256": "256x256",
            "512x512": "512x512",
            "768x768": "768x768",
            "1024x1024": "1024x1024",
            "512x768": "512x768",
            "768x512": "768x512",
            "768x1024": "768x1024",
            "1024x768": "1024x768",
            "1024x1536": "1024x1536",
            "1536x1024": "1536x1024",
        },
    },
    QG_AddWatermark: {
        h_position: {
            "center": "居中",
            "left": "靠左",
            "right": "靠右",
        },
        v_position: {
            "center": "居中",
            "top": "靠上",
            "bottom": "靠下",
        },
    },
    QG_CropForInpaint: {
        rescale_algorithm: {
            "bilinear": "双线性",
            "bicubic": "双三次",
            "area": "面积平均",
            "nearest": "最近邻",
        },
    },
    QG_ColorMatchPro: {
        method: {
            "mkl": "MKL 线性映射",
            "hm": "直方图匹配",
            "reinhard": "莱因哈德色彩迁移",
            "mvgd": "多元高斯分布",
            "hm-mvgd-hm": "直方图-多元高斯-直方图",
            "hm-mkl-hm": "直方图-MKL-直方图",
            "reinhard_lab": "Reinhard Lab（快速）",
            "wavelet": "小波变换",
            "adain": "自适应实例统一化",
        },
    },
    QG_ColorMatch: {
        method: {
            "wavelet": "小波变换",
            "adain": "自适应实例统一化",
            "mmd": "最大均值差异",
            "histogram": "直方图匹配",
            "reinhard": "莱因哈德色彩迁移",
            "mvgd": "多元高斯分布",
            "histogram-mvgd-histogram": "直方图匹配-多元高斯分布-直方图匹配",
            "histogram-mmd-histogram": "直方图匹配-最大均值差异-直方图匹配",
            "reinhard-lab-gpu": "Reinhard Lab GPU算法",
            "mean-only": "仅均值",
        },
        ref_mode: {
            "all-merged": "全部合并",
            "first-frame": "仅第一帧",
            "per-frame": "逐帧对应",
        },
        src_mode: {
            "per-frame": "逐帧",
            "whole-batch": "全批统一",
        },
        scope: {
            "all": "全部",
            "chroma-only": "仅色度",
            "luma-only": "仅明暗",
        },
        mask_use: {
            "result-only": "仅结果",
            "also-restrict-reference": "也限定目标统计",
        },
    },
    QG_ExportImage: {
        subsampling: {
            "4:4:4": "4:4:4（最高画质）",
            "4:2:2": "4:2:2（均衡）",
            "4:2:0": "4:2:0（最省体积）",
        },
        alpha_mode: {
            "on-white": "合成白底",
            "on-black": "合成黑底",
            "keep-alpha": "保留透明（PNG / WEBP）",
        },
    },
    QG_ExportImageList: {
        subsampling: {
            "4:4:4": "4:4:4（最高画质）",
            "4:2:2": "4:2:2（均衡）",
            "4:2:0": "4:2:0（最省体积）",
        },
        alpha_mode: {
            "on-white": "合成白底",
            "on-black": "合成黑底",
            "keep-alpha": "保留透明（PNG / WEBP）",
        },
        naming: {
            "keep": "保持原名",
            "prefix": "前缀+原名",
            "suffix": "原名+后缀",
            "number": "编号命名",
        },
    },
    QG_ImageGrid: {
        background: {
            "black": "黑色",
            "white": "白色",
        },
    },
    QG_MaskColorize: {
        color_name: {
            "black": "黑",
            "white": "白",
            "gray": "灰",
            "red": "红",
            "green": "绿",
            "blue": "蓝",
        },
    },
    QG_MaskConcat: {
        direction: {
            "left-right": "左右",
            "top-bottom": "上下",
        },
    },
    QG_Number: {
        kind: {
            "integer": "整数",
            "float": "浮点数",
        },
    },
    QG_RouteBlocker: {
        mode: {
            "empty": "仅输出空值",
            "cut": "中断后续分支",
        },
    },
    QG_SizeSelector: {
        ratio: {
            "none": "无",
            "from-preset": "采用比例",
        },
    },
    QG_EmptyLatentResolution: {
        aspect_ratio: {
            "1:1 (Square)": "1:1（方形）",
            "2:3 (Portrait Photo)": "2:3（竖版摄影）",
            "3:2 (Photo)": "3:2（横版摄影）",
            "3:4 (Portrait Standard)": "3:4（竖版标准）",
            "4:3 (Standard)": "4:3（标准）",
            "9:16 (Portrait Widescreen)": "9:16（竖版宽屏）",
            "16:9 (Widescreen)": "16:9（宽屏）",
            "21:9 (Ultrawide)": "21:9（超宽屏）",
        },
    },
    QG_LoadImage: {
        tint_color: {
            "white": "白",
            "red": "红",
            "orange": "橙",
            "yellow": "黄",
            "green": "绿",
            "cyan": "青",
            "blue": "蓝",
            "purple": "紫",
            "gray": "灰",
        },
    },
    QG_Slider: {
        kind: {
            "integer": "整数",
            "float": "浮点数",
        },
    },
    QG_TextReplace: {
        mode: {
            "literal": "字面",
            "regex": "正则",
        },
    },
    QG_TextSplit: {
        input_source: {
            "text-field": "文本框",
            "external-list": "外部列表",
        },
    },
    QG_OutpaintBoard: {
        unit: {
            "pixels": "像素",
            "percent": "百分比",
        },
    },
    QG_RatioResolution: {
        ratio: {
            "original": "原始比例",
            "custom": "自定义宽高",
        },
        mode: {
            "long-side": "固定长边",
            "short-side": "固定短边",
            "width": "固定宽度",
            "height": "固定高度",
            "total-pixels": "总像素",
            "long-side-range": "长边（范围）",
        },
    },
    QG_StepPreview: {
        method: {
            "auto": "自动",
            "latent2rgb": "快速",
            "taesd": "清晰",
            "none": "关闭",
        },
    },
    QG_ImageFitResize: {
        target_mode: {
            "megapixels": "百万像素",
            "longest_edge": "长边",
            "shortest_edge": "短边",
            "width_height": "宽高",
            "scale_factor": "倍数",
        },
        keep_proportion: {
            "stretch": "拉伸",
            "fit": "适应画布",
            "cover_crop": "裁剪",
            "pad": "填充",
        },
        interpolation: {
            "lanczos": "Lanczos 重采样（高质量抗锯齿）",
            "bicubic": "双三次",
            "bilinear": "双线性",
            "nearest-exact": "邻近-精确",
            "area": "区域",
        },
        anchor: {
            "center": "居中",
            "top": "上",
            "bottom": "下",
            "left": "左",
            "right": "右",
        },
    },
    QG_BatchMerge: {
        on_mismatch: {
            "resize_to_a": "缩到 A 的尺寸",
            "resize_to_b": "缩到 B 的尺寸",
            "error": "报错",
        },
    },
    QG_RealignToSource: {
        fit: {
            "zoom + shift": "缩放 + 平移",
            "affine": "仿射（含倾斜）",
        },
        empty_fill: {
            "edge": "拉伸边缘",
            "source": "从原图填",
            "gray": "平灰（给重绘）",
        },
    },
    QG_ResizeImageMask: {
        scale_method: {
            "nearest-exact": "邻近-精确",
            "bilinear": "双线性插值",
            "area": "区域",
            "bicubic": "双三次插值",
            "lanczos": "Lanczos",
        },
    },
    QG_ImageScale: {
        scale_method: {
            "by-long-side": "按长边等比例",
            "by-short-side": "按短边等比例",
            "custom-size": "自定义宽高",
        },
        interpolation: {
            "bilinear": "双线性插值",
            "bicubic": "双三次插值",
            "area": "区域",
            "nearest-exact": "邻近-精确",
            "lanczos": "Lanczos",
        },
        scale_mode: {
            "stretch": "拉伸",
            "crop": "裁剪",
            "fill-color": "填充_自定颜色",
            "fill-border-color": "填充_边框颜色",
            "fill-edge-pixels": "填充_边缘像素",
            "total-pixels": "总像素_等比例",
        },
        anchor: {
            "center": "居中",
            "top": "上",
            "bottom": "下",
            "left": "左",
            "right": "右",
        },
        condition: {
            "always": "总是",
            "when-long-side-greater": "最长边大于时",
            "when-short-side-smaller": "最小边小于时",
        },
    },
    QG_ImageNormalize: {
        model: {
            "Qwen-Image 1K": "Qwen-Image 1K 桶",
            "Qwen-Image 2K": "Qwen-Image 2K 桶",
            "SDXL 1K": "SDXL 1K 桶",
            "SD 1.5 512": "SD 1.5 512 桶",
            "SD 1.5 768": "SD 1.5 768 桶",
            "Flux 1MP": "Flux 1MP 桶",
            "Flux 2MP": "Flux 2MP 桶",
        },
        resize_method: {
            "lanczos": "Lanczos（最锐利）",
            "bicubic": "双三次（平滑）",
            "bilinear": "双线性（快）",
            "nearest": "最近邻（硬边）",
        },
    },
    QG_MDReader: {
        mode: {
            "plain": "纯文本",
            "raw": "原始",
        },
    },
    QG_MaskAlign: {
        align_x: {
            "none": "不移动",
            "center": "居中",
            "left": "左",
            "right": "右",
        },
        align_y: {
            "none": "不移动",
            "center": "居中",
            "top": "上",
            "bottom": "下",
        },
        output: {
            "aligned": "对齐后的遮罩",
            "bbox": "外接矩形",
        },
    },
    QG_MaskBlend: {
        blend_mode: {
            "add": "相加",
            "subtract": "相减",
            "intersect": "相交",
            "exclude": "排除",
            "left": "保留左半",
            "right": "保留右半",
            "top": "保留上半",
            "bottom": "保留下半",
        },
        bbox: {
            "off": "不替换",
            "original": "原始尺寸",
            "square_long": "正方形（长边）",
            "square_short": "正方形（短边）",
            "square_width": "正方形（按宽）",
            "square_height": "正方形（按高）",
        },
        align: {
            "left": "左",
            "right": "右",
            "center": "居中",
            "top": "上",
            "bottom": "下",
        },
    },
    QG_MaskCrop: {
        size_mode: {
            "native": "原始尺寸",
            "square": "正方形",
            "custom": "自定义",
        },
        fill: {
            "edge": "边缘主色",
            "stretch": "拉伸边缘",
            "black": "黑色",
        },
    },
    QG_ColorPicker: {
        mode: {
            "HEX": "十六进制",
            "RGB": "RGB 整数",
            "HSL": "HSL 百分比",
        },
    },
    QG_DualColorPicker: {
        mode: {
            "solid": "纯色",
            "vertical_gradient": "上下渐变",
            "radial_gradient": "中心渐变",
        },
    },
    QG_ColorConvert: {
        format: {
            "#HEX": "带 # 十六进制",
            "HEX": "十六进制",
            "RGB": "RGB 整数",
            "HSL": "HSL 百分比",
        },
    },
    QG_CustomColor: {
        mode: {
            "solid": "纯色",
            "vertical_gradient": "上下渐变",
            "radial_gradient": "中心渐变",
        },
    },
    QG_ImageBatchBuilder: {
        resize_mode: {
            "first": "以第 1 张为准缩放",
            "error": "尺寸不一致就报错",
        },
    },
    QG_MaskOrderFilter: {
        priority: {
            "area": "面积大小",
            "width": "宽度大小",
            "height": "高度大小",
            "top_down": "上下左右",
            "bottom_up": "下上左右",
        },
        direction: {
            "forward": "正序",
            "reverse": "反序",
        },
    },
    QG_ImageMaskPreview: {
        index_scale: {
            "follow_mask": "跟随遮罩缩放",
            "fixed": "固定大小",
        },
    },
    QG_LoadImageFolder: {
        keep_aspect_ratio: {
            "crop": "裁切填满",
            "pad": "补边适配",
            "stretch": "拉伸",
        },
    },
    QG_Levels: {
        channel: {
            "RGB": "全通道",
            "red": "红",
            "green": "绿",
            "blue": "蓝",
        },
    },
    QG_ColorCalibrator: {
        outside_mode: {
            "edited": "编辑图低频",
            "original": "原图",
        },
    },
    QG_ImageMergeMask: {
        blend_mode: {
            "normal": "正常",
            "multiply": "正片叠底",
            "screen": "滤色",
            "overlay": "叠加",
            "soft_light": "柔光",
            "hard_light": "强光",
        },
    },
    QG_MaskRefine: {
        feather_mode: {
            "gaussian": "高斯",
            "distance": "距离场",
        },
    },
    QG_ImageToMask: {
        source: {
            "luminance": "亮度",
            "red": "红通道",
            "green": "绿通道",
            "blue": "蓝通道",
            "max_channel": "三通道最大值",
            "alpha": "Alpha",
            "color_range": "颜色范围",
        },
    },
    QG_ImageBlend: {
        blend_mode: {
            "normal": "正常",
            "multiply": "正片叠底",
            "screen": "滤色",
            "overlay": "叠加",
            "soft_light": "柔光",
            "hard_light": "强光",
            "darken": "变暗",
            "lighten": "变亮",
            "difference": "差值",
            "add": "相加",
            "subtract": "相减",
        },
        size_mode: {
            "resize_foreground": "缩放到背景",
            "resize_background": "缩放到前景",
            "error": "尺寸不符时报错",
        },
    },
    QG_LatentScale: {
        mode: {
            "scale_by": "按倍率",
            "width_height": "指定宽高",
            "long_side": "按长边",
        },
        upscale_method: {
            "bilinear": "双线性",
            "nearest": "最近邻",
            "bicubic": "双三次",
            "area": "区域",
            "bislerp": "双线性 slerp",
            "lanczos": "Lanczos",
        },
    },
    QG_LatentCrop: {
        coordinate_mode: {
            "pixels": "像素",
            "normalized": "归一化 0~1",
        },
        out_of_bounds: {
            "clamp": "收缩到图内",
            "pad_black": "补黑边",
        },
    },
    QG_TextCondition: {
        mode: {
            "contains": "包含",
            "not_contains": "不包含",
            "equals": "完全相同",
            "starts_with": "开头是",
            "ends_with": "结尾是",
            "regex": "正则表达式",
        },
    },
    QG_AspectRatioScale: {
        aspect_ratio: {
            "original": "原始比例",
            "custom": "自定义",
            "1:1": "1:1",
            "3:2": "3:2",
            "4:3": "4:3",
            "16:9": "16:9",
            "2:3": "2:3",
            "3:4": "3:4",
            "9:16": "9:16",
        },
        fit: {
            "letterbox": "等比留边",
            "crop": "等比裁切",
            "fill": "拉伸填满",
        },
        method: {
            "lanczos": "Lanczos",
            "bicubic": "双三次",
            "hamming": "Hamming",
            "bilinear": "双线性",
            "box": "盒式",
            "nearest": "邻近",
        },
        round_to_multiple: {
            "None": "不取整",
            "8": "8",
            "16": "16",
            "32": "32",
            "64": "64",
            "128": "128",
            "256": "256",
            "512": "512",
        },
        scale_to_side: {
            "None": "保持原尺寸",
            "longest": "最长边",
            "shortest": "最短边",
            "width": "宽",
            "height": "高",
            "total_pixel(kilo pixel)": "总像素（千像素）",
        },
    },
    QG_KandinskyUpscale: {
        precision: {
            "auto": "自动",
            "bfloat16": "BF16",
            "float16": "FP16",
        },
        scale_factor: {
            "1": "1 倍",
            "2": "2 倍",
            "4": "4 倍",
            "8": "8 倍",
            "16": "16 倍",
        },
        decode_mode: {
            "fast_pixel_blend": "快速像素融合",
            "fast_latent_blend": "快速潜空间融合",
            "bf16_fused_pixel_blend": "BF16 融合像素融合",
            "exact_stock_pixel_blend": "精确像素融合",
        },
        color_align: {
            "off": "关闭",
            "mean-std": "均值标准差",
            "lab": "Lab 低频",
        },
        kernels: {
            "auto": "自动",
            "triton": "Triton 融合",
            "exact": "精确对照",
        },
    },
    QG_KandinskyMaskedDual: {
        precision: {
            "auto": "自动",
            "bfloat16": "BF16",
            "float16": "FP16",
        },
        scale_factor: {
            "1": "1 倍",
            "2": "2 倍",
            "4": "4 倍",
            "8": "8 倍",
            "16": "16 倍",
        },
        kernels: {
            "auto": "自动",
            "triton": "Triton 融合",
            "exact": "精确对照",
        },
    },
    QG_KandinskyWholeUpscale: {
        precision: {
            "auto": "自动",
            "bfloat16": "BF16",
            "float16": "FP16",
        },
        scale_factor: {
            "1": "1 倍",
            "2": "2 倍",
            "4": "4 倍",
            "8": "8 倍",
            "16": "16 倍",
        },
        decode_mode: {
            "fast": "快速",
            "bf16": "BF16 解码",
            "stock": "标准对照",
        },
        color_align: {
            "off": "关闭",
            "mean-std": "均值标准差",
            "lab": "Lab 低频",
        },
        kernels: {
            "auto": "自动",
            "triton": "Triton 融合",
            "exact": "精确对照",
        },
    },
    QG_ForLoopStart: {
        mode: {
            "simple": "简单",
            "List": "列表",
        },
    },
    QG_TiledUpscaleStitch: {
        align_mode: {
            "off": "关闭",
            "translation": "邻域平移配准",
        },
    },
    QG_TileMerge: {
        blend_mode: {
            "multi_band": "多频段",
            "gaussian": "高斯",
            "linear": "线性",
            "none": "无",
        },
        color_fit: {
            "overlap": "重叠自洽",
            "histogram": "直方图",
            "none": "无",
        },
        align_mode: {
            "off": "关闭",
            "translation": "邻域平移配准",
        },
        seam_mode: {
            "none": "无",
            "dp": "动态规划",
        },
    },
    QG_EditLock: {
        lock: {
            "auto": "自动",
            "always": "始终",
            "off": "关",
        },
    },
    QG_AlignImage: {
        mode: {
            "resize": "缩放",
            "crop": "裁剪",
            "pad": "扩边",
        },
        crop_position: {
            "center": "居中",
            "top": "上",
            "bottom": "下",
            "left": "左",
            "right": "右",
        },
        pad_position: {
            "center": "居中",
            "top": "上",
            "bottom": "下",
            "left": "左",
            "right": "右",
        },
        pad_fill: {
            "replicate": "边缘延伸",
            "color": "纯色",
        },
    },
    QG_ConditionalResize: {
        edge: {
            "long_side": "长边",
            "short_side": "短边",
        },
    },
    QG_RetouchPrompt: {
        scene: {
            "remove_object": "去杂物",
            "replace_background": "换背景",
            "change_outfit": "换装",
            "light_retouch": "轻度精修",
            "restore_old_photo": "老照片修复",
            "replace_text": "改文字",
            "color_grade": "调色",
            "remove_watermark": "去水印",
            "sharpen": "清晰化",
            "custom": "自定义",
        },
        language: {
            "Chinese": "中文",
            "English": "English",
        },
    },
};

// 每个节点/控件的双向查表：en→zh 给显示，zh→en 给老存档迁移。
const LOOKUP = {};
for (const [node, inputs] of Object.entries(COMBO_ZH)) {
    LOOKUP[node] = {};
    for (const [widget, pairs] of Object.entries(inputs)) {
        const back = {};
        for (const [en, zh] of Object.entries(pairs)) back[zh] = en;
        LOOKUP[node][widget] = { pairs, back };
    }
}

/** 只在中文界面挂显示钩子；英文界面什么都不做，下拉里本来就是英文值。 */
function applyLabels(node, table) {
    for (const widget of node.widgets || []) {
        const entry = table[widget?.name];
        if (!entry) continue;
        widget.options = widget.options || {};
        if (!wantsChinese()) {
            delete widget.options.getOptionLabel;
            continue;
        }
        widget.options.getOptionLabel = (value) => {
            if (value === null || value === undefined || value === "") return "";
            // 认不出（老中文值、或用户在 API 里塞的别的值）就原样显示，别给空串
            return entry.pairs[value] ?? value;
        };
    }
}

/** 老存档：把 widgets_values 里的中文选项值换成英文（按控件名对位，不按位置猜）。 */
function migrateSaved(info, table) {
    const saved = info?.widgets_values;
    if (!Array.isArray(saved)) return;
    // 🔴 必须排除 `serialize === false` 的控件（如 widget_card 的 qg_widget_card）：
    //    它们不写进 widgets_values，却仍留在 this.widgets 里 —— 不排除的话
    //    saved.length(控件数) 与 widgets.length(含卡片) 永远不等，这里直接 return，
    //    老中文值从来没被迁过（11-17 实测 QG_Number：kind 加载后仍是 "整数"）。
    //    V1 时期靠后端 VALIDATE_INPUTS + @combo_legacy 兜住执行，所以看不出来。
    const widgets = (this.widgets || []).filter((w) => w?.serialize !== false);
    if (saved.length !== widgets.length) return; // 结构对不上就别猜，交给后端 coerce
    for (let i = 0; i < widgets.length; i += 1) {
        const entry = table[widgets[i]?.name];
        if (!entry || typeof saved[i] !== "string") continue;
        const en = entry.back[saved[i]];
        if (en !== undefined) saved[i] = en;
    }
}

/**
 * 挂到某个节点类型上。qg_init.js 的 beforeRegisterNodeDef 里调。
 *
 * 🔴 迁移必须抢在 configure 之前：`info.widgets_values` 是 configure 读的那份
 * 数据，onConfigure 时值已经按位置塞进控件了，那时候再改就晚了（canvas 能改
 * widget.value，Vue 侧的值来自构造时同步的 store，改了不重渲染）。
 * shared/index.mjs 的 chainCallback 是「先跑原来的、再跑自己的」，顺序正好反，
 * 所以这里自己写一个前置版本。
 */
export function installComboZh(nodeType, nodeData) {
    const table = LOOKUP[nodeData?.name];
    if (!table || !nodeType?.prototype) return;

    const priorConfigure = nodeType.prototype.configure;
    nodeType.prototype.configure = function (info) {
        try {
            migrateSaved.call(this, info, table);
        } catch (err) {
            console.warn("[QG-tools] 下拉选项老值迁移失败", err);
        }
        return priorConfigure ? priorConfigure.apply(this, arguments) : undefined;
    };

    chainCallback(nodeType.prototype, "onNodeCreated", function () {
        applyLabels(this, table);
    });
}
