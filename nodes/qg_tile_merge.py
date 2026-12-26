# -*- coding: utf-8 -*-
"""QG_TileMerge — 高级拼回：多频段融合 / 全局自洽校色 / 最优接缝 / 邻域配准。

与 QG_TiledUpscaleStitch 的分工：那个是 QG 切块的原配拼回（参数少、默认路径），
这个把融合方式、校色方式、配准、接缝与边缘修复全部开放，并附带接缝质量分数，
适合调参与批量对比。两者都接 QG 切块节点输出的 QG_TILE_STITCHER。

前端折叠见 web/qg_tile_merge/index.js（默认只显示 融合方式 + 校色方式 两行，
其余收进「高级选项」开关）。算法本体在 _qg_tile_merge_helpers.py。
"""
from __future__ import annotations

from comfy_api.latest import io

from ._qg_tile_merge_helpers import merge_tiles, parse_stitcher, seam_metrics

_BLEND_MODES = ("multi_band", "gaussian", "linear", "none")
_COLOR_FITS = ("overlap", "histogram", "none")
_ALIGN_MODES = ("off", "translation")
_SEAM_MODES = ("none", "dp")


def _one(value, default):
    """is_input_list 节点把标量控件包成单元素列表，这里拆回标量。"""
    if isinstance(value, (list, tuple)):
        return value[0] if value else default
    return value if value is not None else default


def _int(value, default):
    try:
        return int(_one(value, default))
    except (TypeError, ValueError):
        return default


def _float(value, default):
    try:
        return float(_one(value, default))
    except (TypeError, ValueError):
        return default


def _choice(value, default, options):
    item = str(_one(value, default))
    return item if item in options else default


