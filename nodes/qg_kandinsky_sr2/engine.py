"""三阶段超分流水线与遮罩双创造力。

阶段一：所有低清分块经 FLUX VAE 编码为 scaled latent（VAE 驻留一次）。
阶段二：DiT 一次加载，对所有分块做单步流预测与校正。
阶段三：逐块解码，按 Hann 窗在像素域羽化拼接成 RGB。

1x 为原生分辨率增强，编码端跳过 bicubic 重采样。
"""
from __future__ import annotations

import copy
import logging
import math
from typing import Any

import torch
import torch.nn.functional as F

import comfy.model_management
import comfy.utils

from .checkpoint import LoadedDenoiser
from .constants import (CASCADE_PLANS, CREATIVITY_LADDER,
                        DEFAULT_CREATIVITY_INDEX, DECODE_MODE_ALIASES,
                        DECODE_MODES, LEGACY_CREATIVITY_LADDER,
                        MAX_OUTPUT_EDGE, NATIVE_X1_ROWS,
                        SUPPORTED_FACTORS, VAE_SCALE, VAE_SPACIAL_COMPRESSION)
from .fast_vae import FastVAE

log = logging.getLogger("QGKandinskySR2")

# latent 域拼接一次解码整图的面积上限（像素）。超过则回退像素域逐块拼接，
# 避免整图 latent 与解码结果同时占显存导致 OOM。16G 卡上 4096² 可安全容纳。
LATENT_STITCH_MAX_AREA = 4096 * 4096

# P1-5 自动 tile_batch：单 tile（128 latent）激活峰值的经验估算，随 latent 边长四次方缩放。
# 由官方 H100 实测（x4 峰值约 5.9GiB，权重约 4GiB）反推单 tile 激活约 1.5GiB，含安全余量。
TILE_PEAK_BYTES_AT_128 = int(1.5 * 1024 ** 3)
AUTO_BATCH_RESERVE_BYTES = 512 * 1024 ** 2   # 预留给运行时碎片与临时张量


