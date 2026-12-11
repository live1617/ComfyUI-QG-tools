"""QG 一键抠图：单节点背景移除，直接输出透明底图与前景遮罩。

不重写抠图算法，复用 ComfyUI 内核的 comfy.bg_removal_model 接口
（load + encode_image），把「枚举模型 → 加载权重 → 生成遮罩 → 拼 RGBA」
合成一个 V3 节点。模型按路径缓存，同一权重只从磁盘读一次。

来源：用户自有插件 QG-BGRemove v0.1.0（2026-12-10 合并进本包）。
"""
from __future__ import annotations

import json
import struct
from functools import lru_cache

import folder_paths
import torch
from comfy_api.latest import io

import comfy.bg_removal_model

# 与 ComfyUI 内核 load_background_removal_model() 的识别键保持一致：
#   v1 -> bb.layers.1.blocks.0.attn.relative_position_index
#   v2 -> decoder.pyramid_necks.0.weight（含 lite 变体）
# 只把内核真正能加载的权重列进下拉，避免「可选但加载失败」。
_RECOGNIZER_KEYS = (
    "bb.layers.1.blocks.0.attn.relative_position_index",
    "decoder.pyramid_necks.0.weight",
)


def _is_supported(path: str) -> bool:
    """轻量判断是否为内核支持的背景移除权重，不加载完整模型。

    safetensors 只读头部；pth/pt/ckpt 等用 torch.load(mmap=True) 只取键名。
    任何异常都按「不支持」处理，避免单个坏文件让整个下拉枚举崩溃。
    """
    try:
        if path.lower().endswith((".safetensors", ".sft")):
            with open(path, "rb") as f:
                raw = f.read(8)
                if len(raw) != 8:
                    return False
                n = struct.unpack("<Q", raw)[0]
                header = json.loads(f.read(n))
            keys = header.keys()
        else:
            sd = torch.load(path, map_location="cpu", mmap=True, weights_only=True)
            keys = sd.keys()
        return any(k in keys for k in _RECOGNIZER_KEYS)
    except Exception:
        return False


def _discover_models() -> list[str]:
    out = []
    for name in sorted(folder_paths.get_filename_list("background_removal")):
        try:
            path = folder_paths.get_full_path_or_raise("background_removal", name)
        except Exception:
            continue
        if _is_supported(path):
            out.append(name)
    return out


def _default_model(options: list[str]) -> str:
    """优先通用 v2/v1，其次 lite，最后任意（按常见命名习惯排序）。"""
    for needle in ("birefnet_v2_dis5k", "birefnet_v2", "birefnet"):
        for n in options:
            if needle in n.lower():
                return n
    return options[0] if options else ""


@lru_cache(maxsize=4)
def _load_cached(path: str):
    """按路径缓存模型对象，避免每次运行重复加载数百 MB 权重。"""
    bg = comfy.bg_removal_model.load(path)
    if bg is None:
        raise ValueError(
            "This file is not a supported background-removal model. "
            "Choose a BiRefNet v1 or v2 weight that the current ComfyUI core recognizes.")
    return bg


def _resolve_model(name: str):
    if not name:
        raise ValueError(
            "No background-removal model selected. Put a BiRefNet v1 or v2 weight in "
            "models/background_removal and select it from the model dropdown.")
    path = folder_paths.get_full_path_or_raise("background_removal", name)
    return _load_cached(path)


def _to_rgb(image: torch.Tensor) -> torch.Tensor:
    """归一化到 3 通道，兼容 1/2/3/4+ 通道输入。

    ComfyUI 的 IMAGE 标准是 3 通道，但内核 ``clip_preprocess`` 的 mean/std 固定
    为 3 个值：1/2 通道会在预处理阶段维度不匹配崩溃；拼图时 ``image[..., :3]``
    对不足 3 通道也会少通道。与 QG_AspectRatioScale 的惯例一致：不足 3 通道时用
    第一通道复制补齐，>=3 通道则只取前三通道。
    """
    if image.shape[-1] >= 3:
        return image[..., :3].contiguous()
    return image[..., :1].expand(*image.shape[:-1], 3).contiguous()


class QGBackgroundRemove(io.ComfyNode):
    """One-click background removal: RGBA image plus foreground mask."""

    @classmethod
    def define_schema(cls):
        files = _discover_models()
        return io.Schema(
            node_id="QG_BackgroundRemove",
            display_name="One-click BG Remove",
            category="QG-tools/Mask",
            description=(
                "Single-node background removal: pick a model from the dropdown and get "
                "both a foreground mask and an RGBA image with a transparent background. "
                "Wraps the ComfyUI core background-removal interface; no extra packages."
            ),
            search_aliases=[
                "background removal", "bg remove", "one click cutout", "cutout",
                "alpha", "matting", "抠图", "去背景", "一键抠图", "背景移除", "qg",
            ],
            inputs=[
                io.Image.Input(
                    "image",
                    tooltip="Source image. Both 3-channel and 4-channel images are accepted; the first three channels are kept as RGB.",
                ),
                io.Combo.Input(
                    "model", options=files, default=_default_model(files),
                    tooltip="Background-removal weight from models/background_removal. BiRefNet v1 and v2 weights recognized by the current ComfyUI core are listed.",
                ),
                io.Int.Input(
                    "resolution", default=1024, min=256, max=4096, step=32,
                    socketless=True, advanced=True,
                    tooltip="Square side length used for inference. 1024 for BiRefNet, 2048 for BiRefNet_HR. Must be a multiple of 32.",
                ),
            ],
            outputs=[
                io.Image.Output(
                    "rgba",
                    tooltip="Original RGB with the foreground mask as alpha; feed into Save Image or a compositing node."),
                io.Mask.Output(
                    "mask",
                    tooltip="Foreground mask with shape [B, H, W]; values in 0-1."),
            ],
        )

    @classmethod
    def validate_inputs(cls, image, model):
        # 模型名是运行时从磁盘枚举的下拉项，列表校验会拦住「权重改名/移走」的
        # 旧工作流；这里放行，由 _resolve_model 在执行时给出明确错误。
        return True

    @classmethod
    def execute(cls, image, model, resolution=1024):
        r = int(resolution)
        if r % 32 != 0 or not 256 <= r <= 4096:
            raise ValueError(
                "resolution must be a multiple of 32 between 256 and 4096; got %s" % r)

        # 送内核与拼图都用同一份 3 通道 RGB：不足 3 通道先补齐，避免内核
        # clip_preprocess 对 1/2 通道维度不匹配崩溃，也保证输出恒为 4 通道。
        rgb = _to_rgb(image)
        bg = _resolve_model(model)
        mask = bg.encode_image(rgb, image_size=r)  # [B,H,W], intermediate device/dtype

        # 透明图：RGB 取归一化后的前三通道，alpha 用遮罩。
        rgb = rgb.to(device=mask.device, dtype=mask.dtype)
        alpha = mask.clamp(0.0, 1.0).unsqueeze(-1)
        rgba = torch.cat([rgb, alpha], dim=-1)

        return io.NodeOutput(rgba, mask)


NODE_CLASS_MAPPINGS = {"QG_BackgroundRemove": QGBackgroundRemove}

NODE_DISPLAY_NAME_MAPPINGS = {"QG_BackgroundRemove": "One-click BG Remove"}
