# -*- coding: utf-8 -*-
"""QG_ColorCalibrator — bring an AI-edited picture's untouched area back to the original look.

Self-written for ComfyUI-QG-tools (2026-12-06). The workflow — detect what
changed between two pictures, keep the edited content inside that region, and
correct the colour of everything outside it — is a common retouching step;
the implementation below is original and uses only torch / PIL primitives.

Steps
-----
1. Resize the edited picture to the original's size if needed.
2. Build the change mask from the per-pixel maximum channel difference,
   followed by open / close / dilate morphology and an optional edge feather.
3. Estimate a per-channel affine map (scale + shift) from edited to original
   using pixels well outside the change mask. scale is clamped to 0.5..2.0 so
   a tiny sample cannot blow up the correction.
4. Estimate a contrast ratio on the same reliable pixels and pull the overall
   span back towards the original around the corrected black point.
5. Outside the change mask either paste the original exactly, or paste only
   its low frequency so the edited picture keeps its high-frequency detail.

The changed_ratio output is the mean of the final mask, useful as a quick
sanity check that detection did not swallow the whole frame.
"""

from __future__ import annotations

import torch
import torch.nn.functional as F

from comfy_api.latest import io

OUTSIDE_MODES = ["edited", "original"]


def _image_batch(value, label):
    if not torch.is_tensor(value):
        raise ValueError("Color Calibrator: %s must be an IMAGE tensor, got %s"
                         % (label, type(value).__name__))
    if value.ndim == 3:
        return value.unsqueeze(0)
    if value.ndim != 4 or value.shape[-1] < 3:
        raise ValueError("Color Calibrator: %s needs [H,W,C] or [B,H,W,C] with C>=3"
                         % label)
    return value


def _fit_size(edited, height, width):
    if edited.shape[1:3] == (height, width):
        return edited
    moved = edited.movedim(-1, 1)
    resized = F.interpolate(moved, size=(height, width), mode="bilinear",
                            align_corners=False)
    return resized.movedim(1, -1).contiguous()


