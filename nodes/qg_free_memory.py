# -*- coding: utf-8 -*-
"""QG_FreeMemory — 任意一根线原样透传，经过时顺手释放显存。

2026-12-22 起完全自写：参考 ComfyUI-AusBoss「Free Memory 🆎」的用法（MIT），
代码整体重写。

对外契约保持不变：节点 ID `QG_FreeMemory`、V3 schema（通配输入 value，带
forceInput；单路通配输出 value）、description / tooltip / 搜索别名、
`free_gpu_memory()` 函数名与返回结构、`WILDCARD` 别名指向全包唯一的
`_qg_any_type.ANY`、控制台日志前缀 `[QG-tools] Free Memory:`。

两件事：
  * 任意类型的值原样透传（不复制、不包装）；
  * 节点执行的那一刻尽力释放显存，返回成功执行的步骤名列表。

释放计划由四步组成：卸掉已加载模型、清 ComfyUI 的模型缓存、回收 Python
垃圾、清 CUDA 缓存。四步彼此独立且全部 fail-soft —— 缺 ComfyUI 内核、
接口改名、没有 CUDA，都只少记一条，不抛异常，线仍照常通过。模块顶层不
导入 comfy / torch，保证在缺少运行时的环境里也能被安全加载。
"""

from __future__ import annotations

from comfy_api.latest import io

from ._qg_any_type import ANY

# 通配输入/输出类型统一用全包的 ANY 实现（== 恒真、!= 恒假、可哈希）。
WILDCARD = ANY

_DESCRIPTION = (
    "Passes any wire through unchanged and, on the way, unloads ComfyUI's "
    "cached models and empties the CUDA cache. Put it between a heavy stage "
    "and the next one when the second keeps running out of VRAM. Every "
    "release step is best-effort: if a core API is missing or renamed, that "
    "step is skipped and the wire still flows. Like any node it only runs "
    "when its input changes, so it never breaks caching downstream."
)

_SEARCH_ALIASES = [
    "free vram",
    "purge vram",
    "unload models",
    "empty cache",
    "释放显存",
    "清显存",
    "qg",
]

_VALUE_TIP = (
    "Any wire: image, latent, model, text, number. Memory is freed when this "
    "node runs, then the value carries on unchanged."
)

_OUTPUT_TIP = "The input, passed through untouched."


def _unload_models() -> bool:
    """卸掉所有已加载的模型；comfy 不在或接口改名时返回 False。"""
    import comfy.model_management as model_management

    model_management.unload_all_models()
    return True


def _empty_model_cache() -> bool:
    """清空 ComfyUI 自己的模型缓存（软释放，不卸模型）。"""
    import comfy.model_management as model_management

    model_management.soft_empty_cache()
    return True


def _collect_garbage() -> bool:
    """回收 Python 侧的循环引用与悬空对象。"""
    import gc

    gc.collect()
    return True


def _empty_cuda_cache() -> bool:
    """清 CUDA 缓存；没有可用 CUDA 时视为该步未执行。"""
    import torch

    if not torch.cuda.is_available():
        return False
    torch.cuda.empty_cache()
    return True


# 顺序即执行顺序，也是日志里步骤名的排列顺序。
_RELEASE_PLAN = (
    ("unloaded models", _unload_models),
    ("emptied the model cache", _empty_model_cache),
    ("collected garbage", _collect_garbage),
    ("emptied the CUDA cache", _empty_cuda_cache),
)


def _attempt(step) -> bool:
    """跑一步释放动作；任何异常都吞掉并当作未做。"""
    try:
        return bool(step())
    except Exception:
        return False


def free_gpu_memory() -> list:
    """尽力释放模型占用的显存与各类缓存。

    返回成功完成的步骤名列表，供控制台日志一行打印。每一步都独立且
    fail-soft：缺 comfy、接口改名或没有 CUDA 时，只是少记一条。
    """
    finished = []
    for label, step in _RELEASE_PLAN:
        if _attempt(step):
            finished.append(label)
    return finished


class QGFreeMemory(io.ComfyNode):
    """在链路中间释放显存，同时不打断这根线。"""

    CATEGORY = "QG-tools/Workflow"
    DESCRIPTION = _DESCRIPTION
    SEARCH_ALIASES = _SEARCH_ALIASES

    @classmethod
    def define_schema(cls):
        return io.Schema(
            node_id="QG_FreeMemory",
            display_name="Free Memory",
            category="QG-tools/Workflow",
            description=cls.DESCRIPTION,
            search_aliases=cls.SEARCH_ALIASES,
            inputs=[
                # 通配输入必须带 forceInput，否则前端会多画一个填了也没
                # 用的文本框。V3 的 AnyType.Input 没有 force_input 形参，
                # 通过 extra_dict 产出 V1 的 forceInput: true。
                io.AnyType.Input(
                    "value",
                    extra_dict={"forceInput": True},
                    tooltip=_VALUE_TIP,
                ),
            ],
            outputs=[
                io.AnyType.Output("value", tooltip=_OUTPUT_TIP),
            ],
        )

    @classmethod
    def execute(cls, value):
        finished = free_gpu_memory()
        summary = ", ".join(finished) if finished else "nothing to free"
        # 控制台日志只打 ASCII，避免不同终端编码下乱码。
        print("[QG-tools] Free Memory: %s." % summary)
        return io.NodeOutput(value)


NODE_CLASS_MAPPINGS = {"QG_FreeMemory": QGFreeMemory}
NODE_DISPLAY_NAME_MAPPINGS = {"QG_FreeMemory": "Free Memory"}

__all__ = ["NODE_CLASS_MAPPINGS", "NODE_DISPLAY_NAME_MAPPINGS"]
