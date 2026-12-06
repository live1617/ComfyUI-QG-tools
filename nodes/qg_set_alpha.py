# -*- coding: utf-8 -*-
"""QG_SetAlpha — write a chosen alpha into an image, optionally only inside a mask.

Self-written for ComfyUI-QG-tools (2026-12-06). The shape of the request —
"set a constant alpha on the whole picture, or only where a mask says so" —
is a common image-editor operation; the implementation below is original and
uses only torch / ComfyUI's V3 node API.

Two input behaviours:
  * no mask connected: every pixel gets ``alpha``;
  * mask connected: each pixel gets ``mask * alpha + (1 - mask) * outside_alpha``,
    so a partly transparent mask gives a partly transparent result rather than
    a hard cut. Mask values are clamped to 0..1 and its batch is matched to the
    image (a single mask frame repeats across the batch).

The RGB part is always emitted as three channels; anything beyond channel 3
on the input is dropped, and a 1/2-channel input is promoted by repeating the
first channel. The alpha channel is appended, so the result is RGBA.
"""

from __future__ import annotations

import torch

from comfy_api.latest import io


def _image_batch(value, label):
    if not torch.is_tensor(value):
        raise ValueError("Set Alpha: %s must be an IMAGE tensor, got %s"
                         % (label, type(value).__name__))
    if value.ndim == 3:
        return value.unsqueeze(0)
    if value.ndim != 4:
        raise ValueError("Set Alpha: %s needs [H,W,C] or [B,H,W,C], got %dD"
                         % (label, value.ndim))
    return value


def _mask_batch(value, batch, height, width):
    if not torch.is_tensor(value):
        raise ValueError("Set Alpha: mask must be a MASK tensor, got %s"
                         % type(value).__name__)
    m = value
    if m.ndim == 2:
        m = m.unsqueeze(0)
    elif m.ndim == 4:
        m = m[..., 0]
    if m.ndim != 3:
        raise ValueError("Set Alpha: mask needs [H,W] or [B,H,W], got %dD" % m.ndim)
    if m.shape[1:] != (height, width):
        raise ValueError(
            "Set Alpha: mask is %dx%d but the image is %dx%d; resize the mask first."
            % (m.shape[2], m.shape[1], width, height))
    if m.shape[0] == 1 and batch > 1:
        m = m.expand(batch, -1, -1)
    elif m.shape[0] != batch:
        raise ValueError(
            "Set Alpha: mask has %d frames but the image has %d; use one frame or "
            "the same count." % (m.shape[0], batch))
    return m.to(torch.float32).clamp(0.0, 1.0)


def _rgb3(image):
    channels = image.shape[-1]
    if channels == 3:
        return image
    if channels > 3:
        return image[..., :3]
    if channels < 1:
        raise ValueError("Set Alpha: the image has no channels")
    return image[..., :1].expand(-1, -1, -1, 3)


def apply_alpha(image, mask=None, alpha=1.0, outside_alpha=0.0):
    """Return ``(RGBA, alpha_map, alpha_value)`` for an IMAGE / optional MASK."""
    img = _image_batch(image, "image")
    value = float(alpha)
    outside = float(outside_alpha)
    if not 0.0 <= value <= 1.0 or not 0.0 <= outside <= 1.0:
        raise ValueError("Set Alpha: alpha and outside_alpha must be between 0 and 1")

    rgb = _rgb3(img).to(torch.float32)
    batch, height, width = rgb.shape[0], rgb.shape[1], rgb.shape[2]
    if mask is None:
        plane = torch.full((batch, height, width), value, dtype=torch.float32,
                           device=rgb.device)
    else:
        m = _mask_batch(mask, batch, height, width).to(device=rgb.device)
        plane = m * value + (1.0 - m) * outside
    rgba = torch.cat([rgb, plane.unsqueeze(-1)], dim=-1)
    return rgba, plane, value


class QGSetAlpha(io.ComfyNode):
    """Set image alpha globally or inside a mask."""

    CATEGORY = "QG-tools/Image"
    DESCRIPTION = (
        "Write a constant alpha into an image. Without a mask the whole picture "
        "gets that alpha; with a mask, masked pixels get alpha and the rest get "
        "outside_alpha, with partial mask values giving partial transparency. "
        "Outputs the RGBA image, the alpha map as a MASK, and the alpha value."
    )
    SEARCH_ALIASES = [
        "alpha", "opacity", "transparent", "rgba", "set alpha", "mask alpha",
        "透明度", "通道", "遮罩", "qg",
    ]

    @classmethod
    def define_schema(cls):
        return io.Schema(
            node_id="QG_SetAlpha",
            display_name="Set Alpha",
            category=cls.CATEGORY,
            description=cls.DESCRIPTION,
            search_aliases=cls.SEARCH_ALIASES,
            inputs=[
                io.Image.Input("image", tooltip="The picture to write alpha into."),
                io.Mask.Input(
                    "mask", optional=True,
                    tooltip=(
                        "Optional. Inside the mask the image gets Alpha; outside it "
                        "gets Outside Alpha. One mask frame applies to the whole batch."
                    ),
                ),
                io.Float.Input(
                    "alpha", default=1.0, min=0.0, max=1.0, step=0.01,
                    tooltip="Alpha for the whole picture, or inside the mask when wired.",
                ),
                io.Float.Input(
                    "outside_alpha", default=0.0, min=0.0, max=1.0, step=0.01,
                    tooltip="Alpha outside the mask. Ignored when no mask is connected.",
                ),
            ],
            outputs=[
                io.Image.Output("image", tooltip="The image with an alpha channel (RGBA)."),
                io.Mask.Output("mask", tooltip="The alpha channel that was written, as a MASK."),
                io.Float.Output("alpha", tooltip="The Alpha value that was applied."),
            ],
        )

    @classmethod
    def execute(cls, image, mask=None, alpha=1.0, outside_alpha=0.0):
        rgba, plane, value = apply_alpha(image, mask, alpha, outside_alpha)
        return io.NodeOutput(rgba, plane, value)


NODE_CLASS_MAPPINGS = {"QG_SetAlpha": QGSetAlpha}
NODE_DISPLAY_NAME_MAPPINGS = {"QG_SetAlpha": "Set Alpha"}

__all__ = ["NODE_CLASS_MAPPINGS", "NODE_DISPLAY_NAME_MAPPINGS"]
