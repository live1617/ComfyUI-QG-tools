import { api } from "/scripts/api.js";
import { app } from "/scripts/app.js";
import { sizeFor } from "../shared/node_width.mjs?v=202612221745";
import { badgeCenter } from "../shared/help_badge.mjs?v=202612221745";
import { vueNodesEnabled } from "../shared/vue_mode.mjs?v=202612221745";
import { BRAND, chainCallback, chainHandler, keepDomWidgetWidthAuto, notifyQgChange, showToast, zh, zhPair, zhCount, zhSep, zhEnd } from "../shared/index.mjs?v=202612221745";
import { WIDGET_FRAME, fillNodeHeight, holdVueNodeMinWidth } from "../shared/panel_layout.mjs?v=202612221745";
import { hideInputsInDef, hideWidget as collapseWidget } from "../shared/widget_visibility.mjs?v=202612221745";
import {
  closeSettingsMenu,
  gearIconSvg,
  loadSettings,
  openSettingsMenu,
} from "../shared/settings_menu.mjs?v=202612221745";
// 设置表真相源在 shared：LoRA 加载器与 LoRA 堆开同一张面板、存同一份偏好。
import { LORA_SETTINGS_SCOPE, LORA_SETTINGS_SCHEMA } from "../shared/lora_settings.mjs?v=202612221745";
import { makeScrubInput } from "../shared/scrub_input.mjs?v=202612221745";
import { isAppShortcut, keepKeyInField } from "../shared/canvas_passthrough.mjs?v=202612221745";
import { resetUnknownValues } from "../shared/widget_card_math.mjs?v=202612221745";
import { boxRowInputs, boxRowsWidget, boxesOf, hostBox, rowsInputName, workflowNodes } from "../shared/lora_box.mjs?v=202612221745";
import { fitNodeToPanelHeight, pinPanelToNodeHeight, unwatchVueShell, watchVueShell } from "../shared/vue_panel_fit.mjs?v=202612221745";
import { SETTINGS_PROPERTY, releaseStackRow, stackRowOwners } from "../shared/workflow_switches.mjs?v=202612221745";
import {
  BYPASS_MODE,
  DEFAULT_STEP,
  FINE_STEP,
  MUTE_MODE,
  STRENGTH_MAX,
  STRENGTH_MIN,
  clampHighlight,
  fitLoraLabel,
  formatFileSize,
  hoverRowIndex,
  applyTemplate,
  cycleMasterToggle,
  duplicateLoraKeys,
  importSummary,
  isScrubbing,
  loaderLoraEntries,
  collectUpstreamLoaders,
  collectDownstreamLoaders,
  absorbChainIssue,
  mergeImportedRows,
  moveHighlight,
  moveRow,
  newRow,
  parseRowsDetailed,
  parseTemplates,
  pickerWidth,
  removeTemplate,
  reorderRows,
  roundStrength,
  resolveLoraName,
  scrubValue,
  serializeRows,
  setStrength,
  shortLoraName,
  snapshotEnabled,
  BAR_COLORS,
  strengthBarBackground,
  strengthBarScale,
  thumbPosition,
  strengthOutOfRange,
  summarizeRows,
  templateFromRows,
  toggleAllState,
  appendTrigger,
  toggleTrigger,
  upsertTemplate,
  appendFolderRows,
  hasTrigger,
  loraFolders,
  loraPickerEntries,
  loraStackKeyAction,
  readLoraInfo,
  triggerGroups,
} from "../shared/lora_stack.mjs?v=202612221745";
import { civitaiButtonLabel, civitaiFailureText, pictureErrorText } from "../shared/civitai_lookup.mjs?v=202612221745";
// 查询编排（哈希 → 问 Civitai → 存侧车 → 存预览图）与 QG LoRA 堆共用一份，
// UI 差异全在回调里：这里弹 toast + pictureSaved()。
import { lookupCivitaiInfo } from "../shared/civitai_flow.mjs?v=202612221745";

const NODE_CLASS = "QG_LoraLoader";
// 1.x 时代的存档把面板自己的空值存在 on_missing 的位置上（按位回填）；读回来
// 当 "error"——节点默认值，也是不带这个输入的 API prompt 跑时的值。
const RESET_UNKNOWN = { on_missing: "error" };
const ROW_HEIGHT = 30;
const ROW_GAP = 6;
// 行强度外控槽数量，与节点后端 qg_lora_loader.py 的 SLOT_COUNT 一致；改这里
// 必须连后端一起改，否则前端会去绑一个不存在的槽（连线无处可落）。
const STRENGTH_SLOT_COUNT = 24;
const ACTIONS_HEIGHT = 26;
const GROUP_HEIGHT = 36;
// 独立节点里主开关那行离上面的 CLIP 槽行留一点距离；headmode 下给控制条
// 加上边距，panelHeight 的预算同步加，别把底部按钮挤出去。
const BAR_TOP_GAP = 8;
const STACK_PADDING = 8;
const BLANK_HEIGHT = 44;
// 栈读不出来时那行提示占的高度：两行 11px/1.4 的字 + 内边距 + 外边距，
// 留到三行也不溢出。
const BROKEN_HEIGHT = 58;
const PANEL_PADDING = 10;
// 面板往输出槽带里回爬的高度：三个输出槽让节点在第一个 widget 之前预留
// 66px，槽带中间是空的，控制条就骑在那里（行栈从槽带下沿开始）。52 让
// 36px 高的条落在 y 24..60，避开标题又与槽带下沿齐平。
const BAND_RECLAIM = 52;
// 内层加载器「这些行设在哪儿」那一行，以及可拥有行的开关节点类名。
const NOTE_HEIGHT = 16;
const SWITCHES_CLASS = "QG_WorkflowSwitches";

const PANEL_MIN_WIDTH = sizeFor("QG_LoraLoader").minW;
const SEPARATE_EXTRA_WIDTH = 72;
// 弹窗字体（选择器测宽也用它），以及选择器两侧的内边距——选项文字宽度
// 由它们折算。
const POP_FONT = "12px system-ui";
const LIST_PAD_X = 4;
const OPTION_PAD_X = 8;

function installStyles() {
  const existing = document.getElementById("qgtools-lora-styles");
  if (existing) return;
  const style = document.createElement("style");
  style.id = "qgtools-lora-styles";
  style.textContent = `
  .qgtools-lora-panel, .qgtools-lora-panel *,
  .qgtools-lora-pop, .qgtools-lora-pop *,
  .qgtools-lora-hoverthumb { box-sizing: border-box; }
  /* 🔴 表单控件不继承字体：不写这一条，面板里的名字、强度框、菜单项算出来都是
     浏览器默认的 13.33px Arial，而周围是 12px system-ui —— 中文界面上最明显
     （Arial 里没有汉字，回退成另一套字形，一个字大一号、笔画也不一样）。用
     :where() 让这条特异性归零，别盖掉 .qgtools-lora-add / .qgtools-lora-info
     自己写死的字号与字重。 */
  :where(.qgtools-lora-panel, .qgtools-lora-pop) :where(button, input, select, textarea) {
    font-family: inherit; font-size: inherit; color: inherit; }
  .qgtools-lora-panel { width: 100%; height: 100%;
    font: 12px system-ui; color: #d7dde2; pointer-events: none; }
  /* 🔴 Nodes 2.0（Vue 渲染）：mountCard 会给桌面节点的面板写一行内联
     height: calc(100% + 52px)，那是让面板往上探进经典画布的输出槽带（见
     BAND_RECLAIM）。Vue 里槽行是独立的一行 DOM，用不着上探 —— 留着这 52px，
     面板就比布局分配给它的高度高出整整 52px，整个节点被顶高（实测 56px：
     52 + 边框）。所以外壳内改回 100%，内联样式要 !important 才盖得住。 */
  .lg-node .qgtools-lora-panel { height: 100% !important; }
  /* The body is the panel's layout box: it fences every child and carries
     the overflow clip. height: 100% tracks whatever box the frontend
     allocates, so a short allocation shrinks the stack instead of
     chopping its bottom border. */
  /* pointer-events: the panel overlays the slot band's middle (see
     BAND_RECLAIM), so everything down to the body passes clicks through to
     the canvas - slot dots stay wirable, empty band areas still drag the
     node - and the three real surfaces opt back in below. The wrapper rule
     needs !important because the frontend writes pointer-events: auto
     inline on its own wrapper each frame; pointer-events does not inherit,
     so the interactive children stay clickable regardless. */
  .dom-widget:has(> .qgtools-lora-panel) { pointer-events: none !important; }
  .qgtools-lora-body { display: flex; flex-direction: column; gap: ${ROW_GAP}px;
    box-sizing: border-box; width: 100%; height: 100%; padding: ${PANEL_PADDING}px;
    overflow: hidden; pointer-events: none; }
  .qgtools-lora-bargroup, .qgtools-lora-stack,
  .qgtools-lora-actions { pointer-events: auto; }
  .qgtools-lora-row { flex: none; display: flex; align-items: center; gap: 6px; height: ${ROW_HEIGHT}px; }
  .qgtools-lora-row:focus-visible { outline: 2px solid var(--qg-accent, ${BRAND}); outline-offset: 1px; border-radius: 4px; }
  /* An off row dims its controls, not itself: the row's own opacity would
     dim the focus outline with them. A dragged row is dimmed as one piece. */
  .qgtools-lora-row.off > * { opacity: 0.45; }
  .qgtools-lora-row.dragging { opacity: 0.55; }
  .qgtools-lora-row.dragging > * { opacity: 1; }
  .qgtools-lora-grip { width: 14px; height: 24px; border: none; background: transparent;
    color: #5c646c; cursor: grab; flex: none; padding: 0; display: grid; place-items: center;
    touch-action: none; }
  .qgtools-lora-grip:hover { color: #9ba2aa; }
  .qgtools-lora-row.dragging .qgtools-lora-grip { cursor: grabbing; }
  /* A row a Workflow Switches switch sets: a lock in the grip's place, and a
     thin line down its left edge. Clicking the lock takes the row over. */
  .qgtools-lora-grip.locked { color: var(--qg-accent-soft, #8fdcd4); cursor: pointer; }
  .qgtools-lora-grip.locked:hover { color: var(--qg-accent, #c4f1ec); }
  .qgtools-lora-row.owned { box-shadow: inset 2px 0 0 var(--qg-accent, ${BRAND}); }
  /* Where an inner loader's rows are set when its box holds them. */
  .qgtools-lora-onbox { flex: none; height: ${NOTE_HEIGHT}px; line-height: ${NOTE_HEIGHT}px;
    text-align: center; color: var(--qg-accent-soft, #8fb9b4); font: 11px system-ui; white-space: nowrap;
    overflow: hidden; text-overflow: ellipsis; pointer-events: auto; }
  .qgtools-lora-panel.readonly .qgtools-lora-bargroup,
  .qgtools-lora-panel.readonly .qgtools-lora-stack { pointer-events: none; opacity: .55; }
  .qgtools-lora-toggle { width: 30px; height: 16px; border-radius: 8px; border: none;
    background: #3a4047; cursor: pointer; position: relative; flex: none; padding: 0; }
  .qgtools-lora-toggle::after { content: ""; position: absolute; top: 2px; left: 2px;
    width: 12px; height: 12px; border-radius: 50%; background: #9ba2aa; transition: left .12s; }
  .qgtools-lora-toggle.on { background: var(--qg-accent, ${BRAND}); }
  .qgtools-lora-toggle.on::after { left: 16px; background: #fff; }
  .qgtools-lora-toggle.mixed { background: #4d6763; }
  .qgtools-lora-toggle.mixed::after { left: 9px; background: #cfd6da; }
  /* Inside the stack container, pinned to its bottom edge: the auto margin
     soaks up whatever free height the stack was handed. */
  .qgtools-lora-actions { flex: none; display: flex; height: ${ACTIONS_HEIGHT}px;
    margin-top: auto; }
  /* The control bar is the panel's first row, sitting directly on top of
     the stack; the bordered group inside it holds the controls as one
     centered cluster. */
  .qgtools-lora-bar { flex: none; display: flex; justify-content: center; }
  /* 栈读不出来时的一行红字。它不是行，不占 ROW_HEIGHT，但也得让面板长高，
     所以用 auto 高度 + 上下留白。 */
  .qgtools-lora-broken { flex: none; margin: 4px 8px 6px; padding: 6px 8px;
    border-radius: 6px; border: 1px solid rgba(255, 92, 77, .55);
    background: rgba(255, 92, 77, .12); color: #ffb3aa;
    font: 11px/1.4 system-ui; overflow-wrap: anywhere; }
  /* The group stretches toward the panel width but stops short of the slot
     labels it rides between (see BAND_RECLAIM); the summary flexes in the
     middle so the controls spread instead of huddling. */
  .qgtools-lora-bargroup { display: flex; align-items: center;
    gap: 8px; min-width: 0; flex: 1 1 auto;
    max-width: min(440px, calc(100% - 116px)); height: ${GROUP_HEIGHT}px; padding: 0 10px;
    border: 1px solid #3a4047; border-radius: 7px; background: rgba(255,255,255,.05);
    color: #9ba2aa; }
  .qgtools-lora-gear { width: 24px; height: 24px; border: 1px solid #3a4047;
    border-radius: 5px; background: #23272c; color: #9ba2aa; cursor: pointer;
    display: grid; place-items: center; flex: none; padding: 0; }
  .qgtools-lora-gear:hover { border-color: var(--qg-accent, ${BRAND}); color: var(--qg-accent, ${BRAND}); }
  /* 高度封顶之后（panelCap），多的行不裁掉而是滚动。滚轮归属交给
     canvas_passthrough 判：这个盒子还能朝那个方向滚就归它，滚到头才把滚轮
     交还画布 —— 所以底下不用再自己 stopPropagation。 */
  .qgtools-lora-stack { flex: 1 1 auto; min-height: 0; overflow-x: hidden; overflow-y: auto;
    display: flex; flex-direction: column; gap: ${ROW_GAP}px;
    padding: ${STACK_PADDING}px; border: 1px solid var(--qg-accent-fade, rgba(0,180,170,.22)); border-radius: 6px;
    background: rgba(0,0,0,.38); scrollbar-width: thin; }
  .qgtools-lora-stack::-webkit-scrollbar { width: 8px; }
  .qgtools-lora-stack::-webkit-scrollbar-thumb { background: #3a4047; border-radius: 4px; }
  .qgtools-lora-stack::-webkit-scrollbar-thumb:hover { background: #4a525a; }
  .qgtools-lora-blank { flex: 1 1 auto; display: flex; align-items: center; justify-content: center;
    width: 100%; min-height: ${BLANK_HEIGHT}px; border: 1px dashed #3a4047;
    border-radius: 5px; background: transparent; color: #9ba2aa; font: italic 12px system-ui;
    text-align: center; padding: 0 10px; cursor: pointer; }
  .qgtools-lora-blank:hover { border-color: var(--qg-accent, ${BRAND}); color: var(--qg-accent, ${BRAND}); }
  .qgtools-lora-strength.out-of-range { color: #ffb26b; }
  .qgtools-lora-strengthbox.out-of-range { border-color: #7a5230; }
  .qgtools-lora-folder { padding: 6px 8px 2px; color: #9ba2aa; font-size: 11px;
    text-transform: uppercase; letter-spacing: 0.04em; }
  .qgtools-lora-folder-option, .qgtools-lora-folder { display: flex; align-items: center;
    gap: 6px; font-weight: 600; padding-top: 2px; padding-bottom: 2px; }
  .qgtools-lora-folder { padding-right: ${OPTION_PAD_X}px; color: #9ba2aa; }
  .qgtools-lora-folder-option .qgtools-lora-label, .qgtools-lora-folder .qgtools-lora-label {
    flex: 1 1 auto; min-width: 0; }
  .qgtools-lora-folder-toggle { flex: none; width: 24px; height: 24px; display: grid;
    place-items: center; padding: 0; border: none; border-radius: 4px; background: transparent;
    color: #9ba2aa; cursor: pointer; }
  .qgtools-lora-folder-toggle:hover { background: #3a4047; color: var(--qg-accent, ${BRAND}); }
  .qgtools-lora-folder-toggle:focus-visible { outline: 2px solid var(--qg-accent, ${BRAND}); outline-offset: -2px; }
  .qgtools-lora-folder-toggle[aria-expanded="false"] svg { transform: rotate(-90deg); }
  .qgtools-lora-folder-count { flex: none; color: #9ba2aa; font-size: 11px; }
  .qgtools-lora-picker-note { padding: 0 10px 8px; color: #9ba2aa; font-size: 11px; }
  .qgtools-lora-hoverthumb { position: fixed; z-index: 10001; max-width: 180px;
    max-height: 180px; border-radius: 6px; border: 1px solid #3a4047;
    box-shadow: 0 8px 28px rgba(0,0,0,.5); pointer-events: none; background: #1c1f23; }
  .qgtools-lora-range { display: flex; align-items: center; gap: 6px; }
  .qgtools-lora-name { flex: 1 1 auto; min-width: 0; height: 24px; border: 1px solid #3a4047;
    border-radius: 5px; background: #23272c; color: inherit; text-align: left; padding: 0 8px;
    cursor: pointer; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
    touch-action: none; }
  .qgtools-lora-name:hover { border-color: var(--qg-accent, ${BRAND}); }
  .qgtools-lora-name.missing { color: #ff8a80; }
  .qgtools-lora-name.moved { border-style: dashed; border-color: #3c6663; }
  .qgtools-lora-name.dup { border-color: #f0a11e;
    box-shadow: inset 0 0 0 1px rgba(240,161,30,.4); }
  .qgtools-lora-name.empty { color: #9ba2aa; font-style: italic; }
  /* A name's text is fitted to this box by fitLabels (middle ellipsis);
     the end ellipsis here only covers a box that has not been fitted. */
  .qgtools-lora-label { display: block; overflow: hidden; text-overflow: ellipsis;
    white-space: pre; }
  .qgtools-lora-dir { opacity: .6; }
  .qgtools-lora-strengthbox { display: flex; width: 66px; height: 24px; border: 1px solid #3a4047;
    border-radius: 5px; background: #23272c; overflow: hidden; flex: none; }
  .qgtools-lora-strengthbox:focus-within { border-color: var(--qg-accent, ${BRAND}); }
  .qgtools-lora-strength { flex: 1 1 auto; min-width: 0; height: 100%; border: none; padding: 0;
    background: transparent; color: inherit; text-align: center; cursor: ew-resize;
    user-select: none; }
  .qgtools-lora-strength:focus { cursor: text; outline: none; user-select: text; }
  .qgtools-lora-step { flex: none; width: 14px; display: flex; flex-direction: column;
    border-left: 1px solid #3a4047; }
  .qgtools-lora-step button { flex: 1 1 0; border: none; background: transparent; color: #9ba2aa;
    cursor: pointer; padding: 0; display: grid; place-items: center; }
  .qgtools-lora-step button:hover { color: var(--qg-accent, ${BRAND}); background: rgba(255,255,255,.05); }
  .qgtools-lora-info { width: 24px; height: 24px; border: 1px solid #3a4047; border-radius: 5px;
    background: #23272c; color: #9ba2aa; cursor: pointer; flex: none;
    font: 700 11px system-ui; }
  .qgtools-lora-info:hover { border-color: var(--qg-accent, ${BRAND}); color: var(--qg-accent, ${BRAND}); }
  .qgtools-lora-add { flex: none; height: ${ACTIONS_HEIGHT}px; border: 1px solid var(--qg-accent, ${BRAND});
    border-radius: 6px; background: var(--qg-accent, ${BRAND}); color: var(--qg-on-accent, #06211f); font: 600 12px system-ui;
    cursor: pointer; padding: 0 12px; white-space: nowrap; box-shadow: 0 1px 0 rgba(0,0,0,.35); }
  .qgtools-lora-add:hover { background: var(--qg-accent-hover, #19c9bf); border-color: var(--qg-accent-hover, #19c9bf); }
  .qgtools-lora-add:active { transform: translateY(1px); box-shadow: none; }
  .qgtools-lora-add:focus-visible { outline: 2px solid var(--qg-accent, ${BRAND}); outline-offset: 1px; }
  .qgtools-lora-add:disabled { opacity: 0.4; cursor: default; }
  .qgtools-lora-actions .qgtools-lora-add { flex: 1 1 auto; }
  .qgtools-lora-summary { color: #9ba2aa; flex: 1 1 auto; min-width: 0; overflow: hidden;
    text-overflow: ellipsis; white-space: nowrap; text-align: center; }
  .qgtools-lora-pop { position: fixed; z-index: 10000; background: #1c1f23;
    border: 1px solid #3a4047; border-radius: 7px; box-shadow: 0 8px 28px rgba(0,0,0,.5);
    font: ${POP_FONT}; color: #d7dde2; display: flex; flex-direction: column; }
  .qgtools-lora-search { margin: 8px; height: 26px; border: 1px solid #3a4047; border-radius: 5px;
    background: #23272c; color: inherit; padding: 0 8px; outline: none; }
  .qgtools-lora-search:focus { border-color: var(--qg-accent, ${BRAND}); }
  .qgtools-lora-list { overflow-y: auto; max-height: 48vh; padding: 0 ${LIST_PAD_X}px 6px;
    scrollbar-gutter: stable; }
  .qgtools-lora-option { padding: 5px ${OPTION_PAD_X}px; border-radius: 4px; cursor: pointer;
    overflow: hidden; }
  .qgtools-lora-option.highlight, .qgtools-lora-folder-option:hover { background: #2c3238; }
  .qgtools-lora-option.current { color: var(--qg-accent, ${BRAND}); }
  /* 多选：每个文件行左边一个勾选框。勾上的行淡淡亮着，一眼能数出来。 */
  .qgtools-lora-option.tickable { position: relative; }
  .qgtools-lora-tick { position: absolute; top: 50%; width: 15px; height: 15px;
    margin-top: -7.5px; border: 1.5px solid #5c666f; border-radius: 3px;
    background: #2a3036; cursor: pointer; box-sizing: border-box; }
  .qgtools-lora-option.tickable:hover .qgtools-lora-tick { border-color: #b6bec6; }
  .qgtools-lora-tick:hover { border-color: var(--qg-accent, ${BRAND}) !important; }
  .qgtools-lora-tick.on { background: var(--qg-accent, ${BRAND}); border-color: var(--qg-accent, ${BRAND}); }
  .qgtools-lora-tick.on::after { content: ""; position: absolute; left: 3px; top: 1px;
    width: 5px; height: 9px; border: solid var(--qg-on-accent, #06211f); border-width: 0 2px 2px 0;
    transform: rotate(45deg); }
  .qgtools-lora-option.ticked { background: var(--qg-accent-fade, rgba(0, 180, 170, .14)); }
  /* 已经在栈里的文件不给勾：点了也只会被跳过，勾上就是骗人。 */
  .qgtools-lora-option.instack { opacity: .5; cursor: default; }
  .qgtools-lora-option.instack:hover { background: none; }
  .qgtools-lora-tickbar { display: flex; align-items: center; gap: 8px;
    padding: 8px 10px; border-top: 1px solid #2c3238; }
  .qgtools-lora-tickcount { flex: 1 1 auto; min-width: 0; color: #9ba2aa; font-size: 11px;
    white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .qgtools-lora-tickbar button { flex: none; height: 26px; padding: 0 10px;
    border: 1px solid #3a4047; border-radius: 6px; background: #23272c; color: #d7dde2;
    font-size: 11.5px; cursor: pointer; }
  .qgtools-lora-tickbar button:hover { border-color: #9ba2aa; }
  .qgtools-lora-tickbar .qgtools-lora-tickadd { background: var(--qg-accent, ${BRAND});
    border-color: var(--qg-accent, ${BRAND}); color: var(--qg-on-accent, #06211f); font-weight: 600; }
  .qgtools-lora-empty { padding: 10px; color: #9ba2aa; font-style: italic; }
  .qgtools-lora-menu { min-width: 140px; padding: 4px; }
  /* Direct children only - those are the plain list rows. Buttons that sit
     inside a wrapper row (Save, apply, delete) are specialized and keep their
     own look; as a blanket descendant rule this outranked them and forced
     width:100%, which clipped the Save button and stretched the delete x. */
  .qgtools-lora-menu > button { display: block; width: 100%; text-align: left; border: none;
    background: transparent; color: inherit; padding: 6px 8px; border-radius: 4px; cursor: pointer; }
  .qgtools-lora-menu > button:hover:not(:disabled) { background: #2c3238; }
  .qgtools-lora-menu button:disabled { opacity: 0.35; cursor: default; }
  .qgtools-lora-menu > button.qgtools-lora-danger { color: #ff8585;
    border-top: 1px solid #574047; margin-top: 6px; padding-top: 8px; }
  .qgtools-lora-templates { min-width: 240px; padding: 8px; gap: 6px; display: flex;
    flex-direction: column; }
  .qgtools-lora-template-row { display: flex; align-items: center; gap: 4px; }
  .qgtools-lora-template-row > button:first-child { flex: 1 1 auto; min-width: 0; overflow: hidden;
    text-overflow: ellipsis; white-space: nowrap; text-align: left; border: none;
    background: transparent; color: inherit; padding: 6px 8px; border-radius: 4px; cursor: pointer; }
  .qgtools-lora-template-row > button:first-child:hover { background: #2c3238; }
  .qgtools-lora-template-x { flex: none; width: 22px; height: 22px; border: none; border-radius: 4px;
    background: transparent; color: #9ba2aa; cursor: pointer; font-size: 14px; line-height: 1; }
  .qgtools-lora-template-x:hover { background: #2c3238; color: #ff8a80; }
  .qgtools-lora-card { width: 300px; padding: 10px; gap: 8px; }
  .qgtools-lora-card img { max-width: 100%; max-height: 180px; object-fit: contain;
    border-radius: 5px; align-self: center; }
  .qgtools-lora-card h4 { margin: 0; font-size: 12px; color: #fff; overflow: hidden;
    text-overflow: ellipsis; white-space: nowrap; }
  .qgtools-lora-meta { color: #9ba2aa; }
  .qgtools-lora-civitai-link { color: var(--qg-accent, ${BRAND}); text-decoration: none; align-self: flex-start; }
  .qgtools-lora-civitai-link:hover { text-decoration: underline; }
  .qgtools-lora-chips { display: flex; flex-wrap: wrap; gap: 4px; }
  .qgtools-lora-chip { border: 1px solid #3a4047; border-radius: 10px; background: #23272c;
    color: inherit; cursor: pointer; padding: 2px 8px; font-size: 11px; }
  .qgtools-lora-chip.active { border-color: var(--qg-accent, ${BRAND}); color: var(--qg-accent, ${BRAND}); }
  .qgtools-lora-fetch { align-self: flex-start; }
  .qgtools-lora-custom { display: flex; gap: 6px; align-items: center; }
  .qgtools-lora-custom input { flex: 1 1 auto; min-width: 0; height: ${ACTIONS_HEIGHT}px;
    border: 1px solid #3a4047; box-sizing: border-box;
    border-radius: 5px; background: #23272c; color: inherit; padding: 0 8px; outline: none; }
  .qgtools-lora-custom input:focus { border-color: var(--qg-accent, ${BRAND}); }
  `;
  document.head.append(style);
}

