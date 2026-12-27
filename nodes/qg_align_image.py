# -*- coding: utf-8 -*-
"""QG_AlignImage — 对齐图像：把图像宽高吸附到指定倍数。

节点形态与工作流契约参考 ComfyUI-AusBoss「Align Image 🆎」（MIT），
算法在 QG 自有 ``_qg_align_helpers.py`` 中，输出 (image, width, height)：
宽高直接以 INT 输出，可以接进空 Latent、缩放或条件节点，保证尺寸不会漂移。

resize 缩放到最近倍数（轻微拉伸），crop 向下裁到下一个倍数（无变形、丢边缘），
pad 向上补到下一个倍数（无变形、增加边缘像素或纯色）；任一维小于一个倍数时
一律补到恰好一个倍数。
"""

from __future__ import annotations

from comfy_api.latest import io

from ._qg_align_helpers import (
    ALIGN_MODES,
    CROP_POSITIONS,
    PAD_FILLS,
    PAD_POSITIONS,
    align_image,
)
from ._qg_combo_legacy import coerce


class QGAlignImage(io.ComfyNode):
    """Snap an image's width and height to a clean multiple."""

    CATEGORY = "QG-tools/Image"
    DESCRIPTION = (
        "Snaps an image's width and height to a clean multiple of a number "
        "you choose — 8, 16, 32, whatever the model wants. Qwen image models, "
        "VAEs, and many samplers behave best on cleanly divisible sizes. "
        "Resize rescales to the nearest multiple, crop trims down to one "
        "from the anchor you pick, pad grows up to one with edge pixels or "
        "a colour; the new size comes out as INTs for wiring into latent "
        "nodes."
    )
    SEARCH_ALIASES = [
        "align", "align image", "multiple of 8", "multiple of 16",
        "divisible", "divisible by", "snap size", "resize to multiple",
        "image resize", "对齐图像", "倍数", "整除", "尺寸对齐", "qg",
    ]

    @classmethod
    def validate_inputs(cls, mode=None, crop_position=None, pad_position=None, pad_fill=None):
        # 具名报出全部下拉，让 ComfyUI 跳过列表校验；中文遗留值由 execute() 的
        # coerce() 换回英文（与其余 V3 下拉节点一致）。
        return True

    @classmethod
    def define_schema(cls):
        return io.Schema(
            node_id="QG_AlignImage",
            display_name="Align Image",
            category=cls.CATEGORY,
            description=cls.DESCRIPTION,
            search_aliases=cls.SEARCH_ALIASES,
            inputs=[
                io.Image.Input(
                    "image",
                    tooltip="BHWC image batch to align.",
                ),
                io.Int.Input(
                    "multiple",
                    default=16,
                    min=1,
                    max=1024,
                    step=1,
                    tooltip=(
                        "Width and height come out divisible by this. 16 "
                        "or 32 suits most diffusion models; latent-space "
                        "nodes usually want at least 8."
                    ),
                ),
                io.Combo.Input(
                    "mode",
                    options=list(ALIGN_MODES),
                    default="resize",
                    tooltip=(
                        "How to reach the multiple. resize rescales to the "
                        "NEAREST multiple (slight stretch, keeps every "
                        "pixel's content). crop trims DOWN to the next "
                        "multiple at the chosen anchor (no distortion, "
                        "loses edges). pad adds edges UP to the next "
                        "multiple with edge pixels or a colour (no "
                        "distortion). A side smaller than one multiple "
                        "always grows to exactly one."
                    ),
                ),
                io.Combo.Input(
                    "crop_position",
                    options=list(CROP_POSITIONS),
                    default="center",
                    optional=True,
                    tooltip=(
                        "Crop mode only: which part of the frame survives. "
                        "center trims both edges evenly; top, bottom, left, "
                        "or right pin that edge and trim the opposite one. "
                        "Ignored by resize and pad."
                    ),
                ),
                io.Combo.Input(
                    "pad_position",
                    options=list(PAD_POSITIONS),
                    default="center",
                    optional=True,
                    tooltip=(
                        "Pad mode only: where the image sits on the grown "
                        "canvas — the new pixels land on the opposite side. "
                        "center splits them evenly."
                    ),
                ),
                io.Combo.Input(
                    "pad_fill",
                    options=list(PAD_FILLS),
                    default="replicate",
                    optional=True,
                    tooltip=(
                        "Pad mode only: what fills the new area. replicate "
                        "stretches the edge pixels out; color uses pad_color "
                        "as a solid."
                    ),
                ),
                io.String.Input(
                    "pad_color",
                    default="#000000",
                    optional=True,
                    tooltip=(
                        "Solid fill for pad_fill: color. Hex, R,G,B numbers, "
                        "or a CSS color name."
                    ),
                ),
            ],
            outputs=[
                io.Image.Output(
                    "image",
                    tooltip="The aligned batch; both sides are multiples of the chosen number.",
                ),
                io.Int.Output("width", tooltip="Aligned width in pixels."),
                io.Int.Output("height", tooltip="Aligned height in pixels."),
            ],
        )

    @classmethod
    def execute(
        cls,
        image,
        multiple,
        mode,
        crop_position="center",
        pad_position="center",
        pad_fill="replicate",
        pad_color="#000000",
    ):
        # 可选下拉显式传 null（API 直连）时回落到 schema 默认值，避免出现 "None" 伪选项。
        mode = coerce("QG_AlignImage", "mode", mode) or "resize"
        crop_position = coerce("QG_AlignImage", "crop_position", crop_position) or "center"
        pad_position = coerce("QG_AlignImage", "pad_position", pad_position) or "center"
        pad_fill = coerce("QG_AlignImage", "pad_fill", pad_fill) or "replicate"
        aligned, width, height, _offset_x, _offset_y = align_image(
            image,
            int(multiple),
            str(mode),
            str(crop_position),
            str(pad_position),
            str(pad_fill),
            pad_color,
        )
        return io.NodeOutput(aligned, width, height)


NODE_CLASS_MAPPINGS = {"QG_AlignImage": QGAlignImage}
NODE_DISPLAY_NAME_MAPPINGS = {"QG_AlignImage": "Align Image"}
