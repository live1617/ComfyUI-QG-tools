// 图像对比 · 橡皮擦舞台（QG-tools 自写实现）：画布、画笔和工具行。
//
// 一张图压在另一张上，画笔把上面那张擦掉一块。节点存的是笔画，这个文件负责
// 把它们画出来：一张遮罩画布记着被擦掉的地方，视图把底下那张画出来，再把
// 「上面那张减去遮罩」盖上去。保存时把笔画发给服务端，由它按原图尺寸拼图。

import { api } from "/scripts/api.js";
import { BRAND, notifyQgChange, showToast } from "./index.mjs?v=202612252314";
import { brushAdjusts, brushFlips, brushKey, brushWords, toolKey } from "./brush.mjs?v=202612252314";
import { keepKeyInField } from "./canvas_passthrough.mjs?v=202612252314";
import { makeScrubInput } from "./scrub_input.mjs?v=202612252314";
import { makeSlideSwitch } from "./slide_switch.mjs?v=202612252314";
import { zhPair } from "./zh.mjs?v=202612252314";
import { extendStroke } from "./compare_erase.mjs?v=202612252314";
import { diffOverlay } from "./compare.mjs?v=202612252314";
import {
  CHECKER,
  ERASE_OUTSIDE,
  ERASE_SIZE,
  ERASE_SOFT_DEFAULT,
  SAVE_NAME,
  SAVE_NAME_MAX,
  brushCore,
  brushSigma,
  clampSize,
  clampSoft,
  defaultBrushSize,
  fitRect,
  makeStroke,
  moveAdjust,
  nameHint,
  normalizeTop,
  previewScale,
  readPaint,
  saveRequest,
  savedMessage,
  startAdjust,
  steppedSize,
  steppedSoft,
  strokeFits,
  typedName,
} from "./compare_erase.mjs?v=202612252314";

export const ERASE_BAR_HEIGHT = 24;
export const SAVE_ROW_HEIGHT = 28;

// 随工作流保存的属性：笔迹、手动调过的笔、上面那张、是否带图层、名字，以及
// 擦除工具行的差异开关。
const PROP = {
  paint: "qg_compare_paint",
  size: "qg_compare_brush",
  soft: "qg_compare_soft",
  top: "qg_compare_top",
  layers: "qg_compare_layers",
  name: "qg_compare_name",
  diff: "qg_compare_erase_diff",
};
const DIFF_SIDE = 2048;

const SAVE_ICON = '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true">'
  + '<path d="M2.5 2.5h8.4l2.6 2.6v8.4h-11z"/><path d="M5.2 2.7v3.3h4.6V2.7"/><path d="M4.9 13.3V9.6h6.2v3.7"/></svg>';
const COPY_ICON = '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true">'
  + '<rect x="5.5" y="5.5" width="8" height="8" rx="1.5"/><path d="M10.5 5.5v-2a1 1 0 0 0-1-1h-6a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2"/></svg>';
const SAVE_ROUTE = "/qg/compare/save";
const ALIGN_ROUTE = "/qg/compare/align";

// 服务端报错只回 code + 参数，句子在这里出。英文那份与后端 MESSAGES 一一对应，
// 键不齐就会退回英文原文（不崩，但中文界面会冒英文）。
const FIELD_TEXT = {
  stroke_x: ["the stroke's x coordinate", "笔画上的横坐标"],
  stroke_y: ["the stroke's y coordinate", "笔画上的纵坐标"],
  stroke_mode: ["the stroke's kind", "笔画的种类"],
  brush_width: ["the brush width", "笔宽"],
  softness: ["the softness", "软度"],
};

const SERVER_TEXT = {
  number: (params) => {
    const field = FIELD_TEXT[params?.field] ?? [String(params?.field ?? ""), String(params?.field ?? "")];
    return zhPair(
      `Image Compare: ${field[0]} must be a number.`,
      `图像对比：${field[1]} 必须是一个数。`);
  },
  strokes_not_list: () => zhPair("Image Compare: the strokes must be a list.", "图像对比：笔画必须是一个列表。"),
  too_many_strokes: (params) => zhPair(
    `Image Compare: at most ${params?.max} strokes in one mix.`,
    `图像对比：一次最多 ${params?.max} 笔。`),
  stroke_not_object: () => zhPair("Image Compare: a stroke must be an object.", "图像对比：每一笔必须是一个对象。"),
  stroke_path_missing: () => zhPair(
    "Image Compare: a stroke needs a path of x, y pairs.",
    "图像对比：每一笔要有一条 x、y 成对的路径。"),
  too_many_points_in_stroke: (params) => zhPair(
    `Image Compare: at most ${params?.max} points in one stroke.`,
    `图像对比：一笔最多 ${params?.max} 个点。`),
  too_many_points: (params) => zhPair(
    `Image Compare: at most ${params?.max} points in one mix.`,
    `图像对比：一次最多 ${params?.max} 个点。`),
  top_not_ab: () => zhPair(
    "Image Compare: the top picture is either A or B.",
    "图像对比：上面那张只能是 A 或 B。"),
  pictures_too_large: (params) => zhPair(
    `Image Compare: a mix is limited to ${params?.max} pixels on the long side.`,
    `图像对比：能混合的图最长边不超过 ${params?.max} 像素。`),
  pictures_gone: () => zhPair(
    "The two pictures are no longer on the server. Run the workflow again, then save.",
    "那两张图在服务器上已经没了。重新运行一次工作流，然后再保存。"),
  align_gone: () => zhPair(
    "The two pictures are no longer on the server. Run the workflow again, then align.",
    "那两张图在服务器上已经没了。重新运行一次工作流，然后再对齐。"),
  align_failed: () => zhPair(
    "Align could not line the pictures up. They may differ too much, or have too little detail to measure.",
    "对齐没能把两张图对上。它们可能差得太多，或者细节太少量不出来。"),
  align_settled: () => zhPair("B already lines up with A.", "B 本来就对齐着 A。"),
  align_moved: (params) => zhPair(
    `B is now lined up with A. They were up to ${params?.pixels} pixels apart.`,
    `B 已经对齐到 A。原来最多差 ${params?.pixels} 像素。`),
  save_name: (params) => zhPair(
    `Image Compare: a file name takes letters, digits, spaces, dots, dashes and underscores, `
      + `up to ${params?.max} of them. It goes into the output folder; a folder cannot be part of it.`,
    `图像对比：文件名只能用字母、数字、空格、点、横线和下划线，最多 ${params?.max} 个字符。`
      + `文件写进 output 目录，名字里不能带目录。`),
  preview_outside_temp: () => zhPair(
    "Image Compare: the preview is not in ComfyUI's temp folder. Run the workflow again.",
    "图像对比：预览图不在 ComfyUI 的 temp 目录里。重新运行一次工作流。"),
  save_outside_output: () => zhPair(
    "Image Compare: the save has to stay inside ComfyUI's output folder.",
    "图像对比：保存目标必须留在 ComfyUI 的 output 目录里。"),
  bad_request: () => zhPair("Image Compare: the request could not be read.", "图像对比：请求读不出来。"),
  save_failed: () => zhPair(
    "The mix could not be saved. ComfyUI's console has the reason.",
    "混合图没能保存，ComfyUI 的控制台里有原因。"),
  align_failed_unexpected: () => zhPair(
    "The alignment could not be made. ComfyUI's console has the reason.",
    "对齐没能做出来，ComfyUI 的控制台里有原因。"),
};

