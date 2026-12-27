# -*- coding: utf-8 -*-
"""节点自绘预览面板用的临时图写入：把结果和输入源存到 ComfyUI temp 目录。

ComfyUI 对任何返回 ``ui.images`` 的节点都会发 ``executed`` 消息，前端据此把
图片挂到节点上；不需要把节点标成 OUTPUT_NODE。预览失败（临时目录被清、磁盘满）
只让面板安静，绝不影响节点正常输出。

前端若要做「拖动参数即时重算」的实时预览，还需要输入源图，这里一并按
``qg_live_sources`` 写出，供节点卡片读取。
"""

from __future__ import annotations

import random
import string
from pathlib import Path

import torch
from PIL import Image

try:
    import folder_paths
except ImportError:  # 离线测试可能没有 ComfyUI 环境
    folder_paths = None

__all__ = [
    "first_frame_to_pil",
    "mask_to_preview_batch",
    "preview_payload",
    "save_live_sources",
    "save_temp_preview",
    "temp_prefix",
]


def temp_prefix(node: str) -> str:
    """每个节点实例一份唯一前缀，避免同图两个同类节点互相覆盖预览。"""
    return "qg_%s_" % node + "".join(random.choices(string.ascii_lowercase, k=5))


def first_frame_to_pil(image: torch.Tensor, source: str = "Preview") -> Image.Image:
    """BHWC 浮点批次首帧转 PIL；单通道存 8 位灰度，四通道丢掉 alpha。"""
    if not isinstance(image, torch.Tensor) or image.ndim != 4:
        raise ValueError("%s expected a BHWC IMAGE batch." % source)
    if int(image.shape[0]) < 1:
        raise ValueError("%s received an empty IMAGE batch." % source)
    frame = image[0].detach().cpu().float().clamp(0.0, 1.0).mul(255.0).round().to(torch.uint8)
    array = frame.numpy()
    if array.shape[-1] == 1:
        array = array[..., 0]
    elif array.shape[-1] > 3:
        array = array[..., :3]
    return Image.fromarray(array)


def mask_to_preview_batch(mask: torch.Tensor, source: str = "Preview") -> torch.Tensor:
    """BHW 遮罩转成单通道 BHWC，供 first_frame_to_pil 使用。"""
    if not isinstance(mask, torch.Tensor) or mask.ndim != 3:
        raise ValueError("%s expected a BHW MASK." % source)
    return mask.unsqueeze(-1)


def save_temp_preview(
    image: torch.Tensor, prefix: str, source: str = "Preview", compress_level: int = 4
) -> dict:
    """写一张预览 PNG 到 temp 目录，返回 ``ui.images`` 条目。"""
    if folder_paths is None:
        raise RuntimeError("%s requires ComfyUI's folder_paths at runtime." % source)
    preview = first_frame_to_pil(image, source)
    full_output_folder, filename, counter, subfolder, _prefix = folder_paths.get_save_image_path(
        prefix, folder_paths.get_temp_directory(), preview.width, preview.height
    )
    file = "%s_%05d_.png" % (filename, counter)
    preview.save(Path(full_output_folder) / file, compress_level=compress_level)
    return {
        "filename": file,
        "subfolder": subfolder,
        "type": "temp",
        "width": preview.width,
        "height": preview.height,
    }


def save_live_sources(prefix: str, sources: dict, source: str = "Preview") -> dict:
    """把输入源首帧也写到 temp，返回 {输入名: ui.images 条目}。"""
    found = {}
    for name, value in sources.items():
        if value is None:
            continue
        try:
            batch = mask_to_preview_batch(value, source) if str(name).endswith("mask") else value
            found[name] = save_temp_preview(batch, "%s_%s" % (prefix, name), source, compress_level=1)
        except Exception:  # 实时预览只是便利，失败不影响结果
            continue
    return found


def preview_payload(
    image: torch.Tensor,
    prefix: str,
    source: str,
    result: tuple,
    live_sources: dict | None = None,
    ui_key: str = "qg_live_sources",
) -> dict:
    """带预览的 V1 形态返回；调用方用 ``io.NodeOutput(*out['result'], ui=out['ui'])``。"""
    try:
        images = [save_temp_preview(image, prefix, source)]
    except Exception as exc:  # 预览失败不阻断节点
        detail = str(exc).encode("ascii", "replace").decode("ascii")
        print("[QG-tools] %s: preview unavailable (%s)." % (source, detail))
        return {"result": result}
    ui = {"images": images}
    if live_sources:
        found = save_live_sources(prefix, live_sources, source)
        if found:
            ui[ui_key] = [found]
    return {"ui": ui, "result": result}
