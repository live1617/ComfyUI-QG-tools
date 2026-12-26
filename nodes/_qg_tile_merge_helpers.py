# -*- coding: utf-8 -*-
"""QG_TileMerge 的算法辅助函数：切块几何 / 融合 / 校色 / 接缝 / 配准 / 评估。

移植自本工作区同源的 QG_TileMerge seam_core（plan / blend / seam / photometric /
metrics / merge），按 QG-tools 的节点约定平铺成一个 helper 文件；
配准（align）直接复用 _qg_tile_stitch_enhance 的相位相关实现。
算法语义未改动，仅把品牌前缀与报错前缀换成 QG_TileMerge。
纯 torch / numpy / cv2（均为 ComfyUI 自带依赖），不依赖 ComfyUI 运行时。
"""
from __future__ import annotations

import math

import cv2
import numpy as np
import torch
import torch.nn.functional as F

# 相位相关配准与 _qg_tile_stitch_enhance 共用同一实现（避免两份漂移的端口）。
from ._qg_tile_stitch_enhance import apply_shift, measure_shift, shared_bbox


# ============================================================================
# 来自 plan.py
# ============================================================================


def rgb(tensor, name="QG_TileMerge"):
    """把 ComfyUI IMAGE 归一成 (B, H, W, 3) float32，取值 0..1。

    遵循 ComfyUI 的 IMAGE 契约：浮点张量按 0..1 解释，不做 0..255 启发式猜测
    （暗图 max 很小或 HDR 略大于 1 都会被误判为整型色阶并反向缩放）；整型张量
    仍按 0..255 归一。NaN / Inf 在此替换为有限值，避免单个坏点在全局最小二乘
    校色中被放大到整图。
    """
    if isinstance(tensor, (list, tuple)):
        tensor = torch.cat([rgb(x, name) for x in tensor], dim=0)
    if not isinstance(tensor, torch.Tensor):
        raise ValueError("%s: 需要 IMAGE 张量" % name)
    t = tensor.detach()
    if t.ndim == 3:
        t = t.unsqueeze(0)
    if t.ndim != 4:
        raise ValueError("%s:  IMAGE 形状应为 (B,H,W,C)，实际 %s" % (name, tuple(t.shape)))
    if t.shape[-1] >= 3:
        t = t[..., :3]
    elif t.shape[-1] == 1:
        t = t.expand(-1, -1, -1, 3)
    else:
        raise ValueError("%s: 不支持的通道数 %d" % (name, t.shape[-1]))
    if t.dtype.is_floating_point:
        t = torch.nan_to_num(t.float(), nan=0.0, posinf=1.0, neginf=0.0)
    else:
        t = t.float() / 255.0
    return t.clamp(0.0, 1.0).to(torch.float32)


def resample(tensor, width, height):
    """把 BHWC 张量重采样到指定尺寸（双三次，近似 Lanczos）。"""
    width, height = max(1, int(width)), max(1, int(height))
    t = rgb(tensor)
    if t.shape[1] == height and t.shape[2] == width:
        return t
    nchw = t.permute(0, 3, 1, 2)
    out = F.interpolate(nchw, size=(height, width), mode="bicubic", align_corners=False)
    return out.permute(0, 2, 3, 1).clamp(0.0, 1.0).contiguous()


