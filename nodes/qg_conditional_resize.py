# -*- coding: utf-8 -*-
"""QG_ConditionalResize（条件缩放，只缩不放）。
来源：作者自有插件 ComfyUI-QG-Retouch v0.2.6 / qg_retouch/nodes_size.py，合并进 QG-tools；
依赖：仅 comfy.utils / torch / comfy_api.latest.io（无包内相对导入）。
中文显示名与说明见 locales/zh/nodeDefs.json。
"""
from __future__ import annotations

import comfy.utils
import torch
from comfy_api.latest import io
from ._qg_combo_legacy import coerce


import torch.nn.functional as F


def as_bhwc(image):
    """IMAGE -> [B,H,W,C] float。"""
    if image.dim() == 3:
        image = image.unsqueeze(0)
    if image.dim() != 4:
        raise ValueError("IMAGE 需要 [B,H,W,C] 或 [H,W,C] 形状")
    return image


def as_bhw(mask):
    """MASK -> [B,H,W] float。兼容 [B,H,W]、[H,W]、[B,H,W,1]、[B,1,H,W] 与 [B,C,H,W]。"""
    if mask.dim() == 2:
        mask = mask.unsqueeze(0)
    elif mask.dim() == 4:
        if mask.shape[1] == 1 and mask.shape[-1] != 1:
            mask = mask[:, 0]
        elif mask.shape[-1] == 1:
            mask = mask[..., 0]
        else:
            mask = mask.mean(dim=1)
    if mask.dim() != 3:
        raise ValueError("MASK 需要 [B,H,W] / [H,W] / [B,H,W,1] 形状")
    return mask


def resize_mask(mask, h, w):
    """[B,H,W] 双线性缩放到 (h, w)。"""
    if mask.shape[1] == h and mask.shape[2] == w:
        return mask
    x = F.interpolate(mask.unsqueeze(1), size=(h, w), mode="bilinear",
                      align_corners=False)
    return x[:, 0]

EDGES = ("long_side", "short_side")
EDGE_ZH = {"long_side": "长边", "short_side": "短边"}
METHODS = ("lanczos", "bicubic", "area", "bilinear", "nearest-exact")
ALIGNS = ("1", "8", "16", "32", "64")


