/**
 * QG 种子 — 一张卡片管住一个种子（前端，2026-12-22 完全自写）。
 *
 * 参考 ComfyUI-AusBoss「Seed 🆎」的卡片交互（MIT），代码整体重写。
 * 节点 ID 仍是 QG_Seed：老工作流里用「三个按钮」那版的节点，打开后
 * 自动换成这张卡片，连线不用重接。
 *
 * 卡片只是外观，真正的值仍写在两个被藏起来的控件上：
 *   seed（INT）+ control_after_generate（ComfyUI 给名为 seed 的 INT 自动附加）——
 * 存盘、撤销与 API 格式因此完全不变。分段按钮（随机值 / 固定 / Step）只改
 * 隐藏控件，队列之后的抽值仍交给 ComfyUI 自己的「生成后控制」逻辑。
 *
 * 后端每次运行会把实际用的种子通过 ui.seed 回传：随机值模式下框里已经是
 * 下一枚种子了，底部「上次运行」与「用上次」读回传值才准。服务器缓存命中
 * 或运行快到 onExecuted 不到时，由 prompt_scope 从排队提交的 prompt 里补交
 * 同一形状的回包，历史照样更新。
 *
 * 数字框右侧的齿轮打开「种子设置」，可在这张卡片的两种外观之间切换：
 *   完整 —— 现在的整张卡片（模式按钮、新种子、用上次、跑过的种子）；
 *   紧凑 —— 一行：数字 + 模式胶囊（点一下换模式）+ 骰子（抽新种子）。
 * 外观存在节点 properties（qg_seed_look）；上次挑的那档也是新建节点的默认。
 */

import { app } from "/scripts/app.js";
import { sizeFor } from "../shared/node_width.mjs?v=202701011340";
import {
  BRAND,
  chainCallback,
  keepDomWidgetWidthAuto,
  notifyQgChange,
  zhPair,
} from "../shared/index.mjs?v=202701011340";
import { keepKeyInField } from "../shared/canvas_passthrough.mjs?v=202701011340";
import { copyToClipboard } from "../shared/clipboard.mjs?v=202701011340";
import { hideInputsInDef, hideWidget } from "../shared/widget_visibility.mjs?v=202701011340";
import { holdNodeMinWidth, pinVuePanelHeight } from "../shared/panel_layout.mjs?v=202701011340";
import { fitNodeToPanelHeight, unwatchVueShell, watchVueShell } from "../shared/vue_panel_fit.mjs?v=202701011340";
import { formatSeed, pushSeed, seedFromExecuted } from "../shared/seed_history.mjs?v=202701011340";
import { isForeignRun } from "../shared/prompt_scope.mjs?v=202701011340";
import {
  SEED_LOOK_COMPACT,
  SEED_LOOK_FULL,
  SEED_LOOK_PROPERTY,
  SEED_LOOK_SCOPE,
  SEED_LOOKS,
  controlChip,
  nextControl,
  seedLook,
  setSeedLook,
} from "../shared/seed_look.mjs?v=202701011340";
import {
  closeSettingsMenu,
  gearIconSvg,
  loadSettings,
  openSettingsMenu,
} from "../shared/settings_menu.mjs?v=202701011340";

const NODE_ID = "QG_Seed";
const STYLE_ID = "qgtools-seed-css";
const PANEL_WIDGET = "qgtools_seed_panel";
const HISTORY_PROP = "qg_seed_history"; // 最新的排最前
// 与 ComfyUI 自带的随机上限保持一致（2^50，double 的精确整数区间内）。
const ROLL_MAX = 0x4000000000000;
const CARD_HEIGHT = 158;
// 紧凑档是一行：卡片上下 8px 内边距 + 32px 行 + 下边距 2px 后的 50px 卡片。
const COMPACT_CARD_HEIGHT = 50;
// DOM 控件外层还有一圈内边距，面板申报高度要把它算进去。
const PANEL_INSETS = 20;
// 与尺寸表的 minH 一致（紧凑档面板 70 高，节点高度不能再被更高的地板卡住）。
const MIN_NODE_HEIGHT = 70;
const { w: NODE_WIDTH, minW: MIN_WIDTH } = sizeFor(NODE_ID);

// 读「新建种子默认用哪档外观」用的极简 schema（与设置弹窗同作用域、同键）。
const LOOK_STORAGE_SCHEMA = [
  { key: "look", type: "choice", options: SEED_LOOKS, default: SEED_LOOK_FULL },
];

function panelHeight(node) {
  const card = seedLook(node) === SEED_LOOK_COMPACT ? COMPACT_CARD_HEIGHT : CARD_HEIGHT;
  return card + PANEL_INSETS;
}

