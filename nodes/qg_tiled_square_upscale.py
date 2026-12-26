# -*- coding: utf-8 -*-
"""QG_TiledSquareUpscale — 固定边长正方形切块，供 Qwen 系逐块重绘。

与 QG_TiledUpscale 的区别：这里的每块 tile 都是同一边长的严格正方形
（默认 2048×2048），避免非方 tile 与 2048 训练切片分布不一致；输出的
stitcher 使用本包同一 ``QG_TILE_STITCHER`` 契约，可直接送进
QG_TiledUpscaleStitch 拼回。

纯数字规划在本文件内自写；张量放大 / 重采样复用本包切块共享函数。
"""
from __future__ import annotations

import math

from comfy_api.latest import io

from ._qg_tile_helpers import (
    MAX_TILES,
    MIN_VISIBLE_GROWTH,
    NEAR_ENOUGH,
    SHRINK_BELOW,
    _megapixels_text,
    _starts,
    megapixel_size,
    snap_to_multiple,
)
from ._qg_tile_image_helpers import STITCHER_KIND, _model_enlarge, _resample, _rgb

SIDE_MIN = 512
SIDE_MAX = 2048
SIDE_DEFAULT = 2048
SMALL_SIDE_HINT = 1024


def _aspect_size(width, height, megapixels):
    """按输入长宽比求目标尺寸，优先把比例误差降到最小。

    在理想宽高的 floor / ceil 四个组合里挑比例误差最小的一个，避免
    宽高各自独立取整带来的约 1% 拉伸。
    """
    ratio = width / height
    scale = math.sqrt(float(megapixels) * 1e6 / (width * height))
    ideal_width, ideal_height = width * scale, height * scale
    candidates = {
        (max(1, w), max(1, h))
        for w in (math.floor(ideal_width), math.ceil(ideal_width))
        for h in (math.floor(ideal_height), math.ceil(ideal_height))
    }
    return min(
        candidates,
        key=lambda wh: (
            abs(wh[0] / wh[1] - ratio),
            abs(wh[0] * wh[1] - float(megapixels) * 1e6),
        ),
    )


def _side_length(tile_size, multiple):
    """把请求边长吸附到 multiple，并夹在 [512, 2048] 内且保持倍数对齐。"""
    step = max(1, min(SIDE_MAX, int(multiple)))
    cap = SIDE_MAX // step * step
    floor_side = math.ceil(SIDE_MIN / step) * step
    wanted = snap_to_multiple(int(tile_size), step)
    return min(cap, max(floor_side, wanted))


