/**
 * QG 工作流开关 — 一张卡片集中开关工作流的若干部分（前端，2026-12-22 完全自写）。
 *
 * 参考 ComfyUI-AusBoss「Workflow Switches 🆎」的用法（MIT），前后端代码整体重写：
 * 数据规则在 web/shared/workflow_switches.mjs，本文件只负责卡片的外观与交互。
 *
 * 一个自制开关由画布上选中的节点 / 分组构成，或由分组单独列出一行；也可以
 * 勾选 LoRA 堆 / LoRA 加载器的若干行，让开关只切那几行的开与关。开关有两面：
 * 正面（行亮时运行）与反面（行灭时运行），点一下就能把执行权从一条路交给另一条。
 * 老存档里「分别保存开 / 关时的控件值」仍然会读、仍然生效，但界面上不再新增。
 *
 * 卡片只把用户做过的东西写进 node.properties：每个开关管哪些节点（按 id）、
 * 记住哪些设置、以及卡片自己的选项。每行此刻的开 / 关 / 混合都现读节点的 mode
 * 与控件值，所以重开工作流、撤销、手动旁通都显示真实状态。卡片跟着画布重绘
 * 节流刷新（RECHECK_MS），不需要轮询定时器。
 */

import { app } from "/scripts/app.js";
import { sizeFor } from "../shared/node_width.mjs?v=202612241340";
import { BRAND, chainCallback, keepDomWidgetWidthAuto, notifyQgChange, showToast, zhPair } from "../shared/index.mjs?v=202612241340";
import { keepKeyInField } from "../shared/canvas_passthrough.mjs?v=202612241340";
import { holdNodeMinWidth, holdVueNodeMinWidth, pinVuePanelHeight } from "../shared/panel_layout.mjs?v=202612241340";
import { cardHeight, commitWidgetValue, ensureCardCss } from "../shared/widget_card.mjs?v=202612241340";
import {
  DEFAULT_SETTINGS, SETTINGS_PROPERTY, SWITCHES_MAX, TITLE_MAX, addMembers, addOffMembers, addSwitch, dropValues,
  flipTo, frameBounds, groupBounds, hasOffSide, heldCount, hideGroup, listedRows, modeMatters, moveSwitch, normalizeSettings, offFreshCount,
  offHeldCount, pairValue, placeNodes, readGroups, readSwitches, removeMembers, removeOffMembers, removeSwitch, renameSwitch, repointSwitches,
  findRow, rowLabel, rowsSignature, saveValues, sameFile, stackRows, suggestTitle, switchAllPlan, switchPlan, valueAllPlan, valuePlan,
  valuePairs,
} from "../shared/workflow_switches.mjs?v=202612241340";
import { onPaste } from "../shared/paste_remap.mjs?v=202612241340";
// 运行时拼出来的句子（带变量 / 分支 / 写进 title 之后）DOM 翻译器够不着，统一走 zh()。
import { zh, zhOn, zhReady, zhSep } from "../shared/zh.mjs?v=202612241340";

const NODE_CLASS = "QG_WorkflowSwitches";
const CSS_ID = "qgtools-workflow-switches-css";
const WIDGET_NAME = "qg_workflow_switches";
// 卡片自己的两个开关状态，写在 node.properties 里
const SHOW_EDIT = "qg_show_edit";
const SHOW_SETTINGS = "qg_show_settings";
const NODE_WIDTH = sizeFor("QG_WorkflowSwitches").w;
const SMALL_MIN_WIDTH = sizeFor("QG_WorkflowSwitches").minW;
// 展开态与收起态的下限都取尺寸表 minW；以前展开态下限等于默认宽，导致只能拉大。
const EDIT_MIN_WIDTH = SMALL_MIN_WIDTH;
// DOM 控件外层内边距，与 widget_card 的 WRAPPER_INSET 一致。
const WRAPPER_INSET = 16;
const HINT_HEIGHT = 34;
// 节点没有输入槽，卡片直接从标题栏下方开始。
const WIDGETS_TOP = 2;
// LiteGraph 默认在最后一个控件下面留出输入槽的高度，本节点没有槽，减掉这段空白。
const BOTTOM_TRIM = 10;
const RECHECK_MS = 150;
const FRAME_FILL = 0.8;
// 未设颜色的分组，LiteGraph 默认色。
const NO_COLOR = "#335";

// 当前配色方案把「选中」画成什么颜色。CSS 读 --qg-accent，这颗色点要写背景色，
// 只能从计算样式取；appearance 扩展切换方案时会更新该变量。
function accentColor() {
  const value = getComputedStyle(document.documentElement).getPropertyValue("--qg-accent").trim();
  return value || BRAND;
}

const live = new Set();
// 词典异步加载：之前画好的卡片在词典落地后重画一次。
zhReady().then(() => {
  if (zhOn()) for (const state of live) refresh(state);
});
let hookedCanvas = null;
const groupKeys = new WeakMap();
let nextGroupKey = 1;
let openMenu = null;

