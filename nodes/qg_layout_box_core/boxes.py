"""三模型提示词格式的框装配 —— 全部自行编写。

输入是画板/上游换算出的 0-1000 网格框记录（{type,text,desc,palette,raw}），
统一经 to_normalized_frame 规整成 [y0,x0,y1,x1]（过滤零面积框），再装配为：
  - Ideogram 的 elements 列表（build_elements，含 0-1000 网格 bbox）；
  - FLUX3 Layout Prompt 追加 [{"id","bbox","desc"}]（build_flux3_prompt）；
  - MOSS abs_centralized / yxyx layout JSON（build_moss_prompt）；
  - Ideogram compositional_deconstruction 结构（build_ideogram_prompt）。
消费端格式参考 ComfyUI 0.47 核心节点的输出契约，但本文件独立实现。
"""

from __future__ import annotations

import json
import math
import re

# 坐标网格上限（FLUX3 / Ideogram elements 采用 0-1000）
GRID = 1000


def from_editor_state(state, width, height):
    """自写：把拖拽画布的像素框转成内部 0-1000 网格框。

    画布编辑器返回的每个框形如（像素空间）：
        {"x":像素, "y":像素, "width":像素, "height":像素,
         "metadata": {"type": "text"/"obj", "text":..., "desc":..., "palette":[...]}}
    本函数只做坐标换算与字段规整，后续复用本模块自写的 to_normalized_frame /
    build_elements / build_* 三模型逻辑。
    """
    if not isinstance(state, (list, tuple)):
        return []
    w_px = float(width or 1)
    h_px = float(height or 1)
    out = []
    for b in state:
        if not isinstance(b, dict):
            continue
        try:
            x = float(b.get("x", 0))
            y = float(b.get("y", 0))
            bw = float(b.get("width", 0))
            bh = float(b.get("height", 0))
        except (TypeError, ValueError):
            continue
        # 画布异常数据可能含 NaN/Inf，非有限坐标直接跳过，避免下游 int(round(nan)) 崩溃
        if not all(math.isfinite(v) for v in (x, y, bw, bh)):
            continue
        # 负宽高代表反向拖拽，先规范化为正宽高
        if bw < 0:
            x, bw = x + bw, -bw
        if bh < 0:
            y, bh = y + bh, -bh
        meta = b.get("metadata") if isinstance(b.get("metadata"), dict) else {}
        kind = meta.get("type", "obj")
        type_name = "text" if kind == "text" else "obj"
        raw = (
            x / w_px * GRID,
            y / h_px * GRID,
            bw / w_px * GRID,
            bh / h_px * GRID,
        )
        out.append({
            "type": type_name,
            "raw": raw,
            "text": str(meta.get("text", "") or "") if type_name == "text" else "",
            "desc": str(meta.get("desc", "") or ""),
            "palette": _normalize_palette(meta.get("palette", [])),
        })
    return out


def _normalize_palette(colors):
    """自写：规范化画布配色为大写 hex 列表（与下游消费端的格式约定对齐）。

    只保留字符串、去重、最多 5 项；非字符串项忽略。
    """
    if not isinstance(colors, (list, tuple)):
        return []
    seen = set()
    out = []
    for c in colors:
        if not isinstance(c, str) or not c.strip():
            continue
        norm = c.strip().upper()
        if norm in seen:
            continue
        seen.add(norm)
        out.append(norm)
        if len(out) >= 5:
            break
    return out


def _grid(v):
    """自写：把坐标裁剪到 0-1000 网格。"""
    return max(0, min(GRID, int(round(v))))


def _valid_grid_bbox(value):
    """自写：校验上游 elements 的 0-1000 [y0,x0,y1,x1]；非法或零面积返回 None。"""
    if not isinstance(value, (list, tuple)) or len(value) != 4:
        return None
    try:
        nums = [float(v) for v in value]
    except (TypeError, ValueError, OverflowError):
        return None
    if not all(math.isfinite(v) for v in nums):
        return None
    y0, x0, y1, x1 = nums
    if y1 <= y0 or x1 <= x0:
        return None
    # 上游 elements 的网格 bbox 是整数；整数值的 float 归一回 int，
    # 保证 JSON 序列化后与官方 FLUX 3 Image Layout Prompt 逐字一致。
    return [int(v) if v.is_integer() else v for v in (y0, x0, y1, x1)]


def to_normalized_frame(boxes):
    """自写：把 (x,y,w,h) 转成 elements 用的 0-1000 [y0,x0,y1,x1]，并过滤零面积框。

    带 grid_bbox 的框来自上游 elements，直接透传其原始网格坐标，
    与官方 FLUX 3 Image Layout Prompt 的输出逐位一致。
    """
    frame = []
    for box in boxes:
        x, y, w, h = box["raw"]
        x0, x1 = _grid(x), _grid(x + w)
        y0, y1 = _grid(y), _grid(y + h)
        if x1 <= x0 or y1 <= y0:
            continue
        grid = _valid_grid_bbox(box.get("grid_bbox")) if isinstance(box, dict) else None
        frame.append({**box, "bbox": grid if grid is not None else [y0, x0, y1, x1]})
    return frame