const COPY_ICON =
  '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" ' +
  'stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
  '<rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h10"/></svg>';
const DONE_ICON =
  '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" ' +
  'stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
  '<path d="M4 12.5 9.5 18 20 6.5"/></svg>';
// 紧凑行的骰子直接显示系统彩色骰子字符（与上游种子节点同款图标）。
const DICE_ICON = "🎲";

let menuOpen = null;
let settingsNode = null;

const SANS = '-apple-system,BlinkMacSystemFont,"Segoe UI","Microsoft YaHei",sans-serif';
const MONO = 'ui-monospace,"SF Mono",Menlo,Consolas,monospace';

function ensureStyle() {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement("style");
  style.id = STYLE_ID;
  style.textContent = `
.qgtools-seed{box-sizing:border-box;width:100%;height:100%;padding:0 2px 2px;pointer-events:none;overflow:hidden;font:12px/1.3 ${SANS};color:#c8dddd;}
.qgtools-seed *{box-sizing:border-box;}
.qgtools-seed-card{display:flex;flex-direction:column;gap:7px;height:100%;padding:8px;overflow:hidden;border:1px solid var(--qg-accent-fade, rgba(0,180,170,.22));border-radius:8px;background:rgba(0,0,0,.28);}
.qgtools-seed-field{display:flex;align-items:center;gap:6px;height:38px;padding:0 6px 0 12px;border:1px solid #2a3437;border-radius:7px;background:#0b0f10;pointer-events:auto;}
.qgtools-seed-field:focus-within{border-color:var(--qg-accent, ${BRAND});}
.qgtools-seed-field.linked{opacity:.55;}
.qgtools-seed-field input{flex:1 1 auto;min-width:0;height:100%;border:none;outline:none;background:transparent;color:#eef7f6;font:600 17px/1 ${MONO};font-variant-numeric:tabular-nums;letter-spacing:.01em;}
.qgtools-seed-field input:disabled{color:#8ba3a1;}
.qgtools-seed-tag{flex:none;color:#5f7674;font-size:9.5px;letter-spacing:.12em;}
.qgtools-seed-icon{flex:none;display:inline-flex;align-items:center;justify-content:center;width:26px;height:26px;border:1px solid transparent;border-radius:5px;background:transparent;color:#8ba3a1;cursor:pointer;pointer-events:auto;}
.qgtools-seed-icon:hover{border-color:#3a4a4d;background:#1a2224;color:#fff;}
.qgtools-seed-seg{display:grid;grid-template-columns:1fr 1fr 1fr;height:30px;padding:3px;border:1px solid #2a3437;border-radius:7px;background:#0f1516;pointer-events:auto;}
.qgtools-seed-seg button{border:none;border-radius:5px;background:transparent;color:#8ba3a1;font:600 12px/1 ${SANS};cursor:pointer;}
.qgtools-seed-seg button:hover{color:#fff;}
.qgtools-seed-seg button.on{background:var(--qg-accent, ${BRAND});color:var(--qg-on-accent, #04201d);}
.qgtools-seed-row{display:grid;grid-template-columns:1fr 1fr 30px;gap:6px;height:32px;}
.qgtools-seed-btn{height:100%;border:1px solid #2a3437;border-radius:7px;background:#16201f;color:#d8ecea;font:600 12px/1 ${SANS};cursor:pointer;pointer-events:auto;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
.qgtools-seed-btn:hover{border-color:var(--qg-accent, ${BRAND});color:#fff;}
.qgtools-seed-btn:disabled{opacity:.4;cursor:default;pointer-events:none;}
.qgtools-seed-hint{overflow:hidden;white-space:nowrap;text-overflow:ellipsis;color:#6f8886;font-size:10.5px;text-align:center;}
.qgtools-seed-hint b{color:var(--qg-accent-soft, #9fe3dc);font-weight:600;font-family:${MONO};}
.qgtools-seed-menu{position:fixed;z-index:10000;min-width:230px;padding:4px;border:1px solid #3a4047;border-radius:7px;background:#1c1f23;box-shadow:0 8px 28px rgba(0,0,0,.5);font:12px/1.3 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;color:#d7dde2;}
.qgtools-seed-menu-head{padding:5px 8px 6px;border-bottom:1px solid #2c3238;color:#78908e;font:10px/1 ${SANS};letter-spacing:.08em;}
.qgtools-seed-menu-item{display:block;width:100%;padding:6px 8px;border:none;border-radius:5px;background:transparent;color:inherit;font:inherit;text-align:left;cursor:pointer;}
.qgtools-seed-menu-item:hover{background:#2c3238;color:#fff;}
.qgtools-seed-menu-item.current{color:var(--qg-accent, ${BRAND});}
/* 顶行：完整档只有数字框；紧凑档在数字框右侧加模式胶囊与骰子。 */
.qgtools-seed-top{display:flex;align-items:center;gap:6px;min-width:0;}
.qgtools-seed-top .qgtools-seed-field{flex:1 1 auto;min-width:0;}
.qgtools-seed-gear{display:inline-flex;align-items:center;justify-content:center;padding:0;}
.qgtools-seed-chip,.qgtools-seed-dice{display:none;flex:none;height:32px;border:1px solid #2a3437;border-radius:7px;background:#0f1516;color:#d8ecea;font:600 11.5px/1 ${SANS};cursor:pointer;pointer-events:auto;align-items:center;justify-content:center;padding:0;}
.qgtools-seed-chip{min-width:56px;padding:0 7px;}
.qgtools-seed-chip.random{border-color:var(--qg-accent-fade, rgba(0,180,170,.55));color:var(--qg-accent, ${BRAND});}
.qgtools-seed-dice{width:32px;font-size:15px;}
.qgtools-seed-chip:hover,.qgtools-seed-dice:hover{border-color:var(--qg-accent, ${BRAND});color:#fff;}
.qgtools-seed-card.compact{gap:0;}
.qgtools-seed-card.compact .qgtools-seed-seg,.qgtools-seed-card.compact .qgtools-seed-row,.qgtools-seed-card.compact .qgtools-seed-hint{display:none;}
.qgtools-seed-card.compact .qgtools-seed-chip,.qgtools-seed-card.compact .qgtools-seed-dice{display:inline-flex;}
.qgtools-seed-card.compact .qgtools-seed-field{height:32px;padding:0 3px 0 9px;}
.qgtools-seed-card.compact .qgtools-seed-field input{font-size:13.5px;letter-spacing:0;}
.qgtools-seed-card.compact .qgtools-seed-tag,.qgtools-seed-card.compact .qgtools-seed-copy{display:none;}
`;
  document.head.appendChild(style);
}

