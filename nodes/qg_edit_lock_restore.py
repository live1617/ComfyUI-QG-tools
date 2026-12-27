# -*- coding: utf-8 -*-
"""QG_EditLockRestore — 编辑锁定还原：把原图像素贴回没改的地方。

节点形态与工作流契约参考 ComfyUI-AusBoss「Edit Lock Restore 🆎」（MIT），
算法在 QG 自有的 _qg_edit_lock_helpers.py / _qg_edit_tint_helpers.py 中，
接 QG_EditLock 的 edit_lock 输出，在 VAE 解码之后使用。
"""

import torch

from comfy_api.latest import io

from ._qg_edit_lock_helpers import EditLock, describe, restore_pixels
from ._qg_edit_tint_helpers import take_out_tint


def _tint_report(shift):
    """One plain sentence; the numbers are Lab units."""
    light, a, b = shift
    return ("It also took out the faint pink tint the model added to the whole picture "
            f"(L {light:+.1f}, a {a:+.1f}, b {b:+.1f}).")


class QGEditLockRestore(io.ComfyNode):
    """Put the original's own pixels back where the edit did not change."""

    CATEGORY = "QG-tools/Image"
    DESCRIPTION = (
        "Puts your picture's own pixels back in every part the edit did not "
        "change. Use it right after the VAE decode, with the edit_lock "
        "output of QG Edit Lock. The untouched parts then match your "
        "original pixel for pixel; only the edit is new. It also takes out "
        "the faint pink tint some edit models add to the whole picture, "
        "which matters most when the lock stepped aside."
    )
    SEARCH_ALIASES = [
        "edit lock restore", "restore original pixels", "paste back",
        "keep unchanged", "编辑锁定还原", "还原", "回贴原图", "去偏色", "qg",
    ]

    @classmethod
    def define_schema(cls):
        return io.Schema(
            node_id="QG_EditLockRestore",
            display_name="Edit Lock Restore",
            category=cls.CATEGORY,
            description=cls.DESCRIPTION,
            search_aliases=cls.SEARCH_ALIASES,
            inputs=[
                io.Image.Input("image", tooltip="The edited picture, straight from the VAE decode."),
                io.Custom("QG_EDIT_LOCK").Input("edit_lock", tooltip="From QG Edit Lock."),
                io.Int.Input("feather", default=16, min=0, max=256, step=1,
                             tooltip="How softly your original fades into the edit, in pixels. The fade stays outside the edit."),
                io.Boolean.Input("remove_tint", default=True,
                                 tooltip="Takes out the faint pink tint the edit model adds to the whole picture. Edits meant to recolor everything, like golden hour, are left alone."),
            ],
            outputs=[
                io.Image.Output("image", tooltip="The edit with your original pixels in the untouched parts."),
                io.Mask.Output("edit_mask", tooltip="White where the edit changed the picture."),
                io.String.Output("report", tooltip="How much of the picture was kept. Plug it into Display Any or a text node to read it."),
            ],
        )

    @classmethod
    def execute(cls, image, edit_lock, feather=16, remove_tint=True):
        if image.ndim != 4:
            raise ValueError("Edit Lock Restore: image must be an IMAGE batch.")
        if not isinstance(edit_lock, EditLock):
            raise ValueError("Edit Lock Restore: edit_lock needs the output of QG Edit Lock.")
        height, width = int(image.shape[1]), int(image.shape[2])
        report = describe(edit_lock)
        if remove_tint and edit_lock.source is not None:
            # before the paste, so the edit itself loses the tint too and meets the original evenly
            image, taken = take_out_tint(image, edit_lock.source)
            if taken is not None:
                report += " " + _tint_report(taken)
        mask = edit_lock.pixel_mask(height, width)
        if mask is None or edit_lock.source is None:
            return io.NodeOutput(image, torch.ones((int(image.shape[0]), height, width)), report)
        result, edit_mask = restore_pixels(image, edit_lock.source, mask, int(feather))
        return io.NodeOutput(result, edit_mask, report)


NODE_CLASS_MAPPINGS = {"QG_EditLockRestore": QGEditLockRestore}
NODE_DISPLAY_NAME_MAPPINGS = {"QG_EditLockRestore": "Edit Lock Restore"}
