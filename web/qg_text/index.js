/**
 * QG 文本卡片 —— 卡片式多行文本框，输出一份 STRING。
 *
 * 后端节点：nodes/qg_text.py（QG_Text）。
 *
 * 视觉与交互对齐点：
 *   - 深青标题栏、右上角「?」：由 QG 外观体系（appearance + help_badge）提供；
 *   - 标题栏「?」左侧的设置齿轮：与 LoRA 堆 / 忽略多组完全同一套机制——
 *     Vue（Nodes 2.0）下是一颗常驻的 DOM 代理按钮，插进 `.lg-node-header > div`
 *     的 flex 行，不随文本框外壳重建而消失；经典画布由 `onDrawForeground` 绘制、
 *     `onMouseDown` 命中，圆心在「?」左侧 20px。点击弹出「文字设置」浮层，
 *     选常规 / 大字；
 *   - 圆角 6px 的实心灰文本框 #2d3134、占位符 #979da2、12px/1.4 字样；
 *     文本框高度随 SIZES 的节点高度撑开；
 *   - 左下角的铅笔来自在本机所有文本框全局注入工具栏的 ComfyUI-Prompt-Manager
 *     （不是参考卡片或本节点绘制的）；本节点隐藏 ComfyUI 自带的右下 ✦ 提示词助手，
 *     避免与设置入口重叠；
 *   - 不隐藏、不接管原生 textarea，widget-to-input、工作流存档保持原样。
 *
 * 路径约定：内置脚本用绝对路径 /scripts/app.js；被 import 的共享模块用
 * .mjs?v=<模块串>，避免被 ComfyUI 当独立扩展加载。
 */
import { app } from "/scripts/app.js";
import { BRAND, chainCallback, chainHandler, zhPair } from "../shared/index.mjs?v=202612270950";
import { gearIconSvg } from "../shared/settings_menu.mjs?v=202612270950";
import { vueNodesEnabled } from "../shared/vue_mode.mjs?v=202612270950";

const NODE_TYPE = "QG_Text";
const LOOK_PROPERTY = "qg_text_look";
const STYLE_ID = "qgtools-text-card-style";
const CARD_CLASS = "qgtools-text-card";
const AREA_CLASS = "qgtools-text-area";
const BIG_CLASS = "qgtools-text-big";
const GEAR_CLASS = "qgtools-text-gear";
const POP_CLASS = "qgtools-text-set-pop";
const GEAR_SWEEP_MS = 800; // 标题栏代理按钮掉线巡检（与 LoRA 堆 / 忽略多组一致）

// 文案延迟求值：模块顶层执行时 app.i18n 尚未建好，过早定稿会锁死成英文。
const SETTINGS_TITLE = () => zhPair("Settings", "设置");
const TITLE = () => zhPair("Text settings", "文字设置");
const STYLE_LABEL = () => zhPair("Look", "风格");
const LOOK_NORMAL = () => zhPair("Normal", "正常");
const LOOK_BIG = () => zhPair("Big", "大型");
const HINT_NORMAL = () => zhPair(
    "the usual text box, for prompts and longer text.",
    "常规文本框，适合提示词和较长文字。");
const HINT_BIG = () => zhPair(
    "large centred letters, for a word or two you want to see at a glance.",
    "大字居中显示，适合一眼看到的短词或短句。");
const RESET = () => zhPair("Reset", "重置");
const DONE = () => zhPair("Done", "完成");
const MENU_BIG = () => zhPair("Use big letters", "切换大字显示");
const MENU_NORMAL = () => zhPair("Use regular text box", "恢复常规文本框");

