"""Kandinsky ImageSR 2.0 DiT 的自写 Triton 融合算子（阶段 1：仅实现，不接节点）。

设计依据：公开算子原理与 QG 自身 ``network.py`` 的张量契约、舍入点严格对齐；
本模块从零实现，不复制任何第三方插件源码。

四个核分别对应 VisualBlock.forward 的四个逐 token 热点：
- ``qg_adaln``           -> 步骤 ①④ 的 AdaLN（comfy-kitchen 不可用时的自研后端）
- ``qg_residual_adaln``  -> 步骤 ③+④ 的门控残差 + 烘焙偏置 + 下一层 AdaLN
- ``qg_rms_rope``        -> 步骤 ② 的 q/k RMSNorm + interleaved 3D RoPE
- ``qg_gated_residual``  -> 步骤 ⑤ 的 FF 门控残差

所有核的算术在 FP32 中进行，仅在对应 eager 分支的同一位置回投计算 dtype；
启动时关闭 FMA 收缩（enable_fp_fusion=False），仅允许推理路径调用。
"""
from __future__ import annotations

import logging

import torch
import torch.nn.functional as F

import comfy.model_management
import comfy.quant_ops

from .constants import LAYER_NORM_EPS, RMS_NORM_EPS

try:
    import triton
    import triton.language as tl
except ImportError:
    triton = None
    tl = None

__all__ = [
    "available", "KernelBackend",
    "qg_adaln", "qg_residual_adaln", "qg_rms_rope", "qg_gated_residual",
]

log = logging.getLogger("QGKandinskySR2.FusedTriton")
_WARNED: set[tuple[str, str]] = set()


def _warn_once(key: str, message: str) -> None:
    if key not in _WARNED:
        _WARNED.add(key)
        log.warning(message)


def available(device: torch.device | str | None = None) -> bool:
    """CUDA 且 Triton 可用时返回 True；CPU / 无 Triton 时为 False。"""
    if triton is None:
        return False
    if device is None:
        return bool(torch.cuda.is_available())
    try:
        return torch.device(device).type == "cuda" and bool(torch.cuda.is_available())
    except (TypeError, ValueError):
        return False


def _can_run(x: torch.Tensor) -> bool:
    """推理路径 + CUDA + Triton 才允许进入融合核。"""
    return (available(x.device) and x.is_cuda
            and not torch.is_grad_enabled() and not x.requires_grad)


def _ck_ready() -> bool:
    ck = getattr(comfy.quant_ops, "ck", None)
    return bool(getattr(comfy.quant_ops, "_CK_AVAILABLE", False)) and ck is not None


def _ck_adaln_ready(x: torch.Tensor) -> bool:
    return (_ck_ready() and hasattr(comfy.quant_ops.ck, "adaln")
            and x.is_cuda and not comfy.model_management.in_training)


def _ck_rope_ready(q: torch.Tensor, k: torch.Tensor) -> bool:
    return (_ck_ready() and hasattr(comfy.quant_ops.ck, "rms_rope_")
            and q.is_cuda and not comfy.model_management.in_training
            and not torch.is_grad_enabled()
            and not q.requires_grad and not k.requires_grad
            and q.dtype in (torch.bfloat16, torch.float16)
            and q.shape[-1] >= 32 and q.shape[-1] % 32 == 0)