function make(tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

function makeButton(className, text, title) {
  const control = make("button", className, text);
  control.type = "button";
  if (title) control.title = title;
  control.addEventListener("pointerdown", (event) => event.stopPropagation());
  return control;
}

function panelOf(node) {
  return node?.__qgSeedPanel ?? null;
}

function historyOf(node) {
  const stored = node?.properties?.[HISTORY_PROP];
  return Array.isArray(stored) ? stored : [];
}

function seedWidget(node) {
  return node?.widgets?.find((widget) => widget.name === "seed") ?? null;
}

// ComfyUI 把「生成后控制」作为 seed 的联动控件挂出来；老前端则是独立的
// control_after_generate 控件。两种都认，找不到就什么都不做。
function modeWidget(node) {
  const seed = seedWidget(node);
  const linked = seed?.linkedWidgets?.find?.((widget) => Array.isArray(widget?.options?.values));
  if (linked) return linked;
  return node?.widgets?.find((widget) => widget.name === "control_after_generate") ?? null;
}

function seedIsLinked(node) {
  return Boolean(node?.inputs?.some((input) => input?.name === "seed" && input.link != null));
}

function writeMode(node, value) {
  const mode = modeWidget(node);
  if (!mode || !Array.isArray(mode.options?.values)) return;
  if (!mode.options.values.includes(value)) return;
  mode.value = value;
  mode.callback?.(value);
}

function writeSeed(node, value, { pin = true } = {}) {
  const widget = seedWidget(node);
  if (!widget) return;
  widget.value = value;
  widget.callback?.(value);
  if (pin) writeMode(node, "fixed");
  node.setDirtyCanvas?.(true, true);
  notifyQgChange();
}

function randomSeed() {
  return Math.floor(Math.random() * ROLL_MAX);
}

// 紧凑行比完整卡片窄，长种子不截断也不出框：按可用宽度把等宽数字缩到刚好放下
// （等宽数字宽约字号的 0.64 倍）。切回完整档时清掉内联字号，交给 CSS。
function fitCompactNumber(state) {
  const { input, node } = state;
  if (seedLook(node) !== SEED_LOOK_COMPACT) {
    input.style.fontSize = "";
    return;
  }
  const digits = Math.max(1, String(input.value || "").length);
  const room = input.clientWidth || 100;
  const size = Math.max(8, Math.min(13.5, room / (0.64 * digits)));
  input.style.fontSize = `${size.toFixed(1)}px`;
}

function paint(state) {
  const { node } = state;
  const seeds = historyOf(node);
  const latest = seeds[0];
  const mode = modeWidget(node)?.value ?? "fixed";
  const linked = seedIsLinked(node);
  const value = seedWidget(node)?.value;
  const compact = seedLook(node) === SEED_LOOK_COMPACT;

  if (document.activeElement !== state.input) state.input.value = formatSeed(Number(value));
  fitCompactNumber(state);
  state.input.disabled = linked;
  state.field.classList.toggle("linked", linked);
  state.field.title = linked
    ? zhPair("Seed comes from the connected input", "种子来自输入连线")
    : zhPair("Click to type a seed", "点一下直接输入种子");
  state.card.classList.toggle("compact", compact);

  const stepping = mode === "increment" || mode === "decrement";
  state.tag.textContent = mode === "randomize" ? zhPair("Next", "下一枚")
    : mode === "fixed" ? zhPair("Seed", "种子")
      : mode === "decrement" ? zhPair("Decrement", "递减")
        : zhPair("Increment", "递增");
  state.segRandom.classList.toggle("on", mode === "randomize");
  state.segFixed.classList.toggle("on", mode === "fixed");
  state.segStep.classList.toggle("on", stepping);
  state.segStep.textContent = mode === "decrement" ? "Step −1" : "Step +1";
  state.segStep.title = stepping
    ? zhPair("Click again to switch direction (increment / decrement)",
      "再点一下换方向（递增 / 递减）")
    : zhPair("Seed +1 after every queue (click again for -1)",
      "每次排队之后种子 +1（再点一下换 -1）");

  // 紧凑行的模式胶囊：点一下循环 随机 → 固定 → +1 → −1 → 随机。
  const chip = controlChip(mode, zhPair);
  state.chip.textContent = chip.text;
  state.chip.title = chip.title;
  state.chip.classList.toggle("random", mode === "randomize");

  state.useLast.disabled = seeds.length < 1;
  state.more.disabled = seeds.length < 2;
  state.hint.textContent = "";
  if (seeds.length) {
    state.hint.append(zhPair("Last run ", "上次运行 "));
    const strong = document.createElement("b");
    strong.textContent = formatSeed(latest);
    state.hint.append(strong);
    if (mode === "randomize") state.hint.append(zhPair(" · redrawn on every queue", " · 每次排队重新抽一个"));
    // 紧凑档没有底部提示行：上次运行的种子改挂在数字框的悬停说明上。
    if (compact) {
      state.field.title = `${state.field.title} · ${zhPair("Last run", "上次运行")}: ${formatSeed(latest)}`;
    }
  } else {
    state.hint.textContent = mode === "randomize"
      ? zhPair("A new seed is drawn on every queue", "每次排队重新抽一个种子")
      : mode === "fixed"
        ? zhPair("This seed runs every time", "每次都跑这一个种子")
        : zhPair("Automatically ±1 after each queue", "每次排队后自动 ±1");
  }
}

function closeMenu() {
  if (!menuOpen) return;
  menuOpen.abort.abort();
  menuOpen.element.remove();
  menuOpen = null;
}

function openHistory(state) {
  closeMenu();
  const seeds = historyOf(state.node);
  if (!seeds.length) return;

  const menu = make("div", "qgtools-seed-menu");
  const title = make("div", "qgtools-seed-menu-head",
    zhPair("Seeds this node has run", "这个节点跑过的种子"));
  menu.append(title);

  const current = seedWidget(state.node)?.value;
  for (const seed of seeds) {
    const item = makeButton("qgtools-seed-menu-item", formatSeed(seed),
      zhPair("Use this seed and lock it", "填回这个种子并固定"));
    if (seed === current) item.classList.add("current");
    item.addEventListener("click", () => {
      writeSeed(state.node, seed);
      paint(state);
      closeMenu();
    });
    menu.append(item);
  }
  document.body.append(menu);

  const anchor = state.more.getBoundingClientRect();
  const box = menu.getBoundingClientRect();
  const left = Math.min(anchor.right - box.width, window.innerWidth - box.width - 8);
  let top = anchor.bottom + 4;
  if (top + box.height > window.innerHeight - 8) top = Math.max(8, anchor.top - box.height - 4);
  menu.style.left = `${Math.max(8, left)}px`;
  menu.style.top = `${top}px`;

  const abort = new AbortController();
  document.addEventListener(
    "pointerdown",
    (event) => { if (!menu.contains(event.target)) closeMenu(); },
    { capture: true, signal: abort.signal },
  );
  window.addEventListener(
    "keydown",
    (event) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        closeMenu();
      }
    },
    { capture: true, signal: abort.signal },
  );
  menuOpen = { element: menu, abort };
}

