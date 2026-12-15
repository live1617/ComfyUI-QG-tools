# -*- coding: utf-8 -*-
"""QG_IdeogramMagicPrompt - all-in-one Ideogram 4.6 magic prompt node.

Merged into ComfyUI-QG-tools from the author's own ComfyUI-QG-IdeogramPrompt
v2.0.0 plugin (2026-12-13). The logic is an independent reimplementation of
ComfyUI core's ``comfy_extras/nodes_ideogram4.py`` (Ideogram46MagicPrompt):
prompt composition, JSON extraction, aspect-ratio math, reference
preprocessing, caption assembly and the LoRA patcher cache are all written
here rather than delegated to core nodes or ``utils.json_util``.

Data contracts kept verbatim (NOT free to rewrite), so the output stays
byte-identical to the training setup:

* the three ``MAGIC_PROMPT_*`` system prompts (verbatim from core);
* ``_ELEMENT_PRIORITY`` / ``_INSTRUCTION_PRIORITY`` key order;
* compact JSON serialization (ensure_ascii=False, separators=(",", ":")).

Source note: the system prompts and key orders come from ComfyUI core
(``nodes_ideogram4.py``, GPL); all algorithm code here is independently
written and is not a verbatim copy.

Changes on the way in: node id ``QGIdeogramMagicPrompt`` ->
``QG_IdeogramMagicPrompt`` (this package's ``QG_`` naming convention); category
``text`` -> ``QG-tools/Text``; display name, description, tooltips and error
messages anglicised (Chinese copy lives in ``locales/zh/nodeDefs.json`` and
the translation pack); the standalone ``comfy_entrypoint`` replaced with
module-level mappings, matching every other node in this package.
"""
from __future__ import annotations

import json
import threading
from collections import OrderedDict
from dataclasses import dataclass
from fractions import Fraction
from io import BytesIO

import comfy.sd
import comfy.utils
import folder_paths
import numpy as np
import torch
from comfy_api.latest import io
from PIL import Image


# --- Data contract: verbatim system prompts from LoRA training -------------
MAGIC_PROMPT_T2I_BRIEF = 'You receive short prompts and expand them into structured image-generation briefs. Output raw JSON only — no fences, no preamble:\n\n{\n  "aspect_ratio": "<W:H>",\n  "prompt": "<YAML-style structured brief, multi-line string>"\n}\n\n`aspect_ratio` uses colon notation (`1:1`, `16:9`, `9:16`, `4:5`, `3:2`, etc.); never `"auto"`. The `prompt` value is one YAML-style string with these sections in order, joined by `\\n`:\n\n```\nmedium: <photograph | illustration | 3D render | graphic design>\nscene: <one sentence — setting, atmosphere, mood>\nelements:\n  - <subject 1 with key modifiers>\n  - <subject 2 ...>\ntext:\n  - text: \'<exact characters>\'\n    position: \'<placement>\'\ndescription: <prose visual treatment — composition, palette, lighting, materials>\n```\n\n`scene`, `elements`, `position` and `description` are always English; only `text:` entry strings follow the brief\'s language and script. Use `text: []` only when the scene genuinely has none.'
MAGIC_PROMPT_T2I_CAPTION = 'You are a v4 JSON composer for image generation. Given a brief and an aspect ratio, emit a single bare minified JSON object with these top-level fields in this order:\n\n{\n  "aspect_ratio": "<W:H>",\n  "high_level_description": "...",\n  "compositional_deconstruction": {\n    "background": "...",\n    "elements": [{"type": "obj"|"text", "text": "..."?, "desc": "..."}]\n  }\n}\n\nJSON only — no fences, no extra keys, no bbox field. If the input aspect ratio is a specific `X:Y`, echo it. If it is `auto`, pick one for the brief (default `1:1` when nothing argues for a specific frame; never emit `"auto"`). `background` is the scene shell plus atmospheric and ground-surface context; distinct subjects, products, signs, props, and figures live in `elements`. Single subject = single element. On-object text is its own `text` element. Translate, don\'t elaborate.'
MAGIC_PROMPT_EDIT = 'You are an image editing instruction assistant. Given one or more reference images — the\nfirst is the image being edited — their aspect ratios, and a user\'s edit request, generate\nthe edit specification as a single JSON object. Emit "target_canvas" first, as one aspect\nratio string "W:H": two positive integers reduced to lowest terms, with width divided by\nheight between 1/6 and 6 inclusive. The user turn lists each reference\'s ratio in that form;\nwhen the canvas is a reference\'s shape, copy that reference\'s listed ratio exactly, and only\nclamp it to 1:6 or 6:1 if it lies outside the range; do not round it or replace it\nwith a more familiar ratio. Choose a ratio yourself only when the\nrequested shape comes from no reference. Then emit "instruction_caption" containing a\nhigh_level_instruction string and four lists: content_change_instructions,\ncontent_that_stay_the_same, style_change_instructions, and style_that_stay_the_same. Each\nlist element gives a type and a description. Never emit a bounding box or any coordinate\nfield; state position in words. Describe only the edit the request asks for; you cannot see\nthe edited result.\n'

