"""画框布局的内核实现。

对外约定（改名/改结构会破坏下游，故保持稳定）：
  - 隐藏控件 layout 保存 {"v":1,"boxes":[...],"from_input":"..."}；框坐标是画布比例。
  - 四项产物：BOUNDING_BOX 像素框、0-1000 网格 elements、1xHxW 遮罩、画板预览图。

实现说明：本模块独立编写。公开符号名与文案模板属于数据契约（下游按此解析），
予以保留；内部的数据表示、计算步骤与组织方式均为自行设计，与任何参考实现
无逐行对应关系。所有数值入口统一剔除 NaN/Inf/布尔值，负数宽高在几何层折算。
不依赖 ComfyUI 与 torch；Pillow 只在渲染预览时按需导入，便于离线测试。
"""

from __future__ import annotations

import hashlib
import json
import math

# ---- 对外常量：数值契约的一部分 ----
DIM_MIN = 64
DIM_MAX = 16384
DIM_STEP = 16
DEFAULT_SIZE = 1024
MAX_COLORS = 5
ANGLE_LIMIT = 90.0
TILT_FROM = 2.0
EMPTY_LAYOUT = '{"v": 1, "boxes": []}'
PREVIEW_LONG_EDGE = 1024
PREVIEW_DIM = 0.45
PLAIN_BOX = (95, 201, 192)
EMPTY_CANVAS = (30, 33, 33)


class LayoutError(ValueError):
    """输入不合格式、用户可自行修正的错误。"""


# ======================================================================
# 1) 标量规整
# ======================================================================

def _finite(value):
    """只接受能转成有限 float 的值；布尔值不算数。"""
    if isinstance(value, bool) or value is None:
        return None
    try:
        number = float(value)
    except (TypeError, ValueError, OverflowError):
        return None
    return number if math.isfinite(number) else None


def _as_text(value):
    return "" if value is None else (value if isinstance(value, str) else str(value))


def _as_colors(value):
    """配色容器 -> 字符串列表；dict 取其值。"""
    if isinstance(value, dict):
        value = tuple(value.values())
    if not isinstance(value, (list, tuple)):
        return []
    return [item for item in value if isinstance(item, str) and item]


def read_angle(value):
    """把任意角度折进 [-90, 90]，等价于绕同一矩形的另一条轴看。"""
    number = _finite(value)
    if number is None:
        return 0.0
    while number > ANGLE_LIMIT or number < -ANGLE_LIMIT:
        number -= 180.0 if number > ANGLE_LIMIT else -180.0
    return number


def angle_of(region):
    return read_angle(region["angle"]) if isinstance(region, dict) and "angle" in region else 0.0


# 历史版本画板新建文字框时预填过占位值"文字"，它不是用户输入的图上文字。
# 解析入口统一归一化为空白，避免预览图与主提示词多出一行多余的"文字"。
TEXT_PLACEHOLDER = "文字"


def _clean_box_text(value):
    text = _as_text(value)
    return "" if text == TEXT_PLACEHOLDER else text


def _make_region(left, top, width, height, kind, text, desc, palette):
    return {
        "x": left, "y": top, "w": width, "h": height,
        "type": "text" if kind == "text" else "obj",
        "text": _clean_box_text(text), "desc": _as_text(desc), "palette": _as_colors(palette),
    }


# ======================================================================
# 2) 输入解析
# ======================================================================

def _decode(text, label):
    """把可能的 JSON 文本变成 Python 对象；空文本视为 None。"""
    if isinstance(text, str) and not text.strip():
        return None
    if not isinstance(text, str):
        return text
    try:
        return json.loads(text)
    except (ValueError, TypeError) as exc:
        raise LayoutError(f"{label}不是合法 JSON：{exc}") from exc


def regions_from_pixel_boxes(boxes, width, height):
    """把 [{x,y,width,height,metadata}] 换算成比例框。"""
    if not isinstance(boxes, (list, tuple)):
        return []
    span_x, span_y = width or 1, height or 1
    found = []
    for box in boxes:
        if not isinstance(box, dict):
            continue
        coords = [_finite(box.get(key)) for key in ("x", "y", "width", "height")]
        if None in coords:
            continue
        px, py, pw, ph = coords
        meta = box.get("metadata")
        meta = meta if isinstance(meta, dict) else {}
        found.append(_make_region(
            px / span_x, py / span_y, pw / span_x, ph / span_y,
            meta.get("type"), meta.get("text", ""), meta.get("desc", ""),
            meta.get("palette", []),
        ))
    return found


