"""权重读取、架构推断与模型包装。

支持两类 checkpoint：
1. 本项目的原生烘焙格式（含 modulation_table 与 baked_timesteps）；
2. 上游原始格式（visual_modulation / time_embed_table），加载时折成 FP32 表。

量化配置由张量中的 comfy_quant 标记自动识别，交给 comfy.ops 处理。
"""
from __future__ import annotations

import json
import logging
import os
from pathlib import Path
from typing import Any

import torch
import torch.nn.functional as F

import comfy.model_management
import comfy.model_patcher
import comfy.ops
import comfy.utils

from .constants import BAKED_TIMESTEPS, COMPUTE_DTYPE_CHOICES, MODEL_TAG
from .fused_triton import KernelBackend
from .network import ImageSRDenoiser

log = logging.getLogger("QGKandinskySR2")


def _read_header(path: str | Path) -> tuple[dict[str, torch.Tensor], dict[str, str]]:
    return comfy.utils.load_torch_file(str(path), return_metadata=True)


def _strip_root(state: dict[str, torch.Tensor]) -> dict[str, torch.Tensor]:
    """归一化根前缀，支持打包格式。

    1. T8 风格打包文件：主干键带 ``transformer.`` 前缀，并同时含 ``vae.`` 键。
       只保留主干并剥离前缀——VAE 由节点的 VAE 口单独加载，不进去噪网络。
    2. 单文件格式：可选 ``diffusion_model.`` 根前缀，原样剥离。
    """
    bundle = "transformer."
    if any(k.startswith(bundle) for k in state):
        return {k[len(bundle):]: v for k, v in state.items()
                if k.startswith(bundle)}
    prefix = "diffusion_model."
    if any(k.startswith(prefix) for k in state):
        return {k[len(prefix):] if k.startswith(prefix) else k: v for k, v in state.items()}
    return state


def _cfg_from_header(meta: dict[str, str]) -> dict[str, Any]:
    # transformer_config 来自打包文件的元数据；其余为单文件格式。
    for key in (MODEL_TAG, "config", "transformer_config"):
        if key in meta:
            try:
                parsed = json.loads(meta[key])
                if isinstance(parsed, dict):
                    return parsed
            except json.JSONDecodeError:
                continue
    return {}


def _infer_rows(state: dict[str, torch.Tensor]) -> int:
    key = "visual_transformer_blocks.0.xattn_bias_table"
    if key in state:
        return int(state[key].shape[0])
    for k in state:
        if k.startswith("visual_transformer_blocks.") and k.endswith(".xattn_bias_table"):
            return int(state[k].shape[0])
    raise ValueError("无法从权重推断时间步表行数（缺少 xattn_bias_table）")


def _timesteps_for_rows(rows: int, header: dict[str, Any]) -> tuple[float, ...]:
    if "baked_timesteps" in header:
        values = tuple(float(v) for v in header["baked_timesteps"])
        if len(values) != rows:
            raise ValueError(f"元数据时间步数 {len(values)} 与表行数 {rows} 不一致")
        return values
    if rows == len(BAKED_TIMESTEPS):
        return BAKED_TIMESTEPS
    if rows == 19:
        return BAKED_TIMESTEPS[-19:]
    raise ValueError(f"未知的时间步表行数 {rows}，无法推断时间步数值")


