# -*- coding: utf-8 -*-
"""QG_Text - a card-style multi-line text box that emits a STRING.

Independent implementation written for ComfyUI-QG-tools on 2026-12-26.
The node shape follows the familiar "Text" literal node (a multi-line box
holding a prompt, caption or shared text, emitted verbatim on one STRING
output), but the code is written from scratch: no upstream source was copied.

Unlike ``QG_StringConstantMultiline`` (which has a ``strip_newlines`` switch
and defaults to collapsing line breaks), this node always passes the text
through untouched and lets the frontend render a roomy card with a Chinese
placeholder and a look toggle (regular box / big centred letters).

The widget value is stored under the English key ``text`` (the archive key);
the on-screen labels come from the Chinese locale tables.
"""

from comfy_api.latest import io


class QGText(io.ComfyNode):
    CATEGORY = "QG-tools/Text"
    DESCRIPTION = (
        "A multi-line text card for prompts, captions or shared text. Type "
        "once and emit the exact STRING on one output, so the same words can "
        "feed several encoders or sit right beside the nodes that use them. "
        "The text is never trimmed or rewritten; the node's context menu "
        "toggles between the regular box and large centred letters for a short label."
    )
    SEARCH_ALIASES = [
        "text", "text card", "text node", "text box", "multiline text", "string", "literal",
        "prompt", "caption", "shared text", "文本卡片", "文本", "文本节点", "多行文本",
        "文本框", "提示词", "字幕", "共用文字", "字符串", "qg",
    ]

    @classmethod
    def define_schema(cls):
        return io.Schema(
            node_id="QG_Text",
            display_name="Text Card",
            category="QG-tools/Text",
            description=cls.DESCRIPTION,
            search_aliases=cls.SEARCH_ALIASES,
            inputs=[
                io.String.Input(
                    "text",
                    multiline=True,
                    default="",
                    extra_dict={"rows": 4},
                    tooltip="The prompt, caption or shared text to emit. Passed through verbatim, including line breaks.",
                ),
            ],
            outputs=[
                # "text" 是存档键，必须显式写 id，否则回落成类型名 STRING。
                io.String.Output(
                    "text",
                    tooltip="The exact text typed in the box, unchanged.",
                ),
            ],
        )

    @classmethod
    def execute(cls, text=""):
        return io.NodeOutput("" if text is None else str(text))


NODE_CLASS_MAPPINGS = {"QG_Text": QGText}
NODE_DISPLAY_NAME_MAPPINGS = {"QG_Text": "Text Card"}

__all__ = ["NODE_CLASS_MAPPINGS", "NODE_DISPLAY_NAME_MAPPINGS"]
