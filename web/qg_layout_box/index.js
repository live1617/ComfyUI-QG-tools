import { app } from "/scripts/app.js";
import { sizeFor } from "../shared/node_width.mjs?v=202612252314";
import { zhPair } from "../shared/zh.mjs?v=202612252314";

/**
 * QG 布局框 —— 自写 canvas 画板前端（经典前端与 Nodes 2.0 通用）。
 *
 * 挂在 QG_LayoutBox 节点上（合并自作者自有插件 ComfyUI-QG-LayoutBox），把框写进隐藏 layout 控件：
 *   {"v":1,"boxes":[{x,y,w,h,type,text,desc,palette,angle}]}
 * x/y/w/h 为画布比例（0-1），angle 为顺时针角度（可选）。
 *
 * 交互（对齐经典画框板）：
 *   - 空白处拖拽建框；拖框内部移动；拖边/角缩放；拖顶部圆点旋转（Shift 5° 步进）
 *   - 选中框后双击弹窗集中编辑（类型/描述/文字/颜色/旋转/工具）；Delete 删框；方向键微移
 *   - 工具条：网格开关、全屏编辑（↙↗，Esc 关闭）、清除、⚙设置（网格尺寸）
 *   - 原生「画布宽 / 画布高」控件槽已移除（常隐藏，仅留 widget 对象存值），
 *     宽高由画布上方 W/H 输入条与左侧独立宽高输入口提供；
 *     输出 0-1000 网格 elements 供官方 FLUX 3 Image Layout Prompt 使用；
 *     节点本身不再生成提示词、也不选模型。
 *   - 背景图由后端 ui note 经 /view 显示于画布底下
 *
 * 仅用 ComfyUI 公开机制 registerExtension / addDOMWidget；全部逻辑自写。
 */
