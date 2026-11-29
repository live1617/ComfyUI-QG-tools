# -*- coding: utf-8 -*-
"""QG_BatchFrame —— 批次取帧：按整数索引从图像批次取一帧，并回传索引字符串。

自写节点。功能形态由用户给出的两个节点合并而来：
  - 整数转字符串（整数 -> 字符串）
  - 按索引从批次取图（批次 + 索引 -> 图）
代码完全自己实现，没有复制任何第三方实现。为循环场景设计：索引可直接接循环
递增的整数，负数倒数取帧，越界可选报错或取模绕回。

约定（与项目一致）：全英文键、SEARCH_ALIASES、报错英文、输出报错时返回稳定零值口径。
"""

from comfy_api.latest import io


_INDEX_MIN = -(1 << 40)
_INDEX_MAX = (1 << 40) - 1


class QGBatchFrame(io.ComfyNode):
    CATEGORY = "QG-tools/Loop"
    DESCRIPTION = (
        "Pick one frame from an image batch by integer index and also return the "
        "index as a string. Negative indices count from the end (-1 is the last "
        "frame). Out-of-range indices raise an error by default; turn on wrap_index "
        "to wrap around the batch instead. Made for loops: feed the loop's index "
        "straight in and use the string output for file names."
    )
    SEARCH_ALIASES = [
        "batch frame", "get frame", "frame from batch", "image from batch",
        "index image", "batch index", "pick frame", "select frame",
        "批次取帧", "取帧", "从批次取图", "按索引取图", "帧", "qg",
    ]

    @classmethod
    def define_schema(cls):
        return io.Schema(
            node_id="QG_BatchFrame",
            display_name="Batch Frame",
            category="QG-tools/Loop",
            description=cls.DESCRIPTION,
            search_aliases=cls.SEARCH_ALIASES,
            inputs=[
                io.Image.Input(
                    "images",
                    tooltip="The image batch to pick from. Frames are indexed 0..N-1; negative indices count from the end.",
                ),
                io.Int.Input(
                    "index", default=0, min=_INDEX_MIN, max=_INDEX_MAX, step=1,
                    tooltip="Which frame to take. 0 is the first, -1 is the last. Connect a loop's index here to walk a batch.",
                ),
                io.Boolean.Input(
                    "wrap_index", default=False,
                    tooltip="Off: an out-of-range index raises an error. On: it wraps around the batch length (modulo), so a loop never breaks on the index.",
                ),
            ],
            outputs=[
                io.Image.Output(
                    "image",
                    tooltip="The selected frame, as a one-image batch. Nothing else in the batch is touched.",
                ),
                io.String.Output(
                    "index_string",
                    tooltip="The index you supplied, as plain text (e.g. 3 -> \"3\"). Handy for numbered file names.",
                ),
            ],
        )

    @classmethod
    def execute(cls, images, index=0, wrap_index=False):
        count = int(images.shape[0])
        if count <= 0:
            raise ValueError(
                "QG_BatchFrame: the image batch is empty, there is no frame to pick."
            )

        idx = int(index)
        if wrap_index:
            resolved = idx % count
        else:
            resolved = idx if idx >= 0 else idx + count
            if resolved < 0 or resolved >= count:
                raise ValueError(
                    "QG_BatchFrame: index %d is out of range for a batch of %d frames "
                    "(valid: %d..%d, or negative for counting from the end). "
                    "Turn on wrap_index to allow any index."
                    % (idx, count, 0, count - 1)
                )

        frame = images[resolved:resolved + 1]
        return io.NodeOutput(frame, str(idx))


NODE_CLASS_MAPPINGS = {"QG_BatchFrame": QGBatchFrame}
NODE_DISPLAY_NAME_MAPPINGS = {"QG_BatchFrame": "Batch Frame"}

__all__ = ["NODE_CLASS_MAPPINGS", "NODE_DISPLAY_NAME_MAPPINGS"]
