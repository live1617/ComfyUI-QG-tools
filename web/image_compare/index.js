/**
 * 图像对比面板（QG-tools 自写实现）。
 *
 * 一块面板同时看 A 和 B：滑动（竖线跟着指针，左 A 右 B）、只看 A / B、擦除
 * （画笔把上面那张擦掉露出底下那张，还能存混合图）、差异（只亮出变化的地方）。
 *
 * 后端每次运行把两张预览写进 temp，通过 ui.a_images / ui.b_images 回传，这里
 * 当图片 URL 用；两路图原样从输出送出，夹在流程中间不影响下游。输入接图片
 * 列表时一次运行带回多对图，面板底部的箭头同步翻页。
 */

import { api } from "/scripts/api.js";
import { app } from "/scripts/app.js";
import { sizeFor } from "../shared/node_width.mjs?v=202612241340";
import {
  BRAND,
  chainCallback,
  keepDomWidgetWidthAuto,
  notifyQgChange,
} from "../shared/index.mjs?v=202612241340";
import { isForeignRun, outputKey } from "../shared/prompt_scope.mjs?v=202612241340";
import { WIDGET_FRAME, fillNodeHeight } from "../shared/panel_layout.mjs?v=202612241340";
import { mediaViewQuery, responsivePreviewHeight } from "../shared/video_preview.mjs?v=202612241340";
import { makeSlideSwitch } from "../shared/slide_switch.mjs?v=202612241340";
import { zhPair } from "../shared/zh.mjs?v=202612241340";
import { savedLinks } from "../shared/compare_erase.mjs?v=202612241340";
import { ERASE_CSS, makeEraser } from "../shared/compare_erase_stage.mjs?v=202612241340";
import {
  compareBadges,
  compareClip,
  compareResultSide,
  compareSizeLabel,
  compareStepLabel,
  compareSwitchValue,
  diffLabel,
  diffPixels,
  findComparePairs,
  keepCompareIndex,
  normalizeCompareMode,
  REST_PROPERTY,
  savedRestSide,
  slideFraction,
  stepCompareIndex,
} from "../shared/compare.mjs?v=202612241340";

const NODE_NAME = "QG_ImageCompare";
const PANEL_WIDGET = "qgtools_compare_panel";
const PANEL_CHROME = 12;
const CAPTION_HEIGHT = 24;
const PANEL_MIN_HEIGHT = 144 + CAPTION_HEIGHT;
const NODE_WIDTH = sizeFor("QG_ImageCompare").w;
const DEFAULT_NODE_SIZE = [
  NODE_WIDTH,
  responsivePreviewHeight(NODE_WIDTH, 132, 520) + PANEL_CHROME + CAPTION_HEIGHT + 60,
];
const NODE_MIN_WIDTH = sizeFor("QG_ImageCompare").minW;
const CSS_ID = "qgtools-compare-css";
const DIFF_MAX_SIDE = 2048;
const ROOT_GAP = 6;
const FOOTER_GAP = 8;
const BADGE_WIDTH = 22;
const REST_SETTING = "QG.ImageCompare.RestOnResult";
let restOnResult = true;

