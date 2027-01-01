# -*- coding: utf-8 -*-
"""QG 导出图像 — save an image batch as JPEG / PNG / WEBP, quality included.

Why this node exists
--------------------
ComfyUI's core ``SaveImage`` only writes PNG. The community save nodes
(KOOK's SaveJPGImage, 孤海's 保存图像JPG) both hard-code ``quality=90`` and
expect you to put a separate "compress" node upstream. That pattern does not
work: the compress node produces an IMAGE tensor, the save node re-encodes it,
and the final quality is decided by the *save* node, not by the compress node.
Tuning the upstream knob changes nothing but the damage.

So the quality knob lives here, at the moment of encoding:

  * ``format``      JPEG / PNG / WEBP
  * ``quality``     used by JPEG and WEBP, ignored by PNG (lossless)
  * ``subsampling`` 4:4:4 / 4:2:2 / 4:2:0, JPEG only
  * ``alpha_mode``  flatten onto white or black, or keep alpha (PNG / WEBP)
  * filename template (%date:..., %time:..., %INDEX%, %BATCH%) and save_path

The incoming image batch is also passed straight through an output slot
unchanged (no re-encode), so the node can sit in the middle of a chain and keep
sending the original images downstream while saving a copy.

The filename follows ComfyUI's own convention exactly -- ``ComfyUI_00001_.png`` --
so exports and native saves can share one folder without stepping on each other.

Only core modules are used (torch / numpy / PIL / folder_paths) -- no new
dependency. Everything happens locally, inside the process.
"""

import os
import re
import time
from datetime import datetime

import numpy as np
import torch
from PIL import Image

import folder_paths
from comfy_api.latest import io

from ._qg_combo_legacy import coerce

FORMATS = ["JPEG", "PNG", "WEBP"]
FORMAT_EXT = {"JPEG": ".jpg", "PNG": ".png", "WEBP": ".webp"}

SUBSAMPLING = {
    "4:4:4": 0,
    "4:2:2": 1,
    "4:2:0": 2,
}

ALPHA_MODES = ["on-white", "on-black", "keep-alpha"]

# 与 ComfyUI 原生 SaveImage 的默认文件名前缀一致（nodes.py: filename_prefix default "ComfyUI"）
DEFAULT_PREFIX = "ComfyUI"

# 自定义目录的预览缩略图最长边；按节点上能看清内容为准，不存整图
PREVIEW_MAX_SIDE = 1600

# 拒绝写入的系统位置（都是小写、带前后反斜杠的比较片段）
_BLOCKED_PARTS = (
    "\\windows\\",
    "\\system32\\",
    "\\syswow64\\",
    "\\winsxs\\",
    "\\program files",
    "\\programdata\\",
    "\\appdata\\",
)

_DATE_RE = re.compile(r"%date:([^%]+)%")
_TIME_RE = re.compile(r"%time:([^%]+)%")

# 长的放前面，避免 yy 吃掉 yyyy、MM 被当成 mm
_DATE_TOKENS = (
    ("yyyy", "%Y"),
    ("yy", "%y"),
    ("MM", "%m"),
    ("dd", "%d"),
    ("HH", "%H"),
    ("hh", "%I"),
    ("mm", "%M"),
    ("ss", "%S"),
)


def _format_pattern(pattern, moment):
    """把 yyyy / MM / dd 之类的写法换成数字，未识别的字符原样保留。"""
    slots = []
    out = pattern
    for index, (token, spec) in enumerate(_DATE_TOKENS):
        if token in out:
            holder = "\x01%d\x01" % index
            slots.append((holder, moment.strftime(spec)))
            out = out.replace(token, holder)
    for holder, value in slots:
        out = out.replace(holder, value)
    return out


