# -*- coding: utf-8 -*-
"""QG_LayoutBox - draw boxes on a canvas board and turn them into four outputs.

Merged into ComfyUI-QG-tools on 2026-12-22 from the author's own plugin
ComfyUI-QG-LayoutBox (kept as ``origin: original`` / ``relation: own``).  The
node is an ordinary V3 ``io.ComfyNode`` wrapper around the geometry package in
``nodes/qg_layout_box_core/``; the canvas board front end lives in
``web/qg_layout_box/index.js``.

External contract that must not drift:

  * node id ``QG_LayoutBox``; inputs ``background`` / ``bboxes`` / ``width`` /
    ``height`` / ``layout`` / ``model`` / ``prompt`` / ``character_boxes`` /
    ``background_desc`` / ``aesthetics`` / ``lighting`` / ``medium``;
  * four outputs in this order: ``preview`` (IMAGE), ``bboxes``
    (BOUNDING_BOX, double frame), ``mask`` (MASK), ``h3_prompt`` (STRING);
  * ``ui`` channel key ``qg_layout_boxes``; the hidden widget is ``layout``;
  * serialised layout JSON ``{"v":1,"boxes":[{x,y,w,h,type,text,desc,palette,angle}]}``
    with x/y/w/h as 0-1 canvas ratios and ``angle`` clockwise in degrees;
  * the four model choices (MiniMax H3 Image / FLUX3 Image / MOSS Image /
    Ideogram 4.6) are stored by their English keys; the Chinese display names
    live in ``_qg_combo_legacy.LEGACY`` and ``web/shared/combo_zh.mjs``.
"""

from __future__ import annotations

import numpy as np
import torch

from comfy_api.latest import io

from ._qg_combo_legacy import coerce
from .qg_layout_box_core import layout_core as C
from .qg_layout_box_core import model_formats as M

try:
    import folder_paths
except ImportError:  # offline tests
    folder_paths = None

UI_KEY = "qg_layout_boxes"
BACKGROUND_LONG_EDGE = 2048
NODE_ID = "QG_LayoutBox"


def _first_picture(background):
    """First frame of an IMAGE tensor as a PIL RGB picture, or None."""
    if background is None or not isinstance(background, torch.Tensor) or background.numel() == 0:
        return None
    try:
        from PIL import Image
        arr = background[0].detach().cpu().numpy()
        if arr.ndim == 2:
            arr = np.stack([arr, arr, arr], axis=-1)
        elif arr.ndim == 3 and arr.shape[-1] == 1:
            arr = np.repeat(arr, 3, axis=-1)
        elif arr.ndim == 3:
            arr = arr[..., :3]
        else:
            return None
        arr = np.nan_to_num(arr, nan=0.0, posinf=1.0, neginf=0.0)
        arr = (np.clip(arr, 0.0, 1.0) * 255.0).astype(np.uint8)
        return Image.fromarray(arr).convert("RGB")
    except Exception:
        return None


def _save_background(picture, prefix="layout_boxes"):
    """Save a background thumbnail into temp; returns its /view descriptor."""
    if folder_paths is None or picture is None:
        return None
    try:
        from pathlib import Path
        # Imported here on purpose: the Image name is only needed on the large
        # picture branch, and a missing import used to be swallowed silently.
        from PIL import Image
        shown = picture.convert("RGB")
        scale = min(1.0, BACKGROUND_LONG_EDGE / max(shown.width, shown.height, 1))
        if scale < 1.0:
            # LANCZOS keeps the board background crisp when shrunk from huge pictures.
            shown = shown.resize(
                (max(1, round(shown.width * scale)), max(1, round(shown.height * scale))),
                Image.LANCZOS,
            )
        folder, filename, counter, subfolder, _ = folder_paths.get_save_image_path(
            prefix, folder_paths.get_temp_directory(), shown.width, shown.height
        )
        name = f"{filename}_{counter:05}_.jpg"
        shown.save(Path(folder) / name, quality=90)
        return {"filename": name, "subfolder": subfolder, "type": "temp"}
    except Exception:
        return None


def _boxes_mask(regions, width, height, picture=None):
    """1xHxW mask, 1 inside the boxes; uses the background size when present."""
    if picture is not None:
        width, height = picture.width, picture.height
    mask = torch.zeros((1, height, width), dtype=torch.float32)
    for left, top, right, bottom in C.mask_rects(regions, width, height):
        mask[0, top:bottom, left:right] = 1.0
    for row, first, end in C.turned_mask_rows(regions, width, height):
        mask[0, row, first:end] = 1.0
    return mask


def _picture_tensor(pil):
    arr = np.asarray(pil.convert("RGB"), dtype=np.float32) / 255.0
    return torch.from_numpy(arr).unsqueeze(0)


