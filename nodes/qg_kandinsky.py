"""QG_Kandinsky* 节点定义（Kandinsky ImageSR 2.0 单步超分）。

节点类放在本平铺模块（本包 nodes/ 只加载平铺 .py，门禁也按平铺文件扫描），
算法实现在 qg_kandinsky_sr2/ 子包（constants/network/checkpoint/engine）。
标识约定：节点 ID 用 QG_Kandinsky* 前缀；widget 用英文标识 + 汉化词条。
"""
from __future__ import annotations

import os
from functools import lru_cache

import folder_paths
from comfy_api.latest import io

from .qg_kandinsky_sr2 import checkpoint, engine
from .qg_kandinsky_sr2.constants import COMPUTE_DTYPE_CHOICES, DECODE_MODES
from .qg_kandinsky_sr2.engine import COLOR_ALIGN_MODES, WHOLE_DECODE_MODES
from .qg_kandinsky_sr2.fused_triton import KernelBackend

KERNEL_MODES = list(KernelBackend.VALID_MODES)
KERNEL_TOOLTIP = (
    "Triton fused kernel backend: auto prefers comfy-kitchen and fuses residual steps; "
    "triton forces self-written kernels; exact disables all fusion for numerical comparison.")


def _candidate_models() -> list[str]:
    """folder_paths 里的完整相对名（带子目录前缀）。"""
    names = folder_paths.get_filename_list("diffusion_models")
    return [n for n in names if any(h in n.lower() for h in
            ("kandinsky", "imagesr", "image_sr"))]


def _basename(name: str) -> str:
    """兼容 Windows 反斜杠与 POSIX 斜杠，取纯文件名。"""
    return os.path.basename(name.replace("\\", "/"))


def _discover_models() -> list[str]:
    """下拉只显示文件名，不显示子目录前缀；同名保留第一个。"""
    seen: set[str] = set()
    options: list[str] = []
    for n in _candidate_models():
        base = _basename(n)
        if base not in seen:
            seen.add(base)
            options.append(base)
    return options


def _model_full_name(display: str) -> str:
    """下拉显示名 -> folder_paths 完整相对名。

    兼容旧工作流保存的完整路径值（如 ``Kandinsky\\xxx.safetensors``）。
    """
    candidates = _candidate_models()
    for n in candidates:
        if n == display:
            return n
    for n in candidates:
        if _basename(n) == display:
            return n
    raise ValueError(
        f"找不到模型 {display!r}；请确认权重在 models/diffusion_models 下，或重新选择。")


def _default_model(options: list[str]) -> str:
    for n in options:
        if "int8" in n.lower():
            return n
    return options[0] if options else ""


def _discover_vaes() -> list[str]:
    names = folder_paths.get_filename_list("vae")
    return names


def _default_vae(options: list[str]) -> str:
    for n in options:
        if n.lower() in ("ae.safetensors", "flux1_vae_bf16.safetensors"):
            return n
    return options[0] if options else ""


@lru_cache(maxsize=8)
def _load_model_cached(path: str, precision: str):
    """按路径+精度缓存：同一权重只读取一次，避免每次运行重读数 GB 文件。"""
    return checkpoint.load_checkpoint(path, COMPUTE_DTYPE_CHOICES.get(precision))


def _resolve_model(model, precision="auto", kernels="auto"):
    """下拉字符串 -> 加载后的模型对象；已是对象则原样返回。

    int8-convrot 权重由 checkpoint 自动识别 `.comfy_quant` 标记，走混合精度算子；
    这里的 precision 决定 int8 反量化后的计算 dtype（auto/BF16/FP16）。
    kernels 在缓存命中的模型上也会重设，保证切换档位立即生效。
    """
    if not isinstance(model, str):
        if hasattr(model, "set_kernels"):
            model.set_kernels(kernels)
        return model
    if not model:
        raise ValueError("未找到 Kandinsky ImageSR 2.0 权重，请把 .safetensors 放入 models/diffusion_models。")
    path = folder_paths.get_full_path_or_raise("diffusion_models", _model_full_name(model))
    loaded = _load_model_cached(path, precision)
    loaded.set_kernels(kernels)
    return loaded


def _resolve_vae(vae):
    """下拉字符串 -> VAE 对象；已是对象则原样返回。"""
    if not isinstance(vae, str):
        return vae
    path = folder_paths.get_full_path_or_raise("vae", vae)
    return checkpoint._load_vae(path)


