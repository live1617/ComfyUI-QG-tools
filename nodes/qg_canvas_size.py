# -*- coding: utf-8 -*-
"""QG_CanvasSize — 画布尺寸：按形状 × 预算挑选画布并直接给出空 Latent。

节点形态与工作流契约参考 ComfyUI-AusBoss「Latent Size 🆎」（MIT）。
前端是一块 DOM 卡片：比例行挑形状，可拖拽的舞台拉伸真实矩形，尺寸阶梯给出
当前比例下对齐网格的常用尺寸；宽高只是可见的派生结果，存在两个普通 INT
widget 里，因此存档、撤销、API 格式与无头运行都走 LiteGraph 默认通路。

除两个 INT 外还输出同尺寸的空 LATENT，可直接送进采样器；Latent 家族与批次
大小藏在面板齿轮设置的普通 widget 中。家族常量是模型架构事实，不是模型卡。
"""

from __future__ import annotations

import json

from comfy_api.latest import io

try:  # Offline checks import this module without ComfyUI.
    import torch
    import comfy.model_management as model_management
except ImportError:  # pragma: no cover - exercised only outside ComfyUI
    torch = None
    model_management = None

DIM_MIN = 64
DIM_MAX = 8192

# label -> (channels, downsample). Short tokens keep the gear's segmented control compact.
LATENT_FAMILIES = {
    "16ch": (16, 8),     # SD3, Flux 1, Krea 2, Qwen Image, Z-Image
    "4ch": (4, 8),       # SD 1.5, SDXL
    "128ch": (128, 16),  # Flux 2 (Klein)
}
DEFAULT_FAMILY = "16ch"


def clamp_dimension(value, fallback: int = 1024) -> int:
    """Defensive clamp; the panel already snaps, this refuses junk on API runs."""
    try:
        number = int(round(float(value)))
    except (TypeError, ValueError, OverflowError):
        return fallback
    return max(DIM_MIN, min(DIM_MAX, number))


def check_workflow_size(width, height, workflow_sizes):
    """Enforce the node's strict workflow resolution list when enabled."""
    if not workflow_sizes:
        return
    try:
        if not isinstance(workflow_sizes, str) or len(workflow_sizes) > 2048:
            raise ValueError
        policy = json.loads(workflow_sizes)
        sizes = policy["sizes"]
        if type(policy["strict"]) is not bool or not isinstance(sizes, list) or not 1 <= len(sizes) <= 24:
            raise ValueError
        for pair in sizes:
            if (not isinstance(pair, list) or len(pair) != 2
                    or any(type(n) is not int or not DIM_MIN <= n <= DIM_MAX for n in pair)):
                raise ValueError
    except (ValueError, KeyError, TypeError, RecursionError) as exc:
        raise ValueError("Invalid workflow resolutions. Edit the list in Canvas Size settings.") from exc
    if policy["strict"] and [width, height] not in sizes:
        choices = ", ".join(f"{w}×{h}" for w, h in sizes)
        raise ValueError(f"Canvas Size: {width}×{height} is outside the workflow's allowed sizes: {choices}.")


def latent_downscale(family: str) -> int:
    """How many pixels one latent cell covers per side in this family."""
    return LATENT_FAMILIES.get(family, LATENT_FAMILIES[DEFAULT_FAMILY])[1]