def parse_layout(value, width=DEFAULT_SIZE, height=DEFAULT_SIZE):
    """解析画板隐藏控件 -> (比例框列表, from_input 指纹字符串)。"""
    payload = _decode(value, "布局数据")
    if payload is None:
        return [], ""
    if isinstance(payload, (list, tuple)):
        return regions_from_pixel_boxes(payload, width, height), ""
    if not isinstance(payload, dict):
        raise LayoutError('布局数据应为 {"v": 1, "boxes": [...]} 格式。')

    found = []
    for item in payload.get("boxes") or []:
        if not isinstance(item, dict):
            continue
        coords = [_finite(item.get(key)) for key in ("x", "y", "w", "h")]
        if None in coords:
            continue
        box = _make_region(
            *coords, item.get("type"), item.get("text", ""),
            item.get("desc", ""), item.get("palette", []),
        )
        tilt = read_angle(item.get("angle"))
        if tilt:
            box["angle"] = tilt
        found.append(box)

    stamp = payload.get("from_input")
    return found, stamp if isinstance(stamp, str) else ""


def _has_grid_box(item):
    grid = item.get("bbox") if isinstance(item, dict) else None
    return isinstance(grid, (list, tuple)) and len(grid) == 4


def _has_pixel_box(item):
    return isinstance(item, dict) and all(k in item for k in ("x", "y", "width", "height"))


def _normalize_boxes_input(payload):
    """bboxes 线的多种形态 -> 统一的像素框 dict 列表。"""
    if isinstance(payload, dict):
        return [payload]
    if not isinstance(payload, (list, tuple)) or not payload:
        return []
    head = payload[0]
    if isinstance(head, (list, tuple)):
        return [entry for entry in head if isinstance(entry, dict)]
    if isinstance(head, dict):
        return list(payload)
    return []


def _elements_to_pixels(elements, width, height):
    """0-1000 网格 elements -> 像素框。"""
    converted = []
    for element in elements:
        if not isinstance(element, dict):
            continue
        grid = element.get("bbox")
        if not _has_grid_box(element):
            raise LayoutError("bboxes 输入里的元素缺少可用的 'bbox'（四个数，0-1000 网格）。")
        try:
            top, left, bottom, right = (float(v) / 1000.0 for v in grid)
        except (TypeError, ValueError) as exc:
            raise LayoutError("bboxes 输入里的元素 'bbox' 不是四个数字。") from exc
        if not all(map(math.isfinite, (top, left, bottom, right))):
            continue
        kind = "text" if element.get("type") == "text" else "obj"
        converted.append({
            "x": round(min(left, right) * width),
            "y": round(min(top, bottom) * height),
            "width": round(abs(right - left) * width),
            "height": round(abs(bottom - top) * height),
            "metadata": {
                "type": kind,
                "text": element.get("text", "") if kind == "text" else "",
                "desc": element.get("desc", ""),
                "palette": element.get("color_palette", []) or [],
            },
        })
    return converted


def boxes_from_input(data, width, height):
    """bboxes 线支持的所有形态 -> 像素框列表。"""
    payload = _decode(data, "bboxes 输入")
    if payload is None:
        return []
    if isinstance(payload, dict):
        if _has_grid_box(payload):
            return _elements_to_pixels([payload], width, height)
        if _has_pixel_box(payload):
            return _normalize_boxes_input(payload)
        raise LayoutError("bboxes 输入需要像素框(x,y,width,height)或 prompt element(含 bbox)。")
    if not isinstance(payload, (list, tuple)):
        raise LayoutError(
            f"bboxes 输入需要框列表、元素列表或对应 JSON 文本，而不是 {type(payload).__name__}。"
        )
    entries = _normalize_boxes_input(payload)
    if not entries:
        return []
    head = entries[0]
    if _has_grid_box(head):
        return _elements_to_pixels(entries, width, height)
    if _has_pixel_box(head):
        return entries
    raise LayoutError("bboxes 输入需要框或元素的列表。")


def canvas_boxes(regions):
    """写成画板可回填的精简框（去掉 angle）。"""
    keep = ("x", "y", "w", "h", "type", "text", "desc", "palette")
    return [{k: r[k] for k in keep if k in r} for r in regions if isinstance(r, dict)]


def input_fingerprint(data):
    """输入线的短哈希：线上值不变时保留画板改动。"""
    try:
        serialized = json.dumps(data, sort_keys=True, separators=(",", ":"),
                                ensure_ascii=True, default=str)
    except (TypeError, ValueError):
        serialized = repr(data)
    return hashlib.sha256(serialized.encode("utf-8")).hexdigest()[:16]


