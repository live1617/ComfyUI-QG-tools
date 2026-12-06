# -*- coding: utf-8 -*-
"""QG_MaskInvert — flip a mask so white and black trade places.

Self-written for ComfyUI-QG-tools (2026-12-06). Inverting a matte is a basic
editor operation; the implementation is a one-line lerp and uses only torch.

``strength`` interpolates between the original mask (0) and the fully inverted
one (1), so a half strength gives a mid-grey matte instead of a hard flip.
Partial mask values are preserved: 0.25 becomes 0.75, not 1.
"""

from __future__ import annotations

import torch

from comfy_api.latest import io

from ._qg_tensor_helpers import as_mask_batch


def invert_mask(mask, strength=1.0):
    """Return ``(inverted, strength)`` for a MASK tensor."""
    m = as_mask_batch(mask, "Mask Invert: mask").to(torch.float32).clamp(0.0, 1.0)
    value = float(strength)
    if not 0.0 <= value <= 1.0:
        raise ValueError("Mask Invert: strength must be between 0 and 1, got %r" % (strength,))
    if value == 0.0:
        return m, value
    inverted = 1.0 - m
    return m + (inverted - m) * value, value


class QGMaskInvert(io.ComfyNode):
    """Invert a mask, with an adjustable strength."""

    CATEGORY = "QG-tools/Mask"
    DESCRIPTION = (
        "Invert a mask: white becomes black and black becomes white, keeping "
        "partial values (0.25 -> 0.75). Strength 0 leaves the mask untouched, "
        "1 fully inverts it, and anything between blends the two. Works on a "
        "single mask or a batch without changing the frame count."
    )
    SEARCH_ALIASES = [
        "invert", "invert mask", "reverse mask", "negative mask", "flip mask",
        "反相", "遮罩反相", "反转遮罩", "选区反选", "qg",
    ]

    @classmethod
    def define_schema(cls):
        return io.Schema(
            node_id="QG_MaskInvert",
            display_name="Mask Invert",
            category=cls.CATEGORY,
            description=cls.DESCRIPTION,
            search_aliases=cls.SEARCH_ALIASES,
            inputs=[
                io.Mask.Input(
                    "mask",
                    tooltip="The mask to invert. Batch frames are inverted one by one.",
                ),
                io.Float.Input(
                    "strength", default=1.0, min=0.0, max=1.0, step=0.01,
                    tooltip=(
                        "0 keeps the original mask, 1 fully inverts it, and values "
                        "in between blend the two."
                    ),
                ),
            ],
            outputs=[
                io.Mask.Output("mask", tooltip="The inverted mask, same shape and frame count."),
            ],
        )

    @classmethod
    def execute(cls, mask, strength=1.0):
        inverted, _ = invert_mask(mask, strength)
        return io.NodeOutput(inverted)


NODE_CLASS_MAPPINGS = {"QG_MaskInvert": QGMaskInvert}
NODE_DISPLAY_NAME_MAPPINGS = {"QG_MaskInvert": "Mask Invert"}

__all__ = ["NODE_CLASS_MAPPINGS", "NODE_DISPLAY_NAME_MAPPINGS"]