function el(tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

// ---------- 长名字的中间截断 ----------
// 名字从中间截断而不是砍尾巴（fitLoraLabel 在 lora_stack.mjs）：一个 LoRA
// 文件名靠结尾和别的 checkpoint 区分。标签把整串原文放在 data 上，宽度变了
// 随时重新量、重新截。

let measureContext = null;

function measureCanvas() {
  measureContext ??= document.createElement("canvas").getContext("2d");
  return measureContext;
}

// 一批标签共用字体，量出来的宽度按文本缓存：同一文件夹里的标签会反复遇到
// 同一个被缩短的目录候选，每个只量一次。
function textMeasure(element) {
  const context = measureCanvas();
  if (!context) return null;
  const style = getComputedStyle(element);
  context.font = style.font
    || `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
  const widths = new Map();
  return (text) => {
    const known = widths.get(text);
    if (known !== undefined) return known;
    const width = context.measureText(text).width;
    widths.set(text, width);
    return width;
  };
}

function showLabel(label, { folder, name }) {
  label.textContent = "";
  if (folder) label.append(el("span", "qgtools-lora-dir", folder));
  label.append(name);
}

// 还没被 fitLabels 排过的纯文本；中段截断由后者负责。
function nameLabel(text) {
  const label = el("span", "qgtools-lora-label", text);
  label.dataset.qgFull = text;
  return label;
}

// 列表里所有标签同一个字体，一次量宽度就够。所有宽度先读完再写文字——
// 交错着读会每改一个标签就重排一次列表。调用方已经知道宽度就传进来，一次
// 布局都不用读。还没排过版的盒子（宽 0）留给它的 ResizeObserver。
function fitLabels(labels, knownWidth) {
  const list = Array.from(labels);
  if (!list.length) return;
  const measure = textMeasure(list[0]);
  if (!measure) return;
  const widths = list.map((label) => knownWidth ?? label.clientWidth);
  for (let index = 0; index < list.length; index += 1) {
    const width = widths[index];
    if (width > 0) {
      showLabel(list[index], fitLoraLabel(list[index].dataset.qgFull ?? "", width - 1, measure));
    }
  }
}

// 六点拖动把手（自己画的，不赌字体里有这个字形）。
function gripIconSvg() {
  let dots = "";
  for (const y of [2, 7, 12]) {
    for (const x of [2, 6]) dots += `<circle cx="${x}" cy="${y}" r="1.3"/>`;
  }
  return `<svg width="8" height="14" viewBox="0 0 8 14" fill="currentColor" aria-hidden="true">${dots}</svg>`;
}

// 被开关设定的行：把拖动把手换成一把锁。
function lockIconSvg() {
  return '<svg width="11" height="13" viewBox="0 0 11 13" fill="none" stroke="currentColor" '
    + 'stroke-width="1.5" stroke-linecap="round" aria-hidden="true">'
    + '<rect x="1.2" y="5.6" width="8.6" height="6.4" rx="1.6" fill="currentColor" fill-opacity=".16"/>'
    + '<path d="M3.1 5.6V3.9a2.4 2.4 0 0 1 4.8 0v1.7"/></svg>';
}

// 步进箭头，同样自己画。
function chevronIconSvg(up) {
  const points = up ? "1.5,4 4.5,1 7.5,4" : "1.5,1 4.5,4 7.5,1";
  return `<svg width="9" height="5" viewBox="0 0 9 5" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="${points}"/></svg>`;
}

// 共享的 collapse 负责尺寸钩子；有些前端上文本框还绑着自己的 DOM 元素，
// 那边也一并藏掉。
function hideWidget(widget) {
  if (!widget) return;
  collapseWidget(widget);
  if (widget.element) widget.element.style.display = "none";
  if (widget.inputEl) widget.inputEl.style.display = "none";
}

// 槽骑在隐藏 widget 上时，y 取自那个 widget：每次布局前端都写
// `slot.pos = [10, widget.y + 10]`，而分 y 时会跳过隐藏的 widget，于是 QG 藏
// 起来的 widget 一直是 y 0、槽停在 [10, 10]——节点的第一个槽行。连进行里的
// 线就画在 model 圆点上（看着像 "rows" 输入跑去了 model）。前端每次布局都会
// 按 widget 重算 slot.pos，所以要挪的是 widget.y：给每个隐藏 widget 一个
// 它作为普通输入时会有的 y，一行一个槽，前端自己会把槽放到对的位置。
const SLOT_HEIGHT = 20;
function placeWidgetSlots(node) {
  const inputs = node?.inputs;
  if (!inputs?.length) return false;
  const start = Number(node.constructor?.slot_start_y) || 0;
  let row = 0;
  let moved = false;
  for (const slot of inputs) {
    // 行强度槽的 y 由 placeStrengthAnchors 按「行」定位，这里别覆盖。
    if (/^strength_\d+$/.test(slot.name || "")) {
      row += 1;
      continue;
    }
    const widget = slot._widget
      ?? (slot.widget ? node.widgets?.find((item) => item.name === slot.widget.name) : null);
    // +4：widget 自己的 y 比它承载的圆点高半个槽行
    // （`slot.pos.y = widget.y + NODE_SLOT_HEIGHT / 2`）。
    const y = start + row * SLOT_HEIGHT + 4;
    if (widget && widget.y !== y) {
      widget.y = y;
      moved = true;
    }
    row += 1;
  }
  return moved;
}

// ---------- 行强度外控 ----------
// 每行 model 强度可以从图上接线：第 N 行对应后端 strength_N 槽（与
// QG_LoraSwitchStack 同口径，CLIP 强度不跟着变，与官方 LoraLoader 一致）。
// 槽在定义里标了 hidden、不画圆点；这里给每个槽造一个不序列化的锚点 widget，
// 把它的 y 定位到那一行——LiteGraph 每次布局都按 widget.y 重写槽的 pos，槽
// 和连线就落在行上，拖线也落得准。widget 用 { serialize: false }，
// widgets_values 不变，老工作流不会错位（与 LoraSwitchStack 的行 widget 同一
// 手法）。超过 24 的行没有槽，仍用面板里自己的强度。

function strengthSlotName(index) {
  return `strength_${index + 1}`;
}

function strengthSlotInput(node, index) {
  const name = strengthSlotName(index);
  return node?.inputs?.find((item) => item.name === name) ?? null;
}

// 行强度框要跟随外控源：strength_N 接了线时后端 execute 用上游值覆盖存档
// 强度，但 DOM 框只读 state.rows（存档），拖上游滑条时框里纹丝不动。
// 沿 link 穿透虚拟节点（QG_SetPoint/GetPoint、KJ Set/Get 之类）到真实源头，
// 读它唯一的 value 数值 widget；读不到返回 null，继续显示存档值。与
// LoraSwitchStack 的 resolveWidgetSource / rowStrengthState 同一口径：有且
// 只有一个名为 value 的有限数值才算，多个或运行时算出来的都不猜。
function externalStrengthValue(node, index) {
  const input = strengthSlotInput(node, index);
  const id = input?.link;
  if (id == null) return null;
  const graph = node.graph;
  let link = graph?.links?.[id] ?? null;
  const seen = new Set();
  for (let hop = 0; link && hop < 16; hop += 1) {
    const origin = graph?.getNodeById?.(link.origin_id);
    if (!origin) return null;
    if (!origin.isVirtualNode) {
      const numbers = (origin.widgets || []).filter(
        (widget) => widget.name === "value"
          && typeof widget.value === "number"
          && Number.isFinite(widget.value));
      return numbers.length === 1 ? numbers[0].value : null;
    }
    if (seen.has(origin.id)) return null;
    seen.add(origin.id);
    link = typeof origin.getInputLink === "function" ? origin.getInputLink(0) : null;
  }
  return null;
}

function ensureStrengthAnchors(state) {
  const node = state?.node;
  if (!node?.inputs?.length || typeof node.addWidget !== "function") return;
  const anchors = (node.__qgStrengthAnchors ??= []);
  for (let index = 0; index < STRENGTH_SLOT_COUNT; index += 1) {
    const input = strengthSlotInput(node, index);
    if (!input) continue;
    let anchor = anchors[index];
    if (!anchor || !node.widgets?.includes(anchor)) {
      // 名字不能与 input 同名（别叫 strength_N）：V3 前端按 input+widget 混合
      // 映射恢复 widgets_values，同名会让它把锚点当成该 input 的 widget，前
      // 几项（loras）的恢复随之错位——实测存档里 loras 被重置成 []。
      anchor = node.addWidget("text", `__qg_sa_${index + 1}`, "", () => {}, { serialize: false });
      anchor.__qgStrengthAnchor = true;
      hideWidget(anchor);
      anchors[index] = anchor;
    }
    if (input.widget !== anchor) input.widget = anchor;
    // 零宽空格挡住 LiteGraph 在槽旁画的槽名，与 LoraSwitchStack 一致。
    if (input.label !== "\u200b") input.label = "\u200b";
  }
}

// 每行在节点内的 y（graph 单位）。DOM 行绝对定位在节点上，用屏幕坐标反算：
// 节点顶边 = (pos.y + offset.y) * scale + canvasTop。行在滚动区里，取当帧的
// 屏幕位置天然带上了 scrollTop，不必另算。
function strengthRowPositions(state) {
  const node = state?.node;
  // 经典模式下 node.graph.canvas 可能是个没有 ds 的空壳（offset/scale 都是
  // null），`?? app.canvas` 因为左边非空不会兜底，于是按 scale=1 / offset=
  // [0,0] 算，整列槽偏掉几百像素。优先用全局画布，且要求 ds 真的在。
  const canvas = (app?.canvas?.ds ? app.canvas : null)
    ?? (node?.graph?.canvas?.ds ? node.graph.canvas : null);
  const rect = canvas?.canvas?.getBoundingClientRect?.();
  const scale = canvas?.ds?.scale || 1;
  const offset = canvas?.ds?.offset || [0, 0];
  if (!rect || !node?.pos) return null;
  const nodeTop = (node.pos[1] + offset[1]) * scale + rect.top;
  const stack = state.panel?.querySelector(".qgtools-lora-stack");
  const rowEls = stack ? Array.from(stack.querySelectorAll(".qgtools-lora-row")) : [];
  return rowEls.map((rowEl) => {
    const r = rowEl.getBoundingClientRect();
    return (r.top + r.height / 2 - nodeTop) / scale;
  });
}

function placeStrengthAnchors(state) {
  const node = state?.node;
  const anchors = node?.__qgStrengthAnchors;
  if (!anchors?.length) return;
  const centers = strengthRowPositions(state);
  if (!centers) return;
  let moved = false;
  for (let index = 0; index < anchors.length; index += 1) {
    const anchor = anchors[index];
    if (!anchor) continue;
    // 行数不足时把锚点推到节点外，槽跟着离开可视区；已挂的连线不画在行上。
    const center = index < centers.length ? centers[index] : -1000 - index;
    // widget.y 是「槽点上方半格」（前端按 `slot.pos.y = widget.y + 10` 重写），
    // 锚点停在行中心 - 10，槽点圆心才正好落在行中心。
    const anchorY = center - SLOT_HEIGHT / 2;
    if (Math.abs((anchor.y ?? 0) - anchorY) > 0.5) {
      anchor.y = anchorY;
      moved = true;
    }
    // 同帧把槽的 pos 也钉到行中心：LiteGraph 只在布局时按 widget.y 重写 pos，
    // 行刚渲染出来那一拍若还没布局，拖线会落空。
    const input = strengthSlotInput(node, index);
    if (!input) continue;
    if (!input.pos) {
      input.pos = [10, center];
    } else if (Math.abs(input.pos[1] - center) > 0.5) {
      input.pos[0] = 10;
      input.pos[1] = center;
    }
  }
  if (moved) node.setDirtyCanvas?.(true, true);
}

// 行被删除 / 排序 / 插入后，把 strength 连线按行 id 搬到新位置，否则线会
// 悄悄控制到别的 LoRA 上（界面完全看不出来）。行 id 稳定，下标不稳定。
function sameRowOrder(previous, next) {
  if (previous === next) return true;
  if (!Array.isArray(previous) || !Array.isArray(next)) return false;
  if (previous.length !== next.length) return false;
  for (let index = 0; index < previous.length; index += 1) {
    if (previous[index]?.id !== next[index]?.id) return false;
  }
  return true;
}

function remapStrengthLinks(state, previous, next) {
  const node = state?.node;
  if (!node?.__qgStrengthAnchors?.length) return;
  if (!Array.isArray(previous) || !Array.isArray(next)) return;
  // 每帧 sync 都会调到这里：顺序没变就直接走，别白扫 24 个槽。
  if (sameRowOrder(previous, next)) return;
  const graph = node.graph;
  // 记下每个有连线的行「从哪个源节点/输出槽来」——行 id 稳定，下标不稳定。
  const origin = new Map();
  previous.forEach((row, index) => {
    const input = strengthSlotInput(node, index);
    if (input?.link == null || row?.id == null) return;
    const link = graph?.links?.[input.link];
    if (!link) return;
    const srcNode = graph.getNodeById?.(link.origin_id);
    if (!srcNode) return;
    origin.set(row.id, { node: srcNode, slot: link.origin_slot });
  });
  if (!origin.size) return;
  // 用官方断/连 API，别直接改 input.link：新版 LiteGraph 的连线是 Link 对象，
  // 手动置 null 后孤链会被清理，重挂时 graph.links[id] 已经不在了（实测丢线）。
  for (let index = 0; index < STRENGTH_SLOT_COUNT; index += 1) {
    const input = strengthSlotInput(node, index);
    if (input?.link == null) continue;
    const at = node.inputs.indexOf(input);
    try {
      if (typeof node.disconnectInput === "function") node.disconnectInput(at);
      else input.link = null;
    } catch (error) {
      input.link = null;
    }
  }
  next.forEach((row, index) => {
    if (index >= STRENGTH_SLOT_COUNT) return;
    const source = row?.id != null ? origin.get(row.id) : null;
    if (!source) return;
    // 目标槽按名字求 node.inputs 里的真实下标：隐藏的 input（loras 等）不在
    // inputs 数组里，strength_1 的下标是 2 而不是 0，直接用行号会连到别的槽。
    const input = strengthSlotInput(node, index);
    const at = input ? node.inputs.indexOf(input) : -1;
    if (at < 0) return;
    try {
      source.node["connect"]?.(source.slot, node, at);
    } catch (error) {
      // 源已删除等，跳过。
    }
  });
  node.setDirtyCanvas?.(true, true);
}

// ---------- 列表 / 弹窗 / 悬停预览 ----------

async function fetchLoraList() {
  const response = await api.fetchApi("/qg/lora/list");
  const data = await response.json();
  return Array.isArray(data.loras) ? data.loras : [];
}

// 整个页签共用一个弹窗位：开任一个弹窗都会先关掉上一个，所有监听挂在同一个
// AbortController 上，销毁时不可能漏。
let activePopup = null;

// `owner` 只关属于那张卡的弹窗：卸载一张卡（盒子收起行、节点被删）不该顺手
// 关掉另一张卡刚打开的弹窗。不传参数（用户的每个手势）就是关掉当前那个。
function closePopup(owner) {
  hideHoverThumb();
  if (!activePopup) return;
  if (owner && activePopup.owner && activePopup.owner !== owner) return;
  activePopup.abort.abort();
  activePopup.watchSize?.disconnect();
  activePopup.element.remove();
  activePopup = null;
}

// 一张浮动预览图，整页共用，行悬停和选择器都用它。fixed 定位 +
// pointer-events: none，不可能撑动布局或抢光标；图片真加载出来之前不显示，
// 所以没有侧车预览的 LoRA 什么也不弹。
let hoverThumb = null;

// 存过新预览图后，浏览器手里那张「404」还留着 —— 加个版本号它才肯重新问。
let thumbVersion = 0;

function thumbUrl(name) {
  const suffix = thumbVersion ? `&v=${thumbVersion}` : "";
  return api.apiURL(`/qg/lora/thumb?name=${encodeURIComponent(name)}${suffix}`);
}

// 新预览图刚落盘：下次悬停和已经打开的信息卡都得重新取。
function pictureSaved() {
  thumbVersion += 1;
  if (hoverThumb) delete hoverThumb.dataset.name;
}

function ensureHoverThumb() {
  if (hoverThumb) return hoverThumb;
  const img = el("img", "qgtools-lora-hoverthumb");
  img.alt = "";
  img.style.display = "none";
  img.addEventListener("load", () => {
    if (hoverThumb?.dataset.show === "1") hoverThumb.style.display = "";
  });
  img.addEventListener("error", () => { img.style.display = "none"; });
  document.body.append(img);
  hoverThumb = img;
  return img;
}

function moveHoverThumb(x, y) {
  if (!hoverThumb || hoverThumb.dataset.show !== "1") return;
  const spot = thumbPosition(x, y, window.innerWidth, window.innerHeight);
  hoverThumb.style.left = `${spot.left}px`;
  hoverThumb.style.top = `${spot.top}px`;
}

function showHoverThumb(state, name, x, y) {
  if (!name || state.settings?.thumbnails === false) return;
  const thumb = ensureHoverThumb();
  thumb.dataset.show = "1";
  if (thumb.dataset.name !== name) {
    thumb.dataset.name = name;
    thumb.style.display = "none";
    thumb.src = thumbUrl(effectiveLoraName(state, name));
  } else if (thumb.complete && thumb.naturalWidth > 0) {
    thumb.style.display = "";
  }
  moveHoverThumb(x, y);
}

function hideHoverThumb() {
  if (!hoverThumb) return;
  hoverThumb.dataset.show = "0";
  hoverThumb.style.display = "none";
}

// 标题栏按钮的锚点：按钮 DOM 被搬进 Vue 的 .lg-node-header 后，自身矩形就是
// 新位置（菜单自然从标题栏弹出）；经典模式下按钮 DOM 藏在面板里、由画布上画
// 的图标代理点击，这时按钮上挂的 __qgHeaderRect() 返回那个图标的屏幕矩形。
function anchorRectOf(anchor) {
  const rect = typeof anchor?.__qgHeaderRect === "function" ? anchor.__qgHeaderRect() : null;
  return rect
    || anchor?.getBoundingClientRect?.()
    || { left: 0, top: 0, bottom: 0, right: 0, width: 0, height: 0 };
}

// ---------------------------------------------------------------- 标题栏三按钮
//
// ▤模板 / ↻重检 / ⚙设置 从面板头部搬到标题栏「?」徽章左边（从左到右
// ▤ ↻ ⚙ ?），主开关留在原行最左，摘要不显示。
//
// 两种渲染模式各走一条路，但按钮 DOM 只有一份：
//   * Vue：三颗真按钮直接搬进 .lg-node-header 的 flex 行，安在「?」前面；
//     click handler、菜单锚点（getBoundingClientRect）自动跟着新位置走。
//   * 经典：标题栏是画布自绘、没有 DOM 可插。按钮 DOM 留在面板里用 CSS
//     隐藏，在 onDrawForeground 里照 badgeCenter() 往左依次画三颗图标；
//     onMouseDown 命中后转发 click 到真按钮，并临时给按钮挂
//     __qgHeaderRect() 返回图标的屏幕矩形，菜单就从图标旁边弹出。
// 图标坐标全借 help_badge 的 badgeCenter()：「?」挪位置时三颗跟着一起挪。
const HEAD_BTN_STEP = 19;      // 相邻图标中心间距（画布局部像素）
const HEAD_BTN_RADIUS = 7;     // 命中半径，与 ? 徽章半径 7 齐平
const HEAD_BTN_ICON = 6.5;     // 画布上画的图标半边长
// 从左到右：templates(▤) / recheck(↻) / gear(⚙)，offset 是相对 ? 中心往左几步。
const HEAD_BTN_ORDER = [
  ["templates", 3],
  ["recheck", 2],
  ["gear", 1],
];
const headerCssId = "qgtools-loader-headbtn-style";

function ensureHeaderCss() {
  if (document.getElementById(headerCssId)) return;
  const style = document.createElement("style");
  style.id = headerCssId;
  // 经典模式下真按钮藏在面板里（画布代理点击）；Vue 下要让它们像标题栏原生
  // 徽章一样站进 flex 行，尺寸压到 16px、去边框，跟「?」一般大。
  style.textContent = `
  .qgtools-lora-headmode .qgtools-lora-bargroup > .qgtools-lora-gear{display:none}
  /* 三颗按钮搬去标题栏后，这一行只剩主开关，去掉框和居中，开关贴到面板最左。
     只在 headmode（独立节点）生效——盒子里的加载器还有摘要和重检按钮，原来
     的框是有用的。高度仍留 GROUP_HEIGHT（见 panelHeight 的预算）。 */
  .qgtools-lora-headmode .qgtools-lora-bar{margin-top:${BAR_TOP_GAP}px;justify-content:flex-start}
  .qgtools-lora-headmode .qgtools-lora-bargroup{flex:0 0 auto;max-width:none;
    padding:0;border:0;border-radius:0;background:transparent}
  .qgtools-headbtn{width:18px;height:18px;box-sizing:border-box;flex:none;padding:0;
    margin:0 1px;position:relative;z-index:2;display:inline-flex;align-items:center;
    justify-content:center;border:0;border-radius:4px;background:transparent;
    color:rgba(155,162,170,.8);cursor:pointer;opacity:.8;transition:opacity .12s,color .12s}
  .qgtools-headbtn:hover{opacity:1;color:var(--qg-accent, ${BRAND})}
  .qgtools-headbtn>*{width:16px;height:16px;display:block}
  `;
  document.head.append(style);
}

// 与 help_badge_dom.shellOf 同口径：整串比 id，子图前缀只认唯一后缀。
function loaderShellOf(node) {
  const id = node?.id;
  if (id === undefined || id === null) return null;
  const want = String(id);
  const shells = document.querySelectorAll(".lg-node");
  let suffix = null;
  let hits = 0;
  for (const shell of shells) {
    if (shell.dataset?.ghost) continue;
    const raw = shell.dataset?.nodeId;
    if (!raw) continue;
    if (raw === want) return shell;
    if (raw.endsWith(":" + want)) {
      suffix = shell;
      hits += 1;
    }
  }
  return hits === 1 ? suffix : null;
}

// 经典模式：第 step 颗图标在节点局部坐标里的中心。
function headerIconCenter(node, step) {
  const [bx, by] = badgeCenter(node.size?.[0] ?? 0);
  return [bx - HEAD_BTN_STEP * step, by];
}
function headerIconShown(node) {
  return !node.flags?.collapsed && (node.size?.[0] ?? 0) >= 140 + HEAD_BTN_STEP * 3;
}
function headerIconHit(node, pos, step) {
  const [cx, cy] = headerIconCenter(node, step);
  // 中心距 19、命中半宽 7+2=9，相邻命中区 18 < 19 仍不重叠；纵向略放宽到 11。
  return Boolean(pos)
    && Math.abs(pos[0] - cx) <= HEAD_BTN_RADIUS + 2
    && Math.abs(pos[1] - cy) <= HEAD_BTN_RADIUS + 4;
}

// 图标的屏幕矩形（给菜单锚点用）：local 中心 -> 屏幕。
function headerIconRect(node, step) {
  const canvas = app.canvas;
  const [lx, ly] = headerIconCenter(node, step);
  const box = canvas?.canvas?.getBoundingClientRect?.() ?? { left: 0, top: 0 };
  const scale = canvas?.ds?.scale ?? 1;
  const offset = canvas?.ds?.offset ?? [0, 0];
  const cx = box.left + (node.pos[0] + lx + offset[0]) * scale;
  const cy = box.top + (node.pos[1] + ly + offset[1]) * scale;
  const half = HEAD_BTN_RADIUS * scale;
  return {
    left: cx - half, right: cx + half, top: cy - half, bottom: cy + half,
    width: half * 2, height: half * 2, x: cx - half, y: cy - half,
  };
}

// 画布绘制三颗图标。全部用路径画（画布按缩放系数放大，位图会糊）。
// 几何照 ICON_BASE 写死再整体缩放到 HEAD_BTN_ICON：缩小时各笔画比例自动
// 跟着走，不用逐个改坐标。
const ICON_BASE = 8;
function drawHeaderButtons(node, ctx) {
  if (!headerIconShown(node)) return;
  const k = HEAD_BTN_ICON / ICON_BASE;
  const ink = "rgba(155,162,170,.8)";
  ctx.save();
  ctx.strokeStyle = ink;
  ctx.fillStyle = ink;
  ctx.lineWidth = 1.2;
  for (const [name, step] of HEAD_BTN_ORDER) {
    const [cx, cy] = headerIconCenter(node, step);
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(k, k);
    if (name === "templates") {
      // ▤ 列表/模板：三条横线
      for (let i = -1; i <= 1; i += 1) ctx.strokeRect(-ICON_BASE, i * 4 - 1, ICON_BASE * 2, 2);
    } else if (name === "recheck") {
      // ↻ 重检：不闭合的圆弧 + 箭头尖
      ctx.beginPath();
      ctx.arc(0, 0, ICON_BASE - 1, Math.PI * 0.35, Math.PI * 1.85);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(ICON_BASE - 1, -2);
      ctx.lineTo(ICON_BASE - 1, -6);
      ctx.lineTo(ICON_BASE - 5, -4);
      ctx.closePath();
      ctx.fill();
    } else {
      // ⚙ 齿轮：8 齿 + 内孔（照 settings_menu.gearIconSvg）
      for (let i = 0; i < 8; i += 1) {
        ctx.save();
        ctx.rotate(i * Math.PI / 4);
        ctx.beginPath();
        if (ctx.roundRect) ctx.roundRect(-1.2, -ICON_BASE, 2.4, 3.8, 1);
        else ctx.rect(-1.2, -ICON_BASE, 2.4, 3.8);
        ctx.fill();
        ctx.restore();
      }
      ctx.beginPath();
      ctx.arc(0, 0, 4.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalCompositeOperation = "destination-out";
      ctx.beginPath();
      ctx.arc(0, 0, 2, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalCompositeOperation = "source-over";
    }
    ctx.restore();
  }
  ctx.restore();
}

// 点击标题栏代理按钮：转发给当前那一版真按钮（renderRows 每次重建会换新），
// 并临时给它挂上锚点矩形，让菜单从标题栏图标旁边弹出。
function invokeHeaderBtn(state, name, rect) {
  const btn = state.headerBtns?.[name];
  if (!btn) return;
  if (rect) btn.__qgHeaderRect = () => rect;
  try {
    btn.click();
  } finally {
    btn.__qgHeaderRect = null;
  }
}

// Vue：把三颗持久代理按钮插进标题栏 flex 行，安在「?」左侧。它们不随
// renderRows 重建（renderRows 只重建面板内部），一次挂载一直在。
function syncHeaderDom(entry) {
  const { node, proxy } = entry;
  if (!node) return;
  if (!vueNodesEnabled() || node.flags?.collapsed) {
    for (const button of Object.values(proxy)) button.remove();
    return;
  }
  if (proxy.gear.isConnected) return;
  const shell = loaderShellOf(node);
  const row = shell?.querySelector(".lg-node-header > div");
  if (!row) return; // Vue 还没渲染这颗节点，下次巡检再挂
  const badge = row.querySelector(".qgtools-help-badge");
  for (const [name] of HEAD_BTN_ORDER) {
    const button = proxy[name];
    button.classList.add("qgtools-headbtn");
    if (badge) row.insertBefore(button, badge);
    else row.append(button);
  }
}

const headerTracked = new Set();
let headerSweep = null;
function sweepHeaderDom() {
  for (const entry of headerTracked) syncHeaderDom(entry);
  if (!headerTracked.size && headerSweep) {
    clearInterval(headerSweep);
    headerSweep = null;
  }
}

// 每颗代理按钮的图标：用真按钮的内容克隆（▤ 文本 / svg），保证和原按钮一致。
function makeProxyButton(name, state) {
  const btn = el("button", "qgtools-headbtn");
  btn.type = "button";
  const real = state.headerBtns?.[name];
  btn.title = real?.title || "";
  if (name === "templates") btn.textContent = "▤";
  else if (real?.innerHTML) btn.innerHTML = real.innerHTML;
  btn.addEventListener("click", (event) => {
    event.stopPropagation();
    const r = btn.getBoundingClientRect();
    invokeHeaderBtn(state, name, {
      left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height,
    });
  });
  // Vue 节点外壳是拖拽处理器：拦住指针，别让点图标变成拖节点。
  btn.addEventListener("pointerdown", (e) => { e.stopPropagation(); e.preventDefault(); });
  btn.addEventListener("pointerup", (e) => e.stopPropagation());
  btn.addEventListener("dblclick", (e) => e.stopPropagation());
  return btn;
}

// renderRows 每次都会调用，但节点钩子与代理 DOM 只需挂一次（state.headerMounted）。
function mountHeaderButtons(state, node) {
  if (!node || state.box || state.headerMounted) return;
  ensureHeaderCss();
  state.headerMounted = true;
  const proxy = {
    templates: makeProxyButton("templates", state),
    recheck: makeProxyButton("recheck", state),
    gear: makeProxyButton("gear", state),
  };
  const entry = { node, proxy, state };
  headerTracked.add(entry);
  state.headerEntry = entry;
  if (!headerSweep) headerSweep = setInterval(sweepHeaderDom, 800);

  // 经典模式：画布代理绘制 + 命中转发。Vue 下这两个钩子根本不会被调，无副作用。
  chainCallback(node, "onDrawForeground", function (ctx) {
    if (vueNodesEnabled()) return;
    drawHeaderButtons(this, ctx);
  });
  chainHandler(node, "onMouseDown", function (event, pos) {
    if (vueNodesEnabled()) return false;
    if (!headerIconShown(this) || !pos) return false;
    for (const [name, step] of HEAD_BTN_ORDER) {
      if (!headerIconHit(this, pos, step)) continue;
      invokeHeaderBtn(state, name, headerIconRect(this, step));
      return true; // 吃掉点击，别触发拖动
    }
    return false;
  });
  chainCallback(node, "onRemoved", () => unmountHeaderButtons(entry));
  sweepHeaderDom();
}

function unmountHeaderButtons(entry) {
  if (!entry) return;
  for (const button of Object.values(entry.proxy)) button.remove();
  entry.state.headerMounted = false;
  headerTracked.delete(entry);
  if (!headerTracked.size && headerSweep) {
    clearInterval(headerSweep);
    headerSweep = null;
  }
}

function openPopup(element, anchorRect, { width, onEscape, owner = null } = {}) {
  closePopup();
  const abort = new AbortController();
  element.classList.add("qgtools-lora-pop");
  if (width) element.style.width = `${width}px`;
  document.body.append(element);
  const place = () => {
    // 弹窗内容是分批长出来的（信息卡先显示 Loading...，再长出图片和三排
    // 触发词）。每次长高都重新摆一次，卡片才能留在窗口里；实在放不下就封顶
    // 高度、内部滚动，别让下半截掉到屏幕外。
    //
    // 用 scrollHeight（内容本身要多高）判断，不用 getBoundingClientRect：后者
    // 会把已经设上的 max-height 算进去，写一次就改了判断依据，ResizeObserver
    // 会跟着来回抖。scrollHeight 与 max-height 无关，幂等。
    const room = Math.max(160, window.innerHeight - 16);
    const cap = element.scrollHeight > room ? `${room}px` : "";
    if (element.style.maxHeight !== cap) element.style.maxHeight = cap;
    const scroll = cap ? "auto" : "";
    if (element.style.overflowY !== scroll) element.style.overflowY = scroll;

    const popRect = element.getBoundingClientRect();
    const left = Math.min(anchorRect.left, window.innerWidth - popRect.width - 8);
    let top = anchorRect.bottom + 4;
    if (top + popRect.height > window.innerHeight - 8) {
      top = Math.max(8, anchorRect.top - popRect.height - 4);
    }
    if (top + popRect.height > window.innerHeight - 8) {
      // 放在锚点上面还是太高：贴到顶边，上面的滚动区会兜住。
      top = 8;
    }
    element.style.left = `${Math.max(8, left)}px`;
    element.style.top = `${top}px`;
  };
  // 尺寸一直在长（Loading → 图片 → 三排触发词），一两次 rAF 量不到最终高度；
  // 用 ResizeObserver 盯着，长一次重摆一次，稳定下来自然不动。
  const watchSize = typeof ResizeObserver === "function"
    ? new ResizeObserver(() => place())
    : null;
  watchSize?.observe(element);
  place();
  requestAnimationFrame(place);
  document.addEventListener(
    "pointerdown",
    (event) => { if (!element.contains(event.target)) closePopup(); },
    { capture: true, signal: abort.signal },
  );
  window.addEventListener(
    "keydown",
    (event) => { if (event.key === "Escape") { event.stopPropagation(); closePopup(); onEscape?.(); } },
    { capture: true, signal: abort.signal },
  );
  activePopup = { element, abort, owner, watchSize };
  return { place };
}

// 把 zh 翻译器重新叫到 body 里的弹窗上。翻译器只盯插入 <body> 那一刻；
// 之后填进去的内容（异步的 LoRA 信息卡、重画的选择器列表）它看不到。把
// 同一个元素再插一遍会再次触发 observer，没装翻译器时是空操作。重插会丢
// 焦点，所以把焦点还给原来那个元素。
function retranslate(element) {
  if (!element.isConnected) return;
  const active = document.activeElement;
  const restore = active && element.contains(active) ? active : null;
  element.replaceWith(element);
  if (restore) restore.focus();
}

// 每次提交都是一次用户手势，进撤销历史；拖动中间值传 record: false，松手时
// 再记一次。
function commitRows(state, rows, { structural = false, record = true } = {}) {
  // 只显示别处存的行的卡片什么都不改。
  if (state.readOnly) {
    renderRows(state);
    return;
  }
  const previous = state.rows;
  state.rows = rows;
  // 结构性变化（增删 / 排序）后，行强度连线按行 id 跟着走，别让它控制到别人。
  if (structural) remapStrengthLinks(state, previous, rows);
  state.widget.value = serializeRows(rows);
  state.renderedValue = state.widget.value;
  // 写进去的是自己序列化出来的合法 JSON，那句「读不出来」自然不成立了。
  state.parseError = null;
  state.node.graph?.setDirtyCanvas(true, true);
  if (structural) renderRows(state);
  else updateRowValues(state);
  if (record) notifyQgChange();
}

function linked(state) {
  return (state.box?.loader ?? state.node).properties?.qgLoraLinked !== false;
}

// 选择器选项只认 hide-extension：文件夹上下文是它的区分方式（分组标题、
// 搜索前缀），所以留着。
function displayName(state, name) {
  return shortLoraName(name, {
    hideFolders: false,
    hideExtension: state.settings?.hide_extension !== false,
  });
}

// 行上的名字（以及信息卡标题）默认连文件夹一起藏；完整路径放在提示里。
function rowLabel(state, name) {
  return shortLoraName(name, {
    hideFolders: state.settings?.hide_folders !== false,
    hideExtension: state.settings?.hide_extension !== false,
  });
}

// 每行名字对一遍本机 LoRA 列表的结果，按名字缓存；列表刷新时清空缓存。
function nameStatus(state, name) {
  if (!name || !Array.isArray(state.available)) return null;
  if (!state.nameStatus) state.nameStatus = new Map();
  let status = state.nameStatus.get(name);
  if (status === undefined) {
    status = resolveLoraName(name, state.available);
    state.nameStatus.set(name, status);
  }
  return status;
}

// 要问服务端的名字：重映射过的行用存档路径去问 thumb/info 路由会 404（它们
// 可能由公共包的副本提供，解析是严格的），所以用解析后的名字问。
function effectiveLoraName(state, name) {
  const status = nameStatus(state, name);
  return status?.status === "remapped" ? status.name : name;
}

function refreshAvailable(state) {
  fetchLoraList()
    .then((names) => {
      state.available = names;
      state.nameStatus = new Map();
      decorateRows(state);
      // 之前拿旧路径查范围 404 过的行，换解析后的名字再试一次。
      for (const row of state.rows) {
        if (!row.name) continue;
        if (nameStatus(state, row.name)?.status === "remapped"
            && rangeCache.get(row.name) === null) {
          rangeCache.delete(row.name);
          ensureRange(state, row.name);
        }
      }
    })
    .catch(() => {});
}

// 行数没有上限以后，面板高度是「行数 × 行高」的线性累加：400 行算出一万
// 四千像素，画布上根本摆不下。到头就不再长高，多出来的行交给栈自己滚动
// （滚轮归属由 canvas_passthrough 判定：栈还能滚就归它，滚到头才还画布）。
// 取视口七成，窗口大小变了跟着变。
function panelCap() {
  const viewport = typeof window !== "undefined" ? window.innerHeight || 0 : 0;
  return Math.max(320, Math.round((viewport || 800) * 0.7));
}

// CSS 像素：面板要显示全部行、不滚动需要多高。栈盒子只装行，加号按钮在它
// 下面另占一行。
function panelHeight(state) {
  const inner = state.rows.length
    ? state.rows.length * (ROW_HEIGHT + ROW_GAP) - ROW_GAP
    : BLANK_HEIGHT;
  const stack = inner + STACK_PADDING * 2 + 2; // +2 边框
  const actions = ROW_GAP + ACTIONS_HEIGHT;
  const note = state.note ? NOTE_HEIGHT + ROW_GAP : 0;
  const broken = state.parseError ? BROKEN_HEIGHT : 0;
  // 独立节点（headmode）的 bar 多了上边距；盒子里的加载器没有，别多算。
  const topGap = state.box ? 0 : BAR_TOP_GAP;
  return Math.min(
    PANEL_PADDING * 2 + topGap + GROUP_HEIGHT + ROW_GAP + note + broken + stack + actions,
    panelCap(),
  );
}

function panelMinWidth(state) {
  return PANEL_MIN_WIDTH + (linked(state) ? 0 : SEPARATE_EXTRA_WIDTH);
}

function fitNode(state) {
  const width = Math.max(panelMinWidth(state), state.node.size?.[0] || PANEL_MIN_WIDTH);
  const height = state.node.computeSize
    ? state.node.computeSize()[1]
    : panelHeight(state) + WIDGET_FRAME + 80;
  state.node.setSize?.([width, height]);
  state.node.graph?.setDirtyCanvas(true, true);
}

// 24 个 strength 槽在锚点 widget 建好之前会被前端当成 24 个普通槽算进
// computeSize（26 × 20 + widget 区 ≈ 662），layout 就照着它把节点钉高；
// 前端 expandToFitContent 只增不减，之后 computeSize 回到 202 也再也缩不
// 回去。锚点建好后按「节点真正需要的」定一次高，并在随后 ~360ms 里盯着：
// 前端在 configure 之后还会再排几次 layout（_arrangeWidgets、
// expandToFitContent）。
//
// 存档节点要保住用户拉过的高度：configure 时记下的 size 是目标下限，只有
// 「明显是那条错误路径写进去的」才不认 —— ≥ 600 且比需要的高出 200 以上，
// 正好是 662/686 这种值，用户真拉 500、700 中间档的情况不受影响。
function settleHeight(state, frames = 6) {
  const node = state?.node;
  if (!node || state.disposed) return;
  const need = node.computeSize?.()[1] ?? panelHeight(state) + WIDGET_FRAME;
  const saved = Number.isFinite(state.savedHeight) ? state.savedHeight : 0;
  const bloated = saved >= 600 && saved > need + 200;
  const want = Math.max(need, bloated ? 0 : saved);
  const now = Number(node.size?.[1] ?? 0);
  if (!node.flags?.resizing && Math.abs(now - want) > 2) {
    const width = Math.max(panelMinWidth(state), node.size?.[0] ?? PANEL_MIN_WIDTH);
    node.__qgAutoSize = true;
    try {
      node.setSize?.([width, want]);
    } finally {
      node.__qgAutoSize = false;
    }
    node.graph?.setDirtyCanvas?.(true, true);
  }
  if (frames > 0) setTimeout(() => settleHeight(state, frames - 1), 60);
}

// ---------- 推荐强度区间 ----------

// 每个 LoRA 名字缓存一份区间；null = 确定没有，undefined = 还没取。按需从
// info 路由取，行才能在不逐帧发请求的情况下把越界强度标橙。
const rangeCache = new Map();
const rangeFetches = new Set();

function ensureRange(state, name) {
  if (!name || rangeCache.has(name) || rangeFetches.has(name)) return;
  rangeFetches.add(name);
  api.fetchApi(`/qg/lora/info?name=${encodeURIComponent(effectiveLoraName(state, name))}`)
    .then((response) => response.json())
    .then((data) => {
      rangeCache.set(name, data.ok ? data.info.range ?? null : null);
      updateRowValues(state);
    })
    .catch(() => rangeCache.set(name, null))
    .finally(() => rangeFetches.delete(name));
}

function applyRangeTint(input, row, key) {
  const range = rangeCache.get(row.name);
  const outside = strengthOutOfRange(row[key], range ?? null);
  input.classList.toggle("out-of-range", outside);
  // 加了步进器后边框挪到了外层，外层也要一起标。
  input.closest(".qgtools-lora-strengthbox")?.classList.toggle("out-of-range", outside);
  // title 的静态底稿（dataset.baseTitle）能翻；带变化的数字那句翻不了，
  // 那个范围本身靠橙色着色和信息卡里的编辑器可见。
  // 🔴 这里以前直接把英文原文写回 title：数组插进文档之后再改属性，汉化
  // 插件的 DOM 扫描（只看插入那一次）不会再看第二遍，于是拖一下强度、或
  // 范围查询回来，中文界面下这条提示就变回英文。多查一次词典解决。
  input.title = zh(input.dataset.baseTitle);
}

// ---------- 强度框 ----------
//
// 一个强度框有四种改法：点一下进编辑（全选原文）、左右拖动、上下方向键、
// 点右边的步进箭头。四条路都走同一个 commit()，边界只有一处：
//   · 输入框里清空 → 不提交。空串的 Number() 是 0 而不是 NaN，提交下去等于
//     把这一行的 LoRA 静默关掉一半（实测 0.80 清空后点走，落盘是 0.00）。
//   · 值没变 → 不提交。点开一下再点走、按住方向键顶到 ±10 之后继续按，都会
//     走到这里；每次提交要记一条撤销，栈里会堆满什么都没改的步骤。
//   · 编辑态按 Escape → 放弃。原来只是把按键挡住，框还留在编辑态、点走照样
//     提交——用户以为已经取消了。
//   · 提交前按行 id 找回这一行。框可能停在编辑态而行已经没了（外部节点改了
//     栈、面板重建，旧元素的 blur 仍会来）；按原来的下标写会落到别人身上，
//     越界时还会往数组尾巴上挂一行没有名字的残缺行。
function formatStrength(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number.toFixed(2) : "0.00";
}

function strengthBox(state, index, key) {
  const box = el("div", "qgtools-lora-strengthbox");
  const input = el("input", "qgtools-lora-strength");
  const rowId = state.rows[index]?.id;
  const liveIndex = () => state.rows.findIndex((row) => row.id === rowId);
  const liveRow = () => state.rows[liveIndex()];
  input.value = formatStrength(state.rows[index]?.[key]);
  input.dataset.qgStrength = key;
  input.dataset.baseTitle = key === "strength"
    ? "Model strength. Drag left/right to scrub, click to type, arrows to step. Shift = fine."
    : "CLIP strength. Drag left/right to scrub, click to type, arrows to step. Shift = fine.";
  // 标题必须在插入 DOM 之前设好：汉化插件的 DOM 翻译器只认插入那一刻的文本，
  // 而 applyRangeTint 要等异步的范围查询回来才第一次跑。
  input.title = zh(input.dataset.baseTitle);
  input.setAttribute("aria-label", zh(key === "strength" ? "Model strength" : "CLIP strength"));
  input.readOnly = true;
  input.__qgRead = () => {
    const at = liveIndex();
    const row = state.rows[at];
    if (!row) return "";
    // 外控线接在 strength_N 上时显示上游实时值；穿不透 / 非数值源时回退存档值。
    if (key === "strength") {
      const external = externalStrengthValue(state.node, at);
      if (external !== null) return formatStrength(external);
    }
    return formatStrength(row[key]);
  };
  input.__qgTint = () => {
    const row = liveRow();
    if (row) applyRangeTint(input, row, key);
  };
  ensureRange(state, state.rows[index]?.name);

  const commit = (value, { record = true } = {}) => {
    const at = liveIndex();
    if (at < 0) return;
    const next = roundStrength(value);
    if (next === state.rows[at][key]) return;
    const rows = key === "strength"
      ? setStrength(state.rows, at, next, linked(state))
      : state.rows.map((row, i) => (i === at ? { ...row, strength_clip: next } : row));
    commitRows(state, rows, { record });
  };

  // 一次刮擦：按下时记起点，横向移动超过死区才开始改值。
  let drag = null;
  input.addEventListener("pointerdown", (event) => {
    if (event.button !== 0 || !input.readOnly) return;
    const row = liveRow();
    if (!row) return;
    drag = { x: event.clientX, y: event.clientY, start: row[key], scrubbed: false };
    input.setPointerCapture(event.pointerId);
    event.preventDefault();
  });
  input.addEventListener("pointermove", (event) => {
    if (!drag) return;
    const dx = event.clientX - drag.x;
    const dy = event.clientY - drag.y;
    if (!drag.scrubbed && isScrubbing(dx, dy)) drag.scrubbed = true;
    if (drag.scrubbed) {
      commit(scrubValue(drag.start, dx, event.shiftKey, state.settings?.step), { record: false });
    }
  });
  const endDrag = (event) => {
    if (!drag) return;
    try { input.releasePointerCapture(event.pointerId); } catch {}
    const scrubbed = drag.scrubbed;
    const moved = scrubbed && liveRow()?.[key] !== drag.start;
    drag = null;
    if (!scrubbed) {
      input.readOnly = false;
      input.focus();
      input.select();
    } else if (moved) {
      notifyQgChange();
    }
  };
  input.addEventListener("pointerup", endDrag);
  input.addEventListener("pointercancel", endDrag);

  input.addEventListener("keydown", (event) => {
    keepKeyInField(event);
    if (event.key === "Enter") {
      event.preventDefault();
      input.blur();
      return;
    }
    if (event.key === "Escape") {
      event.preventDefault();
      input.dataset.qgCancel = "1";
      input.blur();
      return;
    }
    if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
    event.preventDefault();
    const row = liveRow();
    if (!row) return;
    const coarse = state.settings?.step ?? DEFAULT_STEP;
    const step = (event.shiftKey ? FINE_STEP : coarse) * (event.key === "ArrowUp" ? 1 : -1);
    commit(row[key] + step);
    const after = liveRow();
    if (after) {
      input.value = formatStrength(after[key]);
      input.select();
    }
  });
  input.addEventListener("blur", () => {
    if (!input.readOnly) {
      const cancelled = input.dataset.qgCancel === "1";
      delete input.dataset.qgCancel;
      input.readOnly = true;
      if (!cancelled) {
        const text = input.value.trim();
        // 空串单独拦：Number("") 是 0，直接提交就把这一行的强度写成 0。
        const number = text === "" ? NaN : Number(text);
        if (Number.isFinite(number)) commit(number);
      }
    }
    const row = liveRow();
    if (row) input.value = formatStrength(row[key]);
  });

  // 点一下步进一格：第三种改强度的方式（拖动、输入之后）。
  const steps = el("div", "qgtools-lora-step");
  const stepButton = (direction) => {
    const button = el("button");
    button.type = "button";
    button.tabIndex = -1;
    button.title = zh(direction > 0
      ? "Strength up one step. Shift = fine."
      : "Strength down one step. Shift = fine.");
    button.innerHTML = chevronIconSvg(direction > 0);
    button.addEventListener("click", (event) => {
      const row = liveRow();
      if (!row) return;
      const coarse = state.settings?.step ?? DEFAULT_STEP;
      commit(row[key] + (event.shiftKey ? FINE_STEP : coarse) * direction);
      const after = liveRow();
      if (after) input.value = formatStrength(after[key]);
    });
    return button;
  };
  steps.append(stepButton(1), stepButton(-1));
  box.append(input, steps);
  const opening = liveRow();
  if (opening) applyRangeTint(input, opening, key);
  return box;
}

// ---------- 选择器 ----------

// 选择器字体下最长的标签有多宽。跨次打开记着，下一次打开时就直接用它
// 要的宽度，免得列表回来时 Width 再跳一下。
let widestPickerLabel = 0;

function widestLabel(labels) {
  const context = measureCanvas();
  if (!context) return 0;
  context.font = POP_FONT;
  let widest = 0;
  for (const label of labels) {
    const width = context.measureText(label).width;
    if (width > widest) widest = width;
  }
  return widest;
}

// 文件夹折叠是本地偏好，节点自己的两个选择器（加 / 换）共用；不进工作流、
// 不进撤销历史。
const COLLAPSED_FOLDERS_KEY = "QG.lora_loader.collapsedFolders";
let rememberedCollapsedFolders = new Set();

function loadCollapsedFolders() {
  try {
    const raw = window.localStorage?.getItem(COLLAPSED_FOLDERS_KEY);
    const stored = raw == null ? null : JSON.parse(raw);
    if (Array.isArray(stored)) {
      rememberedCollapsedFolders = new Set(stored.filter((name) => typeof name === "string"));
    }
  } catch {}
  return rememberedCollapsedFolders;
}

function saveCollapsedFolders(folders) {
  rememberedCollapsedFolders = folders;
  try { window.localStorage?.setItem(COLLAPSED_FOLDERS_KEY, JSON.stringify([...folders])); } catch {}
}

function openPicker(state, index, anchor, { keyboard = false } = {}) {
  // + LoRA 只在选定之后才加行，取消不会留下空行，选整个文件夹也只是一步
  // 撤销。行上的选择器则是替换一个文件。
  const adding = index == null;
  // 只有从键盘打开时才把焦点送回行栈；鼠标打开 / 用鼠标答的，按键不管。
  const backToStack = (target) => { if (keyboard) focusStackRow(state, target); };
  const pop = el("div");
  const search = el("input", "qgtools-lora-search");
  // 插进去之后再写，zh 插件的 DOM 扫描不会再访它。
  search.placeholder = zh("Search LoRAs...");
  search.setAttribute("aria-label", zh("Search LoRAs"));
  const list = el("div", "qgtools-lora-list");
  list.append(el("div", "qgtools-lora-empty", zh("Loading...")));
  if (adding) {
    pop.append(el("div", "qgtools-lora-picker-note",
      zhPair(
        "Use the arrows to fold folders. Click a file to add one, Ctrl-click or Shift-click to tick several, or a folder name to add all. Skips files already in this stack.",
        "箭头可以折叠文件夹。点文件加一个；Ctrl 点勾多个、Shift 点勾一段；点文件夹名加整个文件夹。已在栈里的文件会跳过。")));
  }
  pop.append(search, list);
  const anchorRect = anchor.getBoundingClientRect();
  const fitWidth = () => pickerWidth(widestPickerLabel, anchorRect.width, window.innerWidth);
  const originalRowId = state.rows[index]?.id;
  // 只给「当前这一行」打标记：同样按 id 找，行删了就 undefined。
  const currentName = () => state.rows.find((row) => row.id === originalRowId)?.name;
  const { place } = openPopup(pop, anchorRect, {
    width: fitWidth(),
    owner: state,
    onEscape: () => backToStack(adding ? state.rows.length
      : state.rows.findIndex((row) => row.id === originalRowId)),
  });
  search.focus();

  let names = [];
  let folders = new Map();
  let options = [];
  let loadError = false;
  let highlight = -1;

  // 一次勾几个文件一起加。勾选不随搜索清空——可以把几次搜索的结果攒成一批。
  const ticked = [];
  // 上一次单独勾的那一行；Shift 点另一行就从它勾到这里。
  let tickAnchor = null;
  let tickBar = null;

  const inStack = (name) => state.rows.some((row) => row.name === name);

  const updateTickBar = () => {
    if (!ticked.length) {
      tickBar?.remove();
      tickBar = null;
      return;
    }
    if (!tickBar) {
      tickBar = el("div", "qgtools-lora-tickbar");
      const clear = el("button", "qgtools-lora-tickclear", zhPair("Clear", "清空"));
      clear.type = "button";
      clear.title = zhPair("Untick every file", "取消全部勾选");
      clear.addEventListener("click", () => {
        ticked.length = 0;
        tickAnchor = null;
        renderTicks();
        search.focus({ preventScroll: true });
      });
      const add = el("button", "qgtools-lora-tickadd");
      add.type = "button";
      add.addEventListener("click", () => addTicked({ pointer: true }));
      tickBar.append(el("span", "qgtools-lora-tickcount"), clear, add);
      pop.append(tickBar);
    }
    const count = ticked.length;
    tickBar.querySelector(".qgtools-lora-tickcount").textContent =
      zhPair(`${count} ticked`, `已勾选 ${count} 个`);
    tickBar.querySelector(".qgtools-lora-tickadd").textContent =
      zhPair(`Add ${count} LoRA${count === 1 ? "" : "s"}`, `加入 ${count} 个`);
    // 底下多了一行，弹出框要重新量高度、重新摆。
    place();
  };

  const renderTicks = () => {
    for (const option of list.querySelectorAll(".qgtools-lora-option.tickable")) {
      const name = option.dataset.qgFile;
      const on = ticked.includes(name);
      option.classList.toggle("ticked", on);
      option.querySelector(".qgtools-lora-tick")?.classList.toggle("on", on);
    }
    updateTickBar();
  };

  const toggleTick = (name) => {
    const at = ticked.indexOf(name);
    if (at >= 0) ticked.splice(at, 1);
    else ticked.push(name);
    tickAnchor = name;
    renderTicks();
  };

  // Shift：从上次勾的那一行勾到这一行，一次挑一段。
  const tickRun = (name) => {
    const shown = Array.from(list.querySelectorAll(".qgtools-lora-option.tickable:not(.instack)"))
      .map((option) => option.dataset.qgFile);
    const from = shown.indexOf(tickAnchor);
    const to = shown.indexOf(name);
    if (from < 0 || to < 0) {
      toggleTick(name);
      return;
    }
    for (const file of shown.slice(Math.min(from, to), Math.max(from, to) + 1)) {
      if (!ticked.includes(file)) ticked.push(file);
    }
    tickAnchor = name;
    renderTicks();
  };

  const tickWith = (event, name) => {
    if (event.shiftKey && !event.ctrlKey && !event.metaKey) tickRun(name);
    else toggleTick(name);
  };

  // 箭头键会让列表在没动过的指针底下重画，浏览器随后在布局变化时报「指针
  // 进入了新的一行」。pointerenter 若一律接管高亮，键盘浏览就永远停在指针下
  // 那一项——按了没反应，Enter 选中的是看不见的那一行。只有坐标真的变过才认。
  let lastPointer = null;
  const pointerMoved = (event) => {
    const moved = !lastPointer || lastPointer.x !== event.clientX || lastPointer.y !== event.clientY;
    lastPointer = { x: event.clientX, y: event.clientY };
    return moved;
  };

  function addTicked({ pointer = false } = {}) {
    const result = appendFolderRows(state.rows, ticked, state.settings?.default_strength ?? 1);
    if (!result.added) {
      loraToast(zhPair("Every ticked LoRA is already in this stack. Nothing was added.",
        "勾的这些都已在栈里，什么都没加。"));
      return;
    }
    const firstAdded = state.rows.length;
    ticked.length = 0;
    tickAnchor = null;
    closePopup();
    commitRows(state, result.rows, { structural: true });
    fitNode(state);
    loraToast(zhPair(
      `Added ${result.added} LoRA${result.added === 1 ? "" : "s"}`
        + (result.skipped ? `, skipped ${result.skipped} already in this stack.` : "."),
      `已加入 ${result.added} 个`
        + (result.skipped ? `，跳过 ${result.skipped} 个已在栈里的。` : "。")));
    if (!pointer) backToStack(firstAdded);
  }

  const collapsedFolders = loadCollapsedFolders();
  // 搜索会把匹配的展开，但不改写用户平时的折叠视图。
  let searchCollapsed = new Set();
  const currentFolds = () => (search.value.trim() ? searchCollapsed : collapsedFolders);

  // after: "highlight" 让文件夹保持高亮、把按键交回搜索框（加行的选择器）；
  // "arrow" 保持焦点在刚按的折叠箭头上；"search" 交给搜索框。
  const toggleFolder = (name, collapsed = !currentFolds().has(name), after = "highlight") => {
    const folds = currentFolds();
    if (collapsed) folds.add(name);
    else folds.delete(name);
    if (folds === collapsedFolders) saveCollapsedFolders(folds);
    const scrollTop = list.scrollTop;
    highlight = -1;
    renderList();
    if (after === "highlight" && adding) {
      highlight = options.findIndex((entry) => entry.kind === "folder" && entry.name === name);
      list.querySelector(`[data-qg-flat="${highlight}"]`)?.classList.add("highlight");
    }
    list.scrollTop = scrollTop;
    if (after === "arrow") {
      Array.from(list.querySelectorAll(".qgtools-lora-folder-toggle"))
        .find((button) => button.dataset.folder === name)?.focus({ preventScroll: true });
    } else if (after === "search") {
      search.focus({ preventScroll: true });
    }
  };

  // 文件夹那一行的折叠箭头：只负责展开/收起，不负责加文件。
  const appendFolderToggle = (row, name) => {
    const button = el("button", "qgtools-lora-folder-toggle");
    const expanded = !currentFolds().has(name);
    button.type = "button";
    button.dataset.folder = name;
    button.innerHTML = chevronIconSvg(false);
    button.setAttribute("aria-expanded", String(expanded));
    button.title = zh(expanded ? "Collapse" : "Expand") + " " + name;
    button.setAttribute("aria-label", button.title);
    button.addEventListener("keydown", keepKeyInField);
    button.addEventListener("click", (event) => {
      // 只有文件夹名字加文件，箭头只用来浏览。
      event.stopPropagation();
      // 键盘按出来的点击（detail 0）留在箭头上；鼠标点击回到搜索框，接着打字。
      toggleFolder(name, !currentFolds().has(name), event.detail === 0 ? "arrow" : "search");
    });
    row.append(button);
  };

  const pick = (entry, { pointer = false } = {}) => {
    if (!entry) return;
    const { name, kind } = entry;
    if (kind === "folder") {
      const result = appendFolderRows(state.rows, folders.get(name) ?? [], state.settings?.default_strength ?? 1);
      if (!result.added) {
        loraToast(zh("Every LoRA in this folder is already in this stack. Nothing was added."));
        return;
      }
      const firstAdded = state.rows.length;
      closePopup();
      commitRows(state, result.rows, { structural: true });
      fitNode(state);
      loraToast(zhCount("Added {n} LoRA", "Added {n} LoRAs", result.added)
        + zhSep() + zh("from {name}.").replace("{name}", name)
        + (result.skipped
          ? zhSep() + zhCount("Skipped {n} already in this stack.", "Skipped {n} already in this stack.", result.skipped)
          : ""));
      if (!pointer) backToStack(firstAdded);
      return;
    }
    const strength = roundStrength(state.settings?.default_strength ?? 1);
    // 选择器列文件是异步取的，这期间用户完全可能在面板上删行、拖着重排——
    // 渲染那一刻记下的 `index` 那时已经指向别人了，选中的文件就落到另一行走
    // 上。回写按行的稳定 id 找；那一行已经没了就什么都不改，并说一句。
    const at = adding ? -1 : state.rows.findIndex((row) => row.id === originalRowId);
    if (!adding && at < 0) {
      closePopup();
      loraToast(zhPair(
        "That row is no longer in this stack, so the file was not set.",
        "那一行已经不在这一栈里了，所以没改文件。",
      ));
      return;
    }
    const rows = adding
      ? [...state.rows, { ...newRow(), name, strength, strength_clip: strength }]
      : state.rows.map((row, i) =>
        // 换了文件就是换了触发词：旧词清掉。
        i === at ? { ...row, name, triggers: name === row.name ? row.triggers : "" } : row
      );
    closePopup();
    commitRows(state, rows, { structural: true });
    if (adding) fitNode(state);
    if (!pointer) backToStack(adding ? rows.length - 1 : at);
  };

  const appendOption = (entry, flatIndex) => {
    const { name, kind, label, depth, count } = entry;
    const folder = kind === "folder";
    const option = el("div", "qgtools-lora-option");
    option.style.paddingLeft = `${OPTION_PAD_X + Math.min(4, depth) * 12 + (folder ? 0 : 30)}px`;
    if (folder) appendFolderToggle(option, name);
    option.append(nameLabel(folder ? label : displayName(state, label)));
    // 名字会被 fitLabels 从中间截断，全路径只剩这里能看（子文件夹、扩展名）。
    option.title = name;
    if (folder) {
      option.classList.add("qgtools-lora-folder-option");
      option.append(el("span", "qgtools-lora-folder-count", zhCount("Add all {n} LoRA", "Add all {n} LoRAs", count)));
      // 这句带「包括子文件夹」，进不了字典（zh() 查不到就留英文），只能自己备两份。
      option.title = zhPair(
        "Add all LoRAs in this folder, including nested folders. Files already in this stack are skipped.",
        "把这个文件夹里的 LoRA 全部加进来（含子文件夹）。已在栈里的文件会跳过。",
      );
    }
    if (!folder && name === currentName()) option.classList.add("current");
    // 已经是栈里的一行：不给勾，点了也只提示一下。勾上是骗人的——加进去也会被跳过。
    const already = !folder && inStack(name);
    if (!folder && adding) {
      option.classList.add("tickable");
      option.dataset.qgFile = name;
      if (already) option.classList.add("instack");
      const tick = el("span", "qgtools-lora-tick" + (!already && ticked.includes(name) ? " on" : ""));
      tick.style.left = "6px";
      tick.title = already
        ? zhPair("Already in this stack", "已在栈里")
        : zhPair("Ctrl-click several files, Shift-click a run", "Ctrl 点选多个，Shift 点选一段");
      tick.addEventListener("click", (event) => {
        event.stopPropagation();
        if (already) return;
        tickWith(event, name);
        search.focus({ preventScroll: true });
      });
      option.prepend(tick);
      if (!already && ticked.includes(name)) option.classList.add("ticked");
    }
    const pointAt = (flatIndex) => {
      if (highlight === flatIndex) return;
      // 指针下的那一项保持完整，直到点击发生。
      list.querySelector(".qgtools-lora-option.highlight")?.classList.remove("highlight");
      highlight = flatIndex;
      option.classList.add("highlight");
    };
    option.addEventListener("pointerenter", (event) => {
      // 指着文件夹永远不为 Enter 或左右键选中它：只停在列表上的指针不该
      // 加进整个文件夹。它靠悬停 CSS 亮起来；点击或方向键才选它。
      if (folder) {
        hideHoverThumb();
        return;
      }
      if (!pointerMoved(event)) return;
      pointAt(flatIndex);
      showHoverThumb(state, name, event.clientX, event.clientY);
    });
    // 真的移动也接管高亮：指针可能停在某行上而没收到 enter（列表在它底下重画了）。
    option.addEventListener("pointermove", (event) => {
      if (folder || !pointerMoved(event)) return;
      pointAt(flatIndex);
      showHoverThumb(state, name, event.clientX, event.clientY);
    });
    option.addEventListener("pointerleave", hideHoverThumb);
    option.addEventListener("click", (event) => {
      if (already) {
        loraToast(zhPair("This LoRA is already in the stack.", "这个 LoRA 已经在栈里了。"));
        return;
      }
      // Ctrl / Cmd 点整行 = 勾上，Shift 点整行 = 勾一段。都不用瞄准那个小方框。
      if (!folder && adding) {
        if (event.ctrlKey || event.metaKey) {
          toggleTick(name);
          return;
        }
        if (event.shiftKey) {
          tickRun(name);
          return;
        }
      }
      pick(entry, { pointer: true });
    });
    // 键盘浏览全靠这一句：列表每次按键都整块重画，高亮元素是新的，不会自己
    // 带着上一帧的类。少了它，ArrowDown 只会改内存里的 highlight——屏幕上
    // 看不出选中在哪，而 Enter 照样按 highlight 取文件，等于闭着眼睛挑。
    if (flatIndex === highlight) option.classList.add("highlight");
    option.dataset.qgFlat = String(flatIndex);
    list.append(option);
  };

  const renderList = () => {
    // 趁列表还按上一帧排着版读宽度：滚动条槽位是预留的（scrollbar-gutter），
    // 所以这个宽度对新结果也成立，给标签截断时不触发排版。
    const labelWidth = list.clientWidth - 2 * (LIST_PAD_X + OPTION_PAD_X);
    const entries = loraPickerEntries(names, search.value, currentFolds());
    options = entries.filter((entry) => adding || entry.kind === "file");
    if (highlight >= 0) highlight = clampHighlight(highlight, options.length);
    list.textContent = "";
    hideHoverThumb();
    if (!entries.length) {
      list.append(el("div", "qgtools-lora-empty",
        loadError ? zh("Could not list LoRAs. Close this picker and try again.")
          : names.length ? zh("No matches.") : zh("Put LoRA files in models/loras.")));
      place();
      return;
    }
    let flatIndex = 0;
    for (const entry of entries) {
      if (!adding && entry.kind === "folder") {
        const heading = el("div", "qgtools-lora-folder");
        appendFolderToggle(heading, entry.name);
        heading.append(nameLabel(entry.label));
        heading.style.paddingLeft = `${OPTION_PAD_X + Math.min(4, entry.depth) * 12}px`;
        heading.title = entry.name;
        list.append(heading);
      } else appendOption(entry, flatIndex++);
    }
    fitLabels(list.querySelectorAll(".qgtools-lora-label"), labelWidth > 0 ? labelWidth : undefined);
    list.querySelector(`[data-qg-flat="${highlight}"]`)?.scrollIntoView({ block: "nearest" });
    place();
  };

  search.addEventListener("input", () => { highlight = -1; searchCollapsed = new Set(); renderList(); });
  search.addEventListener("keydown", (event) => {
    keepKeyInField(event);
    if (isAppShortcut(event)) return; // Ctrl + Enter 是跑工作流，不是选东西
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      highlight = moveHighlight(highlight, event.key === "ArrowDown" ? 1 : -1, options.length);
      renderList();
    } else if ((event.key === "ArrowLeft" || event.key === "ArrowRight")
        && options[highlight]?.kind === "folder") {
      event.preventDefault();
      toggleFolder(options[highlight].name, event.key === "ArrowLeft");
    } else if (event.key === "Home" || event.key === "End") {
      event.preventDefault();
      highlight = event.key === "Home" ? 0 : options.length - 1;
      renderList();
    } else if (event.key === "Enter") {
      event.preventDefault();
      // 打完文件名按 Enter 还是只选一个文件。文件夹得靠点击或把高亮移到它
      // 上面才算选中。
      const entry = options[highlight] ?? options.find((e) => e.kind === "file");
      // Shift + Enter 是键盘版的「连勾一段」，和 Shift 点行一个意思。
      if (adding && event.shiftKey && entry?.kind === "file" && !inStack(entry.name)) {
        tickRun(entry.name);
        return;
      }
      pick(entry);
    }
  });

  // 每次打开都重取：过期的会话缓存是文件改名后还阴魂不散的原因。
  fetchLoraList()
    .then((fetched) => {
      if (!pop.isConnected) return;
      names = fetched;
      // 选择器刚取的列表也就是行装饰器的新列表。
      folders = new Map(loraFolders(fetched).map(({ folder, names: files }) => [folder, files]));
      state.available = fetched;
      state.nameStatus = new Map();
      // 全路径撑住列表里每一个标签的宽度（浏览和搜索都会去掉同一个文件夹
      // 前缀），所以打字时这个宽度不变。
      widestPickerLabel = widestLabel(names.map((name) => displayName(state, name))) + (adding ? 110 : 30);
      if (!adding) {
        highlight = loraPickerEntries(names, "", currentFolds()).filter((entry) => entry.kind === "file")
          .findIndex((entry) => entry.name === currentName());
      }
      pop.style.width = `${fitWidth()}px`;
      renderList();
    })
    .catch(() => {
      if (!pop.isConnected) return;
      loadError = true;
      renderList();
    });
}

// 只有在这块面板里发出的按键才参与。没有 window/document 监听，也不猜画布
// 选区：Tab、应用快捷键、打字、其他节点里的焦点都保持原样。
function focusStackRow(state, index) {
  const rows = Array.from(state.panel.querySelectorAll(".qgtools-lora-row"));
  let target;
  if (index >= 0 && index < rows.length) target = rows[index];
  else target = state.panel.querySelector(".qgtools-lora-add:not(:disabled)") ?? rows.at(-1);
  hideHoverThumb();
  target?.focus({ preventScroll: true });
}

// 浏览器现在是不是把键盘焦点画在这个元素上？鼠标点过的控件也有焦点，只是
// 没有轮廓。焦点只从「看得出焦点」的元素交给行：否则一次鼠标点击会让某行
// 悄悄接管按键，而屏幕上没有任何标记。
function showsKeyboardFocus(element) {
  try {
    return Boolean(element?.matches?.(":focus-visible"));
  } catch {
    return false;
  }
}

function installStackKeyboard(state) {
  state.panel.addEventListener("keydown", (event) => {
    const target = event.target;
    if (!state.panel.contains(document.activeElement) || event.defaultPrevented
        || event.isComposing || event.keyCode === 229) return;
    const rowElement = target.closest?.(".qgtools-lora-row");
    const atAdd = Boolean(target.closest?.(".qgtools-lora-add, .qgtools-lora-blank"));
    if (!rowElement && !atAdd) return;
    const field = target.closest?.("input, textarea, select, [contenteditable]");
    const editing = Boolean(field && (field.isContentEditable
      || field.tagName !== "INPUT" || !field.readOnly));
    if (event.key === "Escape" && !editing && !event.ctrlKey && !event.metaKey && !event.altKey) {
      event.preventDefault();
      event.stopPropagation();
      document.activeElement?.blur();
      return;
    }
    // 行自己的按钮和框保留 Enter 与空格（开关切行、名字打开选择器）。强度
    // 框有自己的编辑键；箭头只在空闲时用来浏览。
    const onControl = Boolean(rowElement && target !== rowElement);
    const index = rowElement
      ? Array.from(state.panel.querySelectorAll(".qgtools-lora-row")).indexOf(rowElement)
      : state.rows.length;
    const action = loraStackKeyAction(event, { index, rowCount: state.rows.length, atAdd, editing, onControl });
    const heldToggle = rowElement && !onControl && event.key === " " && event.repeat && !editing
      && !event.ctrlKey && !event.metaKey && !event.altKey;
    if (!action && !heldToggle) return;
    event.preventDefault();
    event.stopPropagation();
    if (!action) return; // 按住空格不会反复切换，也不会触发画布平移。
    // "block"（Delete、Backspace）到此为止：按键不交给 ComfyUI。
    if (action.kind === "focus") {
      focusStackRow(state, action.index);
    } else if (action.kind === "pick") {
      openPicker(state, atAdd ? null : index,
        atAdd ? state.panel.querySelector(".qgtools-lora-add") : rowElement.querySelector(".qgtools-lora-name"),
        { keyboard: true });
    } else if (action.kind === "toggle") {
      const rows = state.rows.map((row, i) => (i === index ? { ...row, enabled: !row.enabled } : row));
      state.toggleSnapshot = snapshotEnabled(rows);
      commitRows(state, rows, { structural: true });
      focusStackRow(state, index);
    } else if (action.kind === "strength") {
      const strengthField = field ?? target.closest?.(".qgtools-lora-strengthbox")?.querySelector("input");
      const key = strengthField?.dataset.qgStrength === "strength_clip" ? "strength_clip" : "strength";
      const step = action.fine ? FINE_STEP : state.settings?.step ?? DEFAULT_STEP;
      const value = roundStrength(state.rows[index][key] + action.direction * step);
      if (value === state.rows[index][key]) return;
      const rows = key === "strength"
        ? setStrength(state.rows, index, value, linked(state))
        : state.rows.map((row, i) => (i === index ? { ...row, strength_clip: value } : row));
      commitRows(state, rows);
    }
  }, { capture: true });
}

// Civitai 查询编排（哈希 → 问 Civitai → 存侧车 → 存预览图）已抽到
// web/shared/civitai_flow.mjs；toast / pictureSaved 这类 UI 差异由 openInfo 传回调。

// ---------- 信息卡 ----------

function openInfo(state, index, anchor) {
  const row = state.rows[index];
  if (!row.name) return;
  // 卡片是异步填充的，而且会一直挂在页面上——这期间用户完全可能在上面删掉
  // 一行、拖着重排，或者换掉一个文件。所以它记住的是哪一行（稳定的 id），
  // 不是下标：下标在第一次增删之后就指向别人了。实测删掉第 1 行再点卡片里
  // 的「添加触发词」，那个词落到了另一个 LoRA 的行上，而卡片标题还写着原来
  // 那个文件。
  const rowId = row.id;
  const liveIndex = () => state.rows.findIndex((entry) => entry.id === rowId);
  // 把这一行的触发词写回去。行已经没了就没有能写的地方，顺手关掉卡片——
  // 留着一张改不了任何东西的卡片只会让人以为词已经加进去了。
  const writeTriggers = (next) => {
    const at = liveIndex();
    if (at < 0) {
      // 说一句再关：卡片上这个按钮此刻已经无所指，静默消失只会让人以为词
      // 加进去了。
      loraToast(zhPair(
        "That row is no longer in this stack, so nothing was changed.",
        "那一行已经不在这一栈里了，什么都没改。",
      ));
      closePopup(state);
      return false;
    }
    const rows = state.rows.map((entry, i) => (i === at ? { ...entry, triggers: next(entry.triggers) } : entry));
    commitRows(state, rows);
    return true;
  };
  // 卡片里每一次服务端请求都走解析后的名字，所以搬家了的文件也能用。
  const serverName = effectiveLoraName(state, row.name);
  const card = el("div", "qgtools-lora-card");
  card.append(el("div", "qgtools-lora-empty", "Loading..."));
  const popup = openPopup(card, anchor.getBoundingClientRect(), { owner: state });

  const render = (info) => {
    // 行没了就别再画了（同一轮里被删掉的）。
    if (liveIndex() < 0) {
      closePopup(state);
      return;
    }
    card.textContent = "";
    const image = el("img");
    image.alt = "";
    image.src = thumbUrl(serverName);
    image.addEventListener("error", () => image.remove());
    if (info.has_preview) card.append(image);
    const current = state.rows[liveIndex()] ?? row;
    card.append(el("h4", "", info.civitai_title || rowLabel(state, current.name)));
    if (info.base_model) {
      // "Base model" 单独一个文本节点，翻译器才能整段匹配；后面的值是数据，
      // 不用翻。
      const base = el("div", "qgtools-lora-meta", "Base model");
      base.append(`: ${info.base_model}`);
      card.append(base);
    }
    const size = formatFileSize(info.size_bytes);
    if (size) {
      const meta = el("div", "qgtools-lora-meta", size);
      if (Number.isFinite(info.mtime)) {
        meta.append(" · ", "modified", ` ${new Date(info.mtime * 1000).toLocaleDateString()}`);
      }
      card.append(meta);
    }
    if (Number.isInteger(info.civitai_model_id)) {
      const link = el("a", "qgtools-lora-civitai-link", "View on Civitai ↗");
      const version = Number.isInteger(info.civitai_version_id)
        ? `?modelVersionId=${info.civitai_version_id}` : "";
      link.href = `https://civitai.com/models/${info.civitai_model_id}${version}`;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      card.append(link);
    }

    const chipSection = (label, words) => {
      if (!words?.length) return;
      card.append(el("div", "qgtools-lora-meta", label));
      const chips = el("div", "qgtools-lora-chips");
      for (const word of words) {
        const chip = el("button", "qgtools-lora-chip", word);
        chip.type = "button";
        chip.title = zh("Toggle this trigger word into the row's output");
        const refresh = () => {
          const at = liveIndex();
          if (at >= 0) chip.classList.toggle("active", hasTrigger(state.rows[at].triggers, word));
        };
        refresh();
        chip.addEventListener("click", () => {
          if (writeTriggers((triggers) => toggleTrigger(triggers, word))) refresh();
        });
        chips.append(chip);
      }
      card.append(chips);
    };
    const groups = triggerGroups(info);
    chipSection("From the file", groups.file);
    chipSection("From Civitai", groups.civitai);
    chipSection(zhPair("Trigger words", "触发词"), groups.custom);

    if (state.settings?.civitai_lookup !== false) {
      const fetchButton = el(
        "button", "qgtools-lora-add qgtools-lora-fetch", civitaiButtonLabel(info.has_civitai)
      );
      fetchButton.type = "button";
      fetchButton.title = zh("Asks civitai.com about this one file, from this browser.");
      fetchButton.addEventListener("click", async () => {
        fetchButton.disabled = true;
        fetchButton.textContent = zhPair("Fetching...", "正在查询…");
        retranslate(card);
        try {
          if (!(await lookupCivitaiInfo({
            fetchApi: (...args) => api.fetchApi(...args),
            name: serverName,
            picture: state.settings?.civitai_picture ?? "PG-13",
            // UI 差异只在这里：编排本身与 QG LoRA 堆共用 shared/civitai_flow.mjs。
            onNoPicture: (anyRating) => loraToast(anyRating
              ? zhPair("Civitai has no picture of this LoRA to save.", "这张 LoRA 在 Civitai 上没有可存的图。")
              : zhPair("Civitai has no picture of this LoRA rated PG-13 or milder.",
                "这张 LoRA 在 Civitai 上没有 PG-13 及以下的图。")),
            onPictureSaved: () => {
              pictureSaved();
              loraToast(zhPair("Saved the LoRA's Civitai picture.", "已存下这张 LoRA 在 Civitai 的图。"));
            },
            onPictureError: (error) => {
              const why = pictureErrorText(error);
              loraToast(zhPair(
                `Saved the Civitai info, but not its picture: ${why}`,
                `Civitai 信息已存下，但图没存成：${why}`));
            },
          }))) {
            fetchButton.textContent = zhPair("Not found on Civitai", "Civitai 上没有这个文件");
            retranslate(card);
            return;
          }
          load();
        } catch (error) {
          fetchButton.textContent = zhPair("Civitai lookup failed", "Civitai 查询失败");
          // 原因写两处：title 要悬停才看得到，toast 直接弹出来。这句话本身
          // 已经是两种语言的（数据层出），因为 toast 不在 DOM 翻译范围里。
          const why = civitaiFailureText(error);
          fetchButton.title = why;
          loraToast(why);
          retranslate(card);
        } finally {
          // 「没找到」和「查询失败」两条路以前都把按钮留在灰着：想再查一次
          // 只能关掉卡片重开。成功那条路会重建卡片，这个赋值落空无所谓。
          fetchButton.disabled = false;
        }
      });
      card.append(fetchButton);
    }

    const range = el("div", "qgtools-lora-range");
    range.append(el("span", "qgtools-lora-meta", "Suggested strength"));
    // 两个边界都可选：擦掉就是「任意」。手势结束时保存。
    const bounds = {};
    const saveRange = async () => {
      // 只发区间。带上 words 就等于用「渲染那一刻」的快照整份覆盖词表——
      // 卡片开着的时候点过「+」，新加的词会被这次保存抹掉。后端对缺席的
      // 那半是「继承磁盘上那一份」。
      const payload = {
        name: serverName,
        min: bounds.min.get(),
        max: bounds.max.get(),
      };
      try {
        const response = await api.fetchApi("/qg/lora/triggers", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        if (!response?.ok) throw new Error(`HTTP ${response?.status ?? "?"}`);
        rangeCache.delete(row.name);
        ensureRange(state, row.name);
      } catch (error) {
        // 保存失败要说话：不声不响的话用户以为存上了，重启后区间没了，
        // 面板上显示的仍是刚填的数字。
        loraToast(zhPair(
          `The strength range could not be saved (${error?.message ?? "request failed"}).`,
          `推荐区间没能保存（${error?.message ?? "请求失败"}）。`,
        ));
      }
    };
    for (const key of ["min", "max"]) {
      bounds[key] = makeScrubInput({
        value: info.range?.[key] ?? null, allowEmpty: true, emptyStart: key === "min" ? 0 : 1,
        placeholder: "any", min: STRENGTH_MIN, max: STRENGTH_MAX,
        step: 0.05, fineStep: 0.01, decimals: 2, width: 76,
        title: key === "min"
          ? "Suggested lowest strength; erase it for any. Drag to scrub, click to type, arrows to step; Shift = fine."
          : "Suggested highest strength; erase it for any. Drag to scrub, click to type, arrows to step; Shift = fine.",
        onSettle: saveRange,
      });
    }
    range.append(bounds.min.root, el("span", "qgtools-lora-meta", "to"), bounds.max.root);
    range.title = "Advisory range for this LoRA; out-of-range strengths tint orange on the row.";
    card.append(range);

    const custom = el("div", "qgtools-lora-custom");
    const wordInput = el("input");
    wordInput.placeholder = zh("Add your own trigger word...");
    wordInput.addEventListener("keydown", (event) => {
      keepKeyInField(event);
      if (event.key === "Enter" && !isAppShortcut(event)) addButton.click();
    });
    const addButton = el("button", "qgtools-lora-add", "Add");
    addButton.type = "button";
    addButton.addEventListener("click", async () => {
      const word = wordInput.value.trim();
      if (!word) return;
      // 守卫要放在写服务端之前：这个按钮先 POST 再写行，行没了的话就是
      // 「档案里多了一条自定义词、行里没变」——用户看到「什么都没改」，其实
      // 那一行的存档已经被动过了。
      if (liveIndex() < 0) {
        loraToast(zhPair(
          "That row is no longer in this stack, so nothing was changed.",
          "那一行已经不在这一栈里了，什么都没改。",
        ));
        closePopup(state);
        return;
      }
      wordInput.value = "";
      const words = [...groups.custom, word];
      let remembered = true;
      try {
        const response = await api.fetchApi("/qg/lora/triggers", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name: serverName, words }),
        });
        if (!response?.ok) throw new Error(`HTTP ${response?.status ?? "?"}`);
      } catch (error) {
        // 这个词仍然会加进这一段（下面 writeTriggers），但没能记进触发词库
        // ——下次新加一行这条 LoRA 就不会自动带上它。空 catch 的时候用户完全
        // 不知道。
        remembered = false;
        loraToast(zhPair(
          `The word was added to this stack but could not be remembered (${error?.message ?? "request failed"}).`,
          `这个词已加进这一段，但没能记住（${error?.message ?? "请求失败"}）。`,
        ));
      }
      // 幂等追加：这个按钮是「加进去」，不是「切换」。用 toggle 的话点第二次
      // 会把行里的词删掉，而服务端那边又追加了一份——两边就此岔开。
      writeTriggers((triggers) => appendTrigger(triggers, word));
      load();
    });
    custom.append(wordInput, addButton);
    card.append(custom);
    // 汉化插件只在弹窗插入 <body> 那一刻翻一次，observer 不看子树变化，异步
    // 查回来的内容会停在英文。把卡片和自己换一下位置重新触发 observer。
    retranslate(card);
    // 内容这一下才真正长出来（图片 + 三排触发词 + 范围 + 自定义词）。不重新
    // 定位的话位置还是按「Loading...」那个小卡片算的，矮窗口里下半截会落到
    // 屏幕外。
    //
    // 必须再等一帧：同步读到的 clientRect 高度还是 0（元素刚被 retranslate 摘
    // 出去又插回来），先同步调一次让常见情形立刻到位，再让 rAF 按真实高度纠
    // 一次。
    popup.place();
    requestAnimationFrame(popup.place);
  };

  const load = () => {
    // 剥 {ok, info} 外壳这一层由 shared 负责；两张卡片不会再各写一遍、各漏一遍。
    readLoraInfo((...args) => api.fetchApi(...args), serverName)
      .then(render)
      .catch(() => {
        card.textContent = "";
        card.append(el("div", "qgtools-lora-empty", zh("Could not read LoRA info.")));
        retranslate(card);
        popup.place();
        requestAnimationFrame(popup.place);
      });
  };
  load();
}

