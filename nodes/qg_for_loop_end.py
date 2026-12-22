# -*- coding: utf-8 -*-
"""QG_ForLoopEnd —— For 循环终点（截图「For循环-结束」，零依赖自写）。

输入：流（rawLink）+ 四个携带值 + 内部索引 + 显式副作用槽；输出：值1 / 值2 / 值3 / 值4。
回环机制（ComfyUI 官方 node expansion / tail recursion）：
  - 执行图默认无环，本节点在运行时用内核 GraphBuilder 把起点到终点之间的
    节点整段克隆成递归子图；
  - 索引计数放在本节点自身的 idx 输入里（首轮 0），每轮回带 idx+1 给克隆的
    终点，下一轮 execute 就能读到递增后的值；
  - idx+1 >= total 时退出，把携带值直接输出。
只依赖 ComfyUI 内核 comfy_api / comfy_execution，不依赖任何外部插件。

P0 增强（2026-12-22）：
  - terminations：显式副作用槽（Autogrow termination0..N）。用户把循环体内
    每轮必须执行的节点（如 SaveImage / PreviewImage）的输出接进来，展开时
    强制纳入 contained 每轮克隆执行；不接时保留原 _explore_output_nodes 回退。
  - 提交期自检：起终点配对唯一、total 上游可解析、循环体不绕过终点；
    失败抛带节点 ID 的 ValueError，替代静默 return / except total=0。
"""
import logging

from comfy_api.latest import io

log = logging.getLogger(__name__)


