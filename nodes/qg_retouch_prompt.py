# -*- coding: utf-8 -*-
"""QG_RetouchPrompt（修图指令构造器）。
来源：作者自有插件 ComfyUI-QG-Retouch v0.2.6 / qg_retouch/nodes_prompt.py，合并进 QG-tools；
依赖：仅 re / comfy_api.latest.io（无包内相对导入）。
中文显示名与说明见 locales/zh/nodeDefs.json。
"""
from __future__ import annotations

import re

from comfy_api.latest import io
from ._qg_combo_legacy import coerce

# 下拉选项值一律英文 key（本包规范），中文仅作显示/内部模板键。
SCENES = [
    "remove_object", "replace_background", "change_outfit", "light_retouch",
    "restore_old_photo", "replace_text", "color_grade", "remove_watermark",
    "sharpen", "custom",
]
SCENE_ZH = {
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
}
LANGUAGES = ("Chinese", "English")

# 保留项卡片选项（中文 -> 英文词组）
KEEP_OPTIONS = [
    "面部身份与五官", "发型", "姿势与表情", "背景",
    "画面文字", "光线与色调", "构图与视角",
]
KEEP_EN = {
    "面部身份与五官": "facial identity and features",
    "发型": "hairstyle",
    "姿势与表情": "pose and expression",
    "背景": "background",
    "画面文字": "on-image text",
    "光线与色调": "lighting and color tone",
    "构图与视角": "composition and camera angle",
}

# 场景 -> 动作句模板，{target} 为用户填写的目标描述
ACTIONS = {
    "去杂物": "移除{target}，并自然补全被遮挡的背景，使补全区域与周围无缝衔接。",
    "换背景": "将背景替换为{target}，保持人物边缘自然、光影与新背景协调。",
    "换装": "将服装替换为{target}，服装贴合身体与姿态，褶皱与光影自然。",
    "轻度精修": "仅对{target}做轻微修饰，保留真实皮肤纹理与自然质感。",
    "老照片修复": (
        "修复照片的{target}，恢复清晰度与自然色彩，"
        "尽量保留人物原有特征与年代感。"
    ),
    "改文字": "将画面中的文字改为“{target}”，保持原有字体风格、位置与排版。",
    "调色": "调整{target}，统一色调与光影层次，保持自然不过度。",
    "去水印": "移除{target}，并自然补全被遮挡的画面内容，不留下涂抹痕迹。",
    "清晰化": "提升{target}的清晰度与细节，抑制噪点与压缩痕迹，避免过度锐化与塑料感。",
    "自定义": "{target}",
}

ACTIONS_EN = {
    "去杂物": "Remove {target} and naturally fill in the occluded background so the inpainted area blends seamlessly with its surroundings.",
    "换背景": "Replace the background with {target}, keeping subject edges natural and the lighting consistent with the new background.",
    "换装": "Replace the clothing with {target}, fitting the body and pose naturally with realistic folds and lighting.",
    "轻度精修": "Apply only subtle retouching to {target}, preserving real skin texture and a natural look.",
    "老照片修复": (
        "Restore {target} in this old photo, recovering clarity and natural color "
        "while keeping the subject's original features and period character."
    ),
    "改文字": 'Change the text in the image to "{target}", preserving the original font style, placement, and layout.',
    "调色": "Adjust {target}, balancing color and light for a cohesive, natural look without over-processing.",
    "去水印": "Remove {target} and naturally reconstruct the covered area without leaving smudge or blur artifacts.",
    "清晰化": "Improve the sharpness and detail of {target}, suppressing noise and compression artifacts without over-sharpening or a plastic look.",
    "自定义": "{target}",
}

# 场景默认目标（用户留空时使用）
DEFAULT_TARGET = {
    "去杂物": "画面中的指定杂物",
    "换背景": "新的背景",
    "换装": "指定的服装",
    "轻度精修": "皮肤瑕疵",
    "老照片修复": "划痕、污渍、折痕与褪色",
    "改文字": "新的文字",
    "调色": "画面色彩与明暗",
    "去水印": "画面中的水印或标识",
    "清晰化": "画面主体与纹理",
    "自定义": "对照片进行修图",
}

DEFAULT_TARGET_EN = {
    "去杂物": "the specified unwanted object in the image",
    "换背景": "a new background",
    "换装": "the specified outfit",
    "轻度精修": "skin blemishes",
    "老照片修复": "scratches, stains, creases, and fading",
    "改文字": "the new text",
    "调色": "the color and tonal balance",
    "去水印": "the watermark or logo in the image",
    "清晰化": "the subject and fine textures",
    "自定义": "retouch this photo",
}

# 场景天然会改动的项，不进入保留清单（避免指令自相矛盾）
SCENE_DROPS = {
    "去杂物": {"背景"},
    "换背景": {"背景"},
    "改文字": {"画面文字"},
    "老照片修复": {"光线与色调"},
    "调色": {"光线与色调"},
    "去水印": {"画面文字"},
}

END_PUNCT = ("。", "！", "？", ".", "!", "?")
# 兼容旧工作流在 target 里直接写「划痕改为花海」的写法
TEXT_REPLACE_RE = re.compile(r"^(.+?)\s*(?:改为|改成|替换为|替换成|->|→|=>)\s*(.+)$")