// ---------- 模板 ----------

const TEMPLATES_KEY = "QG.lora_loader.templates";

function loadTemplates() {
  try {
    return parseTemplates(window.localStorage?.getItem(TEMPLATES_KEY) ?? "[]");
  } catch {
    return [];
  }
}

function saveTemplates(list) {
  try {
    window.localStorage?.setItem(TEMPLATES_KEY, JSON.stringify(list));
  } catch {}
}

function openTemplates(state, anchor) {
  const menu = el("div", "qgtools-lora-menu qgtools-lora-templates");
  // 覆盖和删除落在 localStorage 里——ComfyUI 的撤销管不到存档，删了就真没
  // 了。这两个动作先问一句；确认条借用同一块菜单，不再开第二个弹窗。
  let pending = null;
  const rebuild = () => {
    menu.textContent = "";
    if (pending) {
      const box = el("div", "qgtools-lora-custom");
      box.append(el("div", "qgtools-lora-empty", pending.question));
      const cancel = el("button", "", zhPair("Cancel", "取消"));
      const yes = el("button", "qgtools-lora-danger", pending.yesLabel);
      cancel.type = yes.type = "button";
      cancel.addEventListener("click", () => { pending = null; rebuild(); });
      yes.addEventListener("click", () => {
        const run = pending.onYes;
        pending = null;
        run();
      });
      box.append(cancel, yes);
      menu.append(box);
      cancel.focus({ preventScroll: true });
      return;
    }
    const saveRow = el("div", "qgtools-lora-custom");
    const nameInput = el("input");
    nameInput.placeholder = zh("Save current as...");
    nameInput.title = zh("Name this stack; saving over an existing name replaces it");
    const saveButton = el("button", "qgtools-lora-add", zh("Save"));
    saveButton.type = "button";
    const save = () => {
      // 栈读不出来时 state.rows 是空的，存下去就是一个空模板——用户点的是
      // 「保存当前为...」，看到「已保存」，其实存了一个什么都没有的壳，下次
      // 套用它还会把别的值覆盖成 []。面板上正写着「在你覆盖它之前这里不会去
      // 改它」，保存不过是把那段原文换了个地方存。
      if (state.parseError) {
        loraToast(zhPair(
          "This stack could not be read, so there is nothing to save. Overwrite it first.",
          "这段 LoRA 栈读不出来，没有东西可存。想存得先覆盖它。",
        ));
        return;
      }
      const template = templateFromRows(nameInput.value, state.rows);
      // 名字空着时 templateFromRows 给 null。原来直接 return，既没提示也没
      // 反应，看着像「保存」这个按钮坏了。
      if (!template) {
        nameInput.focus({ preventScroll: true });
        nameInput.select();
        loraToast(zhPair("Give this template a name first.", "先给这个模板起个名字。"));
        return;
      }
      const list = loadTemplates();
      const clash = list.find((entry) => entry.name.toLowerCase() === template.name.toLowerCase());
      if (clash) {
        pending = {
          question: zhPair(
            `A template named "${clash.name}" is already saved. Saving replaces it, and that cannot be undone.`,
            `已经有一个叫「${clash.name}」的模板了。保存会替换它，这一步撤不回来。`,
          ),
          yesLabel: zhPair("Replace it", "替换它"),
          onYes: () => { saveTemplates(upsertTemplate(loadTemplates(), template)); rebuild(); },
        };
        rebuild();
        return;
      }
      saveTemplates(upsertTemplate(list, template));
      rebuild();
    };
    saveButton.addEventListener("click", save);
    nameInput.addEventListener("keydown", (event) => {
      keepKeyInField(event);
      if (event.key === "Enter" && !isAppShortcut(event)) save();
    });
    saveRow.append(nameInput, saveButton);
    menu.append(saveRow);
    // 存完一个还想接着存下一个：重建之后把焦点还给输入框，别丢回画布。
    nameInput.focus({ preventScroll: true });

    const templates = loadTemplates();
    if (!templates.length) {
      // 这块菜单是在弹窗挂到页面之后重新长出来的，汉化插件的 DOM 翻译器扫描
      // 时它还不存在——只能自己查表。
      menu.append(el("div", "qgtools-lora-empty", zh("No saved templates yet.")));
      return;
    }
    for (const template of templates) {
      const row = el("div", "qgtools-lora-template-row");
      const apply = el("button", "", template.name);
      apply.type = "button";
      apply.title = zh("Replace this node's rows with {a} ({b})")
        .replace("{a}", template.name)
        .replace("{b}", template.rows.length + (template.rows.length === 1 ? " LoRA" : " LoRAs"));
      apply.addEventListener("click", () => {
        closePopup();
        commitRows(state, applyTemplate(template), { structural: true });
        fitNode(state);
      });
      const remove = el("button", "qgtools-lora-template-x", "×");
      remove.type = "button";
      remove.title = zh("Delete {a}").replace("{a}", template.name);
      remove.addEventListener("click", (event) => {
        event.stopPropagation();
        pending = {
          question: zhPair(
            `Delete the template "${template.name}"? It cannot be undone.`,
            `删掉模板「${template.name}」？这一步撤不回来。`,
          ),
          yesLabel: zhPair("Delete", "删除"),
          onYes: () => { saveTemplates(removeTemplate(loadTemplates(), template.name)); rebuild(); },
        };
        rebuild();
      });
      row.append(apply, remove);
      menu.append(row);
    }
  };
  rebuild();
  openPopup(menu, anchorRectOf(anchor), { width: 240, owner: state });
  menu.querySelector("input")?.focus();
}

