# -*- coding: utf-8 -*-
"""QG_TilePlanner —— 通用分块布局规划（纯计算，不碰模型、不碰像素）。

输入一张图和目标长边，按比例算出输出尺寸；再在目标块尺寸附近枚举 32 像素
对齐的候选块，挑一个「相邻块有足够重叠、总采样面积最小、块数最少」的布局。

这是从几何约束推导出来的独立实现：分块之间必须留 overlap 的重叠供后续羽化，
块边长按 32 对齐（扩散模型 latent 的 8 倍下采样再对齐），评分优先省显存。

输出 QG_TILE_PLAN 是运行期对象，供 QG_TileBlend 直接连线使用；另有可读文本
和块数两个普通输出，方便在界面上查看。
"""

from __future__ import annotations

import math

import torch

from comfy_api.latest import io


QG_TILE_PLAN = io.Custom("QG_TILE_PLAN")


def _ceil32(value: float) -> int:
    """向上取到 32 的整数倍，且不小于 32。"""
    return max(32, int(math.ceil(float(value) / 32.0)) * 32)


def _axis_options(length: int, target: int, overlap: int):
    """列出一条轴上所有可行的切分方案（每个方案是 [(start, end), ...]）。"""
    length = max(32, int(length))
    target = max(256, int(target))
    overlap = max(0, min(int(overlap), target // 2))
    options = []

    # 整图放得下目标块时，单块是最省事也最省面积的方案。
    if length <= target:
        options.append(((0, length),))

    lower = max(128, target - 512)
    upper = target + 512
    floor_step = max(1, min(512, length, target) - overlap)
    max_count = max(2, int(math.ceil((length - overlap) / float(floor_step))))

    for count in range(2, max_count + 1):
        needed = _ceil32((length + overlap * (count - 1)) / float(count))
        candidates = {needed, max(needed, _ceil32(lower))}
        for size in sorted(candidates):
            if size < min(lower, length) or size > upper or size >= length:
                continue
            starts = [int(round(i * (length - size) / float(count - 1))) for i in range(count)]
            # 相邻两块起点距离不能超过 size-overlap，否则中间会出现没覆盖到的缝。
            if any(b - a > size - overlap for a, b in zip(starts, starts[1:])):
                continue
            options.append(tuple((start, start + size) for start in starts))
    return options


def _pick_layout(width: int, height: int, target: int, overlap: int):
    """从横轴/纵轴候选里挑综合最优的一组，返回 xs, ys。"""
    xs_options = _axis_options(width, target, overlap)
    ys_options = _axis_options(height, target, overlap)
    if not xs_options or not ys_options:
        return ((0, width),), ((0, height),)

    best = None
    best_key = None
    for xs in xs_options:
        for ys in ys_options:
            tile_w = xs[0][1] - xs[0][0]
            tile_h = ys[0][1] - ys[0][0]
            sampled_area = _ceil32(tile_w) * _ceil32(tile_h) * len(xs) * len(ys)
            count = len(xs) * len(ys)
            key = (
                sampled_area,
                count,
                abs(max(tile_w, tile_h) - target),
                abs(tile_w - tile_h),
            )
            if best_key is None or key < best_key:
                best_key = key
                best = (xs, ys)
    return best if best is not None else (((0, width),), ((0, height),))


class QGTilePlanner(io.ComfyNode):
    CATEGORY = "QG-tools/Tiling"
    DESCRIPTION = (
        "Plan overlapping tiles for any image. Scales the source to the requested "
        "long edge, then searches 32-aligned tile sizes near the target and picks "
        "the layout with the least total sampled area and fewest tiles. Pure "
        "geometry: no model loading, no pixel changes."
    )
    SEARCH_ALIASES = [
        "tile plan", "tile layout", "split into tiles", "tiling grid", "patch grid",
        "crop grid", "tile calculator", "分块规划", "切块计算", "分块布局", "分块网格", "qg",
    ]

    @classmethod
    def define_schema(cls):
        return io.Schema(
            node_id="QG_TilePlanner",
            display_name="Tile Planner",
            category=cls.CATEGORY,
            description=cls.DESCRIPTION,
            search_aliases=cls.SEARCH_ALIASES,
            inputs=[
                io.Image.Input(
                    "image",
                    tooltip="Source image; only its width and height are read.",
                ),
                io.Int.Input(
                    "long_edge", default=3072, min=256, max=16384, step=64,
                    display_mode=io.NumberDisplay.slider,
                    tooltip="Long edge of the output canvas. The short edge follows the source aspect ratio.",
                ),
                io.Int.Input(
                    "tile_size", default=3072, min=256, max=8192, step=64,
                    display_mode=io.NumberDisplay.slider,
                    tooltip="Preferred tile edge. The planner may pick a nearby 32-aligned size.",
                ),
                io.Int.Input(
                    "overlap", default=256, min=0, max=2048, step=32, optional=True,
                    tooltip="Minimum overlap in pixels between neighbouring tiles, reserved for feather blending.",
                ),
            ],
            outputs=[
                QG_TILE_PLAN.Output(
                    "plan",
                    tooltip="Runtime layout object. Wire it into Tile Blend; it cannot be saved in a workflow file.",
                ),
                io.String.Output(
                    "info",
                    tooltip="Human-readable summary: output size, actual tile size and grid.",
                ),
                io.Int.Output(
                    "tile_count",
                    tooltip="Number of tiles per image frame.",
                ),
            ],
        )

    @classmethod
    def execute(cls, image, long_edge=3072, tile_size=3072, overlap=256):
        if image is None or image.ndim != 4 or image.shape[0] == 0:
            raise ValueError("Tile Planner: a non-empty IMAGE batch is required.")
        height, width = int(image.shape[1]), int(image.shape[2])
        long_edge = max(256, int(long_edge))
        tile_size = max(256, int(tile_size))
        overlap = max(0, min(int(overlap or 0), tile_size // 2))

        scale = long_edge / float(max(width, height))
        # 画布边长对齐到 32：整图放得下时是单块，块边长就是画布边长；
        # 不对齐的话 VAE 会居中裁边，拼回时块与块之间就错位了。
        out_w = _ceil32(width * scale)
        out_h = _ceil32(height * scale)
        xs, ys = _pick_layout(out_w, out_h, tile_size, overlap)

        actual_w = xs[0][1] - xs[0][0]
        actual_h = ys[0][1] - ys[0][0]
        info = "输出 %dx%d | 分块 %dx%d | %d行x%d列 | 重叠 %d" % (
            out_w, out_h, actual_w, actual_h, len(ys), len(xs), overlap,
        )
        plan = {
            "xs": xs,
            "ys": ys,
            "width": out_w,
            "height": out_h,
            "overlap": overlap,
            "info": info,
        }
        return io.NodeOutput(plan, info, len(xs) * len(ys))


NODE_CLASS_MAPPINGS = {"QG_TilePlanner": QGTilePlanner}
NODE_DISPLAY_NAME_MAPPINGS = {"QG_TilePlanner": "Tile Planner"}
