# -*- coding: utf-8 -*-
"""QG_TiledUpscale — 把图切成模型能逐块重绘的 tiles。

用法形态参考 ComfyUI-AusBoss 的「Tiled Upscale 🆎」（MIT License）。
切块**规划** 1:1 搬自它的 nodes/_tile_helpers.py（本包 _qg_tile_helpers.py，
MIT 头注释保留、与上游逐字一致）；张量侧共享函数在 _qg_tile_image_helpers.py；
节点层（输入契约、stitcher 打包、报告）自写。与 AusBoss 的同类节点同参数输出逐位一致。
"""
from __future__ import annotations

from comfy_api.latest import io

from ._qg_tile_helpers import describe_plan, plan_tiles
from ._qg_tile_image_helpers import STITCHER_KIND, _model_enlarge, _resample, _rgb

# Qwen-Image 2.1 accepts at most 2048x2048 per redraw (~4.19 MP). 4.6 MP leaves
# a little headroom for the rounding of the tile grid.
QWEN_SAFE_TILE_MP = 4.6

class QGTiledUpscale(io.ComfyNode):
    """按目标兆像素把图切成模型能逐块重绘的 tiles。"""

    CATEGORY = "QG-tools/Tiling"
    DESCRIPTION = (
        "Sets the size of the finished picture in megapixels and cuts your "
        "picture into tiles a model can redraw one at a time. A picture "
        "that fits in one tile stays whole. Send the tiles through your "
        "sampler, then into Tiled Upscale Stitch with the stitcher. A small "
        "picture is not redrawn far past the detail it has: it is redrawn "
        "at most max_growth times its own megapixels and enlarged the plain "
        "way from there. The report says what was done with your picture."
    )
    SEARCH_ALIASES = [
        "tiled upscale", "tile upscale", "tiles", "split into tiles",
        "megapixels", "upscale", "切块", "切块(像素)", "切块像素", "切块超分", "分块", "放大", "超分", "qg",
    ]
    @classmethod
    def define_schema(cls):
        # V1 的 OUTPUT_IS_LIST=(True,False,False,False,False,False) → 只给 tiles
        # 这一路 io.Image.Output(is_output_list=True)，其余五路普通输出。
        return io.Schema(
            node_id="QG_TiledUpscale",
            display_name="Tiled Upscale",
            category="QG-tools/Tiling",
            description=cls.DESCRIPTION,
            search_aliases=cls.SEARCH_ALIASES,
            inputs=[
                io.Image.Input("image", tooltip="The picture to enlarge and cut into tiles."),
                io.Float.Input(
                    "megapixels",
                    default=4.0,
                    min=0.0,
                    max=64.0,
                    step=0.05,
                    tooltip="Size of the finished picture, in megapixels. 0 keeps the picture's own size.",
                ),
                io.Custom("UPSCALE_MODEL").Input(
                    "upscale_model",
                    optional=True,
                    tooltip=(
                        "Optional. Enlarges the picture with an upscale model before it is "
                        "cut into tiles. Unplugged, it is enlarged the plain way (lanczos)."
                    ),
                ),
                io.Float.Input(
                    "tile_megapixels",
                    optional=True,
                    default=2.0,
                    min=0.25,
                    max=16.0,
                    step=0.05,
                    tooltip=(
                        "The most your model redraws at once. A picture up to about this "
                        "size stays in one tile. 2 suits Qwen Image 2.1 and Krea 2; use 1 for SDXL."
                    ),
                ),
                io.Int.Input(
                    "overlap",
                    optional=True,
                    default=128,
                    min=0,
                    max=1024,
                    step=8,
                    tooltip="How many pixels neighbouring tiles share. The join is blended across this strip.",
                ),
                io.Int.Input(
                    "multiple",
                    optional=True,
                    default=32,
                    min=1,
                    max=256,
                    step=1,
                    tooltip=(
                        "Every tile's width and height is a multiple of this. 32 works with "
                        "every model tried; Qwen Image 2.1 needs it."
                    ),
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
                        "megapixels, and enlarged the plain way from there. Raise it to redraw "
                        "a tiny picture at a big size anyway."
                    ),
                ),
                io.Boolean.Input(
                    "enforce_qwen_tile_limit",
                    optional=True,
                    default=False,
                    tooltip=(
                        "Qwen-Image 2.1 guard: if any tile would exceed about 4.6 MP, "
                        "lower Tile Megapixels automatically until the grid fits and "
                        "say so in the report. Off keeps the values you typed."
                    ),
                ),
            ],
            outputs=[
                io.Image.Output(
                    "tiles",
                    is_output_list=True,
                    tooltip="The tiles, one after another. Nodes after this run once per tile.",
                ),
                io.Custom("QG_TILE_STITCHER").Output(
                    "stitcher",
                    tooltip="What Tiled Upscale Stitch needs to put the tiles back together.",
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
    def execute(cls, image, megapixels, upscale_model=None, tile_megapixels=2.0,
                overlap=128, multiple=32, max_growth=8.0,
                enforce_qwen_tile_limit=False):
        source = _rgb(image, "Tiled Upscale")
        height, width = int(source.shape[1]), int(source.shape[2])
        note = ""
        if enforce_qwen_tile_limit:
            for _ in range(10):
                plan = plan_tiles(
                    width, height, megapixels, tile_megapixels, overlap, multiple, max_growth
                )
                peak = max(
                    (box[2] - box[0]) * (box[3] - box[1]) for box in plan["boxes"]
                ) / 1e6
                if peak <= QWEN_SAFE_TILE_MP:
                    break
                tile_megapixels = max(0.25, tile_megapixels * 0.8)
                note = ("Qwen guard: tile megapixels lowered to %.2f (largest tile %.2f MP)."
                        % (tile_megapixels, peak))
        plan = plan_tiles(
            width, height, megapixels, tile_megapixels, overlap, multiple, max_growth
        )
        redraw_width, redraw_height = plan["redraw"]
        result_width, result_height = plan["result"]

        enlarged = source
        # A redraw within a grid step of the picture's own size is not worth a model pass.
        if upscale_model is not None and redraw_width * redraw_height > width * height * 1.05:
            enlarged = _model_enlarge(upscale_model, source, redraw_width, redraw_height)
        base = _resample(enlarged, redraw_width, redraw_height, "lanczos")
        before = _resample(source, result_width, result_height, "lanczos")
        tiles = [
            base[:, top:bottom, left:right, :].contiguous()
            for left, top, right, bottom in plan["boxes"]
        ]
        stitcher = {"kind": STITCHER_KIND, "version": 1, "plan": plan, "tiles": tiles}
        report = describe_plan(plan)
        if note:
            report = note + " " + report
        return io.NodeOutput(tiles, stitcher, before, result_width, result_height, report)


NODE_CLASS_MAPPINGS = {"QG_TiledUpscale": QGTiledUpscale}
NODE_DISPLAY_NAME_MAPPINGS = {"QG_TiledUpscale": "Tiled Upscale"}
