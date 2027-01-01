/**
 * QG 忽略多组 —— 画布编组开关控制器。
 *
 * 后端节点：nodes/qg_ignore_groups.py（QG_IgnoreGroups）。
 * 外观：QG 主题标题栏、跟随「工作流开关」的卡片外框、半透明圆角行、
 * 白色粗体组名、「关 / 开」双段按钮（强调色由 QG 配色控制），
 * 标题栏「?」左侧齿轮打开设置浮层。
 *
 * 功能：
 *   - 列出根图与子图里的所有非空编组，按位置或首字母排序
 *   - 点击一行切换该组所有节点的 绕过(mode=4) / 禁用(mode=2) / 恢复(mode=0)
 *   - 三种互斥模式：默认、始终开启 1 个、最多开启 1 个
 *   - 设置浮层：路由控制、关键词筛选、快速勾选、排序、UI 组件大小、修改文字颜色
 *   - 外部状态同步（Ctrl+B / Ctrl+M、rgthree 等扩展改 mode 后自动跟随）
 *   - 所有设置存进 node.properties，随工作流存档往返
 */
import { app } from "/scripts/app.js";
import { BRAND, chainCallback, chainHandler, zhPair } from "../shared/index.mjs?v=202701011340";
import { gearIconSvg } from "../shared/settings_menu.mjs?v=202701011340";
import { ensureCardCss } from "../shared/widget_card.mjs?v=202701011340";
import { vueNodesEnabled } from "../shared/vue_mode.mjs?v=202701011340";

const NODE_TYPE = "QG_IgnoreGroups";
const STYLE_ID = "qgtools-ignore-groups-css";
const DOM_WIDGET = "qg_ignore_groups_panel";
const PROP = "qg_ig_";

const DEFAULT_TEXT_COLOR = "#ffffff"; // 组名默认白色，可在设置里单独修改；开关强调色仍由 QG 配色控制

const FONT = 'system-ui,-apple-system,"Segoe UI",Roboto,"Microsoft YaHei",sans-serif';

/* 基准尺寸（uiScale = 1.0 时） */
const BASE = {
    rowH: 34, padX: 9, rowPadL: 14, rowPadR: 10,
    toggleW: 84, toggleH: 26, font: 20, radius: 6,
    rowGap: 8, minW: 350,
};

/* 前端 DOM 包装层的尺寸约定（与 shared/widget_card.mjs 的 WRAPPER_INSET 同源）：
   - DomWidgets.vue 给元素每侧留 10px，共 20px：widget 声明高 = 根元素高 + 16；
   - 经典画布 _arrangeWidgets 再给行首 +2px、每行 +4px 行距：节点高 = widget 声明高 + 6。
   根元素（rootEl）自身高度仍是 calcHeight()，不要再把 16+6 加进根元素。 */
const WIDGET_INSET = 16;
const WIDGET_CHROME = 6;

const CSS = `
.qgig-root{position:relative;width:100%;box-sizing:border-box;overflow:hidden;user-select:none;pointer-events:auto;padding-bottom:12px}
.qgig-root *{box-sizing:border-box}
.qgig-gear{flex:none;width:16px;height:16px;box-sizing:border-box;margin:0 2px 0 1px;
  position:relative;z-index:2;display:inline-flex;align-items:center;justify-content:center;
  padding:0;border:0;background:transparent;color:rgba(155,162,170,.8);cursor:pointer;
  opacity:.7;transition:opacity .12s,color .12s}
.qgig-gear:hover{opacity:1;color:var(--qg-accent,${BRAND})}
.qgig-gear svg{width:14px;height:14px;display:block}
.qgig-frame{gap:var(--qgig-row-gap)}
.qgig-empty{color:#888;text-align:center;padding:20px 16px;font-size:13px}
.qgig-row{display:flex;align-items:center;justify-content:space-between;height:var(--qgig-row-h);margin:0;padding:0 var(--qgig-row-pad-r) 0 var(--qgig-row-pad-l);background:color-mix(in srgb,var(--component-node-widget-background,var(--comfy-input-bg)) 55%,transparent);border:1px solid var(--border-color);border-radius:var(--qgig-radius);cursor:pointer;transition:border-color .15s;pointer-events:auto}
.qgig-row:hover{border-color:var(--input-text)}
.qgig-label{font-weight:bold;font-size:var(--qgig-font);flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;margin-right:10px;transition:opacity .15s}
.qgig-sub{color:var(--qgig-toggle-off);font-size:.67em}
.qgig-title{opacity:1}
.qgig-row.off .qgig-title{opacity:.5}
.qgig-seg{display:grid;grid-template-columns:1fr 1fr;width:var(--qgig-toggle-w);height:var(--qgig-toggle-h);padding:2px;box-sizing:border-box;border:1px solid var(--border-color,#2a3437);border-radius:6px;background:var(--comfy-input-bg,#0f1516);flex-shrink:0;pointer-events:auto}
.qgig-seg button{min-width:0;border:none;border-radius:4px;padding:0 2px;background:transparent;color:var(--descrip-text,#8ba3a1);font-family:${FONT};font-weight:600;font-size:calc(var(--qgig-font) * 0.6);line-height:1;cursor:pointer;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.qgig-seg button.on{background:var(--qg-accent,${BRAND});color:var(--qg-on-accent,#fff)}
.qgig-settings{color-scheme:var(--qgig-color-scheme);--qgig-select-all-bg:var(--qgig-select-all-bg-val);--qgig-list-hover:var(--qgig-list-hover-val);--qgig-list-divider:var(--qgig-list-divider-val);color:var(--input-text);font-family:${FONT}}
.qgig-settings input::placeholder{color:var(--descrip-text)}
.qgig-settings select,.qgig-settings input[type=text]{width:100%;padding:5px 8px;font-size:13px;background:var(--comfy-input-bg);border:1px solid var(--border-color);border-radius:4px;color:var(--input-text);outline:none;box-sizing:border-box;margin-bottom:14px}
.qgig-settings label{font-size:13px;cursor:pointer}
.qgig-field-title{font-size:13px;font-weight:bold;margin-bottom:4px}
.qgig-section{margin-bottom:14px}
`;

let _uidSeq = 0;
const _graphWatchers = new WeakMap();

