# -*- coding: utf-8 -*-
"""分块拼回的共享算法：ECC 几何配准 + 低频颜色匹配。

由 QG_TileBlend 与 QG_TiledUpscaleStitch 共用，避免同一套数学维护两遍。
纯 numpy / OpenCV，不依赖 ComfyUI，也不加载任何模型。

按原理自写：位移场先在低分辨率估一次，再放大到全分辨率只重采样一遍；
颜色匹配只改低频统计量，不动细节。判定不可靠时原样返回——宁可不改，
也不把一块错误地拉偏。

输入张量口径：rgb 是 (H, W, 3) 的 float32，取值 0..1。
"""
from __future__ import annotations

import math

import cv2
import numpy as np

COLOUR_MODES = ("none", "wavelet", "lab", "adain", "mkl")


def _soft_grey(rgb: np.ndarray, size):
    """灰度 + 高斯模糊：配准用的稳定特征图。"""
    small = cv2.resize(rgb, size, interpolation=cv2.INTER_AREA)
    grey = cv2.cvtColor(small[..., :3], cv2.COLOR_RGB2GRAY)
    return cv2.GaussianBlur(grey, (0, 0), 1.5)


def _correlation(a: np.ndarray, b: np.ndarray) -> float:
    """去掉边缘后算相关系数，避免反射填充污染评分。"""
    return float(cv2.computeECC(a[4:-4, 4:-4], b[4:-4, 4:-4]))


