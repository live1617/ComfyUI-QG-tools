# -*- coding: utf-8 -*-
"""QG_ImageToMask — turn an image into a mask by brightness, channel, alpha or colour.

Self-written for ComfyUI-QG-tools (2026-12-06). This closes the missing half of
the mask pipeline: before it, a mask could only come from a detector or from
another mask, and there was no way to build one from a picture (a white shape
on black, a logo's alpha, a saturated red object).

Sources:
  * ``luminance``   - Rec.709 luma, the usual "bright areas become the mask";
  * ``red/green/blue`` - one channel on its own;
  * ``max_channel`` - the brightest channel per pixel, good for saturated shapes
    that are dark in luma (pure blue text, for instance);
  * ``alpha``       - the image's own alpha; an image without one yields an
    all-white mask, which is stated in the tooltip rather than silently zero;
  * ``color_range`` - distance to a target colour, with ``tolerance`` as the
    radius and a linear falloff, so a soft matte comes out of a flat backdrop.

``threshold`` plus ``softness`` give a hard or a soft cut for every source
except ``color_range``, which is driven by ``tolerance`` alone.
"""

from __future__ import annotations

import torch

from comfy_api.latest import io

from ._qg_mask_helpers import blur_mask
from ._qg_tensor_helpers import as_image_batch

SOURCES = ["luminance", "red", "green", "blue", "max_channel", "alpha", "color_range"]

_LUMA = (0.2126, 0.7152, 0.0722)


def _parse_hex(text):
    """'#RRGGBB' / '#RGB' -> (r, g, b) in 0..1, raising on anything else.

    Deliberately strict: a typo in the key colour would otherwise fall back to
    grey and quietly matte the wrong pixels, which is much harder to notice
    than an error message.
    """
    raw = str(text).strip()
    if raw.startswith("#"):
        raw = raw[1:]
    if len(raw) == 3:
        raw = "".join(ch * 2 for ch in raw)
    if len(raw) != 6:
        raise ValueError("Image To Mask: color must be #RRGGBB or #RGB, got %r" % (text,))
    try:
        value = int(raw, 16)
    except ValueError:
        raise ValueError("Image To Mask: color %r is not hexadecimal" % (text,))
    return ((value >> 16) & 0xFF) / 255.0, ((value >> 8) & 0xFF) / 255.0, (value & 0xFF) / 255.0


def _three_channels(image):
    """[B,H,W,C] -> [B,H,W,3] float; 1/2 channels are promoted by repeating."""
    channels = int(image.shape[-1])
    if channels >= 3:
        return image[..., :3].to(torch.float32)
    if channels == 0:
        raise ValueError("Image To Mask: the image has no channels")
    return image[..., :1].to(torch.float32).expand(-1, -1, -1, 3)


def _hard_or_soft(values, threshold, softness):
    """Threshold a [B,H,W] map; softness > 0 gives a linear ramp instead of a step."""
    low = float(threshold) - float(softness) * 0.5
    if softness <= 0.0:
        return (values >= float(threshold)).to(torch.float32)
    return ((values - low) / float(softness)).clamp(0.0, 1.0)


def image_to_mask(image, source="luminance", threshold=0.5, softness=0.0,
                  tolerance=0.1, color="#ffffff", invert=False, blur=0.0):
    """Return ``(mask, source)`` for an IMAGE tensor."""
    img, _ = as_image_batch(image, "Image To Mask: image")
    img = img.to(torch.float32)
    mode = str(source)
    if mode not in SOURCES:
        raise ValueError("Image To Mask: unknown source %r; expected one of %s"
                         % (source, ", ".join(SOURCES)))
    if not 0.0 <= float(threshold) <= 1.0:
        raise ValueError("Image To Mask: threshold must be between 0 and 1")
    if float(softness) < 0.0:
        raise ValueError("Image To Mask: softness cannot be negative")
    if not 0.0 <= float(tolerance) <= 1.0:
        raise ValueError("Image To Mask: tolerance must be between 0 and 1")
    if float(blur) < 0.0:
        raise ValueError("Image To Mask: blur cannot be negative")

    channels = int(img.shape[-1])
    if mode == "alpha":
        if channels >= 4:
            mask = img[..., 3].clamp(0.0, 1.0)
        else:
            # No alpha: "everything is opaque" is the honest answer, and it keeps
            # an unmodified picture from turning into an empty mask.
            mask = torch.ones(img.shape[0], img.shape[1], img.shape[2],
                              dtype=torch.float32, device=img.device)
    elif mode == "color_range":
        rgb = _three_channels(img).clamp(0.0, 1.0)
        r, g, b = _parse_hex(color)
        target = torch.tensor([r, g, b], dtype=torch.float32, device=rgb.device)
        # Normalised Euclidean distance so the 0..1 tolerance means the same
        # thing whatever the colour depth of the source.
        dist = ((rgb - target) ** 2).sum(dim=-1).clamp_min(0.0).sqrt() / (3.0 ** 0.5)
        if float(tolerance) <= 0.0:
            mask = (dist <= 1e-6).to(torch.float32)
        else:
            mask = (1.0 - dist / float(tolerance)).clamp(0.0, 1.0)
    elif mode == "max_channel":
        rgb = _three_channels(img).clamp(0.0, 1.0)
        mask = _hard_or_soft(rgb.max(dim=-1).values, threshold, softness)
    elif mode in ("red", "green", "blue"):
        rgb = _three_channels(img).clamp(0.0, 1.0)
        index = {"red": 0, "green": 1, "blue": 2}[mode]
        mask = _hard_or_soft(rgb[..., index], threshold, softness)
    else:  # luminance
        if channels == 1:
            luma = img[..., 0].clamp(0.0, 1.0)
        else:
            rgb = _three_channels(img).clamp(0.0, 1.0)
            luma = (rgb[..., 0] * _LUMA[0] + rgb[..., 1] * _LUMA[1]
                    + rgb[..., 2] * _LUMA[2])
        mask = _hard_or_soft(luma, threshold, softness)

    mask = mask.clamp(0.0, 1.0)
    if invert:
        mask = 1.0 - mask
    if float(blur) > 0.0:
        mask = blur_mask(mask, float(blur)).clamp(0.0, 1.0)
    return mask, mode


