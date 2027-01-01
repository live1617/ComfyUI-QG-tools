/**
 * QG 修图卡片 —— QG_ConditionalResize / QG_RetouchPrompt 的紧凑自绘卡片。
 * 来源：作者自有插件 ComfyUI-QG-Retouch v0.2.6 / js/qg_retouch_cards.js，合并进 QG-tools。
 * 适配：复用共享 widget_visibility / node_width；扩展名 QG.RetouchCards，
 * CSS_ID / CARD_WIDGET 带 qg_tools_ 前缀避免冲突。
 */
// 后端 schema 完全不动：节点仍保留标准 widget、输入输出端口，
// 卡片只是把它们隐藏，并在一个 addDOMWidget 里画更紧凑的界面。
// 所有控件都直接读写标准 widget.value 并触发其 callback，所以
// 保存 / 加载、撤销、widget-to-input 连线、API 提交都照常工作，
// 也绕开了 ComfyUI 0.50.0 后端把 MultiCombo 的 list 值误判为连线的问题。
import { app } from "/scripts/app.js";
import { sizeFor } from "../shared/node_width.mjs?v=202701011340";
import { hideWidget, hideInputsInDef } from "../shared/widget_visibility.mjs?v=202701011340";
import { zhPair } from "../shared/index.mjs?v=202701011340";

const CARD_WIDGET = "qg_tools_retouch_card";
const CSS_ID = "qg-tools-retouch-card-css";

const CARDS = {
  QG_RetouchPrompt: {
    widgets: ["scene", "target", "text_from", "text_to", "keep", "extra", "language"],
    height: 274,
    mount: mountPromptCard,
  },
  QG_ConditionalResize: {
    widgets: ["edge", "max_size", "upscale_method", "align_to", "tolerance"],
    height: 216,
    mount: mountResizeCard,
  },
};

const KEEP_OPTIONS = [
  "面部身份与五官", "发型", "姿势与表情", "背景",
  "画面文字", "光线与色调", "构图与视角",
];
// 场景 / 边 / 语言的下拉值统一英文 key（与后端一致），界面仍显示中文标签。
// SCENE_LABELS 与后端 nodes_prompt.py 的 SCENE_ZH 一一对应。
const SCENE_LABELS = {
  remove_object: "去杂物", replace_background: "换背景", change_outfit: "换装",
  light_retouch: "轻度精修", restore_old_photo: "老照片修复", replace_text: "改文字",
  color_grade: "调色", remove_watermark: "去水印", sharpen: "清晰化", custom: "自定义",
};
const SCENE_ZH_TO_EN = Object.fromEntries(
  Object.entries(SCENE_LABELS).map(([key, label]) => [label, key]),
);
const sceneKey = (value) => SCENE_ZH_TO_EN[value] ?? String(value ?? "");
const sceneLabel = (key) => SCENE_LABELS[key] ?? key;
// 与后端 nodes_prompt.py 的 SCENE_DROPS 保持一致（键为英文场景 key）。
const SCENE_DROPS = {
  remove_object: ["背景"],
  replace_background: ["背景"],
  replace_text: ["画面文字"],
  restore_old_photo: ["光线与色调"],
  color_grade: ["光线与色调"],
  remove_watermark: ["画面文字"],
};
const DEFAULT_SCENES = [
  "remove_object", "replace_background", "change_outfit", "light_retouch",
  "restore_old_photo", "replace_text", "color_grade", "remove_watermark",
  "sharpen", "custom",
];
const EDGE_LABELS = { long_side: "长边", short_side: "短边" };
const EDGE_ZH_TO_EN = { 长边: "long_side", 短边: "short_side" };
const DEFAULT_EDGES = ["long_side", "short_side"];
const LANG_LABELS = { Chinese: "中文", English: "English" };
const LANG_ZH_TO_EN = { 中文: "Chinese" };
const DEFAULT_METHODS = ["lanczos", "bicubic", "area", "bilinear", "nearest-exact"];
const DEFAULT_ALIGNS = ["1", "8", "16", "32", "64"];
const TEXT_REPLACE_RE = /^(.+?)\s*(?:改为|改成|替换为|替换成|->|→|=>)\s*(.+)$/;

