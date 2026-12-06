# -*- coding: utf-8 -*-
"""QG_ChannelSplit — take an image apart into R, G, B and its alpha.

Self-written for ComfyUI-QG-tools (2026-12-06). Set Alpha could write an alpha
channel but nothing could read one back, so an alpha matte could not be reused
as a mask. This node and Channel Merge close that loop.

Channel handling:
  * 1 channel  - the grey value feeds all three outputs, alpha is all white;
  * 2 channels - the first is grey, the second is alpha (grey + alpha layout);
  * 3 channels - R, G, B, alpha all white;
  * 4 channels - R, G, B, alpha from channel 4.

The three colour outputs are single-channel images, which is what they are --
downstream nodes either expand them or read them as grey. Alpha comes out as a
MASK so it can go straight into Set Alpha, Mask Blend or a sampler.
"""

from __future__ import annotations

import torch

from comfy_api.latest import io

from ._qg_tensor_helpers import as_image_batch


def split_channels(image):
    """Return ``(red, green, blue, alpha_mask)`` for an IMAGE tensor."""
    img, _ = as_image_batch(image, "Channel Split: image")
    img = img.to(torch.float32)
    channels = int(img.shape[-1])
    batch, height, width = img.shape[0], img.shape[1], img.shape[2]

    if channels == 0:
        raise ValueError("Channel Split: the image has no channels")

    if channels == 1:
        grey = img[..., :1]
        red = green = blue = grey
        alpha = torch.ones(batch, height, width, dtype=torch.float32, device=img.device)
    elif channels == 2:
        grey = img[..., :1]
        red = green = blue = grey
        alpha = img[..., 1].clamp(0.0, 1.0)
    else:
        red = img[..., 0:1]
        green = img[..., 1:2]
        blue = img[..., 2:3]
        if channels >= 4:
            alpha = img[..., 3].clamp(0.0, 1.0)
        else:
            alpha = torch.ones(batch, height, width, dtype=torch.float32, device=img.device)

    return red.contiguous(), green.contiguous(), blue.contiguous(), alpha.contiguous()


class QGChannelSplit(io.ComfyNode):
    """Split an image into R, G, B and an alpha mask."""

    CATEGORY = "QG-tools/Image"
    DESCRIPTION = (
        "Split an image into its red, green and blue channels plus an alpha "
        "mask. The colour outputs are single-channel images; alpha comes out as "
        "a MASK and is all white when the input has no alpha channel. "
        "1-channel input feeds all three outputs with the grey value; "
        "2-channel input is read as grey + alpha."
    )
    SEARCH_ALIASES = [
        "channel split", "split channels", "rgb split", "extract alpha", "alpha channel",
        "通道拆分", "拆分通道", "提取通道", "提取透明", "alpha", "qg",
    ]

    @classmethod
    def define_schema(cls):
        return io.Schema(
            node_id="QG_ChannelSplit",
            display_name="Channel Split",
            category=cls.CATEGORY,
            description=cls.DESCRIPTION,
            search_aliases=cls.SEARCH_ALIASES,
            inputs=[
                io.Image.Input("image", tooltip="The image to take apart. Batch frames are split one by one."),
            ],
            outputs=[
                io.Image.Output("red", tooltip="Red channel as a single-channel image."),
                io.Image.Output("green", tooltip="Green channel as a single-channel image."),
                io.Image.Output("blue", tooltip="Blue channel as a single-channel image."),
                io.Mask.Output("alpha", tooltip="Alpha channel as a MASK; all white when there is none."),
            ],
        )

    @classmethod
    def execute(cls, image):
        red, green, blue, alpha = split_channels(image)
        return io.NodeOutput(red, green, blue, alpha)


NODE_CLASS_MAPPINGS = {"QG_ChannelSplit": QGChannelSplit}
NODE_DISPLAY_NAME_MAPPINGS = {"QG_ChannelSplit": "Channel Split"}

__all__ = ["NODE_CLASS_MAPPINGS", "NODE_DISPLAY_NAME_MAPPINGS"]
