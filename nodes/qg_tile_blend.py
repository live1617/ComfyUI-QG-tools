# -*- coding: utf-8 -*-
"""QG_TileBlend —— 通用分块羽化拼回（不绑定任何生成模型）。

把一批「按行优先排列」的分块图像拼成一整张：
1. 可选：用 ECC 把每块配准回参考图对应区域（全局仿射 + 局部网格平移），
   抵消生成式重绘造成的轻微位移；
2. 可选：把每块的低频颜色统计量对齐到参考图；
3. 沿块边界用互补斜坡加权累加——任意一点上相邻两块权重之和恒为 1，
   四块交汇的角点也不会露出接缝。

输入既可以是 QG_TilePlanner 的布局对象，也可以只给行列数 + 重叠量，
所以任何来源的分块结果（含普通切块超分）都能用它拼回。
"""

from __future__ import annotations

import math

import cv2
import numpy as np
import torch

from comfy_api.latest import io


from .qg_tile_planner import QG_TILE_PLAN
from ._qg_tile_finish_helpers import (  # noqa: F401
    COLOUR_MODES, register_tile as _register_tile, colour_transfer as _colour_transfer,
)


_COLOUR_MODES = COLOUR_MODES


def _ramp(intervals, index: int, feather: int):
    """一块在某一轴上的可见区间和互补权重。"""
    start, end = intervals[index]
    left_mid = (intervals[index - 1][1] + start) / 2.0 if index > 0 else None
    right_mid = (end + intervals[index + 1][0]) / 2.0 if index + 1 < len(intervals) else None
    span = max(0, int(feather))
    keep_lo = max(start, int(math.floor(left_mid - span / 2.0))) if left_mid is not None else start
    keep_hi = min(end, int(math.ceil(right_mid + span / 2.0))) if right_mid is not None else end
    keep_lo = max(start, min(end, keep_lo))
    keep_hi = max(keep_lo, min(end, keep_hi))

    positions = np.arange(keep_lo, keep_hi, dtype=np.float32) + 0.5
    weights = np.ones(len(positions), dtype=np.float32)
    if span > 0:
        if left_mid is not None:
            weights *= np.clip((positions - left_mid + span / 2.0) / span, 0.0, 1.0)
        if right_mid is not None:
            weights *= np.clip((right_mid + span / 2.0 - positions) / span, 0.0, 1.0)
    return keep_lo, keep_hi, weights


def _grid_layout(tile_size: int, count: int, overlap: int):
    """没有布局对象时，由已知块尺寸和重叠量推出整条轴的切分。"""
    tile_size = max(1, int(tile_size))
    count = max(1, int(count))
    overlap = max(0, min(int(overlap or 0), tile_size - 1)) if count > 1 else 0
    step = tile_size - overlap
    return tuple((i * step, i * step + tile_size) for i in range(count))


def _min_overlap(intervals) -> int:
    """布局里相邻块的最小重叠宽度；单块时返回 None。"""
    if len(intervals) < 2:
        return None
    tile_size = min(end - start for start, end in intervals)
    return min(tile_size - (b[0] - a[0]) for a, b in zip(intervals, intervals[1:]))


