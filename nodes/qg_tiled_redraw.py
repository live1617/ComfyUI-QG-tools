# -*- coding: utf-8 -*-
"""QG_TiledRedraw — 一体化「逐块采样拼回」重绘节点（输出尺寸不变，不放大）。

完全自写：不复制任何第三方代码。切块与拼回复用本包自己的模块：
  * 切块规划：本文件 plan_redraw_tiles（列数 / 行数 / 重叠率 / 倍数对齐）；
  * 拼回：_qg_tile_image_helpers._join（QG_TiledUpscaleStitch 的同一套
    羽化融合与 LAB 保色，plan 结构沿用 QG_TILE_STITCHER 契约）；
  * 逐块采样：ComfyUI 公开 API comfy.sample.sample（与 KSamplerAdvanced 的
    add_noise=enable / return_with_leftover_noise=disable 等价用法），
    每块 batch=1 单独 编码 → 采样 → 解码，绕开视频类 VAE 把 batch 当帧打包。

与 QG_TiledUpscale / QG_TiledUpscaleStitch 的分工：那两个是切块、拼回分体式
（中间接你自己的采样器）；本节点把切块、逐块采样、拼回做成一个节点，方便
「大图低显存低噪细化」。本节点不改变图像尺寸。
"""
from __future__ import annotations

import math

import torch
import torch.nn.functional as F

from comfy_api.latest import io

from ._qg_execution_helpers import raise_if_interrupted
from ._qg_tile_image_helpers import STITCHER_KIND, _join, _rgb

_NAME = "QG_TiledRedraw"


