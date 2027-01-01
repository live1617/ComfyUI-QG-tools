# -*- coding: utf-8 -*-
"""QG_FrequencyDetailRestore —— 高/低频细节恢复：用细节图的高频补回底图细节。

自写节点，功能形态与参数口径对齐 LayerStyle「高/低频细节恢复」
（``LayerUtility: HLFrequencyDetailRestore``）：底图 + 细节图 +
保留高频 / 擦除低频 / 遮罩模糊 + 可选遮罩。算法是频率分离，全部自己实现，
只用 torch，不抄任何第三方代码：

  1. ``base = blur(image, erase_low_freq)``
     底图先做低通：擦掉它自己的高频，只留大形状和颜色。填 0 时就是原图。
  2. ``high = detail_image - blur(detail_image, keep_high_freq)``
     细节图减去它的低通，剩下的就是高频细节信号。填 0 时没有高频（high = 0）。
  3. ``restored = clamp(base + high, 0, 1)``
  4. 遮罩（可选）：白色恢复细节、黑色保留原图；``mask_blur`` 羽化遮罩边缘。
     没有 mask 输入而细节图带 alpha（第 4 通道）时，alpha 当遮罩用。

低通半径的单位是像素（高斯 sigma）。小 sigma 用可分离高斯卷积直接算；
大 sigma 用三次箱式模糊近似（标准的箱式高斯近似，任何半径都是 O(像素数)）。

约定（与项目一致）：全英文键、SEARCH_ALIASES、报错英文、纯函数无副作用。
"""

from __future__ import annotations

import math

import torch
import torch.nn.functional as F

from comfy_api.latest import io

from ._qg_execution_helpers import raise_if_interrupted
from ._qg_mask_helpers import NO_MASK_PAINTED, UNPAINTED_MASK_SIZE, is_unpainted_mask

# Radius (gaussian sigma, in pixels) range; mirrors the reference node's INT sliders.
_MAX_RADIUS = 1023
# Up to this sigma a direct separable Gaussian convolution is both exact and cheap;
# above it the three-pass box approximation keeps the cost independent of the radius.
_SMALL_SIGMA = 4.0
_CHUNK = 4


# ---------------------------------------------------------------- blurring


