# -*- coding: utf-8 -*-
"""QG_WorkflowSwitches — 一张小卡片，把工作流拆成几段，随时整段关掉或打开。

2026-12-22 起完全自写：参考 ComfyUI-AusBoss「Workflow Switches 🆎」的用法
（MIT），代码整体重写。对外契约保持不变：节点 ID `QG_WorkflowSwitches`、
显示名、分类、description / 搜索别名、V3 schema（零输入零输出）以及
`execute()` 返回空 `io.NodeOutput()`。

后端只是一个注册壳：真正的面板、规则与存档全在前端（web/workflow_switches/
index.js 与 web/shared/workflow_switches.mjs）。前端把本节点标成 virtual，
它永远不会进入 prompt；即便某个 API prompt 还是点了它，也因为没有输入、
没有输出、不是输出节点而不会被执行。这里保留一个字面量映射键，是为了让
注册表扫描器和「安装缺失自定义节点」能凭使用它的工作流找到本包。

卡片里每个开关管一组节点（比如一个框和它的 Save），每个分组也可以有自己
的一行。关＝绕过管理的节点（或静音，可设置），开＝重新运行。开关还能
只改参数而不动节点：记住所选节点在「开」和「关」两侧各存的值，点一下就
把 Steps 改成 8、把一行 LoRA 打开。真值始终在节点自己的 mode 与控件值里，
这里只在节点 properties 里记下每个开关管哪些节点、记住的值和设置。
"""

from __future__ import annotations

from comfy_api.latest import io


class QGWorkflowSwitches(io.ComfyNode):
    CATEGORY = "QG-tools/Workflow"
    DESCRIPTION = (
        "Switch parts of a workflow off and on from one small card. Select "
        "the nodes that make up a part, such as a box and its Save, and "
        "press + Switch: they get one off | on switch with a name you "
        "choose. Every group can have a switch of its own too. Off bypasses "
        "the nodes, so the picture still passes through to the next step (or "
        "mutes them - a setting). On runs them again. A switch can also "
        "change settings instead of turning nodes off: save what the nodes "
        "hold for on and for off, and one click sets Steps to 8 and turns a "
        "LoRA row on. Press Done and the node shrinks to the labels and "
        "their switches. It never runs and has no wires."
    )
    SEARCH_ALIASES = [
        "switch",
        "toggle",
        "bypass",
        "mute",
        "on off",
        "enable",
        "disable",
        "groups",
        "group bypass",
        "stages",
        "parts",
        "sections",
        "preset",
        "fast mode",
        "qg",
    ]

    @classmethod
    def define_schema(cls):
        # 零输入零输出：整张卡片是纯前端面板，前端把它标成 virtual 不进 prompt。
        return io.Schema(
            node_id="QG_WorkflowSwitches",
            display_name="Workflow Switches",
            category="QG-tools/Workflow",
            description=cls.DESCRIPTION,
            search_aliases=cls.SEARCH_ALIASES,
            inputs=[],
            outputs=[],
        )

    @classmethod
    def execute(cls):
        # 永远走不到：前端不让它进 prompt，且没有输出，没有任何节点能要求它执行。
        return io.NodeOutput()


NODE_CLASS_MAPPINGS = {"QG_WorkflowSwitches": QGWorkflowSwitches}
NODE_DISPLAY_NAME_MAPPINGS = {"QG_WorkflowSwitches": "Workflow Switches"}

__all__ = ["NODE_CLASS_MAPPINGS", "NODE_DISPLAY_NAME_MAPPINGS"]