class QGImageToMask(io.ComfyNode):
    """Build a mask from an image's brightness, a channel, its alpha or a colour."""

    CATEGORY = "QG-tools/Mask"
    DESCRIPTION = (
        "Build a mask from an image: luminance, one of R/G/B, the brightest "
        "channel, the image's own alpha, or the distance to a target colour. "
        "Threshold plus softness give a hard or feathered cut (colour range uses "
        "tolerance instead). Optional invert and blur. The output keeps the "
        "image's frame count."
    )
    SEARCH_ALIASES = [
        "image to mask", "luminance mask", "alpha mask", "color range", "chroma key",
        "图像转遮罩", "亮度遮罩", "通道遮罩", "抠图", "色差", "qg",
    ]

    @classmethod
    def define_schema(cls):
        return io.Schema(
            node_id="QG_ImageToMask",
            display_name="Image To Mask",
            category=cls.CATEGORY,
            description=cls.DESCRIPTION,
            search_aliases=cls.SEARCH_ALIASES,
            inputs=[
                io.Image.Input(
                    "image",
                    tooltip="The picture to read the mask from. Batch frames are handled one by one.",
                ),
                io.Combo.Input(
                    "source", options=SOURCES, default="luminance",
                    tooltip=(
                        "Where the mask comes from. luminance is Rec.709 luma; "
                        "max_channel takes the brightest channel per pixel; alpha "
                        "yields all white when the image has no alpha channel; "
                        "color_range measures distance to the colour below."
                    ),
                ),
                io.Float.Input(
                    "threshold", default=0.5, min=0.0, max=1.0, step=0.01,
                    tooltip=(
                        "Cut point for luminance / channel sources: values at or "
                        "above it become white. Ignored by color_range and alpha."
                    ),
                ),
                io.Float.Input(
                    "softness", default=0.0, min=0.0, max=1.0, step=0.01,
                    tooltip=(
                        "Width of the ramp around the threshold. 0 is a hard cut; "
                        "larger values feather the edge. Ignored by color_range."
                    ),
                ),
                io.Float.Input(
                    "tolerance", default=0.1, min=0.0, max=1.0, step=0.01,
                    tooltip=(
                        "color_range only: how far a pixel may sit from the target "
                        "colour and still be white. 0 matches the exact colour."
                    ),
                ),
                io.String.Input(
                    "color", default="#ffffff",
                    tooltip="color_range only: the target colour as #RRGGBB.",
                ),
                io.Boolean.Input(
                    "invert", default=False,
                    tooltip="Swap white and black after the cut, before the blur.",
                ),
                io.Float.Input(
                    "blur", default=0.0, min=0.0, max=64.0, step=0.1,
                    tooltip="Gaussian feather radius in pixels. 0 leaves the edge as cut.",
                ),
            ],
            outputs=[
                io.Mask.Output("mask", tooltip="The generated mask, one frame per image frame."),
            ],
        )

    @classmethod
    def execute(cls, image, source="luminance", threshold=0.5, softness=0.0,
                tolerance=0.1, color="#ffffff", invert=False, blur=0.0):
        mask, _ = image_to_mask(image, source, threshold, softness,
                                tolerance, color, invert, blur)
        return io.NodeOutput(mask)


NODE_CLASS_MAPPINGS = {"QG_ImageToMask": QGImageToMask}
NODE_DISPLAY_NAME_MAPPINGS = {"QG_ImageToMask": "Image To Mask"}

__all__ = ["NODE_CLASS_MAPPINGS", "NODE_DISPLAY_NAME_MAPPINGS"]
