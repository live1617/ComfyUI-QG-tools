# -*- coding: utf-8 -*-
"""切块拼回的配准与接缝增强（自研实现）。

提供四项能力，供 _qg_tile_image_helpers._join 调用：
  1. 基于 FFT 相位相关的邻域配准：把当前重绘块与已经拼入的邻接块对齐，
     再用位移上限与峰值得分剔除不可靠估计，并产出逐块诊断文本；
  2. 重绘块边缘暗带修复：只处理确实明显偏暗的外缘，避免接缝黑线；
  3. 窄带独占混合权重：overlap 主体由后写块独占，仅在边界带内过渡；
  4. 共享区逐通道色调拉齐：窄带模式下消除块间亮度/色调跳变。

全部只依赖 numpy / OpenCV，不加载模型，也不触碰外部环境。
输入张量口径：(H, W, 3) float32 RGB，取值 0..1。
"""
from __future__ import annotations

import cv2
import numpy as np

# 相位相关下采样的长边上限；太大拖慢 FFT，太小会丢失位移精度
_SHIFT_WORK_MAX = 512
_SHIFT_MIN_SIZE = 32
# 可靠性阈值：主峰对比度、归位后的归一化相关性与增益
_SHIFT_MIN_CONTRAST = 3.0
_SHIFT_MIN_CORR = 0.45
_SHIFT_MIN_GAIN = 0.05
# 边缘修复的探测/回退宽度
_EDGE_PROBE = 6
# 共享区可配准的最小短边（像素）；比值判据会把细长重叠带（如 32x736）误判为没有邻居
_SHARED_MIN_SIDE = 16
# 色调拉齐的 gain / bias 限幅
_TONE_GAIN_RANGE = (0.75, 1.35)
_TONE_BIAS_RANGE = (-0.12, 0.12)


def _grey_window(rgb: np.ndarray):
    """灰度化 + 高通去低频 + Hann 窗，返回 (加窗灰度图, x 缩放, y 缩放, 细节标准差)。

    细节标准差在加窗之前统计：Hann 窗会把窄条的能量压到约三分之一，用加窗后
    的 std 判平坦会把细长共享带误杀。两个轴的缩放系数分别返回，因为短边小于
    _SHIFT_MIN_SIZE 时会被放大到下限，位移换算必须逐轴校正。
    """
    height, width = rgb.shape[:2]
    scale = min(1.0, _SHIFT_WORK_MAX / max(height, width))
    small_w = max(_SHIFT_MIN_SIZE, round(width * scale))
    small_h = max(_SHIFT_MIN_SIZE, round(height * scale))
    small = cv2.resize(rgb, (small_w, small_h), interpolation=cv2.INTER_AREA)
    grey = cv2.cvtColor(small, cv2.COLOR_RGB2GRAY).astype(np.float32)
    detail = grey - cv2.GaussianBlur(grey, (0, 0), 8.0)
    window = np.hanning(small_h).astype(np.float32)[:, None] * np.hanning(small_w).astype(np.float32)[None, :]
    return detail * window, small_w / float(width), small_h / float(height), float(detail.std())


def _ncc(a: np.ndarray, b: np.ndarray) -> float:
    """去边缘后的归一化相关系数，用来核实归位是否真的变好。"""
    if min(a.shape[:2]) < 16:
        return 0.0
    x, y = a[4:-4, 4:-4], b[4:-4, 4:-4]
    x = x - x.mean()
    y = y - y.mean()
    denom = float(np.sqrt((x * x).sum() * (y * y).sum()))
    return float((x * y).sum() / denom) if denom > 1e-8 else 0.0


def shared_bbox(valid: np.ndarray):
    """已拼入共享区掩码的外接框 (y0, y1, x0, x1)；区域太小或太薄时返回 None。

    用共享区的绝对像素与外接框短边判断，而不是它在整块里的面积占比：
    1 行/1 列布局的细长重叠带占比常低于 10%，但绝对面积足够做相位相关。
    """
    if int(valid.sum()) < _SHARED_MIN_SIDE * _SHARED_MIN_SIDE:
        return None
    ys, xs = np.where(valid)
    y0, y1, x0, x1 = int(ys.min()), int(ys.max()) + 1, int(xs.min()), int(xs.max()) + 1
    if min(y1 - y0, x1 - x0) < _SHARED_MIN_SIDE:
        return None
    return y0, y1, x0, x1


