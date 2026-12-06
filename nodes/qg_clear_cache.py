# -*- coding: utf-8 -*-
"""QG_ClearCache - pass any wire through and schedule ComfyUI's cache purge.

This is the *deferred* counterpart of ``QG_FreeMemory``:

* ``QG_FreeMemory`` frees immediately, inside its own ``execute`` - models are
  unloaded and the CUDA cache is emptied while the graph is still running.
* ``QG_ClearCache`` only raises the same flags that ``POST /free`` sets, so the
  actual work happens in ComfyUI's prompt worker right after the current prompt
  finishes. That is exactly what the two buttons at the top of ComfyUI-Manager
  do, which makes this node the right choice when you want the cleanup to land
  *between* runs rather than mid-graph.

The two flags, and what the worker does with them (``main.py``):

* ``free_memory``    -> ``e.reset()`` clears the execution/node cache.
* ``unload_models``  -> ``model_management.unload_all_models()``.

Note that the worker reads ``flags.get("unload_models", free_memory)``: asking
for the execution-cache purge alone also unloads models, because a model that
is no longer referenced by a cached node is not worth keeping. That is core
behaviour, not something this node decides.

Every step is fail-soft: no ``PromptServer`` (headless import, tests), no
``prompt_queue`` attribute on some future version, or a renamed flag each just
skips and the wire still flows. A cache node that raises would be worse than
useless - it would take the whole graph down.
"""

from __future__ import annotations

from comfy_api.latest import io

from ._qg_any_type import ANY

WILDCARD = ANY


class QGClearCache(io.ComfyNode):
    """Pass any wire through and raise ComfyUI's free-cache flags."""

    CATEGORY = "QG-tools/Workflow"
    DESCRIPTION = (
        "Passes any wire through unchanged and, when the prompt finishes, asks "
        "ComfyUI to release cached models and/or the execution cache - the same "
        "two operations as the buttons at the top of ComfyUI-Manager. Unlike "
        "Free Memory, which releases immediately, this one only sets the flags "
        "and lets the prompt worker do the work between runs. Both switches are "
        "best-effort: if the queue is unavailable the wire still flows."
    )
    SEARCH_ALIASES = [
        "clear cache", "free cache", "purge cache", "unload models",
        "release cache", "清理缓存", "清除缓存", "清缓存", "释放缓存", "qg",
    ]

    @classmethod
    def define_schema(cls):
        # A wildcard input without forceInput draws a text box that goes
        # nowhere; V3's AnyType.Input has no force_input argument, so it goes
        # through extra_dict to produce the V1 forceInput flag.
        return io.Schema(
            node_id="QG_ClearCache",
            display_name="Clear Cache",
            category="QG-tools/Workflow",
            description=cls.DESCRIPTION,
            search_aliases=cls.SEARCH_ALIASES,
            inputs=[
                io.AnyType.Input(
                    "value",
                    extra_dict={"forceInput": True},
                    tooltip=(
                        "Any wire: image, latent, model, text, number. The value "
                        "carries on unchanged; nothing is inspected or altered."
                    ),
                ),
                io.Boolean.Input(
                    "clear_cache",
                    default=True,
                    tooltip=(
                        "Also clear the execution/node cache after this prompt "
                        "(the 'free_memory' flag). Note that the prompt worker "
                        "unloads models too when this is on, because cached "
                        "models would no longer be referenced."
                    ),
                ),
                io.Boolean.Input(
                    "clear_models",
                    default=True,
                    tooltip=(
                        "Unload all models after this prompt (the 'unload_models' "
                        "flag). Turn both switches off to use the node as a plain "
                        "pass-through."
                    ),
                ),
            ],
            outputs=[
                io.AnyType.Output(
                    "value",
                    tooltip="The input, passed through untouched.",
                ),
            ],
        )

    @classmethod
    def execute(cls, value, clear_cache=True, clear_models=True):
        raised = []
        if clear_cache or clear_models:
            try:
                from server import PromptServer

                queue = PromptServer.instance.prompt_queue
                if clear_models:
                    queue.set_flag("unload_models", True)
                    raised.append("unload_models")
                if clear_cache:
                    queue.set_flag("free_memory", True)
                    raised.append("free_memory")
            except Exception:
                # No queue (tests, headless import, renamed API): skip quietly.
                raised = []
        detail = ", ".join(raised) if raised else "no flags set"
        # ASCII only, like every console line this pack prints.
        print("[QG-tools] Clear Cache: %s." % detail)
        return io.NodeOutput(value)


NODE_CLASS_MAPPINGS = {"QG_ClearCache": QGClearCache}
NODE_DISPLAY_NAME_MAPPINGS = {"QG_ClearCache": "Clear Cache"}

__all__ = ["NODE_CLASS_MAPPINGS", "NODE_DISPLAY_NAME_MAPPINGS"]
