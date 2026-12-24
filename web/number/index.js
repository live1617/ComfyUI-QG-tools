// QG 数值 —— 一张卡片 + 一个数字 + 右上角齿轮（前端）
//
// 后端只有两个控件（`kind` 下拉 + `value` 浮点），值照旧进 widgets_values，
// 存档 / 撤销 / API 导出都跟原生数字控件一致。外观上借 shared/widget_card.mjs
// 的卡片：左边一行小字「值」，右边一个可拖可点可滚的数字框（shared/scrub_input.mjs），
// 跟包里 LoRA 加载器等节点的数字框是同一件东西。
//
// 两个原生控件都被藏掉：
//   · `value` 由卡片那一行接管（卡片自己会 hideWidget，并把槽位画到行上）
//   · `kind` 藏得更彻底，改由卡片右上角那枚齿轮的开菜单来切换 ——
//     一个整数/浮点的二选一，占一整行下拉太浪费，也容易被动到
//
// 齿轮菜单还管「风格」（正常 / 大型）：大型把数字框加高到 56px，居中放大
// 显示，左右各一枚圆形步进按钮，适合每次运行都要改的那个参数。风格只存在
// 节点 properties 里（`qg_number_look`），不占控件、不改 widgets_values，
// 存档与 API 契约完全不变；设回「正常」时删掉该属性，跟从未改过的节点一致。
//
// 切模式的三件事（applyKind）：
//   1. 原生控件的 step / precision 跟着换（存档里那一闪、以及 scrub 的初值都看它）
//   2. 卡片上数字框的步进 / 细步进 / 小数位跟着换（scrub.setStep / setDecimals）
//   3. 切到整数时把挂着的小数四舍五入（不然框里显示 3.7、输出却是 4）
//
// 🔴 **输出槽类型永远 `*`，不跟着模式改**。后端 RETURN_TYPES 是类级静态声明
//    （`*`），真正的类型由 execute 的返回值决定。前端把 outputs[0].type 改成
//    `INT` 图个「一眼看出类型」，代价是**整数模式接不进 FLOAT 输入**：litegraph
//    的 connect() 遇到 INT → FLOAT 不抛错也不建线（静默失败），而 LoRA 强度正是
//    FLOAT（2026-10-23 实测：`*` / `FLOAT` / `INT,FLOAT` 都通，只有 `INT` 失败）。

import { app } from "/scripts/app.js";
import { sizeFor } from "../shared/node_width.mjs?v=202612241340";
import { roundHalfAway } from "../shared/scrub_input.mjs?v=202612241340";
import { BRAND, chainCallback, notifyQgChange, zhPair } from "../shared/index.mjs?v=202612241340";
import { mountWidgetCard } from "../shared/widget_card.mjs?v=202612241340";
import {
    closeSettingsMenu,
    gearIconSvg,
    openSettingsMenu,
} from "../shared/settings_menu.mjs?v=202612241340";

const NODE_CLASS = "QG_Number";
// kind 的两个取值，必须和 nodes/qg_number.py 的 KINDS 逐字一致。
const KIND_INT = "integer";
const KIND_FLOAT = "float";
// 风格两档与节点 properties 的键名：normal / big，切回正常即删除该属性。
const LOOK_PROPERTY = "qg_number_look";
const LOOK_NORMAL = "normal";
const LOOK_BIG = "big";
const BIG_ROW_HEIGHT = 56;
// 大型档数字用固定青色（与参考浮点节点大数字同色），不跟随 QG 主题强调色。
const BIG_NUMBER_COLOR = "#6fe0d6";
const FONT = `-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif`;
// 每种模式的三件套：粗步进 / Shift 细步进 / 小数位。
// 整数模式的细步进也必须是 1，否则 Shift 拖出来的 0.5 会被小数位 0 吃掉。
const MODES = {
  [KIND_INT]: { step: 1, fineStep: 1, decimals: 0 },
  [KIND_FLOAT]: { step: 0.1, fineStep: 0.01, decimals: 2 },
};
// 卡片的下限宽度：够放「值」两个字加一个能看清 6 位数的框。
const MIN_WIDTH = sizeFor("QG_Number").minW;

