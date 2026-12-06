# -*- coding: utf-8 -*-
"""QG_ChannelMerge — put R, G, B and an optional alpha back into one image.

Self-written for ComfyUI-QG-tools (2026-12-06). The counterpart of Channel
Split: three greyscale images plus an optional MASK become one RGBA (or RGB)
image, so channels can be edited, swapped or replaced individually.

  * a single-channel input contributes that channel; a 3-channel input
    contributes the average of its channels, so a grey copy works as expected;
  * an unconnected channel is filled with ``fill`` (0 by default, i.e. black);
  * a connected channel that differs in size is resized to the first connected
    channel's size -- channel surgery keeps the picture's geometry, so a scale
    is the useful answer rather than an error;
  * ``keep_alpha`` writes channel 4 only when an alpha mask is connected.
"""

from __future__ import annotations

import torch

from comfy_api.latest import io

from ._qg_mask_crop_helpers import resize_image, resize_mask
from ._qg_tensor_helpers import as_image_batch, as_mask_batch


def _plane(image, label, height, width):
    """One IMAGE input -> [B,H,W] float, or None when not connected."""
    if image is None:
        return None
    img, _ = as_image_batch(image, "Channel Merge: " + label)
    img = img.to(torch.float32)
    if tuple(img.shape[1:3]) != (height, width):
        img = resize_image(img, height, width)
    channels = int(img.shape[-1])
    if channels == 1:
        return img[..., 0]
    if channels == 0:
        raise ValueError("Channel Merge: %s has no channels" % label)
    return img.mean(dim=-1)


def merge_channels(red=None, green=None, blue=None, alpha=None,
                   fill=0.0, keep_alpha=True):
    """Return ``(image, has_alpha)`` for up to four channel inputs."""
    planes = [(name, value) for name, value in
              (("red", red), ("green", green), ("blue", blue)) if value is not None]
    if not planes and alpha is None:
        raise ValueError(
            "Channel Merge: connect at least one of red / green / blue / alpha; "
            "with nothing connected there is no size to build from.")

    value = float(fill)
    if not 0.0 <= value <= 1.0:
        raise ValueError("Channel Merge: fill must be between 0 and 1, got %r" % (fill,))

    # Geometry comes from the first connected colour channel; alpha alone can
    # still define it when only a mask is wired.
    if planes:
        first, _ = as_image_batch(planes[0][1], "Channel Merge: " + planes[0][0])
        height, width = int(first.shape[1]), int(first.shape[2])
        batch = int(first.shape[0])
        device = first.device
    else:
        m = as_mask_batch(alpha, "Channel Merge: alpha")
        height, width, batch = int(m.shape[1]), int(m.shape[2]), int(m.shape[0])
        device = m.device

    built = []
    for name in ("red", "green", "blue"):
        source = {"red": red, "green": green, "blue": blue}[name]
        plane = _plane(source, name, height, width)
        if plane is None:
            plane = torch.full((batch, height, width), value,
                               dtype=torch.float32, device=device)
        elif plane.shape[0] != batch:
            if plane.shape[0] == 1:
                plane = plane.expand(batch, -1, -1)
            elif plane.shape[0] > batch:
                plane = plane[:batch]
            else:
                reps = (batch + plane.shape[0] - 1) // plane.shape[0]
                plane = plane.repeat(reps, 1, 1)[:batch]
        built.append(plane)

    image = torch.stack(built, dim=-1)
    has_alpha = bool(keep_alpha) and alpha is not None
    if has_alpha:
        m = as_mask_batch(alpha, "Channel Merge: alpha").to(torch.float32).clamp(0.0, 1.0)
        if tuple(m.shape[1:]) != (height, width):
            m = resize_mask(m, height, width)
        if m.shape[0] != batch:
            if m.shape[0] == 1:
                m = m.expand(batch, -1, -1)
            elif m.shape[0] > batch:
                m = m[:batch]
            else:
                reps = (batch + m.shape[0] - 1) // m.shape[0]
                m = m.repeat(reps, 1, 1)[:batch]
        image = torch.cat([image, m.unsqueeze(-1)], dim=-1)
    return image.clamp(0.0, 1.0), has_alpha


class QGChannelMerge(io.ComfyNode):
    """Combine R, G, B and an optional alpha mask into one image."""

    CATEGORY = "QG-tools/Image"
    DESCRIPTION = (
        "Combine red, green and blue images into one picture, optionally with "
        "an alpha mask as the fourth channel. Unconnected channels are filled "
        "with Fill. A 3-channel input contributes the average of its channels. "
        "Inputs that differ in size are resized to the first connected channel."
    )
    SEARCH_ALIASES = [
        "channel merge", "merge channels", "combine channels", "rgb merge", "add alpha",
        "通道合并", "合并通道", "合成通道", "写入透明", "rgba", "qg",
    ]

    @classmethod
    def define_schema(cls):
        return io.Schema(
            node_id="QG_ChannelMerge",
            display_name="Channel Merge",
            category=cls.CATEGORY,
            description=cls.DESCRIPTION,
            search_aliases=cls.SEARCH_ALIASES,
            inputs=[
                io.Image.Input("red", optional=True,
                               tooltip="Red channel. Single-channel input is used as is; 3-channel input is averaged."),
                io.Image.Input("green", optional=True,
                               tooltip="Green channel. Unconnected means Fill."),
                io.Image.Input("blue", optional=True,
                               tooltip="Blue channel. Unconnected means Fill."),
                io.Mask.Input("alpha", optional=True,
                              tooltip="Optional alpha, written as channel 4 when Keep Alpha is on."),
                io.Float.Input(
                    "fill", default=0.0, min=0.0, max=1.0, step=0.01,
                    tooltip="Value for channels that are not connected. 0 is black, 1 is white.",
                ),
                io.Boolean.Input(
                    "keep_alpha", default=True,
                    tooltip="Write the alpha mask as channel 4. Off gives a plain RGB image.",
                ),
            ],
            outputs=[
                io.Image.Output("image", tooltip="The merged image: RGB, or RGBA when an alpha is written."),
            ],
        )

    @classmethod
    def execute(cls, red=None, green=None, blue=None, alpha=None,
                fill=0.0, keep_alpha=True):
        image, _ = merge_channels(red, green, blue, alpha, fill, keep_alpha)
        return io.NodeOutput(image)


NODE_CLASS_MAPPINGS = {"QG_ChannelMerge": QGChannelMerge}
NODE_DISPLAY_NAME_MAPPINGS = {"QG_ChannelMerge": "Channel Merge"}

__all__ = ["NODE_CLASS_MAPPINGS", "NODE_DISPLAY_NAME_MAPPINGS"]