// ---------- 行右键菜单 ----------

function openRowMenu(state, index, event) {
  // 菜单里的文字与禁用态是打开那一刻的快照，但行不是——菜单开着的时候栈
  // 照样会被别人改：Workflow Switches 会设定行、撤销/重做会整栈换掉、吸收链
  // 要在取完列表之后才合并、别的脚本直接写 widget。所以每条动作执行时都按
  // 行 id 重新找回自己那一行，不沿用渲染时的下标。
  //
  // 按下标的后果是删错行，而且两个操作都「合法」：真机把两行反序之后点
  // 「移除此 LoRA」，删掉的是另一行，界面上没有任何一处会显得不对。
  const rowId = state.rows[index]?.id ?? null;
  const liveIndex = () => (rowId ? state.rows.findIndex((row) => row.id === rowId) : -1);
  const menu = el("div", "qgtools-lora-menu");
  const stale = () => {
    loraToast(zhPair(
      "That row is gone: the stack changed while this menu was open.",
      "那一行已经不在了：菜单开着的这段时间里，这一栈被改过。",
    ));
    closePopup(state);
  };
  const item = (label, action, disabled = false) => {
    const button = el("button", "", zh(label));
    button.type = "button";
    button.disabled = disabled;
    button.addEventListener("click", () => {
      const at = liveIndex();
      if (at < 0) {
        stale();
        return;
      }
      closePopup(state);
      action(at);
    });
    menu.append(button);
    return button;
  };
  const insertEmpty = (position) => {
    const strength = roundStrength(state.settings?.default_strength ?? 1);
    const rows = state.rows.slice();
    rows.splice(position, 0, { ...newRow(), strength, strength_clip: strength });
    commitRows(state, rows, { structural: true });
    fitNode(state);
  };
  item("Insert empty LoRA above", (at) => insertEmpty(at));
  item("Insert empty LoRA below", (at) => insertEmpty(at + 1));
  // 上移 / 下移的禁用态是打开时的判断，执行时再按活下标守一次：中间栈变过
  // 的话，一次「移不动」的移动也会写一遍 widget、多记一条撤销。
  item("Move up", (at) => {
    if (at > 0) commitRows(state, moveRow(state.rows, at, -1), { structural: true });
  }, index === 0);
  item("Move down", (at) => {
    if (at < state.rows.length - 1) {
      commitRows(state, moveRow(state.rows, at, 1), { structural: true });
    }
  }, index === state.rows.length - 1);
  item("Duplicate", (at) => {
    const copy = { ...state.rows[at], id: newRow().id };
    const rows = state.rows.slice();
    rows.splice(at + 1, 0, copy);
    commitRows(state, rows, { structural: true });
    fitNode(state);
  });
  item("Remove this LoRA", (at) => {
    const rows = state.rows.slice();
    rows.splice(at, 1);
    commitRows(state, rows, { structural: true });
    fitNode(state);
  });

  // 「删除所有」跟哪一行无关，所以不走 item——那一层会在行已经没了的时候
  // 先拦下来，而这里恰恰是「行没了也想清空整栈」时唯一的出口。
  const delAll = el("button", "qgtools-lora-danger", zh("🗑 Delete all LoRAs…"));
  delAll.type = "button";
  delAll.addEventListener("click", () => {
    const confirmation = el("div", "qgtools-lora-menu");
    const message = el("div", "qgtools-lora-empty",
      zh("Remove every LoRA row from this node? Files on disk are kept."));
    const cancel = el("button", "", zh("Cancel — keep LoRAs"));
    const remove = el("button", "qgtools-lora-danger", zh("🗑 Yes, delete all rows"));
    cancel.type = remove.type = "button";
    cancel.addEventListener("click", () => closePopup(state));
    remove.addEventListener("click", () => {
      closePopup(state);
      // commitRows 自己会通知 changeTracker，别再补一次。
      commitRows(state, [], { structural: true });
      fitNode(state);
    });
    confirmation.append(message, cancel, remove);
    openPopup(confirmation,
      { left: event.clientX, top: event.clientY, bottom: event.clientY, width: 0 },
      { width: 270, owner: state });
    cancel.focus();
  });
  menu.append(delAll);
  openPopup(menu, { left: event.clientX, top: event.clientY, bottom: event.clientY, width: 0 },
    { owner: state });
}