const widgetOf = (node, name) => node.widgets?.find((widget) => widget.name === name);

function kindOf(node) {
  return widgetOf(node, "kind")?.value === KIND_FLOAT ? KIND_FLOAT : KIND_INT;
}

const modeOf = (kind) => MODES[kind] ?? MODES[KIND_INT];

// 卡片上的数字框跟着模式换步进 / 小数位。
// 🔴 不要只在一处调它：读档、撤销、别处改 kind 都会让「框还停在旧小数位」。
//    所以 bindScrub 把卡片每次 refresh 的 sync 都套上这一层 —— 谁刷新谁对齐。
function retune(node, kind) {
  const mode = modeOf(kind ?? kindOf(node));
  const scrub = node.__qgCard?.controls?.get("value");
  scrub?.setStep(mode.step, mode.fineStep);
  scrub?.setDecimals(mode.decimals);
}

// 卡片 refresh 时会对每个受管控件调 `control.set(values[name])`，
// 这里在 set 前面插一道「先对齐当前模式」，一劳永逸。
function bindScrub(node) {
  const scrub = node.__qgCard?.controls?.get("value");
  if (!scrub || scrub.__qgBound) return;
  scrub.__qgBound = true;
  const set = scrub.set;
  scrub.set = function (value) {
    retune(node);
    return set.call(this, value);
  };
}

function applyKind(node, kind) {
  const mode = modeOf(kind);
  const isFloat = kind === KIND_FLOAT;
  const value = widgetOf(node, "value");

  // 只改 precision，不动 step。原生控件是藏起来的，step 只影响那个看不见的拖动，
  // 但前端的 value 访问器会按它取整 —— 写成 0.1 的话输入 1.25 会被吃成 1.3
  // （踩过）。step 留给 Python 声明成足够细的一格。
  if (value?.options) value.options.precision = mode.decimals;

  retune(node, kind);

  if (!isFloat && value) {
    // 与后端同一把尺子：.5 远离零（Math.round(-2.5) 是 -2，后端是 -3）。
    const rounded = roundHalfAway(Number(value.value) || 0);
    if (rounded !== Number(value.value)) {
      value.value = rounded;
      value.callback?.(rounded);
    }
  }

  // 输出槽恒 `*`（见文件头）。主动兜一次：老存档里可能是 INT / FLOAT。
  const out = node.outputs?.[0];
  if (out && out.type !== "*") out.type = "*";

  node.setDirtyCanvas?.(true, true);
}

function setKind(node, kind) {
  if (kind !== KIND_INT && kind !== KIND_FLOAT) return;
  const kindWidget = widgetOf(node, "kind");
  if (kindWidget && kindWidget.value !== kind) {
    kindWidget.value = kind;
    // 控件上挂着 applyKind（见 installKindHook）和卡片的 refresh，走一遍
    kindWidget.callback?.(kind);
  }
  applyKind(node, kind);
  notifyQgChange();
}

// 兜一道：不管是谁改的 kind（齿轮菜单、右键把下拉转成输入再连线、扩展、脚本），
// 只要走了控件的 callback，外观就跟上。齿轮菜单的 setKind 也走这条。
function installKindHook(node) {
  const kindWidget = widgetOf(node, "kind");
  if (!kindWidget || node.__qgKindHooked) return;
  node.__qgKindHooked = true;
  const original = kindWidget.callback;
  kindWidget.callback = function (value, ...rest) {
    const result = original?.apply(this, [value, ...rest]);
    applyKind(node, value === KIND_FLOAT ? KIND_FLOAT : KIND_INT);
    return result;
  };
}

// ---------------------------------------------------------------- 风格（正常 / 大型）
//
// 风格是每张节点自己的外观偏好，存在 properties 里，跟着工作流存档；
// 不改 widget、不改输出、不改 API。读档时 properties 由 configure 恢复，
// 因此在 onConfigure 里也要再套一次 applyLook。

function lookOf(node) {
  return node?.properties?.[LOOK_PROPERTY] === LOOK_BIG ? LOOK_BIG : LOOK_NORMAL;
}

