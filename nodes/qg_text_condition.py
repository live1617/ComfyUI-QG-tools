# -*- coding: utf-8 -*-
"""QG_TextCondition - turn a text test into a BOOLEAN for If/Else.

Self-written for ComfyUI-QG-tools (2026-12-06). The package already had
QG_IfElse but no way to produce a boolean from text content: the only boolean
source was a numeric comparison in QG_Math. This node supplies that missing
source with the common string predicates plus a regular-expression mode.

Semantics are intentionally plain Python: an empty pattern is found in every
string by ``contains``, equals only matches an empty string, and a bad regex
raises an error instead of silently returning False so a typo is visible.
"""

from __future__ import annotations

import re

from comfy_api.latest import io

MODES = ["contains", "not_contains", "equals", "starts_with", "ends_with", "regex"]


def _as_text(value, name):
    if value is None:
        return ""
    if isinstance(value, str):
        return value
    return str(value)


def test_text(text="", pattern="", mode="contains", case_sensitive=False, invert=False):
    """Return the boolean result of a text test."""
    left = _as_text(text, "text")
    right = _as_text(pattern, "pattern")
    if not case_sensitive:
        left, right = left.lower(), right.lower()

    if mode == "contains":
        result = right in left
    elif mode == "not_contains":
        result = right not in left
    elif mode == "equals":
        result = left == right
    elif mode == "starts_with":
        result = left.startswith(right)
    elif mode == "ends_with":
        result = left.endswith(right)
    elif mode == "regex":
        # Case folding above already covers the insensitive case; no flags needed.
        try:
            result = re.search(right, left) is not None
        except re.error as exc:
            raise ValueError("Text Condition: invalid regular expression %r: %s" % (pattern, exc)) from exc
    else:
        raise ValueError("Text Condition: unknown mode %r" % (mode,))

    return not result if invert else result


class QGTextCondition(io.ComfyNode):
    """Test text against a pattern and emit a BOOLEAN for branching."""

    CATEGORY = "QG-tools/Logic"
    DESCRIPTION = (
        "Compare text against a pattern and output a BOOLEAN that can drive "
        "If/Else. Modes: contains, not contains, equals, starts with, ends with "
        "and regular expression. Case sensitivity and inversion are switches."
    )
    SEARCH_ALIASES = [
        "text condition", "string condition", "text contains", "string match",
        "regex text", "if text contains", "文本判断", "字符串判断", "包含判断",
        "正则判断", "qg",
    ]

    @classmethod
    def define_schema(cls):
        return io.Schema(
            node_id="QG_TextCondition",
            display_name="Text Condition",
            category=cls.CATEGORY,
            description=cls.DESCRIPTION,
            search_aliases=cls.SEARCH_ALIASES,
            inputs=[
                io.String.Input("text", default="", multiline=True,
                                tooltip="Text to test. Multiline is fine."),
                io.String.Input("pattern", default="",
                                tooltip="The substring or regular expression to look for."),
                io.Combo.Input("mode", options=MODES, default="contains",
                               tooltip="contains / not_contains / equals / starts_with / ends_with / regex."),
                io.Boolean.Input("case_sensitive", default=False,
                                 tooltip="Off folds both sides to lower case before comparing."),
                io.Boolean.Input("invert", default=False,
                                 tooltip="Flip the result, so 'contains' becomes 'does not contain'."),
            ],
            outputs=[
                io.Boolean.Output("boolean", tooltip="True when the test passes."),
            ],
        )

    @classmethod
    def execute(cls, text="", pattern="", mode="contains", case_sensitive=False, invert=False):
        return io.NodeOutput(test_text(text, pattern, mode, case_sensitive, invert))


NODE_CLASS_MAPPINGS = {"QG_TextCondition": QGTextCondition}
NODE_DISPLAY_NAME_MAPPINGS = {"QG_TextCondition": "Text Condition"}

__all__ = ["NODE_CLASS_MAPPINGS", "NODE_DISPLAY_NAME_MAPPINGS"]
