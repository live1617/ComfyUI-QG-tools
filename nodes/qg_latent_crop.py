# -*- coding: utf-8 -*-
"""QG_LatentCrop - cut a region out of a LATENT in pixel or normalized coords.

Self-written for ComfyUI-QG-tools (2026-12-06). The package could crop images
and masks but not latents; this fills that half of the chain. Cropping in
latent space avoids a decode / re-encode round trip that would otherwise change
the noise the sampler sees.

Inputs are pixel sizes by default (converted to latent cells with the latent's
``downscale_ratio_spacial``), or 0..1 fractions with ``normalized`` mode.
Out-of-range regions either clamp to the source or pad with zeros; padding is
useful when compositing a latent onto a fixed canvas afterwards.

Only ``samples`` is replaced; every other key of the latent dict is preserved.
"""

from __future__ import annotations

import torch

from comfy_api.latest import io

COORD_MODES = ["pixels", "normalized"]
BOUNDS_MODES = ["clamp", "pad_black"]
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
        raise ValueError("Latent Crop: expected a LATENT containing 'samples'")
    s = latent["samples"]
    if not isinstance(s, torch.Tensor) or s.ndim < 4:
        raise ValueError("Latent Crop: samples must be a tensor with at least 4 dimensions")
    return s


def crop_latent(latent, x=0.0, y=0.0, width=512.0, height=512.0,
                coordinate_mode="pixels", out_of_bounds="clamp", align_latent=1):
    """Return ``(new_latent, pixel_width, pixel_height)``."""
    s = _samples(latent)
    ratio = _ratio(latent)
    src_w, src_h = int(s.shape[-1]), int(s.shape[-2])

    if coordinate_mode == "pixels":
        if float(width) <= 0.0 or float(height) <= 0.0:
            raise ValueError("Latent Crop: width and height must be positive in pixels mode")
        lx, ly = int(round(float(x) / ratio)), int(round(float(y) / ratio))
        lw = int(round(float(width) / ratio))
        lh = int(round(float(height) / ratio))
    elif coordinate_mode == "normalized":
        if not (0.0 <= float(x) <= 1.0 and 0.0 <= float(y) <= 1.0):
            raise ValueError("Latent Crop: normalized x and y must be between 0 and 1")
        if not (0.0 < float(width) <= 1.0 and 0.0 < float(height) <= 1.0):
            raise ValueError("Latent Crop: normalized width and height must be between 0 and 1 (exclusive on the low end)")
        lx, ly = int(round(float(x) * src_w)), int(round(float(y) * src_h))
        lw = int(round(float(width) * src_w))
        lh = int(round(float(height) * src_h))
    else:
        raise ValueError("Latent Crop: unknown coordinate mode %r" % (coordinate_mode,))

    step = max(1, int(align_latent))
    lw = max(step, lw // step * step)
    lh = max(step, lh // step * step)
    if lw * ratio > MAX_PIXELS or lh * ratio > MAX_PIXELS:
        raise ValueError("Latent Crop: crop exceeds the %d pixel limit" % MAX_PIXELS)

    if out_of_bounds == "clamp":
        x0 = max(0, min(lx, src_w - 1))
        y0 = max(0, min(ly, src_h - 1))
        x1 = max(x0 + 1, min(lx + lw, src_w))
        y1 = max(y0 + 1, min(ly + lh, src_h))
        cropped = s[..., y0:y1, x0:x1]
    elif out_of_bounds == "pad_black":
        out = s.new_zeros(s.shape[:-2] + (lh, lw))
        sx0, sy0 = max(0, lx), max(0, ly)
        sx1, sy1 = min(src_w, lx + lw), min(src_h, ly + lh)
        if sx1 > sx0 and sy1 > sy0:
            dx0, dy0 = sx0 - lx, sy0 - ly
            out[..., dy0:dy0 + (sy1 - sy0), dx0:dx0 + (sx1 - sx0)] = s[..., sy0:sy1, sx0:sx1]
        cropped = out
    else:
        raise ValueError("Latent Crop: unknown out-of-bounds mode %r" % (out_of_bounds,))

    result = dict(latent)
    result["samples"] = cropped
    return result, int(cropped.shape[-1]) * ratio, int(cropped.shape[-2]) * ratio


class QGLatentCrop(io.ComfyNode):
    """Crop a latent by pixel coordinates or normalized fractions."""

    CATEGORY = "QG-tools/Latent"
    DESCRIPTION = (
        "Crop a region from a LATENT without decoding it to pixels. Coordinates "
        "may be pixels (converted to latent cells automatically) or 0..1 "
        "fractions of the source. Regions outside the source either clamp to it "
        "or pad with black, and all other latent metadata is preserved."
    )
    SEARCH_ALIASES = [
        "latent crop", "crop latent", "latent slice", "裁剪 latent",
        "潜空间裁剪", "裁剪潜变量", "qg",
    ]

    @classmethod
    def define_schema(cls):
        return io.Schema(
            node_id="QG_LatentCrop",
            display_name="Latent Crop",
            category=cls.CATEGORY,
            description=cls.DESCRIPTION,
            search_aliases=cls.SEARCH_ALIASES,
            inputs=[
                io.Latent.Input("latent", tooltip="The latent to crop."),
                io.Float.Input("x", default=0.0, min=-MAX_PIXELS, max=MAX_PIXELS, step=8,
                               tooltip="Left edge: pixels in pixels mode, 0..1 fraction in normalized mode."),
                io.Float.Input("y", default=0.0, min=-MAX_PIXELS, max=MAX_PIXELS, step=8,
                               tooltip="Top edge: pixels in pixels mode, 0..1 fraction in normalized mode."),
                io.Float.Input("width", default=512.0, min=0.0, max=MAX_PIXELS, step=8,
                               tooltip="Crop width: pixels in pixels mode, 0..1 fraction in normalized mode (0 is invalid in both)."),
                io.Float.Input("height", default=512.0, min=0.0, max=MAX_PIXELS, step=8,
                               tooltip="Crop height: pixels in pixels mode, 0..1 fraction in normalized mode (0 is invalid in both)."),
                io.Combo.Input("coordinate_mode", options=COORD_MODES, default="pixels",
                               tooltip="pixels reads x/y/width/height as pixels; normalized reads them as fractions of the source."),
                io.Combo.Input("out_of_bounds", options=BOUNDS_MODES, default="clamp",
                               tooltip="clamp keeps whatever overlaps the source; pad_black fills the rest with zeros."),
                io.Int.Input("align_latent", default=1, min=1, max=64, step=1,
                             tooltip="Round the crop size to a multiple of this many latent cells."),
            ],
            outputs=[
                io.Latent.Output("latent", tooltip="The cropped latent, with its other metadata unchanged."),
                io.Int.Output("width", tooltip="Resulting width in pixels."),
                io.Int.Output("height", tooltip="Resulting height in pixels."),
            ],
        )

    @classmethod
    def execute(cls, latent, x=0.0, y=0.0, width=512.0, height=512.0,
                coordinate_mode="pixels", out_of_bounds="clamp", align_latent=1):
        out, pw, ph = crop_latent(latent, x, y, width, height,
                                  coordinate_mode, out_of_bounds, align_latent)
        return io.NodeOutput(out, pw, ph)


NODE_CLASS_MAPPINGS = {"QG_LatentCrop": QGLatentCrop}
NODE_DISPLAY_NAME_MAPPINGS = {"QG_LatentCrop": "Latent Crop"}

__all__ = ["NODE_CLASS_MAPPINGS", "NODE_DISPLAY_NAME_MAPPINGS"]