const FONT = 'system-ui,-apple-system,"Segoe UI",Roboto,"Microsoft YaHei",sans-serif';
const CSS = `
.${CARD_CLASS}{
  position:relative;box-sizing:border-box;padding:5px;
  border-radius:8px;background:#101214;
}
.${CARD_CLASS} .prompt-assistant-container{display:none !important}
.${AREA_CLASS}{
  display:block;width:100%;height:100%;box-sizing:border-box;
  padding:5px 8px !important;
  border:1px solid transparent !important;
  border-radius:6px !important;
  background-color:#2d3134 !important;
  color:#f6f7f8 !important;
  font:12px/1.4 ${FONT} !important;
  resize:none;overflow:auto;
}
.${AREA_CLASS}:focus{outline:none;border-color:#00b4aa !important}
.${AREA_CLASS}::placeholder{color:#979da2}
.${CARD_CLASS}.${BIG_CLASS} .${AREA_CLASS}{
  border:none;background:transparent;color:#6fe0d6;
  text-shadow:0 0 .35em rgba(0,180,170,.55);
  font:600 22px/26px ${FONT} !important;
  text-align:center;padding:4px 30px !important;
  scrollbar-width:thin;scrollbar-color:#383c40 transparent;
}
.${CARD_CLASS}.${BIG_CLASS} .${AREA_CLASS}::placeholder{color:#979da2;text-shadow:none}
/* 标题栏齿轮：与 LoRA 堆 / 忽略多组同一形态，跟随 QG 强调色。 */
.${GEAR_CLASS}{
  flex:none;width:16px;height:16px;box-sizing:border-box;margin:0 2px 0 1px;
  position:relative;z-index:2;display:inline-flex;align-items:center;justify-content:center;
  padding:0;border:0;background:transparent;color:rgba(155,162,170,.8);cursor:pointer;
  opacity:.7;transition:opacity .12s,color .12s;
}
.${GEAR_CLASS}:hover{opacity:1;color:var(--qg-accent,${BRAND})}
.${GEAR_CLASS} svg{width:14px;height:14px;display:block}
/* 齿轮弹出的「文字设置」浮层：与参考设置弹窗同尺寸、同配色。 */
.${POP_CLASS}{
  position:fixed;z-index:10000;width:300px;box-sizing:border-box;
  background:#1c1f23;border:1px solid #3a4047;border-radius:7px;
  box-shadow:0 8px 28px rgba(0,0,0,.5);
  font:12px ${FONT};color:#d7dde2;display:flex;flex-direction:column;
}
.${POP_CLASS} *{box-sizing:border-box}
.${POP_CLASS}-head{display:flex;align-items:center;gap:7px;padding:9px 10px;
  border-bottom:1px solid #2c3238;color:#00b4aa;font-weight:600}
.${POP_CLASS}-head svg{flex:none}
.${POP_CLASS}-close{margin-left:auto;width:22px;height:22px;border:none;border-radius:5px;
  background:transparent;color:#9ba2aa;cursor:pointer;font-size:14px;line-height:1}
.${POP_CLASS}-close:hover{background:#2c3238;color:#fff}
.${POP_CLASS}-body{display:flex;flex-direction:column;gap:2px;padding:8px 10px 10px}
.${POP_CLASS}-row{display:flex;align-items:center;gap:10px;min-height:32px;padding:2px 0}
.${POP_CLASS}-label{flex:1 1 auto;min-width:0}
.${POP_CLASS}-seg{display:flex;flex:none;border:1px solid #3a4047;border-radius:5px;overflow:hidden}
.${POP_CLASS}-seg button{height:24px;border:none;background:#23272c;color:#9ba2aa;
  cursor:pointer;padding:0 9px;font:inherit}
.${POP_CLASS}-seg button + button{border-left:1px solid #3a4047}
.${POP_CLASS}-seg button.on{background:#00b4aa;color:#08211f;font-weight:600}
.${POP_CLASS}-dl{display:flex;flex-direction:column;gap:5px;padding:2px 0 4px}
.${POP_CLASS}-dl .term{color:#00b4aa;font-weight:600}
.${POP_CLASS}-dl .detail{color:#9ba2aa;line-height:1.4}
.${POP_CLASS}-foot{display:flex;align-items:center;gap:8px;padding:9px 10px;
  border-top:1px solid #2c3238}
.${POP_CLASS}-btn{height:24px;border:1px solid #3a4047;border-radius:5px;background:#23272c;
  color:#d7dde2;cursor:pointer;padding:0 12px;font:inherit;white-space:nowrap;flex:none}
.${POP_CLASS}-btn:hover{border-color:#00b4aa}
.${POP_CLASS}-btn.primary{margin-left:auto;border-color:#00b4aa;color:#00b4aa}
.${POP_CLASS}-btn.primary:hover{background:#00b4aa;color:#08211f}
`;

function ensureStyle() {
    if (document.getElementById(STYLE_ID)) return;
    const style = document.createElement("style");
    style.id = STYLE_ID;
    style.textContent = CSS;
    document.head.append(style);
}

function isBig(node) {
    return node?.properties?.[LOOK_PROPERTY] === "big";
}

/** 外观存 node.properties，随工作流保存；normal 不留属性，与从未改过的节点一致。 */
function setLook(node, big) {
    node.properties ??= {};
    if (big) node.properties[LOOK_PROPERTY] = "big";
    else delete node.properties[LOOK_PROPERTY];
    refresh(node);
    node.setDirtyCanvas?.(true, false);
    node.graph?.setDirtyCanvas?.(true, true);
}

