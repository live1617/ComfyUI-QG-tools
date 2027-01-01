// 画布尺寸 — 形状 × 像素预算的画布选择器。
// 比例行挑形状，可拖拽的舞台拉伸真实矩形，尺寸阶梯给出当前比例下对齐网格的
// 常用尺寸；宽高只是可见的派生结果，落在两个普通 INT widget 里。存档、撤销、
// API 格式与无头运行全走 LiteGraph 默认通路，不引入状态 blob 和队列期注入。

import { app } from "/scripts/app.js";
import { chainCallback, notifyQgChange, zhPair } from "../shared/index.mjs?v=202701011340";
import { hideInputsInDef, hideWidget } from "../shared/widget_visibility.mjs?v=202701011340";
import { makeScrubInput } from "../shared/scrub_input.mjs?v=202701011340";
import { WIDGET_FRAME, fillNodeHeight, holdVueNodeMinWidth } from "../shared/panel_layout.mjs?v=202701011340";
import { keepKeyInField } from "../shared/canvas_passthrough.mjs?v=202701011340";
import {
  closeSettingsMenu,
  gearIconSvg,
  loadSettings,
  openSettingsMenu,
  saveSetting,
} from "../shared/settings_menu.mjs?v=202701011340";
import {
  DEFAULT_RAIL,
  DEFAULT_SNAP,
  DIM_MAX,
  DIM_MIN,
  RAIL_MAX,
  SNAP_STEPS,
  applyRatioAtBudget,
  chipMatch,
  clampDim,
  defaultSizeForRatio,
  dragResize,
  fitRectInBox,
  fitStage,
  megapixels,
  offGrid,
  orientRatio,
  parseRail,
  parseRatioToken,
  parseWorkflowSizes,
  quickSizes,
  railEntries,
  railRatioLabel,
  railText,
  ratioKey,
  ratioStride,
  readWorkflowPolicy,
  reduceRatio,
  savedWorkflowPolicy,
  sizeForMegapixels,
  strideWarning,
  workflowRatios,
} from "./resolution_math.mjs?v=202701011340";

const NODE_CLASS = "QG_CanvasSize";
const CUSTOM_WIDGET = "qg_canvas_size_panel";
const DEFAULT_WIDTH = 340;
const MIN_WIDTH = 320;
const SECTION_HEAD = 19;
const SECTION_PAD_Y = 14;
const CHIP_H = 24;
const QUICK_H = 22;
const CONTROL_H = 28;
const STAGE_MIN = 140;
const PANEL_PADDING = 6;
const SECTION_GAP = 6;
const REFIT_MS = 160;

const MONO = "ui-monospace, 'Cascadia Mono', Consolas, monospace";
const SETTINGS_SCOPE = "qg_canvas_size";
const PORTRAIT_PROP = "qg_canvas_size_portrait";
const SNAP_PROP = "qg_canvas_size_snap";

const SETTINGS_SCHEMA = [
  {
    key: "default_snap", label: zhPair("Snap step", "吸附步进"), type: "choice",
    options: ["8", "16", "32", "64"], default: "32",
    hint: zhPair("Grid for stage gestures and the size ladder. Typed values are never snapped.",
      "舞台拖拽与尺寸阶梯的网格；手输的尺寸绝不强行吸附。"),
  },
  {
    key: "chips_keep_budget", label: zhPair("Chips keep current budget", "比例按钮保持当前像素预算"), type: "toggle",
    default: true,
    hint: zhPair("On: ratio chips keep your current megapixels. Off: a chip jumps to that ratio's ~1MP size.",
      "开：点比例按钮保持当前百万像素；关：跳到该比例约 1 MP 的尺寸。"),
  },
  {
    key: "rail", label: zhPair("Ratio chips", "比例按钮"), type: "text",
    default: DEFAULT_RAIL,
    hint: zhPair("Which ratios show as chips. Switch them on or off, or add your own, like 21:9.",
      "选择显示哪些比例按钮，可自定义，例如 21:9。"),
  },
  { section: zhPair("Latent output", "Latent 输出") },
  {
    key: "latent", label: zhPair("Latent family", "Latent 家族"), type: "choice",
    options: ["16ch", "4ch", "128ch"], default: "16ch", persist: false,
    hint: zhPair("16ch: SD3, Flux 1, Krea 2, Qwen, Z-Image. 4ch: SD 1.5, SDXL. 128ch: Flux 2 Klein. Stored on this node.",
      "16ch：SD3 / Flux 1 / Krea 2 / Qwen / Z-Image；4ch：SD 1.5 / SDXL；128ch：Flux 2 Klein。保存在本节点。"),
  },
  {
    key: "batch", label: zhPair("Batch size", "批次大小"), type: "number", scrub: true,
    default: 1, min: 1, max: 64, persist: false,
    hint: zhPair("Latents in the batch. Stored on this node.", "一次生成几个空 Latent；保存在本节点。"),
  },
  { section: zhPair("Panel", "面板") },
  {
    key: "show_mp_rings", label: zhPair("MP cost curves", "百万像素等成本曲线"), type: "toggle",
    default: true,
    hint: zhPair("Equal-cost curves on the stage at 0.5 / 1 / 2 MP.",
      "舞台上 0.5 / 1 / 2 MP 的等成本曲线。"),
  },
  {
    key: "show_grid", label: zhPair("Dot grid", "点阵网格"), type: "toggle",
    default: true,
    hint: zhPair("The stage's dotted texture.", "舞台的点阵底纹。"),
  },
];

