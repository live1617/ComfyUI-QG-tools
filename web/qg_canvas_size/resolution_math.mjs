// Copyright (c) 2026 ausboss · MIT（全文见 licenses/ComfyUI-AusBoss-LICENSE.txt）
// Modified for ComfyUI-QG-tools on 2026-12-27；算法移植自 ComfyUI-AusBoss（MIT）。
// 画布尺寸卡片的纯几何算法：吸附、比例、拖拽映射、尺寸阶梯与工作流尺寸策略。
// 无 DOM 依赖，便于用 node --test 直接覆盖；算法移植自 ComfyUI-AusBoss（MIT）
// 的 resolution_math，保留相同的数学口径与边界处理。

export const DIM_MIN = 64;
export const DIM_MAX = 8192;
export const SNAP_STEPS = [8, 16, 32, 64];
export const DEFAULT_SNAP = 32;

export function clampDim(value) {
  const number = Math.round(Number(value));
  if (!Number.isFinite(number)) return DIM_MIN;
  return Math.max(DIM_MIN, Math.min(DIM_MAX, number));
}

// 向步进取整，但不低于一个步进，避免小尺寸被吸成 0。
export function snapDim(value, step = DEFAULT_SNAP) {
  const s = Number(step) > 0 ? Number(step) : 1;
  return clampDim(Math.max(s, Math.round(Number(value) / s) * s));
}

function gcd(a, b) {
  let x = Math.abs(Math.round(a));
  let y = Math.abs(Math.round(b));
  while (y) [x, y] = [y, x % y];
  return x || 1;
}

function lcm(a, b) {
  return (a * b) / gcd(a, b);
}

// 比例锁定的统一吸附系统：w = rx·k、h = ry·k，当 k 取
// lcm(step/gcd(step,rx), step/gcd(step,ry)) 的倍数时两边都精确落在网格上。
export function ratioStride(ratio, step) {
  const s = Number(step) > 0 ? Math.round(step) : 1;
  if (s <= 1) return 1;
  return lcm(s / gcd(s, ratio.x), s / gcd(s, ratio.y));
}

export function strideWarning(ratio, step, threshold = 256) {
  const stride = ratioStride(ratio, step);
  return stride * Math.max(ratio.x, ratio.y) > threshold;
}

export function reduceRatio(width, height) {
  const d = gcd(width, height);
  return { x: Math.round(width / d), y: Math.round(height / d) };
}

export function ratioLabel(width, height) {
  const { x, y } = reduceRatio(width, height);
  if (x <= 32 && y <= 32) return `${x}:${y}`;
  const value = width / height;
  return value >= 1
    ? `~${(Math.round(value * 100) / 100)}:1`
    : `~1:${(Math.round((1 / value) * 100) / 100)}`;
}

export function megapixels(width, height) {
  return Math.round((width * height) / 10000) / 100;
}

export function readout(width, height) {
  return `${width} × ${height}  ·  ${megapixels(width, height).toFixed(2)} MP  ·  ${ratioLabel(width, height)}`;
}

export function fitRectInBox(aspectW, aspectH, boxW, boxH) {
  const scale = Math.min(boxW / aspectW, boxH / aspectH);
  return { w: Math.max(1, aspectW * scale), h: Math.max(1, aspectH * scale) };
}

export function ratioSizeForAxis(ratio, axis, target, step = 1) {
  const r = axis === "height" ? ratio.y : ratio.x;
  const kStep = ratioStride(ratio, step);
  const minK = Math.ceil(Math.max(DIM_MIN / ratio.x, DIM_MIN / ratio.y) / kStep) * kStep;
  const maxK = Math.floor(Math.min(DIM_MAX / ratio.x, DIM_MAX / ratio.y) / kStep) * kStep;
  if (minK > maxK) {
    const factor = Math.min(DIM_MAX / Math.max(ratio.x, ratio.y),
      Math.max(DIM_MIN / Math.min(ratio.x, ratio.y), target / r));
    return { width: snapDim(ratio.x * factor, step), height: snapDim(ratio.y * factor, step) };
  }
  const k = Math.max(minK, Math.min(maxK, Math.round(target / r / kStep) * kStep));
  return { width: ratio.x * k, height: ratio.y * k };
}

