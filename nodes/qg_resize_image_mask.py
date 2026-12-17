# -*- coding: utf-8 -*-
"""QG_ResizeImageMask —— 调整图像/遮罩大小（等价自写实现）。

来源与等价契约（2026-12-16）
  参照本机 ComfyUI 0.48.2 内置节点 ``ResizeImageMaskNode``
  （comfy_extras/nodes_post_processing.py）的**行为**独立实现，代码结构、
  命名、分派方式均为本包自写，未复制其源文件。等价范围：
    * 10 种 resize 模式及各自的默认参数、取值范围、几何取整规则；
    * image(NHWC) / mask(NHW) 双类型跟随（MatchType 模板输入→输出）；
    * 中心裁剪 crop=center 的相位、common_upscale 的重采样行为；
    * 各提前返回分支（0×0、multiple<=1、目标已整除、尺寸为 0）。
  重采样统一委托 comfy.utils.common_upscale —— 与内置节点同一底层函数，
  保证像素级一致；本文件只负责几何规划与张量维度搬运。

  与内置节点唯一的表层差异：node_id 加 QG_ 前缀、category 归到 QG-tools/Image、
  tooltip/description 英文化（本包硬约束），节点显示名保持一致。

本包命名/合规
  - 节点 ID：QG_ResizeImageMask
  - 分类：QG-tools/Image
  - 所有下拉"值"沿用内置英文字符串（会进存档 / API，不能汉化）。
"""

from __future__ import annotations

import math
from enum import Enum
from typing import TypedDict

import torch

import comfy.utils
from comfy_api.latest import io

try:
    from nodes import MAX_RESOLUTION
except Exception:  # 离线自检脚本非包加载时的兜底
    MAX_RESOLUTION = 16384


# ---------------------------------------------------------------- 值表（与内置一致）
class _ResizeKind(str, Enum):
    SCALE_DIMENSIONS = "scale dimensions"
    SCALE_BY = "scale by multiplier"
    SCALE_LONGER = "scale longer dimension"
    SCALE_SHORTER = "scale shorter dimension"
    SCALE_WIDTH = "scale width"
    SCALE_HEIGHT = "scale height"
    SCALE_TOTAL_PIXELS = "scale total pixels"
    MATCH_SIZE = "match size"
    SCALE_TO_MULTIPLE = "scale to multiple"
    STRETCH_TO_MULTIPLE = "stretch to multiple"


_SCALE_METHODS = ["nearest-exact", "bilinear", "area", "bicubic", "lanczos"]
_CROP_METHODS = ["disabled", "center"]


class _Plan(TypedDict, total=False):
    """DynamicCombo 展开出来的参数包；运行时只含当前选项声明的键。"""

    resize_type: str
    crop: str
    multiplier: float
    width: int
    height: int
    longer_size: int
    shorter_size: int
    megapixels: float
    multiple: int
    match: torch.Tensor


# ---------------------------------------------------------------- 维度搬运
# image 是 4 维 [B,H,W,C]，mask 是 3 维 [B,H,W]；common_upscale 要 NCHW。
def _is_image(t: torch.Tensor) -> bool:
    return len(t.shape) == 4


def _to_nchw(t: torch.Tensor, is_img: bool) -> torch.Tensor:
    return t.movedim(-1, 1) if is_img else t.unsqueeze(1)


def _from_nchw(t: torch.Tensor, is_img: bool) -> torch.Tensor:
    return t.movedim(1, -1) if is_img else t.squeeze(1)


def _resample(t: torch.Tensor, width: int, height: int,
              method: str, crop: str) -> torch.Tensor:
    is_img = _is_image(t)
    nchw = comfy.utils.common_upscale(_to_nchw(t, is_img), width, height, method, crop)
    return _from_nchw(nchw, is_img)


