# -*- coding: utf-8 -*-
"""图像对比节点 · 服务端（QG-tools 自写实现）。

一张面板对照两张图：滑动看差异、锁定看 A 或 B、擦除混合、差异高亮。节点把
两路图各取一帧写成 temp 预览，通过 ui.a_images / ui.b_images 回给前端面板；
两路图原样从输出送出，所以节点可以夹在流程中间不影响下游。

橡皮擦存的是笔画（不是位图）：面板把笔画发到 /qg/compare/save，由
_qg_compare_helpers 按原图尺寸重画；对齐走 /qg/compare/align。两条路由出错时
回 ``{"error": 英文原文, "code": 代码, "params": {...}}``，面板按 code 出自己
语言的句子。

V3 执行器会 shallow_clone + lock_class 节点类，实例属性赋值会抛
`Cannot set attribute ... on immutable instance`。因此执行期的前缀一律用局部
变量，预览文件助手一律是 staticmethod —— 不往实例上写任何东西。
"""

from __future__ import annotations

import asyncio
import functools
import logging
import random
import string
from pathlib import Path

import folder_paths
import torch
from PIL import Image
from comfy_api.latest import io

from ._qg_compare_helpers import (
    MESSAGES,
    CompareSaveError,
    align_pair,
    clean_save_name,
    pair_pictures,
    remember_pair,
    save_mix,
    tidy_save_name,
)

NODE_NAME = "QG_ImageCompare"
SAVE_ROUTE = "/qg/compare/save"
ALIGN_ROUTE = "/qg/compare/align"


def _temp_prefix() -> str:
    """本次执行专属的 temp 文件名前缀，避免两个对比节点互相覆盖预览。"""
    return "qg_cmp_" + "".join(random.choices(string.ascii_lowercase, k=5))


def _first_frame(image: torch.Tensor, keep_alpha: bool = False) -> Image.Image:
    """BHWC 批次的第一帧 → PIL 图：单通道转 8 位灰度，四通道按需保留透明。"""
    if not isinstance(image, torch.Tensor) or image.ndim != 4:
        raise ValueError("QG Image Compare: the input must be a BHWC image batch.")
    if int(image.shape[0]) < 1:
        raise ValueError("QG Image Compare: got an empty image batch.")
    pixels = image[0].detach().cpu().float().clamp(0.0, 1.0).mul(255.0).round().to(torch.uint8)
    array = pixels.numpy()
    if array.shape[-1] == 1:
        array = array[..., 0]
    elif array.shape[-1] > 3:
        if keep_alpha and array.shape[-1] == 4 and int(array[..., 3].min()) < 255:
            return Image.fromarray(array, "RGBA")
        # 面板有自己的深色台面，透明预览会读成一个洞，不透的帧丢掉 alpha。
        array = array[..., :3]
    return Image.fromarray(array)


def _write_preview(image: torch.Tensor, prefix: str, keep_alpha: bool = False) -> dict:
    """写一帧预览 PNG 到 temp，返回它在 ui.images 里的那一项。"""
    preview = _first_frame(image, keep_alpha)
    folder, filename, counter, subfolder, _ = folder_paths.get_save_image_path(
        prefix, folder_paths.get_temp_directory(), preview.width, preview.height
    )
    file = f"{filename}_{counter:05}_.png"
    preview.save(Path(folder) / file, compress_level=4)
    entry = {"filename": file, "subfolder": subfolder, "type": "temp",
             "width": preview.width, "height": preview.height}
    if preview.mode == "RGBA":
        entry["alpha"] = True
    return entry


def _error_reply(web, exc: CompareSaveError):
    """能做的失败：英文原文 + code + params 三样一起回。"""
    return web.json_response(
        {"error": str(exc), "code": exc.code, "params": exc.params}, status=exc.status
    )


def _crash_reply(web, exc: Exception, code: str, console_note: str):
    """没预料到的失败：日志留全，面板只拿到一句能看的话。"""
    logging.error(console_note, exc_info=exc)
    return web.json_response(
        {"error": MESSAGES[code], "code": code, "params": {}}, status=500
    )


async def _json_body(request) -> dict:
    """请求体必须是 JSON 对象，读不出来就是 400。"""
    try:
        body = await request.json()
    except Exception:
        body = None
    if not isinstance(body, dict):
        raise CompareSaveError("bad_request")
    return body


