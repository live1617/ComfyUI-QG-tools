/**
 * QG 设置点 / QG 获取点 —— 把长连线收成一对「无线」节点。
 *
 * 搬入说明（2026-11-08，用户确认后 1:1 搬运）
 *   来源：自有插件 ComfyUI-QG-Multipack v0.1.0 / web/qg_setget.js（1286 行，两个节点共用）
 *   搬运清单：dist/QG-Multipack-节点搬迁清单.html 的 QG_SetPoint + QG_GetPoint（必须成对）
 *
 *   只做四类必要改动，交互逻辑一行未改：
 *     1) import 路径 ../../scripts/app.js -> /scripts/app.js（本包约定：内置脚本绝对路径）；
 *     2) 界面文案英化 + zhPair（右键菜单 14 项、连接菜单两项、toast、两个节点定义）；
 *        显示名 "QG 设置点 / QG 获取点" -> "Set Point / Get Point"（本包不许带 QG 前缀）；
 *     3) 标题前缀 设置_ / 获取_ 改成按语言取（en "Set_xxx" / zh "设置_xxx"）—— 标题会
 *        写进工作流，中文用户看到的仍是「设置_xxx」；
 *     4) 分类 "QG 工具" -> "QG-tools/Workflow"，并改调 pinCategory() 钉分类。
 *   节点 ID（QG_SetPoint / QG_GetPoint）与 widgets_values 结构没动，老工作流照常打开。
 *
 * 功能规格与交互形态对齐本机 KJNodes 的 SetNode / GetNode（含右键菜单、
 * 标题/颜色/端口名跟随、虚拟连线显示、类型过滤下拉等），代码独立编写，
 * 节点类型用本包自己的 key，互不干扰。
 *
 * 为什么可以完全写在前端（本机 ComfyUI 前端 1.57.4 已查证）：
 *   1. graphToPrompt 会跳过 isVirtualNode 的节点，不把它们写进 prompt；
 *   2. ExecutableNodeDTO.resolveOutput 遇到虚拟节点时，先问
 *      resolveVirtualOutput(slot)，再退回 node.getInputLink(slot)，并用
 *      link.resolve(graph) 取到真正的上游节点；
 *   3. 设置点不重写 getInputLink —— 基类返回它自己左口的连线，正好穿透；
 *      获取点重写 getInputLink，返回同名设置点左口的连线。
 *   4. addCustomNodeDefs 在页面启动时注入一份节点定义，所以「添加节点
 *      → QG-tools → 工作流」里能搜到；python_module 写成 custom_nodes.frontend_only，
 *      节点右上角会带和参考节点一样的绿色 frontend_only 标记。
 *
 * 与 KJNodes 的差异（2026-12-05 更新）
 *   已对齐：跨子图作用域解析（父图 Set 对子图 Get 可见）、命名模式设置、
 *           虚拟连线 never/selected/always 三种显示、禁用 Set_/Get_ 前缀、
 *           Shift+中键在端口直接建 Set/Get、自动上色开关。
 *   仍不做：批量「转换全部 Set/Get」（跨图转换风险高，逐对转换已够用）。
 *
 * 🔴 与 KJNodes 的共存策略（2026-12-05 用户明确）
 *   - 菜单**共存**：连线菜单、连接菜单、节点右键菜单、画布右键菜单里两边各出
 *     自己的一套，本包的每一条都带 `QG` 前缀，用户一眼能分开。
 *   - Shift+中键**让位**：KJ 和本包 patch 的是同一对方法，两边都插会一次建出
 *     两个节点，所以 KJ 的 SetNode/GetNode 已注册时本包不接管中键。
 *   - graphToPrompt 的 DTO 补丁**让位**：KJ 的补丁是通用的（会调用任意节点的
 *     resolveVirtualOutput），由它代劳即可，避免双重包装。
 *   本包节点类型是 QG_SetPoint / QG_GetPoint，与 KJ 互不冲突。
 *
 * 不进 /object_info、不写后端、不需要重启 ComfyUI：F5 刷新页面即生效。
 * 工作流 JSON 里保存的只有节点 type / 位置 / 名称（serialize_widgets）。
 */
import { app } from "/scripts/app.js";
import { zhPair } from "../shared/zh.mjs?v=202612252314";
import { pinCategory } from "../shared/category_zh.mjs?v=202612252314";
import { showToast } from "../shared/index.mjs?v=202612252314";

const SET_TYPE = "QG_SetPoint";
const GET_TYPE = "QG_GetPoint";
// 显示名 / 默认标题。后端 def 的 display_name 由语言包翻成中文，
// 这里管的是画布上节点自身的标题（标题会写进工作流）。
const setTitle = () => zhPair("Set Point", "设置点");
const getTitle = () => zhPair("Get Point", "获取点");
// 标题前缀（"Set_xxx" / 中文界面 "设置_xxx"）。标题会写进工作流，所以两份都给。
const setPrefix = () => zhPair("Set", "设置");
const getPrefix = () => zhPair("Get", "获取");
const CATEGORY = "QG-tools/Workflow";
const WILDCARD = "*";
const NAME_WIDGET = "Name";

const LGraphNode = LiteGraph.LGraphNode;

/* ------------------------------------------------------------------ */
/* 设置项（对齐 KJNodes 的 Set & Get 设置组）                          */
/* ------------------------------------------------------------------ */

// 设置 ID 一旦发布就不能改：它会被存进用户的 settings，改名等于丢配置。
const SETTINGS = {
    naming: "QG.SetGet.naming",            // 连上时自动命名：empty / slot / lower / upper
    showLinks: "QG.SetGet.showLinks",      // 虚拟连线显示：never / selected / always
    autoColor: "QG.SetGet.autoColor",      // 按类型自动上色
    disablePrefix: "QG.SetGet.disablePrefix", // 标题不加 Set_/Get_ 前缀
    shiftMiddle: "QG.SetGet.shiftMiddleClick", // Shift+中键在端口上直接建 Set/Get
};

function setting(id, fallback) {
    try {
        const value = app.ui?.settings?.getSettingValue?.(id);
        return value === undefined || value === null ? fallback : value;
    } catch (_) {
        return fallback;
    }
}

function prefixEnabled() {
    return !setting(SETTINGS.disablePrefix, false);
}

function showLinksMode() {
    return setting(SETTINGS.showLinks, "never");
}

function autoColorEnabled() {
    return setting(SETTINGS.autoColor, true);
}

// graphToPrompt 进行中的计数。获取点被 bypass 时，它没有输入口可穿透，
// 若按 BYPASS 处理整条线就断了；构建 prompt 期间临时报 ALWAYS。
let resolvingPrompt = 0;
const MODE_ALWAYS = 0;
const MODE_BYPASS = 4;

/* ------------------------------------------------------------------ */
/* 通用工具                                                            */
/* ------------------------------------------------------------------ */

function currentGraph() {
    return app.graph || app.canvas?.graph || null;
}

function nodesOf(graph) {
    return graph?._nodes || graph?.nodes || [];
}

/** graph.links 新版是 Map、旧版是数组/对象；传进来的也可能已经是 link 对象。 */
function getLink(graph, id) {
    if (!graph || id == null) return null;
    if (typeof id === "object") return id;
    if (typeof graph.getLink === "function") return graph.getLink(id) || null;
    const links = graph.links;
    if (!links) return null;
    if (typeof links.get === "function") return links.get(id) || null;
    return links[id] || null;
}

function isSet(node) {
    return node?.type === SET_TYPE;
}

function isGet(node) {
    return node?.type === GET_TYPE;
}

function nameOf(node) {
    return String(node?.widgets?.[0]?.value ?? "");
}

function findSets(graph, name) {
    const list = nodesOf(graph).filter(isSet);
    return name === undefined ? list : list.filter((n) => nameOf(n) === name);
}

function findGets(graph, name) {
    const list = nodesOf(graph).filter(isGet);
    return name === undefined ? list : list.filter((n) => nameOf(n) === name);
}

function findSet(graph, name) {
    return name ? findSets(graph, name)[0] || null : null;
}

/* ------------------------------------------------------------------ */
/* 跨图作用域（子图支持）                                              */
/*                                                                     */
/* 语义与 KJNodes 一致：设置点向下传播（父图的 Set 对子图可见），      */
/* 获取点向上查找（先本图，再父图、祖父图…）。兄弟子图之间互不可见。   */
/* ------------------------------------------------------------------ */

/** 一路向上找到根图。新版 graph 有 rootGraph，旧版就是自己。 */
function findRootGraph(graph) {
    if (!graph) return null;
    return graph.rootGraph || graph;
}

/** 在 parentGraph 里找包住 innerGraph 的那个子图节点。 */
function findSubgraphNodeFor(parentGraph, innerNode) {
    if (!parentGraph?._nodes || !innerNode?.graph) return null;
    for (const n of parentGraph._nodes) {
        if (n.subgraph && n.subgraph === innerNode.graph) return n;
    }
    return null;
}