// 认 code 就用自己的句子，不认识就退回服务端原文。
function serverText(code, params, raw, fallback) {
  const build = SERVER_TEXT[code];
  return build ? build(params ?? {}) : (raw || fallback);
}

const UNDO_KEPT = 60;
const VIEW_SIDE = 2600;
const RUB_TINT = BRAND;
const RUB_RING = "#78fff0";
const BACK_TINT = "#ff9678";
const BACK_RING = "#ffb49c";
const TINT_AIMING = 0.4;
const TINT_SETTING = 0.62;
const CAN_FILTER = typeof CanvasRenderingContext2D !== "undefined" && "filter" in CanvasRenderingContext2D.prototype;

export const ERASE_CSS = `
.qgtools-compare-erasebar{display:none;box-sizing:border-box;flex-wrap:wrap;align-items:center;gap:4px 6px;flex:none;min-height:${ERASE_BAR_HEIGHT}px;}
.qgtools-compare-root.is-erasing .qgtools-compare-erasebar{display:flex;}
.qgtools-compare-erasebar .qgtools-scrub{flex:none;}
.qgtools-compare-field{display:flex;align-items:center;gap:4px;flex:none;}
.qgtools-compare-label{flex:none;color:#9fb6b4;font-size:10px;line-height:22px;white-space:nowrap;user-select:none;}
.qgtools-compare-steps{display:flex;align-items:center;gap:6px;flex:none;margin-left:auto;}
.qgtools-compare-saverow{display:none;box-sizing:border-box;flex-wrap:wrap;align-items:center;gap:4px 8px;flex:none;min-height:${SAVE_ROW_HEIGHT}px;}
.qgtools-compare-root.is-erasing .qgtools-compare-saverow{display:flex;}
.qgtools-compare-saveend{display:flex;flex-wrap:wrap;justify-content:flex-end;align-items:center;gap:4px 8px;flex:none;max-width:100%;margin-left:auto;}
.qgtools-compare-stage.is-erasing{min-height:32px;}
.qgtools-compare-name{flex:1 1 110px;min-width:0;display:flex;align-items:center;gap:4px;}
.qgtools-compare-name input{box-sizing:border-box;flex:1 1 auto;min-width:40px;width:40px;height:24px;padding:0 7px;border:1px solid #3a4047;border-radius:5px;background:#0f1516;color:#d8eeee;font:11px/22px -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;outline:none;}
.qgtools-compare-name input:focus{border-color:${BRAND};}
.qgtools-compare-name input:disabled{color:#7f9896;border-style:dashed;}
.qgtools-compare-name input::placeholder{color:#5f7674;}
.qgtools-compare-savebtn{box-sizing:border-box;flex:none;display:inline-flex;align-items:center;gap:6px;height:${SAVE_ROW_HEIGHT}px;padding:0 14px 0 11px;border:1px solid ${BRAND};border-radius:6px;background:${BRAND};color:#04201d;font:700 11px/1 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;letter-spacing:.04em;cursor:pointer;box-shadow:0 0 9px rgba(0,180,170,.32);}
.qgtools-compare-savebtn:hover{background:#19cdc2;border-color:#19cdc2;}
.qgtools-compare-savebtn:disabled{background:#16302e;border-color:#23504c;color:#5f8a86;box-shadow:none;cursor:default;}
.qgtools-compare-copybtn{box-sizing:border-box;flex:none;display:inline-flex;align-items:center;gap:6px;height:${SAVE_ROW_HEIGHT}px;padding:0 12px 0 10px;border:1px solid rgba(0,180,170,.7);border-radius:6px;background:transparent;color:#7fe6dd;font:700 11px/1 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;letter-spacing:.04em;cursor:pointer;}
.qgtools-compare-copybtn:hover{background:rgba(0,180,170,.14);border-color:${BRAND};color:#b6fff8;}
.qgtools-compare-copybtn:disabled{border-color:#23504c;color:#5f8a86;background:transparent;cursor:default;}
.qgtools-compare-tool{box-sizing:border-box;height:22px;min-width:24px;padding:0 6px;border:1px solid rgba(0,180,170,.52);border-radius:4px;background:rgba(0,0,0,.66);color:#c8dddd;font:700 9px/20px "Segoe UI",sans-serif;cursor:pointer;}
.qgtools-compare-tool:hover{border-color:${BRAND};color:#fff;background:rgba(0,79,75,.78);}
.qgtools-compare-tool.active{border-color:${BRAND};background:${BRAND};color:#04201d;}
.qgtools-compare-tool:disabled{opacity:.42;cursor:default;pointer-events:none;}
.qgtools-compare-erase{position:absolute;inset:0;width:100%;height:100%;display:none;cursor:crosshair;touch-action:none;}
.qgtools-compare-stage.is-erasing:not(.is-empty) .qgtools-compare-erase{display:block;}
.qgtools-compare-stage.is-erasing img,.qgtools-compare-stage.is-erasing .qgtools-compare-seam,.qgtools-compare-stage.is-erasing .qgtools-compare-identity{display:none;}
`;

// 尺寸变了才重建画布，返回它的 2D 上下文。
function context(canvas, width, height) {
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  return canvas.getContext("2d");
}

// 把一笔刷到遮罩上。scale 是一个遮罩像素对应几个图上像素；擦掉往上加，画回往下减。
function paintStroke(ctx, stroke, scale) {
  const soft = stroke.s / 100;
  const core = Math.max(0.01, brushCore(stroke.d, soft) * scale);
  const sigma = brushSigma(stroke.d, soft) * scale;
  const path = stroke.p;
  let shift = 0;
  ctx.save();
  ctx.globalCompositeOperation = stroke.o ? "source-over" : "destination-out";
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.lineWidth = core * 2;
  ctx.strokeStyle = "#000";
  ctx.fillStyle = "#000";
  if (sigma >= 0.25) {
    if (CAN_FILTER) {
      ctx.filter = `blur(${sigma.toFixed(3)}px)`;
    } else {
      shift = Math.ceil(ctx.canvas.width + 2 * (ERASE_OUTSIDE * scale + core + 3 * sigma) + 16);
      ctx.shadowColor = "#000";
      ctx.shadowBlur = sigma * 2;
      ctx.shadowOffsetX = shift;
    }
  }
  ctx.beginPath();
  if (path.length === 2) {
    ctx.arc(path[0] * scale - shift, path[1] * scale, core, 0, Math.PI * 2);
    ctx.fill();
  } else {
    ctx.moveTo(path[0] * scale - shift, path[1] * scale);
    for (let i = 2; i < path.length; i += 2) ctx.lineTo(path[i] * scale - shift, path[i + 1] * scale);
    ctx.stroke();
  }
  ctx.restore();
}