const NUMBER_LOOK_CSS_ID = "qgtools-number-look-css";
function ensureNumberLookCss() {
  if (document.getElementById(NUMBER_LOOK_CSS_ID)) return;
  const style = document.createElement("style");
  style.id = NUMBER_LOOK_CSS_ID;
  style.textContent = `
.qgtools-number-card.look-big{background:rgba(0,0,0,.34);border-color:rgba(0,180,170,.35)}
.qgtools-number-card.look-big .qgtools-card-row{grid-template-columns:1fr;height:${BIG_ROW_HEIGHT}px}
.qgtools-number-card.look-big .qgtools-card-label{display:none}
.qgtools-number-card.look-big .qgtools-card-control{margin-right:0}
.qgtools-number-card.look-big .qgtools-card-field{width:100%}
.qgtools-number-card.look-big .qgtools-card-field>.qgtools-scrub{flex:1 1 0;width:auto;height:100%;justify-content:center;align-items:center;gap:4px;border-color:transparent;border-radius:6px;background:#0f1516}
.qgtools-number-card.look-big .qgtools-card-field>.qgtools-scrub:focus-within{border-color:var(--qg-accent, ${BRAND})}
.qgtools-number-card.look-big .qgtools-card-field>.qgtools-scrub>.qgtools-scrub-input{order:1;flex:0 0 auto;width:auto;min-width:2ch;max-width:60%;field-sizing:content;color:${BIG_NUMBER_COLOR};text-shadow:0 0 .35em rgba(0,180,170,.55);font:600 30px/1 ${FONT};text-align:center}
.qgtools-number-card.look-big .qgtools-card-field>.qgtools-scrub>.qgtools-scrub-unit{order:2}
.qgtools-number-card.look-big .qgtools-card-field>.qgtools-scrub>.qgtools-scrub-unit:empty{display:none}
.qgtools-number-card.look-big .qgtools-card-field>.qgtools-scrub>.qgtools-scrub-step{display:contents}
.qgtools-number-card.look-big .qgtools-card-field>.qgtools-scrub>.qgtools-scrub-step>button{flex:none;width:30px;height:30px;border-radius:15px;background:transparent;color:#8ba3a1}
.qgtools-number-card.look-big .qgtools-card-field>.qgtools-scrub>.qgtools-scrub-step>button:first-child{order:3}
.qgtools-number-card.look-big .qgtools-card-field>.qgtools-scrub>.qgtools-scrub-step>button:last-child{order:0}
.qgtools-number-card.look-big .qgtools-card-field>.qgtools-scrub>.qgtools-scrub-step>button:hover{background:rgba(255,255,255,.06);color:var(--qg-accent, ${BRAND})}
.qgtools-number-card.look-big .qgtools-card-field>.qgtools-scrub>.qgtools-scrub-step>button>svg{transform:rotate(90deg) scale(1.6)}
.qgtools-number-card.look-big .qgtools-card-corner{top:11px;right:12px;height:22px}
.qgtools-number-card.look-big .qgtools-card-gear{width:22px;height:22px;border-color:transparent;background:transparent}
`;
  document.head.append(style);
}

function applyLook(node, restoring = false) {
  const card = node?.__qgCard;
  if (!card?.root || !card.rows?.length) return;
  const big = lookOf(node) === LOOK_BIG;
  card.root.classList.toggle("look-big", big);
  const row = card.rows[0].row;
  const wanted = big ? BIG_ROW_HEIGHT : undefined;
  if (row.height !== wanted) {
    row.height = wanted;
    // 手动切换：保留用户拖出来的额外高度，由 nodeHeightAfterCardChange 按差值平移。
    // 读档恢复：存档里的高度已经含大型档那 30px，不能再加一次。
    card.byHand = !restoring;
    card.restoring = restoring;
    try { card.refresh(); } finally { card.byHand = false; card.restoring = false; }
  } else {
    // 即使行高没变，也要刷新 --qgtools-card-corner（大型时齿轮让位 0px）。
    card.refresh();
  }
  node.setDirtyCanvas?.(true, true);
}

function setLook(node, look) {
  if (look !== LOOK_NORMAL && look !== LOOK_BIG) return;
  node.properties ??= {};
  if (look === LOOK_BIG) node.properties[LOOK_PROPERTY] = LOOK_BIG;
  else delete node.properties[LOOK_PROPERTY];
  applyLook(node);
  notifyQgChange();
}

