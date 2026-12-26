/**
 * QG 切块拼回(高级)（QG_TileMerge）前端折叠：把「高级 / 诊断」类控件收进一个开关里。
 *
 * 常显：融合方式、校色方式。其余 8 项（校色强度、融合强度、整图颜色对齐、
 * 配准方式、最大配准位移、接缝方式、接缝渐变带宽、边缘暗带修复）默认收起。
 *
 * 收起的控件仍然留在 node.widgets 数组里（只收起渲染，值不动），
 * 因此 widgets_values 的顺序不变，旧工作流照常读、执行参数不受影响。
 * 折叠开关本身 serialize:false 且追加在数组末尾，不占 widgets_values 的位置。
 *
 * 兼容两种渲染器（复用 shared/widget_visibility.mjs）：
 *   - 经典画布按 computeSize / draw 排版 → 归零 computeSize、置空 draw；
 *   - Nodes 2.0（Vue）按 widget.options.hidden 过滤 → 同步置 true。
 */

import { app } from "/scripts/app.js";
import { chainCallback } from "../shared/index.mjs?v=202612252314";
import { wantsChinese } from "../shared/zh.mjs?v=202612252314";
import {
    hideWidget,
    showWidget,
} from "../shared/widget_visibility.mjs?v=202612252314";

const NODE_TYPE = "QG_TileMerge";
const TOGGLE_NAME = "tile_merge_advanced";
const PROP_KEY = "qg_tile_merge_advanced";

// 收进折叠区的控件（其余常显：融合方式、校色方式）
const FOLDED = [
    "color_strength",
    "blend_strength",
    "final_wavelet",
    "align_mode",
    "max_align_shift",
    "seam_mode",
    "blend_band",
    "edge_fix",
];

// ---------------------------------------------------------------- 节点逻辑
function widgetOf(node, name) {
    return (node.widgets || []).find((w) => w.name === name);
}

function nodeWidth(node) {
    return node.size?.[0] ?? node.computeSize?.()[0] ?? 300;
}

// 经典画布：控件行数变了要重设节点高度。
// Nodes 2.0：Vue 外壳自己跟着控件列表重排，setSize 兜底也不冲突。
function fitNodeHeight(node) {
    const natural = node.computeSize?.();
    if (!natural) return;
    const width = nodeWidth(node);
    const height = natural[1];
    if (!Number.isFinite(height)) return;
    try {
        node.setSize?.([width, height]);
    } catch { /* 某些渲染器只读 size：忽略，交给外壳自排 */ }
}

function readExpanded(node) {
    const props = node.properties || {};
    return props[PROP_KEY] === true;
}

function applyFold(node, expanded) {
    let changed = false;
    for (const name of FOLDED) {
        const widget = widgetOf(node, name);
        if (widget && (expanded ? showWidget(widget) : hideWidget(widget))) changed = true;
    }
    if (changed) {
        fitNodeHeight(node);
        app.graph?.setDirtyCanvas?.(true, true);
    }
    return changed;
}

// 把折叠开关追加到 widgets 数组末尾（不影响已有序控件的下标）。
function ensureToggle(node) {
    if (widgetOf(node, TOGGLE_NAME)) return;
    const zh = wantsChinese();
    const toggle = node.addWidget(
        "toggle",
        TOGGLE_NAME,
        readExpanded(node),
        (value) => {
            const props = node.properties || (node.properties = {});
            props[PROP_KEY] = !!value;
            applyFold(node, !!value);
        },
        { on: zh ? "展开" : "on", off: zh ? "收起" : "off" }
    );
    if (!toggle) return;
    toggle.serialize = false;
    // ComfyUI 导出 API prompt 时看 options.serialize（工作流存档看 widget.serialize），
    // 两处都关掉：开关只属于前端界面，不进入存档也不进入执行参数。
    if (!toggle.options) toggle.options = {};
    toggle.options.serialize = false;
    toggle.label = zh ? "高级选项" : "Advanced options";
    toggle.tooltip = zh
        ? "展开 / 收起强度微调、配准、接缝与边缘修复等高级参数"
        : "Expand / collapse strength, alignment, seam and edge-repair options";
}

function hookNode(node) {
    ensureToggle(node);
    const expanded = readExpanded(node);
    const toggle = widgetOf(node, TOGGLE_NAME);
    if (toggle) toggle.value = expanded;
    applyFold(node, expanded);
    // 首次进入画布时部分前端会延迟重建 options，下一帧再钉一次
    requestAnimationFrame(() => {
        applyFold(node, readExpanded(node));
    });
}

app.registerExtension({
    name: "QG.tools.tileMergeFold",
    beforeRegisterNodeDef(nodeType, nodeData) {
        if (nodeData?.name !== NODE_TYPE) return;

        chainCallback(nodeType.prototype, "onNodeCreated", function () {
            hookNode(this);
        });

        // 读档走 configure：状态从 node.properties 恢复（默认仍是收起）
        chainCallback(nodeType.prototype, "onConfigure", function () {
            hookNode(this);
        });
    },
});
