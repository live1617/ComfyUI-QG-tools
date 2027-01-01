// QG 导出面板 —— 「常驻黑色预览舞台 + 右下角齿轮设置浮层」共享前端实现
//
// QG_ExportImage（6 行参数）与 QG_ExportImageList（7 行参数）外观与交互完全一致，
// 只差浮层行数、标题与调试入口，所以把整套 DOM、样式、输出同步与浮层管理收在这里，
// 两个节点的 web/<节点>/index.js 只提供行定义与少量差异钩子。
//
// 布局与「图像对比」同一口径：自绘 DOM widget，外层浅青细框，里面一块常驻纯黑舞台
// （青色细边、圆角 6、inset 微光），未运行时居中显示空态提示；运行后把后端 ui.images
// 的第一张填进舞台，底栏左显示尺寸、中间显示「落盘文件名 · 格式」、右下角是齿轮。
// 经典与 Nodes 2.0 共用同一套 DOM，不再依赖前端自带预览区。
//
// 参数仍由原来的标准 widget 承载：挂载时用 hideWidget 收起（不删），
// 存档 / 读档 / 撤销 / API 提交 / 控件接线的顺序全都照旧。

import { api } from "/scripts/api.js";
import { app } from "/scripts/app.js";
import { sizeFor } from "./node_width.mjs?v=202701011340";
import { BRAND, chainCallback, keepDomWidgetWidthAuto, notifyQgChange, zhPair } from "./index.mjs?v=202701011340";
import { comboValues, commitWidgetValue, scrubSteps, widgetTooltip } from "./widget_card_math.mjs?v=202701011340";
import { ensureCardCss } from "./widget_card.mjs?v=202701011340";
import { makeScrubInput, roundHalfAway } from "./scrub_input.mjs?v=202701011340";
import { hideWidget, suppressCoreImagePreview } from "./widget_visibility.mjs?v=202701011340";
import { isAbsolutePath, openFolderBrowser } from "./folder_browse.mjs?v=202701011340";
import { keepKeyInField } from "./canvas_passthrough.mjs?v=202701011340";
import { onRenderModeSwitch } from "./vue_mode.mjs?v=202701011340";
import { WIDGET_FRAME, fillNodeHeight } from "./panel_layout.mjs?v=202701011340";
import { mediaViewQuery, responsivePreviewHeight } from "./video_preview.mjs?v=202701011340";
import { outputKey } from "./prompt_scope.mjs?v=202701011340";

const CSS_ID = "qgtools-export-css";
const FONT = `-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif`;
const ROOT_GAP = 6;
const FOOTER_H = 24;
const PANEL_FLOOR = 144 + FOOTER_H + WIDGET_FRAME;
const KEEP_ALPHA = "keep-alpha";
const FLAT_WHITE = "on-white";
// 齿轮图标（同「加载图像」右下角那颗）：字体里的 ⚙ 各系统渲染不一，用 SVG 画。
const GEAR_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M19.4 13a7.7 7.7 0 0 0 .05-1 7.7 7.7 0 0 0-.05-1l2.1-1.6a.5.5 0 0 0 .12-.64l-2-3.46a.5.5 0 0 0-.6-.22l-2.5 1a7.3 7.3 0 0 0-1.73-1l-.38-2.65A.5.5 0 0 0 13.9 2h-4a.5.5 0 0 0-.5.42l-.37 2.65c-.63.26-1.2.6-1.74 1l-2.5-1a.5.5 0 0 0-.6.22l-2 3.46a.5.5 0 0 0 .12.64L4.4 11a7.7 7.7 0 0 0 0 2L2.3 14.6a.5.5 0 0 0-.12.64l2 3.46a.5.5 0 0 0 .6.22l2.5-1c.53.42 1.11.75 1.74 1l.37 2.65a.5.5 0 0 0 .5.42h4a.5.5 0 0 0 .5-.42l.38-2.65c.63-.25 1.2-.59 1.72-1l2.5 1a.5.5 0 0 0 .6-.22l2-3.46a.5.5 0 0 0-.12-.64ZM11.9 15.2a3.2 3.2 0 1 1 0-6.4 3.2 3.2 0 0 1 0 6.4Z"/></svg>';
// 两个导出节点共用同一个模块：设置浮层全局互斥，避免 300px 面板互相遮挡。
let sharedPanel = null; // { node, state, config, panel, abort }
// 两个 controller 也共用一份输出监听与一个 250ms 定时器（各建一个会白跑一半遍历）。
const watched = new Set(); // { node, config, ctx }
let outputTimer = null;

