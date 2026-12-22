import { app } from "/scripts/app.js";
import { sizeFor } from "../shared/node_width.mjs?v=202612221745";
import { zhPair } from "../shared/zh.mjs?v=202612221745";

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
 *   - 工具条：网格开关、清除、⚙设置（目标模型 / 网格尺寸）
 *   - 四种模型结构化格式全部内置：选哪个模型，主提示词就输出哪个模型的完整 JSON；
 *     整体描述由后端从框描述自动合成，不再需要手填总提示词。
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
  // 控件区高度用固定值，不依赖 scrollHeight（首帧 DOM 未布局时会测到 0，
  // 导致节点高度算错、底部留白）。此值需容纳：工具条+状态行（chips 行已移除）。
  // 283 让 430 宽下的 computeSize 正好是 645 —— 与「加载图像」默认高度一致。
  var CONTROL_H = 283;
  // 底部模型专属输入：单行标签+输入框，22px 输入 + 4px 行距
  var MODEL_INPUT_ROW_H = 26;
  // 编辑卡片（说明/颜色/旋转/工具行）的高度。显示时已实测则用实测值；
  // 隐藏状态下无法实测（offsetHeight 为 0），回退到这个估算值。
  var EDITOR_FALLBACK_H = 200;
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

  var GRID_SIZES = ["自动", "8", "16", "32", "64"];
  // 与后端 model_formats.py 的选项一一对应；只用于 ⚙ 设置面板里的分段按钮。
  var MODEL_CHOICES = ["MiniMax H3 Image", "FLUX3 Image", "MOSS Image", "Ideogram 4.6"];
  var DEFAULT_MODEL = MODEL_CHOICES[0];

  // 只改前端显示名；后端 INPUT_TYPES 键名与 RETURN_NAMES 契约保持不变。
  // 每项 [英文, 中文]，运行时按当前界面语言取一份（本包前端规范：写死中文
  // 进不了汉化插件，英文界面会露出中文）。
  var INPUT_LABELS = {
    background: ["Background", "背景图"], bboxes: ["Ref boxes", "参考框"],
    width: ["Canvas width", "画布宽"], height: ["Canvas height", "画布高"],
    layout: ["Layout data", "布局数据"], model: ["Target model", "目标模型"],
    prompt: ["Main prompt", "总提示词"], character_boxes: ["Character boxes", "角色框"],
    background_desc: ["Background", "背景描述"], aesthetics: ["Aesthetics", "美学"],
    lighting: ["Lighting", "光照"], medium: ["Medium", "媒介"]
  };
  var OUTPUT_LABELS = {
    preview: ["Preview", "预览图"], bboxes: ["Pixel boxes", "像素框"],
    mask: ["Mask", "遮罩"], h3_prompt: ["Main prompt", "主提示词"]
  };

  // 前端 graphToPrompt 用 slot.name 作为后端键名，绝不能改 name；
  // litegraph 渲染时优先读 label，所以只写 label 做显示名本地化。
  function localizeNames(node) {
    if (!node) return;
    (node.inputs || []).forEach(function (slot) {
      if (INPUT_LABELS[slot.name]) slot.label = zhPair(INPUT_LABELS[slot.name][0], INPUT_LABELS[slot.name][1]);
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

  function hideWidget(w) {
    setWidgetHidden(w, true);
  }

  // 动态显隐：隐藏时不改控件值与存档序列化（serializeValue 不受影响），
  // 恢复显示时控件原样回来。width/height 按有无图片输入动态切换。
  function setWidgetHidden(w, hidden) {
    if (!w) return;
    w.hidden = !!hidden;
    if (!w.options) w.options = {};
    w.options.hidden = !!hidden;
  }

  function writeWidget(w, value) {
    if (!w) return;
    w.value = value;
    if (typeof w.callback === "function") w.callback(value);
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
      return out;
    };
  }

  function Board(node, app) {
    var self = this;
    this.node = node;
    this.app = app;
    hookGraphScale(app);
    localizeNames(node);
    this.dataWidget = findWidget(node, DATA_WIDGET);
    hideWidget(this.dataWidget);
    // 画布宽高控件按「有无图片输入」动态显隐：有图时尺寸跟图片走、控件无用，
    // 隐藏；断图回落控件值时恢复显示。值始终保留，存档不受影响。
    this.widthWidget = findWidget(node, "width");
    this.heightWidget = findWidget(node, "height");
    this._dimsHidden = false;
    this._liveHasFile = false;
    this._editorMeasured = 0;
    // 模型/总提示词仍作为后端控件存在，但不在节点上显示，统一由 ⚙ 设置面板修改。
    this.modelWidget = findWidget(node, "model");
    this.promptWidget = findWidget(node, "prompt");
    hideWidget(this.modelWidget);
    hideWidget(this.promptWidget);
    // MOSS 角色框编号与 Ideogram 风格四项：同样是后端控件 + ⚙ 面板编辑。
    this.characterWidget = findWidget(node, "character_boxes");
    this.backgroundDescWidget = findWidget(node, "background_desc");
    this.aestheticsWidget = findWidget(node, "aesthetics");
    this.lightingWidget = findWidget(node, "lighting");
    this.mediumWidget = findWidget(node, "medium");
    hideWidget(this.characterWidget);
    hideWidget(this.backgroundDescWidget);
    hideWidget(this.aestheticsWidget);
    hideWidget(this.lightingWidget);
    hideWidget(this.mediumWidget);
    this._readSettings();
    this.boxes = this._read();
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
    // 滚轮缩放的 rAF 节流：同一帧内多次 wheel 只累积目标值、排程一次应用，
    // 避免每格滚动都触发 refresh() 重建背景降采样缓存与整画布重绘。
    this._zoomPending = null;  // 待应用的目标缩放值（null 表示无待办）
    this._zoomRafId = null;    // rAF 句柄；非 null 表示已排程下一帧统一应用

    this.canvas = document.createElement("canvas");
    this.canvas.tabIndex = 0;
    this.canvas.style.cssText = "display:block;touch-action:none;cursor:crosshair;outline:none;";
    // 竖版/窄图时画板宽度小于节点宽度，DOM widget 默认靠左、右侧留大块空白，
    // 图片看起来偏在一边。包一层 flex 容器让画板在节点内水平居中；
    // 不同前端版本对 DOM widget 的定位方式不同，单靠 canvas 自身 margin auto 不可靠。
    this.canvasWrap = document.createElement("div");
    this.canvasWrap.style.cssText = "display:flex;justify-content:center;width:100%;";
    this.canvasWrap.appendChild(this.canvas);
    this.ctx = this.canvas.getContext("2d");

    this.controls = document.createElement("div");
    this.controls.style.cssText =
      "display:flex;flex-direction:column;gap:5px;width:100%;box-sizing:border-box;" +
      "padding:4px 0;font:11px sans-serif;color:#c8dddd;";

    this._buildControls();

    this.canvasWidget = node.addDOMWidget("qg_board_canvas", "QGBoardCanvas", this.canvasWrap, {
      serialize: false, hideOnZoom: false,
      // canvas.height 是物理缓冲（逻辑*渲染缩放），节点布局高度要按逻辑像素算
      getHeight: function () { return Math.round(self.canvas.height / (self._rs || self._dpr || 1)) + 8; },
      getMinHeight: function () { return Math.round(self.canvas.height / (self._rs || self._dpr || 1)) + 8; },
      getMaxHeight: function () { return Math.round(self.canvas.height / (self._rs || self._dpr || 1)) + 8; }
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
    // 加载旧工作流时若已连着图片，初始就要隐藏宽高控件；编辑卡片同理按框数收起。
    this._syncWidgetVisibility();
    // 首帧 DOM 尚未完成布局，等下一帧再按真实内容收紧节点高度。
    var self3 = this;
    if (typeof requestAnimationFrame === "function") {
      requestAnimationFrame(function () { if (self3.node) self3._fitNodeHeight(); });
    }
  }

  // 从 node.properties 读回三项视图偏好。构造函数与工作流恢复（onConfigure）
  // 都要调用：litegraph 加载工作流时先建节点（properties 空）再 configure 恢复
  // properties，因此构造函数里读到的只是默认值，必须在 onConfigure 再读一次。
  // 只改内部状态；UI 高亮/重绘由调用方按需触发，避免构造期就触碰尚未创建的控件。
  Board.prototype._readViewPrefs = function () {
    var node = this.node;
    this.gridOn = node.properties && typeof node.properties.qg_grid === "boolean"
      ? node.properties.qg_grid : false;
    var storedGrid = (node.properties && node.properties.qg_grid_size) || "自动";
    this.gridSize = isAutoGrid(storedGrid) ? "自动" : storedGrid;
    // 视图缩放：滚轮在画板上缩放画板内容（0.5~4 倍），持久化到 properties。
    // 缩放只作用于画板内的图像和框，节点尺寸恒定——不再撑宽节点，也无需冻结画板基准。
    this.viewZoom = (node.properties && typeof node.properties.qg_zoom === "number")
      ? clamp(node.properties.qg_zoom, 0.5, 4) : 1;
  };

  // 控件区高度：底部不再包含编辑卡（它常驻双击弹窗），基础值恒定扣除卡片高度
  // （弹窗打开过一次后有实测缓存；从未打开过用估算值）。
  // 底部模型专属输入行按当前模型显隐，可见行高度额外计入，避免切换模型后节点高度不匹配。
  Board.prototype._controlsHeight = function () {
    var extra = 0;
    if (this.model === "Ideogram 4.6") extra = 4 * MODEL_INPUT_ROW_H + 6;
    else if (this.model === "MOSS Image") extra = MODEL_INPUT_ROW_H + 6;
    return Math.max(60, CONTROL_H - (this._editorMeasured || EDITOR_FALLBACK_H) + extra);
  };

  // 收敛式节点尺寸校正：保证画板有足够宽度，并把高度收紧到各 widget 实际所需。
  // 两步都在同一个函数里、且各带容差，调用多次只会收敛到同一结果，不会来回抖动。
  Board.prototype._fitNodeHeight = function () {
    var n = this.node;
    if (!n || typeof n.computeSize !== "function" || typeof n.setSize !== "function") return;
    try {
      var curW = (n.size && n.size[0]) || 0;
      var w = curW;
      // 1) 宽度下限：旧工作流保存的窄尺寸会让画板局促，撑到最小绘制宽度。
      if (curW < NODE_MIN_W) w = NODE_MIN_W;
      if (w !== curW) {
        n.setSize([w, (n.size && n.size[1]) || 0]);
        // 宽度变了，画板像素尺寸要重算，否则下面的 computeSize 读到旧高度。
        this.refresh();
      }
      // 2) 高度收紧：computeSize 现在读到的是准确宽度下的 canvas 高度 + 固定控件高。
      var size = n.computeSize();
      if (!size || !isFinite(size[1])) return;
      var curH = (n.size && n.size[1]) || 0;
      if (Math.abs(curH - size[1]) > 2) {
        n.setSize([(n.size && n.size[0]) || w, size[1]]);
      }
    } catch (e) { /* 某些前端版本差异，忽略 */ }
  };

  Board.prototype._dims = function () {
    // 有背景图时画布跟随图片真实尺寸，与预览/像素框/遮罩一致；无图时才用宽高控件。
    // 接线即显示：运行前先用实时加载到的图片尺寸；运行后 note.size 与之相同。
    if (this.autoSize && this.autoSize.length >= 2) {
      return {
        w: clamp(Math.round(num(this.autoSize[0], 1024)), 64, 16384),
        h: clamp(Math.round(num(this.autoSize[1], 1024)), 64, 16384)
      };
    }
    var note = this.lastNote;
    if (note && Array.isArray(note.picture) && Array.isArray(note.size) && note.size.length >= 2) {
      return {
        w: clamp(Math.round(num(note.size[0], 1024)), 64, 16384),
        h: clamp(Math.round(num(note.size[1], 1024)), 64, 16384)
      };
    }
    var w = findWidget(this.node, "width");
    var h = findWidget(this.node, "height");
    return {
      w: clamp(Math.round(num(w && w.value, 1024)), 64, 16384),
      h: clamp(Math.round(num(h && h.value, 1024)), 64, 16384)
    };
  };

  // 画板最大绘制边长：跟随节点当前宽度（留出内边距），不设上限——
  // 节点拉多大画板就多大，内容长边始终缩放到画板内。仅保留 180px 下限，
  // 防止节点被拖到极窄时画板缩成不可用的一小条。
  // 缩放只放大画板内容，不改变 canvas 尺寸，因此画板基准始终只由节点宽度决定。
  Board.prototype._boardMax = function () {
    var nw = (this.node && this.node.size && this.node.size[0]) || 320;
    return Math.max(180, nw - 26);
  };

  // 画板视口尺寸：由画布宽/高控件的比例决定，缩放到节点宽度内；不再由图片尺寸决定。
  // 默认 1024×1024 时是边长 = 节点宽-内边距 的正方形；接上 780×320 这类扁图时，
  // 画板保持自身形状，图片缩进画板里，节点高度不再随图片长宽比伸缩。
  Board.prototype._frame = function () {
    var w = findWidget(this.node, "width");
    var h = findWidget(this.node, "height");
    var fw = clamp(Math.round(num(w && w.value, 1024)), 64, 16384);
    var fh = clamp(Math.round(num(h && h.value, 1024)), 64, 16384);
    var m = this._boardMax();
    var s = Math.min(m / fw, m / fh);
    return { w: Math.max(1, fw * s), h: Math.max(1, fh * s), fw: fw, fh: fh };
  };

  // 逻辑画布（图片真实尺寸，或宽/高控件）缩放到画板内：长边贴住画板、短边按比例，居中。
  Board.prototype._fitScale = function () {
    var d = this._dims(), f = this._frame();
    return Math.min(f.w / d.w, f.h / d.h);
  };

  // 视图缩放系数：逻辑像素 -> 画板像素（含滚轮缩放）。框的 0-1 坐标不变，
  // 缩放只影响显示：放大后同一逻辑位置对应更多画板像素。
  Board.prototype._vs = function () {
    return this._fitScale() * (this.viewZoom || 1);
  };

  // 逻辑画布在画板里的显示矩形（居中）：背景图、框、网格、指针换算共用同一套坐标。
  Board.prototype._contentRect = function () {
    var d = this._dims(), f = this._frame();
    var s = this._vs();
    var w = d.w * s, h = d.h * s;
    return { x: (f.w - w) / 2, y: (f.h - h) / 2, w: w, h: h, s: s, f: f, d: d };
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

  Board.prototype._write = function () {
    if (!this.dataWidget) return;
    this.dataWidget.value = JSON.stringify({ v: 1, boxes: this.boxes });
    if (typeof this.dataWidget.callback === "function") {
      this.dataWidget.callback(this.dataWidget.value);
    }
    if (this.node.setDirtyCanvas) this.node.setDirtyCanvas(true, true);
  };

  // 是否存在图片输入源：实时连线（sig 已抓到上游文件）、实时图已加载、
  // 或后端执行过一次回传了 picture 尺寸。三者任一成立，画布尺寸都由图片决定。
  Board.prototype._hasImageSource = function () {
    if (this._liveHasFile || this.autoSize) return true;
    var note = this.lastNote;
    if (note && Array.isArray(note.picture) && note.picture.length >= 2 &&
        num(note.picture[0], 0) > 0 && num(note.picture[1], 0) > 0) return true;
    return false;
  };

  // 宽高控件动态显隐：状态变化才切换，切换后立即收紧节点高度。
  Board.prototype._syncWidgetVisibility = function () {
    var has = this._hasImageSource();
    if (has === this._dimsHidden) return;
    this._dimsHidden = has;
    setWidgetHidden(this.widthWidget, has);
    setWidgetHidden(this.heightWidget, has);
    if (typeof this._fitNodeHeight === "function") this._fitNodeHeight();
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

  // 从隐藏控件读回模型/提示词；工作流恢复时也要重新读一次。
  Board.prototype._readSettings = function () {
    var savedModel = this.modelWidget && this.modelWidget.value;
    this.model = MODEL_CHOICES.indexOf(savedModel) >= 0 ? savedModel : DEFAULT_MODEL;
    this.promptText = this.promptWidget && typeof this.promptWidget.value === "string"
      ? this.promptWidget.value : "";
    var self = this;
    this.modelInputs = {};
    [["character_boxes", "characterWidget"], ["background_desc", "backgroundDescWidget"],
     ["aesthetics", "aestheticsWidget"], ["lighting", "lightingWidget"],
     ["medium", "mediumWidget"]].forEach(function (pair) {
      var w = self[pair[1]];
      self.modelInputs[pair[0]] = (w && typeof w.value === "string") ? w.value : "";
    });
    this._syncSettingsPanel();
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

    this.sizeEl = document.createElement("span");
    this.sizeEl.style.cssText = "color:#8ba3a1;font:11px ui-monospace,monospace;text-align:center;flex:1;min-width:60px;";
    bar.appendChild(this.sizeEl);

    // 视图缩放按钮：显示当前百分比，点击复位 100%（滚轮在画板上缩放）
    this.zoomBtn = styleBtn(document.createElement("button"), "100%",
      zhPair("Zoom the board view: hover the board and scroll the wheel to zoom, click to reset to 100%",
        "画板视图缩放：鼠标悬停画板滚动滚轮缩放，点击复位 100%"), function () {
        self.setViewZoom(1);
      });
    bar.appendChild(this.zoomBtn);
    this._syncZoomUi();

    bar.appendChild(styleBtn(document.createElement("button"), zhPair("Clear", "清除"),
      zhPair("Remove all boxes", "清空所有框"), function () {
        self.boxes = []; self.selected = -1;
        self._write(); self._refreshControls(); self.draw();
      }));

    this.gearBtn = styleBtn(document.createElement("button"), "⚙",
      zhPair("Board settings: target model / grid", "画板设置：目标模型 / 网格"), function () {
        self._openSettings();
      });
    bar.appendChild(this.gearBtn);
    this.controls.appendChild(bar);
    this._syncGridBtn();

    // 模型专属输入放在节点底部：MOSS 的角色框编号 / Ideogram 的风格四项，
    // 按当前模型显隐（在 _syncSettingsPanel 中统一处理）。
    this._buildModelInputs();

    // 集中编辑区（样式对齐参考布局框编辑面板：标签嵌在输入框里、颜色与旋转同一行、
    // × 形删除按钮；弹窗标题栏保留在外层）
    var editor = document.createElement("div");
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
      self._write(); self.draw();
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
      self._write(); self.draw();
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
    this.status.style.cssText = "color:#6f8886;font:11px/1.35 sans-serif;min-height:15px;";
    this.controls.appendChild(this.status);

    this._buildSettingsPanel();
    this._buildEditDialog();
    this._syncModelInputs();
  };

  // 节点底部的模型专属输入行：值写进隐藏控件随工作流保存，按当前模型显隐。
  Board.prototype._buildModelInputs = function () {
    var self = this;
    var box = document.createElement("div");
    box.style.cssText =
      "display:flex;flex-direction:column;gap:4px;width:100%;box-sizing:border-box;" +
      "border-top:1px solid #2a3437;padding-top:5px;";

    var defs = [
      ["character_boxes", zhPair("Character boxes", "角色框编号"),
       zhPair("Mark which boxes are characters; the rest are objects. Use the box numbers on the board, e.g. 1, 3; leave empty to treat all as objects.",
         "把第几个框标为角色，其余按物体；填画板上的框编号，如 1, 3，留空全部按物体")],
      ["background_desc", zhPair("Background", "背景描述"),
       zhPair("Describe the background / environment, e.g. a quiet morning street", "画面背景/环境的描述，如 a quiet morning street")],
      ["aesthetics", zhPair("Aesthetics", "美学"),
       zhPair("Aesthetic keywords, e.g. moody, cinematic, desaturated", "美学关键词，如 moody, cinematic, desaturated")],
      ["lighting", zhPair("Lighting", "光照"),
       zhPair("Lighting description, e.g. golden hour, rim light", "光照描述，如 golden hour, rim light")],
      ["medium", zhPair("Medium", "媒介"),
       zhPair("Medium type, e.g. photograph / illustration / 3d_render", "媒介类型，如 photograph / illustration / 3d_render")]
    ];
    var widgets = {
      character_boxes: "characterWidget", background_desc: "backgroundDescWidget",
      aesthetics: "aestheticsWidget", lighting: "lightingWidget", medium: "mediumWidget"
    };
    this.modelInputRows = {};
    this.modelInputFields = {};
    defs.forEach(function (def) {
      var key = def[0];
      var row = document.createElement("div");
      row.style.cssText = "display:none;align-items:center;gap:6px;";
      row.style.display = "none"; // mock 不解析 cssText，显式设置
      var label = document.createElement("span");
      label.textContent = def[1];
      label.title = def[2];
      label.style.cssText = "flex:none;width:60px;color:#8ba3a1;";
      row.appendChild(label);
      var input = document.createElement("input");
      input.type = "text";
      input.title = def[2];
      input.placeholder = def[2];
      input.value = self.modelInputs[key] || "";
      input.style.cssText =
        "flex:1;min-width:0;height:22px;box-sizing:border-box;background:#0b0f10;" +
        "color:#d8ecea;border:1px solid #2a3437;border-radius:6px;font:12px sans-serif;padding:0 6px;";
      input.addEventListener("pointerdown", function (e) { e.stopPropagation(); });
      input.addEventListener("input", function () {
        writeWidget(self[widgets[key]], input.value);
      });
      row.appendChild(input);
      box.appendChild(row);
      self.modelInputRows[key] = row;
      self.modelInputFields[key] = input;
    });
    this.modelInputsBox = box;
    this.controls.appendChild(box);
  };

  // 按当前模型显隐底部输入行；显示时用 saved 值回填（工作流恢复后一致）。
  Board.prototype._syncModelInputs = function () {
    var self = this;
    var rows = this.modelInputRows || {};
    Object.keys(rows).forEach(function (key) {
      var show = (key === "character_boxes" && self.model === "MOSS Image") ||
        (key !== "character_boxes" && self.model === "Ideogram 4.6");
      rows[key].style.display = show ? "flex" : "none";
      if (show && self.modelInputFields[key] &&
          self.modelInputs[key] !== undefined &&
          self.modelInputFields[key].value !== self.modelInputs[key]) {
        self.modelInputFields[key].value = self.modelInputs[key];
      }
    });
  };

  // ⚙ 弹出的设置面板：模型/网格在这里改，节点上不再显示下拉框。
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

    var modelLabel = document.createElement("div");
    modelLabel.textContent = zhPair("Target model", "目标模型");
    modelLabel.style.cssText = "color:#8ba3a1;margin-bottom:5px;";
    panel.appendChild(modelLabel);

    var modelRow = document.createElement("div");
    modelRow.style.cssText = "display:flex;flex-wrap:wrap;gap:4px;margin-bottom:9px;";
    this.modelButtons = [];
    MODEL_CHOICES.forEach(function (name) {
      var btn = styleBtn(document.createElement("button"), name,
        zhPair("Generate the main prompt in " + name + " format", "用 " + name + " 格式生成主提示词"),
        function () { self._setModel(name); });
      btn._qgModel = name;
      modelRow.appendChild(btn);
      self.modelButtons.push(btn);
    });
    panel.appendChild(modelRow);

    // 模型专属输入已移到节点底部（见 _buildModelInputs），⚙ 面板只留模型选择和网格。

    // 总提示词不再在界面出现：结构化模型由后端从画框描述自动合成整体描述。
    // promptWidget 仍隐藏保留，仅用于读取/兼容老工作流里已保存的值。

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

    var hint = document.createElement("div");
    hint.textContent = zhPair(
      "The overall description is composed from the box descriptions; settings only affect the generated prompt and never change boxes already drawn.",
      "整体描述会自动从各框的描述合成；设置只影响生成结果，不会改变已画的框。");
    hint.style.cssText = "color:#6f8886;font-size:11px;margin-top:9px;line-height:1.35;";
    panel.appendChild(hint);

    if (document.body && document.body.appendChild) document.body.appendChild(panel);
    this.settingsPanel = panel;
    this._syncSettingsPanel();
  };

  Board.prototype._syncSettingsPanel = function () {
    if (!this.settingsPanel) return;
    var self = this;
    (this.modelButtons || []).forEach(function (btn) {
      var on = btn._qgModel === self.model;
      btn.style.borderColor = on ? "rgba(0,180,170,.65)" : "#2a3437";
      btn.style.color = on ? "#7fe9e2" : "#8ba3a1";
      btn.style.background = on ? "#1c2a2a" : "#0f1516";
    });
    (this.gridButtons || []).forEach(function (btn) {
      var on = btn._qgGrid === self.gridSize ||
        (isAutoGrid(btn._qgGrid) && isAutoGrid(self.gridSize));
      btn.style.borderColor = on ? "#22c1b0" : "#334143";
      btn.style.color = on ? "#04201d" : "#a8bdbb";
      btn.style.background = on ? "#22c1b0" : "#151c1d";
    });
    // 底部模型专属输入行按当前模型显隐。
    this._syncModelInputs();
  };

  Board.prototype._setModel = function (name) {
    if (MODEL_CHOICES.indexOf(name) < 0) return;
    this.model = name;
    writeWidget(this.modelWidget, name);
    this._syncSettingsPanel();
    // 底部输入行数量随模型变化，节点高度需同步收紧/撑开
    this._fitNodeHeight();
    if (this.node.setDirtyCanvas) this.node.setDirtyCanvas(true, true);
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
    // 弹窗可见后实测编辑卡高度缓存，供 _controlsHeight 精确扣减。
    var eh = this.editor ? this.editor.offsetHeight : 0;
    if (eh > 0) this._editorMeasured = eh;
    if (typeof this._fitNodeHeight === "function") this._fitNodeHeight();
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
    if (!this.gridBtn) return;
    this.gridBtn.style.borderColor = this.gridOn ? "rgba(0,180,170,.55)" : "#2a3437";
    this.gridBtn.style.color = this.gridOn ? "#7fe9e2" : "#8ba3a1";
  };

  Board.prototype._refreshControls = function () {
    // 标题始终跟随当前选中的框（含框号、类型）；弹窗开着且框被删光则关闭。
    var selOk = this.selected >= 0 && this.selected < this.boxes.length;
    if (selOk) this._setDialogTitle(this.selected);
    if (this.editDialog && this.editDialog.style.display === "block" && !selOk) {
      this._closeEditDialog();
    }
    // 无框时整个编辑卡片没有可编辑对象，整块收起；画出第一个框后重新出现。
    // 收起前先实测一次卡片高度，供 _controlsHeight 在隐藏状态下扣减。
    if (this.editor) {
      var hasBox = this.boxes.length > 0;
      var showing = this.editor.style.display !== "none";
      if (hasBox !== showing) {
        if (!hasBox && showing) {
          var eh = this.editor.offsetHeight;
          if (eh > 0) this._editorMeasured = eh;
        }
        this.editor.style.display = hasBox ? "flex" : "none";
        if (typeof this._fitNodeHeight === "function") this._fitNodeHeight();
      }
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
    this.status.textContent = hasSel
      ? zhPair("Drag inside to move · drag edges/corners to resize · drag the top dot to rotate · Shift snaps to 5° · double-click to edit · Delete removes",
        "拖内部移动 · 拖边/角缩放 · 拖顶部圆点旋转 · Shift 每次 5° · 双击框编辑内容 · Delete 删除")
      : zhPair("Drag on empty space to draw an object box; right-drag to draw a text box; double-click a box to edit it",
        "空白处拖拽画物体框；右键拖拽画文字框；画好后双击框编辑内容");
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

  // 按可用宽度折行（支持中文逐字与英文按空格断词，保留显式换行）。
  Board.prototype._wrapText = function (ctx, text, maxWidth) {
    var lines = [];
    String(text).split("\n").forEach(function (para) {
      var line = "", space = "";
      for (var i = 0; i < para.length; i++) {
        var ch = para.charAt(i);
        if (ch === " ") {
          // 空格先暂存，只有后续字符放得下才写入，避免行首空格
          if (line && ctx.measureText(line + " ").width <= maxWidth) space = " ";
          continue;
        }
        var next = line + space + ch;
        if (line && ctx.measureText(next).width > maxWidth) {
          lines.push(line);
          line = ch; space = "";
        } else {
          line = next; space = "";
        }
      }
      lines.push(line);
    });
    return lines;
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
    // 命中区按屏幕像素恒定：画板滚轮缩放只改内容坐标，不改画布本身的像素比例，
    // 所以这里不能用 1/viewZoom 去缩小命中半径（那会让放大后点不中手柄）。
    var u = 1;
    var H = HANDLE * u, G = KNOB_GAP * u, DEL2 = 64 * u * u;
    for (var i = this.boxes.length - 1; i >= 0; i--) {
      var b = this.boxes[i];
      var g = this._boxGeom(b);
      var lp = this._localPoint(p, g);
      if (Math.abs(lp.x) <= H && lp.y <= -g.hh - G + H && lp.y >= -g.hh - G - H) {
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
        // 画板坐标 -> 逻辑画布坐标要先减去内容矩形的居中偏移（画板固定后可能有留边）。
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
    // 滚轮缩放视图：只在画板上生效，阻止冒泡避免连带缩放整个 ComfyUI 画布。
    // rAF 节流：同一帧内连续滚动只累积到 _zoomPending，排程一次 setViewZoom，
    // 避免每格都 refresh() 重建背景多级降采样缓存（快速连滚时的主要开销）。
    var applyWheelZoom = function (e) {
      e.preventDefault();
      e.stopPropagation();
      if (typeof e.stopImmediatePropagation === "function") e.stopImmediatePropagation();
      var factor = e.deltaY < 0 ? 1.1 : 1 / 1.1;
      // 基准取当前已应用值；若上一格尚未 flush 则在其上继续累积，保持连滚方向一致。
      var base = (self._zoomPending != null) ? self._zoomPending : (self.viewZoom || 1);
      self._zoomPending = clamp(base * factor, 0.5, 4);
      if (self._zoomRafId != null) return;  // 本帧已排程，等 rAF 统一应用
      self._zoomRafId = (typeof requestAnimationFrame === "function")
        ? requestAnimationFrame(function () { self._applyPendingZoom(); })
        : null;
      if (self._zoomRafId == null) self._applyPendingZoom();  // 无 rAF 环境降级：立即应用
    };
    // Nodes 2.0（Vue）会把画板上的滚轮改道给图画布，画布自身的冒泡监听收不到；
    // 所以再挂一个 window 捕获阶段的监听，只在事件目标确实是本画板时接管。
    this._onWheel = function (e) {
      if (e.target !== self.canvas &&
          !(self.canvas && self.canvas.contains && self.canvas.contains(e.target))) return;
      applyWheelZoom(e);
    };
    window.addEventListener("wheel", this._onWheel, { capture: true, passive: false });
    // 画布自身也保留监听：真实页面里上面已截断不会重复触发，测试/无 window 环境走这条。
    this.canvas.addEventListener("wheel", function (e) { applyWheelZoom(e); }, { passive: false });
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
    try {
      var ds = this.app && this.app.canvas && this.app.canvas.ds;
      var s = ds && typeof ds.scale === "number" ? ds.scale : 1;
      if (!isFinite(s) || s <= 0) return 1;
      return Math.max(1, Math.min(4, s));
    } catch (e) { return 1; }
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
  // 避免连续滚轮缩放主画布时每帧重建背景降采样缓存。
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
  Board.prototype.refresh = function () {
    var d = this._dims();
    var f = this._frame();
    this._sizeKey = d.w + "x" + d.h + "x" + Math.round(f.w) + "x" + Math.round(f.h);
    // 高 DPI：背景缓冲按物理分辨率建（上限 2x），绘制与指针坐标统一用逻辑像素。
    // 否则 Windows 125%/150% 显示缩放下 canvas 被浏览器拉伸，文字和线条发虚。
    var dpr = Math.max(1, Math.min(2, (typeof window !== "undefined" && window.devicePixelRatio) || 1));
    this._dpr = dpr;
    // 滚轮缩放只放大画板内的图片/框（见 draw 与 _vs），画板本身的视口不变。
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
    var zoomTxt = Math.abs((this.viewZoom || 1) - 1) > 0.009
      ? " · " + Math.round((this.viewZoom || 1) * 100) + "%" : "";
    this.sizeEl.textContent = d.w + " × " + d.h
      + (this.bgImage ? zhPair(" · Background", " · 背景图") : zhPair(" · Empty canvas", " · 空白画布"))
      + zoomTxt;
    if (this.node.setDirtyCanvas) this.node.setDirtyCanvas(true, true);
    this.draw();
  };

  // rAF 回调：把同一帧内累积的滚轮缩放一次性应用，随后清空待办状态。
  Board.prototype._applyPendingZoom = function () {
    this._zoomRafId = null;
    var z = this._zoomPending;
    this._zoomPending = null;
    if (z == null) return;
    this.setViewZoom(z);
  };

  // 滚轮缩放画板内容：0.5~4 倍，持久化。只放大画板内的图像与框，
  // 节点尺寸恒定——不撑宽节点、不冻结基准，缩放仅影响绘制（见 draw 的 vz）。
  Board.prototype.setViewZoom = function (z) {
    // 直接调用（按钮复位/测试/工作流恢复）作废尚未 flush 的滚轮排程，
    // 否则下一帧的待应用值会覆盖本次设定，残留句柄也会让后续滚轮误判为已排程。
    this._zoomPending = null;
    if (this._zoomRafId != null && typeof cancelAnimationFrame === "function") {
      cancelAnimationFrame(this._zoomRafId);
    }
    this._zoomRafId = null;
    var nz = clamp(Math.round(z * 100) / 100, 0.5, 4);
    if (Math.abs(nz - (this.viewZoom || 1)) < 0.009) return;
    this.viewZoom = nz;
    this.node.properties = this.node.properties || {};
    this.node.properties.qg_zoom = nz;
    this.refresh();
    this._syncZoomUi();
  };

  Board.prototype._syncZoomUi = function () {
    if (!this.zoomBtn) return;
    var z = this.viewZoom || 1;
    this.zoomBtn.textContent = Math.round(z * 100) + "%";
    this.zoomBtn.style.color = Math.abs(z - 1) > 0.009 ? "#22c1b0" : "#a8bdbb";
    this.zoomBtn.style.borderColor = Math.abs(z - 1) > 0.009 ? "#22c1b0" : "#334143";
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
    this._liveHasFile = !!file;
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
      this._syncWidgetVisibility();
      return;
    }
    // 连线即有图源：画布尺寸将跟图片走，宽高控件随之隐藏（不等图片加载完成）。
    this._syncWidgetVisibility();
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
    // 执行回执带了 picture 尺寸也算有图源（断线但已执行过的工作流）。
    this._syncWidgetVisibility();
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
    c.fillStyle = "rgba(205,225,225,.32)";
    var i0 = Math.max(0, Math.ceil(-ox / sx));
    var i1 = Math.floor((cw - ox) / sx);
    var j0 = Math.max(0, Math.ceil(-oy / sy));
    var j1 = Math.floor((ch - oy) / sy);
    for (var i = i0; i <= i1; i++) {
      var x = ox + i * sx;
      for (var j = j0; j <= j1; j++) {
        var y = oy + j * sy;
        if (x >= 0 && x <= W && y >= 0 && y <= H) c.fillRect(x, y, 1.4, 1.4);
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

  Board.prototype.draw = function () {
    var ctx = this.ctx;
    var rs = this._rs || this._dpr || 1;
    // 逻辑尺寸 = 物理缓冲 / 渲染缩放；测试或外部直接改 canvas.width 时也自然成立
    var W = this.canvas.width / rs, H = this.canvas.height / rs;
    if (!ctx || W < 1 || H < 1) return;
    ctx.setTransform(rs, 0, 0, rs, 0, 0);
    ctx.clearRect(0, 0, W, H);

    // 画板视口 (W×H) 固定；逻辑画布（图片尺寸或画布宽高）按长边缩放到画板内并居中，
    // 滚轮缩放围绕画板中心放大/缩小内容。背景、网格、框全部走同一个 _contentRect()，
    // 留边区域保持画板底色。只缩放内容，不改变 canvas 尺寸与节点尺寸。
    var rect = this._contentRect();
    ctx.fillStyle = "#1a1f20";
    ctx.fillRect(0, 0, W, H);
    if (this.bgImage) {
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";
      // 背景层按放大后的物理分辨率缓存，再经变换缩到内容矩形，净效果 1:1 像素，最锐利
      var bw = rect.w, bh = rect.h;
      try {
        ctx.drawImage(this._bgLayer(this.bgImage, Math.max(1, Math.round(bw * rs)), Math.max(1, Math.round(bh * rs))), rect.x, rect.y, bw, bh);
      }
      catch (e) { try { ctx.drawImage(this.bgImage, rect.x, rect.y, bw, bh); } catch (e2) { /* ignore */ } }
    }

    if (this.gridOn) {
      var g = this._gridStep();
      var gx = g.x * rect.s, gy = g.y * rect.s;
      if (gx >= 4 && gy >= 4) {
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

    var self = this;
    // 标签/手柄/垃圾桶是画布像素单位、不随滚轮缩放变化：滚轮只把图像与框的坐标
    // 放大，画布本身不被 CSS 拉伸，所以固定尺寸即可保证屏幕上看起来始终一样大。
    var u = 1;
    this.boxes.forEach(function (b, i) {
      var geom = self._boxGeom(b);
      var own = b.palette && b.palette.length ? b.palette[0] : "";
      var color = /^#[0-9a-fA-F]{6}$/.test(own) ? own : PALETTE[i % PALETTE.length];
      ctx.save();
      ctx.translate(geom.cx, geom.cy);
      ctx.rotate(geom.a);
      ctx.strokeStyle = color;
      ctx.lineWidth = (i === self.selected ? 2.5 : 1.5) * u;
      ctx.strokeRect(-geom.hw, -geom.hh, geom.hw * 2, geom.hh * 2);
      if (i === self.selected) {
        ctx.globalAlpha = 0.16; ctx.fillStyle = color;
        ctx.fillRect(-geom.hw, -geom.hh, geom.hw * 2, geom.hh * 2);
        ctx.globalAlpha = 1;
        var hs = [[-geom.hw, -geom.hh], [0, -geom.hh], [geom.hw, -geom.hh],
                  [geom.hw, 0], [geom.hw, geom.hh], [0, geom.hh],
                  [-geom.hw, geom.hh], [-geom.hw, 0]];
        ctx.fillStyle = "#f4f8f8";
        hs.forEach(function (h) { ctx.fillRect(h[0] - 2.5 * u, h[1] - 2.5 * u, 5 * u, 5 * u); });
        ctx.strokeStyle = "rgba(244,248,248,.7)"; ctx.lineWidth = u;
        ctx.beginPath(); ctx.moveTo(0, -geom.hh); ctx.lineTo(0, -geom.hh - KNOB_GAP * u); ctx.stroke();
        ctx.beginPath(); ctx.arc(0, -geom.hh - KNOB_GAP * u, (HANDLE - 1) * u, 0, Math.PI * 2);
        ctx.fillStyle = "#5fc9c0"; ctx.fill();
      }
      var label = (i + 1) + " " + (b.type === "text" ? zhPair("Text", "文字") : zhPair("Object", "物体"))
        + (b.angle ? " " + Math.round(b.angle) + "°" : "");
      // 垃圾桶删除按钮：框内右下角，随框旋转；仅鼠标悬停在该框上时显示
      if (i === self._hoverIdx) {
        var spot = self._delSpot(geom, u);
        ctx.beginPath(); ctx.arc(spot.x, spot.y, 7 * u, 0, Math.PI * 2);
        ctx.fillStyle = "rgba(26,31,32,.92)"; ctx.fill();
        ctx.strokeStyle = "#ff9d94"; ctx.lineWidth = 1.2 * u;
        ctx.lineCap = "round"; ctx.lineJoin = "round";
        // 桶盖（横线）+ 提手（小 ∩）+ 梯形桶身 + 两条竖纹
        ctx.beginPath();
        ctx.moveTo(spot.x - 3.2 * u, spot.y - 2.2 * u);
        ctx.lineTo(spot.x + 3.2 * u, spot.y - 2.2 * u);
        ctx.moveTo(spot.x - 1.2 * u, spot.y - 2.2 * u);
        ctx.lineTo(spot.x - 1.2 * u, spot.y - 3.6 * u);
        ctx.lineTo(spot.x + 1.2 * u, spot.y - 3.6 * u);
        ctx.lineTo(spot.x + 1.2 * u, spot.y - 2.2 * u);
        ctx.moveTo(spot.x - 2.6 * u, spot.y - 1.3 * u);
        ctx.lineTo(spot.x - 1.9 * u, spot.y + 3 * u);
        ctx.lineTo(spot.x + 1.9 * u, spot.y + 3 * u);
        ctx.lineTo(spot.x + 2.6 * u, spot.y - 1.3 * u);
        ctx.moveTo(spot.x - 0.9 * u, spot.y - 0.4 * u);
        ctx.lineTo(spot.x - 0.5 * u, spot.y + 2.1 * u);
        ctx.moveTo(spot.x + 0.9 * u, spot.y - 0.4 * u);
        ctx.lineTo(spot.x + 0.5 * u, spot.y + 2.1 * u);
        ctx.stroke();
      }
      ctx.font = "600 " + (11 * u) + "px sans-serif";
      var tw = ctx.measureText(label).width;
      var labelY = -geom.hh;
      ctx.fillStyle = color;
      ctx.fillRect(-geom.hw, labelY - 13 * u, tw + 8 * u, 13 * u);
      ctx.fillStyle = "#04201d";
      ctx.fillText(label, -geom.hw + 4 * u, labelY - 3 * u);

      // 框内显示输入内容：文字框的「图上文字」/物体框的「说明」，
      // 自动折行、白色描边保证在背景图上可读；超出框高的行用省略号收尾。
      var content = self._boxContent(b);
      if (content && geom.hw > 6 * u && geom.hh > 6 * u) {
        var fs = 11 * u, lh = 13 * u;
        var roomW = Math.max(8 * u, geom.hw * 2 - 8 * u);
        var maxLines = Math.max(1, Math.floor((geom.hh * 2 - 6 * u) / lh));
        var lines = self._wrapText(ctx, content, roomW);
        if (lines.length > maxLines) {
          lines = lines.slice(0, maxLines);
          var last = lines[maxLines - 1];
          while (last.length > 1 && ctx.measureText(last + "…").width > roomW) {
            last = last.slice(0, -1);
          }
          lines[maxLines - 1] = last + "…";
        }
        ctx.font = "500 " + fs + "px sans-serif";
        ctx.textBaseline = "top";
        ctx.lineWidth = 2.5 * u;
        ctx.strokeStyle = "rgba(0,0,0,.85)";
        ctx.fillStyle = "#f4f8f8";
        var ty = -geom.hh + 3 * u;
        for (var li = 0; li < lines.length; li++) {
          ctx.strokeText(lines[li], -geom.hw + 4 * u, ty + li * lh);
          ctx.fillText(lines[li], -geom.hw + 4 * u, ty + li * lh);
        }
        ctx.textBaseline = "alphabetic";
      }
      ctx.restore();
    });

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
    // 取消尚未 flush 的滚轮缩放排程，避免节点移除后回调仍触发重绘
    this._zoomPending = null;
    if (this._zoomRafId != null && typeof cancelAnimationFrame === "function") {
      cancelAnimationFrame(this._zoomRafId);
    }
    this._zoomRafId = null;
    if (this._onKey) window.removeEventListener("keydown", this._onKey, true);
    if (this._onWheel) window.removeEventListener("wheel", this._onWheel, true);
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
    if (this.canvasWidget && this.canvasWidget.remove) this.canvasWidget.remove();
    if (this.controlsWidget && this.controlsWidget.remove) this.controlsWidget.remove();
  };

  // ================= 注册 =================

  app.registerExtension({
      name: "QG.LayoutBox",
      async beforeRegisterNodeDef(nodeType, nodeData) {
        if (!nodeData || nodeData.name !== NODE_NAME) return;
        chainCallback(nodeType.prototype, "onNodeCreated", function () {
          // 默认节点约 250px 太窄；撑到能容纳画板的宽度，且和下方控件区对齐。
          try {
            var w = (this.size && this.size[0]) || 0;
            if (w < NODE_MIN_W && this.setSize) this.setSize([NODE_MIN_W, this.size[1]]);
          } catch (e) { /* 某些前端版本无 setSize，忽略 */ }
          if (this._qgBoard) this._qgBoard.destroy();
          this._qgBoard = new Board(this, app);
          // 接线即显示：创建后立刻按已有连线加载上游图片
          var self = this;
          setTimeout(function () {
            if (self._qgBoard) self._qgBoard._syncLiveBg();
          }, 0);
        });
        chainCallback(nodeType.prototype, "onConnectionsChange", function () {
          var board = this._qgBoard;
          if (!board) return;
          // 连线建立/断开后同步实时图片；延后一帧以拿到最新的 link 状态
          setTimeout(function () { if (board) board._syncLiveBg(); }, 0);
        });
        chainCallback(nodeType.prototype, "onConfigure", function () {
          localizeNames(this);
          var board = this._qgBoard;
          if (!board) return;
          board.boxes = board._read();
          board._readSettings();
          // 恢复 properties 里的视图偏好（网格开关/网格大小/缩放）：
          // onNodeCreated 时 properties 还是默认空值，configure 后才有真实值。
          board._readViewPrefs();
          board.selected = -1;
          setTimeout(function () {
            if (!board.canvas) return;
            board._syncGridBtn(); board._syncZoomUi(); board._syncSettingsPanel();
            board.refresh(); board._refreshControls();
            board._syncLiveBg(); board._syncNote();
            board._fitNodeHeight();
          }, 0);
        });
        chainCallback(nodeType.prototype, "onExecuted", function () {
          var board = this._qgBoard;
          if (board) { board._syncLiveBg(); board._syncNote(); }
        });
        chainCallback(nodeType.prototype, "onDrawForeground", function () {
          var board = this._qgBoard;
          if (!board || !board.canvas) return;
          var d = board._dims(), f = board._frame();
          var key = d.w + "x" + d.h + "x" + Math.round(f.w) + "x" + Math.round(f.h);
          if (board._sizeKey !== key) { board._sizeKey = key; board.refresh(); }
          board._syncGraphScale();
          // 连线变化/上游换图都在这里以签名比对的方式即时发现
          board._syncLiveBg();
          if (!board.bgImage && !board.lastNote) board._syncNote();
        });
        chainCallback(nodeType.prototype, "onRemoved", function () {
          if (this._qgBoard) { this._qgBoard.destroy(); this._qgBoard = null; }
        });
      },
  });
})();
