# -*- coding: utf-8 -*-
"""QG_EditLock — 编辑锁定：让编辑模型别动没要求改的地方。

节点形态与工作流契约参考 ComfyUI-AusBoss「Edit Lock 🆎」（MIT），
算法在 QG 自有的 ``_qg_edit_lock_helpers.py`` 中，采样钩子挂到
model 上，输出 (model, edit_lock)；edit_lock 接 ``QG_EditLockRestore``。

编辑模型每次都会重画整张图，没要求改的部分常会轻微缩放、位移或偏色。
本节点在每个采样步比较模型预测与原图，把没变化的地方换回原图继续采样；
若整张图都在变（换风格/换光线/换天气），auto 模式自动让路。
"""

from comfy_api.latest import io

from ._qg_combo_legacy import coerce
from ._qg_edit_lock_helpers import LOCK_MODES, EditLock


class QGEditLock(io.ComfyNode):
    """Patch an edit model so untouched parts of the picture stay put."""

    CATEGORY = "QG-tools/Image"
    DESCRIPTION = (
        "Keeps every part of your picture that an edit did not change "
        "exactly where it was, with the colors it had. Edit models redraw "
        "the whole picture, so untouched parts often come back slightly "
        "zoomed, shifted or tinted. Put this between the model and the "
        "sampler and give it the picture you are editing. It needs no "
        "mask: it sees what the edit changes while the picture is made. "
        "When the edit changes the whole picture (a new style, new light, "
        "new weather) it steps aside. Add QG Edit Lock Restore after the "
        "decode to get your own pixels back in the untouched parts."
    )
    SEARCH_ALIASES = [
        "edit lock", "pixel drift", "pixel shift", "color shift", "consistency",
        "keep unchanged", "preserve original", "no drift edit",
        "编辑锁定", "锁定", "防漂移", "保持原图", "局部编辑", "qg",
    ]

    @classmethod
    def validate_inputs(cls, lock=None):
        # 具名报出 lock，让 ComfyUI 跳过下拉列表校验；中文遗留值由
        # execute() 里的 coerce() 换回英文（与其余 V3 下拉节点一致）。
        return True

    @classmethod
    def define_schema(cls):
        return io.Schema(
            node_id="QG_EditLock",
            display_name="Edit Lock",
            category=cls.CATEGORY,
            description=cls.DESCRIPTION,
            search_aliases=cls.SEARCH_ALIASES,
            inputs=[
                io.Model.Input("model", tooltip="The edit model. Patch last, after any LoRAs."),
                io.Vae.Input("vae", tooltip="The same VAE the workflow decodes with."),
                io.Image.Input("image", tooltip="The picture you are editing, at the size of the result. Use the same picture the edit model gets."),
                io.Combo.Input("lock", options=list(LOCK_MODES), default=LOCK_MODES[0],
                               tooltip="auto locks the untouched parts and steps aside when the whole picture changes. always locks even then. off does nothing."),
                io.Float.Input("tolerance", default=1.0, min=0.25, max=4.0, step=0.05,
                               tooltip="How big a change must be to count as part of the edit. Raise it if the lock lets small unwanted changes through; lower it if it holds back part of your edit."),
                io.Mask.Input("mask", optional=True,
                              tooltip="Optional. White marks where the edit may happen; everything else is locked. With a mask the node does not look for the change itself."),
            ],
            outputs=[
                io.Model.Output("model", tooltip="The model with the lock on. Plug it into the sampler."),
                io.Custom("QG_EDIT_LOCK").Output("edit_lock", tooltip="What the lock kept. Plug it into QG Edit Lock Restore after the decode."),
            ],
        )

    @classmethod
    def execute(cls, model, vae, image, lock="auto", tolerance=1.0, mask=None):
        lock = coerce("QG_EditLock", "lock", lock) or "auto"
        if image.ndim != 4:
            raise ValueError("Edit Lock: image must be an IMAGE batch.")
        state = EditLock(mode=str(lock), tolerance=float(tolerance))
        if state.mode not in LOCK_MODES:
            raise ValueError("Edit Lock: lock must be one of %s, got '%s'." % (LOCK_MODES, lock))
        source = image[:1, ..., :3]
        state.source = source.detach().float().cpu()
        if mask is not None:
            state.user_mask = mask.detach().float().cpu()
        if state.mode == "off":
            state.status = "off"
            return io.NodeOutput(model, state)
        latent = vae.encode(source)
        patched = model.clone()
        state.latent = patched.model.process_latent_in(latent).detach().float().cpu()
        patched.set_model_sampler_post_cfg_function(state.step)
        return io.NodeOutput(patched, state)


NODE_CLASS_MAPPINGS = {"QG_EditLock": QGEditLock}
NODE_DISPLAY_NAME_MAPPINGS = {"QG_EditLock": "Edit Lock"}