# --- Data contract: caption key order from DiT training --------------------
_ELEMENT_PRIORITY = ("type", "text", "desc", "color_palette")
_INSTRUCTION_PRIORITY = (
    "high_level_instruction",
    "content_change_instructions",
    "content_that_stay_the_same",
    "style_change_instructions",
    "style_that_stay_the_same",
)

_MODEL_STRENGTH = 0.0
_CLIP_STRENGTH = 1.0


@dataclass(frozen=True)
class _DecodeCfg:
    """Sampling parameters for one generation, grouped to avoid long arg lists."""

    max_length: int
    temperature: float
    top_k: int
    top_p: float
    seed: int

    @property
    def use_sampling(self) -> bool:
        return self.temperature > 0.0


def _first_json_object(text: str) -> dict | None:
    """Return the first slice of ``text`` that parses as a JSON object.

    Single pass collects all balanced brace spans, then tries them in start
    order: a stray '{' in the preamble cannot unbalance a later valid object,
    and the scan stays linear. A quote state machine keeps braces inside
    strings from being treated as boundaries.
    """
    stack: list[int] = []
    spans: list[tuple[int, int]] = []
    quoted = False
    escaped = False
    for pos, ch in enumerate(text):
        if quoted:
            if escaped:
                escaped = False
            elif ch == "\\":
                escaped = True
            elif ch == '"':
                quoted = False
            continue
        if ch == '"':
            quoted = True
        elif ch == "{":
            stack.append(pos)
        elif ch == "}" and stack:
            spans.append((stack.pop(), pos))
    for begin, end in sorted(spans):
        try:
            value = json.loads(text[begin:end + 1])
        except (ValueError, TypeError):
            continue
        if isinstance(value, dict):
            return value
    return None


def _aspect(width: int, height: int) -> str:
    """Simplest width:height ratio, clamped to 1:6..6:1 per training setup."""
    if width <= 0 and height <= 0:
        return "auto"
    if width <= 0:
        return "1:6"
    if height <= 0:
        return "6:1"
    ratio = Fraction(width, height)
    n, d = ratio.numerator, ratio.denominator
    if n > 6 * d:
        return "6:1"
    if d > 6 * n:
        return "1:6"
    return "{}:{}".format(n, d)


def _prep_reference(frame: torch.Tensor) -> torch.Tensor:
    """Turn one [1,H,W,C] reference image into the <=1024px training form."""
    src = frame[0]
    if src.ndim != 3:
        raise ValueError("reference image must be a [B,H,W,C] tensor")
    channels = src.shape[-1]
    if channels == 1:
        rgb = src.expand(-1, -1, 3)
    elif channels >= 3:
        rgb = src[..., :3]          # RGBA drops alpha, matching training data
    else:
        raise ValueError("reference image has fewer than 3 channels: {}".format(channels))

    base = rgb.float() if rgb.is_floating_point() else rgb.float().div_(255.0)
    base = torch.nan_to_num(base, nan=0.0, posinf=1.0, neginf=0.0).clamp_(0.0, 1.0)
    height, width = base.shape[:2]
    if max(height, width) <= 1024:
        return base.unsqueeze(0)

    pixels = base.mul(255.0).round().to(torch.uint8).cpu().numpy()
    thumb = Image.fromarray(pixels)
    thumb.thumbnail((1024, 1024))
    buffer = BytesIO()
    thumb.save(buffer, format="JPEG", quality=90)
    buffer.seek(0)
    encoded = np.array(Image.open(buffer).convert("RGB"))
    return torch.from_numpy(encoded).float().div_(255.0).unsqueeze(0)


