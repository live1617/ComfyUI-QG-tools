# -*- coding: utf-8 -*-
"""QG_SaveVideo - encode an IMAGE batch into a video file with PyAV.

Self-written for ComfyUI-QG-tools (2026-12-06). The package could read video
frames but could only export a single still. This node completes that chain by
encoding the batch into mp4 / mkv / webm in the ComfyUI output folder.

PyAV is used through its Python API, deliberately not by spawning an ffmpeg
process: nodes/ must not launch external processes, and PyAV is already present
in the supported environment (it is also what core's video nodes use). The import is lazy so a
machine without PyAV can still load the node and gets a clear error on use.

Output naming goes through ``folder_paths.get_save_image_path``, which keeps
the file inside the output directory even if the prefix contains a subfolder.
"""

from __future__ import annotations

import os
from fractions import Fraction

import folder_paths
import torch
import torch.nn.functional as F

from comfy_api.latest import io, ui

from ._qg_tensor_helpers import as_image_batch

FORMATS = ["mp4", "mkv", "webm"]
CODECS = ["h264", "mpeg4", "vp9"]
_COMPATIBLE = {
    "mp4": ("h264", "mpeg4"),
    "mkv": ("h264", "mpeg4", "vp9"),
    "webm": ("vp9",),
}


def _check_av():
    try:
        import av
    except ImportError as exc:
        raise RuntimeError("Save Video: PyAV is required to encode video (install 'av')") from exc
    return av


def encode_video(images, filename_prefix="QG_tools/video", fps=24.0,
                 format="mp4", codec="h264", crf=18):
    """Encode an IMAGE batch; return ``(relative_path, absolute_path)``."""
    av = _check_av()
    batch, _ = as_image_batch(images, "Save Video: images")
    if int(batch.shape[0]) == 0:
        raise ValueError("Save Video: the image batch is empty")
    if format not in _COMPATIBLE:
        raise ValueError("Save Video: unknown format %r" % (format,))
    if codec not in _COMPATIBLE[format]:
        raise ValueError("Save Video: codec %r is not valid for %s (use %s)" % (
            codec, format, " or ".join(_COMPATIBLE[format])))
    rate = float(fps)
    if not 0.1 <= rate <= 120.0:
        raise ValueError("Save Video: fps must be between 0.1 and 120, got %r" % (fps,))
    crf_value = int(crf)
    if not 0 <= crf_value <= 51:
        raise ValueError("Save Video: crf must be between 0 and 51, got %r" % (crf,))

    height, width = int(batch.shape[1]), int(batch.shape[2])
    # ComfyUI IMAGE may carry 1, 3 or 4 channels. The encoder takes rgb24 only:
    # drop alpha from RGBA and repeat a grey channel, rather than crashing on a
    # perfectly valid image produced by Set Alpha / Channel Merge.
    channels = int(batch.shape[-1])
    if channels == 4:
        batch = batch[..., :3]
    elif channels == 1:
        batch = batch.expand(-1, -1, -1, 3)
    elif channels != 3:
        raise ValueError("Save Video: expected 1, 3 or 4 image channels, got %d" % channels)
    # yuv420p needs even edges; pad one pixel rather than silently dropping it.
    # Images are NHWC here, so the pad tuple is (C-left, C-right, W-left, W-right, H-top, H-bottom).
    if height % 2 or width % 2:
        batch = F.pad(batch, (0, 0, 0, width % 2, 0, height % 2))
        height, width = int(batch.shape[1]), int(batch.shape[2])

    full_folder, filename, counter, subfolder, _ = folder_paths.get_save_image_path(
        filename_prefix, folder_paths.get_output_directory(), width, height)
    extension = "webm" if format == "webm" else format
    file_name = "%s_%05d.%s" % (filename, counter, extension)
    absolute = os.path.join(full_folder, file_name)

    stream_options = {"crf": str(crf_value)} if codec in ("h264", "vp9") else {}
    container = av.open(absolute, mode="w")
    try:
        stream = container.add_stream(codec, rate=Fraction(rate).limit_denominator(1000))
        stream.width = width
        stream.height = height
        stream.pix_fmt = "yuv420p"
        if stream_options:
            stream.options = stream_options
        for frame in batch:
            arr = (frame.clamp(0.0, 1.0) * 255.0).to(torch.uint8).cpu().numpy()
            picture = av.VideoFrame.from_ndarray(arr, format="rgb24")
            for packet in stream.encode(picture.reformat(format="yuv420p")):
                container.mux(packet)
        for packet in stream.encode():
            container.mux(packet)
    finally:
        container.close()

    relative = os.path.join(subfolder, file_name) if subfolder else file_name
    return relative, absolute


