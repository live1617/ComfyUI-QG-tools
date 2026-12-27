# -*- coding: utf-8 -*-
"""QG Ignore Groups —— 画布编组开关控制器（纯前端交互，不参与计算）。

在画布上列出所有非空编组，每行一个开关，点击即可把组内节点在
「绕过（mode=4）」「禁用（mode=2）」与「恢复（mode=0）」之间切换。
支持默认 / 始终开启 1 个 / 最多开启 1 个三种互斥模式，以及关键词筛选、
快速勾选、排序、界面缩放与文字颜色；设置入口在标题栏「?」左侧的齿轮里，
界面深浅跟随 QG 配色，设置存在节点 properties 里随工作流保存。

节点无输入、无输出，仅作为 OUTPUT_NODE 提供一个可执行的空结果，
所有状态同步都由 web/qg_ignore_groups/index.js 在浏览器里完成。
"""

from comfy_api.latest import io


class QGIgnoreGroups(io.ComfyNode):
    """画布编组的批量启用 / 旁路 / 禁用开关面板。"""

    DESCRIPTION = (
        "A canvas controller that lists every non-empty group with an on/off switch. "
        "Toggling a row bypasses (mode 4) or disables (mode 2) every node inside that group, "
        "or restores them. Supports default / always-one / at-most-one modes, keyword and "
        "quick group filters, sorting, UI scale and text colour; the gear left of the title-bar "
        "help badge opens the settings and the interface follows the QG colour scheme. "
        "Pure front-end: no inputs, no outputs, settings are stored in node properties."
    )
    SEARCH_ALIASES = [
        "ignore groups", "group toggle", "bypass group", "disable group", "group switch",
        "忽略多组", "编组开关", "分组开关", "绕过编组", "禁用编组", "多组控制", "qg",
    ]

    @classmethod
    def define_schema(cls):
        return io.Schema(
            node_id="QG_IgnoreGroups",
            display_name="Ignore Groups",
            category="QG-tools/Workflow",
            description=cls.DESCRIPTION,
            search_aliases=cls.SEARCH_ALIASES,
            inputs=[],
            outputs=[],
            is_output_node=True,
        )

    @classmethod
    def execute(cls):
        return io.NodeOutput()


NODE_CLASS_MAPPINGS = {"QG_IgnoreGroups": QGIgnoreGroups}
NODE_DISPLAY_NAME_MAPPINGS = {"QG_IgnoreGroups": "Ignore Groups"}