async function copySeed(state) {
  const value = seedWidget(state.node)?.value;
  const copied = await copyToClipboard(formatSeed(Number(value)));
  state.copy.innerHTML = copied ? DONE_ICON : "✕";
  state.copy.title = copied
    ? zhPair("Copied", "已复制")
    : zhPair("Copy failed", "复制失败");
  setTimeout(() => {
    state.copy.innerHTML = COPY_ICON;
    state.copy.title = zhPair("Copy seed", "复制种子");
  }, copied ? 700 : 1400);
}

// 存档里的「生成后控制」值有两种形态：
//   数组 —— 按控件顺位，如 widgets_values: [42, "randomize"]
//   字典 —— 按控件名，如 widgets_values: {seed: 42, control_after_generate: "randomize"}
// 字典形若不认，模式会被当成没存过，随机会被误改成固定。
function savedModeOf(config) {
  const raw = config?.widgets_values;
  if (Array.isArray(raw)) {
    return typeof raw[1] === "string" ? raw[1] : null;
  }
  if (raw && typeof raw === "object") {
    for (const key of ["control_after_generate", "control", "seed_mode"]) {
      if (typeof raw[key] === "string") return raw[key];
    }
  }
  return null;
}

// v0.8.4 及更早的哨兵值：-1 随机 / -2 递增 / -3 递减。现在种子必须是非负
// 整数，加载旧工作流时翻译成「模式 + 一个具体种子」。
function migrateLegacy(node, savedMode) {
  const widget = seedWidget(node);
  if (!widget) return;
  const value = Number(widget.value);
  if (Number.isFinite(value) && value < 0) {
    const mode = value === -2 ? "increment" : value === -3 ? "decrement" : "randomize";
    widget.value = randomSeed();
    writeMode(node, mode);
    return;
  }
  // 老存档只有种子、没有模式：按固定处理，否则会被默认的随机抽走。
  if (!savedMode) writeMode(node, "fixed");
  if (!Number.isFinite(value) || value < 0) widget.value = 0;
}