// 指针外面那支笔的染色圆片，按 笔宽|软度|缩放|颜色 缓存。
function dabImage(er, size, soft, scale, colour) {
  const key = `${size}|${soft}|${scale.toFixed(5)}|${colour}`;
  const reach = Math.ceil((brushCore(size, soft / 100) + 3 * brushSigma(size, soft / 100)) * scale) + 2;
  if (reach * 2 > 4096) return null;
  if (er.dabKey !== key) {
    const ctx = context(er.dab, reach * 2, reach * 2);
    ctx.clearRect(0, 0, reach * 2, reach * 2);
    paintStroke(ctx, { o: 1, d: size, s: soft, p: [reach / scale, reach / scale] }, scale);
    ctx.globalCompositeOperation = "source-in";
    ctx.fillStyle = colour;
    ctx.fillRect(0, 0, reach * 2, reach * 2);
    ctx.globalCompositeOperation = "source-over";
    er.dabKey = key;
  }
  return { canvas: er.dab, reach };
}

const topSide = (er) => normalizeTop(er.node.properties?.[PROP.top]);
const brushWidth = (er) => {
  const stored = Number(er.node.properties?.[PROP.size]);
  return Number.isFinite(stored) && stored > 0 ? clampSize(stored) : defaultBrushSize(er.width, er.height);
};
const brushSoft = (er) => {
  const stored = er.node.properties?.[PROP.soft];
  return stored == null ? ERASE_SOFT_DEFAULT : clampSoft(stored);
};
function putProp(er, name, value) {
  er.node.properties ??= {};
  er.node.properties[name] = value;
}

// 把留着的每一笔重画成遮罩。
function rebuildMask(er) {
  const scale = er.maskScale = previewScale(er.width, er.height);
  const ctx = context(er.mask, Math.max(1, Math.round(er.width * scale)), Math.max(1, Math.round(er.height * scale)));
  ctx.clearRect(0, 0, er.mask.width, er.mask.height);
  for (const stroke of er.strokes) paintStroke(ctx, stroke, scale);
}

// A、B 不一样的地方做成一层青色：一对图只算一次，笔迹动时只拿遮罩抠掉擦过的。
function diffLayer(er) {
  if (er.diffFor === er.picturesVersion) return er.diff;
  const scale = Math.min(1, DIFF_SIDE / Math.max(er.width, er.height));
  const w = Math.max(1, Math.round(er.width * scale));
  const h = Math.max(1, Math.round(er.height * scale));
  const read = (image) => {
    const ctx = context(er.diffRead, w, h);
    ctx.drawImage(image, 0, 0, w, h);
    return ctx.getImageData(0, 0, w, h).data;
  };
  const pixels = diffOverlay(read(er.imageA), read(er.imageB));
  context(er.diff, w, h).putImageData(new ImageData(pixels, w, h), 0, 0);
  er.diffFor = er.picturesVersion;
  return er.diff;
}

function requestDraw(er) {
  if (er.frame || !er.active) return;
  er.frame = requestAnimationFrame(() => render(er));
}

// 视图像素跟着屏幕尺寸走，放大也清楚，但不超过上限。
function sizeCanvas(er) {
  const rect = er.canvas.getBoundingClientRect();
  const ratio = window.devicePixelRatio || 1;
  let w = Math.max(rect.width, er.canvas.clientWidth) * ratio;
  let h = Math.max(rect.height, er.canvas.clientHeight) * ratio;
  const over = Math.max(w, h) / VIEW_SIDE;
  if (over > 1) { w /= over; h /= over; }
  w = Math.max(1, Math.round(w));
  h = Math.max(1, Math.round(h));
  if (Math.abs(er.canvas.width - w) > 2 || Math.abs(er.canvas.height - h) > 2) {
    er.canvas.width = w;
    er.canvas.height = h;
  }
}

function drawChecker(er, ctx, fit) {
  const side = Math.max(2, Math.round(CHECKER.side * er.canvas.width / Math.max(1, er.canvas.clientWidth)));
  if (er.checker?.side !== side) {
    const tile = document.createElement("canvas");
    const tc = context(tile, side * 2, side * 2);
    tc.fillStyle = CHECKER.dark;
    tc.fillRect(0, 0, side * 2, side * 2);
    tc.fillStyle = CHECKER.light;
    tc.fillRect(0, 0, side, side);
    tc.fillRect(side, side, side, side);
    er.checker = { side, pattern: ctx.createPattern(tile, "repeat") };
  }
  er.checker.pattern.setTransform?.(new DOMMatrix([1, 0, 0, 1, fit.left, fit.top]));
  ctx.fillStyle = er.checker.pattern;
  ctx.fillRect(fit.left, fit.top, fit.width, fit.height);
}