def _box_radii(sigma):
    """Three box radii whose variances add up to sigma squared.

    The standard box-approximation recipe: take an odd low box width and the
    odd width two above it, then spend the three passes between them so the
    summed variance lands on the target sigma.
    """
    ideal = math.sqrt(12.0 * sigma * sigma / 3.0 + 1.0)
    low = int(math.floor(ideal))
    if low % 2 == 0:
        low -= 1
    low = max(low, 1)
    high = low + 2
    count = (12.0 * sigma * sigma - 3.0 * low * low - 12.0 * low - 9.0) / (-4.0 * low - 4.0)
    count = max(0, min(3, int(round(count))))
    widths = [low] * count + [high] * (3 - count)
    return [max(1, (width - 1) // 2) for width in widths]


def _box_1d(values, radius, dim):
    """Mean over a (2r+1) window along one axis, edges repeated, in O(n)."""
    if radius <= 0:
        return values
    length = int(values.shape[dim])
    if length <= 1:
        return values
    index = torch.arange(-radius, length + radius, device=values.device).clamp_(0, length - 1)
    padded = values.index_select(dim, index)
    # float32 累积即可：滑动窗口里相邻前缀和相减，误差只留在窗口和的量级；
    # 实测 4096x4096 / sigma=128 三遍箱式模糊后与 float64 的最大差 1.19e-6
    # （0.0003/255，远小于 8-bit 量化步长），而中间张量显存减半。
    sums = torch.cumsum(padded, dim=dim, dtype=torch.float32)
    zero = torch.zeros_like(sums.narrow(dim, 0, 1))
    sums = torch.cat([zero, sums], dim=dim)
    window = sums.narrow(dim, 2 * radius + 1, length) - sums.narrow(dim, 0, length)
    return (window / float(2 * radius + 1)).to(values.dtype)


def _box_gaussian(values, sigma):
    """Three-pass box blur approximating a Gaussian of this sigma."""
    out = values
    for radius in _box_radii(sigma):
        out = _box_1d(out, radius, 2)
        out = _box_1d(out, radius, 3)
    return out


def _gauss_conv(values, sigma):
    """Exact separable Gaussian blur (N, C, H, W), edges repeated."""
    height, width = int(values.shape[2]), int(values.shape[3])
    limit = min(height, width) - 1
    if limit <= 0:
        return values
    radius = min(max(1, int(math.ceil(3.0 * sigma))), limit)
    taps = torch.arange(-radius, radius + 1, dtype=values.dtype, device=values.device)
    kernel = torch.exp(-(taps * taps) / (2.0 * sigma * sigma))
    kernel = kernel / kernel.sum()
    channels = int(values.shape[1])
    across = kernel.view(1, 1, 1, -1).repeat(channels, 1, 1, 1)
    down = kernel.view(1, 1, -1, 1).repeat(channels, 1, 1, 1)
    out = F.conv2d(F.pad(values, (radius, radius, 0, 0), mode="replicate"), across, groups=channels)
    out = F.conv2d(F.pad(out, (0, 0, radius, radius), mode="replicate"), down, groups=channels)
    return out


def _blur(values, sigma):
    """Low-pass with a gaussian of this sigma (in pixels); 0 leaves it alone."""
    if sigma <= 0.0:
        return values
    if sigma <= _SMALL_SIGMA:
        return _gauss_conv(values, sigma)
    return _box_gaussian(values, sigma)


# ---------------------------------------------------------------- shapes


def _take(frames, start, end):
    """Frames start..end of a batch, or its one frame repeated."""
    if int(frames.shape[0]) == 1:
        return frames[:1].expand(end - start, *frames.shape[1:])
    return frames[start:end]


def _rgb_bchw(frames):
    """BHWC float frames as (B, 3, H, W): the first three channels; one channel is copied to three."""
    channels = int(frames.shape[-1])
    if channels == 1:
        rgb = frames.expand(-1, -1, -1, 3)
    elif channels == 2:
        rgb = torch.cat([frames, torch.zeros_like(frames[..., :1])], dim=-1)
    else:
        rgb = frames[..., :3]
    return rgb.movedim(-1, 1).contiguous()


def _resize_frames(frames, height, width):
    """A BHWC batch at another size (smooth bicubic, antialiased when shrinking)."""
    if int(frames.shape[1]) == height and int(frames.shape[2]) == width:
        return frames
    if int(frames.shape[0]) == 0:
        return torch.empty((0, height, width, int(frames.shape[-1])), dtype=frames.dtype, device=frames.device)
    moved = frames.movedim(-1, 1).float()
    moved = F.interpolate(moved, size=(height, width), mode="bicubic", align_corners=False, antialias=True)
    return moved.movedim(1, -1).clamp(0.0, 1.0)


def _resize_mask(frames, height, width):
    """A BHW mask batch at another size (bilinear)."""
    if int(frames.shape[-2]) == height and int(frames.shape[-1]) == width:
        return frames
    resized = F.interpolate(
        frames.unsqueeze(1).float(), size=(height, width), mode="bilinear", align_corners=False
    )
    return resized[:, 0]


def _mask_bhw(mask, height, width):
    """The mask as BHW floats, or a plain-words error for one that cannot be used."""
    if not isinstance(mask, torch.Tensor):
        raise ValueError("Frequency Detail Restore expected a MASK.")
    if mask.ndim == 2:
        mask = mask.unsqueeze(0)
    elif mask.ndim == 4 and int(mask.shape[1]) == 1:
        mask = mask[:, 0]
    if mask.ndim != 3:
        raise ValueError("Frequency Detail Restore expected a MASK.")
    if is_unpainted_mask(mask) and (height, width) != UNPAINTED_MASK_SIZE:
        raise ValueError(NO_MASK_PAINTED)
    return mask


# ---------------------------------------------------------------- the node's work


def restore_detail(image, detail_image, keep_high_freq=64, erase_low_freq=32,
                   mask_blur=16, mask=None):
    """The image with the detail picture's high frequencies restored on it.

    keep_high_freq / erase_low_freq / mask_blur are gaussian radii in pixels
    (0..1023). Returns a batch of the same layout as ``image``; alpha and any
    channels beyond RGB are carried over from ``image`` unchanged.
    """
    for picture, name in ((image, "image"), (detail_image, "detail_image")):
        if not isinstance(picture, torch.Tensor) or picture.ndim != 4:
            raise ValueError(f"Frequency Detail Restore expected an IMAGE batch on {name}.")
    if int(image.shape[0]) == 0:
        return image
    height, width = int(image.shape[1]), int(image.shape[2])
    if height == 0 or width == 0:
        return image

    device = image.device
    detail = detail_image.to(device=device)
    if int(detail.shape[1]) != height or int(detail.shape[2]) != width:
        detail = _resize_frames(detail, height, width)
        print("[QG-tools] Frequency Detail Restore: detail_image was resized to the image's size.")

    # A detail picture with an alpha channel uses it as the mask when no mask is wired in.
    detail_alpha = detail[..., 3].float() if int(detail.shape[-1]) > 3 else None

    if mask is not None:
        mask_bhw = _mask_bhw(mask, height, width)
        alpha_source = _resize_mask(mask_bhw.to(device=device, dtype=torch.float32), height, width).clamp(0.0, 1.0)
    elif detail_alpha is not None:
        alpha_source = _resize_mask(detail_alpha.to(device=device), height, width).clamp(0.0, 1.0)
    else:
        alpha_source = None

    runs = [
        int(image.shape[0]),
        int(detail.shape[0]),
        int(alpha_source.shape[0]) if alpha_source is not None else 1,
    ]
    sizes = {count for count in runs if count != 1}
    if len(sizes) > 1:
        listed = " and ".join(str(count) for count in sorted(sizes))
        raise ValueError(
            f"Frequency Detail Restore: the inputs have {listed} frames. "
            "Give them the same number of frames, or one frame."
        )
    frames = sizes.pop() if sizes else 1

    keep = max(0, min(_MAX_RADIUS, int(round(float(keep_high_freq)))))
    erase = max(0, min(_MAX_RADIUS, int(round(float(erase_low_freq)))))
    feather = max(0, min(_MAX_RADIUS, int(round(float(mask_blur)))))

    channels = int(image.shape[-1])
    result = torch.empty((frames, height, width, channels), dtype=image.dtype, device=device)
    for start in range(0, frames, _CHUNK):
        raise_if_interrupted()
        end = min(frames, start + _CHUNK)
        picture = _take(image, start, end).to(device=device, dtype=torch.float32).contiguous()
        detail_frames = _take(detail, start, end).to(device=device, dtype=torch.float32).contiguous()
        image_rgb = _rgb_bchw(picture)
        detail_rgb = _rgb_bchw(detail_frames)

        base = _blur(image_rgb, float(erase)) if erase > 0 else image_rgb
        if keep > 0:
            high = detail_rgb - _blur(detail_rgb, float(keep))
        else:
            high = torch.zeros_like(detail_rgb)
        restored = (base + high).clamp(0.0, 1.0)

        if alpha_source is not None:
            alpha = _take(alpha_source, start, end).to(device=device, dtype=torch.float32).contiguous()
            if feather > 0:
                alpha = _blur(alpha.unsqueeze(1), float(feather)).squeeze(1)
            alpha = alpha.clamp(0.0, 1.0).unsqueeze(1)
            mixed = image_rgb + (restored - image_rgb) * alpha
        else:
            mixed = restored
        mixed = mixed.clamp(0.0, 1.0).movedim(1, -1)

        out = picture.clone()
        if channels >= 3:
            out[..., :3] = mixed
        elif channels == 1:
            out[..., 0] = mixed[..., 0]
        else:
            out[..., :2] = mixed[..., :2]
        result[start:end] = out.to(image.dtype)
    return result


class QGFrequencyDetailRestore(io.ComfyNode):
    CATEGORY = "QG-tools/Image"
    DESCRIPTION = (
        "Restore fine detail by frequency separation. The picture's low "
        "frequencies (blurred by erase_low_freq) keep its shapes and colour, "
        "while the high frequencies of detail_image (what keep_high_freq's "
        "blur leaves out) are laid on top. A mask limits where the detail "
        "comes back (white restores, black keeps the original) and mask_blur "
        "feathers its edge; a detail picture with an alpha channel uses that "
        "alpha as the mask when no mask is wired in. Pure torch."
    )
    SEARCH_ALIASES = [
        "frequency detail restore", "hl frequency detail restore",
        "h/l frequency detail restore", "high low frequency", "high-low frequency",
        "hf detail", "detail restore", "frequency separation", "detail recovery",
        "texture restore", "高低频", "高/低频细节恢复", "高低频细节恢复",
        "高频细节", "细节恢复", "细节还原", "qg",
    ]

    @classmethod
    def define_schema(cls):
        return io.Schema(
            node_id="QG_FrequencyDetailRestore",
            display_name="Frequency Detail Restore",
            category=cls.CATEGORY,
            description=cls.DESCRIPTION,
            search_aliases=cls.SEARCH_ALIASES,
            inputs=[
                io.Image.Input(
                    "image",
                    tooltip="The picture whose shapes, light and colour stay. Its own fine detail is replaced by detail_image's.",
                ),
                io.Image.Input(
                    "detail_image",
                    tooltip="The picture the fine detail comes from. A different size is resized to the image's.",
                ),
                io.Int.Input(
                    "keep_high_freq", default=64, min=0, max=1023, step=1,
                    display_mode=io.NumberDisplay.slider,
                    tooltip="High-frequency radius in pixels: detail smaller than this blur radius comes back. Larger keeps more fine detail; 0 keeps none.",
                ),
                io.Int.Input(
                    "erase_low_freq", default=32, min=0, max=1023, step=1,
                    display_mode=io.NumberDisplay.slider,
                    tooltip="Low-frequency erase radius in pixels: the image is blurred by this before the detail goes on, which removes its own texture. 0 leaves the image as it is.",
                ),
                io.Int.Input(
                    "mask_blur", default=16, min=0, max=1023, step=1,
                    display_mode=io.NumberDisplay.slider,
                    tooltip="Feather radius in pixels for the mask edge. Only used when a mask is present (a wired mask, or detail_image's alpha).",
                ),
                io.Mask.Input(
                    "mask", optional=True,
                    tooltip="Optional. Detail is restored where the mask is white and the original image is kept where it is black.",
                ),
            ],
            outputs=[
                io.Image.Output(
                    "image",
                    tooltip="The image with the detail restored, at the image's size; frame count matches the largest input batch.",
                ),
            ],
        )

    @classmethod
    def execute(cls, image, detail_image, keep_high_freq=64, erase_low_freq=32,
                mask_blur=16, mask=None):
        result = restore_detail(
            image,
            detail_image,
            keep_high_freq=keep_high_freq,
            erase_low_freq=erase_low_freq,
            mask_blur=mask_blur,
            mask=mask,
        )
        return io.NodeOutput(result)


NODE_CLASS_MAPPINGS = {"QG_FrequencyDetailRestore": QGFrequencyDetailRestore}
NODE_DISPLAY_NAME_MAPPINGS = {"QG_FrequencyDetailRestore": "Frequency Detail Restore"}

__all__ = ["NODE_CLASS_MAPPINGS", "NODE_DISPLAY_NAME_MAPPINGS"]
