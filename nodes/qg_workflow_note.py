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

import os

from comfy_api.latest import io

try:
    from server import PromptServer
    from aiohttp import web
except Exception:  # not inside ComfyUI (local self-test): degrade quietly
    PromptServer = None  # type: ignore[assignment]
    web = None  # type: ignore[assignment]

# 与 Markdown 阅读器路由同款：PromptServer.instance 是实例属性，在 __init__ 里
# 才挂上，类上没有；先按类取实例，再按实例取 routes，不能合成一步。
_server = getattr(PromptServer, "instance", None) if PromptServer else None
routes = getattr(_server, "routes", None)

# 读模型目录的额外搜索路径（extra_model_paths.yaml、Stability Matrix 等启动器
# 的共享目录）。只回传路径本身，用来在说明卡的目录标题下注明「另读自 …」。
ROUTE_SHARED_FOLDERS = "/qg-tools/workflow_note/folders"

# 与前端 web/workflow_note/index.js 的 NON_MODEL_FOLDERS 保持一致：/models 会
# 把配置、输出、字体等非模型目录也列出来，它们不参与卡片检测，也不需要列共享路径。
_NON_MODEL_FOLDERS = {
    "configs", "custom_nodes", "datasets", "input", "kjnodes_fonts", "luts",
    "output", "saved_prompts", "temp", "vhs_video_formats",
}


def _under_dir(path, root):
    try:
        return os.path.commonpath([path, root]).lower() == root.lower()
    except ValueError:
        return False


def _shared_folder_paths():
    """每个模型目录里不在默认 models 树下的搜索路径。

    默认树（ComfyUI/models/<目录>）不列：卡片的目录标题已经写着它。只列
    额外并入的目录（如 D:/comfyui/models/text_encoders、Shared/Lora），
    用户才知道文件实际从哪里被读到、新文件该放哪里。output / temp / input
    这些非模型目录里被别的插件挂上的搜索路径不列，免得卡片上冒出噪音。
    """
    try:
        import folder_paths
    except Exception:
        return {}
    models_dir = getattr(folder_paths, "models_dir", "")
    table = getattr(folder_paths, "folder_names_and_paths", None)
    if not isinstance(models_dir, str) or not models_dir or not isinstance(table, dict):
        return {}
    root = os.path.abspath(models_dir)
    skip_roots = []
    for getter in ("get_output_directory", "get_temp_directory", "get_input_directory"):
        fn = getattr(folder_paths, getter, None)
        try:
            value = fn() if callable(fn) else None
        except Exception:
            value = None
        if isinstance(value, str) and value:
            skip_roots.append(os.path.abspath(value))
    shared = {}
    for name, entry in table.items():
        if not isinstance(name, str) or name.lower() in _NON_MODEL_FOLDERS:
            continue
        paths = entry[0] if isinstance(entry, (tuple, list)) and entry else []
        extra = []
        for path in paths:
            if not isinstance(path, str) or not path:
                continue
            full = os.path.abspath(path)
            if _under_dir(full, root) or any(_under_dir(full, skip) for skip in skip_roots):
                continue
            extra.append(full.replace("\\", "/"))
        if extra:
            shared[name] = extra
    return shared


def _register_routes():
    """Attach the shared-folder route once. Safe to call more than once."""
    if routes is None or web is None:
        return
    if getattr(routes, "_qg_workflow_note_routes", False):
        return
    routes._qg_workflow_note_routes = True

    @routes.get(ROUTE_SHARED_FOLDERS)
    async def qg_workflow_note_folders(request):
        try:
            folders = _shared_folder_paths()
        except Exception:
            # 路径信息只是卡片上的辅助说明：读不到时回空表，卡片照常工作。
            return web.json_response({"ok": False, "folders": {}}, status=500)
        return web.json_response({"ok": True, "folders": folders})


_register_routes()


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