function ensureCss() {
  if (document.getElementById(CSS_ID)) return;
  const style = document.createElement("style");
  style.id = CSS_ID;
  style.textContent = `
.qgtools-compare-root{box-sizing:border-box;width:100%;height:100%;display:flex;flex-direction:column;gap:${ROOT_GAP}px;padding:2px 6px 6px;color:#d8eeee;font:11px/1.35 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;overflow:hidden;}
.qgtools-compare-stage{position:relative;flex:1 1 auto;min-height:112px;overflow:hidden;border:1px solid rgba(0,180,170,.34);border-radius:6px;background:#000;box-shadow:inset 0 0 0 1px rgba(255,255,255,.025);touch-action:none;}
.qgtools-compare-stage img{position:absolute;inset:0;width:100%;height:100%;object-fit:contain;user-select:none;-webkit-user-drag:none;}
.qgtools-compare-diff{position:absolute;inset:0;z-index:1;display:none;width:100%;height:100%;object-fit:contain;}
.qgtools-compare-stage.is-diff .qgtools-compare-diff{display:block;}
.qgtools-compare-stage.is-diff .qgtools-compare-identity,.qgtools-compare-stage.is-diff .qgtools-compare-seam{display:none;}
.qgtools-compare-stage.is-empty img{visibility:hidden;}
.qgtools-compare-seam{position:absolute;top:0;bottom:0;z-index:2;width:1px;margin-left:-0.5px;background:${BRAND};box-shadow:0 0 4px rgba(0,180,170,.55);opacity:0;pointer-events:none;}
.qgtools-compare-status{position:absolute;left:7px;top:7px;z-index:3;max-width:calc(100% - 112px);padding:3px 6px;border-radius:4px;background:rgba(0,0,0,.7);color:#b8d3d1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;pointer-events:none;backdrop-filter:blur(4px);}
.qgtools-compare-status:empty{display:none;}
.qgtools-compare-stage.is-empty .qgtools-compare-status{left:50%;top:50%;max-width:82%;transform:translate(-50%,-50%);color:#78908e;text-align:center;white-space:normal;}
.qgtools-compare-footer{display:flex;align-items:center;gap:${FOOTER_GAP}px;flex:none;height:24px;}
.qgtools-compare-stepper{box-sizing:border-box;flex:none;display:flex;align-items:stretch;height:24px;padding:1px;border:1px solid #2a3437;border-radius:6px;background:#0f1516;user-select:none;}
.qgtools-compare-stepper[hidden]{display:none;}
.qgtools-compare-stepper button{box-sizing:border-box;width:20px;margin:0;padding:0;border:none;border-radius:4px;background:transparent;color:#8ba3a1;font:600 13px/1 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;cursor:pointer;}
.qgtools-compare-stepper button:hover{color:#fff;background:rgba(0,180,170,.18);}
.qgtools-compare-stepper button:focus-visible{outline:1px solid ${BRAND};outline-offset:-1px;}
.qgtools-compare-stepper span{min-width:34px;padding:0 3px;color:#d8eeee;font:600 10px/1 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;font-variant-numeric:tabular-nums;text-align:center;white-space:nowrap;align-self:center;}
.qgtools-compare-identity{position:absolute;left:0;right:0;top:7px;height:22px;z-index:3;pointer-events:none;}
.qgtools-compare-identity span{position:absolute;top:0;width:${BADGE_WIDTH}px;height:22px;border-radius:4px;background:rgba(0,0,0,.7);color:#d8eeee;font-weight:600;text-align:center;line-height:22px;}
.qgtools-compare-identity span[hidden]{display:none;}
.qgtools-compare-stage.is-empty .qgtools-compare-identity{display:none;}
.qgtools-compare-caption{flex:1;min-width:0;height:${CAPTION_HEIGHT}px;overflow:hidden;color:#8ba3a1;font-size:10px;line-height:${CAPTION_HEIGHT}px;text-align:center;white-space:nowrap;text-overflow:ellipsis;}
.qgtools-compare-caption a{color:${BRAND};font-weight:700;text-decoration:none;cursor:pointer;}
.qgtools-compare-caption a:hover{text-decoration:underline;}
${ERASE_CSS}
`;
  document.head.appendChild(style);
}

function modeOf(node) {
  node.properties ??= {};
  node.properties.qg_compare_mode = normalizeCompareMode(node.properties.qg_compare_mode);
  return node.properties.qg_compare_mode;
}

const PANEL_FLOOR = PANEL_MIN_HEIGHT + WIDGET_FRAME;

// 标签骑在缝两侧跟着缝走；只剩一张就居中放一个。
function applyClip(state) {
  const { clipPath, seamLeft, seamVisible, showA, showB } = compareClip(state.fraction);
  state.imageA.style.clipPath = clipPath;
  state.imageA.style.visibility = showA ? "" : "hidden";
  state.imageB.style.visibility = showB ? "" : "hidden";
  state.seam.style.left = seamLeft;
  state.seam.style.opacity = seamVisible ? "1" : "0";
  const places = compareBadges(state.fraction, state.stage.clientWidth || 0, BADGE_WIDTH);
  for (const [badge, left] of [[state.identityLeft, places.a], [state.identityRight, places.b]]) {
    badge.hidden = left == null;
    if (left != null) badge.style.left = `${left}px`;
  }
  state.identity.title = seamVisible
    ? zhPair("A on the left of the line · B on the right", "线左边是 A，右边是 B")
    : (state.fraction === 0 ? zhPair("Showing B", "正在看 B") : zhPair("Showing A", "正在看 A"));
  state.identity.setAttribute("aria-label", state.identity.title);
}

