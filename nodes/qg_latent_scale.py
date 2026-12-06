# -*- coding: utf-8 -*-
"""QG_LatentScale - resize a LATENT without decoding it to pixels.

Self-written for ComfyUI-QG-tools (2026-12-06). The gap it fills: the package
could create an empty latent and read a latent's size, but had no way to change
that size. Scaling in latent space keeps the noise layout intact, which matters
when a workflow reuses a seed.

The tensor work goes through ``comfy.utils.common_upscale`` so 4-D image
latents and 5-D video latents follow the core's own reshape rules. Every other
key in the latent dict (for example ``downscale_ratio_spacial``) is copied
through untouched - only ``samples`` is replaced.

Sizes shown in the UI are pixel sizes; internally they are divided by the
latent's downscale ratio (8 for SD1.5/SDXL) and rounded to whole latent cells.
"""

from __future__ import annotations

import comfy.utils
import torch

from comfy_api.latest import io

MODES = ["scale_by", "width_height", "long_side"]
METHODS = ["bilinear", "nearest", "bicubic", "area", "bislerp", "lanczos"]
MAX_PIXELS = 16384


def _ratio(latent):
    value = latent.get("downscale_ratio_spacial", 8)
    try:
        value = int(value)
    except (TypeError, ValueError):
        value = 8
    return value if value > 0 else 8


def _samples(latent):
    if not isinstance(latent, dict) or "samples" not in latent:
        raise ValueError("Latent Scale: expected a LATENT containing 'samples'")
    s = latent["samples"]
    if not isinstance(s, torch.Tensor) or s.ndim < 4:
        raise ValueError("Latent Scale: samples must be a tensor with at least 4 dimensions")
    return s


def compute_target(latent, mode, scale_by=1.5, width=0, height=0,
                   long_side=1024, align_latent=1):
    """Return ``(latent_w, latent_h, ratio)`` for the requested sizing mode."""
    s = _samples(latent)
    ratio = _ratio(latent)
    src_w, src_h = int(s.shape[-1]), int(s.shape[-2])

    if mode == "scale_by":
        factor = float(scale_by)
        if not 0.01 <= factor <= 16.0:
            raise ValueError("Latent Scale: scale_by must be between 0.01 and 16, got %r" % (scale_by,))
        tw, th = src_w * factor, src_h * factor
    elif mode == "width_height":
        if int(width) <= 0 or int(height) <= 0:
            raise ValueError("Latent Scale: width and height must both be positive in width_height mode")
        tw, th = int(width) / ratio, int(height) / ratio
    elif mode == "long_side":
        side = int(long_side)
        if side <= 0:
            raise ValueError("Latent Scale: long_side must be positive")
        factor = side / (ratio * max(src_w, src_h))
        tw, th = src_w * factor, src_h * factor
    else:
        raise ValueError("Latent Scale: unknown mode %r" % (mode,))

    step = max(1, int(align_latent))
    tw = max(step, int(round(tw)) // step * step)
    th = max(step, int(round(th)) // step * step)
    if tw * ratio > MAX_PIXELS or th * ratio > MAX_PIXELS:
        raise ValueError("Latent Scale: output exceeds the %d pixel limit" % MAX_PIXELS)
    return tw, th, ratio


def scale_latent(latent, mode="scale_by", scale_by=1.5, width=0, height=0,
                 long_side=1024, upscale_method="bilinear", align_latent=1):
    """Return ``(new_latent, pixel_width, pixel_height)``."""
    tw, th, ratio = compute_target(latent, mode, scale_by, width, height,
                                   long_side, align_latent)
    s = _samples(latent)
    if upscale_method not in METHODS:
        raise ValueError("Latent Scale: unknown upscale method %r" % (upscale_method,))
    if (int(s.shape[-1]), int(s.shape[-2])) == (tw, th):
        resized = s
    else:
        resized = comfy.utils.common_upscale(s, tw, th, upscale_method, "disabled")
    out = dict(latent)
    out["samples"] = resized
    return out, tw * ratio, th * ratio


class QGLatentScale(io.ComfyNode):
    """Resize a latent by factor, target pixel size, or long edge."""

    CATEGORY = "QG-tools/Latent"
    DESCRIPTION = (
        "Scale a LATENT without decoding it to pixels, so the noise layout and "
        "seed stay meaningful. Choose a multiplication factor, an explicit "
        "pixel size, or a long-edge target. Pixel sizes are converted to latent "
        "cells automatically; other latent metadata is preserved."
    )
    SEARCH_ALIASES = [
        "latent scale", "latent upscale", "latent resize", "upscale latent",
        "缩放 latent", "潜空间缩放", "放大潜变量", "qg",
    ]

    @classmethod
    def define_schema(cls):
        return io.Schema(
            node_id="QG_LatentScale",
            display_name="Latent Scale",
            category=cls.CATEGORY,
            description=cls.DESCRIPTION,
            search_aliases=cls.SEARCH_ALIASES,
            inputs=[
                io.Latent.Input("latent", tooltip="The latent to resize."),
                io.Combo.Input(
                    "mode", options=MODES, default="scale_by",
                    tooltip="scale_by multiplies both edges; width_height sets exact pixels; long_side keeps the aspect ratio.",
                ),
                io.Float.Input(
                    "scale_by", default=1.5, min=0.01, max=16.0, step=0.01,
                    tooltip="Only used in scale_by mode. 2 doubles both latent edges.",
                ),
                io.Int.Input(
                    "width", default=0, min=0, max=MAX_PIXELS, step=8,
                    tooltip="Only used in width_height mode, in pixels. 0 is invalid in that mode.",
                ),
                io.Int.Input(
                    "height", default=0, min=0, max=MAX_PIXELS, step=8,
                    tooltip="Only used in width_height mode, in pixels. 0 is invalid in that mode.",
                ),
                io.Int.Input(
                    "long_side", default=1024, min=64, max=MAX_PIXELS, step=8,
                    tooltip="Only used in long_side mode: the longer pixel edge after scaling.",
                ),
                io.Combo.Input(
                    "upscale_method", options=METHODS, default="bilinear",
                    tooltip="Interpolation used by the core upscale helper. bislerp and lanczos are smoother but slower.",
                ),
                io.Int.Input(
                    "align_latent", default=1, min=1, max=64, step=1,
                    tooltip="Round latent dimensions to a multiple of this many latent cells. 1 keeps the exact rounded size.",
                ),
            ],
            outputs=[
                io.Latent.Output("latent", tooltip="The resized latent, with its other metadata unchanged."),
                io.Int.Output("width", tooltip="Resulting width in pixels."),
                io.Int.Output("height", tooltip="Resulting height in pixels."),
            ],
        )

    @classmethod
    def execute(cls, latent, mode="scale_by", scale_by=1.5, width=0, height=0,
                long_side=1024, upscale_method="bilinear", align_latent=1):
        out, pw, ph = scale_latent(latent, mode, scale_by, width, height,
                                   long_side, upscale_method, align_latent)
        return io.NodeOutput(out, pw, ph)


NODE_CLASS_MAPPINGS = {"QG_LatentScale": QGLatentScale}
NODE_DISPLAY_NAME_MAPPINGS = {"QG_LatentScale": "Latent Scale"}

__all__ = ["NODE_CLASS_MAPPINGS", "NODE_DISPLAY_NAME_MAPPINGS"]
