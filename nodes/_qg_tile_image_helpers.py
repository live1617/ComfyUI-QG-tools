# -*- coding: utf-8 -*-
"""切块超分的张量侧共享函数（Split 与 Stitch 都用）。

数学与 ComfyUI-AusBoss 的 Tiled Upscale 对（MIT License）逐位一致；
这里的实现是节点层自写，不是为了逐字搬运（切块**规划**那个纯数字
helper 才是 1:1 搬入，见 _qg_tile_helpers.py 的 MIT 头注释）。
"""
from __future__ import annotations

import sys

import cv2
import numpy as np
import torch

from ._qg_color_helpers import lab_to_rgb, rgb_to_lab
from ._qg_tile_finish_helpers import colour_transfer, register_tile
from ._qg_tile_stitch_enhance import (
    apply_shift,
    fix_edge_band,
    measure_shift,
    ramp_edge,
    shared_bbox,
    tone_match,
)
from .qg_image_fit_resize import _resample

STITCHER_KIND = "qg_tile_stitcher"
# 上游核心节点的注册键；V3 类也进 NODE_CLASS_MAPPINGS，execute 是 classmethod，
# 返回 io.NodeOutput（.result[0] 取图），与这里的调用方式兼容。
UPSCALE_MODEL_NODE = "ImageUpscaleWithModel"
NEEDS_UPSCALE_NODE = (
    "Tiled Upscale could not find ComfyUI's Upscale Image (using Model) node. "
    "Update ComfyUI, or unplug the upscale model: the picture is then enlarged the plain way."
)

# 颜色保真：在小尺寸平均图上给每个 LAB 通道做直线拟合 source = gain x redraw + offset。
COLOR_CELLS = 32
COLOR_FLOOR = 0.5
COLOR_GAIN_MAX = 3.0


def _rgb(image: torch.Tensor, who: str) -> torch.Tensor:
    """BHWC float batch with exactly three channels."""
    if not isinstance(image, torch.Tensor) or image.ndim != 4:
        raise ValueError(f"{who} expected a BHWC IMAGE batch.")
    image = image.float()
    if image.shape[-1] == 1:
        return image.expand(-1, -1, -1, 3)
    return image[..., :3]


def _core_nodes() -> dict:
    """ComfyUI's own node classes, by key. Empty outside ComfyUI."""
    mappings = getattr(sys.modules.get("nodes"), "NODE_CLASS_MAPPINGS", None)
    return mappings if isinstance(mappings, dict) else {}


def _model_enlarge(upscale_model, image: torch.Tensor, width: int, height: int) -> torch.Tensor:
    """Enlarge with an upscale model until the picture covers the target.

    ComfyUI's own Upscale Image (using Model) node does each pass; nothing
    of it is copied here. The result is larger than or equal to the target
    and is brought to the exact size by the caller.
    """
    runner = _core_nodes().get(UPSCALE_MODEL_NODE)
    if runner is None or not hasattr(runner, "execute"):
        raise RuntimeError(NEEDS_UPSCALE_NODE)
    for _ in range(4):
        if image.shape[2] >= width and image.shape[1] >= height:
            break
        before = image.shape[1:3]
        image = runner.execute(upscale_model=upscale_model, image=image).result[0]
        image = _rgb(image, "Tiled Upscale")
        if image.shape[1] <= before[0] or image.shape[2] <= before[1]:
            break  # a 1x model: nothing more to gain
    return image


def _averaged_lab(rgb: torch.Tensor) -> torch.Tensor:
    """LAB of a small averaged copy: fine detail gone, the colors kept."""
    height, width = int(rgb.shape[1]), int(rgb.shape[2])
    scale = COLOR_CELLS / max(height, width)
    size = (max(2, min(height, round(height * scale))), max(2, min(width, round(width * scale))))
    small = torch.nn.functional.interpolate(rgb.movedim(-1, 1), size=size, mode="area")
    return rgb_to_lab(small.movedim(1, -1))


def _keep_colors(tile: torch.Tensor, source: torch.Tensor, strength: float) -> torch.Tensor:
    """Bring a redrawn tile to the colors of the tile it came from.

    A redrawn tile shows the same thing in the same place as its source, so
    each LAB channel gets a straight-line fit, source = gain x redraw +
    offset, taken on small averaged copies of both. A fit follows what the
    two pictures share: noise in an old photo does not tilt it.
    """
    mine, wanted = _averaged_lab(tile), _averaged_lab(source)
    mean = mine.mean(dim=(1, 2), keepdim=True)
    wanted_mean = wanted.mean(dim=(1, 2), keepdim=True)
    variance = ((mine - mean) ** 2).mean(dim=(1, 2), keepdim=True)
    shared = ((mine - mean) * (wanted - wanted_mean)).mean(dim=(1, 2), keepdim=True)
    gain = ((shared + COLOR_FLOOR**2) / (variance + COLOR_FLOOR**2)).clamp(0.0, COLOR_GAIN_MAX)
    matched = lab_to_rgb((rgb_to_lab(tile) - mean) * gain + wanted_mean)
    return tile + (matched - tile) * strength