def _expand_template(text, moment, index, total, width=0, height=0, batch_number=0):
    """展开 %date:...% / %time:...% / %INDEX% / %BATCH%，以及原生的单 token 变量。

    原生 SaveImage 认的是 %width% / %height% / %year% / %month% / %day% /
    %hour% / %minute% / %second% / %batch_num%，这里一并支持：两套写法可以混用，
    不用记哪个节点用哪套。%batch_num% 与原生一致，从 0 起。
    """
    text = _DATE_RE.sub(lambda m: _format_pattern(m.group(1), moment), text)
    text = _TIME_RE.sub(lambda m: _format_pattern(m.group(1), moment), text)
    text = text.replace("%INDEX%", str(index))
    text = text.replace("%BATCH%", str(total))
    text = text.replace("%width%", str(width))
    text = text.replace("%height%", str(height))
    text = text.replace("%year%", moment.strftime("%Y"))
    text = text.replace("%month%", moment.strftime("%m"))
    text = text.replace("%day%", moment.strftime("%d"))
    text = text.replace("%hour%", moment.strftime("%H"))
    text = text.replace("%minute%", moment.strftime("%M"))
    text = text.replace("%second%", moment.strftime("%S"))
    text = text.replace("%batch_num%", str(batch_number))
    return text


def _clean_name(part):
    """去掉文件名/目录名里的非法字符，挡掉路径穿越。"""
    invalid = '<>:"/\\|?*'
    cleaned = "".join("_" if ch in invalid or ord(ch) < 32 else ch for ch in part)
    cleaned = cleaned.strip().rstrip(". ")
    return cleaned[:120]


def _guard_directory(path):
    """拒绝写入系统目录和盘符根目录。"""
    absolute = os.path.abspath(path)
    lowered = absolute.lower().rstrip("\\/")
    if not lowered or os.path.dirname(lowered) == lowered or len(lowered) <= 3:
        raise ValueError("[QG-tools] Export Image: refusing to write to a drive root: %s" % absolute)
    probe = lowered + "\\"
    for part in _BLOCKED_PARTS:
        if part in probe:
            raise ValueError(
                "[QG-tools] Export Image: refusing to write into a system directory: %s; pick an ordinary folder instead" % absolute
            )
    return absolute


def _resolve_directory(save_path, moment, index, total):
    """空 -> output；相对 -> output 下；绝对 -> 按原样（过一遍安全检查）。"""
    template = (save_path or "").strip()
    if template:
        template = _expand_template(template, moment, index, total)
    if not template:
        return os.path.abspath(folder_paths.get_output_directory()), True

    # 支持 %USERPROFILE% 这类环境变量和 ~；变量不存在时 expandvars 会原样留下 %XXX%
    # 只认「像变量名」的残留（字母/下划线开头），免得把 100%完成% 这种目录名当成变量
    expanded = os.path.expandvars(os.path.expanduser(template))
    leftover = re.search(r"%[A-Za-z_][A-Za-z0-9_()]*%", expanded)
    if leftover:
        raise ValueError(
            "[QG-tools] Export Image: environment variable not found: %s; write a full path, or use a ~ path into your user folder"
            % leftover.group(0)
        )

    # "D:" 是盘符相对路径，"D:foo" 更是语义混乱 —— 拦住，别让它静默落进 output
    if re.fullmatch(r"[A-Za-z]:", expanded):
        raise ValueError(
            "[QG-tools] Export Image: %r is only a drive letter; write a full path such as %s\\output"
            % (expanded, expanded.upper())
        )
    if re.match(r"^[A-Za-z]:[^\\/]", expanded):
        raise ValueError(
            "[QG-tools] Export Image: %r is missing a separator; write %s\\..."
            % (expanded, expanded[:2].upper())
        )

    if os.path.isabs(expanded):
        return _guard_directory(expanded), False

    base = os.path.abspath(folder_paths.get_output_directory())
    target = os.path.abspath(os.path.join(base, expanded))
    if os.path.commonpath([base, target]) != base:
        raise ValueError(
            "[QG-tools] Export Image: a relative path cannot escape the output folder (%s)" % template
        )
    return target, True


def _unique_file(directory, stem, extension):
    candidate = os.path.join(directory, stem + extension)
    counter = 1
    while os.path.exists(candidate):
        candidate = os.path.join(directory, "%s_%d%s" % (stem, counter, extension))
        counter += 1
    return candidate


def _next_counter(directory, prefix):
    """下一个可用序号 —— 直接借原生 `get_save_image_path` 的口径。

    原生保存出来是 `ComfyUI_00001_.png`：它扫描目录里以 `prefix_` 开头、
    紧跟 5 位数字再跟 `_` 的文件，取最大值 +1。这里照搬，才能和原生 SaveImage
    往同一个目录存时互相避让，而不是各写各的、一会儿覆盖一会儿重名。
    这个函数返回的 counter 已经是「下一个可用」，不用再加 1。
    """
    try:
        _folder, _name, counter, _sub, _prefix = folder_paths.get_save_image_path(
            prefix, directory, 0, 0
        )
    except Exception:
        # 目录不可读（权限、网络盘断开）时退回 1，让真正的写盘去报那个更明确的错
        return 1
    return counter


