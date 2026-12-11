# -*- coding: utf-8 -*-
"""QG_AspectRatioScale —— 按指定宽高比把图像 / 遮罩缩放或裁切到目标尺寸。

功能形态参考 LayerStyle「ImageScaleByAspectRatio V2」（本机已装插件），
在实现前先读过它的 image_scale_by_aspect_ratio_v2.py 与 imagefunc.py，
据此确定输入项、下拉选项与数值语义；**本文件代码全部自己实现**，
未复制其任何一行，也不依赖该插件（nodes/ 红线：不跨包 import）。

与包内 QG_ImageScale / QG_ImageFitResize 的分工：
  - QG_ImageScale：按长边 / 短边 / 自定义宽高，裁剪或填充；
  - QG_ImageFitResize：像素预算 / 倍数 / 适应画布；
  - 本节点：先定「宽高比」（original / 预设 / 自定义），再按「缩放到边」
    与「缩放到长度」推出目标画布，用 letterbox / crop / fill 放进去，
    并把原始尺寸作为 BOX 输出、最终宽高作为两个 INT 输出。

数值语义与参考实现对齐（照抄行为，不抄代码）：
  - ratio = w / h；original 取源图比例，custom 取 proportional_width /
    proportional_height，预设串用「a:b」解析；
  - scale_to_side = longest/shortest/width/height/total_pixel/None；
    ratio > 1 与 <= 1 分开算；total_pixel 的长度按千像素计；
  - round_to_multiple 向上取整到所选倍数，None 时不取整；
  - fit: letterbox 等比缩到画布内、居中贴、空白处填背景色；crop 等比
    放大覆盖画布、居中裁；fill 直接拉伸；
  - 采样：lanczos/bicubic/hamming/bilinear/box/nearest（PIL 重采样）；
  - image 与 mask 都是可选，至少给一个；给了 mask 且与 image 尺寸不一致
    视为错误。

改进（相对参考实现）：输入为空直接报错而不是返回 None；背景色做解析
与范围校验；输出尺寸有上限保护；遮罩统一输出 [B,H,W] 的 MASK。
"""

from __future__ import annotations

import math

import numpy as np
import torch
from PIL import Image, ImageColor

from comfy_api.latest import io

from ._qg_tensor_helpers import as_image_batch, as_mask_batch

RATIOS = ("original", "custom", "1:1", "3:2", "4:3", "16:9", "2:3", "3:4", "9:16")
FITS = ("letterbox", "crop", "fill")
METHODS = ("lanczos", "bicubic", "hamming", "bilinear", "box", "nearest")
MULTIPLES = ("None", "8", "16", "32", "64", "128", "256", "512")
SCALE_TO = ("None", "longest", "shortest", "width", "height", "total_pixel(kilo pixel)")
MAX_DIM = 16384

_SAMPLERS = {
    "lanczos": Image.LANCZOS,
    "bicubic": Image.BICUBIC,
    "hamming": Image.HAMMING,
    "bilinear": Image.BILINEAR,
    "box": Image.BOX,
    "nearest": Image.NEAREST,
}


def _parse_color(text):
    """背景色 → (r, g, b) 整数 0..255。支持 #RGB / #RRGGBB / CSS 色名 / R,G,B。"""
    raw = str(text or "").strip()
    if not raw:
        raise ValueError("Aspect Ratio Scale: background color must not be empty")
    parts = [p.strip() for p in raw.replace("，", ",").split(",") if p.strip()]
    if len(parts) in (1, 3):
        try:
            nums = [float(p) for p in parts]
        except ValueError:
            nums = None
        if nums is not None:
            def clamp(n):
                v = n / 255.0 if n > 1.0 else n
                if not 0.0 <= v <= 1.0:
                    raise ValueError("Aspect Ratio Scale: background color out of range")
                return int(round(v * 255))
            if len(nums) == 1:
                v = clamp(nums[0])
                return (v, v, v)
            return tuple(clamp(n) for n in nums)
    try:
        rgb = ImageColor.getrgb(raw)
    except (ValueError, AttributeError):
        raise ValueError("Aspect Ratio Scale: cannot parse background color %r" % (raw,)) from None
    if len(rgb) < 3:
        raise ValueError("Aspect Ratio Scale: background color must have RGB channels")
    return rgb[0], rgb[1], rgb[2]