class QGKandinskyUpscale(io.ComfyNode):
    """单步生成式超分，支持 1x 原生增强与 2x/4x 放大。"""
    @classmethod
    def define_schema(cls):
        models = _discover_models()
        vaes = _discover_vaes()
        return io.Schema(
            node_id="QG_KandinskyUpscale",
            display_name="Kandinsky SR2 Upscale",
            category="QG-tools/Upscale",
            description="Kandinsky ImageSR 2.0 one-step super-resolution: 1x native enhancement, 2x/4x generative upscale. Model is picked directly from the dropdown.",
            search_aliases=["kandinsky", "imagesr", "sr2", "upscale", "超分", "放大", "图像超分", "kandinsky 超分", "qg"],
            inputs=[
                io.Image.Input("image", tooltip="Image to upscale."),
                io.Combo.Input("model", options=models, default=_default_model(models),
                               tooltip="Kandinsky ImageSR 2.0 weights from models/diffusion_models."),
                io.Combo.Input("precision", options=list(COMPUTE_DTYPE_CHOICES), default="auto",
                               socketless=True,
                               tooltip="Compute dtype for int8/BF16 weights: auto picks BF16; float16 saves VRAM."),
                io.Combo.Input("vae", options=vaes, default=_default_vae(vaes),
                               tooltip="FLUX.1 ae.safetensors from models/vae."),
                io.Combo.Input("scale_factor", options=["1", "2", "4", "8", "16"], default="4", socketless=True,
                               tooltip="1x native; 2x/4x single pass; 8x/16x two-stage cascade (long edge capped at 12288)."),
                io.Int.Input("creativity", default=4, min=0, max=8, step=1, socketless=True,
                             tooltip="0 most faithful, 4 balanced, 8 most detailed (may hallucinate)."),
                io.Int.Input("refine_creativity", default=1, min=0, max=4, step=1, socketless=True,
                             tooltip="8x/16x only: second-stage creativity (default 1 = faithful; higher may add fake detail)."),
                io.Float.Input("overlap", default=0.25, min=0.0, max=0.75, step=0.05,
                               socketless=True, tooltip="Tile overlap ratio for feathered blending."),
                io.Int.Input("tile_batch", default=1, min=0, max=8, step=1, socketless=True,
                             tooltip="Tiles per batch; 0 = auto from free VRAM (falls back to 1)."),
                io.Combo.Input("decode_mode", options=list(DECODE_MODES),
                               default="fast_pixel_blend", socketless=True,
                               tooltip="VAE decode / tile blend strategy."),
                io.Float.Input("sharpen_strength", default=1.0, min=0.0, max=2.0, step=0.05,
                               socketless=True, tooltip="1x only: high-frequency re-injection strength; 0 disables it."),
                io.Float.Input("sharpen_sigma", default=1.5, min=0.5, max=3.0, step=0.1,
                               socketless=True, tooltip="1x only: Gaussian radius used to split low/high frequency."),
                io.Combo.Input("color_align", options=list(COLOR_ALIGN_MODES), default="off", socketless=True,
                               tooltip="1x only: align low-frequency color back to the source to suppress cast; off keeps model colors."),
                io.Boolean.Input("multi_gpu", default=False, socketless=True,
                                 tooltip="Experimental: split DiT tiles across two GPUs; auto-falls back to single GPU if unavailable."),
                io.String.Input("timestep_override", default="auto", socketless=True,
                                tooltip="Explicit baked timestep (e.g. 0.18) or 'auto' to use the creativity ladder."),
                io.Combo.Input("kernels", options=KERNEL_MODES, default="auto",
                               optional=True, socketless=True, tooltip=KERNEL_TOOLTIP),
            ],
            outputs=[io.Image.Output("image", tooltip="Upscaled image.")],
        )

    @classmethod
    def validate_inputs(cls, model, vae, image):
        return True

    @classmethod
    def execute(cls, image, model, vae, scale_factor="4", creativity=4, overlap=0.25,
                tile_batch=1, decode_mode="fast_pixel_blend", precision="auto",
                sharpen_strength=1.0, sharpen_sigma=1.5, timestep_override="auto",
                refine_creativity=1, color_align="off", multi_gpu=False, kernels="auto"):
        loaded = _resolve_model(model, precision, kernels)
        v = _resolve_vae(vae)
        return io.NodeOutput(engine.upscale(
            loaded, v, image, int(scale_factor), int(creativity), float(overlap),
            int(tile_batch), override=timestep_override, decode_mode=decode_mode,
            sharpen_strength=float(sharpen_strength), sharpen_sigma=float(sharpen_sigma),
            refine_creativity=int(refine_creativity), color_align_mode=color_align,
            multi_gpu=bool(multi_gpu), kernels=kernels))


