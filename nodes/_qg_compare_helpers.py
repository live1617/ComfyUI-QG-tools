# -*- coding: utf-8 -*-
"""图像对比 · 服务端助手（QG-tools 自写实现）。

职责：把浏览器送来的笔画按**原图尺寸**重画成混合图、把 B 对齐到 A、以及
管理「一次运行的两张预览」这份很短暂的对应关系。面板保存的是笔画序列，
不是画好的位图；真正的像素合成发生在这里，与面板当时显示多大无关。

一笔的契约（前后端共识，见 web/shared/compare_erase.mjs）：
    {"o": 1 擦掉 / 0 画回, "d": 笔宽(图上像素), "s": 软度(0~100), "p": [x0,y0,...]}

浏览器不点名文件：每次运行登记一对预览、发回一个随机键，保存/对齐时把键送
回来。键之外唯一能带的文字是新文件名，必须过 ``clean_save_name`` 的校验。

错误一律三件一组（``CompareSaveError``）：机器读的 ``code``、数字和字段名
``params``、给日志和老调用方的英文原文。面板按 code 自己出两种语言的句子。

底层能力（画笔数字、PSD、对齐测量）来自全包通用的
_qg_brush_helpers / _qg_psd_helpers / _qg_realign_helpers，不属于本节点。
"""

from __future__ import annotations

import logging
import math
import re
import secrets
import threading
from collections import OrderedDict
from pathlib import Path, PurePosixPath

import numpy as np
import torch
from PIL import Image

from ._qg_brush_helpers import brush_core, brush_sigma, stroke_cover  # noqa: F401
from ._qg_psd_helpers import PSD_MAX_SIDE, write_psd
from ._qg_realign_helpers import crop_if_shift, measure, warp_to_source

# ---------------------------------------------------------------- 运行参数

# 笔宽、笔数、点数：既是校验上限，也是前端同一套常量的镜像。
BRUSH_WIDTH = (2, 2000)
MAX_BRUSH_STROKES = 400
MAX_POINTS_PER_STROKE = 600
MAX_POINTS_TOTAL = 40000
# 指针可以拖到画面外一点，但别指望它跑到这里之外。
POINTER_MARGIN = 4096

DEFAULT_STEM = "compare"
STEM_MAX_CHARS = 80
COUNTER_DIGITS = 5
# 只留最新的这么多次运行，旧的配对记录自动淘汰。
PAIR_HISTORY = 64

ALIGN_MAX_ZOOM = 0.2
ALIGN_SETTLED = 0.5

# 名字里这些后缀算扩展名，保存前剥掉。
PHOTO_SUFFIXES = {
    ".png", ".jpg", ".jpeg", ".jfif", ".webp", ".bmp", ".tif", ".tiff",
    ".gif", ".avif", ".jxl", ".exr", ".psd",
}

_NAME_HEAD = re.compile(r"[\w][\w .\-]*")
_NAME_FOREIGN = re.compile(r"[^\w .\-]+")

_write_lock = threading.Lock()
_pair_history: "OrderedDict[str, tuple[Path, Path, str]]" = OrderedDict()
_pair_lock = threading.Lock()

# ---------------------------------------------------------------- 报错文案

# 每条 code 一句英文模板。code 发机器，params 填模板，英文原文发日志和
# 「不认识 code 的老前端」。改这里的键要同步 web/shared/compare_erase_stage.mjs
# 的 SERVER_TEXT，静态体检会逐键比对。
MESSAGES: dict[str, str] = {
    "number": "Image Compare: {field} must be a number.",
    "strokes_not_list": "Image Compare: the strokes must be a list.",
    "too_many_strokes": "Image Compare: at most {max} strokes in one mix.",
    "stroke_not_object": "Image Compare: a stroke must be an object.",
    "stroke_path_missing": "Image Compare: a stroke needs a path of x, y pairs.",
    "too_many_points_in_stroke": "Image Compare: at most {max} points in one stroke.",
    "too_many_points": "Image Compare: at most {max} points in one mix.",
    "top_not_ab": "Image Compare: the top picture is either A or B.",
    "pictures_too_large": "Image Compare: a mix is limited to {max} pixels on the long side.",
    "pictures_gone": "The two pictures are no longer on the server. Run the workflow again, then save.",
    "align_gone": "The two pictures are no longer on the server. Run the workflow again, then align.",
    "align_failed": (
        "Align could not line the pictures up. They may differ too much, "
        "or have too little detail to measure."
    ),
    "align_settled": "B already lines up with A.",
    "align_moved": "B is now lined up with A. They were up to {pixels} pixels apart.",
    "save_name": (
        "Image Compare: a file name takes letters, digits, spaces, dots, dashes and "
        "underscores, up to {max} of them. It goes into the output folder; a folder "
        "cannot be part of it."
    ),
    "preview_outside_temp": "Image Compare: the preview is not in ComfyUI's temp folder. "
                            "Run the workflow again.",
    "save_outside_output": "Image Compare: the save has to stay inside ComfyUI's output folder.",
    "bad_request": "Image Compare: the request could not be read.",
    "save_failed": "The mix could not be saved. ComfyUI's console has the reason.",
    "align_failed_unexpected": "The alignment could not be made. ComfyUI's console has the reason.",
}

