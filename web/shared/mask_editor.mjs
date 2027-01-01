// QG 遮罩编辑器 —— 在加载图像节点里自己画遮罩（前端）
//
// 为什么自己写一份：官方的遮罩编辑器能用，但它的「保存」是把遮罩烧回原图、
// 覆盖 input 里那张文件（`cat.png [input]` 的 `[input]` 是路径提示，不是文件名
// 的一部分）；画错一次，原图就没了。这里改成另存一个 `-mask.png`，原图永远在，
// 想重来随时回到原图重画。
//
// 遮罩存在哪儿：烧进图片的 **alpha 通道**，所以后端一行都不用改 ——
// QG_LoadImage 的 MASK 输出本来就是 `1 - alpha`。保存后图片带 alpha，遮罩区
// 在 IMAGE 输出里按「合成白底 / 黑底 / 保留」三态照常处理，遮罩自己走 MASK。
//
// 画笔不是新写的：笔芯、软边、[ ] 键、Alt 加右键拖着调，全部共用
// shared/brush.mjs（图像对比的橡皮擦也用这一支）。笔画按原图像素记，撤销就是
// 去掉最后一笔重画一遍，所以笔迹能跟着图一起存、也能随时改。
//
// 遮罩位图的长边压到 PREVIEW_SIDE：遮罩是给局部重绘用的，边界本来就模糊，
// 2048 长边足够；不压的话 4000 × 3000 的图每笔都要在 1200 万像素上做模糊。

import { api } from "/scripts/api.js";
import { BRAND, notifyQgChange, showToast } from "./index.mjs?v=202701011340";
import {
  brushAdjusts,
  brushCore,
  brushFlips,
  brushKey,
  brushReach,
  brushSigma,
  brushWords,
  clampBrushSize,
  clampSoft,
  steppedBrushSize,
  steppedSoft,
  startAdjust,
  moveAdjust,
} from "./brush.mjs?v=202701011340";
import { fitRect } from "./compare_erase.mjs?v=202701011340";
import { encodeRgbaPng } from "./png_encode.mjs?v=202701011340";
import { zh, zhPair } from "./zh.mjs?v=202701011340";

const CSS_ID = "qgtools-mask-editor-css";

// 遮罩位图的长边上限。原图更大就等比缩，保存时按原图尺寸放大回去。
const PREVIEW_SIDE = 2048;
// 画面缩放范围，跟孤海一致的 0.05 ~ 12 倍。
const ZOOM_MIN = 0.05;
const ZOOM_MAX = 12;
const BRUSH_RANGE = [2, 600];
// 笔宽滑条走对数刻度（跟 Procreate / Clip Studio 一样）：2~50 这些最常用的
// 细笔占约一半行程，大笔也能一路到 600，一像素一像素地调不会一拖就跳几十。
const SIZE_SLIDER_MAX = 1000;
const SIZE_LOG_LO = Math.log(BRUSH_RANGE[0]);
const SIZE_LOG_HI = Math.log(BRUSH_RANGE[1]);
const sizeToSlider = (size) => Math.round(
  (Math.log(clampBrushSize(size, BRUSH_RANGE)) - SIZE_LOG_LO) / (SIZE_LOG_HI - SIZE_LOG_LO) * SIZE_SLIDER_MAX,
);
const sliderToSize = (pos) => clampBrushSize(
  Math.round(Math.exp(SIZE_LOG_LO + (Number(pos) / SIZE_SLIDER_MAX) * (SIZE_LOG_HI - SIZE_LOG_LO))),
  BRUSH_RANGE,
);
// 打开遮罩编辑器时的固定笔宽：每次都一样，不随图片尺寸变（用户 2026-11-23
// 定 50px，比孤海的 30px 稍大，适合大面积涂抹）。以前沿用「图像对比」的
// defaultBrushSize（长边/24×2），一张 2560×3413 的图会算到 284px —— 用户报
// 「每次都这么大」，改为固定值。
const DEFAULT_BRUSH_SIZE = 50;
// 一笔最多记多少个点：再密也看不出区别，只是拖慢重画。
const MAX_POINTS = 4000;
// 撤销最多留多少步。每一步只是几个数字，不是一张图，所以给得宽。
const MAX_UNDO = 60;
// 填出来的洞往里多吃几个像素：洞是硬边、笔迹是软边，交界会留一圈 alpha 谷。
// 软度 0 的软边实测 4px 宽（谷 3px），3 轮足够填平；软度大了本来就在渐变里，
// 多一点也看不出来。
const FILL_EDGE = 3;

// 裁剪取整倍数：AI 绘图常用 8 的倍数（SD / SDXL / Flux 的 latent 网格），
// 默认 8，可改成 1（不取整）或任意正整数；选择记在 localStorage，下次打开沿用。
const CROP_MULTIPLE_KEY = "qgtools.mask.cropMultiple";
const CROP_MULTIPLE_MAX = 1024;
function normalizeCropMultiple(value, fallback = 8) {
  const raw = String(value ?? "").trim();
  // 空串 / 非数字回退当前倍数：Number("") === 0 会被夹成 1（= 不取整），
  // 清空输入框再失焦时会悄悄把倍数改成 1 并写进 localStorage。
  if (!raw) return fallback;
  const n = Number(raw);
  return Number.isFinite(n) ? Math.min(CROP_MULTIPLE_MAX, Math.max(1, Math.round(n))) : fallback;
}
function savedCropMultiple(fallback) {
  try {
    const raw = localStorage.getItem(CROP_MULTIPLE_KEY);
    return raw === null ? fallback : normalizeCropMultiple(raw, fallback);
  } catch {
    return fallback;
  }
}

const TINT_ORDER = ["white", "red", "orange", "yellow", "green", "cyan", "blue", "purple", "gray"];
const TINT_HEX = {
  white: "#ffffff",
  red: "#ff3030",
  orange: "#ff8c20",
  yellow: "#ffe52e",
  green: "#28d66f",
  cyan: "#24d9d1",
  blue: "#347cff",
  purple: "#b04cff",
  gray: "#808080",
};
// 🔴 这里是**模块顶层求值**，依赖「本模块只在用户点『编辑遮罩』时才动态 import」
// （web/load_image/index.js 里那条 import()）—— 那时 zh 字典早已 ready。
// 若哪天改成静态 import，zh() 会在字典到达之前跑完，这九条提示就永久留在英文。
const TINT_TIP = {
  white: zh("Overlay colour: white"),
  red: zh("Overlay colour: red"),
  orange: zh("Overlay colour: orange"),
  yellow: zh("Overlay colour: yellow"),
  green: zh("Overlay colour: green"),
  cyan: zh("Overlay colour: cyan"),
  blue: zh("Overlay colour: blue"),
  purple: zh("Overlay colour: purple"),
  gray: zh("Overlay colour: gray"),
};

// 老浏览器（以及被关掉硬件加速的环境）的 canvas 没有 filter，模糊就画不出来。
// 那种情况下笔就是硬边的，比画不出东西好。
const CAN_FILTER = (() => {
  try {
    const probe = document.createElement("canvas").getContext("2d");
    probe.filter = "blur(2px)";
    return probe.filter === "blur(2px)";
  } catch {
    return false;
  }
})();

function ensureCss() {
  if (document.getElementById(CSS_ID)) return;
  const style = document.createElement("style");
  style.id = CSS_ID;
  style.textContent = `
/* 四行：标题 / 工具 / 画布 / 底部。画布那行是 minmax(0,1fr) —— 少写一个 auto
   的话工具行会抢走它，画布高度变成 0，指针坐标也算不出来（一笔都画不上）。 */
.qgtools-mask-modal{position:fixed;inset:0;z-index:100001;display:grid;grid-template-rows:auto auto minmax(0,1fr) auto;background:#0d1012;color:#e6e8ea;font:13px -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif}
.qgtools-mask-head{display:flex;align-items:center;gap:12px;padding:10px 14px;border-bottom:1px solid #22292c;background:#12171a}
.qgtools-mask-title{font-weight:600;color:#dfeaee}
.qgtools-mask-name{min-width:0;overflow:hidden;text-overflow:ellipsis;color:#8ba3a1;font-size:12px}
.qgtools-mask-head .qgtools-mask-spacer{flex:1 1 0}
.qgtools-mask-bars{display:flex;flex-wrap:wrap;align-items:center;gap:8px;padding:8px 12px;border-bottom:1px solid #1b2124;background:#101416}
.qgtools-mask-foot{display:flex;flex-wrap:wrap;align-items:center;gap:10px;padding:10px 14px;border-top:1px solid #22292c;background:#12171a}
.qgtools-mask-foot[hidden]{display:none}
/* 裁剪模式只藏底栏里的笔参数、不撤掉这一行高度：否则画布行会变高、fit 重算，来回切工具画面一大一小 */
.qgtools-mask-foot.qgtools-crop-foot{background:#080b0c;border-top-color:#080b0c}
.qgtools-mask-foot.qgtools-crop-foot>*{visibility:hidden}
.qgtools-mask-foot .qgtools-mask-spacer{flex:1 1 0}
.qgtools-mask-btn{height:28px;display:inline-flex;align-items:center;padding:0 12px;box-sizing:border-box;border:1px solid #2a3437;border-radius:6px;background:#16201f;color:#d8ecea;font:600 12px/1 inherit;cursor:pointer;white-space:nowrap}
.qgtools-mask-btn:hover{border-color:${BRAND};color:#fff}
.qgtools-mask-btn:disabled{opacity:.45;cursor:default;border-color:#2a3437;color:#8ba3a1}
.qgtools-mask-btn.on{background:${BRAND};border-color:${BRAND};color:#04201d}
.qgtools-mask-btn.primary{background:${BRAND};border-color:${BRAND};color:#04201d}
.qgtools-mask-btn.primary:disabled{background:#1d2726;border-color:#2a3437;color:#7d9896}
/* 显示方式：三选一的分段控件。以前是一个按钮循环点，想回上一种得按两下。 */
.qgtools-mask-seg{height:28px;display:inline-flex;align-items:stretch;flex:none;box-sizing:border-box;border:1px solid #2a3437;border-radius:6px;overflow:hidden;background:#16201f}
.qgtools-mask-seg>button{height:100%;margin:0;padding:0 11px;border:0;border-right:1px solid #2a3437;background:transparent;color:#9fb5b3;font:600 12px/1 inherit;cursor:pointer;white-space:nowrap}
.qgtools-mask-seg>button:last-child{border-right:0}
.qgtools-mask-seg>button:hover{background:#1d2726;color:#fff}
.qgtools-mask-seg>button.on{background:${BRAND};color:#04201d}
.qgtools-mask-seg>button.on:hover{background:${BRAND};color:#04201d}
.qgtools-mask-field{display:flex;align-items:center;gap:6px}
.qgtools-mask-field>span{color:#8ba3a1;font-size:12px;white-space:nowrap}
.qgtools-mask-range{-webkit-appearance:none;appearance:none;height:4px;margin:0;border-radius:2px;background:#28363a;outline:none;cursor:pointer;flex:none}
.qgtools-mask-range::-webkit-slider-thumb{-webkit-appearance:none;width:14px;height:14px;border:0;border-radius:50%;background:${BRAND};cursor:pointer;box-shadow:0 0 0 1px #0b0f10}
.qgtools-mask-range::-moz-range-thumb{width:14px;height:14px;border:0;border-radius:50%;background:${BRAND};cursor:pointer}
/* 焦点只画在圆点上：整根轨道套一个方框（原生 focus-visible）在深色底上很碍眼。 */
.qgtools-mask-range:focus-visible{outline:none}
.qgtools-mask-range:focus-visible::-webkit-slider-thumb{box-shadow:0 0 0 1px #0b0f10,0 0 0 3px ${BRAND}}
.qgtools-mask-range:focus-visible::-moz-range-thumb{box-shadow:0 0 0 1px #0b0f10,0 0 0 3px ${BRAND}}
.qgtools-mask-field>span.qgtools-mask-readout{color:#dfeaee;font-weight:600;font-variant-numeric:tabular-nums;min-width:44px;text-align:right}
.qgtools-mask-mult{height:28px;display:inline-flex;align-items:center;gap:6px;box-sizing:border-box;padding:0 8px;border:1px solid #2a3437;border-radius:6px;background:#16201f;color:#8ba3a1;font:600 12px/1 inherit;white-space:nowrap}
.qgtools-mask-mult>span{color:#8ba3a1}
.qgtools-mask-mult input{width:44px;height:22px;padding:0 2px;box-sizing:border-box;border:0;border-bottom:1px solid #2a3437;background:transparent;color:#dfeaee;font:600 12px/1 inherit;text-align:center;outline:none}
.qgtools-mask-mult input:focus{border-bottom-color:${BRAND}}
.qgtools-mask-mult input:disabled{opacity:.45;cursor:default}
.qgtools-mask-mult input::-webkit-outer-spin-button,.qgtools-mask-mult input::-webkit-inner-spin-button{-webkit-appearance:none;margin:0}
.qgtools-mask-mult input[type=number]{-moz-appearance:textfield}
.qgtools-mask-swatches{display:flex;align-items:center;gap:4px}
.qgtools-mask-swatch{width:16px;height:16px;padding:0;border:1px solid rgba(255,255,255,.22);border-radius:50%;cursor:pointer;box-sizing:border-box}
.qgtools-mask-swatch:hover{transform:scale(1.15)}
.qgtools-mask-swatch.on{border-color:#fff;box-shadow:0 0 0 1px #0b0f10,0 0 0 2px rgba(255,255,255,.9)}
.qgtools-mask-stage{position:relative;min-height:0;display:flex;align-items:center;justify-content:center;overflow:hidden;background:#080b0c}
/* 画面和遮罩色装在这个框里，滚轮缩放只动它；笔尖圈在外层，永远 1px。 */
.qgtools-mask-frame{position:absolute;inset:0;transform-origin:50% 50%;will-change:transform}
.qgtools-mask-stage canvas{display:block;position:absolute;inset:0;width:100%;height:100%;cursor:none}
.qgtools-mask-stage.qgtools-crop-mode,.qgtools-mask-stage.qgtools-crop-mode canvas{cursor:crosshair}
.qgtools-mask-stage.panning,.qgtools-mask-stage.panning canvas{cursor:grab}
.qgtools-mask-stage.panning.dragging,.qgtools-mask-stage.panning.dragging canvas{cursor:grabbing}
.qgtools-mask-hint{position:absolute;left:14px;bottom:12px;padding:4px 9px;border-radius:5px;background:rgba(0,0,0,.62);color:#b9d3d0;font:11px/1.5 inherit;white-space:pre-line;pointer-events:none;max-width:min(760px,88%)}
.qgtools-mask-busy{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;background:rgba(8,11,12,.72);color:#cfe6e3;font-size:13px;pointer-events:none}
.qgtools-mask-busy[hidden]{display:none}
`;
  document.head.appendChild(style);
}

// 色层 / 洞层的「可能有内容」标记，挂在 canvas 实例上，随快照 Map 一起复制与恢复。
// 保守策略：宁可多复制一层，也绝不因漏标把有笔迹的层裁丢；清空画布（含 sized 改尺寸）时归零。
const LAYER_INK = "__qgLayerInk";

function sized(canvas, width, height) {
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
    // 设 canvas 尺寸会顺带清空画布，脏标记也要跟着归零。
    canvas[LAYER_INK] = false;
  }
  return canvas.getContext("2d");
}

// 一笔画到遮罩上。`o` 是 1 画、0 擦；坐标一律是原图像素，这里按 scale 落到
// 遮罩位图上。
function paintStroke(ctx, stroke, scale, colour = "#000") {
  // 凡是要往这层落笔（画或擦）都标脏：擦除也可能让层变空，但保守留着不跳过，
  // 避免把层误判成干净而在裁剪时被丢掉。
  ctx.canvas[LAYER_INK] = true;
  const soft = stroke.s / 100;
  const core = Math.max(0.01, brushCore(stroke.d, soft) * scale);
  const sigma = brushSigma(stroke.d, soft) * scale;
  ctx.save();
  ctx.globalCompositeOperation = stroke.o ? "source-over" : "destination-out";
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.lineWidth = core * 2;
  ctx.strokeStyle = colour;
  ctx.fillStyle = colour;
  if (sigma >= 0.25 && CAN_FILTER) ctx.filter = `blur(${sigma.toFixed(3)}px)`;
  // 画框是一条矩形笔画：r 是原图口径的 [x1,y1,x2,y2]，填充而不是描边。
  // 走同一个 paintStroke，撤销 / 重做 / 烘基线 / 按颜色分层就都不用另写一套。
  // 硬边：软笔尖会把框边糊掉，抠图时要的是整齐的一块。
  if (stroke.r) {
    const [ax, ay, bx, by] = stroke.r;
    const left = Math.min(ax, bx) * scale;
    const top = Math.min(ay, by) * scale;
    const width = Math.abs(bx - ax) * scale;
    const height = Math.abs(by - ay) * scale;
    if (width >= 1 && height >= 1) {
      if (CAN_FILTER) ctx.filter = "none";
      ctx.fillRect(left, top, width, height);
    }
    ctx.restore();
    return;
  }
  const path = stroke.p;
  ctx.beginPath();
  if (path.length === 2) {
    ctx.arc(path[0] * scale, path[1] * scale, core, 0, Math.PI * 2);
    ctx.fill();
  } else {
    ctx.moveTo(path[0] * scale, path[1] * scale);
    for (let index = 2; index < path.length; index += 2) ctx.lineTo(path[index] * scale, path[index + 1] * scale);
    ctx.stroke();
  }
  ctx.restore();
}

