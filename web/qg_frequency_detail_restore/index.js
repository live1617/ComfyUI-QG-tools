/**
 * QG 高/低频细节恢复 —— 节点自绘卡片。
 *
 * 后端节点：nodes/qg_frequency_detail_restore.py（QG_FrequencyDetailRestore）。
 * 三个滑条（保留高频 / 擦除低频 / 遮罩模糊）收进一张卡片：
 * 每行一个数字框，按住左右拖改值、点一下直接输入、
 * 右侧上下箭头步进（Shift 细调），单位 px。标签也能拖。
 *
 * 原生 widget 全部保留（只隐藏渲染、不移除），存档、加载、撤销、
 * API 导出与 widget-to-input 连线照常工作。
 */
import { app } from "/scripts/app.js";
import { chainCallback, notifyQgChange, zhPair } from "../shared/index.mjs?v=202701011340";
import { hideWidget } from "../shared/widget_visibility.mjs?v=202701011340";
import { makeScrubInput } from "../shared/scrub_input.mjs?v=202701011340";
import { commitWidgetValue } from "../shared/widget_card_math.mjs?v=202701011340";
import { sizeFor } from "../shared/node_width.mjs?v=202701011340";

const NODE_TYPE = "QG_FrequencyDetailRestore";
const CUSTOM_WIDGET = "qg_frequency_detail_card";
const STYLE_ID = "qgtools-frequency-detail-css";
const MOUNT_TICKS = 36;
const MAX_RADIUS = 1023;
const SIZE = sizeFor(NODE_TYPE);

// 卡片 DOM 净高：3 行 × 28 + 2 个行距 6 + 上下内边距 16 = 112。
const CARD_H = 112;
// 标题 + 3 个输入槽 + 1 个输出槽的实测占用（与 QG_KeepDetail 同规格）。
const CHROME_H = 88;
// addDOMWidget 的 wrapper 内边距，报高度时留的余量（同 QG_KeepDetail）。
const HEIGHT_SLACK = 20;

const FONT = 'system-ui,-apple-system,"Segoe UI",Roboto,"Microsoft YaHei",sans-serif';

const FIELDS = [
    {
        name: "keep_high_freq",
        en: "Keep high",
        zh: "保留高频",
        titleEn: "High-frequency radius in pixels: detail finer than this comes back. Larger keeps more fine detail; 0 keeps none.",
        titleZh: "高频半径（像素）：比这个半径更细的细节会找回来。越大保留越多；0 不保留。",
    },
    {
        name: "erase_low_freq",
        en: "Erase low",
        zh: "擦除低频",
        titleEn: "Low-pass radius in pixels for the base: it is blurred by this first so its own texture is removed. 0 leaves the base as it is.",
        titleZh: "底图的低通半径（像素）：先按这个半径模糊底图、去掉它自己的纹理。0 表示底图原样。",
    },
    {
        name: "mask_blur",
        en: "Mask blur",
        zh: "遮罩模糊",
        titleEn: "Feather radius in pixels for the mask edge; only used when a mask is present.",
        titleZh: "遮罩边缘的羽化半径（像素），只在有遮罩时有效。",
    },
];

const CSS = `
.qgfd-root{box-sizing:border-box;display:flex;flex-direction:column;width:100%;height:100%;padding:0 6px 6px;font:12px/1.3 ${FONT};color:#c6cdd2;overflow:hidden}
.qgfd-root *{box-sizing:border-box}
.qgfd-card{display:flex;flex-direction:column;gap:6px;flex:1 1 auto;min-height:0;padding:8px;overflow:hidden;border:1px solid rgba(0,180,170,.22);border-radius:8px;background:rgba(0,0,0,.28)}
.qgfd-row{display:grid;grid-template-columns:minmax(56px,30%) 1fr;align-items:center;gap:8px;height:28px;flex:none}
.qgfd-label{color:#9fa7ad;font-size:11px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;user-select:none}
.qgfd-row .qgtools-scrub{width:100%;height:28px;border-color:transparent;border-radius:6px;background:#2d3134}
.qgfd-row .qgtools-scrub:focus-within{border-color:var(--qg-accent,#00b4aa)}
.qgfd-row .qgtools-scrub > .qgtools-scrub-input{font:600 12px/1 ${FONT};color:#f2f5f7}
.qgfd-row .qgtools-scrub > .qgtools-scrub-input:focus{color:#6fe0d6}
.qgfd-row .qgtools-scrub > .qgtools-scrub-unit{color:#8e979e;font:600 10px/1 ${FONT};letter-spacing:.08em}
.qgfd-row .qgtools-scrub > .qgtools-scrub-step{border-left-color:#3d4348}
`;

function ensureStyle() {
    if (document.getElementById(STYLE_ID)) return;
    const style = document.createElement("style");
    style.id = STYLE_ID;
    style.textContent = CSS;
    document.head.append(style);
}

function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
}

function widgetOf(node, name) {
    return node.widgets?.find((w) => w?.name === name) || null;
}

function numberOf(node, name, fallback) {
    const value = Number(widgetOf(node, name)?.value);
    return Number.isFinite(value) ? value : fallback;
}