# number 那条要说清是哪个数：code 用字段名，文本用人话。
FIELD_WORDS: dict[str, str] = {
    "stroke_x": "the stroke's x coordinate",
    "stroke_y": "the stroke's y coordinate",
    "stroke_mode": "the stroke's kind",
    "brush_width": "the brush width",
    "softness": "the softness",
}

# 对外沿用的常量名（节点壳、测试和旧脚本按这些名字取）。内部用上面那组更
# 直白的别名，这里只做一层别名，不重复定义数值。
ERASE_SIZE = BRUSH_WIDTH
ERASE_MAX_STROKES = MAX_BRUSH_STROKES
ERASE_MAX_STROKE_POINTS = MAX_POINTS_PER_STROKE
ERASE_MAX_POINTS = MAX_POINTS_TOTAL
ERASE_OUTSIDE = POINTER_MARGIN
SAVE_NAME = DEFAULT_STEM
SAVE_NAME_MAX = STEM_MAX_CHARS
PAIRS_KEPT = PAIR_HISTORY
FIELD_NAMES = FIELD_WORDS

# 兼容旧名字：节点壳和外部代码按这几个常量取文案。
SAVE_NAME_HELP = MESSAGES["save_name"].format(max=STEM_MAX_CHARS)
PICTURES_GONE = MESSAGES["pictures_gone"]
ALIGN_GONE = MESSAGES["align_gone"]
ALIGN_FAILED = MESSAGES["align_failed"]


class CompareSaveError(ValueError):
    """一次做不了的保存或对齐：code + params + status + 英文原文。"""

    def __init__(self, code: str, status: int = 400, **params):
        self.code = code
        self.params = params
        self.status = status
        template = MESSAGES.get(code)
        if template is None:  # 代码里的笔误要立刻暴露
            raise KeyError(f"unknown compare error code: {code}")
        shown = dict(params)
        if "field" in shown:
            shown["field"] = FIELD_WORDS.get(shown["field"], shown["field"])
        try:
            super().__init__(template.format(**shown))
        except (KeyError, IndexError, ValueError):
            # 模板和参数对不上是笔误，但对外仍得是一条 400 的 CompareSaveError，
            # 不能变成 500 让面板只剩「保存失败」。
            super().__init__(template)


def _number(value, low: float, high: float, field: str) -> float:
    """请求里的一个数：不是数就拒，超界就拉回来。"""
    if isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(value):
        raise CompareSaveError("number", field=field)
    return min(high, max(low, float(value)))


# _number 是 clean_strokes 内部用的校验，对外仍叫 numbered。
numbered = _number


# ---------------------------------------------------------------- 笔画

def clean_strokes(raw, width: int, height: int) -> list[dict]:
    """逐项校验并压回上限，返回内部笔画字典列表。"""
    if raw is None:
        return []
    if not isinstance(raw, list):
        raise CompareSaveError("strokes_not_list")
    if len(raw) > MAX_BRUSH_STROKES:
        raise CompareSaveError("too_many_strokes", max=MAX_BRUSH_STROKES)
    result = []
    seen_points = 0
    for item in raw:
        if not isinstance(item, dict):
            raise CompareSaveError("stroke_not_object")
        path = item.get("p")
        if not isinstance(path, list) or len(path) < 2 or len(path) % 2:
            raise CompareSaveError("stroke_path_missing")
        n = len(path) // 2
        if n > MAX_POINTS_PER_STROKE:
            raise CompareSaveError("too_many_points_in_stroke", max=MAX_POINTS_PER_STROKE)
        seen_points += n
        if seen_points > MAX_POINTS_TOTAL:
            raise CompareSaveError("too_many_points", max=MAX_POINTS_TOTAL)
        coords = []
        for k in range(0, len(path), 2):
            coords.append((
                _number(path[k], -POINTER_MARGIN, width + POINTER_MARGIN, "stroke_x"),
                _number(path[k + 1], -POINTER_MARGIN, height + POINTER_MARGIN, "stroke_y"),
            ))
        result.append({
            "erase": _number(item.get("o", 1), 0, 1, "stroke_mode") >= 0.5,
            "size": _number(item.get("d"), BRUSH_WIDTH[0], BRUSH_WIDTH[1], "brush_width"),
            "soft": _number(item.get("s", 0), 0, 100, "softness") / 100.0,
            "points": coords,
        })
    return result