def _local_displacements(fixed: np.ndarray, moving: np.ndarray):
    """7x7 网格上逐点估计小范围平移，插值成整幅位移场。"""
    height, width = fixed.shape
    ys = np.linspace(0, height - 1, 7).round().astype(int)
    xs = np.linspace(0, width - 1, 7).round().astype(int)
    radius = max(24, min(height, width) // 7)
    limit = min(height, width) * 0.01
    samples = np.zeros((len(ys), len(xs), 2), dtype=np.float32)

    for row, y in enumerate(ys):
        for col, x in enumerate(xs):
            y0, y1 = max(0, y - radius), min(height, y + radius + 1)
            x0, x1 = max(0, x - radius), min(width, x + radius + 1)
            a = fixed[y0:y1, x0:x1].copy()
            b = moving[y0:y1, x0:x1].copy()
            if min(float(a.std()), float(b.std())) < 0.015:
                continue
            try:
                score, matrix = cv2.findTransformECC(
                    a, b, np.eye(2, 3, dtype=np.float32), cv2.MOTION_TRANSLATION,
                    (cv2.TERM_CRITERIA_COUNT | cv2.TERM_CRITERIA_EPS, 35, 1e-5),
                )
            except cv2.error:
                continue
            delta = matrix[:, 2]
            if not np.isfinite(delta).all() or np.linalg.norm(delta) > limit:
                continue
            corrected = cv2.warpAffine(
                b, matrix, (x1 - x0, y1 - y0),
                flags=cv2.INTER_LINEAR | cv2.WARP_INVERSE_MAP,
                borderMode=cv2.BORDER_REFLECT_101,
            )
            if score < 0.94 or _correlation(a, corrected) <= _correlation(a, b) + 1e-4:
                continue
            samples[row, col] = delta

    grid_y, grid_x = np.meshgrid(
        np.interp(np.arange(height), ys, np.arange(len(ys))).astype(np.float32),
        np.interp(np.arange(width), xs, np.arange(len(xs))).astype(np.float32),
        indexing="ij",
    )
    field = cv2.remap(samples, grid_x, grid_y, cv2.INTER_LINEAR)
    return cv2.GaussianBlur(field, (0, 0), 4)


def register_tile(reference: np.ndarray, tile: np.ndarray, enabled: bool) -> np.ndarray:
    """把生成块拉回参考位置；判定不可靠时宁可原样返回。"""
    if not enabled or reference is None:
        return tile
    height, width = tile.shape[:2]
    scale = min(1.0, 640.0 / max(height, width))
    small_w, small_h = max(64, round(width * scale)), max(64, round(height * scale))
    if min(small_w, small_h) < 64:
        return tile
    size = (small_w, small_h)
    fixed = _soft_grey(reference, size)
    moving = _soft_grey(tile, size)
    if min(float(fixed.std()), float(moving.std())) < 0.01:
        return tile

    try:
        score, matrix = cv2.findTransformECC(
            fixed, moving, np.eye(2, 3, dtype=np.float32), cv2.MOTION_AFFINE,
            (cv2.TERM_CRITERIA_COUNT | cv2.TERM_CRITERIA_EPS, 100, 1e-6),
        )
    except cv2.error:
        return tile
    linear = matrix[:, :2]
    if (
        score < 0.94
        or not np.isfinite(matrix).all()
        or float(np.max(np.abs(linear - np.eye(2)))) > 0.025
    ):
        return tile

    corners = np.array([
        [0, 0], [0, small_h - 1],
        [small_w - 1, 0], [small_w - 1, small_h - 1],
    ], dtype=np.float32)
    if float(np.max(np.abs(corners @ (linear - np.eye(2)).T + matrix[:, 2]))) > 0.035 * min(size):
        return tile

    aligned = cv2.warpAffine(
        moving, matrix, size,
        flags=cv2.INTER_LINEAR | cv2.WARP_INVERSE_MAP,
        borderMode=cv2.BORDER_REFLECT_101,
    )
    base_score, aligned_score = _correlation(fixed, moving), _correlation(fixed, aligned)
    if aligned_score < base_score:
        return tile

    # 局部补偿只在确实提升相关性时启用。
    field = _local_displacements(fixed, aligned)
    x, y = np.meshgrid(np.arange(small_w, dtype=np.float32), np.arange(small_h, dtype=np.float32))
    px, py = x + field[..., 0], y + field[..., 1]
    map_x = linear[0, 0] * px + linear[0, 1] * py + matrix[0, 2]
    map_y = linear[1, 0] * px + linear[1, 1] * py + matrix[1, 2]
    local = cv2.remap(moving, map_x, map_y, cv2.INTER_LINEAR, borderMode=cv2.BORDER_REFLECT_101)
    if _correlation(fixed, local) > aligned_score + 2.5e-5:
        aligned_score = _correlation(fixed, local)
    else:
        map_x = linear[0, 0] * x + linear[0, 1] * y + matrix[0, 2]
        map_y = linear[1, 0] * x + linear[1, 1] * y + matrix[1, 2]

    # 位移图在低分辨率上估一次，再放大到全分辨率重采样，省一次大图 ECC。
    dx = cv2.resize(map_x - x, (width, height), interpolation=cv2.INTER_LINEAR) * (width / small_w)
    dy = cv2.resize(map_y - y, (width, height), interpolation=cv2.INTER_LINEAR) * (height / small_h)
    dx += np.arange(width, dtype=np.float32)[None, :]
    dy += np.arange(height, dtype=np.float32)[:, None]
    return cv2.remap(tile, dx, dy, cv2.INTER_LANCZOS4, borderMode=cv2.BORDER_REFLECT_101)


def colour_transfer(tile: np.ndarray, guide: np.ndarray, method: str) -> np.ndarray:
    """把块的低频颜色对齐到参考图；只影响色调，不动细节。"""
    if method == "none":
        return tile
    if method == "wavelet":
        low_tile, low_guide = tile, guide
        for radius in (1, 2, 4, 8, 16):
            kernel = np.zeros(2 * radius + 1, dtype=np.float32)
            kernel[[0, radius, 2 * radius]] = (0.25, 0.5, 0.25)
            low_tile = cv2.sepFilter2D(low_tile, -1, kernel, kernel, borderType=cv2.BORDER_REPLICATE)
            low_guide = cv2.sepFilter2D(low_guide, -1, kernel, kernel, borderType=cv2.BORDER_REPLICATE)
        return np.clip(tile - low_tile + low_guide, 0.0, 1.0)

    working, target = tile, guide
    if method == "lab":
        working = cv2.cvtColor(tile, cv2.COLOR_RGB2LAB)
        target = cv2.cvtColor(guide, cv2.COLOR_RGB2LAB)
    stride = max(1, int(math.ceil(max(tile.shape[:2]) / 256.0)))
    src = working[::stride, ::stride].reshape(-1, 3).astype(np.float64)
    dst = target[::stride, ::stride].reshape(-1, 3).astype(np.float64)
    src_mean, dst_mean = src.mean(0), dst.mean(0)

    if method == "mkl":
        a = src - src_mean
        b = dst - dst_mean
        cov_a = a.T @ a / max(1, len(a) - 1)
        cov_b = b.T @ b / max(1, len(b) - 1)
        vals, vecs = np.linalg.eigh(cov_a)
        roots = np.sqrt(np.maximum(vals, 1e-8))
        inv_sqrt = (vecs / roots) @ vecs.T
        sqrt_a = (vecs * roots) @ vecs.T
        vals, vecs = np.linalg.eigh(sqrt_a @ cov_b @ sqrt_a)
        middle = (vecs * np.sqrt(np.maximum(vals, 0.0))) @ vecs.T
        transform = inv_sqrt @ middle @ inv_sqrt
    else:
        transform = np.diag(dst.std(0) / np.maximum(src.std(0), 1e-6))

    affine = np.column_stack((transform, dst_mean - transform @ src_mean)).astype(np.float32)
    result = cv2.transform(working, affine)
    if method == "lab":
        result = cv2.cvtColor(result, cv2.COLOR_LAB2RGB)
    return np.clip(result, 0.0, 1.0)
