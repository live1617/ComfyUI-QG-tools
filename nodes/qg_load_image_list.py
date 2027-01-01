# -*- coding: utf-8 -*-
"""QG_LoadImageList —— 加载图像列表：把一个文件夹里的图片按原尺寸逐张读出。

自写节点。和 QG_LoadImageFolder（统一缩放成一个 batch）互补：这里不缩放、
不拼张量，每张图各自成一个 IMAGE 项（OUTPUT_IS_LIST），所以不同尺寸的图可以
一起跑同一条单张流水线；ComfyUI 会把 list 输出按项逐个喂给下游普通节点。

输出：
    images  IMAGE 列表   每项 [1,H,W,C]，保持该图原始尺寸（EXIF 方向已校正）
    masks   MASK 列表    每项 [1,H,W]，1 - alpha；无 alpha 的图全零
    names   STRING 列表  每张的文件名（不含目录），给「导出图像」的 filename 用
    count   INT          实际加载张数

约定与 QG_LoadImageFolder 一致：绝对路径、拒绝 UNC 网络路径、按路径排序、
只认常见图片扩展名、文件指纹变化才重跑；没有宽高参数（一律不缩放）。
"""

from __future__ import annotations

from pathlib import Path

import numpy as np
import torch
from PIL import Image, ImageOps

from comfy_api.latest import io

from ._qg_execution_helpers import advance_progress, progress_bar, raise_if_interrupted
from ._qg_transform_engine import stable_file_fingerprint
from .qg_load_image_folder import _folder_fingerprint, _list_images, _resolve_folder


class QGLoadImageList(io.ComfyNode):
    CATEGORY = "QG-tools/Loop"
    DESCRIPTION = (
        "Load every image in a folder as a list, one image per item at its own "
        "original size (EXIF orientation applied, never resized). Mixed sizes are "
        "fine: ComfyUI feeds each item to the next ordinary node one at a time, so "
        "a single chain can process images of different sizes. Outputs the image "
        "list, its mask list (alpha as 1 - alpha, all zero without alpha), the "
        "file names in the same order, and the count. Wire the names output into "
        "Export Image's filename input to save results under their original names."
    )
    SEARCH_ALIASES = [
        "load image list", "image list", "folder image list", "load folder list",
        "mixed size images", "load images original size", "batch list",
        "加载图像列表", "图像列表", "混合尺寸", "逐张加载", "原尺寸加载", "qg",
    ]

    @classmethod
    def define_schema(cls):
        return io.Schema(
            node_id="QG_LoadImageList",
            display_name="Load Image List",
            category="QG-tools/Loop",
            description=cls.DESCRIPTION,
            search_aliases=cls.SEARCH_ALIASES,
            inputs=[
                io.String.Input(
                    "folder", default="",
                    tooltip="Absolute path to the folder. UNC network paths are refused.",
                ),
                io.Int.Input(
                    "image_load_cap", default=0, min=0, max=100000, step=1,
                    tooltip="Maximum number of images to load. 0 means no limit.",
                ),
                io.Int.Input(
                    "start_index", default=0, min=0, max=100000, step=1,
                    tooltip="Skip this many images (in sorted order) before loading.",
                ),
                io.Boolean.Input(
                    "include_subfolders", default=False,
                    tooltip="Also walk into sub-folders. Paths are still sorted before start_index is applied.",
                ),
            ],
            outputs=[
                io.Image.Output(
                    "images", is_output_list=True,
                    tooltip="One IMAGE item per picture, [1,H,W,C], kept at its own original size; downstream nodes run once per item.",
                ),
                io.Mask.Output(
                    "masks", is_output_list=True,
                    tooltip="One MASK item per picture, [1,H,W]: alpha as 1 - alpha, all zero when the source has no alpha.",
                ),
                io.String.Output(
                    "names", is_output_list=True,
                    tooltip="File names in the same order, without folders; wire into Export Image's filename input to keep original names.",
                ),
                io.Int.Output(
                    "count",
                    tooltip="How many images were actually loaded.",
                ),
            ],
        )

    @classmethod
    def fingerprint_inputs(
        cls, folder="", image_load_cap=0, start_index=0, include_subfolders=False, **kwargs
    ):
        return stable_file_fingerprint(
            Path(str(folder or "")).expanduser(),
            {
                "folder": folder,
                "cap": int(image_load_cap),
                "start": int(start_index),
                "recursive": bool(include_subfolders),
                "listing": _folder_fingerprint(folder, include_subfolders),
            },
        )

    @classmethod
    def execute(cls, folder="", image_load_cap=0, start_index=0, include_subfolders=False):
        root = _resolve_folder(folder)
        paths = _list_images(root, bool(include_subfolders))
        if not paths:
            raise ValueError("QG_LoadImageList: no images found in '%s'." % root)

        total = len(paths)
        paths = paths[max(0, int(start_index)):]
        cap = int(image_load_cap)
        if cap > 0:
            paths = paths[:cap]
        if not paths:
            raise ValueError(
                "QG_LoadImageList: start_index %d left no images to load (folder has %d)."
                % (int(start_index), total)
            )

        images, masks, names = [], [], []
        progress = progress_bar(len(paths))
        for index, path in enumerate(paths):
            raise_if_interrupted()
            with Image.open(path) as opened:
                # Convert to RGBA while the file is open: palette PNGs can carry
                # transparency in info["transparency"] (P mode has no "A" band).
                source = ImageOps.exif_transpose(opened).convert("RGBA")
                rgb = np.asarray(source.convert("RGB"), dtype=np.float32) / 255.0
                alpha = np.asarray(source.getchannel("A"), dtype=np.float32) / 255.0
            images.append(torch.from_numpy(rgb)[None])
            masks.append((1.0 - torch.from_numpy(alpha))[None])
            names.append(path.name)
            advance_progress(progress, index + 1, len(paths))

        return io.NodeOutput(images, masks, names, int(len(images)))


NODE_CLASS_MAPPINGS = {"QG_LoadImageList": QGLoadImageList}
NODE_DISPLAY_NAME_MAPPINGS = {"QG_LoadImageList": "Load Image List"}

__all__ = ["NODE_CLASS_MAPPINGS", "NODE_DISPLAY_NAME_MAPPINGS"]