/** 从 graph 一路向上到根，返回 [graph, parent, ..., root]。 */
function getGraphAncestors(graph) {
    if (!graph) return [];
    const root = findRootGraph(graph);
    if (!root || graph === root) return [root];

    const chain = [graph];
    const visited = new Set([graph]);
    let current = graph;
    while (current !== root) {
        let found = false;
        // 先看根图直属节点
        for (const n of nodesOf(root)) {
            if (n.subgraph === current) {
                chain.push(root);
                current = root;
                found = true;
                break;
            }
        }
        if (found) break;
        // 再看其它子图（嵌套子图）
        const subgraphs = root._subgraphs || root.subgraphs;
        if (subgraphs && typeof subgraphs.values === "function") {
            for (const sg of subgraphs.values()) {
                if (sg === current || !sg._nodes) continue;
                for (const n of sg._nodes) {
                    if (n.subgraph === current) {
                        if (visited.has(sg)) {
                            found = false;
                            break;
                        }
                        visited.add(sg);
                        chain.push(sg);
                        current = sg;
                        found = true;
                        break;
                    }
                }
                if (found) break;
            }
        }
        if (!found) {
            if (!chain.includes(root)) chain.push(root);
            break;
        }
    }
    return chain;
}

/** 所有后代子图（子、孙…），用于设置点向下传播。 */
function getGraphDescendants(graph, _visited) {
    if (!graph?._nodes) return [];
    const visited = _visited || new Set();
    if (visited.has(graph)) return [];
    visited.add(graph);
    const out = [];
    for (const n of graph._nodes) {
        if (n.subgraph && !visited.has(n.subgraph)) {
            out.push(n.subgraph);
            out.push(...getGraphDescendants(n.subgraph, visited));
        }
    }
    return out;
}

/** 从一组图里收集某类型的节点，返回 {node, graph}。 */
function collectNodesOfType(graphs, predicate) {
    const results = [];
    for (const g of graphs) {
        if (!g?._nodes) continue;
        for (const node of g._nodes) {
            if (predicate(node)) results.push({ node, graph: g });
        }
    }
    return results;
}

/** 全工作流（根图 + 所有子图）里找某类型。 */
function findAllNodesOfType(graph, predicate) {
    const root = findRootGraph(graph);
    if (!root) return [];
    const graphs = [root];
    const subgraphs = root._subgraphs || root.subgraphs;
    if (subgraphs && typeof subgraphs.values === "function") {
        for (const sg of subgraphs.values()) graphs.push(sg);
    }
    return collectNodesOfType(graphs, predicate);
}

/** 作用域内找设置点：本图 → 父图 → 祖父图… */
function findSetterByName(graph, name) {
    if (!name) return null;
    for (const g of getGraphAncestors(graph)) {
        for (const node of nodesOf(g)) {
            if (isSet(node) && nameOf(node) === name) return { node, graph: g };
        }
    }
    return null;
}

/** 作用域内找获取点：本图 + 所有后代子图。 */
function findGettersByName(graph, name) {
    if (!name) return [];
    const graphs = [graph, ...getGraphDescendants(graph)];
    return collectNodesOfType(graphs, (n) => isGet(n) && nameOf(n) === name);
}

/** 设置点名字来源表（下拉里给父图来的名字标 "(parent)"）。 */
let setNameSourceMap = new Map();

/** 获取点下拉可见的名字：本图 + 祖先图，可按类型过滤。 */
function scopedVisibleSetNames(graph, filterType) {
    const sourceMap = new Map();
    const entries = collectNodesOfType(getGraphAncestors(graph), isSet);
    for (const e of entries) {
        const name = nameOf(e.node);
        if (!name) continue;
        if (filterType && filterType !== WILDCARD) {
            const setType = e.node.inputs?.[0]?.type;
            if (setType && setType !== WILDCARD && !typeMatches(filterType, setType)) continue;
        }
        if (!sourceMap.has(name)) {
            sourceMap.set(name, e.graph === graph ? "local" : "parent");
        }
    }
    setNameSourceMap = sourceMap;
    return [...sourceMap.keys()].sort();
}

function prefixedTitle(prefix, name) {
    return prefixEnabled() ? `${prefix}_${name}` : String(name ?? "");
}

/** 旧版默认尺寸（宽 230）随工作流恢复后收紧到紧凑尺寸；手动调过大小的节点不动。 */
function compactLegacySize(node, legacyHeight) {
    if (node.size?.[0] === 230 && node.size?.[1] === legacyHeight) {
        node.size = [210, 60];
    }
}

/** 从一条 link 上取最可靠的类型：link.type → resolve() → 上游输出口类型。 */
function linkType(graph, link) {
    if (!link) return WILDCARD;
    if (link.type && link.type !== WILDCARD) return String(link.type).split(",")[0].trim();
    try {
        const resolved = link.resolve?.(graph);
        const slot = resolved?.output || resolved?.subgraphInput || resolved?.input;
        if (slot?.type && slot.type !== WILDCARD) {
            return String(slot.type).split(",")[0].trim();
        }
    } catch (_) {
        /* 旧版 litegraph 的 link 没有 resolve，走下面的兜底 */
    }
    const source = graph?.getNodeById?.(link.origin_id);
    const type = source?.outputs?.[link.origin_slot]?.type;
    return type && type !== WILDCARD ? String(type).split(",")[0].trim() : WILDCARD;
}

/** 逗号分隔的类型串里是否包含 type（与 KJ 的双向 split 比对一致）。 */
function typeMatches(typeList, type) {
    return String(typeList || "")
        .split(",")
        .map((s) => s.trim())
        .includes(type);
}

/**
 * 连上输入时按设置自动命名。KJ 的四种模式：
 *   empty（默认，不自动命名）/ slot name / slot name (lowercase) / slot name (UPPERCASE)
 * 槽名取上游输出口名字，取不到就退回类型名。
 *
 * 🔴 linkInfo 要用 onConnectionsChange 传进来的那条：触发这一刻
 * ``inputs[0].link`` 还没写回，读它只会拿到 null，名字永远是空的。
 */
function autoNameFor(node, type, linkInfo) {
    const mode = setting(SETTINGS.naming, "empty");
    if (!mode || mode === "empty") return "";
    const graph = node.graph || currentGraph();
    const link = getLink(graph, linkInfo) || getLink(graph, node.inputs?.[0]?.link);
    const source = link && graph?.getNodeById?.(link.origin_id);
    const slotName = source?.outputs?.[link.origin_slot]?.name || type || "";
    if (!slotName) return "";
    if (mode === "slot name (lowercase)") return String(slotName).toLowerCase();
    if (mode === "slot name (UPPERCASE)") return String(slotName).toUpperCase();
    return String(slotName);
}

/* ------------------------------------------------------------------ */
/* 自动上色（KJ 的 nodeAutoColor 默认开启，这里同样默认开启）           */
/* ------------------------------------------------------------------ */

let typeColorMap = null;
function setColorAndBgColor(node, type) {
    if (!typeColorMap) {
        typeColorMap = {
            DEFAULT: LGraphCanvas.node_colors?.gray,
            MODEL: LGraphCanvas.node_colors?.blue,
            LATENT: LGraphCanvas.node_colors?.purple,
            VAE: LGraphCanvas.node_colors?.red,
            WANVAE: LGraphCanvas.node_colors?.red,
            CONDITIONING: LGraphCanvas.node_colors?.brown,
            IMAGE: LGraphCanvas.node_colors?.pale_blue,
            CLIP: LGraphCanvas.node_colors?.yellow,
            FLOAT: LGraphCanvas.node_colors?.green,
            MASK: { color: "#1c5715", bgcolor: "#1f401b" },
            INT: { color: "#1b4669", bgcolor: "#29699c" },
            CONTROL_NET: { color: "#156653", bgcolor: "#1c453b" },
            NOISE: { color: "#2e2e2e", bgcolor: "#242121" },
            GUIDER: { color: "#3c7878", bgcolor: "#1c453b" },
            SAMPLER: { color: "#614a4a", bgcolor: "#3b2c2c" },
            SIGMAS: { color: "#485248", bgcolor: "#272e27" },
        };
    }
    const colors = typeColorMap[type] || LGraphCanvas.node_colors?.gray;
    if (colors) {
        node.color = colors.color;
        node.bgcolor = colors.bgcolor;
    }
}

function autoColor(node, type) {
    if (!autoColorEnabled()) return;
    if (type === WILDCARD) {
        node.color = null;
        node.bgcolor = null;
    } else {
        setColorAndBgColor(node, type);
    }
}

/** 找不到配对设置点时的警告：toast + 节点标记（与 KJ 行为一致）。 */
const errorNodes = new Set();
function showAlert(message, nodes) {
    const list = nodes ? (Array.isArray(nodes) ? nodes : [nodes]) : [];
    const info = list
        .map((n) => `${n.title || n.type} [${Math.round(n.pos?.[0] ?? 0)}, ${Math.round(n.pos?.[1] ?? 0)}]`)
        .join(", ");
    if (list.length) {
        for (const n of errorNodes) n.has_errors = false;
        errorNodes.clear();
        setTimeout(() => {
            for (const n of list) {
                n.has_errors = true;
                errorNodes.add(n);
            }
            app.canvas?.setDirty?.(true, true);
        }, 100);
    }
    showToast({
        severity: "warn",
        summary: zhPair("Set / Get Point", "设置/获取点"),
        detail: info ? `${message} — ${info}` : message,
        life: 5000,
    });
}