def _round_up(value, multiple):
    """向上取整到 multiple 的倍数（参考实现的 num_round_up_to_multiple）。"""
    if multiple <= 1:
        return value
    return ((int(value) + multiple - 1) // multiple) * multiple


def _ratio_value(aspect_ratio, proportional_width, proportional_height, orig_w, orig_h):
    if aspect_ratio == "original":
        return orig_w / orig_h
    if aspect_ratio == "custom":
        if proportional_width <= 0 or proportional_height <= 0:
            raise ValueError("Aspect Ratio Scale: proportional width/height must be positive")
        return proportional_width / proportional_height
    try:
        a, b = aspect_ratio.split(":")
        a, b = int(a), int(b)
    except (ValueError, AttributeError):
        raise ValueError("Aspect Ratio Scale: invalid aspect ratio %r" % (aspect_ratio,)) from None
    if a <= 0 or b <= 0:
        raise ValueError("Aspect Ratio Scale: aspect ratio parts must be positive")
    return a / b


def _target_size(ratio, scale_to_side, scale_to_length, orig_w, orig_h):
    """按参考实现的分支计算目标 (w, h)，未取整。"""
    length = int(scale_to_length)
    if length < 4:
        raise ValueError("Aspect Ratio Scale: scale_to_length must be at least 4")
    if scale_to_side == "total_pixel(kilo pixel)":
        w = math.sqrt(ratio * length * 1000.0)
        h = w / ratio
        return int(w), int(h)

    if ratio > 1:
        if scale_to_side in ("longest", "width"):
            w, h = length, int(length / ratio)
        elif scale_to_side == "shortest":
            h, w = length, int(length * ratio)
        elif scale_to_side == "height":
            h, w = length, int(length * ratio)
        elif scale_to_side == "None":
            w, h = orig_w, int(orig_w / ratio)
        else:
            raise ValueError("Aspect Ratio Scale: unknown scale_to_side %r" % (scale_to_side,))
    else:
        if scale_to_side in ("longest", "height"):
            h, w = length, int(length * ratio)
        elif scale_to_side in ("shortest", "width"):
            w, h = length, int(length / ratio)
        elif scale_to_side == "None":
            h, w = orig_h, int(orig_h * ratio)
        else:
            raise ValueError("Aspect Ratio Scale: unknown scale_to_side %r" % (scale_to_side,))
    return max(1, w), max(1, h)


def _fit_pil(image, target_w, target_h, fit, sampler, rgb):
    """把一张 PIL 图放进目标画布，返回同尺寸 PIL 图。"""
    sw, sh = image.size
    if fit == "fill":
        return image.resize((target_w, target_h), sampler)
    if fit == "letterbox":
        if sw / sh > target_w / target_h:
            fw = target_w
            fh = max(1, int(target_w / sw * sh))
        else:
            fh = target_h
            fw = max(1, int(target_h / sh * sw))
        fitted = image.resize((fw, fh), sampler)
        canvas = Image.new("RGB" if image.mode == "RGB" else "L",
                           (target_w, target_h), color=rgb if image.mode == "RGB" else 0)
        canvas.paste(fitted, ((target_w - fw) // 2, (target_h - fh) // 2))
        return canvas
    if fit == "crop":
        if sw / sh > target_w / target_h:
            fw = max(1, int(sh * target_w / target_h))
            x0 = (sw - fw) // 2
            fitted = image.crop((x0, 0, x0 + fw, sh))
        else:
            fh = max(1, int(sw * target_h / target_w))
            y0 = (sh - fh) // 2
            fitted = image.crop((0, y0, sw, y0 + fh))
        return fitted.resize((target_w, target_h), sampler)
    raise ValueError("Aspect Ratio Scale: unknown fit %r" % (fit,))


def _to_pil(tensor, is_mask):
    """一张 [H,W,C] 图或 [H,W] 遮罩 → PIL。"""
    arr = tensor.detach().cpu().numpy()
    if is_mask:
        if arr.ndim == 3:
            arr = arr[..., 0]
        return Image.fromarray((np.clip(arr, 0.0, 1.0) * 255).astype(np.uint8), mode="L")
    if arr.ndim == 2:
        arr = arr[..., None]
    channels = arr.shape[-1]
    if channels >= 3:
        arr = arr[..., :3]          # RGBA / 更多通道：取前三通道（与参考 convert('RGB') 一致）
    elif channels == 1:
        arr = np.repeat(arr, 3, axis=-1)
    else:                            # 2 通道等非常规布局：首通道铺灰，避免 mode='RGB' 崩溃
        gray = arr[..., :1]
        arr = np.concatenate([np.repeat(gray, 3, axis=-1), arr[..., 1:2]], axis=-1)[..., :3]
    return Image.fromarray((np.clip(arr, 0.0, 1.0) * 255).astype(np.uint8), mode="RGB")


def _from_pil(image, is_mask):
    arr = np.asarray(image, dtype=np.float32) / 255.0
    if is_mask:
        return torch.from_numpy(arr)
    return torch.from_numpy(arr[..., None] if arr.ndim == 2 else arr)


class QGAspectRatioScale(io.ComfyNode):
    """Scale images / masks to a target aspect ratio and size."""

    CATEGORY = "QG-tools/Size"
    DESCRIPTION = (
        "Scale or crop images and masks to a target aspect ratio and size. "
        "Pick an aspect ratio (source, preset, or custom), choose what edge to "
        "scale to and how to fit (letterbox, crop, fill), then get the scaled "
        "image, mask, original size and final width/height."
    )
    SEARCH_ALIASES = [
        "aspect ratio scale", "scale by aspect ratio", "image scale aspect ratio",
        "letterbox resize", "fit to aspect ratio", "resize to ratio",
        "按宽高比缩放", "宽高比缩放", "比例缩放", "letterbox", "qg",
    ]

    @classmethod
    def define_schema(cls):
        return io.Schema(
            node_id="QG_AspectRatioScale",
            display_name="Aspect Ratio Scale",
            category=cls.CATEGORY,
            description=cls.DESCRIPTION,
            search_aliases=cls.SEARCH_ALIASES,
            inputs=[
                io.Combo.Input("aspect_ratio", options=RATIOS, default="original",
                               tooltip="Target ratio: original source, a preset, or custom width/height."),
                io.Int.Input("proportional_width", default=1, min=1, max=100000000, step=1,
                             tooltip="Custom ratio width, used when aspect_ratio is custom."),
                io.Int.Input("proportional_height", default=1, min=1, max=100000000, step=1,
                             tooltip="Custom ratio height, used when aspect_ratio is custom."),
                io.Combo.Input("fit", options=FITS, default="letterbox",
                               tooltip="letterbox fits inside with padding, crop fills and trims, fill stretches."),
                io.Combo.Input("method", options=METHODS, default="lanczos",
                               tooltip="Resampling filter used for scaling."),
                io.Combo.Input("round_to_multiple", options=MULTIPLES, default="8",
                               tooltip="Round final width/height up to this multiple; None keeps exact size."),
                io.Combo.Input("scale_to_side", options=SCALE_TO, default="longest",
                               tooltip="Which dimension scale_to_length refers to; None uses the source size."),
                io.Int.Input("scale_to_length", default=1024, min=4, max=100000000, step=1,
                             tooltip="Target length in pixels (kilo pixels in total_pixel mode)."),
                io.String.Input("background_color", default="#000000",
                                tooltip="Padding color for letterbox: #RGB, #RRGGBB, R,G,B or a color name."),
                io.Image.Input("image", optional=True, tooltip="Images to scale. At least one of image or mask is required."),
                io.Mask.Input("mask", optional=True, tooltip="Masks to scale with the same geometry."),
            ],
            outputs=[
                io.Image.Output("image", tooltip="Scaled images."),
                io.Mask.Output("mask", tooltip="Scaled masks."),
                io.String.Output("original_size", tooltip="Original source size as 'WIDTHxHEIGHT'."),
                io.Int.Output("width", tooltip="Final canvas width."),
                io.Int.Output("height", tooltip="Final canvas height."),
            ],
        )

    @classmethod
    def execute(cls, image=None, mask=None, aspect_ratio="original", proportional_width=1,
                proportional_height=1, fit="letterbox", method="lanczos",
                round_to_multiple="8", scale_to_side="longest", scale_to_length=1024,
                background_color="#000000"):
        images = as_image_batch(image, "IMAGE")[0] if image is not None else None
        masks = as_mask_batch(mask, "MASK") if mask is not None else None
        if images is None and masks is None:
            raise ValueError("Aspect Ratio Scale: provide at least an image or a mask")

        ref = images if images is not None else masks
        # images 是 NHWC：H=shape[-3]、W=shape[-2]；masks 是 NHW：H=shape[-2]、W=shape[-1]。
        if images is not None:
            orig_h, orig_w = int(images.shape[-3]), int(images.shape[-2])
        else:
            orig_h, orig_w = int(masks.shape[-2]), int(masks.shape[-1])
        # 与包内 QG_ImageScale 一致：缺一路时用黑色占位保住固定输出端口。
        if images is None:
            images = torch.zeros((masks.shape[0], orig_h, orig_w, 3), dtype=torch.float32)
        if masks is None:
            masks = torch.zeros((images.shape[0], orig_h, orig_w), dtype=torch.float32)
        if images.shape[0] != masks.shape[0]:
            if masks.shape[0] == 1:
                masks = masks.repeat(images.shape[0], 1, 1)
            elif images.shape[0] == 1:
                images = images.repeat(masks.shape[0], 1, 1, 1)
            else:
                raise ValueError("Aspect Ratio Scale: image and mask batch sizes must match")
        if (int(images.shape[-3]), int(images.shape[-2])) != (int(masks.shape[-2]), int(masks.shape[-1])):
            raise ValueError("Aspect Ratio Scale: image and mask sizes must match")

        ratio = _ratio_value(aspect_ratio, int(proportional_width), int(proportional_height),
                             orig_w, orig_h)
        tw, th = _target_size(ratio, scale_to_side, int(scale_to_length), orig_w, orig_h)
        if str(round_to_multiple) != "None":
            multiple = int(round_to_multiple)
            tw, th = _round_up(tw, multiple), _round_up(th, multiple)
        tw, th = max(1, tw), max(1, th)
        if tw > MAX_DIM or th > MAX_DIM:
            raise ValueError("Aspect Ratio Scale: target exceeds the %d pixel limit" % MAX_DIM)

        rgb = _parse_color(background_color)
        sampler = _SAMPLERS.get(method)
        if sampler is None:
            raise ValueError("Aspect Ratio Scale: unknown sampling method %r" % (method,))

        out_images, out_masks = [], []
        if images is not None:
            for frame in images:
                pil = _fit_pil(_to_pil(frame, False), tw, th, fit, sampler, rgb)
                out_images.append(_from_pil(pil, False))
        if masks is not None:
            for frame in masks:
                pil = _fit_pil(_to_pil(frame, True), tw, th, fit, sampler, 0)
                out_masks.append(_from_pil(pil, True))

        img_out = torch.stack(out_images, dim=0) if out_images else None
        mask_out = torch.stack(out_masks, dim=0) if out_masks else None
        return io.NodeOutput(img_out, mask_out, "%dx%d" % (orig_w, orig_h), tw, th)


NODE_CLASS_MAPPINGS = {"QG_AspectRatioScale": QGAspectRatioScale}
NODE_DISPLAY_NAME_MAPPINGS = {"QG_AspectRatioScale": "Aspect Ratio Scale"}

__all__ = ["NODE_CLASS_MAPPINGS", "NODE_DISPLAY_NAME_MAPPINGS"]