def _split_text_edit(target, text_from, text_to):
    """返回 (原文字, 新文字)。显式双输入优先，其次尝试从 target 拆解。"""
    src = (text_from or "").strip()
    dst = (text_to or "").strip()
    raw = (target or "").strip()
    if not src and not dst and raw:
        match = TEXT_REPLACE_RE.match(raw.strip("“”\"'"))
        if match:
            src = match.group(1).strip().strip("“”\"'")
            dst = match.group(2).strip().strip("“”\"'")
    elif src and not dst and raw:
        dst = raw
    return src, dst


class QGRetouchPrompt(io.ComfyNode):
    CATEGORY = "QG-tools/Text"

    @classmethod
    def define_schema(cls):
        return io.Schema(
            node_id="QG_RetouchPrompt",
            display_name="Retouch Prompt Builder",
            category=cls.CATEGORY,
            description=(
                "Build a structured retouching instruction from action, target, keep list "
                "and extra notes. The keep list is managed as a single tag line (equivalent "
                "to a multi-select card); output can be Chinese or English for text encoders "
                "such as Qwen-Image-2.1, Ideogram or Flux. Includes templates for object "
                "removal, background change, outfit change, light retouching, old photo "
                "restoration, text replacement, color grading, watermark removal and "
                "sharpening. The text replacement scene offers source / destination text "
                "inputs and generates an exact 'change X to Y' instruction."
            ),
            search_aliases=[
                "修图指令", "提示词", "retouch prompt", "edit prompt", "english", "qg",
            ],
            inputs=[
                io.Combo.Input("scene", options=list(SCENES), default="remove_object",
                               tooltip="Retouching scene template."),
                io.String.Input("target", multiline=True, default="",
                                tooltip="What to change, e.g. the passerby on the left; defaults to the scene description when empty."),
                io.String.Input("text_from", optional=True, default="",
                                placeholder="Existing text in the image",
                                tooltip="Text replacement scene only: the existing text to be replaced."),
                io.String.Input("text_to", optional=True, default="",
                                placeholder="Replacement text",
                                tooltip="Text replacement scene only: the new text to write."),
                io.String.Input(
                    "keep", multiline=False, default="、".join(KEEP_OPTIONS),
                    placeholder="Keep tags, comma separated; empty = none",
                    tooltip=(
                        "Keep tags (7 items combined, equivalent to a multi-select card): "
                        "select from the eight tag labels, separated by commas; leave empty "
                        "to omit the keep sentence. Items inherently changed by the scene "
                        "are ignored automatically."
                    ),
                ),
                io.String.Input("extra", multiline=False, default="",
                                tooltip="Extra notes appended to the end of the instruction."),
                io.Combo.Input("language", options=list(LANGUAGES), default="Chinese",
                               tooltip="Output language; English suits Ideogram / Flux and other English models."),
            ],
            outputs=[
                io.String.Output("prompt", tooltip="The assembled single-paragraph retouching instruction."),
            ],
        )

    @classmethod
    def execute(cls, scene="remove_object", target="", text_from="", text_to="",
                keep=None, extra="", language="Chinese"):
        # 老工作流（含原 QG-Retouch 存档）里的中文值先换回英文 key
        scene = coerce("QG_RetouchPrompt", "scene", scene) or "remove_object"
        language = coerce("QG_RetouchPrompt", "language", language) or "Chinese"
        scene = SCENE_ZH.get(scene, scene)
        if scene not in ACTIONS:
            scene = "自定义"
        en = language == "English"
        actions = ACTIONS_EN if en else ACTIONS
        defaults = DEFAULT_TARGET_EN if en else DEFAULT_TARGET
        target_text = (target or "").strip() or defaults.get(scene, "")
        if scene == "改文字":
            src, dst = _split_text_edit(target, text_from, text_to)
            if src and dst:
                action = (
                    f'Change the text "{src}" in the image to "{dst}", '
                    "preserving the original font style, placement, and layout."
                    if en else
                    f"将画面中的文字“{src}”改为“{dst}”，保持原有字体风格、位置与排版。"
                )
            else:
                action = actions[scene].format(target=dst or target_text).strip()
        else:
            action = actions[scene].format(target=target_text).strip()
        if not action:
            action = defaults["自定义"]
        if not action.endswith(END_PUNCT):
            action += "." if en else "。"

        if keep is None:
            selected = set(KEEP_OPTIONS)
        elif isinstance(keep, str):
            raw = keep.strip()
            selected = ({p.strip() for p in re.split(r"[,，、;；\n]+", raw) if p.strip()}
                        if raw else set())
        else:
            # 兼容 ComfyUI 修复 MultiCombo 后直接传 list 的情况
            selected = set(keep or [])
        drops = SCENE_DROPS.get(scene, set())
        keep_zh = [k for k in KEEP_OPTIONS if k in selected and k not in drops]
        keep_en = [KEEP_EN[k] for k in keep_zh]

        parts = [action]
        if en:
            if keep_en:
                parts.append("Keep " + ", ".join(keep_en) + " unchanged.")
        elif keep_zh:
            parts.append("保持" + "、".join(keep_zh) + "不变。")

        extra_text = (extra or "").strip()
        if extra_text:
            parts.append(extra_text if extra_text.endswith(END_PUNCT)
                         else extra_text + ("." if en else "。"))

        # 英文句子之间补空格，中文直接连写
        return io.NodeOutput((" " if en else "").join(parts))


NODE_CLASS_MAPPINGS = {"QG_RetouchPrompt": QGRetouchPrompt}
NODE_DISPLAY_NAME_MAPPINGS = {"QG_RetouchPrompt": "Retouch Prompt Builder"}

__all__ = ["NODE_CLASS_MAPPINGS", "NODE_DISPLAY_NAME_MAPPINGS"]