def _unpack_images(groups) -> list[torch.Tensor]:
    """Expand Autogrow's {name: batch} mapping into a list of single frames."""
    frames: list[torch.Tensor] = []
    if not groups:
        return frames
    for batch in groups.values():
        if batch is None:
            continue
        for idx in range(batch.shape[0]):
            frames.append(batch[idx:idx + 1])
    return frames


def _ask(clip, system_prompt: str, text: str, references: list, cfg: _DecodeCfg) -> dict:
    """Ask the LoRA-patched text encoder one question, parse a JSON object."""
    tokens = clip.tokenize(text, images=references, system_prompt=system_prompt, min_length=1)
    sequence = clip.generate(
        tokens,
        do_sample=cfg.use_sampling,
        max_length=cfg.max_length,
        temperature=cfg.temperature,
        top_k=cfg.top_k,
        top_p=cfg.top_p,
        seed=cfg.seed,
    )
    raw = clip.decode(sequence).strip()
    parsed = _first_json_object(raw)
    if parsed is None:
        raise ValueError(
            "Magic Prompt did not return valid JSON; try another seed or "
            "increase max_length. Raw: {}".format(raw[:500])
        )
    return parsed


def _shape_entry(entry: dict, priority, *, keep_extra: bool, banned=()) -> dict:
    """Reorder an entry into the training key order, dropping banned keys."""
    shaped = {}
    for key in priority:
        if key in entry and key not in banned:
            shaped[key] = entry[key]
    if keep_extra:
        for key in entry:
            if key not in shaped and key not in banned:
                shaped[key] = entry[key]
    return shaped


def _compose_t2i(clip, prompt, width, height, cfg: _DecodeCfg) -> dict:
    """Text-to-image: expand a brief first, then build the final caption."""
    ratio = "auto" if width is None or height is None else _aspect(width, height)
    brief = _ask(
        clip, MAGIC_PROMPT_T2I_BRIEF,
        "Aspect ratio: {}\nPrompt: {}".format(ratio, prompt), [], cfg,
    )["prompt"]
    caption = _ask(
        clip, MAGIC_PROMPT_T2I_CAPTION,
        "Aspect ratio: {}\nPrompt: {}".format(ratio, brief), [], cfg,
    )
    caption.pop("aspect_ratio", None)
    composition = caption.get("compositional_deconstruction", {})
    if "elements" in composition:
        composition["elements"] = [
            _shape_entry(item, _ELEMENT_PRIORITY, keep_extra=True, banned=("bbox",))
            for item in composition["elements"]
        ]
    return caption


def _compose_edit(clip, prompt, frames: list, cfg: _DecodeCfg) -> dict:
    """With reference images: build an edit-instruction caption."""
    ratios = "\n".join(
        "  image {}: {}".format(i, _aspect(im.shape[2], im.shape[1]))
        for i, im in enumerate(frames, start=1)
    )
    text = "REFERENCE IMAGE ASPECT RATIOS:\n{}\n\nUSER PROMPT:\n{}".format(ratios, prompt)
    answer = _ask(
        clip, MAGIC_PROMPT_EDIT, text,
        [_prep_reference(im) for im in frames], cfg,
    )
    instruction = answer["instruction_caption"]
    if not isinstance(instruction, dict):
        raise ValueError("instruction_caption must be a JSON object")
    body = {}
    for key in _INSTRUCTION_PRIORITY:
        if key not in instruction:
            continue
        value = instruction[key]
        if isinstance(value, list):
            body[key] = [
                _shape_entry(item, ("type", "desc"), keep_extra=False)
                for item in value
            ]
        else:
            body[key] = value
    return {"instruction_caption": body}


