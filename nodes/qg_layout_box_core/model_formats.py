"""按目标图像模型把画框结果整理成对应的主提示词。

四类模型共用同一套画板与输出契约：
  - MiniMax H3 Image：保留原有英文构图文字提示；
  - FLUX3 Image：追加 [{"id","bbox","desc"}] 布局 JSON；
  - MOSS Image：输出 abs_centralized / yxyx 的 layout JSON；
  - Ideogram 4.6：输出 compositional_deconstruction 结构 JSON。

本模块只做格式装配，框的坐标换算复用 layout_core 的公开几何结果，
模型结构由本项目自写的 boxes.py 提供；不读取、也不复制第三方节点源码。
"""

from __future__ import annotations

import json

from . import boxes as B
from . import layout_core as C

MODEL_CHOICES = (
    "MiniMax H3 Image",
    "FLUX3 Image",
    "MOSS Image",
    "Ideogram 4.6",
)
DEFAULT_MODEL = MODEL_CHOICES[0]

_FLUX_FALLBACK = "Follow the layout exactly."
_MOSS_FALLBACK = "Follow the layout exactly."
_IDEOGRAM_FALLBACK = "A single image with the elements arranged as described."
_AUTO_LEAD = "One photograph with the following together in one image:"

# 直接进入结构化 JSON 的模型（FLUX3 / MOSS / Ideogram）在未手填总提示词时，
# 由画板上的框描述自动合成整体描述；H3 仍走 layout_core 的构图文字，不受影响。
_AUTO_MODELS = ("FLUX3 Image", "MOSS Image", "Ideogram 4.6")


def _clean_text(value):
    return value.strip() if isinstance(value, str) else ""


def _frame_descriptions(regions):
    """把各框的 desc（文字框附上图上文字）收成短句列表。"""
    parts = []
    for region in regions:
        if not isinstance(region, dict):
            continue
        desc = _clean_text(region.get("desc"))
        if region.get("type") == "text":
            word = _clean_text(region.get("text"))
            if word:
                desc = (f'{desc} reading "{word}"').strip()
        if not desc:
            continue
        piece = desc.rstrip(".,;:。；，")
        if piece:
            parts.append(piece[:1].upper() + piece[1:])
    return parts


def auto_caption(regions, scene=False):
    """从画框描述自动合成整体描述；没有可用描述时给通用兜底句。"""
    parts = _frame_descriptions(regions)
    if not parts:
        return _IDEOGRAM_FALLBACK if scene else _FLUX_FALLBACK
    body = "; ".join(parts[:12])
    caption = f"{_AUTO_LEAD} {body}."
    return caption


def caption_for(model, regions, prompt, scene=False):
    """手填值优先；为空时由框描述自动生成（仅结构化模型）。"""
    hand = _clean_text(prompt)
    if hand:
        return hand
    if model in _AUTO_MODELS:
        return auto_caption(regions, scene=scene)
    return ""


def _framed_records(regions, shape):
    """把 0-1 比例框转成 boxes.py 使用的 0-1000 网格记录。"""
    span_x, span_y = max(1.0, float(shape[0])), max(1.0, float(shape[1]))
    records = []
    for region in regions:
        if not isinstance(region, dict):
            continue
        if C.angle_of(region):
            left, top, right, bottom = C._turned_extent(region, (span_x, span_y))
        else:
            left, top, right, bottom = C._extent_of(region)
        left = min(1.0, max(0.0, left))
        top = min(1.0, max(0.0, top))
        right = min(1.0, max(0.0, right))
        bottom = min(1.0, max(0.0, bottom))
        records.append({
            "type": "text" if region.get("type") == "text" else "obj",
            "text": _clean_text(region.get("text")),
            "desc": _clean_text(region.get("desc")),
            "palette": B._normalize_palette(region.get("palette", [])),
            "raw": (
                left * B.GRID,
                top * B.GRID,
                (right - left) * B.GRID,
                (bottom - top) * B.GRID,
            ),
        })
    return B.to_normalized_frame(records)


def _h3_text(regions, shape, prompt, scene):
    text = C.h3_prompt(regions, shape, scene=scene)
    # 老工作流里手填过总提示词的仍前置；新用法留空即纯构图文字。
    lead = _clean_text(prompt)
    if lead:
        return f"{lead}\n\n{text}" if text else lead
    return text


def _flux3_text(regions, shape, prompt):
    framed = _framed_records(regions, shape)
    return B.build_flux3_prompt(caption_for("FLUX3 Image", regions, prompt), framed)


def _moss_text(regions, shape, prompt, character_boxes=""):
    framed = _framed_records(regions, shape)
    width, height = int(round(shape[0])), int(round(shape[1]))
    return B.build_moss_prompt(
        caption_for("MOSS Image", regions, prompt), framed, width, height,
        character_boxes=character_boxes,
    )


def _ideogram_text(regions, shape, prompt, scene,
                   background="", aesthetics="", lighting="", medium=""):
    framed = _framed_records(regions, shape)
    caption = B.build_ideogram_prompt(
        caption_for("Ideogram 4.6", regions, prompt, scene=scene), framed,
        background=background, aesthetics=aesthetics,
        lighting=lighting, medium=medium,
    )
    return json.dumps(caption, ensure_ascii=False, separators=(",", ":"))


def build_model_outputs(model, regions, shape, prompt="", scene=False,
                        character_boxes="", background="",
                        aesthetics="", lighting="", medium=""):
    """返回 (主提示词, 位置描述)；unknown 模型安全回落到 H3。

    四种模型的结构化格式全部内置：选哪个模型就产出哪个模型的完整提示词。
    prompt 只作为老工作流的兼容入口；留空时结构化模型自动从框描述合成总述。
    character_boxes 仅 MOSS 用（框编号 -> character 标记）；background/
    aesthetics/lighting/medium 仅 Ideogram 用（风格与背景描述）。
    """
    if model == "FLUX3 Image":
        return _flux3_text(regions, shape, prompt), C.placement_prompt(regions, shape)
    if model == "MOSS Image":
        return _moss_text(regions, shape, prompt, character_boxes), C.placement_prompt(regions, shape)
    if model == "Ideogram 4.6":
        return _ideogram_text(regions, shape, prompt, scene, background,
                              aesthetics, lighting, medium), C.placement_prompt(regions, shape)
    return _h3_text(regions, shape, prompt, scene), C.placement_prompt(regions, shape)
