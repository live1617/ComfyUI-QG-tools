# -*- coding: utf-8 -*-
"""Folder browse route behind the "Browse folder" buttons of the folder-loading cards.

A web page cannot open a native folder dialog that hands back a real path
(the browser only ever exposes a picked folder's name), so the cards ask this
route for one folder's sub-folders and walk the tree themselves. Read-only:
the route lists directory names, never file contents.

Paths are normalised to forward slashes; network (UNC) paths are refused, the
same rule QG_LoadImageFolder / QG_LoadImageList apply when they run.

Handlers live at module level: the decorators register on import.
"""

from __future__ import annotations

import asyncio
import os
import string
from functools import lru_cache
from pathlib import Path

try:
    from server import PromptServer
    from aiohttp import web
except Exception:  # not inside ComfyUI (local self-test): degrade quietly
    PromptServer = None  # type: ignore[assignment]
    web = None  # type: ignore[assignment]

# Two steps, never one: PromptServer.instance is an instance attribute set in
# __init__, there is nothing on the class. Reading it in one getattr would
# raise AttributeError at import time.
_server = getattr(PromptServer, "instance", None) if PromptServer else None
routes = getattr(_server, "routes", None)

ROUTE_LIST = "/qg-tools/folder_browse/list"
# A huge folder still opens; the list stops here and says it was cut short.
MAX_DIRS = 2000


def _as_text(path) -> str:
    return str(path).replace("\\", "/")


@lru_cache(maxsize=1)
def _roots_cached():
    """Drive letters on Windows, the file system root elsewhere."""
    if os.name == "nt":
        found = []
        for letter in string.ascii_uppercase:
            drive = "%s:/" % letter
            if os.path.isdir(drive):
                found.append({"name": "%s:" % letter, "path": drive})
        return tuple(found)
    return ({"name": "/", "path": "/"},)


def _roots():
    # 每次请求都做 26 次 isdir 没必要；返回浅拷贝，防止调用方改到缓存。
    return [dict(item) for item in _roots_cached()]


@lru_cache(maxsize=1)
def _quick_cached():
    """Handy places to start: ComfyUI's input / output folders and the home folder."""
    places = []
    try:
        import folder_paths
    except Exception:
        folder_paths = None
    for label, getter in (("input", "get_input_directory"), ("output", "get_output_directory")):
        fn = getattr(folder_paths, getter, None) if folder_paths else None
        try:
            value = fn() if callable(fn) else None
        except Exception:
            value = None
        if isinstance(value, str) and value and os.path.isdir(value):
            places.append({"label": label, "path": _as_text(os.path.abspath(value))})
    try:
        home = Path.home()
        if home.is_dir():
            places.append({"label": "home", "path": _as_text(home)})
    except Exception:
        pass
    return tuple(places)


def _quick():
    return [dict(item) for item in _quick_cached()]


def _invalidate_cache():
    """Clear the cached roots / quick places (for tests or folder-path changes)."""
    _roots_cached.cache_clear()
    _quick_cached.cache_clear()


def _default_folder() -> str:
    quick = _quick()
    if quick:
        return quick[0]["path"]
    roots = _roots()
    return roots[0]["path"] if roots else _as_text(Path.home())


def _normalise(raw) -> Path:
    text = str(raw or "").strip()
    if text.replace("\\", "/").startswith("//"):
        raise ValueError("network (UNC) paths are not allowed")
    if not text:
        text = _default_folder()
    # "D:" alone means "the current folder on D:" to Windows, which is not
    # what a person typing a drive letter wants; treat it as the drive root.
    if len(text) == 2 and text[1] == ":" and text[0].isalpha():
        text += "/"
    try:
        full = Path(text).expanduser()
    except Exception:
        raise ValueError("not a valid folder path")
    full = Path(os.path.abspath(str(full)))
    if not full.is_dir():
        raise ValueError("folder does not exist")
    return full


def _browse_payload(raw) -> dict:
    """The listing for one request. Raises ValueError for bad input; the route
    turns that into a 400 with the message. Kept free of any request object so
    the offline self-test can call it directly."""
    full = _normalise(raw)
    dirs = []
    try:
        with os.scandir(full) as entries:
            for entry in entries:
                try:
                    if entry.is_dir():
                        dirs.append({"name": entry.name, "path": _as_text(Path(entry.path))})
                except OSError:
                    continue
    except PermissionError:
        raise ValueError("this folder cannot be read (permission denied)")
    except OSError:
        raise ValueError("this folder cannot be read")
    dirs.sort(key=lambda item: item["name"].casefold())
    truncated = len(dirs) > MAX_DIRS
    if truncated:
        dirs = dirs[:MAX_DIRS]
    parent = full.parent
    return {
        "path": _as_text(full),
        "parent": None if parent == full else _as_text(parent),
        "dirs": dirs,
        "truncated": truncated,
        "limit": MAX_DIRS,
        "roots": _roots(),
        "quick": _quick(),
    }


def register_folder_browse_routes() -> None:
    """Attach /qg-tools/folder_browse/list once. Safe to call more than once."""
    if routes is None or web is None:
        return
    if getattr(routes, "_qg_folder_browse_routes", False):
        return
    routes._qg_folder_browse_routes = True

    from ._qg_route_errors import safe_route_error

    @routes.get(ROUTE_LIST)
    async def qg_folder_browse_list(request):
        raw = request.query.get("path", "")
        try:
            # os.scandir is synchronous: a slow network drive must not freeze
            # the whole event loop (progress pushes go through it too).
            payload = await asyncio.to_thread(_browse_payload, raw)
        except ValueError as exc:
            return web.json_response(
                {"ok": False, "error": safe_route_error(exc, "cannot open this folder")},
                status=400,
            )
        except Exception as exc:
            return web.json_response({"ok": False, "error": safe_route_error(exc)}, status=500)
        return web.json_response({"ok": True, **payload})


__all__ = ["ROUTE_LIST", "register_folder_browse_routes", "_browse_payload"]