// ---------------------------------------------------------------- 齿轮（卡片右上角）
//
// 以前画在标题栏上（`?` 左边 22px）：靠 onDrawForeground 画、onMouseDown 接点击。
// Nodes 2.0 下这两个钩子全停 —— 齿轮既不显示也点不到，等于「数值设置」菜单
// 直接没了入口。改挂到 mountWidgetCard 的 corner：卡片右上角、跟第一行齐平，
// 两种渲染模式下都在（卡片本身走 addDOMWidget，两条路都通）。
//
// corner 的约定：返回 { element, sync(values) }，sync 返回值 = 每行控件右侧
// 要给这枚齿轮让出的像素（卡片据此设 --qgtools-card-corner）。
const GEAR_SIZE = 24;
const CORNER_RESERVE = 30; // 齿轮 24 + 与控件之间的 6px 呼吸

function makeGearCorner(node) {
  const gear = document.createElement("button");
  gear.type = "button";
  gear.className = "qgtools-card-gear";
  gear.title = zhPair("Number settings", "数值设置");
  gear.innerHTML = gearIconSvg(14);
  // 告诉共享菜单「这枚按钮是开关」：它点下去时不要先把菜单关掉，否则我们的
  // toggleKindMenu 会以为菜单本来是关的、再开一次 —— 表现是点第二次关不掉。
  gear.dataset.qgtoolsMenuToggle = "";
  gear.addEventListener("click", () => toggleKindMenu(node));
  // 菜单要按屏幕坐标定位，所以点击时按这枚按钮的 rect 现算（见 gearAnchor）。
  // 卡片重建会换掉元素，所以每次挂载都重新记一遍。
  node.__qgNumberGear = gear;
  // 大型时数字框占满整行，齿轮叠在右上角，不再占控件宽度。
  return { element: gear, sync: () => (lookOf(node) === LOOK_BIG ? 0 : CORNER_RESERVE) };
}

// 齿轮的屏幕矩形 → 菜单锚点。点开时才量一次：缩放 / 拖动之后缓存的坐标会过期，
// 菜单就会飘到别的角落去（以前按 canvas 世界坐标换算，DOM 元素用不上那套）。
function gearAnchor(node) {
  const gear = node.__qgNumberGear;
  const rect =
    gear?.isConnected
      ? gear.getBoundingClientRect()
      : { left: 0, top: 0, bottom: GEAR_SIZE, width: GEAR_SIZE };
  return { left: rect.left, top: rect.top, bottom: rect.bottom, width: rect.width };
}

// ---------------------------------------------------------------- 齿轮菜单
//
// 用包里统一的设置弹层（跟 LoRA 加载器、变换编辑器同一套）。
// `persist: false` 很关键：kind 是每个节点自己的状态，不是「这类节点的默认值」，
// 存进 localStorage 会让新建的节点跟着上次那个节点的模式走。
const MENU_SCOPE = "number";
// 🔴 造在函数里而不是顶层常量：`zhPair` 读的是「当前界面语言」，模块顶层求值时
// app.i18n 可能还没挂上，只能退到 <html lang> 猜 —— 猜错就是英文界面露中文。
// `options` 里的中文值是**数据**（kind widget 的取值，后端 COMBO 就用这两个字），
// 绝不能翻，只翻 label / hint / optionHints 这些纯显示的。
const menuSchema = () => [
  {
    key: "kind",
    label: zhPair("Type", "类型"),
    hint: zhPair("Whether this node outputs a whole number or a decimal", "输出的数是整数还是小数"),
    type: "choice",
    options: [KIND_INT, KIND_FLOAT],
    // 按钮文字自己给：取值 `integer`/`float` 保持不动（提交的就是它），只把**显示**
    // 做成双语，否则汉化插件会把 float 翻成「浮点」、integer 留着，一半一半。
    // 英文界面故意保持小写取值原样，跟后端下拉的写法一致。
    optionLabels: {
      [KIND_INT]: zhPair("integer", "整数"),
      [KIND_FLOAT]: zhPair("float", "浮点"),
    },
    optionHints: {
      [KIND_INT]: zhPair(
        "Whole numbers, step 1, no decimals in the box",
        "输出整数，步进 1，框里不显示小数",
      ),
      [KIND_FLOAT]: zhPair(
        "Decimals, step 0.1 (hold Shift for 0.01), two decimal places",
        "输出小数，步进 0.1（按住 Shift 是 0.01），两位小数",
      ),
    },
    persist: false,
  },
  {
    key: "look",
    label: zhPair("Look", "风格"),
    hint: zhPair("How this box shows its number. Stored on this node.", "这个数字框怎么显示。保存在当前节点上。"),
    type: "choice",
    options: [LOOK_NORMAL, LOOK_BIG],
    optionLabels: {
      [LOOK_NORMAL]: zhPair("Normal", "正常"),
      [LOOK_BIG]: zhPair("Large", "大型"),
    },
    optionHints: {
      [LOOK_NORMAL]: zhPair(
        "the usual number box with its label.",
        "带标签的普通数字框。",
      ),
      [LOOK_BIG]: zhPair(
        "one large centred number, for a setting you change on every run.",
        "大号居中的一个数字，适合每次运行都要改的参数。",
      ),
    },
    persist: false,
  },
];