export function ratioSizeNear(ratio, width, height, step = 1) {
  const byW = ratioSizeForAxis(ratio, "width", width, step);
  const byH = ratioSizeForAxis(ratio, "height", height, step);
  const errW = Math.abs(byW.width - width) + Math.abs(byW.height - height);
  const errH = Math.abs(byH.width - width) + Math.abs(byH.height - height);
  return errW <= errH ? byW : byH;
}

// ---------- 舞台拖拽模型 ----------

export function fitStage(width, height, boxW, boxH, cornerRoom = 126) {
  const pad = 10;
  const fit = (top) => Math.min(Math.max(1, boxW - 2 * pad) / width,
    Math.max(1, boxH - top - pad) / height);
  const full = fit(pad);
  const header = 26;
  if ((boxW - width * full) / 2 >= cornerRoom || (boxH - height * full) / 2 >= header)
    return { scale: full, shift: 0 };
  return { scale: fit(header), shift: (header - pad) / 2 };
}

const HANDLE_AXES = {
  e: { x: 1, y: 0 }, w: { x: 1, y: 0 },
  n: { x: 0, y: 1 }, s: { x: 0, y: 1 },
  ne: { x: 1, y: 1 }, nw: { x: 1, y: 1 }, se: { x: 1, y: 1 }, sw: { x: 1, y: 1 },
};

export function outwardDelta(handle, dx, dy) {
  const sx = handle.includes("w") ? -1 : handle.includes("e") ? 1 : 0;
  const sy = handle.includes("n") ? -1 : handle.includes("s") ? 1 : 0;
  return { ox: dx * sx, oy: dy * sy };
}

export function dragResize({
  handle, startWidth, startHeight, dx, dy, scale,
  snap = DEFAULT_SNAP, snapOn = true, lockRatio = false,
}) {
  const axes = HANDLE_AXES[handle] ?? { x: 1, y: 1 };
  const { ox, oy } = outwardDelta(handle, dx, dy);
  const growX = axes.x ? (ox * 2) / scale : 0;
  const growY = axes.y ? (oy * 2) / scale : 0;
  const step = snapOn ? snap : 1;

  if (lockRatio) {
    const ratio = reduceRatio(startWidth, startHeight);
    if (snapOn && strideWarning(ratio, snap)) {
      const factor = Math.max(0.05, 1 + (growX / startWidth + growY / startHeight) / 2);
      return {
        width: snapDim(startWidth * factor, step),
        height: snapDim(startHeight * factor, step),
      };
    }
    const useWidth = axes.x && (!axes.y || Math.abs(growX) >= Math.abs(growY));
    return useWidth
      ? ratioSizeForAxis(ratio, "width", startWidth + growX, step)
      : ratioSizeForAxis(ratio, "height", startHeight + growY, step);
  }
  return {
    width: axes.x ? snapDim(startWidth + growX, step) : snapDim(startWidth, 1),
    height: axes.y ? snapDim(startHeight + growY, step) : snapDim(startHeight, 1),
  };
}

// ---------- 形状 × 预算 ----------

export function applyRatioAtBudget(width, height, ratio, step = DEFAULT_SNAP, portrait = height > width) {
  const flipped = portrait !== ratio.y > ratio.x && ratio.x !== ratio.y;
  const shaped = flipped ? { x: ratio.y, y: ratio.x } : { x: ratio.x, y: ratio.y };
  const area = width * height;
  const idealWidth = Math.sqrt(area * (shaped.x / shaped.y));
  const kStep = ratioStride(shaped, step);
  const candidates = [
    ratioSizeForAxis(shaped, "width", idealWidth, step),
    ratioSizeForAxis(shaped, "width", idealWidth + kStep * shaped.x, step),
    ratioSizeForAxis(shaped, "width", idealWidth - kStep * shaped.x, step),
  ];
  let best = candidates[0];
  let bestError = Infinity;
  for (const size of candidates) {
    const error = Math.abs(size.width * size.height - area);
    if (error < bestError) {
      bestError = error;
      best = size;
    }
  }
  return best;
}