def _claim_name(path):
    """独占创建一个空文件，返回 False 表示这个名字已经被占了。

    计数器只是「猜」下一个空号：两个 prompt 并发时都会猜到同一个数字，
    而 ``_next_counter`` 在目录读不到时会退回 1 —— 那会直接盖掉用户已有的
    ``xxx_00001_``。写之前先原子地占位，撞上就往后挪。
    """
    try:
        handle = os.open(path, os.O_CREAT | os.O_EXCL | os.O_WRONLY)
    except FileExistsError:
        return False
    os.close(handle)
    return True


def _claim_named(directory, stem, extension):
    """按给定主文件名独占占位：先试原名，被占就依次 _001、_002…，绝不覆盖。"""
    candidate = os.path.join(directory, stem + extension)
    if _claim_name(candidate):
        return os.path.basename(candidate), candidate
    number = 1
    while number <= 99999:
        name = "%s_%03d%s" % (stem, number, extension)
        candidate = os.path.join(directory, name)
        if _claim_name(candidate):
            return name, candidate
        number += 1
    raise OSError(
        "[QG-tools] cannot find a free file name for %r in %s" % (stem, directory)
    )


def _to_pil(image, alpha_mode, allow_alpha):
    """把一张 [H,W,C] 的 0-1 张量变成 PIL 图像，按需处理透明通道。"""
    array = image.detach().to(device="cpu").float().numpy()
    array = np.clip(np.rint(array * 255.0), 0, 255).astype(np.uint8)

    alpha = None
    if array.ndim == 2:
        rgb = np.stack([array] * 3, axis=-1)
    elif array.shape[-1] == 1:
        rgb = np.repeat(array, 3, axis=-1)
    elif array.shape[-1] == 2:
        rgb = np.repeat(array[..., :1], 3, axis=-1)
        alpha = array[..., 1]
    elif array.shape[-1] == 3:
        rgb = array
    else:
        rgb = array[..., :3]
        alpha = array[..., 3]

    canvas = Image.fromarray(rgb, "RGB")
    if alpha is None:
        return canvas

    mask = Image.fromarray(alpha, "L")
    if alpha_mode == ALPHA_MODES[2] and allow_alpha:
        canvas.putalpha(mask)
        return canvas

    # 只有明确选 "on-black" 才用黑；JPEG 收到 "keep-alpha" 时退化成白底
    fill = (0, 0, 0) if alpha_mode == ALPHA_MODES[1] else (255, 255, 255)
    backdrop = Image.new("RGB", canvas.size, fill)
    backdrop.paste(canvas, mask=mask)
    return backdrop


def _save_options(image_format, quality, subsampling):
    if image_format == "JPEG":
        return {
            "format": "JPEG",
            "quality": int(quality),
            "optimize": True,
            "subsampling": SUBSAMPLING.get(subsampling, 0),
        }
    if image_format == "PNG":
        # PNG 无损，quality 与 subsampling 都不参与；4 与 ComfyUI 原生 SaveImage 同档
        return {"format": "PNG", "compress_level": 4}
    return {"format": "WEBP", "quality": int(quality), "method": 2}