// ---------- 被开关设定的行 ----------

// 图上的每一个 Workflow Switches 节点及其设置。
function switchBoards(graph) {
  return (graph?.nodes ?? graph?._nodes ?? [])
    .filter((node) => node?.type === SWITCHES_CLASS)
    .map((node) => ({ node, settings: node.properties?.[SETTINGS_PROPERTY] }));
}

// 设定这一行的那些开关。开关寻址的是存行的那个节点（state.owner）：加载器
// 自己，或者装着这些行的盒子。
function rowOwners(state, row) {
  const owner = state.owner;
  if (!owner?.node?.graph || !row?.name) return [];
  return stackRowOwners(switchBoards(owner.node.graph), owner.node.id, owner.name, row.name);
}

function ownerNames(owners) {
  return [...new Set(owners.map((owner) => `"${owner.title}"`))].join(", ");
}

// 把被开关设定的行的拖动把手换成锁。可以频繁调：只有设定者变了才真的动 DOM。
function refreshLocks(state) {
  const namesById = new Map(state.rows.map((row) => [row.id, ownerNames(rowOwners(state, row))]));
  const signature = [...namesById.values()].join("|");
  if (signature === state.lockSignature) return;
  state.lockSignature = signature;
  state.panel.querySelectorAll(".qgtools-lora-row").forEach((rowElement) => {
    const grip = rowElement.querySelector(".qgtools-lora-grip");
    if (!grip) return;
    const names = namesById.get(rowElement.dataset.rowId) ?? "";
    rowElement.classList.toggle("owned", Boolean(names));
    grip.classList.toggle("locked", Boolean(names));
    grip.innerHTML = names ? lockIconSvg() : gripIconSvg();
    grip.title = names
      ? zhPair(
        `Set by ${names}. Click the lock to take this row over: the switch then leaves it alone. Drag to reorder.`,
        `由 ${names} 设定。点锁可以把这一行收回来：之后那个开关就不管它了。可拖动排序。`,
      )
      : zh("Drag to reorder");
  });
}

