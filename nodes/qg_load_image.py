# -*- coding: utf-8 -*-
"""QG_LoadImage — load a picture from ComfyUI's input folder, mask included.

Core's Load Image hands every frame back as three RGB channels, so a
see-through pixel arrives with whatever colour was stored underneath it:
black for most cutouts, sometimes a green screen. Composite that over
anything and the halo shows. Its mask is also a 64 x 64 zero block when the
file has no alpha at all, which matches neither the picture nor any other
node's expectation.

Two outputs: the picture and the mask. Everything else (width, height, frame
count, file name) is already written under the picture in the panel, so it
does not take a slot.

A mask painted in the editor is stored the way Goohai's editor stores it: two
PNGs in ``input/clipspace``, one holding the picture untouched, one holding
the picture with the mask in its alpha channel. Reading pairs them back up, so
the alpha of the mask never leaks into IMAGE -- the picture comes out exactly
as it went in, and only MASK carries the mask.

保留透明通道 (keep alpha): off, a see-through pixel is composited over white,
which is what every viewer shows; on, the frame keeps four channels.

输出带色图 (tinted): paint the chosen colour over the masked area at the
chosen strength and hand that back as IMAGE -- the same thing Goohai's
"github colours" switch does, except it is off by default and the clean
picture stays available by turning it off.
"""

from __future__ import annotations

import json
import math
import re
from pathlib import Path

import numpy as np
import torch

from comfy_api.latest import io

from ._qg_combo_legacy import coerce
from ._qg_media_helpers import (
    list_input_images,
    list_output_images,
    load_image_frames,
    resolve_input_path,
)
from ._qg_transform_engine import stable_file_fingerprint

# The image dropdown carries both folders. Output entries keep the `` [output]``
# annotation core's own "Load Image (from Outputs)" node uses, so the same
# value works in a saved workflow and the /view route serves the right folder.
def _image_options() -> list[str]:
    values = list_input_images() + list_output_images()
    seen: set[str] = set()
    options: list[str] = []
    for value in values:
        if value not in seen:
            seen.add(value)
            options.append(value)
    return options or [""]

# What our mask editor writes, next to ComfyUI's own clipspace files. Both
# names carry the same 13-digit stamp, which is what pairs them:
#   qg-src-<stamp>.png                the picture, untouched (kept for alpha)
#   qg-painted-<stem>-<stamp>.png     the picture with the mask in its alpha
PAINTED_NAME = re.compile(
    r"^qg-painted-(?P<stem>.+)-(?P<stamp>\d{13})\.png$", re.IGNORECASE
)

# The same nine colours the mask editor offers, so a tint picked there and a
# tint picked here mean the same thing.
TINT_COLORS = {
    "white": (255, 255, 255),
    "red": (255, 48, 48),
    "orange": (255, 140, 32),
    "yellow": (255, 229, 46),
    "green": (40, 214, 111),
    "cyan": (36, 217, 209),
    "blue": (52, 124, 255),
    "purple": (176, 76, 255),
    "gray": (128, 128, 128),
}


def _finite_float(value, default: float) -> float:
    """把 widget / 老存档 / /prompt 里的值收敛成有限浮点。

    tint_alpha 名义上是 0..100 的整数，但值可能来自未认证的 /prompt 或老
    存档：NaN / Inf / 字符串 / None 都可能进来。``max(nan, 0)`` 在 Python 里
    仍返回 nan（nan 与任何数比较都为 False），会顺着混色扩散成整张 NaN 图，
    所以先判有限再夹取，异常值一律用默认值。
    """
    try:
        number = float(value)
    except (TypeError, ValueError, OverflowError):
        return default
    return number if math.isfinite(number) else default


def parse_crop(crop, image) -> list[float] | None:
    """Decode the crop widget into a normalised ``[x, y, w, h]`` rectangle.

    The panel stores the rectangle as a fraction of the picture, together with
    the image value it was drawn on. Tying the two together matters: a saved
    workflow may load the node with a different picture, and reusing a crop
    meant for another image would silently chop the wrong region. When the
    name does not match, the crop is ignored and the full picture is returned.

    Everything here is defensive -- the value comes from a saved workflow or
    the unauthenticated /prompt route. Any malformed or out-of-shape value
    means "no crop" rather than an exception that breaks the whole node.
    """
    if not crop:
        return None
    try:
        data = json.loads(crop) if isinstance(crop, str) else crop
    except (ValueError, TypeError):
        return None
    if not isinstance(data, dict):
        return None
    if str(data.get("image", "")) != str(image):
        return None
    rect = data.get("rect")
    if not isinstance(rect, (list, tuple)) or len(rect) != 4:
        return None
    try:
        values = [float(item) for item in rect]
    except (ValueError, TypeError):
        return None
    if not all(math.isfinite(value) for value in values):
        return None
    return values


