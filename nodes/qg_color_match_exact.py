# -*- coding: utf-8 -*-
"""QG_ColorMatchExact — 精确颜色匹配（局部结构对齐 + 逐像素颜色拟合）。

自写于 2026-12-17，供 ComfyUI-QG-tools 使用。

这个节点补上本包「颜色匹配」系列一直缺的一类能力：当参考图与目标图是同一
主体、只是换了颜色 / 光线时，把参考图的颜色几乎逐像素地还原上去。它不是
全局统计迁移（那是 QG_ColorMatch / QG_ColorMatchPro 做的事），而是三段式：

1. 结构对齐 —— 用多尺度亮度光流把参考图轻微地平移 / 缩放 / 拉伸到目标图，
   再用鲁棒仿射剔除局部改动的干扰；对齐失败或收益不足时自动跳过。
2. 局部颜色拟合 —— 在每个像素的邻域内求目标通道到参考通道的 3×3 线性映射，
   得到一个随位置平滑变化的颜色变换场，逐像素作用到原图。这样主体换色而
   纹理、边缘、明暗层次全部保留。
3. 遮罩合成 —— 仅白色区域生效，边缘按高斯羽化；统计与拟合都排除遮罩外像素。

全部用 torch / torch.nn.functional 实现，不依赖任何第三方颜色匹配库，也不
调用 ComfyUI 私有的 comfy.ldm.seedvr 模块（其 wavelet_blur 在此自写等价实现）。
float16 / bfloat16 输入在内部提升到 float32 累加，出口转回原 dtype。
"""
from __future__ import annotations

import math

import torch
import torch.nn.functional as F

from comfy_api.latest import io