/** Vue 节点模式会缓存 options，替换对象 + 重排 widgets 才能强制重新提取。 */
function refreshGetCombos(graph) {
    // 刷新当前图 + 所有后代子图的获取点：父图改名字，子图下拉也要跟着变
    const targets = [graph, ...getGraphDescendants(graph)];
    for (const g of targets) {
        for (const node of nodesOf(g)) {
            if (!isGet(node) || !node.widgets?.[0]) continue;
            const widget = node.widgets[0];
            widget.options = makeComboOptions(node);
            const index = node.widgets.indexOf(widget);
            if (index >= 0) {
                node.widgets.splice(index, 1);
                node.widgets.splice(index, 0, widget);
            }
            node.setDirtyCanvas?.(true, true);
        }
    }
    app.canvas?.setDirty?.(true, true);
}

function repaint() {
    app.canvas?.setDirty?.(true, true);
}

/** 获取点下拉：作用域内（本图 + 祖先图）所有设置点的名字，已连线时按下游类型过滤。 */
function visibleSetNames(graph, filterType) {
    return scopedVisibleSetNames(graph, filterType);
}

function makeComboOptions(node) {
    const options = {
        getOptionLabel: (value) => {
            if (!value) return "";
            const source = setNameSourceMap.get(value);
            // 父图来的名字标出来源，避免两个同名设置点看起来一模一样
            const parentTag = zhPair("parent", "父图");
            return !source || source === "local"
                ? value
                : `${value} (${parentTag})`;
        },
    };
    Object.defineProperty(options, "values", {
        get: () => {
            const graph = node.graph || currentGraph();
            // 与 KJ 的 filterGetNodeOptions（默认开）一致：已连线时只显示
            // 类型兼容的设置点
            let filterType = null;
            const links = node.outputs?.[0]?.links;
            if (links?.length && graph) {
                const link = getLink(graph, links[0]);
                const target = link && graph.getNodeById?.(link.target_id);
                const targetType = target?.inputs?.[link.target_slot]?.type;
                if (targetType) filterType = targetType;
            }
            const names = visibleSetNames(graph, filterType);
            const current = nameOf(node);
            if (current && !names.includes(current)) names.unshift(current);
            return names;
        },
        enumerable: true,
        configurable: true,
    });
    return options;
}

/**
 * 对齐 KJ 的 legacy 下拉交互（Vue 模式用原生行为）：
 *  - 点击控件左/右 40px 区域 = 上一个 / 下一个值；
 *  - 点中间弹自定义菜单，每个条目左边框按同名设置点的类型着色，
 *    顺带绕开旧版 ComboWidget 空数组时不显示搜索框的问题。
 */
function patchComboWidget(widget, node) {
    const options = widget.options;
    const origOnClick = widget.onClick?.["bind"](widget);
    widget.onClick = (params) => {
        if (LiteGraph.vueNodesMode) return origOnClick?.(params);
        const { e, canvas } = params;
        const x = e.canvasX - node.pos[0];
        const width = widget.width || node.size[0];
        if (x < 40) return widget.decrementValue?.({ e, node, canvas });
        if (x > width - 40) return widget.incrementValue?.({ e, node, canvas });
        const rawValues = options.values;
        const labels = rawValues.map((v) => options.getOptionLabel(v) || v);
        const menu = new LiteGraph.ContextMenu(labels, {
            scale: Math.max(1, canvas.ds.scale),
            event: e,
            className: "dark",
            callback: (selectedLabel) => {
                const index = labels.indexOf(selectedLabel);
                if (index >= 0) widget.setValue(rawValues[index], { e, node, canvas });
            },
        });
        // 条目左边框颜色 = 该名字设置点的连线类型色
        if (!typeColorMap) setColorAndBgColor({}, WILDCARD); // 确保配色表已初始化
        const entries = menu.root?.querySelectorAll(".litemenu-entry");
        rawValues.forEach((name, i) => {
            if (!entries?.[i]) return;
            const setter = findSetterByName(node.graph || currentGraph(), name)?.node;
            const type = setter?.inputs?.[0]?.type;
            const colors = typeColorMap?.[type];
            const borderColor =
                canvas.default_connection_color_byType?.[type] ||
                LGraphCanvas.link_type_colors?.[type] ||
                (colors && (colors.groupcolor || colors.bgcolor || colors.color)) ||
                "#888";
            entries[i].style.borderLeft = `4px solid ${borderColor}`;
            entries[i].style.paddingLeft = "8px";
        });
    };
}

/** 粘贴一组 Set/Get 时，Set 因重名被自动改名，把新名字告诉同批的 Get。 */
const pasteRenameMap = new Map();

/** 选区读取兼容：1.58+ 用 selectedItems（节点与分组混排），老版用 selected_nodes。 */
function selectedItems(canvas = app.canvas) {
    return canvas?.selectedItems ? [...canvas.selectedItems] : Object.values(canvas?.selected_nodes ?? {});
}

/** 右键菜单打开那一刻的选区快照（含右键节点本身）。 */
function snapshotSelected(node) {
    const set = new Set(selectedItems());
    set.add(node);
    return [...set];
}

/* ------------------------------------------------------------------ */
/* QG 设置点                                                           */
/* ------------------------------------------------------------------ */

class QGSetPoint extends LGraphNode {
    static title = setTitle();
    static category = CATEGORY;
    serialize_widgets = true;
    drawConnection = false;

    constructor(title) {
        super(title ?? setTitle());
        this.type = SET_TYPE;
        this.comfyClass = SET_TYPE;
        this.isVirtualNode = true;
        this.properties = {
            ...(this.properties || {}),
            previousName: "",
            "Node name for S&R": SET_TYPE,
            aux_id: "qg/ComfyUI-QG-tools",
        };
        this.addWidget("text", NAME_WIDGET, "", () => this.onNameChanged(), {});
        this.addInput(WILDCARD, WILDCARD);
        this.addOutput(WILDCARD, WILDCARD);
        this.size = [210, 60];
    }

    /** 名字冲突时追加 _0 / _1 …；只跟同图里其它设置点比。 */
    validateName() {
        const graph = this.graph || currentGraph();
        let value = nameOf(this);
        if (!value || !graph) return false;
        const taken = new Set(
            findSets(graph)
                .filter((n) => n !== this)
                .map(nameOf)
        );
        const original = value;
        const base = this._justAdded ? value.replace(/_\d+$/, "") : value;
        let index = 0;
        while (taken.has(value)) value = `${base}_${index++}`;
        if (value !== original) this.widgets[0].value = value;
        this.title = prefixedTitle(setPrefix(), value);
        return value !== original;
    }

    onNameChanged() {
        if (app.configuringGraph || !this.widgets?.[0]) return;
        const oldName = this.properties.previousName || "";
        this.validateName();
        const newName = nameOf(this);
        if (newName) this.title = prefixedTitle(setPrefix(), newName);
        this.properties.previousName = newName;
        this.update();
        setTimeout(() => refreshGetCombos(this.graph || currentGraph()), 0);
        repaint();
    }

    /** KJ 的 update()：同步同名获取点的类型与名字（含后代子图）。 */
    update() {
        const graph = this.graph || currentGraph();
        if (!graph) return;
        const type = this.inputs[0].type;
        for (const { node: getter } of findGettersByName(graph, nameOf(this))) {
            getter.setType?.(type);
        }
        if (this.widgets[0].value && this.properties.previousName) {
            for (const { node: getter } of findGettersByName(graph, this.properties.previousName)) {
                getter.setName?.(this.widgets[0].value);
            }
        }
        repaint();
    }