def _align_down(value, align, cap):
    """向下对齐到 align 的倍数，且不超过 cap（保证只缩不放）。

    若向下对齐会得到 0（极小图），则放弃对齐、保留原缩放值，避免退化成 1x1。
    """
    value = max(1, min(int(value), int(cap)))
    if align <= 1:
        return value
    q = (value // align) * align
    return q if q >= 1 else value


class QGConditionalResize(io.ComfyNode):
    CATEGORY = "QG-tools/Image"
    DESCRIPTION = (
        "Conditionally scale an image down by its long or short side: only when the "
        "chosen side exceeds max_size (+ tolerance) is the image scaled proportionally; "
        "otherwise the input is passed through bitwise unchanged. Optional MASK is "
        "resized with bilinear filtering, dimensions can be aligned down to a VAE "
        "multiple, and width / height / scaled / info are reported. Unlike Image Scale, "
        "the condition always targets the chosen side; unlike Image Scale (Range), only "
        "one size value is needed and the resampling filter is selectable."
    )
    SEARCH_ALIASES = [
        "conditional resize", "resize if larger", "shrink to max", "long side",
        "short side", "条件缩放", "只缩不放", "长边缩放", "短边缩放", "mask", "qg",
    ]

    @classmethod
    def define_schema(cls):
        return io.Schema(
            node_id="QG_ConditionalResize",
            display_name="Conditional Resize (Shrink Only)",
            category=cls.CATEGORY,
            description=cls.DESCRIPTION,
            search_aliases=cls.SEARCH_ALIASES,
            inputs=[
                io.Image.Input("image", tooltip="Input image [B,H,W,C]; passed through unchanged when within the limit."),
                io.Combo.Input("edge", options=list(EDGES), default="long_side",
                               tooltip="Which side to compare against the limit and use as the scaling basis."),
                io.Int.Input("max_size", default=1024, min=1, max=16384, step=1,
                             tooltip="Dimension limit in pixels for the chosen side; only larger images are scaled."),
                io.Combo.Input("upscale_method", options=list(METHODS), default="lanczos",
                               tooltip="Resampling filter (same backend as ComfyUI ImageScale); area is recommended for >2x downscale."),
                io.Combo.Input("align_to", options=list(ALIGNS), default="1",
                               tooltip="Align output dimensions down to a multiple of 1/8/16/32/64 for VAE requirements."),
                io.Int.Input("tolerance", default=0, min=0, max=16, step=1,
                             tooltip="Tolerance in pixels: overflow within this value passes through unscaled; 0 is strict."),
                io.Mask.Input("mask", optional=True,
                              tooltip="Optional MASK [B,H,W], resized with bilinear filtering; all-black placeholder if omitted."),
            ],
            outputs=[
                io.Image.Output("image", tooltip="Resized or unchanged image."),
                io.Mask.Output("mask", tooltip="MASK resized to match the image; all-black placeholder if no mask was connected."),
                io.Int.Output("width", tooltip="Output image width in pixels."),
                io.Int.Output("height", tooltip="Output image height in pixels."),
                io.Boolean.Output("scaled", tooltip="Whether scaling actually occurred."),
                io.String.Output("info", tooltip="Source size, measured side, limit, target size and ratio."),
            ],
        )

    @classmethod
    def execute(cls, image, edge="long_side", max_size=1024, upscale_method="lanczos",
                align_to="1", tolerance=0, mask=None):
        edge = coerce("QG_ConditionalResize", "edge", edge) or "long_side"
        if edge not in EDGES:
            raise ValueError("QG_ConditionalResize: edge 必须是 %s" % ("/".join(EDGES),))
        edge_zh = EDGE_ZH[edge]
        if upscale_method not in METHODS:
            raise ValueError("QG_ConditionalResize: 未知重采样方法 %r" % (upscale_method,))
        align = int(align_to)
        if align not in tuple(int(a) for a in ALIGNS):
            raise ValueError("QG_ConditionalResize: align_to 必须是 %s" % ("/".join(ALIGNS),))
        limit = int(max_size)
        if limit < 1:
            raise ValueError("QG_ConditionalResize: max_size 必须 >= 1")
        tol = int(tolerance)
        if tol < 0:
            raise ValueError("QG_ConditionalResize: tolerance 必须 >= 0")

        src = as_bhwc(image)
        b, h, w, c = src.shape
        long_side, short_side = max(w, h), min(w, h)
        basis = long_side if edge == "long_side" else short_side

        mask_in = as_bhw(mask) if mask is not None else None
        if mask_in is not None:
            if (mask_in.shape[1], mask_in.shape[2]) != (h, w):
                raise ValueError("QG_ConditionalResize: MASK 尺寸 %dx%d 与 IMAGE %dx%d 不一致"
                                 % (mask_in.shape[2], mask_in.shape[1], w, h))
            if mask_in.shape[0] == 1 and b > 1:
                mask_in = mask_in.expand(b, -1, -1)
            elif mask_in.shape[0] != b:
                raise ValueError("QG_ConditionalResize: MASK 批量 %d 与 IMAGE 批量 %d 不一致"
                                 % (mask_in.shape[0], b))

        def _empty_mask(mh, mw):
            return torch.zeros((b, mh, mw), dtype=src.dtype, device=src.device)

        tail = []
        if tol > 0:
            tail.append("容差 %d" % tol)
        if align > 1:
            tail.append("对齐 %d 的倍数（向下）" % align)
        tail.append("MASK 同步" if mask_in is not None else "无 MASK 输入")
        suffix = "，%s" % "，".join(tail)

        if basis <= limit + tol:
            mask_out = mask_in.clamp(0.0, 1.0) if mask_in is not None else _empty_mask(h, w)
            if basis <= limit:
                reason = "%s %d <= 上限 %d（原图 %dx%d）→ 原样输出，未缩放" % (edge_zh, basis, limit, w, h)
            else:
                reason = ("%s %d 超出上限 %d 但在容差 %d 内（原图 %dx%d）→ 原样输出，未缩放"
                          % (edge_zh, basis, limit, tol, w, h))
            return io.NodeOutput(src, mask_out, w, h, False, reason + suffix)

        scale = limit / float(basis)
        tw = _align_down(int(round(w * scale)), align, w)
        th = _align_down(int(round(h * scale)), align, h)
        samples = src.movedim(-1, 1)
        out = comfy.utils.common_upscale(
            samples, tw, th, upscale_method, "disabled"
        )
        # comfy 的 lanczos 在单通道时会 squeeze 掉通道维，补回 [B,1,H,W]
        if out.dim() == 3:
            out = out.unsqueeze(1)
        out = out.movedim(1, -1).clamp(0.0, 1.0)
        mask_out = resize_mask(mask_in, th, tw).clamp(0.0, 1.0) if mask_in is not None else _empty_mask(th, tw)
        info = ("%s %d > 上限 %d（原图 %dx%d）→ 等比缩放至 %dx%d，比例 %.4f，滤镜 %s%s"
                % (edge_zh, basis, limit, w, h, tw, th, scale, upscale_method, suffix))
        return io.NodeOutput(out, mask_out, tw, th, True, info)


NODE_CLASS_MAPPINGS = {"QG_ConditionalResize": QGConditionalResize}
NODE_DISPLAY_NAME_MAPPINGS = {"QG_ConditionalResize": "Conditional Resize (Shrink Only)"}

__all__ = ["NODE_CLASS_MAPPINGS", "NODE_DISPLAY_NAME_MAPPINGS"]