function toggleLook(node) {
    setLook(node, !isBig(node));
}

function makeEl(tag, className, text) {
    const el = document.createElement(tag);
    if (className) el.className = className;
    if (text !== undefined) el.textContent = text;
    return el;
}

let activePop = null;

function closeLookMenu() {
    if (!activePop) return;
    activePop.abort.abort();
    activePop.element.remove();
    activePop = null;
}

/** 标题栏齿轮的设置浮层：风格 正常/大型 + 说明 + 重置/完成。rect 支持 DOMRect 与普通四元组。 */
function openLookMenu(node, rect) {
    ensureStyle();
    closeLookMenu();
    const pop = makeEl("div", POP_CLASS);

    const head = makeEl("div", POP_CLASS + "-head");
    const icon = makeEl("span");
    icon.innerHTML = gearIconSvg();
    const close = makeEl("button", POP_CLASS + "-close", "×");
    close.type = "button";
    close.title = DONE();
    close.addEventListener("click", closeLookMenu);
    head.append(icon, makeEl("span", "", TITLE()), close);

    const body = makeEl("div", POP_CLASS + "-body");
    const row = makeEl("div", POP_CLASS + "-row");
    row.append(makeEl("div", POP_CLASS + "-label", STYLE_LABEL()));
    const seg = makeEl("div", POP_CLASS + "-seg");
    const buttons = [false, true].map((big) => {
        const btn = makeEl("button", "", big ? LOOK_BIG() : LOOK_NORMAL());
        btn.type = "button";
        btn.addEventListener("click", () => {
            setLook(node, big);
            sync();
        });
        seg.append(btn);
        return { big, btn };
    });
    row.append(seg);
    body.append(row);

    const dl = makeEl("div", POP_CLASS + "-dl");
    for (const [term, hint] of [[LOOK_NORMAL(), HINT_NORMAL()], [LOOK_BIG(), HINT_BIG()]]) {
        const line = makeEl("div");
        line.append(makeEl("span", "term", term), makeEl("span", "detail", " — " + hint));
        dl.append(line);
    }
    body.append(dl);

    const foot = makeEl("div", POP_CLASS + "-foot");
    const reset = makeEl("button", POP_CLASS + "-btn", RESET());
    reset.type = "button";
    reset.title = zhPair("Back to the default look", "恢复默认外观");
    reset.addEventListener("click", () => {
        setLook(node, false);
        sync();
    });
    const done = makeEl("button", POP_CLASS + "-btn primary", DONE());
    done.type = "button";
    done.addEventListener("click", closeLookMenu);
    foot.append(reset, done);

    pop.append(head, body, foot);
    document.body.append(pop);

    const sync = () => {
        for (const { big, btn } of buttons) btn.classList.toggle("on", isBig(node) === big);
    };
    sync();

    const place = () => {
        const popRect = pop.getBoundingClientRect();
        const a = rect?.getBoundingClientRect ? rect.getBoundingClientRect() : rect;
        if (!a) return;
        let left = Math.min(a.left, window.innerWidth - popRect.width - 8);
        let top = a.bottom + 4;
        if (top + popRect.height > window.innerHeight - 8) top = Math.max(8, a.top - popRect.height - 4);
        pop.style.left = Math.max(8, left) + "px";
        pop.style.top = top + "px";
    };
    place();
    requestAnimationFrame(place);

    const abort = new AbortController();
    document.addEventListener("pointerdown", (event) => {
        // 点齿轮本身交给 mousedown 处理（可再次点击收起），其余外部点击即关闭。
        if (!pop.contains(event.target) && !event.target?.closest?.("." + GEAR_CLASS)) closeLookMenu();
    }, { capture: true, signal: abort.signal });
    window.addEventListener("keydown", (event) => {
        if (event.key === "Escape") { event.stopPropagation(); closeLookMenu(); }
    }, { capture: true, signal: abort.signal });
    activePop = { element: pop, abort };
}

function syncArea(node, area) {
    if (!area) return;
    area.placeholder = SETTINGS_TITLE_PLACEHOLDER();
    area.classList.add(AREA_CLASS);
    area.classList.toggle(BIG_CLASS, isBig(node));
}

const SETTINGS_TITLE_PLACEHOLDER = () => zhPair("Prompt, caption, or shared text", "提示词、字幕或共用文字");