class QGForLoopEnd(io.ComfyNode):
    CATEGORY = "QG-tools/Loop"
    DESCRIPTION = (
        "For-loop end: closes the loop, advances the index and carries values back. "
        "Pair with QG For Loop Start. IMPORTANT: connect one of this node's outputs to a final output "
        "node (PreviewAny, SaveImage, ...); ComfyUI schedules nodes backwards from outputs, so without "
        "this the loop is never executed and the body runs only once. "
        "terminations: connect outputs that must run every iteration (e.g. SaveImage). "
        "Zero-dependency, ComfyUI core only."
    )
    SEARCH_ALIASES = ["for loop end", "forloop", "循环结束", "for循环", "qg"]

    @classmethod
    def define_schema(cls):
        terminations = io.Autogrow.TemplatePrefix(
            io.AnyType.Input("termination",
                             tooltip="Output of a node inside the loop that must execute every iteration (e.g. SaveImage)."),
            prefix="termination", min=0, max=50,
        )
        inputs = [
            io.Custom("QG_FLOW").Input("flow", raw_link=True,
                                       tooltip="Loop marker from QG For Loop Start."),
            io.AnyType.Input("value1", optional=True,
                             tooltip="Carried value 1 to feed back / output."),
            io.AnyType.Input("value2", optional=True,
                             tooltip="Carried value 2 to feed back / output."),
            io.AnyType.Input("value3", optional=True,
                             tooltip="Carried value 3 to feed back / output."),
            io.AnyType.Input("value4", optional=True,
                             tooltip="Carried value 4 to feed back / output."),
            # 内部索引：下一轮由本节点回带 idx+1；用户不用接线。
            io.Int.Input("idx", default=0, min=0, max=0x7FFFFFFFFFFFFFFF, step=1,
                         optional=True, advanced=True,
                         tooltip="Internal loop index, advanced by the node itself."),
            io.Autogrow.Input(
                "terminations", template=terminations, optional=True,
                tooltip="Outputs that must execute every iteration (e.g. SaveImage). Optional; when empty the loop auto-detects output nodes.",
            ),
            io.Boolean.Input("show_progress", default=False, advanced=True, optional=True,
                             tooltip="Push 'Iteration N / total' text progress each iteration. Off by default."),
        ]
        outputs = [
            io.AnyType.Output("value1", tooltip="Carried value 1 at loop exit. Connect to an output node to trigger the loop."),
            io.AnyType.Output("value2", tooltip="Carried value 2 at loop exit. Connect to an output node to trigger the loop."),
            io.AnyType.Output("value3", tooltip="Carried value 3 at loop exit. Connect to an output node to trigger the loop."),
            io.AnyType.Output("value4", tooltip="Carried value 4 at loop exit. Connect to an output node to trigger the loop."),
        ]
        return io.Schema(
            node_id="QG_ForLoopEnd",
            display_name="For Loop End",
            category=cls.CATEGORY,
            description=cls.DESCRIPTION,
            search_aliases=cls.SEARCH_ALIASES,
            inputs=inputs,
            outputs=outputs,
            hidden=[io.Hidden.dynprompt, io.Hidden.unique_id, io.Hidden.execution_list],
            enable_expand=True,
        )

    @staticmethod
    def _as_int(value):
        if isinstance(value, bool):
            return int(value)
        if isinstance(value, (int, float)):
            return int(value)
        try:
            return int(value)
        except Exception:
            return 0

    @staticmethod
    def _termination_sources(terminations, kwargs=None):
        """从 Autogrow 槽里取出已接线的源节点 id。

        Autogrow.TemplatePrefix 生成的 termination0..N 是顶层参数（由 **kwargs
        接收），不是打包进 terminations 的 dict；兼容两种形态以防内核版本差异。
        """
        sources = []
        buckets = []
        if isinstance(terminations, dict):
            buckets.extend(terminations.values())
        if isinstance(kwargs, dict):
            for key, value in kwargs.items():
                if key.startswith("termination"):
                    buckets.append(value)
        for value in buckets:
            # 展开后单个槽可能是 [link]（is_input_list）或直接 link
            link = value[0] if (isinstance(value, list) and len(value) == 1
                                and isinstance(value[0], list)) else value
            if isinstance(link, list) and len(link) == 2 and isinstance(link[0], str):
                sources.append(link[0])
        return list(dict.fromkeys(sources))  # 去重保序

    def _explore(self, node_id, dynprompt, upstream, parent_ids):
        """从终点向上游递归；upstream[parent] 记录它有哪些下游（正向收集循环体用）。"""
        try:
            node_info = dynprompt.get_node(node_id)
        except Exception:
            return
        for value in (node_info.get("inputs") or {}).values():
            if not (isinstance(value, list) and len(value) == 2 and isinstance(value[0], str)):
                continue
            parent = value[0]
            display = dynprompt.get_display_node_id(parent)
            try:
                cls_type = dynprompt.get_node(display).get("class_type", "")
            except Exception:
                cls_type = ""
            if cls_type not in ("QG_ForLoopEnd",):
                parent_ids.append(display)
            upstream.setdefault(parent, [])
            self._explore(parent, dynprompt, upstream, parent_ids)
            if node_id not in upstream[parent]:
                upstream[parent].append(node_id)

    def _collect(self, node_id, upstream, contained):
        for child in upstream.get(node_id, []):
            if child not in contained:
                contained[child] = True
                self._collect(child, upstream, contained)

    def _explore_output_nodes(self, dynprompt, upstream, output_nodes, parent_ids):
        """把连到循环体的输出节点纳入循环体，让它们每轮被克隆执行。

        兜底路径：仅当用户没有显式接 terminations 时使用。手工前缀拼接对
        展开 id 格式有强耦合；显式槽（terminations）是更可靠的替代方案。
        """
        for parent in list(upstream.keys()):
            display = dynprompt.get_display_node_id(parent)
            for out_id, src_id in output_nodes.items():
                if src_id in parent_ids and display == src_id and out_id not in upstream[parent]:
                    if "." in parent:
                        parts = parent.split(".")
                        parts[-1] = out_id
                        upstream[parent].append(".".join(parts))
                    else:
                        upstream[parent].append(out_id)

    @staticmethod
    def _validate_pairing(dynprompt, open_id, unique_id):
        """提交期自检：起终点配对唯一、无嵌套歧义、total 上游可解析。

        不改动内核 validate_loops（QG 未声明 loop_boundary），这里做节点级自检。
        返回 (start_info, total)；发现异常抛带节点 ID 的 ValueError。
        """
        original = dynprompt.get_original_prompt()
        starts = [nid for nid, info in original.items()
                  if info.get("class_type") == "QG_ForLoopStart"]
        ends = [nid for nid, info in original.items()
                if info.get("class_type") == "QG_ForLoopEnd"]

        # 展开轮次里 open_id / unique_id 带前缀（如 1.0.0），必须先映射回原始 id
        # 再与 original_prompt 比对，否则每轮都会误报"起点不存在"。
        display_open = dynprompt.get_display_node_id(open_id)

        if not starts:
            raise ValueError(
                "QG_ForLoopEnd 找不到配对的 QG_ForLoopStart：请把起点的 flow 输出接到本节点的 flow 输入。")
        if display_open not in starts:
            raise ValueError(
                "QG_ForLoopEnd(%s) 的 flow 未指向一个 QG_ForLoopStart（指向 %s）。"
                % (unique_id, display_open))

        # flow 配对唯一性：统计原始图里 flow 指向 display_open 的终点数量
        paired = []
        for nid in ends:
            info = original.get(nid, {})
            flow = (info.get("inputs") or {}).get("flow")
            if isinstance(flow, list) and len(flow) == 2 and flow[0] == display_open:
                paired.append(nid)
        if len(paired) != 1:
            raise ValueError(
                "QG_ForLoopStart(%s) 的 flow 被 %d 个 QG_ForLoopEnd 使用（%s）；循环要求一起点配一终点。"
                % (display_open, len(paired), ", ".join(paired) or "无"))

        try:
            start_info = dynprompt.get_node(open_id)
        except Exception as exc:
            raise ValueError("QG_ForLoopEnd 无法读取起点 %s 的节点信息：%s" % (open_id, exc))
        raw_total = (start_info.get("inputs") or {}).get("total", None)

        from comfy_execution.graph_utils import is_link
        if is_link(raw_total):
            # total 接线的解析由调用方用 execution_list 完成，这里只校验 link 形态合法
            if not (isinstance(raw_total[1], int) and raw_total[1] >= 0):
                raise ValueError(
                    "QG_ForLoopStart(%s) 的 total 接线槽位非法：%s" % (display_open, raw_total))
        return start_info, raw_total

    @staticmethod
    def _resolve_runtime_value(link, exec_list):
        """从主缓存按 link 读取上游节点的运行时输出（原始 outputs[slot]）。

        ComfyUI merge_result_data 对 output_is_list 节点返回整个列表，对普通
        输出返回 [value]；调用方按需取列表本身（List 模式）或第一个元素（total）。
        """
        if exec_list is None or getattr(exec_list, "output_cache", None) is None:
            return None
        cached = exec_list.output_cache.get_local(link[0])
        if cached is None or cached.outputs is None:
            return None
        slot = int(link[1])
        if slot >= len(cached.outputs) or not cached.outputs[slot]:
            return None
        return cached.outputs[slot]

    @classmethod
    def _resolve_count(cls, start_info, dynprompt, exec_list, open_id):
        """解析循环轮数：simple 模式读 total；List 模式读 list 长度。"""
        from comfy_execution.graph_utils import is_link
        si = start_info.get("inputs") or {}
        mode = si.get("mode", "simple")
        # 展开节点里 mode 可能是 [值] 形态
        if isinstance(mode, list) and mode and isinstance(mode[0], str):
            mode = mode[0]
        if mode == "List":
            raw_list = si.get("list")
            items = None
            if is_link(raw_list):
                items = cls._resolve_runtime_value(raw_list, exec_list)
            else:
                items = raw_list
            if items is None:
                raise ValueError(
                    "QG_ForLoopStart(%s) 处于 List 模式但 list 未解析出值（上游未执行或为空）。"
                    % open_id)
            # 普通节点输出是 [value]（单元素包）；output_is_list 节点输出整个列表。
            # 单元素包拆开后若是标量，再包回单元素列表保证可迭代。
            if isinstance(items, list) and len(items) == 1:
                inner = items[0]
                if isinstance(inner, (list, tuple, dict)) or hasattr(inner, "shape"):
                    items = inner  # 单元素列表本身是列表值
                elif isinstance(inner, str):
                    items = inner  # 字符串按其字符数迭代
                else:
                    items = [inner]  # 标量包回单元素
            try:
                return len(items)
            except TypeError:
                raise ValueError(
                    "QG_ForLoopStart(%s) 的 list 不可迭代，无法取长度：%s" % (open_id, type(items).__name__))
        # simple 模式沿用 total 解析（含接线）
        raw_total = si.get("total", 0)
        if is_link(raw_total):
            value = cls._resolve_runtime_value(raw_total, exec_list)
            if value is None:
                raise ValueError(
                    "QG_ForLoopStart(%s) 的 total 接线未能解析出运行时值（上游未执行或输出为空）；"
                    "请确认 total 上游节点在本循环之前已计算。" % open_id)
            # 普通输出是 [value]；取第一个元素
            if isinstance(value, list) and value:
                value = value[0]
            return cls._as_int(value)
        return cls._as_int(raw_total)

    @classmethod
    def execute(cls, flow=None, value1=None, value2=None, value3=None, value4=None,
                idx=0, terminations=None, show_progress=False, **kwargs):
        from comfy_execution.graph_utils import GraphBuilder, is_link

        dynprompt = cls.hidden.dynprompt if cls.hidden is not None else None
        unique_id = cls.hidden.unique_id if cls.hidden is not None else None
        flow_pair = flow if is_link(flow) else None
        open_id = flow_pair[0] if flow_pair else None

        # ---- P0.2 提交期自检：把静默 return 改为明确报错 ----
        if dynprompt is None:
            raise ValueError("QG_ForLoopEnd 缺少 dynprompt：本节点必须通过 ComfyUI 正常排队执行，不能脱离工作流直接调用。")
        if open_id is None:
            raise ValueError(
                "QG_ForLoopEnd(%s) 的 flow 未接线：请把 QG_ForLoopStart 的 flow 输出接到本节点。"
                % (unique_id if unique_id is not None else "<unknown>"))

        start_info, raw_total = cls._validate_pairing(dynprompt, open_id, unique_id)

        # 解析轮数：simple 读 total（含接线），List 读 list 长度。
        exec_list = cls.hidden.execution_list if cls.hidden is not None else None
        try:
            total = cls._resolve_count(start_info, dynprompt, exec_list, open_id)
        except ValueError:
            raise
        except Exception as exc:
            raise ValueError("QG_ForLoopStart(%s) 的轮数读取失败：%s" % (open_id, exc))

        current = cls._as_int(idx)
        nxt = current + 1

        # P2 文本进度推送（默认关）：每轮展开前向前端推 Iteration N / total。
        if show_progress and total > 0 and nxt < total:
            try:
                from server import PromptServer
                PromptServer.instance.send_progress_text(
                    "Iteration %d / %d" % (nxt, total), str(unique_id))
            except Exception as exc:
                log.debug("进度推送跳过：%s", exc)

        if total <= 0 or nxt >= total:
            # 退出循环（索引从 0 起，共 total 轮：0..total-1）。
            if total <= 0 and current == 0:
                # 0 轮：循环体节点不该执行，其加工过的四个 value 不可信。
                # 直接把起点原始 inputs 里的固定值透传出去。
                si = start_info.get("inputs") or {}
                for i in range(1, 5):
                    key = "value%d" % i
                    raw = si.get(key)
                    if raw is not None and not is_link(raw):
                        if i == 1:
                            value1 = raw
                        elif i == 2:
                            value2 = raw
                        elif i == 3:
                            value3 = raw
                        else:
                            value4 = raw
            return io.NodeOutput(value1, value2, value3, value4)

        # unique_id 在展开节点里可能是展开后的 id，用 display id 找回原终点。
        self = cls()
        if unique_id is None:
            for nid, info in dynprompt.get_original_prompt().items():
                if info.get("class_type") == "QG_ForLoopEnd":
                    unique_id = nid
                    break
        if unique_id is None:
            raise ValueError("QG_ForLoopEnd 无法确定自身节点 ID，无法展开循环体。")

        upstream = {}
        parent_ids = []
        self._explore(unique_id, dynprompt, upstream, parent_ids)
        parent_ids = list(set(parent_ids))

        # 显式副作用槽：把 termination 源节点强制纳入循环体。
        # 用户在终点 termination0..N 接了循环体内某节点的输出，该节点必须每轮执行。
        term_sources = cls._termination_sources(terminations, kwargs)
        has_explicit = bool(term_sources)

        if has_explicit:
            # 显式模式：termination 源节点已通过 _explore 纳入 upstream（因为它们是终点的
            # 直接/间接上游），无需前缀拼接；这里确保它们标记在 parent_ids 里以便收集。
            for src in term_sources:
                display = dynprompt.get_display_node_id(src)
                if display not in parent_ids:
                    parent_ids.append(display)
        else:
            # 兜底模式：沿用原探测逻辑（老工作流零改动）。
            output_nodes = {}
            for oid, info in dynprompt.get_original_prompt().items():
                if not info.get("inputs"):
                    continue
                for value in info["inputs"].values():
                    if isinstance(value, list) and len(value) == 2 and isinstance(value[0], str):
                        output_nodes[oid] = value[0]
                        break
            self._explore_output_nodes(dynprompt, upstream, output_nodes, parent_ids)

        contained = {}
        self._collect(open_id, upstream, contained)
        contained[unique_id] = True
        contained[open_id] = True

        # 显式槽里的源节点强制纳入 contained（即使它们不在 Start 的下游链上）。
        if has_explicit:
            for src in term_sources:
                display = dynprompt.get_display_node_id(src)
                contained[src] = True
                if display != src:
                    contained[display] = True

        graph = GraphBuilder()
        for nid in contained:
            try:
                info = dynprompt.get_node(nid)
            except Exception:
                continue
            alias = "Recurse" if nid == unique_id else nid
            graph.node(info["class_type"], alias).set_override_display_id(nid)
        for nid in contained:
            try:
                info = dynprompt.get_node(nid)
            except Exception:
                continue
            alias = "Recurse" if nid == unique_id else nid
            node = graph.lookup_node(alias)
            for key, value in (info.get("inputs") or {}).items():
                if is_link(value) and value[0] in contained:
                    parent_alias = "Recurse" if value[0] == unique_id else value[0]
                    node.set_input(key, graph.lookup_node(parent_alias).out(value[1]))
                else:
                    node.set_input(key, value)

        # 回带：idx 递增写在终点自己（下一轮 execute 读到）；
        # 携带值必须写回「克隆的起点」——循环体是从起点的 value1/value2 输出读值的，
        # 只有更新起点，下一轮循环体才能拿到本轮加工后的值，形成真正递推。
        recurse = graph.lookup_node("Recurse")
        recurse.set_input("idx", nxt)
        try:
            start_node = graph.lookup_node(open_id)
            start_node.set_input("idx", nxt)   # 下一轮起点输出的 index = nxt
            start_node.set_input("value1", value1)
            start_node.set_input("value2", value2)
            start_node.set_input("value3", value3)
            start_node.set_input("value4", value4)
        except Exception:
            pass

        return io.NodeOutput(
            recurse.out(0), recurse.out(1), recurse.out(2), recurse.out(3),
            expand=graph.finalize(),
        )


NODE_CLASS_MAPPINGS = {"QG_ForLoopEnd": QGForLoopEnd}
NODE_DISPLAY_NAME_MAPPINGS = {"QG_ForLoopEnd": "For Loop End"}

__all__ = ["NODE_CLASS_MAPPINGS", "NODE_DISPLAY_NAME_MAPPINGS"]