def latent_shape(width: int, height: int, family: str, batch_size: int) -> tuple[int, int, int, int]:
    """The zeros tensor shape an Empty*Latent node would build for this size."""
    channels, down = LATENT_FAMILIES.get(family, LATENT_FAMILIES[DEFAULT_FAMILY])
    batch = max(1, min(64, int(batch_size) if str(batch_size).lstrip("-").isdigit() else 1))
    return (batch, channels, max(1, height // down), max(1, width // down))


def empty_latent(width: int, height: int, family: str, batch_size: int):
    shape = latent_shape(width, height, family, batch_size)
    if torch is None:
        raise RuntimeError("Canvas Size needs ComfyUI and PyTorch to make a latent.")
    kwargs = {}
    if model_management is not None:
        kwargs["device"] = model_management.intermediate_device()
        dtype = getattr(model_management, "intermediate_dtype", None)
        if callable(dtype):
            kwargs["dtype"] = dtype()
    # Core's empty-latent nodes say how far their latent is downsampled, so the
    # sampler resizes an empty latent for a model that packs pixels differently
    # (Qwen Image 2.1: 16x, 64 channels). Without it that picture came out twice
    # the size set on the node.
    return {"samples": torch.zeros(list(shape), **kwargs), "downscale_ratio_spacial": latent_downscale(family)}


class QGCanvasSize(io.ComfyNode):
    """Pick a canvas size by ratio chips or by stretching it, and emit an empty latent."""

    CATEGORY = "QG-tools/Size"
    DESCRIPTION = (
        "Canvas size picker: ratio chips pick the shape, a live stage lets you "
        "drag the rectangle's edges and corner, and a size ladder offers "
        "on-grid rungs for the current ratio — snapped to VAE-friendly "
        "multiples with a ratio lock that stays exact AND on-grid. Outputs "
        "the width and height as INTs plus an empty LATENT of that size, so "
        "it feeds the sampler directly; the latent family (16ch for SD3 / "
        "Flux / Krea 2 / Qwen / Z-Image, 4ch for SD1.5 / SDXL, 128ch for "
        "Flux 2 Klein) and the batch size live behind the panel's gear."
    )
    SEARCH_ALIASES = [
        "canvas size", "resolution", "aspect ratio", "size", "width height",
        "canvas", "empty latent", "画布尺寸", "尺寸", "比例", "分辨率", "空 latent", "qg",
    ]

    @classmethod
    def define_schema(cls):
        return io.Schema(
            node_id="QG_CanvasSize",
            display_name="Canvas Size",
            category=cls.CATEGORY,
            description=cls.DESCRIPTION,
            search_aliases=cls.SEARCH_ALIASES,
            inputs=[
                io.Int.Input(
                    "width", default=1024, min=DIM_MIN, max=DIM_MAX, step=8,
                    tooltip="Output width in pixels. Set from the panel; typed values are never re-snapped.",
                ),
                io.Int.Input(
                    "height", default=1024, min=DIM_MIN, max=DIM_MAX, step=8,
                    tooltip="Output height in pixels. Set from the panel; typed values are never re-snapped.",
                ),
                io.Combo.Input(
                    "latent", options=list(LATENT_FAMILIES), default=DEFAULT_FAMILY,
                    optional=True,
                    tooltip=(
                        "Latent family for the LATENT output. 16ch: SD3, Flux 1, "
                        "Krea 2, Qwen Image, Z-Image. 4ch: SD 1.5 and SDXL. "
                        "128ch: Flux 2 (Klein). Set from the panel's gear."
                    ),
                ),
                io.Int.Input(
                    "batch_size", default=1, min=1, max=64, optional=True,
                    tooltip="How many latents to make. Set from the panel's gear.",
                ),
                io.String.Input(
                    "workflow_sizes", default="", optional=True, socketless=True,
                    dynamic_prompts=False,
                    tooltip="Workflow resolutions set in the gear menu. Strict mode checks wired dimensions too.",
                ),
            ],
            outputs=[
                io.Int.Output("width", tooltip="The picked width in pixels."),
                io.Int.Output("height", tooltip="The picked height in pixels."),
                io.Latent.Output(
                    "latent",
                    tooltip="An empty latent of this size in the chosen family — wire it straight into the sampler in place of an Empty*LatentImage node.",
                ),
            ],
        )

    @classmethod
    def execute(cls, width, height, latent=DEFAULT_FAMILY, batch_size=1, workflow_sizes=""):
        check_workflow_size(width, height, workflow_sizes)
        w = clamp_dimension(width)
        h = clamp_dimension(height)
        return io.NodeOutput(w, h, empty_latent(w, h, latent, batch_size))


NODE_CLASS_MAPPINGS = {"QG_CanvasSize": QGCanvasSize}
NODE_DISPLAY_NAME_MAPPINGS = {"QG_CanvasSize": "Canvas Size"}