function setEmpty(state, text) {
  state.stage.classList.add("is-empty");
  state.status.textContent = text;
  state.caption.textContent = "";
}

// 交不出图时的统一收场：视觉回空态，同时把「有没有图」归零。只改文案不清状态
// 会留下上一对 —— 擦除面板仍握着那两张图，保存/复制/对齐还能存出上一对；而且
// showStoredResult 第一行 `if (state.refs) return` 会让面板一直空到手动重跑。
function clearPictures(state, text) {
  state.refs = null;
  state.ready = false;
  state.diffOf = null;
  state.eraser.setPictures(null);
  setEmpty(state, text);
}

function setReady(state) {
  state.stage.classList.remove("is-empty");
  state.status.textContent = "";
  state.caption.textContent = compareSizeLabel(state.refs);
  syncDiff(state);
}

// 按 A 的尺寸把两张图读进来（B 尺寸不同就拉到 A），算变化像素。一对图只算
// 一次；大图先缩小，免得卡住主线程。
function paintDiff(state) {
  const { imageA, imageB, diffCanvas } = state;
  const scale = Math.min(1, DIFF_MAX_SIDE / Math.max(imageA.naturalWidth, imageA.naturalHeight));
  const w = Math.max(1, Math.round(imageA.naturalWidth * scale));
  const h = Math.max(1, Math.round(imageA.naturalHeight * scale));
  const read = (image) => {
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    ctx.drawImage(image, 0, 0, w, h);
    return ctx.getImageData(0, 0, w, h).data;
  };
  const { pixels, changed } = diffPixels(read(imageA), read(imageB));
  diffCanvas.width = w;
  diffCanvas.height = h;
  diffCanvas.getContext("2d").putImageData(new ImageData(pixels, w, h), 0, 0);
  state.diffOf = state.refs;
  state.diffText = diffLabel(changed, true);
}

// Diff 把差异画布盖在图上，说明行补一句变化占比；切走就把说明行还给尺寸。
function syncDiff(state) {
  const on = modeOf(state.node) === "diff";
  state.stage.classList.toggle("is-diff", on);
  if (!state.ready || !state.refs) return;
  const size = compareSizeLabel(state.refs);
  if (!on) {
    state.caption.textContent = size;
    return;
  }
  if (state.diffOf !== state.refs) paintDiff(state);
  state.caption.textContent = `${size} · ${state.diffText}`;
}

// 保存后说明行把文件做成链接：ComfyUI 常在别的电脑上，这是把混合图拿回本地
// 编辑器最省事的办法。下一对图上来时尺寸说明会把它盖回去。
function showSaved(state, files) {
  const links = savedLinks(files);
  if (!links.length) return;
  state.caption.textContent = zhPair("Saved ", "已保存 ");
  links.forEach(({ label, file }, index) => {
    const link = document.createElement("a");
    link.textContent = label;
    link.href = api.apiURL(`/view?${mediaViewQuery(file, "output")}`);
    link.download = file.filename;
    link.title = zhPair(`Download ${file.filename}`, `下载 ${file.filename}`);
    link.addEventListener("pointerdown", (event) => event.stopPropagation());
    state.caption.append(index ? " · " : "", link);
  });
}

function syncModeButtons(state) {
  state.modeSwitch.set(compareSwitchValue(modeOf(state.node), state.showingB));
}

function applyToggle(state) {
  state.fraction = state.showingB ? 0 : 1;
  applyClip(state);
  syncModeButtons(state);
  state.node.setDirtyCanvas?.(true, true);
}