function createPanel(node) {
  if (node.__qgSeedPanel) return node.__qgSeedPanel;
  const seed = seedWidget(node);
  if (!seed) return null;
  ensureStyle();

  const mode = modeWidget(node);
  hideWidget(seed);
  if (mode) hideWidget(mode);

  const root = make("div", "qgtools-seed");
  const card = make("div", "qgtools-seed-card");

  const field = make("div", "qgtools-seed-field");
  const tag = make("span", "qgtools-seed-tag", zhPair("Seed", "种子"));
  const input = document.createElement("input");
  input.type = "text";
  input.inputMode = "numeric";
  input.spellcheck = false;
  const copy = make("button", "qgtools-seed-icon qgtools-seed-copy");
  copy.type = "button";
  copy.innerHTML = COPY_ICON;
  copy.title = zhPair("Copy seed", "复制种子");
  copy.setAttribute("aria-label", zhPair("Copy seed", "复制种子"));
  // 数字框右侧的齿轮（两种外观都在）：打开「种子设置」，在里面挑完整 / 紧凑。
  const gear = makeButton("qgtools-seed-icon qgtools-seed-gear", "",
    zhPair("Seed settings: full or compact look", "种子设置：完整 / 紧凑外观"));
  gear.innerHTML = gearIconSvg(12);
  gear.setAttribute("aria-label", zhPair("Seed settings", "种子设置"));
  // 告诉共享设置弹层：这枚按钮是开关，点下去时别先替我们关菜单（见 settings_menu）。
  gear.dataset.qgtoolsMenuToggle = "";
  field.append(tag, input, copy, gear);
  field.addEventListener("pointerdown", (event) => event.stopPropagation());

  const seg = make("div", "qgtools-seed-seg");
  const segRandom = makeButton("", zhPair("Random", "随机值"),
    zhPair("Draw a new seed after every queue", "每次排队之后重新抽一个种子"));
  const segFixed = makeButton("", zhPair("Fixed", "固定"),
    zhPair("Use this seed every time", "每次排队都用这一个种子"));
  const segStep = makeButton("", "Step +1",
    zhPair("Seed +1 after every queue", "每次排队之后种子 +1"));
  seg.append(segRandom, segFixed, segStep);

  const row = make("div", "qgtools-seed-row");
  const newSeed = makeButton("qgtools-seed-btn", zhPair("New seed", "新种子"),
    zhPair("Draw a new seed and pin it", "抽一个新种子并固定"));
  const useLast = makeButton("qgtools-seed-btn", zhPair("Use last", "用上次"),
    zhPair("Put the last run's seed back and pin it", "把上次运行的种子填回并固定"));
  const more = makeButton("qgtools-seed-btn", "▾",
    zhPair("Seeds this node ran before", "之前跑过的种子"));
  row.append(newSeed, useLast, more);

  // 紧凑行：数字框右侧的同一行多出模式胶囊（点一下换模式）与骰子（抽新种子）。
  const chip = makeButton("qgtools-seed-chip", zhPair("Fixed", "固定"));
  const dice = makeButton("qgtools-seed-dice", DICE_ICON, zhPair("Roll a fresh seed and pin it", "抽一个新种子并固定"));
  const top = make("div", "qgtools-seed-top");
  top.append(field, chip, dice);

  const hint = make("div", "qgtools-seed-hint");
  card.append(top, seg, row, hint);
  root.append(card);

  const state = (node.__qgSeedPanel = {
    node, root, card, top, field, tag, input, copy, gear, chip, dice,
    segRandom, segFixed, segStep, newSeed, useLast, more, hint,
  });

  const commitTyped = () => {
    const text = input.value.trim().replace(/[\s,_]/g, "");
    if (/^\d+$/.test(text)) {
      const number = Number(text);
      if (Number.isFinite(number) && number >= 0 && number !== seed.value) {
        writeSeed(node, number, { pin: false });
      }
    }
    paint(state);
  };
  input.addEventListener("keydown", (event) => {
    keepKeyInField(event);
    if (event.key === "Enter") input.blur();
    if (event.key === "Escape") {
      input.value = formatSeed(Number(seed.value));
      input.blur();
    }
  });
  input.addEventListener("focus", () => input.select());
  input.addEventListener("blur", commitTyped);
  copy.addEventListener("click", () => copySeed(state));
  gear.addEventListener("click", () => toggleSettings(state));
  // 紧凑行的胶囊：点一下按 随机 → 固定 → +1 → −1 → 随机 循环。和完整卡片的
  // 按钮一样，切到「随机」当场抽一枚、固定切到「+1」当场走一步，下一次排队
  // 才会是新运行而不是缓存结果（接线时不改数字，由输入线决定）。
  chip.addEventListener("click", () => {
    const current = modeWidget(node)?.value ?? "fixed";
    const next = nextControl(current);
    writeMode(node, next);
    if (!seedIsLinked(node)) {
      const value = Number(seed.value) || 0;
      if (next === "randomize") writeSeed(node, randomSeed(), { pin: false });
      else if (current === "fixed" && next === "increment") writeSeed(node, value + 1, { pin: false });
    }
    paint(state);
    notifyQgChange();
  });
  dice.addEventListener("click", () => {
    writeSeed(node, randomSeed());
    paint(state);
  });

  // 切模式只影响「下次排队之后」：若当前值与上一轮相同，ComfyUI 会直接
  // 复用缓存。所以切到随机值当场抽一枚，从固定切到 Step 当场先走一步，
  // 保证下一次排队一定产生新运行。
  segRandom.addEventListener("click", () => {
    const wasRandom = modeWidget(node)?.value === "randomize";
    writeMode(node, "randomize");
    if (!wasRandom && !seedIsLinked(node)) writeSeed(node, randomSeed(), { pin: false });
    paint(state);
    notifyQgChange();
  });
  segFixed.addEventListener("click", () => {
    writeMode(node, "fixed");
    paint(state);
    notifyQgChange();
  });
  segStep.addEventListener("click", () => {
    const current = modeWidget(node)?.value;
    const next = current === "increment" ? "decrement" : "increment";
    writeMode(node, next);
    if (current === "fixed" && !seedIsLinked(node)) {
      const value = Number(seed.value) || 0;
      writeSeed(node, next === "increment" ? value + 1 : Math.max(0, value - 1), { pin: false });
    }
    paint(state);
    notifyQgChange();
  });
  newSeed.addEventListener("click", () => {
    writeSeed(node, randomSeed());
    paint(state);
  });
  useLast.addEventListener("click", () => {
    const seeds = historyOf(node);
    if (seeds.length) {
      writeSeed(node, seeds[0]);
      paint(state);
    }
  });
  more.addEventListener("click", () => (menuOpen ? closeMenu() : openHistory(state)));

  // 隐藏控件的值会在排队后被 ComfyUI 改写，顺着它的回调立即重画。
  chainCallback(seed, "callback", () => paint(state));
  if (mode) chainCallback(mode, "callback", () => paint(state));

  const widget = node.addDOMWidget(PANEL_WIDGET, "qgtools_seed", root, {
    serialize: false,
    hideOnZoom: false,
    getMinHeight: () => panelHeight(node),
  });
  keepDomWidgetWidthAuto(widget);
  widget.serialize = false;
  // litegraph 拖拽缩放时会不带参数调用 computeSize()，并拿返回宽度当下限；
  // 统一回落到 MIN_WIDTH，避免节点只能放大不能缩小。高度随外观（完整 / 紧凑）走。
  widget.computeSize = (width) => {
    const requested = Number(width);
    const wanted = Number.isFinite(requested) && requested > 0 ? requested : MIN_WIDTH;
    return [Math.max(MIN_WIDTH, wanted), panelHeight(node)];
  };
  pinVuePanelHeight(widget);
  widget.options.minNodeSize = [MIN_WIDTH, MIN_NODE_HEIGHT];
  holdNodeMinWidth(widget, MIN_WIDTH);
  state.widget = widget;

  // 数字框变宽变窄（拖节点宽度、Vue 外壳重排）时重新算紧凑档的字号。
  if (typeof ResizeObserver === "function") {
    state.resizeObserver = new ResizeObserver(() => fitCompactNumber(state));
    state.resizeObserver.observe(input);
  }

  paint(state);
  node.setSize?.([
    Math.max(node.size?.[0] ?? 0, NODE_WIDTH),
    node.computeSize?.()[1] ?? node.size?.[1],
  ]);
  // Nodes 2.0 的 Vue 外壳会额外占几像素，让 size 跟着外壳走，画布几何才对得上。
  watchVueShell(node, () => panelOf(node)?.root, () => {
    const current = panelOf(node);
    if (!current) return;
    fitNodeToPanelHeight(node, current.root, (current.vueFit ??= {}));
  });

  // 卡片高度固定：拖角落拉高只会在下面留一块死区，下一帧按回天然高度。
  chainCallback(node, "onDrawForeground", function () {
    if (this.flags?.collapsed) return;
    const natural = this.computeSize?.()[1];
    if (natural && this.size[1] !== natural) {
      this.setSize?.([this.size[0], natural]);
      this.setDirtyCanvas?.(true, false);
    }
  });
  return state;
}

