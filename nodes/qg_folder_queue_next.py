# -*- coding: utf-8 -*-
"""QG_FolderQueueNext - one-prompt-per-image folder queue for QG-tools.

Drop this module into ComfyUI-QG-tools/nodes/. It adds a single terminal output
node that re-enqueues the current API prompt with start_index + 1 after each
image, so ComfyUI releases intermediate tensors between images while models
stay loaded on the GPU.

Why this exists
---------------
QG_ForLoopEnd expands the loop body into cloned subgraphs inside one prompt, so
caches and intermediate results of every iteration share one prompt lifetime.
QG_ClearCache / QG_FreeMemory solve that by unloading models too, which defeats
batch throughput. One prompt per image is the middle ground.

Companion loader
----------------
QG_LoadImageFolder with image_load_cap=1 and start_index=0 is the native
companion (no extra pack needed). LoadImageListFromDir* from Inspire-Pack also
works. Folder enumeration and sorting are reused directly from
qg_load_image_folder so counting always agrees with loading.

All console output is ASCII and prefixed with "[QG-tools] Folder Queue:" to
match the rest of this node pack. Any failure is fail-soft: the current image
never fails because of this node.
"""

from __future__ import annotations

import copy
import logging
import time
import uuid

import nodes
from comfy_api.latest import io

from .qg_load_image_folder import _IMAGE_EXTS, _list_images, _resolve_folder

log = logging.getLogger(__name__)

NODE_TYPE = "QG_FolderQueueNext"
_QG_LOADER = "QG_LoadImageFolder"
_INSPIRE_PREFIX = "LoadImageListFromDir"
_SEED_PREFIX = "KSampler"


def _as_int(value, default=0):
    if isinstance(value, bool):
        return int(value)
    if isinstance(value, (int, float)):
        return int(value)
    try:
        return int(str(value).strip())
    except Exception:
        return int(default)


def _count_images(folder, include_subfolders=False):
    """Count images with the exact same rules as QG_LoadImageFolder."""
    try:
        root = _resolve_folder(folder)
        return len(_list_images(root, bool(include_subfolders)))
    except Exception as error:
        log.warning("[QG-tools] Folder Queue: cannot count folder: %s", error)
        return 0


def _loader_targets(prompt, loader_node_id=""):
    """Return (target node ids, fallback note).

    Explicit loader_node_id wins when present; a missing id falls back to
    auto-detection with an explicit notice instead of failing silently.
    """
    wanted = str(loader_node_id or "").strip()
    if wanted:
        if wanted in prompt:
            return [wanted], ""
        note = " (loader_node_id %s not found, fell back to auto)" % wanted
    else:
        note = ""

    qg_ids = [
        nid for nid, nd in prompt.items()
        if str(nd.get("class_type", "")) == _QG_LOADER
    ]
    if qg_ids:
        return qg_ids, note

    inspire_ids = [
        nid for nid, nd in prompt.items()
        if str(nd.get("class_type", "")).startswith(_INSPIRE_PREFIX)
    ]
    return inspire_ids, note


def _resolve_linked_value(prompt, value, seen=None):
    """Resolve a ComfyUI link ['node_id', slot] to a literal string value.

    Folder loaders accept linked string inputs too. The prompt for a queued
    run is static JSON, so a link can only be followed to the upstream widget
    literal; anything dynamic (random/prompt-driven string) cannot be resolved
    here and the caller asks the user to set this node's folder override.
    """
    if not isinstance(value, (list, tuple)) or len(value) < 2:
        return None
    nid = str(value[0])
    if nid not in prompt:
        # Some node packs pass [literal_path, slot] instead of a node link.
        if isinstance(value[0], str) and any(ch in value[0] for ch in ("/", "\\", ":")):
            return value[0]
        return None
    seen = set() if seen is None else seen
    if nid in seen:
        return None
    seen.add(nid)
    inputs = (prompt.get(nid) or {}).get("inputs") or {}
    for key in ("text", "string", "value", "folder", "directory", "path"):
        candidate = inputs.get(key)
        if isinstance(candidate, str):
            return candidate
        resolved = _resolve_linked_value(prompt, candidate, seen)
        if isinstance(resolved, str):
            return resolved
    return None


def _folder_from_loader(prompt, loader_ids):
    """Read folder path and recursive flag from the first matched loader.

    Returns (folder, recursive, linked_unresolved). linked_unresolved is True
    when a loader's folder input is a link whose string value cannot be
    resolved from the prompt; in that case the user should set this node's
    folder override so counting can proceed.
    """
    linked_unresolved = False
    for nid in loader_ids:
        inputs = prompt.get(nid, {}).get("inputs") or {}
        folder = inputs.get("folder") or inputs.get("directory") or ""
        recursive = bool(inputs.get("include_subfolders", False))
        if isinstance(folder, (list, tuple)):
            resolved = _resolve_linked_value(prompt, folder)
            if resolved:
                folder = resolved
            else:
                linked_unresolved = True
                log.warning(
                    "[QG-tools] Folder Queue: loader %s folder is linked and "
                    "cannot be resolved; set this node's folder input.",
                    nid,
                )
                continue
        if folder:
            return str(folder), recursive, linked_unresolved
    return "", False, linked_unresolved


