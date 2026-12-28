"""Kandinsky ImageSR 2.0 的视觉 DiT 网络。

本模块从零实现：patch 嵌入、50 层视觉 Transformer、融合调制表、
3D 旋转位置编码与输出重建。算子全部使用 ComfyUI 提供的公开接口
（comfy.ops 的线性/RMSNorm、量化融合算子 comfy.quant_ops.ck、
以及 comfy.ldm.modules.attention 的注意力入口）。

权重键名由模型文件决定，必须与官方 checkpoint 对齐，属于数据契约。
"""
from __future__ import annotations

import math
from typing import Any

import torch
from torch import nn
import torch.nn.functional as F

import comfy.model_management
import comfy.model_prefetch
import comfy.ops
import comfy.quant_ops
from comfy.ldm.modules.attention import AttentionTensorContainer, optimized_attention

from .constants import LAYER_NORM_EPS, RMS_NORM_EPS, ROPE_BASE
from .fused_triton import KernelBackend


def _apply_adaln(x: torch.Tensor, scale: torch.Tensor, shift: torch.Tensor,
                 fused: bool = True, backend: KernelBackend | None = None) -> torch.Tensor:
    """自适应层归一化：LN(x) * (1+scale) + shift，全程 FP32 运算后回投输入 dtype。"""
    if backend is not None:
        return backend.adaln(x, scale, shift, LAYER_NORM_EPS)
    if fused and _kitchen_adaln_ready(x):
        return comfy.quant_ops.ck.adaln(
            x, scale.to(device=x.device, dtype=x.dtype),
            shift.to(device=x.device, dtype=x.dtype), LAYER_NORM_EPS)
    normed = F.layer_norm(x.float(), (x.shape[-1],), eps=LAYER_NORM_EPS)
    return torch.addcmul(shift.float(), normed, scale.float() + 1.0).to(dtype=x.dtype)


def _kitchen_adaln_ready(x: torch.Tensor) -> bool:
    ck = getattr(comfy.quant_ops, "ck", None)
    return (getattr(comfy.quant_ops, "_CK_AVAILABLE", False)
            and ck is not None and hasattr(ck, "adaln")
            and x.is_cuda and not comfy.model_management.in_training)


def _kitchen_rope_ready(q: torch.Tensor, k: torch.Tensor) -> bool:
    ck = getattr(comfy.quant_ops, "ck", None)
    return (getattr(comfy.quant_ops, "_CK_AVAILABLE", False)
            and ck is not None and hasattr(ck, "rms_rope_")
            and q.is_cuda and not comfy.model_management.in_training
            and not torch.is_grad_enabled()
            and not q.requires_grad and not k.requires_grad
            and q.dtype in (torch.bfloat16, torch.float16)
            and q.shape[-1] >= 32 and q.shape[-1] % 32 == 0)


def _rotate_eager(vec: torch.Tensor, matrix: torch.Tensor) -> torch.Tensor:
    """interleaved RoPE：把 [.., D] 视作 [.., D/2, 2] 与 2x2 旋转矩阵相乘。"""
    reshaped = vec.float().reshape(*vec.shape[:-1], -1, 1, 2)
    return (matrix * reshaped).sum(-1).reshape_as(vec).to(dtype=vec.dtype)


def _qk_norm_and_rope(q: torch.Tensor, k: torch.Tensor, matrix: torch.Tensor,
                      q_norm: nn.Module, k_norm: nn.Module,
                      fused: bool = True,
                      backend: KernelBackend | None = None) -> tuple[torch.Tensor, torch.Tensor]:
    if backend is not None:
        return backend.qk_norm_rope(q, k, matrix, q_norm, k_norm, RMS_NORM_EPS)
    if fused and _kitchen_rope_ready(q, k):
        with q_norm.cast_weight(q) as (qw, _), k_norm.cast_weight(k) as (kw, _):
            comfy.quant_ops.ck.rms_rope_(q, k, matrix, qw, kw, RMS_NORM_EPS)
        return q, k
    with q_norm.cast_weight(q) as (qw, _), k_norm.cast_weight(k) as (kw, _):
        qn = F.rms_norm(q.float(), (q.shape[-1],), qw.float(), RMS_NORM_EPS).to(dtype=q.dtype)
        kn = F.rms_norm(k.float(), (k.shape[-1],), kw.float(), RMS_NORM_EPS).to(dtype=k.dtype)
    return _rotate_eager(qn, matrix), _rotate_eager(kn, matrix)