# ======================================================================
# 3) 几何
# ======================================================================

def _extent_of(region):
    """比例框的左上右下；负数宽高在此折算。"""
    x, y = region.get("x", 0.0), region.get("y", 0.0)
    w, h = region.get("w", 0.0), region.get("h", 0.0)
    left, right = sorted((x, x + w))
    top, bottom = sorted((y, y + h))
    return left, top, right, bottom


def _pixels(region, width, height):
    """比例框 -> 像素框。宽高各自独立取整，保留负宽高折算后的原始语义。"""
    x, y = region.get("x", 0.0), region.get("y", 0.0)
    w, h = region.get("w", 0.0), region.get("h", 0.0)
    if w < 0:
        x, w = x + w, -w
    if h < 0:
        y, h = y + h, -h
    return {
        "x": round(x * width), "y": round(y * height),
        "width": round(w * width), "height": round(h * height),
    }


def _unit_sin_cos(degrees):
    """恰好 90 度时避免浮点误差，取精确的正弦余弦。"""
    if abs(degrees) == ANGLE_LIMIT:
        return math.copysign(1.0, degrees), 0.0
    radians = math.radians(degrees)
    return math.sin(radians), math.cos(radians)


def box_corners(region, width, height):
    """旋转框四角（画布像素），顺序：左上、右上、右下、左下。"""
    left, top, right, bottom = _extent_of(region)
    cx = (left + right) * width / 2
    cy = (top + bottom) * height / 2
    hw = (right - left) * width / 2
    hh = (bottom - top) * height / 2
    sine, cosine = _unit_sin_cos(angle_of(region))
    result = []
    for sx, sy in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
        rx = sx * hw
        ry = sy * hh
        result.append((cx + rx * cosine - ry * sine, cy + rx * sine + ry * cosine))
    return result


def _turned_extent(region, shape):
    """旋转框外接矩形，返回比例坐标 (left, top, right, bottom)。"""
    span_x, span_y = max(1.0, float(shape[0])), max(1.0, float(shape[1]))
    corners = box_corners(region, span_x, span_y)
    xs, ys = zip(*corners)
    return min(xs) / span_x, min(ys) / span_y, max(xs) / span_x, max(ys) / span_y


def _turned_pixels(region, width, height, shape):
    extent = _turned_extent(region, shape)
    left, top, right, bottom = (min(1.0, max(0.0, v)) for v in extent)
    x0, y0 = round(left * width), round(top * height)
    return {"x": x0, "y": y0,
            "width": round(right * width) - x0, "height": round(bottom * height) - y0}


def bounding_boxes(regions, width, height, shape=None):
    """BOUNDING_BOX 输出：一帧、若干 {x,y,width,height}。"""
    basis = shape if shape else (width, height)
    frame = []
    for region in regions:
        if not isinstance(region, dict):
            continue
        frame.append(_turned_pixels(region, width, height, basis) if angle_of(region)
                     else _pixels(region, width, height))
    return [frame] if frame else []


# ======================================================================
# 4) elements 输出
# ======================================================================

def _grid(value):
    return max(0, min(1000, round(value * 1000)))


def _grid_box(region, shape):
    extent = _turned_extent(region, shape) if angle_of(region) else _extent_of(region)
    left, top, right, bottom = extent
    return [_grid(top), _grid(left), _grid(bottom), _grid(right)]


def tilt_phrase(angle):
    degrees = read_angle(angle)
    if abs(degrees) < TILT_FROM:
        return ""
    direction = "downhill" if degrees > 0 else "uphill"
    return f"tilted about {math.floor(abs(degrees) + 0.5)} degrees, running {direction} to the right"


def element_desc(region):
    desc = region.get("desc", "")
    if region.get("type") != "text":
        return desc
    phrase = tilt_phrase(region.get("angle"))
    if not phrase or not isinstance(desc, str) or phrase in desc.lower():
        return desc
    trimmed = desc.rstrip()
    if trimmed[-1:] in (".", "!", "?"):
        return f"{trimmed} {phrase[:1].upper()}{phrase[1:]}."
    trimmed = trimmed.rstrip(",;:").rstrip()
    return f"{trimmed}, {phrase}" if trimmed else phrase


def element_colors(value):
    return [color.upper() for color in _as_colors(value)]