// 模式要用画笔就把台面交给画笔；不用就收回。工具行宁可折行也不撑宽节点。
function syncErase(state) {
  if (!state.eraser) return;
  const on = modeOf(state.node) === "erase";
  if (state.eraser.active === on) return;
  state.eraser.setActive(on);
}

function findLink(graph, linkId) {
  if (linkId == null) return null;
  return graph?.links?.get?.(linkId) ?? graph?.links?.[linkId] ?? null;
}

// 一张图里的连线整成 compareResultSide 认得的形状。
function linkView(graph) {
  const origin = (linkId) => {
    const link = findLink(graph, linkId);
    return link ? { id: String(link.origin_id), slot: link.origin_slot } : null;
  };
  return {
    origin,
    feeds: (id) => (graph?.getNodeById?.(id)?.inputs ?? []).map((input) => origin(input?.link)?.id),
    inside(id) {
      const sub = graph?.getNodeById?.(id)?.subgraph;
      if (!sub) return null;
      const view = linkView(sub);
      return { ...view, output: (slot) => view.origin(sub.outputs?.[slot]?.linkIds?.[0]) };
    },
  };
}

function guessResultSide(node) {
  const view = linkView(node.graph);
  const source = (name) => view.origin(node.inputs?.find((input) => input?.name === name)?.link);
  return compareResultSide(source("image_a"), source("image_b"), view);
}

// 右键选过的一侧优先；没选过就按连线推断，不把推断值写回工作流。
function restSide(node) {
  const saved = savedRestSide(node.properties?.[REST_PROPERTY]);
  if (saved) return saved;
  node.__qgRestGuess ??= guessResultSide(node);
  return node.__qgRestGuess;
}

function showResult(state) {
  state.fraction = restSide(state.node) === "B" ? 0 : 1;
  applyClip(state);
}

function setRestSide(node, side) {
  node.properties ??= {};
  node.properties[REST_PROPERTY] = side;
  const state = node.__qgCompare;
  if (state && modeOf(node) === "slide" && !state.stage.matches(":hover")) showResult(state);
  node.setDirtyCanvas?.(true, true);
  notifyQgChange();
}

function pickMode(state, value) {
  const node = state.node;
  const before = compareSwitchValue(modeOf(node), state.showingB);
  if (value === "slide") {
    node.properties.qg_compare_mode = "slide";
    state.showingB = false;
    state.fraction = 1;
    syncErase(state);
    if (restOnResult) showResult(state);
    else applyClip(state);
  } else if (value === "erase" || value === "diff") {
    node.properties.qg_compare_mode = value;
    syncErase(state);
  } else {
    // 保留旧键名 toggle，另一侧记在单独属性里，锁定状态才恢复得回来。
    node.properties.qg_compare_mode = "toggle";
    node.properties.qg_compare_side = value === "b" ? "B" : "A";
    state.showingB = value === "b";
    syncErase(state);
    applyToggle(state);
  }
  syncDiff(state);
  syncModeButtons(state);
  node.setDirtyCanvas?.(true, true);
  if (value !== before) notifyQgChange();
}

function loadPreviews(state, refs) {
  state.refs = refs;
  state.ready = false;
  state.diffOf = null;
  state.eraser.setPictures(null);
  setEmpty(state, zhPair("Loading previews…", "正在载入预览…"));
  if (restOnResult && modeOf(state.node) === "slide" && !state.stage.matches(":hover")) showResult(state);
  state.imageA.src = api.apiURL(`/view?${mediaViewQuery(refs.a, "temp")}`);
  state.imageB.src = api.apiURL(`/view?${mediaViewQuery(refs.b, "temp")}`);

  // 不能靠「收到两次 load」计数：对齐只换 B，A 的 src 赋的还是同一个字符串，
  // 浏览器不会再发 load，计数永远停在 1/2。decode() 对已加载完的图也会立刻 resolve。
  const pair = refs;
  let failed = false;
  Promise.all([
    state.imageA.decode().catch(() => { failed = true; }),
    state.imageB.decode().catch(() => { failed = true; }),
  ]).then(() => {
    if (!state.refs || state.refs !== pair) return;
    if (failed || !(state.imageA.naturalWidth > 0 && state.imageB.naturalWidth > 0)) {
      clearPictures(state, zhPair("A compare preview could not load", "对比预览没能载入"));
      return;
    }
    state.ready = true;
    setReady(state);
    state.eraser.setPictures(pair);
    state.node.setDirtyCanvas?.(true, true);
  });
}

