/**
 * QG 对齐图像 —— 卡片式参数面板。
 *
 * 后端节点：nodes/qg_align_image.py（QG_AlignImage）。
 * 视觉对齐截图：深色圆角底色框、模式分段（缩放 / 裁剪 / 扩边）、倍数微调行，
 * 以及只在对应模式下出现的锚点 / 填充 / 颜色行。
 *
 * 原生 widget 全部保留（只隐藏渲染、不移除），存档、撤销、API 导出与
 * widget-to-input 链接保持原样；模式切换时节点高度随实际行数收紧或增高。
 */
import { app } from "/scripts/app.js";
import { chainCallback, notifyQgChange, zhPair } from "../shared/index.mjs?v=202701011340";
import { hideWidget } from "../shared/widget_visibility.mjs?v=202701011340";

const NODE_TYPE = "QG_AlignImage";
const STYLE_ID = "qgtools-align-image-css";
const CUSTOM_WIDGET = "qg_align_image_card";

const FONT = 'system-ui,-apple-system,"Segoe UI",Roboto,"Microsoft YaHei",sans-serif';
const CSS = `
.qgai-root{box-sizing:border-box;width:100%;height:100%;padding:0 6px 6px;font:12px/1.3 ${FONT};color:#c6cdd2;overflow:hidden}
.qgai-root *{box-sizing:border-box}
.qgai-card{display:flex;flex-direction:column;gap:6px;padding:8px;border:1px solid rgba(0,180,170,.22);border-radius:8px;background:rgba(0,0,0,.28)}
.qgai-row{display:grid;grid-template-columns:minmax(48px,26%) 1fr;align-items:center;gap:8px;height:30px;flex:none}
.qgai-row.hidden{display:none}
.qgai-row.linked{opacity:.5}
.qgai-row.linked .qgai-control{pointer-events:none}
.qgai-label{color:#c2c9cd;font-size:12px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;user-select:none}
.qgai-control{display:flex;align-items:center;width:100%;height:30px;min-width:0}
.qgai-seg{display:grid;grid-auto-flow:column;grid-auto-columns:1fr;gap:2px;width:100%;height:30px;padding:2px;border-radius:6px;background:#2d3134}
.qgai-seg button{align-self:stretch;height:100%;min-width:0;border:none;border-radius:4px;background:transparent;color:#b8c0c6;cursor:pointer;font:600 12px/1 ${FONT};white-space:nowrap;overflow:hidden;text-overflow:ellipsis;padding:0 4px}
.qgai-seg button:hover{color:#fff}
.qgai-seg button.on{background:var(--qg-accent,#00b4aa);color:var(--qg-on-accent,#06211f);font-weight:700;box-shadow:inset 0 0 0 1px color-mix(in srgb, var(--qg-accent,#00b4aa) 72%, #000)}
.qgai-field{display:flex;align-items:center;width:100%;height:30px;padding:0 6px 0 8px;border-radius:6px;background:#2d3134}
.qgai-input{flex:1 1 0;min-width:0;width:100%;border:none;background:transparent;color:#f2f5f7;font:600 12px/1 ${FONT};text-align:center;outline:none;font-variant-numeric:tabular-nums}
.qgai-input:focus{color:var(--qg-accent,#00b4aa)}
.qgai-steps{flex:none;display:flex;flex-direction:column;gap:0;margin-left:2px;border-radius:4px;overflow:hidden;background:#3a4045}
.qgai-step{width:12px;height:14px;padding:0;border:none;border-radius:0;background:transparent;color:#c2c9cd;cursor:pointer;font:7px/1 ${FONT};display:grid;place-items:center}
.qgai-step:hover{background:#4b5259;color:#fff}
.qgai-select{width:100%;height:30px;padding:0 24px 0 8px;border:1px solid #3a4045;border-radius:6px;background:#2d3134 url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='10' height='6' viewBox='0 0 10 6'%3E%3Cpath d='M1 1l4 4 4-4' fill='none' stroke='%23a6aeb5' stroke-width='1.5'/%3E%3C/svg%3E") no-repeat right 8px center;color:#f2f5f7;font:600 12px/1 ${FONT};appearance:none;-webkit-appearance:none;cursor:pointer;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.qgai-select:focus{outline:none;border-color:var(--qg-accent,#00b4aa)}
.qgai-color{width:100%;height:30px;padding:0 6px;border:1px solid #3a4045;border-radius:6px;background:#2d3134;color:#f2f5f7;font:600 12px/1 ${FONT};display:flex;align-items:center;gap:6px}
.qgai-swatch{width:20px;height:20px;flex:none;padding:0;border:1px solid #4a5157;border-radius:4px;background:#000;cursor:pointer}
.qgai-swatch::-webkit-color-swatch-wrapper{padding:1px}
.qgai-swatch::-webkit-color-swatch{border:none;border-radius:3px}
.qgai-hex{flex:1 1 0;min-width:0;border:none;background:transparent;color:#f2f5f7;font:600 12px/1 ${FONT};outline:none}
`;

