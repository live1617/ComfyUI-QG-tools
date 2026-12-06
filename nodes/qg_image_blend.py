# -*- coding: utf-8 -*-
"""QG_ImageBlend — per-pixel blend of two images, optionally limited by a mask.

Self-written for ComfyUI-QG-tools (2026-12-06). Image Merge Mask already blends,
but only as part of a masked composite and with six modes; this node is the
plain two-layer blend that compositing, texture overlay and colour grading need.

Behaviour worth knowing:
  * size mismatch is resolved by resizing one side (default: the foreground),
    because the common case is a texture or logo at a different resolution;
  * a single-frame input repeats across the batch and a longer one is truncated,
    matching the package-wide convention;
  * the result is always three channels -- an input alpha is not propagated, use
    Set Alpha afterwards when transparency matters.
"""

from __future__ import annotations

import torch

from comfy_api.latest import io

from ._qg_blend_helpers import BLEND_MODES, blend
from ._qg_mask_crop_helpers import resize_image
from ._qg_tensor_helpers import as_image_batch, as_mask_batch

SIZE_MODES = ["resize_foreground", "resize_background", "error"]


def _rgb(image, label):
    img, _ = as_image_batch(image, "Image Blend: " + label)
    img = img.to(torch.float32)
    channels = int(img.shape[-1])
    if channels >= 3:
        return img[..., :3]
    if channels == 0:
        raise ValueError("Image Blend: %s has no channels" % label)
    return img[..., :1].expand(-1, -1, -1, 3)


def _fit_frames(tensor, batch, label):
    if tensor.shape[0] == batch:
        return tensor
    if tensor.shape[0] == 1:
        return tensor.expand(batch, -1, -1, -1)
    if tensor.shape[0] > batch:
        return tensor[:batch]
    reps = (batch + tensor.shape[0] - 1) // tensor.shape[0]
    return tensor.repeat(reps, 1, 1, 1)[:batch]


def blend_images(background, foreground, blend_mode="normal", opacity=1.0,
                 mask=None, size_mode="resize_foreground"):
    """Return ``(image, blend_mode)`` for two IMAGE tensors."""
    mode = str(blend_mode)
    if mode not in BLEND_MODES:
        raise ValueError("Image Blend: unknown blend_mode %r; expected one of %s"
                         % (blend_mode, ", ".join(BLEND_MODES)))
    strength = float(opacity)
    if not 0.0 <= strength <= 1.0:
        raise ValueError("Image Blend: opacity must be between 0 and 1, got %r" % (opacity,))
    policy = str(size_mode)
    if policy not in SIZE_MODES:
        raise ValueError("Image Blend: unknown size_mode %r; expected one of %s"
                         % (size_mode, ", ".join(SIZE_MODES)))

    bg = _rgb(background, "background")
    fg = _rgb(foreground, "foreground")
    batch, height, width = bg.shape[0], bg.shape[1], bg.shape[2]

    if tuple(fg.shape[1:3]) != (height, width):
        if policy == "error":
            raise ValueError(
                "Image Blend: the foreground is %dx%d but the background is %dx%d; "
                "resize one of them or set Size Match to a resize option."
                % (fg.shape[2], fg.shape[1], width, height))
        if policy == "resize_foreground":
            fg = resize_image(fg, height, width)
        else:
            fg_height, fg_width = int(fg.shape[1]), int(fg.shape[2])
            bg = resize_image(bg, fg_height, fg_width)
            height, width = fg_height, fg_width

    fg = _fit_frames(fg, batch, "foreground")
    bg = _fit_frames(bg, batch, "background")

    if mask is not None:
        alpha = as_mask_batch(mask, "Image Blend: mask").to(torch.float32).clamp(0.0, 1.0)
        if tuple(alpha.shape[1:]) != (height, width):
            raise ValueError(
                "Image Blend: the mask is %dx%d but the image is %dx%d; "
                "resize the mask first." % (alpha.shape[2], alpha.shape[1], width, height))
        alpha = _fit_frames(alpha, batch, "mask")
    else:
        alpha = torch.ones(batch, height, width, dtype=torch.float32, device=bg.device)

    weight = (alpha * strength).unsqueeze(-1)
    blended = blend(bg, fg, mode).clamp(0.0, 1.0)
    out = (bg * (1.0 - weight) + blended * weight).clamp(0.0, 1.0)
    return out, mode


class QGImageBlend(io.ComfyNode):
    """Blend two images pixel by pixel."""

    CATEGORY = "QG-tools/Image"
    DESCRIPTION = (
        "Blend two images pixel by pixel: normal, multiply, screen, overlay, "
        "soft light, hard light, darken, lighten, difference, add or subtract. "
        "Opacity scales the effect and an optional mask limits it to an area. "
        "Size mismatch is resolved by resizing the foreground (or the background) "
        "or by raising an error. Output is three channels."
    )
    SEARCH_ALIASES = [
        "blend", "blend modes", "multiply", "screen", "overlay", "soft light",
        "composite", "mix", "混合", "混合模式", "正片叠底", "滤色", "叠加", "qg",
    ]

    @classmethod
    def define_schema(cls):
        return io.Schema(
            node_id="QG_ImageBlend",
            display_name="Image Blend",
            category=cls.CATEGORY,
            description=cls.DESCRIPTION,
            search_aliases=cls.SEARCH_ALIASES,
            inputs=[
                io.Image.Input("background", tooltip="The bottom layer."),
                io.Image.Input("foreground", tooltip="The top layer that gets blended in."),
                io.Combo.Input(
                    "blend_mode", options=list(BLEND_MODES), default="normal",
                    tooltip=(
                        "normal replaces, multiply darkens, screen lightens, overlay "
                        "and the light modes add contrast, difference shows the gap, "
                        "add and subtract work on raw values."
                    ),
                ),
                io.Float.Input(
                    "opacity", default=1.0, min=0.0, max=1.0, step=0.01,
                    tooltip="How much of the blended result to keep. 0 returns the background.",
                ),
                io.Mask.Input(
                    "mask", optional=True,
                    tooltip=(
                        "Optional. The blend only applies where the mask is white; "
                        "one mask frame covers the whole batch."
                    ),
                ),
                io.Combo.Input(
                    "size_mode", options=SIZE_MODES, default="resize_foreground",
                    tooltip=(
                        "What to do when the two images differ in size: resize the "
                        "foreground, resize the background, or stop with an error."
                    ),
                ),
            ],
            outputs=[
                io.Image.Output("image", tooltip="The blended image, three channels."),
            ],
        )

    @classmethod
    def execute(cls, background, foreground, blend_mode="normal", opacity=1.0,
                mask=None, size_mode="resize_foreground"):
        out, _ = blend_images(background, foreground, blend_mode, opacity, mask, size_mode)
        return io.NodeOutput(out)


NODE_CLASS_MAPPINGS = {"QG_ImageBlend": QGImageBlend}
NODE_DISPLAY_NAME_MAPPINGS = {"QG_ImageBlend": "Image Blend"}

__all__ = ["NODE_CLASS_MAPPINGS", "NODE_DISPLAY_NAME_MAPPINGS"]