def measure_shift(reference: np.ndarray, moving: np.ndarray):
    """估计「把 moving 拉回 reference 所需」的亚像素平移 (dx, dy, contrast, corr)。

    先做高通与加窗，再用普通相位相关求整像素峰并做抛物线亚像素插值，
    最后用归位前后的归一化相关性核实；低置信时返回 None，宁可不配准
    也不把块拉偏。位移上限由调用方按原图像素判定，便于区分超限与低置信。
    """
    if reference is None:
        return None
    ref, sx_ref, sy_ref, ref_detail = _grey_window(reference)
    mov, sx_mov, sy_mov, mov_detail = _grey_window(moving)
    if ref.shape != mov.shape or abs(sx_ref - sx_mov) > 1e-9 or abs(sy_ref - sy_mov) > 1e-9:
        return None
    if min(ref_detail, mov_detail) < 0.01:
        return None

    response = np.fft.irfft2(
        np.fft.rfft2(ref) * np.conj(np.fft.rfft2(mov)), s=ref.shape
    ).astype(np.float32)
    height, width = response.shape
    peak_y, peak_x = np.unravel_index(int(np.argmax(response)), response.shape)
    peak = float(response[peak_y, peak_x])
    contrast = peak / (float(np.median(np.abs(response))) + 1e-6)
    if contrast < _SHIFT_MIN_CONTRAST:
        return None

    # 周期边界换算成带符号位移；numpy ifft 的正指数使峰值落在 -d
    dx = peak_x if peak_x <= width // 2 else peak_x - width
    dy = peak_y if peak_y <= height // 2 else peak_y - height
    # 亚像素抛物线插值
    if 0 < peak_x < width - 1:
        left, right = float(response[peak_y, peak_x - 1]), float(response[peak_y, peak_x + 1])
        denom = left - 2 * peak + right
        if denom < -1e-8:
            dx += 0.5 * (left - right) / denom
    if 0 < peak_y < height - 1:
        up, down = float(response[peak_y - 1, peak_x]), float(response[peak_y + 1, peak_x])
        denom = up - 2 * peak + down
        if denom < -1e-8:
            dy += 0.5 * (up - down) / denom

    matrix = np.array([[1.0, 0.0, dx], [0.0, 1.0, dy]], dtype=np.float32)
    shifted = cv2.warpAffine(
        mov, matrix, (width, height),
        flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE,
    )
    before, after = _ncc(ref, mov), _ncc(ref, shifted)
    needs_gain = abs(dx) > 0.25 or abs(dy) > 0.25
    if after < _SHIFT_MIN_CORR or (needs_gain and after < before + _SHIFT_MIN_GAIN):
        return None
    return (dx / sx_ref, dy / sy_ref, contrast, after)


def apply_shift(tile: np.ndarray, dx: float, dy: float) -> np.ndarray:
    """按 (dx, dy) 平移 tile；方向语义与 measure_shift 的返回值一致。"""
    if abs(dx) < 1e-4 and abs(dy) < 1e-4:
        return tile
    matrix = np.array([[1.0, 0.0, dx], [0.0, 1.0, dy]], dtype=np.float32)
    return cv2.warpAffine(
        tile, matrix, (tile.shape[1], tile.shape[0]),
        flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE,
    )