# ---------------------------------------------------------------------------
# 平滑：自写 wavelet_blur 等价（3×3 二项式核 + dilation，边界复制填充）。
# 与 comfy.ldm.seedvr.color_fix.wavelet_blur 数值一致，但不导入该私有模块。
# ---------------------------------------------------------------------------
def _wavelet_smooth(image, radius):
    radius = int(radius)
    radius = min(max(1, radius), max(1, min(image.shape[-2:]) // 8))
    kernel = image.new_tensor(
        [[0.0625, 0.125, 0.0625],
         [0.125, 0.25, 0.125],
         [0.0625, 0.125, 0.0625]]
    )
    kernel = kernel[None, None].repeat(image.shape[1], 1, 1, 1)
    padded = F.pad(image, (radius, radius, radius, radius), mode="replicate")
    return F.conv2d(padded, kernel, groups=image.shape[1], dilation=radius)


def _mask_for(mask, index, image):
    """取某一帧遮罩，缩放到图像尺寸并钳到 0..1；无遮罩则整幅有效。"""
    if mask is None:
        return torch.ones(image.shape[:2], device=image.device, dtype=torch.float32)
    if mask.ndim == 4:
        mask = mask.squeeze(-1) if mask.shape[-1] == 1 else mask[..., 0]
    if mask.ndim == 2:
        mask = mask.unsqueeze(0)
    sel = mask[min(index, mask.shape[0] - 1)].to(device=image.device, dtype=torch.float32)
    if sel.shape != image.shape[:2]:
        sel = F.interpolate(sel[None, None], size=image.shape[:2],
                            mode="bilinear", align_corners=False)[0, 0]
    return sel.clamp(0.0, 1.0)


def _nonzero_bbox(mask):
    """遮罩非零包围盒；空遮罩返回 None。"""
    rows = torch.where((mask > 0).any(dim=1))[0]
    cols = torch.where((mask > 0).any(dim=0))[0]
    if rows.numel() == 0 or cols.numel() == 0:
        return None
    return (int(rows[0]), int(rows[-1]) + 1, int(cols[0]), int(cols[-1]) + 1)


def _feather(mask, radius=5):
    """边缘高斯羽化，结果不高于原遮罩（只向内羽化，不向遮罩外扩散）。"""
    radius = int(radius)
    if radius <= 0:
        return mask
    coords = torch.arange(-radius, radius + 1, device=mask.device, dtype=mask.dtype)
    kernel = torch.exp(-coords.square() / 8.0)
    kernel = kernel / kernel.sum()
    blurred = F.conv2d(
        F.pad(mask[None, None], (radius, radius, 0, 0), mode="replicate"),
        kernel[None, None, None, :],
    )
    blurred = F.conv2d(
        F.pad(blurred, (0, 0, radius, radius), mode="replicate"),
        kernel[None, None, :, None],
    )[0, 0]
    return torch.minimum(mask, blurred)


def _gray_level(image_rgb, weight, size):
    """灰度 + 权重预乘后缩放到指定尺度，返回去 premultiplied 的灰度与权重。"""
    w = weight[None, None]
    gray = image_rgb.mean(-1)[None, None] * w
    gray = F.interpolate(gray, size=size, mode="bilinear", align_corners=False, antialias=True)
    w = F.interpolate(w, size=size, mode="bilinear", align_corners=False, antialias=True)
    return gray / w.clamp_min(1e-8), w


def _local_norm(image, weight, size):
    """局部均值方差归一化（9×9 窗口），供光流匹配用。"""
    image = F.interpolate(image * weight, size=size, mode="bilinear",
                          align_corners=False, antialias=True)
    weight = F.interpolate(weight, size=size, mode="bilinear",
                           align_corners=False, antialias=True)
    image = image / weight.clamp_min(1e-8)
    total = F.avg_pool2d(weight, 9, 1, 4).clamp_min(1e-8)
    mean = F.avg_pool2d(image * weight, 9, 1, 4) / total
    var = F.avg_pool2d(image.square() * weight, 9, 1, 4) / total - mean.square()
    return (image - mean) / (var.clamp_min(0) + 0.0025).sqrt(), weight


def _warp_by_flow(image, flow, base, scale, padding="border"):
    grid = (base + flow.permute(0, 2, 3, 1) + 0.5) * scale - 1
    return F.grid_sample(image, grid, mode="bilinear", padding_mode=padding,
                         align_corners=False)


def _robust_affine(design, motion, device, dtype, iters=5):
    """IRLS 拟合 3×3 仿射，迭代压低外点（局部改动）权重。"""
    weights = torch.ones_like(motion[:, 0])
    transform = None
    for _ in range(iters):
        weighted = design * weights[:, None]
        gram = design.T @ weighted
        gram = gram + torch.eye(3, device=device, dtype=dtype) * 1e-4
        transform = torch.linalg.solve(gram, weighted.T @ motion)
        residual = (design @ transform - motion).square().sum(-1).sqrt()
        weights = (0.5 / residual.clamp_min(0.5)).square()
    return transform


def _align_reference(target_rgb, ref_rgb, target_mask, ref_mask):
    """多尺度光流把参考图对齐到目标图；失败 / 收益不足时原样返回参考图。"""
    height, width = target_rgb.shape[:2]
    scale_cap = min(1.0, 768.0 / max(height, width))
    size = (max(1, round(height * scale_cap)), max(1, round(width * scale_cap)))
    target, target_w = _gray_level(target_rgb, target_mask, size)
    palette, palette_w = _gray_level(ref_rgb, ref_mask, size)
    if torch.equal(target, palette) and torch.equal(target_w, palette_w):
        return ref_rgb, ref_mask

    flow = None
    for divisor in (8, 4, 2):
        level = (max(1, size[0] // divisor), max(1, size[1] // divisor))
        if min(level) < 12:
            continue
        tgt_lvl, tgt_mask_lvl = _local_norm(target, target_w, level)
        ref_lvl, ref_mask_lvl = _local_norm(palette, palette_w, level)
        if flow is None:
            flow = torch.zeros(1, 2, *level, device=target_rgb.device, dtype=torch.float32)
        else:
            prev = flow.shape[-2:]
            flow = F.interpolate(flow, size=level, mode="bilinear", align_corners=False)
            flow[:, 0] *= level[1] / prev[1]
            flow[:, 1] *= level[0] / prev[0]
        grid_y, grid_x = torch.meshgrid(
            torch.arange(level[0], device=target_rgb.device, dtype=torch.float32),
            torch.arange(level[1], device=target_rgb.device, dtype=torch.float32),
            indexing="ij",
        )
        base = torch.stack((grid_x, grid_y), dim=-1)[None]
        norm_scale = torch.tensor([2.0 / level[1], 2.0 / level[0]],
                                  device=target_rgb.device, dtype=torch.float32)

        for _ in range(16):
            warped = _warp_by_flow(ref_lvl, flow, base, norm_scale)
            valid = tgt_mask_lvl * _warp_by_flow(ref_mask_lvl, flow, base, norm_scale, "zeros")
            gx = F.pad((warped[..., 2:] - warped[..., :-2]) * 0.5, (1, 1, 0, 0))
            gy = F.pad((warped[..., 2:, :] - warped[..., :-2, :]) * 0.5, (0, 0, 1, 1))
            err = tgt_lvl - warped

            def avg(val):
                return F.avg_pool2d(val * valid, 9, 1, 4)

            xx, yy, xy = avg(gx.square()) + 0.01, avg(gy.square()) + 0.01, avg(gx * gy)
            ex, ey = avg(err * gx), avg(err * gy)
            det = (xx * yy - xy.square()).clamp_min(1e-8)
            delta = torch.cat(((yy * ex - xy * ey) / det, (xx * ey - xy * ex) / det), dim=1)
            delta = F.avg_pool2d(F.pad(delta.clamp(-1, 1), (2,) * 4, mode="replicate"), 5, 1)
            flow = (flow + delta).clamp(-max(level) / 32, max(level) / 32)

    if flow is None:
        return ref_rgb, ref_mask
    fh, fw = flow.shape[-2:]
    valid = (tgt_mask_lvl * ref_mask_lvl)[0, 0] > 0.5
    if not valid.any():
        return ref_rgb, ref_mask
    gy, gx = torch.meshgrid(
        torch.arange(fh, device=target_rgb.device, dtype=torch.float32),
        torch.arange(fw, device=target_rgb.device, dtype=torch.float32),
        indexing="ij",
    )
    coords = torch.stack(((gx + 0.5) * 2 / fw - 1, (gy + 0.5) * 2 / fh - 1,
                          torch.ones_like(gx)), dim=-1)
    design = coords[valid]
    motion = flow[0].permute(1, 2, 0)[valid]
    transform = _robust_affine(design, motion, target_rgb.device, torch.float32)
    flow = (coords @ transform).permute(2, 0, 1)[None]
    if flow.square().sum(1)[0, valid].mean().sqrt() < 0.75:
        return ref_rgb, ref_mask

    grid = (base + flow.permute(0, 2, 3, 1) + 0.5) * norm_scale - 1
    aligned_lvl = F.grid_sample(ref_lvl, grid, mode="bilinear", padding_mode="border",
                                align_corners=False)
    aligned_mask_lvl = F.grid_sample(ref_mask_lvl, grid, mode="bilinear",
                                     padding_mode="zeros", align_corners=False)
    comp = tgt_mask_lvl * ref_mask_lvl * aligned_mask_lvl
    before = ((tgt_lvl - ref_lvl).square() * comp).sum()
    after = ((tgt_lvl - aligned_lvl).square() * comp).sum()
    if after >= before * 0.85:
        return ref_rgb, ref_mask

    flow = F.interpolate(flow, size=(height, width), mode="bilinear", align_corners=False)
    flow[:, 0] *= width / fw
    flow[:, 1] *= height / fh
    gy, gx = torch.meshgrid(
        torch.arange(height, device=target_rgb.device, dtype=torch.float32),
        torch.arange(width, device=target_rgb.device, dtype=torch.float32),
        indexing="ij",
    )
    grid = torch.stack((gx, gy), dim=-1)[None] + flow.permute(0, 2, 3, 1)
    grid = (grid + 0.5) * torch.tensor([2.0 / width, 2.0 / height],
                                       device=target_rgb.device, dtype=torch.float32) - 1
    w = ref_mask[None, None]
    colors = ref_rgb.permute(2, 0, 1)[None] * w
    colors = F.grid_sample(colors, grid, mode="bilinear", padding_mode="zeros",
                           align_corners=False)
    w = F.grid_sample(w, grid, mode="bilinear", padding_mode="zeros", align_corners=False)
    return (colors / w.clamp_min(1e-8))[0].permute(1, 2, 0), w[0, 0]


def _local_color_fit(source, reference, src_mask, ref_mask, work_size=256):
    """逐像素局部 3×3 颜色变换场：邻域协方差求解，平滑上采样后作用到原图。"""
    original = source.permute(2, 0, 1)[None]
    reference = reference.permute(2, 0, 1)[None]
    src_mask = src_mask[None, None]
    ref_mask = ref_mask[None, None]
    h, w = source.shape[:2]
    cap = min(1.0, work_size / max(h, w))
    size = (max(1, round(h * cap)), max(1, round(w * cap)))

    def resize_pm(img, weight):
        img = F.interpolate(img * weight, size=size, mode="bilinear",
                            align_corners=False, antialias=True)
        weight = F.interpolate(weight, size=size, mode="bilinear",
                               align_corners=False, antialias=True)
        return img / weight.clamp_min(1e-8), weight

    src_s, src_w = resize_pm(original, src_mask)
    ref_s, ref_w = resize_pm(reference, ref_mask)
    src_s = _wavelet_smooth(src_s * src_w, 1) / _wavelet_smooth(src_w, 1).clamp_min(1e-8)
    ref_s = _wavelet_smooth(ref_s * ref_w, 1) / _wavelet_smooth(ref_w, 1).clamp_min(1e-8)
    both_w = src_w * ref_w
    radius = max(1, round(max(size) / 16))

    def blur(val):
        return F.avg_pool2d(F.pad(val, (radius,) * 4, mode="replicate"),
                            2 * radius + 1, stride=1)

    total = blur(both_w).clamp_min(1e-8)

    def mean(val):
        return blur(val * both_w) / total

    src_mean, ref_mean = mean(src_s), mean(ref_s)
    src_prod = (src_s[:, :, None] * src_s[:, None]).flatten(1, 2)
    cross_prod = (src_s[:, :, None] * ref_s[:, None]).flatten(1, 2)
    cov = mean(src_prod).unflatten(1, (3, 3)) - src_mean[:, :, None] * src_mean[:, None]
    cross_cov = mean(cross_prod).unflatten(1, (3, 3)) - src_mean[:, :, None] * ref_mean[:, None]
    eye = torch.eye(3, device=source.device, dtype=torch.float32)
    transform = torch.linalg.solve(
        cov.permute(0, 3, 4, 1, 2) + 5e-4 * eye,
        cross_cov.permute(0, 3, 4, 1, 2) + 5e-4 * eye,
    ).permute(0, 3, 4, 1, 2)
    offset = ref_mean - (transform * src_mean[:, :, None]).sum(1)
    transform = mean(transform.flatten(1, 2))
    offset = mean(offset)
    transform = F.interpolate(transform, size=(h, w), mode="bilinear",
                              align_corners=False).unflatten(1, (3, 3))
    offset = F.interpolate(offset, size=(h, w), mode="bilinear", align_corners=False)
    return ((transform * original[:, :, None]).sum(1) + offset)[0].permute(1, 2, 0)


def _extend_correction(source, matched, selected, blend):
    """把抽样区域的修正值扩到羽化软边，再按软边混合。"""
    correction = torch.zeros_like(source)
    correction[selected] = matched.clamp(0.0, 1.0) - source[selected]
    known = selected[None, None].to(source.dtype)
    correction = correction.permute(2, 0, 1)[None]
    guard = 0
    while ((blend > 0) & (known[0, 0] == 0)).any() and guard < max(source.shape[:2]):
        guard += 1
        expanded, indices = F.max_pool2d(known, 3, stride=1, padding=1, return_indices=True)
        nearest = correction.flatten(2).gather(
            2, indices.flatten(2).expand(-1, 3, -1)
        ).reshape_as(correction)
        correction = torch.where(known.bool(), correction, nearest)
        known = expanded
    result = (source + correction[0].permute(1, 2, 0)).clamp(0.0, 1.0)
    return torch.lerp(source, result, blend[..., None])


class QGColorMatchExact(io.ComfyNode):
    CATEGORY = "QG-tools/Image"
    DESCRIPTION = (
        "Precise colour match for the same subject in a different colour or light. "
        "Unlike the statistical match nodes, this first aligns the reference to the "
        "target with multi-scale optical flow (robust affine rejects local edits), "
        "then fits a smooth per-pixel 3x3 colour transform from local neighbourhood "
        "covariance. Structure, texture and shading stay with the target while the "
        "colours follow the reference almost pixel for pixel. A mask restricts the "
        "effect to white areas with a feathered edge; statistics ignore everything "
        "outside it. Alignment is skipped automatically when it fails or brings no "
        "benefit. Fully self-written in torch, with no third-party colour-match "
        "library and no private ComfyUI module."
    )
    SEARCH_ALIASES = [
        "color match", "colour match", "precise color match", "exact color match",
        "local color match", "color fit", "optical flow color", "reference color",
        "recolor", "颜色匹配", "精确匹配", "局部匹配", "追色", "换色", "取色",
    ]

    @classmethod
    def define_schema(cls):
        return io.Schema(
            node_id="QG_ColorMatchExact",
            display_name="Color Match Exact",
            category=cls.CATEGORY,
            description=cls.DESCRIPTION,
            search_aliases=cls.SEARCH_ALIASES,
            inputs=[
                io.Image.Input("image", tooltip="The target image to recolour; a batch is processed frame by frame and alpha is preserved."),
                io.Image.Input("reference", tooltip="The reference supplying the colour. Best when it shows the same subject; it need not match the target size."),
                io.Mask.Input("mask", optional=True, tooltip="White areas are recoloured, black areas keep the original; edges are feathered and out-of-mask pixels are excluded from statistics."),
                io.Mask.Input("reference_mask", optional=True, tooltip="Restricts the reference pixels used for fitting, e.g. to exclude a large background or watermark."),
                io.Float.Input("strength", default=1.0, min=0.0, max=1.0, step=0.05,
                               tooltip="How much of the fitted colour is mixed in: 0 is the original, 1 is a full precise match."),
                io.Boolean.Input("align", default=True,
                                 tooltip="Align the reference to the target by multi-scale optical flow before fitting. Disable when the two are already pixel-aligned to save time."),
                io.Int.Input("feather", default=5, min=0, max=64, step=1,
                            tooltip="Gaussian feather width in pixels at the mask edge; 0 is a hard cut. Only used when a mask is connected."),
                io.Boolean.Input("enabled", default=True,
                                 tooltip="When off, the target passes through unchanged."),
            ],
            outputs=[
                io.Image.Output("IMAGE", tooltip="The recoloured image, same size and batch count as the target."),
            ],
        )

    @classmethod
    def execute(cls, image, reference, strength=1.0, align=True, feather=5,
                enabled=True, mask=None, reference_mask=None):
        if (not enabled) or float(strength) <= 0.0:
            return io.NodeOutput(image)
        out = image.clone()
        for i in range(image.shape[0]):
            src = image[i, ..., :3].to(dtype=torch.float32)
            ref = reference[min(i, reference.shape[0] - 1), ..., :3].to(
                device=src.device, dtype=torch.float32)
            src_mask = _mask_for(mask, i, src)
            ref_mask = _mask_for(reference_mask, i, ref)
            # 统计用二值遮罩（>0.5），合成用连续羽化遮罩：与同类实现的口径一致，
            # 软边遮罩只影响合成过渡，不把部分透明像素带进颜色统计。
            stat_mask = (src_mask > 0.5).to(torch.float32)
            ref_stat = (ref_mask > 0.5).to(torch.float32)
            sel = stat_mask > 0
            ref_sel = ref_stat > 0
            if not bool(sel.any()) or not bool(ref_sel.any()):
                continue
            blend = _feather(src_mask, feather) if mask is not None else stat_mask
            bbox = _nonzero_bbox(stat_mask)
            ref_bbox = _nonzero_bbox(ref_stat)
            if bbox is None or ref_bbox is None:
                continue
            t0, t1, l0, l1 = bbox
            r0, r1, rl0, rl1 = ref_bbox
            src_crop = src[t0:t1, l0:l1]
            src_m_crop = stat_mask[t0:t1, l0:l1]
            ref_crop = ref[r0:r1, rl0:rl1]
            ref_m_crop = ref_stat[r0:r1, rl0:rl1]
            if bool((ref_m_crop > 0).any()) and align:
                ref_crop, ref_m_crop = _align_reference(
                    src_crop, ref_crop, src_m_crop, ref_m_crop)
            fitted = _local_color_fit(src_crop, ref_crop, src_m_crop, ref_m_crop)
            fitted = fitted.clamp(0.0, 1.0)
            sel_crop = src_m_crop > 0
            # crop 内被选中像素的匹配值，按行序对应全图 selected 位置（bbox 外 selected 为假）。
            fitted_flat = fitted[sel_crop]
            # correction 扩展与羽化合成都在全图上进行，软边不被 crop 边界截断。
            blended = _extend_correction(src, fitted_flat, sel, blend)
            if float(strength) < 1.0:
                blended = torch.lerp(src, blended, float(strength))
            affected = blend > 0
            out[i, ..., :3][affected] = blended[affected].to(out.dtype)
        return io.NodeOutput(out)


NODE_CLASS_MAPPINGS = {"QG_ColorMatchExact": QGColorMatchExact}
NODE_DISPLAY_NAME_MAPPINGS = {"QG_ColorMatchExact": "Color Match Exact"}

__all__ = ["NODE_CLASS_MAPPINGS", "NODE_DISPLAY_NAME_MAPPINGS"]