function ensureCss() {
  ensureCardCss();
  if (document.getElementById(CSS_ID)) return;
  const style = document.createElement("style");
  style.id = CSS_ID;
  style.textContent = `
.qgtools-ws{box-sizing:border-box;width:100%;height:100%;overflow:hidden;pointer-events:none}
.qgtools-ws .qgtools-ws-list{display:contents}
/* 列模板必须与行里的实际元素一一对应：色点 | 名字 | 计数 | ⇄N | 开关 | 准星 | 菜单。
   少一列，后面的元素整体左移，带 ⇄N 的行会把胶囊挤进 26px 按钮列。 */
.qgtools-ws .qgtools-ws-row{grid-template-columns:10px minmax(0,1fr) auto auto 84px;gap:7px}
.qgtools-ws.edit .qgtools-ws-row{grid-template-columns:10px minmax(0,1fr) auto auto 84px 26px 26px}
.qgtools-ws-chip{width:10px;height:10px;border-radius:3px;background:var(--chip);box-shadow:inset 0 0 0 1px rgba(255,255,255,.16)}
.qgtools-ws-row.off .qgtools-ws-chip{background:transparent;box-shadow:inset 0 0 0 2px var(--chip),0 0 0 1px rgba(255,255,255,.1)}
.qgtools-ws-row.mixed .qgtools-ws-chip{background:linear-gradient(90deg,var(--chip) 50%,transparent 50%);box-shadow:inset 0 0 0 2px var(--chip),0 0 0 1px rgba(255,255,255,.1)}
.qgtools-ws-row.empty .qgtools-ws-chip{opacity:.4}
.qgtools-ws-title{overflow:hidden;white-space:nowrap;text-overflow:ellipsis;color:#d8ecea;user-select:none;cursor:pointer}
.qgtools-ws-row.off .qgtools-ws-title,.qgtools-ws-row.empty .qgtools-ws-title{color:#6f8886}
.qgtools-ws-row.empty .qgtools-ws-title{cursor:default}
.qgtools-ws-title[hidden],.qgtools-ws-name[hidden]{display:none}
.qgtools-ws-count{color:#78908e;font-size:10px;font-variant-numeric:tabular-nums;user-select:none}
.qgtools-ws-pill.mixed{background:repeating-linear-gradient(135deg,var(--qg-accent-fade, rgba(0,180,170,.2)) 0 3px,transparent 3px 7px),#0f1516}
.qgtools-ws-pill.mixed button{color:#bfe6e2}
.qgtools-ws-row.empty .qgtools-ws-pill{opacity:.35;pointer-events:none}
.qgtools-ws-sides{display:none;place-items:center;width:14px;color:#6f8a88}
.qgtools-ws-sides svg{display:block}
.qgtools-ws.edit .qgtools-ws-row.sided{grid-template-columns:10px minmax(0,1fr) 14px auto auto 84px 26px 26px}
.qgtools-ws.edit .qgtools-ws-row.sided .qgtools-ws-sides{display:grid}
.qgtools-ws-row.sided .qgtools-ws-sides:hover{color:#d8ecea}
.qgtools-ws-tool{display:none;place-items:center;width:26px;height:26px;padding:0;border:1px solid #2a3437;border-radius:6px;background:#0f1516;color:#8ba3a1;font:600 13px/1 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;cursor:pointer}
.qgtools-ws.edit .qgtools-ws-tool{display:grid}
.qgtools-ws-tool:hover,.qgtools-ws-tool.open{border-color:var(--qg-accent, ${BRAND});color:#fff}
.qgtools-ws-restore{height:26px;padding:0 12px;border:1px solid #2a3437;border-radius:6px;background:#0f1516;color:#8ba3a1;font:600 11px/1 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;cursor:pointer}
.qgtools-ws-restore:hover{border-color:var(--qg-accent, ${BRAND});color:#fff}
.qgtools-ws-tool svg{display:block}
.qgtools-ws-hint{height:${HINT_HEIGHT}px;flex:none;display:flex;align-items:center;padding:0;border:none;background:transparent;color:#78908e;font:inherit;font-size:11px;line-height:1.35;text-align:left;user-select:none;pointer-events:auto}
.qgtools-ws-hint.link{cursor:pointer}
.qgtools-ws-hint.link:hover{color:#d8ecea}
.qgtools-ws-hint.hidden,.qgtools-ws-bar.hidden{display:none}
.qgtools-ws .qgtools-ws-bar{grid-template-columns:minmax(0,1fr) auto;gap:7px}
.qgtools-ws-add{min-width:0;height:100%;padding:0 10px;border:1px dashed #33514f;border-radius:6px;background:transparent;color:#78908e;font:600 11px/1 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;text-align:left;cursor:pointer}
.qgtools-ws-add.ready{border-style:solid;border-color:var(--qg-accent-soft, rgba(0,180,170,.55));background:var(--qg-accent-fade, rgba(0,180,170,.14));color:#d8ecea}
.qgtools-ws-add:hover{border-color:var(--qg-accent, ${BRAND});color:#fff}
.qgtools-ws-done{height:100%;padding:0 14px;border:1px solid var(--qg-accent, ${BRAND});border-radius:6px;background:var(--qg-accent, ${BRAND});color:var(--qg-on-accent, #04201d);font:700 11px/1 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;cursor:pointer}
.qgtools-ws-done:hover{background:var(--qg-accent-hover, #19c9bf);border-color:var(--qg-accent-hover, #19c9bf)}
/* 菜单配色跟随 ComfyUI 主题变量，浅色主题下也不会变成一块黑方块。 */
.qgtools-ws-menu{position:fixed;z-index:10000;min-width:200px;max-width:min(380px,calc(100vw - 24px));padding:4px;border:1px solid var(--border-color, #2a3437);border-radius:8px;background:var(--comfy-menu-bg, #11181a);box-shadow:0 8px 28px rgba(0,0,0,.5);font:12px/1.3 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;color:var(--fg-color, #d8ecea)}
.qgtools-ws-menu-head{padding:5px 8px 6px;border-bottom:1px solid var(--border-color, #223033);margin-bottom:3px;color:var(--descrip-text, #78908e);font-size:10px;line-height:1;letter-spacing:.08em;text-transform:uppercase;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:260px}
.qgtools-ws-menu-head.sub{border-bottom:none;margin-bottom:0;padding-bottom:3px}
.qgtools-ws-menu-item{display:block;width:100%;padding:6px 8px;border:none;border-radius:5px;background:transparent;color:inherit;font:inherit;text-align:left;white-space:nowrap;cursor:pointer}
.qgtools-ws-menu-item:hover{background:var(--comfy-menu-secondary-bg, #1d2a2c);color:var(--fg-color, #fff)}
.qgtools-ws-menu-item:disabled{color:var(--descrip-text, #566b69);cursor:default;background:transparent}
.qgtools-ws-menu-item.danger:hover{background:rgba(150, 40, 46, .28);color:#ffb4b4}
.qgtools-ws-menu-rule{height:1px;margin:3px 4px;background:var(--border-color, #223033)}
/* 选 LoRA 行的多选列表：行多时自己滚动，不顶出屏幕。 */
.qgtools-ws-menu.scroll{max-height:min(70vh,460px);overflow:auto}
/* 筛选框 */
.qgtools-ws-menu-filter{display:block;width:100%;box-sizing:border-box;margin:2px 0 5px;padding:5px 8px;border:1px solid var(--border-color, #2a3437);border-radius:5px;background:var(--comfy-input-bg, #1e2429);color:var(--fg-color, #d8ecea);font:inherit;outline:none}
.qgtools-ws-menu-filter:focus{border-color:var(--qg-accent, #00b4aa)}
.qgtools-ws-menu-item.row{display:flex;align-items:center;gap:7px;cursor:pointer}
.qgtools-ws-menu-item.row input{accent-color:var(--qg-accent, #00b4aa);margin:0;flex:none;width:13px;height:13px}
.qgtools-ws-menu-item.row .nm{overflow:hidden;text-overflow:ellipsis;flex:1 1 auto;min-width:0}
.qgtools-ws-menu-item.row .st{flex:none;margin-left:auto;color:var(--descrip-text, #8a979c);font-size:10px;font-variant-numeric:tabular-nums}
.qgtools-ws-menu-item.row .own{flex:none;max-width:110px;padding:0 4px;border-radius:3px;background:rgba(0, 180, 170, .14);color:inherit;font-size:10px;overflow:hidden;text-overflow:ellipsis}
.qgtools-ws-menu-item.row.wired{opacity:.5;cursor:default}
.qgtools-ws-menu-note{padding:4px 8px;color:var(--descrip-text, #8a979c);font-size:11px;line-height:1.45;max-width:330px}
.qgtools-ws-menu-item.primary{color:var(--qg-accent, #7fe3d6);font-weight:600}
.qgtools-ws-menu-foot{display:flex;gap:4px;justify-content:flex-end;padding-top:4px;margin-top:4px;border-top:1px solid var(--border-color, #223033)}
/* 管着几行 LoRA，紧挨节点数；没有行时留空但必须占住 grid 列（不要 display:none）。 */
.qgtools-ws-rowcount{flex:none;color:var(--qg-accent, #7fe3d6);font-size:10px;font-variant-numeric:tabular-nums;user-select:none}
`;
  document.head.append(style);
}

// ---------- DOM 零件 ----------