function render(er) {
  er.frame = 0;
  if (!er.active || !er.refs) return;
  sizeCanvas(er);
  const { canvas } = er;
  const ctx = canvas.getContext("2d");
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  const box = fitRect(canvas.width, canvas.height, er.width, er.height);
  const w = Math.max(1, Math.round(box.width));
  const h = Math.max(1, Math.round(box.height));
  const fit = er.fit = { left: Math.round(box.left), top: Math.round(box.top), width: w, height: h, scale: w / er.width };
  const [top, under] = topSide(er) === "B" ? [er.imageB, er.imageA] : [er.imageA, er.imageB];

  let mask = er.mask;
  if (er.stroke) {
    const live = context(er.live, w, h);
    live.globalCompositeOperation = "copy";
    live.drawImage(er.mask, 0, 0, w, h);
    paintStroke(live, { o: er.stroke.back ? 0 : 1, d: er.stroke.size, s: er.stroke.soft, p: er.stroke.points.flat() }, fit.scale);
    mask = er.live;
  }
  const cut = context(er.cut, w, h);
  cut.globalCompositeOperation = "copy";
  cut.drawImage(top, 0, 0, w, h);
  cut.globalCompositeOperation = "destination-out";
  cut.drawImage(mask, 0, 0, w, h);
  if (er.refs.a?.alpha || er.refs.b?.alpha) drawChecker(er, ctx, fit);
  ctx.drawImage(under, fit.left, fit.top, w, h);
  ctx.drawImage(er.cut, fit.left, fit.top);

  if (er.node.properties?.[PROP.diff] === true) {
    const glow = context(er.glow, w, h);
    glow.globalCompositeOperation = "copy";
    glow.drawImage(diffLayer(er), 0, 0, w, h);
    glow.globalCompositeOperation = "destination-out";
    glow.drawImage(mask, 0, 0, w, h);
    ctx.drawImage(er.glow, fit.left, fit.top);
  }

  // 指针外面的笔圈：淡染一层形状 + 一个实际大小的圈；正在画时只留圈。
  const setting = er.adjust;
  const at = setting ? setting.anchor : er.pointer;
  if (at) {
    const size = er.stroke?.size ?? brushWidth(er);
    const soft = er.stroke?.soft ?? brushSoft(er);
    const back = !setting && (er.stroke ? er.stroke.back : er.back !== Boolean(er.flipKey));
    const x = fit.left + at[0] * fit.scale;
    const y = fit.top + at[1] * fit.scale;
    const line = Math.max(1, canvas.width / Math.max(1, canvas.getBoundingClientRect().width));
    const dab = er.stroke ? null : dabImage(er, size, soft, fit.scale, back ? BACK_TINT : RUB_TINT);
    if (dab) {
      ctx.globalAlpha = setting ? TINT_SETTING : TINT_AIMING;
      ctx.drawImage(dab.canvas, Math.round(x - dab.reach), Math.round(y - dab.reach));
      ctx.globalAlpha = 1;
    }
    ctx.beginPath();
    ctx.arc(x, y, Math.max(1.5, (size / 2) * fit.scale), 0, Math.PI * 2);
    ctx.lineWidth = 3 * line;
    ctx.strokeStyle = "rgba(0,0,0,.55)";
    ctx.stroke();
    ctx.lineWidth = 1.3 * line;
    ctx.strokeStyle = back ? BACK_RING : RUB_RING;
    ctx.stroke();
    if (setting) {
      const core = brushCore(size, soft / 100) * fit.scale;
      if (core >= 2) {
        ctx.beginPath();
        ctx.arc(x, y, core, 0, Math.PI * 2);
        ctx.setLineDash([4 * line, 4 * line]);
        ctx.lineWidth = 1.2 * line;
        ctx.strokeStyle = "rgba(255,255,255,.85)";
        ctx.stroke();
        ctx.setLineDash([]);
      }
      const axis = setting.drag.axis;
      const words = brushWords(size, soft);
      const parts = [[words[0], axis !== "soft"], [words[1], axis !== "size"]];
      ctx.font = `600 ${Math.round(11 * line)}px -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif`;
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      const gap = 10 * line;
      const widths = parts.map(([text]) => ctx.measureText(text).width);
      const bw = widths[0] + widths[1] + gap + 14 * line;
      const bh = 18 * line;
      const rim = Math.max(1.5, (size / 2) * fit.scale);
      const below = y + rim + 8 * line + bh <= canvas.height;
      const top = Math.max(2 * line, below ? y + rim + 8 * line : y - bh / 2);
      const left = Math.min(canvas.width - bw - 2 * line, Math.max(2 * line, x - bw / 2));
      ctx.fillStyle = "rgba(0,0,0,.74)";
      ctx.beginPath();
      if (ctx.roundRect) ctx.roundRect(left, top, bw, bh, 4 * line);
      else ctx.rect(left, top, bw, bh);
      ctx.fill();
      let tx = left + 7 * line;
      parts.forEach(([text, lit], i) => {
        ctx.fillStyle = lit ? "#eafffd" : "#7f9896";
        ctx.fillText(text, tx, top + bh / 2 + line * 0.5);
        tx += widths[i] + gap;
      });
    }
  }
}

// 指针在图上的位置（图上像素）。
function pointOf(er, event) {
  const rect = er.canvas.getBoundingClientRect();
  const fit = er.fit;
  if (!(rect.width > 0) || !(rect.height > 0) || !(fit?.scale > 0)) return null;
  const x = ((event.clientX - rect.left) / rect.width) * er.canvas.width;
  const y = ((event.clientY - rect.top) / rect.height) * er.canvas.height;
  return [(x - fit.left) / fit.scale, (y - fit.top) / fit.scale];
}

const nameIsWired = (er) => er.node.inputs?.some((i) => i?.name === "filename" && i.link != null) ?? false;

function syncTools(er) {
  const ready = Boolean(er.refs);
  const top = topSide(er);
  const other = top === "A" ? "B" : "A";
  er.kindSwitch.set(er.back !== Boolean(er.flipKey) ? "restore" : "erase");
  er.kindSwitch.describe("erase", { title: zhPair(`The brush rubs ${top} away, so ${other} shows through. Holding Ctrl, or the right mouse button, paints it back instead.`, `画笔把 ${top} 擦掉，露出 ${other}。按住 Ctrl，或按鼠标右键，改成画回来。`) });
  er.kindSwitch.describe("restore", { title: zhPair(`The brush paints ${top} back. Holding Ctrl, or the right mouse button, rubs it away instead.`, `画笔把 ${top} 画回来。按住 Ctrl，或按鼠标右键，改成擦掉。`) });
  er.topSwitch.set(top);
  er.diffSwitch?.set(er.node.properties?.[PROP.diff] === true ? "on" : "off");
  const layers = er.node.properties?.[PROP.layers] === true;
  er.layersSwitch.set(layers ? "on" : "off");
  const aligned = Boolean(er.refs?.aligned);
  er.alignButton.disabled = !ready || er.aligning;
  er.alignButton.textContent = er.aligning ? zhPair("ALIGNING", "对齐中") : zhPair("ALIGN", "对齐");
  er.alignButton.classList.toggle("active", aligned);
  er.alignButton.title = !ready
    ? zhPair("Run the workflow first: Align needs the two pictures.", "先运行一次工作流：对齐需要那两张图。")
    : aligned
      ? zhPair("B is lined up with A. Click to go back to B as it came.", "B 已经对齐到 A 了。再点一下回到 B 原来的样子。")
      : zhPair("Align: lines B up with A when the model moved or zoomed the picture a little. Click again to undo.", "对齐：模型把图画得偏了一点或放大了一点时，把 B 对齐到 A。再点一下撤销。");
  er.undoButton.disabled = !er.history.length && !er.strokes.length;
  er.clearButton.disabled = !er.strokes.length;
  er.saveButton.disabled = !ready || er.saving;
  er.saveLabel.textContent = er.saving ? zhPair("Saving", "保存中") : zhPair("Save", "保存");
  er.copyButton.disabled = !ready || er.copying;
  er.copyLabel.textContent = er.copying ? zhPair("Copying", "复制中") : zhPair("Copy", "复制");
  er.copyButton.title = ready
    ? zhPair("Copy this mix to the clipboard at full size, to paste into an editor or a chat. Nothing is saved.", "把这张混合图按原尺寸复制到剪贴板，可以直接粘进编辑器或聊天窗。不会存文件。")
    : zhPair("Run the workflow first: Copy needs the two pictures.", "先运行一次工作流：复制需要那两张图。");
  const wired = nameIsWired(er);
  const typed = String(er.node.properties?.[PROP.name] ?? "");
  er.nameInput.disabled = wired;
  if (wired) er.nameInput.value = er.refs?.name || "";
  else if (document.activeElement !== er.nameInput) er.nameInput.value = typed;
  er.nameInput.placeholder = wired ? zhPair("from the filename input", "来自 filename 输入") : SAVE_NAME;
  const hint = nameHint(wired ? er.refs?.name : typed, layers);
  er.nameInput.title = wired
    ? zhPair(`The filename input names the files: ${hint}. They go to ComfyUI's output folder.`, `文件名由 filename 输入决定：${hint}。它们写进 ComfyUI 的 output 目录。`)
    : zhPair(`What the saved files are called. Save writes ${hint} to ComfyUI's output folder, and the number counts up. Letters, digits, spaces, dots, dashes and underscores.`, `保存的文件叫什么。保存会把 ${hint} 写进 ComfyUI 的 output 目录，编号会往后数。可用字母、数字、空格、点、横线和下划线。`);
  er.saveButton.title = ready
    ? zhPair(`Save this mix to ComfyUI's output folder as ${hint}. Nothing is run again.`, `把这张混合图存进 ComfyUI 的 output 目录，文件名 ${hint}。不会重新运行。`)
    : zhPair("Run the workflow first: Save needs the two pictures.", "先运行一次工作流：保存需要那两张图。");
}

