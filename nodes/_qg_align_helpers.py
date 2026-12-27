# -*- coding: utf-8 -*-
# Copyright (c) 2026 ausboss · MIT（全文见 licenses/ComfyUI-AusBoss-LICENSE.txt）
# Modified for ComfyUI-QG-tools on 2026-12-27；移植自 ComfyUI-AusBoss（MIT）。
# 移植自 ComfyUI-AusBoss 的 nodes/_align_helpers.py（MIT）；
# 纯 torch，复用 QG 自有 _qg_pad_helpers 的填充/缩放原语，不依赖上游包。
"""把图像宽高对齐到指定倍数的纯算法层。

扩散主干与 VAE 都在固定 latent 格子上工作，因此很多采样器与条件节点要求
宽高能被 8 / 16 / 32 或模型特定倍数整除。这里只放尺寸运算与 BHWC 张量变换，
方便脱离 ComfyUI 逐项核对：

- ``resize``：缩放到最近的倍数（持平向上），保留全部内容；
- ``crop``：向下裁到下一个倍数，按锚点决定保留哪一侧；
- ``pad``：向上补到下一个倍数，按锚点决定新像素落在哪一侧，可选边缘延伸或纯色。

任何一边小于一个倍数时，所有模式都会补到恰好一个倍数，绝不会裁出 0 像素。
"""

from __future__ import annotations

import torch

from ._qg_pad_helpers import _fill_tensor, _replicate_pad, _resize_image

ALIGN_MODES = ("resize", "crop", "pad")

# 裁切时哪块区域留下：上下锚定高度，左右锚定宽度，另一轴居中。
CROP_POSITIONS = ("center", "top", "bottom", "left", "right")

# 补边时图像停在画布的哪一侧：新像素落在相反侧，与裁切共用同一套锚点词。
PAD_POSITIONS = CROP_POSITIONS

# 补边填充：延伸边缘像素，或使用纯色。
PAD_FILLS = ("replicate", "color")


def _pad_amounts(
    pad_w: int, pad_h: int, position: str
) -> tuple[int, int, int, int]:
    """锚定 ``position`` 时的 (left, top, right, bottom) 补边量。"""
    left = pad_w // 2
    top = pad_h // 2
    if position == "left":
        left = 0
    elif position == "right":
        left = pad_w
    elif position == "top":
        top = 0
    elif position == "bottom":
        top = pad_h
    return left, top, pad_w - left, pad_h - top


def _color_pad(
    image: torch.Tensor,
    left: int,
    top: int,
    right: int,
    bottom: int,
    pad_color: object,
) -> torch.Tensor:
    """用解析后的纯色补边；``_fill_tensor`` 会按通道数对齐，alpha 通道补满不透明。"""
    batch, height, width, channels = image.shape
    fill = _fill_tensor(pad_color, image, "Align Image pad_color").view(1, 1, 1, -1)
    canvas = fill.expand(
        batch, height + top + bottom, width + left + right, channels
    ).clone()
    canvas[:, top: top + height, left: left + width, :] = image
    return canvas


def _crop_offsets(
    width: int, height: int, target_w: int, target_h: int, position: str
) -> tuple[int, int]:
    """锚定 ``position`` 时保留窗口的 (left, top)。"""
    excess_w = max(0, width - target_w)
    excess_h = max(0, height - target_h)
    left = excess_w // 2
    top = excess_h // 2
    if position == "left":
        left = 0
    elif position == "right":
        left = excess_w
    elif position == "top":
        top = 0
    elif position == "bottom":
        top = excess_h
    return left, top


def _round_to_multiple(value: int, multiple: int, mode: str) -> int:
    """单边对齐倍数；永不小于一个倍数。"""
    if mode == "crop":
        snapped = (value // multiple) * multiple
    elif mode == "pad":
        snapped = ((value + multiple - 1) // multiple) * multiple
    else:  # resize：最近倍数，持平向上
        snapped = ((value + multiple // 2) // multiple) * multiple
    return max(multiple, snapped)


def aligned_size(width: int, height: int, multiple: int, mode: str) -> tuple[int, int]:
    """给定原宽高、倍数与模式，返回对齐后的 (width, height)。"""
    if mode not in ALIGN_MODES:
        raise ValueError(f"Align Image mode must be one of {ALIGN_MODES}, not '{mode}'.")
    step = max(1, int(multiple))
    return (
        _round_to_multiple(int(width), step, mode),
        _round_to_multiple(int(height), step, mode),
    )


def align_image(
    image: torch.Tensor,
    multiple: int,
    mode: str,
    crop_position: str = "center",
    pad_position: str = "center",
    pad_fill: str = "replicate",
    pad_color: object = "#000000",
) -> tuple[torch.Tensor, int, int, int, int]:
    """把 BHWC 批次对齐到 ``multiple`` 的倍数。

    返回 ``(image, width, height, offset_x, offset_y)``；偏移量给出原图左上角
    在输出中的位置（补边为正、裁切为负、缩放为 0），供采样后回裁使用。
    crop 模式下若某边本来小于一个倍数， deficits 用均匀的边缘延伸补齐，
    保证节点不会在小图上报错。
    """
    if not isinstance(image, torch.Tensor) or image.ndim != 4:
        raise ValueError("Align Image expected a BHWC IMAGE batch.")
    if crop_position not in CROP_POSITIONS:
        raise ValueError(
            f"Align Image crop_position must be one of {CROP_POSITIONS}, "
            f"not '{crop_position}'."
        )
    if pad_position not in PAD_POSITIONS:
        raise ValueError(
            f"Align Image pad_position must be one of {PAD_POSITIONS}, "
            f"not '{pad_position}'."
        )
    if pad_fill not in PAD_FILLS:
        raise ValueError(
            f"Align Image pad_fill must be one of {PAD_FILLS}, not '{pad_fill}'."
        )
    height, width = int(image.shape[1]), int(image.shape[2])
    target_w, target_h = aligned_size(width, height, multiple, mode)
    if (target_w, target_h) == (width, height):
        return image, width, height, 0, 0

    if mode == "resize":
        return _resize_image(image, target_w, target_h), target_w, target_h, 0, 0

    aligned = image
    offset_x = offset_y = 0
    # 先裁多余（只有 crop 模式会产生多余）。
    if width > target_w or height > target_h:
        left, top = _crop_offsets(width, height, target_w, target_h, crop_position)
        if width > target_w:
            aligned = aligned[:, :, left: left + target_w, :]
            offset_x = -left
        if height > target_h:
            aligned = aligned[:, top: top + target_h, :, :]
            offset_y = -top
    pad_w = max(0, target_w - aligned.shape[2])
    pad_h = max(0, target_h - aligned.shape[1])
    if pad_w or pad_h:
        if mode == "pad":
            left, top, right, bottom = _pad_amounts(pad_w, pad_h, pad_position)
            if pad_fill == "color":
                aligned = _color_pad(aligned, left, top, right, bottom, pad_color)
            else:
                aligned = _replicate_pad(aligned, left, top, right, bottom)
        else:
            # crop 模式下的缺口（输入小于一个倍数）：沿用均匀边缘延伸。
            left, top = pad_w // 2, pad_h // 2
            aligned = _replicate_pad(aligned, left, top, pad_w - left, pad_h - top)
        if pad_w:
            offset_x += left
        if pad_h:
            offset_y += top
    return aligned.contiguous(), target_w, target_h, offset_x, offset_y


__all__ = [
    "ALIGN_MODES",
    "CROP_POSITIONS",
    "PAD_FILLS",
    "PAD_POSITIONS",
    "align_image",
    "aligned_size",
]