def _snap_up(value, multiple):
    """向上取整到 multiple 的倍数（至少一个 multiple）。"""
    m = max(1, int(multiple))
    return max(m, -(-int(value) // m) * m)


def _grid_multiple(vae, multiple):
    """把网格倍数对齐到 VAE 的空间压缩倍数。

    ComfyUI 的 VAE.encode 在 crop_input=True 时会先把像素居中裁到压缩倍数
    （8 / 16 / 32…）的整数倍。块边长若不是这个倍数的倍数，块会被悄悄裁小，
    解码后再被 _resample 拉回原块大小：几何偏了、边缘也糊。把网格先抬到
    压缩倍数的倍数，就从源头避免这次裁切。取不到压缩倍数时按 8 计。
    """
    multiple = max(1, int(multiple))
    compression = 8
    try:
        ratio = int(vae.spacial_compression_encode())
        if ratio > 1:
            compression = ratio
    except Exception:
        pass
    if compression > 1 and multiple % compression:
        multiple = -(-multiple // compression) * compression
    return multiple


def _axis_plan(length, count, overlap_rate, multiple):
    """一个轴上的分块规划：返回 (tile, starts, covered)。

    covered 是补足到 multiple 倍数后的工作尺寸（右侧/下侧多出来的像素只在
    内部参与采样，最后裁回原尺寸）。块尺寸恒为 multiple 的倍数；块起点在
    covered 内等距均分、首尾贴边。count=1 时整条轴就是一块。

    tile 向上取整到 multiple，而不是取最近：这样相邻块的实际重叠
    （tile - 步长）不会低于 overlap_rate * tile，符合「每块比步长多盖
    overlap_rate」的承诺（取最近在小图上会把重叠削成 0）。
    """
    multiple = max(1, int(multiple))
    covered = _snap_up(length, multiple)
    count = max(1, int(count))
    # 每条边至少要能放下一块 multiple，块数不能超过 covered // multiple
    count = min(count, max(1, covered // multiple))
    if count == 1:
        return covered, [0], covered
    rate = min(0.9, max(0.0, float(overlap_rate)))
    raw = covered / (1.0 + (count - 1) * (1.0 - rate))
    tile = max(multiple, int(math.ceil(raw / multiple - 1e-9)) * multiple)
    # 保证相邻块之间没有缝隙（均分步长不超过块边长）：count * tile >= covered
    while tile * count < covered:
        tile += multiple
    tile = min(covered, tile)
    if tile >= covered:
        return covered, [0], covered
    starts = [int(math.floor(i * (covered - tile) / (count - 1) + 0.5)) for i in range(count)]
    starts[-1] = covered - tile
    starts = sorted(set(starts))  # 极小图 + 极多块时取整可能撞出重复起点
    return tile, starts, covered


def plan_redraw_tiles(width, height, tiles_x=4, tiles_y=4, overlap_rate=0.25, multiple=16):
    """把 width x height 的图规划成 tiles_x x tiles_y 的规则网格（纯数字）。

    返回的字典与 QG_TiledUpscale 的 plan 同构（QG_TILE_STITCHER 契约），
    可直接喂给 QG_TileSeamMetrics / _join。
    """
    width, height = int(width), int(height)
    if width <= 0 or height <= 0:
        raise ValueError("Tiled Redraw needs a picture larger than 0x0.")
    multiple = max(1, int(multiple))
    tile_w, xs, covered_w = _axis_plan(width, tiles_x, overlap_rate, multiple)
    tile_h, ys, covered_h = _axis_plan(height, tiles_y, overlap_rate, multiple)
    boxes = [(x, y, x + tile_w, y + tile_h) for y in ys for x in xs]
    ov_x = tile_w - (xs[1] - xs[0]) if len(xs) > 1 else 0
    ov_y = tile_h - (ys[1] - ys[0]) if len(ys) > 1 else 0
    return {
        "source": (width, height),
        "source_megapixels": width * height / 1e6,
        "asked_megapixels": 0.0,
        "keep_size": True,
        "result": (covered_w, covered_h),
        "redraw": (covered_w, covered_h),
        "tile": (tile_w, tile_h),
        "columns": len(xs),
        "rows": len(ys),
        "boxes": boxes,
        "overlap": (max(0, ov_x), max(0, ov_y)),
        "enlarged": False,
        "shrunk": False,
        "too_close": False,
        "suggested_megapixels": 0.0,
        "padding": 0,
    }


def _pad_to(tensor, width, height):
    """右下用边缘复制补到 width x height（只补不裁；BHWC float）。"""
    h, w = int(tensor.shape[1]), int(tensor.shape[2])
    if h == height and w == width:
        return tensor
    return F.pad(tensor, (0, 0, 0, width - w, 0, height - h), mode="replicate")


def _as_image_batch(decoded):
    """VAE 解码结果统一成 BHWC：5D (B,T,H,W,C) 展平成帧批次。"""
    if decoded is not None and decoded.ndim == 5:
        decoded = decoded.reshape(-1, decoded.shape[-3], decoded.shape[-2], decoded.shape[-1])
    return decoded


def _describe_redraw(plan, steps, start_step, end_step, cfg, sampler_name, scheduler,
                     seed, keep_colors, blend, frames):
    """一句话报告（英文，与同分类的切块/拼回节点保持一致）。"""
    width, height = plan["source"]
    tile_w, tile_h = plan["tile"]
    columns, rows = plan["columns"], plan["rows"]
    tiles = len(plan["boxes"])
    ov_x, ov_y = plan["overlap"]
    if tiles == 1:
        grid = "1 tile of %d x %d px" % (tile_w, tile_h)
    else:
        grid = "%d tiles of %d x %d px (%d columns x %d rows)" % (
            tiles, tile_w, tile_h, columns, rows)
    parts = [
        "Tiled Redraw: %d x %d px, %s, overlap %d x %d px, blend %d px." % (
            width, height, grid, ov_x, ov_y, blend),
        "Sampler: %d steps, steps %d..%d, cfg %s, %s / %s, seed %d (+k per tile), keep_colors %s." % (
            steps, start_step, end_step, ("%g" % float(cfg)), sampler_name, scheduler,
            seed, ("%g" % float(keep_colors))),
    ]
    if plan["redraw"] != plan["source"]:
        parts.append("Working canvas padded to %d x %d px, cropped back to %d x %d px." % (
            plan["redraw"][0], plan["redraw"][1], width, height))
    if frames > 1:
        parts.append("%d frames processed one after another, each starting from seed %d." % (
            frames, seed))
        parts.append("The stitcher output describes the first frame only.")
    parts.append("Output keeps the input size (this node does not enlarge).")
    return " ".join(parts)


class QGTiledRedraw(io.ComfyNode):
    """逐块采样并拼回的一体化重绘节点（不放大，输出尺寸不变）。"""

    CATEGORY = "QG-tools/Tiling"
    DESCRIPTION = (
        "Redraws a picture tile by tile in one node: cuts it into overlapping tiles, "
        "encodes, samples and decodes each tile on its own (a batch of one per tile, "
        "so video-style VAEs never pack the tiles into frames), then blends the tiles "
        "back with feathered overlaps and matches each tile's colors to the original. "
        "The output keeps the input size: this node does not enlarge. To upscale, use "
        "Tiled Upscale (or an upscale model) first, then redraw here."
    )
    SEARCH_ALIASES = [
        "tiled redraw", "tileredraw", "tile redraw", "tiled sampling", "tile sampling",
        "tiled resample", "tile resample", "tiled resampling",
        "seamless tiled sampling", "tiled diffusion",
        "tiled refine", "tile refine",
        "切块重绘", "分块重绘", "分块采样", "切块采样", "逐块采样",
        "切块精修", "分块精修", "分块细化",
        "qg",
    ]

    @classmethod
    def define_schema(cls):
        import comfy.samplers

        samplers = list(comfy.samplers.KSampler.SAMPLERS)
        schedulers = list(comfy.samplers.KSampler.SCHEDULERS)
        return io.Schema(
            node_id=_NAME,
            display_name="Tiled Redraw",
            category=cls.CATEGORY,
            description=cls.DESCRIPTION,
            search_aliases=cls.SEARCH_ALIASES,
            inputs=[
                io.Model.Input(
                    "model",
                    tooltip="The diffusion model that redraws each tile.",
                ),
                io.Conditioning.Input("positive", tooltip="Positive conditioning for the redraw."),
                io.Conditioning.Input("negative", tooltip="Negative conditioning for the redraw."),
                io.Vae.Input("vae", tooltip="The VAE used to encode and decode each tile."),
                io.Image.Input(
                    "image",
                    tooltip="The picture to redraw. Its size does not change.",
                ),
                io.Int.Input(
                    "tiles_x",
                    default=4,
                    min=1,
                    max=32,
                    step=1,
                    tooltip=(
                        "Columns along the width. Each tile's width is about "
                        "picture width / tiles_x, snapped to a multiple of the grid size."
                    ),
                ),
                io.Int.Input(
                    "tiles_y",
                    default=4,
                    min=1,
                    max=32,
                    step=1,
                    tooltip=(
                        "Rows along the height. Each tile's height is about "
                        "picture height / tiles_y, snapped to a multiple of the grid size."
                    ),
                ),
                io.Float.Input(
                    "overlap_rate",
                    default=0.25,
                    min=0.0,
                    max=0.9,
                    step=0.05,
                    tooltip=(
                        "Share of each tile that overlaps its neighbour, to hide the seam. "
                        "0.25 means each tile covers 25% more than its step."
                    ),
                ),
                io.Int.Input(
                    "blend",
                    default=64,
                    min=0,
                    max=512,
                    step=8,
                    tooltip=(
                        "Feather width in pixels at the tile edges used for blending. "
                        "Larger gives softer seams but averages more of the overlap."
                    ),
                ),
                io.Int.Input(
                    "steps",
                    default=4,
                    min=1,
                    max=10000,
                    step=1,
                    tooltip=(
                        "Total steps of the sigma grid. Distilled / accelerated LoRAs must "
                        "match their native step count (a 4-step LoRA gets 4, an 8-step "
                        "LoRA gets 8), otherwise the grid does not match their training."
                    ),
                ),
                io.Float.Input(
                    "cfg",
                    default=1.0,
                    min=0.0,
                    max=100.0,
                    step=0.1,
                    tooltip=(
                        "1.0 = a single forward pass without the negative prompt "
                        "(recommended for distilled models). Above 1 also runs the "
                        "negative branch; on a low-noise redraw that can add grain and hard edges."
                    ),
                ),
                io.Combo.Input(
                    "sampler_name",
                    options=samplers,
                    default="euler",
                    tooltip="The sampler used for each tile.",
                ),
                io.Combo.Input(
                    "scheduler",
                    options=schedulers,
                    default="simple",
                    tooltip="How noise is scheduled across the sigma grid.",
                ),
                io.Int.Input(
                    "start_at_step",
                    default=3,
                    min=0,
                    max=10000,
                    step=1,
                    tooltip=(
                        "First step of the sigma grid used. 'steps - 1' runs only the last "
                        "step (the lightest change); earlier steps add more noise and change."
                    ),
                ),
                io.Int.Input(
                    "end_at_step",
                    default=4,
                    min=0,
                    max=10000,
                    step=1,
                    tooltip="Last step of the sigma grid used. Usually equal to steps.",
                ),
                io.Int.Input(
                    "seed",
                    default=0,
                    min=0,
                    max=0xFFFFFFFFFFFFFFFF,
                    control_after_generate=True,
                    tooltip="Base seed. Tile k uses seed + k, so neighbouring tiles get different noise.",
                ),
                io.Int.Input(
                    "multiple",
                    default=16,
                    min=1,
                    max=256,
                    step=1,
                    tooltip=(
                        "Every tile's width and height is a multiple of this (raised to the VAE's "
                        "own stride when smaller). 16 works with both 8x and 16x VAEs; raise it for "
                        "models that need a larger grid."
                    ),
                ),
                io.Float.Input(
                    "keep_colors",
                    default=1.0,
                    min=0.0,
                    max=1.0,
                    step=0.05,
                    optional=True,
                    tooltip=(
                        "1 keeps the original colors: each tile is matched to the same area "
                        "of the source picture (LAB straight-line fit). Lower lets the model's "
                        "colors through; 0 turns it off."
                    ),
                ),
            ],
            outputs=[
                io.Image.Output(
                    "image",
                    tooltip="The redrawn picture, same size as the input.",
                ),
                io.Custom("QG_TILE_STITCHER").Output(
                    "stitcher",
                    tooltip=(
                        "The tile grid and source tiles of this pass. Connect it to Seam "
                        "Metrics to measure the seams, or to a stitch node to rejoin the tiles."
                    ),
                ),
                io.String.Output(
                    "report",
                    tooltip="What was done: grid, tile size, overlap, sampler range, seed and colour match.",
                ),
            ],
        )

    @classmethod
    def execute(cls, model, positive, negative, vae, image, tiles_x=4, tiles_y=4,
                overlap_rate=0.25, blend=64, steps=4, cfg=1.0, sampler_name="euler",
                scheduler="simple", start_at_step=3, end_at_step=4, seed=0,
                multiple=16, keep_colors=1.0):
        import comfy.model_management
        import comfy.sample
        import comfy.utils

        source = _rgb(image, _NAME)
        frames, height, width = int(source.shape[0]), int(source.shape[1]), int(source.shape[2])
        if frames <= 0:
            raise ValueError("Tiled Redraw needs at least one frame.")

        steps = max(1, int(steps))
        if int(start_at_step) >= int(end_at_step):
            raise ValueError(
                "Tiled Redraw: start_at_step (%d) must be smaller than end_at_step (%d)."
                % (int(start_at_step), int(end_at_step))
            )
        end_step = max(1, min(int(end_at_step), steps))
        start_step = max(0, min(int(start_at_step), end_step - 1))
        blend = max(0, min(512, int(blend)))
        keep = 1.0 if keep_colors is None else max(0.0, min(1.0, float(keep_colors)))
        seed = int(seed)
        grid = _grid_multiple(vae, multiple)

        plan = plan_redraw_tiles(width, height, tiles_x, tiles_y, overlap_rate, grid)
        boxes = plan["boxes"]
        covered_w, covered_h = plan["redraw"]
        tiles = len(boxes)

        disable_pbar = not bool(getattr(comfy.utils, "PROGRESS_BAR_ENABLED", True))
        pbar = None if disable_pbar else comfy.utils.ProgressBar(tiles * frames)

        outputs = []
        public_stitcher = None
        for frame_index in range(frames):
            raise_if_interrupted()
            frame = source[frame_index:frame_index + 1]
            padded = _pad_to(frame, covered_w, covered_h)
            source_tiles = [
                padded[:, top:bottom, left:right, :].contiguous()
                for (left, top, right, bottom) in boxes
            ]
            redrawn = []
            for k, (left, top, right, bottom) in enumerate(boxes):
                raise_if_interrupted()
                patch = padded[:, top:bottom, left:right, :]
                # 种子按 64 位回绕：seed 上限是 2^64-1，+k 后 torch.manual_seed 会溢出报错
                tile_seed = (seed + k) % (1 << 64)
                latent = vae.encode(patch)
                if isinstance(latent, dict):
                    # 老版本 / 包装过的 VAE.encode 可能返回 {"samples": ...}，与 VAEEncode 节点同形
                    latent = latent["samples"]
                latent_image = comfy.sample.fix_empty_latent_channels(model, latent)
                noise = comfy.sample.prepare_noise(latent_image, tile_seed)
                # 内部进度条关掉（采样器内部的 tqdm 每个块会各刷一条），
                # 进度统一由上面按「块数 x 帧数」计的 pbar 报告
                sampled = comfy.sample.sample(
                    model, noise, steps, cfg, sampler_name, scheduler,
                    positive, negative, latent_image,
                    denoise=1.0, disable_noise=False,
                    start_step=start_step, last_step=end_step,
                    force_full_denoise=True, noise_mask=None,
                    callback=None, disable_pbar=True, seed=tile_seed,
                )
                decoded = _as_image_batch(vae.decode(sampled))
                if decoded.shape[0] != 1:
                    # 一块解出多帧（视频 VAE 的偶发行为）：只留第 1 帧，输出帧数必须等于输入
                    decoded = decoded[:1]
                decoded = _rgb(decoded, _NAME).to(device=frame.device, dtype=torch.float32)
                redrawn.append(decoded)
                if pbar is not None:
                    pbar.update(1)
                try:
                    comfy.model_management.soft_empty_cache()
                except Exception:
                    pass

            stitcher = {"kind": STITCHER_KIND, "version": 1, "plan": plan, "tiles": source_tiles}
            if public_stitcher is None:
                public_stitcher = stitcher
            joined = _join(redrawn, stitcher, keep, align=False, color_match="keep_colors",
                           ramp_px=blend)
            refined = joined[:, :height, :width, :].clamp_(0.0, 1.0)
            outputs.append(refined.to(device=image.device, dtype=image.dtype))

        result = outputs[0] if len(outputs) == 1 else torch.cat(outputs, dim=0)
        report = _describe_redraw(
            plan, steps, start_step, end_step, cfg, sampler_name, scheduler,
            seed, keep, blend, frames,
        )
        return io.NodeOutput(result, public_stitcher, report)


NODE_CLASS_MAPPINGS = {"QG_TiledRedraw": QGTiledRedraw}
NODE_DISPLAY_NAME_MAPPINGS = {"QG_TiledRedraw": "Tiled Redraw"}