class QGKandinskyMaskedDual(io.ComfyNode):
    """遮罩双创造力：保护区域用低创造力，其他区域用高创造力。"""
    @classmethod
    def define_schema(cls):
        models = _discover_models()
        vaes = _discover_vaes()
        return io.Schema(
            node_id="QG_KandinskyMaskedDual",
            display_name="Kandinsky SR2 Masked Dual",
            category="QG-tools/Upscale",
            description="Masked dual-creativity super-resolution: faithful rebuild inside the mask, detailed synthesis outside. Model is picked directly from the dropdown.",
            search_aliases=["kandinsky", "imagesr", "sr2", "upscale", "mask", "超分", "遮罩双创造力", "kandinsky 遮罩", "qg"],
            inputs=[
                io.Image.Input("image", tooltip="Image to upscale."),
                io.Mask.Input("mask", tooltip="Protected region: low creativity inside, high outside."),
                io.Combo.Input("model", options=models, default=_default_model(models),
                               tooltip="Kandinsky ImageSR 2.0 weights from models/diffusion_models."),
                io.Combo.Input("precision", options=list(COMPUTE_DTYPE_CHOICES), default="auto",
                               socketless=True,
                               tooltip="Compute dtype for int8/BF16 weights: auto picks BF16; float16 saves VRAM."),
                io.Combo.Input("vae", options=vaes, default=_default_vae(vaes),
                               tooltip="FLUX.1 ae.safetensors from models/vae."),
                io.Combo.Input("scale_factor", options=["1", "2", "4", "8", "16"], default="4", socketless=True,
                               tooltip="1x native; 2x/4x single pass; 8x/16x two-stage cascade (long edge capped at 12288)."),
                io.Int.Input("base_creativity", default=6, min=0, max=8, step=1, socketless=True,
                             tooltip="Creativity outside the mask (detail synthesis)."),
                io.Int.Input("protect_creativity", default=2, min=0, max=8, step=1, socketless=True,
                             tooltip="Creativity inside the mask (faithful rebuild)."),
                io.Int.Input("feather", default=24, min=0, max=128, step=1, socketless=True,
                             tooltip="Feather radius at the mask boundary."),
                io.Float.Input("overlap", default=0.25, min=0.0, max=0.75, step=0.05, socketless=True,
                               tooltip="Tile overlap ratio for feathered blending."),
                io.Int.Input("tile_batch", default=1, min=0, max=8, step=1, socketless=True,
                             tooltip="Tiles per batch; 0 = auto from free VRAM (falls back to 1)."),
                io.String.Input("timestep_override", default="auto", socketless=True,
                                tooltip="Explicit baked timestep (e.g. 0.18) or 'auto' to use the creativity ladder."),
                io.Combo.Input("kernels", options=KERNEL_MODES, default="auto",
                               optional=True, socketless=True, tooltip=KERNEL_TOOLTIP),
            ],
            outputs=[io.Image.Output("image", tooltip="Upscaled image.")],
        )

    @classmethod
    def validate_inputs(cls, model, vae):
        # 权重 / VAE 列表是运行时扫描出来的：工作流保存后再改名或移走文件，
        # 具名跳过「值必须在列表里」，让 _resolve_* 在执行时给出明确报错。
        return True

    @classmethod
    def execute(cls, image, mask, model, vae, scale_factor="4", base_creativity=6,
                protect_creativity=2, feather=24, overlap=0.25, tile_batch=1, precision="auto",
                timestep_override="auto", kernels="auto"):
        loaded = _resolve_model(model, precision, kernels)
        v = _resolve_vae(vae)
        return io.NodeOutput(engine.upscale_masked_dual(
            loaded, v, image, mask, int(scale_factor), int(base_creativity),
            int(protect_creativity), int(feather), float(overlap), int(tile_batch),
            override=timestep_override, kernels=kernels))