// 「‹ 2 / 5 ›」：一次带来好几对图才出现，只有一对时完全隐藏。
function makeStepper({ signal, onStep }) {
  const root = document.createElement("div");
  root.className = "qgtools-compare-stepper";
  root.setAttribute("role", "group");
  root.setAttribute("aria-label", zhPair("Which pair to show", "显示哪一对"));
  root.hidden = true;
  const label = document.createElement("span");
  const arrow = (text, step, title) => {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = text;
    button.title = title;
    button.setAttribute("aria-label", title);
    button.addEventListener("pointerdown", (event) => event.stopPropagation(), { signal });
    button.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      onStep?.(step);
    }, { signal });
    return button;
  };
  root.append(
    arrow("‹", -1, zhPair("Previous pair", "上一对")),
    label,
    arrow("›", 1, zhPair("Next pair", "下一对")),
  );
  return {
    root,
    set(index, count) {
      root.hidden = !(count > 1);
      label.textContent = compareStepLabel(index, count);
    },
  };
}

// 箭头出现时给节点一个够宽的下限，让箭头和模式条挤得下。
function minWidthWithStepper(state) {
  if (!state || state.stepper.root.hidden) return NODE_MIN_WIDTH;
  const parts = state.stepper.root.offsetWidth + state.modeSwitch.root.offsetWidth;
  if (!parts || !state.footer.clientWidth) return NODE_MIN_WIDTH;
  const inset = state.node.size[0] - state.footer.clientWidth;
  return Math.max(NODE_MIN_WIDTH, Math.ceil(inset + parts + 2 * FOOTER_GAP));
}

function growToFloor(widget) {
  const node = widget?.node;
  const floor = widget?.computeLayoutSize?.(node)?.minWidth ?? 0;
  if (node && floor > node.size[0]) node.setSize?.([Math.ceil(floor), node.size[1]]);
}

// 一次运行的所有图对：面板只看当前一对，箭头翻到别的对；换图时尽量留原位。
function showPairs(state, pairs) {
  const wasHidden = state.stepper.root.hidden;
  state.pairs = pairs;
  state.index = keepCompareIndex(state.index, pairs.length);
  state.stepper.set(state.index, pairs.length);
  if (state.stepper.root.hidden !== wasHidden) growToFloor(state.widget);
  if (pairs.length) loadPreviews(state, pairs[state.index]);
}

function stepPair(state, step) {
  if (state.pairs.length < 2) return;
  state.index = stepCompareIndex(state.index, state.pairs.length, step);
  state.stepper.set(state.index, state.pairs.length);
  loadPreviews(state, state.pairs[state.index]);
}

// 对齐把 B 换成对齐后的（或换回原来那张）：之后保存/复制用这一对，笔迹留原地。
function showAligned(state, refs) {
  if (!refs) return;
  if (state.pairs[state.index]) state.pairs[state.index] = refs;
  loadPreviews(state, refs);
}