// 「种子设置」弹窗：沿用包里统一的设置弹层（settings_menu）。作用域 seed_look
// 存进 localStorage，选过的外观也就是之后新建种子节点的默认。schema 在函数
// 里现造：zhPair 读的是当前界面语言，模块顶层求值时语言可能还没定（同 number）。
const menuSchema = () => [
  {
    key: "look",
    label: zhPair("Look", "风格"),
    hint: zhPair(
      "How this Seed node looks. New Seed nodes start the same way.",
      "这个种子节点怎么显示。之后新建的种子节点也按这个风格。",
    ),
    type: "choice",
    options: SEED_LOOKS,
    // schemaDefaults 靠 default 回退到「完整」：少了它点「重置」后按钮一个都不亮。
    default: SEED_LOOK_FULL,
    optionLabels: {
      [SEED_LOOK_FULL]: zhPair("Full", "完整"),
      [SEED_LOOK_COMPACT]: zhPair("Compact", "紧凑"),
    },
    optionHints: {
      [SEED_LOOK_FULL]: zhPair(
        "the whole card: mode buttons, New seed, Use last, and the seeds it ran with.",
        "整张卡片：模式按钮、新种子、用上次，以及它跑过的种子。",
      ),
      [SEED_LOOK_COMPACT]: zhPair(
        "one short row: the number, a mode chip you tap to change, and a dice for a new seed.",
        "短短一行：数字、点一下就能换模式的胶囊，以及抽新种子的骰子。",
      ),
    },
  },
];