function installStyles() {
  if (document.getElementById("qgcs-styles")) return;
  const style = document.createElement("style");
  style.id = "qgcs-styles";
  style.textContent = `
  .qgcs-panel, .qgcs-panel * { box-sizing: border-box; }
  .qgcs-panel { display: flex; flex-direction: column; gap: ${SECTION_GAP}px;
    width: 100%; height: 100%; padding: ${PANEL_PADDING}px; overflow: hidden;
    background: rgba(0,0,0,.28); border: 1px solid rgba(0,180,170,.22); border-radius: 8px; font: 400 11px ${MONO}; color: #d7dde2; }
  .qgcs-dialog { color-scheme: dark; width: min(365px, 88vw); border: 1px solid #345554;
    border-radius: 10px; background: #162022; color: #d7e4e3; padding: 18px;
    font: 13px system-ui; }
  .qgcs-dialog::backdrop { background: #0008; }
  .qgcs-dialog textarea { display: block; box-sizing: border-box; width: 100%; margin: 8px 0;
    padding: 8px; font: 13px monospace; }
  .qgcs-dialog input { accent-color: #00b4aa; }
  .qgcs-dialog [role=alert] { color: #ffd49e; }
  .qgcs-dialog p { color: #adc1be; font: 12px/1.45 system-ui; margin: 7px 0 12px; }
  .qgcs-dialog footer { display: flex; justify-content: flex-end; gap: 8px; margin-top: 12px; }
  .qgcs-dialog footer .grow { margin-right: auto; }
  .qgcs-rail-list { list-style: none; margin: 0; padding: 0; max-height: min(320px, 50vh);
    overflow: auto; border: 1px solid #2a3a3a; border-radius: 8px; background: #111819; }
  .qgcs-rail-row { display: flex; align-items: center; gap: 10px; height: 32px;
    padding: 0 6px 0 10px; border-bottom: 1px solid #1f2b2b; cursor: pointer; }
  .qgcs-rail-row:last-child { border-bottom: 0; }
  .qgcs-rail-row.off { color: #6f8482; }
  .qgcs-rail-row .box { width: 24px; height: 16px; display: flex; align-items: center;
    justify-content: center; flex: none; }
  .qgcs-rail-row .box span { display: block; border: 1.4px solid currentColor;
    border-radius: 2px; box-sizing: border-box; }
  .qgcs-rail-row .name { font: 12px ${MONO}; min-width: 44px; }
  .qgcs-rail-row .size { flex: 1; color: #7f9795; font: 11px ${MONO}; }
  .qgcs-rail-row.off .size { color: #4f6260; }
  .qgcs-rail-del { width: 24px; height: 24px; border: 0; border-radius: 5px; background: none;
    color: #7f9795; cursor: pointer; font: 15px/1 system-ui; }
  .qgcs-rail-del:hover { background: #3a2424; color: #ffb4a8; }
  .qgcs-rail-add { display: flex; align-items: center; gap: 8px; margin-top: 10px; }
  .qgcs-rail-add input { flex: 1; min-width: 0; box-sizing: border-box; height: 28px;
    padding: 0 8px; border: 1px solid #345554; border-radius: 6px; background: #0f1516;
    color: #d7e4e3; font: 12px ${MONO}; }
  .qgcs-rail-add input:focus { outline: none; border-color: #00b4aa; }
  .qgcs-sec { flex: none; background: rgba(0,0,0,.28); border: 1px solid rgba(0,180,170,.22);
    border-radius: 8px; padding: 6px 8px 8px; }
  .qgcs-sechead { display: flex; align-items: baseline; justify-content: space-between;
    margin-bottom: 6px; gap: 8px; }
  .qgcs-sechead .label { font: 600 10px system-ui; color: #eef1f1; white-space: nowrap; }
  .qgcs-sechead .hint { font: 400 10px ${MONO}; color: #8d9494; white-space: nowrap;
    overflow: hidden; text-overflow: ellipsis; }
  .qgcs-shaperow { display: flex; gap: 6px; align-items: stretch; }
  .qgcs-subbox { background: rgba(0,0,0,.28); border: 1px solid rgba(0,180,170,.22); border-radius: 6px; padding: 4px; }
  .qgcs-flipbox { flex: none; display: grid; place-items: center; }
  .qgcs-chipbox { flex: 1 1 auto; min-width: 0; display: grid; align-content: start;
    max-height: 65px; overflow-y: auto; }
  .qgcs-chipgrid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 5px; }
  .qgcs-chip { display: flex; align-items: center; justify-content: center; gap: 5px;
    height: ${CHIP_H}px; padding: 0 3px; border-radius: 5px; cursor: pointer;
    font: 500 10.5px ${MONO}; background: rgba(0,0,0,.28); border: 1px solid rgba(0,180,170,.22);
    color: #9aa0a0; transition: border-color .12s, color .12s; white-space: nowrap; overflow: hidden; }
  .qgcs-panel button:disabled { opacity: .4; cursor: default; }
  .qgcs-chip:hover { border-color: #00b4aa; color: #00b4aa; }
  .qgcs-chip.near { border: 1px dashed #3c6663; color: #9fc4c1; }
  .qgcs-chip.exact { background: rgba(0,180,170,.16); border: 1px solid #00b4aa; color: #7fe9e2; }
  .qgcs-chip .glyph { display: inline-block; border: 1.4px solid currentColor;
    border-radius: 1.5px; opacity: .75; flex: none; }
  .qgcs-flip { width: 32px; height: 100%; min-height: ${CHIP_H * 2 + 5}px;
    display: grid; place-items: center; background: rgba(0,0,0,.28); border: 1px solid rgba(0,180,170,.22);
    border-radius: 5px; cursor: pointer; color: #c8cccc; padding: 0; }
  .qgcs-flip:hover { border-color: #00b4aa; color: #00b4aa; }
  .qgcs-flip .glyph { display: block; border: 1.5px solid currentColor; border-radius: 2px; }
  .qgcs-stage { flex: 1 1 auto; min-height: 0; position: relative; overflow: hidden;
    background: rgba(0,0,0,.28); border: 1px solid rgba(0,180,170,.22); border-radius: 8px; outline: none; }
  .qgcs-stage:focus-visible { border-color: #00b4aa; }
  .qgcs-dots { position: absolute; inset: 0; pointer-events: none;
    background-image: radial-gradient(#242727 1px, transparent 1px);
    background-size: 22px 22px; background-position: center; opacity: .55; }
  .qgcs-rings { position: absolute; inset: 0; pointer-events: none; }
  .qgcs-rect { position: absolute; inset: var(--qgcs-inset, 0) 0 0; margin: auto;
    border: 1.5px solid #00b4aa; background: rgba(0,180,170,.10);
    display: flex; flex-direction: column; align-items: center; justify-content: center; }
  .qgcs-rect.easing { transition: width ${REFIT_MS}ms ease, height ${REFIT_MS}ms ease; }
  .qgcs-ghost { position: absolute; inset: var(--qgcs-inset, 0) 0 0; margin: auto;
    border: 1px dashed #4d5555; pointer-events: none; display: none; }
  .qgcs-readout { position: absolute; top: 6px; left: 9px; right: 9px; z-index: 2;
    display: flex; align-items: center; justify-content: space-between; gap: 8px;
    pointer-events: none; white-space: nowrap; text-shadow: 0 1px 2px rgba(0,0,0,.7); }
  .qgcs-readout .dims { font: 600 13px ${MONO}; color: #f0f3f3; letter-spacing: -.01em; }
  .qgcs-readout .meta { display: flex; align-items: center; gap: 5px;
    font: 400 10.5px ${MONO}; color: #8d9494; }
  .qgcs-readout .mp { font-weight: 600; color: #e5eeee; }
  .qgcs-ringlabel { font: 400 8.5px ${MONO}; fill: #4f5656; }
  .qgcs-offgrid { width: 6px; height: 6px; border-radius: 50%; background: #f0a11e; }
  .qgcs-handle { position: absolute; width: 18px; height: 18px; display: grid;
    place-items: center; border: none; background: transparent; padding: 0; }
  .qgcs-handle::after { content: ""; width: 9px; height: 9px; background: #2ee0e8; }
  .qgcs-handle.e { right: -9px; top: 50%; margin-top: -9px; cursor: ew-resize; }
  .qgcs-handle.s { bottom: -9px; left: 50%; margin-left: -9px; cursor: ns-resize; }
  .qgcs-handle.se { right: -9px; bottom: -9px; cursor: nwse-resize; }
  .qgcs-handle.linked { opacity: .3; pointer-events: none; }
  .qgcs-controls { display: flex; align-items: center; gap: 6px; flex-wrap: nowrap; }
  .qgcs-field { display: flex; align-items: center; gap: 4px; flex: 1 1 80px; min-width: 0; }
  .qgcs-field .qgtools-scrub { width: auto; flex: 1 1 auto; min-width: 0;
    height: ${CONTROL_H}px; background: rgba(0,0,0,.28); border-color: rgba(0,180,170,.22); font: 500 13px ${MONO}; }
  .qgcs-field .qgtools-scrub > .qgtools-scrub-input { text-align: left;
    padding-left: 8px; color: #eef1f1; }
  .qgcs-field[inert] .qgtools-scrub, .qgcs-field .qgtools-scrub[inert] {
    border-color: transparent; background: transparent; }
  .qgcs-field[inert] .qgtools-scrub-step, .qgcs-field .qgtools-scrub[inert] .qgtools-scrub-step {
    display: none; }
  .qgcs-field.linked { opacity: .5; pointer-events: none; }
  .qgcs-axis { flex: none; font: 400 9px ${MONO}; color: #565c5c; }
  .qgcs-btn { width: ${CONTROL_H}px; height: ${CONTROL_H}px; flex: none; display: grid;
    place-items: center; background: rgba(0,0,0,.28); border: 1px solid rgba(0,180,170,.22); border-radius: 5px;
    color: #9aa0a0; cursor: pointer; font-size: 12px; padding: 0; }
  .qgcs-btn:hover { border-color: #00b4aa; color: #00b4aa; }
  .qgcs-quick { display: grid; grid-template-columns: repeat(4, 1fr); gap: 5px;
    height: ${QUICK_H * 2 + 5}px; overflow-y: auto; align-content: start; }
  .qgcs-chip.customchip { opacity: .45; cursor: default; pointer-events: none;
    border-style: dashed; grid-column: span 2; }
  .qgcs-quick .qgcs-chip { height: ${QUICK_H}px; font-size: 9.5px; padding: 0 1px; }
  .qgcs-noquick { font: 400 10px ${MONO}; color: #4a5050; padding: 4px 0; grid-column: 1 / -1; }
  .qgcs-sizesec { container-type: inline-size; }
  @container (max-width: 289px) {
    .qgcs-controls { gap: 4px; }
    .qgcs-field { gap: 2px; }
    .qgcs-field .qgtools-scrub > .qgtools-scrub-input { padding-left: 4px; }
    .qgcs-btn { width: 26px; }
  }
  `;
  document.head.append(style);
}

