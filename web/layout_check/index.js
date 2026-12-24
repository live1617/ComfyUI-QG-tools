// 画布右键「QG 检查布局」：把让工作流难读的地方列出来，只报告、不移动任何东西。
// 检查项：节点重叠、分组交叉、预览 / 保存节点下方空间不够、连线被别的节点挡住、
// 连线往回绕、节点散落在分组外、分组 / 缩放太小、缺少工作流说明卡；顶层图与子图
// 都会查。判定逻辑在 shared/layout_check.mjs（纯函数，可在 node 下断言），这里只负责
// 读画布、画面板和跳转。

import { app } from "/scripts/app.js";
import { zhPair } from "../shared/zh.mjs?v=202612241340";
import { ISSUE_ORDER, inspectGraph, groupIssues, freeViewport } from "../shared/layout_check.mjs?v=202612241340";

const STYLE_ID = "qgtools-layout-check-style";
const PANEL_WIDTH = 348;
// 跑完之后会变高、可能盖住下面节点的核心节点。
const GROWERS = new Set([
    "PreviewImage",
    "SaveImage",
    "SaveAnimatedWEBP",
    "SaveAnimatedPNG",
    "SaveWEBM",
    "SaveVideo",
    "PreviewAny",
    "PreviewAudio",
]);
const STICKY_TYPES = new Set(["QG_Note", "Note", "MarkdownNote"]);

// 列表里的分类标题：[英文, 中文]。
const KIND_TEXT = {
    overlap: ["Overlapping nodes", "节点重叠"],
    "group-overlap": ["Groups overlap", "分组交叉"],
    "under-grower": ["Under a node that grows", "预览节点下方空间不足"],
    "wire-behind-node": ["Wire behind a node", "连线被节点挡住"],
    "wire-backward": ["Wire runs backwards", "连线往回绕"],
    "no-groups": ["No groups", "没有分组"],
    "loose-node": ["Outside every group", "节点不在分组里"],
    zoom: ["Zoomed out too far", "缩放过小"],
    "no-note": ["No Workflow Note", "缺少工作流说明"],
};

let panel = null;
let listEl = null;
let countEl = null;
const state = { issues: [] };

// 新版前端的 pos / size / _bounding 是 Float32/64Array，不是 Array，
// 不能只认 Array.isArray；这里统一读成 [x, y] 或 [x, y, w, h]。
const isList = (value) =>
    Array.isArray(value) ||
    (value !== null &&
        typeof value === "object" &&
        typeof value.length === "number" &&
        typeof value.slice === "function");
const pairOf = (value) => {
    if (isList(value)) return [Number(value[0]) || 0, Number(value[1]) || 0];
    if (value && typeof value === "object") {
        return [Number(value.x ?? 0) || 0, Number(value.y ?? 0) || 0];
    }
    return [0, 0];
};
const quadOf = (value) => {
    if (isList(value)) {
        return [Number(value[0]) || 0, Number(value[1]) || 0, Number(value[2]) || 0, Number(value[3]) || 0];
    }
    return null;
};

const el = (tag, className, text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = text;
    return node;
};

// 图里的名字（节点名 / 分组名 / 子图名）原样显示，不让翻译器动它。
const rawName = (text) => {
    const span = el("span", "", String(text ?? ""));
    span.dataset.noI18n = "";
    span.setAttribute("translate", "no");
    return span;
};

const lookingCount = (count) => {
    if (count === 0) return zhPair("Nothing to fix", "没有要改的地方");
    if (count === 1) return zhPair("1 thing to look at", "1 处可以看一下");
    return zhPair(`${count} things to look at`, `${count} 处可以看一下`);
};

