# -*- coding: utf-8 -*-
"""QG_ImageSmartSharpen —— 图像智能锐化：双边滤波护边 + 核卷积锐化，按比例混合。

自写节点，功能形态与参数口径对齐同类「智能锐化」节点：
噪波半径 / 避开边缘 / 锐化 / 比率。只用 torch + 可选 cv2 自己实现，
不依赖 kornia，也没有复制任何第三方代码。

算法（逐帧）：
  1. noise_radius > 1 时做双边滤波保边去噪；=1 时不滤波。
  2. sharpen > 0 时做核卷积锐化（3x3 核 [[1,1,1],[1,5,1],[1,1,1]]/13，
     边界填原图，再按 factor 混合）；=0 时不锐化。
  3. 结果 = ratio * 锐化图 + (1-ratio) * 双边图，clamp 到 0..1。

约定（与项目一致）：全英文键、SEARCH_ALIASES、报错英文、纯函数无副作用。
"""

from __future__ import annotations

import numpy as np
import torch

from comfy_api.latest import io


# 与 kornia.enhance.sharpness 相同的 3x3 核，/13 归一化。
_SHARPEN_KERNEL = ((1.0, 1.0, 1.0), (1.0, 5.0, 1.0), (1.0, 1.0, 1.0))
_SHARPEN_DIVISOR = 13.0


def _sharpen_chw(chw: torch.Tensor, factor: float) -> torch.Tensor:
    """Sharpen a CHW image with the classic 3x3 kernel.

    Own torch implementation of the well-known PIL-style sharpen kernel:
    convolve with the kernel, clamp, restore the original border, then blend
    the original with the convolved result by ``factor``. Numerically identical
    to the reference kernel-enhance implementation (verified element-wise).

    factor == 1 leaves the image untouched; <1 softens; >1 sharpens.
    """
    if factor <= 0.0:
        return chw
    channels, height, width = chw.shape
    # A 3x3 kernel needs at least 3x3 pixels. Very small frames (a 1px strip,
    # a 2x2 thumbnail) cannot be convolved; leave them untouched instead of
    # raising a technical RuntimeError that would break the whole workflow.
    if height < 3 or width < 3:
        return chw
    work = chw.unsqueeze(0)  # (1,C,H,W) for depthwise conv
    kernel = chw.new_tensor(_SHARPEN_KERNEL).view(1, 1, 3, 3)
    kernel = kernel.repeat(channels, 1, 1, 1) / _SHARPEN_DIVISOR
    degenerate = torch.nn.functional.conv2d(work, kernel, stride=1, groups=channels)
    degenerate = degenerate.clamp(0.0, 1.0)
    # Fill the 1px border with the source (conv output is H-2 x W-2).
    mask = torch.ones_like(degenerate)
    padded_mask = torch.nn.functional.pad(mask, (1, 1, 1, 1))
    padded_degenerate = torch.nn.functional.pad(degenerate, (1, 1, 1, 1))
    result = torch.where(padded_mask == 1, padded_degenerate, work)
    if factor == 1.0:
        return work.squeeze(0)
    if factor < 1.0:
        blended = result + (work - result) * factor
    else:
        blended = (result + (work - result) * factor).clamp(0.0, 1.0)
    return blended.squeeze(0)


def _sharpen_frame(frame, radius, edge, strength, mix, do_bilateral, do_sharpen,
                   sigma_color, sigma_space):
    """Sharpen one HWC frame; alpha / extra channels pass through untouched.

    OpenCV's bilateralFilter only accepts CV_32FC1 / CV_32FC3. Feeding it a
    four-channel RGBA frame (or float16 / a non-contiguous view) makes it
    abort the process with an assertion, so the colour channels are normalised
    first and anything beyond channel 3 is carried over unchanged.
    """
    source_dtype = frame.dtype
    work = frame.to(torch.float32)
    colour = work[..., :3]
    extra = work[..., 3:] if int(work.shape[-1]) > 3 else None

    if do_bilateral:
        import cv2
        np_colour = np.ascontiguousarray(colour.detach().cpu().numpy(), dtype=np.float32)
        blurred_np = cv2.bilateralFilter(np_colour, radius, sigma_color, sigma_space)
        if blurred_np.ndim == 2:  # single-channel OpenCV returns HxW
            blurred_np = blurred_np[..., None]
        blurred = torch.from_numpy(blurred_np).to(work.device)
    else:
        blurred = colour

    if do_sharpen:
        chw = colour.permute(2, 0, 1)
        sharpened = _sharpen_chw(chw, strength).permute(1, 2, 0)
    else:
        sharpened = colour

    mixed = (mix * sharpened + (1.0 - mix) * blurred).clamp(0.0, 1.0)
    if extra is not None:
        mixed = torch.cat([mixed, extra], dim=-1)
    return mixed.to(source_dtype)