// 笔画跟着节点存，切标签页或 ComfyUI 撤销时还找得回来。
function persistPaint(er) {
  putProp(er, PROP.paint, { w: er.width, h: er.height, strokes: er.strokes });
  notifyQgChange();
}
function commitStrokes(er, strokes) {
  er.history.push(er.strokes);
  if (er.history.length > UNDO_KEPT) er.history.shift();
  er.strokes = strokes;
  persistPaint(er);
  syncTools(er);
}
function finishStroke(er, event, cancelled) {
  const stroke = er.stroke;
  if (!stroke || (event && event.pointerId !== stroke.id)) return;
  er.stroke = null;
  try { er.canvas.releasePointerCapture?.(stroke.id); } catch { /* 已经松开 */ }
  if (!cancelled) {
    const made = makeStroke(stroke.points, { erase: !stroke.back, size: stroke.size, soft: stroke.soft }, er.width, er.height);
    if (made && strokeFits(er.strokes, made)) {
      commitStrokes(er, [...er.strokes, made]);
      paintStroke(er.mask.getContext("2d"), made, er.maskScale);
    } else if (made) {
      showToast({ severity: "warn", detail: zhPair("This mix holds as much paint as it can. Save it, or press Clear to start again.", "这张混合图能装下的笔迹已经到顶了。先保存，或者按「清空」重来。") });
    }
  }
  requestDraw(er);
}
function setSize(er, size) {
  const next = clampSize(size);
  if (er.node.properties?.[PROP.size] === next) return;
  putProp(er, PROP.size, next);
  er.sizeBox.set(next);
  requestDraw(er);
}
function setSoft(er, soft) {
  const next = clampSoft(soft);
  if (er.node.properties?.[PROP.soft] === next) return;
  putProp(er, PROP.soft, next);
  er.softBox.set(next);
  requestDraw(er);
}
function finishAdjust(er, event, cancelled) {
  const adjust = er.adjust;
  if (!adjust || (event && event.pointerId !== adjust.id)) return;
  er.adjust = null;
  try { er.canvas.releasePointerCapture?.(adjust.id); } catch { /* 已经松开 */ }
  if (cancelled) {
    setSize(er, adjust.size);
    setSoft(er, adjust.soft);
  } else if (brushWidth(er) !== adjust.size || brushSoft(er) !== adjust.soft) {
    notifyQgChange();
  }
  requestDraw(er);
}

function onKey(er, event, down) {
  const target = event.target;
  if (target instanceof HTMLElement && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))) return;
  if (event.key === "Alt") { event.preventDefault(); return; }
  if (event.key === "Control") {
    er.flipKey = down;
    syncTools(er);
    requestDraw(er);
    return;
  }
  if (!down || event.ctrlKey || event.metaKey) return;
  if (event.key === "Escape" && (er.stroke || er.adjust)) {
    event.preventDefault();
    event.stopImmediatePropagation();
    finishStroke(er, null, true);
    finishAdjust(er, null, true);
    return;
  }
  const key = brushKey(event);
  if (key) {
    event.preventDefault();
    event.stopPropagation();
    if (key.what === "soft") setSoft(er, steppedSoft(brushSoft(er), key.up));
    else setSize(er, steppedSize(brushWidth(er), key.up));
    notifyQgChange();
    return;
  }
  const tool = toolKey(event);
  if ((tool === "erase" || tool === "paint") && !er.stroke && !er.adjust) {
    event.preventDefault();
    event.stopPropagation();
    er.back = tool === "paint";
    syncTools(er);
    requestDraw(er);
  }
}