// 一笔里两个点离多近就不记了：笔越粗丢得越多，反正是要被盖住的抖动。
function pointGap(size) {
  return Math.max(0.75, size / 40);
}

function pushPoint(points, x, y, gap) {
  const lastX = points[points.length - 2];
  const lastY = points[points.length - 1];
  if (points.length) {
    const dx = x - lastX;
    const dy = y - lastY;
    if (dx * dx + dy * dy < gap * gap) return false;
  }
  if (points.length / 2 >= MAX_POINTS) return false;
  points.push(x, y);
  return true;
}

// 浏览器的 canvas 有硬上限：单边 16384，总面积约 2^28（Chrome / Edge / Safari
// 都在这个量级）。超了 `canvas.width = …` 是**静默失败** —— 画布保持原来的
// 尺寸（或变成 0），接着 getImageData 抛 IndexSizeError，或者在错尺寸上画出
// 一张只有左上角的图。存盘要按原图尺寸合成，所以先算一个缩放比。
const MAX_CANVAS_SIDE = 16384;
const MAX_CANVAS_AREA = 268435456;

function saveScaleFor(width, height) {
  if (!(width > 0) || !(height > 0)) return 1;
  return Math.min(1, MAX_CANVAS_SIDE / Math.max(width, height),
    Math.sqrt(MAX_CANVAS_AREA / (width * height)));
}

// 一张图整个居中放进一个盒子时占哪块地方。

/**
 * 打开遮罩编辑器。
 *
 * @param {object} options
 * @param {string} options.title    顶栏标题
 * @param {string} options.name     正在编辑的文件名，存盘时拿来起新名字
 * @param {string} options.imageUrl 画面的 /view 地址（必须是看得见画面的那张）
 * @param {string} [options.maskUrl] 已有遮罩的 /view 地址，裁在它的 alpha 里
 * @param {string} [options.viewUrl] 同一份成品的**不透明**版本（qg-view），只用来取颜色
 * @param {string} options.tint     初始叠加色
 * @param {number} [options.alpha]  初始叠加透明度（0~100，默认 50）
 * @param {boolean} [options.tintOutput] 初始输出档位：成品带不带色
 * @param {boolean} [enableCrop]   启用画布内矩形裁剪（仅 QG_LoadImage 传 true）
 * @param {number[]} [initialCrop] 打开时带入的归一化裁剪框 [x,y,w,h]
 * @param {number} [cropMultiple]  裁剪框取整倍数（默认 8，1 = 不取整；会记住上次选择）
 * @param {(filename: string, tint?: {colour: string, alpha: number, tintOutput: boolean}) => void} options.onSaved
 *        存盘成功后回传新文件名，以及这次用的颜色、透明度和输出档位
 */