function el(tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

function svgEl(tag) {
  return document.createElementNS("http://www.w3.org/2000/svg", tag);
}

function compactAction(label) {
  const button = el("button", "", label);
  button.type = "button";
  button.style.cssText = "border:1px solid #345554;border-radius:6px;background:#1f3233;color:#d7e4e3;padding:6px 12px;font:12px system-ui;cursor:pointer";
  return button;
}

// ---------- 状态读写 ----------

function getSize(state) {
  return {
    width: clampDim(state.widthWidget.value),
    height: clampDim(state.heightWidget.value),
  };
}

function commitSize(state, width, height, { gesture = false } = {}) {
  if (state.strict && (!isListed(state, width, height)
      || axisLinked(state, "width") || axisLinked(state, "height"))) return;
  if (!axisLinked(state, "width")) state.widthWidget.value = clampDim(width);
  if (!axisLinked(state, "height")) state.heightWidget.value = clampDim(height);
  repaint(state);
  state.node.graph?.setDirtyCanvas(true, true);
  if (!gesture) notifyQgChange();
}

function orientation(state) {
  const properties = state.node.properties ??= {};
  if (typeof properties[PORTRAIT_PROP] !== "boolean") {
    const { width, height } = getSize(state);
    properties[PORTRAIT_PROP] = height > width;
  }
  return properties[PORTRAIT_PROP];
}

function flipOrientation(state) {
  if (axisLinked(state, "width") || axisLinked(state, "height")) return;
  const portrait = !orientation(state);
  state.node.properties[PORTRAIT_PROP] = portrait;
  const { width, height } = getSize(state);
  commitSize(state, portrait ? Math.min(width, height) : Math.max(width, height),
    portrait ? Math.max(width, height) : Math.min(width, height));
  easeRefit(state);
}

// Core Primitive 节点通过 widget 行元数据传播；把 Primitive 的编辑同步回
// 普通后台 widget，不涉及 prompt 导出钩子或自定义序列化。
function syncPrimitiveLinks(state) {
  const target = state.node;
  state.primitiveSources ??= new WeakSet();
  for (const input of target.inputs ?? []) {
    const link = target.graph?.links?.[input.link];
    const source = link && target.graph.getNodeById(link.origin_id);
    if (source?.type !== "PrimitiveNode" || !source.widgets?.[0]) continue;
    const reference = new WeakRef(target);
    const mirror = () => {
      const node = reference.deref();
      if (!node?.graph) return;
      for (const slot of node.inputs ?? []) {
        const edge = node.graph.links?.[slot.link];
        if (!edge || String(edge.origin_id) !== String(source.id)) continue;
        const widget = node.widgets?.find((item) => item.name === slot.name);
        if (widget && widget.value !== source.widgets[0].value) {
          widget.value = source.widgets[0].value;
          widget.callback?.(widget.value);
        }
      }
    };
    if (!state.primitiveSources.has(source)) {
      state.primitiveSources.add(source);
      chainCallback(source.widgets[0], "callback", mirror);
    }
    mirror();
  }
}

function axisLinked(state, name) {
  return !!state.node.inputs?.some(
    (input) => input?.name === name && input.link !== null && input.link !== undefined,
  );
}

function currentSnap(state) {
  const stored = Number(state.node.properties?.[SNAP_PROP]);
  if (Number.isInteger(stored) && stored >= 1 && stored <= 1024) return stored;
  const preferred = Number(state.settings?.default_snap);
  return SNAP_STEPS.includes(preferred) ? preferred : DEFAULT_SNAP;
}

function setSnap(state, step) {
  const value = Math.round(Number(step));
  if (!Number.isFinite(value) || value < 1 || value > 1024) return;
  state.node.properties[SNAP_PROP] = value;
  repaint(state);
}

// ---------- 绘制 ----------

function stageBox(state) {
  return {
    w: Math.max(40, state.stage.clientWidth),
    h: Math.max(40, state.stage.clientHeight),
  };
}

function paintRings(state, scale, shift) {
  const svg = state.rings;
  svg.replaceChildren();
  if (state.settings?.show_mp_rings === false) return;
  const box = stageBox(state);
  svg.setAttribute("viewBox", `0 0 ${box.w} ${box.h}`);
  const cx = box.w / 2;
  const cy = box.h / 2 + shift;
  for (const mp of [0.5, 1, 2]) {
    const points = [];
    for (let i = 0; i <= 60; i += 1) {
      const w = 128 * Math.pow(20000 / 128, i / 60);
      const x = (w * scale) / 2;
      const y = ((mp * 1_000_000) / w) * (scale / 2);
      if (x < cx * 1.4 && y < cy * 1.6) points.push(`${x.toFixed(1)},${y.toFixed(1)}`);
    }
    if (points.length < 2) continue;
    const labelX = box.w - 8;
    const labelW = ((labelX - cx) * 2) / scale;
    const labelY = cy - ((mp * 1_000_000) / labelW) * (scale / 2);
    if (labelW > 0 && labelY > 26 && labelY < box.h - 6) {
      const text = svgEl("text");
      text.setAttribute("x", String(labelX));
      text.setAttribute("y", String(labelY - 3));
      text.setAttribute("text-anchor", "end");
      text.setAttribute("class", "qgcs-ringlabel");
      text.textContent = `${mp} MP`;
      svg.append(text);
    }
    for (const [sx, sy] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) {
      const path = svgEl("polyline");
      path.setAttribute("points", points.join(" "));
      path.setAttribute("fill", "none");
      path.setAttribute("stroke", "#3a4040");
      path.setAttribute("stroke-width", "1");
      path.setAttribute("transform", `translate(${cx} ${cy}) scale(${sx} ${sy})`);
      svg.append(path);
    }
  }
}

function rebuildQuick(state, width, height, snap, custom, picks) {
  const wrap = state.quickWrap;
  wrap.replaceChildren();
  state.quickButtons = [];
  if (custom) {
    const chip = el("button", "qgcs-chip customchip", zhPair("custom", "自定义"));
    chip.type = "button";
    chip.disabled = true;
    wrap.append(chip);
    return;
  }
  const list = picks ?? quickSizes(width, height, snap);
  if (state.strict && !list.length) return;
  if (!list.length) {
    wrap.append(el("span", "qgcs-noquick", zhPair(
      "No on-grid sizes for this ratio at this snap — try a finer snap.",
      "当前比例与步进下没有对齐网格的尺寸，试试更细的吸附步进。")));
    return;
  }
  for (const size of list) {
    const chip = el("button", "qgcs-chip", `${size.width}×${size.height}`);
    chip.type = "button";
    chip.title = zhPair(`Apply ${size.width}×${size.height} exactly.`, `精确设为 ${size.width}×${size.height}。`);
    chip.addEventListener("click", () => {
      if (picks && size.width !== size.height) {
        state.node.properties[PORTRAIT_PROP] = size.height > size.width;
      }
      commitSize(state, size.width, size.height);
      easeRefit(state);
    });
    chip.addEventListener("pointerenter", () => showGhost(state, size.width, size.height));
    chip.addEventListener("pointerleave", () => hideGhost(state));
    wrap.append(chip);
    state.quickButtons.push({ button: chip, size });
  }
}

function isListed(state, width, height) {
  return state.sizes.some(([w, h]) => w === width && h === height);
}

function restorePolicy(state) {
  const widget = state.policyWidget;
  if (!widget) return;
  const legacy = state.node.properties?.qg_canvas_size_workflow;
  widget.value = savedWorkflowPolicy(widget.value, legacy);
  if (state.node.properties) delete state.node.properties.qg_canvas_size_workflow;
  try {
    Object.assign(state, readWorkflowPolicy(widget.value), { policyError: false });
  } catch {
    Object.assign(state, { sizes: [], strict: true, policyError: true });
  }
  const { width, height } = getSize(state);
  if (state.strict && state.sizes.length && !isListed(state, width, height)
      && !axisLinked(state, "width") && !axisLinked(state, "height")) {
    [state.widthWidget.value, state.heightWidget.value] = state.sizes[0];
  }
}

/** 尺寸列表解析错误以中文界面显示时换成本地化说法。 */
function localizeSizeMessage(message) {
  const text = String(message || "");
  if (text.includes("up to 24")) return zhPair(text, "最多填写 24 个尺寸。");
  if (text.includes("between")) return zhPair(text, `每行填写 ${DIM_MIN} 到 ${DIM_MAX} 之间的「宽 × 高」。`);
  return text;
}

function editWorkflowSizes(state) {
  closeSettingsMenu();
  const dialog = el("dialog", "qgcs-dialog");
  dialog.setAttribute("aria-label", zhPair("Workflow resolutions", "工作流尺寸"));
  const label = el("label", "", zhPair("Workflow resolutions", "工作流尺寸"));
  const area = el("textarea");
  area.rows = 6;
  area.placeholder = "576 × 1024";
  area.value = state.sizes.map(pair => pair.join(" × ")).join("\n");
  label.append(area);
  const hint = el("p", "", zhPair(
    "One width × height per line. These quick picks are saved with this node.",
    "每行一个「宽 × 高」，这些快捷尺寸随工作流保存。"));
  const lock = el("label");
  const checkbox = el("input");
  checkbox.type = "checkbox";
  checkbox.checked = state.strict;
  lock.append(checkbox, zhPair(" Limit choices to this list", " 只允许选择列表中的尺寸"));
  const description = el("p", "", zhPair(
    "Only listed sizes and their exact aspect ratios can be selected. Linked dimensions are checked when the workflow runs.",
    "开启后只能选列表中的尺寸及其精确比例；运行前会校验已连线的宽高。"));
  const error = el("div");
  error.setAttribute("role", "alert");
  const footer = el("footer");
  const cancel = compactAction(zhPair("Cancel", "取消"));
  const save = compactAction(zhPair("Save sizes", "保存尺寸"));
  cancel.onclick = () => dialog.close();
  save.onclick = () => {
    let sizes;
    try {
      sizes = parseWorkflowSizes(area.value);
      if (checkbox.checked && !sizes.length) {
        throw new Error(zhPair("Add a resolution, or turn off the limit to allow any size.",
          "请添加尺寸，或关闭限制以允许任意尺寸。"));
      }
    } catch (e) {
      error.textContent = localizeSizeMessage(e.message);
      area.focus();
      return;
    }
    state.policyWidget.value = sizes.length ? JSON.stringify({ strict: checkbox.checked, sizes }) : "";
    restorePolicy(state);
    buildPanel(state);
    fitNode(state);
    notifyQgChange();
    dialog.close();
  };
  footer.append(cancel, save);
  dialog.append(label, hint, lock, description, error, footer);
  document.body.append(dialog);
  dialog.addEventListener("close", () => dialog.remove(), { once: true });
  dialog.showModal();
}

function editRatioRail(state) {
  closeSettingsMenu();
  let entries = railEntries(state.settings?.rail);
  const dialog = el("dialog", "qgcs-dialog");
  dialog.setAttribute("aria-label", zhPair("Ratio chips", "比例按钮"));
  const heading = el("label", "", zhPair("Ratio chips", "比例按钮"));
  const hint = el("p", "", zhPair(
    "Ticked ratios show as chips on every Canvas Size node. The flip button on the node turns any of them portrait.",
    "勾选的比例会显示在每个「画布尺寸」节点上；节点左侧的翻转按钮可切换横竖。"));
  const list = el("ul", "qgcs-rail-list");
  const addRow = el("div", "qgcs-rail-add");
  const input = el("input");
  input.type = "text";
  input.placeholder = zhPair("Add a ratio, like 21:9", "添加比例，例如 21:9");
  input.setAttribute("aria-label", zhPair("New ratio", "新比例"));
  const add = compactAction(zhPair("Add", "添加"));
  addRow.append(input, add);
  const error = el("div");
  error.setAttribute("role", "alert");

  const render = () => {
    list.textContent = "";
    const snap = currentSnap(state);
    for (const entry of entries) {
      const row = el("li", `qgcs-rail-row${entry.on ? "" : " off"}`);
      const check = el("input");
      check.type = "checkbox";
      check.checked = entry.on;
      check.setAttribute("aria-label", `Show ${entry.label}`);
      const box = el("span", "box");
      const glyph = el("span");
      const fitted = fitRectInBox(entry.x, entry.y, 22, 14);
      glyph.style.width = `${fitted.w.toFixed(1)}px`;
      glyph.style.height = `${fitted.h.toFixed(1)}px`;
      box.append(glyph);
      const size = defaultSizeForRatio(entry, snap);
      const del = el("button", "qgcs-rail-del", "×");
      del.type = "button";
      del.title = zhPair(`Remove ${entry.label}`, `移除 ${entry.label}`);
      del.setAttribute("aria-label", del.title);
      const toggle = () => {
        entry.on = !entry.on;
        error.textContent = "";
        render();
      };
      check.addEventListener("click", (event) => { event.stopPropagation(); toggle(); });
      row.addEventListener("click", (event) => { if (event.target !== del) toggle(); });
      del.addEventListener("click", (event) => {
        event.stopPropagation();
        entries = entries.filter(other => other !== entry);
        error.textContent = "";
        render();
      });
      row.append(check, box, el("span", "name", entry.label),
        el("span", "size", `${size.width} × ${size.height}`), del);
      list.append(row);
    }
    add.disabled = entries.length >= RAIL_MAX;
  };

  const addTyped = () => {
    const ratio = parseRatioToken(input.value);
    if (!ratio) {
      error.textContent = zhPair("Type a ratio as two whole numbers, like 21:9 or 5:4.",
        "请输入两个整数构成的比例，如 21:9 或 5:4。");
      input.focus();
      return;
    }
    const existing = entries.find(entry => ratioKey(entry) === ratioKey(ratio));
    if (existing) {
      existing.on = true;
      error.textContent = zhPair(`${existing.label} is already in the list, so it is switched on.`,
        `${existing.label} 已在列表中，已改为勾选。`);
    } else if (entries.length >= RAIL_MAX) {
      error.textContent = zhPair(`The list holds up to ${RAIL_MAX} ratios. Remove one first.`,
        `最多容纳 ${RAIL_MAX} 条比例，请先移除一条。`);
      return;
    } else {
      entries.push({ ...ratio, on: true });
      error.textContent = "";
    }
    input.value = "";
    render();
    list.lastElementChild?.scrollIntoView?.({ block: "nearest" });
    input.focus();
  };
  add.onclick = addTyped;
  input.addEventListener("keydown", (event) => {
    keepKeyInField(event);
    if (event.key !== "Enter") return;
    event.preventDefault();
    addTyped();
  });

  const footer = el("footer");
  const reset = compactAction(zhPair("Reset to defaults", "恢复默认"));
  reset.classList.add("grow");
  reset.onclick = () => {
    entries = railEntries(DEFAULT_RAIL);
    error.textContent = "";
    render();
  };
  const cancel = compactAction(zhPair("Cancel", "取消"));
  const save = compactAction(zhPair("Save", "保存"));
  cancel.onclick = () => dialog.close();
  save.onclick = () => {
    if (!entries.some(entry => entry.on)) {
      error.textContent = zhPair("Keep at least one ratio switched on.", "至少保留一个勾选的比例。");
      return;
    }
    const rail = railText(entries);
    saveSetting(SETTINGS_SCOPE, SETTINGS_SCHEMA, "rail", rail);
    for (const other of canvasSizeStates()) {
      other.settings = { ...other.settings, rail };
      buildPanel(other);
      fitNode(other);
    }
    dialog.close();
  };
  footer.append(reset, cancel, save);
  dialog.append(heading, hint, list, addRow, error, footer);
  document.body.append(dialog);
  dialog.addEventListener("close", () => dialog.remove(), { once: true });
  render();
  dialog.showModal();
}

function canvasSizeStates() {
  const states = new Set();
  for (const graph of [app.graph, app.canvas?.graph]) {
    for (const node of graph?.nodes ?? graph?._nodes ?? []) {
      const state = node?.__qgCanvasSize;
      if (state && !state.disposed) states.add(state);
    }
  }
  return states;
}

function repaint(state) {
  const { width, height } = getSize(state);
  const snap = currentSnap(state);
  const portrait = orientation(state);
  const ratio = reduceRatio(width, height);

  state.dimLabel.textContent = `${width} × ${height}`;
  state.subMp.textContent = `${megapixels(width, height).toFixed(2)} MP`;
  state.subRatio.textContent = state.strict ? `${ratio.x}:${ratio.y}` : railRatioLabel(width, height, state.railRatios);
  state.offGridDot.style.display = !state.strict && offGrid(width, height, snap) ? "" : "none";
  state.dots.style.display = state.settings?.show_grid === false ? "none" : "";

  const box = stageBox(state);
  const sideRoom = 14 + Math.max(state.dimLabel.offsetWidth, state.subMp.parentElement.offsetWidth);
  const frame = state.frame = state.frozenFrame ?? fitStage(width, height, box.w, box.h, sideRoom);
  const { scale, shift } = frame;
  state.stage.style.setProperty("--qgcs-inset", `${2 * shift}px`);
  state.rect.style.width = `${Math.max(8, width * scale)}px`;
  state.rect.style.height = `${Math.max(8, height * scale)}px`;
  paintRings(state, scale, shift);

  const shapeHint = state.strict ? zhPair("Workflow ratios", "工作流比例")
    : width === height
      ? (portrait ? zhPair("square · chips portrait", "方形 · 比例按钮竖排")
        : zhPair("square · chips landscape", "方形 · 比例按钮横排"))
      : (portrait ? zhPair("portrait", "竖图") : zhPair("landscape", "横图"));
  state.orientLabel.textContent = shapeHint;
  const flipFit = portrait ? { w: 11, h: 15 } : { w: 15, h: 11 };
  state.flipGlyph.style.width = `${flipFit.w}px`;
  state.flipGlyph.style.height = `${flipFit.h}px`;
  state.flipButton.title = width === height
    ? (portrait ? zhPair("Square canvas: the ratio chips land portrait. Click to switch.",
      "方形画布：比例按钮按竖图排列，点击切换。")
      : zhPair("Square canvas: the ratio chips land landscape. Click to switch.",
        "方形画布：比例按钮按横图排列，点击切换。"))
    : (portrait ? zhPair("Flip to landscape", "翻转为横图") : zhPair("Flip to portrait", "翻转为竖图"));
  state.flipButton.setAttribute("aria-pressed", String(portrait));

  state.chipButtons.forEach(({ button, ratio: chipRatio, glyph, label }) => {
    const oriented = state.strict ? chipRatio : orientRatio(chipRatio, portrait);
    const fitted = fitRectInBox(oriented.x, oriented.y, 14, 14);
    glyph.style.width = `${fitted.w.toFixed(1)}px`;
    glyph.style.height = `${fitted.h.toFixed(1)}px`;
    label.textContent = oriented.label;
    button.title = state.strict
      ? zhPair(`Show approved ${oriented.label} sizes`, `显示允许的 ${oriented.label} 尺寸`)
      : zhPair(`${oriented.label}: reshape to this ratio. The flip button on the left sets the orientation.`,
        `${oriented.label}：改为该比例；左侧翻转按钮决定横竖方向。`);
    const candidate = chipMatch(width, height, oriented);
    const match = state.strict
      ? (ratio.x === chipRatio.x && ratio.y === chipRatio.y ? { state: "exact" } : null)
      : candidate?.flipped ? null : candidate;
    button.setAttribute("aria-pressed", String(match?.state === "exact"));
    button.classList.toggle("exact", match?.state === "exact");
    button.classList.toggle("near", match?.state === "near");
  });

  const widthLinked = axisLinked(state, "width");
  const heightLinked = axisLinked(state, "height");
  const linked = widthLinked || heightLinked;
  state.flipButton.disabled = linked || state.strict;
  state.swapButton.disabled = linked || (state.strict && (width === height || !isListed(state, height, width)));
  state.budgetControl.root.inert = linked || state.strict;
  state.budgetControl.root.style.opacity = linked || state.strict ? ".65" : "";
  for (const { button } of state.chipButtons) button.disabled = linked;
  state.widthControl.set(width);
  state.heightControl.set(height);
  state.budgetControl.set(megapixels(width, height));
  for (const [field, wired] of [[state.widthField, widthLinked], [state.heightField, heightLinked]]) {
    field.inert = wired || state.strict;
    field.classList.toggle("linked", wired);
  }
  state.handles.e.classList.toggle("linked", widthLinked);
  state.handles.s.classList.toggle("linked", heightLinked);
  state.handles.se.classList.toggle("linked", linked);

  if (!state.dragging) {
    const onRail = state.railRatios?.some(
      (railRatio) => chipMatch(width, height, railRatio)?.state === "exact",
    );
    const group = state.strict && state.railRatios.find(r => r.x === ratio.x && r.y === ratio.y);
    const picks = state.strict ? (group?.sizes ?? []) : state.sizes.length
      ? state.sizes.map(([w, h]) => ({ width: w, height: h })) : null;
    const quickKey = picks ? JSON.stringify(picks) : onRail ? `${ratio.x}:${ratio.y}/${snap}` : `custom/${snap}`;
    if (state.quickKey !== quickKey) {
      state.quickKey = quickKey;
      rebuildQuick(state, width, height, snap, !picks && !onRail, picks);
    }
    state.quickHint.textContent = state.policyError
      ? zhPair("Invalid list · edit in settings", "列表无效 · 请在齿轮中编辑")
      : linked && state.strict ? zhPair("Linked size checked at run", "已连线尺寸将在运行时校验")
      : state.strict ? zhPair(`Allowed · ${ratio.x}:${ratio.y}`, `允许 · ${ratio.x}:${ratio.y}`)
      : picks ? zhPair("Workflow recommendations", "工作流推荐")
      : onRail ? zhPair(`for ${railRatioLabel(width, height, state.railRatios)} · /${snap}`,
        `适用 ${railRatioLabel(width, height, state.railRatios)} · /${snap}`)
      : zhPair(`custom · /${snap}`, `自定义 · /${snap}`);
  }
  state.quickButtons.forEach(({ button, size }) => {
    button.disabled = linked;
    const selected = size.width === width && size.height === height;
    button.classList.toggle("exact", selected);
    button.setAttribute("aria-pressed", String(selected));
  });
}

function showGhost(state, width, height) {
  const { scale } = state.frame;
  state.ghost.style.width = `${width * scale}px`;
  state.ghost.style.height = `${height * scale}px`;
  state.ghost.style.display = "";
}

function hideGhost(state) {
  state.ghost.style.display = "none";
}

function easeRefit(state) {
  state.frozenFrame = null;
  state.rect.classList.add("easing");
  repaint(state);
  clearTimeout(state.easeTimer);
  state.easeTimer = setTimeout(() => state.rect.classList.remove("easing"), REFIT_MS + 30);
}

// ---------- 手势 ----------

function beginHandleDrag(state, handle, event) {
  if (state.strict || event.button !== 0 || state.disposed) return;
  if ((handle !== "s" && axisLinked(state, "width")) || (handle !== "e" && axisLinked(state, "height"))) return;
  event.preventDefault();
  event.stopPropagation();
  const start = getSize(state);
  state.frozenFrame = state.frame;
  state.dragging = true;
  const origin = { x: event.clientX, y: event.clientY };
  state.dragAbort?.abort();
  const abort = state.dragAbort = new AbortController();
  const zoom = state.stage.getBoundingClientRect().width / state.stage.offsetWidth || 1;
  const move = (moveEvent) => {
    const next = dragResize({
      handle,
      startWidth: start.width,
      startHeight: start.height,
      dx: (moveEvent.clientX - origin.x) / zoom,
      dy: (moveEvent.clientY - origin.y) / zoom,
      scale: state.frozenFrame.scale,
      snap: currentSnap(state),
      snapOn: !moveEvent.altKey,
      lockRatio: handle === "se" ? !moveEvent.shiftKey : false,
    });
    commitSize(state, next.width, next.height, { gesture: true });
  };
  const finish = (commit) => {
    abort.abort();
    state.dragging = false;
    if (!commit) commitSize(state, start.width, start.height, { gesture: true });
    easeRefit(state);
    if (commit) notifyQgChange();
  };
  window.addEventListener("pointermove", move, { capture: true, signal: abort.signal });
  window.addEventListener("pointerup", () => finish(true), { capture: true, signal: abort.signal });
  window.addEventListener("pointercancel", () => finish(false), { capture: true, signal: abort.signal });
  window.addEventListener("keydown", (keyEvent) => {
    if (keyEvent.key === "Escape") {
      keyEvent.preventDefault();
      keyEvent.stopPropagation();
      finish(false);
    }
  }, { capture: true, signal: abort.signal });
}

function sizeField(state, key) {
  const field = el("div", "qgcs-field");
  const control = makeScrubInput({
    value: getSize(state)[key],
    min: DIM_MIN,
    max: DIM_MAX,
    step: currentSnap(state),
    fineStep: 8,
    decimals: 0,
    title: zhPair(`${key === "width" ? "Width" : "Height"} in pixels.`,
      `${key === "width" ? "宽度" : "高度"}（像素）。`),
    onChange: (value) => {
      const size = getSize(state);
      state.dragging = true;
      commitSize(state,
        key === "width" ? value : size.width,
        key === "height" ? value : size.height,
        { gesture: true });
    },
    onSettle: () => {
      state.dragging = false;
      easeRefit(state);
      notifyQgChange();
    },
  });
  const axis = el("span", "qgcs-axis", key === "width" ? "W" : "H");
  field.append(control.root, axis);
  return { field, control };
}

function sectionHead(label, hint) {
  const head = el("div", "qgcs-sechead");
  head.append(el("span", "label", label));
  const hintEl = el("span", "hint", hint ?? "");
  head.append(hintEl);
  return { head, hintEl };
}

// ---------- 构建面板 ----------

function buildPanel(state) {
  state.dragAbort?.abort();
  state.dragging = false;
  state.frozenFrame = null;
  const panel = state.panel;
  panel.textContent = "";
  state.quickKey = null;

  // (1) 形状：翻转按钮 + 比例按钮网格
  const shapeSec = el("div", "qgcs-sec");
  const shapeHead = sectionHead(zhPair("Shape", "形状"), "");
  shapeSec.append(shapeHead.head);
  state.orientLabel = shapeHead.hintEl;
  const shapeRow = el("div", "qgcs-shaperow");
  const flipBox = el("div", "qgcs-subbox qgcs-flipbox");
  const flip = el("button", "qgcs-flip");
  flip.type = "button";
  flip.setAttribute("aria-label", zhPair("Toggle landscape or portrait", "切换横图或竖图"));
  const flipGlyph = el("span", "glyph");
  flip.append(flipGlyph);
  flip.addEventListener("click", () => flipOrientation(state));
  flipBox.append(flip);
  const chipBox = el("div", "qgcs-subbox qgcs-chipbox");
  const chipGrid = el("div", "qgcs-chipgrid");
  state.flipButton = flip;
  state.flipGlyph = flipGlyph;
  state.chipButtons = [];
  state.railRatios = state.strict ? workflowRatios(state.sizes) : parseRail(state.settings?.rail);
  for (const ratio of state.railRatios) {
    const chip = el("button", "qgcs-chip");
    chip.type = "button";
    const glyph = el("span", "glyph");
    const label = el("span");
    chip.append(glyph, label);
    const chipTarget = () => {
      const size = getSize(state);
      if (state.strict) return ratio.sizes.find(s => s.width === size.width && s.height === size.height) ?? ratio.sizes[0];
      const portrait = orientation(state);
      if (state.settings?.chips_keep_budget) {
        return applyRatioAtBudget(size.width, size.height, ratio, currentSnap(state), portrait);
      }
      return defaultSizeForRatio(orientRatio(ratio, portrait), currentSnap(state));
    };
    chip.addEventListener("click", () => {
      const next = chipTarget();
      commitSize(state, next.width, next.height);
      easeRefit(state);
    });
    chip.addEventListener("pointerenter", () => {
      const next = chipTarget();
      showGhost(state, next.width, next.height);
    });
    chip.addEventListener("pointerleave", () => hideGhost(state));
    chipGrid.append(chip);
    state.chipButtons.push({ button: chip, ratio, glyph, label });
  }
  chipBox.append(chipGrid);
  if (!state.strict) shapeRow.append(flipBox);
  shapeRow.append(chipBox);
  shapeSec.append(shapeRow);
  panel.append(shapeSec);

  // (2) 舞台
  const stage = el("div", "qgcs-stage");
  stage.tabIndex = state.strict ? -1 : 0;
  if (state.strict) stage.title = zhPair("Choose from the workflow's ratio and size buttons.",
    "请从工作流比例与尺寸按钮中选择。");
  const dots = el("div", "qgcs-dots");
  const rings = svgEl("svg");
  rings.classList.add("qgcs-rings");
  const rect = el("div", "qgcs-rect");
  const ghost = el("div", "qgcs-ghost");
  const readout = el("div", "qgcs-readout");
  const dimLabel = el("span", "dims");
  const meta = el("span", "meta");
  const subMp = el("span", "mp");
  const subRatio = el("span");
  const offGridDot = el("span", "qgcs-offgrid");
  offGridDot.title = zhPair("Off the snap grid - gestures snap, typed values stay exact.",
    "不在吸附网格上：拖拽会吸附，手输值保持精确。");
  meta.append(subMp, el("span", "", "·"), subRatio, offGridDot);
  readout.append(dimLabel, meta);
  state.handles = {};
  for (const handle of ["e", "s", "se"]) {
    const grip = el("button", `qgcs-handle ${handle}`);
    grip.type = "button";
    grip.title = handle === "se"
      ? zhPair("Drag both (ratio locked) - Shift frees, Alt unsnaps, Esc cancels",
        "拖拽等比缩放；Shift 解除比例，Alt 解除吸附，Esc 取消")
      : handle === "e"
        ? zhPair("Drag width - Alt unsnaps, Esc cancels", "拖拽宽度；Alt 解除吸附，Esc 取消")
        : zhPair("Drag height - Alt unsnaps, Esc cancels", "拖拽高度；Alt 解除吸附，Esc 取消");
    grip.addEventListener("pointerdown", (event) => beginHandleDrag(state, handle, event));
    if (!state.strict) rect.append(grip);
    state.handles[handle] = grip;
  }
  stage.append(dots, rings, ghost, rect, readout);
  stage.addEventListener("keydown", (event) => {
    const keys = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] };
    const move = keys[event.key];
    if (!move || state.strict) return;
    event.preventDefault();
    event.stopPropagation();
    const step = event.shiftKey ? 8 : currentSnap(state);
    const size = getSize(state);
    commitSize(state, clampDim(size.width + move[0] * step), clampDim(size.height + move[1] * step));
    easeRefit(state);
  });
  panel.append(stage);

  // (3) 尺寸与预算
  const sizeSec = el("div", "qgcs-sec qgcs-sizesec");
  sizeSec.append(sectionHead(zhPair("Size & budget", "尺寸与预算"), "").head);
  const controls = el("div", "qgcs-controls");
  const widthField = sizeField(state, "width");
  const heightField = sizeField(state, "height");
  const swap = el("button", "qgcs-btn", "⇄");
  swap.type = "button";
  state.swapButton = swap;
  swap.title = zhPair("Swap width and height", "交换宽高");
  swap.addEventListener("click", () => {
    const size = getSize(state);
    state.node.properties[PORTRAIT_PROP] = size.width > size.height;
    commitSize(state, size.height, size.width);
    easeRefit(state);
  });
  const budgetField = el("div", "qgcs-field qgcs-budget");
  const budget = makeScrubInput({
    value: megapixels(getSize(state).width, getSize(state).height),
    min: 0.05,
    max: 16,
    step: 0.1,
    fineStep: 0.01,
    decimals: 2,
    title: zhPair("Megapixels. Scrub or type a budget; the canvas keeps its ratio.",
      "百万像素。拖动或输入预算，画布保持当前比例。"),
    onChange: (mp) => {
      const size = getSize(state);
      state.dragging = true;
      const next = sizeForMegapixels(size.width, size.height, mp, currentSnap(state));
      commitSize(state, next.width, next.height, { gesture: true });
    },
    onSettle: () => {
      state.dragging = false;
      easeRefit(state);
      notifyQgChange();
    },
  });
  budgetField.append(budget.root, el("span", "qgcs-axis", "MP"));
  state.budgetControl = budget;
  const gear = el("button", "qgcs-btn");
  gear.type = "button";
  gear.title = zhPair("Canvas Size settings", "画布尺寸设置");
  gear.innerHTML = gearIconSvg();
  gear.addEventListener("click", () => {
    const schema = [{ section: zhPair("This workflow", "本工作流") }, {
      key: "workflow_sizes", type: "action",
      label: zhPair("Workflow resolutions", "工作流尺寸"),
      button: zhPair("Edit list", "编辑列表"),
      onAction: () => editWorkflowSizes(state),
    }, ...SETTINGS_SCHEMA.filter(entry => !state.strict
      || !["default_snap", "chips_keep_budget", "rail"].includes(entry.key)).map((entry) => {
      if (entry.key === "rail") {
        return {
          key: "rail_list", type: "action", label: entry.label, hint: entry.hint,
          button: zhPair("Edit list", "编辑列表"),
          onAction: () => editRatioRail(state),
        };
      }
      const input = entry.key === "latent" ? "latent" : entry.key === "batch" ? "batch_size" : null;
      return input && axisLinked(state, input)
        ? { section: zhPair(`${entry.label} is linked`, `${entry.label} 已连线`) }
        : entry;
    })];
    openSettingsMenu({
      scope: SETTINGS_SCOPE,
      schema,
      anchor: gear.getBoundingClientRect(),
      title: zhPair("Canvas Size settings", "画布尺寸设置"),
      initial: {
        ...state.settings,
        latent: state.latentWidget?.value ?? "16ch",
        batch: Number(state.batchWidget?.value ?? 1),
      },
      onChange: (values, key) => {
        state.settings = { ...loadSettings(SETTINGS_SCOPE, SETTINGS_SCHEMA), ...values };
        delete state.settings.rail_list;
        if (key === "latent" && state.latentWidget) {
          state.latentWidget.value = values.latent;
          state.latentWidget.callback?.(values.latent);
          notifyQgChange();
          return;
        }
        if (key === "batch" && state.batchWidget) {
          state.batchWidget.value = Math.round(values.batch);
          state.batchWidget.callback?.(state.batchWidget.value);
          notifyQgChange();
          return;
        }
        if (key === "default_snap" || key === null) {
          setSnap(state, values.default_snap);
        }
        buildPanel(state);
        fitNode(state);
      },
    });
  });
  controls.append(widthField.field, swap, heightField.field, budgetField, gear);
  sizeSec.append(controls);
  panel.append(sizeSec);

  // (4) 尺寸阶梯
  const quickSec = el("div", "qgcs-sec");
  const quickHead = sectionHead(zhPair("Sizes", "尺寸阶梯"), "");
  quickSec.append(quickHead.head);
  const quickWrap = el("div", "qgcs-quick");
  quickSec.append(quickWrap);
  panel.append(quickSec);
  state.quickHint = quickHead.hintEl;
  state.quickWrap = quickWrap;
  state.quickButtons = [];

  state.stage = stage;
  state.dots = dots;
  state.rings = rings;
  state.rect = rect;
  state.ghost = ghost;
  state.dimLabel = dimLabel;
  state.subMp = subMp;
  state.subRatio = subRatio;
  state.offGridDot = offGridDot;
  state.widthField = widthField.field;
  state.widthControl = widthField.control;
  state.heightField = heightField.field;
  state.heightControl = heightField.control;

  state.resizeObserver?.disconnect();
  state.resizeObserver = new ResizeObserver(() => {
    holdVueNodeMinWidth(state.panel, MIN_WIDTH);
    if (!state.frozenFrame) repaint(state);
  });
  state.resizeObserver.observe(stage);

  repaint(state);
}

