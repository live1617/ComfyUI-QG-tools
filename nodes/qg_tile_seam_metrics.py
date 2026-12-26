# -*- coding: utf-8 -*-
"""QG_TileSeamMetrics — 无参考接缝质量评估：衡量拼回后接缝的可见度（分数越低越好）。

移植自同工作区自研 ComfyUI-SeamLab 的 SEAM_SeamMetrics；算法本体在
_qg_tile_merge_helpers.seam_metrics（与 QG_TileMerge 的 seam_score 输出同一套评估）。
接切块节点的缝合器时按其真实网格（非方形块、方形块均可）算接缝位置；不接时按
tile_size / overlap 重建方形网格。接参考图时额外给出 PSNR / MAE。
多帧输入逐帧独立评估，分数取平均。
"""
from __future__ import annotations

from comfy_api.latest import io

from ._qg_tile_merge_helpers import parse_stitcher, rgb, seam_metrics

_NAME = "QG_TileSeamMetrics"


def _one(value, default=None):
    """标量控件/stitcher 被包成单元素列表时拆回；空列表给 default。"""
    if isinstance(value, (list, tuple)):
        return value[0] if value else default
    return value if value is not None else default


def _int(value, default):
    try:
        return int(_one(value, default))
    except (TypeError, ValueError):
        return default


class QGTileSeamMetrics(io.ComfyNode):
    """衡量拼回接缝的可见度：分数越低接缝越不可见；可选参考图输出 PSNR / MAE。"""

    CATEGORY = "QG-tools/Tiling"
    DESCRIPTION = (
        "Measures how visible tile seams are in a finished image without a reference: "
        "compares gradient discontinuity and Lab colour jumps inside the expected tile "
        "overlap bands against the image's own in-tile baseline, and returns a seam index "
        "(lower means less visible seams) plus a detailed report. Connect a tiling node's "
        "stitcher to evaluate against its real grid (non-square and square tiles alike); "
        "leave it unplugged to rebuild a square grid from Tile Size and Overlap. Connect "
        "Reference to also get PSNR / MAE against a clean source."
    )
    SEARCH_ALIASES = [
        "seam metrics", "seam score", "seam check", "seam quality", "tile seams",
        "seam evaluation", "接缝评估", "接缝评分", "接缝质量", "接缝指标", "评估", "接缝", "qg",
    ]

    @classmethod
    def define_schema(cls):
        return io.Schema(
            node_id=_NAME,
            display_name="Seam Metrics",
            category=cls.CATEGORY,
            description=cls.DESCRIPTION,
            search_aliases=cls.SEARCH_ALIASES,
            inputs=[
                io.Image.Input("image", tooltip="The finished image to evaluate."),
                io.Image.Input(
                    "reference", optional=True,
                    tooltip="Optional clean source (original or before picture) for PSNR / MAE comparison.",
                ),
                io.Int.Input(
                    "tile_size", default=512, min=64, max=4096, step=64, optional=True,
                    tooltip="Tile side used when the picture was split. Ignored when a stitcher is connected.",
                ),
                io.Int.Input(
                    "overlap", default=128, min=0, max=2048, step=8, optional=True,
                    tooltip="Tile overlap used when the picture was split. Ignored when a stitcher is connected.",
                ),
                io.Custom("QG_TILE_STITCHER").Input(
                    "stitcher", optional=True,
                    tooltip="Optional stitcher from a QG tiling node: uses its real plan "
                            "(non-square and square tiles, real overlap) instead of Tile Size / Overlap.",
                ),
            ],
            outputs=[
                io.Float.Output(
                    "score",
                    tooltip="Seam index: lower means less visible seams; the mean over frames when "
                            "the picture is a batch.",
                ),
                io.String.Output(
                    "report",
                    tooltip="Detailed gradient / colour seam statistics; PSNR and MAE when a "
                            "reference is connected; per-frame blocks for batches.",
                ),
            ],
        )

    @classmethod
    def execute(cls, image, reference=None, tile_size=512, overlap=128, stitcher=None):
        st = _one(stitcher, None)
        plan = None
        if st is not None:
            plan, _, _ = parse_stitcher(st, node=_NAME)
        tile = _int(tile_size, 512)
        ov = _int(overlap, 128)
        img = rgb(image, _NAME)
        frames = int(img.shape[0])
        if frames <= 1:
            score, report = seam_metrics(image, reference, tile, ov, plan=plan, name=_NAME)
            return io.NodeOutput(score, report)
        refs = rgb(reference, _NAME) if reference is not None else None
        scores, blocks = [], []
        for index in range(frames):
            frame_ref = None
            if refs is not None:
                j = min(index, int(refs.shape[0]) - 1)
                frame_ref = refs[j:j + 1]
            frame_score, frame_report = seam_metrics(
                img[index:index + 1], frame_ref, tile, ov, plan=plan, name=_NAME)
            scores.append(frame_score)
            blocks.append("[frame %d/%d]\n%s" % (index + 1, frames, frame_report))
        mean_score = float(sum(scores) / len(scores))
        report = (
            "batch: %d 帧独立评估，seam_index 取平均 %.4f（逐帧：%s）\n" % (
                frames, mean_score, ", ".join("%.4f" % item for item in scores))
        ) + "\n".join(blocks)
        return io.NodeOutput(mean_score, report)


NODE_CLASS_MAPPINGS = {"QG_TileSeamMetrics": QGTileSeamMetrics}
NODE_DISPLAY_NAME_MAPPINGS = {"QG_TileSeamMetrics": "Seam Metrics"}
