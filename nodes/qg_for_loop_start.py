# -*- coding: utf-8 -*-
"""QG_ForLoopStart —— For 循环起点（截图「For循环-起始」，零依赖自写）。

输入：总量 + 四个初始值；输出：流 / 索引 / 值1 / 值2 / 值3 / 值4 / 是否首轮 / 是否末轮 / 列表项。
"流" 是循环标记（自定义 QG_FLOW 类型），只用来把起点和 QG_ForLoopEnd 绑定，
不传数据。真正的回环与索引推进都在 QG_ForLoopEnd 里完成。
只依赖 ComfyUI 内核，不依赖任何外部插件。

P1 增强（2026-12-22）：
  - mode：simple（按 total 轮，默认，零改动）/ List（遍历 list 列表）。
  - is_first / is_last：首末轮标记，循环体可做初始化/收尾。
  - list_item：List 模式下当前列表项（simple 模式为 None）。
  - cache_iterations：迭代缓存开关（默认关，行为不变）。
"""
from comfy_api.latest import io


def _as_int(value):
    if isinstance(value, bool):
        return int(value)
    if isinstance(value, (int, float)):
        return int(value)
    try:
        return int(value)
    except Exception:
        return 0


def _as_list(value):
    """把可能是列表/张量/单值的输入统一成 Python list。"""
    if value is None:
        return []
    if isinstance(value, (list, tuple)):
        return list(value)
    if isinstance(value, str):
        return list(value)
    try:
        import torch
        if isinstance(value, torch.Tensor):
            return [value[i] for i in range(value.shape[0])]
    except ImportError:
        pass
    return [value]


class QGForLoopStart(io.ComfyNode):
    CATEGORY = "QG-tools/Loop"
    DESCRIPTION = (
        "For-loop start: total iterations plus four carried values; outputs flow, index, value1..4, "
        "is_first, is_last and list_item. Pair with QG For Loop End. Index starts at 0. IMPORTANT: connect "
        "the end node's output to a final output node, otherwise the loop is never triggered. "
        "mode=simple uses total; mode=List iterates a list. Zero-dependency, ComfyUI core only."
    )
    SEARCH_ALIASES = ["for loop start", "forloop", "循环开始", "for循环", "qg"]

    @classmethod
    def define_schema(cls):
        return io.Schema(
            node_id="QG_ForLoopStart",
            display_name="For Loop Start",
            category=cls.CATEGORY,
            description=cls.DESCRIPTION,
            search_aliases=cls.SEARCH_ALIASES,
            inputs=[
                io.Combo.Input("mode", options=["simple", "List"], default="simple", optional=True,
                               tooltip="simple: iterate total times. List: iterate over the list input."),
                io.Int.Input("total", default=1, min=0, max=100000, step=1,
                             display_name="total", tooltip="Number of iterations (simple mode)."),
                io.AnyType.Input("list", optional=True,
                                 tooltip="List to iterate in List mode (e.g. LoadImageFolder output)."),
                io.AnyType.Input("value1", optional=True, tooltip="Carried value 1."),
                io.AnyType.Input("value2", optional=True, tooltip="Carried value 2."),
                io.AnyType.Input("value3", optional=True, tooltip="Carried value 3."),
                io.AnyType.Input("value4", optional=True, tooltip="Carried value 4."),
                # 内部索引：由终点每轮回带 idx+1；循环体的 Math 等节点可读它做递增计算。
                io.Int.Input("idx", default=0, min=0, max=0x7FFFFFFFFFFFFFFF, step=1,
                             optional=True, advanced=True,
                             tooltip="Internal loop index, advanced by the loop end."),
                io.Boolean.Input("cache_iterations", default=False, advanced=True, optional=True,
                                 tooltip="Reuse unchanged iteration results from previous executions. Off by default."),
            ],
            outputs=[
                io.Custom("QG_FLOW").Output("flow", tooltip="Loop marker to QG For Loop End."),
                io.Int.Output("index", tooltip="Current index, starting at 0."),
                io.AnyType.Output("value1", tooltip="Carried value 1 at loop exit."),
                io.AnyType.Output("value2", tooltip="Carried value 2 at loop exit."),
                io.AnyType.Output("value3", tooltip="Carried value 3 at loop exit."),
                io.AnyType.Output("value4", tooltip="Carried value 4 at loop exit."),
                io.Boolean.Output("is_first", tooltip="True during the first iteration."),
                io.Boolean.Output("is_last", tooltip="True during the last iteration."),
                io.AnyType.Output("list_item", tooltip="Current item in List mode; None in simple mode."),
            ],
        )

    @classmethod
    def execute(cls, total=1, value1=None, value2=None, value3=None, value4=None, idx=0,
                mode="simple", list=None, cache_iterations=False):
        # total=0 时阻断 index 槽：否则贴在起点下游、靠 index 驱动的循环体
        # 节点（如 Math / SaveImage）会被内核正常调度一次，出现「0 轮却执行
        # 1 轮」的副作用（循环体里有 SaveImage 时会多存一张图）。
        # ExecutionBlocker 是内核原生机制：下游消费被阻断的槽时整个节点被跳过。
        # 只阻断 index、不阻断四个 value：终点直接接起点 value 时仍能输出
        # 初始值；若循环体 value 链上有节点，它拿的是 value 不是 blocker，会
        # 照常算一次，但该结果无人消费、不影响最终输出。

        # List 模式：总轮数取列表长度，当前项取第 idx 项。
        is_list_mode = (mode == "List")
        items = _as_list(list) if is_list_mode else []
        count = len(items) if is_list_mode else _as_int(total)
        current = _as_int(idx)
        is_first = (current == 0)
        is_last = (current >= count - 1) if count > 0 else True
        item = items[current] if (is_list_mode and 0 <= current < len(items)) else None

        if count <= 0:
            from comfy_execution.graph_utils import ExecutionBlocker
            return io.NodeOutput(
                "flow", ExecutionBlocker(None), value1, value2, value3, value4,
                is_first, is_last, item)
        return io.NodeOutput(
            "flow", current, value1, value2, value3, value4, is_first, is_last, item)

    @classmethod
    def fingerprint_inputs(cls, cache_iterations=False, **kwargs):
        """缓存策略：开启时返回 None（允许复用），关闭时返回 NaN（强制重算）。"""
        import math
        return None if cache_iterations else float("NaN")


NODE_CLASS_MAPPINGS = {"QG_ForLoopStart": QGForLoopStart}
NODE_DISPLAY_NAME_MAPPINGS = {"QG_ForLoopStart": "For Loop Start"}

__all__ = ["NODE_CLASS_MAPPINGS", "NODE_DISPLAY_NAME_MAPPINGS"]