export function chipMatch(width, height, ratio, tolerance = 0.015) {
  const current = reduceRatio(width, height);
  const flippedMatch = current.x === ratio.y && current.y === ratio.x;
  if ((current.x === ratio.x && current.y === ratio.y) || (flippedMatch && ratio.x !== ratio.y)) {
    return { state: "exact", flipped: flippedMatch && ratio.x !== ratio.y };
  }
  const value = width / height;
  const chipValue = ratio.x / ratio.y;
  const drift = Math.abs(Math.log(value / chipValue));
  const driftFlipped = Math.abs(Math.log(value / (ratio.y / ratio.x)));
  if (drift <= tolerance) return { state: "near", flipped: false };
  if (ratio.x !== ratio.y && driftFlipped <= tolerance) return { state: "near", flipped: true };
  return null;
}

export const DEFAULT_RAIL = "1:1, 4:3, 3:2, 16:9, 7:4, 2:1, -5:4, -21:9";
export const RAIL_MAX = 24;

export function parseRatioToken(text) {
  const match = String(text ?? "").trim().match(/^(\d{1,3})\s*[:x×]\s*(\d{1,3})$/i);
  if (!match) return null;
  const a = Number(match[1]);
  const b = Number(match[2]);
  if (!a || !b) return null;
  const long = Math.max(a, b);
  const short = Math.min(a, b);
  const d = gcd(long, short);
  return { x: long / d, y: short / d, label: `${long}:${short}` };
}

export function ratioKey(ratio) {
  return `${Math.max(ratio.x, ratio.y)}:${Math.min(ratio.x, ratio.y)}`;
}

export function railEntries(text) {
  const seen = new Set();
  const entries = [];
  for (const raw of String(text ?? "").split(",")) {
    const token = raw.trim();
    const on = !token.startsWith("-");
    const ratio = parseRatioToken(on ? token : token.slice(1));
    if (!ratio || seen.has(ratioKey(ratio)) || entries.length >= RAIL_MAX) continue;
    seen.add(ratioKey(ratio));
    entries.push({ ...ratio, on });
  }
  return entries.some((entry) => entry.on) ? entries : railEntries(DEFAULT_RAIL);
}

export function railText(entries) {
  return entries.map((entry) => `${entry.on ? "" : "-"}${entry.label}`).join(", ");
}

export function parseRail(text) {
  const seen = new Set();
  const rail = [];
  for (const token of String(text ?? "").split(",")) {
    const match = token.trim().match(/^(\d{1,3})\s*[:x]\s*(\d{1,3})$/i);
    if (!match) continue;
    const x = Number(match[1]);
    const y = Number(match[2]);
    if (!x || !y) continue;
    const d = gcd(x, y);
    const key = `${x / d}:${y / d}`;
    if (seen.has(key)) continue;
    seen.add(key);
    rail.push({ x: x / d, y: y / d, label: `${x}:${y}` });
  }
  return rail.length ? rail : parseRail(DEFAULT_RAIL);
}

export function orientRatio(ratio, portrait) {
  const long = Math.max(ratio.x, ratio.y), short = Math.min(ratio.x, ratio.y);
  const x = portrait ? short : long, y = portrait ? long : short;
  const named = String(ratio.label ?? "").split(":").map(Number);
  if (named.length === 2 && named.every(n => n > 0) && named[0] * ratio.y === named[1] * ratio.x) {
    const [a, b] = [Math.max(...named), Math.min(...named)];
    return { x, y, label: portrait ? `${b}:${a}` : `${a}:${b}` };
  }
  return { x, y, label: `${x}:${y}` };
}

export function railRatioLabel(width, height, rail) {
  const { x, y } = reduceRatio(width, height);
  const match = (rail ?? []).find(r => (r.x === x && r.y === y) || (r.x === y && r.y === x));
  return match ? orientRatio(match, height > width).label : ratioLabel(width, height);
}

// ---------- 快捷尺寸阶梯 ----------

export const LADDER_EDGES = [512, 768, 1024, 1280, 1536, 1792, 2048];