# ---------------------------------------------------------------- 几何规划 + 执行
def _apply_resize(t: torch.Tensor, plan: _Plan, method: str) -> torch.Tensor:
    """按所选模式规划目标尺寸并执行。逐项对齐内置的取整与提前返回规则。"""
    kind = plan["resize_type"]

    # 1) 按倍数：宽高各自四舍五入，不裁剪。
    if kind == _ResizeKind.SCALE_BY.value:
        is_img = _is_image(t)
        nchw = _to_nchw(t, is_img)
        width = round(nchw.shape[-1] * plan["multiplier"])
        height = round(nchw.shape[-2] * plan["multiplier"])
        return _from_nchw(
            comfy.utils.common_upscale(nchw, width, height, method, "disabled"), is_img
        )

    # 2) 指定宽高 / 仅宽 / 仅高：0 表示按原比例推算；两者皆 0 原样返回。
    #    "scale width"/"scale height" 内部等价于 (width,0)/(0,height) 且不裁剪。
    if kind in (_ResizeKind.SCALE_DIMENSIONS.value,
                _ResizeKind.SCALE_WIDTH.value,
                _ResizeKind.SCALE_HEIGHT.value):
        width = int(plan.get("width", 0))
        height = int(plan.get("height", 0))
        if kind == _ResizeKind.SCALE_WIDTH.value:
            height = 0
            crop = "disabled"
        elif kind == _ResizeKind.SCALE_HEIGHT.value:
            width = 0
            crop = "disabled"
        else:
            crop = plan.get("crop", "disabled")
        if width == 0 and height == 0:
            return t
        is_img = _is_image(t)
        nchw = _to_nchw(t, is_img)
        if width == 0:
            width = max(1, round(nchw.shape[-1] * height / nchw.shape[-2]))
        elif height == 0:
            height = max(1, round(nchw.shape[-2] * width / nchw.shape[-1]))
        return _from_nchw(
            comfy.utils.common_upscale(nchw, width, height, method, crop), is_img
        )

    # 3) 长边 / 短边到指定尺寸，另一边按原比例四舍五入；相等时两边都设成目标值。
    if kind in (_ResizeKind.SCALE_LONGER.value, _ResizeKind.SCALE_SHORTER.value):
        is_img = _is_image(t)
        nchw = _to_nchw(t, is_img)
        width, height = nchw.shape[-1], nchw.shape[-2]
        if kind == _ResizeKind.SCALE_LONGER.value:
            size = int(plan["longer_size"])
            if height > width:
                width = round((width / height) * size)
                height = size
            elif width > height:
                height = round((height / width) * size)
                width = size
            else:
                height = size
                width = size
        else:
            size = int(plan["shorter_size"])
            if height < width:
                width = round((width / height) * size)
                height = size
            elif width < height:
                height = round((height / width) * size)
                width = size
            else:
                height = size
                width = size
        return _from_nchw(
            comfy.utils.common_upscale(nchw, width, height, method, "disabled"), is_img
        )

    # 4) 总像素：按 sqrt(目标像素 / 原像素) 等比缩放后各自四舍五入。
    if kind == _ResizeKind.SCALE_TOTAL_PIXELS.value:
        is_img = _is_image(t)
        nchw = _to_nchw(t, is_img)
        total = int(plan["megapixels"] * 1024 * 1024)
        scale = math.sqrt(total / (nchw.shape[-1] * nchw.shape[-2]))
        width = round(nchw.shape[-1] * scale)
        height = round(nchw.shape[-2] * scale)
        return _from_nchw(
            comfy.utils.common_upscale(nchw, width, height, method, "disabled"), is_img
        )

    # 5) 匹配参考图/遮罩尺寸，crop 透传；参考图的类型独立判断。
    if kind == _ResizeKind.MATCH_SIZE.value:
        match = plan["match"]
        is_img = _is_image(t)
        nchw = _to_nchw(t, is_img)
        ref = _to_nchw(match, _is_image(match))
        width, height = ref.shape[-1], ref.shape[-2]
        return _from_nchw(
            comfy.utils.common_upscale(nchw, width, height, method, plan["crop"]), is_img
        )

    # 6) 缩放到指定倍数（cover）：先向下取整到目标倍数，按比例放大到≥目标后再中心裁剪。
    if kind == _ResizeKind.SCALE_TO_MULTIPLE.value:
        multiple = int(plan["multiple"])
        if multiple <= 1:
            return t
        is_img = _is_image(t)
        if is_img:
            _, height, width, _ = t.shape
        else:
            _, height, width = t.shape
        target_w = (width // multiple) * multiple
        target_h = (height // multiple) * multiple
        if target_w == 0 or target_h == 0:
            return t
        if target_w == width and target_h == height:
            return t
        scale_w = target_w / width
        scale_h = target_h / height
        if scale_w >= scale_h:
            scaled_w = target_w
            scaled_h = int(math.ceil(height * scale_w))
            if scaled_h < target_h:
                scaled_h = target_h
        else:
            scaled_h = target_h
            scaled_w = int(math.ceil(width * scale_h))
            if scaled_w < target_w:
                scaled_w = target_w
        out = _resample(t, scaled_w, scaled_h, method, "disabled")
        x0 = (scaled_w - target_w) // 2
        y0 = (scaled_h - target_h) // 2
        x1 = x0 + target_w
        y1 = y0 + target_h
        if is_img:
            return out[:, y0:y1, x0:x1, :]
        return out[:, y0:y1, x0:x1]

    # 7) 拉伸到指定倍数（stretch）：直接重采样到向下取整后的倍数，不裁剪不保比例。
    if kind == _ResizeKind.STRETCH_TO_MULTIPLE.value:
        multiple = int(plan["multiple"])
        height, width = t.shape[1:3]
        target_w = max(width // multiple * multiple, multiple)
        target_h = max(height // multiple * multiple, multiple)
        if target_w == width and target_h == height:
            return t
        return _resample(t, target_w, target_h, method, "disabled")

    raise ValueError("不支持的缩放类型: %s" % kind)


# ---------------------------------------------------------------- V3 节点
class QGResizeImageMask(io.ComfyNode):
    @classmethod
    def define_schema(cls):
        template = io.MatchType.Template("input_type", [io.Image, io.Mask])
        crop_combo = io.Combo.Input(
            "crop",
            options=_CROP_METHODS,
            default="center",
            tooltip="How to handle aspect-ratio mismatch: 'disabled' stretches to fit; 'center' crops to keep the aspect ratio.",
        )

        def int_input(name, default, tip, min_val=0):
            return io.Int.Input(name, default=default, min=min_val, max=MAX_RESOLUTION,
                                step=1, tooltip=tip)

        return io.Schema(
            node_id="QG_ResizeImageMask",
            display_name="Resize Image/Mask",
            description="Resize an image or mask with ten sizing modes; the output type follows the input type.",
            category="QG-tools/Image",
            search_aliases=[
                "resize", "resize image", "resize mask", "scale", "scale image",
                "scale mask", "image resize", "change size", "dimensions",
                "shrink", "enlarge", "qg",
            ],
            inputs=[
                io.MatchType.Input("input", template=template),
                io.DynamicCombo.Input(
                    "resize_type",
                    tooltip="How to size the result: exact dimensions, multiplier, edges, pixel budget, matching another input, or a divisible multiple.",
                    options=[
                        io.DynamicCombo.Option(_ResizeKind.SCALE_DIMENSIONS, [
                            int_input("width", 512, "Target width in pixels; 0 derives it from height, keeping the aspect ratio."),
                            int_input("height", 512, "Target height in pixels; 0 derives it from width, keeping the aspect ratio."),
                            crop_combo,
                        ]),
                        io.DynamicCombo.Option(_ResizeKind.SCALE_BY, [
                            io.Float.Input("multiplier", default=1.00, min=0.01, max=8.0,
                                           step=0.01, tooltip="Scale factor, e.g. 2.0 doubles and 0.5 halves the size."),
                        ]),
                        io.DynamicCombo.Option(_ResizeKind.SCALE_LONGER, [
                            int_input("longer_size", 512, "The longer edge becomes this size; aspect ratio is kept."),
                        ]),
                        io.DynamicCombo.Option(_ResizeKind.SCALE_SHORTER, [
                            int_input("shorter_size", 512, "The shorter edge becomes this size; aspect ratio is kept."),
                        ]),
                        io.DynamicCombo.Option(_ResizeKind.SCALE_WIDTH, [
                            int_input("width", 512, "Target width; height auto-adjusts to keep the aspect ratio."),
                        ]),
                        io.DynamicCombo.Option(_ResizeKind.SCALE_HEIGHT, [
                            int_input("height", 512, "Target height; width auto-adjusts to keep the aspect ratio."),
                        ]),
                        io.DynamicCombo.Option(_ResizeKind.SCALE_TOTAL_PIXELS, [
                            io.Float.Input("megapixels", default=1.0, min=0.01, max=16.0,
                                           step=0.01, tooltip="Target megapixels, e.g. 1.0 is about 1024x1024; aspect ratio is kept."),
                        ]),
                        io.DynamicCombo.Option(_ResizeKind.MATCH_SIZE, [
                            io.MultiType.Input("match", [io.Image, io.Mask],
                                               tooltip="Resize to the dimensions of this reference image or mask."),
                            crop_combo,
                        ]),
                        io.DynamicCombo.Option(_ResizeKind.SCALE_TO_MULTIPLE, [
                            int_input("multiple", 8, "Scale then center-crop so both edges are divisible by this number (e.g. 8 or 64).", min_val=1),
                        ]),
                        io.DynamicCombo.Option(_ResizeKind.STRETCH_TO_MULTIPLE, [
                            int_input("multiple", 8, "Stretch to the nearest smaller size divisible by this number, keeping the whole image.", min_val=1),
                        ]),
                    ],
                ),
                io.Combo.Input(
                    "scale_method",
                    options=_SCALE_METHODS,
                    default="area",
                    tooltip="Interpolation: 'area' for downscaling, 'lanczos' for upscaling, 'nearest-exact' for pixel art.",
                ),
            ],
            outputs=[io.MatchType.Output(
                template=template, display_name="resized",
                tooltip="The resized image or mask, with the same type as the input.")],
        )

    @classmethod
    def execute(cls, input, resize_type: _Plan, scale_method: str) -> io.NodeOutput:
        return io.NodeOutput(_apply_resize(input, resize_type, scale_method))


NODE_CLASS_MAPPINGS = {"QG_ResizeImageMask": QGResizeImageMask}
NODE_DISPLAY_NAME_MAPPINGS = {"QG_ResizeImageMask": "Resize Image/Mask"}
