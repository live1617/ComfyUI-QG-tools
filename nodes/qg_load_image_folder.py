# -*- coding: utf-8 -*-
"""QG_LoadImageFolder —— 加载图像文件夹：把一个文件夹里的图片读成批次。

自写节点。功能形态按用户截图（KJNodes LoadImagesFromFolderKJ）实现：
手填文件夹绝对路径 + 宽高 + crop/pad/stretch 缩放 + 加载上限 + 起始编号 +
含子文件夹；输出 图像 / 遮罩 / 数量 / 图像路径。代码完全自己实现，零行复制。

约定（与项目一致）：全英文键、SEARCH_ALIASES、报错英文；只认常见图片扩展名；
拒绝 UNC 网络路径；用 stable 指纹让文件夹内容变化时重新执行。
"""

from __future__ import annotations

import hashlib
import os
from pathlib import Path

import numpy as np
import torch
from PIL import Image, ImageOps

from comfy_api.latest import io

from ._qg_execution_helpers import advance_progress, progress_bar, raise_if_interrupted
from ._qg_folder_browse import register_folder_browse_routes
from ._qg_transform_engine import stable_file_fingerprint

# The "Browse folder" buttons on the two folder-loading cards list folders
# through this route; it lives here because this module loads first.
register_folder_browse_routes()

_IMAGE_EXTS = (".jpg", ".jpeg", ".png", ".webp", ".tga", ".bmp")
_ASPECT_MODES = ("crop", "pad", "stretch")
_PAD_RGB = (32, 61, 80)  # 补边底色，与项目其它占位色一致


def _resolve_folder(folder: str) -> Path:
    text = str(folder or "").strip()
    if not text:
        raise ValueError("QG_LoadImageFolder: pick a folder first.")
    if text.replace("\\", "/").startswith("//"):
        raise ValueError("QG_LoadImageFolder: network (UNC) paths are not allowed.")
    path = Path(text).expanduser().resolve()
    if not path.is_dir():
        raise ValueError("QG_LoadImageFolder: folder '%s' does not exist." % path)
    return path


def _list_images(folder: Path, recursive: bool) -> list[Path]:
    found = []
    if recursive:
        for root, _, files in os.walk(folder):
            for name in files:
                if name.lower().endswith(_IMAGE_EXTS):
                    found.append(Path(root) / name)
    else:
        for name in os.listdir(folder):
            if name.lower().endswith(_IMAGE_EXTS):
                candidate = folder / name
                if candidate.is_file():
                    found.append(candidate)
    return sorted(found, key=lambda p: str(p).casefold())


