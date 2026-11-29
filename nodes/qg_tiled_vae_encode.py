# -*- coding: utf-8 -*-
"""QG_TiledVAEEncode —— 逐项 VAE 编码，避开视频类 VAE 的 batch 打包。

有些 VAE（Wan 2.1、Qwen-Image、Flux2 这类 latent_dim=3 的）在 `VAE.encode`
里会把 IMAGE 的 batch 当成视频帧：`(B,C,H,W) -> (1,C,B,H,W)`。于是「N 张图」
变成「1 个 N 帧视频」，latent 的 batch 塌成 1，解码回来张数就不对。

这里逐张调用 `vae.encode`（每次 batch=1）再拼回去，batch 从头到尾都是「多张
独立的图」，不会被当成时间轴。

配合 QG_TiledVAEDecode 使用：切块 → 逐项编码 → 采样 → 逐项解码 → 拼回。
纯接口调用，不加载模型、不改像素。
"""

from __future__ import annotations

import torch

from comfy_api.latest import io


def _encode_ratio(vae) -> int:
    """编码时 VAE 会按这个倍数裁边；块尺寸不是它的整数倍会被居中裁掉。

    ComfyUI 的 VAE.encode 先调 vae_encode_crop_pixels：多出来的边缘从两侧
    各裁一半（x_offset = (size % ratio) // 2）。裁完的块解码回来少几像素，
    拼回时仍按原坐标放就会整体错位，所以这里要先问出这个倍数。
    """
    getter = getattr(vae, "spacial_compression_encode", None)
    if callable(getter):
        try:
            ratio = int(getter())
        except Exception:  # noqa: BLE001 - 某些 VAE 没有这个接口
            ratio = 0
        if ratio > 1:
            return ratio
    return 8


class QGTiledVAEEncode(io.ComfyNode):
    CATEGORY = "QG-tools/Tiling"
    DESCRIPTION = (
        "Encode an IMAGE batch one item at a time and re-concatenate the latents. "
        "Avoids video-class VAEs turning a tile batch into video frames. Use it "
        "between tile slicing and the sampler."
    )
    SEARCH_ALIASES = [
        "tiled vae encode", "per tile encode", "batch vae encode", "tile encode",
        "分块编码", "逐项编码", "分块 VAE 编码", "qg",
    ]

    @classmethod
    def define_schema(cls):
        return io.Schema(
            node_id="QG_TiledVAEEncode",
            display_name="Tiled VAE Encode",
            category=cls.CATEGORY,
            description=cls.DESCRIPTION,
            search_aliases=cls.SEARCH_ALIASES,
            inputs=[
                io.Image.Input(
                    "image",
                    tooltip="IMAGE batch to encode, usually the tiles from Tile Slice.",
                ),
                io.Vae.Input(
                    "vae",
                    tooltip="The VAE that belongs to your model. Each item is encoded on its own.",
                ),
            ],
            outputs=[
                io.Latent.Output(
                    "latent",
                    tooltip="One latent batch, item by item, with the original batch size kept.",
                ),
            ],
        )

    @classmethod
    def execute(cls, image, vae):
        if image is None or not isinstance(image, torch.Tensor) or image.ndim != 4:
            raise ValueError("Tiled VAE Encode: a BHWC IMAGE batch is required.")
        if image.shape[0] == 0:
            raise ValueError("Tiled VAE Encode: the IMAGE batch is empty.")
        # 块尺寸不是 VAE 倍数时，编码会居中裁边，解码回来少几像素，
        # 拼回时按原坐标放就错位；这里直接说清楚，别让它悄悄发生。
        ratio = _encode_ratio(vae)
        height, width = int(image.shape[1]), int(image.shape[2])
        if height % ratio or width % ratio:
            raise ValueError(
                "Tiled VAE Encode: tile size %dx%d is not a multiple of %d, so the VAE "
                "crops each tile from the centre and tiles no longer line up when blended. "
                "Use Tile Slice, or make every tile edge a multiple of %d."
                % (width, height, ratio, ratio)
            )
        parts = [vae.encode(image[index:index + 1]) for index in range(image.shape[0])]
        # 每张都要编成同一个形状，否则拼不起来；先把原因说清楚。
        shape = tuple(parts[0].shape[1:])
        for index, part in enumerate(parts[1:], start=1):
            if tuple(part.shape[1:]) != shape:
                raise ValueError(
                    "Tiled VAE Encode: item %d encoded to %s but item 0 encoded to %s; "
                    "every tile must have the same size. Use Tile Slice so all tiles match."
                    % (index, tuple(int(v) for v in part.shape[1:]),
                       tuple(int(v) for v in shape))
                )
        samples = parts[0] if len(parts) == 1 else torch.cat(parts, dim=0)
        return io.NodeOutput({"samples": samples})


NODE_CLASS_MAPPINGS = {"QG_TiledVAEEncode": QGTiledVAEEncode}
NODE_DISPLAY_NAME_MAPPINGS = {"QG_TiledVAEEncode": "Tiled VAE Encode"}