def crop_bounds(rect, width: int, height: int) -> tuple[int, int, int, int] | None:
    """Turn a normalised rectangle into pixel bounds, clamped to the picture.

    ``[x, y, w, h]`` are fractions of the picture. Both the left/top and the
    right/bottom edges are clamped so the box always stays inside the frame and
    is never smaller than one pixel -- an empty slice would make downstream
    nodes receive a zero-sized image. A degenerate rectangle (no width or no
    height) is refused outright rather than returning a one-pixel sliver.
    """
    if width <= 0 or height <= 0:
        return None
    x, y, rw, rh = rect
    if rw <= 0 or rh <= 0:
        return None

    # Clamp each edge to 0..1 in float space *before* multiplying by the
    # picture size: a huge finite value (1e308) would overflow the product to
    # inf and math.floor(inf) raises OverflowError, breaking the node instead
    # of falling back to a clamped box. Clamping first is numerically the same
    # as the old min/max for every in-range or moderately out-of-range value.
    def _unit(value: float) -> float:
        return min(1.0, max(0.0, value))

    x0, y0 = _unit(x), _unit(y)
    x1, y1 = _unit(x + rw), _unit(y + rh)
    left = min(width - 1, max(0, int(math.floor(x0 * width + 0.5))))
    top = min(height - 1, max(0, int(math.floor(y0 * height + 0.5))))
    right = min(width, max(left + 1, int(math.floor(x1 * width + 0.5))))
    bottom = min(height, max(top + 1, int(math.floor(y1 * height + 0.5))))
    return left, top, right, bottom


def _paired_source(path: Path) -> Path | None:
    """The untouched copy that goes with a painted file, if it is still there."""
    match = PAINTED_NAME.match(path.name)
    if not match:
        return None
    candidate = path.parent / f"qg-src-{match['stamp']}.png"
    return candidate if candidate.is_file() else None


def _pair_frame(source_frames, index, want_shape):
    """The untouched frame that goes with painted frame ``index``, as
    (RGB, alpha), or None when there is nothing usable.

    A copy with fewer frames than the painted file repeats its last frame,
    which is what the old code did and what a still picture needs. A copy of
    a different size is refused rather than stretched: the mask would land
    away from the pixels it was painted on.
    """
    if not source_frames:
        return None
    frame = np.asarray(
        source_frames[min(index, len(source_frames) - 1)], dtype=np.float32
    ) / 255.0
    if frame.shape[:2] != tuple(want_shape):
        return None
    return frame[..., :3], frame[..., 3]


def _has_baked_colour(colour, clean, mask):
    """Did the editor burn colours into the painted file?

    Mask editor 3.0 saves every stroke's colour into the painted PNG's RGB
    (the same trick Goohai's "colour overlay" uses), so IMAGE can hand that
    back directly and keep all the colours. Files written by older versions
    keep the picture untouched in RGB -- for those we still mix the single
    tint, which is why this check exists at all.

    Compared only inside the mask: outside it both pictures are the same
    photo, and any difference there is codec rounding, not colour.
    """
    inside = mask > 0.5
    if not bool(inside.any()):
        return False
    diff = float(np.abs(colour[inside] - clean[inside]).mean())
    return diff > 0.02      # ~5/255; a 50% tint of any palette colour is far above