class QGTileMerge(io.ComfyNode):
    """把 QG 切块的重绘块拼回成品图，开放融合 / 校色 / 配准 / 接缝高级参数并输出接缝分数。"""

    CATEGORY = "QG-tools/Tiling"
    DESCRIPTION = (
        "Merges redrawn tiles from a QG tiling node back into one image, with the "
        "advanced controls QG_TiledUpscaleStitch keeps fixed: multi-band / gaussian / "
        "linear / none blending, overlap / histogram colour fitting, optional wavelet "
        "finish, neighbour phase-correlation alignment, minimum-energy DP seams, narrow "
        "exclusive blend bands and edge band repair. Also returns a no-reference seam "
        "score (lower is less visible) and a per-step diagnostics report."
    )
    SEARCH_ALIASES = [
        "tile merge", "seam tile merge", "advanced stitch", "multi band blend",
        "dp seam", "seam score", "拼回", "切块拼回", "切块拼回(高级)", "切块拼回高级", "接缝拼回", "高级拼回", "融合", "多频段", "接缝",
    ]

    @classmethod
    def define_schema(cls):
        return io.Schema(
            node_id="QG_TileMerge",
            display_name="Seam Tile Merge",
            category=cls.CATEGORY,
            description=cls.DESCRIPTION,
            search_aliases=cls.SEARCH_ALIASES,
            is_input_list=True,
            inputs=[
                io.Image.Input(
                    "tiles",
                    tooltip="The redrawn tiles in the same order the split produced them. "
                            "Each tile may carry a batch; frames are merged independently. A "
                            "tile that came back at another size is fitted to its place.",
                ),
                io.Custom("QG_TILE_STITCHER").Input(
                    "stitcher",
                    tooltip="Stitcher from a QG tiling node (Tiled Upscale, Square Tiled "
                            "Upscale or SeamLab Tile Split). Required: the plan defines the "
                            "grid, result size and source tiles.",
                ),
                io.Combo.Input(
                    "blend_mode", options=list(_BLEND_MODES), default="multi_band",
                    optional=True,
                    tooltip="multi_band = Laplacian pyramid (wide low-frequency fade, "
                            "narrow high-frequency fade); gaussian = smoothstep weight; "
                            "linear = triangle weight; none = later tile overwrites.",
                ),
                io.Combo.Input(
                    "color_fit", options=list(_COLOR_FITS), default="overlap",
                    optional=True,
                    tooltip="overlap = joint least-squares gain/bias across shared bands; "
                            "histogram = per-channel CDF match to the source tiles; none = off.",
                ),
                io.Float.Input(
                    "color_strength", default=1.0, min=0.0, max=1.0, step=0.05,
                    optional=True,
                    tooltip="Strength of the overlap colour fit or histogram match; 0 is off.",
                ),
                io.Float.Input(
                    "blend_strength", default=1.0, min=0.0, max=1.0, step=0.05,
                    optional=True,
                    tooltip="Interpolates between hard overwrite (0) and full blend (1).",
                ),
                io.Float.Input(
                    "final_wavelet", default=0.0, min=0.0, max=1.0, step=0.05,
                    optional=True,
                    tooltip="Optional low-frequency colour match of the finished image to the "
                            "source image; keeps high-frequency detail. 0 is off.",
                ),
                io.Combo.Input(
                    "align_mode", options=list(_ALIGN_MODES), default="off",
                    optional=True,
                    tooltip="translation = phase correlation against already placed "
                            "neighbours, removes sub-pixel sampler drift; skipped tiles are "
                            "listed in diagnostics.",
                ),
                io.Int.Input(
                    "max_align_shift", default=64, min=1, max=256, step=1, optional=True,
                    tooltip="A tile whose estimated shift exceeds this many pixels is treated "
                            "as unreliable and left unshifted.",
                ),
                io.Combo.Input(
                    "seam_mode", options=list(_SEAM_MODES), default="none",
                    optional=True,
                    tooltip="none = blend by weights; dp = minimum-energy seam path inside "
                            "the overlap (only with gaussian / linear blending).",
                ),
                io.Int.Input(
                    "blend_band", default=0, min=0, max=256, step=8, optional=True,
                    tooltip="0 = full-overlap symmetric gradient; above 0 = narrow exclusive "
                            "band in pixels (gaussian / linear only): the later tile owns the "
                            "overlap body and only a band this wide fades at the seam.",
                ),
                io.Int.Input(
                    "edge_fix", default=0, min=0, max=16, step=1, optional=True,
                    tooltip="Repairs abnormally dark outer edge bands of each tile "
                            "(diffusion edge artifact) in pixels; 0 is off.",
                ),
            ],
            outputs=[
                io.Image.Output(
                    "image",
                    tooltip="The finished image; a multi-frame batch comes back as a batch.",
                ),
                io.String.Output(
                    "diagnostics",
                    tooltip="Per-step summary of alignment, colour fit, seams and blending, "
                            "followed by the seam evaluation report; multi-frame runs are "
                            "listed per frame.",
                ),
                io.Float.Output(
                    "seam_score",
                    tooltip="No-reference seam index (lower = seams less visible); the mean "
                            "over frames when several frames are merged.",
                ),
            ],
        )

    @classmethod
    def execute(cls, tiles, stitcher, blend_mode="multi_band", color_fit="overlap",
                color_strength=1.0, blend_strength=1.0, final_wavelet=0.0,
                align_mode="off", max_align_shift=64, seam_mode="none",
                blend_band=0, edge_fix=0):
        st = _one(stitcher, None)
        if st is None:
            raise ValueError(
                "QG_TileMerge: stitcher is required. Connect the stitcher output of a QG "
                "tiling node (Tiled Upscale / Square Tiled Upscale / SeamLab Tile Split)."
            )
        image, diagnostics = merge_tiles(
            tiles=tiles,
            stitcher=st,
            blend_mode=_choice(blend_mode, "multi_band", _BLEND_MODES),
            color_fit=_choice(color_fit, "overlap", _COLOR_FITS),
            align_mode=_choice(align_mode, "off", _ALIGN_MODES),
            max_shift=_int(max_align_shift, 64),
            seam_mode=_choice(seam_mode, "none", _SEAM_MODES),
            blend_band=_int(blend_band, 0),
            color_strength=_float(color_strength, 1.0),
            final_wavelet=_float(final_wavelet, 0.0),
            edge_fix=_int(edge_fix, 0),
            blend_strength=_float(blend_strength, 1.0),
        )
        # 把真实 plan 交给评估器：非方形 tile 与切块时用的网格一致，不按方形重建。
        plan, _, _ = parse_stitcher(st)
        frames = int(image.shape[0])
        if frames <= 1:
            score, report = seam_metrics(image, None, plan=plan)
        else:
            scores, reports = [], []
            for index in range(frames):
                frame_score, frame_report = seam_metrics(image[index:index + 1], None, plan=plan)
                scores.append(frame_score)
                reports.append(frame_report)
            score = float(sum(scores) / len(scores))
            report = reports[0] + "\n  batch: %d 帧独立拼回，seam_index 取平均 %.4f（逐帧：%s）" % (
                frames, score, ", ".join("%.4f" % item for item in scores))
        return io.NodeOutput(image, diagnostics + "\n" + report, score)


NODE_CLASS_MAPPINGS = {"QG_TileMerge": QGTileMerge}
NODE_DISPLAY_NAME_MAPPINGS = {"QG_TileMerge": "Seam Tile Merge"}
