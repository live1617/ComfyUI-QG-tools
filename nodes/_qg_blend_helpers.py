# -*- coding: utf-8 -*-
"""Per-pixel blend formulas shared by the image-compositing nodes.

Written for ComfyUI-QG-tools (2026-12-06). The formulas are the standard
Photoshop / W3C compositing definitions, implemented from the specification
rather than copied from another plugin.

Every function here takes two ``[B,H,W,3]`` float tensors in 0..1 and returns
the same shape **without clamping** -- callers decide when to clamp, because
Image Merge Mask blends first and then composites through alpha, and clamping
in between would change its established output.

``blend_modes()`` is the single source of truth for the dropdown; Image Merge
Mask and Image Blend both read it so the two nodes cannot drift apart.
"""

from __future__ import annotations

import torch

# Order matters: it is the dropdown order users see.
BLEND_MODES = [
    "normal",
    "multiply",
    "screen",
    "overlay",
    "soft_light",
    "hard_light",
    "darken",
    "lighten",
    "difference",
    "add",
    "subtract",
]

# The six that existed before Image Blend; Image Merge Mask only offers these.
LEGACY_MODES = BLEND_MODES[:6]


def blend_modes() -> list[str]:
    return list(BLEND_MODES)


def blend(bg: torch.Tensor, fg: torch.Tensor, mode: str) -> torch.Tensor:
    """Blend ``fg`` over ``bg`` with ``mode``; both are [B,H,W,3] in 0..1."""
    if mode == "multiply":
        return bg * fg
    if mode == "screen":
        return 1.0 - (1.0 - bg) * (1.0 - fg)
    if mode == "overlay":
        return torch.where(bg <= 0.5, 2.0 * bg * fg,
                           1.0 - 2.0 * (1.0 - bg) * (1.0 - fg))
    if mode == "hard_light":
        return torch.where(fg <= 0.5, 2.0 * bg * fg,
                           1.0 - 2.0 * (1.0 - bg) * (1.0 - fg))
    if mode == "soft_light":
        # W3C/CSS soft-light; the sqrt argument is clamped so a dark base
        # cannot produce NaN through a negative square root.
        d = bg.clamp(0.0, 1.0)
        s = fg.clamp(0.0, 1.0)
        lo = d - (1.0 - 2.0 * s) * d * (1.0 - d)
        hi = d + (2.0 * s - 1.0) * ((d + 0.25).clamp_min(0.0).sqrt() - d)
        return torch.where(s <= 0.5, lo, hi)
    if mode == "darken":
        return torch.minimum(bg, fg)
    if mode == "lighten":
        return torch.maximum(bg, fg)
    if mode == "difference":
        return (bg - fg).abs()
    if mode == "add":
        return bg + fg
    if mode == "subtract":
        return bg - fg
    # "normal" and anything unknown: the foreground replaces the background.
    return fg


__all__ = ["BLEND_MODES", "LEGACY_MODES", "blend", "blend_modes"]