function ensureStyle() {
    if (document.getElementById(STYLE_ID)) return;
    const style = document.createElement("style");
    style.id = STYLE_ID;
    style.textContent = `
.qgtools-lc-panel{position:fixed;z-index:10040;display:flex;flex-direction:column;box-sizing:border-box;width:${PANEL_WIDTH}px;max-height:min(70vh,640px);overflow:hidden;border:1px solid var(--border-color,#3a3f44);border-radius:10px;background:var(--comfy-menu-bg,#1f2225);box-shadow:0 12px 36px rgba(0,0,0,.45);color:var(--input-text,#e6edf3);font-family:system-ui,-apple-system,"Segoe UI",sans-serif;font-size:12px;line-height:1.45}
.qgtools-lc-head{display:flex;align-items:center;gap:6px;padding:9px 8px 8px 12px;border-bottom:1px solid var(--border-color,#30363d)}
.qgtools-lc-head b{color:var(--fg-color,var(--input-text,#e6edf3));font-size:13px;font-weight:650;white-space:nowrap}
.qgtools-lc-count{margin-right:auto;min-width:0;overflow:hidden;color:var(--descrip-text,#9aa1a9);font-size:11px;white-space:nowrap;text-overflow:ellipsis}
.qgtools-lc-btn{flex:none;min-width:24px;height:24px;padding:0 5px;border:1px solid transparent;border-radius:6px;background:transparent;color:inherit;font:13px/1 system-ui;cursor:pointer}
.qgtools-lc-btn:hover{background:var(--comfy-input-bg,#2a2a33);border-color:var(--border-color,#3a3f44)}
.qgtools-lc-btn:focus-visible{outline:2px solid var(--qg-accent,#2bb3a3);outline-offset:-1px}
.qgtools-lc-list{flex:1 1 auto;min-height:0;overflow:auto;padding:2px 0 6px}
.qgtools-lc-list h4{display:flex;align-items:center;gap:6px;margin:10px 12px 3px;color:var(--descrip-text,#9aa1a9);font-size:11px;font-weight:600}
.qgtools-lc-list h4 i{font-style:normal;font-weight:500;opacity:.75}
.qgtools-lc-row{display:block;box-sizing:border-box;width:100%;margin:0;padding:5px 12px 5px 9px;border:0;border-left:3px solid transparent;background:transparent;color:inherit;font:inherit;font-size:12px;line-height:1.4;text-align:left;cursor:pointer}
.qgtools-lc-row:hover{background:var(--comfy-input-bg,#2a2a33)}
.qgtools-lc-row.is-picked{border-left-color:var(--qg-accent,#2bb3a3);background:var(--qg-accent-fade,rgba(0,180,170,.16))}
.qgtools-lc-row:focus-visible{outline:2px solid var(--qg-accent,#2bb3a3);outline-offset:-2px}
.qgtools-lc-row small{display:block;margin-top:1px;color:var(--descrip-text,#9aa1a9);font-size:11px}
.qgtools-lc-row.is-info{cursor:default}
.qgtools-lc-row.is-info:hover{background:transparent}
.qgtools-lc-clean{padding:12px 12px 6px;color:inherit}
.qgtools-lc-clean small{display:block;margin-top:2px;color:var(--descrip-text,#9aa1a9);font-size:11px}
.qgtools-lc-foot{padding:7px 12px 9px;border-top:1px solid var(--border-color,#30363d);color:var(--descrip-text,#9aa1a9);font-size:11px}
`;
    document.head.append(style);
}

// ---------- 读画布 ----------

function nodeRole(type) {
    if (type === "Reroute") return "reroute";
    if (/WorkflowNote(Tile)?$/.test(type)) return "note";
    if (/Callout(Tile)?$/.test(type)) return "callout";
    if (STICKY_TYPES.has(type)) return "note";
    return null;
}

