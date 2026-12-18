"""三阶段超分流水线与遮罩双创造力。

阶段一：所有低清分块经 FLUX VAE 编码为 scaled latent（VAE 驻留一次）。
阶段二：DiT 一次加载，对所有分块做单步流预测与校正。
阶段三：逐块解码，按 Hann 窗在像素域羽化拼接成 RGB。

1x 为原生分辨率增强，编码端跳过 bicubic 重采样。
"""
from __future__ import annotations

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
                        DECODE_MODES, MAX_OUTPUT_EDGE, NATIVE_X1_ROWS,
                        SUPPORTED_FACTORS, VAE_SCALE, VAE_SPACIAL_COMPRESSION)
from .fast_vae import FastVAE

log = logging.getLogger("QGKandinskySR2")

# latent 域拼接一次解码整图的面积上限（像素）。超过则回退像素域逐块拼接，
# 避免整图 latent 与解码结果同时占显存导致 OOM。16G 卡上 4096² 可安全容纳。
LATENT_STITCH_MAX_AREA = 4096 * 4096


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


def resolve_timestep(factor: int, creativity: int, override: Any,
                     baked: tuple[float, ...]) -> float:
    """按倍率与创造力选时间步；override 可显式指定烘焙表中的数值。"""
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
        ladder = CREATIVITY_LADDER.get(factor)
        index = creativity if 0 <= creativity < 9 else DEFAULT_CREATIVITY_INDEX
        chosen = ladder[index] if ladder else 0.244

    if not any(abs(chosen - t) <= 1e-6 for t in baked):
        if any(abs(chosen - t) <= 1e-6 for t in NATIVE_X1_ROWS):
            raise ValueError(
                f"时间步 {chosen} 需要含 1x 支持的 26 行权重，当前权重只有 {len(baked)} 行；"
                "请换用新版权重或改用更高创造力档位。")
        raise ValueError(f"时间步 {chosen} 不在烘焙表内：{list(baked)}")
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


def _denoise(loaded: LoadedDenoiser, latents: list[torch.Tensor], timestep: float,
             tile_batch: int, progress: comfy.utils.ProgressBar) -> list[torch.Tensor]:
    """阶段二：单步流预测与校正。"""
    patcher = loaded.patcher
    net = loaded.network
    device = patcher.load_device
    compute = getattr(loaded, "compute_dtype", None) or torch.bfloat16
    lat = int(loaded.latent_tile)
    comfy.model_management.load_models_gpu([patcher])
    rope = net.rope_for(lat, lat, device)
    row = net.row_of(timestep)

    corrected: list[torch.Tensor] = []
    with torch.inference_mode():
        for start in range(0, len(latents), tile_batch):
            comfy.model_management.throw_exception_if_processing_interrupted()
            chunk = torch.cat(latents[start:start + tile_batch], dim=0)
            x = chunk.to(device=device, dtype=compute)
            pred = net(x, row, rope=rope)
            if compute == torch.float16 and not bool(torch.isfinite(pred).all()):
                fallback = torch.bfloat16 if torch.cuda.is_bf16_supported() else torch.float32
                x = chunk.to(device=device, dtype=fallback)
                pred = net(x, row, rope=rope)
                compute = fallback
            fixed = chunk - timestep * pred.float().cpu()
            corrected.extend(fixed[i:i + 1].contiguous() for i in range(fixed.shape[0]))
            progress.update(fixed.shape[0])
            del x, pred, fixed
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
                    decode_mode: str = "fast_pixel_blend") -> torch.Tensor:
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

    # latent 域拼接只 decode 一次整图，显存峰值与输出面积成正比；
    # 超大图回退像素域拼接，避免在目标机上也触发 OOM。
    out_area = source.shape[1] * factor * source.shape[2] * factor
    use_latent = domain == "latent" and out_area <= LATENT_STITCH_MAX_AREA

    output: list[torch.Tensor] = []
    for i in range(source.shape[0]):
        plan = plans[i]
        latents = _encode(vae, source[i:i + 1], plan, low_tile, full_tile,
                          progress, fast=fast)
        corrected = _denoise(loaded, latents, timestep, tile_batch, progress)
        del latents
        if use_latent:
            rgb = _decode_stitch_latent(vae, corrected, plan, factor,
                                        lat_tile, progress, fast)
        else:
            rgb = _decode_stitch(vae, corrected, plan, factor, full_tile,
                                 progress, fast=fast)
        # 1x 原生增强会把原图一部分高频当噪声抹平；把原图高频换回来，
        # 低频（去噪/重建）仍由模型决定。2x/4x 不需要：细节是模型生成的。
        if factor == 1:
            rgb = residual_sharpen(rgb, source[i:i + 1])
        if has_alpha:
            out_h, out_w = plan["orig"][0] * factor, plan["orig"][1] * factor
            a = F.interpolate(alpha[i:i + 1], size=(out_h, out_w),
                              mode="bilinear", align_corners=False)[0]
            rgb = torch.cat([rgb, a.movedim(0, -1)], dim=-1)
        output.append(rgb)
    return torch.stack(output, dim=0)