function panelHeight(state) {
  const section = (content) => SECTION_PAD_Y + SECTION_HEAD + content + 2;
  const shape = section(CHIP_H * 2 + 5 + 8);
  const size = section(CONTROL_H);
  const quick = section(QUICK_H * 2 + 5);
  return PANEL_PADDING * 2 + shape + SECTION_GAP + STAGE_MIN + SECTION_GAP
    + size + SECTION_GAP + quick;
}

function fitNode(state) {
  const height = state.node.computeSize
    ? state.node.computeSize()[1]
    : panelHeight(state) + WIDGET_FRAME + 60;
  const width = Math.max(MIN_WIDTH, state.node.size?.[0] || DEFAULT_WIDTH);
  state.node.setSize?.([width, Math.max(height, state.node.size?.[1] || 0)]);
  state.node.graph?.setDirtyCanvas(true, true);
}

// ---------- 安装 ----------

// 宽高 / latent / batch_size 既是可连线输入，也是面板管理的后台 widget。
// 把它们的插槽从 widget 行抬到左侧插槽列，渲染器才会把四个输入点画出来；
// workflow_sizes 是纯面板设置，不占用输入槽。
const LIFT_SLOTS = new Set(["width", "height", "latent", "batch_size"]);
function liftSlots(node) {
  node.inputs = (node.inputs || []).filter((input) => input.name !== "workflow_sizes");
  for (const input of node.inputs) {
    if (!LIFT_SLOTS.has(input.name)) continue;
    delete input.widget;
    input._widget = undefined;
    delete input.pos;
  }
}