function installPointer(er, signal) {
  const { canvas } = er;
  canvas.addEventListener("pointerdown", (event) => {
    if (!er.refs || (event.button !== 0 && event.button !== 2) || er.stroke || er.adjust) return;
    const point = pointOf(er, event);
    if (!point) return;
    event.preventDefault();
    event.stopPropagation();
    try { canvas.setPointerCapture?.(event.pointerId); } catch { /* 指针已没了 */ }
    er.pointer = point;
    if (brushAdjusts(event)) {
      const rect = canvas.getBoundingClientRect();
      er.adjust = {
        id: event.pointerId,
        size: brushWidth(er),
        soft: brushSoft(er),
        drag: startAdjust(event.clientX, event.clientY, { size: brushWidth(er), soft: brushSoft(er) }),
        anchor: point,
        perPixel: canvas.width / Math.max(1, rect.width) / er.fit.scale,
      };
      requestDraw(er);
      return;
    }
    er.stroke = {
      id: event.pointerId,
      back: er.back !== brushFlips(event),
      size: brushWidth(er),
      soft: brushSoft(er),
      points: [point],
    };
    requestDraw(er);
  }, { signal });
  canvas.addEventListener("pointermove", (event) => {
    const point = pointOf(er, event);
    if (!point) return;
    er.pointer = point;
    const adjust = er.adjust;
    if (adjust && event.pointerId === adjust.id) {
      adjust.drag = moveAdjust(adjust.drag, event.clientX, event.clientY, adjust.perPixel);
      setSize(er, adjust.drag.brush.size);
      setSoft(er, adjust.drag.brush.soft);
      requestDraw(er);
      return;
    }
    if (er.flipKey !== event.ctrlKey) {
      er.flipKey = event.ctrlKey;
      syncTools(er);
    }
    const stroke = er.stroke;
    if (stroke && event.pointerId === stroke.id) extendStroke(stroke.points, point[0], point[1], Math.max(1, stroke.size / 12));
    requestDraw(er);
  }, { signal });
  canvas.addEventListener("pointerup", (event) => { finishStroke(er, event, false); finishAdjust(er, event, false); }, { signal });
  canvas.addEventListener("pointercancel", (event) => { finishStroke(er, event, true); finishAdjust(er, event, true); }, { signal });
  canvas.addEventListener("pointerenter", () => {
    if (er.keys) return;
    er.keys = new AbortController();
    const options = { signal: er.keys.signal, capture: true };
    window.addEventListener("keydown", (event) => onKey(er, event, true), options);
    window.addEventListener("keyup", (event) => onKey(er, event, false), options);
  }, { signal });
  canvas.addEventListener("pointerleave", () => {
    if (er.stroke || er.adjust) return;
    er.keys?.abort();
    er.keys = null;
    er.pointer = null;
    er.flipKey = false;
    syncTools(er);
    requestDraw(er);
  }, { signal });
  canvas.addEventListener("contextmenu", (event) => { event.preventDefault(); event.stopPropagation(); }, { signal });
  signal.addEventListener("abort", () => er.keys?.abort());
}

async function save(er) {
  if (er.saving || !er.refs) return;
  er.saving = true;
  syncTools(er);
  try {
    const response = await api.fetchApi(SAVE_ROUTE, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(saveRequest({
        pair: er.refs.pair,
        top: topSide(er),
        strokes: er.strokes,
        layers: er.node.properties?.[PROP.layers] === true,
        name: er.node.properties?.[PROP.name],
      })),
    });
    const answer = await response.json().catch(() => null);
    if (!response.ok) {
      const missing = (response.status === 404 || response.status === 405) && !answer?.error;
      throw new Error(missing
        ? zhPair("Restart ComfyUI, then save: this update only half loaded.", "重启一次 ComfyUI 再保存：这次更新只加载了一半。")
        : serverText(answer?.code, answer?.params, answer?.error,
            zhPair(`The server answered ${response.status}.`, `服务器答复 ${response.status}。`)));
    }
    showToast({ severity: "success", summary: zhPair("Image Compare", "图像对比"), detail: savedMessage(answer?.files) });
    er.onSaved?.(answer?.files ?? []);
  } catch (error) {
    showToast({ severity: "error", summary: zhPair("Image Compare", "图像对比"), detail: String(error?.message ?? error), life: 8000 });
  } finally {
    er.saving = false;
    syncTools(er);
  }
}

// 在浏览器里按原图尺寸拼出混合图，供复制用。
function mixBlob(er) {
  const { width, height } = er;
  const [top, under] = topSide(er) === "B" ? [er.imageB, er.imageA] : [er.imageA, er.imageB];
  const mask = document.createElement("canvas");
  const maskCtx = context(mask, width, height);
  for (const stroke of er.strokes) paintStroke(maskCtx, stroke, 1);
  const cut = document.createElement("canvas");
  const cutCtx = context(cut, width, height);
  cutCtx.drawImage(top, 0, 0, width, height);
  cutCtx.globalCompositeOperation = "destination-out";
  cutCtx.drawImage(mask, 0, 0);
  const out = document.createElement("canvas");
  const ctx = context(out, width, height);
  ctx.drawImage(under, 0, 0, width, height);
  ctx.drawImage(cut, 0, 0);
  return new Promise((resolve, reject) => {
    out.toBlob((blob) => (blob ? resolve(blob) : reject(new Error(zhPair("The browser could not make the picture.", "浏览器没能做出这张图。")))), "image/png");
  });
}

async function align(er) {
  if (er.aligning || !er.refs) return;
  if (er.refs.aligned) {
    er.onAligned?.(er.refs.original);
    return;
  }
  er.aligning = true;
  syncTools(er);
  try {
    const response = await api.fetchApi(ALIGN_ROUTE, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pair: er.refs.pair }),
    });
    const answer = await response.json().catch(() => null);
    if (!response.ok) {
      const missing = (response.status === 404 || response.status === 405) && !answer?.error;
      throw new Error(missing
        ? zhPair("Restart ComfyUI, then align: the QG-tools update only half loaded.", "重启一次 ComfyUI 再对齐：QG-tools 的更新只加载了一半。")
        : serverText(answer?.code, answer?.params, answer?.error,
            zhPair(`The server answered ${response.status}.`, `服务器回了 ${response.status}。`)));
    }
    if (answer?.aligned && answer.b?.filename && typeof answer.pair === "string") {
      showToast({
        severity: "success",
        summary: zhPair("Image Compare", "图像对比"),
        detail: serverText(answer.message_code, answer.message_params, answer.message),
        life: 4000,
      });
      er.onAligned?.({ ...er.refs, b: answer.b, pair: answer.pair, aligned: true, original: er.refs });
    } else {
      showToast({
        severity: "info",
        summary: zhPair("Image Compare", "图像对比"),
        detail: serverText(answer?.message_code, answer?.message_params, answer?.message,
          zhPair("B was left as it is.", "B 保持原样。")),
        life: 6000,
      });
    }
  } catch (error) {
    showToast({ severity: "error", summary: zhPair("Image Compare", "图像对比"), detail: String(error?.message ?? error), life: 8000 });
  } finally {
    er.aligning = false;
    syncTools(er);
  }
}