def estimate_tile_batch(free_bytes: int, per_tile_bytes: int, cap: int = 8) -> int:
    """按空闲显存与单 tile 峰值估算批大小（1..cap），低显存回落到 1。

    纯函数，便于无 GPU 环境下做契约测试。free_bytes 为负或峰值非法时返回 1；
    预留 AUTO_BATCH_RESERVE_BYTES 后再整除，避免刚好卡在 OOM 边缘。
    """
    if free_bytes <= 0 or per_tile_bytes <= 0:
        return 1
    usable = free_bytes - AUTO_BATCH_RESERVE_BYTES
    if usable <= 0:
        return 1
    return max(1, min(cap, int(usable // per_tile_bytes)))


def _tile_peak_bytes(loaded: LoadedDenoiser) -> int:
    """按当前权重的 latent tile 边长估算单 tile 激活峰值字节数。"""
    lat = max(1, int(loaded.latent_tile))
    return int(TILE_PEAK_BYTES_AT_128 * (lat / 128.0) ** 4)


def _auto_tile_batch(loaded: LoadedDenoiser) -> int:
    """读取当前设备空闲显存求自动批大小；任何异常都安全回落到 1。"""
    try:
        device = comfy.model_management.get_torch_device()
        free = int(comfy.model_management.get_free_memory(device))
        batch = estimate_tile_batch(free, _tile_peak_bytes(loaded))
        log.info("自动 tile_batch：空闲 %.2f GiB，单 tile 峰值 %.2f GiB → batch=%d",
                 free / 1024 ** 3, _tile_peak_bytes(loaded) / 1024 ** 3, batch)
        return batch
    except Exception as exc:  # 无 CUDA / 显存查询失败：回落到保守值
        log.warning("自动 tile_batch 不可用，回落到 1：%s", exc)
        return 1


# P1-7 1x 色彩对齐模式（独立实现，仅 1x 生效）
COLOR_ALIGN_MODES: tuple[str, ...] = ("off", "mean-std", "lab")


def _srgb_to_lab(rgb: torch.Tensor) -> torch.Tensor:
    """[B,3,H,W] sRGB[0,1] → Lab（L:0..100, a/b:±128），D65 白点，独立实现。"""
    def to_linear(c: torch.Tensor) -> torch.Tensor:
        return torch.where(c <= 0.04045, c / 12.92,
                           ((c + 0.055) / 1.055).pow(2.4))
    r, g, b = rgb[:, 0:1], rgb[:, 1:2], rgb[:, 2:3]
    rl, gl, bl = to_linear(r), to_linear(g), to_linear(b)
    # sRGB D65 → XYZ（归一化到 Y=1）
    x = rl * 0.4124564 + gl * 0.3575761 + bl * 0.1804375
    y = rl * 0.2126729 + gl * 0.7151522 + bl * 0.0721750
    z = rl * 0.0193339 + gl * 0.1191920 + bl * 0.9503041
    xn, yn, zn = 0.95047, 1.0, 1.08883
    def f(t: torch.Tensor) -> torch.Tensor:
        d = 6.0 / 29.0
        return torch.where(t > d ** 3, t.pow(1.0 / 3.0), t / (3 * d * d) + 4.0 / 29.0)
    fx, fy, fz = f(x / xn), f(y / yn), f(z / zn)
    lab = torch.cat([116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)], dim=1)
    return lab


def _lab_to_srgb(lab: torch.Tensor) -> torch.Tensor:
    """[B,3,H,W] Lab → sRGB[0,1]，_srgb_to_lab 的逆，独立实现。"""
    fy = (lab[:, 0:1] + 16) / 116
    fx = fy + lab[:, 1:2] / 500
    fz = fy - lab[:, 2:3] / 200
    d = 6.0 / 29.0
    def finv(t: torch.Tensor) -> torch.Tensor:
        return torch.where(t > d, t.pow(3), 3 * d * d * (t - 4.0 / 29.0))
    xn, yn, zn = 0.95047, 1.0, 1.08883
    x, y, z = finv(fx) * xn, finv(fy) * yn, finv(fz) * zn
    rl = x * 3.2404542 + y * -1.5371385 + z * -0.4985314
    gl = x * -0.9692660 + y * 1.8760108 + z * 0.0415560
    bl = x * 0.0556434 + y * -0.2040259 + z * 1.0572252
    def to_srgb(c: torch.Tensor) -> torch.Tensor:
        c = c.clamp_min(0)
        return torch.where(c <= 0.0031308, c * 12.92,
                           1.055 * c.pow(1.0 / 2.4) - 0.055)
    return torch.cat([to_srgb(rl), to_srgb(gl), to_srgb(bl)], dim=1).clamp(0, 1)


def color_align(enhanced: torch.Tensor, source: torch.Tensor,
                mode: str) -> torch.Tensor:
    """1x 色彩对齐：把增强图的低频色度对齐回原图，抑制整体色偏。

    enhanced: [H,W,3] 或 [1,H,W,3] BHWC；source: [1,3,H,W] BCHW；CPU float32。
    - mean-std：逐通道把 enhanced 的均值/标准差对齐到 source。
    - lab：只把原图的 a/b 低频（高斯模糊后）换给增强图，L 保留增强结果。
    - off：原样返回。
    """
    if mode not in COLOR_ALIGN_MODES:
        raise ValueError(f"不支持的色彩对齐模式：{mode}")
    if mode == "off":
        return enhanced
    squeezed = enhanced.ndim == 3
    enh = enhanced.to(torch.float32)
    if squeezed:
        enh = enh.unsqueeze(0)
    enh = enh.movedim(-1, 1)                  # [B,3,H,W]
    src = source.to(torch.float32)
    if src.ndim == 3:
        src = src.unsqueeze(0)
    if src.shape[-2:] != enh.shape[-2:]:
        src = F.interpolate(src, size=enh.shape[-2:],
                            mode="bilinear", align_corners=False)

    if mode == "mean-std":
        out = torch.empty_like(enh)
        for c in range(3):
            e = enh[:, c:c + 1]
            s = src[:, c:c + 1]
            e_mean, e_std = e.mean(dim=(2, 3), keepdim=True), e.std(dim=(2, 3), keepdim=True)
            s_mean, s_std = s.mean(dim=(2, 3), keepdim=True), s.std(dim=(2, 3), keepdim=True)
            out[:, c:c + 1] = ((e - e_mean) / e_std.clamp_min_(1e-6) * s_std + s_mean)
        merged = out.clamp(0, 1)
    else:  # lab
        enh_lab = _srgb_to_lab(enh)
        src_lab = _srgb_to_lab(src)
        # a/b 低频：原图模糊后替换增强图的低频色度，保留增强图的高频色度细节。
        sigma = max(1.0, min(enh.shape[-1], enh.shape[-2]) / 32.0)
        src_low = _gaussian_blur(src_lab[:, 1:3], sigma)
        enh_low = _gaussian_blur(enh_lab[:, 1:3], sigma)
        merged_lab = torch.cat([enh_lab[:, 0:1],
                                enh_lab[:, 1:3] + (src_low - enh_low)], dim=1)
        merged = _lab_to_srgb(merged_lab)

    out = merged.movedim(1, -1).to(dtype=enhanced.dtype)   # [B,H,W,3]
    return out[0] if squeezed else out


def cascade_output_size(width: int, height: int, factor: int) -> tuple[int, int]:
    """给定输入宽高与倍率，返回实际输出 (宽, 高)。

    8x/16x 受 MAX_OUTPUT_EDGE 长边上限约束：超出时按比例缩小目标，
    避免级联产生超大张量占满内存。1x/2x/4x 为精确整数倍。
    """
    if factor in (1, 2, 4):
        return width * factor, height * factor
    long_edge = max(width, height)
    target = min(long_edge * factor, MAX_OUTPUT_EDGE)
    scale = target / long_edge
    return max(1, round(width * scale)), max(1, round(height * scale))


def _resize_bhwc(images: torch.Tensor, size: tuple[int, int]) -> torch.Tensor:
    """缩放 IMAGE [B,H,W,C] 到 (宽, 高)，alpha 通道一并 bicubic 再裁剪到 [0,1]。"""
    width, height = size
    if images.shape[2] == width and images.shape[1] == height:
        return images
    out = F.interpolate(images.movedim(-1, 1), size=(height, width),
                        mode="bicubic", align_corners=False)
    return out.movedim(1, -1).clamp(0, 1)


def _is_legacy_baked(baked: tuple[float, ...]) -> bool:
    """第一版权重：19 行烘焙表，不含 1x 专有的 7 个时间步。"""
    return len(baked) == 19 and not any(
        abs(n - t) <= 1e-6 for n in NATIVE_X1_ROWS for t in baked)


def resolve_timestep(factor: int, creativity: int, override: Any,
                     baked: tuple[float, ...]) -> float:
    """按倍率与创造力选时间步；override 可显式指定烘焙表中的数值。

    旧版权重（19 行）只有 2x/4x：档位自动沿用旧表并回写一次告警；
    1x 专有档给出明确提示，不再笼统让用户「换权重」。
    """
    legacy = _is_legacy_baked(baked)
    # 第一版权重没有 1x 专项烘焙行，且 1x 的编码路径（不重采样）与新权重配套，
    # 整档拒绝而非只看时间步数值：旧表后几行虽与 1x 档位数值重合，也不能用来做 1x。
    if legacy and factor == 1:
        raise ValueError(
            "当前权重是第一版（19 行烘焙表），仅支持 2x/4x；"
            "1x 原生增强需要新版权重（26 行），请更换权重或改用 2x/4x。")
    value = 0.0
    if isinstance(override, str):
        text = override.strip().lower()
        if text and text not in ("auto", "0", "0.0"):
            value = float(text)
    elif override is not None:
        value = float(override)

    if value > 0:
        chosen = value
    else:
        # 旧权重的 2x/4x 档位沿用旧表（数值与新版相同）；1x 仍走新表，
        # 随后在下面的校验里以精确文案拒绝。
        ladder = (LEGACY_CREATIVITY_LADDER if legacy else CREATIVITY_LADDER).get(factor)
        index = creativity if 0 <= creativity < 9 else DEFAULT_CREATIVITY_INDEX
        chosen = ladder[index] if ladder else 0.244

    if not any(abs(chosen - t) <= 1e-6 for t in baked):
        if any(abs(chosen - t) <= 1e-6 for t in NATIVE_X1_ROWS):
            raise ValueError(
                f"时间步 {chosen} 需要含 1x 支持的 26 行权重，当前权重只有 {len(baked)} 行；"
                "请换用新版权重或改用更高创造力档位。")
        raise ValueError(f"时间步 {chosen} 不在烘焙表内：{list(baked)}")
    if legacy and factor in (2, 4) and override in (None, "auto", "0", "0.0", ""):
        log.warning("Kandinsky 第一版权重（19 行）：%dx 创造力档位已自动沿用旧表；"
                    "该权重不支持 1x，如需 1x 原生增强请换用 26 行新版权重。", factor)
    return chosen


def _tile_starts(length: int, tile: int, stride: int) -> list[int]:
    if length <= tile:
        return [0]
    positions = list(range(0, length - tile + 1, stride))
    if positions[-1] + tile < length:
        positions.append(length - tile)
    return positions


def _hann(length: int, first: bool, last: bool) -> torch.Tensor:
    w = 0.5 - 0.5 * torch.cos(2 * math.pi * torch.arange(length) / length)
    if first:
        w[:length // 2] = 1.0
    if last:
        w[length // 2:] = 1.0
    return w


def _window2d(h: int, w: int, first_row: bool, last_row: bool,
              first_col: bool, last_col: bool) -> torch.Tensor:
    wy = _hann(h, first_row, last_row)
    wx = _hann(w, first_col, last_col)
    return (wy[:, None] * wx[None, :])[None, None, :, :]


def _as_bchw(images: torch.Tensor) -> torch.Tensor:
    """ComfyUI IMAGE [B,H,W,3|4] -> [B,3,H,W]（丢弃 alpha，独立处理）。"""
    return images[..., :3].permute(0, 3, 1, 2).contiguous().float().cpu().clamp(0, 1)


def _resolve_mode(decode_mode: str) -> tuple[str, str | None]:
    """把公开模式名归一到 (拼接域, decode 精度)。

    - pixel + None：快速 VAE + 像素域羽化（默认）
    - pixel + bf16：快速 VAE + bf16 强制解码
    - latent + None：快速 VAE + latent 域羽化（只解码一次整图，最快）
    - stock：标准 VAE encode/decode + 像素域羽化（基准/回退）
    """
    mode = DECODE_MODE_ALIASES.get(decode_mode, decode_mode)
    if mode not in DECODE_MODES:
        raise ValueError(f"不支持的解码模式：{decode_mode}")
    if mode == "exact_stock_pixel_blend":
        return "stock", None
    if mode == "bf16_fused_pixel_blend":
        return "pixel", "bf16"
    if mode == "fast_latent_blend":
        return "latent", None
    return "pixel", None


def _prepare_models(loaded: LoadedDenoiser, vae, fast: FastVAE | None) -> None:
    """DiT 与 VAE 一次驻留 GPU，避免标准包装在每块上反复 load_models_gpu。

    fast 不可用时按旧逻辑只加载 DiT（VAE 由标准 encode/decode 自行管理）。
    """
    if fast is not None and fast.usable and getattr(vae, "patcher", None) is not None:
        try:
            comfy.model_management.load_models_gpu([loaded.patcher, vae.patcher])
            return
        except Exception as exc:  # 双模型驻留失败 -> 退回仅 DiT，保证可用
            log.warning("DiT+VAE 联合驻留失败，退回仅加载 DiT：%s", exc)
    comfy.model_management.load_models_gpu([loaded.patcher])


def _fast_encode(fast: FastVAE | None, vae, crop_bchw: torch.Tensor) -> torch.Tensor:
    """编码一个 BCHW 分块，返回 raw latent（float32）。fast 优先，stock 回退。"""
    if fast is not None and fast.usable:
        return fast.encode_tile(crop_bchw)
    return vae.encode(crop_bchw.movedim(1, -1).contiguous())


def _fast_decode(fast: FastVAE | None, vae, raw_latent: torch.Tensor) -> torch.Tensor:
    """解码 latent，返回 BHWC [1,H,W,3]。fast 直调 first_stage_model，stock 走包装。"""
    if fast is not None and fast.usable:
        # decode_tile 返回 BCHW [1,3,H,W]，统一成 BHWC 供拼接逻辑消费。
        return fast.decode_tile(raw_latent).movedim(1, -1)
    return vae.decode(raw_latent)


def _plan(images: torch.Tensor, low_tile: int, stride: int):
    """为整批图像生成分块计划。"""
    b, h, w = images.shape[0], images.shape[1], images.shape[2]
    plans = []
    total = 0
    for i in range(b):
        pad_h, pad_w = max(0, low_tile - h), max(0, low_tile - w)
        tops = _tile_starts(h + pad_h, low_tile, stride)
        lefts = _tile_starts(w + pad_w, low_tile, stride)
        cells = [(r, c) for r in range(len(tops)) for c in range(len(lefts))]
        total += len(cells)
        plans.append({"tops": tops, "lefts": lefts, "cells": cells,
                      "pad": (pad_h, pad_w), "orig": (h, w)})
    return plans, total


def _encode(vae, image_bchw: torch.Tensor, plan: dict, low_tile: int,
            full_tile: int, progress: comfy.utils.ProgressBar,
            fast: FastVAE | None = None) -> list[torch.Tensor]:
    """阶段一：把一张图的所有分块编码成 scaled latent，全部落在 CPU。"""
    pad_h, pad_w = plan["pad"]
    padded = image_bchw
    if pad_h or pad_w:
        padded = F.pad(padded, (0, pad_w, 0, pad_h), mode="replicate")
    result: list[torch.Tensor] = []
    with torch.inference_mode():
        for top in plan["tops"]:
            for left in plan["lefts"]:
                comfy.model_management.throw_exception_if_processing_interrupted()
                crop = padded[:, :, top:top + low_tile, left:left + low_tile]
                if low_tile != full_tile:
                    crop = F.interpolate(crop, size=(full_tile, full_tile),
                                         mode="bicubic", align_corners=False).clamp(0, 1)
                raw = _fast_encode(fast, vae, crop)
                result.append((raw.float() * VAE_SCALE).cpu())
                progress.update(1)
    return result


def can_use_multi_gpu(requested: bool, device_count: int) -> bool:
    """实验性双卡是否可用：需显式开启且至少两张卡。纯函数便于单卡环境验证。"""
    return bool(requested) and int(device_count) >= 2


def _denoise_dual(loaded: LoadedDenoiser, latents: list[torch.Tensor],
                  timestep: float, row: int, rope: torch.Tensor,
                  dtype: torch.dtype, backend=None) -> list[torch.Tensor]:
    """实验性双卡去噪：DiT 副本驻留第二卡，奇偶 tile 分流、线程池交错。

    仅当 can_use_multi_gpu() 为真时由 _denoise 调用；任何异常向上传播，
    由 _denoise 捕获后回退单卡。encode/decode 仍在主卡，只有 DiT 前向分流。
    """
    from concurrent.futures import ThreadPoolExecutor

    main_dev = loaded.patcher.load_device
    # 选一张不同于主卡的设备；主卡可能在 cuda:0 或其他索引。
    main_idx = main_dev.index if main_dev.type == "cuda" and main_dev.index is not None else 0
    other_idx = next((i for i in range(torch.cuda.device_count()) if i != main_idx), None)
    if other_idx is None:
        raise RuntimeError("找不到可用的第二张 CUDA 卡")
    second_dev = torch.device("cuda", other_idx)

    net0 = loaded.network
    net1 = copy.deepcopy(net0).to(second_dev).eval()
    rope1 = net0.rope_for(int(loaded.latent_tile), int(loaded.latent_tile), second_dev)
    log.info("双 GPU 并行：主卡 %s + 副卡 %s，%d 个 tile 奇偶分流",
             main_dev, second_dev, len(latents))

    active_dtype = dtype

    def run(net, rope_t, dev, chunk: torch.Tensor) -> torch.Tensor:
        # 关键：inference_mode 是线程局部的，worker 线程不继承调用方的上下文。
        # 网络参数为 requires_grad=True，若不在 worker 内显式进入推理模式，
        # 每个 tile 都会构建 autograd 图并常驻，显存随 tile 数线性暴涨。
        with torch.inference_mode():
            # 同理，当前 CUDA 设备也是线程局部的；显式绑定避免 comfy 预取
            # 中不带 device 的临时分配落到默认卡引发跨卡运算错误。
            if dev.type == "cuda" and dev.index is not None:
                torch.cuda.set_device(dev.index)
            use_dtype = active_dtype
            x = chunk.to(device=dev, dtype=use_dtype)
            pred = net(x, row, rope=rope_t, backend=backend)
            if use_dtype == torch.float16 and not bool(torch.isfinite(pred).all()):
                use_dtype = torch.bfloat16 if torch.cuda.is_bf16_supported() else torch.float32
                x = chunk.to(device=dev, dtype=use_dtype)
                pred = net(x, row, rope=rope_t, backend=backend)
            return chunk - timestep * pred.float().cpu()

    # 预热：各用第一个真实 tile 跑一次，避免首次 FX/编译路径交错互相干扰。
    # 主线程侧也进入推理模式，确保对 worker 返回的 inference tensor 的后续
    # 切片/拼接始终处在推理上下文内（worker 内部再进入一层是安全的嵌套）。
    with torch.inference_mode():
        warm = latents[0][:1]
        run(net0, rope, main_dev, warm)
        run(net1, rope1, second_dev, warm)
        del warm

        # 奇偶分流：偶数 tile 用主卡，奇数 tile 用副卡；线程池交错提交。
        results: list[torch.Tensor | None] = [None] * len(latents)
        with ThreadPoolExecutor(max_workers=2) as pool:
            futures = []
            for i, lat in enumerate(latents):
                if i % 2 == 0:
                    fut = pool.submit(run, net0, rope, main_dev, lat)
                else:
                    fut = pool.submit(run, net1, rope1, second_dev, lat)
                futures.append((i, fut))
            for i, fut in futures:
                comfy.model_management.throw_exception_if_processing_interrupted()
                results[i] = fut.result()[0:1].contiguous()
    return [r for r in results if r is not None]


def _denoise(loaded: LoadedDenoiser, latents: list[torch.Tensor], timestep: float,
             tile_batch: int, progress: comfy.utils.ProgressBar,
             multi_gpu: bool = False, backend=None) -> list[torch.Tensor]:
    """阶段二：单步流预测与校正。

    tile_batch=0 表示自动（由调用方解析为正数）；OOM 时把当前 chunk 降到 1 逐块重试，
    避免自动批大小估算偏差导致整个任务失败。
    """
    patcher = loaded.patcher
    net = loaded.network
    device = patcher.load_device
    compute = getattr(loaded, "compute_dtype", None) or torch.bfloat16
    lat = int(loaded.latent_tile)
    # 防御：tile_batch 为 0/负数时 range() 步长非法。正常路径由 _upscale_single
    # 解析为正数，这里兜底保证任何直接调用都不会崩。
    if tile_batch <= 0:
        tile_batch = 1
    comfy.model_management.load_models_gpu([patcher])
    rope = net.rope_for(lat, lat, device)
    row = net.row_of(timestep)

    if backend is None:
        backend = getattr(loaded, "backend", None)
    # 实验性双卡：仅显式开启且 >=2 卡时尝试；任何失败回退单卡，保证可用。
    if multi_gpu and can_use_multi_gpu(True, torch.cuda.device_count()):
        try:
            dual = _denoise_dual(loaded, latents, timestep, row, rope, compute, backend)
            for _ in dual:
                progress.update(1)
            log.info("双 GPU 去噪完成：%d 个 tile", len(dual))
            return dual
        except Exception as exc:
            log.warning("双 GPU 去噪失败，自动回退单卡：%s", exc)
            comfy.model_management.soft_empty_cache()
    elif multi_gpu:
        log.warning("multi_gpu 已开启但仅检测到 %d 张 CUDA 卡，回退单卡。",
                    torch.cuda.device_count())

    corrected: list[torch.Tensor] = []

    def run_chunk(chunk: torch.Tensor, dtype: torch.dtype):
        x = chunk.to(device=device, dtype=dtype)
        pred = net(x, row, rope=rope, backend=backend)
        if dtype == torch.float16 and not bool(torch.isfinite(pred).all()):
            fallback = torch.bfloat16 if torch.cuda.is_bf16_supported() else torch.float32
            x = chunk.to(device=device, dtype=fallback)
            pred = net(x, row, rope=rope, backend=backend)
            dtype = fallback
        fixed = chunk - timestep * pred.float().cpu()
        del x, pred
        return fixed, dtype

    with torch.inference_mode():
        for start in range(0, len(latents), tile_batch):
            comfy.model_management.throw_exception_if_processing_interrupted()
            chunk = torch.cat(latents[start:start + tile_batch], dim=0)
            try:
                fixed, compute = run_chunk(chunk, compute)
            except RuntimeError as exc:
                if tile_batch <= 1 or "out of memory" not in str(exc).lower():
                    raise
                log.warning("批量去噪 OOM（batch=%d），回退逐块重试：%s", tile_batch, exc)
                comfy.model_management.soft_empty_cache()
                fixed = None
                for j in range(chunk.shape[0]):
                    comfy.model_management.throw_exception_if_processing_interrupted()
                    one, compute = run_chunk(chunk[j:j + 1], compute)
                    corrected.append(one[0:1].contiguous())
                    progress.update(1)
            else:
                corrected.extend(fixed[i:i + 1].contiguous() for i in range(fixed.shape[0]))
                progress.update(fixed.shape[0])
            del chunk, fixed
    return corrected


def _decode_stitch(vae, corrected: list[torch.Tensor], plan: dict, factor: int,
                   full_tile: int, progress: comfy.utils.ProgressBar,
                   fast: FastVAE | None = None) -> torch.Tensor:
    """阶段三：逐块解码，在像素域用 Hann 窗羽化拼接为 [3,H,W]。"""
    h, w = plan["orig"]
    out_h, out_w = h * factor, w * factor
    accumulator = torch.zeros(1, out_h, out_w, 3, dtype=torch.float32)
    weights = torch.zeros(1, out_h, out_w, 1, dtype=torch.float32)
    cols = len(plan["lefts"])
    rows = len(plan["tops"])

    with torch.inference_mode():
        for idx, item in enumerate(corrected):
            comfy.model_management.throw_exception_if_processing_interrupted()
            r, c = divmod(idx, cols)
            raw = (item / VAE_SCALE).to(device=vae.device, dtype=vae.vae_dtype)
            decoded = _fast_decode(fast, vae, raw)  # [1, H, W, 3]
            rgb = decoded.float().cpu().clamp(0, 1)
            if rgb.ndim == 4 and rgb.shape[-1] == 3:
                pass  # 已是 BHWC
            elif rgb.ndim == 4:
                rgb = rgb.movedim(1, -1)  # 兜底：BCHW -> BHWC
            if rgb.shape[1:3] != (full_tile, full_tile):
                resized = F.interpolate(rgb.movedim(-1, 1), size=(full_tile, full_tile),
                                        mode="bilinear", align_corners=False)
                rgb = resized.movedim(1, -1)
            top, left = plan["tops"][r] * factor, plan["lefts"][c] * factor
            # 计算解码块与输出画布的交集，小图时 full_tile 会超出画布。
            y0, y1 = top, top + full_tile
            x0, x1 = left, left + full_tile
            cy0, cy1 = max(0, y0), min(out_h, y1)
            cx0, cx1 = max(0, x0), min(out_w, x1)
            if cy1 <= cy0 or cx1 <= cx0:
                progress.update(1)
                continue
            # rgb 中对应交集的切片起点。
            sy0, sx0 = cy0 - y0, cx0 - x0
            rgb_crop = rgb[:, sy0:sy0 + (cy1 - cy0), sx0:sx0 + (cx1 - cx0)]
            win2 = _window2d(full_tile, full_tile,
                             r == 0, r == rows - 1, c == 0, c == cols - 1)[0, 0]
            win_crop = win2[sy0:sy0 + (cy1 - cy0), sx0:sx0 + (cx1 - cx0)][None, :, :, None]
            accumulator[:, cy0:cy1, cx0:cx1] += rgb_crop * win_crop
            weights[:, cy0:cy1, cx0:cx1] += win_crop
            progress.update(1)
    # 分行原地归一化：8x/16x 输出可达上万像素，避免一次性再分配整张 RGB 张量。
    for top in range(0, out_h, full_tile):
        bottom = min(out_h, top + full_tile)
        accumulator[:, top:bottom].div_(weights[:, top:bottom].clamp_min_(1e-6))
    return accumulator.clamp_(0, 1)[0]


def _decode_stitch_latent(vae, corrected: list[torch.Tensor], plan: dict,
                          factor: int, lat_tile: int,
                          progress: comfy.utils.ProgressBar,
                          fast: FastVAE | None) -> torch.Tensor:
    """fast_latent_blend：先在 latent 域羽化拼接成整图，只 decode 一次。

    相比逐块 decode，VAE 只跑一次整图，块数多时提速明显；代价是需要一次性
    容纳整张 latent 与其解码结果。超大输出（8x/16x 级联）由调用方回退到
    像素域拼接，避免显存峰值过高。
    """
    h, w = plan["orig"]
    out_h, out_w = h * factor, w * factor
    cols = len(plan["lefts"])
    rows = len(plan["tops"])
    channels = corrected[0].shape[1]
    lat_h, lat_w = out_h // VAE_SPACIAL_COMPRESSION, out_w // VAE_SPACIAL_COMPRESSION

    accumulator = torch.zeros(1, channels, lat_h, lat_w, dtype=torch.float32)
    weights = torch.zeros(1, 1, lat_h, lat_w, dtype=torch.float32)

    with torch.inference_mode():
        for idx, item in enumerate(corrected):
            comfy.model_management.throw_exception_if_processing_interrupted()
            r, c = divmod(idx, cols)
            lt, lf = lat_tile, lat_tile
            top = plan["tops"][r] * factor // VAE_SPACIAL_COMPRESSION
            left = plan["lefts"][c] * factor // VAE_SPACIAL_COMPRESSION
            cy0, cy1 = max(0, top), min(lat_h, top + lt)
            cx0, cx1 = max(0, left), min(lat_w, left + lf)
            if cy1 <= cy0 or cx1 <= cx0:
                progress.update(1)
                continue
            sy0, sx0 = cy0 - top, cx0 - left
            crop = item[:, :, sy0:sy0 + (cy1 - cy0), sx0:sx0 + (cx1 - cx0)]
            win2 = _window2d(lt, lf, r == 0, r == rows - 1,
                             c == 0, c == cols - 1)[0, 0]
            win_crop = win2[sy0:sy0 + (cy1 - cy0), sx0:sx0 + (cx1 - cx0)][None, None]
            accumulator[:, :, cy0:cy1, cx0:cx1] += crop * win_crop
            weights[:, :, cy0:cy1, cx0:cx1] += win_crop
            progress.update(1)
        accumulator.div_(weights.clamp_min_(1e-6))

        raw = (accumulator / VAE_SCALE).to(device=vae.device, dtype=vae.vae_dtype)
        decoded = _fast_decode(fast, vae, raw)   # [1, H', W', 3]
        decoded = decoded.float().cpu().clamp(0, 1)
        # 输出边长非 8 倍数时，VAE decode 的 H'/W' 会略小于目标，补一次 resize。
        if decoded.shape[1:3] != (out_h, out_w):
            resized = F.interpolate(decoded.movedim(-1, 1), size=(out_h, out_w),
                                    mode="bilinear", align_corners=False)
            decoded = resized.movedim(1, -1)
        return decoded[0]


def _upscale_single(loaded: LoadedDenoiser, vae, images: torch.Tensor,
                    factor: int, creativity: int, overlap: float,
                    tile_batch: int = 1, override: Any = "auto",
                    decode_mode: str = "fast_pixel_blend",
                    sharpen_strength: float = 1.0,
                    sharpen_sigma: float = 1.5,
                    color_align_mode: str = "off",
                    multi_gpu: bool = False) -> torch.Tensor:
    """单次超分：IMAGE [B,H,W,3|4] 放大 factor（1/2/4）倍，返回同布局张量。"""
    if factor not in (1, 2, 4):
        raise ValueError("单次超分倍率只支持 1、2、4")
    if not 0 <= creativity <= 8:
        raise ValueError("创造力必须在 0～8 之间")
    domain, decode_precision = _resolve_mode(decode_mode)

    timestep = resolve_timestep(factor, creativity, override, loaded.baked)
    lat_tile = int(loaded.latent_tile)
    full_tile = lat_tile * 8
    low_tile = full_tile // factor
    stride = max(1, int(low_tile * (1.0 - overlap)))

    has_alpha = images.shape[-1] == 4
    alpha = images[..., 3:4].permute(0, 3, 1, 2).float().cpu() if has_alpha else None
    source = _as_bchw(images)
    plans, total = _make_plans(source, low_tile, stride)
    progress = comfy.utils.ProgressBar(total * 3)

    # 构建快速 VAE（stock 模式不构建）；DiT+VAE 一次驻留。
    fast: FastVAE | None = None
    if domain != "stock":
        candidate = FastVAE(vae, decode_precision or "auto")
        if candidate.usable:
            fast = candidate
    _prepare_models(loaded, vae, fast)

    # 自动批大小必须在模型驻留 GPU 之后估算：get_free_memory 才会扣除 DiT+VAE 权重，
    # 否则读到的是加载前的虚高空闲值，导致批大小被系统性高估而触发 OOM。
    if tile_batch == 0:
        tile_batch = _auto_tile_batch(loaded)

    # latent 域拼接只 decode 一次整图，显存峰值与输出面积成正比；
    # 超大图回退像素域拼接，避免在目标机上也触发 OOM。
    out_area = source.shape[1] * factor * source.shape[2] * factor
    use_latent = domain == "latent" and out_area <= LATENT_STITCH_MAX_AREA

    output: list[torch.Tensor] = []
    for i in range(source.shape[0]):
        plan = plans[i]
        latents = _encode(vae, source[i:i + 1], plan, low_tile, full_tile,
                          progress, fast=fast)
        corrected = _denoise(loaded, latents, timestep, tile_batch, progress,
                             multi_gpu=multi_gpu)
        del latents
        if use_latent:
            rgb = _decode_stitch_latent(vae, corrected, plan, factor,
                                        lat_tile, progress, fast)
        else:
            rgb = _decode_stitch(vae, corrected, plan, factor, full_tile,
                                 progress, fast=fast)
        # 1x 原生增强会把原图一部分高频当噪声抹平；把原图高频换回来，
        # 低频（去噪/重建）仍由模型决定。2x/4x 不需要：细节是模型生成的。
        # strength=0 时关闭回注（默认 1.0 保持现行行为）。
        if factor == 1 and sharpen_strength > 0:
            rgb = residual_sharpen(rgb, source[i:i + 1],
                                   sigma=sharpen_sigma, strength=sharpen_strength)
        if factor == 1 and color_align_mode != "off":
            rgb = color_align(rgb, source[i:i + 1], color_align_mode)
        if has_alpha:
            out_h, out_w = plan["orig"][0] * factor, plan["orig"][1] * factor
            a = F.interpolate(alpha[i:i + 1], size=(out_h, out_w),
                              mode="bilinear", align_corners=False)[0]
            rgb = torch.cat([rgb, a.movedim(0, -1)], dim=-1)
        output.append(rgb)
    return torch.stack(output, dim=0)


# 整图不分块模式的公开解码档位（fast / bf16 / stock）。
# 分块模式的旧名字也接受，只为调用方便；整图没有拼接环节，pixel/latent 两种旧名等价。
WHOLE_DECODE_MODES: tuple[str, ...] = ("fast", "bf16", "stock")
# VAE 空间下采样 8 + DiT patch 2x2 → 整图像素边长需为 16 的倍数。
WHOLE_PIXEL_MULTIPLE = 16
_WHOLE_DECODE_TABLE: dict[str, tuple[bool, str | None]] = {
    "fast": (True, None),
    "bf16": (True, "bf16"),
    "stock": (False, None),
    "fast_pixel_blend": (True, None),
    "fast_latent_blend": (True, None),
    "bf16_fused_pixel_blend": (True, "bf16"),
    "exact_stock_pixel_blend": (False, None),
}


def resolve_whole_decode_mode(decode_mode: str) -> tuple[bool, str | None]:
    """整图解码档位 → (是否使用快速 VAE 通道, 强制解码精度)；非法值明确报错。"""
    key = str(decode_mode).strip().lower()
    if key not in _WHOLE_DECODE_TABLE:
        raise ValueError(
            f"不支持的解码模式：{decode_mode}；可选 {list(WHOLE_DECODE_MODES)}")
    return _WHOLE_DECODE_TABLE[key]


def whole_target_size(width: int, height: int, factor: int) -> tuple[int, int]:
    """整图超分的输出 (宽, 高)：1/2/4 为精确整数倍；8/16 受长边上限约束。"""
    if factor in (1, 2, 4):
        return width * factor, height * factor
    return cascade_output_size(width, height, factor)


def whole_pad_size(width: int, height: int) -> tuple[int, int]:
    """把输出尺寸向右/下补到 WHOLE_PIXEL_MULTIPLE 的倍数（编码前 replicate 填充）。"""
    m = WHOLE_PIXEL_MULTIPLE
    return ((width + m - 1) // m) * m, ((height + m - 1) // m) * m


def _denoise_whole(loaded: LoadedDenoiser, latent: torch.Tensor,
                   timestep: float, backend=None) -> torch.Tensor:
    """整图单次 DiT 前向：RoPE 按整张 latent 的实际 h×w 构造，不做任何分块。

    与 _denoise 的单块路径口径一致；显存不足时给出可操作的提示（改用分块节点）。
    """
    patcher = loaded.patcher
    net = loaded.network
    device = patcher.load_device
    compute = getattr(loaded, "compute_dtype", None) or torch.bfloat16
    lat_h, lat_w = int(latent.shape[-2]), int(latent.shape[-1])
    if lat_h % 2 or lat_w % 2:
        raise ValueError(
            f"整图 latent 尺寸须为偶数（收到 {lat_h}x{lat_w}）："
            "像素边长需为 16 的倍数（VAE 8 倍下采样 + DiT 2x2 patch）。")
    comfy.model_management.load_models_gpu([patcher])
    rope = net.rope_for(lat_h, lat_w, device)
    row = net.row_of(timestep)
    if backend is None:
        backend = getattr(loaded, "backend", None)
    x = latent.to(device=device, dtype=compute)
    try:
        with torch.inference_mode():
            pred = net(x, row, rope=rope, backend=backend)
            if compute == torch.float16 and not bool(torch.isfinite(pred).all()):
                fallback = torch.bfloat16 if torch.cuda.is_bf16_supported() else torch.float32
                del pred, x
                x = latent.to(device=device, dtype=fallback)
                pred = net(x, row, rope=rope, backend=backend)
            return latent - timestep * pred.float().cpu()
    except RuntimeError as exc:
        if "out of memory" in str(exc).lower():
            comfy.model_management.soft_empty_cache()
            raise RuntimeError(
                "整图不分块超分显存不足：整张图（latent %dx%d）一次性送进 DiT，"
                "显存占用随输出面积快速增长。请降低输入尺寸或倍率，"
                "或改用带分块的「Kandinsky SR2 超分」节点。" % (lat_h, lat_w)) from exc
        raise


def _decode_whole(fast: FastVAE | None, vae, corrected: torch.Tensor) -> torch.Tensor:
    """整图解码：corrected latent [1,C,h,w] → [1,H,W,3]（CPU float32，0..1）。"""
    with torch.inference_mode():
        raw = (corrected / VAE_SCALE).to(device=vae.device, dtype=vae.vae_dtype)
        decoded = _fast_decode(fast, vae, raw)
        rgb = decoded.float().cpu().clamp(0, 1)
        if rgb.ndim == 4 and rgb.shape[1] in (3, 4) and rgb.shape[-1] not in (3, 4):
            rgb = rgb.movedim(1, -1)  # 兜底：BCHW -> BHWC
        return rgb


def _upscale_whole_single(loaded: LoadedDenoiser, vae, images: torch.Tensor,
                          factor: int, creativity: int, override: Any = "auto",
                          decode_mode: str = "fast",
                          sharpen_strength: float = 1.0,
                          sharpen_sigma: float = 1.5,
                          color_align_mode: str = "off") -> torch.Tensor:
    """整图单次超分（不分块）：整张图一次编码、一次 DiT 前向、一次解码。

    与 _upscale_single 的口径一致（1/2/4 倍、1x 保锐与色彩对齐、alpha 透传），
    区别只是不切块：先把整张图 bicubic 放大到目标尺寸，再按 16 的倍数对称补齐，
    整张 latent 直接进 DiT（RoPE 按实际尺寸构造），解码后裁回目标尺寸。
    """
    if factor not in (1, 2, 4):
        raise ValueError("单次超分倍率只支持 1、2、4")
    if not 0 <= creativity <= 8:
        raise ValueError("创造力必须在 0～8 之间")
    use_fast, decode_precision = resolve_whole_decode_mode(decode_mode)
    timestep = resolve_timestep(factor, creativity, override, loaded.baked)

    has_alpha = images.shape[-1] == 4
    alpha = images[..., 3:4].permute(0, 3, 1, 2).float().cpu() if has_alpha else None
    source = _as_bchw(images)

    fast: FastVAE | None = None
    if use_fast:
        candidate = FastVAE(vae, decode_precision or "auto")
        if candidate.usable:
            fast = candidate
    _prepare_models(loaded, vae, fast)

    output: list[torch.Tensor] = []
    for i in range(source.shape[0]):
        comfy.model_management.throw_exception_if_processing_interrupted()
        src = source[i:i + 1]
        h, w = int(src.shape[-2]), int(src.shape[-1])
        target_w, target_h = whole_target_size(w, h, factor)
        work = src
        if (target_w, target_h) != (w, h):
            work = F.interpolate(src, size=(target_h, target_w),
                                 mode="bicubic", align_corners=False).clamp(0, 1)
        pad_w, pad_h = whole_pad_size(target_w, target_h)
        if (pad_w, pad_h) != (target_w, target_h):
            work = F.pad(work, (0, pad_w - target_w, 0, pad_h - target_h),
                         mode="replicate")
        with torch.inference_mode():
            raw = _fast_encode(fast, vae, work)
            latent = (raw.float() * VAE_SCALE).cpu()
        del raw
        corrected = _denoise_whole(loaded, latent, timestep)
        del latent
        rgb = _decode_whole(fast, vae, corrected)   # [1, pad_h, pad_w, 3]
        del corrected
        if rgb.shape[1] != target_h or rgb.shape[2] != target_w:
            rgb = rgb[:, :target_h, :target_w]
        # 1x 保锐 / 色彩对齐只对 1x 生效（与 _upscale_single 同口径）。
        if factor == 1 and sharpen_strength > 0:
            rgb = residual_sharpen(rgb, src, sigma=sharpen_sigma, strength=sharpen_strength)
        if factor == 1 and color_align_mode != "off":
            rgb = color_align(rgb, src, color_align_mode)
        if has_alpha:
            a = F.interpolate(alpha[i:i + 1], size=(target_h, target_w),
                              mode="bilinear", align_corners=False)[0]
            rgb = torch.cat([rgb, a.movedim(0, -1).unsqueeze(0)], dim=-1)
        output.append(rgb[0])
    return torch.stack(output, dim=0)


def _upscale_whole_cascade(loaded: LoadedDenoiser, vae, images: torch.Tensor,
                           factor: int, creativity: int, override: Any = "auto",
                           decode_mode: str = "fast",
                           refine_creativity: int | None = None) -> torch.Tensor:
    """8x/16x 两阶段级联（不分块版）：每段都在整图上单次超分，尺寸计划与分块版一致。"""
    plan = CASCADE_PLANS[factor]
    out_w, out_h, stage_inputs = _cascade_stage_plan(
        images.shape[2], images.shape[1], factor)
    log.info("Kandinsky 整图级联 %dx：目标 %dx%d，%d 阶段", factor, out_w, out_h, len(plan))

    working = images
    for index, ((stage_factor, stage_creativity), wanted) in enumerate(zip(plan, stage_inputs)):
        if working.shape[2] != wanted[0] or working.shape[1] != wanted[1]:
            working = _resize_bhwc(working, wanted)
        if index > 0 and refine_creativity is not None:
            stage_c = int(refine_creativity)
        else:
            stage_c = creativity if stage_creativity is None else stage_creativity
        working = _upscale_whole_single(
            loaded, vae, working, stage_factor, stage_c,
            "auto" if index else override, decode_mode,
            sharpen_strength=0.0, sharpen_sigma=1.5, color_align_mode="off")
    if working.shape[2] != out_w or working.shape[1] != out_h:
        working = _resize_bhwc(working, (out_w, out_h))
    return working


def upscale_whole(loaded: LoadedDenoiser, vae, images: torch.Tensor,
                  factor: int, creativity: int,
                  override: Any = "auto",
                  decode_mode: str = "fast",
                  sharpen_strength: float = 1.0,
                  sharpen_sigma: float = 1.5,
                  refine_creativity: int | None = None,
                  color_align_mode: str = "off",
                  kernels: str | None = None) -> torch.Tensor:
    """整图超分（不分块）主入口：整张图一次编码、一次 DiT、一次解码。

    1/2/4 单次；8/16 走整图两阶段级联。保锐与色彩对齐只对 1x 生效；
    refine_creativity 只对 8x/16x 的第二段生效；kernels 透传给融合核档位。
    """
    if kernels is not None and hasattr(loaded, "set_kernels"):
        loaded.set_kernels(kernels)
    if factor not in SUPPORTED_FACTORS:
        raise ValueError(f"放大倍率只支持 {SUPPORTED_FACTORS}，收到 {factor}")
    if not 0 <= creativity <= 8:
        raise ValueError("创造力必须在 0～8 之间")
    if factor in CASCADE_PLANS:
        return _upscale_whole_cascade(loaded, vae, images, factor, creativity,
                                      override, decode_mode, refine_creativity)
    return _upscale_whole_single(loaded, vae, images, factor, creativity, override,
                                 decode_mode, sharpen_strength, sharpen_sigma,
                                 color_align_mode)


def _cascade_stage_plan(width: int, height: int, factor: int):
    """阶段输入尺寸计划：(out_w, out_h, stage_inputs)。

    从最终目标反推每阶段的输入尺寸：第 i 段输入 = 目标 / (后续所有段倍率之积)，
    这样每段输出都不会超过目标上限；第一段输入就是原图（保持保真度）。
    """
    plan = CASCADE_PLANS[factor]
    out_w, out_h = cascade_output_size(width, height, factor)
    target_w, target_h = out_w, out_h
    stage_inputs: list[tuple[int, int]] = []
    for sf, _ in reversed(plan):
        stage_inputs.append((max(1, math.ceil(target_w / sf)),
                             max(1, math.ceil(target_h / sf))))
        target_w, target_h = stage_inputs[-1]
    stage_inputs.reverse()
    stage_inputs[0] = (width, height)
    return out_w, out_h, stage_inputs


def _upscale_cascade(loaded: LoadedDenoiser, vae, images: torch.Tensor,
                     factor: int, creativity: int, overlap: float,
                     tile_batch: int, override: Any,
                     decode_mode: str,
                     refine_creativity: int | None = None,
                     multi_gpu: bool = False) -> torch.Tensor:
    """8x/16x 两阶段级联：4x 主放大 + 低创造力二次细化。

    模型原生只训练 1/2/4 倍；更大倍率靠串联两次单步超分实现。
    第二阶段默认创造力 1（忠实重建），避免二次生成引入伪细节；
    refine_creativity 可显式覆盖（建议 0-4，过高会产生伪细节）。
    """
    plan = CASCADE_PLANS[factor]
    out_w, out_h, stage_inputs = _cascade_stage_plan(
        images.shape[2], images.shape[1], factor)
    log.info("Kandinsky 级联 %dx：目标 %dx%d，%d 阶段", factor, out_w, out_h, len(plan))

    working = images
    for index, ((stage_factor, stage_creativity), wanted) in enumerate(zip(plan, stage_inputs)):
        if working.shape[2] != wanted[0] or working.shape[1] != wanted[1]:
            working = _resize_bhwc(working, wanted)
        # stage_creativity 是计划里第二段锁定的 1（第一段为 None 表示沿用用户 creativity）。
        # refine_creativity 显式给值时覆盖第二段；第一段永远用用户设定的 creativity。
        if index > 0 and refine_creativity is not None:
            stage_c = int(refine_creativity)
        else:
            stage_c = creativity if stage_creativity is None else stage_creativity
        working = _upscale_single(
            loaded, vae, working, stage_factor, stage_c, overlap,
            tile_batch, "auto" if index else override, decode_mode,
            multi_gpu=multi_gpu)
    # 收尾对齐（反推用 ceil，可能有 1px 偏差）。
    if working.shape[2] != out_w or working.shape[1] != out_h:
        working = _resize_bhwc(working, (out_w, out_h))
    return working


def upscale(loaded: LoadedDenoiser, vae, images: torch.Tensor,
            factor: int, creativity: int, overlap: float,
            tile_batch: int = 1, override: Any = "auto",
            decode_mode: str = "fast_pixel_blend",
            sharpen_strength: float = 1.0,
            sharpen_sigma: float = 1.5,
            refine_creativity: int | None = None,
            color_align_mode: str = "off",
            multi_gpu: bool = False,
            kernels: str | None = None) -> torch.Tensor:
    """主入口：把 IMAGE [B,H,W,3|4] 放大 factor 倍，返回同布局张量。

    1/2/4 走单次超分；8/16 走两阶段级联。保锐与色彩对齐只对 1x 生效；
    refine_creativity 只对 8x/16x 的第二段生效，默认 None 沿用锁定值 1。
    kernels 为 None 时沿用 loaded 上现有的融合核档位（默认 auto）。
    """
    if kernels is not None and hasattr(loaded, "set_kernels"):
        loaded.set_kernels(kernels)
    if factor not in SUPPORTED_FACTORS:
        raise ValueError(f"放大倍率只支持 {SUPPORTED_FACTORS}，收到 {factor}")
    if not 0 <= creativity <= 8:
        raise ValueError("创造力必须在 0～8 之间")
    if factor in CASCADE_PLANS:
        return _upscale_cascade(loaded, vae, images, factor, creativity,
                                overlap, tile_batch, override, decode_mode,
                                refine_creativity, multi_gpu)
    return _upscale_single(loaded, vae, images, factor, creativity, overlap,
                           tile_batch, override, decode_mode,
                           sharpen_strength, sharpen_sigma, color_align_mode,
                           multi_gpu)


def _make_plans(source: torch.Tensor, low_tile: int, stride: int):
    """为批次中每张图生成分块计划。"""
    plans = []
    total = 0
    for i in range(source.shape[0]):
        h, w = source.shape[-2:]
        pad_h, pad_w = max(0, low_tile - h), max(0, low_tile - w)
        sh, sw = h + pad_h, w + pad_w
        tops = _tile_starts(sh, low_tile, stride)
        lefts = _tile_starts(sw, low_tile, stride)
        cells = [(r, c) for r in range(len(tops)) for c in range(len(lefts))]
        total += len(cells)
        plans.append({"tops": tops, "lefts": lefts, "cells": cells,
                      "pad": (pad_h, pad_w), "orig": (h, w)})
    return plans, total


def upscale_masked_dual(loaded: LoadedDenoiser, vae, images: torch.Tensor,
                        mask: torch.Tensor, factor: int,
                        creativity_base: int, creativity_protect: int,
                        feather: int, overlap: float,
                        tile_batch: int = 1,
                        decode_mode: str = "fast_pixel_blend",
                        override: Any = "auto",
                        kernels: str | None = None) -> torch.Tensor:
    """遮罩双创造力：保护区域（mask>0.5）用低创造力，其余用高创造力。

    对两组结果按羽化后的 mask 逐像素混合。这是双通策略，
    比按块切换更稳定，且不受分块边界与 mask 边界错位影响。
    """
    if mask is None:
        raise ValueError("遮罩双创造力模式需要提供 MASK")
    if kernels is not None and hasattr(loaded, "set_kernels"):
        loaded.set_kernels(kernels)
    # override 同时作用于两组：显式指定时两通用同一时间步，创造力档位被绕过。
    base = upscale(loaded, vae, images, factor, creativity_base, overlap,
                   tile_batch, override=override, decode_mode=decode_mode)
    protect = upscale(loaded, vae, images, factor, creativity_protect, overlap,
                      tile_batch, override=override, decode_mode=decode_mode)
    out_w, out_h = cascade_output_size(images.shape[2], images.shape[1], factor)
    m = _normalize_mask(mask)                       # -> [B,1,H,W]，不丢失空间信息
    m = F.interpolate(m.float(), size=(out_h, out_w),
                      mode="bilinear", align_corners=False)
    # 羽化：横纵各一次一维高斯，使过渡在两个方向都自然。
    if feather > 0:
        r = max(1, int(feather))
        kernel = _gaussian_kernel(r, m.device)      # [1,1,1,K]
        m = F.conv2d(F.pad(m, (r, r, 0, 0), mode="replicate"), kernel)
        m = F.conv2d(F.pad(m, (0, 0, r, r), mode="replicate"),
                     kernel.transpose(-1, -2))
    # 单张遮罩广播到整批图像（ComfyUI 核心节点惯例）。
    if m.shape[0] == 1 and base.shape[0] > 1:
        m = m.expand(base.shape[0], -1, -1, -1)
    blend = m.clamp(0, 1).to(base.device).movedim(1, -1)   # [B,out_h,out_w,1]
    rgb_base = base[..., :3]
    rgb_prot = protect[..., :3]
    merged = rgb_base * (1 - blend) + rgb_prot * blend
    if base.shape[-1] == 4:
        merged = torch.cat([merged, base[..., 3:4]], dim=-1)
    return merged


def _normalize_mask(mask: torch.Tensor) -> torch.Tensor:
    """把常见 MASK 布局统一成 [B,1,H,W]，保持全部空间信息。

    ComfyUI 的 MASK 约定是 [B,H,W]；同时兼容 [H,W]、[B,H,W,1] 与 [B,1,H,W]。
    """
    if mask.ndim == 2:
        return mask[None, None]
    if mask.ndim == 3:
        return mask[:, None]                        # [B,H,W] -> [B,1,H,W]
    if mask.ndim == 4:
        if mask.shape[-1] == 1 and mask.shape[1] != 1:
            return mask.movedim(-1, 1)              # [B,H,W,1] -> [B,1,H,W]
        return mask
    raise ValueError(f"不支持的遮罩维度 {mask.ndim}，期望 2/3/4")


def _gaussian_kernel(radius: int, device: torch.device) -> torch.Tensor:
    radius = max(1, int(radius))
    x = torch.arange(-radius, radius + 1, dtype=torch.float32, device=device)
    k = torch.exp(-x.square() / (2 * (radius / 2.0) ** 2))
    k = k / k.sum()
    return k.view(1, 1, 1, -1)


def _gaussian_blur(x: torch.Tensor, sigma: float) -> torch.Tensor:
    """可分离高斯模糊，x: [B,C,H,W]；用 conv2d 避免依赖 torchvision。"""
    radius = max(1, int(3 * sigma))
    coords = torch.arange(-radius, radius + 1, dtype=torch.float32, device=x.device)
    kernel = torch.exp(-coords.square() / (2.0 * sigma * sigma))
    kernel = kernel / kernel.sum()
    channels = x.shape[1]
    vertical = kernel.view(1, 1, -1, 1).expand(channels, 1, -1, 1)
    horizontal = kernel.view(1, 1, 1, -1).expand(channels, 1, 1, -1)
    y = F.conv2d(F.pad(x, (0, 0, radius, radius), mode="replicate"),
                 vertical, groups=channels)
    return F.conv2d(F.pad(y, (radius, radius, 0, 0), mode="replicate"),
                    horizontal, groups=channels)


def residual_sharpen(enhanced: torch.Tensor, source: torch.Tensor,
                     sigma: float = 1.5, strength: float = 1.0) -> torch.Tensor:
    """1x 保锐：用原图高频替换增强结果的高频，低频仍由模型决定。

    enhanced: [H,W,3] 或 [1,H,W,3] BHWC（_decode_stitch 返回无 batch 维，
    两种都要接受）；source: [1,3,H,W] BCHW；CPU float32。
    strength=1 时结果 = G(enhanced) + (source - G(source))，即完整保留原图
    细节、同时留下模型对低频的去噪；不是简单叠加，避免高频翻倍出光晕。
    """
    squeezed = enhanced.ndim == 3
    enh = enhanced.to(dtype=torch.float32, device="cpu")
    if squeezed:
        enh = enh.unsqueeze(0)
    enh = enh.movedim(-1, 1)                     # [B,3,H,W]
    src = source.to(dtype=torch.float32, device="cpu")
    if src.ndim == 3:
        src = src.unsqueeze(0)
    if src.shape[-2:] != enh.shape[-2:]:
        src = F.interpolate(src, size=enh.shape[-2:],
                            mode="bilinear", align_corners=False)
    src_hp = src - _gaussian_blur(src, sigma)
    enh_hp = enh - _gaussian_blur(enh, sigma)
    merged = (enh + strength * (src_hp - enh_hp)).clamp(0, 1)
    out = merged.movedim(1, -1).to(dtype=enhanced.dtype)   # [B,H,W,3]
    return out[0] if squeezed else out