def _install_routes() -> None:
    """注册保存 / 对齐两条路由；进程内只装一次。"""
    try:
        from aiohttp import web
        from server import PromptServer
    except Exception:
        return
    server = getattr(PromptServer, "instance", None)
    if server is None or getattr(server, "_qg_compare_routes", False):
        return
    server._qg_compare_routes = True

    @server.routes.post(SAVE_ROUTE)
    async def save(request):
        try:
            body = await _json_body(request)
            picture_a, picture_b, wired = pair_pictures(body.get("pair"))
            # 连在 filename 上的名字优先于节点上打的；校验放在线程池外，失败立刻 400。
            name = wired or clean_save_name(body.get("name"))
            work = functools.partial(
                save_mix,
                picture_a=picture_a,
                picture_b=picture_b,
                output_dir=folder_paths.get_output_directory(),
                top=body.get("top", "A"),
                strokes=body.get("strokes"),
                layers=body.get("layers") is True,
                name=name,
            )
            result = await asyncio.get_running_loop().run_in_executor(None, work)
        except CompareSaveError as error:
            return _error_reply(web, error)
        except Exception as error:
            return _crash_reply(web, error, "save_failed", "[QG-tools] Image Compare: the blended image could not be saved.")
        return web.json_response(result)

    @server.routes.post(ALIGN_ROUTE)
    async def align(request):
        try:
            body = await _json_body(request)
            picture_a, picture_b, wired = pair_pictures(body.get("pair"), gone_code="align_gone")
            work = functools.partial(
                align_pair,
                picture_a=picture_a,
                picture_b=picture_b,
                temp_root=Path(folder_paths.get_temp_directory()),
                name=wired,
            )
            result = await asyncio.get_running_loop().run_in_executor(None, work)
        except CompareSaveError as error:
            return _error_reply(web, error)
        except Exception as error:
            return _crash_reply(
                web, error, "align_failed_unexpected", "[QG-tools] Image Compare: the alignment could not be produced."
            )
        answer = {
            "aligned": result["aligned"],
            "message": result["message"],
            "message_code": result.get("message_code", ""),
            "message_params": result.get("message_params", {}),
        }
        if result["aligned"]:
            file = result["file"]
            folder = file.parent.resolve().relative_to(Path(folder_paths.get_temp_directory()).resolve()).as_posix()
            answer["b"] = {
                "filename": file.name,
                "subfolder": "" if folder == "." else folder,
                "type": "temp",
                "width": result["width"],
                "height": result["height"],
            }
            if result.get("alpha"):
                answer["b"]["alpha"] = True
            answer["pair"] = result["pair"]
        return web.json_response(answer)


class QGImageCompare(io.ComfyNode):
    CATEGORY = "QG-tools/Image"
    DESCRIPTION = (
        "A/B compare: two images in one panel. Slide to see the difference, or hold A "
        "or B to view one alone; the eraser paints away part of the top image to "
        "reveal the one beneath, and the blend can be saved as a PNG, optionally with "
        "a layered PSD and a mask. Both inputs are passed straight through as "
        "image_a and image_b, so the node can sit in the middle of a graph."
    )
    SEARCH_ALIASES = [
        "image compare", "compare", "a/b", "before after", "slider", "diff",
        "erase", "blend", "mix", "psd", "layers",
        "对比", "对比图", "图像对比", "橡皮擦", "擦除", "qg",
    ]

    @classmethod
    def define_schema(cls):
        return io.Schema(
            node_id="QG_ImageCompare",
            display_name="Image Compare",
            category="QG-tools/Image",
            description=cls.DESCRIPTION,
            search_aliases=cls.SEARCH_ALIASES,
            inputs=[
                io.Image.Input("image_a", tooltip="The reference batch. The first frame becomes preview A and the whole batch goes out through the output untouched."),
                io.Image.Input("image_b", tooltip="The comparison batch. The first frame becomes preview B, revealed by sliding across the panel, switching to B, or erasing."),
                io.String.Input("filename", optional=True, extra_dict={"forceInput": True},
                    tooltip="Optional. The filename used when saving the eraser result, typically the source image's name; any directory and extension are stripped. Unwired, the name typed on the node is used."),
            ],
            outputs=[
                io.Image.Output("image_a", tooltip="The batch fed into A, passed straight through so the node can sit mid-graph."),
                io.Image.Output("image_b", tooltip="The batch fed into B, untouched: the picture you compare against, often the edited one."),
            ],
            is_output_node=True,
        )

    @classmethod
    def execute(cls, image_a, image_b, filename=None):
        prefix = _temp_prefix()
        preview_a = _write_preview(image_a, prefix, keep_alpha=True)
        preview_b = _write_preview(image_b, prefix, keep_alpha=True)
        wired = tidy_save_name(filename)
        return io.NodeOutput(
            image_a, image_b,
            ui={
                "a_images": [preview_a],
                "b_images": [preview_b],
                # 面板保存时回传这个键，永不指名要读哪个文件。
                "pair": [remember_pair(cls._preview_file(preview_a), cls._preview_file(preview_b), wired)],
                "save_name": [wired],
            },
        )

    @staticmethod
    def _preview_file(preview: dict) -> Path:
        """本次执行写的预览在 temp 目录里的位置。"""
        return Path(folder_paths.get_temp_directory()) / preview.get("subfolder", "") / preview["filename"]


_install_routes()

NODE_CLASS_MAPPINGS = {NODE_NAME: QGImageCompare}
NODE_DISPLAY_NAME_MAPPINGS = {NODE_NAME: "Image Compare"}

__all__ = ["NODE_CLASS_MAPPINGS", "NODE_DISPLAY_NAME_MAPPINGS"]