def _queue_node_id(prompt, unique_id):
    """Locate this node inside the prompt, tolerating subgraph execution ids.

    V3 hidden UNIQUE_ID can be a subgraph path like "12:3" while the queued
    top-level prompt keys are plain node ids ("3"). Resolve by exact id first;
    every other fallback (subgraph trailing segment, then class_type) is only
    safe when there is exactly one candidate of this type. With multiple same-type
    nodes and an unmatched subgraph path, even the trailing segment can name a
    different top-level instance, so return None instead of guessing (which
    would advance another instance's start_index or re-queue forever).
    """
    raw = str(unique_id) if unique_id is not None else ""
    matches = [
        nid for nid, node in prompt.items()
        if isinstance(node, dict) and str(node.get("class_type", "")) == NODE_TYPE
    ]
    if raw in matches:
        return raw
    if len(matches) != 1:
        return None
    if ":" in raw:
        for cid in reversed([part for part in raw.split(":") if part]):
            if cid in matches:
                return cid
    return matches[0]


def _seed_target_ids(prompt, seed_targets=""):
    raw = str(seed_targets or "")
    explicit = [part.strip() for part in raw.replace(",", " ").split() if part.strip()]
    if explicit:
        return [nid for nid in dict.fromkeys(explicit) if nid in prompt]
    return [
        nid for nid, nd in prompt.items()
        if str(nd.get("class_type", "")).startswith(_SEED_PREFIX)
        and "seed" in (nd.get("inputs") or {})
    ]


def _output_ids(prompt):
    """V1 OUTPUT_NODE and V3 is_output_node are both exposed as OUTPUT_NODE."""
    return [
        nid for nid, nd in prompt.items()
        if getattr(
            nodes.NODE_CLASS_MAPPINGS.get(nd.get("class_type")),
            "OUTPUT_NODE", False
        ) is True
    ]


def _status(message):
    return io.NodeOutput(ui={"text": [message]})