class QGLayoutBox(io.ComfyNode):
    """Draw boxes on a board; output preview, pixel boxes, mask and prompt."""

    CATEGORY = "QG-tools/Image"
    DESCRIPTION = (
        "Draw boxes on a canvas board or a background picture and write a "
        "description or on-image text for each one. Four outputs at once: a "
        "preview, pixel boxes, a mask, and the main prompt. Four target model "
        "formats are built in (MiniMax H3 / FLUX3 / MOSS / Ideogram 4.6); the "
        "overall description is assembled from the frame descriptions "
        "automatically. Works in the classic front end and Nodes 2.0."
    )
    SEARCH_ALIASES = [
        "layout box", "layoutbox", "bounding box", "bounding boxes", "layout",
        "canvas", "draw boxes", "frame", "region", "mask", "prompt layout",
        "布局框", "布局框画板", "画框", "画板", "布局", "框选布局", "画布",
    ]

    @classmethod
    def validate_inputs(cls, model=None):
        # The model combo may still carry an old Chinese value (see LEGACY);
        # skip the "value must be in list" check and coerce in execute().
        return True

    @classmethod
    def define_schema(cls):
        return io.Schema(
            node_id=NODE_ID,
            display_name="Layout Box",
            category="QG-tools/Image",
            description=cls.DESCRIPTION,
            search_aliases=cls.SEARCH_ALIASES,
            is_output_node=True,
            inputs=[
                io.Image.Input("background", optional=True,
                    tooltip="Optional: picture drawn under the boxes; its size decides the canvas size."),
                io.MultiType.Input("bboxes", [io.BoundingBox, io.Array, io.String], optional=True,
                    tooltip="Optional: existing boxes (pixel boxes / prompt elements / JSON text) laid out on the board automatically."),
                io.Int.Input("width", default=C.DEFAULT_SIZE, min=C.DIM_MIN, max=C.DIM_MAX, step=C.DIM_STEP,
                    optional=True,
                    tooltip="Canvas width in pixels; taken from the background picture when one is connected."),
                io.Int.Input("height", default=C.DEFAULT_SIZE, min=C.DIM_MIN, max=C.DIM_MAX, step=C.DIM_STEP,
                    optional=True,
                    tooltip="Canvas height in pixels; taken from the background picture when one is connected."),
                io.String.Input("layout", default=C.EMPTY_LAYOUT, multiline=False, optional=True,
                    tooltip="Serialised box data written by the board automatically; no need to edit by hand."),
                io.Combo.Input("model", options=list(M.MODEL_CHOICES), default=M.DEFAULT_MODEL,
                    optional=True,
                    tooltip="Target model: the main prompt is formatted for this model."),
                io.String.Input("prompt", default="", multiline=True, optional=True,
                    tooltip="Compatibility prompt for old workflows; when empty, the overall description is assembled from the frame descriptions."),
                io.String.Input("character_boxes", default="", optional=True,
                    tooltip="MOSS only: 1-based box numbers to mark as characters, e.g. 1, 3; empty means everything is an object."),
                io.String.Input("background_desc", default="", multiline=True, optional=True,
                    tooltip="Ideogram only: background / environment description."),
                io.String.Input("aesthetics", default="", optional=True,
                    tooltip="Ideogram only: aesthetics keywords."),
                io.String.Input("lighting", default="", optional=True,
                    tooltip="Ideogram only: lighting description."),
                io.String.Input("medium", default="", optional=True,
                    tooltip="Ideogram only: medium type."),
            ],
            outputs=[
                io.Image.Output("preview",
                    tooltip="Preview image with numbers and text for checking the layout."),
                io.BoundingBox.Output("bboxes",
                    tooltip="Boxes in canvas pixels (x, y, width, height)."),
                io.Mask.Output("mask",
                    tooltip="Mask that is white inside every box, ready for inpainting."),
                io.String.Output("h3_prompt",
                    tooltip="Full main prompt formatted for the selected model."),
            ],
        )

    @classmethod
    def execute(cls, background=None, bboxes=None, width=C.DEFAULT_SIZE,
                height=C.DEFAULT_SIZE, layout=C.EMPTY_LAYOUT,
                model=M.DEFAULT_MODEL, prompt="", character_boxes="",
                background_desc="", aesthetics="", lighting="", medium=""):
        model = coerce(NODE_ID, "model", model)
        picture = _first_picture(background)
        # With a background picture the canvas follows the real image size, so
        # preview, pixel boxes, mask and the front-end board all agree.
        if picture is not None:
            width, height = picture.width, picture.height
        width, height = int(width), int(height)
        shape = (width, height)
        incoming = C.boxes_from_input(bboxes, width, height)
        drawn, applied = C.parse_layout(layout, width, height)
        fingerprint = C.input_fingerprint(bboxes) if incoming else ""
        # New boxes on the wire take over the board; afterwards board edits stick
        # until a different set of boxes arrives on the wire.
        from_wire = C.regions_from_pixel_boxes(incoming, width, height) if incoming else []
        regions = from_wire if incoming and fingerprint != applied else drawn

        note = {"size": [width, height], "count": len(regions), "model": model}
        if incoming:
            note["incoming"] = {"fingerprint": fingerprint, "boxes": C.canvas_boxes(from_wire)}
        if picture is not None:
            note["picture"] = [picture.width, picture.height]
            saved = _save_background(picture)
            if saved:
                note["background"] = saved

        preview = C.render_preview(regions, width, height, picture, shape)
        main_prompt, _ = M.build_model_outputs(
            model, regions, shape, prompt, scene=picture is not None,
            character_boxes=character_boxes, background=background_desc,
            aesthetics=aesthetics, lighting=lighting, medium=medium,
        )
        return io.NodeOutput(
            _picture_tensor(preview),
            C.bounding_boxes(regions, width, height, shape),
            _boxes_mask(regions, width, height, picture),
            main_prompt,
            ui={UI_KEY: [note]},
        )


NODE_CLASS_MAPPINGS = {"QG_LayoutBox": QGLayoutBox}
NODE_DISPLAY_NAME_MAPPINGS = {
    "QG_LayoutBox": "Layout Box",
}

__all__ = ["NODE_CLASS_MAPPINGS", "NODE_DISPLAY_NAME_MAPPINGS"]