def _fit(image: Image.Image, width: int, height: int, mode: str) -> Image.Image:
    """Resize to exactly (width, height). Own implementation, no upstream code."""
    if image.size == (width, height):
        return image
    if mode == "stretch":
        return image.resize((width, height), Image.Resampling.LANCZOS)

    src_w, src_h = image.size
    if mode == "crop":
        # Scale so the shorter side covers the target, then centre-crop.
        scale = max(width / src_w, height / src_h)
        new_w, new_h = max(1, round(src_w * scale)), max(1, round(src_h * scale))
        scaled = image.resize((new_w, new_h), Image.Resampling.LANCZOS)
        left, top = (new_w - width) // 2, (new_h - height) // 2
        return scaled.crop((left, top, left + width, top + height))

    # pad: fit inside, then centre on a neutral canvas (no colour sampling).
    scale = min(width / src_w, height / src_h)
    new_w, new_h = max(1, round(src_w * scale)), max(1, round(src_h * scale))
    scaled = image.resize((new_w, new_h), Image.Resampling.LANCZOS).convert("RGBA")
    canvas = Image.new("RGBA", (width, height), _PAD_RGB + (255,))
    canvas.paste(scaled, ((width - new_w) // 2, (height - new_h) // 2))
    return canvas


def _folder_fingerprint(folder: str, recursive: bool) -> str:
    h = hashlib.sha256()
    h.update(folder.encode("utf-8", "replace"))
    h.update(b"|recursive=" + str(bool(recursive)).encode("ascii"))
    try:
        paths = _list_images(_resolve_folder(folder), recursive)
    except Exception:
        paths = []
    for p in paths:
        try:
            st = p.stat()
            state = "%s:%d:%d" % (str(p).casefold(), st.st_mtime_ns, st.st_size)
        except OSError:
            state = "%s:missing" % str(p).casefold()
        h.update(state.encode("utf-8", "replace"))
    return h.hexdigest()


class QGLoadImageFolder(io.ComfyNode):
    CATEGORY = "QG-tools/Loop"
    DESCRIPTION = (
        "Load every image in a folder into an image batch. Images are resized to "
        "the requested width/height with crop, pad or stretch; the alpha channel "
        "becomes a mask (all zero when there is no alpha). Returns the batch, its "
        "mask, the number of frames and the list of source paths. Absolute paths "
        "are accepted; network (UNC) paths are refused."
    )
    SEARCH_ALIASES = [
        "load image folder", "folder images", "load folder", "image batch load",
        "batch from folder", "load images", "directory images",
        "加载图像文件夹", "加载文件夹", "文件夹图片", "批量加载", "目录图片", "qg",
    ]

    @classmethod
    def define_schema(cls):
        return io.Schema(
            node_id="QG_LoadImageFolder",
            display_name="Load Image Folder",
            category="QG-tools/Loop",
            description=cls.DESCRIPTION,
            search_aliases=cls.SEARCH_ALIASES,
            inputs=[
                io.String.Input(
                    "folder", default="",
                    tooltip="Absolute path to the folder. UNC network paths are refused.",
                ),
                io.Int.Input(
                    "width", default=1024, min=-1, max=8192, step=1,
                    tooltip="Target width. -1 together with height=-1 keeps each image's own size.",
                ),
                io.Int.Input(
                    "height", default=1024, min=-1, max=8192, step=1,
                    tooltip="Target height. -1 together with width=-1 keeps each image's own size.",
                ),
                io.Combo.Input(
                    "keep_aspect_ratio", options=list(_ASPECT_MODES), default="crop",
                    tooltip="crop: centre-crop to fill; pad: fit and centre on a neutral canvas; stretch: ignore aspect.",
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
                    "image",
                    tooltip="The loaded images as one batch, resized to width x height.",
                ),
                io.Mask.Output(
                    "mask",
                    tooltip="Alpha channel of each image; all zero when the source has no alpha.",
                ),
                io.Int.Output(
                    "count",
                    tooltip="How many images were actually loaded.",
                ),
                io.String.Output(
                    "image_path",
                    tooltip="Full paths of the loaded images, one per line, in batch order.",
                ),
            ],
        )

    @classmethod
    def fingerprint_inputs(
        cls, folder="", width=1024, height=1024, keep_aspect_ratio="crop",
        image_load_cap=0, start_index=0, include_subfolders=False, **kwargs
    ):
        return stable_file_fingerprint(
            Path(str(folder or "")).expanduser(),
            {
                "folder": folder,
                "width": int(width),
                "height": int(height),
                "aspect": str(keep_aspect_ratio),
                "cap": int(image_load_cap),
                "start": int(start_index),
                "recursive": bool(include_subfolders),
                "listing": _folder_fingerprint(folder, include_subfolders),
            },
        )

    @classmethod
    def execute(
        cls, folder="", width=1024, height=1024, keep_aspect_ratio="crop",
        image_load_cap=0, start_index=0, include_subfolders=False,
    ):
        root = _resolve_folder(folder)
        paths = _list_images(root, bool(include_subfolders))
        if not paths:
            raise ValueError(
                "QG_LoadImageFolder: no images found in '%s'." % root
            )

        paths = paths[max(0, int(start_index)):]
        cap = int(image_load_cap)
        if cap > 0:
            paths = paths[:cap]
        if not paths:
            raise ValueError(
                "QG_LoadImageFolder: start_index %d left no images to load (folder has %d)."
                % (int(start_index), len(_list_images(root, bool(include_subfolders))))
            )

        mode = str(keep_aspect_ratio)
        if mode not in _ASPECT_MODES:
            mode = "crop"
        # -1/-1 means "use the first image's own size for the whole batch".
        # Keeping each image's own size would make the tensors impossible to
        # concatenate into one batch. Anything else must be a positive size on
        # both axes: a single -1, a zero or a value below -1 would otherwise
        # make the image and mask tensors disagree (or allocate a negative
        # dimension), so fail early with a clear message instead.
        raw_w, raw_h = int(width), int(height)
        keep_size = raw_w == -1 and raw_h == -1
        if not keep_size and (raw_w < 1 or raw_h < 1):
            raise ValueError(
                "QG_LoadImageFolder: width and height must both be -1 to keep "
                "the source size, or both be at least 1; got width=%d and "
                "height=%d." % (raw_w, raw_h)
            )
        batch_w, batch_h = -1, -1

        images, masks = [], []
        progress = progress_bar(len(paths))
        for index, path in enumerate(paths):
            raise_if_interrupted()
            with Image.open(path) as opened:
                # Convert to RGBA while the file is open: palette PNGs can carry
                # transparency in info["transparency"] and would otherwise lose
                # it before the mask is built (P mode has no "A" band).
                source = ImageOps.exif_transpose(opened).convert("RGBA")
                if keep_size:
                    if batch_w < 0:
                        batch_w, batch_h = source.size
                    w, h = batch_w, batch_h
                else:
                    w, h = int(width), int(height)
                fitted = _fit(source, max(1, w), max(1, h), mode)
                rgb = fitted.convert("RGB")
                arr = np.asarray(rgb, dtype=np.float32) / 255.0
                images.append(torch.from_numpy(arr)[None])

                if "A" in fitted.getbands():
                    alpha = np.asarray(fitted.getchannel("A"), dtype=np.float32) / 255.0
                    mask = 1.0 - torch.from_numpy(alpha)
                else:
                    mask = torch.zeros((h, w), dtype=torch.float32)
                masks.append(mask[None])
            advance_progress(progress, index + 1, len(paths))

        return io.NodeOutput(
            torch.cat(images, dim=0),
            torch.cat(masks, dim=0),
            int(len(images)),
            "\n".join(str(p) for p in paths),
        )


NODE_CLASS_MAPPINGS = {"QG_LoadImageFolder": QGLoadImageFolder}
NODE_DISPLAY_NAME_MAPPINGS = {"QG_LoadImageFolder": "Load Image Folder"}

__all__ = ["NODE_CLASS_MAPPINGS", "NODE_DISPLAY_NAME_MAPPINGS"]