class QGImageSmartSharpen(io.ComfyNode):
    CATEGORY = "QG-tools/Image"
    DESCRIPTION = (
        "Smart sharpen: a bilateral filter removes noise while protecting edges, "
        "then a 3x3 kernel sharpens detail; the two are mixed by ratio. Four "
        "controls mirror the familiar smart-sharpen tool: noise radius (bilateral "
        "diameter), preserve edges (how strongly edges are protected), sharpen "
        "strength and mix ratio. Works frame by frame over an image batch."
    )
    SEARCH_ALIASES = [
        "smart sharpen", "image sharpen", "sharpen", "bilateral sharpen",
        "noise reduction sharpen", "智能锐化", "锐化", "噪波锐化", "护边锐化", "qg",
    ]

    @classmethod
    def define_schema(cls):
        return io.Schema(
            node_id="QG_ImageSmartSharpen",
            display_name="Image Smart Sharpen",
            category="QG-tools/Image",
            description=cls.DESCRIPTION,
            search_aliases=cls.SEARCH_ALIASES,
            inputs=[
                io.Image.Input(
                    "image",
                    tooltip="The image batch to sharpen. Each frame is processed independently.",
                ),
                io.Int.Input(
                    "noise_radius", default=7, min=1, max=25, step=1,
                    tooltip="Bilateral filter diameter for noise removal. 1 disables the filter.",
                ),
                io.Float.Input(
                    "preserve_edges", default=0.75, min=0.0, max=1.0, step=0.05,
                    tooltip="How strongly edges are protected in the bilateral filter. Higher keeps more edge detail.",
                ),
                io.Float.Input(
                    "sharpen", default=5.0, min=0.0, max=25.0, step=0.5,
                    tooltip="Sharpen strength of the 3x3 kernel. 0 disables sharpening, 1 is neutral.",
                ),
                io.Float.Input(
                    "ratio", default=0.5, min=0.0, max=1.0, step=0.1,
                    tooltip="Mix: 0 keeps only the bilateral result, 1 keeps only the sharpened result.",
                ),
            ],
            outputs=[
                io.Image.Output(
                    "image",
                    tooltip="The sharpened images, one frame per input frame, values clamped to 0..1.",
                ),
            ],
        )

    @classmethod
    def execute(
        cls, image, noise_radius=7, preserve_edges=0.75, sharpen=5.0, ratio=0.5,
    ):
        radius = int(noise_radius)
        edge = float(preserve_edges)
        strength = float(sharpen)
        mix = float(ratio)

        # Reference semantics: protect-edges is inverted into the bilateral
        # colour sigma, floored at 0.05; when it is 0 no inversion happens.
        sigma_color = max(1.0 - edge, 0.05) if edge > 0.0 else 0.0
        # Sigma for the spatial domain, matching the reference formula.
        sigma_space = 0.3 * ((radius - 1) * 0.5 - 1) + 0.8
        do_bilateral = radius > 1
        do_sharpen = strength > 0.0

        # cv2 is optional: only import it when the bilateral filter is actually
        # requested, so radius=1 (sharpen-only) works even without cv2 present.
        if do_bilateral:
            import cv2  # noqa: F401

        frame_count = int(image.shape[0])
        if frame_count == 0:
            return io.NodeOutput(image)
        outputs = []
        for index in range(frame_count):
            outputs.append(_sharpen_frame(
                image[index], radius, edge, strength, mix,
                do_bilateral, do_sharpen, sigma_color, sigma_space,
            ))

        return io.NodeOutput(torch.stack(outputs, dim=0))


NODE_CLASS_MAPPINGS = {"QG_ImageSmartSharpen": QGImageSmartSharpen}
NODE_DISPLAY_NAME_MAPPINGS = {"QG_ImageSmartSharpen": "Image Smart Sharpen"}

__all__ = ["NODE_CLASS_MAPPINGS", "NODE_DISPLAY_NAME_MAPPINGS"]