def _element_bbox(value):
    """自写：把内部 bbox 规整为 Ideogram element 的 0-1000 网格 [y0,x0,y1,x1]。

    只接受长度 4 的有限数值序列，坐标裁剪到 0-1000 网格；零面积或非法
    输入返回 None，避免把 NaN/Inf 或退化框写进结构化提示词。
    """
    if not isinstance(value, (list, tuple)) or len(value) != 4:
        return None
    try:
        nums = [float(v) for v in value]
    except (TypeError, ValueError, OverflowError):
        return None
    if not all(math.isfinite(v) for v in nums):
        return None
    y0, x0, y1, x1 = [max(0, min(GRID, int(round(v)))) for v in nums]
    if y1 <= y0 or x1 <= x0:
        return None
    return [y0, x0, y1, x1]


def build_elements(boxes):
    """自写：生成 Ideogram 消费的 elements 列表。

    键顺序对齐 Ideogram 4.6 caption 的训练分布（CaptionVerifier 会检查
    键序）：obj 为 type/bbox/desc/color_palette，text 为
    type/bbox/text/desc/color_palette —— bbox 一旦出现必须紧跟 type。
    bbox 采用 0-1000 的 [y0,x0,y1,x1] 网格，与 CreateBoundingBoxes 的
    element 坐标契约一致，画框空间位置由此透传给 Ideogram 的构图控制；
    非法 bbox 省略该键，不影响其余字段。
    """
    elements = []
    for box in boxes:
        el = {"type": box["type"]}
        bbox = _element_bbox(box.get("bbox"))
        if bbox is not None:
            el["bbox"] = bbox
        if box["type"] == "text":
            el["text"] = box["text"]
        el["desc"] = box["desc"]
        # 画布里用户设的配色必须带到 elements，否则下游消费端的 palette 丢失
        palette = box.get("palette", [])
        if palette:
            el["color_palette"] = palette
        elements.append(el)
    return elements


def build_flux3_prompt(prompt, boxes):
    """自写：FLUX 3 Image Layout Prompt 契约 —— 追加 [{"id","bbox","desc"}] 到 prompt。"""
    rows = []
    for i, box in enumerate(boxes, start=1):
        desc = box["desc"]
        if box["type"] == "text" and box["text"]:
            desc = (f'{desc} "{box["text"]}"').strip()
        rows.append({"id": f"obj_{i}", "bbox": box["bbox"], "desc": desc})
    if not rows:
        return prompt
    return f"{prompt.rstrip()} {json.dumps(rows, ensure_ascii=False)}"


def build_moss_prompt(prompt, boxes, width, height, character_boxes=""):
    """自写：MOSS-Image Layout Prompt 契约 —— JSON layout，坐标相对画布中心、yxyx。"""
    characters = {int(n) for n in re.findall(r"\d+", character_boxes)}
    items = []
    for i, box in enumerate(boxes, start=1):
        if box["type"] == "text":
            label = "text"
        elif i in characters:
            label = "character"
        else:
            label = "object"
        item = {"label": label, "caption": box["desc"]}
        if label == "text":
            item["text"] = box["text"]
        # 画布配色需透传到 MOSS 的 palette 字段，与自带消费端行为一致
        if box.get("palette"):
            item["palette"] = box["palette"]
        y0, x0, y1, x1 = box["bbox"]
        # 相对画布中心：[y0,x0,y1,x1] * 画布 -> 减去半宽高
        item["bbox"] = [
            math.floor(round(y0 * height / GRID, 9)) - height // 2,
            math.floor(round(x0 * width / GRID, 9)) - width // 2,
            math.ceil(round(y1 * height / GRID, 9)) - height // 2,
            math.ceil(round(x1 * width / GRID, 9)) - width // 2,
        ]
        items.append(item)
    if not items:
        return prompt
    layout = {
        "summary": {"caption": prompt.strip()},
        "items": items,
        "bbox_coord_space": "abs_centralized",
        "bbox_format": "yxyx",
    }
    return json.dumps(layout, ensure_ascii=False, separators=(",", ":"))


def build_ideogram_prompt(prompt, boxes, background="", aesthetics="", lighting="", medium=""):
    """自写：Ideogram 4.6 Build JSON Prompt 契约 —— compositional_deconstruction 结构。"""
    caption = {}
    if prompt.strip():
        caption["high_level_description"] = prompt.strip()
    style = {k: v for k, v in (("aesthetics", aesthetics), ("lighting", lighting), ("medium", medium)) if v.strip()}
    if style:
        caption["style_description"] = style
    # background 留空时省略键（官方结构允许），避免空字符串污染输出
    deconstruction = {}
    if background.strip():
        deconstruction["background"] = background
    deconstruction["elements"] = build_elements(boxes)
    caption["compositional_deconstruction"] = deconstruction
    return caption
