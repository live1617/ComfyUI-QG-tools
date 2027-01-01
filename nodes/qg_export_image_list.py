# -*- coding: utf-8 -*-
"""QG_ExportImageList —— 整表导出图像列表：一次调用把整列图像按原名写成文件。

和 QG_ExportImage（普通节点，执行器把列表输出逐项展开、每张图调一次）互补：
本节点是 is_input_list，**一次调用**收到整张图像列表和文件名列表，单次执行里
把整表全部写出：

  * 混合尺寸无所谓：每帧独立编码，不拼张量
  * 同名自动 _001、_002，绝不覆盖已有文件（独占占位）
  * 命名方式可选：保持原名 / 前缀+原名 / 原名+后缀 / 编号命名
  * 文件名列表和图像数量对不上时，回退编号命名并在界面 text 里提示
  * 图像列表原样直通（列表输出）；另给出一路已写入路径的列表输出

编码、目录解析、模板展开、独占占位直接复用 QG_ExportImage 的同一套内部实现，
两边的命名规则 / 目录安全策略 / 预览缩略图口径保持一致。
"""

from __future__ import annotations

import os
import time
from datetime import datetime

import torch
from PIL import Image

import folder_paths
from comfy_api.latest import io

from .qg_export_image import (
    ALPHA_MODES,
    DEFAULT_PREFIX,
    FORMATS,
    FORMAT_EXT,
    PREVIEW_MAX_SIDE,
    _claim_name,
    _claim_named,
    _clean_name,
    _expand_template,
    _next_counter,
    _resolve_directory,
    _save_options,
    _to_pil,
    _unique_file,
)

# naming 下拉：保持原名 / 前缀+原名 / 原名+后缀 / 编号命名
NAMING_MODES = ["keep", "prefix", "suffix", "number"]


def _one(value, default):
    """is_input_list 节点把标量控件包成单元素列表，这里拆回标量。"""
    if isinstance(value, (list, tuple)):
        return value[0] if value else default
    return value if value is not None else default


def _flatten_frames(raw):
    """把 is_input_list 收到的 images 拆成 (frames, item_count)。

    frames 里每项是 (单帧张量, 顶层项序号)：4D 张量按批维拆成多帧（每帧 [H,W,C]），
    3D 当单帧；嵌套 list/tuple 递归展平；None 跳过。
    """
    frames = []

    def walk(value, item_index):
        if value is None:
            return
        if isinstance(value, torch.Tensor):
            if value.ndim == 4:
                for i in range(int(value.shape[0])):
                    frames.append((value[i], item_index))
            else:
                frames.append((value, item_index))
        elif isinstance(value, (list, tuple)):
            for item in value:
                walk(item, item_index)

    top = list(raw) if isinstance(raw, (list, tuple)) else [raw]
    for index, item in enumerate(top):
        walk(item, index)
    return frames, len(top)


def _collect_names(raw):
    """把 names 输入拆成扁平的名字字符串列表；None 跳过，空串保留（该帧回退编号）。"""
    out = []

    def walk(value):
        if value is None:
            return
        if isinstance(value, (list, tuple)):
            for item in value:
                walk(item)
        else:
            out.append(str(value))

    walk(raw)
    return out


def _assign_names(names_list, frames, item_count):
    """把名字分给每一帧，返回 (frame_names, mismatch)。

    优先逐帧对应（名字数 == 总帧数）；否则按顶层项对应（名字数 == 顶层项数，
    同一项拆出的多帧共用一个名字）；都对不上则全部留空并标记 mismatch=True。
    """
    total = len(frames)
    frame_names = [None] * total
    if not names_list:
        return frame_names, False
    if len(names_list) == total:
        return list(names_list), False
    if len(names_list) == item_count:
        for index, (_frame, item_index) in enumerate(frames):
            frame_names[index] = names_list[item_index]
        return frame_names, False
    return frame_names, True


def _resolve_directory_for_node(save_path, moment, total):
    """沿用 QG_ExportImage 的目录解析，把报错文案里的节点名换成 Export Image List。"""
    try:
        return _resolve_directory(save_path, moment, 1, total)
    except ValueError as exc:
        text = str(exc)
        if "[QG-tools] Export Image:" in text:
            text = text.replace("[QG-tools] Export Image:", "[QG-tools] Export Image List:", 1)
        raise ValueError(text) from None