class QGFolderQueueNext(io.ComfyNode):
    CATEGORY = "QG-tools/Loop"
    DESCRIPTION = (
        "Enqueue the same workflow with start_index + 1 after each image, so "
        "every image runs as its own prompt and intermediate tensors are freed "
        "between images while models stay on the GPU. Wire 'images' from your "
        "final SaveImage / Export Image node. Pair with Load Image Folder "
        "(image_load_cap=1, start_index=0); no extra pack required."
    )
    SEARCH_ALIASES = [
        "folder queue", "queue next", "queue next image",
        "one prompt per image", "sequential batch", "auto queue folder",
        "逐张队列", "文件夹队列", "自动排队", "qg",
    ]

    @classmethod
    def define_schema(cls):
        return io.Schema(
            node_id=NODE_TYPE,
            display_name="Folder Queue Next",
            category=cls.CATEGORY,
            description=cls.DESCRIPTION,
            search_aliases=cls.SEARCH_ALIASES,
            inputs=[
                io.AnyType.Input(
                    "images", extra_dict={"forceInput": True},
                    tooltip=(
                        "Wire from the final SaveImage / Export Image output so "
                        "this node runs after the current image is written. "
                        "The value is never inspected or modified."
                    ),
                ),
                io.Int.Input(
                    "start_index", default=0, min=0, max=100000, step=1,
                    tooltip="Index of the image currently being processed (start at 0).",
                ),
                io.Int.Input(
                    "total", default=0, min=0, max=100000, step=1,
                    tooltip=(
                        "Total image count. 0 = count files once on the first "
                        "run and lock that value into the queued chain."
                    ),
                ),
                io.Boolean.Input(
                    "enable", default=True,
                    tooltip="Turn off to disable automatic re-queueing.",
                ),
                io.String.Input(
                    "folder", default="", advanced=True,
                    tooltip=(
                        "Optional folder path used for counting when total=0. "
                        "Leave empty to read it from the folder loader node."
                    ),
                ),
                io.String.Input(
                    "loader_node_id", default="", advanced=True,
                    tooltip=(
                        "Optional node id whose start_index should be advanced. "
                        "Leave empty to auto-detect QG_LoadImageFolder or "
                        "LoadImageListFromDir* nodes."
                    ),
                ),
                io.Combo.Input(
                    "seed_mode", options=["keep", "from_index"], default="keep",
                    advanced=True,
                    tooltip=(
                        "keep: re-queued prompts freeze the seed. from_index: "
                        "set sampler seeds to seed_base + start_index."
                    ),
                ),
                io.Int.Input(
                    "seed_base", default=0, min=0, max=0x7FFFFFFFFFFFFFFF, step=1,
                    advanced=True,
                    tooltip="Base seed used when seed_mode is from_index.",
                ),
                io.String.Input(
                    "seed_targets", default="", advanced=True,
                    tooltip=(
                        "Comma-separated sampler node ids to update in "
                        "from_index mode. Empty = all KSampler* nodes."
                    ),
                ),
            ],
            outputs=[],
            hidden=[io.Hidden.prompt, io.Hidden.unique_id, io.Hidden.extra_pnginfo],
            is_output_node=True,
        )

    @classmethod
    def execute(
        cls, images=None, start_index=0, total=0, enable=True,
        folder="", loader_node_id="", seed_mode="keep", seed_base=0,
        seed_targets="", prompt=None, unique_id=None, extra_pnginfo=None,
    ):
        # V3 hidden inputs land on cls.hidden (HiddenHolder), not execute args.
        hidden = getattr(cls, "hidden", None)
        if hidden is not None:
            prompt = getattr(hidden, "prompt", None)
            unique_id = getattr(hidden, "unique_id", None)
            extra_pnginfo = getattr(hidden, "extra_pnginfo", None)

        try:
            if not enable:
                print("[QG-tools] Folder Queue: disabled.")
                return _status("disabled")

            if not isinstance(prompt, dict) or not prompt:
                print("[QG-tools] Folder Queue: no prompt available.")
                return _status("no prompt")

            explicit_total = _as_int(total, 0)
            total_count = explicit_total
            linked_unresolved = False
            if total_count <= 0:
                targets, _ = _loader_targets(prompt, loader_node_id)
                loader_folder, include_sub, linked_unresolved = _folder_from_loader(prompt, targets)
                resolved_folder = str(folder or "").strip() or loader_folder
                total_count = _count_images(resolved_folder, include_sub)
            if total_count <= 0:
                print("[QG-tools] Folder Queue: total<=0 and folder count unavailable.")
                return _status("unknown total (set folder)" if linked_unresolved else "unknown total")

            nxt = _as_int(start_index, 0) + 1
            if nxt >= total_count:
                print("[QG-tools] Folder Queue: done %d/%d." % (total_count, total_count))
                return _status("done %d/%d" % (total_count, total_count))

            targets, fallback_note = _loader_targets(prompt, loader_node_id)
            if not targets:
                print("[QG-tools] Folder Queue: no folder loader found.")
                return _status("no loader%s" % fallback_note)

            new_prompt = copy.deepcopy(prompt)
            notes = [fallback_note] if fallback_note else []

            for nid in targets:
                node = new_prompt[nid]
                node.setdefault("inputs", {})["start_index"] = nxt
                if str(node.get("class_type", "")) == _QG_LOADER:
                    inputs = node["inputs"]
                    if _as_int(inputs.get("image_load_cap", 0), 0) != 1:
                        inputs["image_load_cap"] = 1
                        notes.append(" (image_load_cap forced to 1)")

            me = new_prompt.get(_queue_node_id(prompt, unique_id))
            if me is None:
                print("[QG-tools] Folder Queue: queue node not found in prompt.")
                return _status("queue node not found")
            me.setdefault("inputs", {})["start_index"] = nxt
            me.setdefault("inputs", {})["total"] = total_count

            if str(seed_mode) == "from_index":
                seed_value = _as_int(seed_base, 0) + nxt
                for sid in _seed_target_ids(new_prompt, seed_targets):
                    new_prompt[sid].setdefault("inputs", {})["seed"] = seed_value

            output_ids = _output_ids(new_prompt)
            if not output_ids:
                print("[QG-tools] Folder Queue: no output nodes in prompt.")
                return _status("no outputs")

            from server import PromptServer
            # `instance` is set on the class only when ComfyUI boots; getattr
            # keeps headless imports and stub tests safe.
            server = getattr(PromptServer, "instance", None)
            if server is None:
                print("[QG-tools] Folder Queue: PromptServer unavailable.")
                return _status("no server")

            extra_data = {"create_time": int(time.time() * 1000)}
            if extra_pnginfo:
                extra_data["extra_pnginfo"] = extra_pnginfo
            client_id = getattr(server, "client_id", None)
            if client_id:
                extra_data["client_id"] = client_id

            number = server.number
            server.number += 1
            item = (
                number, str(uuid.uuid4()), new_prompt, extra_data,
                output_ids, {},
            )

            loop = getattr(server, "loop", None)
            if loop is not None:
                loop.call_soon_threadsafe(server.prompt_queue.put, item)
            else:
                server.prompt_queue.put(item)

            message = "queued %d/%d (start_index=%d)%s" % (
                nxt + 1, total_count, nxt, "".join(notes)
            )
            print("[QG-tools] Folder Queue: %s." % message)
            return _status(message)

        except Exception as error:
            # Fail-soft: a queueing problem must never fail the current image.
            logging.warning(
                "[QG-tools] Folder Queue: queue failed: %s: %s",
                type(error).__name__, error,
            )
            return _status("queue failed: %s" % type(error).__name__)


NODE_CLASS_MAPPINGS = {NODE_TYPE: QGFolderQueueNext}
NODE_DISPLAY_NAME_MAPPINGS = {NODE_TYPE: "Folder Queue Next"}

# Extensibility note: __all__ is intentionally minimal to match other QG nodes.
__all__ = ["NODE_CLASS_MAPPINGS", "NODE_DISPLAY_NAME_MAPPINGS"]