# V1 @combo_legacy("QG_LoadImage")：tint_color 中文遗留值需 coerce。
# V3 去装饰器，execute 开头 coerce，与 V1 等价。
class QGLoadImage(io.ComfyNode):
    CATEGORY = "QG-tools/Image"
    DESCRIPTION = (
        "Load an image from ComfyUI's input folder and get two things out: "
        "the picture and its mask. A mask painted in the editor is kept beside "
        "the picture and read back through the alpha channel, so the picture "
        "output stays exactly as it was. Turn on the tinted output to hand "
        "back the picture with the mask area painted in a colour. The picture "
        "panel can also crop the picture to a chosen region; both outputs are "
        "cropped together."
    )
    SEARCH_ALIASES = [
        "load image", "open image", "import image", "upload image", "image input",
        "rgba", "alpha", "transparent png", "cutout", "mask", "mask editor",
        "tinted", "mask colour", "加载图像", "上传图像", "透明", "抠图",
        "遮罩", "遮罩编辑", "带色", "遮罩颜色", "qg",
    ]

    @classmethod
    def define_schema(cls):
        return io.Schema(
            node_id="QG_LoadImage",
            display_name="Load Image",
            category="QG-tools/Image",
            description=cls.DESCRIPTION,
            search_aliases=cls.SEARCH_ALIASES,
            inputs=[
                # 文件下拉同时列出 input 与 output：output 项带 " [output]" 注解，
                # 与 ComfyUI 自带 LoadImageOutput 的值格式一致。上传仍落在 input。
                # 不设 remote：原生 remote 会劫持整个控件并强制刷新后选第一张，
                # 与本节点「沿用当前选择、刷新只补列表」的口径冲突；刷新按钮由
                # 我们自己的面板提供（见 web/load_image/index.js）。
                io.Combo.Input("image", options=_image_options(),
                    upload=io.UploadType.image, image_folder=io.FolderType.input,
                    tooltip="Choose or upload an image, or pick a generated image "
                            "from ComfyUI's output folder. Use the refresh button "
                            "beside Upload to pick up new output images."),
                io.Boolean.Input("keep_alpha", optional=True, default=False,
                    extra_dict={"label_on": "on", "label_off": "off"},
                    tooltip="Off: a see-through pixel is composited over white, "
                            "which is what a picture viewer shows. On: the frame "
                            "keeps four channels and the transparency is handed "
                            "on as it is."),
                io.Boolean.Input("tint_output", optional=True, default=False,
                    extra_dict={"label_on": "on", "label_off": "off"},
                    tooltip="Off: the picture comes out clean, the mask only on "
                            "the mask output. On: hand back the colours painted "
                            "in the mask editor -- every brush stroke keeps its "
                            "own colour, and the strength is the editor's "
                            "opacity slider. Files saved by older versions (no "
                            "colour baked in) fall back to the single colour "
                            "below."),
                io.Combo.Input("tint_color", optional=True, options=list(TINT_COLORS),
                    default="green",
                    tooltip="The colour the mask is painted with when the "
                            "tinted output is on. The mask editor writes its "
                            "own choice back here when it saves."),
                io.Int.Input("tint_alpha", optional=True, default=50, min=0, max=100, step=5,
                    tooltip="How much of the colour is mixed in, in percent. "
                            "50 keeps the picture readable underneath."),
                # 裁剪框存这里：{"image": <选中的图>, "rect": [x, y, w, h]}，比例 0~1。
                # 面板画框后写回；换图时 image 对不上就不裁。前端藏起这个控件，
                # 但它照常进 widgets_values / prompt，所以存档和 API 都能还原裁剪。
                io.String.Input("crop", optional=True, default="", socketless=True,
                    advanced=True,
                    tooltip="Crop rectangle drawn on the picture panel, stored as "
                            "JSON: the image value it belongs to and a normalised "
                            "[x, y, w, h] box. Both outputs are cropped together."),
            ],
            outputs=[
                io.Image.Output("IMAGE", tooltip="The picture. A painted mask never shows up here unless the tinted output is turned on."),
                io.Mask.Output("MASK", tooltip="1 where the mask is painted, 0 where it is not; always the picture's own size, never a 64 x 64 stand-in."),
            ],
        )

    @classmethod
    def execute(cls, image, keep_alpha=False, tint_output=False,
                tint_color="green", tint_alpha=50, crop=""):
        # V1 装饰器 coerce tint_color（中文遗留值 → 英文），V3 显式保留。
        tint_color = coerce("QG_LoadImage", "tint_color", tint_color)
        path = resolve_input_path(image)
        frames = load_image_frames(path)

        # 裁剪框必须绑在选中的那张图上：换图后 crop 里的 image 对不上，
        # 就当没裁过，绝不对新图套旧框。尺寸不一致的多帧图在 load_image_frames
        # 里已经被拒了，所以所有帧共用一组像素边界。
        rect = parse_crop(crop, image)
        # frames 是 PIL Image，size 是 (宽, 高)；后续逐帧转 numpy 后坐标系一致。
        img_w, img_h = frames[0].size
        bounds = crop_bounds(rect, img_w, img_h) if rect else None

        painted = PAINTED_NAME.match(path.name) is not None
        source = _paired_source(path) if painted else None
        source_frames = None
        if source is not None:
            try:
                source_frames = load_image_frames(source)
            except Exception:
                # 副本坏了就当它不在：下面那条「副本不见了」的说明会讲清楚。
                source_frames = None

        tint = None
        if tint_output:
            rgb = TINT_COLORS.get(str(tint_color), TINT_COLORS["green"])
            # 先收敛成有限数再夹取：NaN 穿过 max/min 会把整张图变成 NaN。
            alpha = _finite_float(tint_alpha, 50.0)
            tint = (np.asarray(rgb, dtype=np.float32) / 255.0,
                    min(max(alpha, 0.0), 100.0) / 100.0)

        images = []
        masks = []
        for index, frame in enumerate(frames):
            rgba = np.asarray(frame, dtype=np.float32) / 255.0
            colour = rgba[..., :3]
            stored_alpha = rgba[..., 3]
            # A painted file stores the mask in alpha, so that channel is not
            # transparency at all -- the picture's own alpha comes from the
            # untouched copy saved beside it.
            mask = 1.0 - stored_alpha

            clean = colour
            base = stored_alpha
            if painted:
                original = _pair_frame(source_frames, index, stored_alpha.shape)
                if original is not None:
                    # The editor bakes the picked colours into the painted
                    # file's RGB, so the clean picture has to come from the
                    # untouched copy -- otherwise every colour painted in the
                    # editor would leak into IMAGE.
                    clean, base = original
                elif not tint_output:
                    # 副本没了（或被换成了别的尺寸）：原图的像素再也拿不回来，
                    # 能给出去的只有那张被烧了颜色的画。与其悄悄把颜色当原图
                    # 交出去，不如说清楚 —— 用户还能去编辑器里重存一次。
                    # 带色输出不受影响：那本来就是用户要的东西。
                    raise ValueError(
                        "[QG-tools] Load Image: this file was saved by the mask editor, but "
                        "its paired original %s is gone, so the original cannot be recovered. "
                        "Save again from the editor, or pick the original file. (If you want "
                        "the colourised image as-is, turn on Output Coloured Image.)"
                        % (source.name if source is not None else "qg-src-<timestamp>.png")
                    )
                else:
                    # 带色输出：painted 的 RGB 本来就是用户要的，整张不透明地交出去
                    # —— 别让 alpha 把遮罩区打成白洞，那比带色更难解释。
                    base = np.ones_like(stored_alpha)

            if tint is not None:
                if painted and _has_baked_colour(colour, clean, mask):
                    # The file already carries the editor's colours (one per
                    # brush stroke), so hand it back as it is -- mixing our own
                    # tint on top would repaint every colour into one.
                    pass
                else:
                    # Mix by how strongly the mask covers each pixel, so a
                    # feathered edge fades instead of ending in a hard line.
                    rgb, strength = tint
                    weight = (mask * strength)[..., None]
                    colour = clean * (1.0 - weight) + rgb * weight
            else:
                colour = clean

            if keep_alpha:
                picture = np.dstack([colour, base])
            else:
                # An opaque pixel multiplies by 1 and adds nothing, so it keeps
                # exactly the value it always had.
                picture = colour * base[..., None] + (1.0 - base)[..., None]

            # 裁剪同时作用于画面和遮罩：两者坐标系相同，切同一块才不会错位。
            if bounds is not None:
                left, top, right, bottom = bounds
                picture = picture[top:bottom, left:right, :]
                mask = mask[top:bottom, left:right]
            images.append(picture)
            masks.append(mask)

        return io.NodeOutput(
            torch.from_numpy(np.stack(images).astype(np.float32)),
            torch.from_numpy(np.stack(masks).astype(np.float32)),
        )

    @classmethod
    def validate_inputs(cls, image, tint_color=None, crop=None):
        # tint_color 只是具名报上去，让 ComfyUI 跳过「值必须在列表里」这道检查
        # （老存档或中文界面存下的值可能是中文），真正的换值在 combo_legacy 里做。
        # ComfyUI 跳过它的列表检查时，也会把上传待扫描、遮罩编辑器存的
        # "… [input]" 一并放过，所以 image 这里要自己查文件。
        try:
            resolve_input_path(image)
        except Exception as exc:
            return f"Load Image: {exc}"
        return True

    @classmethod
    def fingerprint_inputs(
        cls,
        image,
        keep_alpha=False,
        tint_output=False,
        tint_color="green",
        tint_alpha=50,
        crop="",
        **kwargs,
    ):
        # Every input is already part of ComfyUI's cache key; the fingerprint's
        # job is noticing a rewrite on disk under the same name.
        try:
            path = resolve_input_path(image)
        except Exception:
            path = Path(str(image or ""))
        parts = {
            "image": image,
            "keep_alpha": bool(keep_alpha),
            "tint_output": bool(tint_output),
            "tint_color": str(tint_color),
            # 同样先收敛：int(nan) / int(None) 会抛异常，直接打断缓存查询。
            "tint_alpha": int(_finite_float(tint_alpha, 50.0)),
            # crop 是普通 widget，理论上已在缓存键里；也写进指纹，让同一次
            # 执行里画框改动立即生效，与文件改写一视同仁。
            "crop": str(crop),
        }
        paired = _paired_source(path) if path else None
        if paired is not None:
            try:
                st = paired.stat()
                parts["source"] = f"{st.st_size}:{st.st_mtime_ns}"
            except OSError:
                parts["source"] = "missing"
        return stable_file_fingerprint(path, parts)


NODE_CLASS_MAPPINGS = {"QG_LoadImage": QGLoadImage}
NODE_DISPLAY_NAME_MAPPINGS = {"QG_LoadImage": "Load Image"}
