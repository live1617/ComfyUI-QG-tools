"""常量与数值契约。

时间步表、缩放因子等数值来自 Kandinsky-ImageSR-2.0 官方模型的公开规格，
属于算法契约，不是代码；本文件由本项目独立整理。
"""
from __future__ import annotations

import torch

# 官方第一版仅烘焙 19 行（2x/4x）；当前版本 26 行，前 7 行专供 1x 原生增强。
LEGACY_ROWS: tuple[float, ...] = (
    0.07, 0.086, 0.1, 0.118, 0.134, 0.15, 0.17, 0.18, 0.1885, 0.207,
    0.21, 0.2255, 0.244, 0.27, 0.278, 0.3, 0.312, 0.346, 0.38,
)
NATIVE_X1_ROWS: tuple[float, ...] = (0.005, 0.01, 0.015, 0.02, 0.025, 0.035, 0.05)
BAKED_TIMESTEPS: tuple[float, ...] = NATIVE_X1_ROWS + LEGACY_ROWS

# 创造力 0-8 对应的单步流时间步，按放大倍率分表。
CREATIVITY_LADDER: dict[int, tuple[float, ...]] = {
    1: (0.005, 0.015, 0.025, 0.035, 0.05, 0.07, 0.086, 0.1, 0.118),
    2: (0.07, 0.086, 0.118, 0.134, 0.15, 0.18, 0.21, 0.27, 0.30),
    4: (0.17, 0.1885, 0.207, 0.2255, 0.244, 0.278, 0.312, 0.346, 0.38),
}
DEFAULT_CREATIVITY_INDEX = 4

# 第一版权重只烘焙 19 行（= LEGACY_ROWS，不含 NATIVE_X1_ROWS），因此仅支持 2x/4x。
# 这两档的档位值与新版完全相同（都落在 LEGACY_ROWS 内），单列一份供档位自适应
# 判定与告警使用：绝不能把 1x 专有档误当作旧权重可用。
LEGACY_CREATIVITY_LADDER: dict[int, tuple[float, ...]] = {
    2: CREATIVITY_LADDER[2],
    4: CREATIVITY_LADDER[4],
}

SUPPORTED_FACTORS: tuple[int, ...] = (1, 2, 4, 8, 16)

# 8x/16x 用两阶段级联实现：模型原生只支持 1/2/4。
# 每段是 (阶段倍率, 创造力覆盖值)；None 表示沿用用户设定。
# 第二阶段创造力锁 1：放大后的图只需忠实重建，避免二次生成引入伪细节。
CASCADE_PLANS: dict[int, tuple[tuple[int, int | None], ...]] = {
    8: ((4, None), (2, 1)),
    16: ((4, None), (4, 1)),
}
MAX_OUTPUT_EDGE = 12288  # 级联输出长边上限，防止超大图占满内存/显存

VAE_SCALE = 0.3611          # 只乘缩放，不做 shift（权重 vae_shift_factor=0.0）
VAE_SPACIAL_COMPRESSION = 8  # VAE 空间下采样倍率（latent 边长 = 像素边长 / 8）
LAYER_NORM_EPS = 1e-5
RMS_NORM_EPS = float(torch.finfo(torch.float32).eps)
ROPE_BASE = 10000.0

DECODE_MODES: tuple[str, ...] = (
    "fast_pixel_blend",
    "fast_latent_blend",
    "bf16_fused_pixel_blend",
    "exact_stock_pixel_blend",
)
DECODE_MODE_ALIASES: dict[str, str] = {
    "pixel": "fast_pixel_blend",
    "latent": "fast_latent_blend",
    "bf16": "bf16_fused_pixel_blend",
    "exact": "exact_stock_pixel_blend",
}

COMPUTE_DTYPE_CHOICES: dict[str, torch.dtype | None] = {
    "auto": None,
    "bfloat16": torch.bfloat16,
    "float16": torch.float16,
}

MODEL_TAG = "kandinsky_imagesr2_config"
MODEL_FILE_HINTS = ("kandinsky", "imagesr", "image_sr")