function ensureCss() {
  if (document.getElementById(CSS_ID)) return;
  const style = document.createElement("style");
  style.id = CSS_ID;
  style.textContent = `
.qg-card{box-sizing:border-box;width:100%;height:100%;display:flex;flex-direction:column;gap:5px;padding:7px 8px;
  overflow:hidden;border:1px solid transparent;border-radius:10px;background:var(--qg-card,#101214);
  font:12px/1.3 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;
  color:var(--qg-ink-soft,#e0e3e5);pointer-events:none}
.qg-card-row{display:grid;grid-template-columns:60px 1fr;align-items:center;gap:8px;height:26px;flex:none;pointer-events:auto}
.qg-card-row.area{display:block;height:56px}
.qg-card-row.keep{display:block;height:auto;flex:none}
.qg-card-row.linked{opacity:.5}
.qg-card-row.linked .qg-ctl{pointer-events:none}
.qg-card-label{overflow:hidden;white-space:nowrap;text-overflow:ellipsis;color:var(--qg-label,#b4b9bd);font-size:11px;user-select:none}
.qg-ctl{display:flex;align-items:center;min-width:0;height:100%;gap:6px}
.qg-card-row.area .qg-ctl,.qg-card-row.keep .qg-ctl{display:block;height:auto}
.qg-select,.qg-text{width:100%;height:26px;box-sizing:border-box;padding:0 8px;border:1px solid transparent;
  border-radius:6px;background:var(--qg-fill,#2d3134);color:var(--qg-ink,#f6f7f8);font:500 12px system-ui,sans-serif;min-width:0}
.qg-select{cursor:pointer;appearance:none;-webkit-appearance:none;
  background-image:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='10' height='6' viewBox='0 0 10 6'%3E%3Cpath d='M1 1l4 4 4-4' fill='none' stroke='%23b4b9bd' stroke-width='1.5'/%3E%3C/svg%3E");
  background-repeat:no-repeat;background-position:right 9px center;padding-right:24px}
.qg-select:hover{background-color:var(--qg-fill-hover,#383c40)}
.qg-select:focus,.qg-text:focus,.qg-area:focus{outline:none;border-color:var(--qg-brand,#00b4aa)}
.qg-area{display:block;width:100%;height:56px;box-sizing:border-box;padding:5px 8px;border:1px solid transparent;
  border-radius:6px;background:var(--qg-fill,#2d3134);color:var(--qg-ink,#f6f7f8);
  font:12px/1.4 system-ui,sans-serif;resize:none;overflow:auto}
.qg-area::placeholder,.qg-text::placeholder{color:var(--qg-faint,#979da2);font-style:italic}
.qg-seg{display:grid;grid-auto-flow:column;grid-auto-columns:1fr;width:100%;height:26px;padding:2px;
  box-sizing:border-box;border:1px solid transparent;border-radius:6px;background:var(--qg-fill,#2d3134)}
.qg-seg button{min-width:0;border:none;border-radius:4px;background:transparent;color:var(--qg-label,#b4b9bd);
  font:600 11px/1 system-ui,sans-serif;cursor:pointer;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.qg-seg button:hover{color:var(--qg-ink-hover,#fff)}
.qg-seg button.on{background:var(--qg-brand,#00b4aa);color:var(--qg-on-brand,#04201d)}
.qg-section{display:flex;align-items:flex-end;gap:8px;height:17px;color:var(--qg-faint,#979da2);
  font:600 10px/1 system-ui,sans-serif;letter-spacing:.1em;user-select:none}
.qg-section::after{content:"";flex:1;height:1px;margin-bottom:4px;background:var(--qg-rule,#2b2f32)}
.qg-chips{display:flex;flex-wrap:wrap;gap:5px;pointer-events:auto}
.qg-chip{height:22px;padding:0 8px;border:none;border-radius:4px;
  background:var(--qg-fill,#2d3134);color:var(--qg-label,#b4b9bd);
  font:600 10px/1 system-ui,sans-serif;cursor:pointer;white-space:nowrap;user-select:none}
.qg-chip:hover{background:var(--qg-fill-hover,#383c40);color:var(--qg-ink-hover,#fff)}
.qg-chip.on{background:var(--qg-brand,#00b4aa);color:var(--qg-on-brand,#04201d)}
.qg-chip.ignored{opacity:.4;text-decoration:line-through;cursor:not-allowed}
.qg-custom-note{margin-top:4px;color:var(--qg-warn,#e0a040);font:10px system-ui,sans-serif}
`;
  document.head.append(style);
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function findWidget(node, name) {
  return node.widgets?.find((widget) => widget.name === name) ?? null;
}

function widgetLinked(node, name) {
  const slot = node.inputs?.find((input) => input?.widget?.name === name || input?.name === name);
  return Boolean(slot && slot.link !== null && slot.link !== undefined);
}

function setWidget(node, name, value) {
  const widget = findWidget(node, name);
  if (!widget || widget.value === value) return;
  const previous = widget.value;
  widget.value = value;
  widget.callback?.(value, app.canvas, node);
  node.onWidgetChanged?.(name, value, previous, widget);
  app.graph?.setDirtyCanvas?.(true, true);
}

function comboOptions(widget, fallback) {
  const raw = widget?.options?.values;
  const values = typeof raw === "function" ? raw(widget) : raw;
  return Array.isArray(values) && values.length ? values : fallback;
}

function parseKeep(value) {
  return new Set(String(value ?? "").split(/[,，、;；\n]+/).map((s) => s.trim()).filter(Boolean));
}

// 只拦会触发画布快捷键的单键输入；Ctrl/Meta/Alt 组合键（如 Ctrl+Enter 运行）放行。
function stopBareKey(event) {
  if (!event.ctrlKey && !event.metaKey && !event.altKey) event.stopPropagation();
}

function createRowBuilder(root, rowRefs) {
  return (label, name, className = "") => {
    const line = el("div", "qg-card-row" + (className ? " " + className : ""));
    if (label) line.append(el("span", "qg-card-label", label));
    const ctl = el("div", "qg-ctl");
    line.append(ctl);
    root.append(line);
    rowRefs.set(name, line);
    return ctl;
  };
}

function finalizeCard(node, root, widgetNames, sync, height) {
  root.addEventListener("pointerdown", (event) => {
    if (event.target.closest("button,input,select,textarea")) event.stopPropagation();
  });
  for (const name of widgetNames) hideWidget(findWidget(node, name));
  const minWidth = sizeFor(node.type).minW ?? 300;
  const cardWidget = node.addDOMWidget(CARD_WIDGET, CARD_WIDGET, root, {
    serialize: false,
    hideOnZoom: false,
    getMinHeight: () => height,
  });
  cardWidget.serialize = false;
  cardWidget.computeSize = (width) => [Math.max(minWidth, Number(width) || node.size?.[0] || minWidth), height];
  cardWidget.options.minNodeSize = [minWidth, 60];
  node.__qgCard = { sync };

  for (const name of widgetNames) {
    const widget = findWidget(node, name);
    if (widget) {
      const original = widget.callback;
      widget.callback = function (...args) {
        const result = original?.apply(this, args);
        queueMicrotask(sync);
        return result;
      };
    }
  }
  const chain = (hook) => {
    const original = node[hook];
    node[hook] = function (...args) {
      const result = original?.apply(this, args);
      queueMicrotask(sync);
      return result;
    };
  };
  chain("onConfigure");
  chain("onConnectionsChange");
  sync();
  return cardWidget;
}

function mountPromptCard(node) {
  ensureCss();
  const root = el("div", "qg-card");
  const rowRefs = new Map();
  const row = createRowBuilder(root, rowRefs);

  // Scene
  const sceneWidget = findWidget(node, "scene");
  const sceneSelect = el("select", "qg-select");
  sceneSelect.addEventListener("change", () => setWidget(node, "scene", sceneSelect.value));
  row("场景", "scene").append(sceneSelect);

  // Language
  const langSeg = el("div", "qg-seg");
  const langButtons = new Map();
  for (const value of ["Chinese", "English"]) {
    const button = el("button", "", LANG_LABELS[value] ?? value);
    button.type = "button";
    button.addEventListener("click", () => setWidget(node, "language", value));
    langSeg.append(button);
    langButtons.set(value, button);
  }
  row("语言", "language").append(langSeg);

  // Target (multiline)
  const targetArea = el("textarea", "qg-area");
  targetArea.placeholder = zhPair("Content to retouch; leave blank for the scene default", "要改的内容，留空用场景默认描述");
  targetArea.spellcheck = false;
  targetArea.addEventListener("input", () => setWidget(node, "target", targetArea.value));
  targetArea.addEventListener("keydown", (event) => {
    if (event.key === "Escape") targetArea.blur();
    stopBareKey(event);
  });
  row("", "target", "area").append(targetArea);

  // 改文字专用：原文字 / 新文字双输入
  const makeEditInput = (name, placeholder) => {
    const input = el("input", "qg-text");
    input.type = "text";
    input.placeholder = placeholder;
    input.spellcheck = false;
    const commit = () => setWidget(node, name, input.value);
    input.addEventListener("change", commit);
    input.addEventListener("blur", commit);
    input.addEventListener("keydown", (event) => {
      if (event.key === "Enter") input.blur();
      if (event.key === "Escape") {
        input.value = String(findWidget(node, name)?.value ?? "");
        input.blur();
      }
      stopBareKey(event);
    });
    return input;
  };
  const textFromInput = makeEditInput("text_from", "画面中现有的文字，如：划痕");
  row("原文字", "text_from").append(textFromInput);
  const textToInput = makeEditInput("text_to", "要改成的新文字，如：花海");
  row("新文字", "text_to").append(textToInput);

  // Keep chips
  root.append(el("div", "qg-section", "保留项 · 点击切换"));
  const keepCtl = row("", "keep", "keep");
  const chipsWrap = el("div", "qg-chips");
  keepCtl.append(chipsWrap);
  const customNote = el("div", "qg-custom-note");
  keepCtl.append(customNote);
  const chipButtons = new Map();
  for (const name of KEEP_OPTIONS) {
    const chip = el("button", "qg-chip", name);
    chip.type = "button";
    chip.addEventListener("click", () => {
      if (chip.classList.contains("ignored")) return;
      const selected = parseKeep(findWidget(node, "keep")?.value);
      if (selected.has(name)) selected.delete(name);
      else selected.add(name);
      setWidget(node, "keep", KEEP_OPTIONS.filter((item) => selected.has(item)).join("、"));
      sync();
    });
    chipsWrap.append(chip);
    chipButtons.set(name, chip);
  }

  // Extra
  const extraInput = el("input", "qg-text");
  extraInput.type = "text";
  extraInput.placeholder = zhPair("Appended to the end of the prompt", "追加在指令末尾");
  extraInput.spellcheck = false;
  const commitExtra = () => setWidget(node, "extra", extraInput.value);
  extraInput.addEventListener("change", commitExtra);
  extraInput.addEventListener("blur", commitExtra);
  extraInput.addEventListener("keydown", (event) => {
    if (event.key === "Enter") extraInput.blur();
    if (event.key === "Escape") {
      extraInput.value = String(findWidget(node, "extra")?.value ?? "");
      extraInput.blur();
    }
    stopBareKey(event);
  });
  row("补充", "extra").append(extraInput);

  // 旧工作流常在 target 里写「划痕改为花海」，首次进入改文字场景时自动拆成双输入
  let textEditMigrated = false;
  function migrateTextEdit(vals) {
    if (textEditMigrated) return;
    textEditMigrated = true;
    if (sceneKey(vals.scene ?? "") !== "replace_text") return;
    if (String(vals.text_from ?? "").trim() || String(vals.text_to ?? "").trim()) return;
    const raw = String(vals.target ?? "").trim().replace(/^[“"']|[”"']$/g, "");
    const match = raw.match(TEXT_REPLACE_RE);
    if (match) {
      const clean = (s) => s.trim().replace(/^[“"']|[”"']$/g, "");
      setWidget(node, "text_from", clean(match.group(1)));
      setWidget(node, "text_to", clean(match.group(2)));
      queueMicrotask(sync);
    }
  }

  function sync() {
    const vals = Object.fromEntries((node.widgets ?? []).map((widget) => [widget.name, widget.value]));
    migrateTextEdit(vals);
    const scene = sceneKey(vals.scene ?? "");
    const drops = new Set(SCENE_DROPS[scene] ?? []);

    const isTextEdit = scene === "replace_text";
    for (const [name, line] of rowRefs) {
      const hide = (name === "target" && isTextEdit)
        || ((name === "text_from" || name === "text_to") && !isTextEdit);
      line.style.display = hide ? "none" : "";
    }

    const options = comboOptions(sceneWidget, DEFAULT_SCENES);
    sceneSelect.textContent = "";
    for (const value of options) {
      const key = sceneKey(value);
      const option = el("option", "", sceneLabel(key));
      option.value = key;
      sceneSelect.append(option);
    }
    sceneSelect.value = scene;

    const language = LANG_ZH_TO_EN[vals.language] ?? String(vals.language ?? "Chinese");
    for (const [value, button] of langButtons) {
      button.classList.toggle("on", language === value);
    }

    if (document.activeElement !== targetArea) targetArea.value = String(vals.target ?? "");
    if (document.activeElement !== textFromInput) textFromInput.value = String(vals.text_from ?? "");
    if (document.activeElement !== textToInput) textToInput.value = String(vals.text_to ?? "");
    if (document.activeElement !== extraInput) extraInput.value = String(vals.extra ?? "");

    const selected = parseKeep(vals.keep);
    for (const [name, chip] of chipButtons) {
      const ignored = drops.has(name);
      chip.classList.toggle("ignored", ignored);
      chip.classList.toggle("on", !ignored && selected.has(name));
      chip.setAttribute("aria-disabled", ignored ? "true" : "false");
      chip.title = ignored
        ? zhPair("This scene ignores this item, so it is skipped", `「${sceneLabel(scene)}」场景自动忽略该项，避免指令矛盾`)
        : selected.has(name)
          ? zhPair("Click to stop keeping it", "点击取消保留")
          : zhPair("Click to keep it", "点击加入保留");
    }
    const custom = [...selected].filter((item) => !KEEP_OPTIONS.includes(item));
    customNote.textContent = custom.length
      ? zhPair(`Other items you kept: ${custom.join(", ")}`, `另有自定义保留项：${custom.join("、")}`)
      : "";

    for (const [name, line] of rowRefs) line.classList.toggle("linked", widgetLinked(node, name));
  }

  return finalizeCard(node, root, CARDS.QG_RetouchPrompt.widgets, sync, CARDS.QG_RetouchPrompt.height);
}

function mountResizeCard(node) {
  ensureCss();
  const root = el("div", "qg-card");
  const rowRefs = new Map();
  const row = createRowBuilder(root, rowRefs);

  const makeSeg = (name, fallback, labels = null) => {
    const seg = el("div", "qg-seg");
    const buttons = new Map();
    for (const value of comboOptions(findWidget(node, name), fallback)) {
      const button = el("button", "", labels?.[value] ?? value);
      button.type = "button";
      button.addEventListener("click", () => setWidget(node, name, value));
      seg.append(button);
      buttons.set(String(value), button);
    }
    return { seg, buttons };
  };

  const makeInt = (name, min, max) => {
    const input = el("input", "qg-text");
    input.type = "text";
    input.inputMode = "numeric";
    input.spellcheck = false;
    const commit = () => {
      const raw = Number.parseInt(input.value, 10);
      if (!Number.isFinite(raw)) {
        input.value = String(findWidget(node, name)?.value ?? "");
        return;
      }
      const value = Math.min(max, Math.max(min, raw));
      input.value = String(value);
      setWidget(node, name, value);
    };
    input.addEventListener("change", commit);
    input.addEventListener("blur", commit);
    input.addEventListener("keydown", (event) => {
      if (event.key === "Enter") input.blur();
      if (event.key === "Escape") {
        input.value = String(findWidget(node, name)?.value ?? "");
        input.blur();
      }
      stopBareKey(event);
    });
    return input;
  };

  root.append(el("div", "qg-section", "判定条件"));
  const edge = makeSeg("edge", DEFAULT_EDGES, EDGE_LABELS);
  row("基准", "edge").append(edge.seg);
  const maxSizeInput = makeInt("max_size", 1, 16384);
  row("上限", "max_size").append(maxSizeInput);
  const toleranceInput = makeInt("tolerance", 0, 16);
  row("容差", "tolerance").append(toleranceInput);

  root.append(el("div", "qg-section", "缩放方式"));
  const methodSelect = el("select", "qg-select");
  methodSelect.addEventListener("change", () => setWidget(node, "upscale_method", methodSelect.value));
  row("滤镜", "upscale_method").append(methodSelect);
  const align = makeSeg("align_to", DEFAULT_ALIGNS);
  row("对齐", "align_to").append(align.seg);

  function sync() {
    const vals = Object.fromEntries((node.widgets ?? []).map((widget) => [widget.name, widget.value]));

    const edgeValue = EDGE_ZH_TO_EN[vals.edge] ?? String(vals.edge ?? "long_side");
    for (const [value, button] of edge.buttons) {
      button.classList.toggle("on", edgeValue === value);
    }
    for (const [value, button] of align.buttons) {
      button.classList.toggle("on", String(vals.align_to ?? "1") === value);
    }

    const methods = comboOptions(findWidget(node, "upscale_method"), DEFAULT_METHODS);
    methodSelect.textContent = "";
    for (const value of methods) {
      const option = el("option", "", value);
      option.value = String(value);
      methodSelect.append(option);
    }
    methodSelect.value = String(vals.upscale_method ?? "lanczos");

    if (document.activeElement !== maxSizeInput) maxSizeInput.value = String(vals.max_size ?? 1024);
    if (document.activeElement !== toleranceInput) toleranceInput.value = String(vals.tolerance ?? 0);

    for (const [name, line] of rowRefs) line.classList.toggle("linked", widgetLinked(node, name));
  }

  return finalizeCard(node, root, CARDS.QG_ConditionalResize.widgets, sync, CARDS.QG_ConditionalResize.height);
}

app.registerExtension({
  name: "QG.RetouchCards",
  beforeRegisterNodeDef(nodeType, nodeData) {
    const card = CARDS[nodeData?.name];
    if (!card) return;
    hideInputsInDef(nodeData, card.widgets);
    const original = nodeType.prototype.onNodeCreated;
    nodeType.prototype.onNodeCreated = function () {
      const result = original?.apply(this, arguments);
      if (!this.__qgCard) card.mount(this);
      return result;
    };
  },
});