function readNodes(graph) {
    const LG = globalThis.LiteGraph;
    const defaultTitle = Number.isFinite(LG?.NODE_TITLE_HEIGHT) ? LG.NODE_TITLE_HEIGHT : 30;
    const noTitle = LG?.NO_TITLE;
    const collapsedWidth = Number.isFinite(LG?.NODE_COLLAPSED_WIDTH) ? LG.NODE_COLLAPSED_WIDTH : 80;
    const nodes = [];
    for (const node of graph?._nodes ?? graph?.nodes ?? []) {
        if (!node || node.id === undefined || node.id === null) continue;
        const type = String(node.type ?? "");
        const role = nodeRole(type);
        if (role === "reroute") continue;
        const collapsed = Boolean(node.flags?.collapsed);
        const titleMode = node.title_mode ?? node.constructor?.title_mode;
        const titleH = noTitle !== undefined && titleMode === noTitle ? 0 : defaultTitle;
        const size = pairOf(node.size);
        const pos = pairOf(node.pos);
        const width = collapsed
            ? (Number.isFinite(node._collapsed_width) ? node._collapsed_width : collapsedWidth)
            : (size[0] > 0 ? size[0] : 0);
        const height = collapsed ? 0 : (size[1] > 0 ? size[1] : 0);
        nodes.push({
            id: node.id,
            x: pos[0],
            y: pos[1],
            w: width,
            h: height,
            titleH,
            grows: GROWERS.has(type),
            role,
        });
    }
    return nodes;
}

function readGroups(graph) {
    const groups = [];
    for (const group of graph?.groups ?? graph?._groups ?? []) {
        if (!group || group.id === undefined || group.id === null) continue;
        const box = quadOf(group._bounding);
        const pos = pairOf(group.pos);
        const size = pairOf(group.size);
        const x = box ? box[0] : pos[0];
        const y = box ? box[1] : pos[1];
        const w = Math.max(0, box ? box[2] : size[0]);
        const h = Math.max(0, box ? box[3] : size[1]);
        groups.push({ id: group.id, x, y, w, h });
    }
    return groups;
}

function connectionPoint(node, isInput, slot) {
    if (typeof node?.getConnectionPos !== "function") return null;
    const point = node.getConnectionPos(Boolean(isInput), Number.isFinite(slot) ? slot : 0);
    if (!point || point.length < 2) return null;
    const x = Number(point[0]);
    const y = Number(point[1]);
    return Number.isFinite(x) && Number.isFinite(y) ? [x, y] : null;
}

function reroutePath(graph, link) {
    const via = [];
    let id = link.parentId;
    let guard = 0;
    while (id !== undefined && id !== null && guard < 64) {
        const reroute = graph?.reroutes?.get?.(id) ?? graph?._reroutes?.get?.(id);
        if (!reroute) break;
        via.unshift(pairOf(reroute.pos));
        id = reroute.parentId;
        guard += 1;
    }
    return via;
}

function readLinks(graph) {
    const LG = globalThis.LiteGraph;
    const mode = app.canvas?.links_render_mode;
    if (LG?.HIDDEN_LINK !== undefined && mode === LG.HIDDEN_LINK) {
        return { links: [], linkStyle: "spline" };
    }
    const linkStyle = mode === 0 ? "straight" : mode === 1 ? "linear" : "spline";
    const raw = graph?.links && typeof graph.links.values === "function"
        ? [...graph.links.values()]
        : Object.values(graph?.links ?? {});
    const links = [];
    for (const link of raw) {
        if (!link) continue;
        const from = graph.getNodeById?.(link.origin_id);
        const to = graph.getNodeById?.(link.target_id);
        if (!from || !to) continue;
        const start = connectionPoint(from, false, link.origin_slot);
        const end = connectionPoint(to, true, link.target_slot);
        if (!start || !end) continue;
        links.push({
            id: link.id,
            from: from.id,
            to: to.id,
            points: [start, ...reroutePath(graph, link), end],
        });
    }
    return { links, linkStyle };
}

// 说明卡有没有填过：控件 note 是 JSON，标题与正文都有字才算填好。
function noteState(graph) {
    for (const node of graph?._nodes ?? graph?.nodes ?? []) {
        if (!node || !/WorkflowNote(Tile)?$/.test(String(node.type ?? ""))) continue;
        const widget = (node.widgets ?? []).find((item) => item && item.name === "note");
        let value = widget?.value;
        let parsed = value;
        if (typeof value === "string") {
            try {
                parsed = value.trim() ? JSON.parse(value) : {};
            } catch {
                parsed = {};
            }
        }
        const title = typeof parsed?.title === "string" ? parsed.title.trim() : "";
        const body = typeof parsed?.body === "string" ? parsed.body.trim() : "";
        return { state: title && body ? "ok" : "empty", id: node.id };
    }
    return { state: "none", id: null };
}