class QGTileBlend(io.ComfyNode):
    CATEGORY = "QG-tools/Tiling"
    DESCRIPTION = (
        "Blend tiled images back into one picture. Optional ECC registration "
        "aligns each generated tile to the reference; complementary feather "
        "ramps keep neighbouring weights summing to one, so seams disappear "
        "even at four-tile intersections. Works with any tiled image source."
    )
    SEARCH_ALIASES = [
        "tile blend", "stitch tiles", "feather blend", "tile stitch", "seamless merge",
        "image stitch", "tile merge", "分块拼回", "羽化拼接", "无缝拼接", "切块合并", "qg",
    ]

    @classmethod
    def define_schema(cls):
        return io.Schema(
            node_id="QG_TileBlend",
            display_name="Tile Blend",
            category=cls.CATEGORY,
            description=cls.DESCRIPTION,
            search_aliases=cls.SEARCH_ALIASES,
            inputs=[
                io.Image.Input(
                    "tiles",
                    tooltip="Tiles in row-major order. Every frame of output consumes rows x columns tiles.",
                ),
                io.Image.Input(
                    "reference", optional=True,
                    tooltip="Whole target image used for ECC alignment and colour matching. Omit for plain blending.",
                ),
                QG_TILE_PLAN.Input(
                    "plan", optional=True,
                    tooltip="Exact layout from Tile Planner. When omitted, rows/columns/overlap are used instead.",
                ),
                io.Int.Input(
                    "columns", default=2, min=1, max=64, optional=True,
                    tooltip="Number of tile columns when no layout object is connected.",
                ),
                io.Int.Input(
                    "rows", default=2, min=1, max=64, optional=True,
                    tooltip="Number of tile rows when no layout object is connected.",
                ),
                io.Int.Input(
                    "overlap", default=256, min=0, max=2048, step=32, optional=True,
                    tooltip="Overlap between tiles when no layout object is connected.",
                ),
                io.Int.Input(
                    "feather", default=96, min=0, max=1024, step=8, optional=True,
                    tooltip="Width of the complementary blend ramp around each boundary. 0 disables feathering.",
                ),
                io.Combo.Input(
                    "color_match", options=list(_COLOUR_MODES), default="none",
                    tooltip="Low-frequency colour transfer from the reference: none / wavelet / lab / adain / mkl.",
                ),
                io.Boolean.Input(
                    "align", default=True,
                    tooltip="Register each tile to the matching reference region with ECC before blending.",
                ),
            ],
            outputs=[
                io.Image.Output(
                    "image",
                    tooltip="Reassembled images; frame count equals the tile batch size divided by rows x columns.",
                ),
            ],
        )

    @classmethod
    def execute(
        cls, tiles, reference=None, plan=None, columns=2, rows=2, overlap=256,
        feather=96, color_match="none", align=True,
    ):
        if tiles is None or tiles.ndim != 4 or tiles.shape[0] == 0:
            raise ValueError("Tile Blend: a non-empty IMAGE batch of tiles is required.")
        color_match = str(color_match)
        if color_match not in _COLOUR_MODES:
            raise ValueError("Tile Blend: unknown colour match mode '%s'." % color_match)
        feather = max(0, int(feather or 0))

        if plan is not None:
            xs = [tuple(pair) for pair in plan.get("xs", [])]
            ys = [tuple(pair) for pair in plan.get("ys", [])]
            overlap = int(plan.get("overlap", overlap or 0))
        else:
            columns, rows = max(1, int(columns or 2)), max(1, int(rows or 2))
            tile_h, tile_w = int(tiles.shape[1]), int(tiles.shape[2])
            xs = _grid_layout(tile_w, columns, overlap or 0)
            ys = _grid_layout(tile_h, rows, overlap or 0)

        if not xs or not ys:
            raise ValueError("Tile Blend: the tile layout is empty.")
        per_frame = len(xs) * len(ys)
        if tiles.shape[0] % per_frame != 0:
            raise ValueError(
                "Tile Blend: got %d tiles but the layout needs %d per frame."
                % (tiles.shape[0], per_frame)
            )

        out_w = int(max(end for _, end in xs))
        out_h = int(max(end for _, end in ys))

        # 羽化斜坡必须落在重叠区内，否则非重叠区权重不足 1，会留下暗缝。
        for intervals in (xs, ys):
            available = _min_overlap(intervals)
            if available is not None:
                feather = min(feather, max(0, available))

        x_ramps = [_ramp(xs, i, feather) for i in range(len(xs))]
        y_ramps = [_ramp(ys, i, feather) for i in range(len(ys))]
        result = np.zeros((tiles.shape[0] // per_frame, out_h, out_w, 3), dtype=np.float32)
        tile_batch = tiles.detach().cpu().numpy().astype(np.float32)
        ref_batch = (
            reference.detach().cpu().numpy().astype(np.float32)
            if reference is not None and reference.ndim == 4 and reference.shape[0] > 0
            else None
        )

        for frame_index in range(result.shape[0]):
            canvas = result[frame_index]
            coverage = np.zeros((out_h, out_w), dtype=np.float32)
            ref_frame = None
            if ref_batch is not None:
                ref_frame = ref_batch[min(frame_index, ref_batch.shape[0] - 1), ..., :3]
                if ref_frame.shape[:2] != (out_h, out_w):
                    ref_frame = cv2.resize(ref_frame, (out_w, out_h), interpolation=cv2.INTER_CUBIC)
            for row, (top, bottom) in enumerate(ys):
                y0, y1, wy = y_ramps[row]
                for col, (left, right) in enumerate(xs):
                    x0, x1, wx = x_ramps[col]
                    tile = tile_batch[frame_index * per_frame + row * len(xs) + col, ..., :3].copy()
                    want_h, want_w = bottom - top, right - left
                    if tile.shape[:2] != (want_h, want_w):
                        tile = cv2.resize(tile, (want_w, want_h), interpolation=cv2.INTER_CUBIC)
                    np.clip(tile, 0.0, 1.0, out=tile)
                    guide = None
                    if ref_frame is not None:
                        guide = ref_frame[top:bottom, left:right]
                        if guide.shape[:2] != tile.shape[:2]:
                            guide = cv2.resize(guide, (want_w, want_h), interpolation=cv2.INTER_CUBIC)
                    if guide is not None:
                        tile = _register_tile(guide, tile, bool(align))
                        tile = _colour_transfer(tile, guide, color_match)
                    visible = tile[y0 - top:y1 - top, x0 - left:x1 - left]
                    weight = wy[:, None] * wx[None, :]
                    canvas[y0:y1, x0:x1] += visible * weight[..., None]
                    coverage[y0:y1, x0:x1] += weight
            # 兜底：极少数像素没被任何块盖住（手动给错行列数/重叠）时回退参考图，
            # 不接参考就保持原样（黑）。覆盖区权重和本应恒为 1，不受影响。
            if ref_frame is not None:
                missing = coverage <= 1e-8
                if missing.any():
                    canvas[missing] = ref_frame[missing]
            np.clip(canvas, 0.0, 1.0, out=canvas)

        return io.NodeOutput(torch.from_numpy(result))


NODE_CLASS_MAPPINGS = {"QG_TileBlend": QGTileBlend}
NODE_DISPLAY_NAME_MAPPINGS = {"QG_TileBlend": "Tile Blend"}