function stopOutputWatch() {
  if (!watched.size && outputTimer) {
    clearInterval(outputTimer);
    outputTimer = null;
  }
}

// Nodes 2.0 下节点实例会自带 onExecuted，挂在 nodeType.prototype 上的链不保证被调；
// 这里直接比对 app.nodeOutputs 里的图片数组引用（250ms 一次，通常只有 1~2 个节点），
// 两种渲染模式都能把结果及时填进黑框；onExecuted / onNodeOutputsUpdated 仍作即时触发。
function syncOutputs() {
  if (!watched.size) {
    stopOutputWatch();
    return;
  }
  for (const entry of watched) {
    const { node, config, ctx } = entry;
    const state = node[config.stateKey];
    if (!state || state.disposed) continue;
    const key = outputKey(node, app.rootGraph ?? app.graph);
    const data = app.nodeOutputs?.[key] ?? app.nodeOutputs?.[String(node.id)];
    const images = Array.isArray(data?.images) ? data.images : null;
    // 我们的回执必带 ui.text（落盘路径列表）；LoadImage 等其它节点的旧输出没有 text，
    // 且基线比对 text 引用，避免清空画布后新节点复用旧 id 时把上一次结果误显示出来。
    const text = Array.isArray(data?.text) ? data.text : null;
    if (text && text !== state.lastOutputText && images && images !== state.lastOutputImages) {
      state.lastOutputText = text;
      state.lastOutputImages = images;
      showPreview(ctx, node, images, text);
    }
  }
}

function ensureOutputWatch() {
  if (!outputTimer) outputTimer = setInterval(syncOutputs, 250);
}

function widgetOf(node, name) {
  return (node.widgets ?? []).find((widget) => widget.name === name) ?? null;
}