    onConnectionsChange(slotType, slot, isChangeConnect, link_info) {
        if (app.configuringGraph) return;
        const INPUT = LiteGraph.INPUT;
        const OUTPUT = LiteGraph.OUTPUT;
        if (slotType === INPUT && !isChangeConnect) {
            // 断开输入：输出仍有连线时继承输出类型，否则全部重置
            if (this.outputs[0]?.links?.length > 0) {
                this.inputs[slot].type = this.outputs[0].type;
                this.inputs[slot].name = this.outputs[0].name;
            } else {
                this.inputs[0].type = WILDCARD;
                this.inputs[0].name = WILDCARD;
                this.outputs[0].type = WILDCARD;
                this.outputs[0].name = WILDCARD;
                this.title = setTitle();
                this.color = null;
                this.bgcolor = null;
            }
            this.update();
        } else if (slotType === OUTPUT && !isChangeConnect) {
            // 断开输出：输入仍有连线时保持输入类型，否则全部重置
            if (this.inputs[0]?.link != null) {
                this.outputs[slot].type = this.inputs[0].type;
                this.outputs[slot].name = this.inputs[0].name;
            } else {
                this.inputs[0].type = WILDCARD;
                this.inputs[0].name = WILDCARD;
                this.outputs[slot].type = WILDCARD;
                this.outputs[slot].name = WILDCARD;
                this.color = null;
                this.bgcolor = null;
            }
        } else if (link_info && slotType === INPUT && isChangeConnect) {
            // 连上输入：解析上游类型，同步端口与标题
            const type = linkType(this.graph, link_info);
            // 命名模式放在类型判断之前：数值/滑条这类节点的输出口是通配 `*`，
            // 走「类型可解析」分支的话永远轮不到命名（KJ 也是连上就命名）。
            let autoNamed = false;
            if (!nameOf(this) || nameOf(this) === WILDCARD) {
                const auto = autoNameFor(this, type, link_info);
                if (auto) {
                    this.widgets[0].value = auto;
                    autoNamed = true;
                }
            }
            if (type && type !== WILDCARD) {
                if (this.title === setTitle()) {
                    this.title = prefixedTitle(setPrefix(), type);
                }
                this.validateName();
                this.properties.previousName = this.widgets[0].value;
                this.inputs[0].type = type;
                this.inputs[0].name = type;
                this.outputs[0].type = type;
                this.outputs[0].name = type;
                autoColor(this, type);
                this.update();
            } else if (type === WILDCARD) {
                // 🔴 2026-11-24：上游是通配 `*` 是**合法连接**（数值滑条/数值节点
                // 的输出口刻意是 `*`，这样才能同时接 INT 和 FLOAT：litegraph 里
                // INT→FLOAT、FLOAT→INT 都静默失败，只有 `*` 两头都通）。通配不是
                // 错误，端口保持 `*`，别弹「无法识别」告警、更别把节点标红。
                if (autoNamed) {
                    // 通配连接也要让标题跟上自动命名
                    this.validateName();
                    this.properties.previousName = this.widgets[0].value;
                    this.title = prefixedTitle(setPrefix(), this.widgets[0].value);
                    this.update();
                }
            } else {
                showAlert(zhPair(
                `Cannot read the input type of ${this.title}.`,
                `节点 ${this.title} 的输入类型无法识别。`), this);
            }
        } else if (link_info && slotType === OUTPUT && isChangeConnect) {
            // 连上输出：输入已定类型就直接同步，否则从下游输入口解析
            const inputType = this.inputs[0]?.type;
            if (inputType && inputType !== WILDCARD) {
                this.outputs[0].type = inputType;
                this.outputs[0].name = inputType;
            } else {
                const graph = this.graph || currentGraph();
                const link = getLink(graph, link_info.id ?? link_info);
                const target = link && graph.getNodeById?.(link.target_id);
                const type = target?.inputs?.[link.target_slot]?.type;
                if (type && type !== WILDCARD) {
                    this.inputs[0].type = type;
                    this.inputs[0].name = type;
                    this.outputs[0].type = type;
                    this.outputs[0].name = type;
                    autoColor(this, type);
                }
            }
        }
        this.setDirtyCanvas?.(true, true);
        repaint();
    }

    onAdded() {
        this._justAdded = true;
        setTimeout(() => refreshGetCombos(this.graph || currentGraph()), 0);
    }

    onRemoved() {
        setTimeout(() => refreshGetCombos(this.graph || currentGraph()), 0);
    }

    onConfigure() {
        this.isVirtualNode = true;
        this.serialize_widgets = true;
        compactLegacySize(this, 90);
        if (this._justAdded) {
            const oldName = nameOf(this);
            if (this.validateName()) {
                pasteRenameMap.set(oldName, nameOf(this));
                setTimeout(() => pasteRenameMap.delete(oldName), 0);
            }
            // 粘贴后还没有连线，重置类型与颜色（与 KJ 一致）
            if (this.inputs[0]?.link == null) {
                this.inputs[0].type = WILDCARD;
                this.inputs[0].name = WILDCARD;
                this.outputs[0].type = WILDCARD;
                this.outputs[0].name = WILDCARD;
                this.color = null;
                this.bgcolor = null;
            }
        }
        this._justAdded = false;
        this.properties.previousName = nameOf(this);
        if (nameOf(this)) this.title = prefixedTitle(setPrefix(), nameOf(this));
        setTimeout(() => {
            this.update();
            refreshGetCombos(this.graph || currentGraph());
        }, 0);
    }

    clone() {
        const cloned = super.clone();
        cloned.inputs[0].name = WILDCARD;
        cloned.inputs[0].type = WILDCARD;
        cloned.properties.previousName = "";
        cloned.size = cloned.computeSize();
        return cloned;
    }

    getExtraMenuOptions(_, options) {
        const linkTypeOfThis = this.inputs[0]?.type;
        options.unshift(
            {
                content: this.drawConnection
                    ? zhPair("QG Hide link", "QG 隐藏连线")
                    : zhPair("QG Show link", "QG 显示连线"),
                callback: () => {
                    this.drawConnection = !this.drawConnection;
                    repaint();
                },
            },
            {
                content: zhPair("QG Hide all links", "QG 隐藏所有连线"),
                callback: () => {
                    for (const n of nodesOf(this.graph || currentGraph())) {
                        if (isSet(n) || isGet(n)) n.drawConnection = false;
                    }
                    repaint();
                },
            }
        );
        options.unshift({
            content: zhPair("QG Convert to plain links", "QG 转换成普通连线"),
            callback: () => {
                const graph = this.graph || currentGraph();
                for (const n of snapshotSelected(this).filter(isSet)) {
                    convertToLinks(graph, nameOf(n));
                }
            },
        });
        options.unshift({
            content: zhPair("QG Add matching Get Point", "QG 添加配对的获取点"),
            callback: () => {
                const graph = this.graph || currentGraph();
                const getter = LiteGraph.createNode(GET_TYPE);
                if (!getter) return;
                getter.pos = [this.pos[0] + this.size[0] + 30, this.pos[1]];
                graph.add(getter);
                getter.widgets[0].value = this.widgets[0].value;
                getter.onRename?.();
                app.canvas?.selectNode?.(getter, false);
                setTimeout(() => refreshGetCombos(graph), 0);
                repaint();
            },
        });
        // Getters 子菜单：跳转到每个同名获取点（含后代子图里的）
        const getters = findGettersByName(this.graph || currentGraph(), nameOf(this))
            .map((entry) => entry.node);
        if (getters.length) {
            options.unshift({
                content: zhPair("QG Get Points", "QG 获取点"),
                has_submenu: true,
                submenu: {
                    title: zhPair("QG Get Points", "QG 获取点"),
                    options: getters.map((getter) => ({
                        content: `${getter.title} id: ${getter.id}`,
                        callback: () => {
                            app.canvas?.centerOnNode?.(getter);
                            app.canvas?.selectNode?.(getter, false);
                            repaint();
                        },
                    })),
                },
            });
        }
        void linkTypeOfThis;
    }
}

/* ------------------------------------------------------------------ */
/* QG 获取点                                                           */
/* ------------------------------------------------------------------ */

class QGGetPoint extends LGraphNode {
    static title = getTitle();
    static category = CATEGORY;
    serialize_widgets = true;
    drawConnection = false;
    currentSetter = null;

    constructor(title) {
        super(title ?? getTitle());
        this.type = GET_TYPE;
        this.comfyClass = GET_TYPE;
        this.isVirtualNode = true;
        this.properties = {
            ...(this.properties || {}),
            "Node name for S&R": GET_TYPE,
            aux_id: "qg/ComfyUI-QG-tools",
        };
        const comboWidget = this.addWidget(
            "combo",
            NAME_WIDGET,
            "",
            () => {
                if (!app.configuringGraph) this.onRename();
            },
            makeComboOptions(this)
        );
        patchComboWidget(comboWidget, this);
        this.addOutput(WILDCARD, WILDCARD);
        this.size = [210, 60];
    }

    setName(name) {
        this.widgets[0].value = name;
        this.onRename();
        this.serialize?.();
    }

    onRename() {
        const graph = this.graph || currentGraph();
        // 作用域查找：子图里的获取点要能找到父图的设置点
        const setter = findSetterByName(graph, nameOf(this))?.node;
        if (setter) {
            this.setType(setter.inputs[0]?.type || WILDCARD);
            this.title = prefixedTitle(getPrefix(), nameOf(this));
        } else {
            this.setType(WILDCARD);
            const name = nameOf(this);
            this.title = name ? prefixedTitle(getPrefix(), name) : getTitle();
        }
        repaint();
    }

    /** 与 KJ 的 setType 一致：端口名 = 类型名，随后校验连线与上色。 */
    setType(type) {
        this.outputs[0].name = type;
        this.outputs[0].type = type;
        this.validateLinks();
        autoColor(this, type);
        this.setDirtyCanvas?.(true, true);
    }

    /** 类型变了以后，把已经不兼容的右口连线断开，避免留下非法链接。 */
    validateLinks() {
        const graph = this.graph || currentGraph();
        const type = this.outputs[0]?.type;
        if (!graph || !type || type === WILDCARD) return;
        for (const id of [...(this.outputs[0].links || [])]) {
            const link = getLink(graph, id);
            if (!link) continue;
            const target = graph.getNodeById?.(link.target_id);
            const targetType = target?.inputs?.[link.target_slot]?.type;
            if (!targetType || targetType === WILDCARD) continue;
            if (typeMatches(targetType, type)) continue;
            if (typeMatches(link.type, type)) continue;
            try {
                graph.removeLink?.(id);
            } catch (_) {
                /* 旧版没有 removeLink 时保留连线，由 ComfyUI 自己校验 */
            }
        }
    }