// 把一行从设定它的开关手里收回来：开关忘掉这一行，其余照旧，也不再因为它
// 报「变了」。
function takeRowOver(state, index) {
  const row = state.rows[index];
  const owners = rowOwners(state, row);
  if (!owners.length) return;
  for (const owner of owners) {
    owner.node.properties ??= {};
    owner.node.properties[SETTINGS_PROPERTY] = releaseStackRow(
      owner.node.properties[SETTINGS_PROPERTY], owner.id, state.owner.node.id, state.owner.name, row.name,
    );
  }
  refreshLocks(state);
  app.canvas?.setDirty?.(true, true);
  notifyQgChange();
  loraToast(zhPair(
    `${rowLabel(state, row.name)} is yours now: ${ownerNames(owners)} no longer sets it.`,
    `「${rowLabel(state, row.name)}」现在归你了：${ownerNames(owners)} 不再设定它。`,
  ));
}

// ---------- 渲染辅助 / 装饰 ----------

// 每一行的装饰：名字框背后的强度条（内联样式，几何完全由数据算——纯数学
// 在 shared/lora_stack.mjs 里）、重复行的琥珀色描边，以及「搬家了 / 找不到」
// 的着色。每次值更新都跑：任意一行改强度都会重新定条子的刻度。
//
// 行按 id 认，不按下标。DOM 顺序与 state.rows 平时一致，但面板是异步重建
// 的——一处按下标、一处按 id 的混合写法，只要有一次重建落在两句话之间，装饰
// 就会落到别的行上（提示里写着另一行的文件名、着色也串）。
// 强度条颜色跟随「滑条颜色」设置（与数值滑条共用一支取色器）。DOM 面板能直
// 接继承 CSS 变量，但 strengthBarBackground 要的是具体颜色串，读进来缓存即可。
let barColorsCache = null;

function sliderBarColors() {
  if (barColorsCache) return barColorsCache;
  let colors = BAR_COLORS;
  try {
    const root = getComputedStyle(document.documentElement);
    const fill = root.getPropertyValue("--qg-slider-fill").trim();
    const cap = root.getPropertyValue("--qg-slider-cap").trim();
    if (fill || cap) {
      colors = {
        ...BAR_COLORS,
        positiveFill: fill || BAR_COLORS.positiveFill,
        positiveCap: cap || BAR_COLORS.positiveCap,
      };
    }
  } catch (_) { /* 取不到就用默认品牌青强度条 */ }
  barColorsCache = colors;
  return colors;
}

function installBarColorSync() {
  window.addEventListener("qg-accent-changed", () => {
    barColorsCache = null;
    for (const node of (app.graph?._nodes ?? [])) {
      const states = [];
      if (node.__qgLoraState) states.push(node.__qgLoraState);
      if (node.__qgLoraCards) states.push(...node.__qgLoraCards.values());
      for (const s of states) if (s?.panel) decorateRows(s);
    }
  });
}

function decorateRows(state) {
  const showBars = state.settings?.strength_bars !== false;
  const scale = strengthBarScale(state.rows);
  const dups = duplicateLoraKeys(state.rows);
  const byId = new Map(state.rows.map((row) => [row.id, row]));
  state.panel.querySelectorAll(".qgtools-lora-row").forEach((rowElement) => {
    const button = rowElement.querySelector(".qgtools-lora-name");
    if (!button) return;
    const row = byId.get(rowElement.dataset.rowId);
    if (!row?.name) {
      button.style.background = "";
      button.classList.remove("dup", "moved", "missing");
      button.title = zh("Pick a LoRA from models/loras");
      return;
    }
    // 这几句全是拼出来的（文件名、强度值、数量），zh() 查整串查不到，汉化
    // 插件的 DOM 翻译器也只匹配整段文本——两条路都到不了，中文界面下一直是
    // 英文。而它们恰好是这个面板最要紧的信息：这行文件找不到、运行会停在采
    // 样前；这行重复了；这行指向的文件搬家了。
    const notes = [row.name];
    if (showBars) {
      button.style.background = strengthBarBackground(row.strength, scale, sliderBarColors());
      const strengthText = row.strength.toFixed(2);
      const scaleText = scale.toFixed(2);
      notes.push(zhPair(
        `Model strength ${strengthText}; bar edges are ±${scaleText}`,
        `模型强度 ${strengthText}；强度条两端为 ±${scaleText}`,
      ));
    } else {
      button.style.background = "";
    }
    const dup = dups.has(row.name.toLowerCase());
    button.classList.toggle("dup", dup);
    if (dup) {
      notes.push(zhPair(
        "Duplicate: another row loads this same LoRA.",
        "重复：另一行加载了同一个 LoRA。",
      ));
    }
    const status = nameStatus(state, row.name);
    button.classList.toggle("moved", status?.status === "remapped");
    button.classList.toggle(
      "missing",
      status?.status === "missing" || status?.status === "ambiguous",
    );
    if (status?.status === "remapped") {
      notes.push(zhPair(
        `Not at its saved path; the run will use "${status.name}".`,
        `文件不在原路径，运行时会改用「${status.name}」。`,
      ));
    } else if (status?.status === "missing") {
      notes.push(state.onMissingWidget?.value === "skip"
        ? zhPair(
          "No matching file in models/loras - this row is skipped at run time "
            + "(Stop on missing LoRA is off).",
          "models/loras 里找不到对应的文件 —— 这一行会在运行时跳过（齿轮菜单里的"
            + "「LoRA 缺失时停止」已关）。",
        )
        : zhPair(
          "No matching file in models/loras - the run stops before sampling. Fix "
            + "the row, or turn Stop on missing LoRA off in the gear menu to skip it.",
          "models/loras 里找不到对应的文件 —— 运行会在采样前停下。修好这一行，或者在"
            + "齿轮菜单里关掉「LoRA 缺失时停止」，改成跳过。",
        ));
    } else if (status?.status === "ambiguous") {
      notes.push(zhPair(
        "Several files match this name - pick one to settle it.",
        "有多个文件匹配这个名字 —— 重新选一次来定下是哪一个。",
      ));
    }
    button.title = notes.join("\n");
  });
}

// 只刷新值、不重建 DOM（拖强度、范围查询回来都走这里）。强度框自己按行 id
// 找值：读回来是空串说明这一行已经没了，这时什么都别写，留给下一次重建。
function updateRowValues(state) {
  state.panel.querySelectorAll(".qgtools-lora-strength").forEach((input) => {
    if (input.readOnly && input.__qgRead) {
      const text = input.__qgRead();
      if (text !== "") input.value = text;
    }
    if (input.__qgTint) input.__qgTint();
  });
  const summary = state.panel.querySelector(".qgtools-lora-summary");
  if (summary) {
    if (summary.firstChild) summary.firstChild.nodeValue = summarizeRows(state.rows);
    const word = summary.querySelector(".qgtools-lora-sumword");
    if (word) word.hidden = !state.rows.some((row) => row.name);
  }
  const master = state.panel.querySelector(".qgtools-lora-master");
  if (master) {
    const overall = toggleAllState(state.rows);
    master.classList.toggle("on", overall === "on");
    master.classList.toggle("mixed", overall === "mixed");
  }
  decorateRows(state);
}

// ---------- 吸收加载链 / 重连 ----------

// 加载器识别与图遍历共用 lora_stack.mjs 里一套测过的实现。
// 环形重置箭头，像共享齿轮那样自己画，不赌字体里有这个字形。
function reloadIconSvg() {
  return (
    '<svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" '
    + 'stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'
    + '<path d="M13.4 8a5.4 5.4 0 1 1-1.8-4"/><polyline points="13.6 1.4 13.6 4.6 10.4 4.6"/></svg>'
  );
}

// 拿一份全新的 LoRA 列表重查每一行、修能修的。文件搬了家（或丢过又回来）
// 的行按解析出的路径重写——和手动删掉再加一行完全一致。接在条上的重连按钮
// 与 ComfyUI 自己的 R 刷新上；quiet 模式只在确实修好了什么时才 toast。
async function runReconnect(state, { quiet = false } = {}) {
  let list;
  try {
    list = await fetchLoraList();
  } catch {
    if (!quiet) loraToast(zhPair("Could not refresh the LoRA list.", "刷新 LoRA 列表失败。"));
    return;
  }
  state.available = list;
  state.nameStatus = new Map();
  let repaired = 0;
  const rows = state.rows.map((row) => {
    if (!row.name) return row;
    const fit = resolveLoraName(row.name, list);
    if (fit.status !== "remapped") return row;
    repaired += 1;
    rangeCache.delete(row.name);
    return { ...row, name: fit.name };
  });
  const unresolved = rows.filter(
    (row) => row.name && resolveLoraName(row.name, list).status !== "exact",
  ).length;
  if (repaired) {
    commitRows(state, rows, { structural: true });
    notifyQgChange();
  } else {
    decorateRows(state);
  }
  if (!quiet || repaired) {
    const lead = repaired
      ? zhCount("Reconnected {n} LoRA path", "Reconnected {n} LoRA paths", repaired)
      : zh("LoRA list refreshed");
    if (unresolved) {
      loraToast(`${lead}${zhSep()}${zhCount("{n} row still missing", "{n} rows still missing", unresolved)}`);
    } else {
      loraToast(repaired ? `${lead}${zhEnd()}` : `${lead}${zhSep()}${zh("every row points at a real file")}`);
    }
  }
}

function loraToast(detail) {
  showToast({ summary: "LoRA Loader", detail, life: 7000 });
}

async function runImportChain(state) {
  // 一段读不出来的栈不能当空栈处理。面板上已经写了「继续编辑会覆盖它」，
  // 吸收却会直接把它换成导入的行——原来那段（别的工具写的格式）就没了，
  // 而用户以为自己只是「吸收了一下」。
  if (state.parseError) {
    loraToast(zhPair(
      "This stack could not be read, so nothing was absorbed. Another tool wrote that value; importing would overwrite it.",
      "这段 LoRA 栈读不出来，什么都没吸收。那是别的工具写的值，导入会把它覆盖掉。",
    ));
    return;
  }
  // 吸收要等一次取列表的网络请求。请求没回来之前再点一次，两次都会带着同
  // 一份还没有导入的栈往下走，于是同一批行被加两遍。整段串行化。
  if (state.importing) return;
  state.importing = true;
  try {
    await absorbChain(state);
  } finally {
    state.importing = false;
  }
}

async function absorbChain(state) {
  // 被旁通或静音的加载器不参与当前渲染；把它的行导进来会改变出图。别动它。
  const isActive = (loader) =>
    loader.mode !== BYPASS_MODE && loader.mode !== MUTE_MODE;
  const upstream = collectUpstreamLoaders(state.node);
  const downstream = collectDownstreamLoaders(state.node);
  const issue = absorbChainIssue(state.node, upstream, downstream);
  if (issue) { loraToast(issue); return; }
  const activeUp = upstream.filter(isActive);
  const activeDown = downstream.filter(isActive);
  const sources = [...activeUp, ...activeDown];
  // 快照还原不出别的节点在运行时算出来的值。
  if (sources.some((loader) => loader.inputs?.some((input) => input.link != null
      && !["MODEL", "CLIP"].includes(String(input.type).toUpperCase())))) {
    loraToast(zhPair(
      "A source loader has linked LoRA settings. Disconnect those settings before absorbing; source loaders remain active.",
      "有一个来源加载器的 LoRA 设置是接线进来的。先断开那些设置再吸收；来源加载器仍然生效。",
    ));
    return;
  }
  const entriesOf = (loader) => loaderLoraEntries({
    type: String(loader.type ?? loader.comfyClass ?? ""),
    widgets: (loader.widgets ?? []).map((widget) => ({
      name: widget.name,
      value: widget.value,
    })),
  })?.map((row) => ({
    ...row,
    strength_clip: loader.inputs?.some((input) =>
      String(input.type).toUpperCase() === "CLIP" && input.link != null)
      ? row.strength_clip : 0,
  })) ?? [];
  // 上游最近优先，所以反过来才是链上的应用顺序；下游最近优先本来就是应用顺序。
  const upEntries = activeUp.slice().reverse().flatMap(entriesOf);
  const downEntries = activeDown.flatMap(entriesOf);
  if (!upEntries.length && !downEntries.length) {
    loraToast(importSummary({}));
    return;
  }
  let available = [];
  try {
    available = await fetchLoraList();
    state.available = available;
    state.nameStatus = new Map();
  } catch {
    // 离线：名字原样导入；行会着色，运行时的解析器拿到下一次机会。
  }
  // 等这一次请求的时间里，节点可能已经被删掉、或者被撤销带走了：再写下去
  // 就是往一个不在图上的节点写，而且那一批源加载器也已经被 bypass 了。
  if (state.disposed) return;
  let remapped = 0;
  let missing = 0;
  let ambiguous = 0;
  const resolve = (item) => {
    if (!available.length) return { ...item };
    const fit = resolveLoraName(item.name, available);
    if (fit.status === "remapped") remapped += 1;
    else if (fit.status === "missing") missing += 1;
    else if (fit.status === "ambiguous") ambiguous += 1;
    return { ...item, name: fit.name };
  };
  const upResolved = upEntries.map(resolve);
  const downResolved = downEntries.map(resolve);
  // 保持 上游 → 本栈 → 下游 的应用顺序，重复文件也保留：同一个 LoRA 出现在两
  // 个加载器里代表应用两次。
  const upMerge = mergeImportedRows(state.rows, upResolved,
    { position: "before", deduplicate: false });
  const downMerge = mergeImportedRows(upMerge.rows, downResolved,
    { position: "after", deduplicate: false });
  // 导入的行保持节点当前的强度模式：新节点总是合并的，CLIP 框只在用户在设置
  // 里打开「分离 model / CLIP 强度」后才出现（2026-10-12 用户要求：导入不能
  // 自己翻视图）。
  // 🔴 这张卡只显示别处存的 rows，自己写不进去（commitRows 见 readOnly 直接
  // 返回）。若先旁通再提交，就是「来源停了、行没进来、出图变了、提示还写着
  // 已吸收」。所以只读的卡片一个都不碰。
  if (state.readOnly) {
    loraToast(zhPair(
      "These rows are kept on a box, so nothing was absorbed.",
      "这些行存在盒子上，所以没有吸收任何东西。",
    ));
    return;
  }
  const absorbed = [...activeUp, ...activeDown];
  for (const loader of absorbed) loader.mode = BYPASS_MODE;
  commitRows(state, downMerge.rows, { structural: true });
  fitNode(state);
  notifyQgChange();
  loraToast(importSummary({
    added: upMerge.added + downMerge.added,
    skipped: upMerge.skipped + downMerge.skipped,
    bypassed: absorbed.length,
    remapped,
    missing,
    ambiguous,
  }));
}