function readGraphSpec(graph, topLevel) {
    const { links, linkStyle } = readLinks(graph);
    const spec = {
        nodes: readNodes(graph),
        groups: readGroups(graph),
        links,
        linkStyle,
        topLevel,
    };
    if (topLevel) {
        spec.zoom = Number(app.canvas?.ds?.scale);
        spec.note = noteState(graph);
    }
    return spec;
}

function collectGraphs() {
    const root = app.rootGraph ?? app.graph;
    if (!root) return [];
    const entries = [{ graph: root, path: [] }];
    const seen = new Set([root]);
    const walk = (parent, parentPath) => {
        const subs = parent?.subgraphs;
        const iterable = typeof subs?.values === "function" ? subs.values() : Array.isArray(subs) ? subs : [];
        for (const sub of iterable) {
            if (!sub || seen.has(sub)) continue;
            seen.add(sub);
            const label = sub.name || zhPair("Subgraph", "子图");
            const path = [...parentPath, label];
            entries.push({ graph: sub, path });
            walk(sub, path);
        }
    };
    walk(root, []);
    return entries;
}

function inspectCurrent() {
    const out = [];
    for (const { graph, path } of collectGraphs()) {
        const spec = readGraphSpec(graph, path.length === 0);
        for (const issue of inspectGraph(spec)) {
            out.push({ ...issue, graph, path });
        }
    }
    const order = (kind) => {
        const index = ISSUE_ORDER.indexOf(kind);
        return index < 0 ? ISSUE_ORDER.length : index;
    };
    return out.sort((a, b) => order(a.kind) - order(b.kind));
}

// ---------- 名称与描述 ----------

function nodeTitle(graph, id) {
    const node = graph?.getNodeById?.(id);
    return node?.getTitle?.() ?? node?.title ?? String(id);
}

function groupTitle(graph, id) {
    const groups = graph?.groups ?? graph?._groups ?? [];
    const group = groups.find((item) => item && item.id === id);
    return group?.title || zhPair("Group", "分组");
}

function describeIssue(issue) {
    const { graph } = issue;
    const main = [];
    const sub = [];
    const live = (issue.wires ?? 1) > 1
        ? [" · ", zhPair(`${issue.wires} wires`, `${issue.wires} 根线`)]
        : [];
    switch (issue.kind) {
        case "overlap":
            main.push(rawName(issue.nodes.map((id) => nodeTitle(graph, id)).join("  ×  ")));
            sub.push(zhPair("Title bars count too", "标题栏也算在内"));
            break;
        case "group-overlap":
            main.push(rawName(issue.groups.map((id) => groupTitle(graph, id)).join("  ×  ")));
            sub.push(zhPair("One group crosses the other", "两个分组交叉了"));
            break;
        case "under-grower":
            main.push(rawName(nodeTitle(graph, issue.nodes[0])));
            sub.push(
                zhPair("Under ", "在 "),
                rawName(nodeTitle(graph, issue.nodes[1])),
                zhPair(` · gap ${issue.gap} px`, ` 下方 · 只隔了 ${issue.gap} 像素`),
            );
            break;
        case "wire-behind-node":
            main.push(rawName(`${nodeTitle(graph, issue.nodes[0])}  →  ${nodeTitle(graph, issue.nodes[1])}`));
            sub.push(
                zhPair("Behind: ", "被挡住："),
                rawName(issue.behind.map((id) => nodeTitle(graph, id)).join(", ")),
                ...live,
            );
            break;
        case "wire-backward":
            main.push(rawName(`${nodeTitle(graph, issue.nodes[0])}  →  ${nodeTitle(graph, issue.nodes[1])}`));
            sub.push(zhPair("Runs left of its start", "绕到了起点左边"), ...live);
            break;
        case "loose-node":
            main.push(rawName(nodeTitle(graph, issue.nodes[0])));
            sub.push(zhPair("Move it into a group", "把它放进一个分组"));
            break;
        case "no-groups":
            main.push(zhPair("Nothing here is in a group", "这里还没有分组"));
            sub.push(zhPair("Put each step in its own group", "按步骤把节点分进不同的组"));
            break;
        case "zoom":
            main.push(zhPair("Zoom: ", "缩放："), rawName(issue.zoom.toFixed(2)));
            sub.push(zhPair(
                `Below 0.60 the text on nodes stops drawing`,
                `低于 0.60 节点上的文字就不显示了`,
            ));
            break;
        case "no-note":
            main.push(issue.empty
                ? zhPair("The Workflow Note has no title or body", "工作流说明卡还没有标题或正文")
                : zhPair("Add a Workflow Note", "加一张工作流说明卡"));
            sub.push(zhPair("It tells people what the workflow does and how to run it", "它能告诉别人这份流程是做什么的、怎么用"));
            break;
        default:
            main.push(rawName(issue.kind));
    }
    if (issue.path?.length) {
        sub.push(sub.length ? " · " : "", zhPair("Inside: ", "内层："), rawName(issue.path.join(" › ")));
    }
    return { main, sub };
}