function isFloatWidget(widget) {
  const precision = widget?.options?.precision;
  if (precision !== undefined) return Number(precision) > 0;
  const step = widget?.options?.step2 ?? widget?.options?.round;
  return step !== undefined ? !Number.isInteger(Number(step)) : !Number.isInteger(Number(widget?.value));
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

// ---------------------------------------------------------------- 样式

function ensureCss() {
  if (document.getElementById(CSS_ID)) return;
  const style = document.createElement("style");
  style.id = CSS_ID;
  style.textContent = `
/* 设置浮层：复用 .qgtools-card-* 行样式，挂 body 的 fixed 面板 */
.qgtools-export-panel{position:fixed;z-index:10000;width:300px;max-width:calc(100vw - 16px);max-height:calc(100vh - 16px);overflow-y:auto;display:flex;flex-direction:column;gap:5px;padding:8px 10px 10px;box-sizing:border-box;border:1px solid #3a4047;border-radius:8px;background:#1c2227;color:#d5e2e7;font:12px/1.3 ${FONT};box-shadow:0 10px 30px rgba(0,0,0,.55)}
.qgtools-export-panel *{box-sizing:border-box}
.qgtools-export-head{display:flex;align-items:center;justify-content:space-between;gap:8px;height:22px;flex:none;margin-bottom:2px}
.qgtools-export-title{color:#9baab2;font:600 11px/1 ${FONT};letter-spacing:.04em}
.qgtools-export-close{width:22px;height:22px;flex:none;display:grid;place-items:center;padding:0;border:1px solid transparent;border-radius:5px;background:transparent;color:#9baab2;font:14px/1 ${FONT};cursor:pointer}
.qgtools-export-close:hover{border-color:#333c42;color:#fff}
.qgtools-export-panel .qgtools-card-row{width:100%}
/* 节点内自绘面板：舞台外再套一层方案色细边内容框（同「加载图像」.qgtools-load-panel），
   包住黑色舞台与下方底栏；里面才是「图像对比」同款的黑色舞台。 */
.qgtools-export-root{box-sizing:border-box;width:100%;height:100%;display:flex;flex-direction:column;gap:${ROOT_GAP}px;padding:4px 6px 6px;border:1px solid var(--qg-accent-hair, rgba(0,180,170,.22));border-radius:8px;background:rgba(0,0,0,.28);color:#dbe8ee;font:11px/1.35 ${FONT};overflow:hidden}
.qgtools-export-stage{position:relative;flex:1 1 auto;min-height:112px;overflow:hidden;border:1px solid var(--qg-accent-line, rgba(0,180,170,.34));border-radius:6px;background:#000;box-shadow:inset 0 0 0 1px rgba(255,255,255,.025);touch-action:none}
.qgtools-export-stage img{position:absolute;inset:0;width:100%;height:100%;object-fit:contain;user-select:none;-webkit-user-drag:none}
.qgtools-export-stage.is-empty img{visibility:hidden}
.qgtools-export-status{position:absolute;left:7px;top:7px;z-index:3;max-width:calc(100% - 112px);padding:3px 6px;border-radius:4px;background:rgba(0,0,0,.7);color:#bfd3dc;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;pointer-events:none;backdrop-filter:blur(4px)}
.qgtools-export-status:empty{display:none}
.qgtools-export-stage.is-empty .qgtools-export-status{left:50%;top:50%;max-width:82%;transform:translate(-50%,-50%);color:#7f939e;text-align:center;white-space:normal}
.qgtools-export-footer{display:flex;align-items:center;gap:8px;flex:none;height:${FOOTER_H}px}
.qgtools-export-caption{flex:none;height:${FOOTER_H}px;overflow:hidden;color:#9baab2;font-size:10px;line-height:${FOOTER_H}px;text-align:left;white-space:nowrap}
.qgtools-export-info{flex:1;min-width:0;height:${FOOTER_H}px;overflow:hidden;color:#9baab2;font-size:10px;line-height:${FOOTER_H}px;text-align:center;white-space:nowrap;text-overflow:ellipsis}
/* 右下角小齿轮：19px 方块 + SVG，同「加载图像」底栏那颗 */
.qgtools-export-settings{box-sizing:border-box;flex:none;width:19px;height:19px;display:grid;place-items:center;padding:0;border:1px solid #333c42;border-radius:5px;background:#141a1e;color:#9baab2;cursor:pointer;user-select:none;transition:border-color .12s,color .12s}
.qgtools-export-settings:hover{border-color:var(--qg-accent, ${BRAND});color:#fff}
.qgtools-export-settings.on{border-color:var(--qg-accent, ${BRAND});color:var(--qg-accent, ${BRAND})}
.qgtools-export-settings svg{display:block;width:12px;height:12px;fill:currentColor;pointer-events:none}
`;
  document.head.append(style);
}

// ---------------------------------------------------------------- 面板行

function buildPanelRows(ctx, node, panel) {
  const entries = [];
  for (const row of ctx.config.rows()) {
    const name = row.widget;
    const widget = widgetOf(node, name);
    if (!widget) continue;
    const line = el("div", "qgtools-card-row" + (row.tightLabel ? " tight-label" : ""));
    const label = el("span", "qgtools-card-label", row.label ?? name);
    label.title = row.title ?? widgetTooltip(node, name, widget);
    line.append(label);
    const control = el("div", "qgtools-card-control");
    const entry = { row, element: line, label, baseTitle: label.title, sync: () => {} };

    if (row.kind === "segment") {
      const seg = el("div", "qgtools-card-seg");
      const buttons = new Map();
      for (const value of comboValues(widget)) {
        const button = el("button", "", row.labels?.[value] ?? String(value));
        button.type = "button";
        button.title = row.titles?.[value] ?? String(value);
        button.addEventListener("click", () => ctx.setWidget(node, name, value));
        seg.append(button);
        buttons.set(value, button);
      }
      control.append(seg);
      entry.sync = (values) => {
        for (const [value, button] of buttons) button.classList.toggle("on", values[name] === value);
      };
    } else if (row.kind === "scrub") {
      const isFloat = isFloatWidget(widget);
      const steps = scrubSteps(widget.options, isFloat, false);
      const scrub = makeScrubInput({
        value: Number(widget.value) || 0,
        min: Number(widget.options?.min ?? -Infinity),
        max: Number(widget.options?.max ?? Infinity),
        step: steps.step,
        fineStep: steps.fineStep,
        decimals: steps.decimals,
        title: row.title ?? widgetTooltip(node, name, widget),
        onChange: (next) => ctx.setWidget(node, name, isFloat ? next : roundHalfAway(next), { settle: false }),
        onSettle: () => notifyQgChange(),
      });
      const field = el("div", "qgtools-card-field");
      field.append(scrub.root);
      control.append(field);
      entry.sync = (values) => scrub.set(Number(values[name]) || 0);
    } else {
      const field = el("div", "qgtools-card-field");
      const input = el("input", "qgtools-card-text");
      input.type = "text";
      input.placeholder = row.placeholder ?? "";
      input.title = row.title ?? widgetTooltip(node, name, widget);
      input.spellcheck = false;
      const commit = () => {
        if (input.value !== String(widgetOf(node, name)?.value ?? "")) ctx.setWidget(node, name, input.value);
      };
      input.addEventListener("change", commit);
      input.addEventListener("blur", commit);
      input.addEventListener("keydown", (event) => {
        keepKeyInField(event);
        if (event.key === "Enter") input.blur();
        if (event.key === "Escape") {
          input.value = String(widgetOf(node, name)?.value ?? "");
          input.blur();
        }
      });
      field.append(input);
      control.append(field);
      entry.sync = (values) => {
        if (document.activeElement !== input) input.value = String(values[name] ?? "");
      };
    }

    if (row.button) {
      const button = el("button", "qgtools-card-btn", row.button.text);
      button.type = "button";
      button.title = row.button.title ?? "";
      button.addEventListener("click", () => row.button.onClick?.(node));
      control.append(button);
    }
    line.append(control);
    panel.append(line);
    entries.push(entry);
  }
  return entries;
}

function refreshPanel(ctx, node) {
  const state = node[ctx.config.stateKey];
  if (!state?.panel || !state.entries) return;
  const values = Object.fromEntries(ctx.config.widgets.map((name) => [name, widgetOf(node, name)?.value]));
  for (const entry of state.entries) {
    const muted = typeof entry.row.mute === "function" && entry.row.mute(values) === true;
    entry.element.classList.toggle("muted", muted);
    const hint = muted ? (entry.row.muteTitle ?? "") : "";
    entry.element.title = hint;
    entry.label.title = hint || entry.baseTitle;
    entry.sync(values);
  }
}

// ---------------------------------------------------------------- 输出解析与预览

// ui.text 里是每次写盘得到的完整路径；QG_ExportImage 每行一条路径，
// QG_ExportImageList 的 text[0] 是多行路径拼起来的字符串，末尾可能还有提示行。
// 统一拆行、滤掉 [QG-tools] 提示，取最后一条真实路径的文件名。
function lastWritten(text, fallback) {
  const lines = [];
  for (const item of Array.isArray(text) ? text : []) {
    if (typeof item !== "string") continue;
    for (const raw of item.split(/\r?\n/)) {
      const line = raw.trim();
      if (line && !line.startsWith("[QG-tools]")) lines.push(line);
    }
  }
  const written = lines.length ? lines[lines.length - 1] : "";
  return { written, name: (written.split(/[\\/]/).pop() || fallback || "").trim() };
}

function showPreview(ctx, node, files, text) {
  const state = node[ctx.config.stateKey];
  if (!state || state.disposed || !state.stage) return;
  const previewErrorText = () => zhPair("Preview unavailable", "预览加载失败");
  const file = Array.isArray(files) ? files.find((item) => item?.filename) : null;
  state.refs = file ?? null;
  if (!file) {
    state.stage.classList.add("is-empty");
    state.status.textContent = ctx.config.emptyText();
    if (state.image) state.image.removeAttribute("src");
    state.caption.textContent = "";
    state.info.textContent = "";
    state.info.title = "";
    return;
  }
  state.status.textContent = "";
  // 底栏中间显示落盘文件名 + 导出格式（如 ComfyUI_00001_.jpg · JPEG）。
  const { written, name } = lastWritten(text, file.filename);
  const format = String(widgetOf(node, "format")?.value ?? "").trim();
  state.info.textContent = name ? (format ? `${name} · ${format}` : name) : "";
  state.info.title = written || name;
  const url = api.apiURL(`/view?${mediaViewQuery(file, file.type || "output")}`);
  // 同一 URL 重复显示时浏览器不会重发 load/error，主动按当前加载结果同步舞台状态，
  // 避免坏图失败后留下纯黑无提示的空舞台。
  if (state.image.getAttribute("src") !== url) {
    state.image.src = url;
  } else if (state.image.complete) {
    state.stage.classList.toggle("is-empty", !state.image.naturalWidth);
    state.status.textContent = state.image.naturalWidth ? "" : previewErrorText();
    state.caption.textContent = state.image.naturalWidth
      ? `${state.image.naturalWidth} × ${state.image.naturalHeight}`
      : "";
  }
}

// ---------------------------------------------------------------- 浮层面板

function makeController(config) {
  const ctx = {
    config,
    setWidget(node, name, value, { settle = true } = {}) {
      const widget = widgetOf(node, name);
      if (!widget || widget.value === value) return;
      commitWidgetValue(node, widget, value, app?.canvas ?? null);
      node.graph?.setDirtyCanvas?.(true, true);
      refreshPanel(ctx, node);
      if (settle) notifyQgChange();
    },
    refresh: (node) => refreshPanel(ctx, node),
    showPreview: (node, files, text) => showPreview(ctx, node, files, text),
    syncOutputs,
  };

  const NODE_MIN_WIDTH = sizeFor(config.nodeClass).minW || 260;
  const NODE_MIN_SIZE = [NODE_MIN_WIDTH, 220];
  // 新建尺寸与「图像对比」同一套公式（web/image_compare/index.js）。
  const DEFAULT_NODE_SIZE = [
    sizeFor(config.nodeClass).w,
    responsivePreviewHeight(sizeFor(config.nodeClass).w, 132, 520) + 12 + 24 + 60,
  ];

  // 「选择文件夹」按钮：弹目录浏览，选中的路径写回 save_path 控件。
  function browseFolder(node) {
    const current = String(widgetOf(node, "save_path")?.value ?? "").trim();
    openFolderBrowser({
      start: isAbsolutePath(current) ? current : "",
      onPick: (path) => {
        const widget = widgetOf(node, "save_path");
        if (!widget || String(widget.value ?? "") === path) return;
        commitWidgetValue(node, widget, path, app?.canvas ?? null);
        node.graph?.setDirtyCanvas?.(true, true);
        notifyQgChange();
        refreshPanel(ctx, node);
      },
    });
  }

  // JPEG 收不了透明：值停在「保留透明」就落回白底。挂在 format / alpha_mode 的
  // callback 上，浮层点选和外部改值两条路都兜住。
  function normalize(node) {
    const format = widgetOf(node, "format")?.value;
    const alpha = widgetOf(node, "alpha_mode");
    if (format === "JPEG" && alpha && alpha.value === KEEP_ALPHA) {
      commitWidgetValue(node, alpha, FLAT_WHITE, app?.canvas ?? null);
    }
  }

  function closeActivePanel() {
    const active = sharedPanel;
    if (!active) return;
    sharedPanel = null;
    try { active.abort.abort(); } catch { /* 忽略 */ }
    try { active.panel.remove(); } catch { /* 忽略 */ }
    const state = active.state;
    if (state) {
      state.panel = null;
      state.entries = null;
      state.panelClose = null;
      state.settingsButton?.classList.remove("on");
    }
  }

  function closePanel(node) {
    if (sharedPanel && sharedPanel.node === node) closeActivePanel();
  }

  // 面板的锚点（屏幕坐标）：底栏齿轮按钮的真实矩形。
  function anchorRect(node, cfg) {
    const button = node[cfg.stateKey]?.settingsButton;
    if (!button?.isConnected) return null;
    const r = button.getBoundingClientRect();
    return { left: r.left, right: r.right, top: r.top, bottom: r.bottom };
  }

  function placePanel() {
    const active = sharedPanel;
    if (!active) return;
    const anchor = anchorRect(active.node, active.config);
    if (!anchor) return;
    const panel = active.panel;
    const box = panel.getBoundingClientRect();
    const width = box.width || 300;
    const height = box.height || 240;
    // 优先向按钮左上方展开（贴着右下角）；右边 / 上面放不下就翻到另一侧并夹在视口内。
    let left = anchor.right - width;
    left = Math.max(8, Math.min(window.innerWidth - width - 8, left));
    let top = anchor.top - height - 6;
    if (top < 8) top = anchor.bottom + 6;
    if (top + height > window.innerHeight - 8) top = Math.max(8, window.innerHeight - height - 8);
    panel.style.left = `${Math.round(left)}px`;
    panel.style.top = `${Math.round(top)}px`;
  }

  function openPanel(node) {
    const state = node[config.stateKey];
    if (!state || state.disposed || state.panel) return;
    closeActivePanel();
    ensureCss();
    ensureCardCss();

    const panel = el("div", "qgtools-export-panel");
    panel.dataset.qgExportPanel = "1";
    panel.setAttribute("role", "dialog");
    const title = config.title();
    panel.setAttribute("aria-label", title);

    const head = el("div", "qgtools-export-head");
    head.append(el("span", "qgtools-export-title", title));
    const closeX = el("button", "qgtools-export-close", "×");
    closeX.type = "button";
    closeX.title = zhPair("Close", "关闭");
    closeX.setAttribute("aria-label", closeX.title);
    closeX.addEventListener("click", () => closePanel(node));
    head.append(closeX);
    panel.append(head);

    // 面板里的指针 / 滚轮别漏到画布上（其余空白处由「点外面关闭」处理）。
    panel.addEventListener("pointerdown", (event) => {
      if (event.target.closest?.("button,input,select,textarea,.qgtools-scrub")) event.stopPropagation();
    });
    panel.addEventListener("wheel", (event) => event.stopPropagation(), { passive: true });

    state.settingsButton?.classList.add("on");
    state.panel = panel;
    state.entries = buildPanelRows(ctx, node, panel);
    panel.style.left = "-9999px";
    panel.style.top = "0px";
    document.body.append(panel);

    const abort = new AbortController();
    sharedPanel = { node, state, config, panel, abort };
    state.panelClose = () => closePanel(node);

    // 点面板外 / 其它设置按钮 / 文件夹弹窗：点外面才关（另一个导出节点的设置按钮
    // 会先 closeActivePanel，保证同一时刻最多一个浮层）。
    document.addEventListener(
      "pointerdown",
      (event) => {
        if (!sharedPanel || sharedPanel.node !== node) return;
        const target = event.target;
        if (target?.closest?.(".qgtools-export-panel, .qgtools-export-settings, .qgtools-fb-overlay")) return;
        closePanel(node);
      },
      { capture: true, signal: abort.signal },
    );
    window.addEventListener(
      "keydown",
      (event) => {
        if (event.key !== "Escape" || !sharedPanel || sharedPanel.node !== node) return;
        // 文件夹弹窗开着时 Esc 先关它，面板留着。
        if (document.querySelector(".qgtools-fb-overlay")) return;
        event.stopPropagation();
        closePanel(node);
      },
      { capture: true, signal: abort.signal },
    );
    window.addEventListener("resize", placePanel, { signal: abort.signal });

    refreshPanel(ctx, node);
    placePanel();
    requestAnimationFrame(placePanel);
  }

  function togglePanel(node) {
    const state = node[config.stateKey];
    if (!state) return;
    if (state.panel) closePanel(node);
    else openPanel(node);
  }

  function makeSettingsButton(onClick) {
    ensureCss();
    const button = el("button", "qgtools-export-settings");
    button.type = "button";
    button.title = config.title();
    button.setAttribute("aria-label", button.title);
    button.innerHTML = GEAR_SVG;
    button.addEventListener("pointerdown", (event) => {
      event.stopPropagation();
      event.preventDefault();
    });
    button.addEventListener("pointerup", (event) => event.stopPropagation());
    button.addEventListener("dblclick", (event) => event.stopPropagation());
    button.addEventListener("click", (event) => {
      event.stopPropagation();
      try { onClick(); } catch (error) { console.error(`[QG-tools] ${config.nodeClass} 设置按钮出错：`, error); }
    });
    return button;
  }

  function buildPanel(node) {
    const existing = node[config.stateKey];
    if (existing && !existing.disposed && existing.root && existing.widget?.element?.isConnected !== false) return existing;
    ensureCss();
    ensureCardCss();

    const root = el("div", "qgtools-export-root");
    const stage = el("div", "qgtools-export-stage is-empty");
    const image = el("img", "qgtools-export-img");
    image.alt = "";
    const status = el("div", "qgtools-export-status", config.emptyText());
    stage.append(image, status);
    const footer = el("div", "qgtools-export-footer");
    const caption = el("div", "qgtools-export-caption");
    const info = el("div", "qgtools-export-info");
    footer.append(caption, info);

    const state = existing && !existing.disposed ? existing : (node[config.stateKey] = {
      version: config.version ?? 4,
      node,
      rows: null,
      entries: null,
      panel: null,
      panelClose: null,
      configured: false,
      disposed: false,
    });
    const settings = makeSettingsButton(() => togglePanel(node));
    footer.append(settings);
    root.append(stage, footer);

    const widget = node.addDOMWidget(config.panelWidget, "qgtools_export", root, {
      serialize: false,
      hideOnZoom: false,
      getMinHeight: () => PANEL_FLOOR,
    });
    keepDomWidgetWidthAuto(widget);
    widget.serialize = false;

    Object.assign(state, {
      root, stage, image, status, footer, caption, info, settingsButton: settings, widget,
      refs: null,
    });
    fillNodeHeight(widget, {
      minWidth: () => NODE_MIN_WIDTH,
      minHeight: PANEL_FLOOR,
      minNodeSize: NODE_MIN_SIZE,
      exactMinWidth: true,
    });

    image.addEventListener("load", () => {
      if (!state.image?.naturalWidth) return;
      state.stage.classList.remove("is-empty");
      state.caption.textContent = `${state.image.naturalWidth} × ${state.image.naturalHeight}`;
    });
    image.addEventListener("error", () => {
      state.stage.classList.add("is-empty");
      state.status.textContent = zhPair("Preview unavailable", "预览加载失败");
      state.caption.textContent = "";
    });
    settings.addEventListener("click", () => settings.blur());

    // 记下节点创建时 app.nodeOutputs 里的图片引用作为基线：清空画布后新节点若复用了
    // 旧节点 id，不能把上一次执行的残留输出误显示到新节点上；只有之后新执行产生新的
    // 图片数组引用才刷新舞台。
    const curData = app.nodeOutputs?.[outputKey(node, app.rootGraph ?? app.graph)] ?? app.nodeOutputs?.[String(node.id)];
    state.lastOutputImages = Array.isArray(curData?.images) ? curData.images : null;
    state.lastOutputText = Array.isArray(curData?.text) ? curData.text : null;

    // 前端自带的预览区（经典 $$canvas-image-preview + Vue NodeContent 图）会再画一遍，
    // 这里统一抑制，只留自绘舞台。
    suppressCoreImagePreview(node, () => syncOutputs());
    return state;
  }

  function hideOriginalWidgets(node) {
    for (const name of config.widgets) {
      const widget = widgetOf(node, name);
      if (widget) hideWidget(widget);
    }
  }

  // 新建节点时前端有时会把宽度拨回默认 270：尺寸表里的 w 要在创建和 onAdded
  // 时都补一遍；读档（onConfigure 之后）和用户自己拖过的宽不动。
  function pinNewNodeWidth(node) {
    const state = node[config.stateKey];
    if (!state || state.disposed || state.configured) return;
    const width = sizeFor(config.nodeClass).w;
    if (!width) return;
    const current = Number(node.size?.[0]);
    if (Number.isFinite(current) && Math.abs(current - width) > 0.5) {
      const height = Number(node.size?.[1]);
      const keep = Number.isFinite(height) && height > 0 ? height : (sizeFor(config.nodeClass).h || 0);
      if (typeof node.setSize === "function") node.setSize([width, keep]);
      else node.size[0] = width;
    }
  }

  function disposeNode(node) {
    const state = node[config.stateKey];
    if (!state || state.disposed) return;
    state.disposed = true;
    closePanel(node);
    if (state.watchEntry) watched.delete(state.watchEntry);
    state.watchEntry = null;
    stopOutputWatch();
  }

  function mount(node) {
    const existing = node[config.stateKey];
    if (existing && !existing.disposed && existing.root) {
      pinNewNodeWidth(node);
      if (!existing.watchEntry) existing.watchEntry = { node, config, ctx };
      watched.add(existing.watchEntry);
      return;
    }
    ensureCss();
    ensureCardCss();
    const state = buildPanel(node);
    hideOriginalWidgets(node);

    // 参数互通 + 浮层跟随外部改值（读档 / 撤销 / normalize）。
    for (const name of config.widgets) {
      const widget = widgetOf(node, name);
      if (!widget || widget.__qgExportWatch) continue;
      widget.__qgExportWatch = true;
      chainCallback(widget, "callback", () => refreshPanel(ctx, node));
    }
    for (const name of ["format", "alpha_mode"]) {
      const widget = widgetOf(node, name);
      if (!widget || widget.__qgExportNormalize) continue;
      widget.__qgExportNormalize = true;
      chainCallback(widget, "callback", () => normalize(node));
    }
    chainCallback(node, "onConfigure", function () {
      state.configured = true;
      config.onConfigure?.(this, ctx);
      normalize(this);
      refreshPanel(ctx, this);
      queueMicrotask(() => syncOutputs());
    });
    chainCallback(node, "onExecuted", function (message) {
      if (Array.isArray(message?.ui?.text) && message.ui.text.length) showPreview(ctx, this, message.ui.images, message.ui.text);
      app.canvas?.setDirty?.(true, true);
    });
    chainCallback(node, "onRemoved", function () {
      disposeNode(this);
    });

    // 按尺寸表把新建节点的宽度钉回 w；前端异步把宽度拨回 270 的场合，首帧再补一次。
    pinNewNodeWidth(node);
    requestAnimationFrame(() => {
      try { pinNewNodeWidth(node); } catch { /* 节点可能已被删 */ }
    });

    state.watchEntry = { node, config, ctx };
    watched.add(state.watchEntry);
    ensureOutputWatch();
  }

  return {
    DEFAULT_NODE_SIZE,
    browse: browseFolder,
    registerNode(nodeType, nodeData) {
      if (nodeData?.name !== config.nodeClass) return;
      chainCallback(nodeType.prototype, "onNodeCreated", function () {
        mount(this);
        // 新建节点默认尺寸与「图像对比」对齐；读档时 onConfigure 会恢复存档尺寸。
        this.setSize?.([
          Math.max(DEFAULT_NODE_SIZE[0], this.size?.[0] ?? 0),
          Math.max(DEFAULT_NODE_SIZE[1], this.size?.[1] ?? 0),
        ]);
      });
      // 复制粘贴 / 撤销重做 / 子图进出都会走 onAdded —— 只挂 onNodeCreated 会漏。
      chainCallback(nodeType.prototype, "onAdded", function () {
        mount(this);
      });
    },
    setup() {
      onRenderModeSwitch(() => closeActivePanel());
      // 排查用：控制台 __qgExportImage / __qgExportImageList 一看就知道扩展装没装
      window[config.debugName] = {
        version: config.version ?? 4,
        browse: (node) => browseFolder(node),
        open: (node) => openPanel(node),
        close: (node) => closePanel(node),
        toggle: (node) => togglePanel(node),
        panelOpen: () => Boolean(sharedPanel && sharedPanel.config === config && sharedPanel.panel?.isConnected),
      };
    },
    onNodeOutputsUpdated() {
      setTimeout(() => {
        syncOutputs();
      }, 0);
    },
  };
}

export { makeController };