function openSettings(state, anchor) {
  // 吸收动作搭在齿轮菜单里，但它是按节点、一次性的，所以设置表每次现拼；
  // 持久化仍然用 LORA_SETTINGS_SCHEMA。
  const menuSchema = [
    ...LORA_SETTINGS_SCHEMA,
    {
      key: "_import_chain",
      // 菜单挂在 <body> 上，不走节点自己的 DOM 翻译；这三句都是字典里的整
      // 条，自己查一次表，别等翻译器（菜单重建的那一份它看不到）。
      label: zh("Absorb chain LoRAs"),
      type: "action",
      button: zh("Absorb"),
      hint: zh("Pull every LoRA loader wired into this node's model chain - upstream and downstream - into this stack and bypass those nodes; the graph keeps computing the same thing."),
      onAction: () => {
        closeSettingsMenu();
        runImportChain(state);
      },
    },
  ];
  // 在子图里，行可以改显示在盒子的面上；菜单里放第一位，因为盒子里的加载
  // 器通常就是为这个准备的。
  if (state.node.graph?.isRootGraph === false) {
    const onBox = Boolean(rowsInputName(state.node));
    menuSchema.unshift({
      key: "_box_rows",
      label: zh("Rows on the box"),
      type: "action",
      button: onBox ? zh("Take back") : zh("Show"),
      hint: onBox
        ? zh("The rows show on the box this subgraph sits in. Take back puts them "
          + "inside this loader again, as the box you came in through holds them; "
          + "every copy of the box then runs those rows.")
        : zh("Show these rows on the face of the box this subgraph sits in, where "
          + "they can be switched on and off and set by Workflow Switches. Each "
          + "copy of the box keeps its own rows."),
      onAction: () => {
        closeSettingsMenu();
        if (onBox) rowsBackInside(state);
        else showRowsOnBox(state);
      },
    });
  }
  openSettingsMenu({
    scope: LORA_SETTINGS_SCOPE,
    schema: menuSchema,
    anchor: anchorRectOf(anchor),
    title: zh("LoRA Loader settings"),
    // 两个重叠的字段反映这一节点的实时状态。
    initial: {
      ...state.settings,
      separate_strengths: !linked(state),
      ...(state.separatorWidget ? { separator: state.separatorWidget.value } : {}),
      ...(state.onMissingWidget
        ? { strict_missing: state.onMissingWidget.value === "error" }
        : {}),
    },
    onChange: (values, key) => {
      state.settings = values;
      // 两个设置也牵着节点自己的序列化状态，所以改完立刻在本节点生效，不只
      // 影响以后新建的节点。
      //
      // 「这一节点」在盒子卡片上是内层加载器，不是盒子：linked() 读的也是
      // (box.loader ?? node)。照 state.node 写，在一张卡片上就会写到子图节点
      // 身上——读的和写的不是同一个对象，开关看着切了、实际没生效。
      const holder = state.box?.loader ?? state.node;
      if (key === "separate_strengths" || key === null) {
        holder.properties ??= {};
        holder.properties.qgLoraLinked = !values.separate_strengths;
        if (!values.separate_strengths) {
          // 「合并」要把每行的 strength_clip 改写成 strength。栈读不出来时没
          // 有行可改写，而 commitRows 会把那段原文覆盖成 []——面板上正写着
          // 「在你覆盖它之前，这里不会去改它」，一个跟栈内容无关的显示开关不
          // 能成为那个覆盖者（真机：{"other_tool":1} 拨两次开关后变成 []）。
          if (state.parseError) {
            loraToast(zhPair(
              "This stack could not be read, so its rows were left untouched. The setting still applies to this node.",
              "这段 LoRA 栈读不出来，所以没去动它。设置本身仍然对这一节点生效。",
            ));
          } else {
            commitRows(
              state,
              state.rows.map((row) => ({ ...row, strength_clip: row.strength })),
            );
          }
        }
      }
      if ((key === "separator" || key === null) && state.separatorWidget) {
        state.separatorWidget.value = values.separator;
      }
      if ((key === "strict_missing" || key === null) && state.onMissingWidget) {
        state.onMissingWidget.value = values.strict_missing ? "error" : "skip";
      }
      renderRows(state);
      fitNode(state);
      notifyQgChange();
    },
  });
}

// ---------- 面板重建 ----------

function renderRows(state) {
  const panel = state.panel;
  // 下面的重建会丢焦点。只有键盘焦点才还回去：鼠标点开关之后按键留给
  // ComfyUI，和以前一样。
  const active = panel.contains(document.activeElement) && showsKeyboardFocus(document.activeElement)
    ? document.activeElement : null;
  const activeRow = active?.closest?.(".qgtools-lora-row") ?? null;
  const activeRowId = activeRow?.dataset.rowId;
  const activeIndex = activeRow
    ? Array.from(panel.querySelectorAll(".qgtools-lora-row")).indexOf(activeRow)
    : -1;
  const addFocused = Boolean(active?.matches?.(".qgtools-lora-add, .qgtools-lora-blank"));
  panel.textContent = "";
  const body = el("div", "qgtools-lora-body");
  panel.append(body);

  const addRowAndPick = (event) => {
    // 栈读不出来时，从这里加的任何一行都会把原文覆盖成「只有这一行」的栈。
    // 要加，得先点空态那个「覆盖它，从空栈开始」，那是一次明确的授权。
    if (state.parseError) {
      loraToast(zhPair(
        "This stack could not be read, so no row was added. Overwrite it first to start adding.",
        "这段 LoRA 栈读不出来，所以没有加行。想加得先覆盖它。",
      ));
      return;
    }
    // detail 为 0 表示点击是用 Enter 或空格按出来的。
    openPicker(state, null, event.currentTarget, { keyboard: event.detail === 0 });
  };

  // 栈读不出来时不能给一张空面板就走：用户看到的是「这里没有 LoRA」，随手
  // 加一行就会把别人的格式覆盖掉，而他再也没见过那段原文。
  if (state.parseError) {
    const broken = el("div", "qgtools-lora-broken");
    broken.textContent = zhPair(
      "This LoRA stack could not be read (another tool wrote it?). Nothing here changes it until you overwrite it.",
      "这段 LoRA 栈读不出来（可能是别的工具写的）。在你覆盖它之前，这里不会去改它。"
    );
    broken.title = state.parseError;
    body.append(broken);
  }

  const bar = el("div", "qgtools-lora-bar");
  const overall = toggleAllState(state.rows);
  const master = el(
    "button",
    `qgtools-lora-toggle qgtools-lora-master${overall === "on" ? " on" : overall === "mixed" ? " mixed" : ""}`
  );
  master.type = "button";
  master.title = zh("Toggle every LoRA: mixed saves your setup and turns all on; "
    + "on turns all off; off brings your saved setup back");
  // 主开关记住它破坏掉的那种混合状态，误碰一下永远只差再点一下就能复原。
  master.addEventListener("click", () => {
    // 栈读不出来时 rows 是空的，切换一次就把那段原文写成 "[]"——而面板上
    // 刚说完「在你覆盖它之前，这里不会去改它」。和 merge 开关、吸收一样先挡。
    if (state.parseError) {
      loraToast(zhPair(
        "This stack could not be read, so it was left untouched. Overwrite it first to use the master switch.",
        "这段 LoRA 栈读不出来，所以没去动它。想用总开关，得先覆盖它。",
      ));
      return;
    }
    const cycled = cycleMasterToggle(state.rows, state.toggleSnapshot);
    state.toggleSnapshot = cycled.snapshot;
    commitRows(state, cycled.rows, { structural: true });
  });
  const templates = el("button", "qgtools-lora-gear", "▤");
  templates.type = "button";
  templates.title = zh("LoRA templates: save this stack, or apply a saved one");
  templates.addEventListener("click", () => openTemplates(state, templates));
  const recheck = el("button", "qgtools-lora-gear");
  recheck.type = "button";
  recheck.title = zh("Re-check LoRA files: refresh the list and reconnect rows whose files moved or came back");
  recheck.innerHTML = reloadIconSvg();
  recheck.addEventListener("click", () => runReconnect(state));
  const gear = el("button", "qgtools-lora-gear");
  gear.type = "button";
  gear.title = zh("LoRA Loader settings");
  gear.innerHTML = gearIconSvg();
  gear.addEventListener("click", () => {
    // 同一个齿轮点第二下是关掉。number 与 slider 的齿轮各自记着自己开在哪个
    // 节点上做这件事；判断里带上「菜单真的还开着」，这样被点别处关掉之后再
    // 点齿轮仍是打开。
    if (state.menuAnchor === gear && document.querySelector(".qgtools-set-pop")) {
      closeSettingsMenu();
      state.menuAnchor = null;
      return;
    }
    state.menuAnchor = gear;
    openSettings(state, gear);
  });
  const group = el("div", "qgtools-lora-bargroup");
  // 头部重排：▤模板 / ↻重检 / ⚙设置 三颗按钮搬到标题栏「?」左侧
  // （mountHeaderButtons）；「0/3 已启用」摘要不再显示；这一行只剩主开关，
  // 落在最左。盒子里的加载器（state.box）没有独立标题栏，按钮留在原位。
  if (state.box) group.append(master, summaryNode(state), recheck);
  else {
    group.append(master, templates, recheck, gear);
    // renderRows 每次重建面板都会造出新按钮；存下当前这一组，标题栏的持久
    // 代理按钮点击时转发给它们（见 mountHeaderButtons / invokeHeaderBtn）。
    state.headerBtns = { templates, recheck, gear };
    panel.classList.add("qgtools-lora-headmode"); // CSS 隐藏面板里的三颗真按钮
    mountHeaderButtons(state, state.node);
  }
  bar.append(group);
  body.append(bar);
  panel.classList.toggle("readonly", Boolean(state.readOnly));
  if (state.note) {
    const note = el("div", "qgtools-lora-onbox", state.note);
    note.title = state.note;
    body.append(note);
  }

  const stack = el("div", "qgtools-lora-stack");
  if (!state.rows.length) {
    // 读不出来的时候，这个位置原来的「No LoRAs yet」会读成「这里本来就没
    // 有 LoRA」——而它下面那个大按钮点下去直接开选择器，选完就把别人的值
    // 覆盖了，中间没有任何一句问话。这一格改成一次明确的授权：写清点它会
    // 覆盖，点了就先把值换成空栈（不顺手开选择器，用户想加再点一次）。
    const blank = state.parseError
      ? el("button", "qgtools-lora-blank", zhPair("Overwrite it with an empty stack", "覆盖它，从空栈开始"))
      : el("button", "qgtools-lora-blank", "No LoRAs yet");
    blank.type = "button";
    blank.title = state.parseError
      ? zhPair("Replace the unreadable value with an empty stack.",
               "把读不出来的那段值换成一个空栈。")
      : zh("Add a LoRA");
    blank.addEventListener("click", state.parseError
      ? () => commitRows(state, [], { structural: true })
      : addRowAndPick);
    stack.append(blank);
  }

  state.rows.forEach((row, index) => {
    const rowElement = el("div", "qgtools-lora-row");
    rowElement.tabIndex = 0;
    rowElement.dataset.rowId = row.id;
    rowElement.setAttribute("role", "group");
    rowElement.setAttribute("aria-label", row.name || zh("Empty LoRA row"));
    rowElement.setAttribute("aria-keyshortcuts", "ArrowUp ArrowDown ArrowLeft ArrowRight Shift+ArrowLeft Shift+ArrowRight Space Enter Escape");
    rowElement.title = zh("Up/Down chooses a row, Space toggles it, and Left/Right changes strength. Hold Shift for smaller steps; Enter picks a file.");
    if (!row.enabled) rowElement.classList.add("off");

    const grip = el("button", "qgtools-lora-grip");
    grip.type = "button";
    grip.title = zh("Drag to reorder");
    grip.innerHTML = gripIconSvg();
    grip.addEventListener("pointerdown", (event) => {
      if (event.button !== 0 || state.rows.length < 2) return;
      event.preventDefault();
      hideHoverThumb();
      rowElement.classList.add("dragging");
      let current = index;
      const abort = new AbortController();
      const rowElements = () => Array.from(stack.querySelectorAll(".qgtools-lora-row"));
      const onMove = (moveEvent) => {
        const elements = rowElements();
        const centers = elements.map((element) => {
          const rect = element.getBoundingClientRect();
          return rect.top + rect.height / 2;
        });
        const target = hoverRowIndex(centers, moveEvent.clientY);
        if (target === current || target < 0) return;
        // 实时预览只挪 DOM；存档在松手时才改一次，半途放弃的拖动不会脏 widget。
        if (target > current) elements[target].after(rowElement);
        else elements[target].before(rowElement);
        current = target;
      };
      const finish = (commit) => {
        abort.abort();
        rowElement.classList.remove("dragging");
        if (current === index) return;
        grip.dataset.qgDragged = "1";
        if (commit) commitRows(state, reorderRows(state.rows, index, current), { structural: true });
        else renderRows(state);
      };
      // 手势监听挂在 window 捕获阶段——不走把手上的 setPointerCapture。上面
      // 的预览会改父节点，改父节点的一瞬间把手离开文档，指针捕获被静默释放，
      // pointerup 就再也到不了把手，松手不提交、行跟着光标跑，直到下一次
      // 重建把它拽回去。
      window.addEventListener("pointermove", onMove, { capture: true, signal: abort.signal });
      window.addEventListener("pointerup", () => finish(true), { capture: true, signal: abort.signal });
      window.addEventListener("pointercancel", () => finish(false), { capture: true, signal: abort.signal });
    });
    // 点被开关设定那一行的锁把这一行收回来（拖动之后不算点击）。
    grip.addEventListener("click", () => {
      if (grip.dataset.qgDragged) {
        delete grip.dataset.qgDragged;
        return;
      }
      takeRowOver(state, index);
    });

    const toggle = el("button", `qgtools-lora-toggle${row.enabled ? " on" : ""}`);
    toggle.type = "button";
    toggle.title = zh("Enable or disable this LoRA");
    // 胶囊只靠颜色和位置表示状态。
    toggle.setAttribute("role", "switch");
    toggle.setAttribute("aria-checked", String(row.enabled));
    toggle.addEventListener("click", () => {
      const rows = state.rows.map((entry, i) =>
        (i === index ? { ...entry, enabled: !entry.enabled } : entry));
      // 每次手动拨开关都刷新主开关的记忆。
      state.toggleSnapshot = snapshotEnabled(rows);
      commitRows(state, rows, { structural: true });
    });

    const name = el("button", "qgtools-lora-name");
    name.append(row.name
      ? nameLabel(rowLabel(state, row.name))
      : el("span", "qgtools-lora-label", zh("choose a LoRA...")));
    // 看得见的名字可能被截短；读屏器拿完整名字。
    if (row.name) name.setAttribute("aria-label", rowLabel(state, row.name));
    name.type = "button";
    name.title = row.name || zh("Pick a LoRA from models/loras");
    if (!row.name) name.classList.add("empty");
    // 名字框同时是刮擦面——背后的强度条让它成为拖 model 强度的自然目标。
    // 共享的死区让普通点击还是点击、照样打开选择器；刮擦结束时在按钮上
    // 冒出来的那次 click 被吞掉。
    let nameDrag = null;
    name.addEventListener("pointerdown", (event) => {
      if (event.button !== 0 || !row.name
          || state.settings?.name_scrub === false) return;
      nameDrag = {
        x: event.clientX, y: event.clientY,
        start: state.rows[index].strength, scrubbed: false,
      };
      name.setPointerCapture(event.pointerId);
    });
    name.addEventListener("pointermove", (event) => {
      if (!nameDrag) {
        showHoverThumb(state, row.name, event.clientX, event.clientY);
        return;
      }
      const dx = event.clientX - nameDrag.x;
      const dy = event.clientY - nameDrag.y;
      if (!nameDrag.scrubbed && isScrubbing(dx, dy)) {
        nameDrag.scrubbed = true;
        hideHoverThumb();
      }
      if (nameDrag.scrubbed) {
        commitRows(state, setStrength(
          state.rows,
          index,
          scrubValue(nameDrag.start, dx, event.shiftKey, state.settings?.step),
          linked(state),
        ), { record: false });
      }
    });
    const endNameDrag = (event) => {
      if (!nameDrag) return;
      try { name.releasePointerCapture(event.pointerId); } catch {}
      if (nameDrag.scrubbed) {
        name.dataset.qgScrubbed = "1";
        notifyQgChange();
      }
      nameDrag = null;
    };
    name.addEventListener("pointerup", endNameDrag);
    name.addEventListener("pointercancel", endNameDrag);
    name.addEventListener("click", (event) => {
      if (name.dataset.qgScrubbed) {
        delete name.dataset.qgScrubbed;
        return;
      }
      openPicker(state, index, name, { keyboard: event.detail === 0 });
    });
    name.addEventListener("pointerenter", (event) =>
      showHoverThumb(state, row.name, event.clientX, event.clientY));
    name.addEventListener("pointerleave", hideHoverThumb);

    rowElement.append(toggle, name, strengthBox(state, index, "strength"));
    if (!linked(state)) rowElement.append(strengthBox(state, index, "strength_clip"));

    const info = el("button", "qgtools-lora-info", "i");
    info.type = "button";
    info.title = zh("Preview, base model, and trigger words");
    info.addEventListener("click", () => openInfo(state, index, info));
    // 拖动把手从行首移到行尾——行首左边那格留给节点边缘的强度槽点，
    // 把手挪走后槽点与行首不再挤在一起。
    rowElement.append(info, grip);

    rowElement.addEventListener("contextmenu", (event) => {
      event.preventDefault();
      event.stopPropagation();
      openRowMenu(state, index, event);
    });
    stack.append(rowElement);
  });
  // 加号按钮在栈下面、不在栈里面：行数超过 panelCap 之后栈会滚动，放在里
  // 面的按钮会跟着滚走。栈保持 flex: 1 1 auto，继续吸收空余高度，按钮无论
  // 节点拉多高都钉在底边。
  const actions = el("div", "qgtools-lora-actions");
  const add = el("button", "qgtools-lora-add", "+ LoRA");
  add.type = "button";
  add.title = zh("Pick one LoRA, or click a folder name to add all its LoRAs.");
  add.addEventListener("click", addRowAndPick);
  actions.append(add);
  body.append(stack);
  body.append(actions);
  if (activeRowId) {
    const index = state.rows.findIndex((row) => row.id === activeRowId);
    focusStackRow(state, index >= 0 ? index : Math.min(activeIndex, state.rows.length));
  } else if (addFocused) focusStackRow(state, state.rows.length);
  decorateRows(state);
  state.lockSignature = null;
  refreshLocks(state);
  // 栈的盒子一变宽（节点被拉宽、面板头一次排版），名字就要重新截。第一次
  // 观察发生在下一帧绘制之前，没截好的名字不会露出来。
  state.nameObserver ??= new ResizeObserver(() => {
    holdVueNodeMinWidth(state.panel, panelMinWidth(state));
    fitRowNames(state);
  });
  state.nameObserver.disconnect();
  state.nameObserver.observe(stack);
  // 行区可滚动：滚动时行的屏幕位置变了，锚点要跟着走，槽和连线才不偏。
  stack.addEventListener("scroll", () => placeStrengthAnchors(state), { passive: true });
  // 面板刚重建，布局要到下一帧才有真实尺寸；等一帧再对位。
  requestAnimationFrame(() => { if (!state.disposed) placeStrengthAnchors(state); });
}

// 条上的摘要节点（盒子里的加载器才有）。
function summaryNode(state) {
  return el("span", "qgtools-lora-summary", summarizeRows(state.rows));
}

// 行上的名字默认在末尾省略（标签的 CSS ellipsis）；齿轮里的「长名字」选
// 中间截断时才走 fitLabels。选择器永远保留结尾：那是搜索区分 checkpoint 的地方。
function fitRowNames(state) {
  const labels = state.panel.querySelectorAll(".qgtools-lora-name > [data-qg-full]");
  if (state.settings?.name_cut === "middle") {
    fitLabels(labels);
    return;
  }
  for (const label of labels) {
    if (label.textContent !== label.dataset.qgFull) label.textContent = label.dataset.qgFull;
  }
}

// ---------- 行显示在盒子上 ----------

// 每个子图最近一次是从哪个盒子进来的。行设在盒子上的内层加载器跟着那个盒
// 子的副本走。
const enteredBoxes = new WeakMap();
function watchEnteredBoxes() {
  const canvas = app.canvas?.canvas;
  if (!canvas || canvas.__qgLoraEntered) return;
  canvas.__qgLoraEntered = true;
  canvas.addEventListener("subgraph-opened", (event) => {
    const { subgraph, fromNode } = event.detail ?? {};
    if (subgraph && fromNode) enteredBoxes.set(subgraph, fromNode);
  });
}