(function () {
  "use strict";

  var NODE_NAME = "QG_LayoutBox";
  var DATA_WIDGET = "layout";
  var UI_KEY = "qg_layout_boxes";
  // 宽度下限读尺寸表（web/shared/node_width.mjs 的 SIZES），不再写死 420。
  // 默认宽 430（与「加载图像」对齐），最小宽仍为画板自身的 420。
  var SIZE_ENTRY = sizeFor("QG_LayoutBox");
  var NODE_MIN_W = SIZE_ENTRY.minW || 420;
  var MIN_BOX_PX = 6;
  var HANDLE = 5;
  var KNOB_GAP = 18;
  // 底部控件区分配高度：只容纳工具条 + 单行说明（约 52px），编辑卡常驻双击弹窗、
  // 不占节点底部空间。固定值避免首帧 DOM 未布局时测到 0 导致节点高度算错。
  var CONTROLS_H = 72;
  // 画板区域（stage）高度下限与内边距：节点高度由用户拖拽决定，画板在剩余空间里等比适配。
  var STAGE_MIN_H = 180;
  var STAGE_MARGIN = 8;
  // 无 DOM 布局信息时（首帧/测试）从节点尺寸推算 stage 高度的 chrome 预留。
  var CHROME_H = 24;
  // 主画布图缩放同步：对齐参考插件的同类布局框节点。缩放变化先在下一帧同步，
  // 停止缩放后再补一次（CSS transform 生效有延迟），阈值 0.001 与 160ms  settle
  // 均与上游一致。
  var ZOOM_EPS = 0.001;
  var ZOOM_SETTLE_MS = 160;
  // 画布宽高输入条（节点内、画板上方）：与后端 DIM_MIN/DIM_MAX/DIM_STEP 一致。
  var DIM_MIN = 64;
  var DIM_MAX = 16384;
  var DIM_STEP = 16;
  var DIM_DEFAULT = 1024;
  var SIZEBAR_H = 38;
  var SIZEBAR_GAP = 8;
  var PALETTE = ["#5fc9c0", "#e0a030", "#4ea8de", "#e07a6a", "#9b7ede", "#7ac74f"];
  // 历史版本新建文字框时预填过占位值"文字"，它不是用户输入的图上文字。
  // 读取时归一化为空白，避免框内/预览图多显示一行多余的"文字"。
  var TEXT_PLACEHOLDER = "文字";

  // 编辑卡工具行的删除图标：原样式垃圾桶（与画布上画的垃圾桶同款；保持原有按钮风格）。
  var TRASH_SVG =
    '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" style="display:block;margin:auto;' +
    'fill:none;stroke:#ff9d94;stroke-width:1.3;stroke-linecap:round;stroke-linejoin:round;">' +
    '<path d="M3.4 4.4h9.2M6.2 4.4V2.8h3.6v1.6M4.8 6.1l.8 7.1h4.8l.8-7.1' +
    'M6.7 7.6v3.7M9.3 7.6v3.7"/></svg>';

  // 全屏按钮的 ↙↗ 双向角箭头：对齐官方边界框控件工具栏的展开图标。
  var FULLSCREEN_SVG =
    '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" style="display:block;margin:auto;' +
    'fill:none;stroke:currentColor;stroke-width:1.6;stroke-linecap:square;stroke-linejoin:miter;">' +
    '<path d="M8 8L14 2M9 2h5v5"/><path d="M8 8L2 14M7 14H2V9"/></svg>';

  var GRID_SIZES = ["自动", "8", "16", "32", "64"];

  // 只改前端显示名；后端 INPUT_TYPES 键名与 RETURN_NAMES 契约保持不变。
  // 每项 [英文, 中文]，运行时按当前界面语言取一份（本包前端规范：写死中文
  // 进不了汉化插件，英文界面会露出中文）。
  var INPUT_LABELS = {
    background: ["Background", "背景图"], bboxes: ["Ref boxes", "参考框"],
    width: ["Canvas width", "画布宽"], height: ["Canvas height", "画布高"],
    layout: ["Layout data", "布局数据"]
  };
  // 左侧独立输入口的显示名（与控件内的「画布宽 / 画布高」区分，对齐参考节点）
  var SLOT_LABELS = {
    width: ["Width", "宽度"], height: ["Height", "高度"]
  };
  var OUTPUT_LABELS = {
    preview: ["Preview", "预览图"], bboxes: ["Pixel boxes", "像素框"],
    mask: ["Mask", "遮罩"], elements: ["Elements", "元素"]
  };

  // 前端 graphToPrompt 用 slot.name 作为后端键名，绝不能改 name；
  // litegraph 渲染时优先读 label，所以只写 label 做显示名本地化。
  function localizeNames(node) {
    if (!node) return;
    (node.inputs || []).forEach(function (slot) {
      var pair = SLOT_LABELS[slot.name] || INPUT_LABELS[slot.name];
      if (pair) slot.label = zhPair(pair[0], pair[1]);
    });
    (node.outputs || []).forEach(function (slot) {
      if (OUTPUT_LABELS[slot.name]) slot.label = zhPair(OUTPUT_LABELS[slot.name][0], OUTPUT_LABELS[slot.name][1]);
    });
    (node.widgets || []).forEach(function (widget) {
      if (INPUT_LABELS[widget.name]) widget.label = zhPair(INPUT_LABELS[widget.name][0], INPUT_LABELS[widget.name][1]);
    });
  }

  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
  function num(v, d) { var n = Number(v); return isFinite(n) ? n : d; }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  // 兼容旧工作流里保存下来的英文字段值。
  function isAutoGrid(v) { return v === "自动" || v === "Auto"; }
  // 空白画布默认显示网格点阵（画布更醒目），接入背景图时默认关闭；
  // 用户手动切换后以 properties.qg_grid 为准。
  function defaultGridOn(board) {
    return !(board && (board._dimLink("background") || board.liveBg));
  }

  function chainCallback(obj, prop, cb) {
    if (!obj) return;
    var orig = obj[prop];
    if (typeof orig === "function") {
      obj[prop] = function () {
        var r = orig.apply(this, arguments);
        cb.apply(this, arguments);
        return r;
      };
    } else {
      obj[prop] = cb;
    }
  }

  function findWidget(node, name) {
    if (!node || !Array.isArray(node.widgets)) return null;
    for (var i = 0; i < node.widgets.length; i++) {
      if (node.widgets[i].name === name) return node.widgets[i];
    }
    return null;
  }

  // 隐藏时不改控件值与存档序列化（serializeValue 不受影响）。
  function hideWidget(w) {
    if (!w) return;
    w.hidden = true;
    if (!w.options) w.options = {};
    w.options.hidden = true;
  }

  function styleBtn(e, text, title, onClick) {
    e.textContent = text;
    e.title = title || "";
    e.style.cssText = "height:24px;padding:0 9px;font:600 10.5px sans-serif;cursor:pointer;" +
      "white-space:nowrap;background:#0f1516;color:#8ba3a1;border:1px solid #2a3437;border-radius:6px;";
    e.addEventListener("pointerdown", function (ev) { ev.stopPropagation(); });
    e.addEventListener("click", function (ev) { ev.stopPropagation(); onClick(); });
    return e;
  }

  // 纯图标工具按钮（全屏 ↙↗）：与 styleBtn 同色系/同高度，仅宽高收紧为正方形。
  function styleIconBtn(e, html, title, onClick) {
    e.innerHTML = html;
    e.title = title || "";
    if (e.setAttribute) e.setAttribute("aria-label", title || "");
    e.style.cssText = "width:26px;height:24px;padding:0;display:grid;place-items:center;cursor:pointer;" +
      "white-space:nowrap;background:#0f1516;color:#8ba3a1;border:1px solid #2a3437;border-radius:6px;";
    e.addEventListener("pointerdown", function (ev) { ev.stopPropagation(); });
    e.addEventListener("click", function (ev) { ev.stopPropagation(); onClick(); });
    return e;
  }

  function normalizeBox(raw) {
    if (!raw || typeof raw !== "object") return null;
    var x = num(raw.x, 0), y = num(raw.y, 0);
    var w = num(raw.w, num(raw.width, 0)), h = num(raw.h, num(raw.height, 0));
    if (w < 0) { x += w; w = -w; }
    if (h < 0) { y += h; h = -h; }
    var b = {
      x: clamp(x, 0, 1), y: clamp(y, 0, 1),
      w: clamp(w, 0, 1), h: clamp(h, 0, 1),
      type: raw.type === "text" ? "text" : "obj",
      text: typeof raw.text === "string" && raw.text.trim() !== TEXT_PLACEHOLDER ? raw.text : "",
      desc: typeof raw.desc === "string" ? raw.desc : "",
      palette: Array.isArray(raw.palette)
        ? raw.palette.filter(function (c) { return typeof c === "string" && c; }).slice(0, 5)
        : []
    };
    var a = num(raw.angle, 0);
    if (a) b.angle = clamp(a, -90, 90);
    return b;
  }

  // ================= Board =================

  // 活着的画板实例：主画布图缩放变化时统一同步各自的屏幕像素系数。
  var liveBoards = [];
  var zoomSeen = NaN;
  var zoomFrame = null;
  var zoomTimer = null;

  function syncGraphZoomAll() {
    for (var i = 0; i < liveBoards.length; i++) {
      var b = liveBoards[i];
      if (b && typeof b.syncGraphZoom === "function") b.syncGraphZoom();
    }
  }

  // 对齐 参考插件的 watchZoom：ds.scale 一变就排程下一帧同步，并在缩放停止后
  // 再补一次，避免 CSS transform 尚未应用时测到旧缩放。
  function watchGraphZoom(scale) {
    if (scale === zoomSeen) return;
    zoomSeen = scale;
    if (zoomFrame != null && typeof cancelAnimationFrame === "function") cancelAnimationFrame(zoomFrame);
    zoomFrame = (typeof requestAnimationFrame === "function")
      ? requestAnimationFrame(function () { zoomFrame = null; syncGraphZoomAll(); })
      : null;
    if (zoomFrame == null) syncGraphZoomAll();
    if (zoomTimer != null && typeof clearTimeout === "function") clearTimeout(zoomTimer);
    zoomTimer = (typeof setTimeout === "function")
      ? setTimeout(function () { zoomTimer = null; syncGraphZoomAll(); }, ZOOM_SETTLE_MS)
      : null;
  }

  // 主画布缩放/平移回调只允许挂一个，这里包一层（保留前端原有回调），
  // 让所有画板在图缩放变化时重建位图缓冲。Vue 节点模式下 onDrawForeground
  // 不触发，只能靠 ds.onChanged。
  function hookGraphScale(app) {
    var ds = app && app.canvas && app.canvas.ds;
    if (!ds || ds.__qgLayoutScaleHook) return;
    ds.__qgLayoutScaleHook = true;
    var prev = ds.onChanged;
    ds.onChanged = function () {
      var out = typeof prev === "function" ? prev.apply(this, arguments) : undefined;
      try {
        var nodes = (app.graph && app.graph._nodes) || [];
        for (var i = 0; i < nodes.length; i++) {
          var b = nodes[i] && nodes[i]._qgBoard;
          if (b && typeof b._syncGraphScale === "function") b._syncGraphScale();
        }
      } catch (e) { /* 缩放同步失败不影响画板使用 */ }
      watchGraphZoom(ds.scale);
      return out;
    };
  }

  // DOM 自绘框样式：每个框是独立 div，边框/标签/文字/手柄/旋钮/垃圾桶用
  // --qg-u（1/主画布图缩放）换算，任意图缩放下都保持屏幕像素恒定。
  function ensureCss() {
    var doc = typeof document !== "undefined" ? document : null;
    if (!doc || (doc.getElementById && doc.getElementById("qg-layout-box-css"))) return;
    var style = doc.createElement("style");
    style.id = "qg-layout-box-css";
    style.textContent = [
      // 深色背景画板框（对齐参考边界框节点）：整块 stage 是深色圆角框，
      // 背景图按长边等比居中放在里面，两侧自然露出深色底。
      ".qg-lb-stage{box-sizing:border-box;background:#0b0f10;border:1px solid rgba(0,180,170,.22);border-radius:8px}",
      // 画布本体突出显示：比 stage 亮一档的深色底 + 中性灰细边（对齐参考边界框），
      // 使画布四周轮廓与外围深色边带清晰分层，且不占用布局、不影响框坐标。
      ".qg-lb-frame{position:relative;flex:none;overflow:hidden;background:#161c1d;" +
      "box-shadow:0 0 0 1px #2e3a3c,0 6px 18px rgba(0,0,0,.35)}",
      ".qg-lb-frame canvas{position:absolute;left:0;top:0;display:block;touch-action:none;cursor:crosshair;outline:none}",
      ".qg-lb-boxes{position:absolute;inset:0;pointer-events:none;overflow:hidden}",
      ".qg-lb-box{position:absolute;box-sizing:border-box;box-shadow:inset 0 0 0 calc(1.5px*var(--qg-u,1)) var(--c);background:color-mix(in srgb,var(--c) 13%,transparent)}",
      ".qg-lb-box.sel{z-index:5;box-shadow:inset 0 0 0 calc(2.5px*var(--qg-u,1)) var(--c),0 0 0 calc(1px*var(--qg-u,1)) rgba(0,0,0,.55);background:color-mix(in srgb,var(--c) 22%,transparent)}",
      ".qg-lb-frame.pic .qg-lb-box{background:color-mix(in srgb,var(--c) 5%,transparent)}",
      ".qg-lb-frame.pic .qg-lb-box.sel{background:color-mix(in srgb,var(--c) 9%,transparent)}",
      ".qg-lb-strip{position:absolute;left:0;right:0;top:0;height:calc(4px*var(--qg-u,1));display:flex;pointer-events:none}",
      ".qg-lb-strip i{flex:1 1 0}",
      ".qg-lb-tag{position:absolute;left:0;bottom:100%;z-index:4;height:calc(13px*var(--qg-u,1));padding:0 calc(4px*var(--qg-u,1));border-radius:calc(3px*var(--qg-u,1)) calc(3px*var(--qg-u,1)) 0 0;background:var(--c);color:#04201d;font:600 calc(10px*var(--qg-u,1))/calc(13px*var(--qg-u,1)) ui-monospace,monospace;white-space:nowrap;pointer-events:none}",
      ".qg-lb-tag b{font-weight:800}",
      ".qg-lb-box.tag-in>.qg-lb-tag{bottom:auto;top:0;left:0;border-radius:0 0 calc(3px*var(--qg-u,1)) 0}",
      ".qg-lb-box.tag-r>.qg-lb-tag{left:auto;right:0}",
      ".qg-lb-box.tag-in.tag-r>.qg-lb-tag{right:0;border-radius:0 0 0 calc(3px*var(--qg-u,1))}",
      ".qg-lb-words{position:absolute;left:0;right:0;top:calc(3px*var(--qg-u,1));bottom:0;padding:0 calc(4px*var(--qg-u,1));overflow:hidden;color:#f4f8f8;font:500 calc(11px*var(--qg-u,1))/1.3 sans-serif;text-shadow:0 1px 2px #000,0 0 2px #000;white-space:pre-line;word-break:break-word;pointer-events:none}",
      ".qg-lb-box.tag-in>.qg-lb-words{top:calc(15px*var(--qg-u,1))}",
      ".qg-lb-handle{position:absolute;width:calc(5px*var(--qg-u,1));height:calc(5px*var(--qg-u,1));margin:calc(-2.5px*var(--qg-u,1)) 0 0 calc(-2.5px*var(--qg-u,1));display:none;z-index:6;background:#f4f8f8;box-shadow:0 0 0 calc(1px*var(--qg-u,1)) #061010}",
      ".qg-lb-box.sel .qg-lb-handle{display:block}",
      ".qg-lb-box.sel.no-tb .qg-lb-handle[data-h=\"n\"],.qg-lb-box.sel.no-tb .qg-lb-handle[data-h=\"s\"],.qg-lb-box.sel.no-lr .qg-lb-handle[data-h=\"e\"],.qg-lb-box.sel.no-lr .qg-lb-handle[data-h=\"w\"]{display:none}",
      ".qg-lb-handle[data-h=\"nw\"]{left:0;top:0;cursor:nwse-resize}",
      ".qg-lb-handle[data-h=\"n\"]{left:50%;top:0;cursor:ns-resize}",
      ".qg-lb-handle[data-h=\"ne\"]{left:100%;top:0;cursor:nesw-resize}",
      ".qg-lb-handle[data-h=\"e\"]{left:100%;top:50%;cursor:ew-resize}",
      ".qg-lb-handle[data-h=\"se\"]{left:100%;top:100%;cursor:nwse-resize}",
      ".qg-lb-handle[data-h=\"s\"]{left:50%;top:100%;cursor:ns-resize}",
      ".qg-lb-handle[data-h=\"sw\"]{left:0;top:100%;cursor:nesw-resize}",
      ".qg-lb-handle[data-h=\"w\"]{left:0;top:50%;cursor:ew-resize}",
      ".qg-lb-stem{position:absolute;left:50%;bottom:100%;width:calc(1px*var(--qg-u,1));height:calc(15.5px*var(--qg-u,1));margin-left:calc(-.5px*var(--qg-u,1));display:none;z-index:3;background:#f4f8f8;box-shadow:0 0 0 calc(.75px*var(--qg-u,1)) rgba(6,16,16,.75);pointer-events:none}",
      ".qg-lb-knob{position:absolute;left:50%;top:0;width:calc(9px*var(--qg-u,1));height:calc(9px*var(--qg-u,1));margin:calc(-4.5px*var(--qg-u,1)) 0 0 calc(-4.5px*var(--qg-u,1));transform:translateY(calc(-18px*var(--qg-u,1)));display:none;z-index:6;border-radius:50%;background:#5fc9c0;box-shadow:0 0 0 calc(1px*var(--qg-u,1)) #061010;cursor:grab}",
      ".qg-lb-box.sel>.qg-lb-knob,.qg-lb-box.sel>.qg-lb-stem{display:block}",
      ".qg-lb-box.knob-below>.qg-lb-knob{top:100%;transform:translateY(calc(18px*var(--qg-u,1)))}",
      ".qg-lb-box.knob-below>.qg-lb-stem{bottom:auto;top:100%}",
      ".qg-lb-box.knob-in>.qg-lb-knob{transform:translateY(calc(18px*var(--qg-u,1)))}",
      ".qg-lb-box.knob-in>.qg-lb-stem{bottom:auto;top:0}",
      ".qg-lb-del{position:absolute;right:calc(3px*var(--qg-u,1));bottom:calc(3px*var(--qg-u,1));width:calc(16px*var(--qg-u,1));height:calc(16px*var(--qg-u,1));display:none;place-items:center;border-radius:50%;background:rgba(26,31,32,.92);box-shadow:0 0 0 calc(1px*var(--qg-u,1)) #ff9d94;pointer-events:none}",
      // 垃圾桶 SVG 同样按 --qg-u 反向补偿：否则主画布放大时固定尺寸的图标会溢出圆底。
      ".qg-lb-del svg{width:calc(14px*var(--qg-u,1));height:calc(14px*var(--qg-u,1))}",
      ".qg-lb-box.hover>.qg-lb-del{display:grid}",
      // 全屏编辑层：对齐官方「边界框」全屏对话框——顶部工具条 + 左侧画板 + 右侧编辑栏。
      ".qg-lb-fs{position:fixed;inset:0;z-index:9500;display:flex;flex-direction:column;background:#141414}",
      ".qg-lb-fs-head{flex:none;display:flex;align-items:center;justify-content:space-between;gap:8px;height:36px;padding:0 10px;box-sizing:border-box;background:#141414;border-bottom:1px solid #2c2c2c;color:#e6e6e6;font:600 12px sans-serif}",
      ".qg-lb-fs-title{display:flex;align-items:center;gap:6px;white-space:nowrap}",
      ".qg-lb-fs-actions{display:flex;align-items:center;gap:5px;flex-wrap:nowrap}",
      ".qg-lb-fs-btn{height:24px;padding:0 8px;font:600 11px sans-serif;cursor:pointer;white-space:nowrap;background:#232323;color:#cfcfcf;border:1px solid #3a3a3a;border-radius:4px}",
      ".qg-lb-fs-btn:hover:not(:disabled){color:#fff;border-color:#666}",
      ".qg-lb-fs-btn:disabled{opacity:.4;cursor:default}",
      ".qg-lb-fs-btn.on{background:#22c1b0;color:#04201d;border-color:#22c1b0}",
      ".qg-lb-fs-body{flex:1;min-height:0;display:flex;flex-direction:row;overflow:hidden}",
      // ComfyUI 会给 DOM widget 加 h-full（height:100%），全屏下须显式覆盖；
      // canvasWrap 本身是 flex 容器，直接占满左侧区域并居中显示等比画板。
      ".qg-lb-fs-body>.qg-lb-fs-stage{flex:1 1 0;min-width:0;min-height:0;height:auto;display:flex;align-items:center;justify-content:center;overflow:hidden}",
      ".qg-lb-fs-side{flex:none;width:22%;min-width:300px;max-width:380px;box-sizing:border-box;display:flex;flex-direction:column;border-left:1px solid #2c2c2c;background:#141414;overflow-y:auto}",
      ".qg-lb-fs-guide{padding:10px 12px;color:#8a8a8a;font:11px/1.4 sans-serif}",
      ".qg-lb-fs-cards{display:flex;flex-direction:column;gap:8px;padding:8px 10px}",
      ".qg-lb-fs-card{position:relative;display:flex;flex-direction:column;gap:6px;padding:8px;border:1px solid #2c2c2c;border-radius:5px;background:#1b1b1b}",
      ".qg-lb-fs-card.sel{border-color:#22c1b0}",
      ".qg-lb-fs-card-head{display:flex;align-items:center;justify-content:space-between;color:#e6e6e6;font:600 11px sans-serif}",
      ".qg-lb-fs-card-del{width:20px;height:20px;padding:0;border:none;background:transparent;color:#9a9a9a;cursor:pointer}",
      ".qg-lb-fs-card-del:hover{color:#ff9d94}",
      ".qg-lb-fs-seg{display:grid;grid-template-columns:1fr 1fr;gap:2px;padding:2px;border:1px solid #333;border-radius:4px;background:#141414}",
      ".qg-lb-fs-seg-btn{height:22px;border:none;border-radius:3px;background:transparent;color:#9a9a9a;font:600 11px sans-serif;cursor:pointer}",
      ".qg-lb-fs-seg-btn.on{background:#2f2f2f;color:#fff}",
      ".qg-lb-fs-field{display:flex;flex-direction:column;gap:2px}",
      ".qg-lb-fs-field>span{color:#777;font:9px/1 sans-serif;letter-spacing:.05em}",
      ".qg-lb-fs-area,.qg-lb-fs-input{width:100%;box-sizing:border-box;padding:6px 7px;border:1px solid #333;border-radius:4px;background:#141414;color:#ddd;font:11px/1.35 sans-serif;outline:none;resize:vertical}",
      ".qg-lb-fs-area{min-height:44px;max-height:96px}",
      ".qg-lb-fs-card-foot{display:flex;align-items:center;gap:5px;color:#8a8a8a;font:11px sans-serif;flex-wrap:wrap}",
      ".qg-lb-fs-color{width:16px;height:16px;padding:0;border:1px solid #444;border-radius:3px;cursor:pointer}",
      ".qg-lb-fs-card-add{width:20px;height:18px;padding:0;border:1px dashed #444;border-radius:3px;background:transparent;color:#9a9a9a;cursor:pointer;font:600 11px sans-serif}",
      ".qg-lb-fs-pop{position:absolute;right:8px;bottom:26px;z-index:8;display:none;gap:3px;padding:4px;border:1px solid #444;border-radius:5px;background:#111}",
      ".qg-lb-fs-gridrow{display:flex;align-items:center;gap:6px;margin-top:auto;padding:8px 10px;border-top:1px solid #2c2c2c;color:#8a8a8a;font:11px sans-serif}",
      // 宽高输入条：隐藏 Chromium 原生 number spinner（紧凑高度下上箭头尖顶会被裁平），
      // 改为自绘上下三角按钮，任何 DPI / 缩放下箭头都完整且与输入框高度精确贴合。
      ".qg-lb-sizebar input[type=number]{-webkit-appearance:none;appearance:none;-moz-appearance:textfield}",
      ".qg-lb-sizebar input[type=number]::-webkit-inner-spin-button,.qg-lb-sizebar input[type=number]::-webkit-outer-spin-button{-webkit-appearance:none;appearance:none;margin:0}",
      ".qg-lb-sizebar-inp{position:relative;flex:1 1 0;min-width:0}",
      ".qg-lb-spin{position:absolute;right:1px;top:1px;bottom:1px;width:14px;display:flex;flex-direction:column;overflow:hidden;border-radius:0 3px 3px 0}",
      ".qg-lb-spin button{flex:1 1 0;display:flex;align-items:center;justify-content:center;padding:0;border:none;background:transparent;cursor:pointer}",
      ".qg-lb-spin button:hover:not(:disabled){background:#454b4f}",
      ".qg-lb-spin button:disabled{opacity:.35;cursor:default}",
      ".qg-lb-spin i.up{display:block;width:0;height:0;border-left:4px solid transparent;border-right:4px solid transparent;border-bottom:5px solid #b8c2c4}",
      ".qg-lb-spin i.down{display:block;width:0;height:0;border-left:4px solid transparent;border-right:4px solid transparent;border-top:5px solid #b8c2c4}",
      ".qg-lb-spin button:hover:not(:disabled) i.up{border-bottom-color:#eef2f3}",
      ".qg-lb-spin button:hover:not(:disabled) i.down{border-top-color:#eef2f3}"
    ].join("\n");
    (doc.head || doc.body || doc.documentElement).appendChild(style);
  }

  function Board(node, app) {
    var self = this;
    this.node = node;
    this.app = app;
    this.graphZoom = 1;
    liveBoards.push(this);
    hookGraphScale(app);
    localizeNames(node);
    this.dataWidget = findWidget(node, DATA_WIDGET);
    hideWidget(this.dataWidget);
    // 原生「画布宽 / 画布高」控件槽已移除：常隐藏，仅保留 widget 对象承载
    // 未接线时的宽高值供 graphToPrompt 序列化；宽高编辑走画布上方 W/H 输入条。
    this.widthWidget = findWidget(node, "width");
    this.heightWidget = findWidget(node, "height");
    hideWidget(this.widthWidget);
    hideWidget(this.heightWidget);
    this.boxes = this._read();
    // 撤销/重做栈：只存 boxes 快照（JSON 字符串），全屏与节点内共用。
    this._hist = [JSON.stringify(this.boxes)];
    this._histIdx = 0;
    this._suppressHist = false;
    this.selected = -1;
    this.drag = null;
    // 视图偏好（网格开关/网格大小/缩放）持久化在 node.properties。
    // 注意：加载工作流时 litegraph 先 createNode 触发 onNodeCreated（此时 properties
    // 还是默认空值），再 configure 恢复 properties 并触发 onConfigure。所以构造函数
    // 这里读到的是默认值，必须在 onConfigure 里再读一次——见 _readViewPrefs()。
    this._readViewPrefs();
    this._hoverIdx = -1;     // 鼠标悬停的框；垃圾桶删除按钮只对它显示
    this.bgUrl = "";
    this.bgImage = null;
    this._bgCache = null;   // 背景图显示级降采样缓存（_bgLayer）
    this.lastNote = null;
    // 接线即显示：背景图直接从上游图片节点即时加载，不必先运行工作流。
    this.autoSize = null;   // 实时加载的图片真实尺寸 [w,h]
    this.liveBg = false;    // 当前背景是否来自实时连线
    this._liveSig = "";     // 上游图片签名，避免每帧重复加载
    ensureCss();
    // stage 容器：占满节点分给画板的剩余空间，画板 frame 在其中等比居中。
    this.canvasWrap = document.createElement("div");
    this.canvasWrap.className = "qg-lb-stage";
    this.canvasWrap.style.cssText =
      "display:flex;align-items:center;justify-content:center;width:100%;height:100%;" +
      "flex:1;min-height:0;position:relative;overflow:hidden;";
    // 画板 frame：里面叠两层——canvas 负责背景与网格，boxLayer 用 DOM 自绘框。
    this.frame = document.createElement("div");
    this.frame.className = "qg-lb-frame";
    this.canvasWrap.appendChild(this.frame);
    this.canvas = document.createElement("canvas");
    this.canvas.tabIndex = 0;
    this.canvas.className = "qg-lb-canvas";
    this.canvas.style.cssText = "position:absolute;left:0;top:0;display:block;touch-action:none;cursor:crosshair;outline:none;";
    this.frame.appendChild(this.canvas);
    this.boxLayer = document.createElement("div");
    this.boxLayer.className = "qg-lb-boxes";
    this.frame.appendChild(this.boxLayer);
    this.ctx = this.canvas.getContext("2d");

    this.controls = document.createElement("div");
    this.controls.style.cssText =
      "display:flex;flex-direction:column;justify-content:flex-end;gap:5px;width:100%;box-sizing:border-box;" +
      "padding:4px 0;font:11px sans-serif;color:#c8dddd;";

    this._buildControls();
    this._buildSizeBar();

    // 画布上方的 W/H 数值条：与左侧独立宽高输入口配套，直接看到范围与当前画布尺寸。
    this.sizeBarWidget = node.addDOMWidget("qg_board_sizebar", "QGBoardSizeBar", this.sizeBar, {
      serialize: false, hideOnZoom: false,
      getHeight: function () { return SIZEBAR_H + SIZEBAR_GAP; },
      getMinHeight: function () { return SIZEBAR_H + SIZEBAR_GAP; },
      getMaxHeight: function () { return SIZEBAR_H + SIZEBAR_GAP; }
    });

    // 只声明下限、不锁定高度：前端把节点剩余高度全分给画板，节点被拖大/拖小时
    // 画板跟着等比缩放（与参考布局框一致），不再由画板反过来固定节点高度。
    this.canvasWidget = node.addDOMWidget("qg_board_canvas", "QGBoardCanvas", this.canvasWrap, {
      serialize: false, hideOnZoom: false,
      getMinHeight: function () { return STAGE_MIN_H; },
      getMaxHeight: function () { return undefined; },
      computeLayoutSize: function () { return { minWidth: 0, minHeight: STAGE_MIN_H }; }
    });
    this.controlsWidget = node.addDOMWidget("qg_board_controls", "QGBoardControls", this.controls, {
      serialize: false, hideOnZoom: false,
      getHeight: function () { return self._controlsHeight(); },
      getMinHeight: function () { return self._controlsHeight(); },
      getMaxHeight: function () { return self._controlsHeight(); }
    });

    this._bindEvents();
    this._hookDims();
    this.refresh();
    this._refreshControls();
    this._syncNote();
    // 编辑卡片按框数收起。
    // 首帧 DOM 尚未完成布局，等下一帧再按真实内容收紧节点高度。
    var self3 = this;
    if (typeof requestAnimationFrame === "function") {
      requestAnimationFrame(function () { if (self3.node) self3._fitNodeHeight(); });
    }
    // 节点被拖拽缩放/窗口变化导致 stage 尺寸变化时，重算画板跟随缩放并同步图缩放。
    if (typeof ResizeObserver === "function" && this.canvasWrap) {
      this._resizeObserver = new ResizeObserver(function () {
        self3.syncGraphZoom();
        self3.refresh();
      });
      this._resizeObserver.observe(this.canvasWrap);
    }
    this.syncGraphZoom();
  }

  // 从 node.properties 读回三项视图偏好。构造函数与工作流恢复（onConfigure）
  // 都要调用：litegraph 加载工作流时先建节点（properties 空）再 configure 恢复
  // properties，因此构造函数里读到的只是默认值，必须在 onConfigure 再读一次。
  // 只改内部状态；UI 高亮/重绘由调用方按需触发，避免构造期就触碰尚未创建的控件。
  Board.prototype._readViewPrefs = function () {
    var node = this.node;
    this.gridOn = node.properties && typeof node.properties.qg_grid === "boolean"
      ? node.properties.qg_grid : defaultGridOn(this);
    var storedGrid = (node.properties && node.properties.qg_grid_size) || "自动";
    this.gridSize = isAutoGrid(storedGrid) ? "自动" : storedGrid;
  };

  // 控件区高度恒定：底部工具行 + 单行说明实际约 52px，贴底显示；
  // 编辑卡常驻双击弹窗，不占节点底部空间，因此任何弹窗开关或节点缩放都不改变此值。
  Board.prototype._controlsHeight = function () {
    return CONTROLS_H;
  };

  // 画板上方 W/H 输入条：可直接输入画布像素尺寸，min/max/step 与后端一致，
  // 悬停可见范围；有背景图或宽高接线时对应维度只读并展示生效尺寸。
  Board.prototype._buildSizeBar = function () {
    var self = this;
    var bar = document.createElement("div");
    bar.className = "qg-lb-sizebar";
    bar.style.cssText =
      "display:flex;align-items:center;gap:8px;width:100%;height:" + SIZEBAR_H + "px;" +
      "margin-bottom:" + SIZEBAR_GAP + "px;box-sizing:border-box;padding:0 8px;" +
      "border:1px solid #2a3437;border-radius:8px;" +
      "background:#101214;color:#c8dddd;font:11px sans-serif;";
    var label = document.createElement("span");
    label.className = "qg-lb-sizebar-label";
    label.textContent = zhPair("Canvas size", "画布尺寸");
    label.style.cssText = "flex:none;color:#c8dddd;font-weight:600;white-space:nowrap;";
    bar.appendChild(label);
    // 左侧标签与右侧 W/H 组之间留白，W/H 组占 70%（对齐参考显示条）
    var spacer = document.createElement("span");
    spacer.style.cssText = "flex:1 1 auto;";
    bar.appendChild(spacer);
    var dims = document.createElement("div");
    dims.className = "qg-lb-sizebar-dims";
    dims.style.cssText = "flex:0 0 70%;display:flex;align-items:center;gap:8px;min-width:0;";
    bar.appendChild(dims);

    this.sizeInputs = {};
    [["width", "W"], ["height", "H"]].forEach(function (def, idx) {
      if (idx === 1) {
        var sep = document.createElement("span");
        sep.textContent = "×";
        sep.style.cssText = "flex:none;color:#8ba3a1;font:600 12px sans-serif;";
        dims.appendChild(sep);
      }
      var prefix = document.createElement("span");
      prefix.textContent = def[1];
      prefix.style.cssText = "flex:none;color:#c8dddd;font:600 12px ui-monospace,monospace;";
      dims.appendChild(prefix);
      var wrap = document.createElement("div");
      wrap.className = "qg-lb-sizebar-inp";
      wrap.style.cssText = "position:relative;flex:1 1 0;min-width:0;";
      var inp = document.createElement("input");
      inp.type = "number";
      inp.min = String(DIM_MIN);
      inp.max = String(DIM_MAX);
      inp.step = String(DIM_STEP);
      inp.value = String(DIM_DEFAULT);
      inp.title = zhPair(
        "Canvas " + (def[0] === "width" ? "width" : "height") + " in pixels (" + DIM_MIN + "-" + DIM_MAX + ", step " + DIM_STEP + ")",
        "画布" + (def[0] === "width" ? "宽" : "高") + "（像素），范围 " + DIM_MIN + "–" + DIM_MAX + "，步长 " + DIM_STEP);
      // 输入框 22px，自绘箭头组 20px（上下各多 1px）；隐藏原生 spinner 避免高 DPI 裁切
      inp.style.cssText = "display:block;width:100%;height:22px;padding:0 4px;box-sizing:border-box;" +
        "background:#2d3134;color:#eef2f3;border:1px solid #3a3f42;border-radius:4px;" +
        "font:600 11px ui-monospace,monospace;text-align:center;outline:none;";
      inp.addEventListener("pointerdown", function (e) { e.stopPropagation(); });
      inp.addEventListener("change", function () {
        var v = clamp(Math.round(num(inp.value, DIM_DEFAULT)), DIM_MIN, DIM_MAX);
        inp.value = String(v);
        self._setDimWidget(def[0], v);
      });
      wrap.appendChild(inp);

      // 自绘上下箭头：与原生 spinner 外观一致，但两个完整三角形不受高度/DPI 裁切
      var spin = document.createElement("div");
      spin.className = "qg-lb-spin";
      [["up", 1], ["down", -1]].forEach(function (sdef) {
        var btn = document.createElement("button");
        btn.type = "button";
        btn.setAttribute("data-dir", sdef[0]);
        btn.title = sdef[1] > 0 ? "+" + DIM_STEP : "-" + DIM_STEP;
        var tri = document.createElement("i");
        tri.className = sdef[0];
        btn.appendChild(tri);
        var timer = null;
        function stop() { if (timer) { clearInterval(timer); timer = null; } }
        function stepOnce() {
          if (inp.readOnly) return;
          var cur = clamp(Math.round(num(inp.value, DIM_DEFAULT)), DIM_MIN, DIM_MAX);
          var next = clamp(cur + sdef[1] * DIM_STEP, DIM_MIN, DIM_MAX);
          if (next === cur) return;
          inp.value = String(next);
          inp.dispatchEvent(new Event("change", { bubbles: true }));
        }
        btn.addEventListener("pointerdown", function (e) {
          e.stopPropagation();
          e.preventDefault();
          stepOnce();
          stop();
          timer = setInterval(stepOnce, 120);
          if (typeof window !== "undefined" && window.addEventListener) {
            window.addEventListener("pointerup", stop, { once: true });
          }
        });
        btn.addEventListener("pointerleave", stop);
        btn.addEventListener("pointercancel", stop);
        spin.appendChild(btn);
      });
      wrap.appendChild(spin);
      dims.appendChild(wrap);
      self.sizeInputs[def[0]] = inp;
    });
    this.sizeBar = bar;
  };

  // 输入条改值写回同名控件并触发其回调（与左侧输入口、控件共用同一份值）
  Board.prototype._setDimWidget = function (name, value) {
    var w = findWidget(this.node, name);
    if (!w) return;
    w.value = value;
    if (typeof w.callback === "function") {
      try { w.callback.call(w, value); } catch (e) { /* 忽略外部回调异常 */ }
    } else {
      this.refresh();
    }
    if (this.node.setDirtyCanvas) this.node.setDirtyCanvas(true, true);
  };

  // 同步输入条显示：接线/背景图/执行回执驱动时只读并显示当前生效尺寸
  Board.prototype._syncSizeBar = function () {
    if (!this.sizeInputs) return;
    var d = this._dims();
    var note = this.lastNote;
    var bgLocked = !!(this._dimLink("background") || this.liveBg || this.autoSize ||
      (note && Array.isArray(note.picture)));
    [["width", d.w, bgLocked || !!this._dimLink("width")],
     ["height", d.h, bgLocked || !!this._dimLink("height")]].forEach(function (p) {
      var inp = this.sizeInputs[p[0]];
      if (!inp) return;
      inp.value = String(p[1]);
      inp.readOnly = !!p[2];
      inp.style.opacity = p[2] ? "0.55" : "1";
      var btns = inp.parentNode && inp.parentNode.querySelectorAll
        ? inp.parentNode.querySelectorAll("button") : null;
      if (btns) Array.prototype.forEach.call(btns, function (b) { b.disabled = !!p[2]; });
      inp.title = p[2]
        ? zhPair("Driven by " + (bgLocked ? "the background picture" : "the " + p[0] + " input") + " (" + p[1] + " px)",
                 (bgLocked ? "由背景图决定" : "由" + (p[0] === "width" ? "宽度" : "高度") + "输入口决定") + "（" + p[1] + " px）")
        : zhPair("Canvas " + (p[0] === "width" ? "width" : "height") + " in pixels (" + DIM_MIN + "-" + DIM_MAX + ", step " + DIM_STEP + ")",
                 "画布" + (p[0] === "width" ? "宽" : "高") + "（像素），范围 " + DIM_MIN + "–" + DIM_MAX + "，步长 " + DIM_STEP);
    }, this);
  };

  // 节点尺寸下限校正：只保证画板可用空间，不收紧高度——
  // 高度由用户拖拽决定，画板在节点剩余空间里等比跟随缩放。
  Board.prototype._fitNodeHeight = function () {
    var n = this.node;
    if (!n || typeof n.setSize !== "function") return;
    try {
      var curW = (n.size && n.size[0]) || 0;
      var curH = (n.size && n.size[1]) || 0;
      var w = curW < NODE_MIN_W ? NODE_MIN_W : curW;
      var minH = STAGE_MIN_H + this._controlsHeight() + CHROME_H + SIZEBAR_H + SIZEBAR_GAP;
      var h = curH < minH ? minH : curH;
      if (w !== curW || h !== curH) {
        n.setSize([w, h]);
        this.refresh();
      }
    } catch (e) { /* 某些前端版本差异，忽略 */ }
  };

  // 取 width / height 输入槽当前连线（无连线返回 null）。
  // 兼容 LiteGraph 1.58+ 的 getInputLink 与旧版 inputs[i].link。
  Board.prototype._dimLink = function (name) {
    var node = this.node;
    if (!node || !Array.isArray(node.inputs)) return null;
    var idx = -1;
    node.inputs.forEach(function (s, i) { if (s.name === name) idx = i; });
    if (idx < 0) return null;
    var link = null;
    try {
      link = typeof node.getInputLink === "function"
        ? node.getInputLink(idx) : node.inputs[idx].link;
    } catch (e) {
      // onNodeCreated 时节点尚未挂入 graph，getInputLink 会抛 NullGraphError
      link = node.inputs[idx].link || null;
    }
    return link || null;
  };

  // 宽度/高度输入槽接线后，从上游数值控件节点即时读取尺寸（如 PrimitiveNode）。
  // 返回 null 表示上游是动态计算结果，此时由后端执行回执 note.size 提供真实尺寸。
  Board.prototype._linkedDimValue = function (name) {
    var link = this._dimLink(name);
    if (!link || !this.node || !this.node.graph) return null;
    if (typeof link === "number" || typeof link === "string") {
      var table = this.node.graph.links;
      link = table ? table[link] : null;
    }
    if (!link) return null;
    var oid = link.origin_id != null ? link.origin_id : (link._state && link._state.originNodeId);
    if (oid == null) return null;
    var src = typeof this.node.graph.getNodeById === "function"
      ? this.node.graph.getNodeById(oid) : null;
    if (!src || !Array.isArray(src.widgets)) return null;
    var ws = src.widgets, i, w = null;
    for (i = 0; i < ws.length; i++) {
      if (!ws[i].hidden && ws[i].name === name &&
          typeof ws[i].value === "number" && isFinite(ws[i].value)) { w = ws[i]; break; }
    }
    if (!w) {
      for (i = 0; i < ws.length; i++) {
        if (!ws[i].hidden && typeof ws[i].value === "number" && isFinite(ws[i].value) &&
            !(ws[i].options && ws[i].options.type === "combo")) { w = ws[i]; break; }
      }
    }
    return w ? clamp(Math.round(w.value), DIM_MIN, DIM_MAX) : null;
  };

  // 把 width / height 的输入槽从「控件兼输入槽」提升为左侧独立输入口：
  // 解除 slot.widget 绑定后，LiteGraph 会把它们画进左侧 slot 列（与背景图、
  // 参考框并列常显圆点），node.widgets 中的同名控件仍保留用于无输入时填写。
  Board.prototype._liftDimSlots = function () {
    var node = this.node;
    if (!node || !Array.isArray(node.inputs)) return;
    for (var i = 0; i < node.inputs.length; i++) {
      var s = node.inputs[i];
      if (s && (s.name === "width" || s.name === "height")) {
        delete s.widget;
        s._widget = undefined;
        delete s.pos;
      }
    }
  };

  // 原生「画布宽 / 画布高」控件槽常隐藏（只保留 widget 对象存值），
  // 无论是否接线都不再显示，也绝不调用 _fitNodeHeight，节点高度保持恒定。
  Board.prototype._syncDimWidgets = function () {
    hideWidget(findWidget(this.node, "width"));
    hideWidget(findWidget(this.node, "height"));
  };

  // 接线变化只触发画布重算与控件显隐，绝不调用 _fitNodeHeight。
  Board.prototype._syncDimLinks = function () {
    var node = this.node;
    if (!node) return;
    var sig = (this._dimLink("background") ? "1" : "0") +
      (this._dimLink("width") ? "1" : "0") + (this._dimLink("height") ? "1" : "0");
    this._syncDimWidgets();
    if (sig === this._dimLinkSig) return;
    this._dimLinkSig = sig;
    this.refresh();
  };

  Board.prototype._dims = function () {
    // 有背景图时画布跟随图片真实尺寸，与预览/像素框/遮罩一致；无图时才用宽高控件。
    // 接线即显示：运行前先用实时加载到的图片尺寸；运行后 note.size 与之相同。
    if (this.autoSize && this.autoSize.length >= 2) {
      return {
        w: clamp(Math.round(num(this.autoSize[0], 1024)), DIM_MIN, DIM_MAX),
        h: clamp(Math.round(num(this.autoSize[1], 1024)), DIM_MIN, DIM_MAX)
      };
    }
    var note = this.lastNote;
    if (note && Array.isArray(note.picture) && Array.isArray(note.size) && note.size.length >= 2) {
      return {
        w: clamp(Math.round(num(note.size[0], 1024)), DIM_MIN, DIM_MAX),
        h: clamp(Math.round(num(note.size[1], 1024)), DIM_MIN, DIM_MAX)
      };
    }
    // width / height 接线时：优先上游即时数值；上游为动态计算节点时用执行回执尺寸；
    // 未接线的维度仍用自身控件值，互不干扰。
    var wWidget = findWidget(this.node, "width");
    var hWidget = findWidget(this.node, "height");
    var noteSize = note && Array.isArray(note.size) && note.size.length >= 2 ? note.size : null;
    var linkedW = this._linkedDimValue("width");
    var linkedH = this._linkedDimValue("height");
    var wVal = linkedW !== null ? linkedW
      : (this._dimLink("width") && noteSize ? num(noteSize[0], num(wWidget && wWidget.value, 1024))
        : num(wWidget && wWidget.value, 1024));
    var hVal = linkedH !== null ? linkedH
      : (this._dimLink("height") && noteSize ? num(noteSize[1], num(hWidget && hWidget.value, 1024))
        : num(hWidget && hWidget.value, 1024));
    return {
      w: clamp(Math.round(wVal), DIM_MIN, DIM_MAX),
      h: clamp(Math.round(hVal), DIM_MIN, DIM_MAX)
    };
  };

  // stage 可用尺寸：优先量 DOM（clientWidth/Height 不受主画布图缩放影响），
  // 首帧或测试环境未完成布局时由节点尺寸扣除控件与边框推算。
  Board.prototype._stageSize = function () {
    var wrap = this.canvasWrap;
    if (wrap) {
      var cw = wrap.clientWidth, ch = wrap.clientHeight;
      if (cw > 0 && ch > 0) return { w: cw, h: ch };
      var r = typeof wrap.getBoundingClientRect === "function" ? wrap.getBoundingClientRect() : null;
      if (r && r.width > 0 && r.height > 0) return { w: r.width, h: r.height };
    }
    var n = this.node || {};
    var nw = (n.size && n.size[0]) || 430;
    var nh = (n.size && n.size[1]) || SIZE_ENTRY.h || 645;
    return {
      w: Math.max(STAGE_MIN_H, nw - 26),
      h: Math.max(STAGE_MIN_H, nh - this._controlsHeight() - CHROME_H - SIZEBAR_H - SIZEBAR_GAP)
    };
  };

  // 画板尺寸（fitFrame）：逻辑画布（背景图真实尺寸或宽/高控件）按宽高比等比
  // 适配节点分给画板的空间并居中，节点被拖大/拖小时画板跟随缩放。
  // 与参考布局框一致：不提供画板视图缩放。
  Board.prototype._frame = function () {
    var st = this._stageSize();
    var d = this._dims();
    var roomW = Math.max(20, st.w - STAGE_MARGIN * 2);
    var roomH = Math.max(20, st.h - STAGE_MARGIN * 2);
    var s = Math.min(roomW / d.w, roomH / d.h);
    return {
      w: Math.max(10, d.w * s),
      h: Math.max(10, d.h * s),
      fw: d.w, fh: d.h
    };
  };

  // 逻辑像素 -> 画板像素的比例（画板与逻辑画布同比例，无额外留边或视图缩放）。
  Board.prototype._fitScale = function () {
    var d = this._dims(), f = this._frame();
    return f.w / d.w;
  };

  Board.prototype._vs = function () {
    return this._fitScale();
  };

  // 逻辑画布在画板里的显示矩形：铺满整块画板。背景图、框、网格、指针换算共用。
  Board.prototype._contentRect = function () {
    var d = this._dims(), f = this._frame();
    var s = this._vs();
    return { x: 0, y: 0, w: f.w, h: d.h * s, s: s, f: f, d: d };
  };

  Board.prototype._read = function () {
    var out = [];
    if (!this.dataWidget || typeof this.dataWidget.value !== "string") return out;
    try {
      var v = JSON.parse(this.dataWidget.value);
      var arr = Array.isArray(v) ? v : (v && Array.isArray(v.boxes) ? v.boxes : []);
      for (var i = 0; i < arr.length; i++) {
        var b = normalizeBox(arr[i]);
        if (b) out.push(b);
      }
    } catch (e) { /* 数据损坏则空画板 */ }
    return out;
  };

  Board.prototype._write = function (coalesce) {
    if (!this.dataWidget) return;
    this.dataWidget.value = JSON.stringify({ v: 1, boxes: this.boxes });
    if (typeof this.dataWidget.callback === "function") {
      this.dataWidget.callback(this.dataWidget.value);
    }
    if (this.node.setDirtyCanvas) this.node.setDirtyCanvas(true, true);
    if (!this._suppressHist) this._pushHistory(!!coalesce);
  };

  // 撤销/重做：只保存 boxes 快照，连续输入（说明/文字）合并为一步。
  Board.prototype._pushHistory = function (coalesce) {
    var snap = JSON.stringify(this.boxes);
    var arr = this._hist || (this._hist = []);
    var idx = this._histIdx || 0;
    if (arr[idx] === snap) return;
    if (coalesce && this._lastCoalesce && idx === arr.length - 1) {
      arr[idx] = snap;
    } else {
      arr.length = idx + 1;
      arr.push(snap);
      if (arr.length > 60) arr.shift();
      this._histIdx = arr.length - 1;
    }
    this._lastCoalesce = !!coalesce;
    this._syncHistoryBtns();
  };

  Board.prototype._applyHistory = function () {
    var arr = this._hist;
    if (!arr || this._histIdx < 0 || this._histIdx >= arr.length) return;
    try { this.boxes = JSON.parse(arr[this._histIdx]); } catch (e) { return; }
    if (this.selected >= this.boxes.length) this.selected = this.boxes.length - 1;
    this._suppressHist = true;
    try { this._write(); } finally { this._suppressHist = false; }
    this._lastCoalesce = false;
    this._syncHistoryBtns();
    this._refreshControls();
    this.draw();
  };

  Board.prototype._undo = function () {
    if (!this._hist || this._histIdx <= 0) return;
    this._histIdx--;
    this._applyHistory();
  };

  Board.prototype._redo = function () {
    if (!this._hist || this._histIdx >= this._hist.length - 1) return;
    this._histIdx++;
    this._applyHistory();
  };

  Board.prototype._syncHistoryBtns = function () {
    var canUndo = !!(this._hist && this._histIdx > 0);
    var canRedo = !!(this._hist && this._histIdx < this._hist.length - 1);
    if (this.fsUndoBtn) this.fsUndoBtn.disabled = !canUndo;
    if (this.fsRedoBtn) this.fsRedoBtn.disabled = !canRedo;
  };

  Board.prototype._clearAll = function () {
    this.boxes = [];
    this.selected = -1;
    this._hoverIdx = -1;
    this._write(); this._refreshControls(); this.draw();
  };

  Board.prototype._hookDims = function () {
    var self = this;
    ["width", "height"].forEach(function (name) {
      var w = findWidget(self.node, name);
      if (!w) return;
      chainCallback(w, "callback", function () {
        if (self.canvas) self.refresh();
      });
    });
  };

  // ---------- 控件区 ----------

  Board.prototype._buildControls = function () {
    var self = this;

    // 工具条
    var bar = document.createElement("div");
    bar.style.cssText = "display:flex;gap:4px;align-items:center;flex-wrap:wrap;";

    this.gridBtn = styleBtn(document.createElement("button"), zhPair("Grid", "网格"),
      zhPair("Snap boxes to the grid while dragging", "框拖动时吸附到网格"), function () {
        self.gridOn = !self.gridOn;
        self.node.properties = self.node.properties || {};
        self.node.properties.qg_grid = self.gridOn;
        self._syncGridBtn();
        self.draw();
      });
    bar.appendChild(this.gridBtn);

    // 全屏编辑按钮：位于网格右侧，图标与官方边界框工具栏的 ↙↗ 一致。
    this.fsBtn = styleIconBtn(document.createElement("button"), FULLSCREEN_SVG,
      zhPair("Fullscreen editor (Esc to close)", "全屏编辑（Esc 关闭）"), function () {
        self.toggleFullscreen();
      });
    bar.appendChild(this.fsBtn);

    this.sizeEl = document.createElement("span");
    this.sizeEl.style.cssText = "color:#8ba3a1;font:11px ui-monospace,monospace;text-align:center;flex:1;min-width:60px;";
    bar.appendChild(this.sizeEl);

    bar.appendChild(styleBtn(document.createElement("button"), zhPair("Clear", "清除"),
      zhPair("Remove all boxes", "清空所有框"), function () {
        self._clearAll();
      }));

    this.gearBtn = styleBtn(document.createElement("button"), "⚙",
      zhPair("Board settings: grid", "画板设置：网格"), function () {
        self._openSettings();
      });
    bar.appendChild(this.gearBtn);
    this.controls.appendChild(bar);
    this._syncGridBtn();
    this._syncFsBtn();

    // 集中编辑区（样式对齐参考布局框编辑面板：标签嵌在输入框里、颜色与旋转同一行、
    // × 形删除按钮；弹窗标题栏保留在外层）
    var editor = document.createElement("div");
    editor.className = "qg-lb-editor";
    editor.style.cssText =
      "position:relative;display:flex;flex-direction:column;gap:5px;width:100%;height:157px;" +
      "box-sizing:border-box;padding:6px 8px;overflow:hidden;border:1px solid rgba(0,180,170,.22);" +
      "border-radius:8px;background:rgba(0,0,0,.28);";

    // 第一行：「框 N 是」+ 物体/文字连体分段按钮 + 右侧工具图标按钮。
    var headRow = document.createElement("div");
    headRow.style.cssText = "flex:none;height:24px;display:flex;align-items:center;gap:6px;min-width:0;";
    this.editorLabel = document.createElement("span");
    this.editorLabel.style.cssText = "flex:none;color:#d8ecea;font:600 11px sans-serif;white-space:nowrap;";
    headRow.appendChild(this.editorLabel);

    var typeGroup = document.createElement("div");
    typeGroup.className = "qg-lb-type-group";
    typeGroup.style.cssText =
      "flex:1 1 auto;min-width:96px;max-width:170px;height:24px;box-sizing:border-box;display:grid;" +
      "grid-auto-flow:column;grid-auto-columns:1fr;padding:2px;border:1px solid #2a3437;border-radius:6px;background:#0f1516;";
    this.typeBtns = [];
    [["obj", zhPair("Object", "物体")], ["text", zhPair("Text", "文字")]].forEach(function (def) {
      var btn = document.createElement("button");
      btn.textContent = def[1];
      btn._qgType = def[0];
      btn.style.cssText = "min-width:0;padding:0 2px;border:none;border-radius:4px;background:transparent;" +
        "color:#8ba3a1;font:600 10.5px sans-serif;cursor:pointer;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;";
      btn.addEventListener("pointerdown", function (e) { e.stopPropagation(); });
      btn.addEventListener("click", function (e) {
        e.stopPropagation();
        var b = self.boxes[self.selected]; if (!b) return;
        b.type = def[0];
        if (b.type === "text") b.text = "";
        self._write(); self._refreshControls(); self.draw();
      });
      typeGroup.appendChild(btn);
      self.typeBtns.push(btn);
    });
    headRow.appendChild(typeGroup);

    var headSpacer = document.createElement("span");
    headSpacer.className = "qg-lb-head-spacer";
    headSpacer.style.cssText = "flex:1;min-width:0;";
    headRow.appendChild(headSpacer);

    // 工具图标：保持原有样式（复制、上移一层、下移一层、删除垃圾桶）。
    this.toolBtns = {};
    [["copy", "⧉", zhPair("Duplicate this box", "复制此框")],
     ["up", "↑", zhPair("Bring forward", "上移一层")],
     ["down", "↓", zhPair("Send backward", "下移一层")],
     ["del", "🗑", zhPair("Delete this box", "删除此框")]].forEach(function (def) {
      var btn = document.createElement("button");
      if (def[0] === "del") btn.innerHTML = TRASH_SVG;
      else btn.textContent = def[1];
      btn.title = def[2];
      btn.style.cssText = "width:24px;height:24px;padding:0;font:600 13px sans-serif;cursor:pointer;" +
        "background:#0f1516;color:#a8bdbb;border:1px solid #2a3437;border-radius:6px;";
      btn.addEventListener("pointerdown", function (e) { e.stopPropagation(); });
      btn.addEventListener("click", function (e) {
        e.stopPropagation();
        if (def[0] === "copy") self._copySelected();
        else if (def[0] === "del") self._deleteSelected();
        else self._moveSelected(def[0] === "up" ? -1 : 1);
      });
      headRow.appendChild(btn);
      self.toolBtns[def[0]] = btn;
    });
    editor.appendChild(headRow);

    // 标签嵌在输入框里的两块文本区：文字（仅文字框显示）在上，说明在下。
    var fieldCss = "position:relative;display:flex;min-height:0;";
    var areaCss = "width:100%;height:100%;min-height:0;margin:0;padding:14px 8px 3px;resize:none;" +
      "border:1px solid #2a3437;border-radius:6px;background:#0b0f10;color:#d8ecea;" +
      "font:12px/1.35 sans-serif;box-sizing:border-box;outline:none;";
    var labelCss = "position:absolute;top:3px;left:8px;color:#5f7674;font:600 9px/1 sans-serif;" +
      "letter-spacing:.08em;pointer-events:none;";

    this.textRow = document.createElement("div");
    this.textRow.style.cssText = fieldCss + "flex:none;height:36px;";
    var txLabel = document.createElement("span");
    txLabel.textContent = zhPair("Text", "文字"); txLabel.style.cssText = labelCss;
    this.textInput = document.createElement("textarea");
    this.textInput.spellcheck = false;
    this.textInput.placeholder = zhPair("Words to write, e.g. OPEN 24 HOURS", "要写进图里的字，例如：营业中 24 小时");
    this.textInput.style.cssText = areaCss;
    this.textInput.addEventListener("pointerdown", function (e) { e.stopPropagation(); });
    this.textInput.addEventListener("input", function () {
      var b = self.boxes[self.selected]; if (!b) return;
      b.text = self.textInput.value;
      self._write(true); self.draw();
    });
    this.textRow.appendChild(txLabel); this.textRow.appendChild(this.textInput);
    editor.appendChild(this.textRow);

    this.descField = document.createElement("div");
    this.descField.style.cssText = fieldCss + "flex:1 1 0;";
    var descLabel = document.createElement("span");
    descLabel.textContent = zhPair("Description", "说明");
    descLabel.style.cssText = labelCss;
    this.descArea = document.createElement("textarea");
    this.descArea.spellcheck = false;
    this.descArea.style.cssText = areaCss;
    this.descArea.placeholder = zhPair("What is in the box, e.g. a red bicycle", "框里是什么，例如一辆红色自行车");
    this.descArea.addEventListener("pointerdown", function (e) { e.stopPropagation(); });
    this.descArea.addEventListener("input", function () {
      var b = self.boxes[self.selected]; if (!b) return;
      b.desc = self.descArea.value;
      self._write(true); self._refreshControls(); self.draw();
    });
    this.descField.appendChild(descLabel); this.descField.appendChild(this.descArea);
    editor.appendChild(this.descField);

    // 底部行：颜色（色块 + 加号）在左，旋转（输入 + 上下微调 + 0° 复位）靠右。
    var bottomRow = document.createElement("div");
    bottomRow.style.cssText = "flex:none;height:22px;display:flex;align-items:center;gap:5px;min-width:0;";
    var colorLabel = document.createElement("span");
    colorLabel.textContent = zhPair("Colors", "颜色");
    colorLabel.style.cssText = "flex:none;width:52px;color:#8ba3a1;font:500 11px sans-serif;";
    bottomRow.appendChild(colorLabel);

    this.colorChip = document.createElement("button");
    this.colorChip.style.cssText = "flex:none;width:20px;height:20px;padding:0;border-radius:4px;border:1px solid #2a3437;background:transparent;cursor:pointer;display:none;";
    this.colorChip.title = zhPair("Clear color", "清除颜色");
    this.colorChip.addEventListener("pointerdown", function (e) { e.stopPropagation(); });
    this.colorChip.addEventListener("click", function (e) {
      e.stopPropagation();
      var b = self.boxes[self.selected]; if (!b) return;
      b.palette = [];
      self._write(); self._refreshControls(); self.draw();
    });
    bottomRow.appendChild(this.colorChip);

    this.colorAddBtn = document.createElement("button");
    this.colorAddBtn.textContent = "+"; this.colorAddBtn.title = zhPair("Pick a color", "选择颜色");
    this.colorAddBtn.style.cssText = "flex:none;width:24px;height:20px;padding:0;font:600 12px sans-serif;cursor:pointer;color:#8ba3a1;background:#0f1516;border:1px dashed #3a4749;border-radius:4px;";
    this.colorAddBtn.addEventListener("pointerdown", function (e) { e.stopPropagation(); });
    this.colorAddBtn.addEventListener("click", function (e) {
      e.stopPropagation();
      var on = self.colorPop.style.display === "flex";
      self.colorPop.style.display = on ? "none" : "flex";
    });
    bottomRow.appendChild(this.colorAddBtn);

    var turnBox = document.createElement("div");
    turnBox.style.cssText = "flex:none;margin-left:auto;display:flex;align-items:center;gap:4px;";
    var rotLabel = document.createElement("span");
    rotLabel.textContent = zhPair("Rotation", "旋转");
    rotLabel.style.cssText = "flex:none;color:#8ba3a1;font:500 11px sans-serif;";
    turnBox.appendChild(rotLabel);

    var angleWrap = document.createElement("div");
    angleWrap.style.cssText = "flex:none;position:relative;display:flex;align-items:center;height:22px;box-sizing:border-box;" +
      "background:#1a2223;border:1px solid #2a3437;border-radius:5px;";
    this.angleField = document.createElement("input");
    this.angleField.type = "text";
    this.angleField.title = zhPair("Rotation angle (-90 to 90, clockwise positive)", "旋转角度（-90 到 90，顺时针为正）");
    this.angleField.style.cssText = "width:40px;height:20px;padding:0 0 0 8px;border:none;background:transparent;color:#d8ecea;font:600 11px ui-monospace,monospace;outline:none;";
    this.angleField.addEventListener("pointerdown", function (e) { e.stopPropagation(); });
    this.angleField.addEventListener("change", function () {
      self._setAngle(self.angleField.value);
    });
    angleWrap.appendChild(this.angleField);
    var deg = document.createElement("span");
    deg.textContent = "°"; deg.style.cssText = "flex:none;color:#8ba3a1;font:11px sans-serif;padding-right:2px;";
    angleWrap.appendChild(deg);
    var spin = document.createElement("div");
    spin.style.cssText = "flex:none;display:flex;flex-direction:column;width:14px;height:20px;";
    [["▴", 1], ["▾", -1]].forEach(function (s) {
      var sb = document.createElement("button");
      sb.textContent = s[0];
      sb.style.cssText = "flex:1;padding:0;border:none;background:transparent;color:#8ba3a1;font:8px/1 sans-serif;cursor:pointer;";
      sb.addEventListener("pointerdown", function (e) { e.stopPropagation(); });
      sb.addEventListener("click", function (e) {
        e.stopPropagation();
        var b = self.boxes[self.selected]; if (!b) return;
        self._setAngle((b.angle || 0) + s[1]);
      });
      spin.appendChild(sb);
    });
    angleWrap.appendChild(spin);
    turnBox.appendChild(angleWrap);

    this.angleReadout = document.createElement("button");
    this.angleReadout.textContent = "0°";
    this.angleReadout.title = zhPair("Make the box level again", "把框摆正（角度归零）");
    this.angleReadout.style.cssText = "flex:none;width:28px;height:22px;padding:0;font:600 10.5px sans-serif;cursor:pointer;" +
      "color:#8ba3a1;background:#0f1516;border:1px solid #2a3437;border-radius:5px;";
    this.angleReadout.addEventListener("pointerdown", function (e) { e.stopPropagation(); });
    this.angleReadout.addEventListener("click", function (e) {
      e.stopPropagation();
      self._setAngle(0);
    });
    turnBox.appendChild(this.angleReadout);
    bottomRow.appendChild(turnBox);
    editor.appendChild(bottomRow);

    // 颜色选择浮层（绝对定位在底行上方，不占编辑卡高度）。
    this.colorPop = document.createElement("div");
    this.colorPop.style.cssText = "display:none;position:absolute;left:62px;bottom:2px;z-index:5;gap:5px;padding:4px;" +
      "border:1px solid #2a3437;border-radius:6px;background:#111819;box-shadow:0 6px 18px rgba(0,0,0,.5);";
    PALETTE.forEach(function (color) {
      var sw = document.createElement("button");
      sw.style.cssText = "width:18px;height:18px;padding:0;border-radius:4px;border:1px solid #3a4749;background:" + color + ";cursor:pointer;";
      sw.title = color;
      sw.addEventListener("pointerdown", function (e) { e.stopPropagation(); });
      sw.addEventListener("click", function (e) {
        e.stopPropagation();
        var b = self.boxes[self.selected]; if (!b) return;
        b.palette = [color];
        self.colorPop.style.display = "none";
        self._write(); self._refreshControls(); self.draw();
      });
      self.colorPop.appendChild(sw);
    });
    editor.appendChild(this.colorPop);

    // 编辑卡不再放底部控件区：它常驻双击弹窗的容器里（弹窗隐藏即整卡隐藏），
    // 底部只保留工具条/状态行。_buildEditDialog 内部会把 editor 挂进 editBody。
    this.editor = editor;

    this.status = document.createElement("div");
    this.status.className = "qg-lb-status";
    // 底部说明恒定单行：精简文案 + 省略号兜底，完整操作提示放 title 悬停查看
    this.status.style.cssText = "color:#6f8886;font:11px/1.35 sans-serif;min-height:15px;" +
      "white-space:nowrap;overflow:hidden;text-overflow:ellipsis;";
    this.controls.appendChild(this.status);

    this._buildSettingsPanel();
    this._buildEditDialog();
  };

  // ⚙ 弹出的设置面板：网格在这里改，节点上不再显示下拉框。
  Board.prototype._buildSettingsPanel = function () {
    var self = this;
    var panel = document.createElement("div");
    panel.style.cssText =
      "position:fixed;z-index:10000;display:none;width:330px;box-sizing:border-box;" +
      "padding:10px 12px;background:#111819;color:#c8dddd;border:1px solid #334143;" +
      "border-radius:10px;box-shadow:0 8px 28px rgba(0,0,0,.55);font:12px sans-serif;";
    panel.style.display = "none";
    panel.addEventListener("pointerdown", function (e) { e.stopPropagation(); });
    panel.addEventListener("click", function (e) { e.stopPropagation(); });

    var head = document.createElement("div");
    head.style.cssText = "display:flex;align-items:center;justify-content:space-between;margin-bottom:8px;";
    var title = document.createElement("span");
    title.textContent = zhPair("Board settings", "画板设置");
    title.style.cssText = "color:#7fe9e2;font-weight:600;";
    head.appendChild(title);
    head.appendChild(styleBtn(document.createElement("button"), zhPair("Close", "关闭"),
      zhPair("Close settings", "关闭设置"), function () {
      self._closeSettings();
    }));
    panel.appendChild(head);

    // 网格大小：仿参考控件的「标题 + 说明 + 连体分段按钮」样式。
    var gridSection = document.createElement("div");
    gridSection.style.cssText =
      "display:flex;align-items:center;gap:10px;margin-top:11px;padding-top:9px;" +
      "border-top:1px solid #2a3437;";

    var gridInfo = document.createElement("div");
    gridInfo.style.cssText = "flex:1;min-width:0;";
    this.gridLabel = document.createElement("div");
    this.gridLabel.textContent = zhPair("Grid size", "网格大小");
    this.gridLabel.style.cssText = "color:#d8ecea;font-weight:600;margin-bottom:3px;";
    gridInfo.appendChild(this.gridLabel);
    this.gridDesc = document.createElement("div");
    this.gridDesc.textContent = zhPair(
      "Pixel spacing between grid lines. Auto is 32; larger boards widen it automatically. Saved on this node only.",
      "网格线之间的像素间距。自动为 32，大画布会自动放大间距。仅保存在本节点。");
    this.gridDesc.style.cssText = "color:#8ba3a1;font-size:11px;line-height:1.35;";
    gridInfo.appendChild(this.gridDesc);
    gridSection.appendChild(gridInfo);

    var gridRow = document.createElement("div");
    gridRow.style.cssText = "display:flex;flex:none;";
    this.gridButtons = [];
    GRID_SIZES.forEach(function (size, index) {
      var label = isAutoGrid(size) ? zhPair("Auto", "自动") : size;
      var btn = styleBtn(document.createElement("button"), label,
        zhPair("Grid size " + label, "网格大小 " + label),
        function () {
          self.gridSize = size;
          self.node.properties = self.node.properties || {};
          self.node.properties.qg_grid_size = size;
          self._syncSettingsPanel();
          self.draw();
        });
      btn._qgGrid = size;
      btn.style.cssText =
        "height:26px;padding:0 10px;font:600 11px sans-serif;cursor:pointer;" +
        "white-space:nowrap;background:#0f1516;color:#8ba3a1;border:1px solid #334143;";
      btn.style.borderRadius = index === 0 ? "6px 0 0 6px"
        : (index === GRID_SIZES.length - 1 ? "0 6px 6px 0" : "0");
      if (index > 0) btn.style.borderLeft = "none";
      gridRow.appendChild(btn);
      self.gridButtons.push(btn);
    });
    gridSection.appendChild(gridRow);
    panel.appendChild(gridSection);

    // 画布宽高范围说明：直接回答「宽高能填多少」，与输入条 min/max/step 对齐。
    var dimHint = document.createElement("div");
    dimHint.className = "qg-lb-dim-hint";
    dimHint.textContent = zhPair(
      "Canvas W/H range: " + DIM_MIN + "-" + DIM_MAX + " px (step " + DIM_STEP + "). A connected background picture sets the size.",
      "画布宽高范围：" + DIM_MIN + "–" + DIM_MAX + " px（步长 " + DIM_STEP + "）；接入背景图时以图片实际尺寸为准。");
    dimHint.style.cssText = "color:#8ba3a1;font-size:11px;line-height:1.35;margin-top:8px;padding-top:8px;" +
      "border-top:1px solid #2a3437;";
    panel.appendChild(dimHint);

    if (document.body && document.body.appendChild) document.body.appendChild(panel);
    this.settingsPanel = panel;
    this._syncSettingsPanel();
  };

  Board.prototype._syncSettingsPanel = function () {
    var all = (this.gridButtons || []).concat(this.fsGridButtons || []);
    all.forEach(function (btn) {
      var on = btn._qgGrid === this.gridSize ||
        (isAutoGrid(btn._qgGrid) && isAutoGrid(this.gridSize));
      btn.style.borderColor = on ? "#22c1b0" : "#334143";
      btn.style.color = on ? "#04201d" : "#a8bdbb";
      btn.style.background = on ? "#22c1b0" : "#151c1d";
    }, this);
  };

  Board.prototype._openSettings = function () {
    if (!this.settingsPanel) return;
    var rect = this.gearBtn && this.gearBtn.getBoundingClientRect
      ? this.gearBtn.getBoundingClientRect() : { right: 0, bottom: 0 };
    var left = Math.max(8, (rect.right || 0) - 322);
    var top = Math.max(8, (rect.bottom || 0) + 6);
    var viewH = window.innerHeight || 900;
    if (top + 370 > viewH) top = Math.max(8, viewH - 378);
    this.settingsPanel.style.left = left + "px";
    this.settingsPanel.style.top = top + "px";
    this.settingsPanel.style.display = "block";
    this._syncSettingsPanel();
    if (document.addEventListener && !this._outsideHandler) {
      var self = this;
      this._outsideHandler = function (e) {
        if (self.settingsPanel && self.settingsPanel.contains &&
            !self.settingsPanel.contains(e.target)) self._closeSettings();
      };
      document.addEventListener("pointerdown", this._outsideHandler, true);
    }
  };

  Board.prototype._closeSettings = function () {
    if (this.settingsPanel) this.settingsPanel.style.display = "none";
    if (this._outsideHandler && document.removeEventListener) {
      document.removeEventListener("pointerdown", this._outsideHandler, true);
      this._outsideHandler = null;
    }
  };

  // ---------- 双击框体：内容编辑弹窗 ----------
  // 弹窗直接承载编辑卡本体（框标签/类型/文字/说明/颜色/旋转/工具按钮）：
  // 外观对齐参考布局框编辑面板（无额外标题栏，点弹窗外关闭）。打开时把 this.editor
  // 挂进 editBody；状态同步（_refreshControls/_write）零成本复用，不会出现两份输入框。

  Board.prototype._buildEditDialog = function () {
    if (this.editDialog) return this.editDialog;
    var self = this;
    var panel = document.createElement("div");
    panel.style.cssText =
      "position:fixed;z-index:10001;display:none;width:400px;box-sizing:border-box;" +
      "padding:8px 10px;background:#0f1617;color:#c8dddd;border:1px solid #223637;" +
      "border-radius:10px;box-shadow:0 10px 28px rgba(0,0,0,.55);font:12px sans-serif;";
    panel.addEventListener("pointerdown", function (e) { e.stopPropagation(); });
    panel.addEventListener("click", function (e) { e.stopPropagation(); });
    panel.addEventListener("dblclick", function (e) { e.stopPropagation(); });
    panel.style.display = "none";

    // 标题栏保留：框号与类型 + 完成按钮（编辑卡样式对齐参考面板，但标题不省）。
    var head = document.createElement("div");
    head.style.cssText = "display:flex;align-items:center;justify-content:space-between;margin-bottom:8px;";
    this.editDialogTitle = document.createElement("span");
    this.editDialogTitle.style.cssText = "color:#7fe9e2;font-weight:600;font-size:12px;";
    head.appendChild(this.editDialogTitle);
    head.appendChild(styleBtn(document.createElement("button"), zhPair("Done", "完成"),
      zhPair("Save and close", "保存并关闭"), function () {
      self._closeEditDialog();
    }));
    panel.appendChild(head);

    // 编辑卡的安放容器：编辑卡常驻这里，弹窗隐藏时整卡随之隐藏。
    this.editBody = document.createElement("div");
    panel.appendChild(this.editBody);
    if (this.editor && this.editor.parentNode !== this.editBody) {
      this.editBody.appendChild(this.editor);
    }

    if (document.body && document.body.appendChild) document.body.appendChild(panel);
    this.editDialog = panel;
    return panel;
  };

  Board.prototype._openEditDialog = function (idx, cx, cy) {
    // 全屏下编辑卡常驻右侧栏，不再另弹浮窗。
    if (this._fullscreen) {
      this._refreshControls();
      return;
    }
    var b = this.boxes[idx];
    if (!b) return;
    this._editIdx = idx;
    var panel = this._buildEditDialog();
    this._setDialogTitle(idx);
    // 弹窗贴着双击位置；靠近屏幕边缘时翻到可视区内。
    var vw = window.innerWidth || 1200, vh = window.innerHeight || 900;
    var left = Math.max(8, Math.min(cx + 12, vw - 414));
    var top = Math.max(8, Math.min(cy + 12, vh - 232));
    panel.style.left = left + "px";
    panel.style.top = top + "px";
    panel.style.display = "block";
    // 打开弹窗时顺带关掉颜色弹层，避免两个浮层叠着。
    if (this.colorPop) this.colorPop.style.display = "none";
    if (document.addEventListener && !this._editOutsideHandler) {
      var self = this;
      this._editOutsideHandler = function (e) {
        if (self.editDialog && self.editDialog.contains &&
            !self.editDialog.contains(e.target)) self._closeEditDialog();
      };
      document.addEventListener("pointerdown", this._editOutsideHandler, true);
    }
  };

  Board.prototype._setDialogTitle = function (idx) {
    var b = this.boxes[idx];
    if (!b || !this.editDialogTitle) return;
    // 标题：框号 + 类型（保留原有标题写法）。
    this.editDialogTitle.textContent = zhPair(
      "Box " + (idx + 1) + " · " + (b.type === "text" ? "Text" : "Object"),
      "框 " + (idx + 1) + " · " + (b.type === "text" ? "文字" : "物体"));
  };

  Board.prototype._setAngle = function (angle) {
    var b = this.boxes[this.selected];
    if (!b) return;
    var a = clamp(num(angle, 0), -90, 90);
    if (a) b.angle = a; else delete b.angle;
    this._write(); this._refreshControls(); this.draw();
  };

  Board.prototype._closeEditDialog = function () {
    if (this.editDialog) this.editDialog.style.display = "none";
    if (this._editOutsideHandler && document.removeEventListener) {
      document.removeEventListener("pointerdown", this._editOutsideHandler, true);
      this._editOutsideHandler = null;
    }
    this._editIdx = -1;
  };

  Board.prototype._syncGridBtn = function () {
    if (this.gridBtn) {
      this.gridBtn.style.borderColor = this.gridOn ? "rgba(0,180,170,.55)" : "#2a3437";
      this.gridBtn.style.color = this.gridOn ? "#7fe9e2" : "#8ba3a1";
    }
    if (this.fsGridBtn) {
      this.fsGridBtn.classList.toggle("on", !!this.gridOn);
      this.fsGridBtn.title = this.gridOn
        ? zhPair("Turn grid off", "关闭网格")
        : zhPair("Snap boxes to the grid while dragging", "框拖动时吸附到网格");
    }
  };

  // ---------- 全屏编辑 ----------
  // 与官方边界框控件的全屏对话框同思路：把画板与工具栏这两个 DOM widget 整体
  // 搬进全屏容器，退出时原样放回；框数据、事件绑定、存档写入全部共用同一份，
  // 因此全屏里的任何编辑都直接落到本节点的 layout 控件，无需二次同步。

  Board.prototype._syncFsBtn = function () {
    if (!this.fsBtn) return;
    this.fsBtn.title = this._fullscreen
      ? zhPair("Exit fullscreen (Esc)", "退出全屏（Esc）")
      : zhPair("Fullscreen editor (Esc to close)", "全屏编辑（Esc 关闭）");
    if (this.fsBtn.setAttribute) this.fsBtn.setAttribute("aria-label", this.fsBtn.title);
    this.fsBtn.style.borderColor = this._fullscreen ? "rgba(0,180,170,.55)" : "#2a3437";
    this.fsBtn.style.color = this._fullscreen ? "#7fe9e2" : "#8ba3a1";
  };

  Board.prototype.toggleFullscreen = function () {
    if (this._fullscreen) this.exitFullscreen();
    else this.enterFullscreen();
  };

  // 全屏右侧栏：与官方边界框全屏对话框一致——每个框一张独立编辑卡
  // （框号 + 删除 / 对象·文字 / 描述 / 文字 / 调色板 / 旋转），空画板时显示引导。
  Board.prototype._syncFsPanel = function () {
    if (!this._fullscreen) return;
    if (this.fsGuide) {
      this.fsGuide.style.display = this.boxes.length ? "none" : "block";
      this.fsGuide.textContent = zhPair("Drag on the canvas to add a region.", "在画布上拖动以添加区域。");
    }
    if (this.fsCardList) {
      var sig = this.boxes.length + "|" + this.boxes.map(function (b) { return b.type; }).join(",");
      if (sig !== this._fsCardSig) {
        this._fsCardSig = sig;
        while (this.fsCardList.firstChild) this.fsCardList.removeChild(this.fsCardList.firstChild);
        for (var i = 0; i < this.boxes.length; i++) {
          this.fsCardList.appendChild(this._buildFsCard(i));
        }
      }
      this._updateFsCards();
    }
    this._syncGridBtn();
    this._syncSettingsPanel();
    this._syncHistoryBtns();
  };

  Board.prototype._buildFsCard = function (i) {
    var self = this;
    var card = document.createElement("div");
    card.className = "qg-lb-fs-card";
    card._qgIdx = i;
    card.addEventListener("pointerdown", function (e) { e.stopPropagation(); });
    card.addEventListener("click", function (e) {
      e.stopPropagation();
      if (self.selected !== i) { self.selected = i; self._refreshControls(); self.draw(); }
    });

    // 卡头：框号 + 删除垃圾桶
    var head = document.createElement("div");
    head.className = "qg-lb-fs-card-head";
    var num = document.createElement("span");
    num.textContent = zhPair("Box", "框") + " " + (i + 1);
    head.appendChild(num);
    var del = document.createElement("button");
    del.className = "qg-lb-fs-card-del";
    del.innerHTML = TRASH_SVG;
    del.title = zhPair("Delete this box", "删除此框");
    del.addEventListener("pointerdown", function (e) { e.stopPropagation(); });
    del.addEventListener("click", function (e) {
      e.stopPropagation();
      self.selected = i;
      self._deleteSelected();
    });
    head.appendChild(del);
    card.appendChild(head);

    // 对象 / 文字 分段按钮（对齐官方全屏编辑卡）
    var seg = document.createElement("div");
    seg.className = "qg-lb-fs-seg";
    [["obj", zhPair("Object", "对象")], ["text", zhPair("Text", "文字")]].forEach(function (def) {
      var btn = document.createElement("button");
      btn.className = "qg-lb-fs-seg-btn";
      btn.textContent = def[1];
      btn._qgType = def[0];
      btn.addEventListener("pointerdown", function (e) { e.stopPropagation(); });
      btn.addEventListener("click", function (e) {
        e.stopPropagation();
        var b = self.boxes[i]; if (!b) return;
        b.type = def[0];
        self.selected = i;
        self._write(); self._refreshControls(); self.draw();
      });
      seg.appendChild(btn);
    });
    card.appendChild(seg);

    // 文字框专有：图上文字
    var b0 = this.boxes[i];
    if (b0.type === "text") {
      var tWrap = document.createElement("div");
      tWrap.className = "qg-lb-fs-field";
      var tLbl = document.createElement("span");
      tLbl.textContent = zhPair("Text", "文字");
      var tIn = document.createElement("input");
      tIn.className = "qg-lb-fs-input";
      tIn.placeholder = zhPair("Words to write, e.g. OPEN 24 HOURS", "要写进图里的字，例如：营业中 24 小时");
      tIn.addEventListener("pointerdown", function (e) { e.stopPropagation(); });
      tIn.addEventListener("input", function () {
        var b = self.boxes[i]; if (!b) return;
        b.text = tIn.value; self._write(true); self.draw();
      });
      tWrap.appendChild(tLbl); tWrap.appendChild(tIn);
      card.appendChild(tWrap);
      card._qgText = tIn;
    }

    // 描述
    var dWrap = document.createElement("div");
    dWrap.className = "qg-lb-fs-field";
    var dLbl = document.createElement("span");
    dLbl.textContent = zhPair("Description", "描述");
    var dArea = document.createElement("textarea");
    dArea.className = "qg-lb-fs-area";
    dArea.spellcheck = false;
    dArea.placeholder = zhPair("Describe what is in the box", "描述框里的内容");
    dArea.addEventListener("pointerdown", function (e) { e.stopPropagation(); });
    dArea.addEventListener("input", function () {
      var b = self.boxes[i]; if (!b) return;
      b.desc = dArea.value; self._write(true); self.draw();
    });
    dWrap.appendChild(dLbl); dWrap.appendChild(dArea);
    card.appendChild(dWrap);
    card._qgDesc = dArea;

    // 底部：调色板 + 颜色 + 旋转
    var foot = document.createElement("div");
    foot.className = "qg-lb-fs-card-foot";
    var cLbl = document.createElement("span");
    cLbl.textContent = zhPair("Palette", "调色板");
    foot.appendChild(cLbl);
    var chip = document.createElement("button");
    chip.className = "qg-lb-fs-color";
    chip.title = zhPair("Clear color", "清除颜色");
    chip.addEventListener("pointerdown", function (e) { e.stopPropagation(); });
    chip.addEventListener("click", function (e) {
      e.stopPropagation();
      var b = self.boxes[i]; if (!b) return;
      b.palette = []; self._write(); self._refreshControls(); self.draw();
    });
    foot.appendChild(chip);
    var add = document.createElement("button");
    add.className = "qg-lb-fs-card-add";
    add.textContent = "+";
    add.title = zhPair("Pick a color", "选择颜色");
    add.addEventListener("pointerdown", function (e) { e.stopPropagation(); });
    add.addEventListener("click", function (e) {
      e.stopPropagation();
      var pop = card._qgPop;
      if (pop) pop.style.display = pop.style.display === "flex" ? "none" : "flex";
    });
    foot.appendChild(add);
    var rotLbl = document.createElement("span");
    rotLbl.textContent = zhPair("Rotation", "旋转");
    rotLbl.style.marginLeft = "auto";
    foot.appendChild(rotLbl);
    var angle = document.createElement("input");
    angle.className = "qg-lb-fs-input";
    angle.type = "text";
    angle.style.cssText = "width:44px;padding:2px 5px;text-align:center;";
    angle.title = zhPair("Rotation angle (-90 to 90, clockwise positive)", "旋转角度（-90 到 90，顺时针为正）");
    angle.addEventListener("pointerdown", function (e) { e.stopPropagation(); });
    angle.addEventListener("change", function () {
      var b = self.boxes[i]; if (!b) return;
      var a = clamp(num(angle.value, 0), -90, 90);
      if (a) b.angle = a; else delete b.angle;
      self._write(); self.draw();
    });
    foot.appendChild(angle);
    var zero = document.createElement("button");
    zero.className = "qg-lb-fs-card-add";
    zero.textContent = "0°";
    zero.title = zhPair("Make the box level again", "把框摆正（角度归零）");
    zero.addEventListener("pointerdown", function (e) { e.stopPropagation(); });
    zero.addEventListener("click", function (e) {
      e.stopPropagation();
      var b = self.boxes[i]; if (!b) return;
      delete b.angle; self._write(); self._updateFsCards(); self.draw();
    });
    foot.appendChild(zero);
    card.appendChild(foot);
    card._qgColor = chip;
    card._qgAngle = angle;

    // 色板浮层
    var pop = document.createElement("div");
    pop.className = "qg-lb-fs-pop";
    PALETTE.forEach(function (color) {
      var sw = document.createElement("button");
      sw.className = "qg-lb-fs-color";
      sw.style.background = color;
      sw.title = color;
      sw.addEventListener("pointerdown", function (e) { e.stopPropagation(); });
      sw.addEventListener("click", function (e) {
        e.stopPropagation();
        var b = self.boxes[i]; if (!b) return;
        b.palette = [color];
        pop.style.display = "none";
        self._write(); self._updateFsCards(); self.draw();
      });
      pop.appendChild(sw);
    });
    card.appendChild(pop);
    card._qgPop = pop;
    return card;
  };

  // 只更新已有卡片的字段值/高亮，不重建 DOM（避免输入时丢焦点）。
  Board.prototype._updateFsCards = function () {
    var list = this.fsCardList;
    if (!list) return;
    var self = this;
    Array.from(list.children || list.childNodes).forEach(function (card) {
      var i = card._qgIdx, b = self.boxes[i];
      if (!b) return;
      card.classList.toggle("sel", i === self.selected);
      Array.from(card.children || []).forEach(function (c) {
        if (c.className === "qg-lb-fs-seg") {
          Array.from(c.children).forEach(function (btn) {
            btn.classList.toggle("on", btn._qgType === (b.type === "text" ? "text" : "obj"));
          });
        }
      });
      if (card._qgDesc && document.activeElement !== card._qgDesc) card._qgDesc.value = b.desc || "";
      if (card._qgText && document.activeElement !== card._qgText) card._qgText.value = b.text || "";
      if (card._qgAngle && document.activeElement !== card._qgAngle) card._qgAngle.value = String(b.angle || 0);
      if (card._qgColor) {
        var own = b.palette && b.palette.length ? b.palette[0] : "";
        card._qgColor.style.background = own || "transparent";
        card._qgColor.style.display = own ? "block" : "none";
      }
    });
  };

  Board.prototype.enterFullscreen = function () {
    if (this._fullscreen || !this.canvasWrap || !this.controls) return;
    ensureCss();
    var self = this;
    // 记住原宿主容器（DOM widget 的父节点），退出时原样放回。
    this._fsHomeCanvas = this.canvasWrap.parentNode;

    var ov = document.createElement("div");
    ov.className = "qg-lb-fs";
    var head = document.createElement("div");
    head.className = "qg-lb-fs-head";
    var title = document.createElement("div");
    title.className = "qg-lb-fs-title";
    var icon = document.createElement("span");
    icon.textContent = "▦";
    icon.style.cssText = "font-size:12px;color:#8ba3a1;";
    title.appendChild(icon);
    var titleText = document.createElement("span");
    titleText.textContent = zhPair("Bounding Boxes", "边界框");
    title.appendChild(titleText);
    head.appendChild(title);

    // 顶部工具条：网格 / 撤销 / 重做 / 全部清除 / 关闭（对齐官方边界框全屏对话框）
    var actions = document.createElement("div");
    actions.className = "qg-lb-fs-actions";
    var fsBtn = function (text, titleStr, fn) {
      var b = document.createElement("button");
      b.className = "qg-lb-fs-btn";
      b.textContent = text;
      b.title = titleStr;
      if (b.setAttribute) b.setAttribute("aria-label", titleStr);
      b.addEventListener("pointerdown", function (e) { e.stopPropagation(); });
      b.addEventListener("click", function (e) { e.stopPropagation(); fn(); });
      actions.appendChild(b);
      return b;
    };
    this.fsGridBtn = fsBtn(zhPair("Grid", "网格"), "", function () {
      self.gridOn = !self.gridOn;
      self.node.properties = self.node.properties || {};
      self.node.properties.qg_grid = self.gridOn;
      self._syncGridBtn();
      self.draw();
    });
    this.fsUndoBtn = fsBtn("↶", zhPair("Undo (Ctrl+Z)", "撤销（Ctrl+Z）"), function () { self._undo(); });
    this.fsRedoBtn = fsBtn("↷", zhPair("Redo (Ctrl+Y)", "重做（Ctrl+Y）"), function () { self._redo(); });
    fsBtn("🗑 " + zhPair("Clear all", "全部清除"), zhPair("Remove all boxes", "清空所有框"), function () {
      self._clearAll();
    });
    fsBtn(zhPair("Close", "关闭") + " ✕", zhPair("Close (Esc)", "关闭（Esc）"), function () {
      self.exitFullscreen();
    });
    head.appendChild(actions);

    var body = document.createElement("div");
    body.className = "qg-lb-fs-body";
    var side = document.createElement("div");
    side.className = "qg-lb-fs-side";
    this.fsGuide = document.createElement("div");
    this.fsGuide.className = "qg-lb-fs-guide";
    side.appendChild(this.fsGuide);
    this.fsCardList = document.createElement("div");
    this.fsCardList.className = "qg-lb-fs-cards";
    side.appendChild(this.fsCardList);
    // 网格大小分段按钮放在右侧栏底部，与设置面板共用 gridSize 状态。
    var gridRow = document.createElement("div");
    gridRow.className = "qg-lb-fs-gridrow";
    var gridLbl = document.createElement("span");
    gridLbl.textContent = zhPair("Grid size", "网格大小");
    gridRow.appendChild(gridLbl);
    var seg = document.createElement("div");
    seg.style.cssText = "display:flex;flex:none;";
    this.fsGridButtons = [];
    GRID_SIZES.forEach(function (size, index) {
      var label = isAutoGrid(size) ? zhPair("Auto", "自动") : size;
      var b = styleBtn(document.createElement("button"), label,
        zhPair("Grid size " + label, "网格大小 " + label), function () {
          self.gridSize = size;
          self.node.properties = self.node.properties || {};
          self.node.properties.qg_grid_size = size;
          self._syncSettingsPanel();
          self.draw();
        });
      b._qgGrid = size;
      b.style.cssText = "height:22px;padding:0 7px;font:600 10.5px sans-serif;cursor:pointer;" +
        "white-space:nowrap;background:#0f1516;color:#8ba3a1;border:1px solid #334143;";
      b.style.borderRadius = index === 0 ? "4px 0 0 4px"
        : (index === GRID_SIZES.length - 1 ? "0 4px 4px 0" : "0");
      if (index > 0) b.style.borderLeft = "none";
      seg.appendChild(b);
      self.fsGridButtons.push(b);
    });
    gridRow.appendChild(seg);
    side.appendChild(gridRow);

    ov.appendChild(head);
    ov.appendChild(body);
    body.appendChild(this.canvasWrap);
    body.appendChild(side);

    // 点遮罩空白处关闭（按钮/画板内部不会误触，因为只判断 e.target === ov）
    ov.addEventListener("pointerdown", function (e) { if (e.target === ov) self.exitFullscreen(); });
    if (document.body && document.body.appendChild) document.body.appendChild(ov);
    this._fsOverlay = ov;
    this._fullscreen = true;
    this.canvasWrap.classList.add("qg-lb-fs-stage");
    // 全屏容器用 100% 高度，清掉节点内的间隔补偿，退出时再由 _expandStage 重新累计。
    this.canvasWrap.style.height = "100%";
    this._closeSettings();
    this._closeEditDialog();
    // 全屏容器不受主画布图缩放影响，标记系数回到 1；重新按视口尺寸适配画板。
    this.syncGraphZoom();
    this._onFsEsc = function (e) {
      if (e.key === "Escape") {
        e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation();
        self.exitFullscreen();
      } else if ((e.ctrlKey || e.metaKey) && (e.key === "z" || e.key === "Z")) {
        e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation();
        if (e.shiftKey) self._redo(); else self._undo();
      } else if ((e.ctrlKey || e.metaKey) && (e.key === "y" || e.key === "Y")) {
        e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation();
        self._redo();
      }
    };
    document.addEventListener("keydown", this._onFsEsc, true);
    this._onFsResize = function () { self.refresh(); };
    if (window.addEventListener) window.addEventListener("resize", this._onFsResize);
    this._syncFsBtn();
    this._syncFsPanel();
    if (typeof requestAnimationFrame === "function") {
      requestAnimationFrame(function () { if (self._fullscreen) self.refresh(); });
    } else {
      this.refresh();
    }
  };

  Board.prototype.exitFullscreen = function () {
    if (!this._fullscreen) return;
    this._fullscreen = false;
    if (this._onFsEsc) {
      document.removeEventListener("keydown", this._onFsEsc, true);
      this._onFsEsc = null;
    }
    if (this._onFsResize) {
      if (window.removeEventListener) window.removeEventListener("resize", this._onFsResize);
      this._onFsResize = null;
    }
    if (this.canvasWrap) this.canvasWrap.classList.remove("qg-lb-fs-stage");
    if (this.canvasWrap && this._fsHomeCanvas && this._fsHomeCanvas.appendChild) {
      this._fsHomeCanvas.appendChild(this.canvasWrap);
    }
    if (this.canvasWrap) this.canvasWrap.style.height = "100%";
    this._stageGapComp = 0;
    this._fsHomeCanvas = null;
    this.fsGridBtn = null;
    this.fsUndoBtn = null;
    this.fsRedoBtn = null;
    this.fsGridButtons = [];
    this.fsGuide = null;
    this.fsCardList = null;
    this._fsCardSig = null;
    if (this._fsOverlay) {
      if (document.body && document.body.removeChild) document.body.removeChild(this._fsOverlay);
      this._fsOverlay = null;
    }
    // 回到节点内后重新按主画布图缩放设置标记系数。
    this.syncGraphZoom();
    if (this.node.setDirtyCanvas) this.node.setDirtyCanvas(true, true);
    this._syncFsBtn();
    this._refreshControls();
    if (typeof requestAnimationFrame === "function") {
      var self = this;
      requestAnimationFrame(function () { if (!self._fullscreen) self.refresh(); });
    } else {
      this.refresh();
    }
  };

  Board.prototype._refreshControls = function () {
    // 标题始终跟随当前选中的框（含框号、类型）；弹窗开着且框被删光则关闭。
    var selOk = this.selected >= 0 && this.selected < this.boxes.length;
    if (selOk) this._setDialogTitle(this.selected);
    if (this.editDialog && this.editDialog.style.display === "block" && !selOk) {
      this._closeEditDialog();
    }
    // 无框时整个编辑卡片没有可编辑对象，整块收起；画出第一个框后重新出现。
    if (this.editor) {
      this.editor.style.display = this.boxes.length ? "flex" : "none";
    }
    var b = this.boxes[this.selected];
    var hasSel = !!b;
    var curType = b && b.type === "text" ? "text" : "obj";
    this.typeBtns.forEach(function (btn) {
      var on = btn._qgType === curType;
      btn.style.background = on ? "#22c1b0" : "transparent";
      btn.style.color = on ? "#04201d" : "#8ba3a1";
      btn.disabled = !hasSel;
    });
    this.angleField.value = b ? String(b.angle || 0) : "";
    this.angleReadout.disabled = !hasSel || !(b && b.angle);
    this.angleReadout.style.opacity = this.angleReadout.disabled ? "0.5" : "1";
    this.textInput.value = b ? (b.text || "") : "";
    this.descArea.value = b ? (b.desc || "") : "";
    this.textRow.style.display = curType === "text" ? "flex" : "none";
    this.descArea.placeholder = curType === "text"
      ? zhPair("How the words look, e.g. pink neon letters", "文字看起来什么样，例如粉色霓虹字")
      : zhPair("What is in the box, e.g. a red bicycle", "框里是什么，例如一辆红色自行车");
    var picked = b && Array.isArray(b.palette) && b.palette.length ? b.palette[0] : "";
    this.colorChip.style.display = picked ? "block" : "none";
    this.colorChip.style.background = picked || "transparent";
    this.colorChip.title = picked
      ? zhPair("Clear color " + picked, "清除颜色 " + picked)
      : zhPair("No color set", "未设置颜色");
    this.angleField.disabled = !hasSel;
    this.textInput.disabled = !hasSel;
    this.descArea.disabled = !hasSel;
    this.colorAddBtn.disabled = !hasSel;
    this.colorChip.disabled = !hasSel;
    Object.keys(this.toolBtns).forEach(function (k) { this.toolBtns[k].disabled = !hasSel; }, this);
    if (!hasSel) this.colorPop.style.display = "none";
    this.editorLabel.textContent = hasSel
      ? zhPair("Box " + (this.selected + 1) + " is", "框 " + (this.selected + 1) + " 是")
      : zhPair("Select a box to edit", "选中一个框后编辑");
    // title 保留完整操作说明；可见文案压缩到单行，避免状态栏折行改变底部留白
    this.status.title = hasSel
      ? zhPair("Drag inside to move · drag edges/corners to resize · drag the top dot to rotate · Shift snaps to 5° · double-click to edit · Delete removes",
        "拖内部移动 · 拖边/角缩放 · 拖顶部圆点旋转 · Shift 每次 5° · 双击框编辑内容 · Delete 删除")
      : zhPair("Drag on empty space to draw an object box; right-drag to draw a text box; double-click a box to edit it",
        "空白处拖拽画物体框；右键拖拽画文字框；画好后双击框编辑内容");
    this.status.textContent = hasSel
      ? zhPair("Drag move · edge resize · top dot rotate · Shift 5° · dbl-click edit · Del",
        "拖内移动 · 边角缩放 · 顶圆点旋转 · Shift 5° · 双击编辑 · Del 删除")
      : zhPair("Drag to draw object · right-drag text · dbl-click edit",
        "空白处拖画物体框 · 右键拖画文字框 · 双击框编辑");
    this._syncFsPanel();
  };

  Board.prototype._copySelected = function () {
    var b = this.boxes[this.selected];
    if (!b) return;
    var copy = clone(b);
    copy.x = clamp(b.x + 0.02, 0, 1 - b.w);
    copy.y = clamp(b.y + 0.02, 0, 1 - b.h);
    this.boxes.push(copy);
    this.selected = this.boxes.length - 1;
    this._write(); this._refreshControls(); this.draw();
  };

  Board.prototype._moveSelected = function (delta) {
    var i = this.selected;
    var j = i + delta;
    if (i < 0 || j < 0 || j >= this.boxes.length) return;
    var tmp = this.boxes[i];
    this.boxes[i] = this.boxes[j];
    this.boxes[j] = tmp;
    this.selected = j;
    this._write(); this._refreshControls(); this.draw();
  };

  Board.prototype._deleteSelected = function () {
    if (this.selected < 0 || this.selected >= this.boxes.length) return;
    this.boxes.splice(this.selected, 1);
    this.selected = this.boxes.length ? Math.min(this.selected, this.boxes.length - 1) : -1;
    this._hoverIdx = -1;   // 被删框的 × 状态一并失效
    this._write(); this._refreshControls(); this.draw();
  };

  // ---------- 几何 ----------

  Board.prototype._canvasPoint = function (e) {
    var r = this.canvas.getBoundingClientRect();
    var rs = this._rs || this._dpr || 1;
    // canvas.width 是物理缓冲（逻辑*渲染缩放），先回到逻辑像素再按显示缩放换算
    var sx = (this.canvas.width / Math.max(r.width, 1)) / rs;
    var sy = (this.canvas.height / Math.max(r.height, 1)) / rs;
    return { x: (e.clientX - r.left) * sx, y: (e.clientY - r.top) * sy };
  };

  Board.prototype._toLogic = function (p) {
    var r = this._contentRect();
    return { x: (p.x - r.x) / r.s, y: (p.y - r.y) / r.s };
  };

  Board.prototype._boxGeom = function (b) {
    var r = this._contentRect();
    return {
      cx: r.x + (b.x + b.w / 2) * r.w,
      cy: r.y + (b.y + b.h / 2) * r.h,
      hw: b.w * r.w / 2,
      hh: b.h * r.h / 2,
      a: (b.angle || 0) * Math.PI / 180
    };
  };

  // 框内显示的输入内容：文字框优先「图上文字」，有说明则第二行显示；物体框显示说明。
  Board.prototype._boxContent = function (b) {
    var text = typeof b.text === "string" ? b.text.trim() : "";
    var desc = typeof b.desc === "string" ? b.desc.trim() : "";
    if (b.type === "text") {
      if (text && desc) return text + "\n" + desc;
      return text || desc;
    }
    return desc;
  };

  // canvas 点 -> 框局部坐标（未旋转，框中心为原点）
  Board.prototype._localPoint = function (p, g) {
    var dx = p.x - g.cx, dy = p.y - g.cy;
    var cos = Math.cos(g.a), sin = Math.sin(g.a);
    return { x: dx * cos + dy * sin, y: -dx * sin + dy * cos };
  };

  Board.prototype._gridStep = function () {
    var d = this._dims();
    if (isAutoGrid(this.gridSize)) return { x: d.w / 32, y: d.h / 32 };
    var px = num(this.gridSize, 32);
    return { x: px, y: px };
  };

  Board.prototype._snap = function (logical) {
    if (!this.gridOn) return logical;
    var g = this._gridStep();
    return { x: Math.round(logical.x / g.x) * g.x, y: Math.round(logical.y / g.y) * g.y };
  };

  // 垃圾桶删除按钮位置：框内右下角（随框旋转），距角内缩 INSET。
  // draw 与 _hit 共用，保证画的和点的始终是同一个位置。
  var DEL_INSET = 16;
  Board.prototype._delSpot = function (g, u) {
    return { x: g.hw - DEL_INSET * u, y: g.hh - DEL_INSET * u };
  };

  Board.prototype._hit = function (p) {
    // 命中区按屏幕像素恒定：u = 1/图缩放，与 draw 使用同一个系数；
    // 画板随节点缩放只改内容比例，不额外计入命中半径。
    var u = this._u();
    var H = HANDLE * u, G = KNOB_GAP * u, DEL2 = 64 * u * u;
    var rd = this._contentRect();
    for (var i = this.boxes.length - 1; i >= 0; i--) {
      var b = this.boxes[i];
      var g = this._boxGeom(b);
      var lp = this._localPoint(p, g);
      // 旋钮位置与 _paintDomBoxes 的 CSS 类保持一致：默认在框顶上方，
      // 靠近画布顶部时移到框下方（knob-below），靠底时移到框内（knob-in）。
      var boxTop = b.y * rd.h, boxH = b.h * rd.h;
      var knobY = boxTop < 18 * u ? g.hh + G
        : (boxTop + boxH < 40 * u ? -g.hh + G : -g.hh - G);
      if (Math.abs(lp.x) <= H && Math.abs(lp.y - knobY) <= H) {
        return { idx: i, part: "knob" };
      }
      // 垃圾桶删除按钮：框内右下角，仅鼠标悬停在该框上时可见、可点。
      // 隐藏时不可命中，避免挡住框内操作。
      if (i === this._hoverIdx) {
        var spot = this._delSpot(g, u);
        var ddx = lp.x - spot.x, ddy = lp.y - spot.y;
        if (ddx * ddx + ddy * ddy <= DEL2) {
          return { idx: i, part: "del" };
        }
      }
      var handles = [
        ["nw", -g.hw, -g.hh], ["n", 0, -g.hh], ["ne", g.hw, -g.hh],
        ["e", g.hw, 0], ["se", g.hw, g.hh], ["s", 0, g.hh],
        ["sw", -g.hw, g.hh], ["w", -g.hw, 0]
      ];
      for (var k = 0; k < handles.length; k++) {
        if (Math.abs(lp.x - handles[k][1]) <= H && Math.abs(lp.y - handles[k][2]) <= H) {
          return { idx: i, part: handles[k][0] };
        }
      }
      if (Math.abs(lp.x) <= g.hw && Math.abs(lp.y) <= g.hh) return { idx: i, part: "move" };
    }
    return null;
  };

  // ---------- 事件 ----------

  Board.prototype._bindEvents = function () {
    var self = this;
    // 拖拽期间的 move/up 监听挂在 window（capture 阶段）：
    // 画板 canvas 上的 pointer 事件在 ComfyUI 经典前端常被 litegraph 画布层吞掉，
    // 或鼠标移出小画布后丢失，导致"画布在但拖不出框"。window 级监听最稳。
    this._moveHandler = function (e) {
      if (!self.drag) return;
      var p = self._canvasPoint(e);
      var lp = self._toLogic(p);
      var dr = self.drag;
      var d = self._dims();
      var vs = self._vs();

      if (dr.mode === "draw") {
        var end = self._snap(lp);
        dr.w = end.x - dr.x0; dr.h = end.y - dr.y0;
      } else if (dr.mode === "move") {
        var b = self.boxes[dr.idx];
        var cur = self._localPoint(p, dr.g);
        var ddx = cur.x - dr.startLocal.x, ddy = cur.y - dr.startLocal.y;
        var cosM = Math.cos(dr.g.a), sinM = Math.sin(dr.g.a);
        // 局部位移 -> 画布位移
        var mx = ddx * cosM - ddy * sinM, my = ddx * sinM + ddy * cosM;
        // mx/my 是画板像素位移；换算回 0-1 比例需除以画板像素边长 (d.w*vs)。
        b.x = clamp(dr.bx + mx / (d.w * vs), 0, 1 - b.w);
        b.y = clamp(dr.by + my / (d.h * vs), 0, 1 - b.h);
      } else if (dr.mode === "knob") {
        var gk = dr.g;
        var ang = Math.atan2(p.y - gk.cy, p.x - gk.cx) * 180 / Math.PI + 90;
        if (e.shiftKey) ang = Math.round(ang / 5) * 5;
        self.boxes[dr.idx].angle = clamp(ang, -90, 90);
      } else {
        // 缩放
        var b2 = self.boxes[dr.idx];
        var g2 = dr.g;
        var local = self._localPoint(p, g2);
        var sx = dr.mode.indexOf("w") >= 0 ? -1 : (dr.mode.indexOf("e") >= 0 ? 1 : 0);
        var sy = dr.mode.indexOf("n") >= 0 ? -1 : (dr.mode.indexOf("s") >= 0 ? 1 : 0);
        var hw = g2.hw, hh = g2.hh;
        var newHW = hw, newHH = hh, clx = 0, cly = 0;
        if (sx !== 0) {
          var anchorX = -sx * hw;
          newHW = Math.max(2, Math.abs(local.x - anchorX) / 2);
          clx = (local.x + anchorX) / 2;
        }
        if (sy !== 0) {
          var anchorY = -sy * hh;
          newHH = Math.max(2, Math.abs(local.y - anchorY) / 2);
          cly = (local.y + anchorY) / 2;
        }
        var cosR = Math.cos(g2.a), sinR = Math.sin(g2.a);
        var px = g2.cx + clx * cosR - cly * sinR;
        var py = g2.cy + clx * sinR + cly * cosR;
        // 画板坐标 -> 逻辑画布坐标（画板本身即内容矩形，无额外留边）。
        var r2 = self._contentRect();
        b2.w = clamp(newHW * 2 / (d.w * vs), 0.01, 1);
        b2.h = clamp(newHH * 2 / (d.h * vs), 0.01, 1);
        b2.x = clamp((px - r2.x) / (d.w * vs) - b2.w / 2, 0, 1 - b2.w);
        b2.y = clamp((py - r2.y) / (d.h * vs) - b2.h / 2, 0, 1 - b2.h);
      }
      self.draw();
    };

    // 拖拽监听只在拖拽期间挂到 window，结束即注销，避免常驻 capture 抢其它控件事件。
    this._startDragListeners = function () {
      window.addEventListener("pointermove", self._moveHandler, true);
      window.addEventListener("pointerup", self._endHandler, true);
      window.addEventListener("pointercancel", self._endHandler, true);
    };
    this._stopDragListeners = function () {
      window.removeEventListener("pointermove", self._moveHandler, true);
      window.removeEventListener("pointerup", self._endHandler, true);
      window.removeEventListener("pointercancel", self._endHandler, true);
    };

    this._endHandler = function (e) {
      if (!self.drag) return;
      self._stopDragListeners();
      var dr = self.drag;
      if (dr.mode === "draw") {
        var d = self._dims(), vs = self._vs();
        // dr.x0/y0/w/h 都是“逻辑像素”（0~d.w / 0~d.h），落框时统一换算成 0-1 比例，
        // 否则直接 clamp 到 0-1 会把框压成右下角一个几乎看不见的小点。
        // 最小落框尺寸按屏幕像素（MIN_BOX_PX）恒定，缩放不影响可用性。
        var wPx = Math.abs(dr.w), hPx = Math.abs(dr.h);
        if (wPx * vs >= MIN_BOX_PX && hPx * vs >= MIN_BOX_PX) {
          var lx = dr.w < 0 ? dr.x0 + dr.w : dr.x0;
          var ly = dr.h < 0 ? dr.y0 + dr.h : dr.y0;
          var x = clamp(lx / d.w, 0, 1);
          var y = clamp(ly / d.h, 0, 1);
          var isText = dr.drawType === "text";
          self.boxes.push({
            x: x, y: y,
            w: clamp(wPx / d.w, 0.01, 1 - x),
            h: clamp(hPx / d.h, 0.01, 1 - y),
            type: isText ? "text" : "obj",
            text: "", desc: "", palette: []
          });
          self.selected = self.boxes.length - 1;
        }
      }
      self.drag = null;
      self._write(); self._refreshControls(); self.draw();
    };

    // pointerdown 仍绑 canvas（用于命中已有框）；命中后把 move/up 交给 window。
    this._downHandler = function (e) {
      e.stopPropagation();
      self.canvas.focus();
      var p = self._canvasPoint(e);
      var lp = self._toLogic(p);
      var hit = self._hit(p);
      if (hit && e.button !== 2) {
        // 垃圾桶删除按钮：按下即删，不进入拖拽
        if (hit.part === "del") {
          self.selected = hit.idx;
          self._deleteSelected();
          return;
        }
        self.selected = hit.idx;
        self._hoverIdx = hit.idx;   // 拖拽中 × 跟随被拖框
        var b = self.boxes[hit.idx];
        var g = self._boxGeom(b);
        self.drag = {
          mode: hit.part, idx: hit.idx, g: g,
          startLocal: self._localPoint(p, g),
          bx: b.x, by: b.y, bw: b.w, bh: b.h, angle: b.angle || 0
        };
        self._startDragListeners();
        self._refreshControls(); self.draw();
        return;
      }
      var snapped = self._snap(lp);
      // 画新框时不属于任何已有框，垃圾桶按钮隐藏
      self._hoverIdx = -1;
      // 右键拖拽建文字框，左键拖拽建物体框。
      self.drag = {
        mode: "draw", x0: snapped.x, y0: snapped.y, w: 0, h: 0,
        drawType: e.button === 2 ? "text" : "obj"
      };
      self._startDragListeners();
      // 按下就立即重绘一次，显示起点标记，不再等到松开才有反馈。
      self.draw();
    };
    this.canvas.addEventListener("pointerdown", this._downHandler);
    // 不提供画板视图缩放：滚轮交还 ComfyUI 主画布，画板跟随节点尺寸等比适配。
    // 经典画布模式下 DOM widget 的 wheel 目标不是 lgraphcanvas，LiteGraph 收不到，
    // 因此把画板区滚轮原样转发给主画布；Vue 节点模式由 ComfyUI 自身转发，避免重复缩放。
    this.canvasWrap.addEventListener("wheel", function (e) {
      if (self._fullscreen || e.defaultPrevented) return;
      var t = e.target;
      if (t && t.closest && t.closest("input,textarea,select,[contenteditable]")) return;
      var settings = window.app && window.app.ui && window.app.ui.settings;
      if (settings && typeof settings.getSettingValue === "function" &&
          settings.getSettingValue("Comfy.VueNodes.Enabled") === true) return;
      var graphCanvas = window.app && window.app.canvas && window.app.canvas.canvas;
      if (!graphCanvas || typeof graphCanvas.dispatchEvent !== "function") {
        graphCanvas = document.querySelector("canvas.lgraphcanvas");
      }
      if (!graphCanvas) return;
      e.preventDefault();
      e.stopPropagation();
      graphCanvas.dispatchEvent(new WheelEvent("wheel", {
        clientX: e.clientX, clientY: e.clientY,
        deltaX: e.deltaX, deltaY: e.deltaY, deltaMode: e.deltaMode,
        ctrlKey: e.ctrlKey, metaKey: e.metaKey, shiftKey: e.shiftKey, altKey: e.altKey,
        bubbles: false, cancelable: true
      }));
    });
    this.canvas.addEventListener("contextmenu", function (e) { e.preventDefault(); e.stopPropagation(); });
    // 悬停跟踪：垃圾桶删除按钮只对鼠标所在框显示。仅在 hover 框变化时重绘，
    // 避免每次 mousemove 都全量重画。
    this.canvas.addEventListener("pointermove", function (e) {
      if (self.drag) return;
      var hit = self._hit(self._canvasPoint(e));
      var idx = hit ? hit.idx : -1;
      if (idx !== self._hoverIdx) {
        self._hoverIdx = idx;
        self.draw();
      }
    });
    this.canvas.addEventListener("pointerleave", function () {
      if (self._hoverIdx !== -1) { self._hoverIdx = -1; self.draw(); }
    });
    // 双击框体：弹出内容编辑弹窗。只对框体本体（move 命中）生效，
    // 手柄/旋转圆点上的双击不弹，避免和缩放/旋转手势打架。
    this.canvas.addEventListener("dblclick", function (e) {
      e.stopPropagation();
      var hit = self._hit(self._canvasPoint(e));
      if (!hit || hit.part !== "move") return;
      self.selected = hit.idx;
      self._refreshControls(); self.draw();
      self._openEditDialog(hit.idx, e.clientX, e.clientY);
    });

    this._onKey = function (e) {
      if (document.activeElement !== self.canvas) return;
      var b = self.boxes[self.selected];
      if (!b) return;
      // 画板聚焦时用方向键移框、Delete/Backspace 删框。监听走 window 捕获阶段：
      // ComfyUI 的全局快捷键在冒泡阶段会先吞掉 Delete（还会 stopImmediatePropagation），
      // 挂在冒泡上永远收不到；捕获阶段处理完就截断，避免误删图上选中的节点。
      if (e.key === "Delete" || e.key === "Backspace") {
        e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation();
        self._deleteSelected(); return;
      }
      var d = self._dims();
      var step = e.shiftKey ? 10 : 1;
      var moved = false;
      if (e.key === "ArrowLeft") { b.x = clamp(b.x - step / d.w, 0, 1 - b.w); moved = true; }
      else if (e.key === "ArrowRight") { b.x = clamp(b.x + step / d.w, 0, 1 - b.w); moved = true; }
      else if (e.key === "ArrowUp") { b.y = clamp(b.y - step / d.h, 0, 1 - b.h); moved = true; }
      else if (e.key === "ArrowDown") { b.y = clamp(b.y + step / d.h, 0, 1 - b.h); moved = true; }
      if (moved) {
        e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation();
        self._write(); self.draw();
      }
    };
    window.addEventListener("keydown", this._onKey, true);
  };

  // 画布图缩放（ComfyUI 主画布的 ds.scale）：Vue 节点/经典 DOM widget 都会被
  // 整体 CSS 缩放，位图若只按 devicePixelRatio 建，图放大后会被浏览器拉糊。
  // 向下缩放不需要更高分辨率，故至少取 1。
  Board.prototype._graphScale = function () {
    // 全屏层在视口顶层，不受主画布图缩放影响。
    if (this._fullscreen) return 1;
    try {
      var ds = this.app && this.app.canvas && this.app.canvas.ds;
      var s = ds && typeof ds.scale === "number" ? ds.scale : 1;
      if (!isFinite(s) || s <= 0) return 1;
      return Math.max(1, Math.min(4, s));
    } catch (e) { return 1; }
  };

  // 实测节点在屏幕上的图缩放（经典 DOM widget 与 Nodes 2.0 图层都靠 CSS transform）。
  // 与 参考插件的 syncZoom 一致：优先量 DOM 的 getBoundingClientRect / offsetWidth，
  // 首帧未布局或 mock 环境回落到 ds.scale。
  Board.prototype._graphZoom = function () {
    if (this._fullscreen) return 1;
    var wrap = this.canvasWrap;
    var z = NaN;
    if (wrap && typeof wrap.getBoundingClientRect === "function" && wrap.offsetWidth) {
      var r = wrap.getBoundingClientRect();
      if (r && r.width > 0) z = r.width / wrap.offsetWidth;
    }
    if (!isFinite(z) || z <= 0) {
      try {
        var ds = this.app && this.app.canvas && this.app.canvas.ds;
        var s = ds && typeof ds.scale === "number" ? ds.scale : 1;
        if (isFinite(s) && s > 0) z = s;
      } catch (e) { /* 回落默认 1 */ }
    }
    return (isFinite(z) && z > 0) ? clamp(z, 0.1, 10) : 1;
  };

  // 屏幕像素 -> 画布逻辑像素的标记系数（对齐 参考插件的 --lb-u = 1/zoom）：
  // 框线、标签、手柄、旋钮在任何图缩放下都保持同一屏幕尺寸。
  Board.prototype._u = function () {
    return 1 / (this.graphZoom || 1);
  };

  // 图缩放变化时更新系数并重绘；无变化返回 false，避免每帧全量重画。
  Board.prototype.syncGraphZoom = function () {
    var z = this._graphZoom();
    if (Math.abs(z - (this.graphZoom || 1)) < ZOOM_EPS) return false;
    this.graphZoom = z;
    if (this.canvasWrap && this.canvasWrap.style && this.canvasWrap.style.setProperty) {
      this.canvasWrap.style.setProperty("--qg-u", String(1 / z));
    }
    this.draw();
    return true;
  };

  // 渲染缩放 = 设备像素比 × 图缩放（长边物理缓冲封顶 4096，避免大节点 +
  // 深度缩放时占用过多内存）。
  Board.prototype._renderScale = function (lw, lh, dpr) {
    var rs = dpr * this._graphScale();
    var cap = 4096 / Math.max(lw, lh, 1);
    if (cap < rs) rs = Math.max(1, cap);
    return rs;
  };

  // 图缩放变化时同步位图分辨率：平移不触发；缓冲像素尺寸没变也不重建，
  // 避免连续缩放主画布时每帧重建背景降采样缓存。
  Board.prototype._syncGraphScale = function () {
    if (!this.canvas) return;
    var gs = this._graphScale();
    if (this._lastGraphScale === gs) return;
    this._lastGraphScale = gs;
    if (this._rs == null) return;
    var f = this._frame();
    var lw = Math.max(1, Math.round(f.w));
    var lh = Math.max(1, Math.round(f.h));
    var rs = this._renderScale(lw, lh, this._dpr || 1);
    if (Math.round(lw * rs) === this.canvas.width && Math.round(lh * rs) === this.canvas.height) return;
    this.refresh();
  };

  // 画板视口尺寸恒定：由画布宽/高控件的比例与节点宽度决定，与图片尺寸、缩放无关。
  // LiteGraph 在画板 DOM widget 与底部控件 DOM widget 之间保留约 18px 间隔；
  // 用高度补偿把这段空隙让给画板，使画布向下扩展、两行保持贴底，节点总高不变。
  Board.prototype._expandStage = function () {
    // 全屏时画板挂在全屏容器内，不参与节点内 DOM widget 间隔补偿。
    if (this._fullscreen) return;
    var wrap = this.canvasWrap, ctl = this.controls;
    if (!wrap || !ctl || typeof wrap.getBoundingClientRect !== "function") return;
    var wr = wrap.getBoundingClientRect(), cr = ctl.getBoundingClientRect();
    if (!wr.height || !cr.top) return;
    // rect 是屏幕像素，写入 height 的是 CSS 像素：按主画布图缩放换算，避免缩放时补偿偏差。
    var gap = Math.round((cr.top - wr.bottom) / (this._graphZoom() || 1));
    var comp = this._stageGapComp || 0;
    if (gap > 0 && gap < 40 && comp + gap <= 60) {
      comp += gap;
      this._stageGapComp = comp;
      wrap.style.height = "calc(100% + " + comp + "px)";
    } else if (gap < -2 && comp > 0) {
      comp = Math.max(0, comp + gap);
      this._stageGapComp = comp;
      wrap.style.height = comp > 0 ? "calc(100% + " + comp + "px)" : "100%";
    }
  };

  Board.prototype.refresh = function () {
    this._expandStage();
    var d = this._dims();
    var f = this._frame();
    this._sizeKey = d.w + "x" + d.h + "x" + Math.round(f.w) + "x" + Math.round(f.h);
    // 高 DPI：背景缓冲按物理分辨率建（上限 2x），绘制与指针坐标统一用逻辑像素。
    // 否则 Windows 125%/150% 显示缩放下 canvas 被浏览器拉伸，文字和线条发虚。
    var dpr = Math.max(1, Math.min(2, (typeof window !== "undefined" && window.devicePixelRatio) || 1));
    this._dpr = dpr;
    // 画板尺寸由逻辑画布比例决定（铺满节点宽度、高度自适应），无视图缩放。
    var lw = Math.max(1, Math.round(f.w));
    var lh = Math.max(1, Math.round(f.h));
    // 画布位图额外跟随主画布图缩放：被整体 CSS 放大时像素仍够，界面不糊。
    var rs = this._renderScale(lw, lh, dpr);
    this._rs = rs;
    this._lastGraphScale = this._graphScale();
    this.canvas.width = Math.max(1, Math.round(lw * rs));
    this.canvas.height = Math.max(1, Math.round(lh * rs));
    this.canvas.style.width = lw + "px";
    this.canvas.style.height = lh + "px";
    if (this.frame) {
      this.frame.style.width = lw + "px";
      this.frame.style.height = lh + "px";
    }
    this.sizeEl.textContent = d.w + " × " + d.h
      + (this.bgImage ? zhPair(" · Background", " · 背景图") : zhPair(" · Empty canvas", " · 空白画布"));
    this._syncSizeBar();
    if (this.node.setDirtyCanvas) this.node.setDirtyCanvas(true, true);
    this.draw();
  };

  Board.prototype._viewUrl = function (file) {
    var q = "filename=" + encodeURIComponent(file.filename || "") +
      "&subfolder=" + encodeURIComponent(file.subfolder || "") +
      "&type=" + encodeURIComponent(file.type || "temp");
    if (this.app && this.app.api && typeof this.app.api.apiURL === "function") {
      return this.app.api.apiURL("/view?" + q);
    }
    return "/view?" + q;
  };

  // 接线即显示：沿 background 输入的连线找到上游图片，返回可加载的文件对象。
  // 上游已执行时读 nodeOutputs 的图片对象；未执行但像 LoadImage 时读 image widget。
  Board.prototype._upstreamImageFile = function () {
    var node = this.node, app = this.app;
    if (!node || !Array.isArray(node.inputs)) return null;
    var linkId = null;
    for (var i = 0; i < node.inputs.length; i++) {
      if (node.inputs[i].name === "background") { linkId = node.inputs[i].link; break; }
    }
    if (linkId == null || linkId === undefined) return null;
    var graph = app && app.graph;
    var links = graph && graph.links;
    var link = links && (links[linkId] || (typeof links.get === "function" ? links.get(linkId) : null));
    if (!link) return null;
    // 兼容三种 link 形态：含 origin_id 的对象 / 含 origin.node 的对象 / 旧版数组
    var originId = null;
    if (Array.isArray(link)) originId = link[1];
    else if (link.origin_id != null) originId = link.origin_id;
    else if (link.origin && link.origin.node != null) originId = link.origin.node;
    if (originId == null) return null;

    // 1) 上游已执行：nodeOutputs 里的图片对象最准确
    var outs = app.nodeOutputs && app.nodeOutputs[originId];
    if (outs) {
      for (var k in outs) {
        var arr = outs[k];
        if (!Array.isArray(arr)) continue;
        for (var j = 0; j < arr.length; j++) {
          var it = arr[j];
          if (it && typeof it.filename === "string" && it.filename) {
            return {
              filename: it.filename,
              subfolder: it.subfolder || "",
              type: it.type || "input"
            };
          }
        }
      }
    }

    // 2) 上游未执行（或输出尚未就绪）：像 LoadImage 那样从 image widget 读文件名
    var up = graph && typeof graph.getNodeById === "function" ? graph.getNodeById(originId) : null;
    if (!up || !Array.isArray(up.widgets)) return null;
    for (var w = 0; w < up.widgets.length; w++) {
      var wd = up.widgets[w];
      if (!wd || typeof wd.value !== "string" || !wd.value) continue;
      if (wd.name !== "image" && wd.name !== "image_path" && wd.name !== "file_name") continue;
      if (!/\.(png|jpe?g|webp|bmp|gif|tiff?)$/i.test(wd.value)) continue;
      var raw = wd.value.replace(/\\/g, "/");
      var slash = raw.lastIndexOf("/");
      return {
        filename: slash >= 0 ? raw.slice(slash + 1) : raw,
        subfolder: slash >= 0 ? raw.slice(0, slash) : "",
        type: "input"
      };
    }
    return null;
  };

  // 每帧调用；签名不变则立即返回，开销很小。
  Board.prototype._syncLiveBg = function () {
    var file = this._upstreamImageFile();
    var sig = file ? (file.type + "|" + file.subfolder + "|" + file.filename) : "";
    if (sig === this._liveSig) return;
    this._liveSig = sig;
    this._syncDimWidgets();
    if (!file) {
      // 上游图片被移除：清掉实时图，回落到 note 或空白画布
      if (this.liveBg) {
        this.liveBg = false;
        this.autoSize = null;
        this.bgImage = null;
        this.bgUrl = "";
        this.refresh();
        this._syncNote();
      }
      this._syncDimWidgets();
      return;
    }
    var url = this._viewUrl(file);
    this.liveBg = true;
    if (url === this.bgUrl && this.bgImage) return;
    this.bgUrl = url;
    this.bgImage = null;
    var self = this;
    var img = new Image();
    img.onload = function () {
      if (self.bgUrl !== url || !self.liveBg) return;
      self.bgImage = img;
      var w = img.naturalWidth || img.width, h = img.naturalHeight || img.height;
      if (w > 0 && h > 0) self.autoSize = [w, h];
      self.refresh();
    };
    img.onerror = function () { /* 实时图仅辅助，失败不影响画框 */ };
    img.src = url;
  };

  Board.prototype._syncNote = function () {
    var note = null;
    try {
      var outs = this.app && this.app.nodeOutputs;
      var nodeOut = outs && outs[this.node.id];
      if (nodeOut && Array.isArray(nodeOut[UI_KEY])) note = nodeOut[UI_KEY][0];
    } catch (e) { note = null; }
    if (!note) return;
    this.lastNote = note;
    this._syncDimWidgets();
    // 实时连线图片优先，note 里的背景（同一张图的后端副本）不覆盖它。
    if (this.liveBg && this.bgImage) return;
    var url = note.background ? this._viewUrl(note.background) : "";
    if (url === this.bgUrl) return;
    this.bgUrl = url;
    this.bgImage = null;
    if (!url) { this.refresh(); return; }
    var self = this;
    var img = new Image();
    img.onload = function () {
      if (self.bgUrl !== url) return;
      self.bgImage = img;
      self.refresh();
    };
    img.onerror = function () { /* 背景仅辅助，失败不影响画框 */ };
    img.src = url;
  };

  // 网格点阵离屏缓存：最密档（步距 4px）在几百像素画板上约两万个 fillRect，
  // 拖拽期间 draw() 随每次指针移动执行，逐点重画开销大。只把可见区域做成
  // 离屏点阵图（原点对齐到逻辑画布左上角），draw 里只剩一次 drawImage。
  Board.prototype._gridLayer = function (key, W, H, ox, oy, sx, sy, cw, ch) {
    if (this._gridCache && this._gridCache.key === key) return this._gridCache.cv;
    var cv = document.createElement("canvas");
    cv.width = W;
    cv.height = H;
    var c = cv.getContext("2d");
    c.fillStyle = "rgba(205,225,225,.5)";
    var i0 = Math.max(0, Math.ceil(-ox / sx));
    var i1 = Math.floor((cw - ox) / sx);
    var j0 = Math.max(0, Math.ceil(-oy / sy));
    var j1 = Math.floor((ch - oy) / sy);
    for (var i = i0; i <= i1; i++) {
      var x = ox + i * sx;
      for (var j = j0; j <= j1; j++) {
        var y = oy + j * sy;
        if (x >= 0 && x <= W && y >= 0 && y <= H) c.fillRect(x, y, 1.6, 1.6);
      }
    }
    this._gridCache = { key: key, cv: cv };
    return cv;
  };

  // 背景图显示缓存：大图（如 6400x8192）一次 drawImage 缩到几百像素的画布，
  // 浏览器单步降采样不做多级过滤，糊化明显。这里逐次减半到接近目标尺寸再最终缩放，
  // 结果缓存为离屏 canvas（按 源图|目标宽|高 键），拖拽每帧只剩一次普通 drawImage。
  Board.prototype._bgLayer = function (img, W, H) {
    var c = this._bgCache;
    if (c && c.img === img && c.w === W && c.h === H) return c.el;
    var cur = img;
    var cw = img.naturalWidth || img.width, ch = img.naturalHeight || img.height;
    while (cw > W * 2 && ch > H * 2 && cw > 2 && ch > 2) {
      var half = document.createElement("canvas");
      half.width = Math.max(1, Math.floor(cw / 2));
      half.height = Math.max(1, Math.floor(ch / 2));
      var hctx = half.getContext("2d");
      hctx.imageSmoothingEnabled = true;
      hctx.imageSmoothingQuality = "high";
      hctx.drawImage(cur, 0, 0, half.width, half.height);
      cur = half; cw = half.width; ch = half.height;
    }
    var el = document.createElement("canvas");
    el.width = W; el.height = H;
    var ectx = el.getContext("2d");
    ectx.imageSmoothingEnabled = true;
    ectx.imageSmoothingQuality = "high";
    ectx.drawImage(cur, 0, 0, W, H);
    this._bgCache = { img: img, w: W, h: H, el: el };
    return el;
  };

  // DOM 自绘框：每个框是独立 div，边框/标签/说明/手柄/旋钮/垃圾桶/色板全由 CSS
  // 绘制，--qg-u（1/主画布图缩放）让标记在任意图缩放下保持屏幕像素恒定。
  Board.prototype._paintDomBoxes = function () {
    var layer = this.boxLayer;
    if (!layer) return;
    while (layer.firstChild) layer.removeChild(layer.firstChild);
    if (this.frame) this.frame.classList.toggle("pic", !!this.bgImage);
    var self = this;
    var u = this._u();
    var rd = this._contentRect();
    this.boxes.forEach(function (b, i) {
      var el = document.createElement("div");
      var cls = "qg-lb-box";
      if (i === self.selected) cls += " sel";
      if (i === self._hoverIdx) cls += " hover";
      el.className = cls;
      if (el.dataset) el.dataset.i = String(i);
      var own = b.palette && b.palette.length ? b.palette[0] : "";
      var color = /^#[0-9a-fA-F]{6}$/.test(own) ? own : PALETTE[i % PALETTE.length];
      el.style.setProperty("--c", color);
      el.style.left = (b.x * 100) + "%";
      el.style.top = (b.y * 100) + "%";
      el.style.width = (b.w * 100) + "%";
      el.style.height = (b.h * 100) + "%";
      var angle = b.angle || 0;
      if (angle) el.style.transform = "rotate(" + angle + "deg)";

      var kind = b.type === "text" ? zhPair("Text", "文字") : zhPair("Object", "对象");
      var label = (i + 1) + " " + kind + (angle ? " " + Math.round(angle) + "°" : "");
      var rect = { x: b.x * rd.w, y: b.y * rd.h, w: b.w * rd.w, h: b.h * rd.h };
      var tagW = Math.ceil(String(label).length * 6.5) + 10;
      if (rect.y < 13 * u) el.classList.add("tag-in");
      if (rect.x + tagW > rd.w) el.classList.add("tag-r");
      if (rect.w < 26 * u) el.classList.add("no-lr");
      if (rect.h < 26 * u) el.classList.add("no-tb");
      if (rect.y < 18 * u) el.classList.add("knob-below");
      else if (rect.y + rect.h < 40 * u) el.classList.add("knob-in");

      if (b.palette && b.palette.length) {
        var strip = document.createElement("div");
        strip.className = "qg-lb-strip";
        b.palette.forEach(function (c) {
          var part = document.createElement("i");
          part.style.background = c;
          strip.appendChild(part);
        });
        el.appendChild(strip);
      }
      var tag = document.createElement("div");
      tag.className = "qg-lb-tag";
      tag.textContent = label;
      el.appendChild(tag);
      var words = document.createElement("div");
      words.className = "qg-lb-words";
      words.textContent = self._boxContent(b) || "";
      el.appendChild(words);
      ["nw", "n", "ne", "e", "se", "s", "sw", "w"].forEach(function (h) {
        var grip = document.createElement("div");
        grip.className = "qg-lb-handle";
        if (grip.dataset) grip.dataset.h = h;
        el.appendChild(grip);
      });
      var stem = document.createElement("div");
      stem.className = "qg-lb-stem";
      var knob = document.createElement("div");
      knob.className = "qg-lb-knob";
      el.appendChild(stem);
      el.appendChild(knob);
      var del = document.createElement("div");
      del.className = "qg-lb-del";
      del.innerHTML = TRASH_SVG;
      el.appendChild(del);
      layer.appendChild(el);
    });
  };

  Board.prototype.draw = function () {
    var ctx = this.ctx;
    var rs = this._rs || this._dpr || 1;
    // 逻辑尺寸 = 物理缓冲 / 渲染缩放；测试或外部直接改 canvas.width 时也自然成立
    var W = this.canvas.width / rs, H = this.canvas.height / rs;
    if (!ctx || W < 1 || H < 1) return;
    ctx.setTransform(rs, 0, 0, rs, 0, 0);
    ctx.clearRect(0, 0, W, H);

    // 画板尺寸已按逻辑画布比例适配节点剩余空间（随节点缩放等比变化）；
    // 背景、网格、框全部走同一个 _contentRect()，铺满整块画板。
    var rect = this._contentRect();
    // 画布本体铺 #161c1d（比外层 stage 的 #0b0f10 亮一档，边界清晰可见）；
    // 有背景图时再以 55% 不透明度叠图，等效于给图片蒙一层暗色，让框线与说明文字更清晰。
    ctx.fillStyle = "#161c1d";
    ctx.fillRect(0, 0, W, H);
    if (this.bgImage) {
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";
      ctx.globalAlpha = 0.55;
      // 背景层按放大后的物理分辨率缓存，再经变换缩到内容矩形，净效果 1:1 像素，最锐利
      var bw = rect.w, bh = rect.h;
      try {
        ctx.drawImage(this._bgLayer(this.bgImage, Math.max(1, Math.round(bw * rs)), Math.max(1, Math.round(bh * rs))), rect.x, rect.y, bw, bh);
      }
      catch (e) { try { ctx.drawImage(this.bgImage, rect.x, rect.y, bw, bh); } catch (e2) { /* ignore */ } }
      ctx.globalAlpha = 1;
    }

    if (this.gridOn) {
      var g = this._gridStep();
      var gx = g.x * rect.s, gy = g.y * rect.s;
      // 对齐参考插件 paintGrid：网格点屏幕间距不足 5px 时隐藏，避免缩小时糊成灰底。
      var gz = this.graphZoom || 1;
      if (gx * gz >= 5 && gy * gz >= 5) {
        var vx0 = Math.max(0, rect.x), vy0 = Math.max(0, rect.y);
        var vx1 = Math.min(W, rect.x + rect.w), vy1 = Math.min(H, rect.y + rect.h);
        if (vx1 > vx0 && vy1 > vy0) {
          var LW = Math.max(1, Math.round((vx1 - vx0) * rs));
          var LH = Math.max(1, Math.round((vy1 - vy0) * rs));
          var ox = (rect.x - vx0) * rs, oy = (rect.y - vy0) * rs;
          var sxg = gx * rs, syg = gy * rs;
          var key = LW + "|" + LH + "|" + ox.toFixed(2) + "|" + oy.toFixed(2) + "|" +
            sxg.toFixed(2) + "|" + syg.toFixed(2) + "|" + (rect.w * rs).toFixed(1) + "|" + (rect.h * rs).toFixed(1);
          var layer = this._gridLayer(key, LW, LH, ox, oy, sxg, syg, rect.w * rs, rect.h * rs);
          ctx.drawImage(layer, 0, 0, LW, LH, vx0, vy0, vx1 - vx0, vy1 - vy0);
        }
      }
    }

    // 框、编号标签、说明文字、手柄、旋转圆点由 DOM 自绘（与参考布局框一致）。
    this._paintDomBoxes();
    var self = this;
    var u = this._u();

    // 正在拖拽中的临时框：按下即出现起点，拖动时实时跟随，松开才落入 boxes。
    // 之前只画 this.boxes，导致拖拽过程完全没有反馈、只有 pointerup 后才看见框。
    if (this.drag && this.drag.mode === "draw") {
      var ds = self._vs();
      var rd = self._contentRect();
      var ax = rd.x + this.drag.x0 * ds, ay = rd.y + this.drag.y0 * ds;
      var dw = this.drag.w * ds, dh = this.drag.h * ds;
      var dx = dw < 0 ? ax + dw : ax, dy = dh < 0 ? ay + dh : ay;
      var dwpx = Math.abs(dw), dhpx = Math.abs(dh);
      ctx.save();
      ctx.strokeStyle = "#22c1b0";
      ctx.lineWidth = 1.5 * u;
      // 起点小方块：即使还没拖动，按下也能立刻看到反馈
      ctx.strokeRect(ax - 4 * u, ay - 4 * u, 8 * u, 8 * u);
      if (dwpx > 2 || dhpx > 2) {
        ctx.setLineDash([5 * u, 4 * u]);
        ctx.strokeRect(dx, dy, dwpx, dhpx);
        ctx.setLineDash([]);
        ctx.globalAlpha = 0.12;
        ctx.fillStyle = "#22c1b0";
        ctx.fillRect(dx, dy, dwpx, dhpx);
        ctx.globalAlpha = 1;
      }
      ctx.restore();
    }

    if (this.boxes.length === 0 && !(this.drag && this.drag.mode === "draw")) {
      ctx.fillStyle = "#8a8a8a"; ctx.font = "13px sans-serif"; ctx.textAlign = "center";
      ctx.fillText(zhPair("Drag on the canvas to draw a box", "在画布上拖拽来画一个框"), W / 2, H / 2 - 8);
      ctx.font = "11px sans-serif"; ctx.fillStyle = "#6f8886";
      ctx.fillText(zhPair("Right-drag to draw a text box", "右键拖拽可画文字框"), W / 2, H / 2 + 12);
      ctx.textAlign = "left";
    }
  };

  Board.prototype.destroy = function () {
    this.exitFullscreen();
    var li = liveBoards.indexOf(this);
    if (li >= 0) liveBoards.splice(li, 1);
    if (this._resizeObserver && typeof this._resizeObserver.disconnect === "function") {
      this._resizeObserver.disconnect();
    }
    if (this._onKey) window.removeEventListener("keydown", this._onKey, true);
    this._closeSettings();
    if (this.settingsPanel && document.body && document.body.removeChild) {
      document.body.removeChild(this.settingsPanel);
    }
    this.settingsPanel = null;
    this._closeEditDialog();
    if (this.editDialog && document.body && document.body.removeChild) {
      document.body.removeChild(this.editDialog);
    }
    this.editDialog = null;
    if (this._stopDragListeners) this._stopDragListeners();
    this.drag = null;
    if (this._downHandler) this.canvas.removeEventListener("pointerdown", this._downHandler);
    if (this.sizeBarWidget && this.sizeBarWidget.remove) this.sizeBarWidget.remove();
    if (this.canvasWidget && this.canvasWidget.remove) this.canvasWidget.remove();
    if (this.controlsWidget && this.controlsWidget.remove) this.controlsWidget.remove();
  };

  // ================= 注册 =================

  app.registerExtension({
      name: "QG.LayoutBox",
      async beforeRegisterNodeDef(nodeType, nodeData) {
        if (!nodeData || nodeData.name !== NODE_NAME) return;
        chainCallback(nodeType.prototype, "onNodeCreated", function () {
          // 新建节点默认尺寸对齐「加载图像」（430×645）；之后可自由拖拽改变大小，
          // 画板在节点剩余空间内跟随缩放。
          try {
            var w = (this.size && this.size[0]) || 0;
            var h = (this.size && this.size[1]) || 0;
            var nw = Math.max(w, NODE_MIN_W);
            var nh = Math.max(h, SIZE_ENTRY.h || 645);
            if ((nw !== w || nh !== h) && this.setSize) this.setSize([nw, nh]);
          } catch (e) { /* 某些前端版本无 setSize，忽略 */ }
          if (this._qgBoard) this._qgBoard.destroy();
          this._qgBoard = new Board(this, app);
          this._qgBoard._liftDimSlots();
          // 接线即显示：创建后立刻按已有连线加载上游图片
          var self = this;
          setTimeout(function () {
            if (self._qgBoard) self._qgBoard._syncLiveBg();
          }, 0);
        });
        chainCallback(nodeType.prototype, "onConnectionsChange", function () {
          var board = this._qgBoard;
          if (!board) return;
          // 连线建立/断开后同步实时图片与宽高接线；延后一帧以拿到最新的 link 状态
          setTimeout(function () {
            if (board) { board._liftDimSlots(); board._syncLiveBg(); board._syncDimLinks(); }
          }, 0);
        });
        chainCallback(nodeType.prototype, "onConfigure", function () {
          localizeNames(this);
          var board = this._qgBoard;
          if (!board) return;
          board.boxes = board._read();
          // 恢复 properties 里的视图偏好（网格开关/网格大小）：
          // onNodeCreated 时 properties 还是默认空值，configure 后才有真实值。
          board._readViewPrefs();
          board.selected = -1;
          setTimeout(function () {
            if (!board.canvas) return;
            board._syncGridBtn(); board._syncSettingsPanel();
            board.refresh(); board._refreshControls();
            board._liftDimSlots(); board._syncLiveBg(); board._syncDimLinks(); board._syncNote();
            board._fitNodeHeight();
          }, 0);
        });
        chainCallback(nodeType.prototype, "onExecuted", function () {
          var board = this._qgBoard;
          if (board) { board._syncLiveBg(); board._syncDimLinks(); board._syncNote(); }
        });
        chainCallback(nodeType.prototype, "onDrawForeground", function () {
          var board = this._qgBoard;
          if (!board || !board.canvas) return;
          var ds = board.app && board.app.canvas && board.app.canvas.ds;
          watchGraphZoom(ds && typeof ds.scale === "number" ? ds.scale : 1);
          var d = board._dims(), f = board._frame();
          var key = d.w + "x" + d.h + "x" + Math.round(f.w) + "x" + Math.round(f.h);
          if (board._sizeKey !== key) { board._sizeKey = key; board.refresh(); }
          board._syncGraphScale();
          // 连线变化/上游换图都在这里以签名比对的方式即时发现
          board._liftDimSlots();
          board._syncLiveBg();
          if (!board.bgImage && !board.lastNote) board._syncNote();
        });
        chainCallback(nodeType.prototype, "onRemoved", function () {
          if (this._qgBoard) { this._qgBoard.destroy(); this._qgBoard = null; }
        });
      },
  });
})();
