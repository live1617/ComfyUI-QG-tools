# -*- coding: utf-8 -*-
"""QG_SkinBeauty — photo-style skin retouching implemented with torch only.

Self-written for ComfyUI-QG-tools (2026-12-06). The panel layout (eight
retouch sliders plus a region mask) is a common photo-editor convention;
every algorithm below is an original implementation built from generic
image-processing primitives (frequency separation, colour-space skin
classification, luminance-weighted gains).

Design notes
------------
* A soft skin region is derived from YCbCr chroma rather than a hard RGB rule,
  so that anti-aliased edges and different skin tones fade in gradually.
* When an external MASK is connected the working region is ``skin AND mask``:
  the node never touches pixels the caller did not select, which is what makes
  a face detector's mask useful.
* Each effect is applied in a fixed order at strength ``value / 100`` and is
  always multiplied by the region weight. Blur radii are fixed per effect;
  there is no hidden state, so the same input always gives the same output.
"""

from __future__ import annotations

import torch
import torch.nn.functional as F

from comfy_api.latest import io


def _as_batch(image, label):
    if not torch.is_tensor(image):
        raise ValueError("Skin Beauty: %s must be an IMAGE tensor, got %s"
                         % (label, type(image).__name__))
    if image.ndim == 3:
        return image.unsqueeze(0)
    if image.ndim != 4 or image.shape[-1] < 3:
        raise ValueError("Skin Beauty: %s needs [H,W,C] or [B,H,W,C] with C>=3"
                         % label)
    return image


def _kernel(sigma, device, dtype):
    radius = max(1, int(round(sigma * 3.0)))
    coords = torch.arange(-radius, radius + 1, device=device, dtype=dtype)
    one = torch.exp(-(coords * coords) / (2.0 * sigma * sigma))
    one = one / one.sum()
    return one.view(1, 1, -1, 1), one.view(1, 1, 1, -1)


def _blur(x, sigma):
    """Separable Gaussian on a [B,H,W,C] or [B,H,W] tensor, reflect padding."""
    if sigma <= 0.01:
        return x
    if x.ndim == 3:
        return _blur(x.unsqueeze(-1), sigma).squeeze(-1)
    kx, ky = _kernel(sigma, x.device, x.dtype)
    moved = x.movedim(-1, 1).contiguous()
    channels = moved.shape[1]
    # Depthwise convolution needs one filter per channel.
    kx = kx.repeat(channels, 1, 1, 1)
    ky = ky.repeat(channels, 1, 1, 1)
    pad_x = kx.shape[2] // 2
    pad_y = ky.shape[3] // 2
    # reflect needs padding smaller than the dimension; tiny images fall back
    # to replicate instead of raising.
    px_mode = "reflect" if pad_x < moved.shape[2] else "replicate"
    tmp = F.conv2d(F.pad(moved, (0, 0, pad_x, pad_x), mode=px_mode), kx,
                   groups=channels)
    py_mode = "reflect" if pad_y < tmp.shape[3] else "replicate"
    out = F.conv2d(F.pad(tmp, (pad_y, pad_y, 0, 0), mode=py_mode), ky,
                   groups=channels)
    return out.movedim(1, -1).contiguous()


def _luma(rgb):
    return rgb[..., 0] * 0.299 + rgb[..., 1] * 0.587 + rgb[..., 2] * 0.114


def _skin_region(rgb):
    """Soft YCbCr skin classifier, returns [B,H,W] in 0..1."""
    # YCbCr constants below assume 8-bit RGB. Passing 0..1 values would make
    # every chroma sit near 128 and classify almost anything as skin.
    r, g, b = rgb[..., 0] * 255.0, rgb[..., 1] * 255.0, rgb[..., 2] * 255.0
    y = (0.299 * r + 0.587 * g + 0.114 * b) / 255.0
    cb = 128.0 - 0.168736 * r - 0.331264 * g + 0.5 * b
    cr = 128.0 + 0.5 * r - 0.418688 * g - 0.081312 * b

    def band(v, lo, hi, soft):
        up = torch.sigmoid((v - lo) / soft)
        down = torch.sigmoid((hi - v) / soft)
        return up * down

    region = band(cb, 80.0, 135.0, 4.0) * band(cr, 130.0, 180.0, 4.0)
    region = region * torch.sigmoid((cr - cb - 8.0) / 4.0)
    # Very dark and very bright pixels are usually not skin (eyes, hair,
    # highlights); a soft roll-off keeps the transition gradual.
    region = region * torch.sigmoid((y - 0.06) / 0.03) * torch.sigmoid((0.96 - y) / 0.03)
    return region