/** Vue 2.0（Nodes 2.0）模式下按 node.id 找到节点外壳里的 textarea。 */
function vueArea(node) {
    const id = node?.id;
    if (id === undefined || id === null || !document?.querySelectorAll) return null;
    const want = String(id);
    for (const el of document.querySelectorAll(".lg-node textarea")) {
        const shell = el.closest?.(".lg-node");
        const raw = shell?.dataset?.nodeId;
        if (raw === want || raw?.endsWith(":" + want)) return el;
    }
    return null;
}

/** 经典模式下原生 widget 的 textarea；不同前端版本字段名不同，两个都认。 */
function widgetArea(widget) {
    return widget?.input_el || widget?.element || null;
}

/** 卡片容器：经典模式是核心的 .dom-widget，Vue 模式取 textarea 外层控件盒，别把 #101214 刷到整个节点壳。 */
function cardHolderOf(area) {
    return area?.closest?.(".dom-widget")
        || (area?.closest?.(".lg-node") ? area.parentElement : null)
        || area?.parentElement
        || null;
}

/** 把占位符、卡片与外观类同步到所有实际使用的 textarea 上（经典与 Vue 双模式）。 */
function refresh(node) {
    const widget = node.widgets?.find((w) => w.name === "text");
    const areas = [widgetArea(widget), vueArea(node)].filter(
        (el) => el?.tagName === "TEXTAREA");
    for (const area of areas) {
        syncArea(node, area);
        const holder = cardHolderOf(area);
        holder?.classList.add(CARD_CLASS);
        holder?.classList.toggle(BIG_CLASS, isBig(node));
    }
    mountTitleGear(node);
}

/* -------------------------------------------------------- 标题栏齿轮（LoRA 堆同款机制） */
// 齿轮不挂在核心管理的 .dom-widget 文本框外壳上（刷新 / 第三方扩展重建外壳会被抹掉），
// 而是像 LoRA 堆、忽略多组一样常驻标题栏：Vue 下插进 .lg-node-header > div 的 flex 行、
// 排在帮助徽章「?」左侧；经典画布由 onDrawForeground 画在「?」左侧 20px。
const GEAR_SCALE = 0.85;
const GEAR_INK = "rgba(155,162,170,0.8)";
const gearCenter = (w) => [w - 36, -15];

const gearTracked = new Map(); // node -> gearBtn
let gearTimer = null;

function createGear(node) {
    ensureStyle();
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = GEAR_CLASS;
    btn.innerHTML = gearIconSvg();
    const label = SETTINGS_TITLE();
    btn.title = label;
    btn.setAttribute("aria-label", label);
    btn.setAttribute("data-qgtools-menu-toggle", "1");
    const open = (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (activePop) closeLookMenu();
        else openLookMenu(node, btn.getBoundingClientRect());
    };
    btn.addEventListener("mousedown", open);
    btn.addEventListener("click", (e) => e.stopPropagation());
    btn.addEventListener("pointerdown", (e) => { e.stopPropagation(); e.preventDefault(); });
    btn.addEventListener("pointerup", (e) => e.stopPropagation());
    btn.addEventListener("dblclick", (e) => e.stopPropagation());
    return btn;
}