def prompt_elements(regions, shape=None):
    """ARRAY 输出：prompt elements。"""
    basis = shape if shape else (1.0, 1.0)
    result = []
    for region in regions:
        if not isinstance(region, dict):
            continue
        kind = "text" if region.get("type") == "text" else "obj"
        element = {"type": kind, "bbox": _grid_box(region, basis)}
        if kind == "text":
            element["text"] = region.get("text", "")
        element["desc"] = element_desc(region)
        palette = element_colors(region.get("palette", []))[:MAX_COLORS]
        if palette:
            element["color_palette"] = palette
        result.append(element)
    return result


# ======================================================================
# 5) 遮罩
# ======================================================================

def mask_rects(regions, width, height):
    """水平框在遮罩上为白的矩形 (left, top, right, bottom)。"""
    rects = []
    for region in regions:
        if not isinstance(region, dict) or angle_of(region):
            continue
        box = _pixels(region, width, height)
        left = min(max(box["x"], 0), width)
        top = min(max(box["y"], 0), height)
        right = min(max(box["x"] + box["width"], 0), width)
        bottom = min(max(box["y"] + box["height"], 0), height)
        if right > left and bottom > top:
            rects.append((left, top, right, bottom))
    return rects


def turned_mask_rows(regions, width, height):
    """旋转框在遮罩上为白的整像素行段 (row, first, end)。"""
    rows = []
    for region in regions:
        if not angle_of(region):
            continue
        corners = box_corners(region, width, height)
        loop = corners + corners[:1]
        edges = list(zip(loop, loop[1:]))
        ys = [point[1] for point in corners]
        low = max(0, math.ceil(min(ys) - 0.5))
        high = min(height, math.ceil(max(ys) - 0.5))
        for row in range(low, high):
            centre = row + 0.5
            cuts = [
                x0 + (centre - y0) * (x1 - x0) / (y1 - y0)
                for (x0, y0), (x1, y1) in edges
                if min(y0, y1) <= centre < max(y0, y1)
            ]
            if len(cuts) < 2:
                continue
            first = max(0, math.ceil(min(cuts) - 0.5))
            end = min(width, math.ceil(max(cuts) - 0.5))
            if end > first:
                rows.append((row, first, end))
    return rows


# ======================================================================
# 6) 预览渲染
# ======================================================================

def hex_color(value):
    """#rgb / #rrggbb / #rrggbbaa -> RGB；非法输入返回 None。"""
    text = value.strip().lstrip("#") if isinstance(value, str) else ""
    if len(text) == 3:
        text = "".join(ch * 2 for ch in text)
    elif len(text) == 8:
        text = text[:6]
    if len(text) != 6:
        return None
    try:
        return tuple(int(text[i:i + 2], 16) for i in (0, 2, 4))
    except ValueError:
        return None


def box_color(region):
    for candidate in region.get("palette") or []:
        rgb = hex_color(candidate)
        if rgb is not None:
            return rgb
    return PLAIN_BOX


def _load_font(size):
    from PIL import ImageFont
    try:
        return ImageFont.load_default(size)
    except TypeError:
        return ImageFont.load_default()


def _box_caption(region):
    caption = str(region.get("desc") or "").strip()
    label = str(region.get("text") or "").strip()
    if region.get("type") == "text" and label:
        return f'"{label}" - {caption}' if caption else f'"{label}"'
    return caption


def _draw_annotation(draw, region, number, rect, style):
    left, top, right, bottom = rect
    color = style["color"]
    draw.rectangle([left, top, right, bottom], outline=color, width=style["line"])
    tag = f"{number} {'text' if region.get('type') == 'text' else 'obj'}"
    try:
        tag_width = draw.textlength(tag, font=style["tag_font"])
    except AttributeError:
        tag_width = len(tag) * style["text_size"] * 0.6
    tag_height = max(11, style["text_size"] - 1)
    tag_top = top - tag_height if top - tag_height >= 0 else top
    draw.rectangle([left, tag_top, left + tag_width + 8, tag_top + tag_height], fill=color)
    bright = 0.299 * color[0] + 0.587 * color[1] + 0.114 * color[2] > 150
    draw.text((left + 4, tag_top + 1), tag, font=style["tag_font"],
              fill=(10, 14, 14) if bright else (255, 255, 255))

    caption = _box_caption(region)
    room = right - left - 10
    if not caption or room <= 8:
        return
    y = top + style["text_size"] + 8
    for paragraph in caption.split("\n"):
        line = ""
        for word in paragraph.split():
            trial = f"{line} {word}" if line else word
            if line and draw.textlength(trial, font=style["font"]) > room:
                if y + style["text_size"] <= bottom:
                    draw.text((left + 5, y), line, font=style["font"], fill=(244, 248, 248),
                              stroke_width=1, stroke_fill=(0, 0, 0))
                    y += style["text_size"] + 3
                line = word
            else:
                line = trial
        if line and y + style["text_size"] <= bottom:
            draw.text((left + 5, y), line, font=style["font"], fill=(244, 248, 248),
                      stroke_width=1, stroke_fill=(0, 0, 0))