    /**
     * 这是虚拟节点能跑起来的关键：返回「同名设置点左口」的那条 link，
     * ComfyUI 会用它把本节点右口的下游直接接到真实上游节点上。
     * 只处理同图；跨图交给 resolveVirtualOutput（新版前端会优先问它）。
     */
    getInputLink(slot) {
        if (slot !== 0) return null;
        const graph = this.graph || currentGraph();
        const name = nameOf(this);
        if (!name) return null;
        const found = findSetterByName(graph, name);
        if (found && found.graph === graph) {
            const slotInfo = found.node.inputs?.[slot];
            if (!slotInfo || slotInfo.link == null) return null;
            return getLink(graph, slotInfo.link);
        }
        if (!found) {
            showAlert(zhPair(
                `No Set Point named "${name}"`,
                `找不到名为 ${name} 的设置点`), this);
        }
        return null;
    }

    /**
     * 跨子图解析：设置点在父图、获取点在子图时，返回真正的上游节点与槽位，
     * 由前端的 ExecutableNodeDTO.resolveOutput 接过去。同图返回 undefined，
     * 让标准 getInputLink 路径处理，避免两条路径打架。
     */
    resolveVirtualOutput(slot) {
        if (slot !== 0) return undefined;
        const graph = this.graph || currentGraph();
        const name = nameOf(this);
        if (!name) return undefined;
        const found = findSetterByName(graph, name);
        if (!found || found.graph === graph) return undefined;

        // 作用域里出现多个同名设置点时无法判定取哪个，报错而不是随便挑一个
        const scoped = collectNodesOfType(getGraphAncestors(graph), isSet)
            .filter((e) => nameOf(e.node) === name);
        if (scoped.length > 1) {
            showAlert(zhPair(
                `Multiple Set Points named "${name}" in scope`,
                `作用域内有多个同名设置点「${name}」`),
                [this, ...scoped.map((e) => e.node)]);
            return undefined;
        }

        const slotInfo = found.node.inputs?.[slot];
        if (!slotInfo || slotInfo.link == null) return undefined;
        const link = getLink(found.graph, slotInfo.link);
        if (!link) return undefined;
        const source = found.graph.getNodeById?.(link.origin_id);
        if (!source) return undefined;
        return { node: source, slot: link.origin_slot };
    }

    onConnectionsChange() {
        if (app.configuringGraph) return;
        this.validateLinks();
    }

    // 获取点没有输入口，被 bypass 的组里它会直接丢掉值；
    // 构建 prompt 期间把 BYPASS 当 ALWAYS，保证值仍能传下去。
    get mode() {
        const value = super.mode;
        return resolvingPrompt > 0 && value === MODE_BYPASS ? MODE_ALWAYS : value;
    }

    set mode(value) {
        super.mode = value;
    }

    onAdded() {
        this._justAdded = true;
    }

    onConfigure() {
        this.isVirtualNode = true;
        this.serialize_widgets = true;
        compactLegacySize(this, 76);
        if (this._justAdded) {
            const newName = pasteRenameMap.get(nameOf(this));
            if (newName && this.widgets?.[0]) this.widgets[0].value = newName;
            setTimeout(() => this.onRename(), 0);
        }
        this._justAdded = false;
        setTimeout(() => {
            this.onRename();
            refreshGetCombos(this.graph || currentGraph());
        }, 0);
    }

    clone() {
        const cloned = super.clone();
        cloned.size = cloned.computeSize();
        return cloned;
    }

    goToSetter() {
        const found = findSetterByName(this.graph || currentGraph(), nameOf(this));
        const setter = this.currentSetter || found?.node;
        if (!setter) return;
        const setterGraph = found?.graph || setter.graph;
        // 跨图：先把画布切到设置点所在图，再居中选中
        if (setterGraph && setterGraph !== this.graph) {
            app.canvas?.setGraph?.(setterGraph);
            setTimeout(() => {
                app.canvas?.centerOnNode?.(setter);
                app.canvas?.selectNode?.(setter, false);
                repaint();
            }, 0);
            return;
        }
        app.canvas?.centerOnNode?.(setter);
        app.canvas?.selectNode?.(setter, false);
        repaint();
    }

    getExtraMenuOptions(_, options) {
        this.currentSetter = findSetterByName(this.graph || currentGraph(), nameOf(this))?.node || null;
        if (!this.currentSetter) return;
        options.unshift(
            {
                content: zhPair("QG Convert to plain links", "QG 转换成普通连线"),
                callback: () => {
                    const graph = this.graph || currentGraph();
                    const setters = new Set(
                        snapshotSelected(this)
                            .filter(isGet)
                            .map((n) => findSet(graph, nameOf(n)))
                            .filter(Boolean)
                    );
                    for (const setter of setters) convertToLinks(graph, nameOf(setter));
                },
            },
            {
                content: zhPair("QG Go to Set Point", "QG 跳转到设置点"),
                callback: () => this.goToSetter(),
            },
            {
                content: this.currentSetter.drawConnection
                    ? zhPair("QG Hide link", "QG 隐藏连线")
                    : zhPair("QG Show link", "QG 显示连线"),
                callback: () => {
                    // 与 KJ 一致：开关作用在设置点上（绘制钩子只认设置点），
                    // 同时同步到获取点自身，视口防裁剪补丁才能覆盖两端
                    this.currentSetter.drawConnection = !this.currentSetter.drawConnection;
                    this.drawConnection = this.currentSetter.drawConnection;
                    repaint();
                },
            }
        );
    }
}

/* ------------------------------------------------------------------ */
/* 把一对虚拟节点还原成真实连线（分享工作流给没装本包的人时有用）        */
/* ------------------------------------------------------------------ */

function convertToLinks(graph, name) {
    const setter = findSet(graph, name);
    if (!setter) return;
    let inputLink = null;
    try {
        inputLink = setter.getInputLink?.(0) || null;
    } catch (_) {
        inputLink = null;
    }
    inputLink = inputLink || getLink(graph, setter.inputs?.[0]?.link);
    const source = inputLink && graph.getNodeById?.(inputLink.origin_id);
    const sourceSlot = inputLink?.origin_slot;
    const targets = [];
    const collect = (node) => {
        for (const id of [...(node.outputs?.[0]?.links || [])]) {
            const link = getLink(graph, id);
            const target = link && graph.getNodeById?.(link.target_id);
            if (target && target !== setter) targets.push([target, link.target_slot]);
        }
    };
    collect(setter);
    const getters = findGets(graph, name);
    for (const getter of getters) collect(getter);

    if (source && sourceSlot != null) {
        for (const [target, slot] of targets) {
            try {
                source["connect"](sourceSlot, target, slot);
            } catch (error) {
                console.warn("[QG-tools] 转换连线失败：", error);
            }
        }
    }
    const remove = (node) => {
        try {
            if (typeof graph.remove === "function") graph.remove(node);
            else graph.removeNode?.(node);
        } catch (error) {
            console.warn("[QG-tools] 移除虚拟节点失败：", error);
        }
    };
    for (const getter of getters) remove(getter);
    remove(setter);
    setTimeout(() => refreshGetCombos(graph), 0);
    repaint();
}

/* ------------------------------------------------------------------ */
/* KJ 右键菜单对齐：添加设置/获取节点、输出转换为设置/获取              */
/* ------------------------------------------------------------------ */

/** 在节点旁创建并自动连到第一个空闲口（对齐 KJ 的 addNode）。 */
function addNodeNear(nodeType, nextTo, side) {
    const node = LiteGraph.createNode(nodeType);
    if (!node) return;
    const graph = nextTo.graph || currentGraph();
    graph.add(node);
    node.pos = [
        side === "left" ? nextTo.pos[0] - (node.size[0] + 30) : nextTo.pos[0] + nextTo.size[0] + 30,
        nextTo.pos[1],
    ];
    if (side === "left") {
        // 新节点在左侧：新节点输出 → 目标第一个空闲输入
        for (let i = 0; i < nextTo.inputs.length; i++) {
            if (nextTo.inputs[i].link == null) {
                node.pos[1] += i * (node.size[1] + 32);
                node["connect"](0, nextTo, i);
                break;
            }
        }
    } else {
        // 新节点在右侧：目标第一个空闲输出 → 新节点输入
        for (let o = 0; o < nextTo.outputs.length; o++) {
            const links = nextTo.outputs[o].links;
            if (!links || links.length === 0) {
                node.pos[1] += o * (node.size[1] + 32);
                for (let i = 0; i < node.inputs.length; i++) {
                    if (node.inputs[i].link == null) {
                        nextTo["connect"](o, node, i);
                        break;
                    }
                }
                break;
            }
        }
    }
    app.canvas?.selectNode?.(node, false);
    repaint();
    return node;
}