def _region(image, mask, feather):
    rgb = image[..., :3].to(torch.float32)
    base = _skin_region(rgb)
    if mask is not None:
        if not torch.is_tensor(mask):
            raise ValueError("Skin Beauty: mask must be a MASK tensor")
        m = mask
        if m.ndim == 2:
            m = m.unsqueeze(0)
        elif m.ndim == 4:
            m = m[..., 0]
        if m.ndim != 3:
            raise ValueError("Skin Beauty: mask needs [H,W] or [B,H,W], got %dD" % m.ndim)
        if m.shape[1:] != rgb.shape[1:3]:
            raise ValueError("Skin Beauty: mask size does not match the image")
        if m.shape[0] == 1 and rgb.shape[0] > 1:
            m = m.expand(rgb.shape[0], -1, -1)
        if m.shape[0] != rgb.shape[0]:
            raise ValueError("Skin Beauty: mask batch does not match the image")
        base = base * m.to(device=rgb.device, dtype=torch.float32).clamp(0.0, 1.0)
    sigma = max(0.0, float(feather)) / 10.0
    if sigma > 0.01:
        base = _blur(base, sigma)
    return base.clamp(0.0, 1.0)


def _strength(value, label):
    v = float(value)
    if not 0.0 <= v <= 100.0:
        raise ValueError("Skin Beauty: %s must be between 0 and 100" % label)
    return v / 100.0


def beauty(image, smooth=0, whiten=0, unify=0, plump=0, blemish=0,
           wrinkle=0, dark_circle=0, clarity=0, feather=20, mask=None):
    """Apply the eight skin effects in order; returns a [B,H,W,C] tensor."""
    src = _as_batch(image, "image")
    weights = _region(src, mask, feather)
    if float(weights.max()) <= 0.0:
        return src.clone()

    out = src[..., :3].to(torch.float32)
    extra = src[..., 3:] if src.shape[-1] > 3 else None
    w = weights.unsqueeze(-1)
    lum = _luma(out).unsqueeze(-1)

    s = _strength(smooth, "smooth")
    if s > 0:
        high = out - _blur(out, 3.0)
        out = out - high * (s * 0.85) * w

    s = _strength(whiten, "whiten")
    if s > 0:
        # Highlight-safe brightening: dark skin gains more than bright skin.
        gain = 1.0 + s * 0.35 * (1.0 - lum)
        out = out * (1.0 + (gain - 1.0) * w)

    s = _strength(unify, "unify")
    if s > 0:
        denom = weights.sum(dim=(1, 2), keepdim=True).clamp_min(1e-4)
        mean = (out * w).sum(dim=(1, 2), keepdim=True) / denom.unsqueeze(-1)
        out = out * (1.0 - s * 0.55 * w) + mean * (s * 0.55 * w)

    s = _strength(plump, "plump")
    if s > 0:
        soft = _blur(out, 8.0)
        mid = torch.sigmoid((0.62 - lum) / 0.12)
        out = out * (1.0 - s * 0.3 * w) + soft * (s * 0.3 * w)
        out = out + (1.0 - lum) * (s * 0.06 * mid * w)

    s = _strength(blemish, "blemish")
    if s > 0:
        small = out - _blur(out, 1.6)
        # Keep only unusually strong local detail (spots / blemishes).
        mask_detail = (small.abs() > 0.045).to(small.dtype)
        out = out - small * mask_detail * (s * 0.9) * w

    s = _strength(wrinkle, "wrinkle")
    if s > 0:
        wide = _blur(out, 12.0)
        shadow = torch.sigmoid((0.55 - lum) / 0.1)
        out = out * (1.0 - s * 0.5 * shadow * w) + wide * (s * 0.5 * shadow * w)

    s = _strength(dark_circle, "dark_circle")
    if s > 0:
        shadow = torch.sigmoid((0.42 - lum) / 0.08)
        out = out + (0.5 - out) * (s * 0.22 * shadow * w)

    s = _strength(clarity, "clarity")
    if s > 0:
        detail = out - _blur(out, 2.0)
        out = out + detail * (s * 0.6) * w

    out = out.clamp(0.0, 1.0)
    if extra is not None:
        out = torch.cat([out, extra], dim=-1)
    return out