function buildPanel(node) {
  if (node.__qgCompare) return node.__qgCompare;
  ensureCss();

  const root = document.createElement("div");
  root.className = "qgtools-compare-root";
  const stage = document.createElement("div");
  stage.className = "qgtools-compare-stage is-empty";
  const imageA = document.createElement("img");
  const imageB = document.createElement("img");
  const diffCanvas = document.createElement("canvas");
  diffCanvas.className = "qgtools-compare-diff";
  const seam = document.createElement("div");
  seam.className = "qgtools-compare-seam";
  const status = document.createElement("div");
  status.className = "qgtools-compare-status";
  status.textContent = zhPair("Run once to load the A / B previews", "运行一次，载入 A / B 预览");
  const identity = document.createElement("div");
  identity.className = "qgtools-compare-identity";
  const identityLeft = document.createElement("span");
  const identityRight = document.createElement("span");
  identityLeft.textContent = "A";
  identityRight.textContent = "B";
  identity.append(identityLeft, identityRight);
  const abort = new AbortController();
  const signal = abort.signal;
  const modeSwitch = makeSlideSwitch({
    label: zhPair("What the panel does", "面板显示方式"),
    fit: true,
    options: [
      { value: "slide", label: zhPair("Slide", "滑动"), title: zhPair("Slide: the line follows the pointer across the picture, A on its left and B on its right", "滑动：竖线跟着指针走，左边 A、右边 B") },
      { value: "a", label: "A", title: zhPair("Show picture A and hold it", "只看 A，并停住") },
      { value: "b", label: "B", title: zhPair("Show picture B and hold it", "只看 B，并停住") },
      { value: "erase", label: zhPair("Erase", "擦除"), title: zhPair("Erase: rub one picture away with a brush so the other shows through, then save the mix", "擦除：用画笔把上面那张擦掉一块、露出底下那张，还能把混合图存下来") },
      { value: "diff", label: zhPair("Diff", "差异"), title: zhPair("Diff: light up only what changed between A and B", "差异：只亮出 A 和 B 不一样的地方") },
    ],
    value: "slide",
    signal,
    onChange: (value) => node.__qgCompare && pickMode(node.__qgCompare, value),
  });
  stage.append(imageB, imageA, diffCanvas, seam, status, identity);
  const caption = document.createElement("div");
  caption.className = "qgtools-compare-caption";
  const eraser = makeEraser({
    node, root, stage, imageA, imageB, signal,
    onSaved: (files) => showSaved(node.__qgCompare, files),
    onAligned: (refs) => node.__qgCompare && showAligned(node.__qgCompare, refs),
  });
  const stepper = makeStepper({
    signal,
    onStep: (step) => node.__qgCompare && stepPair(node.__qgCompare, step),
  });
  const footer = document.createElement("div");
  footer.className = "qgtools-compare-footer";
  footer.append(stepper.root, caption, modeSwitch.root);
  root.append(eraser.bar, stage, footer, eraser.saveRow);

  const widget = node.addDOMWidget(PANEL_WIDGET, "qgtools_compare", root, {
    serialize: false,
    hideOnZoom: false,
    getMinHeight: () => PANEL_FLOOR,
  });
  keepDomWidgetWidthAuto(widget);
  widget.serialize = false;

  const state = (node.__qgCompare = {
    node, root, stage, imageA, imageB, diffCanvas, seam, status, caption, identity, identityLeft, identityRight,
    footer, modeSwitch, eraser, stepper,
    widget, abort,
    refs: null, ready: false, pairs: [], index: 0, diffOf: null, diffText: "",
    fraction: 1, showingB: false,
  });

  fillNodeHeight(widget, {
    minWidth: () => minWidthWithStepper(state),
    minHeight: PANEL_FLOOR,
    minNodeSize: [NODE_MIN_WIDTH, 220],
    exactMinWidth: true,
  });
  applyClip(state);
  syncModeButtons(state);

  // 标签是按像素摆的，宽度一变就得重算。
  const resized = new ResizeObserver(() => applyClip(state));
  resized.observe(stage);
  signal.addEventListener("abort", () => resized.disconnect());
  stage.addEventListener("pointermove", (event) => {
    if (!state.refs || modeOf(node) !== "slide") return;
    const rect = stage.getBoundingClientRect();
    state.fraction = slideFraction(event.clientX, rect.left, rect.width);
    applyClip(state);
  }, { signal });
  stage.addEventListener("pointerleave", (event) => {
    if (!state.refs || modeOf(node) !== "slide") return;
    if (restOnResult) return showResult(state);
    const rect = stage.getBoundingClientRect();
    state.fraction = slideFraction(event.clientX, rect.left, rect.width, true);
    applyClip(state);
  }, { signal });
  const onImageError = () => clearPictures(state, zhPair("A compare preview could not load", "对比预览没能载入"));
  imageA.addEventListener("error", onImageError, { signal });
  imageB.addEventListener("error", onImageError, { signal });

  return state;
}