def fix_edge_band(tile: np.ndarray, probe: int = _EDGE_PROBE) -> np.ndarray:
    """修复重绘块四边可能存在的暗带，保留正常块的原样输出。"""
    height, width = tile.shape[:2]
    depth = min(probe, height // 4, width // 4)
    if depth < 2:
        return tile
    result = tile.copy()
    inner_start, inner_end = depth, depth * 2
    for side in ("left", "right", "top", "bottom"):
        if side == "left":
            outer, inner = result[:, :2], result[:, inner_start:inner_end]
            span = width
        elif side == "right":
            outer, inner = result[:, -2:], result[:, width - inner_end:width - inner_start]
            span = width
        elif side == "top":
            outer, inner = result[:2], result[inner_start:inner_end]
            span = height
        else:
            outer, inner = result[-2:], result[height - inner_end:height - inner_start]
            span = height
        edge_mean = float(outer.mean())
        inner_mean = float(inner.mean())
        if inner_mean < 0.02 or edge_mean >= inner_mean - 0.05:
            continue
        # 暗带只回退到内侧第一列/行，避免把整块纹理抹平
        dark_depth = 1
        for offset in range(1, depth + 1):
            strip = result[:, offset:offset + 1] if side == "left" else (
                result[:, span - offset - 1:span - offset] if side == "right" else (
                    result[offset:offset + 1] if side == "top" else
                    result[span - offset - 1:span - offset]
                )
            )
            if float(strip.mean()) >= inner_mean - 0.05:
                break
            dark_depth = offset + 1
        donor = result[:, inner_start:inner_start + 1] if side == "left" else (
            result[:, width - inner_start - 1:width - inner_start] if side == "right" else (
                result[inner_start:inner_start + 1] if side == "top" else
                result[height - inner_start - 1:height - inner_start]
            )
        )
        if side == "left":
            result[:, :dark_depth] = donor
        elif side == "right":
            result[:, span - dark_depth:] = donor
        elif side == "top":
            result[:dark_depth] = donor
        else:
            result[span - dark_depth:] = donor
    return result


def ramp_edge(length: int, rise: int, fall: int, band: int) -> np.ndarray:
    """窄带独占混合权重：共享区主体归后写块，仅在靠前侧的 band 像素内渐变。

    相邻两块在共享区 [S-share, S) 的对应关系是：先写块的 fall 段与该区
    对齐，后写块的 rise 段也与该区对齐。因此两条渐变必须落在共享区的
    同一侧（靠先写块独占区一侧）才能逐点互补、和恒为 1；若把两条渐变
    分别放在共享区首尾，中间会出现权重全为 0 的黑带。
    """
    weights = np.ones(length, dtype=np.float32)
    band = max(0, int(band))
    rise = max(0, min(int(rise), length))
    fall = max(0, min(int(fall), length))
    if band <= 0:
        # 退化为全带对称渐变，与旧版 _ramp 逐位一致
        if rise:
            weights[:rise] = np.arange(1, rise + 1, dtype=np.float32) / (rise + 1)
        if fall:
            weights[length - fall:] *= np.arange(fall, 0, -1, dtype=np.float32) / (fall + 1)
        return weights
    if rise:
        blend = min(band, rise)
        weights[:blend] = np.linspace(0.0, 1.0, blend, endpoint=False, dtype=np.float32)
        # [blend, rise) 保持 1：后写块独占共享区主体
    if fall:
        blend = min(band, fall)
        start = length - fall
        weights[start:start + blend] = np.linspace(1.0, 0.0, blend, endpoint=False, dtype=np.float32)
        weights[start + blend:length] = 0.0
    return weights


def tone_match(tile: np.ndarray, placed: np.ndarray, band: int) -> np.ndarray:
    """按共享区像素做逐通道 gain + bias 拉齐，消除块间亮度/色调跳变。"""
    if placed is None or placed.shape[:2] != tile.shape[:2] or band <= 0:
        return tile
    height, width = tile.shape[:2]
    band = min(int(band), height // 2, width // 2)
    if band < 2:
        return tile
    # 取四边靠内的共享带；中心区域不参与统计，避免把已拼入块的独占内容带进来
    strips = [
        tile[:, :band], tile[:, -band:], tile[:band], tile[-band:],
    ]
    guides = [
        placed[:, :band], placed[:, -band:], placed[:band], placed[-band:],
    ]
    src = np.concatenate([s.reshape(-1, 3) for s in strips], axis=0).astype(np.float64)
    dst = np.concatenate([g.reshape(-1, 3) for g in guides], axis=0).astype(np.float64)
    if len(src) < 256:
        return tile
    gains = np.ones(3, dtype=np.float64)
    biases = np.zeros(3, dtype=np.float64)
    for channel in range(3):
        x, y = src[:, channel], dst[:, channel]
        if float(x.std()) < 0.015 or float(y.std()) < 0.015:
            continue
        # 只在双边都有有效内容的区域拟合（排除 placed 尚未覆盖的纯零像素）
        valid = (x > 0.01) & (y > 0.01)
        if int(valid.sum()) < 128:
            continue
        xv, yv = x[valid], y[valid]
        variance = float(((xv - xv.mean()) ** 2).mean())
        gain = float(((xv - xv.mean()) * (yv - yv.mean())).mean() / (variance + 1e-6))
        gain = float(np.clip(gain, _TONE_GAIN_RANGE[0], _TONE_GAIN_RANGE[1]))
        bias = float(np.clip(yv.mean() - gain * xv.mean(), _TONE_BIAS_RANGE[0], _TONE_BIAS_RANGE[1]))
        gains[channel], biases[channel] = gain, bias
    if np.allclose(gains, 1.0) and np.allclose(biases, 0.0):
        return tile
    affine = np.column_stack((np.diag(gains), biases)).astype(np.float32)
    return np.clip(cv2.transform(tile, affine), 0.0, 1.0)