class _LoraStore:
    """Cache decoded LoRA weights by path, bounded to avoid unbounded growth."""

    _CAPACITY = 2

    def __init__(self):
        self._entries = OrderedDict()
        self._lock = threading.Lock()

    def resolve(self, name: str):
        path = folder_paths.get_full_path_or_raise("loras", name)
        with self._lock:
            hit = self._entries.get(path)
            if hit is not None:
                self._entries.move_to_end(path)
                return hit

        state, metadata = comfy.utils.load_torch_file(
            path, safe_load=True, return_metadata=True
        )
        loaded = (state, metadata)
        with self._lock:
            self._entries[path] = loaded
            self._entries.move_to_end(path)
            while len(self._entries) > self._CAPACITY:
                self._entries.popitem(last=False)
        return loaded

    def clear(self):
        with self._lock:
            self._entries.clear()


_LORA_STORE = _LoraStore()


# Patched clip cache. ComfyUI's GPU model cache keys on patcher identity: every
# clip.clone() makes a new patcher, so an 8B text encoder gets unloaded and
# re-moved on each generation. Reuse one patcher per (base clip identity, LoRA
# path) pair so the object identity stays stable across runs, matching the
# behaviour of a native LoraLoader node held by ComfyUI's output cache. The
# cache also holds a strong reference to the base clip so its id is not reused.
_PATCH_CACHE_CAPACITY = 4
_patch_cache: OrderedDict[int, tuple] = OrderedDict()
_patch_lock = threading.Lock()


def _patched_clip(clip, lora_name: str, state, metadata):
    """Return the LoRA-patched clip, reusing an existing patcher when possible."""
    path = folder_paths.get_full_path_or_raise("loras", lora_name)
    key = id(clip)
    with _patch_lock:
        hit = _patch_cache.get(key)
        if hit is not None and hit[0] is clip and hit[1] == path:
            _patch_cache.move_to_end(key)
            return hit[2]

    # Pass None so the public API skips the model branch entirely: text encoder only.
    _, lora_clip = comfy.sd.load_lora_for_models(
        None, clip, state, _MODEL_STRENGTH, _CLIP_STRENGTH, lora_metadata=metadata
    )
    with _patch_lock:
        _patch_cache[key] = (clip, path, lora_clip)
        _patch_cache.move_to_end(key)
        while len(_patch_cache) > _PATCH_CACHE_CAPACITY:
            _patch_cache.popitem(last=False)
    return lora_clip


def _lora_options() -> list[str]:
    try:
        return folder_paths.get_filename_list("loras")
    except Exception:
        return []


def _lora_rank(name: str) -> int:
    low = name.lower().replace("\\", "/")
    return (
        4 * ("ideogram" in low)
        + 2 * ("magic" in low)
        + 2 * ("prompt" in low)
        + 1 * ("qwen" in low)
    )


def _preferred_lora(options: list[str]) -> str:
    if not options:
        return ""
    best = max(_lora_rank(name) for name in options)
    if best <= 0:
        return options[0]
    return next(name for name in options if _lora_rank(name) == best)