/** 移除旧面板 DOM widget（节点移出图后再加回时避免出现 name#1 重复面板）。 */
function dropDomWidget(node) {
  for (const entry of [...(node.widgets || [])]) {
    const name = String(entry?.name || "");
    if (name !== CUSTOM_WIDGET && !name.startsWith(CUSTOM_WIDGET + "#")) continue;
    if (typeof node.removeWidget === "function") node.removeWidget(entry);
    else {
      const index = node.widgets.indexOf(entry);
      if (index >= 0) node.widgets.splice(index, 1);
    }
  }
}

function installCanvasSizeNode(node) {
  if (node.__qgCanvasSize) return;
  installStyles();
  const widthWidget = node.widgets?.find((widget) => widget.name === "width");
  const heightWidget = node.widgets?.find((widget) => widget.name === "height");
  if (!widthWidget || !heightWidget) return;
  liftSlots(node);
  for (const name of ["width", "height", "latent", "batch_size", "workflow_sizes"]) {
    hideWidget(node.widgets?.find((widget) => widget.name === name));
  }
  const latentWidget = node.widgets?.find((widget) => widget.name === "latent");
  const batchWidget = node.widgets?.find((widget) => widget.name === "batch_size");
  const policyWidget = node.widgets?.find((widget) => widget.name === "workflow_sizes");

  const panel = el("div", "qgcs-panel");
  const state = {
    node, panel, widthWidget, heightWidget, latentWidget, batchWidget, policyWidget,
    sizes: [], strict: false,
    settings: loadSettings(SETTINGS_SCOPE, SETTINGS_SCHEMA),
    frozenFrame: null, quickKey: null,
  };
  node.__qgCanvasSize = state;

  dropDomWidget(node);
  const domWidget = node.addDOMWidget(CUSTOM_WIDGET, "qg_canvas_size", panel, {
    serialize: false,
    hideOnZoom: false,
    getMinHeight: () => panelHeight(state) + WIDGET_FRAME,
    getMaxHeight: () => undefined,
    surfaces: { canvas: "shown", vueNode: "shown", panel: "never" },
  });
  if (domWidget?.visibility?.surfaces) {
    domWidget.visibility.surfaces.canvas = "shown";
    domWidget.visibility.surfaces.vueNode = "shown";
    domWidget.visibility.surfaces.panel = "never";
  }
  domWidget.serialize = false;
  fillNodeHeight(domWidget, {
    minWidth: MIN_WIDTH,
    minHeight: () => panelHeight(state) + WIDGET_FRAME,
    minNodeSize: [MIN_WIDTH, 400],
    exactMinWidth: true,
  });

  restorePolicy(state);
  buildPanel(state);
  for (const widget of [widthWidget, heightWidget, latentWidget, batchWidget]) {
    if (widget) chainCallback(widget, "callback", () => {
      requestAnimationFrame(() => {
        if (!state.disposed) { syncPrimitiveLinks(state); repaint(state); }
      });
    });
  }
  node.setSize?.([
    DEFAULT_WIDTH,
    Math.max(panelHeight(state) + WIDGET_FRAME + 86, node.computeSize?.()[1] || 0),
  ]);

  chainCallback(node, "onConfigure", function () {
    liftSlots(this);
    if (latentWidget && !["16ch", "4ch", "128ch"].includes(latentWidget.value)) latentWidget.value = "16ch";
    if (batchWidget && !(Number.isInteger(batchWidget.value) && batchWidget.value >= 1)) batchWidget.value = 1;
    restorePolicy(state);
    buildPanel(state);
    requestAnimationFrame(() => {
      if (!state.disposed) { syncPrimitiveLinks(state); repaint(state); }
    });
  });
  chainCallback(node, "onConnectionsChange", function () {
    liftSlots(this);
    requestAnimationFrame(() => {
      if (state.disposed) return;
      syncPrimitiveLinks(state);
      if (state.strict) restorePolicy(state);
      repaint(state);
    });
  });
  chainCallback(node, "onRemoved", () => {
    state.disposed = true;
    state.dragAbort?.abort();
    state.resizeObserver?.disconnect();
    clearTimeout(state.easeTimer);
    dropDomWidget(node);
    node.__qgCanvasSize = null;
  });
}

app.registerExtension({
  name: "QG.CanvasSize",
  beforeRegisterNodeDef(nodeType, nodeData) {
    if (nodeData?.name !== NODE_CLASS) return;
    hideInputsInDef(nodeData, ["workflow_sizes"]);
    chainCallback(nodeType.prototype, "onNodeCreated", function () {
      installCanvasSizeNode(this);
    });
    chainCallback(nodeType.prototype, "onConfigure", function () {
      installCanvasSizeNode(this);
    });
    chainCallback(nodeType.prototype, "onAdded", function () {
      installCanvasSizeNode(this);
    });
  },
});