// ---------- 跳转 ----------

function jumpTo(issue) {
    const canvas = app.canvas;
    if (!canvas) return;
    const graph = issue.graph;
    if (graph && canvas.graph !== graph) {
        const root = app.rootGraph ?? app.graph;
        if (graph !== root && typeof canvas.openSubgraph === "function") {
            canvas.openSubgraph(graph);
        } else if (typeof canvas.setGraph === "function") {
            canvas.setGraph(graph);
        }
    }
    canvas.deselectAll?.();
    const picked = [];
    for (const id of issue.nodes ?? []) {
        const node = graph?.getNodeById?.(id);
        if (node) picked.push(node);
    }
    for (const id of issue.groups ?? []) {
        const groups = graph?.groups ?? graph?._groups ?? [];
        const group = groups.find((item) => item && item.id === id);
        if (group) picked.push(group);
    }
    if (picked.length) {
        if (typeof canvas.selectItems === "function") {
            canvas.selectItems(picked);
        } else if (typeof canvas.select === "function") {
            for (const item of picked) canvas.select(item);
        }
    }
    const focus = issue.focus;
    if (Array.isArray(focus) && focus.length >= 4) {
        const bounds = [focus[0], focus[1], focus[2] - focus[0], focus[3] - focus[1]];
        const view = canvas.canvas?.getBoundingClientRect?.();
        const panelBox = panel?.getBoundingClientRect?.();
        const viewport = freeViewport(view, panelBox);
        const options = viewport ? { zoom: 0.8, viewport } : { zoom: 0.8 };
        if (typeof canvas.animateToBounds === "function") {
            canvas.animateToBounds(bounds, options);
        } else if (typeof canvas.ds?.animateToBounds === "function") {
            canvas.ds.animateToBounds(bounds, () => canvas.setDirty?.(true, true), options);
        }
    }
    canvas.setDirty?.(true, true);
}

// ---------- 面板 ----------

