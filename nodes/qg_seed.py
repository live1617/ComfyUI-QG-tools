# -*- coding: utf-8 -*-
"""QG_Seed — 一个种子单独走一根 INT 线，并且记得自己真正跑过哪些值。

2026-12-22 起完全自写：参考 ComfyUI-AusBoss「Seed 🆎」的卡片交互与
rgthree-comfy「Seed」的取值/哨兵思路（均 MIT），前后端代码整体重写。

契约保持不变：节点 ID `QG_Seed`、V3 schema、输入输出名与范围、
`control_after_generate` 挂接、`ui.seed` 回包格式，以及存档兼容
（v0.8.4 的 -1 / -2 / -3 哨兵由前端在加载时翻译）。

后端只做两件事：
  * 把种子数字原样放到输出线上；
  * 通过 `ui.seed` 回传「这一次真正用的值」——随机值模式下前端框里
    可能已经换成下一枚种子了，历史记录必须以回包为准。
"""

from comfy_api.latest import io

# 64 位无符号整数上限，与存档/契约一致。
MAX_SEED = (1 << 64) - 1

_DESCRIPTION = (
    "One seed on its own INT wire, so several samplers share a number and a "
    "shared workflow can pin the exact seed that made its result. The card "
    "on the node shows the seed, a Random / Fixed / Step switch that decides "
    "what happens after each queue, and the seeds this node actually ran "
    "with. Because Random replaces the number the moment a run is queued, "
    "the node reports the seed it really used: the line under the box shows "
    "it, Use last puts it back into the box and pins it, and the history "
    "menu keeps the last few."
)

_SEED_TIP = (
    "The seed sent downstream. The card's Random / Fixed / Step switch "
    "decides what happens after each queue: Random draws a new one, "
    "Fixed keeps it, Step adds or subtracts 1."
)

_OUTPUT_TIP = "The seed this run actually used."

_SEARCH_ALIASES = ["seed", "random seed", "last seed", "种子", "随机", "qg"]


class QGSeed(io.ComfyNode):
    CATEGORY = "QG-tools/Logic"
    DESCRIPTION = _DESCRIPTION
    SEARCH_ALIASES = _SEARCH_ALIASES

    @classmethod
    def define_schema(cls):
        return io.Schema(
            node_id="QG_Seed",
            display_name="Seed",
            category="QG-tools/Logic",
            description=cls.DESCRIPTION,
            search_aliases=cls.SEARCH_ALIASES,
            inputs=[
                io.Int.Input(
                    "seed",
                    default=0,
                    min=0,
                    max=MAX_SEED,
                    # 让前端自动挂「生成后控制」；卡片接管后把它藏起来，
                    # 但存档与 API 仍沿用这个控件名。
                    control_after_generate=True,
                    tooltip=_SEED_TIP,
                ),
            ],
            outputs=[
                # 输出名按存档契约写成大写 SEED，不能回落到默认 INT。
                io.Int.Output("SEED", tooltip=_OUTPUT_TIP),
            ],
        )

    @classmethod
    def execute(cls, seed):
        # 队列里的值通过 ui 回传：即使随机值模式已把框里的数字换掉，
        # 前端仍能拿到本次实际运行的那一枚。
        return io.NodeOutput(seed, ui={"seed": [seed]})


NODE_CLASS_MAPPINGS = {"QG_Seed": QGSeed}
NODE_DISPLAY_NAME_MAPPINGS = {"QG_Seed": "Seed"}