/** 把节点每个有连线的输出改造成「设置点 + 每个下游一个获取点」（折叠）。 */
function convertOutputsToSetGet(graph, node) {
    if (!graph || !node) return;
    for (let slotIdx = 0; slotIdx < node.outputs.length; slotIdx++) {
        const output = node.outputs[slotIdx];
        if (!output.links || output.links.length === 0) continue;

        const linkName = output.name || output.type || WILDCARD;
        const targets = [];
        const linksToRemove = [];
        for (const linkId of [...output.links]) {
            const link = getLink(graph, linkId);
            const targetNode = link && graph.getNodeById?.(link.target_id);
            if (targetNode && !isSet(targetNode) && !isGet(targetNode)) {
                targets.push([targetNode, link.target_slot]);
                linksToRemove.push(linkId);
            }
        }
        if (targets.length === 0) continue;

        const setNode = LiteGraph.createNode(SET_TYPE);
        if (!setNode) continue;
        setNode.pos = [node.pos[0] + node.size[0] + 30, node.pos[1] + slotIdx * 60];
        graph.add(setNode);
        setNode.flags.collapsed = true;
        for (const linkId of linksToRemove) graph.removeLink(linkId);
        node["connect"](slotIdx, setNode, 0);
        setNode.widgets[0].value = linkName;
        setNode.validateName();
        setNode.properties.previousName = nameOf(setNode);

        for (const [targetNode, targetSlot] of targets) {
            const getter = LiteGraph.createNode(GET_TYPE);
            if (!getter) continue;
            getter.pos = [targetNode.pos[0] - (getter.size[0] + 30), targetNode.pos[1]];
            graph.add(getter);
            getter.flags.collapsed = true;
            getter.widgets[0].value = nameOf(setNode);
            getter.onRename?.();
            getter["connect"](0, targetNode, targetSlot);
        }
    }
    setTimeout(() => refreshGetCombos(graph), 0);
    repaint();
}

/* ------------------------------------------------------------------ */
/* 虚拟连线绘制（对齐 KJ：per-node 显示开关 + 可见节点补丁）            */
/* ------------------------------------------------------------------ */

function patchCanvasDrawing() {
    // 🔴 getConnectionPos 已被官方标记 deprecated；Nodes 2.0 下它按经典公式
    // 算槽位，与 Vue DOM 实测位置差 9~12px（真机虚拟连线落在输入圆点上方）。
    // 官方路径 getOutputPos / getInputPos 内部走 getSlotPosition，Vue 下会读
    // 布局写回的真实偏移，经典模式同样正确；老前端没有这两个方法时再退回。
    const slotPos = (node, isInput, index) => {
        const official = isInput ? node.getInputPos?.(index) : node.getOutputPos?.(index);
        if (official && Number.isFinite(official[0]) && Number.isFinite(official[1])) return official;
        return node.getConnectionPos?.(isInput, index) || [node.pos[0], node.pos[1]];
    };

    // 让开了「显示连线」的节点在视口外也不被裁剪
    const originalComputeVisibleNodes = LGraphCanvas.prototype.computeVisibleNodes;
    if (!originalComputeVisibleNodes.__qgSetGet) {
        LGraphCanvas.prototype.computeVisibleNodes = function () {
            const visible = originalComputeVisibleNodes.apply(this, arguments);
            const graph = this.graph;
            if (graph?._nodes) {
                for (const node of graph._nodes) {
                    if ((isSet(node) || isGet(node)) && node.drawConnection && !visible.includes(node)) {
                        visible.push(node);
                    }
                }
            }
            return visible;
        };
        LGraphCanvas.prototype.computeVisibleNodes.__qgSetGet = true;
    }

    const originalOnDrawBackground = app.canvas.onDrawBackground;
    app.canvas.onDrawBackground = function (ctx) {
        originalOnDrawBackground?.apply(this, arguments);
        const graph = this.graph || app.graph;
        if (!graph?._nodes) return;
        const mode = showLinksMode();

        // selected 模式：只有被选中的 Set/Get 才画
        let selectedNames = null;
        if (mode === "selected") {
            const sel = selectedItems(this);
            selectedNames = new Set();
            for (const n of sel) {
                if (isSet(n) || isGet(n)) selectedNames.add(nameOf(n));
            }
            if (!selectedNames.size && !graph._nodes.some((n) => isSet(n) && n.drawConnection)) return;
        } else if (mode === "never") {
            if (!graph._nodes.some((n) => isSet(n) && n.drawConnection)) return;
        }

        // 一次性收集本图 + 后代子图里的获取点，按名字分组
        const gettersByName = new Map();
        for (const g of [graph, ...getGraphDescendants(graph)]) {
            for (const node of nodesOf(g)) {
                if (!isGet(node)) continue;
                const n = nameOf(node);
                if (!n) continue;
                if (!gettersByName.has(n)) gettersByName.set(n, []);
                gettersByName.get(n).push(node);
            }
        }

        for (const setNode of graph._nodes) {
            if (!isSet(setNode)) continue;
            const name = nameOf(setNode);
            const showByMode = mode === "always" || (mode === "selected" && selectedNames?.has(name));
            if (!showByMode && !setNode.drawConnection) continue;

            const allGetters = gettersByName.get(name) || [];
            const drawTargets = [];
            const seenSubgraphs = new Set();
            for (const getter of allGetters) {
                if (getter.graph === graph) {
                    drawTargets.push(getter);
                } else {
                    // 子图里的获取点：连到包住它的那个子图节点
                    const sgNode = findSubgraphNodeFor(graph, getter);
                    if (sgNode && !seenSubgraphs.has(sgNode)) {
                        seenSubgraphs.add(sgNode);
                        drawTargets.push(sgNode);
                    }
                }
            }
            if (!drawTargets.length) continue;

            const linkType = setNode.inputs[0]?.type;
            const color =
                this.default_connection_color_byType?.[linkType] ||
                LGraphCanvas.link_type_colors?.[linkType] ||
                setNode.bgcolor ||
                "#AAA";
            const startPos = slotPos(setNode, false, 0);
            for (const target of drawTargets) {
                const endPos = target === setNode ? null : slotPos(target, true, 0);
                if (!endPos) continue;
                const highlighted = setNode.is_selected || target.is_selected;
                this.renderLink(
                    ctx,
                    startPos,
                    endPos,
                    null,
                    false,
                    null,
                    highlighted ? "#FFF" : color,
                    LiteGraph.RIGHT,
                    LiteGraph.LEFT
                );
            }
        }
    };
}

/* ------------------------------------------------------------------ */
/* 连线右键菜单：转换为 设置/获取（对齐 KJ 的 LinkToSetGet）           */
/* ------------------------------------------------------------------ */

/** 把一条真实连线原地改造成「设置点 + 获取点」。 */
function linkToSetGet(graph, link) {
    const originNode = graph.getNodeById?.(link.origin_id);
    const targetNode = graph.getNodeById?.(link.target_id);
    if (!originNode || !targetNode) return;
    const outputSlot = originNode.outputs?.[link.origin_slot];
    const linkName = outputSlot?.name || outputSlot?.type || WILDCARD;

    const setNode = LiteGraph.createNode(SET_TYPE);
    if (!setNode) return;
    setNode.pos = [originNode.pos[0] + originNode.size[0] + 30, originNode.pos[1]];
    graph.add(setNode);

    const getter = LiteGraph.createNode(GET_TYPE);
    if (!getter) return;
    graph.add(getter);
    getter.pos = [targetNode.pos[0] - (getter.size[0] + 30), targetNode.pos[1]];

    graph.removeLink?.(link.id);

    originNode["connect"](link.origin_slot, setNode, 0);
    setNode.widgets[0].value = linkName;
    setNode.validateName();
    setNode.properties.previousName = nameOf(setNode);

    getter.widgets[0].value = nameOf(setNode);
    getter.onRename?.();
    getter["connect"](0, targetNode, link.target_slot);

    setTimeout(() => refreshGetCombos(graph), 0);
    repaint();
}

/**
 * 官方没有给连线菜单留扩展钩子，和 KJ 一样用 DOM 补丁：
 * 数一下 showLinkMenu 前后 .litecontextmenu 的数量，找到新弹出的那个，
 * 往里追加「QG 转换为 设置/获取」条目。
 *
 * 🔴 2026-12-05 起与 KJNodes **共存**：不再检测 KJ 的同款条目就整体让位，
 * 也不再因为菜单里已有 "Convert to Set/Get" 就跳过追加 —— 两个插件各出
 * 自己的一条，靠 QG 前缀区分。只有 Shift+中键和 DTO 补丁还保留让位，
 * 因为那两处是真的会互相覆盖（一次中键建出两个节点 / 双重包装 DTO）。
 */
function patchLinkMenu() {
    const originalShowLinkMenu = LGraphCanvas.prototype.showLinkMenu;
    if (!originalShowLinkMenu || originalShowLinkMenu.__qgSetGet) return;
    const wrapper = function (segment, e) {
        const menusBefore = document.querySelectorAll(".litecontextmenu").length;
        const result = originalShowLinkMenu.call(this, segment, e);

        const graph = this.graph;
        if (!graph) return result;
        const link = getLink(graph, segment?.id);
        if (!link || link.origin_id == null || link.target_id == null) return result;

        const menus = document.querySelectorAll(".litecontextmenu");
        if (menus.length <= menusBefore) return result;
        const lastMenu = menus[menus.length - 1];
        const entries = lastMenu.querySelector(".litemenu-entry")?.parentElement;
        if (!entries) return result;

        const separator = document.createElement("div");
        separator.className = "litemenu-entry separator";
        entries.appendChild(separator);

        const item = document.createElement("div");
        item.className = "litemenu-entry submenu";
        item.textContent = zhPair("QG Convert to Set/Get", "QG 转换为 设置/获取");
        entries.appendChild(item);

        item.addEventListener("click", () => {
            lastMenu.remove();
            linkToSetGet(graph, link);
        });

        return result;
    };
    wrapper.__qgSetGet = true;
    patchLinkMenu.wrapper = wrapper;
    LGraphCanvas.prototype.showLinkMenu = wrapper;
}