def _ramp(length: int, rise: int, fall: int) -> torch.Tensor:
    """Blend weights along one side of a tile: up over ``rise`` pixels at the
    start, down over ``fall`` at the end, 1 between."""
    weights = torch.ones(length, dtype=torch.float32)
    rise = max(0, min(int(rise), length))
    fall = max(0, min(int(fall), length))
    if rise:
        weights[:rise] = torch.arange(1, rise + 1, dtype=torch.float32) / (rise + 1)
    if fall:
        weights[length - fall:] *= torch.arange(fall, 0, -1, dtype=torch.float32) / (fall + 1)
    return weights


def _shared(starts: list[int], size: int, start: int) -> tuple[int, int]:
    """Pixels this tile shares with the tile before and the tile after."""
    index = starts.index(start)
    before = starts[index - 1] + size - start if index > 0 else 0
    after = start + size - starts[index + 1] if index + 1 < len(starts) else 0
    return max(0, before), max(0, after)


def _enhance_tile(tile: torch.Tensor, source: torch.Tensor, align: bool, color_match: str,
                  strength: float) -> torch.Tensor:
    """Optional per-tile registration + colour transfer, shared with Tile Blend.

    ``color_match='keep_colors'`` keeps the original LAB straight-line fit and
    leaves the tile untouched here; the caller still applies ``_keep_colors``.
    Other modes run the shared numpy transfer at ``strength`` blend, so the
    old keep_colors slider doubles as the match strength.
    """
    if not align and color_match == "keep_colors":
        return tile
    ref = source.cpu()
    if ref.shape[0] not in (1, tile.shape[0]):
        ref = ref[:1]
    working = tile.detach().cpu().numpy().astype(np.float32)
    guide = ref.detach().cpu().numpy().astype(np.float32)
    frames = []
    for index in range(working.shape[0]):
        item = working[index]
        want = guide[min(index, guide.shape[0] - 1)]
        if item.shape[:2] != want.shape[:2]:
            want = cv2.resize(want, (item.shape[1], item.shape[0]), interpolation=cv2.INTER_CUBIC)
        np.clip(item, 0.0, 1.0, out=item)
        np.clip(want, 0.0, 1.0, out=want)
        if align:
            item = register_tile(want, item, True)
        if color_match not in ("keep_colors", "none"):
            matched = colour_transfer(item, want, color_match)
            item = item + (matched - item) * max(0.0, min(1.0, strength))
        frames.append(np.clip(item, 0.0, 1.0))
    return torch.from_numpy(np.stack(frames, axis=0).astype(np.float32))


def _map_frames(tile: torch.Tensor, fn):
    """对 BHWC 张量逐帧套用 (H,W,3) numpy 处理函数。"""
    arr = tile.detach().cpu().numpy().astype(np.float32)
    frames = [fn(arr[i]) for i in range(arr.shape[0])]
    return torch.from_numpy(np.ascontiguousarray(np.stack(frames, axis=0)))