function copy(er) {
  if (er.copying || !er.refs) return;
  if (!window.isSecureContext || !navigator.clipboard?.write || typeof ClipboardItem === "undefined") {
    showToast({
      severity: "warn",
      summary: zhPair("Image Compare", "图像对比"),
      detail: zhPair("This browser only lets a page copy a picture when ComfyUI is opened as localhost or over https. Save works from anywhere.", "这个浏览器只允许以 localhost 或 https 打开的页面复制图片。保存不受影响，哪里都能用。"),
      life: 8000,
    });
    return;
  }
  er.copying = true;
  syncTools(er);
  const picture = mixBlob(er);
  let write;
  try {
    write = navigator.clipboard.write([new ClipboardItem({ "image/png": picture })]);
  } catch {
    write = picture.then((blob) => navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]));
  }
  write.then(
    () => showToast({ severity: "success", summary: zhPair("Image Compare", "图像对比"), detail: zhPair("The mix is on the clipboard. Paste it into an editor or a chat.", "混合图已经在剪贴板里了，粘进编辑器或聊天窗就行。"), life: 3000 }),
    (error) => showToast({
      severity: "error",
      summary: zhPair("Image Compare", "图像对比"),
      detail: error?.name === "NotAllowedError"
        ? zhPair("The browser did not let this page copy a picture. Save works from anywhere.", "浏览器没让这个页面复制图片。保存不受影响，哪里都能用。")
        : zhPair(`Could not copy the mix: ${error?.message ?? error}`, `复制混合图失败：${error?.message ?? error}`),
      life: 8000,
    }),
  ).finally(() => {
    er.copying = false;
    syncTools(er);
  });
}

function toolButton(label, title) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "qgtools-compare-tool";
  button.textContent = label;
  button.title = title;
  return button;
}