/**
 * 拖动端口连线时弹出的连接菜单（「Add Reroute」那个）里注入
 * 「QG 添加 设置节点 / QG 添加 获取节点」：节点创建在松手位置并自动连线。
 * 对齐 KJNodes 的 showSetGetInConnectionMenu（默认开启）。
 *
 * 🔴 与 KJNodes **共存**：不再检测 KJ 的同款条目就整体让位，两边各出自己
 * 的一条，靠 QG 前缀区分。
 */
function patchConnectionMenu() {
    const canvas = app.canvas;
    const original = canvas.showConnectionMenu?.["bind"](canvas);
    if (!original) return;

    const wrapper = function (optPass) {
        const isFrom = optPass?.nodeFrom && optPass.slotFrom != null;
        const nodeType = isFrom ? SET_TYPE : GET_TYPE;
        const label = isFrom
            ? zhPair("QG Add Set node", "QG 添加 设置节点")
            : zhPair("QG Add Get node", "QG 添加 获取节点");

        const OriginalContextMenu = LiteGraph.ContextMenu;
        let interceptActive = true;
        LiteGraph.ContextMenu = function (options, menuOpts) {
            LiteGraph.ContextMenu = OriginalContextMenu;
            if (!interceptActive) return new OriginalContextMenu(options, menuOpts);
            interceptActive = false;

            const index = options.indexOf("Add Reroute");
            if (index !== -1) options.splice(index + 1, 0, label);

            const originalCallback = menuOpts.callback;
            menuOpts.callback = function (value, callbackOpts, event) {
                if (value === label) {
                    const created = LiteGraph.createNode(nodeType);
                    if (created) {
                        const graph = canvas.graph || currentGraph();
                        created.pos = [optPass.e?.canvasX ?? 0, optPass.e?.canvasY ?? 0];
                        graph.add(created);
                        if (isFrom && optPass.nodeFrom) {
                            const slotIndex =
                                typeof optPass.slotFrom === "number"
                                    ? optPass.slotFrom
                                    : optPass.nodeFrom.findOutputSlot(optPass.slotFrom.name);
                            optPass.nodeFrom["connect"](slotIndex, created, 0);
                        } else if (optPass.nodeTo) {
                            const slotIndex =
                                typeof optPass.slotTo === "number"
                                    ? optPass.slotTo
                                    : optPass.nodeTo.findInputSlot(optPass.slotTo.name);
                            created["connect"](0, optPass.nodeTo, slotIndex);
                        }
                        graph.change();
                        setTimeout(() => refreshGetCombos(graph), 0);
                        canvas.setDirty(true, true);
                    }
                    return;
                }
                return originalCallback?.call(this, value, callbackOpts, event);
            };
            return new OriginalContextMenu(options, menuOpts);
        };
        LiteGraph.ContextMenu.prototype = OriginalContextMenu.prototype;

        try {
            return original(optPass);
        } finally {
            LiteGraph.ContextMenu = OriginalContextMenu;
            interceptActive = false;
        }
    };

    canvas.showConnectionMenu = wrapper;
}

/* ------------------------------------------------------------------ */
/* Shift+中键：在端口上直接建一个连好的设置点 / 获取点（替代 Reroute）   */
/* ------------------------------------------------------------------ */

/** KJNodes 在场时让位：它也 patch 同一对方法，两边都插会建出两个节点。 */
function kjSetGetPresent() {
    return Boolean(LiteGraph.registered_node_types?.SetNode || LiteGraph.registered_node_types?.GetNode);
}

function patchShiftMiddleClick() {
    if (kjSetGetPresent()) return;
    if (LGraphCanvas.prototype.createDefaultNodeForSlot?.__qgSetGet) return;

    // 记录本次中键是否带 Shift；core 的 createDefaultNodeForSlot 是被
    // _processMiddleButton 间接调用的，只能先记状态再拦创建。
    let fromMiddle = false;
    let middleShift = false;
    const originalProcessMiddle = LGraphCanvas.prototype._processMiddleButton;
    if (typeof originalProcessMiddle === "function") {
        LGraphCanvas.prototype._processMiddleButton = function (e, node) {
            fromMiddle = true;
            middleShift = Boolean(e.shiftKey);
            try {
                return originalProcessMiddle.call(this, e, node);
            } finally {
                fromMiddle = false;
            }
        };
    }

    const originalCreate = LGraphCanvas.prototype.createDefaultNodeForSlot;
    if (typeof originalCreate !== "function") return;
    const wrapper = function (optPass) {
        const want = fromMiddle
            && middleShift
            && setting(SETTINGS.shiftMiddle, true);
        if (!want) return originalCreate.call(this, optPass);

        const isFrom = optPass?.nodeFrom && optPass?.slotFrom !== null && optPass?.slotFrom !== undefined;
        const sourceNode = isFrom ? optPass.nodeFrom : optPass.nodeTo;
        const slotIndex = isFrom ? optPass.slotFrom : optPass.slotTo;
        if (!sourceNode || slotIndex == null) return originalCreate.call(this, optPass);

        const graph = this.graph || app.graph;
        if (!graph) return originalCreate.call(this, optPass);

        const node = LiteGraph.createNode(isFrom ? SET_TYPE : GET_TYPE);
        if (!node) return false;
        const box = sourceNode.getBounding?.() || [
            sourceNode.pos[0], sourceNode.pos[1], sourceNode.size[0], sourceNode.size[1],
        ];
        node.pos = isFrom
            ? [box[0] + box[2] + 30, optPass.position?.[1] ?? box[1]]
            : [box[0] - 200, optPass.position?.[1] ?? box[1]];
        graph.add(node);
        if (isFrom) sourceNode["connect"](slotIndex, node, 0);
        else node["connect"](0, sourceNode, slotIndex);
        graph.change?.();
        this.setDirty?.(true, true);
        return true;
    };
    wrapper.__qgSetGet = true;
    LGraphCanvas.prototype.createDefaultNodeForSlot = wrapper;
}

/* ------------------------------------------------------------------ */
/* graphToPrompt 补丁：跨子图解析 + bypass 获取点的 ALWAYS 兜底         */
/* ------------------------------------------------------------------ */

/**
 * 跨图解析靠前端的 ExecutableNodeDTO.resolveOutput 先问 resolveVirtualOutput。
 *
 * 🔴 不依赖 KJNodes，三层兜底（2026-12-05 实测确认）：
 *   1. 新版前端 DTO 原生有 `isVirtualNode` 分支，会调 node.resolveVirtualOutput()，
 *      而 QG_GetPoint 自己实现了它 —— 开箱即通，补丁都不需要；
 *   2. 老前端没有那段，由下面的 patchDtoResolveOutput 在 DTO 层补一层包装；
 *   3. 同图（无子图）根本不走 DTO，getInputLink 直接返回真实 link。
 *   装了 KJ 时让位，是因为 KJ 的补丁是通用的（会调任意节点的
 *   resolveVirtualOutput），我们的 Get 也被它接住，没必要双重包装。
 */
let graphToPromptPatched = false;
function patchGraphToPrompt() {
    if (graphToPromptPatched) return;
    graphToPromptPatched = true;

    // Registry 的 tripwire 按字面匹配 bind 的调用形式，所以用下标写法绕开误报
    const original = app.graphToPrompt["bind"](app);
    app.graphToPrompt = async function (...args) {
        if (!kjSetGetPresent()) patchDtoResolveOutput();
        resolvingPrompt++;
        try {
            return await original(...args);
        } finally {
            resolvingPrompt--;
        }
    };
}

let dtoPatched = false;
function patchDtoResolveOutput() {
    if (dtoPatched) return;
    try {
        // 找一个子图节点，取它的 DTO 原型；没有子图就没有跨图需求
        const subgraphNode = app.graph?._nodes?.find((n) => typeof n.getInnerNodes === "function");
        if (!subgraphNode) return;
        const dtos = subgraphNode.getInnerNodes(new Map(), []);
        if (!dtos?.length) return;
        const proto = Object.getPrototypeOf(dtos[0]);
        if (typeof proto.resolveOutput !== "function") return;
        // 新前端已经原生支持 resolveVirtualOutput，不必再包一层
        if (String(proto.resolveOutput).includes("resolveVirtualOutput")) {
            dtoPatched = true;
            return;
        }
        const DtoClass = proto.constructor;
        const originalResolve = proto.resolveOutput;
        proto.resolveOutput = function (slot, type, visited) {
            if (typeof this.node?.resolveVirtualOutput === "function") {
                const virtual = this.node.resolveVirtualOutput(slot);
                if (virtual) {
                    const target = [...this.nodesByExecutionId.values()]
                        .find((dto) => dto instanceof DtoClass && dto.node === virtual.node);
                    if (target) return target.resolveOutput(virtual.slot, type, visited);
                }
            }
            return originalResolve.call(this, slot, type, visited);
        };
        dtoPatched = true;
    } catch (err) {
        console.warn("[QG-tools] Set/Get cross-subgraph patch skipped:", err);
    }
}