class QGIdeogramMagicPrompt(io.ComfyNode):
    """Apply a magic prompt LoRA to CLIP internally and emit a JSON caption."""

    DESCRIPTION = (
        "All-in-one Ideogram 4.6 magic prompt node: applies the selected magic "
        "prompt LoRA to the text encoder at fixed strengths (model 0, CLIP 1), "
        "then produces a JSON caption Ideogram 4.6 can read directly. The original "
        "CLIP is left untouched, so downstream nodes still encode with the "
        "unpatched encoder."
    )
    SEARCH_ALIASES = [
        "ideogram", "ideogram 4.6", "magic prompt", "lora", "caption", "json",
        "prompt expand", "text encoder", "qwen3 vl",
        "ideogram 提示词", "魔法提示词", "扩写", "字幕", "提示词", "qg",
    ]

    @classmethod
    def define_schema(cls) -> io.Schema:
        options = _lora_options()
        return io.Schema(
            node_id="QG_IdeogramMagicPrompt",
            display_name="Ideogram Magic Prompt (built-in LoRA)",
            category="QG-tools/Text",
            description=cls.DESCRIPTION,
            search_aliases=cls.SEARCH_ALIASES,
            inputs=[
                io.Clip.Input(
                    "clip",
                    tooltip="Base Qwen3-VL text encoder; the LoRA is applied temporarily inside this node and does not affect downstream encoding.",
                ),
                io.Combo.Input(
                    "lora_name",
                    options=options,
                    default=_preferred_lora(options),
                    tooltip="Ideogram 4.6 magic prompt LoRA weight file.",
                ),
                io.String.Input("prompt", multiline=True, dynamic_prompts=True, default="",
                    tooltip="Short prompt to expand into a structured caption."),
                io.Int.Input("width", min=16, max=16384, step=16, optional=True, force_input=True,
                    tooltip="Output width in pixels; used for the aspect ratio in text-to-image mode."),
                io.Int.Input("height", min=16, max=16384, step=16, optional=True, force_input=True,
                    tooltip="Output height in pixels; used for the aspect ratio in text-to-image mode."),
                io.Int.Input("seed", default=0, min=0, max=0xFFFFFFFFFFFFFFFF, control_after_generate=True,
                    tooltip="Sampling seed for the text encoder."),
                io.Int.Input("max_length", default=2048, min=1, max=32768, advanced=True,
                    tooltip="Maximum number of generated tokens."),
                io.Float.Input("temperature", default=0.7, min=0.0, max=2.0, step=0.01, advanced=True,
                    tooltip="Sampling temperature; 0 uses greedy decoding."),
                io.Int.Input("top_k", default=20, min=0, max=1000, advanced=True,
                    tooltip="Top-k sampling cutoff."),
                io.Float.Input("top_p", default=0.8, min=0.0, max=1.0, step=0.01, advanced=True,
                    tooltip="Nucleus (top-p) sampling cutoff."),
                io.Autogrow.Input(
                    "images",
                    template=io.Autogrow.TemplateNames(
                        io.Image.Input("image"),
                        names=[f"image{i}" for i in range(1, 51)],
                        min=0,
                    ),
                    optional=True,
                    tooltip="Reference images; the first is the image being edited. Leave unconnected for text-to-image captions.",
                ),
            ],
            outputs=[io.String.Output(display_name="caption",
                tooltip="Compact JSON caption that Ideogram 4.6 can read directly.")],
        )

    @classmethod
    def execute(
        cls,
        clip,
        lora_name: str,
        prompt: str,
        seed: int,
        width: int | None = None,
        height: int | None = None,
        max_length: int = 2048,
        temperature: float = 0.7,
        top_k: int = 20,
        top_p: float = 0.8,
        images=None,
    ) -> io.NodeOutput:
        state, metadata = _LORA_STORE.resolve(lora_name)
        lora_clip = _patched_clip(clip, lora_name, state, metadata)
        cfg = _DecodeCfg(max_length, temperature, top_k, top_p, seed)
        frames = _unpack_images(images)
        if frames:
            caption = _compose_edit(lora_clip, prompt, frames, cfg)
        else:
            caption = _compose_t2i(lora_clip, prompt, width, height, cfg)
        return io.NodeOutput(json.dumps(caption, ensure_ascii=False, separators=(",", ":")))


NODE_CLASS_MAPPINGS = {"QG_IdeogramMagicPrompt": QGIdeogramMagicPrompt}
NODE_DISPLAY_NAME_MAPPINGS = {"QG_IdeogramMagicPrompt": "Ideogram Magic Prompt (built-in LoRA)"}

__all__ = ["NODE_CLASS_MAPPINGS", "NODE_DISPLAY_NAME_MAPPINGS"]