def _join(redrawn: list[torch.Tensor], stitcher: dict, strength: float,
          align: bool = False, color_match: str = "keep_colors",
          max_shift: int = 64, blend_band: int = 0, align_mode: str = "off",
          diagnostics: list[str] | None = None,
          ramp_px: int | None = None) -> torch.Tensor:
    """One picture from its redrawn tiles, blended at the joins.

    ``align_mode='translation'`` switches to neighbour-domain phase-correlation
    alignment with a pixel shift limit and per-tile diagnostics; ``blend_band>0``
    switches the overlap to exclusive narrow-band blending with tone matching.
    Both defaults reproduce the original symmetric full-overlap behaviour.
    ``ramp_px`` caps how many pixels of each shared edge fade (the usual
    ``_ramp`` feather): ``None`` keeps the full-overlap ramp, ``0`` blends flat
    (plain average over the whole overlap), a positive number caps at that many
    pixels. It only applies to the default (non band) path.
    """
    plan = stitcher["plan"]
    boxes = plan["boxes"]
    sources = stitcher["tiles"]
    redraw_width, redraw_height = plan["redraw"]
    result_width, result_height = plan["result"]
    tile_width, tile_height = plan["tile"]
    lefts = sorted({box[0] for box in boxes})
    tops = sorted({box[1] for box in boxes})
    batch = max(tile.shape[0] for tile in redrawn)
    total = torch.zeros((batch, redraw_height, redraw_width, 3), dtype=torch.float32)
    weight = torch.zeros((redraw_height, redraw_width), dtype=torch.float32)

    band = max(0, int(blend_band))
    translated = align_mode == "translation"
    enhanced = translated or band > 0
    order = sorted(range(len(boxes)), key=lambda i: (boxes[i][1], boxes[i][0])) if enhanced else list(range(len(boxes)))
    raw_total = torch.zeros_like(total) if enhanced else None
    coverage = torch.zeros((redraw_height, redraw_width), dtype=torch.float32) if enhanced else None
    notes = diagnostics if diagnostics is not None else []

    for idx in order:
        tile, source, (left, top, right, bottom) = redrawn[idx], sources[idx], boxes[idx]
        tile = _resample(tile.cpu(), tile_width, tile_height, "lanczos")
        if enhanced:
            tile = _map_frames(tile, fix_edge_band)
        if align or color_match not in ("keep_colors", "none"):
            tile = _enhance_tile(tile, source, align and not translated, color_match, strength)
        if strength > 0.0 and color_match == "keep_colors":
            reference = source.cpu()
            if reference.shape[0] not in (1, tile.shape[0]):
                reference = reference[:1]
            tile = _keep_colors(tile, reference, strength)

        if enhanced:
            placed = None
            if coverage.max().item() > 0:
                patch = coverage[top:bottom, left:right]
                placed = raw_total[:, top:bottom, left:right, :] / patch.clamp_min(1e-6)[None, :, :, None]
            if translated:
                valid = coverage[top:bottom, left:right].numpy() > 0
                bbox = shared_bbox(valid) if placed is not None else None
                if bbox is None:
                    notes.append(f"tile@({left},{top}) {tile_width}x{tile_height}: n/a (no placed neighbor)")
                else:
                    # 只在已拼入的共享区做配准；未覆盖处双边同置 0，避免大片空白产生伪边缘
                    y0, y1, x0, x1 = bbox
                    mask = valid[y0:y1, x0:x1][..., None]
                    # 逐帧用同帧的已拼入内容作参考：batch 里各帧内容不同，不能拿第 1 帧套全部帧
                    placed_np = placed.numpy()
                    frames_np = tile.numpy()
                    kept = []
                    first_shift = None
                    for index in range(frames_np.shape[0]):
                        ref = placed_np[min(index, placed_np.shape[0] - 1)]
                        guide = np.where(mask, ref[y0:y1, x0:x1], 0.0)
                        target = np.where(mask, frames_np[index][y0:y1, x0:x1], 0.0)
                        shift = measure_shift(guide, target)
                        if index == 0:
                            first_shift = shift
                        if shift is None or abs(shift[0]) > max_shift or abs(shift[1]) > max_shift:
                            kept.append(frames_np[index])
                        else:
                            kept.append(apply_shift(frames_np[index], shift[0], shift[1]))
                    tile = torch.from_numpy(np.ascontiguousarray(np.stack(kept, axis=0)))
                    if first_shift is None:
                        notes.append(f"tile@({left},{top}) {tile_width}x{tile_height}: skipped(low confidence)")
                    elif abs(first_shift[0]) > max_shift or abs(first_shift[1]) > max_shift:
                        notes.append(
                            f"tile@({left},{top}) {tile_width}x{tile_height}: "
                            f"skipped(shift too large: {first_shift[0]:+.1f},{first_shift[1]:+.1f})"
                        )
                    else:
                        dx, dy = first_shift[0], first_shift[1]
                        notes.append(f"tile@({left},{top}) {tile_width}x{tile_height}: shift=({dx:+.1f},{dy:+.1f}) via neighbor")
            if band > 0 and placed is not None:
                refs = placed.numpy()
                frames_np = tile.numpy()
                matched = [
                    tone_match(frames_np[index], refs[min(index, refs.shape[0] - 1)], band)
                    for index in range(frames_np.shape[0])
                ]
                tile = torch.from_numpy(np.ascontiguousarray(np.stack(matched, axis=0)))

        share_left, share_right = _shared(lefts, tile_width, left)
        share_top, share_bottom = _shared(tops, tile_height, top)
        if band > 0:
            mask = (
                ramp_edge(tile_height, share_top, share_bottom, band)[:, None]
                * ramp_edge(tile_width, share_left, share_right, band)[None, :]
            )
        else:
            rise_top, fall_bottom = share_top, share_bottom
            rise_left, fall_right = share_left, share_right
            if ramp_px is not None:
                limit = max(0, int(ramp_px))
                rise_top, fall_bottom = min(rise_top, limit), min(fall_bottom, limit)
                rise_left, fall_right = min(rise_left, limit), min(fall_right, limit)
            mask = _ramp(tile_height, rise_top, fall_bottom)[:, None] * _ramp(tile_width, rise_left, fall_right)[None, :]
        total[:, top:bottom, left:right, :] += tile * mask[None, :, :, None]
        weight[top:bottom, left:right] += mask
        if enhanced:
            raw_total[:, top:bottom, left:right, :] += tile
            coverage[top:bottom, left:right] += 1.0

    merged = total / weight.clamp_min(1e-6)[None, :, :, None]
    return _resample(merged.clamp_(0.0, 1.0), result_width, result_height, "lanczos")