function ensureStyle() {
    if (document.getElementById(STYLE_ID)) return;
    const el = document.createElement("style");
    el.id = STYLE_ID;
    el.textContent = CSS;
    document.head.append(el);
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

function setWidget(node, name, value) {
    const widget = widgetOf(node, name);
    if (!widget || widget.value === value) return;
    node.graph?.beforeChange?.();
    widget.value = value;
    widget.callback?.(value);
    node.graph?.afterChange?.();
    notifyQgChange();
    node.__qgAlignImage?.sync();
    node.setDirtyCanvas?.(true, false);
}

function strOf(node, name, fallback) {
    const value = widgetOf(node, name)?.value;
    return value === undefined || value === null ? fallback : String(value);
}

function numOf(node, name, fallback) {
    const value = Number(widgetOf(node, name)?.value);
    return Number.isFinite(value) ? value : fallback;
}

function linkedNames(node) {
    const out = new Set();
    for (const input of node.inputs || []) {
        if (input?.link == null) continue;
        if (input.widget) out.add(input.widget.name);
        else if (input.name && widgetOf(node, input.name)) out.add(input.name);
    }
    return out;
}

const CHROME_H = 96;     // 标题栏 + 3 行输出槽 + 卡片上方间距（实测）

/** 卡片内容净高：每行 30px + 行距 6px + 内边距 16px。 */
function cardHeight(node) {
    const mode = strOf(node, "mode", "resize");
    let rows = 2;
    if (mode === "crop") rows = 3;
    else if (mode === "pad") {
        rows = 3 + (strOf(node, "pad_fill", "replicate") === "color" ? 1 : 0);
    }
    return Math.ceil(16 + rows * 30 + (rows - 1) * 6);
}

function floorHeight(node) {
    return Math.round(CHROME_H + cardHeight(node) + 6);
}

function syncHeight(node, force) {
    const state = node.__qgAlignImage;
    if (!state) return;
    const floor = floorHeight(node);
    const width = node.size?.[0] || 320;
    const current = Number(node.size?.[1]) || 0;
    const last = Number(state.lastFloor) || 0;
    if (current < floor) node.setSize?.([width, floor]);
    else if (force || (last > 0 && current <= last + 14 && Math.abs(current - floor) > 4)) {
        // 首次挂载收紧到实测内容高度；贴着内容时随模式切换增减，不乱动用户手动拉高的节点。
        node.setSize?.([width, floor]);
    }
    state.lastFloor = floor;
    node.setDirtyCanvas?.(true, true);
}

function makeSegRow(node, name, labelEn, labelZh, options) {
    const row = el("div", "qgai-row");
    row.append(el("span", "qgai-label", zhPair(labelEn, labelZh)));
    const seg = el("div", "qgai-control qgai-seg");
    const buttons = new Map();
    for (const [value, textEn, textZh] of options) {
        const btn = el("button", "", zhPair(textEn, textZh));
        btn.type = "button";
        btn.title = String(value);
        btn.addEventListener("click", (e) => {
            e.stopPropagation();
            setWidget(node, name, value);
        });
        seg.append(btn);
        buttons.set(value, btn);
    }
    row.append(seg);
    return { row, sync: () => {
        const value = strOf(node, name, options[0][0]);
        for (const [key, btn] of buttons) btn.classList.toggle("on", key === value);
    } };
}

function makeNumberRow(node, name, labelEn, labelZh, step, min, max) {
    const row = el("div", "qgai-row");
    row.append(el("span", "qgai-label", zhPair(labelEn, labelZh)));
    const field = el("div", "qgai-control qgai-field");
    const input = el("input", "qgai-input");
    input.type = "text";
    input.spellcheck = false;
    const steps = el("div", "qgai-steps");
    const up = el("button", "qgai-step", "▲");
    const down = el("button", "qgai-step", "▼");
    up.type = "button";
    down.type = "button";
    const commit = (value) => {
        const clamped = Math.min(max, Math.max(min, Math.round(value / step) * step));
        setWidget(node, name, clamped);
        input.value = String(numOf(node, name, clamped));
    };
    input.addEventListener("change", () => {
        const value = Number(input.value);
        if (Number.isFinite(value)) commit(value);
        else input.value = String(numOf(node, name, 16));
    });
    input.addEventListener("keydown", (e) => {
        if (e.key === "Enter") input.blur();
        else if (e.key === "ArrowUp") { e.preventDefault(); commit(numOf(node, name, 16) + step); }
        else if (e.key === "ArrowDown") { e.preventDefault(); commit(numOf(node, name, 16) - step); }
    });
    input.addEventListener("pointerdown", (e) => e.stopPropagation());
    up.addEventListener("click", (e) => { e.stopPropagation(); commit(numOf(node, name, 16) + step); });
    down.addEventListener("click", (e) => { e.stopPropagation(); commit(numOf(node, name, 16) - step); });
    steps.append(up, down);
    field.append(input, steps);
    row.append(field);
    return { row, sync: () => { input.value = String(numOf(node, name, 16)); } };
}

function makeSelectRow(node, name, labelEn, labelZh, labels) {
    const row = el("div", "qgai-row");
    row.append(el("span", "qgai-label", zhPair(labelEn, labelZh)));
    const select = el("select", "qgai-control qgai-select");
    for (const [value, textEn, textZh] of labels) {
        const opt = el("option", "", zhPair(textEn, textZh));
        opt.value = value;
        select.append(opt);
    }
    select.addEventListener("change", (e) => {
        e.stopPropagation();
        setWidget(node, name, select.value);
    });
    select.addEventListener("pointerdown", (e) => e.stopPropagation());
    row.append(select);
    return { row, sync: () => { select.value = strOf(node, name, labels[0][0]); } };
}

function makeColorRow(node, name, labelEn, labelZh) {
    const row = el("div", "qgai-row");
    row.append(el("span", "qgai-label", zhPair(labelEn, labelZh)));
    const field = el("div", "qgai-control qgai-color");
    const swatch = el("input", "qgai-swatch");
    swatch.type = "color";
    const hex = el("input", "qgai-hex");
    hex.type = "text";
    hex.spellcheck = false;
    // 后端 pad_color 支持 #HEX、R,G,B 与 CSS 颜色名，输入框如实写入，
    // 由后端统一解析（非法值在后端回退中灰并提示），避免静默忽略用户输入。
    const commit = (value) => {
        const text = typeof value === "string" ? value.trim() : "";
        if (text) setWidget(node, name, text);
    };
    swatch.addEventListener("input", () => commit(swatch.value));
    swatch.addEventListener("pointerdown", (e) => e.stopPropagation());
    hex.addEventListener("change", () => commit(hex.value));
    hex.addEventListener("pointerdown", (e) => e.stopPropagation());
    field.append(swatch, hex);
    row.append(field);
    return { row, sync: () => {
        const value = strOf(node, name, "#000000");
        hex.value = value;
        if (/^#[0-9a-fA-F]{6}$/.test(value)) swatch.value = value;
    } };
}

const POSITIONS = [
    ["center", "center", "居中"],
    ["top", "top", "上"],
    ["bottom", "bottom", "下"],
    ["left", "left", "左"],
    ["right", "right", "右"],
];

function mount(node) {
    ensureStyle();
    if (node.__qgAlignImage) {
        node.__qgAlignImage.sync();
        return;
    }
    const names = ["multiple", "mode", "crop_position", "pad_position", "pad_fill", "pad_color"];
    for (const name of names) hideWidget(widgetOf(node, name));

    const root = el("div", "qgai-root");
    const card = el("div", "qgai-card");
    const modeRow = makeSegRow(node, "mode", "Mode", "模式", [
        ["resize", "Resize", "缩放"],
        ["crop", "Crop", "裁剪"],
        ["pad", "Pad", "扩边"],
    ]);
    const multipleRow = makeNumberRow(node, "multiple", "Multiple", "倍数", 1, 1, 1024);
    const cropAnchorRow = makeSelectRow(node, "crop_position", "Anchor", "锚点", POSITIONS);
    const padAnchorRow = makeSelectRow(node, "pad_position", "Anchor", "锚点", POSITIONS);
    const fillRow = makeSegRow(node, "pad_fill", "Pad fill", "填充", [
        ["replicate", "Edge", "边缘"],
        ["color", "Color", "纯色"],
    ]);
    const colorRow = makeColorRow(node, "pad_color", "Pad color", "颜色");
    card.append(
        modeRow.row, multipleRow.row,
        cropAnchorRow.row, padAnchorRow.row, fillRow.row, colorRow.row,
    );
    root.append(card);

    const sync = (force) => {
        const mode = strOf(node, "mode", "resize");
        const fill = strOf(node, "pad_fill", "replicate");
        const linked = linkedNames(node);
        modeRow.row.classList.toggle("linked", linked.has("mode"));
        multipleRow.row.classList.toggle("linked", linked.has("multiple"));
        cropAnchorRow.row.classList.toggle("linked", linked.has("crop_position"));
        padAnchorRow.row.classList.toggle("linked", linked.has("pad_position"));
        fillRow.row.classList.toggle("linked", linked.has("pad_fill"));
        colorRow.row.classList.toggle("linked", linked.has("pad_color"));
        cropAnchorRow.row.classList.toggle("hidden", mode !== "crop");
        padAnchorRow.row.classList.toggle("hidden", mode !== "pad");
        fillRow.row.classList.toggle("hidden", mode !== "pad");
        colorRow.row.classList.toggle("hidden", mode !== "pad" || fill !== "color");
        modeRow.sync();
        multipleRow.sync();
        cropAnchorRow.sync();
        padAnchorRow.sync();
        fillRow.sync();
        colorRow.sync();
        syncHeight(node, force);
    };

    dropDomWidget(node);
    const widget = node.addDOMWidget(CUSTOM_WIDGET, "qg_align_image", root, {
        serialize: false,
        hideOnZoom: false,
        getMinHeight: () => cardHeight(node) + 28,
        getMaxHeight: () => undefined,
        surfaces: { canvas: "shown", vueNode: "shown", panel: "never" },
    });
    if (widget?.visibility?.surfaces) {
        widget.visibility.surfaces.canvas = "shown";
        widget.visibility.surfaces.panel = "never";
        widget.visibility.surfaces.vueNode = "shown";
    }
    widget.serialize = false;

    const state = { node, root, widget, sync, lastFloor: 0 };
    node.__qgAlignImage = state;
    sync(true);

    // 卡片到位前短时兜底重挂：核心会在 onNodeCreated 之后重排 dom-widget
    let ticks = 0;
    const sweep = () => {
        if (node.isAdded?.() === false || ++ticks > 36) return;
        if (!node.__qgAlignImage) return;
        if (!root.isConnected && !node.widgets?.some((w) => w.name === CUSTOM_WIDGET)) {
            const fallback = node.addDOMWidget?.(CUSTOM_WIDGET, "qg_align_image", root, {
                serialize: false, hideOnZoom: false,
                surfaces: { canvas: "shown", vueNode: "shown", panel: "never" },
            });
            if (fallback) fallback.serialize = false;
        }
        requestAnimationFrame(sweep);
    };
    requestAnimationFrame(sweep);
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

function bindNode(nodeType) {
    chainCallback(nodeType.prototype, "onNodeCreated", function () { mount(this); });
    chainCallback(nodeType.prototype, "onConfigure", function () { mount(this); });
    chainCallback(nodeType.prototype, "onAdded", function () { mount(this); });
    chainCallback(nodeType.prototype, "onConnectionsChange", function () {
        this.__qgAlignImage?.sync();
    });
    chainCallback(nodeType.prototype, "onResize", function () {
        // 交互拖到低于内容净高时钳回下限，避免卡片被裁切
        syncHeight(this);
    });
    chainCallback(nodeType.prototype, "onRemoved", function () {
        this.__qgAlignImage?.root?.remove?.();
        this.__qgAlignImage = null;
        dropDomWidget(this);
    });
}

app.registerExtension({
    name: "QG.AlignImageCard",
    beforeRegisterNodeDef(nodeType, nodeData) {
        if (nodeData?.name !== NODE_TYPE) return;
        bindNode(nodeType);
    },
});