export function quickSizes(width, height, step, count = 8) {
  const ratio = reduceRatio(width, height);
  const kStep = ratioStride(ratio, step);
  const area = ratio.x * ratio.y;
  const seen = new Set();
  const list = [];
  for (const edge of LADDER_EDGES) {
    const idealK = Math.sqrt((edge * edge) / area);
    const k = Math.max(kStep, Math.round(idealK / kStep) * kStep);
    const w = ratio.x * k;
    const h = ratio.y * k;
    if (w < DIM_MIN || h < DIM_MIN || w > DIM_MAX || h > DIM_MAX) continue;
    const key = `${w}x${h}`;
    if (seen.has(key)) continue;
    seen.add(key);
    list.push({ width: w, height: h });
  }
  return list
    .sort((a, b) => a.width * a.height - b.width * b.height)
    .slice(0, count);
}

export function defaultSizeForRatio(ratio, step) {
  return applyRatioAtBudget(1024, 1024, ratio, step, ratio.y > ratio.x);
}

export function offGrid(width, height, step) {
  const s = Number(step) > 0 ? step : 1;
  return width % s !== 0 || height % s !== 0;
}

export function sizeForMegapixels(width, height, targetMp, step = DEFAULT_SNAP) {
  const ratio = reduceRatio(width, height);
  const targetPixels = Math.max(0.05, Number(targetMp) || 0.05) * 1_000_000;
  const idealWidth = Math.sqrt(targetPixels * (ratio.x / ratio.y));
  const candidates = [
    ratioSizeForAxis(ratio, "width", idealWidth, step),
    ratioSizeForAxis(ratio, "width", idealWidth + step, step),
    ratioSizeForAxis(ratio, "width", idealWidth - step, step),
  ];
  let best = candidates[0];
  let bestError = Infinity;
  for (const size of candidates) {
    const error = Math.abs(size.width * size.height - targetPixels);
    if (error < bestError) {
      bestError = error;
      best = size;
    }
  }
  return best;
}

export function parseWorkflowSizes(text) {
  const lines = text.trim().split(/\n/).map(line => line.trim()).filter(Boolean);
  if (lines.length > 24) throw new Error("Choose up to 24 resolutions.");
  const sizes = [];
  for (const line of lines) {
    const match = /^(\d{1,4})\s*[x×]\s*(\d{1,4})$/i.exec(line);
    const pair = match?.slice(1).map(Number);
    if (!pair || pair.some(n => n < DIM_MIN || n > DIM_MAX)) {
      throw new Error(`Enter a width × height between ${DIM_MIN} and ${DIM_MAX} px on each line.`);
    }
    if (!sizes.some(([w, h]) => w === pair[0] && h === pair[1])) sizes.push(pair);
  }
  return sizes;
}

export function workflowRatios(sizes) {
  const ratios = new Map();
  for (const [width, height] of sizes) {
    const { x, y } = reduceRatio(width, height);
    const label = `${x}:${y}`;
    if (!ratios.has(label)) ratios.set(label, { x, y, label, sizes: [] });
    ratios.get(label).sizes.push({ width, height });
  }
  return [...ratios.values()];
}

export function readWorkflowPolicy(value) {
  if (value === "") return { sizes: [], strict: false };
  const invalid = () => { throw new Error("Invalid workflow resolutions."); };
  if (typeof value !== "string" || value.length > 2048) invalid();
  const policy = JSON.parse(value);
  if (typeof policy?.strict !== "boolean" || !Array.isArray(policy.sizes)
      || !policy.sizes.length || policy.sizes.length > 24
      || !policy.sizes.every(pair => Array.isArray(pair) && pair.length === 2
        && pair.every(n => Number.isInteger(n) && n >= DIM_MIN && n <= DIM_MAX))) invalid();
  return { sizes: policy.sizes, strict: policy.strict };
}

export function savedWorkflowPolicy(value, legacy) {
  if (value != null && value !== "" && value !== "image") return value;
  return Array.isArray(legacy) && legacy.length ? JSON.stringify({ strict: true, sizes: legacy }) : "";
}