// 同一枚齿轮点第二次 = 关菜单：共享弹层挂在 document.body 上，跟节点没有
// 父子关系，只能自己记住是哪枚齿轮开的（同 number 节点）。
function toggleSettings(state) {
  const { node, gear } = state;
  if (settingsNode === node && document.querySelector(".qgtools-set-pop")) {
    closeSettingsMenu();
    settingsNode = null;
    return;
  }
  settingsNode = node;
  openSettingsMenu({
    scope: SEED_LOOK_SCOPE,
    schema: menuSchema(),
    anchor: gear.getBoundingClientRect(),
    title: zhPair("Seed settings", "种子设置"),
    initial: { look: seedLook(node) },
    onChange: (values, key) => {
      // key === null 是点了「重置」：把外观恢复成默认（完整）。
      if (key === null || key === "look") applyLook(state, values.look);
    },
  });
}

// 按当前外观同步卡片样式，并把节点高度对回面板的新高度（完整 178 / 紧凑 70）。
function syncLookLayout(state, { resize = false } = {}) {
  const { node } = state;
  paint(state);
  if (!resize) return;
  if (state.widget) state.widget.options.minNodeSize = [MIN_WIDTH, MIN_NODE_HEIGHT];
  const height = node.computeSize?.()[1] ?? node.size?.[1];
  const width = Math.max(node.size?.[0] ?? 0, NODE_WIDTH);
  const now = node.size ?? [0, 0];
  if (height && (Math.abs((now[1] ?? 0) - height) >= 1 || (now[0] ?? 0) !== width)) {
    node.setSize?.([width, height]);
  }
  node.setDirtyCanvas?.(true, true);
  // Nodes 2.0 下外壳高度由内容决定：外形变了让外壳跟着重排一次。
  fitNodeToPanelHeight(node, state.root, (state.vueFit ??= {}));
}