def _axis_starts(length, side, overlap):
    """固定边长方块在一条轴上的起点：首尾贴边，相邻间距等分。"""
    if length <= side:
        return [0]
    cap = max(0, min(int(overlap), side // 2))
    stride = max(1, side - cap)
    count = 1 + math.ceil((length - side) / stride)
    return _starts(length, side, count)


def plan_square_tiles(
    source_width,
    source_height,
    megapixels,
    tile_size=SIDE_DEFAULT,
    overlap=128,
    multiple=32,
    max_growth=8.0,
):
    """规划一次固定边长正方形切块（纯数字，不依赖张量）。

    返回的 plan 与 ``_qg_tile_helpers.plan_tiles`` 同字段，可直接交给
    QG_TiledUpscaleStitch 的缝合逻辑使用；额外带 ``square`` 与
    ``asked_side`` 说明方形口径。
    """
    width, height = int(source_width), int(source_height)
    if width <= 0 or height <= 0:
        raise ValueError("Tiled Square Upscale needs a picture larger than 0x0.")
    # 与 _side_length 的上限保持一致，否则 multiple 极大时红绘尺寸会被吸附到荒谬的大值
    step = max(1, min(SIDE_MAX, int(multiple)))
    asked_side = _side_length(tile_size, step)
    overlap = max(0, int(overlap))
    growth = max(1.0, float(max_growth))

    source_mp = width * height / 1e6
    keep_size = float(megapixels) <= 0
    asked_mp = source_mp if keep_size else float(megapixels)
    result = (width, height) if keep_size else _aspect_size(width, height, asked_mp)

    # 限制工作层增长时仍保证它装得下一整块请求边长的方形 tile；若请求尺寸
    # 本身小于一块 tile，边长退到工作层短边，不强行放大工作层。
    limit_mp = max(asked_side * asked_side / 1e6, growth * source_mp)
    limited = (not keep_size) and limit_mp < asked_mp * NEAR_ENOUGH
    if keep_size:
        redraw = (snap_to_multiple(width, step), snap_to_multiple(height, step))
    elif limited:
        redraw = megapixel_size(width, height, limit_mp, step)
    else:
        redraw = megapixel_size(width, height, asked_mp, step)

    side = min(asked_side, redraw[0], redraw[1])
    xs = _axis_starts(redraw[0], side, overlap)
    ys = _axis_starts(redraw[1], side, overlap)
    boxes = [(x, y, x + side, y + side) for y in ys for x in xs]
    if len(boxes) > MAX_TILES:
        raise ValueError(
            f"Tiled Square Upscale would cut this picture into {len(boxes)} square tiles "
            f"({side} x {side} each), above the {MAX_TILES} limit. "
            "Ask for a larger tile size or fewer megapixels."
        )

    overlap_x = side - (xs[1] - xs[0]) if len(xs) > 1 else 0
    overlap_y = side - (ys[1] - ys[0]) if len(ys) > 1 else 0
    growth_per_side = math.sqrt((result[0] * result[1] / 1e6) / source_mp)
    shrunk = (not keep_size) and growth_per_side < SHRINK_BELOW
    return {
        "source": (width, height),
        "source_megapixels": source_mp,
        "asked_megapixels": asked_mp,
        "keep_size": keep_size,
        "result": result,
        "redraw": redraw,
        "tile": (side, side),
        "square": True,
        "asked_side": asked_side,
        "columns": len(xs),
        "rows": len(ys),
        "boxes": boxes,
        "overlap": (max(0, overlap_x), max(0, overlap_y)),
        "enlarged": limited,
        "shrunk": shrunk,
        "too_close": (
            (not keep_size)
            and (not shrunk)
            and source_mp >= 1.0
            and growth_per_side < MIN_VISIBLE_GROWTH
        ),
        "suggested_megapixels": math.ceil(source_mp * MIN_VISIBLE_GROWTH ** 2 * 2) / 2,
    }


def describe_square_plan(plan):
    """一两句英文报告，说明这次方形切块实际做了什么。"""
    source_width, source_height = plan["source"]
    result_width, result_height = plan["result"]
    redraw_width, redraw_height = plan["redraw"]
    side = plan["tile"][0]
    count = len(plan["boxes"])
    head = f"{source_width} x {source_height} px ({_megapixels_text(plan['source_megapixels'])})"
    if plan["keep_size"]:
        text = f"{head} keeps its size: "
    else:
        text = (
            f"{head} to {result_width} x {result_height} px "
            f"({_megapixels_text(result_width * result_height / 1e6)}): "
        )
    overlap_x, overlap_y = plan["overlap"]
    if count == 1:
        text += f"redrawn as one {side} x {side} px square tile."
    else:
        text += (
            f"redrawn at {_megapixels_text(redraw_width * redraw_height / 1e6)} in "
            f"{plan['columns']} x {plan['rows']} = {count} square tiles of "
            f"{side} x {side} px (actual overlap {overlap_x} x {overlap_y} px)."
        )
        if max(overlap_x, overlap_y) > side * 0.75:
            text += (
                " | Note: actual overlap is over 75% of the tile side because the picture "
                "is only slightly larger than one tile; raise Tile Size to cut redundant work."
            )
    if plan["enlarged"]:
        text += " A picture this small has no more detail to redraw from."
    if plan["shrunk"]:
        text += " The picture is larger than the size asked for, so it is made smaller first."
    if side < SMALL_SIDE_HINT and count > 1:
        text += (
            f" | Note: a {side} px tile leaves little global context across {count} tiles; "
            "raise Tile Size if the structure drifts."
        )
    if plan["too_close"]:
        text += (
            " That is close to the picture's own size, so expect little change: "
            f"ask for {_megapixels_text(plan['suggested_megapixels'])} or more."
        )
    return text


class QGTiledSquareUpscale(io.ComfyNode):
    """把图切成统一边长的正方形 tiles，适配固定分辨率训练的模型。"""

    CATEGORY = "QG-tools/Tiling"
    DESCRIPTION = (
        "Sets the finished picture size in megapixels and cuts it into square "
        "tiles of one fixed side length (2048 by default, matching 2048x2048 "
        "training crops). Tile Size changes how many tiles you get and how much "
        "each one sees, not the finished size. Send the tiles through your "
        "sampler, then into Tiled Upscale Stitch with the stitcher."
    )
    SEARCH_ALIASES = [
        "tiled square upscale", "square tiles", "fixed tile size", "tile size",
        "tiled upscale", "qwen tiled upscale", "切块", "切块(分辨率)", "切块分辨率", "方形切块", "方形切块超分", "超分", "qg",
    ]

    @classmethod
    def define_schema(cls):
        return io.Schema(
            node_id="QG_TiledSquareUpscale",
            display_name="Tiled Square Upscale",
            category="QG-tools/Tiling",
            description=cls.DESCRIPTION,
            search_aliases=cls.SEARCH_ALIASES,
            inputs=[
                io.Image.Input("image", tooltip="The picture to enlarge and cut into square tiles."),
                io.Float.Input(
                    "megapixels",
                    default=4.0,
                    min=0.0,
                    max=64.0,
                    step=0.05,
                    tooltip="Size of the finished picture, in megapixels, keeping the input aspect ratio. 0 keeps the picture's own size.",
                ),
                io.Custom("UPSCALE_MODEL").Input(
                    "upscale_model",
                    optional=True,
                    tooltip=(
                        "Optional. Enlarges the picture with an upscale model before it is "
                        "cut into tiles. Unplugged, it is enlarged the plain way (lanczos)."
                    ),
                ),
                io.Int.Input(
                    "tile_size",
                    default=SIDE_DEFAULT,
                    min=SIDE_MIN,
                    max=SIDE_MAX,
                    step=32,
                    tooltip=(
                        "Side length of every square tile, in pixels (512-2048). 2048 matches "
                        "Qwen-Image 2.1's limit and 2048x2048 training crops; lower it if you "
                        "run out of memory. It only decides how many tiles you get, not the finished size."
                    ),
                ),
                io.Int.Input(
                    "overlap",
                    optional=True,
                    default=128,
                    min=0,
                    max=1024,
                    step=8,
                    tooltip=(
                        "Minimum pixels neighbouring tiles share, capped at half the tile side. "
                        "To keep every tile square and flush with the edges, the actual overlap "
                        "can also be larger; see the report."
                    ),
                ),
                io.Int.Input(
                    "multiple",
                    optional=True,
                    default=32,
                    min=1,
                    max=256,
                    step=1,
                    tooltip="Tile side and working size are snapped to a multiple of this. 32 works with Qwen Image 2.1.",
                ),
                io.Float.Input(
                    "max_growth",
                    optional=True,
                    default=8.0,
                    min=1.0,
                    max=64.0,
                    step=0.5,
                    tooltip=(
                        "A small picture is redrawn at no more than this many times its own "
                        "megapixels, and enlarged the plain way from there."
                    ),
                ),
            ],
            outputs=[
                io.Image.Output(
                    "tiles",
                    is_output_list=True,
                    tooltip="Square tiles, one after another. Nodes after this run once per tile.",
                ),
                io.Custom("QG_TILE_STITCHER").Output(
                    "stitcher",
                    tooltip="What Tiled Upscale Stitch needs to put the square tiles back together.",
                ),
                io.Image.Output(
                    "before",
                    tooltip="Your picture enlarged the plain way to the finished size: the before picture.",
                ),
                io.Int.Output("width", tooltip="Width of the finished picture in pixels."),
                io.Int.Output("height", tooltip="Height of the finished picture in pixels."),
                io.String.Output(
                    "report",
                    tooltip="What was done with your picture, in one or two sentences.",
                ),
            ],
        )

    @classmethod
    def execute(cls, image, megapixels, upscale_model=None, tile_size=SIDE_DEFAULT,
                overlap=128, multiple=32, max_growth=8.0):
        source = _rgb(image, "Tiled Square Upscale")
        height, width = int(source.shape[1]), int(source.shape[2])
        plan = plan_square_tiles(
            width, height, megapixels, tile_size, overlap, multiple, max_growth
        )
        redraw_width, redraw_height = plan["redraw"]
        result_width, result_height = plan["result"]

        enlarged = source
        if upscale_model is not None and redraw_width * redraw_height > width * height * 1.05:
            enlarged = _model_enlarge(upscale_model, source, redraw_width, redraw_height)
        base = _resample(enlarged, redraw_width, redraw_height, "lanczos")
        before = _resample(source, result_width, result_height, "lanczos")
        tiles = [
            base[:, top:bottom, left:right, :].contiguous()
            for left, top, right, bottom in plan["boxes"]
        ]
        stitcher = {
            "kind": STITCHER_KIND,
            "version": 2,
            "square": True,
            "plan": plan,
            "tiles": tiles,
        }
        return io.NodeOutput(
            tiles, stitcher, before, result_width, result_height, describe_square_plan(plan)
        )


NODE_CLASS_MAPPINGS = {"QG_TiledSquareUpscale": QGTiledSquareUpscale}
NODE_DISPLAY_NAME_MAPPINGS = {"QG_TiledSquareUpscale": "Tiled Square Upscale"}
