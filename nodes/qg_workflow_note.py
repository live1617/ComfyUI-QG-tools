"""工作流说明卡 —— 让一份共享工作流自己把话说清楚。

整张卡片就是一层呈现面：标题横幅、一段 Markdown 用法说明、需要的模型
（带下载按钮与各自放的目录）、依赖的节点包，以及作者的链接。前端会拿
模型文件和节点包逐条对照本机安装情况、标出已装还是缺失，于是别人拿到
一份工作流，第一跑之前就知道还差什么。

后端只留一个隐藏的 STRING 控件存整张卡片的 JSON，因此保存 / 载入 / 撤销 /
API 格式都走 LiteGraph 默认路径。节点没有任何输出，不参与执行，永远不进
prompt 图。

本节点的实现为自写（2026-12-18 整份重写数据层与前端）；早期设计参考过
同类说明卡节点的用法，具体出处见 NODE-ORIGINS.md。
"""

from __future__ import annotations

from comfy_api.latest import io


class QGWorkflowNote(io.ComfyNode):
    CATEGORY = "QG-tools/Workflow"
    DESCRIPTION = (
        "A workflow card for sharing: a big title, a Markdown how-to, the "
        "models the workflow needs with download buttons and the folder "
        "each goes in, the node packs it depends on, and your links. Each "
        "model and pack row is checked against this install and marked "
        "installed or missing, so whoever opens the workflow sees exactly "
        "what is left to set up. Click the pencil to edit; switch to the "
        "banner layout for a plain title label. Nothing runs — the node has "
        "no outputs."
    )
    SEARCH_ALIASES = [
        "note",
        "readme",
        "workflow note",
        "model links",
        "download models",
        "label",
        "title",
        "banner",
        "credits",
        "qg",
    ]

    @classmethod
    def define_schema(cls):
        # 零输出：整张卡片是纯前端呈现，node 不进 prompt 图。note 是隐藏的
        # JSON 存档控件，前端铅笔编辑器写回这里。
        return io.Schema(
            node_id="QG_WorkflowNote",
            display_name="Workflow Note",
            category="QG-tools/Workflow",
            description=cls.DESCRIPTION,
            search_aliases=cls.SEARCH_ALIASES,
            inputs=[
                io.String.Input(
                    "note",
                    multiline=True,
                    default="{}",
                    tooltip=(
                        "The card as JSON: title, subtitle, author, "
                        "Markdown body, model rows, node-pack rows and "
                        "links. The pencil on the card edits it; this "
                        "field is the storage behind that editor."
                    ),
                ),
            ],
            outputs=[],
        )

    @classmethod
    def execute(cls, note="{}"):
        # Never reached: with no outputs and OUTPUT_NODE unset the node is
        # not part of any prompt. Kept so the class is a complete node.
        return io.NodeOutput()


NODE_CLASS_MAPPINGS = {"QG_WorkflowNote": QGWorkflowNote}
NODE_DISPLAY_NAME_MAPPINGS = {"QG_WorkflowNote": "Workflow Note"}

__all__ = ["NODE_CLASS_MAPPINGS", "NODE_DISPLAY_NAME_MAPPINGS"]