class QGSkinBeauty(io.ComfyNode):
    """Skin retouching with a soft, maskable skin region."""

    CATEGORY = "QG-tools/Image"
    DESCRIPTION = (
        "Eight photo-style skin controls in one node: smooth, whiten, unify, "
        "plump, blemish, wrinkle, dark circle and clarity. A soft skin region "
        "is detected automatically so untouched areas stay unchanged; wire a "
        "MASK to restrict the work further (for example a face mask). Feather "
        "softens the region edge. Zero models, runs on CPU or GPU."
    )
    SEARCH_ALIASES = [
        "beauty", "skin", "retouch", "smooth", "whiten", "blemish", "face",
        "美颜", "磨皮", "美白", "皮肤", "祛斑", "qg",
    ]

    @classmethod
    def define_schema(cls):
        def slider(name, tip, default=0):
            return io.Int.Input(
                name, default=default, min=0, max=100, step=1, tooltip=tip,
                display_mode=io.NumberDisplay.slider,
            )

        return io.Schema(
            node_id="QG_SkinBeauty",
            display_name="Skin Beauty",
            category=cls.CATEGORY,
            description=cls.DESCRIPTION,
            search_aliases=cls.SEARCH_ALIASES,
            inputs=[
                io.Image.Input("image", tooltip="The picture to retouch."),
                io.Mask.Input(
                    "mask", optional=True,
                    tooltip=(
                        "Optional. Only pixels inside both this mask and the detected "
                        "skin region are touched. One mask frame covers the whole batch."
                    ),
                ),
                slider("smooth", "Smooth skin by damping high-frequency detail."),
                slider("whiten", "Brighten the skin region while protecting highlights."),
                slider("unify", "Pull uneven skin tone towards its average colour."),
                slider("plump", "Soft-focus plus a lift in the mid/dark tones."),
                slider("blemish", "Flatten unusually strong local spots and blemishes."),
                slider("wrinkle", "Wide, soft smoothing of shadowed folds."),
                slider("dark_circle", "Lift dark areas inside the skin region."),
                slider("clarity", "Local contrast boost inside the skin region."),
                slider("feather", "Edge softness of the working region, 0 disables it.", 20),
                io.Boolean.Input(
                    "auto_refresh", default=False,
                    tooltip="Front-end hint: refresh the preview when a slider settles.",
                ),
            ],
            outputs=[
                io.Image.Output("image", tooltip="The retouched picture, same size as the input."),
            ],
        )

    @classmethod
    def execute(cls, image, smooth=0, whiten=0, unify=0, plump=0,
                blemish=0, wrinkle=0, dark_circle=0, clarity=0,
                feather=20, mask=None, auto_refresh=False):
        return io.NodeOutput(beauty(image, smooth, whiten, unify, plump,
                                    blemish, wrinkle, dark_circle, clarity,
                                    feather, mask))


NODE_CLASS_MAPPINGS = {"QG_SkinBeauty": QGSkinBeauty}
NODE_DISPLAY_NAME_MAPPINGS = {"QG_SkinBeauty": "Skin Beauty"}

__all__ = ["NODE_CLASS_MAPPINGS", "NODE_DISPLAY_NAME_MAPPINGS"]