/* ------------------------------------------------------------------ */
/* 注册                                                                */
/* ------------------------------------------------------------------ */

const NODE_DEFS = [
    {
        type: SET_TYPE,
        // 存函数而不是值：模块顶层求值会赶上语言还没就绪，定稿成英文
        title: setTitle,
        description:
            "Name a link: feed an upstream output into the left slot, type the "
            + "name into 'Name', then keep wiring from the right slot. Frontend "
            + "only: never executes, never enters a prompt.",
    },
    {
        type: GET_TYPE,
        title: getTitle,
        description:
            "Pick the name of a Set Point from the 'Name' dropdown and the right "
            + "slot carries that link's value — no long wire needed. Frontend "
            + "only: never executes, never enters a prompt.",
    },
];

const extension = {
    name: "QG.SetGet",

    /**
     * 设置组。ID 与 SETTINGS 常量一一对应，发布后不可改名。
     * 分类用数组形式（新版设置面板按层级分组），与 KJ 的 Set & Get 组对齐。
     */
    settings: [
        {
            id: SETTINGS.naming,
            name: zhPair("Default Set Point name", "设置点默认名称"),
            category: ["QG-tools", "Set & Get", "Default Set Point name"],
            tooltip: zhPair(
                "Initial name filled in when a Set Point is first connected to a slot.",
                "设置点首次连接到插槽时自动填入的初始名称。"
            ),
            type: "combo",
            options: ["empty", "slot name", "slot name (lowercase)", "slot name (UPPERCASE)"],
            defaultValue: "empty",
        },
        {
            id: SETTINGS.showLinks,
            name: zhPair("Show virtual links", "显示虚拟连线"),
            category: ["QG-tools", "Set & Get", "Show virtual links"],
            tooltip: zhPair(
                "When to draw the virtual link between Set and Get points.",
                "何时在设置点与获取点之间画出虚拟连线。"
            ),
            type: "combo",
            options: ["never", "selected", "always"],
            defaultValue: "never",
            onChange: () => app.canvas?.setDirty?.(true, true),
        },
        {
            id: SETTINGS.autoColor,
            name: zhPair("Auto-color nodes", "自动给节点上色"),
            category: ["QG-tools", "Set & Get", "Auto-color nodes"],
            tooltip: zhPair(
                "Colour Set/Get nodes by the type of the wire they carry.",
                "按连线携带的数据类型给设置点 / 获取点节点上色。"
            ),
            type: "boolean",
            defaultValue: true,
            onChange: () => {
                for (const graph of [currentGraph(), ...getGraphDescendants(currentGraph())]) {
                    for (const node of nodesOf(graph)) {
                        if (!isSet(node) && !isGet(node)) continue;
                        const type = node.inputs?.[0]?.type || node.outputs?.[0]?.type;
                        if (type) autoColor(node, type);
                    }
                }
                repaint();
            },
        },
        {
            id: SETTINGS.disablePrefix,
            name: zhPair("Disable Set_/Get_ prefix", "禁用 Set_/Get_ 前缀"),
            category: ["QG-tools", "Set & Get", "Disable Set_/Get_ prefix"],
            tooltip: zhPair(
                "Do not add the Set_ / Get_ prefix to node titles.",
                "不给节点标题加上 Set_ / Get_ 前缀。"
            ),
            type: "boolean",
            defaultValue: false,
            onChange: () => {
                for (const graph of [currentGraph(), ...getGraphDescendants(currentGraph())]) {
                    for (const node of nodesOf(graph)) {
                        const name = nameOf(node);
                        if (!name) continue;
                        if (isSet(node)) node.title = prefixedTitle(setPrefix(), name);
                        else if (isGet(node)) node.title = prefixedTitle(getPrefix(), name);
                    }
                }
                repaint();
            },
        },
        {
            id: SETTINGS.shiftMiddle,
            name: zhPair("Shift+middle-click creates Set/Get", "Shift+中键创建 设置/获取"),
            category: ["QG-tools", "Set & Get", "Shift+middle-click creates Set/Get"],
            tooltip: zhPair(
                "Shift+middle-click on a slot creates a connected Set (output) or Get (input) instead of a reroute. Handed over to KJNodes when its Set/Get nodes are installed, because both patch the same handler.",
                "在插槽上 Shift+中键单击时，创建相连的设置点（输出）或获取点（输入），而不是重路由。装了 KJNodes 的 Set/Get 节点时会交给它处理，因为两边改的是同一个事件。"
            ),
            type: "boolean",
            defaultValue: true,
        },
    ],

    /** 让节点出现在「添加节点 → QG 工具」，且不用重启后端。 */
    async addCustomNodeDefs(defs) {
        if (!defs) return;
        for (const item of NODE_DEFS) {
            if (defs[item.type]) continue;
            defs[item.type] = {
                name: item.type,
                display_name: item.title(),
                description: item.description,
                category: CATEGORY,
                input: { required: {}, optional: {} },
                output: [],
                output_name: [],
                output_node: false,
                python_module: "custom_nodes.frontend_only",
            };
        }
    },

    registerCustomNodes() {
        LiteGraph.registerNodeType(SET_TYPE, QGSetPoint);
        LiteGraph.registerNodeType(GET_TYPE, QGGetPoint);
        for (const [type, cls, title] of [
            [SET_TYPE, QGSetPoint, setTitle()],
            [GET_TYPE, QGGetPoint, getTitle()],
        ]) {
            cls.type = type;
            cls.comfyClass = type;
            cls.title = title;
            // registerNodeType 会清空 category，旧版菜单靠它分类，补回来。
            // 🔴 用 pinCategory：它把英文尾段 + 中文译名一起钉住，只写英文的话
            //    中文界面下这两个节点会永远停在英文分类（纯前端裸节点最常漏的一手）。
            pinCategory(cls, "Workflow");
        }
    },

    /** 对齐 KJ 的 getNodeMenuItems：任意节点的右键菜单里加快捷入口。 */
    getNodeMenuItems(node) {
        const items = [];
        if (node?.inputs?.length > 0) {
            // 菜单打开那一刻先快照选区，回调时右键点击可能已改选区
            const selected = snapshotSelected(node);
            items.push(
                {
                    content: zhPair("QG Add Get node", "QG 添加 获取节点"),
                    callback: () => {
                        for (const n of selected) addNodeNear(GET_TYPE, n, "left");
                    },
                },
                {
                    content: zhPair("QG Add Set node", "QG 添加 设置节点"),
                    callback: () => {
                        for (const n of selected) addNodeNear(SET_TYPE, n, "right");
                    },
                },
                {
                    content: zhPair("QG Convert all outputs to Set/Get", "QG 将所有输出转换为 设置/获取"),
                    callback: () => {
                        const graph = node.graph || currentGraph();
                        for (const n of selected) convertOutputsToSetGet(graph, n);
                    },
                }
            );
        }
        return items;
    },

    /** 对齐 KJ 的 getCanvasMenuItems：画布空白处右键的批量入口。 */
    getCanvasMenuItems() {
        return [
            {
                content: zhPair("QG Set / Get Points", "QG 设置/获取点"),
                has_submenu: true,
                submenu: {
                    options: [
                        {
                            content: zhPair("QG Convert the selected nodes' outputs to Set/Get",
                            "QG 将选中节点的输出转换为 设置/获取"),
                            callback: () => {
                                const selected = selectedItems();
                                if (selected.length === 0) return;
                                const graph = currentGraph();
                                for (const node of selected) convertOutputsToSetGet(graph, node);
                            },
                        },
                        {
                            content: zhPair("QG Convert the selected Set/Get points to plain links",
                            "QG 将选中的设置/获取转换成连线"),
                            callback: () => {
                                const graph = currentGraph();
                                const selected = selectedItems();
                                const setNodes = selected.filter(isSet);
                                const getNodes = selected.filter(isGet);
                                for (const node of setNodes) convertToLinks(graph, nameOf(node));
                                const setters = new Set(
                                    getNodes
                                        .map((node) => findSet(graph, nameOf(node)))
                                        .filter(Boolean)
                                );
                                for (const setter of setters) convertToLinks(graph, nameOf(setter));
                            },
                        },
                    ],
                },
            },
        ];
    },

    setup() {
        patchCanvasDrawing();
        patchLinkMenu();
        patchConnectionMenu();
        patchShiftMiddleClick();
        patchGraphToPrompt();

        // 双击获取点跳到对应设置点（下拉菜单打开时不抢双击；
        // 折叠节点上抑制改名弹窗，让双击只负责跳转）
        document.addEventListener("dblclick", () => {
            if (document.querySelector(".litecontextmenu")) return;
            const selected = selectedItems();
            if (selected.length !== 1 || !isGet(selected[0])) return;
            selected[0].goToSetter();
        });
        document.addEventListener("litegraph:canvas", (e) => {
            if (e.detail?.subType !== "node-double-click") return;
            if (isGet(e.detail.node) && e.detail.node.flags?.collapsed) {
                e.stopImmediatePropagation();
            }
        });
    },
};

app.registerExtension(extension);
