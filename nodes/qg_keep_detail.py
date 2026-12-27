# -*- coding: utf-8 -*-
"""QG_KeepDetail — 保留细节：把原图的细纹理放回编辑后的画面。

节点形态与工作流契约参考 ComfyUI-AusBoss「Keep Detail 🆎」（MIT），
算法层在 QG 自有的 ``_qg_detail_helpers.py`` 中完整移植：在线性光下把两张
图拆成「基底（大形状、光线、颜色）」与「细节（小于细节大小的纹理）」，
再用编辑图的基底 + 原图的细节合成。选「仅明暗」时只搬亮度细节，颜色绝不偏；
选「颜色 + 明暗」时连雀斑、织物色彩等细节颜色一起带回。
"""

from comfy_api.latest import io

from ._qg_detail_helpers import keep_detail
from ._qg_preview_helpers import preview_payload, temp_prefix

PREVIEW_TOOLTIP = (
    "Show this node's result on its face. Off skips writing the preview file to ComfyUI's temp folder."
)


class QGKeepDetail(io.ComfyNode):
    """Put the original picture's fine detail back on an edited version of it."""

    CATEGORY = "QG-tools/Image"
    DESCRIPTION = (
        "Puts the original picture's fine detail (skin, fabric, grain) back "
        "on an edited version of it. Use it after an edit or a relight that "
        "came out too smooth. The edit keeps its shapes, light and colour; "
        "only the detail smaller than Detail size comes from the original. "
        "The two pictures must line up. Light only brings back brightness "
        "detail, so the edit's colours never shift; color + light brings the "
        "detail's colour too."
    )
    SEARCH_ALIASES = [
        "keep detail", "frequency separation", "restore texture", "skin texture",
        "detail transfer", "high pass", "保留细节", "细节还原", "纹理", "高频", "高频分离", "qg",
    ]

    @classmethod
    def define_schema(cls):
        return io.Schema(
            node_id="QG_KeepDetail",
            display_name="Keep Detail",
            category=cls.CATEGORY,
            description=cls.DESCRIPTION,
            search_aliases=cls.SEARCH_ALIASES,
            inputs=[
                io.Image.Input("image", tooltip="The edited picture that lost its detail."),
                io.Image.Input(
                    "detail_from",
                    tooltip="The original picture, lined up with the edit. A different size is resized to the edit's.",
                ),
                io.Float.Input(
                    "detail_size", default=4.0, min=1.0, max=64.0, step=0.5, socketless=True,
                    tooltip="Detail smaller than this many pixels comes from the original; anything bigger stays the edit's. 2-6 for skin and fabric.",
                ),
                io.Float.Input(
                    "strength", default=1.0, min=0.0, max=2.0, step=0.01, socketless=True,
                    tooltip="0 leaves the edit as it is, 1 puts the original's detail on it, above 1 makes the detail stronger.",
                ),
                io.Boolean.Input(
                    "color_detail", default=False, socketless=True,
                    label_on="color + light", label_off="light only",
                    tooltip="Off: light only, so the edit's colours never shift. On: the detail brings its colour too, such as freckles.",
                ),
                io.Boolean.Input(
                    "edge_safe", default=True, socketless=True,
                    tooltip="On: strong edges are left alone, so no light or dark rim appears along them. Off: a plain blur, a little softer.",
                ),
                io.Mask.Input("mask", optional=True, tooltip="Optional. Detail goes back only where the mask is white."),
                io.Boolean.Input("preview", optional=True, default=False, socketless=True, tooltip=PREVIEW_TOOLTIP),
            ],
            outputs=[
                io.Image.Output("image", tooltip="The edit with the original's detail, at the edit's size."),
            ],
        )

    @classmethod
    def execute(cls, image, detail_from, detail_size=4.0, strength=1.0, color_detail=False,
                edge_safe=True, mask=None, preview=False):
        result, resized = keep_detail(
            image,
            detail_from,
            detail_size=float(detail_size),
            strength=float(strength),
            color_detail=bool(color_detail),
            edge_safe=bool(edge_safe),
            mask=mask,
        )
        if resized:
            print("[QG-tools] Keep Detail: detail_from was resized to the image's size.")
        if not preview:
            return io.NodeOutput(result)
        out = preview_payload(
            result, temp_prefix("keep_detail"), "Keep Detail", (result,),
            live_sources={"image": image, "detail_from": detail_from, "mask": mask},
        )
        return io.NodeOutput(*out["result"], ui=out.get("ui") or {})


NODE_CLASS_MAPPINGS = {"QG_KeepDetail": QGKeepDetail}
NODE_DISPLAY_NAME_MAPPINGS = {"QG_KeepDetail": "Keep Detail"}