function rootGraph() {
  return app.rootGraph ?? app.graph;
}

function isLoader(node) {
  return node?.type === NODE_CLASS || node?.comfyClass === NODE_CLASS;
}

function boxTitle(box) {
  // 兜底那句会被拼进「这些行设在盒子 "…" 上」里，所以它也得跟着界面语言走。
  return String(box?.title || zhPair("the box", "这个盒子")).replace(/\s*🆎\s*$/u, "");
}

// 一张卡片的行存在哪儿，就显示 / 编辑哪儿：
// - 盒子卡片：盒子里那个加载器的行在盒子上的那份副本；
// - 行从盒子来的加载器：知道是哪个盒子（刚走进来的那个，或唯一的那个）时
//   用那个盒子的副本，否则只读地显示自己的行，因为每个盒子设自己的；
// - 其他加载器：自己的行。
// `owner` 是 Workflow Switches 寻址的节点与控件。
function rowsSource(state) {
  const node = state.node;
  if (state.box) {
    return { widget: boxRowsWidget(node, state.box.inputName), owner: { node, name: state.box.inputName } };
  }
  const own = node.widgets?.find((item) => item.name === "loras") ?? null;
  const fed = rowsInputName(node);
  if (!fed) return { widget: own, owner: { node, name: "loras" } };
  const box = hostBox(node.graph, boxesOf(node.graph, workflowNodes(rootGraph())), enteredBoxes.get(node.graph));
  const widget = box && boxRowsWidget(box, fed);
  if (!widget) {
    return {
      widget: own, owner: { node, name: "loras" }, readOnly: true,
      note: zh("Each box that holds this subgraph sets these rows on its face."),
    };
  }
  // 这里刻意用单引号：盒子标题夹在两半中间，两半是独立的词典词条，两边各
  // 自原样保留（不用 \" 转义），verify_i18n.py 才匹配得上。
  return {
    widget,
    owner: { node: box, name: fed },
    note: zh('These rows are set on the box "') + boxTitle(box) + zh('".'),
  };
}

// 跟着行去它现在待的地方。重画了卡片就返回 true。
function syncRows(state) {
  // 行槽必须在节点脸上占着自己的位置（见 placeWidgetSlots）；前端随时可能
  // 重排节点，所以搭上已经在跟卡片的这趟同步。
  if (placeWidgetSlots(state.node)) state.node.setDirtyCanvas?.(true, true);
  // Vue 模式不画节点，onDrawForeground 的 sync 不会持续跑；加载工作流那次
  // rAF 又可能早于面板真正布局（首次量到的行矩形还是 0/旧值），槽就停在错
  // 位置。这里跟 250ms 的画布轮询一起重钉，任何路径都会收敛。
  placeStrengthAnchors(state);
  const source = rowsSource(state);
  const widget = source.widget;
  if (!widget) return false;
  // 盒子的原始副本藏在它的卡片下面；前端随时可能给盒子换一个新的副本对象
  // （重载、撤销）。
  if (state.box) hideWidget(widget);
  const moved = widget !== state.widget || source.note !== state.note
    || Boolean(source.readOnly) !== Boolean(state.readOnly)
    || source.owner.node !== state.owner?.node || source.owner.name !== state.owner?.name;
  state.widget = widget;
  state.owner = source.owner;
  state.readOnly = Boolean(source.readOnly);
  state.note = source.note;
  if (!moved && widget.value === state.renderedValue) return false;
  const read = parseRowsDetailed(widget.value);
  // 外部改写了 loras（另一节点、撤销、载入）时行顺序可能变了，强度连线要跟
  // 着行走。
  remapStrengthLinks(state, state.rows, read.rows);
  state.rows = read.rows;
  state.parseError = read.error;
  state.renderedValue = widget.value;
  state.toggleSnapshot = snapshotEnabled(state.rows);
  renderRows(state);
  fitNode(state);
  return true;
}

// 页面上每一张卡片，这样无论哪种渲染器一个重绘钩子就能把它们都保持最新
// （Nodes 2.0 不在画布上画节点）；以及每一个在盯「行升到盒子上」的盒子。
const liveCards = new Set();
const watchedBoxes = new Set();
let redrawTimer = null;
let hookedCanvas = null;
function ensureRedrawHook() {
  const canvas = app.canvas;
  if (!canvas || canvas === hookedCanvas) return;
  hookedCanvas = canvas;
  chainCallback(canvas, "onDrawForeground", () => {
    if (redrawTimer !== null) return;
    redrawTimer = setTimeout(() => {
      redrawTimer = null;
      const shown = app.canvas?.getCurrentGraph?.() ?? app.canvas?.graph;
      for (const box of watchedBoxes) if (box.graph === shown) syncBoxCards(box);
      for (const state of liveCards) {
        if (state.node.graph !== shown) continue;
        syncRows(state);
        refreshLocks(state);
        // 外控值变化时存档 widget 没变，syncRows 会提前 return，强度框就
        // 停在旧值。这里每次重绘轻刷一遍 DOM 值（__qgRead 读上游实时值；不
        // 重建 DOM、不改存档），让框里的数字跟上滑条。
        updateRowValues(state);
      }
    }, 250);
  });
}

// 把加载器的行提上它的盒子：用前端自己的「在盒子上显示设置」方式，一个连
// 到行的子图输入。这个子图的每个盒子之后各保留自己的副本，从这些行起步。
function showRowsOnBox(state) {
  const node = state.node;
  const subgraph = node.graph;
  const slot = node.inputs?.find((input) => input.name === "loras");
  const inputNode = subgraph?.inputNode;
  if (!slot || typeof inputNode?.connectByType !== "function" || typeof subgraph.removeInput !== "function") {
    loraToast(zh("This ComfyUI version cannot show the rows on the box."));
    return;
  }
  const before = new Set(subgraph.inputs ?? []);
  // -1 给这种类型的第一个输入造一个新的子图输入，本节点上就是行输入（输入
  // 只会在末尾增长）。
  inputNode.connectByType(-1, node, slot.type || "STRING");
  const added = (subgraph.inputs ?? []).find((input) => !before.has(input));
  if (!added || rowsInputName(node) !== added.name) {
    if (added) subgraph.removeInput(added);
    loraToast(zh("The rows could not be shown on the box."));
    return;
  }
  for (const box of boxesOf(subgraph, workflowNodes(rootGraph()))) syncBoxCards(box);
  syncRows(state);
  app.canvas?.setDirty?.(true, true);
  notifyQgChange();
  loraToast(zh("The rows now show on the box. Each copy of the box keeps its own rows."));
}

// 把行收回加载器里面。它保留刚从那个盒子进来的那份行；那个盒子的每个副本
// 从此跑这些行。
function rowsBackInside(state) {
  const node = state.node;
  const subgraph = node.graph;
  const name = rowsInputName(node);
  const input = (subgraph?.inputs ?? []).find((item) => item.name === name);
  if (!input) return;
  const own = node.widgets?.find((item) => item.name === "loras");
  const shown = rowsSource(state).widget;
  const keep = shown && shown !== own ? shown.value : null;
  // 输入在盒子外面被别的东西连着时保留这个输入，只断里面的连线，和前端的
  // 做法一样。
  const wired = boxesOf(subgraph, workflowNodes(rootGraph())).some((box) => {
    const index = (box.inputs ?? []).findIndex((item) => item.name === name);
    return index >= 0 && box.isInputConnected?.(index);
  });
  if (wired) input.disconnect();
  else subgraph.removeInput(input);
  if (own && typeof keep === "string") own.value = keep;
  syncRows(state);
  app.canvas?.setDirty?.(true, true);
  notifyQgChange();
  loraToast(zh("The rows are back inside the loader."));
}

// 一个盒子给里面每一个「行升上来了」的加载器各显示一张卡片。
function syncBoxCards(box) {
  if (!box?.isSubgraphNode?.() || !box.graph) return;
  box.__qgLoraCards ??= new Map();
  const cards = box.__qgLoraCards;
  const wanted = new Set();
  for (const { name, loader } of boxRowInputs(box, isLoader)) {
    if (!boxRowsWidget(box, name)) continue;
    wanted.add(name);
    const card = cards.get(name);
    if (card) card.box.loader = loader;
    else {
      const state = mountCard(box, { box: { inputName: name, loader } });
      if (state) cards.set(name, state);
    }
  }
  for (const [name, state] of cards) {
    if (wanted.has(name)) continue;
    cards.delete(name);
    unmountCard(state);
  }
}

// chainCallback 是往 box 实例上包一层，包上去就解不掉。所以这两个回调每
// 个 box 只包一次，函数体自己去看当前有没有活跃的 watch——以前每次重新
// watch 都包一层，「删掉 → 撤销」来回几次，同一个 box 上就叠了几层，每次
// onConfigure 都要跑同样多次 syncBoxCards。
const boxHooks = new WeakSet();

function hookBox(box) {
  if (boxHooks.has(box)) return;
  boxHooks.add(box);
  chainCallback(box, "onConfigure", () => {
    if (box.__qgLoraWatch) requestAnimationFrame(() => syncBoxCards(box));
  });
  chainCallback(box, "onRemoved", () => {
    if (box.__qgLoraWatch) dropBoxWatch(box);
  });
}

function dropBoxWatch(box) {
  box.__qgLoraWatch.abort();
  // 标记要清：撤销/重做会把同一个 box 对象放回图里，留着标记 watchBox 就直
  // 接 return，事件监听再也挂不上，盒子上的行从此不再跟随提升/收回。
  delete box.__qgLoraWatch;
  watchedBoxes.delete(box);
  for (const state of box.__qgLoraCards?.values() ?? []) unmountCard(state, { resize: false });
  box.__qgLoraCards?.clear();
}

function watchBox(box) {
  if (!box?.isSubgraphNode?.() || box.__qgLoraWatch) return;
  const abort = new AbortController();
  box.__qgLoraWatch = abort;
  watchedBoxes.add(box);
  const later = () => requestAnimationFrame(() => syncBoxCards(box));
  for (const type of ["widget-promoted", "widget-demoted", "input-added", "removing-input"]) {
    box.subgraph?.events?.addEventListener?.(type, later, { signal: abort.signal });
  }
  hookBox(box);
  later();
}

function unmountCard(state, { resize = true } = {}) {
  liveCards.delete(state);
  state.disposed = true;
  unwatchVueShell(state.node, state.box?.inputName ?? "rows");
  state.nameObserver?.disconnect();
  // 只关属于这张卡的弹窗：卸载一张卡（盒子收起了行、节点被删）不该顺手把
  // 另一张卡刚打开的信息卡/选择器一起关掉。
  closePopup(state);
  try {
    state.node.removeWidget?.(state.domWidget);
  } catch {
    state.domWidget?.onRemove?.();
  }
  if (resize) {
    state.node.setSize?.([state.node.size[0], state.node.computeSize?.()[1] ?? state.node.size[1]]);
    state.node.setDirtyCanvas?.(true, true);
  }
}

// ---------- 节点安装 ----------

// 行卡片，装在 LoRA 加载器上或装着它的盒子（box: { inputName, loader }）上。
// 返回它的状态。
function mountCard(node, { box = null, separatorWidget = null, onMissingWidget = null } = {}) {
  installStyles();
  const settings = loadSettings(LORA_SETTINGS_SCOPE, LORA_SETTINGS_SCHEMA);
  // 合并强度是硬默认：separate_strengths 是按节点的（schema 里 persist:false），
  // 所以存着的值只是它停止持久化之前留下的旧噪声——不能成为拆开一个新节点
  // 的理由。
  settings.separate_strengths = false;
  const panel = el("div", "qgtools-lora-panel");
  // 盒子卡片坐在盒子自己的槽下面：盒子的槽是子图有什么就有什么，没有空槽带
  // 可以爬进去。
  const reclaim = box ? 0 : BAND_RECLAIM;
  const state = {
    node, box, widget: null, owner: null, panel, rows: [], settings, renderedValue: null, reclaim,
    lockSignature: null, separatorWidget: null, onMissingWidget: null, domWidget: null, disposed: false,
    // 新建节点的尺寸要等锚点建好再定一次（见 settleHeight）：createNode 那
    // 一刻 24 个 strength 槽还没绑到各自的隐藏锚点 widget，computeSize 会把
    // 它们全算成普通槽（26 × 20 = 520），节点就被钉在 686 高。存档里记的
    // 节点高度（configure 时从 info.size 读），settleHeight 拿它当下限，用户
    // 自己拉过的高度不会被压回去。
    savedHeight: 0,
    // 吸收是一次异步动作（要等取列表的请求），这个标记挡住同一时刻的第二次进入。
    importing: false, parseError: null,
  };
  const source = rowsSource(state);
  if (!source.widget) return null;
  state.widget = source.widget;
  state.owner = source.owner;
  state.note = source.note;
  state.readOnly = Boolean(source.readOnly);
  if (box) hideWidget(source.widget);
  const firstRead = parseRowsDetailed(state.widget.value);
  state.rows = firstRead.rows;
  state.parseError = firstRead.error;
  state.renderedValue = state.widget.value;
  state.toggleSnapshot = snapshotEnabled(state.rows);
  installStackKeyboard(state);
  if (!box && node.properties && node.properties.qgLoraLinked === undefined) {
    node.properties.qgLoraLinked = true;
  }
  state.separatorWidget = separatorWidget;
  // 缺文件的表现跟着加载器的设置走。
  state.onMissingWidget = box ? box.loader?.widgets?.find((item) => item.name === "on_missing") : onMissingWidget;
  if (box && state.onMissingWidget) hideWidget(state.onMissingWidget);

  const domWidget = node.addDOMWidget(box ? `qg_lora_rows:${box.inputName}` : "qg_lora_rows", "qg_lora_rows", panel, {
    serialize: false,
    hideOnZoom: false,
    getMinHeight: () => panelHeight(state) + WIDGET_FRAME - reclaim,
  });
  keepDomWidgetWidthAuto(domWidget);
  // 也不进工作流存档：options.serialize 只是让它不进 prompt，存档里的值还
  // 是按位置回来的。
  domWidget.serialize = false;
  state.domWidget = domWidget;
  // 用 fillNodeHeight，不是钉死的 computeSize：面板加入布局的空余高度分配，
  // 节点被拉高时跟着长（加号按钮留在底边），下限带上 WIDGET_FRAME 保证元素
  // 盒子永远不会比行矮。最小宽度走同一个调用，节点缩不到行的固定宽控件悬出
  // 右边缘的地方。下限扣掉 reclaim，因为那些像素是从槽带里拿的、不是从下
  // 面的空间里。exactMinWidth：下限就是节点自己的宽度，不加上前端的 padding
  // （panel_layout.mjs），这样紧凑的栈真的能缩到那儿。
  fillNodeHeight(domWidget, {
    minWidth: () => panelMinWidth(state),
    minHeight: () => panelHeight(state) + WIDGET_FRAME - reclaim,
    minNodeSize: [PANEL_MIN_WIDTH, 160],
    exactMinWidth: true,
  });
  if (reclaim) {
    // 把面板往上爬进槽带。布局给这个 widget 分的 y 在最后一个输出槽下面，
    // 高度来自空余高度分配；这些 getter 让元素比分配的位置高 BAND_RECLAIM、
    // 也高出 BAND_RECLAIM（canvas 单位），缩放时偏移跟着缩放、面板底边仍
    // 然落在布局给它放的地方。写入落到背后的值上，布局自己的账永远看不见
    // 这个偏移。
    let assignedY = Number(domWidget.y) || 0;
    Object.defineProperty(domWidget, "y", {
      configurable: true,
      get: () => Math.max(14, assignedY - reclaim),
      set: (value) => { assignedY = Number(value) || 0; },
    });
    // 外壳高度仍来自布局（它的 computedHeight 喂给节点尺寸，不能撑大它，
    // 否则反馈死循环）；y 的钉法把整个盒子往上挪，底下短了 reclaim。面板
    // 比外壳多伸出正好这么多——内部 CSS 像素是变换前的 canvas 单位，任何
    // 缩放下都对。
    panel.style.height = `calc(100% + ${reclaim}px)`;
  }

  // Nodes 2.0：外壳只有下限，面板一长就把节点顶高。Vue 里槽行是独立几行
  // DOM、还带内边距，比经典版式多占几十像素，所以两手一起：先用节点高度给
  // 面板加上限（面板永远不超过节点给它的空间），再让 size 跟上外壳——最后
  // 剩下的是面板自己的 min-height 地板（列表至少要看得到几行），那点差额
  // 只有 4px，交给 size。
  const panelOf = () => state.domWidget?.element ?? panel;
  const syncPanelFit = () => {
    if (!pinPanelToNodeHeight(node, panelOf(), (state.vueFit ??= {}))) return;
    fitNodeToPanelHeight(node, panelOf(), state.vueFit);
  };
  watchVueShell(node, panelOf, syncPanelFit, box?.inputName ?? "rows");

  renderRows(state);
  refreshAvailable(state);
  placeWidgetSlots(node);
  // 锚点 widget 推迟到 configure 之后再建：加载存档时 widgets_values 还没
  // 恢复，此刻 addWidget 会让 V3 的按位恢复错位（实测 loras 被重置成 []）。
  setTimeout(() => {
    if (state.disposed) return;
    ensureStrengthAnchors(state);
    placeStrengthAnchors(state);
    // 槽已经绑到锚点，computeSize 这才算对（只有 model/clip 两个真槽）。
    settleHeight(state);
  }, 0);
  // 存档里的 size 要拿原值：configure 之后前端还会按错误的 computeSize 把
  // 节点撑高，等 onConfigure 再读就只能读到被撑过的值。
  const configureOf = node.configure;
  if (typeof configureOf === "function") {
    node.configure = function (info) {
      const saved = Number(info?.size?.[1]);
      if (Number.isFinite(saved) && saved > 40) state.savedHeight = saved;
      return configureOf.apply(this, arguments);
    };
  }
  const initialWidth = PANEL_MIN_WIDTH + 16;  // 面板内边距 + 边框
  node.setSize?.([
    Math.max(initialWidth, node.size?.[0] || initialWidth),
    node.computeSize?.()[1] || 220,
  ]);
  liveCards.add(state);
  ensureRedrawHook();

  // 工作流恢复和撤销可能在 onConfigure 之后才提交值。在那之后、下一帧可见
  // 之前从 widget 对一次账。
  const sync = () => {
    if (state.disposed) return;
    syncRows(state);
    // 行被滚动 / 节点被移动时，锚点要跟着行走，槽和连线才不偏离。
    placeStrengthAnchors(state);
  };
  chainCallback(node, "onConfigure", function () {
    queueMicrotask(() => { sync(); if (!state.disposed) refreshAvailable(state); });
    requestAnimationFrame(() => { sync(); if (!state.disposed) settleHeight(state); });
  });
  chainCallback(node, "onDrawForeground", sync);
  // 别的节点可能改写这些行（Workflow Note 的 Use it、Workflow Switches 的
  // 开关）。Nodes 2.0 不在画布上画它，所以跟着变化本身。
  chainCallback(node, "onWidgetChanged", function (name) {
    if (name === state.widget?.name || name === "loras") sync();
  });
  chainCallback(node, "onRemoved", () => {
    liveCards.delete(state);
    // 只关这张卡自己的弹窗。无条件 closePopup 会把别的节点刚打开的选择器或
    // 信息卡一起收掉——删掉 B 号节点，A 号节点上正看着的卡片不该消失。
    closePopup(state);
    // 节点没了，观察器（Vue 外壳、名字宽度）也得停：它们还会按老节点算尺寸。
    state.disposed = true;
    state.nameObserver?.disconnect();
    unwatchVueShell(node, box?.inputName ?? "rows");
  });
  // ComfyUI 的 R 刷新会重读节点定义；搭上去，文件搬家或回来了不用手动动
  // 节点就能重连。
  chainCallback(node, "refreshComboInNode", function () {
    if (!state.disposed) runReconnect(state, { quiet: true });
  });
  return state;
}

function installLoraNode(node) {
  const widget = node.widgets?.find((item) => item.name === "loras");
  if (!widget) return;
  hideWidget(widget);
  if (node.properties && node.properties.qgLoraLinked === undefined) {
    node.properties.qgLoraLinked = true;
  }
  const settings = loadSettings(LORA_SETTINGS_SCOPE, LORA_SETTINGS_SCHEMA);
  // 分隔符骑着一条隐藏的标准 widget，这样存读与 API 格式都看得到它；工作流
  // 恢复紧接着会覆盖这个种子。
  const separatorWidget = node.widgets?.find((item) => item.name === "trigger_separator");
  if (separatorWidget) {
    hideWidget(separatorWidget);
    separatorWidget.value = settings.separator;
  }
  // 缺文件策略同样安排：一条隐藏的标准 combo 带着 "skip" | "error" 走存读
  // 与 API 格式。
  const onMissingWidget = node.widgets?.find((item) => item.name === "on_missing");
  if (onMissingWidget) {
    hideWidget(onMissingWidget);
    onMissingWidget.value = settings.strict_missing ? "error" : "skip";
  }
  const state = mountCard(node, { separatorWidget, onMissingWidget });
  if (state) node.__qgLoraState = state;
}

app.registerExtension({
  name: "QG.LoraLoader",
  setup() {
    // 「滑条颜色」设置变了就丢缓存、重画已打开面板的强度条。
    installBarColorSync();
    watchEnteredBoxes();
    ensureRedrawHook();
  },
  beforeRegisterNodeDef(nodeType, nodeData) {
    if (nodeData?.name !== NODE_CLASS) return;
    // 行强度槽不画圆点（它们的 y 由锚点 widget 按行定位，见 placeStrengthAnchors）。
    const strengthNames = Array.from(
      { length: STRENGTH_SLOT_COUNT }, (_, index) => strengthSlotName(index));
    hideInputsInDef(nodeData, ["loras", "trigger_separator", "on_missing", ...strengthNames]);
    chainCallback(nodeType.prototype, "onNodeCreated", function () {
      installLoraNode(this);
    });
    chainCallback(nodeType.prototype, "onConfigure", function () {
      resetUnknownValues(this.widgets, RESET_UNKNOWN);
    });
  },
  // 盒子（子图节点）里的加载器的行一旦升上来，就在盒子上显示它。
  nodeCreated(node) {
    if (node?.isSubgraphNode?.()) watchBox(node);
  },
  loadedGraphNode(node) {
    if (node?.isSubgraphNode?.()) watchBox(node);
  },
});