// 给一块对比面板配一套橡皮擦工具。`onSaved` 收到保存写了哪些文件；调用方把
// bar 放在台面上方、saveRow 放在下面一行，模式或图片变了就通知它。
export function makeEraser({ node, root, stage, imageA, imageB, signal, onSaved, onAligned }) {
  const er = {
    node, root, stage, imageA, imageB, onSaved, onAligned,
    canvas: document.createElement("canvas"),
    mask: document.createElement("canvas"),
    live: document.createElement("canvas"),
    cut: document.createElement("canvas"),
    glow: document.createElement("canvas"),
    diff: document.createElement("canvas"),
    diffRead: document.createElement("canvas"),
    diffFor: -1,
    picturesVersion: 0,
    dab: document.createElement("canvas"),
    dabKey: "",
    maskScale: 1,
    refs: null, width: 0, height: 0, fit: null,
    strokes: [], history: [],
    active: false, stroke: null, adjust: null, pointer: null, back: false, flipKey: false,
    saving: false, copying: false, aligning: false, frame: 0, keys: null,
  };
  er.canvas.className = "qgtools-compare-erase";
  stage.append(er.canvas);
  // 只读出口给真机探针：er 在闭包里，点击状态只有看数据源才判得准。
  er.canvas.__qgErase = er;

  const click = (button, action) => {
    button.addEventListener("pointerdown", (event) => event.stopPropagation(), { signal });
    button.addEventListener("click", (event) => { event.preventDefault(); event.stopPropagation(); action(event); }, { signal });
    return button;
  };
  const labelled = (name, help, ...controls) => {
    const wrap = document.createElement("div");
    wrap.className = "qgtools-compare-field";
    const label = document.createElement("span");
    label.className = "qgtools-compare-label";
    label.textContent = name;
    label.title = help;
    wrap.append(label, ...controls);
    return { wrap, label };
  };

  er.bar = document.createElement("div");
  er.bar.className = "qgtools-compare-erasebar";
  er.kindSwitch = makeSlideSwitch({
    label: zhPair("What the brush does", "画笔做什么"),
    options: [
      { value: "erase", label: zhPair("Erase", "擦掉") },
      { value: "restore", label: zhPair("Restore", "画回") },
    ],
    value: "erase",
    signal,
    onChange: (value) => { er.back = value === "restore"; syncTools(er); requestDraw(er); },
  });
  const SIZE_HELP = zhPair("How wide the brush is, in pixels of the picture. Drag here or on the number to change it. Also: the [ and ] keys, or hold Alt and the right mouse button on the picture and drag left or right.", "笔有多宽，单位是图上像素。在这里或数字上拖动就能改。也可以用 [ 和 ] 键，或者按住 Alt 加鼠标右键在图上左右拖。");
  const SOFT_HELP = zhPair("How soft the brush's edge is: 0 is a hard edge, 100 fades all the way from the middle. Drag here or on the number to change it. Also: Shift with [ and ], or hold Alt and the right mouse button on the picture and drag up (softer) or down (harder).", "笔边有多软：0 是硬边，100 从最中间就开始淡。在这里或数字上拖动就能改。也可以用 Shift 加 [ ]，或者按住 Alt 加鼠标右键在图上上下拖（往上软、往下硬）。");
  er.sizeBox = makeScrubInput({
    value: brushWidth(er), min: ERASE_SIZE[0], max: ERASE_SIZE[1], step: 2, fineStep: 1,
    decimals: 0, width: 66, unit: "px", title: SIZE_HELP,
    onChange: (value) => setSize(er, value), onSettle: () => notifyQgChange(),
  });
  er.softBox = makeScrubInput({
    value: brushSoft(er), min: 0, max: 100, step: 5, fineStep: 1,
    decimals: 0, width: 58, unit: "%", title: SOFT_HELP,
    onChange: (value) => { putProp(er, PROP.soft, clampSoft(value)); requestDraw(er); },
    onSettle: () => notifyQgChange(),
  });
  const scrubField = (name, box, help) => {
    const { wrap, label } = labelled(name, help, box.root);
    box.input.setAttribute("aria-label", name);
    box.handle(label);
    box.handle(box.root);
    wrap.addEventListener("pointerdown", (event) => event.stopPropagation(), { signal });
    return wrap;
  };
  const sizeField = scrubField(zhPair("Size", "笔宽"), er.sizeBox, SIZE_HELP);
  const softField = scrubField(zhPair("Soft", "软度"), er.softBox, SOFT_HELP);
  const TOP_HELP = zhPair("Which picture you start from. The brush shows the other one through it. Swapping keeps your paint.", "从哪张图开始看。画笔把另一张透出来。换的时候画好的笔迹留着。");
  er.topSwitch = makeSlideSwitch({
    label: zhPair("The picture on top", "上面那张图"),
    options: [
      { value: "A", label: "A", title: zhPair("A is on top; the brush shows B.", "A 在上面；画笔露出 B。") },
      { value: "B", label: "B", title: zhPair("B is on top; the brush shows A.", "B 在上面；画笔露出 A。") },
    ],
    value: topSide(er),
    signal,
    onChange: (value) => {
      if (value === topSide(er)) return;
      putProp(er, PROP.top, value);
      notifyQgChange();
      syncTools(er);
      requestDraw(er);
    },
  });
  const topField = labelled(zhPair("On top", "在上面"), TOP_HELP, er.topSwitch.root).wrap;
  const DIFF_HELP = zhPair("On: what still differs between the two pictures glows teal. Paint over a glowing spot to take the other picture there, and the glow goes. Saving never includes the glow.", "开：两张图还不一样的地方亮青色。往亮的地方画，那块就换成另一张图，光也跟着没了。保存和复制都不带这层光。");
  er.diffSwitch = makeSlideSwitch({
    label: zhPair("Show what differs", "显示差异"),
    offLeft: true,
    options: [
      { value: "off", label: zhPair("off", "关"), title: DIFF_HELP },
      { value: "on", label: zhPair("on", "开"), title: DIFF_HELP },
    ],
    value: er.node.properties?.[PROP.diff] === true ? "on" : "off",
    signal,
    onChange: (value) => { putProp(er, PROP.diff, value === "on"); notifyQgChange(); requestDraw(er); },
  });
  const diffField = labelled("Diff", DIFF_HELP, er.diffSwitch.root).wrap;
  const steps = document.createElement("div");
  steps.className = "qgtools-compare-steps";
  er.undoButton = click(toolButton(zhPair("UNDO", "撤销"), zhPair("Take back the last stroke, or a Clear.", "撤掉最后一笔，或者一次清空。")), () => {
    if (!er.history.length && !er.strokes.length) return;
    er.strokes = er.history.length ? er.history.pop() : er.strokes.slice(0, -1);
    persistPaint(er);
    rebuildMask(er);
    syncTools(er);
    requestDraw(er);
  });
  er.clearButton = click(toolButton(zhPair("CLEAR", "清空"), zhPair("Take all the paint off. Undo brings it back.", "把笔迹全去掉。撤销能拿回来。")), () => {
    if (!er.strokes.length) return;
    commitStrokes(er, []);
    rebuildMask(er);
    requestDraw(er);
  });
  er.alignButton = click(toolButton(zhPair("ALIGN", "对齐"), ""), () => align(er));
  steps.append(er.alignButton, er.undoButton, er.clearButton);
  er.bar.append(er.kindSwitch.root, sizeField, softField, topField, diffField, steps);

  er.saveRow = document.createElement("div");
  er.saveRow.className = "qgtools-compare-saverow";
  const nameField = labelled(zhPair("Name", "名字"), zhPair("What the saved files are called.", "保存的文件叫什么。"));
  nameField.wrap.classList.add("qgtools-compare-name");
  er.nameInput = document.createElement("input");
  er.nameInput.type = "text";
  er.nameInput.spellcheck = false;
  er.nameInput.maxLength = SAVE_NAME_MAX;
  er.nameInput.setAttribute("aria-label", zhPair("File name", "文件名"));
  er.nameInput.addEventListener("pointerdown", (event) => event.stopPropagation(), { signal });
  er.nameInput.addEventListener("keydown", (event) => {
    keepKeyInField(event);
    if (event.key === "Enter" || event.key === "Escape") er.nameInput.blur();
  }, { signal });
  er.nameInput.addEventListener("input", () => {
    const clean = typedName(er.nameInput.value);
    if (clean !== er.nameInput.value) er.nameInput.value = clean;
    putProp(er, PROP.name, clean);
  }, { signal });
  er.nameInput.addEventListener("change", () => { notifyQgChange(); syncTools(er); }, { signal });
  nameField.wrap.append(er.nameInput);
  const LAYERS_HELP = zhPair("On: Save also writes one PSD with both pictures as layers and your paint as a layer mask on the top one, for Photoshop or GIMP, and the mask as its own PNG. Off: the PNG only.", "开：保存时另写一个 PSD，两张图各一层、笔迹作上面那层的图层蒙版，给 Photoshop 或 GIMP 用，遮罩再单独存一张 PNG。关：只存 PNG。");
  er.layersSwitch = makeSlideSwitch({
    label: zhPair("Save a PSD with the layers too", "另存一个带图层的 PSD"),
    offLeft: true,
    options: [
      { value: "off", label: zhPair("off", "关"), title: LAYERS_HELP },
      { value: "on", label: zhPair("on", "开"), title: LAYERS_HELP },
    ],
    value: "off",
    signal,
    onChange: (value) => { putProp(er, PROP.layers, value === "on"); notifyQgChange(); syncTools(er); },
  });
  const layersField = labelled("PSD", LAYERS_HELP, er.layersSwitch.root).wrap;
  er.saveButton = document.createElement("button");
  er.saveButton.type = "button";
  er.saveButton.className = "qgtools-compare-savebtn";
  er.saveButton.innerHTML = SAVE_ICON;
  er.saveLabel = document.createElement("span");
  er.saveLabel.textContent = zhPair("Save", "保存");
  er.saveButton.append(er.saveLabel);
  click(er.saveButton, () => save(er));
  er.copyButton = document.createElement("button");
  er.copyButton.type = "button";
  er.copyButton.className = "qgtools-compare-copybtn";
  er.copyButton.innerHTML = COPY_ICON;
  er.copyLabel = document.createElement("span");
  er.copyLabel.textContent = zhPair("Copy", "复制");
  er.copyButton.append(er.copyLabel);
  click(er.copyButton, () => copy(er));
  const saveEnd = document.createElement("div");
  saveEnd.className = "qgtools-compare-saveend";
  saveEnd.append(layersField, er.copyButton, er.saveButton);
  er.saveRow.append(nameField.wrap, saveEnd);

  installPointer(er, signal);
  const resized = new ResizeObserver(() => requestDraw(er));
  resized.observe(stage);
  signal.addEventListener("abort", () => {
    resized.disconnect();
    if (er.frame) cancelAnimationFrame(er.frame);
    er.frame = 0;
    er.active = false;
  });
  syncTools(er);

  return {
    bar: er.bar,
    saveRow: er.saveRow,
    get active() { return er.active; },
    setActive(on) {
      er.active = Boolean(on);
      root.classList.toggle("is-erasing", er.active);
      stage.classList.toggle("is-erasing", er.active);
      if (!er.active) {
        finishStroke(er, null, true);
        finishAdjust(er, null, true);
      }
      syncTools(er);
      requestDraw(er);
    },
    setPictures(refs) {
      const ready = Boolean(refs && imageA.naturalWidth > 0 && imageB.naturalWidth > 0);
      er.refs = ready ? refs : null;
      er.picturesVersion += 1;
      finishStroke(er, null, true);
      finishAdjust(er, null, true);
      if (ready) {
        const width = imageA.naturalWidth;
        const height = imageA.naturalHeight;
        const stored = er.node.properties?.[PROP.paint];
        const same = width === er.width && height === er.height && stored?.strokes === er.strokes;
        er.width = width;
        er.height = height;
        er.fit = null;
        if (!same) {
          er.strokes = readPaint(stored, width, height).strokes;
          er.history = [];
          rebuildMask(er);
        }
      }
      er.sizeBox.set(brushWidth(er));
      er.softBox.set(brushSoft(er));
      syncTools(er);
      requestDraw(er);
    },
    redraw: () => requestDraw(er),
    refresh: () => syncTools(er),
  };
}
