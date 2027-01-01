/**
 * QG 保留细节 —— 卡片式参数面板与节点内预览。
 *
 * 后端节点：nodes/qg_keep_detail.py（QG_KeepDetail）。
 * 视觉对齐「工作流开关」：半透明卡片外框（跟随 QG 配色）、控件 #2d3134、
 * 细节大小/强度微调行、「仅明暗 / 颜色 + 明暗」分段、常显的「保护边缘」开关，
 * 底栏「适应 | 100%」与「预览」开关（默认关闭），以及节点内结果预览舞台。
 *
 * 原生 widget 全部保留（只隐藏渲染、不移除），存档、撤销、API 导出与
 * widget-to-input 链接保持原样；实时预览用本目录 live_detail.mjs 在浏览器
 * 重算与 nodes/_qg_detail_helpers.py 等价的算法。
 */
import { app } from "/scripts/app.js";
import { chainCallback, notifyQgChange, zhPair } from "../shared/index.mjs?v=202701011340";
import { hideWidget, suppressCoreImagePreview } from "../shared/widget_visibility.mjs?v=202701011340";
import {
    drawImage, imageElementToImage, keepDetail, resizeImage,
} from "./live_detail.mjs?v=202701011340";

const NODE_TYPE = "QG_KeepDetail";
const STYLE_ID = "qgtools-keep-detail-css";
const CUSTOM_WIDGET = "qg_keep_detail_card";
const VIEW_PROPERTY = "qg_keep_detail_view";
const PREVIEW_HEIGHT_PROPERTY = "qg_keep_detail_height";
const MOUNT_TICKS = 36;
const LIVE_MAX_SIDE = 512;

// 卡片/底栏/舞台的实测净高：关闭预览时按内容收紧节点，并限制最小高度，避免控件被裁切。
const CARD_H_OPEN = 138;
const BAR_H = 22;
const CARD_GAP = 6;      // 卡片与底栏间距 6（卡片自身已含 6px 下内边距）
const STAGE_MIN_H = 80;
const STAGE_GAP = 6;
const HEIGHT_SLACK = 20; // Nodes 2.0 的 computeSize 与 DOM 净高差