def _broadcast_batches(x: torch.Tensor, mod: torch.Tensor) -> tuple[int, int]:
    """返回 (总行数, 每行对应的调制行数)；mod 可广播到 [B,1,D]。"""
    d = x.shape[-1]
    rows = x.numel() // d
    batches = max(1, mod.numel() // d)
    return rows, batches


def _num_warps(bd: int) -> int:
    return 8 if bd >= 1024 else 4


def _is_pow2(n: int) -> bool:
    return n > 0 and (n & (n - 1)) == 0


if triton is not None:
    @triton.jit
    def _ln_mod_rows(X, SCALE, SHIFT, OUT, rows_per_batch, batches,
                     D: tl.constexpr, BD: tl.constexpr, eps):
        """逐行 LayerNorm(x.float(), eps) * (scale + 1) + shift，两遍寄存器 reduction。"""
        row = tl.program_id(0).to(tl.int64)
        b = tl.minimum(row // rows_per_batch, batches - 1)
        cols = tl.arange(0, BD)
        valid = cols < D
        x = tl.load(X + row * D + cols, mask=valid, other=0.0).to(tl.float32)
        mean = tl.sum(x, 0) / D
        centred = tl.where(valid, x - mean, 0.0)
        var = tl.sum(centred * centred, 0) / D
        normed = centred * tl.math.rsqrt(var + eps)
        shift = tl.load(SHIFT + b * D + cols, mask=valid, other=0.0).to(tl.float32)
        scale = tl.load(SCALE + b * D + cols, mask=valid, other=0.0).to(tl.float32)
        out = shift + normed * (scale + 1.0)
        tl.store(OUT + row * D + cols, out.to(OUT.dtype.element_ty), mask=valid)

    @triton.jit
    def _residual_ln_rows(X, GATE, ATTENDED, BIAS, SCALE, SHIFT, XOUT, FFOUT,
                          rows_per_batch, batches, D: tl.constexpr, BD: tl.constexpr,
                          eps, HAS_BIAS: tl.constexpr):
        """步骤 ③+④：单次 FP32 累加后回投，再对结果做 LayerNorm 与 FF 调制。"""
        row = tl.program_id(0).to(tl.int64)
        b = tl.minimum(row // rows_per_batch, batches - 1)
        cols = tl.arange(0, BD)
        valid = cols < D
        x = tl.load(X + row * D + cols, mask=valid, other=0.0).to(tl.float32)
        gate = tl.load(GATE + b * D + cols, mask=valid, other=0.0).to(tl.float32)
        attended = tl.load(ATTENDED + row * D + cols, mask=valid, other=0.0).to(tl.float32)
        summed = x + gate * attended
        if HAS_BIAS:
            bias = tl.load(BIAS + cols, mask=valid, other=0.0).to(tl.float32)
            summed = summed + bias
        x_new = summed.to(XOUT.dtype.element_ty)
        tl.store(XOUT + row * D + cols, x_new, mask=valid)
        xf = x_new.to(tl.float32)
        mean = tl.sum(xf, 0) / D
        centred = tl.where(valid, xf - mean, 0.0)
        var = tl.sum(centred * centred, 0) / D
        normed = centred * tl.math.rsqrt(var + eps)
        shift = tl.load(SHIFT + b * D + cols, mask=valid, other=0.0).to(tl.float32)
        scale = tl.load(SCALE + b * D + cols, mask=valid, other=0.0).to(tl.float32)
        tl.store(FFOUT + row * D + cols,
                 (shift + normed * (scale + 1.0)).to(FFOUT.dtype.element_ty), mask=valid)

    @triton.jit
    def _gated_residual_rows(X, GATE, FF, OUT, rows_per_batch, batches,
                             D: tl.constexpr, BD: tl.constexpr):
        """步骤 ⑤：(x.float() + gate.float() * ff.float()).to(x.dtype)。"""
        row = tl.program_id(0).to(tl.int64)
        b = tl.minimum(row // rows_per_batch, batches - 1)
        cols = tl.arange(0, BD)
        valid = cols < D
        x = tl.load(X + row * D + cols, mask=valid, other=0.0).to(tl.float32)
        gate = tl.load(GATE + b * D + cols, mask=valid, other=0.0).to(tl.float32)
        ff = tl.load(FF + row * D + cols, mask=valid, other=0.0).to(tl.float32)
        tl.store(OUT + row * D + cols,
                 (x + gate * ff).to(OUT.dtype.element_ty), mask=valid)

    @triton.jit
    def _qk_rms_rope(Q, K, WQ, WK, F, QOUT, KOUT, heads, S, eps,
                     DH: tl.constexpr, HB: tl.constexpr):
        """同时处理 q/k：per-head RMSNorm -> 回投计算 dtype -> interleaved 旋转。"""
        token = tl.program_id(0).to(tl.int64)
        h0 = tl.program_id(1) * HB
        s = token % S
        h = h0 + tl.arange(0, HB)
        hv = (h < heads)[:, None]
        i = tl.arange(0, DH // 2)
        base = Q + token * heads * DH + h[:, None] * DH + 2 * i[None, :]
        base_k = K + token * heads * DH + h[:, None] * DH + 2 * i[None, :]

        q0 = tl.load(base, mask=hv, other=0.0).to(tl.float32)
        q1 = tl.load(base + 1, mask=hv, other=0.0).to(tl.float32)
        k0 = tl.load(base_k, mask=hv, other=0.0).to(tl.float32)
        k1 = tl.load(base_k + 1, mask=hv, other=0.0).to(tl.float32)
        qms = (tl.sum(q0 * q0, 1) + tl.sum(q1 * q1, 1)) / DH
        kms = (tl.sum(k0 * k0, 1) + tl.sum(k1 * k1, 1)) / DH
        qr = tl.math.rsqrt(qms + eps)[:, None]
        kr = tl.math.rsqrt(kms + eps)[:, None]
        wq0 = tl.load(WQ + 2 * i).to(tl.float32)[None, :]
        wq1 = tl.load(WQ + 2 * i + 1).to(tl.float32)[None, :]
        wk0 = tl.load(WK + 2 * i).to(tl.float32)[None, :]
        wk1 = tl.load(WK + 2 * i + 1).to(tl.float32)[None, :]
        # 与 _qk_norm_and_rope 的 eager 分支一致：RMSNorm 后先回投计算 dtype，
        # 再由 _rotate_eager 以 FP32 旋转，最终回投。
        q0 = ((q0 * qr) * wq0).to(QOUT.dtype.element_ty).to(tl.float32)
        q1 = ((q1 * qr) * wq1).to(QOUT.dtype.element_ty).to(tl.float32)
        k0 = ((k0 * kr) * wk0).to(KOUT.dtype.element_ty).to(tl.float32)
        k1 = ((k1 * kr) * wk1).to(KOUT.dtype.element_ty).to(tl.float32)

        f = F + s * (DH // 2) * 4 + i * 4
        f00 = tl.load(f)[None, :]
        f01 = tl.load(f + 1)[None, :]
        f10 = tl.load(f + 2)[None, :]
        f11 = tl.load(f + 3)[None, :]
        out_q = QOUT + token * heads * DH + h[:, None] * DH + 2 * i[None, :]
        out_k = KOUT + token * heads * DH + h[:, None] * DH + 2 * i[None, :]
        tl.store(out_q, (f00 * q0 + f01 * q1).to(QOUT.dtype.element_ty), mask=hv)
        tl.store(out_q + 1, (f10 * q0 + f11 * q1).to(QOUT.dtype.element_ty), mask=hv)
        tl.store(out_k, (f00 * k0 + f01 * k1).to(KOUT.dtype.element_ty), mask=hv)
        tl.store(out_k + 1, (f10 * k0 + f11 * k1).to(KOUT.dtype.element_ty), mask=hv)


# ---------------------------------------------------------------------------
# 公开核函数：入参不满足条件时回落到与 network.py 完全一致的 eager 语义
# ---------------------------------------------------------------------------
def _eager_adaln(x, scale, shift, eps, out_dtype):
    normed = F.layer_norm(x.float(), (x.shape[-1],), eps=eps)
    return torch.addcmul(shift.float(), normed, scale.float() + 1.0).to(
        dtype=out_dtype or x.dtype)


def qg_adaln(x: torch.Tensor, scale: torch.Tensor, shift: torch.Tensor,
             eps: float = LAYER_NORM_EPS, out_dtype: torch.dtype | None = None) -> torch.Tensor:
    if not _can_run(x):
        return _eager_adaln(x, scale, shift, eps, out_dtype)
    d = x.shape[-1]
    bd = triton.next_power_of_2(d)
    rows, batches = _broadcast_batches(x, scale)
    out = torch.empty(x.shape, device=x.device, dtype=out_dtype or x.dtype)
    _ln_mod_rows[(rows,)](x.contiguous(), scale.contiguous(), shift.contiguous(), out,
                          rows // batches, batches, D=d, BD=bd, eps=eps,
                          num_warps=_num_warps(bd), enable_fp_fusion=False)
    return out


def qg_residual_adaln(x: torch.Tensor, gate: torch.Tensor, attended: torch.Tensor,
                      bias: torch.Tensor | None, scale: torch.Tensor, shift: torch.Tensor,
                      eps: float = LAYER_NORM_EPS,
                      out_dtype: torch.dtype | None = None) -> tuple[torch.Tensor, torch.Tensor]:
    """一步完成 VisualBlock 步骤 ③+④，返回 (x_new, ff_in)。"""
    dtype = out_dtype or x.dtype
    if not _can_run(x):
        x_new = (x.float() + gate.float() * attended.float()
                 + (0.0 if bias is None else bias.float())).to(dtype=dtype)
        return x_new, _eager_adaln(x_new, scale, shift, eps, dtype)
    d = x.shape[-1]
    bd = triton.next_power_of_2(d)
    rows, batches = _broadcast_batches(x, gate)
    x_new = torch.empty(x.shape, device=x.device, dtype=dtype)
    ff_in = torch.empty(x.shape, device=x.device, dtype=dtype)
    _residual_ln_rows[(rows,)](
        x.contiguous(), gate.contiguous(), attended.contiguous(),
        x if bias is None else bias.contiguous(),
        scale.contiguous(), shift.contiguous(), x_new, ff_in,
        rows // batches, batches, D=d, BD=bd, eps=eps,
        HAS_BIAS=bias is not None,
        num_warps=_num_warps(bd), enable_fp_fusion=False)
    return x_new, ff_in


def qg_gated_residual(x: torch.Tensor, gate: torch.Tensor,
                      ff_out: torch.Tensor) -> torch.Tensor:
    """一步完成 VisualBlock 步骤 ⑤。"""
    if not _can_run(x):
        return (x.float() + gate.float() * ff_out.float()).to(dtype=x.dtype)
    d = x.shape[-1]
    bd = triton.next_power_of_2(d)
    rows, batches = _broadcast_batches(x, gate)
    out = torch.empty_like(x)
    _gated_residual_rows[(rows,)](x.contiguous(), gate.contiguous(), ff_out.contiguous(),
                                  out, rows // batches, batches,
                                  D=d, BD=bd, num_warps=_num_warps(bd),
                                  enable_fp_fusion=False)
    return out


def _rotate_eager(vec: torch.Tensor, matrix: torch.Tensor) -> torch.Tensor:
    reshaped = vec.float().reshape(*vec.shape[:-1], -1, 1, 2)
    return (matrix * reshaped).sum(-1).reshape_as(vec).to(dtype=vec.dtype)


def qg_rms_rope(q: torch.Tensor, k: torch.Tensor, matrix: torch.Tensor,
                q_weight: torch.Tensor, k_weight: torch.Tensor,
                eps: float = RMS_NORM_EPS) -> tuple[torch.Tensor, torch.Tensor]:
    """一步完成 q/k 的 per-head RMSNorm 与 interleaved RoPE，返回 (q_out, k_out)。"""
    if not _can_run(q) or not _can_run(k) or not _is_pow2(q.shape[-1] // 2):
        qn = F.rms_norm(q.float(), (q.shape[-1],), q_weight.float(), eps).to(dtype=q.dtype)
        kn = F.rms_norm(k.float(), (k.shape[-1],), k_weight.float(), eps).to(dtype=k.dtype)
        return _rotate_eager(qn, matrix), _rotate_eager(kn, matrix)
    b, s, heads, dh = q.shape
    hb = 4
    q_out = torch.empty_like(q)
    k_out = torch.empty_like(k)
    _qk_rms_rope[(b * s, triton.cdiv(heads, hb))](
        q.contiguous(), k.contiguous(), q_weight.contiguous(), k_weight.contiguous(),
        matrix.contiguous(), q_out, k_out, heads, s, eps,
        DH=dh, HB=hb, num_warps=4, enable_fp_fusion=False)
    return q_out, k_out


# ---------------------------------------------------------------------------
# 后端策略：阶段 1 只定义与自检，阶段 2 接入 LoadedDenoiser / network.py
# ---------------------------------------------------------------------------
class KernelBackend:
    """按 ``kernels`` 档位分派融合算子，所有分支均保证数值契约一致。

    - ``auto``：AdaLN / q/k RoPE 优先 comfy-kitchen，残差两步走自写 Triton，逐级回落 eager
    - ``triton``：四处强制走自写 Triton（不可用时告警回落 eager）
    - ``exact``：全部 eager，作为数值基准与排障对照
    """
    VALID_MODES = ("auto", "triton", "exact")

    def __init__(self, mode: str = "auto", device: torch.device | None = None):
        if mode not in self.VALID_MODES:
            raise ValueError(f"不支持的 kernels 模式：{mode!r}；可选 {list(self.VALID_MODES)}")
        self.mode = mode
        self.device = device
        self.triton_ok = available(device)

    def _fallback(self, name: str, reason: str) -> None:
        _warn_once(f"{name}:{reason}",
                   "Kandinsky SR2 融合核 %s 不可用（%s），回落精确算子" % (name, reason))

    def adaln(self, x, scale, shift, eps=LAYER_NORM_EPS, out_dtype=None):
        if self.mode == "exact":
            return _eager_adaln(x, scale, shift, eps, out_dtype)
        if self.mode == "auto" and _ck_adaln_ready(x):
            return comfy.quant_ops.ck.adaln(
                x, scale.to(device=x.device, dtype=x.dtype),
                shift.to(device=x.device, dtype=x.dtype), eps)
        if self.triton_ok and _can_run(x):
            return qg_adaln(x, scale, shift, eps, out_dtype)
        self._fallback("adaln", "非 CUDA/Triton 或未启用融合")
        return _eager_adaln(x, scale, shift, eps, out_dtype)

    def qk_norm_rope(self, q, k, matrix, q_norm, k_norm, eps=RMS_NORM_EPS):
        if self.mode == "exact":
            return _eager_qk_norm_rope(q, k, matrix, q_norm, k_norm, eps)
        if self.mode == "auto" and _ck_rope_ready(q, k):
            with q_norm.cast_weight(q) as (qw, _), k_norm.cast_weight(k) as (kw, _):
                comfy.quant_ops.ck.rms_rope_(q, k, matrix, qw, kw, eps)
            return q, k
        if self.triton_ok and _can_run(q):
            with q_norm.cast_weight(q) as (qw, _), k_norm.cast_weight(k) as (kw, _):
                return qg_rms_rope(q, k, matrix, qw, kw, eps)
        self._fallback("rms_rope", "非 CUDA/Triton 或未启用融合")
        return _eager_qk_norm_rope(q, k, matrix, q_norm, k_norm, eps)

    def residual_adaln(self, x, gate, attended, bias, scale, shift, eps=LAYER_NORM_EPS):
        if self.mode == "exact" or not (self.triton_ok and _can_run(x)):
            if self.mode != "exact":
                self._fallback("residual_adaln", "非 CUDA/Triton 或未启用融合")
            x_new = (x.float() + gate.float() * attended.float()
                     + (0.0 if bias is None else bias.float())).to(dtype=x.dtype)
            return x_new, _eager_adaln(x_new, scale, shift, eps, x.dtype)
        return qg_residual_adaln(x, gate, attended, bias, scale, shift, eps, x.dtype)

    def gated_residual(self, x, gate, ff_out):
        if self.mode == "exact" or not (self.triton_ok and _can_run(x)):
            if self.mode != "exact":
                self._fallback("gated_residual", "非 CUDA/Triton 或未启用融合")
            return (x.float() + gate.float() * ff_out.float()).to(dtype=x.dtype)
        return qg_gated_residual(x, gate, ff_out)


def _eager_qk_norm_rope(q, k, matrix, q_norm, k_norm, eps):
    """与 network._qk_norm_and_rope 的 eager 分支逐字对齐的语义（独立实现）。"""
    with q_norm.cast_weight(q) as (qw, _), k_norm.cast_weight(k) as (kw, _):
        qn = F.rms_norm(q.float(), (q.shape[-1],), qw.float(), eps).to(dtype=q.dtype)
        kn = F.rms_norm(k.float(), (k.shape[-1],), kw.float(), eps).to(dtype=k.dtype)
    return _rotate_eager(qn, matrix), _rotate_eager(kn, matrix)