def build_rope_matrix(t: int, h: int, w: int, axes: tuple[int, int, int],
                      scale: tuple[float, float, float] = (1.0, 1.0, 1.0),
                      device: torch.device | None = None) -> torch.Tensor:
    """在 CPU 上以 FP32 构造 3D RoPE，避免 CUDA/CPU 的 exp/cos/sin 产生 1 ULP 偏差。"""
    def freqs(half: int) -> torch.Tensor:
        return torch.exp(-math.log(ROPE_BASE)
                         * torch.arange(half, dtype=torch.float32) / half)

    lengths = (t, h, w)
    chunks = []
    for axis, (dim, length) in enumerate(zip(axes, lengths)):
        pos = torch.arange(length, dtype=torch.float32) / float(scale[axis])
        ang = torch.outer(pos, freqs(dim // 2))
        shape = [1, 1, 1, dim // 2]
        shape[axis] = length
        chunks.append(ang.view(*shape).expand(t, h, w, dim // 2))
    angles = torch.cat(chunks, dim=-1).reshape(1, t * h * w, 1, sum(axes) // 2)
    cosine, sine = torch.cos(angles), torch.sin(angles)
    matrix = torch.stack((cosine, -sine, sine, cosine), dim=-1)
    matrix = matrix.view(1, t * h * w, 1, sum(axes) // 2, 2, 2).contiguous()
    if device is not None and torch.device(device).type != "cpu":
        matrix = matrix.to(device=device)
    return matrix


class PatchEmbedding(nn.Module):
    def __init__(self, ops, dim: int, visual_dim: int, patch: tuple[int, int, int]):
        super().__init__()
        self.patch = tuple(patch)
        self.proj = ops.Linear(math.prod(patch) * visual_dim, dim, bias=True)

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        x = x.movedim(1, -1)
        b, t, h, w, _ = x.shape
        pt, ph, pw = self.patch
        x = (x.view(b, t // pt, pt, h // ph, ph, w // pw, pw, -1)
              .permute(0, 1, 3, 5, 2, 4, 6, 7).flatten(4, 7))
        return self.proj(x)


class SelfAttention(nn.Module):
    def __init__(self, ops, dim: int, head_dim: int, fused_qkv: bool):
        super().__init__()
        self.heads = dim // head_dim
        self.head_dim = head_dim
        if fused_qkv:
            self.to_qkv = ops.Linear(dim, dim * 3, bias=True)
            self.to_query = self.to_key = self.to_value = None
        else:
            self.to_qkv = None
            self.to_query = ops.Linear(dim, dim, bias=True)
            self.to_key = ops.Linear(dim, dim, bias=True)
            self.to_value = ops.Linear(dim, dim, bias=True)
        self.q_norm = ops.RMSNorm(head_dim, eps=RMS_NORM_EPS)
        self.k_norm = ops.RMSNorm(head_dim, eps=RMS_NORM_EPS)
        self.proj = ops.Linear(dim, dim, bias=True)

    def forward(self, x: torch.Tensor, rope: torch.Tensor, toks: dict,
                backend: KernelBackend | None = None) -> torch.Tensor:
        b, n, _ = x.shape
        if self.to_qkv is not None:
            qkv = self.to_qkv(x).view(b, n, 3, self.heads, self.head_dim)
            q, k, v = qkv[:, :, 0], qkv[:, :, 1], qkv[:, :, 2]
        else:
            q = self.to_query(x).view(b, n, self.heads, self.head_dim)
            k = self.to_key(x).view(b, n, self.heads, self.head_dim)
            v = self.to_value(x).view(b, n, self.heads, self.head_dim)
        q, k = _qk_norm_and_rope(q, k, rope, self.q_norm, self.k_norm, backend=backend)
        out = optimized_attention(
            AttentionTensorContainer(q.transpose(1, 2)),
            AttentionTensorContainer(k.transpose(1, 2)),
            AttentionTensorContainer(v.transpose(1, 2)),
            heads=self.heads, skip_reshape=True, transformer_options=toks,
        )
        return self.proj(out)


class FeedForward(nn.Module):
    def __init__(self, ops, dim: int, hidden: int):
        super().__init__()
        self.up = ops.Linear(dim, hidden, bias=False)
        self.down = ops.Linear(hidden, dim, bias=False)

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        return self.down(F.gelu(self.up(x)))


class VisualBlock(nn.Module):
    """单层视觉块：预烘焙调制表 [T,6,D] 与关注偏置表 [T,D]。"""
    def __init__(self, ops, dim: int, hidden: int, head_dim: int,
                 rows: int, fused_qkv: bool):
        super().__init__()
        self.attention = SelfAttention(ops, dim, head_dim, fused_qkv)
        self.ffn = FeedForward(ops, dim, hidden)
        self.register_buffer("modulations", torch.empty(rows, 6, dim, dtype=torch.float32))
        self.register_buffer("attn_bias", torch.empty(rows, dim, dtype=torch.float32))

    def forward(self, x: torch.Tensor, rope: torch.Tensor, row: int,
                toks: dict, backend: KernelBackend | None = None) -> torch.Tensor:
        dev = x.device
        sh_a, sc_a, gt_a, sh_f, sc_f, gt_f = self.modulations[row].to(dev).unbind(0)
        sc_a, sh_a, gt_a = sc_a.view(1, 1, -1), sh_a.view(1, 1, -1), gt_a.view(1, 1, -1)
        sc_f, sh_f, gt_f = sc_f.view(1, 1, -1), sh_f.view(1, 1, -1), gt_f.view(1, 1, -1)
        if backend is not None:
            # 融合路径：① AdaLN、② q/k RMSNorm+RoPE、③+④ 门控残差+AdaLN、⑤ FF 残差
            attn_in = backend.adaln(x, sc_a, sh_a, LAYER_NORM_EPS)
            attended = self.attention(attn_in, rope, toks, backend=backend)
            bias = self.attn_bias[row].to(dev)
            x, ff_in = backend.residual_adaln(x, gt_a, attended, bias,
                                              sc_f, sh_f, LAYER_NORM_EPS)
            return backend.gated_residual(x, gt_f, self.ffn(ff_in))
        attn_in = _apply_adaln(x, sc_a, sh_a)
        attended = self.attention(attn_in, rope, toks)
        bias = self.attn_bias[row].to(dev)
        x = (x.float() + gt_a.float() * attended.float() + bias.float()).to(dtype=x.dtype)
        ff_in = _apply_adaln(x, sc_f, sh_f)
        return (x.float() + gt_f.float() * self.ffn(ff_in).float()).to(dtype=x.dtype)


class OutputProjection(nn.Module):
    def __init__(self, ops, dim: int, visual_dim: int,
                 patch: tuple[int, int, int], rows: int):
        super().__init__()
        self.patch = tuple(patch)
        self.register_buffer("modulations", torch.empty(rows, 2, dim, dtype=torch.float32))
        self.proj = ops.Linear(dim, math.prod(patch) * visual_dim, bias=True)

    def forward(self, x: torch.Tensor, shape: tuple[int, int, int, int],
                row: int, backend: KernelBackend | None = None) -> torch.Tensor:
        shift, scale = self.modulations[row].to(x.device).unbind(0)
        x = _apply_adaln(x, scale.view(1, 1, -1), shift.view(1, 1, -1), backend=backend)
        out = self.proj(x)
        b, t, h, w = shape
        pt, ph, pw = self.patch
        channels = out.shape[-1] // (pt * ph * pw)
        out = out.view(b, t, h, w, channels, pt, ph, pw)
        return out.permute(0, 4, 1, 5, 2, 6, 3, 7).flatten(2, 3).flatten(3, 4).flatten(4, 5)


class ImageSRDenoiser(nn.Module):
    """一次前向 = 一次流预测。输入 scaled latent [B,16,H,W]，输出同形状预测。"""
    def __init__(self, cfg: dict[str, Any], ops):
        super().__init__()
        dim = int(cfg["model_dim"])
        self.in_dim = int(cfg["in_visual_dim"])
        self.out_dim = int(cfg["out_visual_dim"])
        self.patch = tuple(int(v) for v in cfg["patch_size"])
        self.axes = tuple(int(v) for v in cfg["axes_dims"])
        self.head_dim = sum(self.axes)
        self.scale_axes = tuple(float(v) for v in cfg.get("scale_factor", (1.0,) * 3))
        self.baked = tuple(float(v) for v in cfg["baked_timesteps"])
        self.latent_tile = int(cfg.get("baked_latent_size", 128))
        rows = len(self.baked)

        self.embed = PatchEmbedding(ops, dim, self.in_dim, self.patch)
        self.blocks = nn.ModuleList([
            VisualBlock(ops, dim, int(cfg["ff_dim"]), self.head_dim, rows,
                        bool(cfg.get("fused_qkv", True)))
            for _ in range(int(cfg["num_visual_blocks"]))
        ])
        self.head = OutputProjection(ops, dim, self.out_dim, self.patch, rows)

    def row_of(self, timestep: float) -> int:
        row = min(range(len(self.baked)), key=lambda i: abs(self.baked[i] - timestep))
        if abs(self.baked[row] - timestep) > 1e-6:
            raise ValueError(f"时间步 {timestep} 不在烘焙表中；可选：{list(self.baked)}")
        return row

    def rope_for(self, lat_h: int, lat_w: int, device: torch.device) -> torch.Tensor:
        pt, ph, pw = self.patch
        return build_rope_matrix(1 // pt, lat_h // ph, lat_w // pw,
                                 self.axes, self.scale_axes, device)

    def forward(self, x: torch.Tensor, row: int,
                rope: torch.Tensor | None = None,
                toks: dict | None = None,
                backend: KernelBackend | None = None) -> torch.Tensor:
        squeezed = x.ndim == 4
        if squeezed:
            x = x.unsqueeze(2)
        tokens = self.embed(x)
        shape = (tokens.shape[0], tokens.shape[1], tokens.shape[2], tokens.shape[3])
        flat = tokens.flatten(1, 3)
        if rope is None:
            rope = self.rope_for(x.shape[-2], x.shape[-1], x.device)
        opts = {} if toks is None else toks
        queue = comfy.model_prefetch.make_prefetch_queue(list(self.blocks), x.device, opts)
        try:
            for i, block in enumerate(self.blocks):
                opts["block_index"] = i
                comfy.model_prefetch.prefetch_queue_pop(queue, x.device, block, flat.dtype)
                flat = block(flat, rope, row, opts, backend=backend)
            comfy.model_prefetch.prefetch_queue_pop(queue, x.device, self.head, flat.dtype)
        finally:
            if queue:
                comfy.model_prefetch.prefetch_queue_pop(queue, x.device, None)
        out = self.head(flat, shape, row, backend=backend)
        return out.squeeze(2) if squeezed else out