# V1 @combo_legacy("QG_ExportImage")：format/subsampling/alpha_mode 有中文遗留值需 coerce。
# V3 去装饰器，execute 开头 coerce，与 V1 等价。
class QGExportImage(io.ComfyNode):
    CATEGORY = "QG-tools/Image"
    DESCRIPTION = (
        "Save an image batch as JPEG, PNG or WEBP, with the quality knob in the "
        "place where it actually decides the file size: the encoder. JPEG exposes "
        "quality and chroma subsampling, PNG stays lossless, WEBP takes quality "
        "and keeps alpha. Transparent inputs can be flattened onto white or black "
        "instead of turning into dark fringes. File naming matches ComfyUI's own "
        "SaveImage (ComfyUI_00001_.png), and the prefix accepts %date:yyyyMMdd% / "
        "%time:HHmmss% templates plus %INDEX% / %BATCH%. The incoming image batch "
        "also leaves through a passthrough output unchanged, so the node can sit "
        "in the middle of a chain. The optional filename input takes one name per "
        "image: wire the names output of Load Image List into it and each saved "
        "file keeps its original name (with the chosen format's extension); a name "
        "already taken gets _001, _002 instead of overwriting."
    )
    SEARCH_ALIASES = [
        "save",
        "export",
        "save image",
        "jpg",
        "jpeg",
        "png",
        "webp",
        "quality",
        "compress",
        "导出",
        "保存",
        "保存图像",
        "压缩",
        "画质",
    ]

    @classmethod
    def validate_inputs(cls, subsampling=None, alpha_mode=None, filename=None):
        # 两个下拉中文遗留值在 LEGACY 表；具名跳过列表校验，值由 execute coerce 换回。
        return True

    @classmethod
    def define_schema(cls):
        # OUTPUT_NODE + 一路直通输出：images 原样送出（不重新编码），方便夹在流程中间。
        return io.Schema(
            node_id="QG_ExportImage",
            display_name="Export Image",
            category="QG-tools/Image",
            description=cls.DESCRIPTION,
            search_aliases=cls.SEARCH_ALIASES,
            inputs=[
                io.Image.Input("images", extra_dict={"forceInput": True},
                    tooltip="The images to export. Every frame in a batch is written out as its own file."),
                io.Combo.Input("format", options=FORMATS, default="JPEG",
                    tooltip="JPEG is lossy and the smallest; PNG is lossless and bulky; WEBP sits between the two and keeps transparency."),
                io.Int.Input("quality", default=90, min=1, max=100, step=1,
                    tooltip="Encoding quality, used by JPEG and WEBP only, since PNG is lossless and ignores it. 90 is the usual visually lossless setting; drop to 85 to save real space, and below that the loss starts to show."),
                io.Combo.Input("subsampling", options=list(SUBSAMPLING.keys()), default="4:4:4",
                    tooltip="Chroma subsampling, JPEG only. 4:4:4 keeps every bit of colour detail; 4:2:2 saves around 15% and softens red and orange edges; 4:2:0 saves a little more and only shows when you view at half size."),
                io.Combo.Input("alpha_mode", options=ALPHA_MODES, default="on-white",
                    tooltip="What to do with a transparency channel on the input: composite onto white or black and save an opaque image, or keep the transparency as it is. Only PNG and WEBP support it, and choosing JPEG falls back to white."),
                io.String.Input("filename_prefix", default=DEFAULT_PREFIX,
                    tooltip="Filename prefix -- the name only, no directory. Naming matches ComfyUI's own Save Image node exactly: the output looks like ComfyUI_00001_.png, a five digit counter that skips numbers already taken in the folder. Variables: %date:yyyyMMdd% for the date, %time:HHmmss% for the time, %INDEX% for the position in the batch, %BATCH% for the batch size; the native set %width% %height% %year% %month% %day% %hour% %minute% %second% %batch_num% works too."),
                io.String.Input("save_path", optional=True, default="",
                    tooltip="Leave empty to write into ComfyUI's output folder. You can also give a subfolder name such as auto/2026, a full absolute path (D:\\pics\\today), a network share (\\\\NAS\\share\\pics), a path holding environment variables (%USERPROFILE%\\Desktop\\pics), or one starting with a tilde (~\\Desktop\\pics). System folders, drive roots and a bare drive letter such as D: are all refused."),
                # 可选文件名输入：只做连线口。接 Load Image List 的 names（list）后
                # 执行器会按张展开本节点，每次调用拿到一个文件名；不接线时保持原编号命名。
                io.String.Input("filename", optional=True, extra_dict={"forceInput": True},
                    tooltip="Optional. One file name per image, typically wired from Load Image List's names output: the file is saved under that name (extension follows the chosen format) and a taken name gets _001, _002 instead of being overwritten. Directories and the source extension are stripped. Unwired, filename_prefix and the usual counter naming are used."),
            ],
            outputs=[
                io.Image.Output("images",
                    tooltip="The same image batch that came in, passed straight through unchanged, so this node can sit in the middle of a chain while it saves a copy."),
            ],
            is_output_node=True,
        )

    @classmethod
    def execute(
        cls,
        images,
        format="JPEG",
        quality=90,
        subsampling="4:4:4",
        alpha_mode="on-white",
        filename_prefix=DEFAULT_PREFIX,
        save_path="",
        filename=None,
    ):
        # V1 装饰器 coerce 三个下拉值，V3 显式保留。
        format = coerce("QG_ExportImage", "format", format)
        subsampling = coerce("QG_ExportImage", "subsampling", subsampling)
        alpha_mode = coerce("QG_ExportImage", "alpha_mode", alpha_mode)
        if isinstance(images, torch.Tensor):
            batch = [images[i] for i in range(images.shape[0])] if images.ndim == 4 else [images]
        elif isinstance(images, (list, tuple)):
            batch = [item for item in images if item is not None]
        else:
            raise ValueError("[QG-tools] Export Image: images must be an IMAGE batch or a list of images")

        if not batch:
            raise ValueError("[QG-tools] Export Image: there is no image to save")

        image_format = format if format in FORMATS else "JPEG"
        extension = FORMAT_EXT[image_format]
        allow_alpha = image_format in ("PNG", "WEBP")
        moment = datetime.now()
        total = len(batch)

        directory, inside_output = _resolve_directory(save_path, moment, 1, total)
        os.makedirs(directory, exist_ok=True)

        previews = []
        written = []
        options = _save_options(image_format, quality, subsampling)
        output_root = os.path.abspath(folder_paths.get_output_directory())
        temp_root = os.path.abspath(folder_paths.get_temp_directory())

        # 同一批里前缀多半不变，不必每帧都去扫一遍目录；换了前缀才重算
        last_prefix = None
        counter = 1

        wanted = str(filename or "").strip()
        if wanted and total != 1:
            raise ValueError(
                "[QG-tools] Export Image: the filename input takes one name per image, "
                "but this call got %d images. Wire Load Image List's names output to it "
                "(ComfyUI then runs this node once per image), or leave filename unwired "
                "to use filename_prefix naming." % total
            )

        for index, image in enumerate(batch, start=1):
            height, width = int(image.shape[0]), int(image.shape[1])
            picture = _to_pil(image, alpha_mode, allow_alpha)

            stem = ""
            if wanted:
                # 只留文件名本身：目录、盘符、源扩展名都丢掉；非法字符交给 _clean_name。
                base = wanted.replace("\\", "/").rsplit("/", 1)[-1]
                stem = _clean_name(os.path.splitext(base)[0])

            if stem:
                out_name, target = _claim_named(directory, stem, extension)
            else:
                raw_prefix = filename_prefix or DEFAULT_PREFIX
                prefix = _clean_name(
                    _expand_template(raw_prefix, moment, index, total, width, height, index - 1)
                )
                if not prefix:
                    prefix = DEFAULT_PREFIX

                if prefix != last_prefix:
                    counter = _next_counter(directory, prefix)
                    last_prefix = prefix

                # 与原生 SaveImage 完全同形：prefix_00001_.png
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
                            "[QG-tools] cannot find a free file name for prefix %r in %s"
                            % (prefix, directory)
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
                # 存整图会让大图耗时翻倍、磁盘也翻倍，节点上本来也只看得到缩略图。
                os.makedirs(temp_root, exist_ok=True)
                stem = os.path.splitext(out_name)[0]
                preview_target = _unique_file(temp_root, "QG_export_" + stem, extension)
                thumbnail = picture.copy()
                thumbnail.thumbnail((PREVIEW_MAX_SIDE, PREVIEW_MAX_SIDE), Image.LANCZOS)
                thumbnail.save(preview_target, **options)
                previews.append({
                    "filename": os.path.basename(preview_target),
                    "subfolder": "",
                    "type": "temp",
                })

        # V1 {"ui":..., "result":()} → V3 io.NodeOutput(images, ui=...)：
        # 输入批次原样直通，同时把落盘回执交给前端。
        return io.NodeOutput(images, ui={
            "images": previews,
            "text": ["\n".join(written)],
        })

    @classmethod
    def fingerprint_inputs(cls, **kwargs):
        # 保存节点每次都该真的写盘，不能被输入未变时的缓存跳过
        return time.time()


NODE_CLASS_MAPPINGS = {"QG_ExportImage": QGExportImage}
NODE_DISPLAY_NAME_MAPPINGS = {"QG_ExportImage": "Export Image"}

__all__ = ["NODE_CLASS_MAPPINGS", "NODE_DISPLAY_NAME_MAPPINGS"]