function renderList() {
    if (!listEl || !countEl) return;
    const issues = inspectCurrent();
    state.issues = issues;
    listEl.replaceChildren();
    countEl.textContent = lookingCount(issues.length);
    if (!issues.length) {
        const clean = el("div", "qgtools-lc-clean", zhPair("Nothing to fix.", "没有要改的地方。"));
        clean.append(el("small", "", zhPair(
            "No overlaps, no blocked or backward wires, and every node sits in a group.",
            "没有重叠、没有被挡或往回绕的连线，节点都在分组里。",
        )));
        listEl.append(clean);
        return;
    }
    for (const [kind, items] of groupIssues(issues)) {
        const heading = el("h4");
        const label = KIND_TEXT[kind] ?? [kind, kind];
        heading.append(el("span", "", zhPair(label[0], label[1])), el("i", "", String(items.length)));
        listEl.append(heading);
        for (const issue of items) {
            const { main, sub } = describeIssue(issue);
            const canJump = Boolean(issue.focus || issue.nodes?.length || issue.groups?.length);
            const row = el(canJump ? "button" : "div", `qgtools-lc-row${canJump ? "" : " is-info"}`);
            if (canJump) row.type = "button";
            row.append(...main);
            if (sub.length) {
                const line = el("small");
                line.append(...sub);
                row.append(line);
            }
            if (canJump) {
                row.addEventListener("click", () => {
                    listEl.querySelector(".is-picked")?.classList.remove("is-picked");
                    row.classList.add("is-picked");
                    jumpTo(issue);
                });
            }
            listEl.append(row);
        }
    }
}

function onKeyDown(event) {
    if (event.key !== "Escape" || !panel) return;
    const target = event.target;
    if (target?.closest?.("input,textarea,select,[contenteditable]")) return;
    closeLayoutCheck();
}

function closeLayoutCheck() {
    if (!panel) return;
    panel.remove();
    panel = null;
    listEl = null;
    countEl = null;
    state.issues = [];
    window.removeEventListener("keydown", onKeyDown, true);
}

function openLayoutCheck() {
    closeLayoutCheck();
    ensureStyle();
    panel = el("div", "qgtools-lc-panel");
    panel.setAttribute("role", "dialog");
    panel.setAttribute("aria-label", zhPair("QG Check layout", "QG 检查布局"));

    const head = el("div", "qgtools-lc-head");
    const title = el("b", "", zhPair("Check layout", "检查布局"));
    countEl = el("span", "qgtools-lc-count", "");
    const again = el("button", "qgtools-lc-btn", "↻");
    again.type = "button";
    again.title = zhPair("Check again", "再查一次");
    again.setAttribute("aria-label", again.title);
    again.addEventListener("click", () => renderList());
    const close = el("button", "qgtools-lc-btn", "✕");
    close.type = "button";
    close.title = zhPair("Close", "关闭");
    close.setAttribute("aria-label", close.title);
    close.addEventListener("click", closeLayoutCheck);
    head.append(title, countEl, again, close);

    listEl = el("div", "qgtools-lc-list");
    const foot = el("div", "qgtools-lc-foot", zhPair(
        "Click an entry to jump to it. Nothing is moved.",
        "点一条可以跳过去看，不会挪动任何节点。",
    ));
    panel.append(head, listEl, foot);
    panel.addEventListener("pointerdown", (event) => event.stopPropagation());
    panel.addEventListener("wheel", (event) => event.stopPropagation(), { passive: true });

    const view = app.canvas?.canvas?.getBoundingClientRect?.();
    const right = view?.right ?? window.innerWidth;
    const left = Math.max(8, Math.min(right - PANEL_WIDTH - 16, window.innerWidth - PANEL_WIDTH - 8));
    const top = Math.max(8, (view?.top ?? 0) + 88);
    panel.style.left = `${Math.round(left)}px`;
    panel.style.top = `${Math.round(top)}px`;
    document.body.append(panel);
    window.addEventListener("keydown", onKeyDown, true);
    renderList();
}

function menuItems() {
    return [{ content: zhPair("QG Check layout", "QG 检查布局"), callback: openLayoutCheck }];
}

app.registerExtension({
    name: "QG.LayoutCheck",
    commands: [
        {
            id: "QG.CheckLayout",
            label: zhPair("QG: Check layout", "QG：检查布局"),
            function: openLayoutCheck,
        },
    ],
    getCanvasMenuItems() {
        return menuItems();
    },
    afterConfigureGraph() {
        closeLayoutCheck();
    },
});

// 测试钩子：真机探针与排障用。
window.__qgLayoutCheck = {
    open: openLayoutCheck,
    close: closeLayoutCheck,
    inspect: inspectCurrent,
    menuItems,
    analyze: inspectGraph,
};
