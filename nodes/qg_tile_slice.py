# -*- coding: utf-8 -*-
"""QG_TileSlice —— 通用切块：按布局把一张图切成 IMAGE batch。

和 QG_TilePlanner / QG_TileBlend 共用一套口径：布局对象来自规划节点，
或由长边 / 块尺寸 / 重叠量临时算。输出是**单个** IMAGE batch（不是 LIST），
块按行优先排列，直接喂给 QG_TileBlend 或任何逐块采样链路。

纯张量切片，不加载模型、不绑定任何生成模型。
"""

from __future__ import annotations

import torch

from comfy_api.latest import io


from .qg_tile_planner import QG_TILE_PLAN, _ceil32, _pick_layout


def _pad_right_bottom(image, width: int, height: int):
    """右下角复制边缘，把画布补到目标尺寸；目标更小时原样返回。"""
    b, h, w, c = image.shape
    if h >= height and w >= width:
        return image
    pad_h, pad_w = max(0, height - h), max(0, width - w)
    x = image.permute(0, 3, 1, 2)
    x = torch.nn.functional.pad(x, (0, pad_w, 0, pad_h), mode="replicate")
    return x.permute(0, 2, 3, 1)


class QGTileSlice(io.ComfyNode):
    CATEGORY = "QG-tools/Tiling"
    DESCRIPTION = (
        "Cut an image into overlapping tiles as a single IMAGE batch, in row-major "
        "order. Shares the layout format of Tile Planner and Tile Blend; accepts "
        "either a runtime layout object or long-edge / tile-size / overlap values. "
        "Pure tensor slicing, no model dependency."
    )
    SEARCH_ALIASES = [
        "tile slice", "slice tiles", "cut tiles", "image tile crop", "split image into tiles",
        "tile crop", "patch crop", "分块切片", "切块", "图像切块", "按布局切块", "qg",
    ]

    @classmethod
    def define_schema(cls):
        return io.Schema(
            node_id="QG_TileSlice",
            display_name="Tile Slice",
            category=cls.CATEGORY,
            description=cls.DESCRIPTION,
            search_aliases=cls.SEARCH_ALIASES,
            inputs=[
                io.Image.Input(
                    "image",
                    tooltip="Source image. Only the first frame is sliced; keep a 1-frame batch.",
                ),
                QG_TILE_PLAN.Input(
                    "plan", optional=True,
                    tooltip="Layout from Tile Planner. When omitted, long_edge / tile_size / overlap are used.",
                ),
                io.Int.Input(
                    "long_edge", default=3072, min=256, max=16384, step=64, optional=True,
                    tooltip="Long edge of the working canvas when no layout object is connected.",
                ),
                io.Int.Input(
                    "tile_size", default=3072, min=256, max=8192, step=64, optional=True,
                    tooltip="Preferred tile edge when no layout object is connected.",
                ),
                io.Int.Input(
                    "overlap", default=256, min=0, max=2048, step=32, optional=True,
                    tooltip="Overlap between neighbouring tiles when no layout object is connected.",
                ),
                io.Boolean.Input(
                    "resize_to_plan", default=True,
                    tooltip="Scale the source to the planned canvas before slicing. Off slices source pixels directly.",
                ),
                io.Int.Input(
                    "only_tile", default=0, min=0, max=4096, step=1, optional=True,
                    tooltip=(
                        "0 returns every tile. N returns only tile N (1-based, row-major), "
                        "handy for testing sampler settings on a single tile. A single tile "
                        "cannot be blended back, so leave this at 0 for the full chain."
                    ),
                ),
            ],
            outputs=[
                io.Image.Output(
                    "tiles",
                    tooltip="One IMAGE batch in row-major order, ready for per-tile sampling or Tile Blend.",
                ),
                io.Int.Output(
                    "tile_count",
                    tooltip="Number of tiles produced.",
                ),
                io.String.Output(
                    "info",
                    tooltip="Human-readable summary of the layout actually used.",
                ),
                QG_TILE_PLAN.Output(
                    "plan",
                    tooltip="The exact layout used for slicing. Wire it into Tile Blend for a guaranteed match.",
                ),
            ],
        )

    @classmethod
    def execute(
        cls, image, plan=None, long_edge=3072, tile_size=3072, overlap=256,
        resize_to_plan=True, only_tile=0,
    ):
        if image is None or image.ndim != 4 or image.shape[0] == 0:
            raise ValueError("Tile Slice: a non-empty IMAGE batch is required.")
        source = image[0:1]
        height, width = int(source.shape[1]), int(source.shape[2])

        if plan is not None:
            xs = [tuple(pair) for pair in plan.get("xs", [])]
            ys = [tuple(pair) for pair in plan.get("ys", [])]
            out_w, out_h = int(plan.get("width", width)), int(plan.get("height", height))
        else:
            long_edge = max(256, int(long_edge or 3072))
            tile_size = max(256, int(tile_size or 3072))
            overlap = max(0, min(int(overlap or 0), tile_size // 2))
            if resize_to_plan:
                scale = long_edge / float(max(width, height))
                out_w, out_h = _ceil32(width * scale), _ceil32(height * scale)
            else:
                # 不缩放：内容像素原样保留，只把画布补到 32 对齐。
                out_w, out_h = _ceil32(width), _ceil32(height)
            xs, ys = _pick_layout(out_w, out_h, tile_size, overlap)

        if not xs or not ys:
            raise ValueError("Tile Slice: the tile layout is empty.")

        work = source
        if (int(work.shape[1]), int(work.shape[2])) != (out_h, out_w):
            if resize_to_plan:
                work = torch.nn.functional.interpolate(
                    work.permute(0, 3, 1, 2), size=(out_h, out_w),
                    mode="bicubic", align_corners=False,
                ).permute(0, 2, 3, 1).clamp_(0.0, 1.0)
            else:
                # 不缩放时只补右下角，内容像素原样保留。
                work = _pad_right_bottom(work, out_w, out_h)

        tiles = []
        piece_shape = None
        for top, bottom in ys:
            for left, right in xs:
                left, top = max(0, left), max(0, top)
                right, bottom = min(work.shape[2], right), min(work.shape[1], bottom)
                if right <= left or bottom <= top:
                    raise ValueError(
                        "Tile Slice: a tile falls outside the image (%d,%d)-(%d,%d); "
                        "the layout does not match this picture. Turn resize_to_plan on, "
                        "or connect a layout planned from this picture." % (left, top, right, bottom)
                    )
                piece = work[:, top:bottom, left:right, :]
                # 布局与图尺寸不符时边缘块会被裁窄，尺寸不再统一；
                # 在这里说清楚，别让下游的 torch.cat 抛裸错误。
                if piece_shape is None:
                    piece_shape = (int(piece.shape[1]), int(piece.shape[2]))
                elif (int(piece.shape[1]), int(piece.shape[2])) != piece_shape:
                    raise ValueError(
                        "Tile Slice: tiles came out at different sizes (%dx%d and %dx%d); "
                        "the layout does not fit this picture. Turn resize_to_plan on, "
                        "or connect a layout planned from this picture."
                        % (piece_shape[0], piece_shape[1], int(piece.shape[1]), int(piece.shape[2]))
                    )
                tiles.append(piece)
        total = len(tiles)
        only_tile = max(0, int(only_tile or 0))
        if only_tile > total:
            raise ValueError(
                "Tile Slice: only_tile=%d but the layout has %d tiles." % (only_tile, total)
            )
        if only_tile > 0:
            tiles = [tiles[only_tile - 1]]
        batch = torch.cat(tiles, dim=0)
        if only_tile > 0:
            info = "第 %d/%d 块 | 画布 %dx%d | %d行x%d列" % (
                only_tile, total, out_w, out_h, len(ys), len(xs),
            )
        else:
            info = "切出 %d 块 | 画布 %dx%d | %d行x%d列" % (
                total, out_w, out_h, len(ys), len(xs),
            )
        if plan is None:
            plan = {
                "xs": xs, "ys": ys, "width": out_w, "height": out_h,
                "overlap": overlap, "info": info,
            }
        return io.NodeOutput(batch, len(tiles), info, plan)


NODE_CLASS_MAPPINGS = {"QG_TileSlice": QGTileSlice}
NODE_DISPLAY_NAME_MAPPINGS = {"QG_TileSlice": "Tile Slice"}