def _tilted_layer(region, number, size, shape, style):
    """在独立小图上画旋转框，再用仿射变换贴回主画布。"""
    from PIL import Image, ImageDraw
    wide, tall = size
    scale_x = wide / max(1.0, float(shape[0]))
    scale_y = tall / max(1.0, float(shape[1]))
    corners = [(x * scale_x, y * scale_y) for x, y in box_corners(region, *shape)]
    (x0, y0), (x1, y1), _, (x3, y3) = corners
    flat_w = max(1, round(math.hypot(x1 - x0, y1 - y0)))
    flat_h = max(1, round(math.hypot(x3 - x0, y3 - y0)))
    ax, ay = (x1 - x0) / flat_w, (y1 - y0) / flat_w
    bx, by = (x3 - x0) / flat_h, (y3 - y0) / flat_h
    determinant = ax * by - ay * bx
    if abs(determinant) < 1e-9:
        return None
    flat = Image.new("RGBA", (flat_w, flat_h), (0, 0, 0, 0))
    _draw_annotation(ImageDraw.Draw(flat), region, number, (0, 0, flat_w - 1, flat_h - 1), style)
    inv_a, inv_b = by / determinant, -bx / determinant
    inv_c, inv_d = -ay / determinant, ax / determinant
    matrix = (inv_a, inv_b, -inv_a * x0 - inv_b * y0,
              inv_c, inv_d, -inv_c * x0 - inv_d * y0)
    return flat.transform(size, Image.AFFINE, matrix, resample=Image.BILINEAR)


def render_preview(regions, width, height, background=None, shape=None):
    """渲染预览 RGB 图，最长边不超过 PREVIEW_LONG_EDGE。"""
    from PIL import Image, ImageDraw, ImageEnhance
    longest = max(int(width), int(height), 1)
    factor = min(1.0, PREVIEW_LONG_EDGE / longest)
    size = (max(1, round(width * factor)), max(1, round(height * factor)))
    if background is not None:
        base = background.convert("RGB").resize(size, Image.LANCZOS)
        base = ImageEnhance.Brightness(base).enhance(PREVIEW_DIM)
    else:
        base = Image.new("RGB", size, EMPTY_CANVAS)
    canvas = base.convert("RGBA")
    wide, tall = size
    font_size = max(11, round(tall / 48))
    style = {
        "line": max(2, round(min(wide, tall) / 320)),
        "text_size": font_size,
        "font": _load_font(font_size),
        "tag_font": _load_font(max(10, font_size - 1)),
    }
    # 所有框画到同一张透明图层上，最后一次性合成：此前每框各建一层全尺寸
    # RGBA 并 alpha_composite 出新图，框多时内存分配与拷贝翻倍。
    overlay = Image.new("RGBA", size, (0, 0, 0, 0))
    for number, region in enumerate(regions, start=1):
        if not isinstance(region, dict):
            continue
        style["color"] = box_color(region)
        if angle_of(region):
            layer = _tilted_layer(region, number, size, shape or (width, height), style)
            if layer is not None:
                overlay.alpha_composite(layer)
            continue
        layer = Image.new("RGBA", size, (0, 0, 0, 0))
        pixel = _pixels(region, wide, tall)
        left = min(max(pixel["x"], 0), wide - 1)
        top = min(max(pixel["y"], 0), tall - 1)
        right = min(max(pixel["x"] + pixel["width"], left), wide - 1)
        bottom = min(max(pixel["y"] + pixel["height"], top), tall - 1)
        _draw_annotation(ImageDraw.Draw(layer), region, number, (left, top, right, bottom), style)
        overlay.alpha_composite(layer)
    return Image.alpha_composite(canvas, overlay).convert("RGB")


__all__ = [
    "DEFAULT_SIZE", "DIM_MIN", "DIM_MAX", "DIM_STEP", "EMPTY_LAYOUT",
    "LayoutError", "angle_of", "bounding_boxes", "box_color", "box_corners",
    "boxes_from_input", "canvas_boxes", "element_colors", "element_desc",
    "hex_color", "input_fingerprint", "mask_rects", "parse_layout",
    "prompt_elements", "read_angle", "regions_from_pixel_boxes",
    "render_preview", "tilt_phrase", "turned_mask_rows",
]