def axis_starts(length, side, overlap):
    """固定边长方块在一条轴上的起点：首尾贴边，间距等分且不小于 side - overlap。"""
    length, side = int(length), int(side)
    if side <= 0:
        raise ValueError("tile 边长必须为正")
    if length <= side:
        return [0]
    step = max(1, side - max(0, min(int(overlap), side // 2)))
    count = max(2, math.ceil((length - side) / step) + 1)
    # 起点在 [0, length - side] 上等分，保证首尾精确贴边；
    # step 已把请求重叠封顶在 side // 2，故等距均分天然满足最小重叠契约，
    # 不可再减少块数（那会增大步长、让实际重叠低于请求值）。
    return [int(round(i * (length - side) / (count - 1))) for i in range(count)]


def plan_tiles(width, height, tile, overlap, padding=0):
    """按固定边长规划切块，返回与 QG stitcher 兼容的 plan。

    padding 仅记录外扩上下文宽度（中心输出尺寸仍为 tile），不改变 boxes。
    """
    width, height, tile = int(width), int(height), int(tile)
    if width < 1 or height < 1 or tile < 1:
        raise ValueError("画布与 tile 尺寸必须为正")
    requested = tile
    tile = min(tile, width, height)
    overlap = max(0, min(int(overlap), tile // 2))
    xs = axis_starts(width, tile, overlap)
    ys = axis_starts(height, tile, overlap)
    boxes = [(left, top, left + tile, top + tile) for top in ys for left in xs]
    if len(boxes) > 256:
        raise ValueError("切块数 %d 超过上限 256，请增大 tile 或减小 overlap" % len(boxes))
    return {
        "boxes": boxes,
        "redraw": (width, height),
        "result": (width, height),
        "tile": (tile, tile),
        "tile_size": tile,
        "requested_tile": requested,
        "overlap": overlap,
        "padding": max(0, int(padding)),
        "step_x": xs[1] - xs[0] if len(xs) > 1 else 0,
        "step_y": ys[1] - ys[0] if len(ys) > 1 else 0,
        "engine": "QG_TileMerge",
    }


def parse_stitcher(stitcher, node="QG_TileMerge"):
    """解析本插件或 QG-tools 的 stitcher，返回 (plan, source_tiles, kind)。

    只依赖 plan.boxes / redraw / result / tile 与 tiles 这些公共字段，
    不锁死 kind，因此 QG_TiledUpscale / QG_TiledSquareUpscale 的输出可直接接入。
    """
    if not isinstance(stitcher, dict):
        raise ValueError("%s: stitcher 需要是切块节点输出的字典" % node)
    plan = stitcher.get("plan")
    if not isinstance(plan, dict) or not plan.get("boxes"):
        raise ValueError("%s: stitcher 缺少 plan.boxes，请接入切块节点的 stitcher 输出" % node)
    for key in ("redraw", "result", "tile"):
        if key not in plan:
            raise ValueError("%s: stitcher.plan 缺少 %s" % (node, key))
    boxes = [(int(b[0]), int(b[1]), int(b[2]), int(b[3])) for b in plan["boxes"]]
    plan = dict(plan)
    plan["boxes"] = boxes
    plan["redraw"] = tuple(int(v) for v in plan["redraw"])
    plan["result"] = tuple(int(v) for v in plan["result"])
    plan["tile"] = tuple(int(v) for v in plan["tile"])
    plan.setdefault("padding", 0)
    plan["padding"] = max(0, int(plan["padding"]))
    if isinstance(plan.get("overlap"), (list, tuple)):
        plan["overlap"] = int(max(plan["overlap"]))
    sources = stitcher.get("tiles")
    if sources is None:
        sources = []
    elif isinstance(sources, torch.Tensor):
        # 单个张量（堆叠源块或一块）也接受：不能用 `or []`，多元素张量布尔值会抛错
        sources = [sources]
    return plan, sources, str(stitcher.get("kind", "unknown"))


def describe_plan(plan):
    """用一句话概括切块结果。"""
    rw, rh = plan["redraw"]
    tw, th = plan["tile"]
    rows = len({b[1] for b in plan["boxes"]})
    cols = len({b[0] for b in plan["boxes"]})
    text = "QG_TileMerge: %dx%d 画布，%d 块 %dx%d tile（%d 行 x %d 列），首尾贴边。" % (
        rw, rh, len(plan["boxes"]), tw, th, rows, cols
    )
    requested = int(plan.get("requested_tile", tw))
    if requested > tw:
        text += " 注意：请求 Tile Size=%d 超过画布短边，已降为 %d。" % (requested, tw)
    pad = max(0, int(plan.get("padding", 0)))
    if pad > 0:
        text += " 每块外扩 tile_padding=%d px 上下文（边缘复制），拼回时裁回中心 %dx%d。" % (
            pad, tw, th)
    if len(plan["boxes"]) > 1:
        # 只统计真正有相邻块的轴：单行/单列的轴没有「实际重叠」，
        # 否则 step=0 会被算成整块边长而误报高重叠。
        xs = sorted({b[0] for b in plan["boxes"]})
        ys = sorted({b[1] for b in plan["boxes"]})
        overlaps = []
        if len(xs) > 1:
            overlaps.append(tw - min(xs[i + 1] - xs[i] for i in range(len(xs) - 1)))
        if len(ys) > 1:
            overlaps.append(th - min(ys[i + 1] - ys[i] for i in range(len(ys) - 1)))
        peak = max(overlaps) if overlaps else 0
        if peak > 0.75 * max(tw, th):
            text += (
                " 注意：画布仅略大于单块，实际重叠最大 %d px 超过边长的 75%%，"
                "相邻块重复计算较多，建议增大 Tile Size。" % peak
            )
    return text


# ============================================================================
# 来自 blend.py
# ============================================================================


def _smoothstep(t):
    t = np.clip(t, 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


def shared_ranges(boxes, tile_w, tile_h, left, top):
    """当前块与左右/上下邻居的共享宽度（与 QG 切块几何保持一致）。"""
    lefts = sorted({b[0] for b in boxes})
    tops = sorted({b[1] for b in boxes})
    i = lefts.index(left)
    j = tops.index(top)
    share_left = (lefts[i - 1] + tile_w) - left if i > 0 else 0
    share_right = (left + tile_w) - lefts[i + 1] if i + 1 < len(lefts) else 0
    share_top = (tops[j - 1] + tile_h) - top if j > 0 else 0
    share_bottom = (top + tile_h) - tops[j + 1] if j + 1 < len(tops) else 0
    return share_left, share_right, share_top, share_bottom


def ramp(length, rise, fall, mode="linear"):
    """沿一条轴生成融合权重；rise 与 fall 在共享区与邻居严格互补。

    坐标约定：本块 [0, rise) 与左/上邻居的 fall 段对应 [0, share)；
    本块 [length-fall, length) 与右/下邻居的 rise 段对应 [share', 0)。
    """
    length = max(1, int(length))
    rise = max(0, min(int(rise), length))
    fall = max(0, min(int(fall), length))
    weights = np.ones(length, dtype=np.float32)
    if mode == "linear":
        if rise:
            weights[:rise] = np.arange(1, rise + 1, dtype=np.float32) / (rise + 1)
        if fall:
            weights[length - fall:] *= np.arange(fall, 0, -1, dtype=np.float32) / (fall + 1)
    elif mode == "gaussian":
        if rise:
            weights[:rise] = _smoothstep(np.arange(1, rise + 1, dtype=np.float32) / (rise + 1))
        if fall:
            weights[length - fall:] *= 1.0 - _smoothstep(
                np.arange(1, fall + 1, dtype=np.float32) / (fall + 1)
            )
    else:
        raise ValueError("未知融合核: %s" % mode)
    return weights


def _gauss_pyramid(img, bands):
    """构建高斯金字塔：img 为 (H,W,3) float32。"""
    levels = [img]
    for _ in range(bands):
        h, w = levels[-1].shape[:2]
        if min(h, w) < 4:
            break
        levels.append(cv2.pyrDown(levels[-1]))
    return levels


def _laplacian_pyramid(gauss):
    """由高斯金字塔求拉普拉斯金字塔，最粗层保留高斯图（pyrUp 保证可逆重建）。"""
    laps = []
    for i in range(len(gauss) - 1):
        h, w = gauss[i].shape[:2]
        up = cv2.pyrUp(gauss[i + 1], dstsize=(w, h))
        laps.append(gauss[i] - up)
    laps.append(gauss[-1])
    return laps


def _tile_array(tile, tw, th):
    """把一块 IMAGE 张量转成 (batch, th, tw, 3) float32 数组，必要时 Lanczos 缩放并钳位。"""
    t = tile.detach().cpu().numpy().astype(np.float32)
    if t.shape[1:] != (th, tw, 3):
        t = cv2.resize(t[0], (tw, th), interpolation=cv2.INTER_LANCZOS4)[None]
    np.clip(t, 0.0, 1.0, out=t)
    return t


def multi_band_fuse(tiles, plan, bands=5):
    """拉普拉斯金字塔多频段融合（Burt-Adelson / Brown-Lowe 原理）。

    每块先构建拉普拉斯金字塔与二值有效掩码的高斯金字塔，逐层加权累加到
    全局金字塔；归一化后由粗到精重建。低频宽过渡、高频窄过渡。
    """
    rw, rh = plan["redraw"]
    boxes = plan["boxes"]
    tw, th = plan["tile"]

    n = max(1, min(int(bands), 8))
    dims = [(rw, rh)]
    for _ in range(n):
        w, h = dims[-1]
        if min(w, h) < 4:
            break
        dims.append(((w + 1) // 2, (h + 1) // 2))
    depth = len(dims) - 1
    if depth < 1:
        raise ValueError("画布过小，无法做多频段融合")

    acc = [np.zeros((h, w, 3), dtype=np.float32) for w, h in dims]
    wsum = [np.zeros((h, w), dtype=np.float32) for w, h in dims]
    # 有效掩码是整块常数 1，各块的高斯金字塔完全相同，预计算一次即可
    g_msk = _gauss_pyramid(np.ones((th, tw, 1), dtype=np.float32), depth)

    for tile, (left, top, right, bottom) in zip(tiles, boxes):
        arr = _tile_array(tile, tw, th)[0]  # 多频段按单帧处理，尺寸 (th, tw, 3)
        l_img = _laplacian_pyramid(_gauss_pyramid(arr, depth))
        for k in range(min(depth + 1, len(l_img), len(g_msk))):
            w, h = dims[k]
            x0 = min(int(round(left * w / rw)), max(0, w - l_img[k].shape[1]))
            y0 = min(int(round(top * h / rh)), max(0, h - l_img[k].shape[0]))
            x1, y1 = min(w, x0 + l_img[k].shape[1]), min(h, y0 + l_img[k].shape[0])
            lh, lw = max(0, y1 - y0), max(0, x1 - x0)
            if lh == 0 or lw == 0:
                continue
            patch = l_img[k][:lh, :lw]
            wp = np.asarray(g_msk[k]).reshape(lh, lw)
            acc[k][y0:y1, x0:x1] += patch * wp[..., None]
            wsum[k][y0:y1, x0:x1] += wp

    restored = acc[depth] / np.maximum(wsum[depth][..., None], 1e-6)
    for k in range(depth - 1, -1, -1):
        w, h = dims[k]
        up = cv2.pyrUp(restored, dstsize=(w, h))
        restored = up + acc[k] / np.maximum(wsum[k][..., None], 1e-6)
    merged = np.clip(restored, 0.0, 1.0).astype(np.float32)
    out = torch.from_numpy(merged)[None]
    return resample(out, plan["result"][0], plan["result"][1])


def fuse(tiles, plan, mode="linear", blend_band=0, masks=None, strength=1.0):
    """按指定模式把重绘块拼回画布。

    mode: none / linear / gaussian / multi_band
    blend_band > 0 时（非 multi_band），共享区主体归后写块，仅边界 blend_band 像素渐变；
    masks 非空时按给定的逐块软掩码（例如最优接缝标签）融合。
    strength < 1 时在硬切与完全融合之间线性插值（blend_strength）。
    """
    strength = max(0.0, min(1.0, float(strength)))
    if mode == "none" or strength <= 0.0:
        return _hard_overlay(tiles, plan)
    if mode == "multi_band":
        out = multi_band_fuse(tiles, plan)
        if strength >= 1.0:
            return out
        hard = _hard_overlay(tiles, plan)
        return hard * (1.0 - strength) + out * strength
    boxes = plan["boxes"]
    tw, th = plan["tile"]
    rw, rh = plan["redraw"]
    batch = max(t.shape[0] for t in tiles)
    total = torch.zeros((batch, rh, rw, 3), dtype=torch.float32)
    weight = torch.zeros((rh, rw), dtype=torch.float32)

    for idx, (tile, (left, top, right, bottom)) in enumerate(zip(tiles, boxes)):
        t = _tile_array(tile, tw, th)
        sl, sr, stt, sb = shared_ranges(boxes, tw, th, left, top)
        if masks is not None and masks[idx] is not None:
            mask = np.asarray(masks[idx], dtype=np.float32)
            if mask.shape != (th, tw):
                mask = cv2.resize(mask, (tw, th), interpolation=cv2.INTER_LINEAR)
        else:
            wx = ramp(tw, sl, sr, mode)
            wy = ramp(th, stt, sb, mode)
            if blend_band > 0:
                wx = _narrow_band(tw, sl, sr, blend_band, mode)
                wy = _narrow_band(th, stt, sb, blend_band, mode)
            mask = wy[:, None] * wx[None, :]
        if t.shape[0] != batch:
            t = np.repeat(t[:1], batch, axis=0)
        total[:, top:bottom, left:right, :] += torch.from_numpy(t) * torch.from_numpy(mask)[None, :, :, None]
        weight[top:bottom, left:right] += torch.from_numpy(mask)

    merged = total / weight.clamp_min(1e-6)[None, :, :, None]
    merged = merged.clamp_(0.0, 1.0)
    if strength < 1.0:
        merged = _hard_overlay(tiles, plan) * (1.0 - strength) + merged * strength
    return resample(merged, plan["result"][0], plan["result"][1])


def _hard_overlay(tiles, plan):
    """none 模式：按 boxes 行优先顺序直接覆盖，无羽化。"""
    boxes = plan["boxes"]
    tw, th = plan["tile"]
    rw, rh = plan["redraw"]
    batch = max(t.shape[0] for t in tiles)
    canvas = torch.zeros((batch, rh, rw, 3), dtype=torch.float32)
    for tile, (left, top, right, bottom) in zip(tiles, boxes):
        t = _tile_array(tile, tw, th)
        if t.shape[0] != batch:
            t = np.repeat(t[:1], batch, axis=0)
        h, w = min(th, rh - top), min(tw, rw - left)
        canvas[:, top:top + h, left:left + w, :] = torch.from_numpy(t[:, :h, :w, :])
    return resample(canvas, plan["result"][0], plan["result"][1])


def _narrow_band(length, rise, fall, band, mode):
    """窄带独占混合：共享区主体归后写块，仅靠前侧 band 像素内按互补核渐变。"""
    base = np.ones(length, dtype=np.float32)
    band = max(1, int(band))
    if rise:
        b = min(band, rise)
        # 后写块在共享区靠前侧由 0 升到 1，主体独占共享区
        base[:b] = ramp(b, b, 0, mode)
    if fall:
        b = min(band, fall)
        start = length - fall
        # 先写块在同一共享区靠前侧由 1 降到 0，与后写块逐点互补
        base[start:start + b] = ramp(b, 0, b, mode)
        base[start + b:length] = 0.0
    return base


# ============================================================================
# 来自 seam.py
# ============================================================================


def seam_cost(a, b):
    """颜色差 + 梯度差，作为接缝能量（COST_COLOR_GRAD 原理）。"""
    diff = np.abs(a - b).mean(axis=2)
    ga = cv2.Laplacian(cv2.cvtColor(a, cv2.COLOR_RGB2GRAY), cv2.CV_32F)
    gb = cv2.Laplacian(cv2.cvtColor(b, cv2.COLOR_RGB2GRAY), cv2.CV_32F)
    return (diff + 0.5 * np.abs(ga - gb)).astype(np.float32)


def _vertical_path(cost):
    """竖直接缝：从上到下，每步横向可 -1/0/+1，返回每行的分界 x。"""
    h, w = cost.shape
    dp = cost.copy()
    trace = np.zeros((h, w), dtype=np.int8)
    for y in range(1, h):
        prev = dp[y - 1]
        left = np.concatenate([np.full(1, 1e9, np.float32), prev[:-1]])
        right = np.concatenate([prev[1:], np.full(1, 1e9, np.float32)])
        cand = np.stack([left, prev, right], axis=0)
        trace[y] = np.argmin(cand, axis=0) - 1
        dp[y] = cost[y] + cand.min(axis=0)
    path = np.zeros(h, dtype=np.int32)
    path[-1] = int(np.argmin(dp[-1]))
    for y in range(h - 1, 0, -1):
        path[y - 1] = np.clip(path[y] + int(trace[y, path[y]]), 0, w - 1)
    return path


def _horizontal_path(cost):
    """水平接缝：从左到右，每步纵向可 -1/0/+1，返回每列的分界 y。"""
    return _vertical_path(cost.T)


def dp_seam_masks(tiles, plan, feather=3):
    """为每块生成最优接缝软掩码（0 = 不采用，1 = 采用）。

    对每对相邻块在共享带内求 2D 最小能量接缝路径，把路径转成逐像素的软分配，
    再在全局画布上对所有覆盖块归一化，使每个像素的权重和严格恒为 1。
    这样四块交角处的多方向约束不会像逐边 np.minimum 那样把权重压成 0 或叠加成 2，
    同时保留接缝路径沿另一轴的曲率（不再沿轴平均成一维轮廓）。
    """
    boxes = plan["boxes"]
    tw, th = plan["tile"]
    rw, rh = plan["redraw"]
    n = len(boxes)
    arr = []
    for t in tiles:
        a = t[0].detach().cpu().numpy().astype(np.float32)
        if a.shape[:2] != (th, tw):
            a = cv2.resize(a, (tw, th), interpolation=cv2.INTER_LANCZOS4)
        arr.append(np.clip(a, 0.0, 1.0))
    feather = max(1, int(feather))
    # 极小基底：独占区只有一块覆盖，归一化后仍为 1；共享区由相邻对的软分配主导
    raw = [np.full((th, tw), 1e-3, dtype=np.float32) for _ in range(n)]

    for i, (l1, t1, r1, b1) in enumerate(boxes):
        for j, (l2, t2, r2, b2) in enumerate(boxes):
            if j <= i:
                continue
            left, top = max(l1, l2), max(t1, t2)
            right, bottom = min(r1, r2), min(b1, b2)
            sh, sw = bottom - top, right - left
            if sh < 8 or sw < 8:
                continue
            a = arr[i][top - t1:bottom - t1, left - l1:right - l1]
            b = arr[j][top - t2:bottom - t2, left - l2:right - l2]
            si = (slice(top - t1, bottom - t1), slice(left - l1, right - l1))
            sj = (slice(top - t2, bottom - t2), slice(left - l2, right - l2))
            if l2 > l1 and abs(t2 - t1) < 2:
                path = _vertical_path(seam_cost(a, b))
                xs = np.arange(sw, dtype=np.float32)[None, :]
                p_j = _smoothstep((xs - path[:, None] + feather * 0.5) / feather)
            elif t2 > t1 and abs(l2 - l1) < 2:
                path = _horizontal_path(seam_cost(a, b))
                ys = np.arange(sh, dtype=np.float32)[:, None]
                p_j = _smoothstep((ys - path[None, :] + feather * 0.5) / feather)
            else:
                continue
            raw[i][si] += 1.0 - p_j
            raw[j][sj] += p_j

    total = np.zeros((rh, rw), dtype=np.float32)
    for (left, top, right, bottom), weight_i in zip(boxes, raw):
        total[top:bottom, left:right] += weight_i
    return [
        weight_i / np.maximum(total[top:bottom, left:right], 1e-8)
        for (left, top, right, bottom), weight_i in zip(boxes, raw)
    ]


def fix_edge_band(tile, band=3, threshold=0.75):
    """只修复四边确实明显偏暗的外缘（扩散模型边界伪影），不动正常暗部。"""
    band = max(0, int(band))
    if band == 0:
        return tile
    a = tile[0].detach().cpu().numpy().astype(np.float32).copy()
    h, w = a.shape[:2]
    b = min(band, h // 4, w // 4)
    if b < 1:
        return tile
    inner = a[b:-b, b:-b]
    for side in ("left", "right", "top", "bottom"):
        if side == "left":
            outer, ref = a[:, :b], inner[:, :b]
        elif side == "right":
            outer, ref = a[:, -b:], inner[:, -b:]
        elif side == "top":
            outer, ref = a[:b], inner[:b]
        else:
            outer, ref = a[-b:], inner[-b:]
        ratio = float(outer.mean()) / max(float(ref.mean()), 1e-4)
        if ratio < threshold:
            # 每条边只回退自己那一侧的外缘（left 改列、right 改列、top 改行、
            # bottom 改行），参考带取紧邻内侧的两条；不可把 right/bottom 当成
            # left/top 处理，否则会改错坐标并破坏正常边。
            if side == "left":
                slope = a[:, b] - a[:, b + 1]
                for k in range(b):
                    a[:, b - 1 - k] = np.clip(a[:, b] + slope * (k + 1), 0.0, 1.0)
            elif side == "right":
                slope = a[:, -b - 1] - a[:, -b - 2]
                for k in range(b):
                    a[:, -b + k] = np.clip(a[:, -b - 1] + slope * (k + 1), 0.0, 1.0)
            elif side == "top":
                slope = a[b] - a[b + 1]
                for k in range(b):
                    a[b - 1 - k] = np.clip(a[b] + slope * (k + 1), 0.0, 1.0)
            else:  # bottom
                slope = a[-b - 1] - a[-b - 2]
                for k in range(b):
                    a[-b + k] = np.clip(a[-b - 1] + slope * (k + 1), 0.0, 1.0)
    return torch.from_numpy(a)[None]


# ============================================================================
# 来自 photometric.py
# ============================================================================


GAIN_MIN, GAIN_MAX = 0.625, 1.6


BIAS_LIMIT = 0.25


def _statistics_pair(a, b, stride):
    """从两块同尺寸图的共享区采样，返回 (a 像素, b 像素) 的均值/二阶矩统计。

    用少量充分采样点构造正规方程，避免逐像素大矩阵。
    """
    h, w = a.shape[:2]
    ys = slice(None, None, max(1, stride))
    xs = slice(None, None, max(1, stride))
    aa = a[ys, xs].reshape(-1, 3).astype(np.float64)
    bb = b[ys, xs].reshape(-1, 3).astype(np.float64)
    return aa, bb


def _solve_gain_bias(terms, anchor_weight):
    """解加权最小二乘 g*A + b ≈ B（逐通道），返回 gain(3,), bias(3,)。

    terms: [(A_samples, B_samples, weight), ...]
    """
    sw = 0.0
    sa = np.zeros(3, dtype=np.float64)
    saa = np.zeros(3, dtype=np.float64)
    sb = np.zeros(3, dtype=np.float64)
    sab = np.zeros(3, dtype=np.float64)
    for a, b, weight in terms:
        sw += weight * len(a)
        sa += weight * a.sum(axis=0)
        saa += weight * (a * a).sum(axis=0)
        sb += weight * b.sum(axis=0)
        sab += weight * (a * b).sum(axis=0)
    # 软锚点：g=1, b=0（A ≈ A）。anchor_weight 以「单个 shared 约束的平均采样点数」
    # 为单位，避免与 sw（采样点总数，10^5 量级）量纲失配而使锚点形同虚设。
    mean_n = sum(len(a) for a, _, _ in terms) / max(1, len(terms))
    anchor = anchor_weight * max(1.0, mean_n)
    sw += anchor
    sa += anchor
    saa += anchor
    sb += anchor
    sab += anchor

    det = sw * saa - sa * sa
    safe = np.abs(det) < 1e-8
    gain = np.where(safe, 1.0, (sw * sab - sa * sb) / np.where(safe, 1.0, det))
    bias = np.where(safe, 0.0, (sb - gain * sa) / np.maximum(sw, 1e-8))
    return np.clip(gain, GAIN_MIN, GAIN_MAX), np.clip(bias, -BIAS_LIMIT, BIAS_LIMIT)


def _neighbours(boxes):
    """返回共享带相邻块对及重叠矩形 (left, top, right, bottom)。"""
    edges = []
    for i, (l1, t1, r1, b1) in enumerate(boxes):
        for j, (l2, t2, r2, b2) in enumerate(boxes):
            if j <= i:
                continue
            left, top = max(l1, l2), max(t1, t2)
            right, bottom = min(r1, r2), min(b1, b2)
            if right - left >= 8 and bottom - top >= 8:
                edges.append((i, j, (left, top, right, bottom)))
    return edges


def overlap_color_fit(tiles, plan, sources=None, strength=1.0, iterations=4):
    """把所有相邻块在共享带的颜色拉齐，同时用源块锚定，避免整体漂移。

    返回 (校正后 tiles, 统计摘要字符串)。与处理顺序无关，适合 3x3 及更大网格。
    """
    strength = max(0.0, min(1.0, float(strength)))
    n = len(tiles)
    arr = [t[0].detach().cpu().numpy().astype(np.float32) for t in tiles]
    tw, th = plan["tile"]
    boxes = plan["boxes"]
    arr = [
        cv2.resize(a, (tw, th), interpolation=cv2.INTER_LANCZOS4)
        if a.shape[:2] != (th, tw) else a
        for a in arr
    ]
    for a in arr:
        np.clip(a, 0.0, 1.0, out=a)
    edges = _neighbours(boxes)
    if n < 2 or not edges or strength <= 0.0:
        return [torch.from_numpy(a)[None] for a in arr], "overlap: 跳过（不足两块或无共享带）"

    gains = np.ones((n, 3), dtype=np.float64)
    biases = np.zeros((n, 3), dtype=np.float64)
    stride = max(1, min(tw, th) // 64)
    for _ in range(max(1, int(iterations))):
        adjusted = [np.clip(a * gains[i] + biases[i], 0.0, 1.0) for i, a in enumerate(arr)]
        for i in range(n):
            terms = []
            for a_idx, b_idx, (left, top, right, bottom) in edges:
                if a_idx != i and b_idx != i:
                    continue
                # 用当前估计把另一侧的块变换到同一口径
                other_idx = b_idx if a_idx == i else a_idx
                other = adjusted[other_idx]
                x0, y0 = left - boxes[i][0], top - boxes[i][1]
                x1, y1 = right - boxes[i][0], bottom - boxes[i][1]
                ox0, oy0 = left - boxes[other_idx][0], top - boxes[other_idx][1]
                ox1, oy1 = right - boxes[other_idx][0], bottom - boxes[other_idx][1]
                if min(x1 - x0, y1 - y0, ox1 - ox0, oy1 - oy0) < 4:
                    continue
                aa, bb = _statistics_pair(arr[i][y0:y1, x0:x1], other[oy0:oy1, ox0:ox1], stride)
                terms.append((aa, bb, 1.0))
            if sources and i < len(sources):
                src = sources[i][0].detach().cpu().numpy().astype(np.float32)
                if src.shape[:2] != (th, tw):
                    src = cv2.resize(src, (tw, th), interpolation=cv2.INTER_CUBIC)
                aa, bb = _statistics_pair(arr[i], src.astype(np.float32), stride)
                terms.append((aa, bb, 0.5))
            if not terms:
                continue
            g, b = _solve_gain_bias(terms, anchor_weight=0.25)
            gains[i] = g
            biases[i] = b

    out = []
    for i, a in enumerate(arr):
        g = 1.0 + (gains[i] - 1.0) * strength
        b = biases[i] * strength
        out.append(torch.from_numpy(np.clip(a * g + b, 0.0, 1.0).astype(np.float32))[None])
    g_mean = float(np.mean(np.abs(gains - 1.0)))
    b_mean = float(np.mean(np.abs(biases)))
    return out, "overlap: %d 块 / %d 对共享带，平均 |gain-1|=%.3f，|bias|=%.3f" % (
        n, len(edges), g_mean, b_mean
    )


def histogram_match(tiles, plan, sources=None, strength=1.0):
    """逐通道 CDF 直方图匹配：把每块颜色分布对齐到对应源块。

    只对颜色分布做单调映射，不引入空间偏移；strength 控制插值强度。
    缺少源块时跳过（不做无依据的匹配）。
    """
    strength = max(0.0, min(1.0, float(strength)))
    n = len(tiles)
    if n < 2 or strength <= 0.0:
        return [t.clone() for t in tiles], "histogram: 跳过（不足两块或强度为 0）"
    srcs = _normalise_sources(sources, plan) if sources else None
    if srcs is None:
        return [t.clone() for t in tiles], "histogram: 跳过（stitcher 缺少源块参考）"
    out = []
    level = np.arange(256, dtype=np.float32) / 255.0
    shifts = []
    for i, tile in enumerate(tiles):
        a = tile[0].detach().cpu().numpy().astype(np.float32)
        ref = srcs[i]
        h, w = a.shape[:2]
        if ref.shape[:2] != (h, w):
            ref = cv2.resize(ref, (w, h), interpolation=cv2.INTER_CUBIC)
        mapped = a.copy()
        delta = 0.0
        for c in range(3):
            ha = cv2.calcHist([a[:, :, c]], [0], None, [256], [0.0, 1.0]).ravel()
            hr = cv2.calcHist([ref[:, :, c]], [0], None, [256], [0.0, 1.0]).ravel()
            ca, cr = np.cumsum(ha), np.cumsum(hr)
            ca /= max(float(ca[-1]), 1e-8)
            cr /= max(float(cr[-1]), 1e-8)
            # CDF 反变换取平台左端（下确界）：np.interp 遇到重复的累积概率会取
            # 右端值，纯色或大面积背景（跳变 CDF）会被映射到 1.0 而拉爆。
            idx = np.searchsorted(cr, ca, side="left")
            lut = level[np.clip(idx, 0, len(level) - 1)].astype(np.float32)
            mapped[:, :, c] = np.interp(a[:, :, c].ravel(), level, lut).reshape(h, w)
        delta += float(np.abs(mapped.mean(axis=(0, 1)) - a.mean(axis=(0, 1))).mean())
        blended = a * (1.0 - strength) + mapped * strength
        out.append(torch.from_numpy(np.clip(blended, 0.0, 1.0).astype(np.float32))[None])
        shifts.append(delta)
    return out, "histogram: %d 块 CDF 匹配，平均通道均值偏移 %.3f（强度 %.2f）" % (
        n, float(np.mean(shifts)), strength
    )


def _normalise_sources(sources, plan):
    """把 stitcher.tiles 源块统一到 plan.tile 尺寸（含 tile_padding 裁回中心）。

    源块与重绘块同样带外扩上下文时若不先裁回，resize 会把外扩内容压进中心，
    导致直方图统计与目标块错位。
    """
    tw, th = plan["tile"]
    pad = max(0, int(plan.get("padding", 0)))
    out = []
    for item in sources:
        t = item[0] if isinstance(item, (list, tuple)) else item
        a = rgb(t, "QG_TileMerge histogram")[0].detach().cpu().numpy().astype(np.float32)
        h, w = int(a.shape[0]), int(a.shape[1])
        if pad > 0 and h >= th + 2 * pad and w >= tw + 2 * pad:
            # 与 merge._normalise_tiles 一致：尺寸变化时先缩回含外扩的尺寸再裁中心
            need_h, need_w = th + 2 * pad, tw + 2 * pad
            if h != need_h or w != need_w:
                a = cv2.resize(a, (need_w, need_h), interpolation=cv2.INTER_LANCZOS4)
            a = a[pad:pad + th, pad:pad + tw]
        if a.shape[:2] != (th, tw):
            a = cv2.resize(a, (tw, th), interpolation=cv2.INTER_LANCZOS4)
        out.append(a)
    return out if len(out) == len(plan["boxes"]) else None


def wavelet_color_match(image, guide, strength=1.0):
    """把成图的低频颜色对齐参考图，保留自身高频细节。"""
    strength = max(0.0, min(1.0, float(strength)))
    if strength <= 0.0:
        return image
    src = image[0].detach().cpu().numpy().astype(np.float32)
    ref = guide[0].detach().cpu().numpy().astype(np.float32)
    if ref.shape[:2] != src.shape[:2]:
        ref = cv2.resize(ref, (src.shape[1], src.shape[0]), interpolation=cv2.INTER_CUBIC)
    low_src, low_ref = src.copy(), ref.copy()
    result = src.copy()
    prev = np.zeros_like(src)
    for radius in (1, 2, 4, 8, 16):
        kernel = np.zeros(2 * radius + 1, dtype=np.float32)
        kernel[[0, radius, 2 * radius]] = (0.25, 0.5, 0.25)
        low_src = cv2.sepFilter2D(low_src, -1, kernel, kernel, borderType=cv2.BORDER_REPLICATE)
        low_ref = cv2.sepFilter2D(low_ref, -1, kernel, kernel, borderType=cv2.BORDER_REPLICATE)
        # 逐层带通差：每层的低频差已包含此前所有尺度，直接累加会重复计数
        # 并使 strength=1 时把亮度差放大 5 倍；只加相邻两层之差可精确重建总低频差。
        current = low_ref - low_src
        result += (current - prev) * strength
        prev = current
    return torch.from_numpy(np.clip(result, 0.0, 1.0).astype(np.float32))[None]


# 配准：apply_shift / measure_shift 由 _qg_tile_stitch_enhance 提供（文件顶部导入），
# 原来的 align.py 端口副本已删除，避免两份阈值与判据各自漂移。


# ============================================================================
# 来自 metrics.py
# ============================================================================


def _internal_seams(plan, width=None, height=None):
    """返回内部竖缝与横缝的评估带 [(center, shared_width)]（最终图像坐标）。

    一对相邻块的共享区为 [xs[i+1], min(xs[i] + tw, rw))，中心取其几何中点
    (xs[i+1] + xs[i] + tw) // 2，宽度为 xs[i] + tw - xs[i+1]。
    注意不能写成 xs[i] + tw - step // 2：那只在 step == tw / 2 时巧合相等，
    画布略大于单块时会把评估带放到非接缝位置。
    若 stitcher 的 redraw 与最终 result 尺寸不同（放大后重绘），按比例换算。
    """
    tw, th = plan["tile"]
    boxes = plan["boxes"]
    rw, rh = plan["redraw"]
    sx = (float(width) / rw) if (width and rw) else 1.0
    sy = (float(height) / rh) if (height and rh) else 1.0
    xs = sorted({b[0] for b in boxes})
    ys = sorted({b[1] for b in boxes})
    vertical, horizontal = [], []
    for i in range(len(xs) - 1):
        left, right = xs[i + 1], min(xs[i] + tw, rw)
        if right <= left:
            continue
        vertical.append((int(round((left + right) * 0.5 * sx)), int(round((right - left) * sx))))
    for i in range(len(ys) - 1):
        top, bottom = ys[i + 1], min(ys[i] + th, rh)
        if bottom <= top:
            continue
        horizontal.append((int(round((top + bottom) * 0.5 * sy)), int(round((bottom - top) * sy))))
    return vertical, horizontal


def seam_metrics(image, reference=None, tile_size=512, overlap=128, band=8, plan=None,
                 name="QG_TileMerge"):
    """返回 (score, report)，score 越小接缝越不可见。

    plan 可选：传入切块节点的真实 plan（支持非方形 tile 与官方网格）时按其
    boxes 计算接缝位置；不传则按 tile_size / overlap 重建方形网格。
    name 只用于报错前缀与报告首行（QG_TileMerge / QG_TileSeamMetrics 共用本函数）。
    """
    if isinstance(overlap, (list, tuple)):
        overlap = int(max(overlap))
    img = rgb(image, "%s Seam Metrics" % name)[0].detach().cpu().numpy().astype(np.float32)
    h, w = img.shape[:2]
    if plan is None:
        plan = plan_tiles(w, h, tile_size, overlap)
    else:
        plan = dict(plan)
        plan.setdefault("redraw", (w, h))
        plan.setdefault("tile", (tile_size, tile_size))
        plan["boxes"] = [(int(b[0]), int(b[1]), int(b[2]), int(b[3])) for b in plan["boxes"]]
    vertical, horizontal = _internal_seams(plan, w, h)
    if not vertical and not horizontal:
        return 0.0, "仅 1 块，无内部接缝。"

    grey = cv2.cvtColor(img, cv2.COLOR_RGB2GRAY)
    lab = cv2.cvtColor(img, cv2.COLOR_RGB2LAB).astype(np.float32)
    gx = np.abs(np.diff(grey, axis=1))
    gy = np.abs(np.diff(grey, axis=0))
    ratios, colour_jumps = [], []

    for center, ov in vertical:
        if ov <= 0 or center <= 0 or center >= w:
            continue
        b = min(int(band), ov // 3, center, w - center - 1)
        # 极小画布/贴边接缝：评估带或它两侧的基线带会越界成空切片（mean=nan），
        # 这类带无法比较，直接跳过而不是把 nan 混进平均。
        if b < 1 or center - b <= 0 or center + b > w - 2:
            continue
        seam_grad = float(gx[:, center - b:center + b].mean())
        left = float(gx[:, max(0, center - 3 * b):center - b].mean())
        right = float(gx[:, center + b:min(w - 1, center + 3 * b)].mean())
        ratios.append(seam_grad / max((left + right) * 0.5, 1e-3))
        l_mean = float(np.abs(lab[:, center, :].mean() - lab[:, max(0, center - 2 * b), :].mean()))
        colour_jumps.append(l_mean)
    for center, ov in horizontal:
        if ov <= 0 or center <= 0 or center >= h:
            continue
        b = min(int(band), ov // 3, center, h - center - 1)
        if b < 1 or center - b <= 0 or center + b > h - 2:
            continue
        seam_grad = float(gy[center - b:center + b, :].mean())
        top = float(gy[max(0, center - 3 * b):center - b, :].mean())
        bottom = float(gy[center + b:min(h - 1, center + 3 * b), :].mean())
        ratios.append(seam_grad / max((top + bottom) * 0.5, 1e-3))
        l_mean = float(np.abs(lab[center, :, :].mean() - lab[max(0, center - 2 * b), :, :].mean()))
        colour_jumps.append(l_mean)

    if not ratios:
        return 0.0, "画布内无有效内部接缝带。"

    ratio = float(np.mean(ratios))
    jump = float(np.mean(colour_jumps))
    score = max(0.0, ratio - 1.0) + jump * 4.0
    lines = [
        "%s 接缝评估：%d 条接缝，seam_index=%.4f（越低越好）" % (name, len(ratios), score),
        "  梯度不连续比=%.3f（1.0 等于块内基线），Lab 色带跳变=%.2f" % (ratio, jump),
    ]
    if reference is not None:
        ref = rgb(reference, "%s Seam Metrics" % name)[0].detach().cpu().numpy().astype(np.float32)
        if ref.shape[:2] != img.shape[:2]:
            ref = cv2.resize(ref, (w, h), interpolation=cv2.INTER_CUBIC)
        mae = float(np.abs(img - ref).mean())
        mse = float(((img - ref) ** 2).mean())
        psnr = 99.0 if mse < 1e-10 else 10.0 * np.log10(1.0 / mse)
        lines.append("  对照参考：PSNR=%.2f dB，MAE=%.5f" % (psnr, mae))
    return float(score), "\n".join(lines)


# ============================================================================
# 来自 merge.py
# ============================================================================


def _min_shared(boxes, tw, th):
    """所有相邻块对共享宽度的最小值；单块（无相邻）时返回 None。"""
    xs = sorted({b[0] for b in boxes})
    ys = sorted({b[1] for b in boxes})
    spans = [tw - (xs[i + 1] - xs[i]) for i in range(len(xs) - 1)]
    spans += [th - (ys[i + 1] - ys[i]) for i in range(len(ys) - 1)]
    return min(spans) if spans else None


def _normalise_tiles(tiles, plan, name):
    tw, th = plan["tile"]
    out = [rgb(t, name) for t in (tiles if isinstance(tiles, (list, tuple)) else [tiles])]
    if len(out) == 1 and len(plan["boxes"]) > 1 and out[0].shape[0] == len(plan["boxes"]):
        # 单张堆叠图（batch 恰好等于块数）按块拆开，不用取模避免歧义
        out = list(out[0].split(1, dim=0))
    if len(out) != len(plan["boxes"]):
        raise ValueError("%s: 收到 %d 块，stitcher 需要 %d 块" % (name, len(out), len(plan["boxes"])))
    batch = int(out[0].shape[0])
    for i, t in enumerate(out):
        if int(t.shape[0]) != batch:
            raise ValueError("%s: 第 %d 块 batch=%d，与其他块的 batch=%d 不一致" % (
                name, i + 1, int(t.shape[0]), batch))
    pad = max(0, int(plan.get("padding", 0)))
    if pad > 0:
        # 外扩上下文只用于提供条件，拼回前必须裁回中心 tiles 区域；
        # 尺寸不够时不能静默跳过（否则未裁剪的外扩图会被 resample 错位）。
        need_h, need_w = th + 2 * pad, tw + 2 * pad
        cropped = []
        for i, t in enumerate(out):
            h, w = int(t.shape[1]), int(t.shape[2])
            if h < need_h or w < need_w:
                raise ValueError(
                    "%s: 第 %d 块尺寸 %dx%d 小于 stitcher 声明的 tile_padding 尺寸 %dx%d"
                    "（tile %dx%d + 2 x %d），无法裁回中心" % (
                        name, i + 1, w, h, need_w, need_h, tw, th, pad))
            if h != need_h or w != need_w:
                # 重绘后块尺寸变了（如放大/缩小）：先把整块缩回「tile + 2 x padding」，
                # 再按 padding 偏移裁中心；否则在放大图上按固定像素裁的是左上区域。
                t = resample(t, need_w, need_h)
            cropped.append(t[:, pad:pad + th, pad:pad + tw, :].contiguous())
        out = cropped
    return [resample(t, tw, th) for t in out]


def _neighbour_align(tiles, plan, max_shift, notes):
    """按行优先逐块，用已拼入的共享区作参考做邻域相位相关配准。"""
    boxes = plan["boxes"]
    rw, rh = plan["redraw"]
    tw, th = plan["tile"]
    total = np.zeros((rh, rw, 3), dtype=np.float32)
    coverage = np.zeros((rh, rw), dtype=np.float32)
    out = []
    shifted = 0
    for idx, (tile, (left, top, right, bottom)) in enumerate(zip(tiles, boxes)):
        arr = tile[0].detach().cpu().numpy().astype(np.float32)
        valid = coverage[top:bottom, left:right] > 0
        bbox = shared_bbox(valid) if idx > 0 else None
        if bbox is not None:
            # 只在已拼入邻居的共享区 bbox 内配准；未覆盖处双边同置 0，
            # 避免整块零/常数填充稀释相位相关峰（与 QG _join 的做法一致）。
            y0, y1, x0, x1 = bbox
            placed = (total / np.maximum(coverage[..., None], 1e-6))[
                top + y0:top + y1, left + x0:left + x1
            ]
            sub_valid = valid[y0:y1, x0:x1][..., None]
            guide = np.where(sub_valid, placed, 0.0)
            target = np.where(sub_valid, arr[y0:y1, x0:x1], 0.0)
            shift = measure_shift(guide, target)
            if shift is None:
                notes.append("tile#%d@(%d,%d): skipped(low confidence)" % (idx, left, top))
            elif abs(shift[0]) > max_shift or abs(shift[1]) > max_shift:
                notes.append("tile#%d@(%d,%d): skipped(shift too large %.1f,%.1f)" % (
                    idx, left, top, shift[0], shift[1]))
            else:
                arr = apply_shift(arr, shift[0], shift[1])
                shifted += 1
                notes.append("tile#%d@(%d,%d): shift=(%+.1f,%+.1f) via neighbor" % (
                    idx, left, top, shift[0], shift[1]))
        else:
            notes.append("tile#%d@(%d,%d): n/a (no placed neighbor)" % (idx, left, top))
        out.append(torch.from_numpy(arr)[None])
        total[top:bottom, left:right] += arr
        coverage[top:bottom, left:right] += 1.0
    return out, shifted


def _source_for_frame(sources, frame, plan=None):
    """取源块在当前帧的切片；源块只有单帧时直接复用。

    与 _normalise_tiles 一致：若 stitcher.tiles 写成单张堆叠图（batch 恰好等于块数），
    先按块拆开再取帧，避免把整堆叠误当成一块源导致块数校验失败。
    """
    if not sources:
        return []
    items = sources if isinstance(sources, (list, tuple)) else [sources]
    items = [item[0] if isinstance(item, (list, tuple)) and item else item for item in items]
    if plan is not None and len(items) == 1 and len(plan["boxes"]) > 1:
        t0 = items[0]
        if (isinstance(t0, torch.Tensor) and t0.ndim == 4
                and int(t0.shape[0]) == len(plan["boxes"])):
            items = list(t0.split(1, dim=0))
    out = []
    for t in items:
        if isinstance(t, torch.Tensor):
            if t.ndim == 3:
                t = t.unsqueeze(0)
            if int(t.shape[0]) > 1:
                idx = min(int(frame), int(t.shape[0]) - 1)
                t = t[idx:idx + 1]
        out.append(t)
    return out


def _merge_frame(clean, plan, sources, kind, blend_mode, color_fit, align_mode,
                 max_shift, seam_mode, blend_band, color_strength, final_wavelet,
                 edge_fix, blend_strength, name):
    """单帧拼回主流程，返回 (image, notes)。"""
    notes = [describe_plan(plan), "stitcher=%s, %d tiles" % (kind, len(clean))]

    if edge_fix > 0:
        clean = [fix_edge_band(t, edge_fix) for t in clean]
        notes.append("edge repair: band=%d" % edge_fix)

    if plan.get("padding", 0) > 0:
        notes.append("context: tile_padding=%d px, centre crop before fusion" % plan["padding"])

    if align_mode == "translation":
        clean, count = _neighbour_align(clean, plan, max_shift, notes)
        notes.append("align: translation, %d/%d tiles shifted, limit=%d px" % (
            count, len(clean), max_shift))
        notes.append("align note: neighbour-chained phase correlation can accumulate drift; "
                     "may lock to VAE 16px grid, best for small pixel-space shifts")

    if color_fit == "overlap":
        src = _normalise_tiles(sources, plan, name) if sources else None
        clean, summary = overlap_color_fit(clean, plan, src, color_strength)
        notes.append(summary)
    elif color_fit == "histogram":
        clean, summary = histogram_match(clean, plan, sources, color_strength)
        notes.append(summary)

    if blend_band > 0 and blend_mode == "multi_band":
        notes.append("blend note: blend_band=%d has no effect with multi_band "
                     "(the pyramid always fades the full overlap)" % blend_band)

    if blend_band > 0 and blend_mode != "multi_band" and blend_strength > 0.0:
        min_share = _min_shared(plan["boxes"], *plan["tile"])
        if min_share is not None and (min_share <= 0 or blend_band > min_share):
            notes.append("blend note: blend_band=%d exceeds minimal shared overlap %d px; "
                         "segments without overlap fall back to hard cut" % (blend_band, min_share))

    masks = None
    if seam_mode == "dp":
        if blend_mode in ("multi_band", "none"):
            notes.append("seam: dp skipped (%s uses no soft ramp masks)" % blend_mode)
        elif blend_strength <= 0.0:
            notes.append("seam: dp skipped (blend_strength=0 falls back to hard cut)")
        else:
            masks = dp_seam_masks(clean, plan)
            notes.append("seam: dp minimum-energy path, feather=3")

    result = fuse(clean, plan, mode=blend_mode, blend_band=blend_band, masks=masks,
                  strength=blend_strength)
    notes.append("blend: %s (strength %.2f)" % (blend_mode, blend_strength))

    if final_wavelet > 0.0 and sources:
        guide = fuse(_normalise_tiles(sources, plan, name), plan, mode="linear")
        result = wavelet_color_match(result, guide, final_wavelet)
        notes.append("final color: wavelet @ %.2f" % final_wavelet)

    return result, notes


def merge_tiles(tiles, stitcher, blend_mode="multi_band", color_fit="overlap",
                align_mode="off", max_shift=64, seam_mode="none", blend_band=0,
                color_strength=1.0, final_wavelet=0.0, edge_fix=0,
                blend_strength=1.0, name="QG_TileMerge"):
    """返回 (image, diagnostics)。所有参数默认给出最优推荐，但算法完全独立。

    每块可带多帧（batch>1）：逐帧独立跑完整流程后按 batch 堆叠输出，
    diagnostics 按帧分块列出。
    """
    plan, sources, kind = parse_stitcher(stitcher)
    clean = _normalise_tiles(tiles, plan, name)
    batch = int(clean[0].shape[0])
    kwargs = dict(blend_mode=blend_mode, color_fit=color_fit, align_mode=align_mode,
                  max_shift=max_shift, seam_mode=seam_mode, blend_band=blend_band,
                  color_strength=color_strength, final_wavelet=final_wavelet,
                  edge_fix=edge_fix, blend_strength=blend_strength, name=name)
    if batch == 1:
        result, notes = _merge_frame(clean, plan, _source_for_frame(sources, 0, plan), kind, **kwargs)
        return result, "\n".join(notes)

    images, blocks = [], []
    for frame in range(batch):
        frame_tiles = [t[frame:frame + 1].contiguous() for t in clean]
        image, notes = _merge_frame(frame_tiles, plan, _source_for_frame(sources, frame, plan),
                                    kind, **kwargs)
        images.append(image)
        blocks.append("[frame %d/%d]\n%s" % (frame + 1, batch, "\n".join(notes)))
    return torch.cat(images, dim=0), (
        "batch: %d frames merged independently\n" % batch + "\n".join(blocks))
