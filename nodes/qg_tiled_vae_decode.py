# -*- coding: utf-8 -*-
"""QG_TiledVAEDecode —— 逐项 VAE 解码，避开视频类 VAE 的 batch 打包。

与 QG_TiledVAEEncode 对称：latent 里每一张单独 `vae.decode`（每次 batch=1），
再把像素拼回一个 IMAGE batch。这样解码结果的帧数、顺序都和编码前一致，
不会被视频类 VAE 在时间轴上压成 4 倍。

有些 VAE 解码出 4 通道（RGBA）甚至 5 维，这里统一整理成 BHWC 四维、取前三通道。
纯接口调用，不加载模型。
"""

from __future__ import annotations

import torch

from comfy_api.latest import io


class QGTiledVAEDecode(io.ComfyNode):
    CATEGORY = "QG-tools/Tiling"
    DESCRIPTION = (
        "Decode a LATENT batch one item at a time and re-concatenate the images. "
        "Keeps the frame count and order intact for video-class VAEs. Use it "
        "between the sampler and Tile Blend."
    )
    SEARCH_ALIASES = [
        "tiled vae decode", "per tile decode", "batch vae decode", "tile decode",
        "分块解码", "逐项解码", "分块 VAE 解码", "qg",
    ]

    @classmethod
    def define_schema(cls):
        return io.Schema(
            node_id="QG_TiledVAEDecode",
            display_name="Tiled VAE Decode",
            category=cls.CATEGORY,
            description=cls.DESCRIPTION,
            search_aliases=cls.SEARCH_ALIASES,
            inputs=[
                io.Latent.Input(
                    "samples",
                    tooltip="LATENT batch to decode, one item at a time.",
                ),
                io.Vae.Input(
                    "vae",
                    tooltip="The VAE that belongs to your model. Each item is decoded on its own.",
                ),
            ],
            outputs=[
                io.Image.Output(
                    "image",
                    tooltip="One IMAGE batch with the same item count as the latent batch, RGB.",
                ),
            ],
        )

    @classmethod
    def execute(cls, samples, vae):
        data = samples.get("samples") if isinstance(samples, dict) else samples
        if data is None:
            raise ValueError("Tiled VAE Decode: a LATENT value is required.")
        if getattr(data, "is_nested", False):
            data = data.unbind()[0]
        if not isinstance(data, torch.Tensor) or data.ndim < 4:
            raise ValueError("Tiled VAE Decode: the latent tensor has an unexpected shape.")
        if data.shape[0] == 0:
            raise ValueError("Tiled VAE Decode: the latent batch is empty.")
        frames = []
        for index in range(data.shape[0]):
            decoded = vae.decode(data[index:index + 1])
            if decoded.ndim == 5:
                decoded = decoded.reshape(-1, decoded.shape[-3], decoded.shape[-2], decoded.shape[-1])
            frames.append(decoded.float()[..., :3])
        image = frames[0] if len(frames) == 1 else torch.cat(frames, dim=0)
        return io.NodeOutput(image)


NODE_CLASS_MAPPINGS = {"QG_TiledVAEDecode": QGTiledVAEDecode}
NODE_DISPLAY_NAME_MAPPINGS = {"QG_TiledVAEDecode": "Tiled VAE Decode"}
