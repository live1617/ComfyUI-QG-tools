# -*- coding: utf-8 -*-
"""QG_Levels —— 色阶调整：按通道重映射黑点/白点/灰点/输出范围。

自写节点，功能形态与参数口径对齐 LayerStyle「图层颜色：色阶」：
图像 + 通道（RGB / red / green / blue）+ 黑点 + 白点 + 灰点 + 输出黑点 +
输出白点。算法是经典 Photoshop 色阶：输入重映射 → 灰点 gamma → 输出重映射。

为与参考实现逐像素等价，量化口径与它一致：先把 float 图像按
``uint8(clip(255*x, 0, 255))`` 量化，运算在 float64 上做，最后再截断回 uint8
并除以 255。只用 torch，不依赖 cv2 / PIL。

约定（与项目一致）：全英文键、SEARCH_ALIASES、报错英文、纯函数无副作用。
"""

from __future__ import annotations

import torch

from comfy_api.latest import io


_CHANNELS = ("RGB", "red", "green", "blue")
_CHANNEL_INDEX = {"red": 0, "green": 1, "blue": 2}


def _levels_channel(
    values: torch.Tensor,
    black_point: int,
    white_point: int,
    gray_point: float,
    output_black: int,
    output_white: int,
) -> torch.Tensor:
    """Apply the classic levels curve to one float64 channel (0..255 scale)."""
    work = values
    if black_point > 0 or white_point < 255:
        work = 255.0 * ((work - black_point) / (white_point - black_point))
        work = work.clamp(0.0, 255.0)
    if gray_point != 1.0:
        work = 255.0 * torch.pow(work / 255.0, 1.0 / gray_point)
        work = work.clamp(0.0, 255.0)
    if output_black > 0 or output_white < 255:
        work = (work / 255.0) * (output_white - output_black) + output_black
        work = work.clamp(0.0, 255.0)
    return work


class QGLevels(io.ComfyNode):
    CATEGORY = "QG-tools/Image"
    DESCRIPTION = (
        "Adjust image levels per channel. Remap the input black/white points, "
        "apply the midtone (gamma) curve, then remap to the output black/white "
        "points. Classic Photoshop-style levels: channel can be RGB or a single "
        "red/green/blue channel. Quantisation matches the 8-bit reference so "
        "results are pixel-identical. Pure torch, no cv2/PIL dependency."
    )
    SEARCH_ALIASES = [
        "levels", "color levels", "adjust levels", "tone levels",
        "black point white point", "gamma levels", "色阶", "调整色阶",
        "图层色阶", "黑白场", "qg",
    ]

    @classmethod
    def define_schema(cls):
        return io.Schema(
            node_id="QG_Levels",
            display_name="Levels",
            category="QG-tools/Image",
            description=cls.DESCRIPTION,
            search_aliases=cls.SEARCH_ALIASES,
            inputs=[
                io.Image.Input(
                    "image",
                    tooltip="The image batch to adjust. Each frame is processed independently.",
                ),
                io.Combo.Input(
                    "channel", options=list(_CHANNELS), default="RGB",
                    tooltip="Which channel to adjust: RGB affects all three, the others affect only that channel.",
                ),
                io.Int.Input(
                    "black_point", default=0, min=0, max=255, step=1,
                    display_mode=io.NumberDisplay.slider,
                    tooltip="Input black point. Pixels at or below this become black.",
                ),
                io.Int.Input(
                    "white_point", default=255, min=0, max=255, step=1,
                    display_mode=io.NumberDisplay.slider,
                    tooltip="Input white point. Pixels at or above this become white.",
                ),
                io.Float.Input(
                    "gray_point", default=1.0, min=0.01, max=9.99, step=0.01,
                    display_mode=io.NumberDisplay.slider,
                    tooltip="Midtone gamma. 1.0 leaves midtones unchanged; above 1 brightens, below 1 darkens.",
                ),
                io.Int.Input(
                    "output_black_point", default=0, min=0, max=255, step=1,
                    display_mode=io.NumberDisplay.slider,
                    tooltip="Output black point: the value that black maps to.",
                ),
                io.Int.Input(
                    "output_white_point", default=255, min=0, max=255, step=1,
                    display_mode=io.NumberDisplay.slider,
                    tooltip="Output white point: the value that white maps to.",
                ),
            ],
            outputs=[
                io.Image.Output(
                    "image",
                    tooltip="The level-adjusted images, frame count unchanged.",
                ),
            ],
        )

    @classmethod
    def execute(
        cls, image, channel="RGB", black_point=0, white_point=255,
        gray_point=1.0, output_black_point=0, output_white_point=255,
    ):
        black = int(black_point)
        white = int(white_point)
        out_black = int(output_black_point)
        out_white = int(output_white_point)
        gamma = float(gray_point)
        channel = str(channel)
        if channel not in _CHANNELS:
            channel = "RGB"

        # The reference swaps inverted endpoints into order, so mirror that.
        if black > white:
            black, white = white, black
        if out_black > out_white:
            out_black, out_white = out_white, out_black

        if int(image.shape[0]) == 0:
            return io.NodeOutput(image)

        outputs = []
        for index in range(int(image.shape[0])):
            frame = image[index]
            # Quantise to 8-bit exactly like the reference (truncate, not round).
            q = (frame.detach().cpu().to(torch.float64) * 255.0).clamp(0.0, 255.0)
            q = q.to(torch.uint8).to(torch.float64)  # 0..255 integers

            channels = int(q.shape[-1])
            colour_channels = min(channels, 3)
            if black == white or out_black == out_white:
                # Reference returns a flat mid-gray image on degenerate ranges.
                # Keep alpha / extra channels untouched, like the RGBA reference.
                adjusted = q.clone()
                if colour_channels:
                    adjusted[..., :colour_channels] = 128.0
            else:
                adjusted = q.clone()
                if channel == "RGB":
                    if colour_channels:
                        adjusted[..., :colour_channels] = _levels_channel(
                            q[..., :colour_channels], black, white, gamma,
                            out_black, out_white,
                        )
                else:
                    ci = _CHANNEL_INDEX[channel]
                    if ci >= channels:
                        ci = 0  # grayscale / 1-channel input: treat it as the only channel
                    adjusted[..., ci] = _levels_channel(
                        q[..., ci], black, white, gamma, out_black, out_white
                    )

            # Truncate back to uint8 and scale to float 0..1.
            byte = adjusted.to(torch.uint8).to(image.dtype) / 255.0
            outputs.append(byte)

        return io.NodeOutput(torch.stack(outputs, dim=0))


NODE_CLASS_MAPPINGS = {"QG_Levels": QGLevels}
NODE_DISPLAY_NAME_MAPPINGS = {"QG_Levels": "Levels"}

__all__ = ["NODE_CLASS_MAPPINGS", "NODE_DISPLAY_NAME_MAPPINGS"]