def _upscale_cascade(loaded: LoadedDenoiser, vae, images: torch.Tensor,
                     factor: int, creativity: int, overlap: float,
                     tile_batch: int, override: Any,
                     decode_mode: str) -> torch.Tensor:
    """8x/16x 两阶段级联：4x 主放大 + 低创造力二次细化。

    模型原生只训练 1/2/4 倍；更大倍率靠串联两次单步超分实现。
    第二阶段创造力锁 1（忠实重建），避免二次生成引入伪细节。
    """
    plan = CASCADE_PLANS[factor]
    out_w, out_h = cascade_output_size(images.shape[2], images.shape[1], factor)
    log.info("Kandinsky 级联 %dx：目标 %dx%d，%d 阶段", factor, out_w, out_h, len(plan))

    # 从最终目标反推每阶段的输入尺寸：第 i 段输入 = 目标 / (后续所有段倍率之积)。
    # 这样每段输出都不会超过目标上限，避免 16x 产生 16384² 的超大中间张量。
    size_w, size_h = images.shape[2], images.shape[1]
    target_w, target_h = out_w, out_h
    stage_inputs: list[tuple[int, int]] = []
    for sf, _ in reversed(plan):
        stage_inputs.append((max(1, math.ceil(target_w / sf)),
                             max(1, math.ceil(target_h / sf))))
        target_w, target_h = stage_inputs[-1]
    stage_inputs.reverse()
    # 第一段输入就是原图（按计划结果可能与反推值一致，用原图保持保真度）。
    stage_inputs[0] = (size_w, size_h)

    working = images
    for index, ((stage_factor, stage_creativity), wanted) in enumerate(zip(plan, stage_inputs)):
        if working.shape[2] != wanted[0] or working.shape[1] != wanted[1]:
            working = _resize_bhwc(working, wanted)
        stage_c = creativity if stage_creativity is None else stage_creativity
        working = _upscale_single(
            loaded, vae, working, stage_factor, stage_c, overlap,
            tile_batch, "auto" if index else override, decode_mode)
    # 收尾对齐（反推用 ceil，可能有 1px 偏差）。
    if working.shape[2] != out_w or working.shape[1] != out_h:
        working = _resize_bhwc(working, (out_w, out_h))
    return working


def upscale(loaded: LoadedDenoiser, vae, images: torch.Tensor,
            factor: int, creativity: int, overlap: float,
            tile_batch: int = 1, override: Any = "auto",
            decode_mode: str = "fast_pixel_blend") -> torch.Tensor:
    """主入口：把 IMAGE [B,H,W,3|4] 放大 factor 倍，返回同布局张量。

    1/2/4 走单次超分；8/16 走两阶段级联。
    """
    if factor not in SUPPORTED_FACTORS:
        raise ValueError(f"放大倍率只支持 {SUPPORTED_FACTORS}，收到 {factor}")
    if not 0 <= creativity <= 8:
        raise ValueError("创造力必须在 0～8 之间")
    if factor in CASCADE_PLANS:
        return _upscale_cascade(loaded, vae, images, factor, creativity,
                                overlap, tile_batch, override, decode_mode)
    return _upscale_single(loaded, vae, images, factor, creativity, overlap,
                           tile_batch, override, decode_mode)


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
                        decode_mode: str = "fast_pixel_blend") -> torch.Tensor:
    """遮罩双创造力：保护区域（mask>0.5）用低创造力，其余用高创造力。

    对两组结果按羽化后的 mask 逐像素混合。这是双通策略，
    比按块切换更稳定，且不受分块边界与 mask 边界错位影响。
    """
    if mask is None:
        raise ValueError("遮罩双创造力模式需要提供 MASK")
    base = upscale(loaded, vae, images, factor, creativity_base, overlap,
                   tile_batch, decode_mode=decode_mode)
    protect = upscale(loaded, vae, images, factor, creativity_protect, overlap,
                      tile_batch, decode_mode=decode_mode)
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