def _fold_raw_modulation(state: dict[str, torch.Tensor], blocks: int,
                         header: dict[str, Any]) -> None:
    """把上游的 time_embed_table + visual_modulation 预计算成紧凑 FP32 表。

    若权重已含 modulation_table 则原样返回。折叠属于权重格式转换，
    目的是让网络前向只需按行取表，不涉及网络结构改写。
    """
    if "visual_transformer_blocks.0.modulation_table" in state:
        return
    embed_key = "time_embed_table"
    if embed_key not in state:
        raise ValueError("权重既无 modulation_table 也无 time_embed_table，无法加载")
    activated = F.silu(state.pop(embed_key).float())
    dim = int(state["visual_embeddings.in_layer.weight"].shape[0])

    raw_linear = "visual_transformer_blocks.0.visual_modulation.out_layer.weight"
    raw_table = "visual_transformer_blocks.0.visual_modulation_table"
    has_linear = raw_linear in state
    has_table = raw_table in state
    if not (has_linear or has_table):
        raise ValueError("权重缺少视觉调制参数（visual_modulation）")

    for i in range(blocks):
        wk = f"visual_transformer_blocks.{i}.visual_modulation.out_layer.weight"
        bk = f"visual_transformer_blocks.{i}.visual_modulation.out_layer.bias"
        tk = f"visual_transformer_blocks.{i}.visual_modulation_table"
        if wk in state:
            weight = state.pop(wk).float()
            bias = state.pop(bk).float() if bk in state else None
            full = F.linear(activated, weight, bias)          # [T, 9D]
            sa, _cross, ff = torch.chunk(full, 3, dim=-1)
            table = torch.cat((sa, ff), dim=-1).view(-1, 6, dim)
            del weight, bias, full, sa, ff
        elif tk in state:
            baked = state.pop(tk).float()
            table = baked.view(baked.shape[0], 6, baked.shape[-1] // 6)
        else:
            raise ValueError(f"第 {i} 层缺少调制参数")
        state[f"visual_transformer_blocks.{i}.modulation_table"] = table.contiguous()
        state.pop(tk, None)

    out_w = "out_layer.modulation.out_layer.weight"
    out_b = "out_layer.modulation.out_layer.bias"
    if out_w in state:
        weight = state.pop(out_w).float()
        bias = state.pop(out_b).float() if out_b in state else None
        out_table = F.linear(activated, weight, bias)          # [T, 2D]
        state["out_layer.modulation_table"] = out_table.view(-1, 2, dim).contiguous()
    state.pop("out_layer.visual_modulation_table", None)
    log.info("已将上游原始调制参数折叠为 FP32 表（%d 行）", activated.shape[0])


def _resolve_architecture(state: dict[str, torch.Tensor],
                          header: dict[str, Any]) -> dict[str, Any]:
    def shape0(key: str) -> int:
        return int(state[key].shape[0])

    dim = shape0("visual_embeddings.in_layer.weight")
    head_dim = shape0("visual_transformer_blocks.0.self_attention.query_norm.weight")
    # 按 xattn_bias_table 计数最稳健（每层恰好一个，且量化不影响其存在）。
    blocks = sum(1 for k in state
                 if k.startswith("visual_transformer_blocks.") and k.endswith(".xattn_bias_table"))
    if blocks == 0:
        blocks = sum(1 for k in state
                     if k.startswith("visual_transformer_blocks.") and k.endswith(".modulation_table"))
    fused = "visual_transformer_blocks.0.self_attention.to_qkv.weight" in state
    patch = tuple(int(v) for v in header.get("patch_size", (1, 2, 2)))
    out_dim = shape0("out_layer.proj.weight") // (patch[0] * patch[1] * patch[2]) \
        if "out_layer.proj.weight" in state else shape0("out_layer.out_layer.weight") // (patch[0] * patch[1] * patch[2])

    if "axes_dims" in header and sum(int(v) for v in header["axes_dims"]) == head_dim:
        axes = tuple(int(v) for v in header["axes_dims"])
    elif head_dim == 128:
        axes = (32, 48, 48)
    elif head_dim == 64:
        axes = (16, 24, 24)
    else:
        raise ValueError(f"不支持的 head_dim={head_dim}，且元数据未提供 axes_dims")

    rows = _infer_rows(state)
    return {
        "in_visual_dim": int(header.get("in_visual_dim", out_dim)),
        "out_visual_dim": out_dim,
        "patch_size": patch,
        "model_dim": dim,
        "ff_dim": shape0("visual_transformer_blocks.0.feed_forward.up.weight")
        if "visual_transformer_blocks.0.feed_forward.up.weight" in state
        else shape0("visual_transformer_blocks.0.feed_forward.in_layer.weight"),
        "num_visual_blocks": blocks,
        "axes_dims": axes,
        "baked_timesteps": _timesteps_for_rows(rows, header),
        "baked_latent_size": int(header.get("baked_latent_size", 128)),
        "scale_factor": tuple(float(v) for v in header.get("scale_factor", (1.0, 1.0, 1.0))),
        "fused_qkv": fused,
    }


def _quant_config(state: dict[str, torch.Tensor],
                  meta: dict[str, str]) -> dict[str, Any]:
    raw = meta.get("_quantization_metadata")
    if raw:
        try:
            parsed = json.loads(raw)
            if isinstance(parsed, dict):
                return parsed
        except json.JSONDecodeError:
            log.warning("量化元数据解析失败，改用张量标记推断")
    if any(k.endswith(".comfy_quant") for k in state):
        return {"mixed_ops": True}
    return {}


def _remap_key_names(state: dict[str, torch.Tensor]) -> dict[str, torch.Tensor]:
    """把官方权重键映射到本项目网络类的属性名。

    本项目对层和模块采用了自己的命名（proj/up/down/modulations 等），
    这里集中做一次键名映射，使数据契约与代码命名解耦。
    """
    rename: dict[str, str] = {}
    for key in state:
        new = key
        # out_layer 是顶层输出模块，必须先于通用 .modulation_table 规则处理。
        if key.startswith("out_layer.out_layer."):
            new = key.replace("out_layer.out_layer.", "head.proj.", 1)
        elif key == "out_layer.modulation_table":
            new = "head.modulations"
        elif key.startswith("out_layer."):
            new = key.replace("out_layer.", "head.", 1)
        elif key == "visual_embeddings.in_layer.weight":
            new = "embed.proj.weight"
        elif key == "visual_embeddings.in_layer.bias":
            new = "embed.proj.bias"
        elif ".self_attention." in key:
            suffix = key.split(".self_attention.", 1)[1]
            mapping = {
                "out_layer.": "proj.",
                "query_norm.": "q_norm.",
                "key_norm.": "k_norm.",
            }
            for src, dst in mapping.items():
                if suffix.startswith(src):
                    suffix = dst + suffix[len(src):]
                    break
            new = key.split(".self_attention.", 1)[0] + ".attention." + suffix
        elif ".feed_forward.in_layer" in key:
            new = key.replace(".feed_forward.in_layer", ".ffn.up")
        elif ".feed_forward.out_layer" in key:
            new = key.replace(".feed_forward.out_layer", ".ffn.down")
        elif key.endswith(".modulation_table"):
            new = key[:-len(".modulation_table")] + ".modulations"
        elif key.endswith(".xattn_bias_table"):
            new = key[:-len(".xattn_bias_table")] + ".attn_bias"
        # 网络用 blocks.N 作为视觉层容器名。
        if new.startswith("visual_transformer_blocks."):
            new = new.replace("visual_transformer_blocks.", "blocks.", 1)
        if new != key:
            rename[key] = new
    if rename:
        for old, new in rename.items():
            state[new] = state.pop(old)
    return state


class LoadedDenoiser:
    """轻量包装：携带 patcher、烘焙时间步、瓦片规格与融合核后端。"""
    def __init__(self, patcher: comfy.model_patcher.CoreModelPatcher,
                 cfg: dict[str, Any], compute_dtype: torch.dtype | None = None):
        self.patcher = patcher
        self.baked = tuple(cfg["baked_timesteps"])
        self.latent_tile = int(cfg.get("baked_latent_size", 128))
        self.axes = tuple(cfg["axes_dims"])
        self.scale_axes = tuple(cfg.get("scale_factor", (1.0, 1.0, 1.0)))
        self.blocks = int(cfg["num_visual_blocks"])
        # 实际计算精度：load_checkpoint 里解析后的 dtype，供 _denoise 使用。
        self.compute_dtype = compute_dtype or next(patcher.model.parameters()).dtype
        # 融合核策略随模型实例携带，不用全局单例，避免多卡/并发串扰。
        self.kernel_backend = KernelBackend("auto", patcher.load_device)

    @property
    def backend(self) -> KernelBackend:
        return self.kernel_backend

    def set_kernels(self, mode: str) -> KernelBackend:
        """切换融合核档位（auto / triton / exact）；缓存复用的模型每次执行前都会重设。"""
        if mode != self.kernel_backend.mode:
            self.kernel_backend = KernelBackend(mode, self.patcher.load_device)
        return self.kernel_backend

    @property
    def network(self) -> ImageSRDenoiser:
        return self.patcher.model

    def row_of(self, timestep: float) -> int:
        return self.network.row_of(timestep)


def load_checkpoint(path: str | Path, compute_dtype: torch.dtype | None = None) -> LoadedDenoiser:
    state, meta = _read_header(path)
    state = _strip_root(state)
    header = _cfg_from_header(meta)
    raw_blocks = sum(1 for k in state if k.startswith("visual_transformer_blocks.")
                     and k.endswith(".xattn_bias_table"))
    _fold_raw_modulation(state, raw_blocks, header)
    cfg = _resolve_architecture(state, header)
    qcfg = _quant_config(state, meta)
    state = _remap_key_names(state)

    device = comfy.model_management.get_torch_device()
    offload = comfy.model_management.unet_offload_device()
    if compute_dtype is None:
        supported = (torch.bfloat16, torch.float16, torch.float32)
        compute_dtype = comfy.model_management.unet_dtype(
            device=device, supported_dtypes=supported)

    if qcfg:
        operations = comfy.ops.mixed_precision_ops(
            qcfg, compute_dtype=compute_dtype,
            disabled=comfy.ops.get_disabled_quant_formats(device))
    else:
        operations = comfy.ops.manual_cast

    network = ImageSRDenoiser(cfg, operations)
    patcher = comfy.model_patcher.CoreModelPatcher(
        network, load_device=device, offload_device=offload)
    missing, unexpected = network.load_state_dict(state, strict=False,
                                                   assign=patcher.is_dynamic())
    if missing or unexpected:
        raise ValueError(
            f"权重与网络不匹配：缺失 {len(missing)} 项，多余 {len(unexpected)} 项；"
            f"示例缺失={list(missing)[:3]} 多余={list(unexpected)[:3]}")
    log.info("Kandinsky ImageSR 2.0 加载完成：%s（%d 层，%d 行时间步）",
             os.path.basename(str(path)), cfg["num_visual_blocks"], len(cfg["baked_timesteps"]))
    return LoadedDenoiser(patcher, cfg, compute_dtype)


def _load_vae(path: str | Path):
    """用 ComfyUI 标准流程加载 VAE 对象（供引擎直接调用 encode/decode）。"""
    import comfy.sd
    sd, metadata = comfy.utils.load_torch_file(str(path), return_metadata=True)
    return comfy.sd.VAE(sd=sd, metadata=metadata)