def erase_mask(strokes: list[dict], width: int, height: int) -> np.ndarray:
    """上面那张被擦掉多少：0（全在）到 1（全没了）的 HxW float32。

    按笔画先后落地：擦掉的一笔盖住下面的，画回来的一笔再揭开。
    """
    gone = np.zeros((height, width), dtype=np.float32)
    for stroke in strokes:
        covered = stroke_cover(stroke["points"], stroke["size"], stroke["soft"], width, height)
        if covered is None:
            continue
        left, top, cover = covered
        patch = gone[top:top + cover.shape[0], left:left + cover.shape[1]]
        if stroke["erase"]:
            patch += cover * (1.0 - patch)
        else:
            patch *= 1.0 - cover
    return np.clip(gone, 0.0, 1.0, out=gone)


def _opaque(pixels: np.ndarray) -> np.ndarray:
    """HxWx3 补一路全实心 alpha，变成 HxWx4。"""
    if pixels.shape[2] == 4:
        return pixels
    solid = np.full(pixels.shape[:2] + (1,), 255, dtype=pixels.dtype)
    return np.concatenate([pixels, solid], axis=-1)


def mix_pictures(top: np.ndarray, under: np.ndarray, gone: np.ndarray) -> np.ndarray:
    """上层减去遮罩压到下层；任一带透明就走 over 合成，输出带 alpha。"""
    weight = gone[:, :, None]
    if top.shape[2] == 3 and under.shape[2] == 3:
        blended = top.astype(np.float32) * (1.0 - weight) + under.astype(np.float32) * weight
        return np.clip(np.round(blended), 0, 255).astype(np.uint8)
    upper = _opaque(top).astype(np.float32)
    lower = _opaque(under).astype(np.float32)
    a_top = upper[..., 3:] / 255.0 * (1.0 - weight)
    a_under = lower[..., 3:] / 255.0 * (1.0 - a_top)
    alpha = a_top + a_under
    rgb = (upper[..., :3] * a_top + lower[..., :3] * a_under) / np.maximum(alpha, 1e-6)
    return np.clip(np.round(np.concatenate([rgb, alpha * 255.0], axis=-1)), 0, 255).astype(np.uint8)


# ---------------------------------------------------------------- 文件名

def strip_image_extension(name: str) -> str:
    """剥掉结尾的图片扩展名，其他后缀仍是名字的一部分。"""
    text = str(name or "").strip()
    suffix = PurePosixPath(text).suffix.lower()
    return text[: -len(suffix)] if suffix in PHOTO_SUFFIXES else text


def require_output_path(path: Path, output_root: Path) -> Path:
    """最终落点再查一遍：名字或说明文字可能是符号链接。"""
    root = output_root.resolve()
    resolved = path.resolve()
    if root not in resolved.parents and resolved != root:
        raise CompareSaveError("save_outside_output")
    return path


def next_free_counter(existing_names, stem: str) -> int:
    """这个目录里 stem 用过的最大编号 + 1。"""
    pattern = re.compile(rf"^{re.escape(stem)}_(\d{{{COUNTER_DIGITS},}})\.[A-Za-z0-9]+$")
    largest = 0
    for name in existing_names:
        match = pattern.match(str(name))
        if match:
            largest = max(largest, int(match.group(1)))
    return largest + 1


def clean_save_name(name) -> str:
    """节点上打给新文件的名字，校验过；空则默认名。"""
    if name is None:
        return DEFAULT_STEM
    if not isinstance(name, str):
        raise CompareSaveError("save_name", max=STEM_MAX_CHARS)
    typed = name.strip()
    if not typed:
        return DEFAULT_STEM
    text = strip_image_extension(typed).strip(" .")
    if not text or len(text) > STEM_MAX_CHARS or not _NAME_HEAD.fullmatch(text) or ".." in text:
        raise CompareSaveError("save_name", max=STEM_MAX_CHARS)
    return text