class QGKandinskyWholeUpscale(io.ComfyNode):
    """整图不分块超分：整张图一次编码、一次 DiT、一次解码，不切块也不拼接。"""
    @classmethod
    def define_schema(cls):
        models = _discover_models()
        vaes = _discover_vaes()
        return io.Schema(
            node_id="QG_KandinskyWholeUpscale",
            display_name="Kandinsky SR2 Whole Upscale",
            category="QG-tools/Upscale",
            description="Kandinsky ImageSR 2.0 whole-image super-resolution: the full picture goes through the model in one pass with no tiling (1x native enhancement, 2x/4x single pass, 8x/16x two-pass cascade). Memory grows quickly with output area; use the tiled Kandinsky SR2 Upscale for large pictures.",
            search_aliases=["kandinsky", "imagesr", "sr2", "upscale", "whole", "no tile", "no tiling", "single pass", "超分", "放大", "整图", "不分块", "整图超分", "kandinsky 超分", "qg"],
            inputs=[
                io.Image.Input("image", tooltip="Image to upscale."),
                io.Combo.Input("model", options=models, default=_default_model(models),
                               tooltip="Kandinsky ImageSR 2.0 weights from models/diffusion_models."),
                io.Combo.Input("precision", options=list(COMPUTE_DTYPE_CHOICES), default="auto",
                               socketless=True,
                               tooltip="Compute dtype for int8/BF16 weights: auto picks BF16; float16 saves VRAM."),
                io.Combo.Input("vae", options=vaes, default=_default_vae(vaes),
                               tooltip="FLUX.1 ae.safetensors from models/vae."),
                io.Combo.Input("scale_factor", options=["1", "2", "4", "8", "16"], default="4", socketless=True,
                               tooltip="1x native; 2x/4x single pass; 8x/16x two-pass cascade (long edge capped at 12288)."),
                io.Int.Input("creativity", default=4, min=0, max=8, step=1, socketless=True,
                             tooltip="0 most faithful, 4 balanced, 8 most detailed (may hallucinate)."),
                io.Int.Input("refine_creativity", default=1, min=0, max=4, step=1, socketless=True,
                             tooltip="8x/16x only: second-stage creativity (default 1 = faithful; higher may add fake detail)."),
                io.Combo.Input("decode_mode", options=list(WHOLE_DECODE_MODES), default="fast",
                               socketless=True,
                               tooltip="VAE decode path: fast = quick fused path; bf16 = force BF16 decode; stock = standard VAE as a reference."),
                io.Float.Input("sharpen_strength", default=1.0, min=0.0, max=2.0, step=0.05,
                               socketless=True, tooltip="1x only: high-frequency re-injection strength; 0 disables it."),
                io.Float.Input("sharpen_sigma", default=1.5, min=0.5, max=3.0, step=0.1,
                               socketless=True, tooltip="1x only: Gaussian radius used to split low/high frequency."),
                io.Combo.Input("color_align", options=list(COLOR_ALIGN_MODES), default="off", socketless=True,
                               tooltip="1x only: align low-frequency color back to the source to suppress cast; off keeps model colors."),
                io.String.Input("timestep_override", default="auto", socketless=True,
                                tooltip="Explicit baked timestep (e.g. 0.18) or 'auto' to use the creativity ladder."),
                io.Combo.Input("kernels", options=KERNEL_MODES, default="auto",
                               optional=True, socketless=True, tooltip=KERNEL_TOOLTIP),
            ],
            outputs=[io.Image.Output("image", tooltip="Upscaled image.")],
        )

    @classmethod
    def validate_inputs(cls, model, vae, image):
        return True

    @classmethod
    def execute(cls, image, model, vae, scale_factor="4", creativity=4, refine_creativity=1,
                decode_mode="fast", precision="auto", sharpen_strength=1.0,
                sharpen_sigma=1.5, timestep_override="auto", color_align="off",
                kernels="auto"):
        loaded = _resolve_model(model, precision, kernels)
        v = _resolve_vae(vae)
        return io.NodeOutput(engine.upscale_whole(
            loaded, v, image, int(scale_factor), int(creativity),
            override=timestep_override, decode_mode=decode_mode,
            sharpen_strength=float(sharpen_strength), sharpen_sigma=float(sharpen_sigma),
            refine_creativity=int(refine_creativity), color_align_mode=color_align,
            kernels=kernels))


NODE_CLASS_MAPPINGS = {
    "QG_KandinskyUpscale": QGKandinskyUpscale,
    "QG_KandinskyMaskedDual": QGKandinskyMaskedDual,
    "QG_KandinskyWholeUpscale": QGKandinskyWholeUpscale,
}

NODE_DISPLAY_NAME_MAPPINGS = {
    "QG_KandinskyUpscale": "Kandinsky SR2 Upscale",
    "QG_KandinskyMaskedDual": "Kandinsky SR2 Masked Dual",
    "QG_KandinskyWholeUpscale": "Kandinsky SR2 Whole Upscale",
}