function applyLook(state, look) {
  const { node } = state;
  const before = seedLook(node);
  const after = setSeedLook(node, look);
  if (before === after) {
    paint(state);
    return;
  }
  syncLookLayout(state, { resize: true });
  notifyQgChange();
}

app.registerExtension({
  name: "QG.Seed",
  beforeRegisterNodeDef(nodeType, nodeData) {
    if (nodeData?.name !== NODE_ID) return;
    // seed 的控件由卡片接管：在定义层就藏掉，恢复工作流 / 重建联动控件 /
    // Nodes 2.0 挂载时都不会把旧控件重新画出来。输入槽保留，允许从外面
    // 把种子接进来（卡片会显示「种子来自输入连线」并禁用输入框）。
    hideInputsInDef(nodeData, ["seed"]);

    chainCallback(nodeType.prototype, "onNodeCreated", function () {
      // 新节点沿用上一次在「种子设置」里挑的外观；加载既有工作流时，紧接着
      // 的 onConfigure 会用存档里的 properties 覆盖回来。
      if (loadSettings(SEED_LOOK_SCOPE, LOOK_STORAGE_SCHEMA).look === SEED_LOOK_COMPACT) {
        setSeedLook(this, SEED_LOOK_COMPACT);
      }
      const state = createPanel(this);
      const seed = seedWidget(this);
      // 新节点默认「随机值」：第一枚种子当场抽掉，否则首次排队会跑 0 号
      // 种子（ComfyUI 的生成后控制是排队之后才改值）。加载工作流时紧接着
      // 的 onConfigure 会用存档值覆盖，不受影响。
      if (state && seed && modeWidget(this)?.value === "randomize") {
        seed.value = randomSeed();
        paint(state);
      }
    });

    chainCallback(nodeType.prototype, "onConfigure", function (config) {
      // 先同步取模式与外观：queueMicrotask 里 config 可能已被后续恢复流程改过。
      // 新节点在 onNodeCreated 里可能先套了「上次挑的外观」，这里按存档纠正
      // （存档没写 qg_seed_look 就是完整）。
      const savedMode = savedModeOf(config);
      const savedLook =
        config?.properties?.[SEED_LOOK_PROPERTY] === SEED_LOOK_COMPACT
          ? SEED_LOOK_COMPACT
          : SEED_LOOK_FULL;
      queueMicrotask(() => {
        setSeedLook(this, savedLook);
        const state = createPanel(this);
        if (!state) return;
        migrateLegacy(this, savedMode);
        syncLookLayout(state, { resize: true });
      });
    });

    chainCallback(nodeType.prototype, "onConnectionsChange", function () {
      const state = panelOf(this);
      if (state) requestAnimationFrame(() => paint(state));
    });

    chainCallback(nodeType.prototype, "onExecuted", function (message) {
      // 别的标签排队的那次运行落过来时不接（prompt_scope 会留着、等那个
      // 标签回到前面再交还）。
      if (isForeignRun()) return;
      const state = createPanel(this);
      const seed = seedFromExecuted(message);
      if (!state || seed === null) return;
      this.properties ??= {};
      this.properties[HISTORY_PROP] = pushSeed(historyOf(this), seed);
      paint(state);
    });

    chainCallback(nodeType.prototype, "onRemoved", function () {
      closeMenu();
      if (settingsNode === this) {
        closeSettingsMenu();
        settingsNode = null;
      }
      this.__qgSeedPanel?.resizeObserver?.disconnect?.();
      unwatchVueShell(this);
      this.__qgSeedPanel = null;
    });
  },
});

console.log("[QG-tools] seed front end ready");