class QGExportImageList(io.ComfyNode):
    CATEGORY = "QG-tools/Image"
    DESCRIPTION = (
        "Save a whole list of images in one call, each under its own original name. "
        "Wire Load Image List's images and names outputs straight into it: unlike Export "
        "Image, which ComfyUI runs once per image, this node receives the entire list at "
        "once, so mixed sizes, any count, and a names list that stays aligned all work in "
        "a single execution. Format, quality, chroma subsampling, alpha handling, save "
        "path and the filename_prefix template follow Export Image. Naming chooses "
        "between the original names (keep), the filename_prefix in front of the original "
        "name (prefix), the filename_prefix after it (suffix), or plain numbered names "
        "such as ComfyUI_00001_ (number). A name already taken gets _001, _002 instead "
        "of overwriting. When the names list does not match the images, numbered names "
        "are used instead and a note is shown. The image list also passes straight "
        "through as a list output, and the written paths come out as a second list "
        "output."
    )
    SEARCH_ALIASES = [
        "export image list",
        "save image list",
        "export list",
        "save list",
        "batch save",
        "keep original names",
        "export images as list",
        "导出图像列表",
        "列表导出",
        "整表导出",
        "批量保存",
        "原名保存",
        "按原名保存",
        "导出",
        "保存",
        "qg",
    ]

    @classmethod
    def define_schema(cls):
        return io.Schema(
            node_id="QG_ExportImageList",
            display_name="Export Image List",
            category=cls.CATEGORY,
            description=cls.DESCRIPTION,
            search_aliases=cls.SEARCH_ALIASES,
            is_input_list=True,
            inputs=[
                io.Image.Input(
                    "images",
                    tooltip="The image list to export, typically Load Image List's images output. Every item is written as one file; an item that carries a batch is split into one file per frame.",
                ),
                io.String.Input(
                    "names", optional=True, extra_dict={"forceInput": True},
                    tooltip="Optional list of file names, typically wired straight from Load Image List's names output. One name per image in the same order; directories and the source extension are stripped. Leave it unwired, or a count that does not match, to fall back to numbered names.",
                ),
                io.Combo.Input(
                    "format", options=FORMATS, default="JPEG",
                    tooltip="JPEG is lossy and the smallest; PNG is lossless and bulky; WEBP sits between the two and keeps transparency.",
                ),
                io.Int.Input(
                    "quality", default=90, min=1, max=100, step=1,
                    tooltip="Encoding quality, used by JPEG and WEBP only, since PNG is lossless and ignores it. 90 is the usual visually lossless setting; drop to 85 to save real space.",
                ),
                io.Combo.Input(
                    "subsampling", options=["4:4:4", "4:2:2", "4:2:0"], default="4:4:4",
                    tooltip="Chroma subsampling, JPEG only. 4:4:4 keeps every bit of colour detail; 4:2:2 saves around 15% and softens red and orange edges; 4:2:0 saves a little more.",
                ),
                io.Combo.Input(
                    "alpha_mode", options=ALPHA_MODES, default="on-white",
                    tooltip="What to do with a transparency channel on the input: composite onto white or black and save an opaque image, or keep the transparency as it is. Only PNG and WEBP support it, and choosing JPEG falls back to white.",
                ),
                io.Combo.Input(
                    "naming", options=NAMING_MODES, default="keep",
                    tooltip="How each file is named. keep = the original name from the names input; prefix = filename_prefix in front of the original name; suffix = filename_prefix after the original name; number = ignore the names and use prefix_00001_ counting like Export Image. A frame without a usable original name falls back to numbered naming.",
                ),
                io.String.Input(
                    "filename_prefix", default=DEFAULT_PREFIX,
                    tooltip="The prefix used by numbered names and as the added word in prefix / suffix naming. Same variables as Export Image: %date:yyyyMMdd% for the date, %time:HHmmss% for the time, %INDEX% for the position in this list, %BATCH% for the total, plus the native %width% %height% %year% %month% %day% %hour% %minute% %second% %batch_num%.",
                ),
                io.String.Input(
                    "save_path", optional=True, default="",
                    tooltip="Leave empty to write into ComfyUI's output folder. You can also give a subfolder name such as auto/2026, a full absolute path (D:\\pics\\today), a network share (\\\\NAS\\share\\pics), a path holding environment variables (%USERPROFILE%\\Desktop\\pics), or one starting with a tilde (~\\Desktop\\pics). System folders, drive roots and a bare drive letter such as D: are all refused.",
                ),
            ],
            outputs=[
                io.Image.Output(
                    "images", is_output_list=True,
                    tooltip="The same images that came in, passed straight through as a list unchanged, so this node can sit at the end of a chain while it saves a copy.",
                ),
                io.String.Output(
                    "files", is_output_list=True,
                    tooltip="Absolute paths of the files written, one per image, in the same order.",
                ),
            ],
            is_output_node=True,
        )

    @classmethod
    def execute(
        cls,
        images,
        names=None,
        format="JPEG",
        quality=90,
        subsampling="4:4:4",
        alpha_mode="on-white",
        naming="keep",
        filename_prefix=DEFAULT_PREFIX,
        save_path="",
    ):
        raw_frames, item_count = _flatten_frames(images)
        if not raw_frames:
            raise ValueError("[QG-tools] Export Image List: there is no image to save")
        total = len(raw_frames)

        naming_mode = str(_one(naming, "keep"))
        if naming_mode not in NAMING_MODES:
            raise ValueError(
                "[QG-tools] Export Image List: unknown naming mode %r; pick one of %s"
                % (naming_mode, ", ".join(NAMING_MODES))
            )

        format_value = str(_one(format, "JPEG"))
        image_format = format_value if format_value in FORMATS else "JPEG"
        extension = FORMAT_EXT[image_format]
        allow_alpha = image_format in ("PNG", "WEBP")
        quality_value = int(_one(quality, 90))
        subsampling_value = str(_one(subsampling, "4:4:4"))
        alpha_value = str(_one(alpha_mode, "on-white"))
        prefix_raw = str(_one(filename_prefix, DEFAULT_PREFIX) or DEFAULT_PREFIX)
        save_path_value = str(_one(save_path, "") or "")

        names_list = _collect_names(names)
        frame_names, mismatch = _assign_names(names_list, raw_frames, item_count)

        moment = datetime.now()
        directory, inside_output = _resolve_directory_for_node(save_path_value, moment, total)
        os.makedirs(directory, exist_ok=True)

        options = _save_options(image_format, quality_value, subsampling_value)
        output_root = os.path.abspath(folder_paths.get_output_directory())
        temp_root = os.path.abspath(folder_paths.get_temp_directory())

        previews = []
        written = []
        last_prefix = None
        counter = 1

        for index, (frame, _item_index) in enumerate(raw_frames, start=1):
            height, width = int(frame.shape[0]), int(frame.shape[1])
            picture = _to_pil(frame, alpha_value, allow_alpha)

            prefix = _clean_name(
                _expand_template(prefix_raw, moment, index, total, width, height, index - 1)
            )
            if not prefix:
                prefix = DEFAULT_PREFIX

            original = ""
            if naming_mode != "number":
                candidate = frame_names[index - 1]
                if candidate:
                    # 只留文件名本身：目录、盘符、源扩展名都丢掉；非法字符交给 _clean_name。
                    base = candidate.replace("\\", "/").rsplit("/", 1)[-1]
                    original = _clean_name(os.path.splitext(base)[0])

            stem = ""
            if original:
                if naming_mode == "keep":
                    stem = original
                elif naming_mode == "prefix":
                    stem = _clean_name("%s_%s" % (prefix, original))
                elif naming_mode == "suffix":
                    stem = _clean_name("%s_%s" % (original, prefix))

            if stem:
                out_name, target = _claim_named(directory, stem, extension)
            else:
                if prefix != last_prefix:
                    counter = _next_counter(directory, prefix)
                    last_prefix = prefix
                attempts = 0
                while True:
                    out_name = "%s_%05d_%s" % (prefix, counter, extension)
                    target = os.path.join(directory, out_name)
                    if _claim_name(target):
                        break
                    counter += 1
                    attempts += 1
                    if attempts > 99999:
                        raise OSError(
                            "[QG-tools] Export Image List: cannot find a free file name "
                            "for prefix %r in %s" % (prefix, directory)
                        )
                counter += 1

            try:
                picture.save(target, **options)
            except Exception:
                # 占位时建的空文件留着只会让下一次跳号；中途失败也不会留下半个图。
                try:
                    os.remove(target)
                except OSError:
                    pass
                raise
            written.append(target)

            if inside_output:
                relative = os.path.relpath(directory, output_root).replace("\\", "/")
                previews.append({
                    "filename": out_name,
                    "subfolder": "" if relative == "." else relative,
                    "type": "output",
                })
            else:
                # 自定义目录在 ComfyUI 的 /view 之外，另存一份缩略图供预览。
                os.makedirs(temp_root, exist_ok=True)
                file_stem = os.path.splitext(out_name)[0]
                preview_target = _unique_file(temp_root, "QG_export_list_" + file_stem, extension)
                thumbnail = picture.copy()
                thumbnail.thumbnail((PREVIEW_MAX_SIDE, PREVIEW_MAX_SIDE), Image.LANCZOS)
                thumbnail.save(preview_target, **options)
                previews.append({
                    "filename": os.path.basename(preview_target),
                    "subfolder": "",
                    "type": "temp",
                })

        text = ["\n".join(written)]
        if mismatch:
            text.append(
                "[QG-tools] Export Image List: the names input has %d entries for %d images, "
                "so numbered file names were used instead." % (len(names_list), total)
            )
        passthrough = [frame[None] for frame, _item_index in raw_frames]
        return io.NodeOutput(passthrough, written, ui={"images": previews, "text": text})

    @classmethod
    def fingerprint_inputs(cls, **kwargs):
        # 保存节点每次都该真的写盘，不能被输入未变时的缓存跳过
        return time.time()


NODE_CLASS_MAPPINGS = {"QG_ExportImageList": QGExportImageList}
NODE_DISPLAY_NAME_MAPPINGS = {"QG_ExportImageList": "Export Image List"}

__all__ = ["NODE_CLASS_MAPPINGS", "NODE_DISPLAY_NAME_MAPPINGS"]
