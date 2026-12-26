# -*- coding: utf-8 -*-
"""QG_TiledUpscaleStitch — 把采样器重绘的切块拼回成品图。

用法形态参考 ComfyUI-AusBoss 的「Tiled Upscale Stitch 🆎」（MIT License）。
渐变权重 / LAB 保色的数学与上游逐位一致（26 项并排断言全过，含三档
keep_colors 与单 batch 路径）；张量侧函数在 _qg_tile_image_helpers.py，
节点层（输入契约、stitcher 解包、一批多图）自写。
"""
from __future__ import annotations

from comfy_api.latest import io

from ._qg_tile_finish_helpers import COLOUR_MODES
from ._qg_tile_image_helpers import STITCHER_KIND, _join, _rgb

# 节点额外提供 keep_colors（原 Lab 保色直链）；其余模式由共享 colour_transfer 处理
_COLOUR_MODES = ("keep_colors",) + tuple(COLOUR_MODES)


def _one(value, default):
    """is_input_list nodes deliver widget values as one-element lists."""
    if value is None:
        return default
    if isinstance(value, (list, tuple)):
        return value[0] if value else default
    return value

class QGTiledUpscaleStitch(io.ComfyNode):
    """把采样器重绘的 tiles 拼回成品图：渐变融合 + LAB 保色。"""

    CATEGORY = "QG-tools/Tiling"
    DESCRIPTION = (
        "Puts the tiles from Tiled Upscale back together after your model has "
        "redrawn them, blends the joins and brings the picture to the size you "
        "asked for. Keep colors matches each tile to the same tile of your "
        "picture first, so the tiles agree with each other and the picture "
        "keeps its own colors. Align mode translation registers each redrawn "
        "tile against the tiles already placed, reports per-tile diagnostics, "
        "and blend band offers narrow exclusive overlap blending."
    )
    SEARCH_ALIASES = [
        "tiled upscale stitch", "join tiles", "merge tiles", "tiled upscale",
        "拼接", "拼回", "切块拼回", "切块超分拼回", "融合", "qg",
    ]
    @classmethod
    def define_schema(cls):
        # V1 的 INPUT_IS_LIST=True → Schema(is_input_list=True)：所有输入按 list 传入，
        # execute 收到的 tiles/stitcher/keep_colors 形态与 V1 stitch() 完全一致。
        # V1 的 OUTPUT_IS_LIST=(True,) → io.Image.Output(is_output_list=True)。
        return io.Schema(
            node_id="QG_TiledUpscaleStitch",
            display_name="Tiled Upscale Stitch",
            category="QG-tools/Tiling",
            description=cls.DESCRIPTION,
            search_aliases=cls.SEARCH_ALIASES,
            is_input_list=True,
            inputs=[
                io.Image.Input(
                    "tiles",
                    tooltip=(
                        "The redrawn tiles, in the order Tiled Upscale gave them. A tile "
                        "that came back at another size is fitted to its place."
                    ),
                ),
                # 自定义类型：V1 的 QG_TILE_STITCHER 原样保留，连线契约不变。
                io.Custom("QG_TILE_STITCHER").Input(
                    "stitcher",
                    tooltip="The stitcher from Tiled Upscale.",
                ),
                io.Float.Input(
                    "keep_colors",
                    optional=True,
                    default=1.0,
                    min=0.0,
                    max=1.0,
                    step=0.05,
                    tooltip=(
                        "1 keeps your picture's colors: each tile is matched to the same "
                        "tile of your picture. Lower lets the model's colors through; 0 is off."
                    ),
                ),
                io.Boolean.Input(
                    "align",
                    optional=True,
                    default=False,
                    tooltip=(
                        "Legacy switch kept for older workflows: on aligns each redrawn tile "
                        "to its matching area of your picture with ECC before blending. "
                        "For new workflows use align_mode=translation instead."
                    ),
                ),
                io.Combo.Input(
                    "color_match",
                    options=list(_COLOUR_MODES),
                    default="keep_colors",
                    optional=True,
                    tooltip=(
                        "keep_colors is the original Lab straight-line fit. none skips "
                        "colour transfer; wavelet / lab / adain / mkl use the shared Tile "
                        "Blend transfer at the keep_colors strength."
                    ),
                ),
                io.Combo.Input(
                    "align_mode",
                    options=["off", "translation"],
                    default="off",
                    optional=True,
                    tooltip=(
                        "off keeps the original join. translation estimates a sub-pixel "
                        "shift of each redrawn tile against the tiles already placed, "
                        "removes small sampler drift before blending, and writes per-tile "
                        "results to diagnostics. On the enhanced path (translation "
                        "alignment or blend_band > 0) each tile also gets its noticeably "
                        "dark outer edge band repaired (up to 6 px)."
                    ),
                ),
                io.Int.Input(
                    "max_align_shift",
                    default=64,
                    min=1,
                    max=256,
                    step=1,
                    optional=True,
                    tooltip=(
                        "When translation alignment estimates a shift larger than this "
                        "many pixels, that tile is skipped as unreliable and noted in "
                        "diagnostics."
                    ),
                ),
                io.Int.Input(
                    "blend_band",
                    default=0,
                    min=0,
                    max=256,
                    step=8,
                    optional=True,
                    tooltip=(
                        "0 uses the symmetric full-overlap gradient (default, recommended). "
                        "Above 0, the overlap body belongs to the later tile and only a "
                        "band of this many pixels blends at the seam, with a tone match "
                        "against the placed neighbours. Use only if full-overlap blending "
                        "shows ghosting without stray hallucinations. The enhanced path "
                        "(blend_band > 0 or translation alignment) also repairs noticeably "
                        "dark outer edge bands of each tile (up to 6 px)."
                    ),
                ),
            ],
            outputs=[
                io.Image.Output(
                    "image",
                    is_output_list=True,
                    tooltip="The finished picture at the size you asked for. A list of pictures comes out as a list, one finished picture each.",
                ),
                io.String.Output(
                    "diagnostics",
                    tooltip="Per-tile alignment notes: estimated shift or why alignment was skipped. Empty when align_mode is off.",
                ),
            ],
        )

    @classmethod
    def execute(cls, tiles, stitcher, keep_colors=None, align=None, color_match=None,
                align_mode=None, max_align_shift=None, blend_band=None):
        # A list of pictures runs Tiled Upscale once per picture: the tiles
        # arrive as one list, picture after picture, with one stitcher each.
        stitchers = list(stitcher) if isinstance(stitcher, (list, tuple)) else [stitcher]
        if not stitchers or any(
            not isinstance(item, dict) or item.get("kind") != STITCHER_KIND for item in stitchers
        ):
            raise ValueError("Tiled Upscale Stitch needs the stitcher from Tiled Upscale.")
        strength = keep_colors[0] if isinstance(keep_colors, (list, tuple)) and keep_colors else keep_colors
        strength = 1.0 if strength is None else max(0.0, min(1.0, float(strength)))
        do_align = bool(_one(align, False))
        align_mode = str(_one(align_mode, "off"))
        if align_mode not in ("off", "translation"):
            raise ValueError(f"Tiled Upscale Stitch: unknown align_mode '{align_mode}'.")
        max_shift = max(1, min(256, int(_one(max_align_shift, 64))))
        band = max(0, min(256, int(_one(blend_band, 0))))
        mode = str(_one(color_match, "keep_colors"))
        if mode not in _COLOUR_MODES:
            raise ValueError(f"Tiled Upscale Stitch: unknown colour match mode '{mode}'.")
        counts = [len(item["plan"]["boxes"]) for item in stitchers]
        expected = sum(counts)

        redrawn = [_rgb(tile, "Tiled Upscale Stitch") for tile in (tiles if isinstance(tiles, (list, tuple)) else [tiles])]
        if len(redrawn) == 1 and expected > 1 and redrawn[0].shape[0] % expected == 0:
            # the tiles came back as one batch: split it the way it was made
            per_tile = redrawn[0].shape[0] // expected
            redrawn = list(redrawn[0].split(per_tile, dim=0))
        if len(redrawn) != expected:
            has = f"{len(stitchers)} stitchers have" if len(stitchers) > 1 else "the stitcher has"
            raise ValueError(
                f"Tiled Upscale Stitch got {len(redrawn)} tiles and {has} {expected}. "
                "Send every tile from Tiled Upscale through the same nodes, in order."
            )

        pictures = []
        diagnostics = []
        start = 0
        for item, count in zip(stitchers, counts):
            notes = []
            pictures.append(_join(
                redrawn[start:start + count], item, strength,
                align=do_align, color_match=mode,
                max_shift=max_shift, blend_band=band,
                align_mode=align_mode, diagnostics=notes,
            ))
            if notes:
                if len(stitchers) > 1:
                    diagnostics.append(f"--- Picture {len(pictures)} ---")
                diagnostics.extend(notes)
            start += count
        return io.NodeOutput(pictures, "\n".join(diagnostics))


NODE_CLASS_MAPPINGS = {"QG_TiledUpscaleStitch": QGTiledUpscaleStitch}
NODE_DISPLAY_NAME_MAPPINGS = {"QG_TiledUpscaleStitch": "Tiled Upscale Stitch"}