// 切回某个工作流标签页时结果会回到存储里，但面板只在 onExecuted 填过；这里补上。
function showStoredResult(node) {
  const state = node.__qgCompare;
  if (!state || state.refs) return;
  showPairs(state, findComparePairs(app.nodeOutputs?.[outputKey(node, app.rootGraph ?? app.graph)]));
}

app.registerExtension({
  name: "QG.ImageCompare",
  settings: [
    {
      id: REST_SETTING,
      name: zhPair("Rest on the result", "停在结果上"),
      type: "boolean",
      defaultValue: true,
      category: ["QG-tools", zhPair("Image Compare", "图像对比")],
      tooltip: zhPair(
        "While the pointer is away, Image Compare shows the result read from the wiring, "
          + "or the side picked in the node's right-click menu. This happens after every run, "
          + "and again each time the pointer leaves the picture. "
          + "Off: it stays on the picture nearest to where the pointer left, "
          + "and a new run does not change it.",
        "指针不在图上时，图像对比显示按连线判断的结果，也可以右键节点改选停在 A 还是 B。"
          + "每次运行之后、每次指针离开画面都会回到那张。"
          + "关掉：就停在指针离开时最近的那张，新的一次运行也不改变它。"
      ),
      onChange(value) { restOnResult = value !== false; },
    },
  ],
  setup() { restOnResult = app.ui?.settings?.getSettingValue?.(REST_SETTING) !== false; },
  onNodeOutputsUpdated() {
    setTimeout(() => {
      for (const node of app.graph?._nodes ?? []) if (node?.comfyClass === NODE_NAME) showStoredResult(node);
    }, 0);
  },
  beforeRegisterNodeDef(nodeType, nodeData) {
    if (nodeData?.name !== NODE_NAME) return;
    chainCallback(nodeType.prototype, "onNodeCreated", function () {
      buildPanel(this);
      // 只针对真正新建的节点：onConfigure 在之后恢复存档尺寸，工作流记的宽高仍然赢。
      this.setSize?.([
        Math.max(DEFAULT_NODE_SIZE[0], this.size?.[0] ?? 0),
        Math.max(DEFAULT_NODE_SIZE[1], this.size?.[1] ?? 0),
      ]);
    });
    chainCallback(nodeType.prototype, "onConfigure", function (info) {
      // 老工作流没有停留侧属性：继续按连线推断，不因打开存档就写属性。
      if (!savedRestSide(info?.properties?.[REST_PROPERTY])) delete this.properties?.[REST_PROPERTY];
      this.__qgRestGuess = undefined;
      queueMicrotask(() => {
        const state = buildPanel(this);
        state.showingB = this.properties?.qg_compare_side === "B";
        syncErase(state);
        if (state.refs && state.ready) state.eraser.setPictures(state.refs);
        if (modeOf(this) === "toggle") applyToggle(state);
        else syncModeButtons(state);
        syncDiff(state);
      });
    });
    chainCallback(nodeType.prototype, "onExecuted", function (message) {
      if (isForeignRun()) return;
      const state = buildPanel(this);
      const pairs = findComparePairs(message);
      showPairs(state, pairs);
      if (!pairs.length) clearPictures(state, zhPair("Execution finished without compare previews", "运行结束，但没有拿到对比预览"));
      app.canvas?.setDirty?.(true, true);
    });
    // 右键菜单：把指针离开后停在 A 还是 B 固定下来，跟着工作流存。
    chainCallback(nodeType.prototype, "getExtraMenuOptions", function (_canvas, options) {
      if (!Array.isArray(options)) return;
      const side = restSide(this);
      const other = side === "A" ? "B" : "A";
      options.unshift(
        {
          content: zhPair(
            `Show ${other} when the pointer is away (now ${side})`,
            `指针离开后停在 ${other}（现在是 ${side}）`
          ),
          callback: () => setRestSide(this, other),
        },
        null,
      );
    });
    chainCallback(nodeType.prototype, "onConnectionsChange", function () {
      this.__qgRestGuess = undefined;
      this.__qgCompare?.eraser?.refresh();
    });
    chainCallback(nodeType.prototype, "onRemoved", function () {
      this.__qgCompare?.abort?.abort();
      this.__qgCompare = null;
    });
  },
});