/** 写回原生 widget：先走卡片家族的 commitWidgetValue，再决定要不要记撤销点。 */
function writeWidget(node, name, value, settle) {
    const widget = widgetOf(node, name);
    if (!widget) return;
    const next = Math.min(MAX_RADIUS, Math.max(0, Math.round(Number(value))));
    if (!Number.isFinite(next) || widget.value === next) return;
    commitWidgetValue(node, widget, next, globalThis.app?.canvas);
    node.graph?.setDirtyCanvas?.(true, true);
    if (settle) notifyQgChange();
}

/** 移除旧卡片 DOM widget（节点移出图后再加回时避免出现 name#1 重复卡片）。 */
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

function cardOptions() {
    return {
        serialize: false,
        hideOnZoom: false,
        getMinHeight: () => CARD_H + HEIGHT_SLACK,
        getMaxHeight: () => undefined,
        surfaces: { canvas: "shown", vueNode: "shown", panel: "never" },
    };
}

function attachDomWidget(node, root) {
    const widget = node.addDOMWidget(CUSTOM_WIDGET, "qg_frequency_detail", root, cardOptions());
    if (widget?.visibility?.surfaces) {
        widget.visibility.surfaces.canvas = "shown";
        widget.visibility.surfaces.panel = "never";
        widget.visibility.surfaces.vueNode = "shown";
    }
    if (widget) widget.serialize = false;
    return widget;
}

function mount(node) {
    ensureStyle();
    if (node.__qgFrequencyDetail) { node.__qgFrequencyDetail.sync(); return; }
    for (const field of FIELDS) hideWidget(widgetOf(node, field.name));

    const root = el("div", "qgfd-root");
    const card = el("div", "qgfd-card");
    const controls = new Map();
    for (const field of FIELDS) {
        const row = el("div", "qgfd-row");
        const label = el("span", "qgfd-label", zhPair(field.en, field.zh));
        label.title = zhPair(field.titleEn, field.titleZh);
        const control = makeScrubInput({
            value: numberOf(node, field.name, 0),
            min: 0,
            max: MAX_RADIUS,
            step: 1,
            decimals: 0,
            title: zhPair(field.titleEn, field.titleZh),
            unit: "px",
            onChange: (next) => writeWidget(node, field.name, next, false),
            onSettle: () => notifyQgChange(),
        });
        control.handle(label);
        controls.set(field.name, control);
        row.append(label, control.root);
        card.append(row);
    }
    root.append(card);

    const state = { node, root, controls, sync, destroy };
    node.__qgFrequencyDetail = state;

    function sync() {
        for (const [name, control] of controls) control.set(numberOf(node, name, 0));
    }

    for (const field of FIELDS) {
        const widget = widgetOf(node, field.name);
        if (widget) chainCallback(widget, "callback", () => node.__qgFrequencyDetail?.sync());
    }

    dropDomWidget(node);
    attachDomWidget(node, root);
    sync();

    // 卡片到位前短时兜底重挂：核心会在 onNodeCreated 之后重排 dom-widget。
    let ticks = 0;
    const sweep = () => {
        if (node.isAdded?.() === false || ++ticks > MOUNT_TICKS) return;
        if (!node.__qgFrequencyDetail) return;
        if (!root.isConnected && !node.widgets?.some((w) => w.name === CUSTOM_WIDGET)) {
            attachDomWidget(node, root);
        }
        requestAnimationFrame(sweep);
    };
    requestAnimationFrame(sweep);
    // 只抬不缩：旧存档里低于卡片地板的高度抬上来，用户拉高的保持原样。
    requestAnimationFrame(() => fitHeight(node));
    return state;

    function destroy() {
        root.remove();
        node.__qgFrequencyDetail = null;
        dropDomWidget(node);
    }
}

/** 卡片需要的总高：标题/插槽占用 + 卡片净高。 */
function floorHeight() {
    return CHROME_H + CARD_H;
}

function fitHeight(node) {
    if (!node.__qgFrequencyDetail) return;
    const floor = floorHeight();
    // 带 DOM 控件的节点创建时会被前端把宽度拨回默认 270（低于 minWidth）：
    // 这时按尺寸表补回默认宽；用户自己拖过的宽度（≥ minW）不动。
    let width = Number(node.size?.[0]) || 0;
    if (width < SIZE.minW) width = SIZE.w;
    const height = Math.max(Number(node.size?.[1]) || 0, floor);
    if (width === node.size?.[0] && height === node.size?.[1]) return;
    node.setSize?.([width, height]);
    node.setDirtyCanvas?.(true, true);
}

function bindNode(nodeType) {
    chainCallback(nodeType.prototype, "onNodeCreated", function () {
        mount(this);
    });
    chainCallback(nodeType.prototype, "onConfigure", function () {
        mount(this);
    });
    chainCallback(nodeType.prototype, "onAdded", function () {
        mount(this);
    });
    chainCallback(nodeType.prototype, "onRemoved", function () {
        this.__qgFrequencyDetail?.destroy();
    });
}

app.registerExtension({
    name: "QG.FrequencyDetailCard",
    beforeRegisterNodeDef(nodeType, nodeData) {
        if (nodeData?.name !== NODE_TYPE) return;
        bindNode(nodeType);
    },
});
