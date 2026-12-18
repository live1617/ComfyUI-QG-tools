"""Kandinsky SR2 的 VAE 快速编解码通道。

设计目标：绕开 ComfyUI 标准 ``VAE.encode()/decode()`` 包装在「每个分块」上的
重复开销（load_models_gpu、显存估算、output_device 往返），在 GPU 上一次驻留
DiT + VAE 后直调 first_stage_model，并用融合归一化 / 半精度卷积加速解码。

实现说明：
- 输入/输出口径直接复用 VAE 自身的 process_input / process_output，保证与标准
  路径数值一致（不同 VAE 的归一化可能不同，不硬编码 ``x*2-1``）。
- fused decoder 用「浅拷贝模块树并置位开关」的方式构造，共享权重而不污染原始
  VAE；仅对确实带 fused_norm / comfy_cast_weights 属性的模块置位。
- 非 CUDA 或构造异常时 usable=False，由调用方回落到标准 encode/decode。

本模块独立编写，只参考公开优化思路，不复制任何第三方插件的源码。
"""
from __future__ import annotations

import copy
import logging

import torch

log = logging.getLogger("QGKandinskySR2")


def fused_module_view(module):
    """返回模块的浅拷贝视图，并打开融合归一化/按输入 dtype 转换权重的开关。

    ``copy.copy`` 会共享参数与 buffer（不复制权重），这里额外重建 ``_modules``
    字典以递归处理子模块，避免置位 fused_norm 时污染原始 VAE 实例。
    """
    view = copy.copy(module)
    children = getattr(module, "_modules", None)
    if children is not None:
        view._modules = {
            name: (fused_module_view(child) if child is not None else None)
            for name, child in children.items()
        }
    if "fused_norm" in module.__dict__:
        view.fused_norm = True
    # comfy_cast_weights 是 comfy.ops.CastWeightBiasOp 的类属性，卷积/线性层
    # 的实例字典里通常没有它。必须用 hasattr（含类属性）判断，否则 fp16 输入
    # 配 fp32 权重会报 "Input type Half and bias type float"。
    if hasattr(module, "comfy_cast_weights"):
        view.comfy_cast_weights = True
    return view


class FastVAE:
    """VAE 快速通道：模型一次驻留，逐块直调 first_stage_model 编解码。

    Args:
        vae: ``comfy.sd.VAE`` 对象（本包 ``checkpoint._load_vae`` 构造）。
        decode_precision: ``auto`` / ``bf16`` / ``fp16``。auto 跟随 VAE 权重
            dtype，fp32 权重在支持 bf16 的 GPU 上改用 bf16。
    """

    def __init__(self, vae, decode_precision="auto"):
        self.vae = vae
        self.device = vae.device
        self.base_dtype = vae.vae_dtype
        # 编码沿用 VAE 权重 dtype，与标准 vae.encode 的
        # process_input(...).to(vae_dtype) 口径一致。
        self.encode_dtype = self.base_dtype
        self.decode_precision = decode_precision
        self.usable = self.device.type == "cuda"
        self._decoder = None
        self._decode_dtype = self.base_dtype
        if self.usable:
            try:
                self._decoder = fused_module_view(vae.first_stage_model.decoder)
                self._decode_dtype = self._pick_decode_dtype(decode_precision)
            except Exception as exc:  # fused 视图构造失败 -> 调用方回退 stock
                log.warning("fast VAE 初始化失败，回退标准路径：%s", exc)
                self.usable = False

    def _pick_decode_dtype(self, precision):
        # 原生 bf16 需算力 >= 8.0（Ampere 及以后）。部分 Turing 驱动上
        # is_bf16_supported() 会误报 True，叠加算力判断避免走到慢速模拟路径。
        try:
            capability = torch.cuda.get_device_capability(self.device)
            bf16_ok = capability[0] >= 8 and torch.cuda.is_bf16_supported()
        except Exception:
            bf16_ok = False
        if precision == "bf16":
            return torch.bfloat16 if bf16_ok else torch.float16
        if precision == "fp16":
            return torch.float16
        # auto：跟随权重 dtype；fp32 权重在支持 bf16 的 GPU 上改用 bf16 提速。
        if self.base_dtype == torch.bfloat16 and bf16_ok:
            return torch.bfloat16
        if self.base_dtype == torch.float16:
            return torch.float16
        return torch.bfloat16 if bf16_ok else torch.float16

    @property
    def needs_fp16_accumulation(self):
        return self._decode_dtype == torch.float16

    def encode_tile(self, pixels_bchw):
        """[B,3,H,W]（0~1）-> raw latent（float32，位于 VAE device）。

        复用 VAE 自身的 process_input 保持输入口径一致；绕过标准 encode 的
        load_models_gpu / 显存估算 / 搬到 output_device 三项开销。
        """
        vae = self.vae
        x = pixels_bchw.to(device=self.device)
        x = vae.process_input(x).to(self.encode_dtype)
        return vae.first_stage_model.encode(x).float()

    def decode_tile(self, latent_bchw):
        """raw latent [B,C,h,w] -> [B,3,H,W]（float32，0~1，位于 VAE device）。

        fp16 解码时临时打开 allow_fp16_accumulation，finally 恢复全局状态。
        复用 process_output 保持与标准 decode 一致的输出口径。
        """
        vae = self.vae
        latent = latent_bchw.to(device=self.device, dtype=self._decode_dtype)
        previous = None
        if self.needs_fp16_accumulation:
            previous = torch.backends.cuda.matmul.allow_fp16_accumulation
            torch.backends.cuda.matmul.allow_fp16_accumulation = True
        try:
            out = self._decoder(latent).float()
        finally:
            if previous is not None:
                torch.backends.cuda.matmul.allow_fp16_accumulation = previous
        # process_output 是原地 clamp 操作，out 已是 .float() 新张量，安全。
        vae.process_output(out)
        return out