// 菜单挂在 document.body 上，跟节点没有父子关系，所以「这一枚齿轮点第二次＝关」
// 只能自己记：再查一遍 DOM，弹层还在就是开着。
let menuNode = null;

function toggleKindMenu(node) {
  if (menuNode === node && document.querySelector(".qgtools-set-pop")) {
    closeSettingsMenu();
    menuNode = null;
    return;
  }
  menuNode = node;
  openSettingsMenu({
    scope: MENU_SCOPE,
    schema: menuSchema(),
    anchor: gearAnchor(node),
    title: zhPair("Number settings", "数值设置"),
    initial: { kind: kindOf(node), look: lookOf(node) },
    onChange: (values, key) => {
      // key 为 null 是「Reset」按的，persist:false 的项保持不动
      if (key === "kind") setKind(node, values.kind);
      else if (key === "look") setLook(node, values.look);
    },
  });
}

// 节点被删就收掉菜单：弹层挂在 document.body 上，跟节点没有父子关系，
// 不主动关就会留一个孤零零的浮层在画布上。
function hookLifecycle(node) {
  chainCallback(node, "onRemoved", function () {
    if (menuNode === this) {
      closeSettingsMenu();
      menuNode = null;
    }
  });
}

// ---------------------------------------------------------------- 挂载

function mount(node) {
  if (node.__qgNumber) return;
  node.__qgNumber = true;

  // `value` 由卡片那一行接管；`kind` 直接藏起来，交给右上角齿轮的菜单。
  mountWidgetCard(node, {
    rows: [{ widget: "value", label: zhPair("Value", "值"), trimZeros: true }],
    minWidth: MIN_WIDTH,
    hide: ["kind"],
    corner: makeGearCorner,
  });
  ensureNumberLookCss();
  node.__qgCard.root.classList.add("qgtools-number-card");
  // 卡片建好之后：先挂 kind 的回调与数字框的模式对齐，再校一次外观。
  // 建卡片的时候只看到 Python 声明的默认步进，存档里是浮点的话要在这里才对得上。
  installKindHook(node);
  bindScrub(node);
  applyKind(node, kindOf(node));
  applyLook(node);
  hookLifecycle(node);

  // 🔴 读档时 kind 是直接写进 widget 的，不走 callback，所以这里必须补一次。
  //    等 microtask 是因为 widgets_values 要等这一轮 configure 结束才填完；
  //    风格存在 properties 里，configure 之后才恢复，同样要在这里补。
  chainCallback(node, "onConfigure", function () {
    queueMicrotask(() => {
      applyKind(this, kindOf(this));
      applyLook(this, true);
    });
  });
}

app.registerExtension({
  name: "QG.Number",
  beforeRegisterNodeDef(nodeType, nodeData) {
    if (nodeData?.name !== NODE_CLASS) return;
    chainCallback(nodeType.prototype, "onNodeCreated", function () {
      mount(this);
    });
  },
});

console.log("[QG-tools] number node ready");