/** Vue 节点外壳。子图节点带图层前缀（"3:12"），先整串比，再唯一后缀比。 */
function shellOf(node) {
    const id = node?.id;
    if (id === undefined || id === null) return null;
    const want = String(id);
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

function mountTitleGear(node) {
    const btn = gearTracked.get(node);
    if (!btn) return;
    if (!vueNodesEnabled() || node.flags?.collapsed) {
        if (btn.parentElement) btn.remove();
        return;
    }
    const row = shellOf(node)?.querySelector(".lg-node-header > div");
    if (!row) return; // Vue 还没渲染出这颗节点，下一次巡检再挂
    // loadGraphData 重建节点对象时外壳 id 不变，旧齿轮可能残留在同一行，先清掉避免叠两颗
    for (const stale of row.querySelectorAll("." + GEAR_CLASS)) {
        if (stale !== btn) stale.remove();
    }
    const help = row.querySelector(".qgtools-help-badge");
    if (btn.parentElement !== row) {
        if (help) row.insertBefore(btn, help);
        else row.append(btn);
    } else if (help && (btn.compareDocumentPosition(help) & Node.DOCUMENT_POSITION_PRECEDING)) {
        row.insertBefore(btn, help);
    }
}

function installGear(node) {
    ensureStyle();
    if (!gearTracked.has(node)) gearTracked.set(node, createGear(node));
    mountTitleGear(node);
    if (gearTimer) return;
    gearTimer = setInterval(() => {
        let alive = 0;
        for (const [n, btn] of gearTracked) {
            if (n.isAdded?.() === false || !n.graph?._nodes?.includes(n)) {
                btn.remove();
                gearTracked.delete(n);
                continue;
            }
            // 顺带兜底核心晚建的 textarea 外壳：卡片类、占位符与外观不依赖单次回调时序
            refresh(n);
            mountTitleGear(n);
            alive++;
        }
        if (!alive && gearTimer) {
            clearInterval(gearTimer);
            gearTimer = null;
        }
    }, GEAR_SWEEP_MS);
}

function uninstallGear(node) {
    gearTracked.get(node)?.remove();
    gearTracked.delete(node);
    if (activePop && !gearTracked.size) closeLookMenu();
}

function hitsClassicGear(node, pos) {
    if (vueNodesEnabled() || node.flags?.collapsed || (node.size?.[0] || 0) < 140) return false;
    const [cx, cy] = gearCenter(node.size[0]);
    return Boolean(pos && pos[0] >= cx - 10 && pos[0] <= cx + 10
        && pos[1] >= cy - 11 && pos[1] <= cy + 11);
}

function classicGearRect(node) {
    const ds = app.canvas?.ds;
    const rect = app.canvas?.canvas?.getBoundingClientRect?.();
    const scale = ds?.scale || 1;
    const off = ds?.offset || [0, 0];
    const [cx, cy] = gearCenter(node.size?.[0] || 0);
    const [nx, ny] = node.pos || [0, 0];
    const left = rect ? rect.left + (nx + cx + off[0]) * scale : innerWidth / 2 - 130;
    const top = rect ? rect.top + (ny + cy + off[1]) * scale : innerHeight / 2 - 200;
    return { left, top, right: left + 16 * scale, bottom: top + 16 * scale };
}

function drawClassicGear(ctx, w) {
    const [cx, cy] = gearCenter(w);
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
}

/** 统一入口：同步样式、补挂标题栏齿轮（新建 / 刷新恢复 / 重开工作流都会调）。 */
function ensureCard(node) {
    installGear(node);
    refresh(node);
    // 文本框外壳可能晚于节点回调几帧才由核心创建：短时补同步，长尾交给巡检定时器
    let ticks = 0;
    const sweep = () => {
        if (node.isAdded?.() === false || ++ticks > 90) return;
        const widget = node.widgets?.find((w) => w.name === "text");
        const areas = [widgetArea(widget), vueArea(node)].filter(
            (el) => el?.tagName === "TEXTAREA" && el.isConnected);
        if (areas.some((area) => cardHolderOf(area)?.classList.contains(CARD_CLASS))) return;
        refresh(node);
        requestAnimationFrame(sweep);
    };
    requestAnimationFrame(sweep);
}

app.registerExtension({
    name: "QG.TextCard",
    getNodeMenuItems(node) {
        if (node?.type !== NODE_TYPE) return [];
        return [{
            content: isBig(node) ? MENU_NORMAL() : MENU_BIG(),
            callback: () => toggleLook(node),
        }];
    },
    beforeRegisterNodeDef(nodeType, nodeData) {
        if (nodeData?.name !== NODE_TYPE) return;
        chainCallback(nodeType.prototype, "onNodeCreated", function () {
            ensureCard(this);
        });
        // 经典模式重开工作流 / Vue 模式节点重排后 textarea 会重建，补一次同步。
        chainCallback(nodeType.prototype, "onConfigure", function () {
            ensureCard(this);
        });
        chainCallback(nodeType.prototype, "onAdded", function () {
            ensureCard(this);
        });
        chainCallback(nodeType.prototype, "onRemoved", function () {
            uninstallGear(this);
        });
        // 经典画布：标题栏齿轮由 onDrawForeground 绘制，onMouseDown 命中。
        chainCallback(nodeType.prototype, "onDrawForeground", function (ctx) {
            if (vueNodesEnabled() || this.flags?.collapsed || (this.size?.[0] || 0) < 140) return;
            drawClassicGear(ctx, this.size[0]);
        });
        chainHandler(nodeType.prototype, "onMouseDown", function (event, pos) {
            if (!hitsClassicGear(this, pos)) return false;
            openLookMenu(this, classicGearRect(this));
            return true;
        });
    },
});