function ensureStyle() {
    ensureCardCss();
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

/** 包装 graph.change，返回取消订阅函数；不全局 patch 原型。 */
function watchGraphChanges(graph, listener) {
    let entry = _graphWatchers.get(graph);
    if (!entry) {
        const original = graph.change;
        const listeners = new Set();
        const wrapped = function () {
            const result = original.apply(this, arguments);
            listeners.forEach((cb) => cb());
            return result;
        };
        entry = { original, wrapped, listeners };
        _graphWatchers.set(graph, entry);
        graph.change = wrapped;
    }
    entry.listeners.add(listener);
    return () => {
        entry.listeners.delete(listener);
        if (!entry.listeners.size && graph.change === entry.wrapped) {
            graph.change = entry.original;
            _graphWatchers.delete(graph);
        }
    };
}

function forwardWheelToCanvas(e) {
    e.preventDefault();
    e.stopPropagation();
    try {
        const canvasEl = (app.canvas && app.canvas.canvas) || document.querySelector("canvas");
        if (canvasEl) {
            canvasEl.dispatchEvent(new WheelEvent("wheel", {
                clientX: e.clientX, clientY: e.clientY,
                deltaY: e.deltaY, deltaX: e.deltaX,
                deltaMode: e.deltaMode, bubbles: true, cancelable: true,
            }));
        }
    } catch (_) { /* 探针环境可能没有真实 canvas */ }
}

/** 把数组 / Float32Array / 存档还原出的 {0,1,2,3} 类数组统一成定长数值数组。 */
function asArray(v, len) {
    if (Array.isArray(v)) {
        const out = v.slice(0, len).map(Number);
        return out.length === len && out.every(Number.isFinite) ? out : null;
    }
    if (v && typeof v === "object") {
        const out = [];
        for (let i = 0; i < len; i++) {
            const num = Number(v[i]);
            if (!Number.isFinite(num)) return null;
            out.push(num);
        }
        return out;
    }
    return null;
}

function nodeBounds(n) {
    const p = asArray(n.pos, 2) || [0, 0];
    const s = asArray(n.size, 2) || [100, 60];
    if (n.collapsed || n._collapsed) {
        const titleH = (typeof LiteGraph !== "undefined" && LiteGraph.NODE_TITLE_HEIGHT) || 30;
        let collapsedW = Number(n._collapsed_width);
        if (!Number.isFinite(collapsedW) || collapsedW <= 0) {
            const title = (typeof n.getTitle === "function" ? n.getTitle() : n.title) || "";
            collapsedW = Math.max(80, title.length * 7 + 50);
        }
        return [p[0], p[1], collapsedW, titleH];
    }
    return [p[0], p[1], s[0], s[1]];
}

function groupBounds(g) {
    const b = asArray(g._bounding, 4) || asArray(g.bounding, 4);
    if (b) return b;
    const p = asArray(g.pos, 2) || [0, 0];
    const s = asArray(g.size, 2) || [0, 0];
    return [p[0], p[1], s[0], s[1]];
}

function hit(a, b) {
    return !(a[0] + a[2] <= b[0] || a[0] >= b[0] + b[2] ||
             a[1] + a[3] <= b[1] || a[1] >= b[1] + b[3]);
}

function inside(inner, outer) {
    return inner[0] >= outer[0] && inner[1] >= outer[1] &&
           inner[0] + inner[2] <= outer[0] + outer[2] &&
           inner[1] + inner[3] <= outer[1] + outer[3];
}

function isNodeActive(n) {
    return n.mode !== 4 && n.mode !== 2 && !n.flags?.disabled;
}

function buildController(node) {
    const uid = "qgig_" + (++_uidSeq);
    const styleId = "qgig-dyn-" + uid;
    const props = node.properties || (node.properties = {});

    /* ------------------------------------------------------------ 状态 */
    let filter = String(props[PROP + "filter"] || "");
    let mode = ["default", "always_one", "at_most_one"].includes(props[PROP + "mode"])
        ? props[PROP + "mode"] : "default";
    let active = props[PROP + "active"] ?? null;
    let activeSet = props[PROP + "active_set"] ?? null;
    let nameColor = /^#[0-9a-fA-F]{6}$/.test(props[PROP + "name_color"] || "")
        ? props[PROP + "name_color"] : DEFAULT_TEXT_COLOR;
    let igDisable = !!props[PROP + "disable"];
    let sortOrder = props[PROP + "sort_order"] === "alphabet" ? "alphabet" : "position";
    let uiScale = Math.min(5, Math.max(0.5, Number(props[PROP + "ui_scale"]) || 1.0));
    let selectedGroups = props[PROP + "selected_groups"] == null
        ? null : new Set(props[PROP + "selected_groups"]);
    let childSelections = props[PROP + "child_selections"] || {};

    function save() {
        node.properties = node.properties || {};
        node.properties[PROP + "filter"] = filter;
        node.properties[PROP + "mode"] = mode;
        node.properties[PROP + "active"] = active;
        node.properties[PROP + "active_set"] = activeSet;
        node.properties[PROP + "name_color"] = nameColor;
        delete node.properties[PROP + "theme_mode"]; // 主题跟随 QG 配色，不再单独存
        node.properties[PROP + "disable"] = igDisable;
        node.properties[PROP + "sort_order"] = sortOrder;
        node.properties[PROP + "ui_scale"] = uiScale;
        if (selectedGroups !== null) {
            node.properties[PROP + "selected_groups"] = [...selectedGroups];
        }
        node.properties[PROP + "child_selections"] = childSelections;
        node.setDirtyCanvas?.(true, false);
    }

    function syncFromProps() {
        const p = node.properties || {};
        filter = String(p[PROP + "filter"] || "");
        mode = ["default", "always_one", "at_most_one"].includes(p[PROP + "mode"])
            ? p[PROP + "mode"] : "default";
        active = p[PROP + "active"] ?? null;
        activeSet = p[PROP + "active_set"] ?? null;
        nameColor = /^#[0-9a-fA-F]{6}$/.test(p[PROP + "name_color"] || "")
            ? p[PROP + "name_color"] : DEFAULT_TEXT_COLOR;
        igDisable = !!p[PROP + "disable"];
        sortOrder = p[PROP + "sort_order"] === "alphabet" ? "alphabet" : "position";
        uiScale = Math.min(5, Math.max(0.5, Number(p[PROP + "ui_scale"]) || 1.0));
        selectedGroups = p[PROP + "selected_groups"] == null
            ? null : new Set(p[PROP + "selected_groups"]);
        childSelections = p[PROP + "child_selections"] || {};
        updateDynamicStyles(true);
        lastSig = "";
        lastStateSig = "";
        refresh(true);
        scheduleStateSync();
    }

    /* ------------------------------------------------------------ 几何 */
    const S = (base) => Math.round(base * uiScale);

    function calcWidth() {
        const w = S(BASE.padX) * 2 + S(BASE.rowPadL) + S(BASE.rowPadR)
            + 10 + S(BASE.toggleW) + 2 + 8 * S(BASE.font);
        return Math.max(BASE.minW, Math.round(w));
    }

    function calcHeight(count) {
        const frameInset = S(7) * 2 + 2;
        const cnt = count == null ? visible().length : count;
        // 外框与「工作流开关」一致：上下内边距 7px + 1px 边框（随 UI 缩放）；
        // 根容器底部留 12px，与左右留白一致，保证外框底角完整可见（空态 / 行态都要算）。
        const bottomPad = S(12);
        // 空状态给提示文字留够高度，避免被外框裁掉
        if (!cnt) return frameInset + S(60) + bottomPad;
        return cnt * (S(BASE.rowH) + S(BASE.rowGap)) - S(BASE.rowGap) + frameInset + bottomPad;
    }

    /** 节点高度 = 根元素高 + DOM 包装层内缩 + 经典画布行距（见 WIDGET_INSET / WIDGET_CHROME）。 */
    function nodeHeight(count) {
        return calcHeight(count) + WIDGET_INSET + WIDGET_CHROME;
    }

    let _lastAppliedScale = -1;
    let _lastAppliedColor = null;

    function updateDynamicStyles(force) {
        if (!force && Math.abs(_lastAppliedScale - uiScale) < 0.001
            && _lastAppliedColor === nameColor) return;
        _lastAppliedScale = uiScale;
        _lastAppliedColor = nameColor;
        let s = document.getElementById(styleId);
        if (!s) {
            s = document.createElement("style");
            s.id = styleId;
            document.head.append(s);
        }
        const scheme = (getComputedStyle(document.documentElement).colorScheme || "dark").trim()
            .split(/\s+/)[0] || "dark";
        s.textContent = `
.${uid}{
  --qgig-row-h:${S(BASE.rowH)}px;
  --qgig-pad-x:${S(BASE.padX)}px;--qgig-row-pad-l:${S(BASE.rowPadL)}px;
  --qgig-row-pad-r:${S(BASE.rowPadR)}px;--qgig-row-gap:${S(BASE.rowGap)}px;
  --qgig-toggle-w:${S(BASE.toggleW)}px;--qgig-toggle-h:${S(BASE.toggleH)}px;
  --qgig-font:${S(BASE.font)}px;
  --qgig-radius:${S(BASE.radius)}px;
  --qgig-toggle-off:var(--border-color,#555);
  --qgig-knob-off:color-mix(in srgb,var(--input-text,#e0e0e0) 68%,transparent);
}
.${uid}-settings{
  --qgig-color-scheme:${scheme === "light" ? "light" : "dark"};
  --qgig-select-all-bg-val:color-mix(in srgb,var(--qg-accent,${BRAND}) 22%,var(--comfy-input-bg,#1e1e1e));
  --qgig-list-hover-val:color-mix(in srgb,var(--qg-accent,${BRAND}) 14%,var(--comfy-input-bg,#1e1e1e));
  --qgig-list-divider-val:var(--border-color,#444);
}
`;
    }

    /* -------------------------------------------------------- 编组发现 */
    let _rgCache = null;
    const graphWatchers = new Map();
    let subscribed = false;

    function rawGroups(invalidate) {
        if (invalidate) _rgCache = null;
        if (_rgCache) return _rgCache;
        const root = node.graph || app.graph;
        const seen = new Set();
        _rgCache = [];
        function visit(graph) {
            if (!graph || seen.has(graph)) return;
            seen.add(graph);
            for (const gr of graph._groups || []) {
                const title = (gr.title || "").trim() || "Unnamed";
                const key = graph === app.graph ? title : graph.id + ":" + title;
                _rgCache.push({
                    title, key,
                    // 用组自身 id 而不是随机的 graph.id，保证存档往返后快速筛选仍命中
                    selectionKey: gr.id != null ? "group:" + gr.id
                        : (graph === app.graph ? "title:" + title : graph.id + ":title:" + title),
                    graph, bounds: groupBounds(gr), ref: gr,
                });
            }
            for (const child of graph._nodes || []) {
                if (child.isSubgraphNode?.()) visit(child.subgraph);
            }
        }
        visit(root);
        if (subscribed) {
            for (const [graph, stop] of graphWatchers) {
                if (!seen.has(graph)) {
                    stop();
                    graphWatchers.delete(graph);
                }
            }
            for (const graph of seen) {
                if (!graphWatchers.has(graph) && typeof graph.change === "function") {
                    graphWatchers.set(graph, watchGraphChanges(graph, scheduleStateSync));
                }
            }
        }
        return _rgCache;
    }

    function matchingGroups(cachedAll) {
        let list = (cachedAll || rawGroups()).slice();
        if (filter.trim()) {
            const kw = filter.trim().toLowerCase();
            list = list.filter((g) => g.title.toLowerCase().includes(kw));
        }
        list.sort((a, b) => {
            const graphOrder = Number(a.graph !== app.graph) - Number(b.graph !== app.graph);
            if (graphOrder) return graphOrder;
            if (sortOrder === "position") {
                if (a.bounds[1] !== b.bounds[1]) return a.bounds[1] - b.bounds[1];
                return a.bounds[0] - b.bounds[0];
            }
            return a.title.localeCompare(b.title, undefined, { sensitivity: "base" });
        });
        return list;
    }

    function collectNodes(grp, cachedAll) {
        const g = grp.graph;
        if (!g || !g._nodes) return [];
        const all = cachedAll || rawGroups();
        const pb = grp.bounds;
        const rects = [pb];
        all.forEach((ag) => {
            if (ag.graph === g && ag.ref !== grp.ref && inside(ag.bounds, pb)) {
                rects.push(ag.bounds);
            }
        });
        return g._nodes.filter((n) => {
            const nb = nodeBounds(n);
            return rects.some((r) => hit(nb, r));
        });
    }

    function visible(cachedAll) {
        const all = cachedAll || rawGroups();
        return matchingGroups(all).filter((g) =>
            (selectedGroups === null || selectedGroups.has(g.selectionKey))
            && collectNodes(g, all).length > 0
        );
    }

    function childSelectionsFor(grp, cachedAll) {
        const out = [];
        for (const controller of grp.graph._nodes || []) {
            if (controller === node || !controller._qgSingleGroups) continue;
            const selection = controller._qgSingleGroups(grp, cachedAll);
            if (selection) out.push({ controller, ...selection });
        }
        return out;
    }

    function getGroupState(grp, cachedAll) {
        const nodes = collectNodes(grp, cachedAll);
        if (nodes.length === 0) return true;
        const allActive = nodes.every(isNodeActive);
        const allInactive = nodes.every((n) => !isNodeActive(n));
        if (allActive) return true;
        if (allInactive) return false;
        return null;
    }

    function computeStateSig(list, cachedAll) {
        return list.map((g) => {
            const s = getGroupState(g, cachedAll);
            return g.key + ":" + (s === true ? "1" : s === false ? "0" : "m");
        }).join("\x00");
    }

    /* -------------------------------------------------------- 开关动作 */
    function bypassGroup(grp, cachedAll) {
        const selections = childSelectionsFor(grp, cachedAll);
        if (getGroupState(grp, cachedAll) !== false) {
            childSelections["group:" + grp.key] = Object.fromEntries(
                selections.map((s) => [String(s.controller.id), s.active])
            );
        }
        collectNodes(grp, cachedAll).forEach((n) => { n.mode = igDisable ? 2 : 4; });
    }

    function restoreGroup(grp, cachedAll) {
        const key = "group:" + grp.key;
        const saved = childSelections[key] || {};
        const selections = childSelectionsFor(grp, cachedAll);
        collectNodes(grp, cachedAll).forEach((n) => {
            n.mode = 0;
            if (n.flags) n.flags.disabled = false;
        });
        for (const selection of selections) {
            const cid = String(selection.controller.id);
            const requested = Object.hasOwn(saved, cid) ? saved[cid] : selection.active;
            const chosen = selection.groups.find((g) => g.key === requested)
                || (selection.mode === "always_one" ? selection.groups[0] : null);
            for (const g of selection.groups) {
                if (g === chosen) continue;
                collectNodes(g, cachedAll).forEach((n) => {
                    n.mode = selection.disable ? 2 : 4;
                });
            }
        }
        delete childSelections[key];
    }

    function syncExternalState(cachedAll) {
        if (!node.graph?._nodes?.includes(node)) return false;
        const all = cachedAll || rawGroups();
        let changed = false;
        if (mode === "default") {
            const next = all.filter((g) => getGroupState(g, all) !== false).map((g) => g.key);
            if (JSON.stringify(next) !== JSON.stringify(activeSet)) {
                activeSet = next;
                changed = true;
            }
        } else {
            const onList = visible(all).filter((g) => getGroupState(g, all) !== false);
            const next = onList.some((g) => g.key === active) ? active : (onList[0]?.key || null);
            if (next !== active) {
                active = next;
                changed = true;
            }
        }
        if (changed) save();
        return changed;
    }

    function handleToggle(key, want) {
        const cachedAll = rawGroups(true);
        const list = visible(cachedAll);
        const grp = list.find((g) => g.key === key);
        if (!grp) return;
        const isOn = getGroupState(grp, cachedAll) !== false;
        const onList = mode === "default" ? []
            : list.filter((g) => getGroupState(g, cachedAll) !== false);
        const target = want === undefined ? !isOn : want;
        if (!target) {
            if (isOn && mode === "always_one" && onList.length === 1) return;
            bypassGroup(grp, cachedAll);
        } else {
            if (mode !== "default") {
                list.forEach((g) => {
                    if (g !== grp && getGroupState(g, cachedAll) !== false) {
                        bypassGroup(g, cachedAll);
                    }
                });
            }
            restoreGroup(grp, cachedAll);
        }
        syncExternalState(cachedAll);
        save();
        try { app.graph.change(); } catch (_) {}
        refresh(true);
    }

    /* -------------------------------------------------------- DOM 渲染 */
    const rootEl = el("div", "qgig-root " + uid);
    rootEl.style.visibility = "hidden";
    rootEl.addEventListener("wheel", forwardWheelToCanvas, { passive: false });

    let mountFrame = null;
    function scheduleDomMount() {
        if (mountFrame !== null) return;
        mountFrame = requestAnimationFrame(() => {
            mountFrame = null;
            if (rootEl.isConnected || !node.graph?._nodes?.includes(node)) return;
            const vueNode = [...document.querySelectorAll(".lg-node[data-node-id]")]
                .find((n) => n.getAttribute("data-node-id") === String(node.id));
            const staleRoot = vueNode?.querySelector(".qgig-root");
            if (staleRoot && staleRoot !== rootEl) {
                updateDynamicStyles(true);
                staleRoot.replaceWith(rootEl);
            }
        });
    }
    const mountObserver = new MutationObserver(() => {
        if (!rootEl.isConnected) scheduleDomMount();
    });
    mountObserver.observe(document.getElementById("graph-canvas-container") || document.body, {
        childList: true, subtree: true,
    });
    scheduleDomMount();

    /* ------------------------------------------------------ 标题栏齿轮 */
    // Vue 节点外壳的标题栏右端那行 flex（帮助徽章「?」也在里面）。
    // 齿轮插到「?」前面，跟原生徽章排队，不用自己算缩放和内边距。
    const gearBtn = el("button", "qgig-gear " + uid + "-gear");
    gearBtn.type = "button";
    gearBtn.innerHTML = gearIconSvg();
    gearBtn.title = zhPair("Settings", "设置");
    gearBtn.setAttribute("data-qgtools-menu-toggle", "1");
    const openGear = (e) => {
        e.preventDefault(); e.stopPropagation();
        const r = gearBtn.getBoundingClientRect();
        showSettings(Math.round(r.left), Math.round(r.bottom + 6));
    };
    gearBtn.addEventListener("mousedown", openGear);
    gearBtn.addEventListener("click", (e) => e.stopPropagation());
    gearBtn.addEventListener("pointerdown", (e) => { e.stopPropagation(); e.preventDefault(); });
    gearBtn.addEventListener("pointerup", (e) => e.stopPropagation());
    gearBtn.addEventListener("dblclick", (e) => e.stopPropagation());
    gearBtn.addEventListener("wheel", forwardWheelToCanvas, { passive: false });

    function shellOf() {
        const want = String(node.id);
        let suffix = null, hits = 0;
        for (const candidate of document.querySelectorAll(".lg-node")) {
            if (candidate.dataset?.ghost) continue;
            const raw = candidate.dataset?.nodeId;
            if (!raw) continue;
            if (raw === want) return candidate;
            if (raw.endsWith(":" + want)) { hits++; suffix = candidate; }
        }
        return hits === 1 ? suffix : null;
    }

    /* 经典画布：标题栏齿轮由 onDrawForeground 绘制，圆心在「?」左侧 20px。
       形状与 LoRA 堆 / settings_menu.gearIconSvg 一致：8 齿 + 外圆 evenodd 挖孔。
       Nodes 2.0（Vue）下改由标题栏 DOM 按钮挂载，见 mountGear。 */
    const GEAR_SCALE = 0.85;
    const GEAR_INK = "rgba(155,162,170,0.8)";
    const gearCenter = (w) => [w - 36, -15];
    function hitsClassicGear(pos) {
        if (vueNodesEnabled() || node.flags?.collapsed) return false;
        const [cx, cy] = gearCenter(node.size?.[0] || 0);
        return Boolean(pos && pos[0] >= cx - 10 && pos[0] <= cx + 10
            && pos[1] >= cy - 11 && pos[1] <= cy + 11);
    }
    chainCallback(node, "onDrawForeground", function (ctx) {
        if (vueNodesEnabled() || this.flags?.collapsed || (this.size?.[0] || 0) < 140) return;
        const [cx, cy] = gearCenter(this.size[0]);
        ctx.save();
        ctx.translate(cx, cy);
        ctx.scale(GEAR_SCALE, GEAR_SCALE);
        ctx.fillStyle = GEAR_INK;
        for (let i = 0; i < 8; i += 1) {
            ctx.save();
            ctx.rotate((i * Math.PI) / 4);
            ctx.beginPath();
            if (ctx.roundRect) ctx.roundRect(-1.4, -8, 2.8, 4.4, 1);
            else ctx.rect(-1.4, -8, 2.8, 4.4);
            ctx.fill();
            ctx.restore();
        }
        ctx.beginPath();
        ctx.arc(0, 0, 4.6, 0, Math.PI * 2);
        ctx.arc(0, 0, 2.1, 0, Math.PI * 2);
        ctx.fill("evenodd");
        ctx.restore();
    });
    chainHandler(node, "onMouseDown", function (event, pos) {
        if (!hitsClassicGear(pos)) return false;
        const ds = app.canvas?.ds;
        const rect = app.canvas?.canvas?.getBoundingClientRect?.();
        const scale = ds?.scale || 1;
        const off = ds?.offset || [0, 0];
        const [cx, cy] = gearCenter(node.size?.[0] || 0);
        const x = rect ? rect.left + (node.pos[0] + cx + off[0]) * scale : innerWidth / 2 - 130;
        const y = rect ? rect.top + (node.pos[1] + cy + off[1]) * scale : innerHeight / 2 - 200;
        showSettings(Math.round(x), Math.round(y + 8));
        return true;
    });

    function mountGear() {
        const row = shellOf()?.querySelector(".lg-node-header > div");
        if (!row) {
            // 经典画布：齿轮由 onDrawForeground 绘制，不重复挂 DOM
            if (gearBtn.parentElement) gearBtn.remove();
            return;
        }
        const help = row.querySelector(".qgtools-help-badge");
        if (gearBtn.parentElement !== row) {
            if (help) row.insertBefore(gearBtn, help);
            else row.append(gearBtn);
        } else if (help && (gearBtn.compareDocumentPosition(help) & Node.DOCUMENT_POSITION_PRECEDING)) {
            row.insertBefore(gearBtn, help);
        }
    }
    let gearTimer = null;
    function startGearWatch() {
        mountGear();
        if (gearTimer) return;
        gearTimer = setInterval(() => {
            if (node.graph?._nodes?.includes(node)) mountGear();
        }, 800);
    }

    let lastSig = "";
    let lastStateSig = "";
    let _lastBuildSig = "";

    function buildDom(force) {
        const list = visible();
        const sig = list.map((g) => {
            const s = getGroupState(g);
            return g.key + (s === false ? ":0" : s === true ? ":1" : ":m");
        }).join("\x00") + "|" + nameColor + "|" + mode + "|" + uiScale;
        if (sig === _lastBuildSig && !force) return;
        _lastBuildSig = sig;

        rootEl.innerHTML = "";
        const frame = el("div", "qgtools-card qgig-frame");
        rootEl.append(frame);

        if (!list.length) {
            const emptyH = calcHeight(0);
            rootEl.style.minHeight = emptyH + "px";
            rootEl.style.height = emptyH + "px";
            frame.append(el("div", "qgig-empty",
                zhPair("No matching non-empty groups", "无匹配的非空组，请检查筛选设置")));
            mountGear();
            return;
        }

        const h = calcHeight(list.length);
        rootEl.style.minHeight = h + "px";
        rootEl.style.height = h + "px";

        list.forEach((g) => {
            const isOn = getGroupState(g) !== false;
            const row = el("div", "qgig-row" + (isOn ? "" : " off"));

            const label = el("div", "qgig-label");
            label.style.color = nameColor;
            if (g.graph !== app.graph) {
                label.append(el("span", "qgig-sub", "↳ "));
            }
            const title = el("span", "qgig-title", g.title);
            label.append(title);

            const seg = el("div", "qgig-seg");
            seg.setAttribute("role", "group");
            const offBtn = el("button", isOn ? "" : "on", zhPair("off", "关"));
            const onBtn = el("button", isOn ? "on" : "", zhPair("on", "开"));
            offBtn.type = "button";
            onBtn.type = "button";
            offBtn.title = zhPair("Turn off", "关闭此组");
            onBtn.title = zhPair("Turn on", "开启此组");
            for (const [btn, want] of [[offBtn, false], [onBtn, true]]) {
                btn.addEventListener("mousedown", (e) => {
                    e.preventDefault(); e.stopPropagation();
                    handleToggle(g.key, want);
                });
                btn.addEventListener("click", (e) => e.stopPropagation());
                btn.addEventListener("pointerdown", (e) => e.stopPropagation());
            }
            seg.append(offBtn, onBtn);
            row.append(label, seg);

            row.addEventListener("mousedown", (e) => {
                if (e.target.closest("button")) return;
                e.preventDefault(); e.stopPropagation();
                handleToggle(g.key);
            });
            row.addEventListener("pointerdown", (e) => e.stopPropagation());
            row.addEventListener("wheel", forwardWheelToCanvas, { passive: false });
            frame.append(row);
        });
        mountGear();
    }

    let updateQuickFilter = null;
    function refresh(forceApply) {
        const cachedAll = rawGroups(true);
        const list = visible(cachedAll);
        const sig = list.map((g) => g.key).join("\x00");
        const listChanged = sig !== lastSig;
        lastSig = sig;
        const stateChanged = syncExternalState(cachedAll);
        updateDynamicStyles();
        buildDom(forceApply || stateChanged || listChanged);
        updateQuickFilter?.();
        const w = calcWidth();
        const h = nodeHeight(list.length);
        const currentW = Number(node.size?.[0]) || w;
        try { node.setSize?.([Math.max(280, currentW, w), h]); } catch (_) {}
        node.setDirtyCanvas?.(true, true);
    }

    /* -------------------------------------------------------- 设置浮层 */
    let _settingsCleanup = null;

    function showSettings(x, y) {
        if (_settingsCleanup) { _settingsCleanup(); _settingsCleanup = null; }
        let _initialScale = uiScale;
        let _needsHeightRefresh = false;

        const overlay = el("div", "qgig-overlay");
        Object.assign(overlay.style, {
            position: "fixed", inset: "0", zIndex: "99998",
            background: "transparent", cursor: "default",
        });
        overlay.addEventListener("wheel", forwardWheelToCanvas, { passive: false });
        document.body.append(overlay);

        const pop = el("div", "qgig-settings " + uid + "-settings");
        Object.assign(pop.style, {
            position: "fixed",
            left: Math.min(x, innerWidth - 280) + "px",
            top: Math.min(y, innerHeight - 620) + "px",
            background: "var(--comfy-input-bg,#1e1e1e)",
            border: "1px solid var(--border-color,#444)",
            borderRadius: "8px", padding: "14px 18px",
            zIndex: "99999", minWidth: "250px",
            boxShadow: "0 4px 24px rgba(0,0,0,0.6)",
            backdropFilter: "blur(24px) saturate(150%)",
            WebkitBackdropFilter: "blur(24px) saturate(150%)",
        });
        pop.addEventListener("wheel", forwardWheelToCanvas, { passive: false });
        pop.addEventListener("contextmenu", (e) => { e.preventDefault(); e.stopPropagation(); });

        function closePopup() {
            if (overlay.parentNode) overlay.remove();
            if (pop.parentNode) pop.remove();
            document.removeEventListener("keydown", onEsc);
            document.removeEventListener("mousedown", closeQuickPanel);
            if (filterTimer !== null) clearTimeout(filterTimer);
            updateQuickFilter = null;
            _settingsCleanup = null;
            if (_needsHeightRefresh) {
                _needsHeightRefresh = false;
                try { node.setSize?.([Math.max(node.size?.[0] || calcWidth(), calcWidth()), nodeHeight()]); } catch (_) {}
                try { app.graph.change(); } catch (_) {}
            }
        }
        _settingsCleanup = closePopup;
        overlay.addEventListener("mousedown", (e) => {
            e.preventDefault(); e.stopPropagation(); closePopup();
        });
        function onEsc(e) { if (e.key === "Escape") closePopup(); }
        document.addEventListener("keydown", onEsc);

        function applyAll() {
            const routeChanged = igDisable !== dRadioDisable.checked;
            filter = fInput.value;
            igDisable = dRadioDisable.checked;
            sortOrder = sSelect.value;
            const newMode = mSelect.value;
            const newScale = parseFloat(scaleInput.value) || 1.0;
            uiScale = newScale;
            updateDynamicStyles(true);

            if (Math.abs(newScale - _initialScale) > 0.001) _needsHeightRefresh = true;
            if (routeChanged) {
                const cachedAll = rawGroups(true);
                visible(cachedAll).filter((g) => getGroupState(g, cachedAll) === false)
                    .forEach((g) => bypassGroup(g, cachedAll));
            }
            if (newMode !== mode) {
                if (newMode === "default") {
                    activeSet = visible().map((g) => g.key);
                } else if (newMode === "always_one") {
                    const fl = visible();
                    const ft = new Set(fl.map((g) => g.key));
                    active = (activeSet && activeSet.length ? activeSet.find((k) => ft.has(k)) : null)
                        || (fl.length ? fl[0].key : null);
                    activeSet = null;
                } else {
                    const fl = visible();
                    const ft = new Set(fl.map((g) => g.key));
                    if (activeSet && activeSet.length) active = activeSet.find((k) => ft.has(k)) || null;
                    else if (mode === "always_one" && active && ft.has(active)) { /* 保持 */ }
                    else active = null;
                    activeSet = null;
                }
                mode = newMode;
            } else if (mode === "always_one" && !active) {
                const list = visible();
                if (list.length) active = list[0].key;
            }
            save();
            try { app.graph.change(); } catch (_) {}
            refresh(true);
        }

        const applyMode = () => {
            const newMode = mSelect.value;
            const modeChanged = newMode !== mode;
            applyAll();
            if (modeChanged && mode !== "default") {
                const cachedAll = rawGroups(true);
                const list = visible(cachedAll);
                list.forEach((g) => {
                    if (g.key !== active && getGroupState(g, cachedAll) !== false) {
                        bypassGroup(g, cachedAll);
                    }
                });
                const chosen = list.find((g) => g.key === active);
                if (chosen && getGroupState(chosen, cachedAll) === false) {
                    restoreGroup(chosen, cachedAll);
                }
                save();
                refresh(true);
            }
        };

        /* 标题 */
        const titleEl = el("div", "", zhPair("Ignore Groups Settings", "忽略多组 设置"));
        Object.assign(titleEl.style, {
            fontSize: "15px", fontWeight: "bold", marginBottom: "14px",
            borderBottom: "1px solid var(--border-color,#555)", paddingBottom: "8px",
        });
        pop.append(titleEl);

        /* 路由控制 */
        pop.append(el("div", "qgig-field-title", zhPair("Route control", "路由控制")));
        const dRow = el("div", "qgig-section");
        Object.assign(dRow.style, { display: "flex", alignItems: "center", gap: "20px" });
        const dRadioBypass = document.createElement("input");
        dRadioBypass.type = "radio"; dRadioBypass.name = uid + "_close_mode";
        dRadioBypass.value = "bypass"; dRadioBypass.checked = !igDisable;
        const dLblBypass = el("label", "", " " + zhPair("Bypass (ctrl+b)", "绕过（ctrl+b）"));
        dLblBypass.prepend(dRadioBypass);
        const dRadioDisable = document.createElement("input");
        dRadioDisable.type = "radio"; dRadioDisable.name = uid + "_close_mode";
        dRadioDisable.value = "disable"; dRadioDisable.checked = !!igDisable;
        const dLblDisable = el("label", "", " " + zhPair("Disable (ctrl+m)", "禁用（ctrl+m）"));
        dLblDisable.prepend(dRadioDisable);
        dRow.append(dLblBypass, dLblDisable);
        pop.append(dRow);
        dRadioBypass.addEventListener("change", applyAll);
        dRadioDisable.addEventListener("change", applyAll);

        /* 关键词筛选 */
        pop.append(el("div", "qgig-field-title", zhPair("Keyword filter", "关键词筛选")));
        const fInput = document.createElement("input");
        fInput.type = "text"; fInput.value = filter;
        fInput.placeholder = zhPair("Empty = no keyword limit", "留空 = 不限关键词");
        pop.append(fInput);
        let filterTimer = null;
        fInput.addEventListener("input", () => {
            if (filterTimer !== null) clearTimeout(filterTimer);
            filterTimer = setTimeout(applyAll, 200);
        });

        /* 快速筛选 */
        pop.append(el("div", "qgig-field-title", zhPair("Quick filter", "快速筛选")));
        const quickContainer = el("div", "qgig-section");
        Object.assign(quickContainer.style, { position: "relative", width: "100%" });
        const quickTrigger = el("div", "");
        Object.assign(quickTrigger.style, {
            width: "100%", padding: "5px 8px", fontSize: "13px",
            background: "var(--comfy-input-bg,#1e1e1e)", border: "1px solid var(--border-color,#555)",
            borderRadius: "4px", color: "var(--input-text,#e0e0e0)", boxSizing: "border-box",
            cursor: "pointer", display: "flex", alignItems: "center", gap: "6px", userSelect: "none",
        });
        const quickText = el("span", "");
        quickText.style.flex = "1";
        const quickArrow = el("span", "", "▾");
        Object.assign(quickArrow.style, {
            marginLeft: "auto", fontSize: "11px", color: "var(--descrip-text,#aaa)",
        });
        quickTrigger.append(quickText, quickArrow);
        quickContainer.append(quickTrigger);

        let quickPanel = null;
        let quickPanelSig = "";
        updateQuickFilter = () => {
            const groups = matchingGroups();
            const count = groups.filter((g) => selectedGroups === null || selectedGroups.has(g.selectionKey)).length;
            quickText.textContent = zhPair(`Selected ${count} / ${groups.length} groups`,
                `已选 ${count} / ${groups.length} 个组`);
            if (!quickPanel) return;
            const sig = JSON.stringify(groups.map((g) => [g.selectionKey, g.title, selectedGroups?.has(g.selectionKey)]));
            if (sig === quickPanelSig) return;
            quickPanelSig = sig;
            const scrollTop = quickPanel.scrollTop;
            quickPanel.innerHTML = "";

            const selectAllRow = el("label", "");
            Object.assign(selectAllRow.style, {
                position: "sticky", top: "0", zIndex: "1", display: "flex",
                alignItems: "center", gap: "8px", padding: "9px 8px", marginBottom: "4px",
                fontSize: "13px", fontWeight: "bold",
                background: "var(--qgig-select-all-bg-val)", color: "var(--input-text,#e0e0e0)",
                borderBottom: "1px solid var(--qgig-list-divider-val)", cursor: "pointer",
            });
            const selectAll = document.createElement("input");
            selectAll.type = "checkbox";
            selectAll.checked = groups.length > 0 && count === groups.length;
            selectAll.indeterminate = count > 0 && count < groups.length;
            selectAll.disabled = groups.length === 0;
            Object.assign(selectAll.style, { margin: "0", flexShrink: "0", cursor: "pointer" });
            selectAllRow.append(selectAll, document.createTextNode(zhPair("Select all", "全选")));
            selectAll.addEventListener("change", () => {
                if (selectedGroups === null) selectedGroups = new Set(rawGroups().map((g) => g.selectionKey));
                for (const g of groups) {
                    if (selectAll.checked) selectedGroups.add(g.selectionKey);
                    else selectedGroups.delete(g.selectionKey);
                }
                applyAll();
            });
            quickPanel.append(selectAllRow);

            for (const g of groups) {
                const item = el("label", "");
                Object.assign(item.style, {
                    display: "flex", alignItems: "center", gap: "8px",
                    padding: "5px 8px", cursor: "pointer", fontSize: "13px",
                });
                item.addEventListener("mouseenter", () => { item.style.background = "var(--qgig-list-hover-val)"; });
                item.addEventListener("mouseleave", () => { item.style.background = "transparent"; });
                const checkbox = document.createElement("input");
                checkbox.type = "checkbox";
                checkbox.checked = selectedGroups === null || selectedGroups.has(g.selectionKey);
                Object.assign(checkbox.style, { margin: "0", flexShrink: "0", cursor: "pointer" });
                item.append(checkbox);
                const text = el("span", "");
                text.style.color = "var(--input-text,#e0e0e0)";
                if (g.graph !== app.graph) text.append(el("span", "qgig-sub", "↳ "));
                text.append(document.createTextNode(g.title));
                item.append(text);
                checkbox.addEventListener("change", () => {
                    if (selectedGroups === null) selectedGroups = new Set(rawGroups().map((g) => g.selectionKey));
                    if (checkbox.checked) selectedGroups.add(g.selectionKey);
                    else selectedGroups.delete(g.selectionKey);
                    applyAll();
                });
                quickPanel.append(item);
            }
            if (!groups.length) {
                const none = el("div", "", zhPair("No matching groups", "无匹配的组"));
                Object.assign(none.style, { padding: "8px", fontSize: "13px", color: "var(--descrip-text,#aaa)" });
                quickPanel.append(none);
            }
            quickPanel.scrollTop = scrollTop;
        };
        quickTrigger.addEventListener("click", (e) => {
            e.stopPropagation();
            if (quickPanel) { quickPanel.remove(); quickPanel = null; return; }
            rawGroups(true);
            quickPanel = el("div", "");
            Object.assign(quickPanel.style, {
                position: "absolute", left: "0px", right: "0px",
                top: quickContainer.offsetTop + quickContainer.offsetHeight + 2 + "px",
                height: "180px",
                background: "var(--comfy-input-bg,#1e1e1e)",
                border: "1px solid var(--border-color,#555)", borderRadius: "4px",
                zIndex: "100001", overflowY: "auto", overscrollBehavior: "contain",
                boxShadow: "0 4px 16px rgba(0,0,0,0.5)",
            });
            quickPanel.addEventListener("wheel", (e) => e.stopPropagation());
            pop.append(quickPanel);
            quickPanelSig = "";
            updateQuickFilter();
        });
        updateQuickFilter();
        pop.append(quickContainer);

        const closeQuickPanel = (e) => {
            if (quickPanel && !quickContainer.contains(e.target) && !quickPanel.contains(e.target)) {
                quickPanel.remove();
                quickPanel = null;
            }
        };
        document.addEventListener("mousedown", closeQuickPanel);

        /* 切换模式 */
        pop.append(el("div", "qgig-field-title", zhPair("Switch mode", "切换模式")));
        const mSelect = document.createElement("select");
        for (const [val, txtEn, txtZh] of [
            ["default", "Default", "默认"],
            ["always_one", "Always 1 on", "始终开启1个"],
            ["at_most_one", "At most 1 on", "最多开启1个"],
        ]) {
            const opt = document.createElement("option");
            opt.value = val;
            opt.textContent = zhPair(txtEn, txtZh);
            mSelect.append(opt);
        }
        mSelect.value = mode;
        pop.append(mSelect);
        mSelect.addEventListener("change", applyMode);

        /* 排序 */
        pop.append(el("div", "qgig-field-title", zhPair("Sort order", "排序")));
        const sSelect = document.createElement("select");
        for (const [val, txtEn, txtZh] of [
            ["position", "By position", "按位置"],
            ["alphabet", "By name", "按首字母"],
        ]) {
            const opt = document.createElement("option");
            opt.value = val;
            opt.textContent = zhPair(txtEn, txtZh);
            sSelect.append(opt);
        }
        sSelect.value = sortOrder;
        pop.append(sSelect);
        sSelect.addEventListener("change", applyAll);

        /* UI 组件大小 */
        pop.append(el("div", "qgig-field-title", zhPair("UI scale", "UI组件大小")));
        const scaleRow = el("div", "qgig-section");
        Object.assign(scaleRow.style, { display: "flex", alignItems: "center", gap: "10px" });
        const scaleInput = document.createElement("input");
        scaleInput.type = "range";
        scaleInput.min = "0.5"; scaleInput.max = "5.0"; scaleInput.step = "0.1";
        scaleInput.value = String(uiScale);
        Object.assign(scaleInput.style, {
            flex: "1", height: "4px", appearance: "none",
            background: "var(--border-color,#555)", borderRadius: "2px",
            outline: "none", cursor: "pointer",
        });
        const scaleVal = el("span", "", uiScale.toFixed(1) + "x");
        Object.assign(scaleVal.style, {
            minWidth: "36px", fontSize: "12px",
            color: "var(--descrip-text,#aaa)", textAlign: "right",
        });
        scaleRow.append(scaleInput, scaleVal);
        pop.append(scaleRow);
        scaleInput.addEventListener("input", () => {
            scaleVal.textContent = (parseFloat(scaleInput.value) || 1.0).toFixed(1) + "x";
            applyAll();
        });

        /* 修改文字颜色（界面深浅跟随 QG 配色，不再单独切换主题） */
        pop.append(el("div", "qgig-field-title", zhPair("Text colour", "修改文字颜色")));
        const colorRow = el("div", "qgig-section");
        Object.assign(colorRow.style, { display: "flex", alignItems: "center", gap: "8px", marginBottom: "4px" });
        const cInput = document.createElement("input");
        cInput.type = "color"; cInput.value = nameColor;
        Object.assign(cInput.style, {
            width: "36px", height: "28px", padding: "0",
            border: "1px solid var(--border-color,#555)", borderRadius: "4px",
            background: "var(--comfy-input-bg,#1e1e1e)", cursor: "pointer",
        });
        const cHex = document.createElement("input");
        cHex.type = "text"; cHex.value = nameColor;
        cHex.style.marginBottom = "0";
        colorRow.append(cInput, cHex);
        pop.append(colorRow);
        cInput.addEventListener("input", () => {
            nameColor = cInput.value;
            cHex.value = cInput.value;
            applyAll();
        });
        cHex.addEventListener("input", () => {
            if (/^#[0-9a-fA-F]{6}$/.test(cHex.value)) {
                nameColor = cHex.value.toLowerCase();
                cInput.value = nameColor;
                applyAll();
            }
        });

        document.body.append(pop);
        fInput.focus();
    }

    /* ------------------------------------------------ 外部状态同步 */
    let syncTimer = null;
    function scheduleStateSync() {
        if (!subscribed || document.hidden || syncTimer !== null) return;
        syncTimer = setTimeout(() => {
            syncTimer = null;
            if (!node.graph || document.hidden) return;
            const cachedAll = rawGroups(true);
            if (selectedGroups === null) {
                selectedGroups = new Set(cachedAll.map((g) => g.selectionKey));
                save();
            }
            const list = visible(cachedAll);
            const sig = list.map((g) => g.key).join("\x00");
            const stateSig = computeStateSig(list, cachedAll);
            const listChanged = sig !== lastSig;
            const stateChanged = stateSig !== lastStateSig;
            if (listChanged || stateChanged) {
                lastStateSig = stateSig;
                syncExternalState(cachedAll);
                lastSig = sig;
                updateDynamicStyles();
                buildDom(true);
            }
            updateQuickFilter?.();
        }, 30);
    }

    function onKeyDown(e) {
        if ((e.ctrlKey || e.metaKey) && ["m", "b", "M", "B"].includes(e.key)) {
            scheduleStateSync();
        }
    }

    function subscribeStateSync() {
        if (subscribed) return;
        subscribed = true;
        rawGroups(true);
        document.addEventListener("keydown", onKeyDown, true);
        document.addEventListener("pointerup", scheduleStateSync, true);
        document.addEventListener("click", scheduleStateSync, true);
        document.addEventListener("visibilitychange", scheduleStateSync);
        scheduleStateSync();
    }

    function unsubscribeStateSync() {
        subscribed = false;
        if (syncTimer !== null) { clearTimeout(syncTimer); syncTimer = null; }
        graphWatchers.forEach((stop) => stop());
        graphWatchers.clear();
        document.removeEventListener("keydown", onKeyDown, true);
        document.removeEventListener("pointerup", scheduleStateSync, true);
        document.removeEventListener("click", scheduleStateSync, true);
        document.removeEventListener("visibilitychange", scheduleStateSync);
        mountObserver.disconnect();
        if (mountFrame !== null) { cancelAnimationFrame(mountFrame); mountFrame = null; }
        if (gearTimer !== null) { clearInterval(gearTimer); gearTimer = null; }
        gearBtn.remove();
        if (_settingsCleanup) _settingsCleanup();
        document.getElementById(styleId)?.remove();
    }

    /* -------------------------------------------------------- 挂载 */
    const domWidget = node.addDOMWidget(DOM_WIDGET, "qg_ignore_groups", rootEl, {
        serialize: false,
        hideOnZoom: false,
        surfaces: { canvas: "shown", vueNode: "shown", panel: "never" },
    });
    if (domWidget?.visibility?.surfaces) {
        domWidget.visibility.surfaces.canvas = "shown";
        domWidget.visibility.surfaces.panel = "never";
        domWidget.visibility.surfaces.vueNode = "shown";
    }
    if (domWidget) {
        domWidget.serialize = false;
        domWidget.computeSize = () => [calcWidth(), calcHeight() + WIDGET_INSET];
    }
    node.computeSize = () => [calcWidth(), nodeHeight()];

    const origAdded = node.onAdded;
    node.onAdded = function () {
        const result = origAdded?.apply(this, arguments);
        mountObserver.observe(document.getElementById("graph-canvas-container") || document.body, {
            childList: true, subtree: true,
        });
        subscribeStateSync();
        updateDynamicStyles(true);
        scheduleDomMount();
        startGearWatch();
        // pinNodeSize 的 onNodeCreated 若在本扩展之后执行，会把新建节点的 size[1] 重置回
        // 尺寸表里的空态默认值（Vue 渲染器没有经典画布的 _arrangeWidgets 兜底，不会自愈）。
        // 加入图后按当前编组数再对一次尺寸。
        refresh(false);
        return result;
    };
    const origRemoved = node.onRemoved;
    node.onRemoved = function () {
        unsubscribeStateSync();
        return origRemoved?.apply(this, arguments);
    };

    node._qgShowIgnoreGroupsSettings = showSettings;
    node._qgSyncIgnoreGroups = syncFromProps;
    node._qgClassicGearCenter = () => gearCenter(node.size?.[0] || 0);
    node._qgClassicGearHit = hitsClassicGear;

    updateDynamicStyles(true);
    subscribeStateSync();
    refresh(true);
    startGearWatch();
    lastStateSig = computeStateSig(visible());
    try { node.setSize?.([calcWidth(), nodeHeight()]); } catch (_) {}
    requestAnimationFrame(() => {
        rootEl.style.visibility = "visible";
        // 首帧再对一次高度：此时 pinNodeSize 的 onNodeCreated 已执行完
        try {
            node.setSize?.([Math.max(280, Number(node.size?.[0]) || calcWidth(), calcWidth()), nodeHeight()]);
        } catch (_) {}
    });

    // 卡片到位前短时兜底重挂
    let ticks = 0;
    const sweep = () => {
        if (node.isAdded?.() === false || ++ticks > 36) return;
        if (!rootEl.isConnected && !node.widgets?.some((w) => w.name === DOM_WIDGET)) {
            const fallback = node.addDOMWidget?.(DOM_WIDGET, "qg_ignore_groups", rootEl, {
                serialize: false, hideOnZoom: false,
                surfaces: { canvas: "shown", vueNode: "shown", panel: "never" },
            });
            if (fallback) fallback.serialize = false;
        }
        requestAnimationFrame(sweep);
    };
    requestAnimationFrame(sweep);
}

function mount(node) {
    ensureStyle();
    if (node.__qgIgnoreGroups) return;
    // 标题栏颜色完全跟随 QG 主题，不再硬编码蓝灰。
    buildController(node);
    node.__qgIgnoreGroups = true;
}

function bindNode(nodeType) {
    chainCallback(nodeType.prototype, "onNodeCreated", function () { mount(this); });
    chainCallback(nodeType.prototype, "onConfigure", function () {
        if (this.__qgIgnoreGroups) this._qgSyncIgnoreGroups?.();
        else mount(this);
    });
    chainCallback(nodeType.prototype, "onAdded", function () { mount(this); });
    chainCallback(nodeType.prototype, "getExtraMenuOptions", function (canvas, options) {
        options.unshift({
            content: zhPair("⚙  Ignore Groups Settings", "⚙  忽略多组 设置"),
            callback: () => {
                this._qgShowIgnoreGroupsSettings?.(
                    Math.round(innerWidth / 2 - 130),
                    Math.round(innerHeight / 2 - 200)
                );
            },
        });
    });
}

app.registerExtension({
    name: "QG.IgnoreGroups",
    beforeRegisterNodeDef(nodeType, nodeData) {
        if (nodeData?.name !== NODE_TYPE) return;
        bindNode(nodeType);
    },
});