def tidy_save_name(name) -> str:
    """接在 filename 输入上的名字，整理成纯文件名；绝不因名字中断运行。"""
    if not isinstance(name, str):
        return ""
    last = name.replace("\\", "/").rsplit("/", 1)[-1]
    text = _NAME_FOREIGN.sub("_", strip_image_extension(last.strip())).replace("..", "_").strip(" ._")
    return text[:STEM_MAX_CHARS].strip(" ._")


# ---------------------------------------------------------------- 配对记录

def remember_pair(picture_a, picture_b, name: str = "") -> str:
    """登记一次运行的两张预览，返回面板要送回来的随机键。"""
    key = secrets.token_urlsafe(16)
    with _pair_lock:
        _pair_history[key] = (Path(picture_a), Path(picture_b), str(name or ""))
        while len(_pair_history) > PAIR_HISTORY:
            _pair_history.popitem(last=False)
    return key


def pair_pictures(key, gone_code: str = "pictures_gone") -> tuple[Path, Path, str]:
    """用键取回两张预览和连线名字；取不到就说「重跑一次」。"""
    with _pair_lock:
        found = _pair_history.get(key) if isinstance(key, str) else None
    if found is None or not all(path.is_file() for path in found[:2]):
        raise CompareSaveError(gone_code, status=404)
    return found


# ---------------------------------------------------------------- 读图

def _read_image(path: Path, size: tuple[int, int] | None = None) -> np.ndarray:
    """读预览像素：HxWx3，带透明则 HxWx4。给了 size 就缩放（透明按预乘）。"""
    with Image.open(path) as image:
        transparent = image.mode in ("RGBA", "LA", "PA") or "transparency" in image.info
        image = image.convert("RGBA" if transparent else "RGB")
        if transparent and image.getextrema()[3][0] == 255:
            image, transparent = image.convert("RGB"), False
        if size is not None and image.size != size:
            if transparent:
                image = image.convert("RGBa").resize(size, Image.LANCZOS).convert("RGBA")
            else:
                image = image.resize(size, Image.LANCZOS)
        return np.asarray(image)


# 旧名字别名：回归脚本和外部代码按旧名取这两个内部助手。
_with_alpha = _opaque
_load_picture = _read_image


def _on_gray(pixels: torch.Tensor) -> torch.Tensor:
    """HWC 颜色按看到的样子铺在中灰上（透明处为中灰）。"""
    if pixels.shape[-1] < 4:
        return pixels
    alpha = pixels[..., 3:]
    return pixels[..., :3] * alpha + 0.5 * (1.0 - alpha)


def _premultiply(pixels: torch.Tensor) -> torch.Tensor:
    if pixels.shape[-1] < 4:
        return pixels
    return torch.cat([pixels[..., :3] * pixels[..., 3:], pixels[..., 3:]], dim=-1)


def _unpremultiply(pixels: torch.Tensor) -> torch.Tensor:
    if pixels.shape[-1] < 4:
        return pixels
    alpha = pixels[..., 3:]
    rgb = torch.where(alpha > 0, pixels[..., :3] / alpha.clamp_min(1e-6), torch.zeros_like(pixels[..., :3]))
    return torch.cat([rgb.clamp(0.0, 1.0), alpha], dim=-1)


def _not_moved(code: str) -> dict:
    """「没动」的两种结果，文案也走 code + params。"""
    return {
        "aligned": False,
        "message": MESSAGES[code],
        "message_code": code,
        "message_params": {},
    }


# ---------------------------------------------------------------- 对齐

def align_pair(*, picture_a, picture_b, temp_root, name: str = "") -> dict:
    """把 B 对齐到 A（量位移 + 缩放），结果写回 temp 目录。

    露出的边缘由 A 补上。真挪动了才写文件，并返回一个代表「A + 对齐后 B」的
    新 pair 键；没量准或本来就对齐则只回一句说明。
    """
    try:
        first = _read_image(Path(picture_a))
        second = _read_image(Path(picture_b))
    except OSError as error:
        raise CompareSaveError("align_gone", status=404) from error
    if first.shape[2] == 4 or second.shape[2] == 4:
        first, second = _opaque(first), _opaque(second)
    source = torch.from_numpy(np.array(first)).float() / 255.0
    edit = torch.from_numpy(np.array(second)).float() / 255.0
    result = measure(_on_gray(source), _on_gray(edit), "zoom + shift", ALIGN_MAX_ZOOM)
    if not result.reliable:
        logging.info("[QG-tools] Image Compare: alignment did not move B - %s", result.reason)
        return _not_moved("align_failed")
    offset = result.worst_corner
    if offset < ALIGN_SETTLED:
        return _not_moved("align_settled")
    height, width = first.shape[:2]
    lined = crop_if_shift(edit, result.matrix, width, height)
    if lined is None:
        lined, _ = warp_to_source(
            _premultiply(edit), result.matrix, width, height, "source", _premultiply(source)
        )
        lined = _unpremultiply(lined)
    target = Path(picture_b).with_name(f"{Path(picture_b).stem}_aligned.png")
    try:
        require_output_path(target, Path(temp_root))
    except CompareSaveError as error:
        raise CompareSaveError("preview_outside_temp") from error
    pixels = np.round(lined.numpy() * 255.0).clip(0, 255).astype(np.uint8)
    if pixels.shape[2] == 4 and pixels[..., 3].min() == 255:
        pixels = np.ascontiguousarray(pixels[..., :3])
    Image.fromarray(pixels).save(target, compress_level=1)
    apart = max(1, round(offset))
    return {
        "aligned": True,
        "file": target,
        "width": int(width),
        "height": int(height),
        "alpha": pixels.shape[2] == 4,
        "pair": remember_pair(picture_a, target, name),
        "message": MESSAGES["align_moved"].format(pixels=apart),
        "message_code": "align_moved",
        "message_params": {"pixels": apart},
    }