function el(tag, className = "", text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function button(className, text, title) {
  const node = el("button", className, text);
  node.type = "button";
  if (title) node.title = zh(title);
  return node;
}

function svgIcon(build) {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 16 16");
  svg.setAttribute("width", "14");
  svg.setAttribute("height", "14");
  svg.setAttribute("aria-hidden", "true");
  build((tag, attributes) => {
    const shape = document.createElementNS(ns, tag);
    for (const [name, value] of Object.entries(attributes)) shape.setAttribute(name, value);
    svg.append(shape);
  });
  return svg;
}

// 四角框 + 中心点：把这一部分移进视野。
function frameIcon() {
  return svgIcon((add) => {
    add("path", {
      d: "M2 6V2h4M10 2h4v4M14 10v4h-4M6 14H2v-4", fill: "none", stroke: "currentColor",
      "stroke-width": "1.6", "stroke-linecap": "round", "stroke-linejoin": "round",
    });
    add("circle", { cx: "8", cy: "8", r: "1.7", fill: "currentColor" });
  });
}

// 三点：更多操作。
function moreIcon() {
  return svgIcon((add) => {
    for (const cx of ["3", "8", "13"]) add("circle", { cx, cy: "8", r: "1.5", fill: "currentColor" });
  });
}

// 上下两支反向实心箭头：这一行翻面时把执行交给另一侧。
function sidesIcon() {
  const line = { fill: "none", stroke: "currentColor", "stroke-width": "1.5", "stroke-linecap": "round" };
  return svgIcon((add) => {
    add("path", { d: "M2.5 5.2H12", ...line });
    add("path", { d: "M14 5.2l-2.8-1.9v3.8z", fill: "currentColor" });
    add("path", { d: "M13.5 10.8H4", ...line });
    add("path", { d: "M2 10.8l2.8 1.9v-3.8z", fill: "currentColor" });
  });
}

// ---------- 读图与状态 ----------

function isSwitches(node) {
  return node?.comfyClass === NODE_CLASS || node?.type === NODE_CLASS;
}

function groupKey(group) {
  let key = groupKeys.get(group);
  if (!key) {
    key = nextGroupKey++;
    groupKeys.set(group, key);
  }
  return key;
}

function rowKey(row) {
  return row.kind === "switch" ? `s${row.entry.id}` : `g${groupKey(row.group)}`;
}

function settingsOf(node) {
  return normalizeSettings(node.properties?.[SETTINGS_PROPERTY]);
}

function editOpen(node) {
  return Boolean(node.properties?.[SHOW_EDIT]);
}

function settingsOpen(node) {
  return Boolean(node.properties?.[SHOW_SETTINGS]);
}

function minWidth(node) {
  return editOpen(node) ? EDIT_MIN_WIDTH : SMALL_MIN_WIDTH;
}

// 现读整张图，得到卡片要画的所有行。
function read(state) {
  const graph = state.node.graph;
  const settings = settingsOf(state.node);
  if (!graph) return { settings, groups: [], rows: [] };
  const lite = globalThis.LiteGraph;
  const placed = placeNodes(graph.nodes ?? graph._nodes ?? [], {
    skip: isSwitches,
    measure: { titleHeight: lite?.NODE_TITLE_HEIGHT ?? 30, collapsedWidth: lite?.NODE_COLLAPSED_WIDTH ?? 80 },
  });
  const groups = readGroups(graph.groups ?? graph._groups ?? [], placed, { counts: modeMatters });
  const made = readSwitches(settings.switches, placed, groups, { counts: modeMatters });
  return { settings, groups, rows: listedRows(made, groups, settings) };
}

// 节点显示名：去掉上游遗留的 🆎 尾标。
function nodeTitle(node) {
  const title = node?.title || node?.constructor?.title || node?.type || "Node";
  return String(title).replace(/\s*🆎\s*$/u, "");
}

// 「Click: <下一次点击会做什么>」。整句由别处生成，这里只翻译开头。
function zhClick(what) {
  return zh("Click: {a}").replace("{a}", what);
}

function isGroupItem(item) {
  const Group = globalThis.LiteGraph?.LGraphGroup;
  return Boolean(Group && item instanceof Group);
}

function isNodeItem(item) {
  const Node = globalThis.LiteGraph?.LGraphNode;
  return Boolean(Node && item instanceof Node);
}

// 画布当前选中项里能构成新开关的节点与分组（开关节点自己不算）。
function picked(state) {
  const canvas = app.canvas;
  const items = canvas?.selectedItems ? [...canvas.selectedItems] : Object.values(canvas?.selected_nodes ?? {});
  const graph = state.node.graph;
  const nodes = [];
  const groups = [];
  for (const item of items) {
    if (!item || (item.graph && graph && item.graph !== graph)) continue;
    if (isGroupItem(item)) {
      if (Number.isInteger(item.id) && item.id >= 0) groups.push(item);
    } else if (isNodeItem(item) && !isSwitches(item)) {
      nodes.push(item);
    }
  }
  return { nodes, groups, count: nodes.length + groups.length };
}

function pickedIds(pick) {
  return { nodes: pick.nodes.map((node) => node.id), groups: pick.groups.map((group) => group.id) };
}

// ---------- 执行点击 ----------

// 把计划写到图上：mode 直接改节点；控件值按前端自己的路径提交（值 → 控件回调 →
// 通知节点），最后统一记一次图变更与撤销步。
function applyPlan(state, plan, values = []) {
  if (!plan.length && !values.length) return;
  for (const [node, mode] of plan) node.mode = mode;
  for (const [pair, side] of values) {
    // LoRA 堆的行状态在它自己的前端 state 里，只改 widget 值会被下一帧覆盖。
    if (pair.row !== undefined && writeStackRow(state, pair.live, pair, side)) continue;
    const control = pair.control;
    const next = pairValue(pair, side, control.value);
    if (next === control.value) continue;
    try {
      commitWidgetValue(pair.live, control, next, app.canvas);
    } catch (_error) {
      // 回调需要鼠标事件的控件不能拖垮其它项：值本身才是运行读的东西。
      control.value = next;
    }
    pair.live.setDirtyCanvas?.(true, true);
  }
  const graph = state.node.graph;
  if (typeof graph?.change === "function") graph.change();
  else graph?.setDirtyCanvas?.(true, true);
  notifyQgChange();
}

// 点一行胶囊：目标开 / 关由当前状态与点的半边决定。
function switchRow(state, key, side) {
  const { settings, rows } = read(state);
  const target = rows.find((row) => rowKey(row) === key);
  if (!target) return;
  const on = flipTo(target.state, side);
  applyPlan(state, switchPlan(rows, target, on, settings), valuePlan(rows, target, on, settings));
  refresh(state);
}

function switchAll(state, on) {
  const { settings, rows } = read(state);
  applyPlan(state, switchAllPlan(rows, on, settings), valueAllPlan(rows, on));
  refresh(state);
}

function frameRow(state, key) {
  const row = read(state).rows.find((candidate) => rowKey(candidate) === key);
  const found = row?.kind === "group" ? groupBounds(row.group) : row?.rect;
  if (!found) return;
  const canvas = app.canvas;
  const view = canvas?.canvas?.getBoundingClientRect?.();
  const rect = frameBounds(found, [view?.width, view?.height], FRAME_FILL);
  if (typeof canvas?.animateToBounds === "function") {
    canvas.animateToBounds(rect, { zoom: FRAME_FILL });
    return;
  }
  if (typeof canvas?.ds?.fitToBounds === "function") {
    canvas.ds.fitToBounds(rect, { zoom: FRAME_FILL });
    canvas.setDirty?.(true, true);
  }
}

// ---------- 写设置与视图 ----------

function writeSettings(state, next, { settle = true } = {}) {
  const node = state.node;
  node.properties ??= {};
  node.properties[SETTINGS_PROPERTY] = normalizeSettings(next);
  if (settle) notifyQgChange();
  refresh(state);
  // 通知 LoRA 堆 / 加载器：这个开关管着哪些行变了，行首徽章要跟上。
  try { window.dispatchEvent(new CustomEvent("qg-owner-changed")); } catch (_) { /* 非浏览器 */ }
}

function patchSettings(state, patch, options) {
  writeSettings(state, { ...settingsOf(state.node), ...patch }, options);
}

function setEdit(state, open) {
  const node = state.node;
  if (editOpen(node) === open) return;
  closeMenu();
  if (!open) stopRename(state, { keep: true });
  node.properties ??= {};
  node.properties[SHOW_EDIT] = open;
  notifyQgChange();
  refresh(state);
}

// 卡片里的一行设置：左侧标签 + 右侧控件。
function settingsRow(label, title) {
  const row = el("div", "qgtools-card-row");
  const caption = el("span", "qgtools-card-label", label);
  // title 写进 DOM 之后翻译器不会再扫（它只看 childList），所以自己先过 zh()。
  caption.title = zh(title);
  const control = el("div", "qgtools-card-control");
  row.append(caption, control);
  return { row, control };
}

// 值没变就不写，免得多记一次撤销。
function setSetting(state, key, value) {
  if (settingsOf(state.node)[key] === value) return;
  patchSettings(state, { [key]: value });
}

// 一行 + 一个控件：make 负责画控件，并返回 sync(settings) 刷新当前值。
function controlRow(state, key, label, title, make) {
  const { row, control } = settingsRow(label, title);
  const { element, sync } = make((value) => setSetting(state, key, value));
  control.append(element);
  return { row, sync };
}

// 分段胶囊：每一半就是它自己的值（点击写入 value，不做取反）。
function segmentRow(state, key, label, title, values, labels = {}) {
  return controlRow(state, key, label, title, (commit) => {
    const seg = el("div", "qgtools-card-seg");
    const buttons = new Map();
    for (const value of values) {
      const choice = button("", labels[value] ?? String(value), title);
      choice.addEventListener("click", () => commit(value));
      seg.append(choice);
      buttons.set(value, choice);
    }
    return {
      element: seg,
      sync: (settings) => {
        for (const [value, choice] of buttons) choice.classList.toggle("on", settings[key] === value);
      },
    };
  });
}

// 下拉选择：选项太多、排不下时用。
function selectRow(state, key, label, title, labels) {
  return controlRow(state, key, label, title, (commit) => {
    const select = el("select", "qgtools-card-select");
    select.title = zh(title);
    for (const [value, text] of Object.entries(labels)) {
      const option = el("option", "", text);
      option.value = value;
      select.append(option);
    }
    select.addEventListener("change", () => commit(select.value));
    return {
      element: select,
      sync: (settings) => {
        if (select.value !== settings[key]) select.value = settings[key];
      },
    };
  });
}

// 设置项清单：画哪几行与卡片要算多高都从这里读，两处不会分叉。
const SETTING_SPECS = [
  {
    key: "off",
    kind: "segment",
    label: "When off",
    title: "What a switched-off part does. Bypass: its nodes hand their inputs straight through, so the rest of the workflow still runs. Mute: its nodes do not run, and nor does anything that needs their output.",
    values: ["bypass", "mute"],
  },
  {
    key: "groups",
    kind: "select",
    label: "Groups",
    title: "Which groups get a switch of their own, listed under the switches you made: none, every group, the numbered ones (titles starting with a digit, like 1 · Load), or titles matching text.",
    options: { none: "No groups", all: "Every group", numbered: "Numbered groups", matching: "Titles matching…" },
  },
  {
    key: "match",
    kind: "text",
    label: "Match",
    title: "Comma-separated text; a group is listed when its title contains any of it",
    placeholder: "upscale, face",
    on: (settings) => settings.groups === "matching",
  },
  {
    key: "order",
    kind: "segment",
    label: "Group order",
    title: "The order of the group rows. Canvas: the way the workflow reads, column by column from the left and top to bottom within a column. Title: by title, with numbers in numeric order.",
    values: ["canvas", "title"],
    on: (settings) => settings.groups !== "none",
  },
  {
    key: "exclusive",
    kind: "toggle",
    label: "One at a time",
    title: "Switching a row on switches the other rows off - for alternatives such as two upscalers.",
  },
  {
    key: "hidden",
    kind: "restore",
    label: "Hidden groups",
    title: "Group rows removed with their delete button. Restore puts every one back on the card.",
    on: (settings) => Boolean(settings.hidden?.length),
  },
];

function settingShown(spec, settings) {
  return spec.on ? Boolean(spec.on(settings)) : true;
}

// 按描述画一行设置，返回 {row, sync}。
function buildSettingRow(state, spec) {
  if (spec.kind === "segment" || spec.kind === "toggle") {
    const toggle = spec.kind === "toggle";
    const built = segmentRow(
      state,
      spec.key,
      spec.label,
      spec.title,
      toggle ? [false, true] : spec.values,
      toggle ? { false: "off", true: "on" } : (spec.labels ?? {}),
    );
    if (toggle) built.row.querySelector(".qgtools-card-seg")?.classList.add("qgtools-card-bool");
    return built;
  }
  if (spec.kind === "select") {
    return selectRow(state, spec.key, spec.label, spec.title, spec.options);
  }
  const { row, control } = settingsRow(spec.label, spec.title);
  if (spec.kind === "restore") {
    const restore = button("qgtools-ws-restore", "Restore", "Restore every removed group row");
    restore.addEventListener("click", () => patchSettings(state, { hidden: [] }));
    control.append(restore);
    return { row, sync: () => {} };
  }
  // 文本行。
  const text = el("input", "qgtools-card-text");
  text.type = "text";
  text.spellcheck = false;
  text.placeholder = spec.placeholder ?? "";
  text.title = zh(spec.title);
  text.addEventListener("input", () => patchSettings(state, { [spec.key]: text.value }, { settle: false }));
  text.addEventListener("change", () => notifyQgChange());
  text.addEventListener("keydown", (event) => {
    keepKeyInField(event);
    if (event.key === "Enter" || event.key === "Escape") text.blur();
  });
  control.append(text);
  // 正在输入时不要覆盖它的内容。
  const sync = (settings) => {
    if (document.activeElement !== text) text.value = settings[spec.key];
  };
  return { row, sync };
}

function buildSettings(state) {
  const header = button("qgtools-card-group", undefined, "What off means, which groups get a switch of their own, and their order");
  header.append(el("span", "glyph", "▸"), el("span", "", "Settings"));
  header.addEventListener("click", () => {
    const node = state.node;
    node.properties ??= {};
    node.properties[SHOW_SETTINGS] = !settingsOpen(node);
    refresh(state);
  });

  const built = SETTING_SPECS.map((spec) => ({ spec, ...buildSettingRow(state, spec) }));
  const sync = (settings, edit, open) => {
    header.classList.toggle("open", open);
    header.style.display = edit ? "" : "none";
    for (const item of built) {
      item.row.classList.toggle("hidden", !edit || !open || !settingShown(item.spec, settings));
      item.sync(settings);
    }
  };
  return { header, rows: built.map((item) => item.row), sync };
}

function settingsRowCount(settings) {
  return SETTING_SPECS.filter((spec) => settingShown(spec, settings)).length;
}

// ---------- 建开关 / 改名 / 选成员 ----------

function newSwitch(state) {
  const pick = picked(state);
  if (!pick.count) {
    showToast({
      summary: "Workflow Switches",
      // toast 是 PrimeVue，挂在 app root 之外，DOM 翻译器看不到。
      detail: zhPair(
        "Select the nodes this switch should turn off and on first, then press it again. A box and its Save, for example.",
        "先选中这个开关要关掉/打开的节点，再按一次它。比如一个盒子连同它里面的 Save。",
      ),
    });
    return;
  }
  const settings = settingsOf(state.node);
  const title = suggestTitle(
    {
      nodes: pick.nodes.map((node) => ({ title: nodeTitle(node), box: node.isSubgraphNode?.() === true })),
      groups: pick.groups.map((group) => ({ title: group.title })),
    },
    settings.switches.map((entry) => entry.title),
  );
  const made = addSwitch(settings, { title, ...pickedIds(pick) });
  if (made.id === null) {
    showToast({ summary: zh("Workflow Switches"), severity: "warn", detail: zh("One card holds up to {n} switches.").replace("{n}", String(SWITCHES_MAX)) });
    return;
  }
  writeSettings(state, made.settings);
  startRename(state, `s${made.id}`);
}

function startRename(state, key) {
  const entry = state.rows.get(key);
  if (!entry?.name) return;
  stopRename(state, { keep: true });
  state.renaming = key;
  entry.name.value = entry.title.textContent ?? "";
  entry.title.hidden = true;
  entry.name.hidden = false;
  entry.name.focus();
  entry.name.select();
}

// 离开名字框。keep=true 才写回；否则保持旧名。
function stopRename(state, { keep }) {
  const key = state.renaming;
  if (!key) return;
  state.renaming = null;
  const entry = state.rows.get(key);
  if (!entry?.name) return;
  const typed = entry.name.value;
  entry.name.hidden = true;
  entry.title.hidden = false;
  if (!keep) return;
  const id = Number(key.slice(1));
  const settings = settingsOf(state.node);
  const before = settings.switches.find((item) => item.id === id)?.title;
  const next = renameSwitch(settings, id, typed);
  if (next.switches.find((item) => item.id === id)?.title !== before) writeSettings(state, next);
}

// 选中这一行涉及的全部节点（两侧 + 改设置的节点）。
function selectMembers(state, key) {
  const row = read(state).rows.find((candidate) => rowKey(candidate) === key);
  const canvas = app.canvas;
  if (!row || !canvas) return;
  const nodes = [...row.members, ...(row.offMembers ?? []), ...(row.valueNodes ?? [])];
  canvas.deselectAll?.();
  if (typeof canvas.select === "function") for (const node of nodes) canvas.select(node);
  else canvas.selectNodes?.(nodes);
  canvas.setDirty?.(true, true);
}

// ---------- LoRA 行宿主（堆 / 加载器） ----------

const STACK_CLASSES = ["QG_LoraSwitchStack"];
const LOADER_CLASS = "QG_LoraLoader";
const STACK_WIDGET = "rows_data";

function nodeClass(node) {
  return node?.comfyClass || node?.type;
}

function isStackNode(node) {
  if (!node) return false;
  const cls = nodeClass(node);
  return STACK_CLASSES.includes(cls) || cls === LOADER_CLASS;
}

// 两种宿主统一成同一形状：ownerNode / ownerWidget 是快照寻址键，必须与
// 加载器 stackRowOwners 用的键完全一致。
function stackStateOf(node) {
  if (nodeClass(node) === LOADER_CLASS) {
    const state = node?.__qgLoraState;
    if (!state || !Array.isArray(state.rows) || !state.widget || state.readOnly) return null;
    const owner = state.owner ?? { node, name: "loras" };
    return {
      ...state,
      kind: "loader",
      hostNode: node,
      ownerNode: owner.node ?? node,
      ownerWidget: owner.name ?? "loras",
      dataWidget: state.widget,
    };
  }
  const state = node?.__qgSwitchStack;
  if (!state || !Array.isArray(state.rows) || !state.dataWidget) return null;
  return {
    ...state,
    kind: "stack",
    hostNode: node,
    ownerNode: node,
    ownerWidget: STACK_WIDGET,
  };
}

function stackNodesOf(state) {
  const graph = state.node.graph ?? app.rootGraph ?? app.graph;
  const list = graph?.nodes ?? graph?._nodes ?? [];
  return [...list].filter(isStackNode);
}

function rowNameOnly(name) {
  return String(name ?? "").split(/[\\/]/).pop();
}

// 这个开关此刻管着哪些 LoRA 行：按节点分组做索引。
function heldRowNames(entry) {
  const held = new Map();
  for (const pair of valuePairs(entry)) {
    if (pair.row === undefined) continue;
    const key = String(pair.node);
    if (!held.has(key)) held.set(key, []);
    held.get(key).push(pair.row);
  }
  return held;
}

function holdsRow(held, nodeId, name) {
  return (held.get(String(nodeId)) ?? []).some((other) => sameFile(other, name));
}

// 选行那一刻记下的强度（只查这个 pair 所属开关的这一侧快照，只查它自己的控件）。
function presetStrength(settings, pair) {
  const entry = settings.switches.find((item) => item.id === pair.entryId);
  if (!entry) return undefined;
  const rows = stackRows(entry.on?.[String(pair.node)]?.[pair.widget]);
  const row = rows && findRow(rows, pair.row);
  if (row && row.strength !== undefined && row.strength !== null && row.strength !== "") {
    const strength = Number(row.strength);
    if (Number.isFinite(strength)) return strength;
  }
  return undefined;
}

// 直接改 LoRA 堆的前端 state 行（它绘制时不读 widgets_values），再照它自己的顺序
// 走 值 / 回调 / 重画。LoRA 加载器相反：它的 syncRows 从 widget 读回 state，交回
// 通用控件值路径处理。
function writeStackRow(board, node, pair, side) {
  const stack = stackStateOf(node);
  if (!stack || stack.kind !== "stack") return false;
  const row = stack.rows?.find((item) => item?.name && sameFile(item.name, pair.row)) ?? null;
  if (!row) return true;
  // 关闭时只切 enabled，不写强度；强度由「打开时恢复」负责。
  const want = side === "on" ? { ...pair.on } : { enabled: pair.off.enabled };
  if (side === "on") {
    const preset = presetStrength(settingsOf(board.node), pair);
    if (Number.isFinite(preset)) want.strength = preset;
  }
  let changed = false;
  for (const [key, value] of Object.entries(want)) {
    if (row[key] === value) continue;
    row[key] = value;
    changed = true;
  }
  if (!changed) return true;
  stack.dataWidget.value = JSON.stringify(stack.rows.map((item) => ({ ...item })));
  stack.dataWidget.callback?.(stack.dataWidget.value);
  node.graph?.change?.();
  node.setDirtyCanvas?.(true, true);
  const paint = () => {
    for (const widget of [...(stack.rowWidgets || []), stack.addWidget]) {
      try { widget?.triggerDraw?.(); } catch (_) { /* 经典模式没有这个钩子 */ }
    }
  };
  paint();
  try { requestAnimationFrame(paint); } catch (_) { /* 非浏览器环境 */ }
  return true;
}

// 用勾选结果重写开关管的 LoRA 行：只有选中行两侧不同，其余行两侧一致（因此不被
// 这个开关碰，也不会把行读成「改过」）。
function applyRowPick(state, key, pickedRows) {
  const id = Number(key.slice(1));
  const settings = settingsOf(state.node);
  const entry = settings.switches.find((item) => item.id === id);
  if (!entry) return;
  const byNode = new Map();
  for (const item of pickedRows) {
    const nodeId = String(item?.node?.id ?? item?.node);
    if (!byNode.has(nodeId)) byNode.set(nodeId, { node: item.node, names: [] });
    byNode.get(nodeId).names.push(item.name);
  }
  const stacks = new Map(stackNodesOf(state).map((node) => [String(node.id), node]));
  let next = settings;
  let rows = 0;
  const touched = new Set();
  for (const [nodeId, group] of byNode) {
    const stack = stackStateOf(stacks.get(nodeId));
    if (!stack) continue;
    const live = stack.rows.filter((row) => row?.name);
    const pickedHere = (row) => group.names.some((name) => sameFile(name, row.name));
    const count = live.filter(pickedHere).length;
    if (!count) continue;
    rows += count;
    const ownerId = String(stack.ownerNode.id);
    touched.add(ownerId);
    // 只留比较要用的字段：按下时写回用的是当前整栈，不需要 triggers 这类长文本。
    const snapshot = stack.rows.map((row) => ({
      name: row?.name ?? "",
      enabled: Boolean(row?.enabled),
      strength: row?.strength,
      strength_clip: row?.strength_clip,
    }));
    const side = (enabled) => snapshot.map((row) => (
      row.name && pickedHere(row) ? { ...row, enabled } : { ...row }
    ));
    next = saveValues(next, id, "on", [{ id: stack.ownerNode.id, values: { [stack.ownerWidget]: JSON.stringify(side(true)) } }]);
    next = saveValues(next, id, "off", [{ id: stack.ownerNode.id, values: { [stack.ownerWidget]: JSON.stringify(side(false)) } }]);
  }
  // 以前管着、这次一行都没勾的宿主：把快照整个交出去，否则 ⇄N 一直挂着。
  const heldBefore = new Set();
  for (const side of ["on", "off"]) {
    for (const [nodeId, values] of Object.entries(entry[side] ?? {})) {
      if (values && Object.values(values).some((value) => stackRows(value))) heldBefore.add(String(nodeId));
    }
  }
  const letGo = [...heldBefore].filter((nodeId) => !touched.has(nodeId));
  next = dropValues(next, id, letGo);
  writeSettings(state, next);
  const title = settings.switches.find((item) => item.id === id)?.title ?? "";
  showToast({
    summary: zh("Workflow Switches"),
    detail: rows === 0
      ? (letGo.length
        ? zh("This switch no longer sets any LoRA row.")
        : zh("No LoRA row picked, so this switch changes only its other settings."))
      : rows === 1
        ? zh('"{a}" now switches {n} LoRA row.').replace("{a}", title).replace("{n}", String(rows))
        : zh('"{a}" now switches {n} LoRA rows.').replace("{a}", title).replace("{n}", String(rows)),
  });
}

// 堆的 on_N 接了线时，后端用线值覆盖 enabled，选行界面列出来但不可勾。
function rowIsWired(host, index) {
  if (host.kind !== "stack") return false;
  const slot = (host.hostNode?.inputs ?? []).find((input) => input?.name === `on_${index + 1}`);
  return Boolean(slot?.link);
}

// 选行界面：列出图上每个 LoRA 堆 / 加载器的每一行，勾完确定；点外面关闭。
function openRowPicker(state, key, anchor) {
  const id = Number(key.slice(1));
  const settings = settingsOf(state.node);
  const entry = settings.switches.find((item) => item.id === id);
  if (!entry) return;
  const held = heldRowNames(entry);
  const hosts = stackNodesOf(state)
    .map((node) => stackStateOf(node))
    .filter((host) => host?.rows?.some((row) => row?.name));
  if (!hosts.length) {
    showToast({
      summary: zh("Workflow Switches"),
      severity: "warn",
      detail: zh("No LoRA stack or LoRA loader with a row to switch: add rows to a LoRA stack or loader first."),
    });
    return;
  }
  const others = settings.switches
    .filter((item) => item.id !== id)
    .map((item) => ({ title: item.title, held: heldRowNames(item) }));

  const menu = el("div", "qgtools-ws-menu scroll");
  menu.append(el("div", "qgtools-ws-menu-head", zh("LoRA rows")));
  const filter = document.createElement("input");
  filter.className = "qgtools-ws-menu-filter";
  filter.type = "search";
  filter.placeholder = zh("Filter rows");
  filter.setAttribute("translate", "no");
  menu.append(filter);

  const boxes = [];
  const groups = [];
  for (const host of hosts) {
    const stackNode = host.hostNode;
    const ownerId = String(host.ownerNode.id);
    const head = el("div", "qgtools-ws-menu-head sub", nodeTitle(stackNode));
    head.setAttribute("translate", "no");
    menu.append(head);
    const group = { head, items: [] };
    groups.push(group);
    const rows = host.rows;
    for (let index = 0; index < rows.length; index += 1) {
      const row = rows[index];
      if (!row?.name) continue;
      const label = el("label", "qgtools-ws-menu-item row");
      const input = document.createElement("input");
      input.type = "checkbox";
      input.checked = holdsRow(held, ownerId, row.name);
      if (rowIsWired(host, index)) {
        input.disabled = true;
        input.checked = false;
        label.classList.add("wired");
        label.title = zh("This row is driven by a wire, so this switch cannot change it.");
      }
      const strength = Number(row.strength);
      const stateText = Number.isFinite(strength)
        ? `${row.enabled ? zh("On") : zh("Off")} ${strength.toFixed(2)}`
        : (row.enabled ? zh("On") : zh("Off"));
      const bits = [
        input,
        el("span", "nm", rowNameOnly(row.name)),
        el("span", "st", stateText),
      ];
      const also = others.filter((other) => holdsRow(other.held, ownerId, row.name));
      if (also.length) {
        const tag = el("span", "own", `⇄ ${also.map((item) => item.title).join(zhPair(", ", "、"))}`);
        tag.title = zh("Another switch also sets this row. Whichever you press last wins.");
        bits.push(tag);
      }
      label.append(...bits);
      menu.append(label);
      const item = { node: stackNode, name: row.name, input, label };
      boxes.push(item);
      group.items.push(item);
    }
  }
  filter.addEventListener("input", () => {
    const q = filter.value.trim().toLowerCase();
    for (const group of groups) {
      let shown = 0;
      for (const item of group.items) {
        const hit = !q || item.name.toLowerCase().includes(q);
        item.label.style.display = hit ? "" : "none";
        if (hit) shown += 1;
      }
      group.head.style.display = shown ? "" : "none";
    }
  });
  menu.append(el("div", "qgtools-ws-menu-rule"));
  const onlyLoaderRows = hosts.length > 0 && hosts.every((host) => host.kind === "loader");
  menu.append(el("div", "qgtools-ws-menu-note", onlyLoaderRows
    ? zh("This switch only turns the picked rows on and off. A LoRA loader keeps each row's strength as set on the loader itself.")
    : zh("Turning this switch on restores the strength each picked row has now. Turning it off leaves strength alone. Done saves the strength the rows hold at that moment, so open this list and press Done again to refresh it.")));
  const foot = el("div", "qgtools-ws-menu-foot");
  const cancel = button("qgtools-ws-menu-item", zh("Cancel"));
  const ok = button("qgtools-ws-menu-item primary", zh("Done"));
  foot.append(cancel, ok);
  menu.append(foot);
  cancel.addEventListener("click", () => closeMenu());
  ok.addEventListener("click", () => {
    const pickedRows = boxes.filter((box) => box.input.checked).map((box) => ({ node: box.node, name: box.name }));
    closeMenu();
    applyRowPick(state, key, pickedRows);
  });
  positionMenu(menu, anchor);
}

function closeMenu() {
  if (!openMenu) return;
  openMenu.abort.abort();
  openMenu.element.remove();
  openMenu.anchor.classList.remove("open");
  openMenu = null;
}

// 菜单组之间的分隔线：共享常量，两个菜单引用同一个。
const SEP = Object.freeze({ rule: true });

// 一次只挂一个菜单：同一个按钮再点一次就收起。传入的是「零件清单」（标题 / 分隔线 /
// 选项），选项的禁用、危险色与点击后先关菜单都在这里统一处理。
function openRowMenu(anchor, parts) {
  const wasOpen = openMenu?.anchor === anchor;
  closeMenu();
  if (wasOpen) return;
  const menu = el("div", "qgtools-ws-menu");
  for (const part of parts) {
    if (part.head !== undefined) {
      const heading = el("div", `qgtools-ws-menu-head${part.sub ? " sub" : ""}`, part.head);
      if (!part.sub) heading.setAttribute("translate", "no");
      menu.append(heading);
      continue;
    }
    if (part.rule) {
      menu.append(el("div", "qgtools-ws-menu-rule"));
      continue;
    }
    const choice = button(`qgtools-ws-menu-item${part.danger ? " danger" : ""}`, part.label, part.title);
    choice.disabled = Boolean(part.disabled);
    choice.addEventListener("click", () => {
      closeMenu();
      part.run();
    });
    menu.append(choice);
  }
  positionMenu(menu, anchor);
}

// 「加入选中的 N 个」：有数字用计数的句子，没有就用不带数字的。
function counted(one, many, count) {
  return count > 0 ? many.replace("{n}", String(count)) : one;
}

// 自制开关的三点菜单。
function showMenu(state, key, anchor) {
  const id = Number(key.slice(1));
  const settings = settingsOf(state.node);
  const index = settings.switches.findIndex((item) => item.id === id);
  const entry = settings.switches[index];
  if (!entry) return;
  const pick = picked(state);
  const ids = pickedIds(pick);
  const held = heldCount(entry, ids);
  const fresh = pick.count - held;
  const offHeld = offHeldCount(entry, ids);
  const offFresh = offFreshCount(entry, ids);
  const inside = held + offHeld;
  const holdHow = "Select nodes or groups on the canvas first, then add them to this switch";
  const outHow = "Select nodes this switch holds first, then take them out of it";
  const sideHow = "Select nodes or groups on the canvas first. They run only while this switch is off, and are bypassed (or muted, per Settings) while it is on.";
  const offOutHow = "Select nodes that run only while this is off, then take them off that side. They stay as they are.";

  openRowMenu(anchor, [
    { head: entry.title },
    { label: zh("Rename"), run: () => startRename(state, key) },
    { label: zh("Select its nodes"), run: () => selectMembers(state, key), title: "Select every node this switch turns off and on" },
    SEP,
    {
      label: counted(zh("Add the selected"), zh("Add the {n} selected"), fresh),
      run: () => writeSettings(state, addMembers(settings, id, ids)),
      disabled: fresh < 1,
      title: holdHow,
    },
    {
      label: counted(zh("Take out the selected"), zh("Take out the {n} selected"), inside),
      run: () => writeSettings(state, removeMembers(settings, id, ids)),
      disabled: inside < 1,
      title: outHow,
    },
    SEP,
    { head: zh("Its other side"), sub: true },
    {
      label: counted(zh("The selected run only while this is off"), zh("{n} of the selected run only while this is off"), offFresh),
      run: () => writeSettings(state, addOffMembers(settings, id, ids)),
      disabled: offFresh < 1,
      title: sideHow,
    },
    {
      label: counted(zh("Take the selected off that side"), zh("Take the {n} selected off that side"), offHeld),
      run: () => writeSettings(state, removeOffMembers(settings, id, ids)),
      disabled: offHeld < 1,
      title: offOutHow,
    },
    SEP,
    // 选 LoRA 行：界面不再提供「保存为开 / 保存为关」的新增入口，但老存档照旧读取。
    { head: zh("LoRA rows"), sub: true },
    {
      label: zh("Choose LoRA rows"),
      run: () => openRowPicker(state, key, anchor),
      disabled: !stackNodesOf(state).some((node) => stackStateOf(node)?.rows?.some((row) => row?.name)),
      title: "Pick rows of a LoRA stack or a LoRA loader. This switch turns those rows on and off and leaves the rest alone.",
    },
    SEP,
    { label: zh("Move up"), run: () => writeSettings(state, moveSwitch(settings, id, -1)), disabled: index < 1 },
    { label: zh("Move down"), run: () => writeSettings(state, moveSwitch(settings, id, 1)), disabled: index >= settings.switches.length - 1 },
    SEP,
    {
      label: zh("Delete this switch"),
      run: () => writeSettings(state, removeSwitch(settings, id)),
      danger: true,
      title: "Removes the switch. Its nodes stay as they are.",
    },
  ]);
}

// 分组行的三点菜单：选中分组里的节点，或把这一行从卡片上拿走（不动画布）。
function showGroupMenu(state, key, anchor) {
  const row = read(state).rows.find((candidate) => rowKey(candidate) === key);
  if (!row) return;
  openRowMenu(anchor, [
    { head: row.title },
    { label: zh("Select its nodes"), run: () => selectMembers(state, key), title: "Select every node this group holds" },
    SEP,
    {
      label: zh("Delete this switch"),
      run: () => writeSettings(state, hideGroup(settingsOf(state.node), { id: row.group?.id, title: row.title })),
      danger: true,
      title: "Remove this group's row from this card. Nothing on the canvas changes, and Restore in Settings brings the row back.",
    },
  ]);
}

// 把菜单挂在按钮下方：贴边会翻到上方，点外面或 Esc 关闭。
function positionMenu(menu, anchor) {
  document.body.append(menu);
  const at = anchor.getBoundingClientRect();
  const box = menu.getBoundingClientRect();
  const left = Math.min(at.right - box.width, window.innerWidth - box.width - 8);
  let top = at.bottom + 4;
  if (top + box.height > window.innerHeight - 8) top = Math.max(8, at.top - box.height - 4);
  menu.style.left = `${Math.max(8, left)}px`;
  menu.style.top = `${top}px`;
  const abort = new AbortController();
  document.addEventListener(
    "pointerdown",
    (event) => { if (!menu.contains(event.target) && !anchor.contains(event.target)) closeMenu(); },
    { capture: true, signal: abort.signal },
  );
  window.addEventListener(
    "keydown",
    (event) => { if (event.key === "Escape") { event.stopPropagation(); closeMenu(); } },
    { capture: true, signal: abort.signal },
  );
  anchor.classList.add("open");
  openMenu = { element: menu, abort, anchor };
}

// ---------- 行文案 ----------

// 一行的所有文字（标签、悬停说明、计数、提示、开关两侧 tooltip）在落到 DOM 之前
// 一次算好；纯函数，不碰 document，文案集中在一处。
function describeRow(data, settings, made) {
  const label = rowLabel(data);
  const pairs = data.pairs ?? [];
  const offNodes = data.offMembers ?? [];
  const more = (total) => zh(" and {n} more").replace("{n}", String(total - 6));
  const named = (list) => list.slice(0, 6).map(nodeTitle).join(", ") + (list.length > 6 ? more(list.length) : "");
  const sets = pairs.slice(0, 6).map((pair) => `${nodeTitle(pair.live)} (${pair.row ?? pair.widget})`).join(", ");
  const parts = [];
  if (data.members.length) parts.push(zh("turns off and on {a}").replace("{a}", named(data.members)));
  if (offNodes.length) parts.push(zh("runs only while it is off: {a}").replace("{a}", named(offNodes)));
  if (pairs.length) parts.push(zh("changes {a}").replace("{a}", sets + (pairs.length > 6 ? more(pairs.length) : "")));
  const hover = made
    ? parts.length ? zh("{a}: {b}").replace("{a}", label).replace("{b}", parts.join(zhSep()))
      : data.half ? zh("{a}: set for one side only").replace("{a}", label)
        : zh("{a}: its nodes are gone").replace("{a}", label)
    : zh("{a}: every node inside this group").replace("{a}", label);

  const quiet = settings.off === "mute" ? "muted" : "bypassed";
  const sided = hasOffSide(data.entry);
  const sideHint = offNodes.length
    ? zh("Runs only while this is off: {a} ({b} while it is on)").replace("{a}", named(offNodes)).replace("{b}", zh(quiet))
    : zh("Nothing is on its other side now: the nodes or groups put there are gone or empty.");

  const waiting = data.half && !pairs.length && !data.members.length && !offNodes.length;
  const changed = data.state === "mixed" && pairs.some((pair) => pair.now === "other");
  const count = changed ? zh("changed")
    : data.state === "mixed" ? `${data.on}/${data.total}`
      : waiting ? zh("half set")
        : data.state === "empty" ? zh("empty") : "";
  const countedTitle = offNodes.length
    ? (pairs.length ? zh("{a} of its {b} nodes and settings are set for on") : zh("{a} of its {b} nodes are set for on"))
    : (pairs.length ? zh("{a} of its {b} nodes and settings are on") : zh("{a} of its {b} nodes run"));
  const countHint = changed
    ? zh("A setting this switch changes was set by hand to something else. Click off or on to set it again.")
    : data.state === "mixed" ? countedTitle.replace("{a}", String(data.on)).replace("{b}", String(data.total))
      : waiting ? zh("Set for one side only: the other side is empty, so the switch acts one way.")
        : data.state !== "empty" ? ""
          : made ? zh("Its nodes are gone. Add some from its menu in the edit view, or delete the switch.") : zh("No nodes inside this group yet");

  const nothingOwn = pairs.length > 0 && !data.members.length;
  const offLead = nothingOwn ? zh('Switch "{a}" off') : settings.off === "mute" ? zh('Mute "{a}"') : zh('Bypass "{a}"');
  const onLead = nothingOwn ? zh('Switch "{a}" on') : zh('Run "{a}"');
  const offTails = [];
  if (offNodes.length) offTails.push(zh("its other side starts running"));
  const onTails = [];
  if (offNodes.length) onTails.push(settings.off === "mute" ? zh("its other side is muted") : zh("its other side is bypassed"));
  if (settings.exclusive) onTails.push(zh("the other rows are switched off"));
  const say = (lead, tails) => [lead.replace("{a}", label), ...tails].join(zhSep());
  return { label, hover, count, countHint, sided, sideHint, turnOff: say(offLead, offTails), turnOn: say(onLead, onTails) };
}

// 一行的 关 | 开 胶囊：两半是同一个开关，点任一半都会翻；只有混合态时由点的半边
// 决定目标。
function buildToggle(state, key) {
  const pill = el("div", "qgtools-card-seg qgtools-card-bool qgtools-ws-pill");
  pill.setAttribute("role", "group");
  const off = button("", "off");
  const on = button("", "on");
  off.addEventListener("click", () => switchRow(state, key, false));
  on.addEventListener("click", () => switchRow(state, key, true));
  pill.append(off, on);
  return { pill, off, on };
}

// 自制开关的名字输入框：平时藏着，改名时顶替标题。Enter 保存，Esc 还原。
function buildName(state, key) {
  const input = el("input", "qgtools-card-text qgtools-ws-name");
  input.type = "text";
  input.maxLength = TITLE_MAX;
  input.spellcheck = false;
  input.hidden = true;
  input.title = zh("Name this switch, then press Enter");
  input.addEventListener("keydown", (event) => {
    keepKeyInField(event);
    if (event.key === "Enter") input.blur();
    else if (event.key === "Escape") stopRename(state, { keep: false });
  });
  input.addEventListener("blur", () => {
    if (state.renaming === key) stopRename(state, { keep: true });
  });
  return input;
}

// 只有编辑态显示的「另一侧」标记。
function buildSides() {
  const mark = el("span", "qgtools-ws-sides");
  mark.append(sidesIcon());
  return mark;
}

// 一整行：色点 | 名字(输入框) | 节点数 | ⇄N | 胶囊 | 准星 | 三点。
function buildRow(state, key, made) {
  const row = el("div", "qgtools-card-row qgtools-ws-row");
  const chip = el("span", "qgtools-ws-chip");
  const title = el("span", "qgtools-ws-title");
  title.setAttribute("translate", "no");
  const count = el("span", "qgtools-ws-count");
  const rowCount = el("span", "qgtools-ws-rowcount");
  const toggle = buildToggle(state, key);
  const go = button("qgtools-ws-tool", undefined, "Bring this part into view");
  go.append(frameIcon());
  go.addEventListener("click", () => frameRow(state, key));
  const more = button("qgtools-ws-tool", undefined, made
    ? "Rename, change or delete this switch"
    : "Select the group's nodes, or remove its row from this card");
  more.append(moreIcon());
  more.addEventListener("click", () => (made ? showMenu : showGroupMenu)(state, key, more));

  const name = made ? buildName(state, key) : null;
  const sides = made ? buildSides() : null;
  row.append(chip, title, ...(made ? [name, sides] : []), count, rowCount, toggle.pill, go, more);

  // 点名字把视图移到这一行：延后 300ms，双击时由 dblclick 取消，避免刚改名卡片跑掉。
  let frameTimer = null;
  title.addEventListener("click", () => {
    if (frameTimer) return;
    frameTimer = setTimeout(() => {
      frameTimer = null;
      frameRow(state, key);
    }, 300);
  });
  title.addEventListener("dblclick", () => {
    if (frameTimer) {
      clearTimeout(frameTimer);
      frameTimer = null;
    }
    if (!editOpen(state.node)) setEdit(state, true);
    else if (made) startRename(state, key);
  });

  const sync = (data, settings) => {
    const text = describeRow(data, settings, made);
    for (const stateName of ["off", "mixed", "empty"]) row.classList.toggle(stateName, data.state === stateName);
    chip.style.setProperty("--chip", data.color ?? (made ? accentColor() : NO_COLOR));
    title.textContent = text.label;
    title.title = data.state === "empty"
      ? text.hover
      : `${text.hover}\n${zh("Click the name to bring its nodes into view")}`;
    count.textContent = text.count;
    count.title = text.countHint;

    const bound = settings.switches.find((item) => item.id === Number(String(key).slice(1)));
    const heldRows = bound ? heldRowNames(bound) : new Map();
    const stackNodes = stackNodesOf(state);
    let rowTotal = 0;
    let shippingRows = 0;
    for (const [nodeId, names] of heldRows) {
      rowTotal += names.length;
      const target = stackNodes.find((item) => String(item.id) === String(nodeId));
      if (String(target?.type) === "QG_LoraSwitchStack") shippingRows += names.length;
    }
    rowCount.textContent = rowTotal ? `⇄${rowTotal}` : "";
    rowCount.title = rowTotal
      ? (shippingRows
        ? zh("Sets {n} LoRA rows, {m} of them in the shipping stack.")
          .replace("{n}", String(rowTotal)).replace("{m}", String(shippingRows))
        : zh("Sets {n} LoRA rows.").replace("{n}", String(rowTotal)))
      : "";
    if (sides) {
      row.classList.toggle("sided", text.sided);
      sides.title = text.sideHint;
    }
    toggle.pill.classList.toggle("mixed", data.state === "mixed");
    toggle.off.classList.toggle("on", data.state === "off");
    toggle.on.classList.toggle("on", data.state === "on");
    toggle.off.setAttribute("aria-pressed", String(data.state === "off"));
    toggle.on.setAttribute("aria-pressed", String(data.state === "on"));
    const flip = data.state === "off" ? zhClick(text.turnOn) : data.state === "on" ? zhClick(text.turnOff) : null;
    toggle.off.title = flip ?? text.turnOff;
    toggle.on.title = flip ?? text.turnOn;
  };
  return { row, title, name, sync };
}

// ---------- 卡片组装 ----------

function declaredHeight(state) {
  return state.height + WRAPPER_INSET;
}

// 卡片要放哪些行，交给 cardHeight 算总高。没有「单选药丸」那套分支。
function measureCard(listed, edit, open, settings) {
  const rows = [];
  if (!listed) rows.push({ widget: "hint", height: HINT_HEIGHT });
  for (let index = 0; index < listed; index += 1) rows.push({ widget: "switch" });
  if (edit) {
    rows.push({ widget: "bar" }, { group: "settings" });
    if (open) for (let index = 0; index < settingsRowCount(settings); index += 1) rows.push({ widget: "setting" });
  }
  return cardHeight(rows);
}

// 空卡片的提示：按当前视图与分组设置给一句完整的话。
function hintText(edit, groupCount, settings) {
  if (!edit) return zh("No switches yet. Click here to make one.");
  if (groupCount && settings.groups !== "none") {
    return zh("No group matches the Groups setting. Select nodes and press + Switch.");
  }
  return zh("Select the nodes of one part, such as a box and its Save, then press + Switch.");
}

// 按 key 复用/移动/清理一行：rename 中的输入框不能因重排丢光标，所以位置没变就不动。
function syncChildren(container, store, rows, { make, update, forget, elementOf = (entry) => entry }) {
  const seen = new Set();
  let cursor = container.firstElementChild;
  for (const row of rows) {
    const key = rowKey(row);
    let entry = store.get(key);
    if (!entry) {
      entry = make(row, key);
      store.set(key, entry);
    }
    update(entry, row);
    const element = elementOf(entry);
    if (cursor === element) cursor = cursor.nextElementSibling;
    else container.insertBefore(element, cursor);
    seen.add(key);
  }
  for (const [key, entry] of store) {
    if (seen.has(key)) continue;
    forget?.(entry, key);
    elementOf(entry).remove();
    store.delete(key);
  }
}

function syncRows(state, rows, settings) {
  syncChildren(state.list, state.rows, rows, {
    make: (data, key) => buildRow(state, key, data.kind === "switch"),
    update: (entry, data) => entry.sync(data, settings),
    elementOf: (entry) => entry.row,
    forget: (entry, key) => {
      if (state.renaming === key) state.renaming = null;
    },
  });
}

// 行以外的一切：空卡片提示、编辑栏、设置块。
function syncChrome(state, { edit, open, settings, rows, groupCount, pick }) {
  state.hint.classList.toggle("hidden", rows.length > 0);
  state.hint.textContent = hintText(edit, groupCount, settings);
  state.hint.classList.toggle("link", !edit);
  state.bar.classList.toggle("hidden", !edit);
  state.done.title = zh("Show only the labels and their switches. Double-click a label, or right-click the node, to edit again.");
  state.add.classList.toggle("ready", pick.count > 0);
  state.add.textContent = pick.count > 0
    ? zh("+ Switch from {n} selected").replace("{n}", String(pick.count))
    : zh("Select nodes, then add a switch");
  state.settings.sync(settings, edit, open);
}

// 让节点尺寸贴住卡片内容；只有真的变了才写，否则会和画布/撤销历史打架。
function fitCard(state, { edit, open, settings, listed }) {
  const height = measureCard(listed, edit, open, settings);
  const floor = minWidth(state.node);
  holdVueNodeMinWidth(state.root, floor);
  if (height === state.height && (state.node.size?.[0] ?? 0) >= floor) return;
  state.height = height;
  const width = Math.max(floor, state.node.size?.[0] || NODE_WIDTH);
  state.node.setSize?.([width, state.node.computeSize?.()[1] || declaredHeight(state)]);
  state.node.graph?.setDirtyCanvas?.(true, true);
}

function render(state, settings, rows, groupCount, pick) {
  const edit = editOpen(state.node);
  const open = settingsOpen(state.node);
  state.root.classList.toggle("edit", edit);
  syncRows(state, rows, settings);
  syncChrome(state, { edit, open, settings, rows, groupCount, pick });
  fitCard(state, { edit, open, settings, listed: rows.length });
}

function refresh(state) {
  if (state.disposed) return;
  if (state.timer !== null) {
    clearTimeout(state.timer);
    state.timer = null;
  }
  state.checkedAt = performance.now();
  const { settings, groups, rows } = read(state);
  const node = state.node;
  const edit = editOpen(node);
  const pick = edit ? picked(state) : { nodes: [], groups: [], count: 0 };
  const signature = [
    rowsSignature(rows, settings, rowKey), groups.length, edit, settingsOpen(node), pick.count,
  ].join("|");
  if (signature === state.signature) return;
  state.signature = signature;
  render(state, settings, rows, groups.length, pick);
}

// 画布每帧都会调 onDrawForeground：读图最多每 RECHECK_MS 一次，最后一帧之后必读一次。
function scheduleCheck(state) {
  if (state.disposed || state.timer !== null) return;
  const shown = app.canvas?.getCurrentGraph?.() ?? app.canvas?.graph;
  if (state.node.graph && shown && state.node.graph !== shown) return;
  const wait = Math.max(0, state.checkedAt + RECHECK_MS - performance.now());
  state.timer = setTimeout(() => {
    state.timer = null;
    refresh(state);
  }, wait);
}

function ensureRedrawHook() {
  const canvas = app.canvas;
  if (!canvas || canvas === hookedCanvas) return;
  hookedCanvas = canvas;
  chainCallback(canvas, "onDrawForeground", () => {
    for (const state of live) scheduleCheck(state);
  });
}

// 包一层节点自己的 computeSize，把底部多余的槽位留白扣掉。
function trimNodeBottom(node) {
  const inherited = node.computeSize;
  if (typeof inherited !== "function") return;
  node.computeSize = function (out) {
    const size = inherited.call(this, out);
    if (size && size[1] > BOTTOM_TRIM * 4) size[1] -= BOTTOM_TRIM;
    return size;
  };
}

// 只摆零件：外框、提示、编辑栏、行容器、设置块，尚不接事件。
function createCard(node) {
  ensureCss();
  const root = el("div", "qgtools-ws");
  const card = el("div", "qgtools-card");
  const list = el("div", "qgtools-ws-list");
  const hint = button("qgtools-ws-hint hidden");
  const bar = el("div", "qgtools-card-row qgtools-ws-bar hidden");
  const add = button("qgtools-ws-add", zh("+ Switch"), "Select the nodes of one part on the canvas, then press this: they get one switch");
  const done = button("qgtools-ws-done", zh("Done"));
  bar.append(add, done);
  root.append(card);

  const state = {
    node, root, list, hint, bar, add, done, rows: new Map(), settings: null, renaming: null,
    height: 0, signature: "", checkedAt: 0, timer: null, disposed: false,
  };
  node.__qgWorkflowSwitches = state;
  card.append(list, hint, bar);
  state.settings = buildSettings(state);
  card.append(state.settings.header, ...state.settings.rows);
  return state;
}

// 接事件：按钮、双击、卡片内点击不拖动画布、空白处仍可拖节点。
function wireCard(state) {
  state.add.addEventListener("click", () => newSwitch(state));
  state.done.addEventListener("click", () => setEdit(state, false));
  state.hint.addEventListener("click", () => setEdit(state, true));
  state.root.addEventListener("pointerdown", (event) => {
    if (event.target.closest("button,input,select")) event.stopPropagation();
  });
  state.root.addEventListener("dblclick", (event) => event.stopPropagation());
}

// 把卡片作为 DOM 控件挂到节点上，并固定尺寸规则：宽可拉大、高贴着内容。
function attachCard(node, state) {
  const widget = node.addDOMWidget(WIDGET_NAME, "qg_workflow_switches", state.root, {
    serialize: false,
    hideOnZoom: false,
    getMinHeight: () => declaredHeight(state),
  });
  keepDomWidgetWidthAuto(widget);
  widget.serialize = false;
  // LiteGraph 拖拽缩放调 node.computeSize()（不带参数），返回宽度会被当成最小宽度；
  // 下限必须是 minWidth(node)，不能回落到当前宽度。
  widget.computeSize = (width) => {
    const floor = minWidth(node);
    const wanted = Number(width);
    return [Math.max(floor, Number.isFinite(wanted) && wanted > 0 ? wanted : floor), declaredHeight(state)];
  };
  pinVuePanelHeight(widget);
  widget.options.minNodeSize = [SMALL_MIN_WIDTH, 60];
  holdNodeMinWidth(widget, () => minWidth(node));
  trimNodeBottom(node);
  state.widget = widget;
  return widget;
}

function buildPanel(node) {
  if (node.__qgWorkflowSwitches) return node.__qgWorkflowSwitches;
  const state = createCard(node);
  wireCard(state);
  attachCard(node, state);
  live.add(state);
  ensureRedrawHook();
  return state;
}

function dispose(node) {
  const state = node.__qgWorkflowSwitches;
  if (!state) return;
  state.disposed = true;
  if (state.timer !== null) clearTimeout(state.timer);
  state.timer = null;
  if (openMenu && state.root.contains(openMenu.anchor)) closeMenu();
  live.delete(state);
}

// ---------- 注册 ----------

app.registerExtension({
  name: "QG.WorkflowSwitches",
  setup() {
    ensureRedrawHook();
    // 整块复制粘贴后，副本卡片里的 id 要跟到副本节点，否则粘出来全是「空」。
    onPaste(({ nodes, groups, created }) => {
      for (const node of created) {
        if (!isSwitches(node)) continue;
        const moved = repointSwitches(node.properties?.[SETTINGS_PROPERTY], nodes, groups);
        if (!moved) continue;
        node.properties ??= {};
        node.properties[SETTINGS_PROPERTY] = moved;
        const state = node.__qgWorkflowSwitches;
        if (state) {
          state.signature = "";
          refresh(state);
        }
      }
    });
  },
  beforeRegisterNodeDef(nodeType, nodeData) {
    if (nodeData?.name !== NODE_CLASS) return;
    nodeType.prototype.isVirtualNode = true;

    chainCallback(nodeType.prototype, "onNodeCreated", function () {
      this.isVirtualNode = true;
      this.widgets_start_y = WIDGETS_TOP;
      this.properties ??= {};
      this.properties[SETTINGS_PROPERTY] ??= { ...DEFAULT_SETTINGS, switches: [] };
      this.properties[SHOW_EDIT] ??= true;
      buildPanel(this);
      this.setSize?.([Math.max(this.size?.[0] || 0, NODE_WIDTH), this.size?.[1] || 0]);
    });
    chainCallback(nodeType.prototype, "onAdded", function () {
      const state = buildPanel(this);
      state.disposed = false;
      state.signature = "";
      live.add(state);
      queueMicrotask(() => refresh(state));
    });
    chainCallback(nodeType.prototype, "onConfigure", function () {
      const state = buildPanel(this);
      state.signature = "";
      queueMicrotask(() => refresh(state));
    });
    chainCallback(nodeType.prototype, "getExtraMenuOptions", function (_canvas, options) {
      const state = this.__qgWorkflowSwitches;
      if (!state || !Array.isArray(options)) return;
      const { settings } = read(state);
      const edit = editOpen(this);
      const items = [{
        content: edit ? zh("Show only the switches") : zh("Edit switches"),
        callback: () => setEdit(state, !edit),
      }];
      if (!settings.exclusive) items.push({ content: zh("Switch everything on"), callback: () => switchAll(state, true) });
      items.push({ content: zh("Switch everything off"), callback: () => switchAll(state, false) });
      items.push(null);
      options.unshift(...items);
    });
    // 卡片高度由内容决定：拖拽角把节点拉高后，下一帧就吸回去。
    chainCallback(nodeType.prototype, "onDrawForeground", function () {
      if (this.flags?.collapsed || !this.__qgWorkflowSwitches) return;
      const natural = this.computeSize?.()[1];
      if (natural && this.size[1] !== natural) {
        this.setSize?.([this.size[0], natural]);
        this.setDirtyCanvas?.(true, false);
      }
    });
    chainCallback(nodeType.prototype, "onRemoved", function () {
      dispose(this);
    });
  },
});