const FONT = 'system-ui,-apple-system,"Segoe UI",Roboto,"Microsoft YaHei",sans-serif';
const CSS = `
.qgkd-root{box-sizing:border-box;display:flex;flex-direction:column;gap:6px;width:100%;height:100%;padding:0 6px 6px;font:12px/1.3 ${FONT};color:#c6cdd2;overflow:hidden}
.qgkd-root *{box-sizing:border-box}
.qgkd-card{display:flex;flex-direction:column;gap:6px;flex:none;padding:8px;border:1px solid rgba(0,180,170,.22);border-radius:8px;background:rgba(0,0,0,.28)}
.qgkd-row{display:grid;grid-template-columns:minmax(56px,30%) 1fr;align-items:center;gap:8px;height:28px;flex:none}
.qgkd-row.hidden{display:none}
.qgkd-label{color:#9fa7ad;font-size:11px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;user-select:none}
.qgkd-field{display:flex;align-items:center;width:100%;height:28px;padding:0 7px;border:1px solid transparent;border-radius:6px;background:#2d3134}
.qgkd-input{flex:1 1 0;min-width:0;width:100%;border:none;background:transparent;color:#f2f5f7;font:600 12px/1 ${FONT};text-align:center;outline:none;font-variant-numeric:tabular-nums}
.qgkd-input:focus{color:#6fe0d6}
.qgkd-suffix{flex:none;color:#8e979e;font:600 10px/1 ${FONT};letter-spacing:.08em;user-select:none}
.qgkd-steps{flex:none;display:flex;flex-direction:column;gap:1px;margin-left:2px}
.qgkd-step{width:12px;height:12px;padding:0;border:none;border-radius:2px;background:transparent;color:#98a0a7;cursor:pointer;font:8px/1 ${FONT};display:grid;place-items:center}
.qgkd-step:hover{background:#3d4247;color:#fff}
.qgkd-seg{display:grid;grid-template-columns:1fr 1fr;width:100%;height:28px;padding:2px;border-radius:6px;background:#2d3134;gap:2px}
.qgkd-seg button{min-width:0;border:none;border-radius:4px;background:transparent;color:#9ba2aa;cursor:pointer;font:600 11px/1 ${FONT};white-space:nowrap;overflow:hidden;text-overflow:ellipsis;padding:0 4px}
.qgkd-seg button:hover{color:#e6ecef}
.qgkd-seg button.on{background:#454b50;color:#f2f5f7}
.qgkd-toggle{display:grid;grid-template-columns:1fr 1fr;width:100%;height:28px;padding:2px;border-radius:6px;background:#2d3134;gap:2px}
.qgkd-toggle button{border:none;border-radius:4px;background:transparent;color:#9ba2aa;cursor:pointer;font:600 11px/1 ${FONT}}
.qgkd-toggle button.on{background:var(--qg-accent,#00b4aa);color:var(--qg-on-accent,#08211f);font-weight:700}
.qgkd-bar{display:flex;align-items:center;gap:8px;height:26px;flex:none;padding:0 2px}
.qgkd-view{display:flex;flex:none;gap:0;padding:2px;border-radius:5px;background:#2d3134}
.qgkd-view button{border:none;border-radius:3px;background:transparent;color:#9ba2aa;cursor:pointer;font:600 10px/1 ${FONT};padding:0 8px;height:20px}
.qgkd-view button.on{background:var(--qg-accent,#00b4aa);color:var(--qg-on-accent,#08211f)}
.qgkd-preview{margin-left:auto;display:flex;align-items:center;gap:6px;color:#b4bcc2;font-size:11px;user-select:none;cursor:pointer}
.qgkd-preview-pill{width:30px;height:16px;padding:2px;border-radius:999px;background:#454b50;display:flex;align-items:center;transition:background .12s}
.qgkd-preview-pill::after{content:"";width:12px;height:12px;border-radius:50%;background:#e6ecef;transition:transform .12s}
.qgkd-preview.on .qgkd-preview-pill{background:var(--qg-accent,#00b4aa)}
.qgkd-preview.on .qgkd-preview-pill::after{transform:translateX(14px);background:var(--qg-on-accent,#08211f)}
.qgkd-stage{position:relative;flex:1 1 auto;min-height:80px;width:100%;overflow:hidden;border:1px solid #2b3238;border-radius:6px;background:#171b1e;display:flex;align-items:center;justify-content:center}
.qgkd-root.preview-off .qgkd-stage{display:none}
.qgkd-stage img{display:none;position:absolute;max-width:none;max-height:none;user-select:none;-webkit-user-drag:none}
.qgkd-stage.fit.has-image img{display:block;max-width:100%;max-height:100%;width:auto;height:auto;object-fit:contain;position:static}
.qgkd-stage.full{overflow:hidden;cursor:grab;touch-action:none}
.qgkd-stage.full.has-image img{display:block;position:absolute;left:0;top:0;transform-origin:0 0}
.qgkd-stage.full.panning{cursor:grabbing}
.qgkd-stage canvas{display:none;position:absolute;inset:0;margin:auto;max-width:100%;max-height:100%;pointer-events:none}
.qgkd-stage.live-on canvas{display:block}
.qgkd-stage.live-on img{display:none!important}
.qgkd-hint{display:block;color:#7d868e;font:11px/1.4 ${FONT};text-align:center;padding:8px;pointer-events:none}
.qgkd-stage.has-image .qgkd-hint,.qgkd-stage.live-on .qgkd-hint{display:none}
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
    if (!widget) return;
    if (widget.value === value) return;
    node.graph?.beforeChange?.();
    widget.value = value;
    widget.callback?.(value);
    node.graph?.afterChange?.();
    notifyQgChange();
    node.__qgKeepDetail?.sync();
    node.setDirtyCanvas?.(true, false);
}

function numOf(node, name, fallback) {
    const value = Number(widgetOf(node, name)?.value);
    return Number.isFinite(value) ? value : fallback;
}

function boolOf(node, name, fallback) {
    const value = widgetOf(node, name)?.value;
    return value === undefined ? fallback : Boolean(value);
}

function signature(node) {
    return [numOf(node, "detail_size", 4), numOf(node, "strength", 1),
        boolOf(node, "color_detail", false), boolOf(node, "edge_safe", true)].join("|");
}

function loadImage(url) {
    return new Promise((resolve) => {
        if (!url) { resolve(null); return; }
        const img = new Image();
        img.crossOrigin = "anonymous";
        img.onload = () => resolve(img);
        img.onerror = () => resolve(null);
        img.src = url;
    });
}

function viewUrl(entry) {
    if (!entry || typeof entry !== "object") return "";
    const filename = encodeURIComponent(entry.filename || "");
    const subfolder = encodeURIComponent(entry.subfolder || "");
    const type = encodeURIComponent(entry.type || "temp");
    return `/view?filename=${filename}&subfolder=${subfolder}&type=${type}`;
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

function mount(node) {
    ensureStyle();
    if (node.__qgKeepDetail) { node.__qgKeepDetail.sync(); return; }
    for (const name of ["detail_size", "strength", "color_detail", "edge_safe", "preview"]) {
        hideWidget(widgetOf(node, name));
    }
    suppressCoreImagePreview(node);

    const root = el("div", "qgkd-root");
    const card = el("div", "qgkd-card");
    const stage = el("div", "qgkd-stage fit");
    const resultImg = el("img");
    const liveCanvas = el("canvas");
    const hint = el("div", "qgkd-hint", zhPair("Run once to see the result.", "运行一次后显示结果。"));
    stage.append(resultImg, liveCanvas, hint);

    // 细节大小 / 强度：居中数字 + 上下微调箭头 + 单位
    const makeNumericRow = (name, labelZh, labelEn, step, min, max, decimals, suffix) => {
        const row = el("div", "qgkd-row");
        row.append(el("span", "qgkd-label", zhPair(labelEn, labelZh)));
        const field = el("div", "qgkd-field");
        const input = el("input", "qgkd-input");
        input.type = "text";
        input.spellcheck = false;
        field.append(input);
        if (suffix) field.append(el("span", "qgkd-suffix", suffix));
        const steps = el("div", "qgkd-steps");
        const up = el("button", "qgkd-step", "▲");
        const down = el("button", "qgkd-step", "▼");
        up.type = "button";
        down.type = "button";
        const commit = (value) => {
            const clamped = Math.min(max, Math.max(min, Math.round(value / step) * step));
            setWidget(node, name, Number(clamped.toFixed(decimals)));
            input.value = clamped.toFixed(decimals);
        };
        input.addEventListener("change", () => {
            const value = Number(input.value);
            if (Number.isFinite(value)) commit(value);
            else input.value = numOf(node, name, min).toFixed(decimals);
        });
        input.addEventListener("pointerdown", (e) => e.stopPropagation());
        up.addEventListener("click", (e) => { e.stopPropagation(); commit(numOf(node, name, min) + step); });
        down.addEventListener("click", (e) => { e.stopPropagation(); commit(numOf(node, name, min) - step); });
        steps.append(up, down);
        field.append(steps);
        row.append(field);
        card.append(row);
        return () => { input.value = numOf(node, name, min).toFixed(decimals); };
    };
    const syncSize = makeNumericRow("detail_size", "细节大小", "Detail size", 0.5, 1, 64, 1, "PX");
    const syncStrength = makeNumericRow("strength", "强度", "Strength", 0.01, 0, 2, 2, "");

    // 细节：仅明暗 / 颜色 + 明暗
    const detailRow = el("div", "qgkd-row");
    detailRow.append(el("span", "qgkd-label", zhPair("Detail", "细节")));
    const detailSeg = el("div", "qgkd-seg");
    const btnLight = el("button", "", zhPair("light only", "仅明暗"));
    const btnColor = el("button", "", zhPair("color + light", "颜色 + 明暗"));
    btnLight.type = "button";
    btnColor.type = "button";
    btnLight.addEventListener("click", (e) => { e.stopPropagation(); setWidget(node, "color_detail", false); });
    btnColor.addEventListener("click", (e) => { e.stopPropagation(); setWidget(node, "color_detail", true); });
    detailSeg.append(btnLight, btnColor);
    detailRow.append(detailSeg);
    card.append(detailRow);

    // 保护边缘常显（不再有「更多」折叠）
    const edgeRow = el("div", "qgkd-row");
    edgeRow.append(el("span", "qgkd-label", zhPair("Edge safe", "保护边缘")));
    const edgeToggle = el("div", "qgkd-toggle");
    const btnOff = el("button", "", zhPair("Off", "关"));
    const btnOn = el("button", "", zhPair("On", "开"));
    btnOff.type = "button";
    btnOn.type = "button";
    btnOff.addEventListener("click", (e) => { e.stopPropagation(); setWidget(node, "edge_safe", false); });
    btnOn.addEventListener("click", (e) => { e.stopPropagation(); setWidget(node, "edge_safe", true); });
    edgeToggle.append(btnOff, btnOn);
    edgeRow.append(edgeToggle);
    card.append(edgeRow);

    // 底栏：适应 | 100% + 预览开关
    const bar = el("div", "qgkd-bar");
    const viewSeg = el("div", "qgkd-view");
    const btnFit = el("button", "", zhPair("Fit", "适应"));
    const btnFull = el("button", "", "100%");
    btnFit.type = "button";
    btnFull.type = "button";
    btnFit.addEventListener("click", (e) => { e.stopPropagation(); setView(node, "fit"); sync(); });
    btnFull.addEventListener("click", (e) => { e.stopPropagation(); setView(node, "full"); sync(); });
    viewSeg.append(btnFit, btnFull);
    const preview = el("div", "qgkd-preview");
    preview.append(el("span", "", zhPair("Preview", "预览")), el("span", "qgkd-preview-pill"));
    preview.addEventListener("click", (e) => {
        e.stopPropagation();
        setWidget(node, "preview", !boolOf(node, "preview", false));
        sync();
    });
    bar.append(viewSeg, preview);
    root.append(card, bar, stage);

    // 100% 模式拖动平移
    const pan = { active: false, x: 0, y: 0, ox: 0, oy: 0 };
    stage.addEventListener("pointerdown", (e) => {
        if (getView(node) !== "full" || !resultImg.src || stage.classList.contains("live-on")) return;
        e.stopPropagation();
        pan.active = true;
        pan.x = e.clientX;
        pan.y = e.clientY;
        pan.ox = getPanState(node).x;
        pan.oy = getPanState(node).y;
        stage.classList.add("panning");
        stage.setPointerCapture?.(e.pointerId);
    });
    stage.addEventListener("pointermove", (e) => {
        if (!pan.active) return;
        e.stopPropagation();
        const s = getPanState(node);
        s.x = pan.ox + (e.clientX - pan.x);
        s.y = pan.oy + (e.clientY - pan.y);
        applyPan(node);
    });
    const endPan = () => { pan.active = false; stage.classList.remove("panning"); };
    stage.addEventListener("pointerup", endPan);
    stage.addEventListener("pointercancel", endPan);

    const previewWidget = widgetOf(node, "preview");
    if (previewWidget) {
        chainCallback(previewWidget, "callback", () => {
            syncPreviewHeight(node, boolOf(node, "preview", false) ? "preview-on" : "preview-off");
        });
    }

    dropDomWidget(node);
    const widget = node.addDOMWidget(CUSTOM_WIDGET, "qg_keep_detail", root, {
        serialize: false,
        hideOnZoom: false,
        getMinHeight: () => contentHeight(node) + HEIGHT_SLACK,
        getMaxHeight: () => undefined,
        surfaces: { canvas: "shown", vueNode: "shown", panel: "never" },
    });
    if (widget?.visibility?.surfaces) {
        widget.visibility.surfaces.canvas = "shown";
        widget.visibility.surfaces.panel = "never";
        widget.visibility.surfaces.vueNode = "shown";
    }
    widget.serialize = false;

    const state = {
        node, root, stage, resultImg, liveCanvas, widget,
        resultUrl: "", liveUrls: {}, livePixels: {}, runSig: "", liveTimer: null,
        sync, onExecuted, destroy,
    };
    node.__qgKeepDetail = state;

    function sync() {
        syncSize();
        syncStrength();
        const color = boolOf(node, "color_detail", false);
        btnLight.classList.toggle("on", !color);
        btnColor.classList.toggle("on", color);
        const edge = boolOf(node, "edge_safe", true);
        btnOff.classList.toggle("on", !edge);
        btnOn.classList.toggle("on", edge);
        const previewOn = boolOf(node, "preview", false);
        preview.classList.toggle("on", previewOn);
        root.classList.toggle("preview-off", !previewOn);
        const view = getView(node);
        btnFit.classList.toggle("on", view === "fit");
        btnFull.classList.toggle("on", view === "full");
        stage.classList.toggle("fit", view === "fit");
        stage.classList.toggle("full", view === "full");
        stage.classList.toggle("has-image", Boolean(resultImg.getAttribute("src")));
        if (view === "full") applyPan(node);
        else resultImg.style.transform = "";
        updateStage();
    }

    function updateStage() {
        const sig = signature(node);
        const canLive = boolOf(node, "preview", false)
            && getView(node) === "fit"
            && state.livePixels.image && state.livePixels.detail_from
            && sig !== state.runSig;
        stage.classList.toggle("live-on", Boolean(canLive));
        if (canLive) {
            clearTimeout(state.liveTimer);
            state.liveTimer = setTimeout(() => drawLive(state), 80);
        }
    }

    function onExecuted(message) {
        const images = message?.images || [];
        const first = images[0];
        if (first) {
            state.resultUrl = viewUrl(first);
            resultImg.src = state.resultUrl;
            state.runSig = signature(node);
            stage.classList.remove("live-on");
        }
        const live = message?.qg_live_sources?.[0];
        if (live) {
            state.liveUrls = {
                image: viewUrl(live.image),
                detail_from: viewUrl(live.detail_from),
                mask: viewUrl(live.mask),
            };
            refreshLivePixels(state);
        }
        sync();
    }

    function destroy() {
        if (state.liveTimer) clearTimeout(state.liveTimer);
        root.remove();
        node.__qgKeepDetail = null;
        dropDomWidget(node);
    }

    sync();
    // 卡片到位前短时兜底重挂：核心会在 onNodeCreated 之后重排 dom-widget
    let ticks = 0;
    const sweep = () => {
        if (node.isAdded?.() === false || ++ticks > MOUNT_TICKS) return;
        if (!node.__qgKeepDetail) return;
        if (!root.isConnected && !node.widgets?.some((w) => w.name === CUSTOM_WIDGET)) {
            const fallback = node.addDOMWidget?.(CUSTOM_WIDGET, "qg_keep_detail", root, {
                serialize: false, hideOnZoom: false,
                surfaces: { canvas: "shown", vueNode: "shown", panel: "never" },
            });
            if (fallback) fallback.serialize = false;
        }
        requestAnimationFrame(sweep);
    };
    requestAnimationFrame(sweep);
    // 挂载时只做下限钳制，不把用户手动拉高的节点缩回内容高度，也不覆盖已存的预览高度。
    requestAnimationFrame(() => syncPreviewHeight(node, "mount"));
    return state;
}

function getView(node) {
    return node.properties?.[VIEW_PROPERTY] === "full" ? "full" : "fit";
}

/** DOM 净高需求：卡片 + 底栏 + 间距（+ 打开预览时的舞台最小高度）。 */
function contentHeight(node) {
    const stage = boolOf(node, "preview", false) ? STAGE_GAP + STAGE_MIN_H : 0;
    return Math.ceil(CARD_H_OPEN + BAR_H + CARD_GAP + stage);
}

/** 节点最小总高 = 标题与插槽占用 + DOM 净高需求。 */
function floorHeight(node) {
    // 标题 + 3 输入槽 + 1 输出槽的实测占用约 86px，固定取 86px：
    // 不再从 node.size 反推，否则节点被拉高过一次后最小高度会一起虚高、底部留白。
    const chrome = 88;
    return Math.round(chrome + contentHeight(node));
}

/** 预览开关与卡片折叠时同步节点高度：关闭时收紧，打开时恢复原高度，任何状态不低于下限。 */
function syncPreviewHeight(node, mode) {
    const state = node.__qgKeepDetail;
    if (!state) return;
    const floor = floorHeight(node);
    const width = node.size?.[0] || 320;
    const current = Number(node.size?.[1]) || 0;
    node.properties ??= {};
    if (mode === "preview-off") {
        if (current > floor + 4) node.properties[PREVIEW_HEIGHT_PROPERTY] = Math.round(current);
        node.setSize?.([width, floor]);
    } else if (mode === "preview-on") {
        const saved = Number(node.properties[PREVIEW_HEIGHT_PROPERTY]);
        delete node.properties[PREVIEW_HEIGHT_PROPERTY];
        const target = Math.max(floor, Number.isFinite(saved) ? saved : 0, current);
        node.setSize?.([width, target]);
    } else if (current < floor) {
        node.setSize?.([width, floor]);
    }
    node.setDirtyCanvas?.(true, true);
}

function setView(node, view) {
    node.properties ??= {};
    if (view === "full") node.properties[VIEW_PROPERTY] = "full";
    else delete node.properties[VIEW_PROPERTY];
}

function getPanState(node) {
    node.__qgKdPan ??= { x: 0, y: 0 };
    return node.__qgKdPan;
}

function applyPan(node) {
    const state = node.__qgKeepDetail;
    if (!state || getView(node) !== "full" || !state.resultImg.src) return;
    const target = state.resultImg;
    const rect = state.stage.getBoundingClientRect();
    const zoom = 1; // 100% 真实像素
    const w = target.naturalWidth || 0;
    const h = target.naturalHeight || 0;
    const pan = getPanState(node);
    const x = w && rect.width ? Math.min(0, Math.max(rect.width - w, pan.x)) : 0;
    const y = h && rect.height ? Math.min(0, Math.max(rect.height - h, pan.y)) : 0;
    pan.x = x;
    pan.y = y;
    target.style.width = w ? w + "px" : "";
    target.style.height = h ? h + "px" : "";
    target.style.transform = `translate(${x}px, ${y}px)`;
}

async function refreshLivePixels(state) {
    const { image, detail_from, mask } = state.liveUrls;
    const [editImg, origImg, maskImg] = await Promise.all([
        loadImage(image), loadImage(detail_from), loadImage(mask),
    ]);
    if (!editImg || !origImg || state.node.__qgKeepDetail !== state) return;
    const edit = imageElementToImage(editImg, LIVE_MAX_SIDE);
    const orig = resizeImage(imageElementToImage(origImg, LIVE_MAX_SIDE), edit.w, edit.h);
    let maskPlane = null;
    if (maskImg) {
        const m = resizeImage(imageElementToImage(maskImg, LIVE_MAX_SIDE), edit.w, edit.h);
        maskPlane = new Float32Array(edit.w * edit.h);
        for (let i = 0; i < maskPlane.length; i += 1) {
            maskPlane[i] = Math.max(m.data[i * 3], m.data[i * 3 + 1], m.data[i * 3 + 2]);
        }
    }
    state.livePixels = { image: edit, detail_from: orig, mask: maskPlane };
    state.node.__qgKeepDetail?.sync();
}

function drawLive(state) {
    const pixels = state.livePixels;
    if (!pixels.image || !pixels.detail_from) return;
    const node = state.node;
    const out = keepDetail(pixels.image, pixels.detail_from, {
        detailSize: numOf(node, "detail_size", 4),
        strength: numOf(node, "strength", 1),
        colorDetail: boolOf(node, "color_detail", false),
        edgeSafe: boolOf(node, "edge_safe", true),
        mask: pixels.mask,
    });
    drawImage(out, state.liveCanvas);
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
    chainCallback(nodeType.prototype, "onExecuted", function (message) {
        this.__qgKeepDetail?.onExecuted(message);
    });
    chainCallback(nodeType.prototype, "onRemoved", function () {
        this.__qgKeepDetail?.destroy();
    });
}

app.registerExtension({
    name: "QG.KeepDetailCard",
    beforeRegisterNodeDef(nodeType, nodeData) {
        if (nodeData?.name !== NODE_TYPE) return;
        bindNode(nodeType);
    },
});