# ---------------------------------------------------------------- 存盘

def _as_layer(name: str, pixels: np.ndarray) -> dict:
    return {"name": name, "rgb": pixels[..., :3], "alpha": pixels[..., 3] if pixels.shape[2] == 4 else None}


def save_mix(*, picture_a, picture_b, output_dir, top="A", strokes=None, layers=False, name=DEFAULT_STEM) -> dict:
    """把两张预览混好，写进 output 目录并返回写了哪些文件。

    混合图永远是 A 的尺寸（B 缩到 A）。layers 为真时另写 PSD 和遮罩 PNG。
    """
    if top not in ("A", "B"):
        raise CompareSaveError("top_not_ab")
    stem = clean_save_name(name)
    try:
        first = _read_image(Path(picture_a))
        height, width = first.shape[:2]
        second = _read_image(Path(picture_b), (width, height))
    except OSError as error:
        raise CompareSaveError("pictures_gone", status=404) from error
    if max(height, width) > PSD_MAX_SIDE:
        raise CompareSaveError("pictures_too_large", max=PSD_MAX_SIDE)

    gone = erase_mask(clean_strokes(strokes, width, height), width, height)
    upper, under = (first, second) if top == "A" else (second, first)
    blended = mix_pictures(upper, under, gone)

    folder = Path(output_dir)
    with _write_lock:
        folder.mkdir(parents=True, exist_ok=True)
        counter = next_free_counter((entry.name for entry in folder.iterdir()), stem)
        while True:
            base = f"{stem}_{counter:0{COUNTER_DIGITS}}"
            wanted = [f"{base}.png"] + ([f"{base}.psd", f"{base}_mask.png"] if layers else [])
            if not any((folder / file).exists() for file in wanted):
                break
            counter += 1
        for file in wanted:
            require_output_path(folder / file, folder)
        Image.fromarray(blended).save(folder / wanted[0], compress_level=4)
        if layers:
            under_name, upper_name = ("B", "A") if top == "A" else ("A", "B")
            # 白＝上层还在，黑＝擦掉露出下层；mask.png 反过来给「露出多少」。
            visible = np.round((1.0 - gone) * 255.0).astype(np.uint8)
            write_psd(
                folder / wanted[1],
                [_as_layer(under_name, under), {**_as_layer(upper_name, upper), "mask": visible}],
                blended[..., :3],
                alpha=blended[..., 3] if blended.shape[2] == 4 else None,
            )
            Image.fromarray(255 - visible).save(folder / wanted[2], compress_level=4)

    return {
        "files": [{"filename": file, "subfolder": "", "type": "output"} for file in wanted],
        "width": width,
        "height": height,
    }


__all__ = [
    "ALIGN_FAILED", "ALIGN_GONE", "ALIGN_SETTLED",
    "CompareSaveError", "ERASE_MAX_POINTS", "ERASE_MAX_STROKES",
    "ERASE_MAX_STROKE_POINTS", "ERASE_OUTSIDE", "ERASE_SIZE",
    "FIELD_NAMES", "MESSAGES", "PAIRS_KEPT", "PICTURES_GONE",
    "SAVE_NAME", "SAVE_NAME_HELP", "SAVE_NAME_MAX",
    "align_pair", "brush_core", "brush_sigma",
    "clean_save_name", "clean_strokes", "erase_mask", "mix_pictures",
    "numbered", "pair_pictures", "remember_pair", "require_output_path",
    "save_mix", "tidy_save_name",
]