export function openMaskEditor({
  title, name, imageUrl, maskUrl = null, viewUrl = null, tint = "green", alpha = 50, tintOutput = false,
  enableCrop = false, initialCrop = null, cropMultiple = savedCropMultiple(8), onSaved,
}) {
  ensureCss();

  const modal = document.createElement("div");
  modal.className = "qgtools-mask-modal";
  const controller = new AbortController();
  const signal = controller.signal;

  const head = document.createElement("div");
  head.className = "qgtools-mask-head";
  const titleEl = document.createElement("span");
  titleEl.className = "qgtools-mask-title";
  titleEl.textContent = title || zh("Mask editor");
  const nameEl = document.createElement("span");
  nameEl.className = "qgtools-mask-name";
  nameEl.textContent = name || "";
  const spacer = document.createElement("span");
  spacer.className = "qgtools-mask-spacer";
  // 保存 / 取消放在标题行右侧。取消兼作关闭 —— 原来标题行另有一个「关闭」，
  // 和底部的取消做的是同一件事（都是 controller.abort()），摆两个只是让人犹豫。
  // 按钮在下面才创建（要先有 save() 和 syncTools 的状态），所以先只把左半边排好。
  head.append(titleEl, nameEl, spacer);

  const bars = document.createElement("div");
  bars.className = "qgtools-mask-bars";

  const stage = document.createElement("div");
  stage.className = "qgtools-mask-stage";
  // 三层画布：底图 / 遮罩色 / 笔尖圈。
  // 早先三层画在同一张上，指针每动一下都要把 2048 长边的遮罩整张重新缩放一遍，
  // 大图上就是 20fps、笔尖还追着指针跑。拆开以后指针一动只重画笔尖那个圈。
  const frame = document.createElement("div");
  frame.className = "qgtools-mask-frame";
  const baseLayer = document.createElement("canvas");
  const tintLayer = document.createElement("canvas");
  // 类名给样式和探针用：baseLayer 是原图，tintLayer 是「遮罩色」那一层。
  baseLayer.className = "qgtools-mask-base";
  tintLayer.className = "qgtools-mask-tint";
  // 笔尖圈不进 frame —— 缩放的只是画面，圈得保持 1px 线宽、跟着指针走。
  const view = document.createElement("canvas");
  // 给个类名：它是这层「只画笔尖圈」的画布，样式和探针都要能选到它。
  view.className = "qgtools-mask-view";
  const busy = document.createElement("div");
  busy.className = "qgtools-mask-busy";
  busy.hidden = true;
  const hint = document.createElement("div");
  hint.className = "qgtools-mask-hint";
  frame.append(baseLayer, tintLayer);
  stage.append(frame, view, busy, hint);

  const foot = document.createElement("div");
  foot.className = "qgtools-mask-foot";

  modal.append(head, bars, stage, foot);
  document.body.append(modal);

  const ed = {
    modal, stage, view, busy, hint, baseLayer, tintLayer, frame,
    zoom: 1, panX: 0, panY: 0,      // 滚轮缩放 / 空格或中键平移
    spaceDown: false, panning: null,
    cursorFrame: 0,
    picture: null,
    width: 0, height: 0,
    mask: document.createElement("canvas"),
    tinted: document.createElement("canvas"),
    // 每色一层（彩色像素）：跟孤海一样，一笔一色靠「按颜色分层」实现，
    // mask 仍是单通道的 alpha，MASK 输出与配对逻辑一个字都不用改。
    colours: new Map(),        // 这一轮画出来的笔画，按颜色分层
    baseLayers: new Map(),     // 打开时那张图自带的遮罩，同样是按颜色分层
    // 🔴 填充也**按颜色分开**（跟孤海一样），不能所有色的洞合并成一张盖在最上面：
    // 那样先画的红色圈把洞填满之后，后画的绿色笔迹会被红洞整块盖掉（用户 2026-10-25
    // 报的就是这个）。每色一份洞，跟它自己的色层一起叠，谁最后落笔谁在上面。
    fillLayers: new Map(),
    layerOrder: new Map(),     // 每色最后一次落笔的序号，决定叠的先后
    strokeSeq: 0,
    maskScale: 1,
    maskW: 1, maskH: 1,        // 遮罩位图自己的尺寸（原图 × maskScale）
    base: null,                 // 图片自带的 alpha 反相，作为初始遮罩
    filled: null,               // 自动填洞之后的遮罩（视图，不改笔画）
    fillCount: 0,
    autoFill: true,             // 默认开着：抬笔就把围住的洞补上
    // 切到画框时会暂时关掉自动填洞（否则它把擦出来的矩形又填回去）。
    // 这里记住进画框之前的状态，切回画笔再恢复；null = 没有待恢复的状态。
    autoFillBeforeFrame: null,
    strokes: [], undone: [],
    tool: "paint",
    // 画布内矩形裁剪（仅 enableCrop 时启用）：crop 是归一化 [x,y,w,h]，
    // 应用裁剪时画面与所有遮罩层同比裁成新画布，后续画笔与保存全走原链路。
    enableCrop: enableCrop === true,
    cropMultiple: normalizeCropMultiple(cropMultiple, 8),
    crop: [0, 0, 1, 1],
    cropDrag: null,
    cropSnapshot: null,
    cropHover: null,
    size: DEFAULT_BRUSH_SIZE,
    // 软度默认 0（硬笔）：软边在交界处要多几像素才糊得开，画遮罩时硬边更好对准
    // 头发丝、衣领这种地方。想糊开按住 Shift+] 或拖滑条。
    soft: 0,
    tint: TINT_ORDER.includes(tint) ? tint : "green",
    alpha: Number.isFinite(Number(alpha)) ? Math.min(100, Math.max(0, Number(alpha))) : 50,
    // 🔴 显示方式就是输出方式（所见即所得，用户 2026-10-26 定的）：
    // 彩色叠加 = 存出去的成品带色；仅遮罩 / 原图 = 不带色。
    // 打开时按节点上的 `tint_output` 定初始档：带色 → 彩色叠加，不带色 → 仅遮罩。
    mode: tintOutput === true ? "tint" : "mask",
    stroke: null, strokeDrawn: 0, adjust: null, pointer: null, flip: false, flipKey: false,
    // 画框拖拽中的草稿：原图口径的 [x1,y1,x2,y2] + 按下那一刻定的画/擦。
    // 还没落到遮罩上，抬笔才变成一条正式 stroke。
    draft: null,
    // 一笔/一次拖拽按下那一刻的 fit：画到一半窗口改尺寸也不让坐标基准偷偷换掉。
    activeFit: null,
    fit: null, frame: 0, saving: false, dirty: false,
    name: String(name || ""),
  };
  // 探针出口：`ed` 是闭包里的变量，外部拿不到 —— 于是「笔画超过 240 笔时到底
  // 留了几笔、基线烘没烘上」这类问题只能靠肉眼截图猜。挂成弹窗 DOM 上的属性
  // 而不是 window 全局：编辑器一关它就随元素一起消失，不会在别的节点上留个
  // 指向已销毁状态的引用。只读用途，产品代码不读它。
  modal.__qgState = ed;

  // ---- 遮罩 ----------------------------------------------------------------

  // ---- 彩色层 ----------------------------------------------------------------

  const colourName = (stroke) => (stroke?.c && TINT_HEX[stroke.c] ? stroke.c : ed.tint);

  function colourLayer(name) {
    let canvas = ed.colours.get(name);
    if (!canvas) {
      canvas = document.createElement("canvas");
      ed.colours.set(name, canvas);
    }
    if (canvas.width !== ed.maskW || canvas.height !== ed.maskH) {
      sized(canvas, ed.maskW, ed.maskH);
    }
    return canvas;
  }

  function clearColourLayers() {
    for (const canvas of ed.colours.values()) {
      canvas.getContext("2d").clearRect(0, 0, canvas.width, canvas.height);
      canvas[LAYER_INK] = false;
    }
  }

  // 这一色的洞层。跟 colourLayer 一个形状，只是装的是「填出来的洞」。
  function fillLayerOf(name) {
    let canvas = ed.fillLayers.get(name);
    if (!canvas) {
      canvas = document.createElement("canvas");
      ed.fillLayers.set(name, canvas);
    }
    if (canvas.width !== ed.maskW || canvas.height !== ed.maskH) {
      sized(canvas, ed.maskW, ed.maskH);
    }
    return canvas;
  }

  function clearFillLayers() {
    for (const canvas of ed.fillLayers.values()) {
      canvas.getContext("2d").clearRect(0, 0, canvas.width, canvas.height);
      canvas[LAYER_INK] = false;
    }
  }

  // 叠颜色的顺序：这一色最后一次落笔越晚越靠上。没落过笔的（打开时自带的）
  // 排最前面垫底，剩下的按色板顺序，保证同一份状态每次画出来都一样。
  // 🔴 不能写死 TINT_ORDER：色板是 white→…→gray，用户先画黄再画红，红洞就会
  // 盖住黄笔（黄在红前面）。按落笔先后排才对得上「后画的上」这个直觉。
  const paintOrder = () => {
    const rank = (name) => ed.layerOrder.get(name) ?? -1;
    return [...TINT_ORDER].sort((a, b) => (rank(a) - rank(b)) || (TINT_ORDER.indexOf(a) - TINT_ORDER.indexOf(b)));
  };

  const hexRgb = (hex) => [
    parseInt(hex.slice(1, 3), 16),
    parseInt(hex.slice(3, 5), 16),
    parseInt(hex.slice(5, 7), 16),
  ];

  const blankColourLayer = () => {
    const canvas = document.createElement("canvas");
    sized(canvas, ed.maskW, ed.maskH);
    return canvas;
  };

  // 打开一张已经存过的成品：它的 RGB 是多色的，按最近邻归到九色之一，
  // 拆回各色层 —— 孤海 saveMaskImageData 之后也是这么把颜色读回来的
  // （syncColorLayersFromRawPaint）。`image` 的 RGB 是成品色、A 已经是遮罩值。
  function loadBaseColours(image, clean, strength) {
    const { width, height, data } = image;
    const clear = clean?.data ?? null;
    const ratio = Math.min(1, Math.max(0, Number(strength) || 0));
    // 先看这张成品到底有没有烧色：老版本存的成品 RGB 就是原图，硬拆只会把
    // 整张照片按最近邻归到一个颜色上，屏幕直接变灰板。
    let diff = 0;
    let inside = 0;
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] <= 5) continue;
      if (!clear) { inside += 1; continue; }
      diff += Math.abs(data[i] - clear[i]) + Math.abs(data[i + 1] - clear[i + 1])
        + Math.abs(data[i + 2] - clear[i + 2]);
      inside += 1;
    }
    if (!inside || (clear && diff / (inside * 3) < 3)) {
      baseFallbackColour();
      return;
    }
    const palette = TINT_ORDER.map((name) => ({ name, rgb: hexRgb(TINT_HEX[name]) }));
    const images = new Map();
    for (const name of TINT_ORDER) images.set(name, new ImageData(width, height));
    const used = new Set();
    for (let i = 0; i < data.length; i += 4) {
      const alpha = data[i + 3];
      if (alpha <= 5) continue;
      // 成品里的是「原图 ×(1-s) + 颜色 ×s」，先把颜色反解出来再分类 ——
      // 直接拿混合色做最近邻会跑偏（50% 绿混在土色上，最近的居然是中性灰）。
      let r = data[i];
      let g = data[i + 1];
      let b = data[i + 2];
      if (clear && ratio > 0.02) {
        const keep = 1 - ratio;
        r = (r - clear[i] * keep) / ratio;
        g = (g - clear[i + 1] * keep) / ratio;
        b = (b - clear[i + 2] * keep) / ratio;
      }
      let best = palette[0];
      let bestDistance = Infinity;
      for (const entry of palette) {
        const dr = r - entry.rgb[0];
        const dg = g - entry.rgb[1];
        const db = b - entry.rgb[2];
        const distance = dr * dr + dg * dg + db * db;
        if (distance < bestDistance) {
          best = entry;
          bestDistance = distance;
        }
      }
      const target = images.get(best.name).data;
      used.add(best.name);
      target[i] = best.rgb[0];
      target[i + 1] = best.rgb[1];
      target[i + 2] = best.rgb[2];
      target[i + 3] = alpha;
    }
    for (const [name, img] of images) {
      const canvas = blankColourLayer();
      canvas.getContext("2d").putImageData(img, 0, 0);
      if (used.has(name)) canvas[LAYER_INK] = true;
      ed.baseLayers.set(name, canvas);
    }
  }

  // 拆不出颜色时（普通图自带的 alpha）：用当前笔色整块铺。
  function baseFallbackColour() {
    if (!ed.base) return;
    const canvas = baseColourCanvas();
    ed.baseLayers.set(ed.tint, canvas);
  }

  // 原图自带的 alpha 当初始遮罩时，也要落到某个色层上（用当前笔色），
  // 否则一打开编辑器就只剩 mask、屏幕上看不见。
  function baseColourCanvas() {
    const tmp = document.createElement("canvas");
    const ctx = sized(tmp, ed.maskW, ed.maskH);
    ctx.putImageData(ed.base, 0, 0);
    ctx.globalCompositeOperation = "source-in";
    ctx.fillStyle = TINT_HEX[ed.tint];
    ctx.fillRect(0, 0, ed.maskW, ed.maskH);
    tmp[LAYER_INK] = true;
    return tmp;
  }

  // 一笔落到该落的层上：画笔画到自己的色层；橡皮每层都要挖（否则换色重画时
  // 旧颜色会从别的层里透出来）。
  function replayStroke(stroke) {
    paintStroke(ed.mask.getContext("2d"), stroke, ed.maskScale);
    // 这一色自己的洞层也要跟着走，否则一下笔刚补好的洞会塌回去、抬笔又冒出来。
    // 🔴 洞层是彩色的：画上去必须用这一笔自己的颜色，用默认黑会留下黑块
    // （擦笔走 destination-out，颜色无关，给什么都行）。
    if (!stroke.o) {
      for (const canvas of ed.colours.values()) paintStroke(canvas.getContext("2d"), stroke, ed.maskScale);
      // 擦除要在**所有**洞层上挖：旧洞属于别的颜色，不挖就会从下面露出来。
      for (const canvas of ed.fillLayers.values()) {
        paintStroke(canvas.getContext("2d"), stroke, ed.maskScale);
      }
      // 打开已有遮罩时那层碎色（baseLayers）也要挖。它画在整组的最底下，
      // 不挖的话屏幕上那块颜色永远擦不掉，而 ed.mask 里的 alpha 已经擦掉了
      // —— 用户以为没擦成，存出去却真的没了。
      for (const canvas of ed.baseLayers.values()) {
        paintStroke(canvas.getContext("2d"), stroke, ed.maskScale);
      }
      return;
    }
    const name = colourName(stroke);
    paintStroke(colourLayer(name).getContext("2d"), stroke, ed.maskScale, TINT_HEX[name]);
    const fill = ed.fillLayers.get(name);
    if (fill) paintStroke(fill.getContext("2d"), stroke, ed.maskScale, TINT_HEX[name]);
  }

  // 把留着的每一笔重画一遍，拼出遮罩。初始那层（原图 alpha）先铺。
  // 🔴 画布必须是**缩小后**的 maskW × maskH：笔画坐标按 maskScale 落下来，
  // 画布要是按原图尺寸建，大图（长边 > PREVIEW_SIDE）上的笔迹会缩到左上角一小块
  // —— 屏幕上偏左上、存盘更偏，而且全尺寸画布每帧染色会卡成幻灯片。
  function rebuild() {
    const ctx = sized(ed.mask, ed.maskW, ed.maskH);
    ctx.clearRect(0, 0, ed.maskW, ed.maskH);
    clearColourLayers();
    // 洞层也要清：autoFill 关着的时候 refreshFill 直接 return，不清就会留着
    // 上一轮的洞，关掉开关却还看得见填出来的那块。
    clearFillLayers();
    if (ed.base) ctx.putImageData(ed.base, 0, 0);
    for (const stroke of ed.strokes) replayStroke(stroke);
    // 笔画变了，填洞的视图跟着重算（下一帧，别卡住当前这次绘制）。
    scheduleFill();
  }

  // 屏幕上看的那一层。彩色叠加时按色层一张张贴（每层本来就是自己的颜色，
  // 一笔一色就是这么来的）；只看遮罩时才统一染白。
  // 填充层叠在最上面 —— 洞用当前笔色补，跟存下去的一致。
  // 🔴 落笔期间也要跟手：新笔画在 `strokeInto()` 里同时画进色层与填充层，
  // 所以这里一直贴填充层也不会「画的时候不动」。
  // 每种颜色「自己那一片」叠成一组：底色层 → 笔画 → 这一色补出来的洞，
  // 组跟组之间按落笔先后排（`paintOrder()`）。洞跟着自己的颜色走，后画的
  // 颜色整组压在上面，所以红圈填满之后再画绿笔，绿笔不会被红洞盖掉。
  // 🔴 落笔期间也要跟手：新笔画落笔时就画进自己的色层（和已有的洞层），
  // 所以这里不需要额外的「临时层」。
  // 屏幕上看的那一层。三种显示方式共用同一份「按颜色分组」的叠法：
  // 🔴 「仅遮罩」不再涂白（以前 `source-in` 一刷全白，白底上等于什么都看不见，
  // 用户 2026-10-26 拿孤海对照才发现）。现在是「不画原图 + 遮罩按自己的颜色
  // 实色显示」，画的什么色、哪里漏了，一眼就能看出来。
  // 每种颜色「自己那一片」叠成一组：底色层 → 笔画 → 这一色补出来的洞，
  // 组跟组之间按落笔先后排（`paintOrder()`）。洞跟着自己的颜色走，后画的
  // 颜色整组压在上面，所以红圈填满之后再画绿笔，绿笔不会被红洞盖掉。
  // 🔴 落笔期间也要跟手：新笔画落笔时就画进自己的色层（和已有的洞层），
  // 所以这里不需要额外的「临时层」。
  function tintMask() {
    const ctx = sized(ed.tinted, ed.maskW, ed.maskH);
    ctx.clearRect(0, 0, ed.maskW, ed.maskH);
    for (const name of paintOrder()) {
      const base = ed.baseLayers.get(name);
      if (base) ctx.drawImage(base, 0, 0);
      const canvas = ed.colours.get(name);
      if (canvas) ctx.drawImage(canvas, 0, 0);
      const fill = ed.fillLayers.get(name);
      if (fill) ctx.drawImage(fill, 0, 0);
    }
  }

  // 一帧只画一次，染色也只在帧里做一次 —— 一帧里来十个 pointermove，
  // 也只会把遮罩重染一遍（以前是每个事件染一遍）。
  function schedule() {
    if (ed.frame || !ed.picture) return;
    ed.frame = requestAnimationFrame(() => {
      ed.frame = 0;
      tintMask();
      drawBase();
      drawTint();
      drawCursor();
    });
  }

  // 只重画笔尖那个圈：指针移动走这条，不碰底下两层。
  function scheduleCursor() {
    if (ed.cursorFrame || !ed.picture) return;
    ed.cursorFrame = requestAnimationFrame(() => {
      ed.cursorFrame = 0;
      drawCursor();
    });
  }

  // 三层用的是同一套尺寸，跟 stage 的内容盒对齐。
  // 🔴 底图脏标记：`drawBase()` 一帧都没必要重画 —— 原图不变、fit 不变、
  // 缩放/平移走的是 CSS transform。以前每帧都 drawImage 一次整张原图，
  // 用户那张 8000×6000 的照片等于每帧重采样 4800 万像素（实测每帧绘制
  // 峰值 72ms、p95 18ms，拖笔就是一顿一顿的）。现在只有真变了才画。
  let baseDirty = true;

  function layerContext(canvas) {
    const width = Math.max(1, Math.round(stage.clientWidth));
    const height = Math.max(1, Math.round(stage.clientHeight));
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
      // 设 canvas 尺寸会顺带清空画布，底图必须补画一次。
      if (canvas === baseLayer) baseDirty = true;
    }
    return canvas.getContext("2d");
  }

  // 底图：换图 / 改尺寸 / 切显示方式时才重画。
  function drawBase() {
    if (!baseDirty) return;
    baseDirty = false;
    const fit = ed.fit;
    const ctx = layerContext(baseLayer);
    ctx.clearRect(0, 0, baseLayer.width, baseLayer.height);
    ctx.fillStyle = "#080b0c";
    ctx.fillRect(0, 0, baseLayer.width, baseLayer.height);
    if (!fit || !ed.picture) return;
    ctx.imageSmoothingEnabled = true;
    // 底图只在改尺寸时缩一次，medium 已经看不出差别，high 明显更贵。
    ctx.imageSmoothingQuality = "medium";
    ctx.drawImage(ed.picture, fit.left, fit.top, fit.width, fit.height);
  }

  // 遮罩色层：笔画变了才重画。缩的是软边，low 与 high 肉眼无差，速度差一截。
  function drawTint() {
    const fit = ed.fit;
    const ctx = layerContext(tintLayer);
    ctx.clearRect(0, 0, tintLayer.width, tintLayer.height);
    if (!fit || ed.mode === "plain") return;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "low";
    // 预览的浓度跟「彩色叠加」完全一样（用户 2026-10-26 定的：显示永远带色，
    // 只有「原图」这一档才把遮罩藏掉）。
    ctx.globalAlpha = Math.max(0.02, ed.alpha / 100);
    ctx.drawImage(ed.tinted, fit.left, fit.top, fit.width, fit.height);
    ctx.globalAlpha = 1;
  }

  // 笔尖圈：最上面一层，指针一动就重画。
  // 🔴 只描一道白线，在白底图上整个圈看不见（用户在白底图上画时就撞上了）。
  // 先垫一道深色再描白：底图是深是浅都留得住轮廓。
  function drawCursor() {
    const fit = ed.fit;
    const ctx = layerContext(view);
    ctx.clearRect(0, 0, view.width, view.height);
    if (!fit || !ed.picture) return;
    // 裁剪和画框都用跟裁剪一致的系统十字光标，不画自绘光标；只有涂抹/擦除才画圆笔尖。
    if (ed.pointer && !(ed.enableCrop && ed.tool === "crop") && ed.tool !== "frame") {
      const core = Math.max(1, brushCore(ed.size, ed.soft / 100) * fit.scale * ed.zoom);
      const reach = Math.max(core, brushReach(ed.size, ed.soft / 100) * fit.scale * ed.zoom);
      const wide = reach > core + 0.5;
      const [px, py] = ed.pointer;
      ctx.save();
      // 垫底：笔芯描粗一点的深色，软笔再加一圈更淡的深色
      ctx.strokeStyle = "rgba(0,0,0,.6)";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(px, py, core, 0, Math.PI * 2);
      ctx.stroke();
      if (wide) {
        ctx.strokeStyle = "rgba(0,0,0,.32)";
        ctx.beginPath();
        ctx.arc(px, py, reach, 0, Math.PI * 2);
        ctx.stroke();
      }
      // 正面：白色（按住 Ctrl / 右键反色时偏红）
      ctx.strokeStyle = ed.flip ? "rgba(255,120,120,.98)" : "rgba(255,255,255,.95)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(px, py, core, 0, Math.PI * 2);
      ctx.stroke();
      if (wide) {
        ctx.strokeStyle = ed.flip ? "rgba(255,120,120,.6)" : "rgba(255,255,255,.6)";
        ctx.beginPath();
        ctx.arc(px, py, reach, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
    }
    // 画框草稿：拖到哪儿就画到哪儿，松手前只是这层上的虚线，不碰遮罩。
    // 坐标从原图口径换回视图，跟 toPicture() 是逆运算，放大平移后也不会跑偏。
    if (ed.draft && fit) {
      const [ax, ay, bx, by] = ed.draft.r;
      const left = fit.left + Math.min(ax, bx) * fit.scale;
      const top = fit.top + Math.min(ay, by) * fit.scale;
      const width = Math.abs(bx - ax) * fit.scale;
      const height = Math.abs(by - ay) * fit.scale;
      ctx.save();
      ctx.setLineDash([7, 4]);
      ctx.strokeStyle = "rgba(0,0,0,.72)";
      ctx.lineWidth = 3;
      ctx.strokeRect(left, top, width, height);
      ctx.strokeStyle = ed.draft.paint ? "rgba(255,255,255,.98)" : "rgba(255,120,120,.98)";
      ctx.lineWidth = 1.5;
      ctx.strokeRect(left, top, width, height);
      // 四角小方块 + 起终点：用户说的「看不到起点和终点」就是缺这些抓手。
      // 起点黄、终点按画/擦给白或红，一眼看得出往哪个方向拖。
      ctx.setLineDash([]);
      for (const [x, y] of [[left, top], [left + width, top], [left + width, top + height], [left, top + height]]) {
        ctx.fillStyle = "rgba(0,0,0,.8)";
        ctx.fillRect(x - 4, y - 4, 8, 8);
        ctx.fillStyle = "rgba(255,255,255,.95)";
        ctx.fillRect(x - 2.5, y - 2.5, 5, 5);
      }
      const sx = fit.left + ax * fit.scale;
      const sy = fit.top + ay * fit.scale;
      const ex = fit.left + bx * fit.scale;
      const ey = fit.top + by * fit.scale;
      ctx.fillStyle = "#ffd166";
      ctx.fillRect(sx - 5, sy - 5, 10, 10);
      ctx.fillStyle = ed.draft.paint ? "#ffffff" : "#ff7878";
      ctx.fillRect(ex - 5, ey - 5, 10, 10);
      // 尺寸直接标在框边，松手前就知道会填多大一块（原图像素口径）。
      const label = `${Math.round(Math.abs(bx - ax))} × ${Math.round(Math.abs(by - ay))}`;
      ctx.font = "600 12px sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "bottom";
      const lx = left + width / 2;
      const ly = top > 22 ? top - 6 : top + height + 16;
      ctx.lineWidth = 3;
      ctx.strokeStyle = "rgba(0,0,0,.85)";
      ctx.strokeText(label, lx, ly);
      ctx.fillStyle = "#ffffff";
      ctx.fillText(label, lx, ly);
      ctx.restore();
    }
    drawCropBox(ctx);
  }

  // 画面缩放：只改 frame 的 transform，canvas 一个像素都不重画。
  function applyZoom() {
    frame.style.transform = `translate(${ed.panX}px, ${ed.panY}px) scale(${ed.zoom})`;
    // 圈的大小跟着缩放走，得重画一次。
    scheduleCursor();
  }

  // 以指针为锚点缩放（跟孤海同一个公式）。
  function zoomAt(clientX, clientY, factor) {
    const rect = stage.getBoundingClientRect();
    const next = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, ed.zoom * factor));
    if (next === ed.zoom) return;
    const mx = clientX - rect.left - rect.width / 2;
    const my = clientY - rect.top - rect.height / 2;
    const ratio = next / ed.zoom;
    ed.panX = mx + (ed.panX - mx) * ratio;
    ed.panY = my + (ed.panY - my) * ratio;
    ed.zoom = next;
    applyZoom();
  }

  // 三层一起重画（换图、改尺寸这类大动作）。
  function draw() {
    tintMask();
    baseDirty = true; // 大动作里底图必须重画，别被脏标记挡住
    drawBase();
    drawTint();
    drawCursor();
  }

  function relayout() {
    if (!ed.picture) return;
    const next = fitRect(stage.clientWidth, stage.clientHeight, ed.width, ed.height);
    const prev = ed.fit;
    // ResizeObserver 经常在同尺寸下回调（切工具、底栏显隐、初始首帧）。
    // fit 没变就别把 baseDirty 置真，免得重采样整张底图。
    if (prev && prev.left === next.left && prev.top === next.top
        && prev.width === next.width && prev.height === next.height && prev.scale === next.scale) return;
    ed.fit = next;
    baseDirty = true;
    schedule();
  }

  // ---- 画布内矩形裁剪 ------------------------------------------------------
  // 与后端 nodes/qg_load_image.py:crop_bounds 逐值同口径：先把归一化坐标
  // 夹到 0..1 再乘尺寸、四舍五入，四边都钳在画框内且至少 1px。
  function cropPixels(rect, width, height) {
    const clamp01 = (v) => Math.min(1, Math.max(0, Number(v) || 0));
    const [x, y, rw, rh] = rect;
    const x0 = clamp01(x), y0 = clamp01(y);
    const x1 = clamp01(x + rw), y1 = clamp01(y + rh);
    const left = Math.min(width - 1, Math.max(0, Math.floor(x0 * width + 0.5)));
    const top = Math.min(height - 1, Math.max(0, Math.floor(y0 * height + 0.5)));
    const right = Math.min(width, Math.max(left + 1, Math.floor(x1 * width + 0.5)));
    const bottom = Math.min(height, Math.max(top + 1, Math.floor(y1 * height + 0.5)));
    return { left, top, width: right - left, height: bottom - top };
  }

  const isFullCrop = (rect) =>
    rect[0] <= 0.001 && rect[1] <= 0.001 && rect[2] >= 0.999 && rect[3] >= 0.999;

  // frame 局部坐标 → view 画布坐标（frame 套了 translate/scale，view 没有）。
  function cropViewPoint(x, y) {
    return [
      view.width / 2 + (x - view.width / 2) * ed.zoom + ed.panX,
      view.height / 2 + (y - view.height / 2) * ed.zoom + ed.panY,
    ];
  }

  // 裁剪模式的光标：不画笔尖圈，边框和把手自己给反馈（十字 / 移动 / 缩放）。
  const HANDLE_CURSOR = {
    nw: "nwse-resize", se: "nwse-resize",
    ne: "nesw-resize", sw: "nesw-resize",
    n: "ns-resize", s: "ns-resize",
    e: "ew-resize", w: "ew-resize",
    move: "move", new: "crosshair",
  };

  // 工具光标：裁剪与画框都用系统十字光标（与裁剪一致），不画自绘光标；
  // 裁剪拖把手时按方向换 resize / move 光标。
  function syncCropCursor() {
    const cropping = ed.enableCrop && ed.tool === "crop" && !ed.panning && !ed.adjust;
    stage.classList.toggle("qgtools-crop-mode", cropping);
    if (cropping) {
      const kind = ed.cropDrag?.mode || ed.cropHover || "new";
      view.style.cursor = HANDLE_CURSOR[kind] || "crosshair";
      return;
    }
    view.style.cursor = ed.tool === "frame" && !ed.panning && !ed.adjust ? "crosshair" : "";
  }

  // 裁剪框画在最上层：框外压暗、框内清晰，8 个把手与实时像素尺寸标在框上。
  function drawCropBox(ctx) {
    if (!ed.enableCrop || ed.tool !== "crop" || !ed.fit || !ed.picture) return;
    const cut = cropPixels(ed.crop, ed.width, ed.height);
    const f = ed.fit;
    const [x1, y1] = cropViewPoint(f.left + cut.left * f.scale, f.top + cut.top * f.scale);
    const [x2, y2] = cropViewPoint(
      f.left + (cut.left + cut.width) * f.scale,
      f.top + (cut.top + cut.height) * f.scale,
    );
    const left = Math.min(x1, x2), top = Math.min(y1, y2);
    const width = Math.abs(x2 - x1), height = Math.abs(y2 - y1);
    const w = view.width, h = view.height;
    const full = isFullCrop(ed.crop);
    ctx.save();
    ctx.fillStyle = "rgba(0,0,0,.58)";
    ctx.fillRect(0, 0, w, top);
    ctx.fillRect(0, top + height, w, h - top - height);
    ctx.fillRect(0, top, left, height);
    ctx.fillRect(left + width, top, w - left - width, height);
    // 全图框用虚线提示「还没选区，直接拖」；框好之后改实线，边界更清楚。
    if (full) ctx.setLineDash([7, 5]);
    ctx.strokeStyle = "rgba(0,0,0,.85)";
    ctx.lineWidth = 3;
    ctx.strokeRect(left, top, width, height);
    ctx.strokeStyle = "rgba(255,255,255,.98)";
    ctx.lineWidth = 1.5;
    ctx.strokeRect(left, top, width, height);
    ctx.setLineDash([]);
    // 8 个把手：四角方块，四边中点短条；悬停中的把手高亮。
    const corners = [
      ["nw", left, top], ["ne", left + width, top],
      ["se", left + width, top + height], ["sw", left, top + height],
    ];
    for (const [name, cx, cy] of corners) {
      const hot = (ed.cropHover || ed.cropDrag?.mode) === name;
      ctx.fillStyle = "rgba(0,0,0,.85)";
      ctx.fillRect(cx - 6, cy - 6, 12, 12);
      ctx.fillStyle = hot ? "#ffd166" : "#ffffff";
      ctx.fillRect(cx - 4, cy - 4, 8, 8);
    }
    const edges = [
      ["n", left + width / 2, top, 12, 5],
      ["s", left + width / 2, top + height, 12, 5],
      ["w", left, top + height / 2, 5, 12],
      ["e", left + width, top + height / 2, 5, 12],
    ];
    for (const [name, cx, cy, ew, eh] of edges) {
      const hot = (ed.cropHover || ed.cropDrag?.mode) === name;
      ctx.fillStyle = "rgba(0,0,0,.85)";
      ctx.fillRect(cx - ew / 2 - 1, cy - eh / 2 - 1, ew + 2, eh + 2);
      ctx.fillStyle = hot ? "#ffd166" : "#ffffff";
      ctx.fillRect(cx - ew / 2, cy - eh / 2, ew, eh);
    }
    const label = `${cut.width} × ${cut.height}`;
    ctx.font = "600 12px sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "bottom";
    const ly = top > 22 ? top - 6 : top + height + 16;
    ctx.lineWidth = 3;
    ctx.strokeStyle = "rgba(0,0,0,.85)";
    ctx.strokeText(label, left + width / 2, ly);
    ctx.fillStyle = "#ffffff";
    ctx.fillText(label, left + width / 2, ly);
    ctx.restore();
  }

  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

  // 取整倍数：把四条边各自吸到 n 的倍数网格；贴画幅边界的边优先钉在边界，
  // 不为凑倍数往里缩。用于「新拉框」和「改倍数时重吸附已有框」。
  const cropSnapStep = () => Math.max(1, Math.floor(ed.cropMultiple || 1));
  function snapCrop(rect, width = ed.width, height = ed.height) {
    const n = cropSnapStep();
    const cut = cropPixels(rect, width, height);
    if (n <= 1 || n > width || n > height) return cut;
    const snapEdge = (v, limit) => {
      if (v <= n / 2) return 0;
      if (limit - v <= n / 2) return limit;
      return clamp(Math.round(v / n) * n, 0, limit);
    };
    let left = snapEdge(cut.left, width), right = snapEdge(cut.left + cut.width, width);
    let top = snapEdge(cut.top, height), bottom = snapEdge(cut.top + cut.height, height);
    const minSide = Math.min(n, Math.floor(width / n) * n, Math.floor(height / n) * n);
    if (right - left < minSide) {
      if (right + minSide <= width) right = left + minSide;
      else left = Math.max(0, right - minSide);
    }
    if (bottom - top < minSide) {
      if (bottom + minSide <= height) bottom = top + minSide;
      else top = Math.max(0, bottom - minSide);
    }
    return { left, top, width: right - left, height: bottom - top };
  }
  // 归一化裁剪框 ↔ 吸附后的像素框
  function cropRectOf(rect) {
    const cut = snapCrop(rect);
    return [cut.left / ed.width, cut.top / ed.height, cut.width / ed.width, cut.height / ed.height];
  }

  // 命中测试：把手优先，再框内移动，最后才是框外拉新框。容差按当前缩放折算成
  // 屏幕 12px，放大缩小都同样好抓；四边中点也能拖，不用非得对准四个角。
  function cropHit(point) {
    if (!point || !ed.fit?.scale || !ed.width || !ed.height) return "new";
    const cut = cropPixels(ed.crop, ed.width, ed.height);
    const tol = 12 / (ed.fit.scale * ed.zoom);
    const handles = [
      ["nw", cut.left, cut.top], ["n", cut.left + cut.width / 2, cut.top],
      ["ne", cut.left + cut.width, cut.top], ["e", cut.left + cut.width, cut.top + cut.height / 2],
      ["se", cut.left + cut.width, cut.top + cut.height], ["s", cut.left + cut.width / 2, cut.top + cut.height],
      ["sw", cut.left, cut.top + cut.height], ["w", cut.left, cut.top + cut.height / 2],
    ];
    for (const [name, x, y] of handles) {
      if (Math.abs(point[0] - x) <= tol && Math.abs(point[1] - y) <= tol) return name;
    }
    if (!isFullCrop(ed.crop)
        && point[0] >= cut.left && point[0] <= cut.left + cut.width
        && point[1] >= cut.top && point[1] <= cut.top + cut.height) return "move";
    return "new";
  }

  function beginCropDrag(event) {
    ed.activeFit = ed.fit;
    const point = toPicture(event);
    if (!point || !ed.fit?.scale || !ed.width || !ed.height) return;
    const mode = cropHit(point);
    ed.cropDrag = { mode, start: [...ed.crop], anchor: point, moved: false, shift: event.shiftKey };
    view.setPointerCapture?.(event.pointerId);
    syncCropCursor();
    scheduleCursor();
  }

  function updateCropDrag(event) {
    const drag = ed.cropDrag;
    if (!drag) return;
    const point = toPicture(event);
    if (!point) return;
    const [sx, sy] = drag.anchor;
    if (!drag.moved) {
      // 单击不改动已有选框，双击应用时前一次 pointerup 才不会把框清掉。
      if (Math.hypot(point[0] - sx, point[1] - sy) * ed.fit.scale * ed.zoom < 3) return;
      drag.moved = true;
    }
    let rect = [...drag.start];
    const n = cropSnapStep();
    const minSide = n > 1 ? Math.min(n, ed.width, ed.height) : 2;
    if (drag.mode === "new") {
      let x0 = clamp(sx, 0, ed.width), y0 = clamp(sy, 0, ed.height);
      let x1 = clamp(point[0], 0, ed.width), y1 = clamp(point[1], 0, ed.height);
      if (event.shiftKey || drag.shift) {
        // Shift 拉正方形，跟「画框」工具的习惯一致。
        const side = Math.min(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)),
          ed.width - (x0 <= x1 ? x0 : x1), ed.height - (y0 <= y1 ? y0 : y1));
        x1 = x0 + Math.sign(x1 - x0 || 1) * side;
        y1 = y0 + Math.sign(y1 - y0 || 1) * side;
        x0 = clamp(x0, 0, ed.width); y0 = clamp(y0, 0, ed.height);
        x1 = clamp(x1, 0, ed.width); y1 = clamp(y1, 0, ed.height);
      }
      rect = [
        Math.min(x0, x1) / ed.width, Math.min(y0, y1) / ed.height,
        Math.abs(x1 - x0) / ed.width, Math.abs(y1 - y0) / ed.height,
      ];
    } else if (drag.mode === "move") {
      const [x, y, w, h] = drag.start;
      const dxRaw = clamp(point[0] - sx, -x * ed.width, (1 - x - w) * ed.width);
      const dyRaw = clamp(point[1] - sy, -y * ed.height, (1 - y - h) * ed.height);
      // 整体移动按倍数走整格，框的尺寸与四边相对关系不变。
      const dx = n > 1 ? clamp(Math.round(dxRaw / n) * n, -x * ed.width, (1 - x - w) * ed.width) : dxRaw;
      const dy = n > 1 ? clamp(Math.round(dyRaw / n) * n, -y * ed.height, (1 - y - h) * ed.height) : dyRaw;
      rect = [x + dx / ed.width, y + dy / ed.height, w, h];
    } else {
      // 四角 + 四边中点统一处理：对边钉住，只吸附「正在拖的边 ↔ 对边」的跨度。
      // 这样对边绝不会因为取整被往里裁，即使它贴着非倍数尺寸的画幅边界；
      // 跨度仍是 n 的整数倍，起点落在倍数网格上时动边也落在网格上。
      const [x, y, w, h] = drag.start;
      const baseL = x * ed.width, baseT = y * ed.height;
      const baseR = (x + w) * ed.width, baseB = (y + h) * ed.height;
      const mode = drag.mode;
      const snapSpan = (d, limit) => n > 1
        ? clamp(Math.round(d / n) * n, Math.min(n, limit), limit)
        : clamp(d, minSide, limit);
      let l = baseL, t = baseT, r = baseR, b = baseB;
      if (mode.includes("w")) l = baseR - snapSpan(baseR - point[0], baseR);
      if (mode.includes("e")) r = baseL + snapSpan(point[0] - baseL, ed.width - baseL);
      if (mode.includes("n")) t = baseB - snapSpan(baseB - point[1], baseB);
      if (mode.includes("s")) b = baseT + snapSpan(point[1] - baseT, ed.height - baseT);
      rect = [l / ed.width, t / ed.height, (r - l) / ed.width, (b - t) / ed.height];
    }
    // 只有「新拉框」需要对四边统一吸附；调整已有框时对边已钉死，不能再二次取整。
    ed.crop = drag.mode === "new" && n > 1 ? cropRectOf(rect) : rect;
    scheduleCursor();
    syncTools();
  }

  function endCropDrag(cancelled) {
    if (!ed.cropDrag) return;
    const drag = ed.cropDrag;
    ed.cropDrag = null;
    ed.activeFit = null;
    if (cancelled || !drag.moved || ed.crop[2] * ed.width < 2 || ed.crop[3] * ed.height < 2) {
      ed.crop = [...drag.start];
    }
    syncCropCursor();
    scheduleCursor();
    syncTools();
  }

  // 把当前框真的裁进画面与所有遮罩层：裁后画布与原链路的坐标系完全一致，
  // 后续画笔、撤销、自动填洞、保存全都无需另写一套裁剪分支。
  function applyCrop(rect) {
    if (!ed.picture || !ed.enableCrop) return false;
    const cut = cropPixels(rect, ed.width, ed.height);
    if (cut.left === 0 && cut.top === 0 && cut.width === ed.width && cut.height === ed.height) {
      ed.crop = [0, 0, 1, 1];
      syncTools();
      return false;
    }
    ed.cropSnapshot = {
      picture: ed.picture, width: ed.width, height: ed.height,
      maskScale: ed.maskScale, maskW: ed.maskW, maskH: ed.maskH,
      base: ed.base, strokes: ed.strokes.slice(), undone: ed.undone.slice(),
      baseLayers: new Map(ed.baseLayers), colours: new Map(ed.colours),
      fillLayers: new Map(ed.fillLayers), layerOrder: new Map(ed.layerOrder),
      strokeSeq: ed.strokeSeq, fillCount: ed.fillCount,
    };
    const newW = cut.width, newH = cut.height;
    const newScale = Math.min(1, PREVIEW_SIDE / Math.max(newW, newH));
    const newMaskW = Math.max(1, Math.round(newW * newScale));
    const newMaskH = Math.max(1, Math.round(newH * newScale));
    const sx = cut.left * ed.maskScale, sy = cut.top * ed.maskScale;
    const sw = cut.width * ed.maskScale, sh = cut.height * ed.maskScale;
    const clipLayer = (src, dw, dh) => {
      const c = document.createElement("canvas");
      const ctx = sized(c, dw, dh);
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(src, sx, sy, sw, sh, 0, 0, dw, dh);
      return c;
    };
    const clipMap = (map) => {
      const out = new Map();
      for (const [key, canvas] of map) {
        // 全空的色层 / 洞层不必再做一次高质量 drawImage；undefined 视为未知，
        // 保守复制（宁可多画，不可因漏标丢层）。
        if (canvas[LAYER_INK] === false) continue;
        const fresh = clipLayer(canvas, newMaskW, newMaskH);
        fresh[LAYER_INK] = canvas[LAYER_INK] !== false;
        out.set(key, fresh);
      }
      return out;
    };
    let newBase = null;
    if (ed.base) {
      const tmp = document.createElement("canvas");
      sized(tmp, ed.maskW, ed.maskH).putImageData(ed.base, 0, 0);
      newBase = clipLayer(tmp, newMaskW, newMaskH).getContext("2d").getImageData(0, 0, newMaskW, newMaskH);
    }
    const newPicture = document.createElement("canvas");
    sized(newPicture, newW, newH).drawImage(ed.picture, cut.left, cut.top, newW, newH, 0, 0, newW, newH);

    ed.picture = newPicture;
    ed.width = newW;
    ed.height = newH;
    ed.maskScale = newScale;
    ed.maskW = newMaskW;
    ed.maskH = newMaskH;
    ed.base = newBase;
    ed.baseLayers = clipMap(ed.baseLayers);
    ed.fillLayers = clipMap(ed.fillLayers);
    ed.colours = new Map();
    ed.layerOrder = new Map();
    ed.strokes = [];
    ed.undone = [];
    ed.strokeSeq = 0;
    ed.fillCount = 0;
    ed.autoFillBeforeFrame = null;
    ed.crop = [0, 0, 1, 1];
    ed.cropDrag = null;
    ed.cropHover = null;
    ed.dirty = true;
    if (ed.tool === "crop") ed.tool = "paint";
    relayout();
    draw();
    syncTools();
    return true;
  }

  // 恢复整图：若还有没应用的选框，先只清掉选框（保留已应用的裁剪快照）；
  // 没有待应用选框时，才真正把已应用的裁剪撤销回裁前画面（仅限裁后未落新笔）。
  function restoreCrop() {
    if (!ed.enableCrop) return;
    if (!isFullCrop(ed.crop)) {
      ed.crop = [0, 0, 1, 1];
      ed.cropDrag = null;
      syncCropCursor();
      scheduleCursor();
      syncTools();
      return;
    }
    if (!ed.cropSnapshot) return;
    const s = ed.cropSnapshot;
    ed.cropSnapshot = null;
    ed.picture = s.picture;
    ed.width = s.width; ed.height = s.height;
    ed.maskScale = s.maskScale; ed.maskW = s.maskW; ed.maskH = s.maskH;
    ed.base = s.base; ed.strokes = s.strokes; ed.undone = s.undone;
    ed.baseLayers = s.baseLayers; ed.colours = s.colours;
    ed.fillLayers = s.fillLayers; ed.layerOrder = s.layerOrder;
    ed.strokeSeq = s.strokeSeq; ed.fillCount = s.fillCount;
    ed.crop = [0, 0, 1, 1];
    ed.cropDrag = null;
    ed.cropHover = null;
    ed.dirty = true;
    rebuild();
    relayout();
    draw();
    syncTools();
  }

  // 视图坐标 → 原图像素。
  // 🔴 必须用 frame 的 rect 再除掉 zoom：画面被 CSS 缩放/平移过，用 view（不缩放那层）
  // 的 rect 等于假装没放大，笔迹会落到偏左上 —— 放大后越描越歪。
  // 统一从「没套 transform 的 stage」反算，显式扣掉 pan/zoom：
  // 以前读 frame.getBoundingClientRect()，frame 有 will-change:transform，
  // 滚轮缩放/平移那一帧的 rect 可能还停在上一帧，落笔就会偶发跳一下；
  // 且与 ed.pointer 读的 view rect 来源不同，笔尖和笔迹会短暂错位。
  function stageRect() {
    return stage.getBoundingClientRect();
  }
  function toPicture(event) {
    const fit = ed.activeFit || ed.fit;
    if (!fit?.scale || !ed.zoom) return null;
    const rect = stageRect();
    const cx = rect.width / 2, cy = rect.height / 2;
    const x = cx + (event.clientX - rect.left - cx - ed.panX) / ed.zoom;
    const y = cy + (event.clientY - rect.top - cy - ed.panY) / ed.zoom;
    return [(x - fit.left) / fit.scale, (y - fit.top) / fit.scale];
  }

  // ---- 笔画 ----------------------------------------------------------------

  // 落笔落到哪几张画布上：遮罩、自己的色层、这一色的洞层。复用重放那条路径，
  // 免得「撤销重画」和「落笔」两套逻辑慢慢走散。
  const strokeInto = replayStroke;

  function beginStroke(event) {
    ed.activeFit = ed.fit;
    const point = toPicture(event);
    if (!point || ed.saving) return;
    ed.flip = brushFlips(event);
    if (ed.tool === "frame") {
      // 画框：按下只起一个草稿，抬笔才写进遮罩。左右键 / Ctrl 的律跟画笔一样 ——
      // 左键填出一块，右键或 Ctrl 挖掉一块。
      ed.draft = { r: [point[0], point[1], point[0], point[1]], paint: !ed.flip };
      ed.undone.length = 0;
      schedule();
      syncTools();
      return;
    }
    const paint = ed.tool === "paint" ? !ed.flip : ed.flip;
    // 一笔一色：记下当前色点，撤销重画时才知道该落回哪一层。
    ed.stroke = { o: paint ? 1 : 0, d: ed.size, s: ed.soft, p: [point[0], point[1]], c: ed.tint };
    ed.strokeDrawn = 2;
    ed.undone.length = 0;
    // 这一色从现在起排在最后 —— 它（连同它那片洞）要压在别的颜色上面。
    // 只有画笔画才算：橡皮只挖，不改变「谁在上面」。
    if (paint) {
      ed.strokeSeq += 1;
      ed.layerOrder.set(colourName(ed.stroke), ed.strokeSeq);
    }
    // 这一笔先落到遮罩上，指针一动就接着补，所见即所得。
    strokeInto(ed.stroke);
    schedule();
    syncTools();
  }

  // 只把采样点记进笔画，不在每个点上调用 strokeInto；
  // 本帧所有合并采样收齐后由 flushStroke() 一次补画尾段。
  function extendTo(event) {
    const point = toPicture(event);
    if (!point) return false;
    if (ed.draft) {
      let x = point[0];
      let y = point[1];
      // Shift 拉正方形，跟孤海那边的选框一致。
      if (event.shiftKey) {
        const [x0, y0] = [ed.draft.r[0], ed.draft.r[1]];
        const side = Math.max(Math.abs(x - x0), Math.abs(y - y0));
        x = x0 + Math.sign(x - x0 || 1) * side;
        y = y0 + Math.sign(y - y0 || 1) * side;
      }
      ed.draft.r[2] = x;
      ed.draft.r[3] = y;
      scheduleCursor();
      return false;
    }
    if (!ed.stroke) return false;
    return pushPoint(ed.stroke.p, point[0], point[1], pointGap(ed.size));
  }

  // 本帧新增的点合成一段尾线只画一次：合并事件里逐点 strokeInto 会让
  // 一次 8 点事件重复描 22 次（1 点仅 8 次），软笔接缝反复叠加还会导致
  // 抬笔前后浓度不一致。drawn 记已画到的点数，只从衔接点往后补。
  function flushStroke() {
    if (!ed.stroke) return;
    const points = ed.stroke.p;
    const drawn = ed.strokeDrawn || 2;
    if (points.length <= drawn) return;
    // strokeDrawn 记的是 p 的数字个数（每点 2 个数），回退 2 个数字才是上一个完整坐标对；
    // 否则 tail 只剩奇数个坐标会被 paintStroke 当成单点圆，线段根本连不上。
    const tail = points.slice(Math.max(0, drawn - 2));
    ed.strokeDrawn = points.length;
    strokeInto({ ...ed.stroke, p: tail });
    schedule();
  }

  // 笔画多到要丢最早那几笔时，先把它们烘进基线。它们已经画在 ed.mask 上了，
  // 但 rebuild() 是从 base + strokes 重算的 —— 直接 splice 掉，下一次撤销
  // （或 pointercancel）就会把它们从遮罩里抹掉，而且撤销不回来。
  function bakeStrokes(list) {
    if (!list.length) return;
    const canvas = document.createElement("canvas");
    const ctx = sized(canvas, ed.maskW, ed.maskH);
    if (ed.base) ctx.putImageData(ed.base, 0, 0);
    for (const stroke of list) paintStroke(ctx, stroke, ed.maskScale);
    ed.base = ctx.getImageData(0, 0, ed.maskW, ed.maskH);
    // 屏幕层也要跟着留一份：否则烘进去的笔迹会从画面上突然消失。
    for (const stroke of list) {
      const name = colourName(stroke);
      let layer = ed.baseLayers.get(name);
      if (!layer) {
        layer = document.createElement("canvas");
        sized(layer, ed.maskW, ed.maskH);
        ed.baseLayers.set(name, layer);
      }
      paintStroke(layer.getContext("2d"), stroke, ed.maskScale, TINT_HEX[name]);
    }
  }

  // 一笔正式落进历史。画笔和画框共用，免得两条路径的撤销栈慢慢走散。
  // 🔴 烘基线是一次同步的 getImageData(2048×1536)，60~100ms —— 画着画着
  // 卡一下就是它。所以这里只能「尽量少烘」：留 240 笔（= MAX_UNDO 的 4 倍）
  // 时几乎碰不到，撤销栈也足够深。曾经降到 80 笔，结果从「很少」变成
  // 「每 20 笔一次」，把偶发卡顿变成规律卡顿（用户 2026-11-01 报的）—— 已改回。
  // 🔴 软笔落笔时按「最后一段」补画（extendTo），blur 在接缝处叠了两次 ——
  // 屏幕上比整条重画更浓，而撤销 / 重开 / 存盘都走整条重画，抬笔后会突然变淡。
  // 抬笔整条重画一次，看到和存出去的才是同一个浓度。硬笔 alpha 饱和，不必付这次开销。
  function commitStroke(stroke) {
    // 裁后一旦落了新笔，旧坐标的快照就不能再恢复，避免把新笔迹错映射到原图。
    ed.cropSnapshot = null;
    ed.strokes.push(stroke);
    if (ed.strokes.length > MAX_UNDO * 4) {
      const drop = ed.strokes.length - MAX_UNDO * 4;
      bakeStrokes(ed.strokes.slice(0, drop));
      ed.strokes.splice(0, drop);
    }
    ed.dirty = true;
    if (stroke.s > 0) rebuild();
    else scheduleFill();
  }

  function endStroke(cancelled) {
    // 画框：草稿抬笔才变成一条正式笔画。不到 2px 的拖拽当误触丢掉，
    // 免得点一下就在遮罩上留下一个几乎看不见、却能被撤销出来的小方块。
    if (ed.draft) {
      const draft = ed.draft;
      ed.draft = null;
      ed.activeFit = null;
      const [x1, y1, x2, y2] = draft.r;
      if (!cancelled && Math.abs(x2 - x1) >= 2 && Math.abs(y2 - y1) >= 2) {
        const rect = { o: draft.paint ? 1 : 0, s: 0, r: draft.r.slice(), c: ed.tint };
        if (draft.paint) {
          ed.strokeSeq += 1;
          ed.layerOrder.set(ed.tint, ed.strokeSeq);
        }
        strokeInto(rect);
        commitStroke(rect);
      } else {
        schedule();
      }
      syncTools();
      return;
    }
    const stroke = ed.stroke;
    ed.stroke = null;
    ed.activeFit = null;
    if (!stroke) return;
    if (cancelled) {
      rebuild();
    } else {
      // 一笔只有起点（只是点了一下）也要留着：那就是一个圆点。
      commitStroke(stroke);
    }
    syncTools();
  }

  function undo() {
    const stroke = ed.strokes.pop();
    if (!stroke) return;
    ed.undone.push(stroke);
    rebuild();
    syncTools();
  }

  function redo() {
    const stroke = ed.undone.pop();
    if (!stroke) return;
    ed.strokes.push(stroke);
    replayStroke(stroke);
    ed.dirty = true;
    scheduleFill();
    schedule();
    syncTools();
  }

  // 整张反过来：画的变成没画的。原图自带的那层也一起翻，翻两次回到原样。
  function invert() {
    const ctx = ed.mask.getContext("2d");
    const image = ctx.getImageData(0, 0, ed.mask.width, ed.mask.height);
    const data = image.data;
    for (let index = 3; index < data.length; index += 4) data[index] = 255 - data[index];
    ctx.putImageData(image, 0, 0);
    if (ed.base) {
      const base = ed.base;
      for (let index = 3; index < base.data.length; index += 4) base.data[index] = 255 - base.data[index];
    } else {
      // 普通不透明图没有基线（ed.base 是 null）。不把反色结果立成基线的话，
      // 下一次 rebuild（撤销一笔、pointercancel）会从「没有 base、也没有笔画」
      // 重算 —— 整张遮罩被抹成空白，用户画的洞全没了。
      ed.base = image;
    }
    ed.strokes.length = 0;
    ed.undone.length = 0;
    // 反色把笔画全清了，色层也得跟着重置 —— 整块用当前笔色铺一层。
    ed.baseLayers.clear();
    clearColourLayers();
    clearFillLayers();
    ed.layerOrder.clear();
    // 🔴 铺的这一层必须进 baseLayers，不能进 colours。rebuild() 的第一件事
    //    就是 clearColourLayers()（撤销一笔要从 base + strokes 重算），铺在
    //    colours 里的那张一被清，屏幕就只剩空白，而 ed.mask 里内容还在 ——
    //    正是「屏幕看着没了、存出去却还在」那种分叉。baseLayers 不会被
    //    rebuild 清，反色结果放在这里才留得住。
    baseFallbackColour();
    ed.dirty = true;
    scheduleFill();
    schedule();
    syncTools();
  }

  function clear() {
    ed.strokes.length = 0;
    ed.undone.length = 0;
    ed.base = null;
    ed.baseLayers.clear();
    clearFillLayers();
    ed.layerOrder.clear();
    ed.strokeSeq = 0;
    rebuild();
    ed.dirty = true;
    syncTools();
  }

  // 自动填洞：从四条边灌出去，灌不到的空白就是被遮罩围住的洞。
  // 碰得到边框的空白不是洞 —— 那是画面没被遮住的部分。
  //
  // 不膨胀、不闭运算。画笔画出的缝只要还通着外面，灌水就顺着缝流出去，那片就
  // 不算洞 —— 宁可少填，也不把用户没画的地方补上。旧版为了「点了一定有反应」
  // 先膨胀 2px 再灌，代价是每点一次外缘就胖一圈，做成自动模式会越画越肿。
  //
  // 但**算完洞之后**要把洞往笔迹里推 FILL_EDGE 像素（`growIntoWall`）：
  // 🔴 洞是按「alpha > 5 算墙」切出来的**硬边**，紧挨着的却是笔迹抗锯齿的
  // 软边（alpha 2%～90%）。255 直接掉到 6 再慢慢升回 255，50% 预览下就是
  // 一圈淡线；在白底图上特别像「一圈虚线」（用户报的就是这个）。
  // 孤海没这问题是因为 rebuildSingleColorFill 把墙一起涂成 255 了
  // （`if (!wall[index] && outside[index]) continue;`）—— 整张填好的图里
  // 除了「墙外的空白」全是实色。我们只在**洞这一侧**补实，笔迹外缘的软边
  // 照旧留着（那是我们比孤海细的地方）。
  //
  // 填出来的是一层「视图」（ed.filled），不改笔画：每次抬笔从 ed.mask 重算，
  // 擦掉一笔洞就自己回来，撤销也不用特殊照顾。
  //
  // 灌水：种子只取边框上的空白，走的每一步都要求那格不是墙。
  // 一层的洞：以**这一层自己的** alpha（> 5）为墙，从包围盒边界往外灌水，
  // 灌不到的空白就是被这层围住的洞。判据与孤海 rebuildSingleColorFill 一致。
  //
  // 🔴 必须逐层算，不能拿合并后的 mask 算一次完事 —— 洞的颜色得跟着「围住它的
  // 那一笔」走。用户用青笔围一圈、再换成红笔补别处，青圈里那片不该整块变红
  // （截图里就是这么错的：笔迹是青/蓝，填出来的却是紫/绿）。
  //
  // 包围盒外扩 1px 再灌：全图灌水在长边 4000 的图上是白白扫几百万个铁定通到
  // 外面的像素。
  function holesOfLayer(data, width, height) {
    const size = width * height;
    const wall = new Uint8Array(size);
    let minX = width;
    let minY = height;
    let maxX = -1;
    let maxY = -1;
    for (let at = 0; at < size; at += 1) {
      if (data[at * 4 + 3] <= 5) continue;
      wall[at] = 1;
      const x = at % width;
      const y = (at - x) / width;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
    if (maxX < 0) return null;
    minX = Math.max(0, minX - 1);
    minY = Math.max(0, minY - 1);
    maxX = Math.min(width - 1, maxX + 1);
    maxY = Math.min(height - 1, maxY + 1);
    const outside = new Uint8Array(size);
    const queue = new Int32Array((maxX - minX + 1) * (maxY - minY + 1));
    let head = 0;
    let tail = 0;
    const visit = (x, y) => {
      if (x < minX || y < minY || x > maxX || y > maxY) return;
      const at = y * width + x;
      if (wall[at] || outside[at]) return;
      outside[at] = 1;
      queue[tail++] = at;
    };
    for (let x = minX; x <= maxX; x += 1) { visit(x, minY); visit(x, maxY); }
    for (let y = minY; y <= maxY; y += 1) { visit(minX, y); visit(maxX, y); }
    while (head < tail) {
      const at = queue[head++];
      const x = at % width;
      const y = (at - x) / width;
      visit(x - 1, y);
      visit(x + 1, y);
      visit(x, y - 1);
      visit(x, y + 1);
    }
    const holes = new Uint8Array(size);
    let count = 0;
    for (let y = minY; y <= maxY; y += 1) {
      for (let x = minX; x <= maxX; x += 1) {
        const at = y * width + x;
        if (wall[at] || outside[at]) continue;
        holes[at] = 1;
        count += 1;
      }
    }
    if (!count) return null;
    count += growIntoWall(holes, data, width, height, minX, minY, maxX, maxY);
    return { holes, count };
  }

  // 把洞往墙里推 FILL_EDGE 像素。一轮只收「不是洞、但已经有颜色（alpha > 5）」
  // 的像素 —— 推到空白处会把遮罩撑胖，那正是旧版「点一下胖一圈」的毛病。
  // 先收集再标记，免得同一轮连着长出去两圈。
  function growIntoWall(holes, data, width, height, minX, minY, maxX, maxY) {
    let added = 0;
    for (let round = 0; round < FILL_EDGE; round += 1) {
      const ring = [];
      for (let y = minY; y <= maxY; y += 1) {
        for (let x = minX; x <= maxX; x += 1) {
          const at = y * width + x;
          if (holes[at] || data[at * 4 + 3] <= 5) continue;
          if ((x > 0 && holes[at - 1]) || (x < width - 1 && holes[at + 1])
            || (y > 0 && holes[at - width]) || (y < height - 1 && holes[at + width])) {
            ring.push(at);
          }
        }
      }
      if (!ring.length) break;
      for (const at of ring) {
        holes[at] = 1;
        added += 1;
      }
    }
    return added;
  }

  // 重算填充层：逐色灌水，洞用它自己那一层的颜色，落进**这一色自己的**洞层
  // （`fillLayers`）。autoFill 关着就清空，显示和保存都退回原始笔画。
  function refreshFill() {
    const previous = ed.filled;
    ed.filled = null;
    ed.fillCount = 0;
    clearFillLayers();
    if (!ed.autoFill) return;
    const width = ed.maskW;
    const height = ed.maskH;
    if (!width || !height) return;

    // 同色的「打开时自带」与「这一轮画的」先合成一张，再逐色灌水。
    const layers = new Map();
    for (const [name, canvas] of ed.baseLayers) layers.set(name, [canvas]);
    for (const [name, canvas] of ed.colours) {
      layers.set(name, [...(layers.get(name) ?? []), canvas]);
    }
    if (!layers.size) return;

    const flat = previous || document.createElement("canvas");
    const flatCtx = sized(flat, width, height);
    flatCtx.clearRect(0, 0, width, height);
    // 🔴 filled 是「**整张**遮罩」，不是「只有洞」：存盘用它挖 alpha、观察遮罩
    // 模式用它上白。只画洞的话笔迹从遮罩里消失（MASK 全 0、存盘整张不透明）。
    flatCtx.drawImage(ed.mask, 0, 0);

    // 打开时自带的那层遮罩（原图/成品的 alpha 反相）。它已经盖住的地方不用填。
    const baseData = ed.base && ed.base.width === width && ed.base.height === height ? ed.base.data : null;

    let total = 0;
    for (const [name, canvases] of layers) {
      const pctx = sized(document.createElement("canvas"), width, height);
      for (const canvas of canvases) pctx.drawImage(canvas, 0, 0);
      const data = pctx.getImageData(0, 0, width, height).data;
      const found = holesOfLayer(data, width, height);
      if (!found) continue;
      const [r, g, b] = hexRgb(TINT_HEX[name]);
      const image = new ImageData(width, height);
      const out = image.data;
      for (let at = 0; at < found.holes.length; at += 1) {
        if (!found.holes[at]) continue;
        const index = at * 4;
        // 🔴 只有一件事要剔：**打开时自带的遮罩已经盖住的地方，不用再填**。
        // 打开一张成品时 `baseLayers` 是按颜色拆开的**碎片**（一个像素只属于
        // 一个色），对碎片灌水会把碎片之间的小缝隙当洞，`growIntoWall` 再把缝
        // 撑成实心 —— 实测一张成品重开一次就多出 5 万多像素的假洞，颜色一轮
        // 一轮漂、越存越白。那块本来就遮住了，一个像素都不该改。
        //
        // 🔴 别的颜色画到的地方**不剔**。曾经加过「这一层的洞让给别的颜色的
        // 笔画」，结果红圈在里面套一圈绿时，红洞绕着绿笔留空、圈里露出绿色
        // （用户 2026-10-25 第二张截图）。谁在上面只由层序决定：
        //   先红填满 → 后画绿笔  ⇒ 绿组最后落笔，绿笔压在红洞上 ✓
        //   先绿填满 → 后画红圈  ⇒ 红组最后落笔，红洞连绿一起盖住 ✓
        // 两条都靠 `paintOrder()` 的落笔先后，不需要在这里特判。
        if (baseData && baseData[index + 3] > 5) continue;
        out[index] = r;
        out[index + 1] = g;
        out[index + 2] = b;
        out[index + 3] = 255;
      }
      const tmp = document.createElement("canvas");
      sized(tmp, width, height).putImageData(image, 0, 0);
      // 这一色的洞落到它自己的层上：显示与存盘都按「层序」叠，洞就跟这一色的
      // 笔画待在一起 —— 不会被后画的颜色顶掉，也不会顶掉后画的颜色。
      const layer = fillLayerOf(name);
      sized(layer, width, height).drawImage(tmp, 0, 0);
      layer[LAYER_INK] = true;
      // filled 只被读 alpha（MASK 与存盘的挖洞都用它），颜色无所谓。
      flatCtx.drawImage(tmp, 0, 0);
      total += found.count;
    }
    if (!total) return;
    ed.filled = flat;
    ed.fillCount = total;
  }

  // 抬笔后才算。🔴 必须等手停下来再算，不能每帧一次 —— `refreshFill()` 要
  // getImageData 整张遮罩、逐色泛洪、再 putImageData 回去，长边 2048 时单次
  // 60~100ms。实测（90 笔、4800 万像素的图）：每笔都触发一个 >50ms 的长任务，
  // 连续画时主线程一直被占着，笔迹就跟不上手。
  //
  // 🔴 这里必须是 **debounce**（每笔重置计时），不能是 throttle（`if (timer) return`）：
  // throttle 在连续画时每 250ms 必定算一次 100ms —— 那就是「画着就跳一下」
  // （用户 2026-11-01 原话）。debounce 让连续画时一次都不算，停手才算；
  // 但连画太久也要有兜底，最多压 1.5 秒必算一次，免得洞一直不更新。
  let fillTimer = 0;
  let fillFirst = 0;
  const FILL_DELAY = 250;
  const FILL_MAX_WAIT = 1500;
  function scheduleFill() {
    const now = performance.now();
    if (!fillFirst) fillFirst = now;
    if (fillTimer) clearTimeout(fillTimer);
    const wait = now - fillFirst > FILL_MAX_WAIT ? 0 : FILL_DELAY;
    fillTimer = setTimeout(() => {
      fillTimer = 0;
      fillFirst = 0;
      refreshFill();
      schedule();
    }, wait);
  }

  // ---- 存盘 ----------------------------------------------------------------

  // 与后端 qg_load_image.py 同一套命名，两个文件同一次保存共用同一个 13 位
  // 时间戳，靠它配对：
  //   clipspace/qg-src-<stamp>.png              原图副本，只为了留住它自己的 alpha
  //   clipspace/qg-painted-<stem>-<stamp>.png   成品：RGB 是画面，A 是遮罩
  // 分开存的好处就是孤海那套的核心：成品里的 alpha 是遮罩，不是透明，所以读的
  // 时候必须拿原图副本的 alpha 换回去，画面才不会出现白块黑块。
  const PAINTED_PATTERN = /^qg-painted-(.+)-(\d{13})\.png$/i;

  // 原始文件名（不带目录、扩展名、[input] 标注）。二次编辑的是成品名，要先剥回
  // 最初那个名字，否则会一路长成 qg-painted-qg-painted-…。
  function originalStem() {
    const raw = String(ed.name || "").split("[")[0].trim().replaceAll("\\", "/");
    const file = raw.slice(raw.lastIndexOf("/") + 1);
    let stem = file.replace(/\.[^.]+$/, "");
    for (let guard = 0; guard < 4; guard += 1) {
      const match = PAINTED_PATTERN.exec(`${stem}.png`);
      if (!match) break;
      stem = match[1];
    }
    return stem || "picture";
  }

  // upload/image 收 FormData，落到 input 下的 subfolder 里。返回存下来的相对路径。
  async function uploadPng(blob, name) {
    const body = new FormData();
    body.append("image", blob, name);
    body.append("type", "input");
    body.append("subfolder", "clipspace");
    const response = await api.fetchApi("/upload/image", { method: "POST", body });
    const text = await response.text();
    if (!response.ok) {
      let message = text;
      try { message = JSON.parse(text).error || text; } catch { /* 原样用文本 */ }
      throw new Error(message || `Upload failed (${response.status}).`);
    }
    let answer = {};
    try { answer = JSON.parse(text); } catch { /* 只信文件名 */ }
    const stored = String(answer.name ?? name);
    return answer.subfolder ? `${answer.subfolder}/${stored}` : stored;
  }

  // 只想留住原图的 alpha，所以颜色脏不脏无所谓 —— 后端也只读第四个通道。
  // canvas 是预乘 alpha 的，正好说明这里不能拿它当「原图副本」用来看颜色。
  function sourceBlob() {
    const out = document.createElement("canvas");
    // 与 save() 用同一个比例：两份图（原图副本 / 成品）必须一样大，后端按
    // alpha 换回来的时候才是逐像素对得上的。
    const scale = saveScaleFor(ed.width, ed.height);
    const width = Math.max(1, Math.round(ed.width * scale));
    const height = Math.max(1, Math.round(ed.height * scale));
    const ctx = sized(out, width, height);
    ctx.drawImage(ed.picture, 0, 0, width, height);
    return new Promise((resolve, reject) => {
      out.toBlob((made) => (made ? resolve(made) : reject(new Error(zh("The browser could not make this image.")))), "image/png");
    });
  }

  async function save() {
    if (ed.saving || !ed.picture) return;
    // 框好了还没点「应用裁剪」就直接保存：按当前框裁完再存，别把裁剪吞掉。
    if (ed.enableCrop && ed.tool === "crop" && !isFullCrop(ed.crop)) applyCrop(ed.crop);
    ed.saving = true;
    busy.hidden = false;
    busy.textContent = zh("Saving…");
    syncTools();
    try {
      // 保存前把填充同步算一次：抬笔后那次是延后 250ms 的，用户可能紧接着
      // 就点了保存，不能存出一张还没填的图。顺手把挂着的那个定时器撤掉，
      // 免得算完 250ms 又白算一遍。
      if (fillTimer) {
        clearTimeout(fillTimer);
        fillTimer = 0;
      }
      refreshFill();
      const maskSource = ed.filled || ed.mask;

      // ① 画面 + 多色：全部是不透明绘制，做出来的 RGB 就是成品要留的颜色。
      //    颜色按「底栏滑条那个百分比」混，所以成品里的色和屏幕上看到的一致。
      // 🔴 超大图（长边 > 16384，或面积超过浏览器的 canvas 上限）按原尺寸建
      //    画布会静默失败：画布尺寸不变，接着画出来的是一张错图，或者在
      //    getImageData 上直接抛 IndexSizeError。按一个比例缩下来，最后告诉
      //    用户成品是缩过的 —— 静默存一张坏图比「存小了」糟得多。
      const scale = saveScaleFor(ed.width, ed.height);
      const outW = Math.max(1, Math.round(ed.width * scale));
      const outH = Math.max(1, Math.round(ed.height * scale));
      const out = document.createElement("canvas");
      const ctx = sized(out, outW, outH);
      ctx.drawImage(ed.picture, 0, 0, outW, outH);
      const strength = Math.min(1, Math.max(0, ed.alpha / 100));
      if (strength > 0) {
        ctx.globalAlpha = strength;
        // 与屏幕同一套层序：每色的 底 → 笔画 → 洞 一组，组间按落笔先后。
        for (const name of paintOrder()) {
          const base = ed.baseLayers.get(name);
          if (base) ctx.drawImage(base, 0, 0, outW, outH);
          const layer = ed.colours.get(name);
          if (layer) ctx.drawImage(layer, 0, 0, outW, outH);
          const fill = ed.fillLayers.get(name);
          if (fill) ctx.drawImage(fill, 0, 0, outW, outH);
        }
        ctx.globalAlpha = 1;
      }
      const pixels = ctx.getImageData(0, 0, outW, outH);
      const data = pixels.data;

      // ② alpha 单独算：遮罩处归零（MASK 读的就是 1 - alpha）。
      //    🔴 不能直接 destination-out —— canvas 是预乘 alpha 存的，那样会把刚混好的
      //    RGB 一起乘暗，颜色直接废掉。所以只改 A 通道，RGB 一个字节都别碰。
      //
      // 🔴 先在这**之前**把「不透明的那一版」编出来：成品写出去以后遮罩区 alpha=0，
      //    浏览器读回 PNG 时会把透明像素的 RGB 清零，颜色就丢了 —— 二次编辑时
      //    反解只能落到灰（实测 50% 绿的圆重开变成 128,128,128）。多存一份
      //    `qg-view`，只给编辑器取颜色用，不参与 IMAGE / MASK。
      const viewBlob = (await encodeRgbaPng(outW, outH, data))
        ?? await new Promise((resolve, reject) => {
          out.toBlob((made) => (made ? resolve(made) : reject(new Error(zh("The browser could not make this image.")))), "image/png");
        });

      const cover = document.createElement("canvas");
      const coverCtx = sized(cover, outW, outH);
      coverCtx.drawImage(maskSource, 0, 0, outW, outH);
      const covered = coverCtx.getImageData(0, 0, outW, outH).data;
      for (let i = 0; i < data.length; i += 4) {
        data[i + 3] = 255 - covered[i + 3];
      }
      ctx.putImageData(pixels, 0, 0);

      // canvas.toBlob 写不出「透明 + 带颜色」，所以自己编码；编不了就退回它。
      const blob = (await encodeRgbaPng(outW, outH, data))
        ?? await new Promise((resolve, reject) => {
          out.toBlob((made) => (made ? resolve(made) : reject(new Error(zh("The browser could not make this image.")))), "image/png");
        });

      // 先存原图副本：它是后端把 alpha 换回来的唯一依据，缺了这一步的成品会
      // 变成「整张不透明」，所以它失败就整次保存失败，不留半套文件。
      const stamp = String(Date.now());
      await uploadPng(await sourceBlob(), `qg-src-${stamp}.png`);
      await uploadPng(viewBlob, `qg-view-${stamp}.png`);
      const stored = await uploadPng(blob, `qg-painted-${originalStem()}-${stamp}.png`);

      // 缩小过就说一句：用户拿到的成品比原图小，不说会以为是自己没存对。
      const shrinkNote = scale < 1
        ? zhPair(
          ` The picture is larger than the browser can compose, so it was saved at ${Math.round(scale * 100)}%.`,
          ` 图超过了浏览器能合成的尺寸，已按 ${Math.round(scale * 100)}% 保存。`,
        )
        : "";
      showToast({
        severity: "success",
        summary: zh("Mask editor"),
        detail: zh("Saved as {name}.").replace("{name}", stored) + shrinkNote,
        life: 4000,
      });
      ed.dirty = false;
      // 输出档位跟着显示方式走：只有「彩色叠加」的成品带颜色。
      onSaved?.(stored, { colour: ed.tint, alpha: ed.alpha, tintOutput: ed.mode === "tint" });
      controller.abort();
    } catch (error) {
      showToast({ severity: "error", summary: zh("Mask editor"), detail: String(error?.message ?? error), life: 8000 });
    } finally {
      ed.saving = false;
      busy.hidden = true;
      syncTools();
    }
  }

  // ---- 界面 ----------------------------------------------------------------

  const button = (label, tip) => {
    const el = document.createElement("button");
    el.type = "button";
    el.className = "qgtools-mask-btn";
    el.textContent = label;
    if (tip) el.title = tip;
    el.addEventListener("pointerdown", (event) => event.stopPropagation(), { signal });
    return el;
  };

  const toolPaint = button(zh("Paint"), zh("Paint the mask on. B"));
  const toolErase = button(zh("Erase"), zh("Rub the mask out. E"));
  const toolFrame = button(zh("Frame"), zh("Drag out a rectangle, then let go to fill it. M. Shift keeps it square; right button or Ctrl erases a rectangle instead."));
  const undoBtn = button(zh("Undo"), zh("Undo the last stroke. Ctrl+Z"));
  const redoBtn = button(zh("Redo"), zh("Put the last stroke back. Ctrl+Shift+Z"));
  const clearBtn = button(zh("Clear"), zh("Throw the whole mask away."));
  const invertBtn = button(zh("Invert"), zh("Swap what is masked and what is not."));
  const holesBtn = button(zh("Auto fill holes"), zh("Fill the gaps the mask closes all the way round, after every stroke. On by default."));
  // 裁剪并入遮罩编辑器：框选与画遮罩共用同一张画布，应用后画面和遮罩同比裁切。
  // 仅 enableCrop 的宿主（QG_LoadImage）显示这三个按钮，核心节点的右键菜单不受影响。
  const toolCrop = button(zhPair("Crop", "裁剪"), zhPair("Drag to draw a crop box; drag handles or the box to adjust. C", "拖出裁剪框，拖把手或框内可微调。C"));
  const applyCropBtn = button(zhPair("Apply crop", "应用裁剪"), zhPair("Crop the picture and mask to the box. Enter or double-click the box", "把画面和遮罩一起裁到框内。Enter 或双击选框"));
  const restoreCropBtn = button(zhPair("Restore full", "恢复整图"), zhPair("Clear the crop box first; if already applied, undo the crop and restore the full picture.", "先清掉待应用的选框；若已应用裁剪，则恢复整张图。"));
  // 裁剪取整倍数：默认 8，1 = 不取整；留常见 latent 倍数作下拉候选，也允许手输任意正整数。
  const cropMultField = document.createElement("label");
  cropMultField.className = "qgtools-mask-mult";
  cropMultField.title = zhPair(
    "Round the crop width, height and edges to a multiple of this many pixels (1 = off).",
    "裁剪框的宽高与边界按该像素倍数取整（1 = 不取整）。",
  );
  const cropMultLabel = document.createElement("span");
  cropMultLabel.textContent = zhPair("Snap", "取整倍数");
  const cropMultInput = document.createElement("input");
  cropMultInput.type = "number";
  cropMultInput.min = "1";
  cropMultInput.max = String(CROP_MULTIPLE_MAX);
  cropMultInput.step = "1";
  cropMultInput.value = String(ed.cropMultiple);
  cropMultInput.setAttribute("list", "qgtools-crop-multiple-list");
  const cropMultList = document.createElement("datalist");
  cropMultList.id = "qgtools-crop-multiple-list";
  for (const n of [1, 8, 16, 32, 64, 128]) {
    const opt = document.createElement("option");
    opt.value = String(n);
    opt.label = n === 1 ? zhPair("Off", "不取整") : `${n}px`;
    cropMultList.append(opt);
  }
  function setCropMultiple(value) {
    const next = normalizeCropMultiple(value, ed.cropMultiple);
    const changed = next !== ed.cropMultiple;
    ed.cropMultiple = next;
    cropMultInput.value = String(next);
    if (changed) {
      try { localStorage.setItem(CROP_MULTIPLE_KEY, String(next)); } catch {}
      scheduleCursor();
    }
    // change 定稿时总对当前框重吸附一次（同倍数提交也应生效），但幂等不重复写盘。
    if (!isFullCrop(ed.crop)) ed.crop = cropRectOf(ed.crop);
    syncTools();
  }
  // 输入过程中不重吸附、不写盘：否则输 64 会先经 6 反复吸附，清空时也不该落盘。
  // 等 change（失焦 / 回车）一次定稿，空值与非法值由 normalizeCropMultiple 回退。
  cropMultInput.addEventListener("change", () => setCropMultiple(cropMultInput.value), { signal });
  cropMultField.append(cropMultLabel, cropMultInput);

  // 🔴 这三段决定的是**存出去长什么样**，不是屏幕上长什么样（用户 2026-10-26 定的，
  // 照孤海的做法）：除了「原图」这一档把遮罩藏起来看原样，另外两档屏幕上一模一样
  // —— 都是「画面 + 彩色遮罩」，只有存出去的成品不同。
  // 「原图」留着是为了临时看原样（查哪里漏了），存出去仍然只存遮罩。
  const MODES = [
    {
      key: "tint",
      en: "Colour overlay",
      cn: "彩色叠加",
      tipEn: "Saved picture carries the colours. The screen looks the same as Mask only.",
      tipCn: "存出去的成品带颜色。屏幕上跟「仅遮罩」一模一样。",
    },
    {
      key: "mask",
      en: "Mask only",
      cn: "仅遮罩",
      tipEn: "Saved picture is the mask only — no colour. The screen still shows the coloured picture.",
      tipCn: "存出去的成品只有遮罩、不带颜色。屏幕上照样是带色的图。",
    },
    {
      key: "plain",
      en: "Picture only",
      cn: "原图",
      tipEn: "Hide the colours and look at the plain picture. Saving is still mask only.",
      tipCn: "把颜色藏起来看原样。存出去仍然只存遮罩。",
    },
  ];
  const modeSeg = document.createElement("div");
  modeSeg.className = "qgtools-mask-seg";
  modeSeg.title = zhPair(
    "What gets saved: Colour overlay bakes the colours in; the other two save the mask only. The screen always shows the coloured picture except in Picture only.",
    "存出去的成品长什么样：彩色叠加带颜色，另两个只存遮罩。屏幕上除了「原图」那一档，看到的都是带色的图。",
  );
  const modeButtons = MODES.map((entry) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.dataset.mode = entry.key;
    btn.textContent = zhPair(entry.en, entry.cn);
    btn.title = zhPair(entry.tipEn, entry.tipCn);
    btn.addEventListener("click", () => {
      if (ed.mode === entry.key) return;
      ed.mode = entry.key;
      syncTools();
      schedule();
    }, { signal });
    modeSeg.append(btn);
    return btn;
  });

  // 自动填洞的开关。manual=false 用于「进画框时暂时关掉」——那种情况不能
  // 抹掉待恢复的状态。
  function setAutoFill(on, manual = true, toast = true) {
    ed.autoFill = on;
    if (manual) ed.autoFillBeforeFrame = null;
    if (on) {
      refreshFill();
      schedule();
    } else {
      // refreshFill() 开头会清掉已算出来的洞层，关掉后立刻回到手画的样子。
      scheduleFill();
    }
    // 🔴 只在「打开」时弹填洞计数：关闭走 scheduleFill() 的 debounce，
    // ed.fillCount 要等定时器才清零，这里立刻读会拿到上一次的旧计数，
    // 用户刚关掉填洞却看到「填了 N 个像素」的提示（2026-11-23 排查）。
    if (toast && on && ed.fillCount) {
      showToast({
        severity: "info",
        summary: zh("Mask editor"),
        detail: zh("Filled {count} pixels of holes.").replace("{count}", String(ed.fillCount)),
        life: 2500,
      });
    }
    syncTools();
  }

  // 工具切换集中在这里：进画框关填洞（否则擦框挖出的矩形会被填回去），
  // 切回画笔再恢复进画框之前的状态；中途用户自己点过开关就尊重他的选择。
  // 从裁剪切到别的工具时，若还有未应用的选框，先自动应用裁剪再切，免得白框一场。
  function setTool(next) {
    if (ed.tool === next) return;
    if (ed.tool === "crop" && next !== "crop" && !isFullCrop(ed.crop)) {
      applyCrop(ed.crop);
    }
    if (next === "frame") {
      if (ed.autoFillBeforeFrame === null) ed.autoFillBeforeFrame = ed.autoFill;
      if (ed.autoFill) setAutoFill(false, false, false);
    } else if (ed.tool === "frame" && ed.autoFillBeforeFrame !== null) {
      const back = ed.autoFillBeforeFrame;
      ed.autoFillBeforeFrame = null;
      if (ed.autoFill !== back) setAutoFill(back, false, false);
    }
    ed.tool = next;
    syncTools();
  }

  toolPaint.addEventListener("click", () => setTool("paint"), { signal });
  toolErase.addEventListener("click", () => setTool("erase"), { signal });
  toolFrame.addEventListener("click", () => setTool("frame"), { signal });
  if (ed.enableCrop) {
    toolCrop.addEventListener("click", () => setTool("crop"), { signal });
    applyCropBtn.addEventListener("click", () => applyCrop(ed.crop), { signal });
    restoreCropBtn.addEventListener("click", () => restoreCrop(), { signal });
  }
  undoBtn.addEventListener("click", () => undo(), { signal });
  redoBtn.addEventListener("click", () => redo(), { signal });
  clearBtn.addEventListener("click", () => clear(), { signal });
  invertBtn.addEventListener("click", () => invert(), { signal });
  holesBtn.addEventListener("click", () => setAutoFill(!ed.autoFill), { signal });

  bars.append(
    toolPaint, toolErase, toolFrame,
    ...(ed.enableCrop ? [toolCrop, applyCropBtn, restoreCropBtn, cropMultField, cropMultList] : []),
    undoBtn, redoBtn, clearBtn, invertBtn, holesBtn, modeSeg,
  );

  // 底栏三件（笔宽 / 软度 / 透明度）用滑条，不用数字框。
  // 数字框看着像输入框，得先把指针按上去左右拖才知道能拖；滑条一眼就能看出
  // 「现在在范围里的哪儿」，还能直接拖、点轨道、按方向键。读数留在右边，
  // 单位也带上，精确值一点没少。
  const makeSlider = ({
    label, min, max, step, value,
    width = 100, unit = "", title = "", onChange, onSettle,
    encode = null, decode = null, format = null, nudge = null,
  }) => {
    const wrap = document.createElement("div");
    wrap.className = "qgtools-mask-field";
    const text = document.createElement("span");
    text.textContent = label;
    const input = document.createElement("input");
    input.type = "range";
    input.className = "qgtools-mask-range";
    input.min = String(min);
    input.max = String(max);
    input.step = String(step);
    input.style.width = `${width}px`;
    if (title) input.title = title;
    const readout = document.createElement("span");
    readout.className = "qgtools-mask-readout";
    // 落到步长上再夹一次：range 自己会 snap，但从别处（Alt 拖拽、[ ] 键）走进来
    // 的值不一定在格点上。
    const snap = (raw) => {
      const n = Number(raw);
      if (!Number.isFinite(n)) return min;
      const stepped = Math.round((n - min) / step) * step + min;
      return Math.min(max, Math.max(min, Math.round(stepped * 1000) / 1000));
    };
    const paint = (n) => {
      const real = decode ? decode(n) : n;
      const shown = format ? format(real) : real;
      const text = unit ? `${shown} ${unit}` : String(shown);
      if (readout.textContent !== text) readout.textContent = text;
    };
    const set = (next) => {
      const n = snap(encode ? encode(next) : next);
      const str = String(n);
      if (input.value !== str) input.value = str;
      paint(n);
      return decode ? decode(n) : n;
    };
    set(value);
    input.addEventListener("input", () => {
      const n = snap(input.value);
      paint(n);
      onChange?.(decode ? decode(n) : n);
    });
    input.addEventListener("change", () => onSettle?.(decode ? decode(snap(input.value)) : snap(input.value)));
    // 方向键自己算：Chromium 对 range 的原生键盘步进在画布上会被更早的
    // capture 监听吞掉（实测按 ↑ 值纹丝不动），索性自己按 step 加减，
    // 顺带保证「一步就是一个步长」，不受浏览器实现影响。
    input.addEventListener("keydown", (event) => {
      const up = event.key === "ArrowUp" || event.key === "ArrowRight";
      const down = event.key === "ArrowDown" || event.key === "ArrowLeft";
      if (!up && !down) return;
      event.preventDefault();
      event.stopPropagation();
      const current = decode ? decode(snap(input.value)) : snap(input.value);
      if (nudge) {
        const real = set(nudge(current, up));
        onChange?.(real);
        onSettle?.(real);
        return;
      }
      const next = Math.min(max, Math.max(min, snap(input.value) + (up ? step : -step)));
      input.value = String(next);
      paint(next);
      const real = decode ? decode(next) : next;
      onChange?.(real);
      onSettle?.(real);
    });
    // 滑条自己吃掉指针事件：别让底下的画布顺手画上一笔。
    input.addEventListener("pointerdown", (event) => event.stopPropagation());
    wrap.append(text, input, readout);
    return { root: wrap, set };
  };

  const sizeBox = makeSlider({
    label: zh("Brush size"),
    min: 0,
    max: SIZE_SLIDER_MAX,
    step: 1,
    value: ed.size,
    width: 110,
    unit: "px",
    encode: sizeToSlider,
    decode: sliderToSize,
    nudge: (size, up) => steppedBrushSize(size, up, BRUSH_RANGE),
    title: zh("How wide the brush is, in picture pixels."),
    // 笔宽只影响笔尖圈和下一笔：拖滑条不该把整套遮罩重染一遍。
    onChange: (value) => { ed.size = clampBrushSize(value, BRUSH_RANGE); scheduleCursor(); },
    onSettle: () => scheduleCursor(),
  });
  const softBox = makeSlider({
    label: zh("Brush soft"),
    min: 0,
    max: 100,
    step: 5,
    value: ed.soft,
    width: 92,
    unit: "%",
    title: zh("How soft the brush edge is: 0 is hard, 100 fades from the middle."),
    onChange: (value) => { ed.soft = clampSoft(value); scheduleCursor(); },
    onSettle: () => scheduleCursor(),
  });
  // 叠加色有多实。画完随时能拖着看，存盘时带给节点，带色图按它混。
  const alphaBox = makeSlider({
    label: zh("Opacity"),
    min: 0,
    max: 100,
    step: 5,
    value: ed.alpha,
    width: 92,
    unit: "%",
    title: zh("How strong the colour overlay is. Also the strength the tinted output uses."),
    // 透明度只改变 ed.tinted 贴上来的 globalAlpha，轻刷一层即可，不必重染遮罩。
    onChange: (value) => {
      ed.alpha = Math.min(100, Math.max(0, Number(value) || 0));
      drawTint();
    },
    onSettle: () => drawTint(),
  });


  const swatches = document.createElement("div");
  swatches.className = "qgtools-mask-swatches";
  const dots = new Map();
  for (const name of TINT_ORDER) {
    const dot = document.createElement("button");
    dot.type = "button";
    dot.className = "qgtools-mask-swatch";
    dot.style.background = TINT_HEX[name];
    dot.title = TINT_TIP[name];
    dot.addEventListener("pointerdown", (event) => event.stopPropagation(), { signal });
    dot.addEventListener("click", () => {
      ed.tint = name;
      for (const [key, el] of dots) el.classList.toggle("on", key === name);
      // 洞是用「当前笔色」补的：换色要重算一次填充层，否则洞还挂着旧颜色。
      refreshFill();
      schedule();
    }, { signal });
    swatches.append(dot);
    dots.set(name, dot);
  }

  const cancel = button(zh("Cancel"));
  const saveBtn = button(zh("Save"), zh("Write the mask into a new file and use it."));
  saveBtn.classList.add("primary");
  cancel.addEventListener("click", () => controller.abort(), { signal });
  saveBtn.addEventListener("click", () => save(), { signal });

  // 底部只剩笔参数：笔宽 / 软度 / 透明度 / 颜色。保存与取消已经搬到标题行。
  foot.append(
    sizeBox.root,
    softBox.root,
    alphaBox.root,
    swatches,
  );
  // 保存靠左、取消靠右：跟标题行的阅读方向一致，也让「保存」不至于贴着窗口边缘。
  head.append(saveBtn, cancel);

  // DOM 写入守卫：平移 / 调笔宽的 pointermove 热路径每帧都可能走到这里，
  // 相同值反复写 textContent / input.value 会白花十几毫秒。
  const setOn = (el, on) => { if (el.classList.contains("on") !== on) el.classList.toggle("on", on); };
  const setDisabled = (el, disabled) => { if (el.disabled !== disabled) el.disabled = disabled; };
  const setText = (el, text) => { if (el.textContent !== text) el.textContent = text; };

  // 只刷新提示行：平移 / Alt 调笔宽时笔的参数在变，按钮状态没变，走这条轻量路径。
  function syncHint() {
    const cropping = ed.enableCrop && ed.tool === "crop";
    const [sizeWord, softWord] = brushWords(ed.size, ed.soft);
    const zoomWord = ed.zoom === 1 ? "" : ` · ${Math.round(ed.zoom * 100)}%`;
    const step = cropSnapStep();
    const multHint = !cropping ? "" : step > 1
      ? ` · ${zhPair(`Snap ${step}px`, `取整 ${step}px`)}`
      : ` · ${zhPair("No snapping", "不取整")}`;
    const text = cropping
      ? zhPair(
        "Drag to draw a crop box; drag 8 handles or inside to adjust. Shift squares it. Enter / double-click / switching tools applies, B returns to paint.",
        "拖出裁剪框，拖 8 个把手或框内微调；Shift 正方形，Enter / 双击 / 切换工具即应用，B 回画笔。",
      ) + multHint
      : ed.tool === "frame"
        ? zh("Drag out a rectangle and let go to fill it. Shift keeps it square. Right button or Ctrl erases a rectangle. Ctrl+Z undoes.")
        : ed.pointer
        ? `${sizeWord} · ${softWord}${zoomWord}\n${zh("Right button or Ctrl does the opposite tool. Alt + right drag resizes. Wheel zooms, Space or middle drag pans.")}`
        : zh("Drag to paint. [ and ] resize, Shift + [ ] soften. Alt + right drag adjusts. Ctrl+Z undoes. Wheel zooms, Space or middle drag pans.");
    setText(hint, text);
  }

  function syncTools() {
    const cropping = ed.enableCrop && ed.tool === "crop";
    setOn(toolPaint, ed.tool === "paint");
    setOn(toolErase, ed.tool === "erase");
    setOn(toolFrame, ed.tool === "frame");
    // 裁剪时不显示笔宽/软度/透明度/色板，只留裁框提示；底栏高度保留，避免切工具时 fit 变化。
    if (foot.classList.contains("qgtools-crop-foot") !== cropping) foot.classList.toggle("qgtools-crop-foot", cropping);
    syncCropCursor();
    if (ed.enableCrop) {
      setOn(toolCrop, cropping);
      setDisabled(applyCropBtn, ed.saving || !ed.picture || isFullCrop(ed.crop));
      setDisabled(restoreCropBtn, ed.saving || !ed.picture || (!ed.cropSnapshot && isFullCrop(ed.crop)));
      setDisabled(cropMultInput, ed.saving || !cropping);
    }
    setDisabled(undoBtn, !ed.strokes.length);
    setDisabled(redoBtn, !ed.undone.length);
    setDisabled(saveBtn, ed.saving || !ed.picture);
    setDisabled(cancel, ed.saving);
    setOn(holesBtn, ed.autoFill);
    for (const btn of modeButtons) setOn(btn, btn.dataset.mode === ed.mode);
    // 笔画、[ ] 键、Alt 拖拽都会改笔，滑条得跟着回到新位置。
    sizeBox.set(ed.size);
    softBox.set(ed.soft);
    alphaBox.set(ed.alpha);
    for (const [key, el] of dots) setOn(el, key === ed.tint);
    syncHint();
  }

  // ---- 指针与键盘 -----------------------------------------------------------

  view.addEventListener("pointerdown", (event) => {
    event.preventDefault();
    event.stopPropagation();
    if (ed.saving) return;
    // 中键，或按住空格：拖画面（跟孤海一样）。
    if (event.button === 1 || (event.button === 0 && ed.spaceDown)) {
      ed.panning = { x: event.clientX, y: event.clientY, px: ed.panX, py: ed.panY };
      view.setPointerCapture?.(event.pointerId);
      stage.classList.add("dragging");
      syncCropCursor();
      return;
    }
    if (brushAdjusts(event)) {
      const rect = stageRect();
      ed.adjust = startAdjust(event.clientX - rect.left, event.clientY - rect.top, { size: ed.size, soft: ed.soft }, BRUSH_RANGE);
      view.setPointerCapture?.(event.pointerId);
      syncCropCursor();
      return;
    }
    view.setPointerCapture?.(event.pointerId);
    if (ed.enableCrop && ed.tool === "crop") {
      beginCropDrag(event);
      return;
    }
    beginStroke(event);
  }, { signal });

  view.addEventListener("pointermove", (event) => {
    // 🔴 必须拦住冒泡：不拦的话每个移动事件都会漏到 ComfyUI 的画布上，
    // litegraph 会跟着做命中测试和重绘 —— 画的每一个 move 都让画布白忙一次，
    // 主线程被分走一块，笔迹就更跟不上手。pointerdown / pointerup / wheel
    // 本来就拦着，只有 move 和 leave 漏了（用户报「画笔跟不上」时查出来的）。
    event.stopPropagation();
    const rect = stageRect();
    // 浏览器会合并快速划动的 pointermove；取出原始采样，笔迹才跟得上笔尖，
    // 不会看起来慢半拍、像「偶尔漂一下」。
    const coalesced = typeof event.getCoalescedEvents === "function" ? (event.getCoalescedEvents() || []) : [];
    const last = coalesced.length ? coalesced[coalesced.length - 1] : event;
    ed.pointer = [last.clientX - rect.left, last.clientY - rect.top];
    // 悬停时也认 Ctrl / 右键：按住 Ctrl 笔尖圈就变红，不用等落笔才知道自己在擦。
    // pointermove 的 button 恒为 -1（没按键），所以这里只可能读到 ctrlKey。
    ed.flip = brushFlips(event);
    if (ed.panning) {
      ed.panX = ed.panning.px + (event.clientX - ed.panning.x);
      ed.panY = ed.panning.py + (event.clientY - ed.panning.y);
      applyZoom();
      syncHint();
      return;
    }
    if (ed.adjust) {
      // 笔宽是原图像素，拖的是屏幕像素：按当前 fit × zoom 折算，
      // 放大后拖同样距离不该变得迟钝、缩小后也不该一下飙到头。
      const perPixel = ed.fit?.scale ? 1 / (ed.fit.scale * ed.zoom) : 1;
      const next = moveAdjust(ed.adjust, ed.pointer[0], ed.pointer[1], perPixel);
      ed.adjust = next;
      ed.size = next.brush.size;
      ed.soft = next.brush.soft;
      sizeBox.set(next.brush.size);
      softBox.set(next.brush.soft);
      // 只是圈在变大变小，底下两层一个像素都没变。
      scheduleCursor();
      syncHint();
      return;
    }
    if (ed.cropDrag) {
      updateCropDrag(event);
      return;
    }
    if (ed.enableCrop && ed.tool === "crop") {
      const hover = cropHit(toPicture(event));
      if (hover !== ed.cropHover) {
        ed.cropHover = hover;
        syncCropCursor();
        scheduleCursor();
      }
      return;
    }
    // 画框时 ed.stroke 是空的（草稿存在 ed.draft），这里必须也调 extendTo，
    // 否则拖拽终点一直停在按下的那一刻，虚线框宽度 0 —— 用户看到的就是「画框没反馈」。
    if (ed.stroke || ed.draft) {
      let added = false;
      for (const sample of (coalesced.length ? coalesced : [event])) {
        if (extendTo(sample)) added = true;
      }
      if (added) flushStroke();
    } else scheduleCursor();
  }, { signal });

  const finish = (cancelled) => {
    if (ed.adjust) {
      ed.adjust = null;
      syncTools();
      return;
    }
    endStroke(cancelled);
  };
  const endPan = () => {
    if (!ed.panning) return false;
    ed.panning = null;
    stage.classList.remove("dragging");
    syncCropCursor();
    return true;
  };
  view.addEventListener("pointerup", (event) => {
    event.stopPropagation();
    if (endPan()) return;
    if (ed.cropDrag) {
      updateCropDrag(event);
      endCropDrag(false);
      return;
    }
    // 画框 / 画笔：抬笔这一次的位置也要算进去，快速一拖直接松手才不会短一截。
    if (ed.draft || ed.stroke) {
      if (extendTo(event)) flushStroke();
    }
    finish(false);
  }, { signal });
  view.addEventListener("pointercancel", () => {
    if (endPan()) return;
    if (ed.cropDrag) {
      endCropDrag(true);
      return;
    }
    finish(true);
  }, { signal });
  view.addEventListener("pointerleave", (event) => {
    event.stopPropagation();
    if (ed.stroke || ed.draft || ed.adjust || ed.panning || ed.cropDrag) return;
    ed.pointer = null;
    ed.flipKey = false;
    ed.cropHover = null;
    syncCropCursor();
    scheduleCursor();
    syncTools();
  }, { signal });
  // 双击选框直接应用裁剪，省去再点一次「应用裁剪」。
  view.addEventListener("dblclick", (event) => {
    if (!ed.enableCrop || ed.tool !== "crop" || ed.saving) return;
    event.preventDefault();
    event.stopPropagation();
    if (!isFullCrop(ed.crop)) applyCrop(ed.crop);
  }, { signal });
  // 滚轮缩放，以指针为锚点。放大到能抠细节，缩到能看全图。
  stage.addEventListener("wheel", (event) => {
    if (ed.saving) return;
    event.preventDefault();
    event.stopPropagation();
    zoomAt(event.clientX, event.clientY, event.deltaY < 0 ? 1.12 : 0.89);
  }, { passive: false, signal });

  view.addEventListener("contextmenu", (event) => {
    event.preventDefault();
    event.stopPropagation();
  }, { signal });

  const onKey = (event) => {
    const target = event.target;
    const inField = target instanceof HTMLElement
      && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName));
    // 倍数框等输入控件里打字不要被工具快捷键截走：输入科学计数法 e 会切擦除
    // 并触发自动应用裁剪，空格会被当平移，Ctrl+Z 也该留给输入框自己撤销。
    // Escape 关窗、Ctrl/Cmd+S 保存仍然全局有效。
    if (inField && event.key !== "Escape"
        && !((event.ctrlKey || event.metaKey) && event.key?.toLowerCase() === "s")) return;
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      controller.abort();
      return;
    }
    if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key?.toLowerCase() === "z") {
      event.preventDefault();
      event.stopPropagation();
      if (event.shiftKey) redo();
      else undo();
      return;
    }
    if ((event.ctrlKey || event.metaKey) && event.key?.toLowerCase() === "s") {
      event.preventDefault();
      event.stopPropagation();
      save();
      return;
    }
    if (event.code === "Space" || event.key === " ") {
      event.preventDefault();
      event.stopPropagation();
      if (!ed.spaceDown) {
        ed.spaceDown = true;
        stage.classList.add("panning");
      }
      return;
    }
    if (event.key?.toLowerCase() === "b" && !event.ctrlKey && !event.metaKey && !event.altKey) {
      setTool("paint");
      return;
    }
    if (event.key?.toLowerCase() === "e" && !event.ctrlKey && !event.metaKey && !event.altKey) {
      setTool("erase");
      return;
    }
    // 画框：M 跟孤海那边的选框一致，F 也认（Frame 的首字母）。
    if ((event.key?.toLowerCase() === "m" || event.key?.toLowerCase() === "f")
        && !event.ctrlKey && !event.metaKey && !event.altKey) {
      setTool("frame");
      return;
    }
    if (ed.enableCrop && event.key?.toLowerCase() === "c"
        && !event.ctrlKey && !event.metaKey && !event.altKey) {
      setTool("crop");
      return;
    }
    if (ed.enableCrop && event.key === "Enter" && ed.tool === "crop") {
      event.preventDefault();
      event.stopPropagation();
      applyCrop(ed.crop);
      return;
    }
    const change = brushKey(event);
    if (!change) return;
    event.preventDefault();
    event.stopPropagation();
    if (change.what === "size") ed.size = steppedBrushSize(ed.size, change.up, BRUSH_RANGE);
    else ed.soft = steppedSoft(ed.soft, change.up);
    sizeBox.set(ed.size);
    softBox.set(ed.soft);
    scheduleCursor();
    syncTools();
  };
  // 键盘挂在文档上：画布不会自己拿到焦点。用 capture 抢在 ComfyUI 前面，
  // 不然空格、Delete 这些会被画布吃掉。
  document.addEventListener("keydown", onKey, { signal, capture: true });
  document.addEventListener("keyup", (event) => {
    if (event.code !== "Space" && event.key !== " ") return;
    if (!ed.spaceDown) return;
    ed.spaceDown = false;
    stage.classList.remove("panning");
    syncTools();
  }, { signal, capture: true });
  // 按住空格切走窗口（Alt+Tab、点到别的窗口）松手，keyup 永远收不到 ——
  // 回来后左键拖就不画了，一直当平移，光标也还是抓手，再按一次空格才恢复。
  window.addEventListener("blur", () => {
    if (!ed.spaceDown && !ed.panning) return;
    ed.spaceDown = false;
    ed.panning = null;
    stage.classList.remove("panning");
    syncTools();
  }, { signal });


  const resizeObserver = new ResizeObserver(() => relayout());
  resizeObserver.observe(stage);
  signal.addEventListener("abort", () => resizeObserver.disconnect());

  signal.addEventListener("abort", () => {
    if (ed.frame) cancelAnimationFrame(ed.frame);
    modal.remove();
    if (ed.dirty) notifyQgChange();
  });

  // ---- 打开图片 ------------------------------------------------------------

  busy.hidden = false;
  busy.textContent = zh("Loading…");

  const loadImage = (url) =>
    new Promise((resolve) => {
      if (!url) {
        resolve(null);
        return;
      }
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = url;
    });

  const picture = new Image();
  picture.onload = async () => {
    ed.picture = picture;
    ed.width = picture.naturalWidth;
    ed.height = picture.naturalHeight;
    // 遮罩位图：长边压到 PREVIEW_SIDE，笔画坐标仍是原图像素。
    ed.maskScale = Math.min(1, PREVIEW_SIDE / Math.max(ed.width, ed.height));
    // 🔴 笔宽固定 50px，不随图片尺寸变。以前按长边/24×2 算，
    // 大图一打开就是 284px，用户每次都得先把它拖小，很烦。
    ed.size = DEFAULT_BRUSH_SIZE;
    sizeBox.set(ed.size);
    softBox.set(ed.soft);
    // 遮罩从哪来：存盘的成品把遮罩放在 alpha 里，画面那张是不透明的，所以
    // 二次编辑要单独读它；普通图片（比如官方遮罩编辑器存的图）自带的 alpha
    // 就是现成的遮罩，直接铺上接着改。
    const carried = maskUrl ? await loadImage(maskUrl) : picture;
    const maskW = Math.max(1, Math.round(ed.width * ed.maskScale));
    const maskH = Math.max(1, Math.round(ed.height * ed.maskScale));
    ed.maskW = maskW;
    ed.maskH = maskH;
    const probe = sized(document.createElement("canvas"), maskW, maskH);
    probe.clearRect(0, 0, maskW, maskH);
    probe.drawImage(carried ?? picture, 0, 0, maskW, maskH);
    const data = probe.getImageData(0, 0, maskW, maskH);
    let hasAlpha = false;
    // 只翻 alpha，RGB 留着 —— 成品里那层颜色要靠它拆回各色层。
    for (let index = 3; index < data.data.length; index += 4) {
      const alpha = data.data[index];
      if (alpha < 255) hasAlpha = true;
      data.data[index] = 255 - alpha;
    }
    // 🔴 成品那张的遮罩区是**全透明**的（alpha = 255 - 遮罩），浏览器把透明像素的
    // RGB 一律清零 —— 读回来遮罩区就是 (0,0,0)，反解颜色只能落到灰。
    // 所以存盘时另外留了一份不透明的「带色画面」（qg-view），这里把 RGB 抄回来。
    // 老存档没有这份，退化成原来的行为（颜色会偏，但形状和遮罩都对）。
    let viewMissing = false;
    if (maskUrl && viewUrl) {
      const view = await loadImage(viewUrl);
      if (view) {
        const viewCtx = sized(document.createElement("canvas"), maskW, maskH);
        viewCtx.drawImage(view, 0, 0, maskW, maskH);
        const vd = viewCtx.getImageData(0, 0, maskW, maskH).data;
        for (let index = 0; index < data.data.length; index += 4) {
          data.data[index] = vd[index];
          data.data[index + 1] = vd[index + 1];
          data.data[index + 2] = vd[index + 2];
        }
      } else {
        viewMissing = true;
      }
    }
    ed.base = hasAlpha ? data : null;
    ed.baseLayers.clear();
    if (ed.base) {
      if (maskUrl) {
        // 🔴 sized() 返回的是 2d context，不是 canvas —— 名字骗人，别直接 .getContext。
        const cleanCtx = sized(document.createElement("canvas"), maskW, maskH);
        cleanCtx.drawImage(picture, 0, 0, maskW, maskH);
        loadBaseColours(data, cleanCtx.getImageData(0, 0, maskW, maskH), ed.alpha / 100);
      }
      // 没有成品（普通图自带 alpha，比如官方遮罩编辑器存的）：RGB 是原图，
      // 拆不出颜色，就整块铺当前笔色。
      else baseFallbackColour();
    }
    if (viewMissing) {
      console.warn("[QG-tools] 遮罩编辑器：缺少 qg-view 副本，颜色只能按混合色猜，可能偏灰");
    }
    rebuild();
    // 旧工作流里保存的 crop widget 带进来：直接应用为初始画布，
    // 快照留着让「恢复整图」能回到完整图片。
    if (ed.enableCrop && Array.isArray(initialCrop) && initialCrop.length === 4
        && initialCrop.every((v) => Number.isFinite(Number(v)))) {
      const initial = initialCrop.map(Number);
      if (!isFullCrop(initial)) applyCrop(initial);
    }
    ed.fit = fitRect(stage.clientWidth, stage.clientHeight, ed.width, ed.height);
    // 换了一张图：底图必须重画（脏标记此时可能已经是 false）。
    baseDirty = true;
    busy.hidden = true;
    schedule();
    syncTools();
  };
  picture.onerror = () => {
    busy.hidden = false;
    busy.textContent = zh("Could not load this image.");
  };
  picture.src = imageUrl;

  // 关掉编辑器时把挂着的填洞定时器一起撤掉：它跑起来要在 2048 的遮罩上
  // 灌一遍水，编辑器都没了还去算一次纯属白烧主线程。
  return () => {
    controller.abort();
    if (fillTimer) {
      clearTimeout(fillTimer);
      fillTimer = 0;
    }
  };
}