def _dilate(mask, kernel):
    if kernel <= 1:
        return mask
    # Force an odd kernel: an even one with padding=kernel//2 makes max_pool2d
    # grow the tensor by one pixel per pass, which then breaks the later mask
    # indexing on small images (e.g. 8x8 with open_k=32).
    k = int(kernel) | 1
    x = mask.unsqueeze(1)
    return F.max_pool2d(x, k, stride=1, padding=k // 2).squeeze(1)


def _erode(mask, kernel):
    if kernel <= 1:
        return mask
    return 1.0 - _dilate(1.0 - mask, kernel)


def _blur(x, sigma):
    """Small separable box blur (three passes approximate a Gaussian)."""
    if sigma <= 0.5:
        return x
    if x.ndim == 3:
        return _blur(x.unsqueeze(-1), sigma).squeeze(-1)
    k = max(3, int(sigma) | 1)
    moved = x.movedim(-1, 1).contiguous()
    for _ in range(3):
        moved = F.avg_pool2d(F.pad(moved, (k // 2, k // 2, k // 2, k // 2),
                                   mode="replicate"), k, stride=1)
    return moved.movedim(1, -1).contiguous()


def _change_mask(original, edited, threshold, expand, open_k, close_k, feather,
                 external=None):
    diff = (original[..., :3] - edited[..., :3]).abs().max(dim=-1).values
    mask = (diff > float(threshold) / 255.0).to(torch.float32)
    if open_k > 1:
        mask = _dilate(_erode(mask, open_k), open_k)
    if close_k > 1:
        mask = _erode(_dilate(mask, close_k), close_k)
    if expand > 1:
        mask = _dilate(mask, expand | 1)
    if external is not None:
        m = external
        if m.ndim == 2:
            m = m.unsqueeze(0)
        elif m.ndim == 4:
            m = m[..., 0]
        if m.ndim != 3 or m.shape[1:] != mask.shape[1:]:
            raise ValueError("Color Calibrator: external mask size does not match the image")
        if m.shape[0] == 1 and mask.shape[0] > 1:
            m = m.expand(mask.shape[0], -1, -1)
        if m.shape[0] != mask.shape[0]:
            raise ValueError("Color Calibrator: external mask batch does not match the image")
        mask = torch.maximum(mask, m.to(device=mask.device, dtype=torch.float32).clamp(0.0, 1.0))
    if feather > 0:
        mask = _blur(mask, float(feather))
    return mask.clamp(0.0, 1.0)


def _affine(original, edited, reliable):
    """Per-channel scale + shift estimated on reliable pixels."""
    selected = reliable > 0.5
    count = int(selected.sum())
    if count < 16:
        return None
    x = edited[selected].to(torch.float64)
    y = original[selected].to(torch.float64)
    mx, my = x.mean(dim=0), y.mean(dim=0)
    dx, dy = x - mx, y - my
    cov = (dx * dy).sum(dim=0)
    var = (dx * dx).sum(dim=0).clamp_min(1e-8)
    scale = (cov / var).clamp(0.5, 2.0)
    shift = my - mx * scale
    return scale.to(edited.dtype), shift.to(edited.dtype), x, y


def calibrate(original, edited, threshold=12, expand=8, open_k=3, close_k=3,
              strength=1.0, outside_mode="edited", feather=8, mask=None):
    """Return ``(image, mask, changed_ratio)``."""
    src = _image_batch(original, "image_original")
    edt = _image_batch(edited, "image_edited")
    if src.shape[0] != edt.shape[0]:
        raise ValueError("Color Calibrator: the two images have different batch sizes")
    height, width = src.shape[1], src.shape[2]
    edt = _fit_size(edt, height, width)

    base = src[..., :3].to(torch.float32)
    target = edt[..., :3].to(torch.float32)
    s = float(strength)
    if not 0.0 <= s <= 1.0:
        raise ValueError("Color Calibrator: strength must be between 0 and 1")
    mode = str(outside_mode)
    if mode not in OUTSIDE_MODES:
        mode = OUTSIDE_MODES[0]

    change = _change_mask(base, target, threshold, expand, open_k, close_k,
                          feather, mask)
    reliable = 1.0 - change
    fitted = _affine(base, target, reliable)
    corrected = target
    if fitted is not None and s > 0:
        scale, shift, x, y = fitted
        mapped = target * scale.view(1, 1, 1, 3) + shift.view(1, 1, 1, 3)
        # Contrast pull-back: compare the spread AFTER the affine fit with the
        # original's. Dividing by a >1 pulls an over-stretched picture back;
        # using the pre-fit spread here would undo the affine scale.
        std_mapped = (x * scale + shift).std(dim=0).clamp_min(1e-4)
        std_o = y.std(dim=0).clamp_min(1e-4)
        a = (std_mapped / std_o).clamp(0.3, 3.0).mean()
        black = mapped.amin(dim=(1, 2), keepdim=True)
        mapped = (mapped - black) / a + black
        corrected = target + (mapped - target) * s

    if mode == "original":
        outside = base
    else:
        low_src = _blur(base, 16.0)
        low_corr = _blur(corrected, 16.0)
        outside = low_src + (corrected - low_corr)

    w = change.unsqueeze(-1)
    out = corrected * w + outside * (1.0 - w)
    out = out.clamp(0.0, 1.0)
    if src.shape[-1] > 3:
        out = torch.cat([out, src[..., 3:]], dim=-1)
    ratio_value = float(change.mean())
    return out, change, ratio_value


class QGColorCalibrator(io.ComfyNode):
    """Correct an edited picture's colour outside the changed region."""

    CATEGORY = "QG-tools/Image"
    DESCRIPTION = (
        "Compare an original and an AI-edited picture, detect what changed and "
        "correct the colour of everything outside that region: a per-channel "
        "affine fit plus a contrast pull-back. Supply a MASK to skip detection. "
        "Inside the change region the edited content is kept as-is. Outputs the "
        "corrected image, the mask used, and the changed-area ratio."
    )
    SEARCH_ALIASES = [
        "calibrate", "colour", "match", "reference", "changed", "restore",
        "校色", "校准", "颜色", "改图", "qg",
    ]

    @classmethod
    def define_schema(cls):
        return io.Schema(
            node_id="QG_ColorCalibrator",
            display_name="Color Calibrator",
            category=cls.CATEGORY,
            description=cls.DESCRIPTION,
            search_aliases=cls.SEARCH_ALIASES,
            inputs=[
                io.Image.Input("image_original", tooltip="The reference picture."),
                io.Image.Input("image_edited", tooltip="The AI-edited picture to correct."),
                io.Mask.Input(
                    "mask", optional=True,
                    tooltip="Optional. Use this change mask instead of detecting one.",
                ),
                io.Int.Input(
                    "threshold", default=12, min=0, max=255, step=1,
                    tooltip="Per-channel difference (0..255) above which a pixel counts as changed.",
                ),
                io.Int.Input(
                    "expand", default=8, min=0, max=64, step=1,
                    tooltip="Grow the change mask by this many pixels to include transition edges.",
                ),
                io.Int.Input(
                    "open_k", default=3, min=0, max=32, step=1,
                    tooltip="Opening kernel that removes isolated noise from the change mask.",
                ),
                io.Int.Input(
                    "close_k", default=3, min=0, max=32, step=1,
                    tooltip="Closing kernel that fills small holes inside the change mask.",
                ),
                io.Float.Input(
                    "strength", default=1.0, min=0.0, max=1.0, step=0.05,
                    tooltip="0 keeps the edited picture untouched; 1 applies the full correction.",
                ),
                io.Combo.Input(
                    "outside_mode",
                    options=list(OUTSIDE_MODES),
                    default="edited",
                    tooltip=(
                        "edited: paste the original's low frequency outside the change region "
                        "and keep the edited high frequency. original: paste the original exactly."
                    ),
                ),
                io.Int.Input(
                    "feather", default=8, min=0, max=64, step=1,
                    tooltip="Soften the mask edge by this many pixels.",
                ),
            ],
            outputs=[
                io.Image.Output("image", tooltip="The colour-corrected picture."),
                io.Mask.Output("mask", tooltip="The change mask that was detected or supplied."),
                io.Float.Output("changed_ratio", tooltip="Fraction of pixels inside the change mask."),
            ],
        )

    @classmethod
    def execute(cls, image_original, image_edited, mask=None, threshold=12,
                expand=8, open_k=3, close_k=3, strength=1.0,
                outside_mode="edited", feather=8):
        image, change, ratio = calibrate(
            image_original, image_edited, threshold, expand, open_k, close_k,
            strength, outside_mode, feather, mask)
        return io.NodeOutput(image, change, ratio)


NODE_CLASS_MAPPINGS = {"QG_ColorCalibrator": QGColorCalibrator}
NODE_DISPLAY_NAME_MAPPINGS = {"QG_ColorCalibrator": "Color Calibrator"}

__all__ = ["NODE_CLASS_MAPPINGS", "NODE_DISPLAY_NAME_MAPPINGS"]