class QGSaveVideo(io.ComfyNode):
    """Save a batch of images as an mp4 / mkv / webm file."""

    CATEGORY = "QG-tools/Video"
    DESCRIPTION = (
        "Encode an image batch into a video in the ComfyUI output folder. "
        "Supports mp4 and mkv with h264 or mpeg4, and webm with vp9. Frame rate, "
        "compression quality and the output subfolder are adjustable."
    )
    SEARCH_ALIASES = [
        "save video", "export video", "images to video", "frames to mp4",
        "保存视频", "导出视频", "帧转视频", "图像转视频", "qg",
    ]

    @classmethod
    def define_schema(cls):
        return io.Schema(
            node_id="QG_SaveVideo",
            display_name="Save Video",
            category=cls.CATEGORY,
            description=cls.DESCRIPTION,
            search_aliases=cls.SEARCH_ALIASES,
            inputs=[
                io.Image.Input("images", tooltip="Image batch used as the video frames, in order."),
                io.String.Input("filename_prefix", default="QG_tools/video",
                                tooltip="Output name under the output folder; a subfolder is allowed."),
                io.Float.Input("fps", default=24.0, min=0.1, max=120.0, step=1.0,
                               tooltip="Playback frame rate."),
                io.Combo.Input("format", options=FORMATS, default="mp4",
                               tooltip="Container: mp4 or mkv with h264/mpeg4, webm with vp9."),
                io.Combo.Input("codec", options=CODECS, default="h264",
                               tooltip="h264 and mpeg4 for mp4/mkv; vp9 for mkv/webm."),
                io.Int.Input("crf", default=18, min=0, max=51, step=1,
                             tooltip="Constant rate factor for h264/vp9. Lower means higher quality and larger files."),
            ],
            outputs=[
                io.String.Output("path", tooltip="Saved file path relative to the output folder."),
            ],
            is_output_node=True,
        )

    @classmethod
    def validate_inputs(cls, images=None, filename_prefix="QG_tools/video", fps=24.0,
                        format="mp4", codec="h264", crf=18):
        if format not in _COMPATIBLE:
            return "Save Video: unknown format %r" % (format,)
        if codec not in _COMPATIBLE[format]:
            return "Save Video: codec %r is not valid for %s (use %s)" % (
                codec, format, " or ".join(_COMPATIBLE[format]))
        return True

    @classmethod
    def execute(cls, images, filename_prefix="QG_tools/video", fps=24.0,
                format="mp4", codec="h264", crf=18):
        relative, _ = encode_video(images, filename_prefix, fps, format, codec, crf)
        folder = os.path.dirname(relative)
        return io.NodeOutput(
            relative,
            ui=ui.PreviewVideo([ui.SavedResult(os.path.basename(relative),
                                               folder, io.FolderType.output)]),
        )


NODE_CLASS_MAPPINGS = {"QG_SaveVideo": QGSaveVideo}
NODE_DISPLAY_NAME_MAPPINGS = {"QG_SaveVideo": "Save Video"}

__all__ = ["NODE_CLASS_MAPPINGS", "NODE_DISPLAY_NAME_MAPPINGS"]
