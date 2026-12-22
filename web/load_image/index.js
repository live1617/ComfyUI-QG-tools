// QG 加载图像 —— 选择行 + 大图舞台 + 遮罩编辑器（前端）
//
// 口径照孤海那支「加载图像」：三个输出（图像 / 遮罩 / 文件名），一个开关
// 「保留透明通道」。遮罩不进画面 —— 编辑器保存时另存一份原图副本，后端读的
// 时候把原图的 alpha 换回去，所以 IMAGE 永远是画之前那张图，遮罩只走 MASK。
// 这一版只求功能跑通，面板样式之后再重新设计。
//
// 为什么自己画预览：核心的 Load Image 预览按固定高度画，竖图会缩成一条；而这个
// 节点最常被问的就是「我选的到底是哪张、多大」。所以把原生 `image` 控件藏掉，
// 换成带悬浮预览的选择器（shared/media_picker），下面一行写宽 × 高。
//
// 原生 `upload` 按钮不要，我们这行里有一个；核心的 $$canvas-image-preview 必须
// 抑制，否则会和我们这张图重复（widget_visibility.suppressCoreImagePreview）。
//
// 遮罩编辑器模块是**动态加载**的：静态 import 一旦失败（文件没同步、缓存串对不
// 上），整份扩展都不会注册，节点会连面板和上传按钮一起消失 —— 现在它自己挂自己
// 倒，面板照旧在，只是「编辑遮罩」按钮灰着。
//
// 舞台高度由图片比例定死（90~420），面板高度因此是常数：Vue 的外壳和 size 不会
// 互相追，经典模式用 computeSize 把节点拉齐。拖节点下边缘不会让图变大 —— 改宽
// 度才会。

import { app } from "/scripts/app.js";
import { api } from "/scripts/api.js";
import { BRAND, chainCallback, keepDomWidgetWidthAuto, notifyQgChange, showToast } from "../shared/index.mjs?v=202612221745";
import { createMediaPicker } from "../shared/media_picker.mjs?v=202612221745";
import { fillNodeHeight } from "../shared/panel_layout.mjs?v=202612221745";
import { heightFor, sizeFor } from "../shared/node_width.mjs?v=202612221745";
import { fitNodeToPanelHeight, unwatchVueShell, watchVueShell } from "../shared/vue_panel_fit.mjs?v=202612221745";
import { commitWidgetValue } from "../shared/widget_card_math.mjs?v=202612221745";
import { vueNodesEnabled } from "../shared/vue_mode.mjs?v=202612221745";
import { hideInputsInDef, hideWidget, suppressCoreImagePreview } from "../shared/widget_visibility.mjs?v=202612221745";
import { zh, zhPair } from "../shared/zh.mjs?v=202612221745";

const NODE_CLASS = "QG_LoadImage";
const CSS_ID = "qgtools-load-image-css";
const PANEL_WIDGET = "qg_load_panel";

// 输出只有两个。存档里多出来的槽（彩色叠加 / 宽 / 高 / 帧数 / 文件名）在
// beforeConfigureGraph 里截掉，连带着把从那些槽引出的线一起丢掉 —— 后端已经
// 不返回它们了，留着只会是一组牵不出值的悬空槽。
const KEPT_OUTPUTS = 2;
const LEGACY_OUTPUT_NAMES = new Set(["OVERLAY", "WIDTH", "HEIGHT", "FRAMES", "NAME", "STRING"]);

const ROW_H = 26;
const GAP = 7;
const PAD = 8;
const META_H = 21;
const BORDER_H = 2;  // 面板自己那圈 1px 边框，上下各一
// 宽度 / 最小宽 / 默认高全部取自 shared/node_width.mjs 的尺寸表。
// 表里填了 `h` 就听表的；没填按 1.5（2:3）比例由宽度算。
const MIN_WIDTH = sizeFor("QG_LoadImage").minW;
const DEFAULT_WIDTH = sizeFor("QG_LoadImage").w;
const DEFAULT_HEIGHT = heightFor("QG_LoadImage") ?? Math.round(DEFAULT_WIDTH * 1.5);
// 舞台高度是常数：节点多大由用户拖，不由图片决定。选一张 2560 x 3413 的竖图
// 不该把节点撑成一根细高条 —— 图片在框里等比缩到装得下（object-fit: contain），
// 不裁切、也不回头改节点尺寸。
const STAGE_H = 200;
const FONT = `-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif`;

// 遮罩编辑器：动态加载，见文件头。预热一次，点按钮时通常已经就绪。
let maskEditor = null;
function loadMaskEditor() {
  if (maskEditor) return Promise.resolve(maskEditor);
  return import("../shared/mask_editor.mjs?v=202612221745").then(
    (module) => (maskEditor = module),
    (error) => {
      console.error("[QG-tools] mask editor failed to load", error);
      return null;
    },
  );
}
void loadMaskEditor();

function ensureCss() {
  if (document.getElementById(CSS_ID)) return;
  const style = document.createElement("style");
  style.id = CSS_ID;
  style.textContent = `
.qgtools-load-panel{position:relative;box-sizing:border-box;display:flex;flex-direction:column;gap:${GAP}px;width:100%;height:100%;padding:${PAD}px;border:1px solid rgba(0,180,170,.22);border-radius:8px;background:rgba(0,0,0,.28);font:12px/1.3 ${FONT};color:#c8dddd;overflow:hidden}
.qgtools-load-row{display:flex;align-items:center;gap:6px;height:${ROW_H}px;flex:none;min-width:0}
/* 类选择器的 display:flex 会压过 UA 的 [hidden]，整行隐藏要显式写死。 */
.qgtools-load-row[hidden]{display:none}
.qgtools-load-row>.qgtools-card-select,.qgtools-load-row>.qgtools-media-pick{flex:1 1 0;min-width:0}
.qgtools-load-upload{flex:none;height:${ROW_H}px;display:flex;align-items:center;padding:0 10px;box-sizing:border-box;border:1px solid #2a3437;border-radius:6px;background:#16201f;color:#d8ecea;font:600 11px/1 ${FONT};cursor:pointer;white-space:nowrap}
.qgtools-load-upload:hover{border-color:${BRAND};color:#fff}
.qgtools-load-upload[aria-busy="true"]{opacity:.6;pointer-events:none}
.qgtools-load-upload input{display:none}
.qgtools-load-refresh{flex:none;height:${ROW_H}px;display:flex;align-items:center;gap:4px;padding:0 9px;box-sizing:border-box;border:1px solid #2a3437;border-radius:6px;background:#12191b;color:#a9c7c4;font:600 11px/1 ${FONT};cursor:pointer;white-space:nowrap}
.qgtools-load-refresh:hover{border-color:${BRAND};color:#fff}
.qgtools-load-refresh[aria-busy="true"]{opacity:.6;pointer-events:none}
.qgtools-load-refresh .qgload-refresh-icon{font-size:13px;line-height:1}
.qgtools-load-chip{flex:none;height:22px;display:flex;align-items:center;padding:0 9px;box-sizing:border-box;border:1px solid #2a3437;border-radius:11px;background:#11181a;color:#8ba3a1;font:600 10.5px/1 ${FONT};cursor:pointer;white-space:nowrap}
.qgtools-load-chip:hover{border-color:${BRAND};color:#fff}
.qgtools-load-chip.on{background:${BRAND};border-color:${BRAND};color:#04201d}
.qgtools-load-hint{min-width:0;overflow:hidden;text-overflow:ellipsis;color:#6f8886;font:10.5px/1.2 ${FONT};white-space:nowrap}
.qgtools-load-stage{position:relative;box-sizing:border-box;flex:1 1 auto;min-height:${STAGE_H}px;display:grid;grid-template:minmax(0,1fr)/minmax(0,1fr);place-items:center;overflow:hidden;border:1px solid #2a3437;border-radius:6px;background:#0b0f10 repeating-conic-gradient(#151a1c 0 25%,#0b0f10 0 50%) 0 0/16px 16px}
/* 画面和遮罩色是两层叠在同一个格子里：img 画原图，canvas 只画刷过的那块半透明绿。
   两层都是替换元素、同一套 max-width/max-height（等比约束），盒子必然重合。 */
.qgtools-load-stage>*{grid-area:1/1;min-width:0;min-height:0}
.qgtools-load-stage img,.qgtools-load-stage canvas{display:block;max-width:100%;max-height:100%;object-fit:contain;image-rendering:auto}
.qgtools-load-stage canvas{pointer-events:none}
.qgtools-load-stage img[hidden],.qgtools-load-stage canvas[hidden]{display:none}
.qgtools-load-empty{padding:0 12px;color:#6f8886;font-size:11px;text-align:center}
.qgtools-load-empty[hidden]{display:none}
.qgtools-load-edit{width:100%;justify-content:center;height:${ROW_H}px;border-radius:6px;font:600 11px/1 ${FONT}}
/* 这一行现在有裁剪 / 清除裁剪 / 编辑遮罩三颗 chip：编辑按钮弹性占满剩余，
   三颗加起来不超出面板宽度 —— 否则 DOM widget auto width 会被撑宽，节点跟着变胖。 */
.qgtools-load-row .qgtools-load-edit{flex:1 1 0;width:auto;min-width:0;overflow:hidden}
.qgtools-load-edit:disabled{opacity:.45;cursor:default;border-color:#2a3437;color:#8ba3a1}
.qgtools-load-meta{height:${META_H}px;flex:none;display:flex;align-items:center;justify-content:space-between;gap:8px;color:#7d9896;font:11px ${FONT};white-space:nowrap;overflow:hidden}
.qgtools-load-meta .qgtools-load-size{color:#9fb8b6}
.qgtools-load-meta .qgtools-load-note{min-width:0;flex:1 1 auto;overflow:hidden;text-overflow:ellipsis;color:#8f5f5f}
/* 右下角那颗齿轮：带色图 / 保留透明通道这些「调一次就不动」的开关都收进它弹的浮层里，
   面板只留图、文件名、编辑遮罩三样。 */
.qgtools-load-gear{flex:none;width:19px;height:19px;display:grid;place-items:center;padding:0;box-sizing:border-box;border:1px solid #2a3437;border-radius:5px;background:#11181a;color:#8ba3a1;cursor:pointer;transition:color .12s,border-color .12s}
.qgtools-load-gear:hover{border-color:${BRAND};color:#fff}
.qgtools-load-gear.on{border-color:${BRAND};color:${BRAND}}
.qgtools-load-gear svg{display:block;width:12px;height:12px;fill:currentColor;pointer-events:none}
/* 浮层挂在 body 上（面板是 overflow:hidden，放里面会被裁掉），fixed 定位贴齿轮上方。 */
.qgtools-load-pop{position:fixed;z-index:100000;box-sizing:border-box;width:236px;padding:10px;display:flex;flex-direction:column;gap:9px;border:1px solid rgba(0,180,170,.34);border-radius:8px;background:#121a1b;box-shadow:0 12px 30px rgba(0,0,0,.6);color:#c8dddd;font:11px/1.45 ${FONT}}
.qgtools-load-pop-row{display:flex;align-items:center;justify-content:space-between;gap:8px}
.qgtools-load-pop-name{font-weight:600;color:#d8ecea}
/* 浮层里的开关只写状态（开 / 关），名字交给左边那行 —— 两边都写全名太吵。 */
.qgtools-load-pop-row .qgtools-load-chip{min-width:38px;justify-content:center;padding:0 6px}
.qgtools-load-pop-hint{color:#6f8886;font:10.5px/1.35 ${FONT};margin-top:-3px}
/* Nodes 2.0 的 NodeContent（.lg-node-content）是核心按 node.images 画的那张图：
   分辨率、品牌水印都它带。我们的舞台已经画了同一张，留着就是两张。
   它读的是执行缓存，node.images 按住也没用（右键的遮罩编辑器还靠它判断「有图」，
   不能真清掉），所以在带本面板的节点上直接不显示。 */
/* 裁剪层：盖在舞台上，只有在裁剪模式才显示。四块遮罩把框外压暗，
   框内保持透明；四个角把手拖尺寸，框内拖动整体平移。坐标用相对图片的
   比例（0~1），所以节点缩放、图片换尺寸都不影响。 */
.qgtools-load-crop{position:absolute;inset:0;z-index:5;display:none;cursor:default}
.qgtools-load-crop.on{display:block}
.qgtools-load-crop-frame{position:absolute;box-sizing:border-box;border:1px solid ${BRAND};box-shadow:0 0 0 9999px rgba(0,0,0,.55);cursor:move;touch-action:none}
.qgtools-load-crop-shade{position:absolute;pointer-events:none}
.qgtools-load-crop-handle{position:absolute;width:12px;height:12px;margin:-6px 0 0 -6px;border:1px solid ${BRAND};border-radius:2px;background:#0c1414;touch-action:none}
.qgtools-load-crop-handle[data-h="nw"]{left:0;top:0;cursor:nwse-resize}
.qgtools-load-crop-handle[data-h="ne"]{left:100%;top:0;cursor:nesw-resize}
.qgtools-load-crop-handle[data-h="sw"]{left:0;top:100%;cursor:nesw-resize}
.qgtools-load-crop-handle[data-h="se"]{left:100%;top:100%;cursor:nwse-resize}
/* 比例条 / 提示 / 操作按钮都放在舞台外面（裁剪模式才显示），不再绝对定位压在图与裁剪框上：
   竖图铺满舞台时，压在顶部的比例条会盖住裁剪框上沿和两个上角手柄。
   它们只是面板里的同行，stage 是 flex:1 会自动收一点，裁剪框始终完整可见。 */
.qgtools-load-crop-ratios[hidden],.qgtools-load-crop-hint[hidden],.qgtools-load-crop-actions[hidden]{display:none}
.qgtools-load-crop-actions{flex:none;display:flex;gap:6px;justify-content:center}
.qgtools-load-crop-actions button{height:22px;padding:0 10px;border:1px solid #2a3437;border-radius:5px;background:#16201f;color:#d8ecea;font:600 10.5px/1 ${FONT};cursor:pointer}
.qgtools-load-crop-actions button:hover{border-color:${BRAND};color:#fff}
/* 比例预设横排（本包面板窄，横排比侧栏省地方；参考同类节点的功能，不是搬代码）。 */
.qgtools-load-crop-ratios{flex:none;display:flex;gap:2px;padding:3px 4px;border:1px solid #2a3437;border-radius:6px;background:rgba(8,14,14,.88);overflow-x:auto;scrollbar-width:none}
.qgtools-load-crop-ratios::-webkit-scrollbar{display:none}
.qgtools-load-crop-ratio{flex:0 0 auto;min-width:32px;height:19px;padding:0 5px;border:1px solid transparent;border-radius:4px;background:transparent;color:#9fb8b5;font:10px/1 ${FONT};cursor:pointer;white-space:nowrap}
.qgtools-load-crop-ratio:hover{color:#fff;border-color:#2a3437}
.qgtools-load-crop-ratio.active{border-color:${BRAND};background:rgba(0,180,170,.18);color:#fff}
/* 框内九宫格参考线 + 中央移动柄（纯装饰，拖动仍走框自身的 move 逻辑）。 */
.qgtools-load-crop-grid{position:absolute;inset:0;pointer-events:none}
.qgtools-load-crop-grid i{position:absolute;background:rgba(220,245,242,.32)}
.qgtools-load-crop-grid i:nth-child(1){left:33.333%;top:0;bottom:0;width:1px}
.qgtools-load-crop-grid i:nth-child(2){left:66.666%;top:0;bottom:0;width:1px}
.qgtools-load-crop-grid i:nth-child(3){top:33.333%;left:0;right:0;height:1px}
.qgtools-load-crop-grid i:nth-child(4){top:66.666%;left:0;right:0;height:1px}
.qgtools-load-crop-move{position:absolute;left:50%;top:50%;width:14px;height:14px;margin:-7px 0 0 -7px;border:1px solid rgba(220,245,242,.7);border-radius:50%;pointer-events:none}
.qgtools-load-crop-move::before,.qgtools-load-crop-move::after{content:"";position:absolute;background:rgba(220,245,242,.85)}
.qgtools-load-crop-move::before{left:2px;right:2px;top:6px;height:1px}
.qgtools-load-crop-move::after{top:2px;bottom:2px;left:6px;width:1px}
/* 提示行：在比例条与图片之间、作为独立一行显示，不盖任何画面。
   单行不换行（窄面板里截断）：裁剪态最小高度是按它一行算的，换行会被面板裁掉。 */
.qgtools-load-crop-hint{flex:none;text-align:center;color:#8fb0ac;font:10.5px/1.3 ${FONT};padding:0 4px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
/* 拖放：面板整块都是投放区（选择行、舞台、底栏都算），拖图片进来直接上传并选中。
   高亮只描边、不 padding —— 面板是 flex，加边框宽度会把内容挤小一圈。 */
.qgtools-load-panel.qgtools-load-drop{border-color:${BRAND};box-shadow:0 0 0 1px ${BRAND},0 0 18px rgba(0,180,170,.18)}
.qgtools-load-drop-hint{position:absolute;inset:0;z-index:9;display:grid;place-items:center;padding:0 10px;box-sizing:border-box;pointer-events:none;background:rgba(5,20,19,.76);color:#d8ecea;text-align:center;font:600 12px/1.5 ${FONT}}
.qgtools-load-drop-hint[hidden]{display:none}
.lg-node:has(.qgtools-load-panel) .lg-node-content{display:none}
`;

  document.head.appendChild(style);
}

const widgetOf = (node, name) => node.widgets?.find((widget) => widget.name === name);
const valueOf = (node, name, fallback = "") => widgetOf(node, name)?.value ?? fallback;

// ── 拖进来的图片 ──────────────────────────────────────────────────────
// dragover 阶段 dataTransfer.files 常常还是空的，只有 items 能看出「拖的是文件」；
// drop 阶段才拿得到真正的 File。两个口径都要认，而且只认图片：文件夹、文字、
// 别的插件的资产卡片都留给画布按原样处理，别在这里一口吞掉。
const IMAGE_NAME_RE = /\.(png|jpe?g|webp|gif|bmp|avif|tiff?)$/i;
// output 项的值以 " [output]" 结尾（core 的注解口径）；刷新按钮判定用/移除用同一支。
const OUTPUT_TAG_RE = /\s+\[output\]\s*$/i;
const isImageFile = (file) => {
  if (!file) return false;
  const type = String(file.type ?? "").toLowerCase();
  return type.startsWith("image/") || IMAGE_NAME_RE.test(String(file.name ?? ""));
};
const hasImageDrag = (event) => {
  const transfer = event?.dataTransfer;
  if (!transfer) return false;
  if (Array.from(transfer.files ?? []).some(isImageFile)) return true;
  return Array.from(transfer.items ?? []).some((item) => {
    if (item?.kind !== "file") return false;
    if (String(item.type ?? "").toLowerCase().startsWith("image/")) return true;
    // dragover 阶段 getAsFile() 在部分浏览器会抛；取不到就按「不是图片」处理，
    // 不能让异常把整个 dragover 打断（面板会连高亮都不亮）。
    try {
      const file = typeof item.getAsFile === "function" ? item.getAsFile() : null;
      return isImageFile(file);
    } catch {
      return false;
    }
  });
};
const dragImageFiles = (event) => {
  const transfer = event?.dataTransfer;
  if (!transfer) return [];
  const fromFiles = Array.from(transfer.files ?? []).filter(isImageFile);
  if (fromFiles.length) return fromFiles;
  // 少数 drop 现场 files 是空的，只有 items 拿得到真 File（和拖动标题栏那条
  // 路径的口径必须一致，否则 onDragOver 认了、onDragDrop 又放手给画布建节点）。
  return Array.from(transfer.items ?? []).flatMap((item) => {
    if (item?.kind !== "file") return [];
    try {
      const file = typeof item.getAsFile === "function" ? item.getAsFile() : null;
      return isImageFile(file) ? [file] : [];
    } catch {
      return [];
    }
  });
};
// 单图节点一次只上传第一张：其余文件并没有进 input，提示不能说「仍在 input
// 目录」，否则用户去那里找会扑空。两条拖放路径共用这条提示。
const toastOnlyFirstImage = (files) => {
  if (files.length <= 1) return;
  showToast({
    severity: "info",
    detail: zhPair(
      `Uploaded ${files[0].name}; this node holds one image, the others were not uploaded.`,
      `已上传 ${files[0].name}；本节点只放一张，其余图片未上传。`,
    ),
  });
};

// 存盘的成品（clipspace/qg-painted-<原名>-<13位时间戳>.png）把遮罩存在 alpha
// 里，直接拿来显示会看到一片透明（遮罩那块被当成了透明）。所以画面一律看同一次
// 保存写下的原图副本 —— 那是画之前那张图，alpha 也是它自己的。
// 遮罩范围另画一层半透明绿，这一层是节点面板里的一张 canvas，和原图叠在一起显示，
// 源文件一个字节都不动。（官方核心的遮罩编辑器也是这个路子：maskCanvas 是独立一层，
// 靠 CSS opacity/mixBlendMode 叠在 imgCanvas 上，改颜色只改 RGB 三字节，从不编码。）
const PAINTED_RE = /^clipspace\/qg-painted-.+-(\d{13})\.png$/i;

// 画面用哪个文件：成品换成配对的副本，其它原样返回。
function pictureOf(selection) {
  const text = String(selection || "").split("[")[0].trim().replaceAll("\\", "/");
  const match = PAINTED_RE.exec(text);
  return match ? `clipspace/qg-src-${match[1]}.png` : text;
}

// 🔴 同一批还写了一份**不透明**的「带色画面」（qg-view-<时间戳>）。成品那张
// 遮罩区 alpha=0，浏览器读 PNG 时会把透明像素的 RGB 清零 —— 编辑器二次进来
// 想按成品颜色反解，只能拿到一片灰。这份只给编辑器取颜色，不参与任何输出。
function viewOf(selection) {
  const text = String(selection || "").split("[")[0].trim().replaceAll("\\", "/");
  const match = PAINTED_RE.exec(text);
  return match ? `clipspace/qg-view-${match[1]}.png` : null;
}

// 选中值可能是 "sub/a.png"，也可能是编辑器存的 "clipspace/qg-painted-x-123.png"。
// `bust` 每次存盘后加一：文件名不同也照样加，省得浏览器拿缓存。
//
// 🔴 `type` 必须从注解尾读，不能写死 input：同一个函数现在也给核心的
//    LoadImageOutput 用，它的值是 "xxx.png [output]"（列表来自 output 目录）。
//    写死 input 的话 /view 会去 input 里找那张图，直接 404 —— 而编辑器只显示
//    「图加载失败」，看起来像文件丢了。
function imageType(selection) {
  const match = /\s+\[(input|output|temp)\]\s*$/i.exec(String(selection ?? ""));
  return match ? match[1].toLowerCase() : "input";
}

// 🔴 `type` 必须显式传：`pictureOf` / `viewOf` 会把注解尾剥掉（"a.png [output]" →
//    "a.png"），到这一步已经猜不出原值在哪个目录了。核心 LoadImageOutput 的值都
//    带 [output]，靠猜就会去 input 里找一张 output 的图 —— /view 404，编辑器只
//    显示「图加载失败」，看着像文件丢了。不传时按注解尾兜底（QG_LoadImage 用）。
function imageUrl(selection, bust, type) {
  const text = String(selection || "").split("[")[0].trim().replaceAll("\\", "/");
  const parts = text.split("/");
  const filename = parts.pop() || "";
  const subfolder = parts.join("/");
  const query = { filename, subfolder, type: type ?? imageType(selection) };
  if (bust) query.t = String(bust);
  return api.apiURL(`/view?${new URLSearchParams(query)}`);
}

// ── 预览上那层半透明绿 ────────────────────────────────────────────────
// 成品的 alpha 就是遮罩（刷过的地方 alpha→0，没刷的地方还是原图的 alpha）。
// 把「1 − alpha」当成绿色的不透明度盖到画面上，羽化边缘自然跟着渐隐，跟
// MASK 输出看到的是同一块区域。只在内存里的 canvas 上合成，源文件一个字节都不动。
const OVERLAY_RGB = [42, 210, 112];
const OVERLAY_ALPHA = 128;

function loadPicture(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`could not load ${src}`));
    img.src = src;
  });
}

// 把遮罩色画进一层透明的 canvas：只有刷过的地方有色，其余全透明，原图从底下透出来。
// 用 destination-out 让浏览器做反相 —— 色层整块铺满，再拿成品「挖掉」。成品的 alpha
// 在刷过的地方是 0（挖不动，绿色留着），没刷的地方是 255（整块挖掉，透明），正好就是
// 遮罩。实测和逐像素循环的结果逐点相同，但不用碰 JS 主循环。
//
// 关键是「画完就在屏幕上」：canvas 直接当显示层，不 toBlob、不 encode、不进 blob URL。
// 以前那版要把合成结果编码成 PNG 再让浏览器解码回来，1 兆像素的图光编码就 700~800ms，
// 白等一秒只是为了显示已经躺在显存里的像素。
//
// 🔴 画布按「长边 1024」建，不按原图像素建。色块只是个半透明叠层，最终由 CSS
// 缩到面板里那 350 来像素宽；按原图建的话，6000×4000 就是 2400 万像素的画布
// （RGBA 约 96 MB），建一次几百毫秒，只为了显示 351×234 的一块绿。宽高比不变，
// CSS 的 `max-width/max-height:100%` 照样等比铺满，肉眼看不出差别。
const VEIL_MAX_SIDE = 1024;

function paintVeil(canvas, maskImage, natural) {
  const width = natural?.width || maskImage.naturalWidth || maskImage.width;
  const height = natural?.height || maskImage.naturalHeight || maskImage.height;
  if (!width || !height) return false;
  const shrink = Math.min(1, VEIL_MAX_SIDE / Math.max(width, height));
  const outW = Math.max(1, Math.round(width * shrink));
  const outH = Math.max(1, Math.round(height * shrink));
  try {
    // 设 width/height 会顺带重置整份绘图状态，所以每次都从这里重新开始。
    canvas.width = outW;
    canvas.height = outH;
    const ctx = canvas.getContext("2d");
    if (!ctx) return false;
    ctx.fillStyle = `rgba(${OVERLAY_RGB[0]},${OVERLAY_RGB[1]},${OVERLAY_RGB[2]},${OVERLAY_ALPHA / 255})`;
    ctx.fillRect(0, 0, outW, outH);
    ctx.globalCompositeOperation = "destination-out";
    // 成品只用来取 alpha；缩放到副本尺寸，防两张尺寸不一时错位。
    // 平滑开着：缩小这么多倍时最近邻会把羽化边缘啃成阶梯。
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(maskImage, 0, 0, outW, outH);
    ctx.globalCompositeOperation = "source-over";
    return true;
  } catch (error) {
    // 画布被跨域污染之类：宁可不叠色，也别把预览整没了。
    return false;
  }
}

// 归一化 rect → 原图像素裁区（左上、宽高）。口径与后端 qg_load_image.crop_bounds
// 完全一致：左/上四舍五入后钳位，右/下由右下角换算并至少留 1px，边界钳回图内。
function cropPixels(rect, width, height) {
  const [x, y, rw, rh] = rect;
  const left = Math.min(width - 1, Math.max(0, Math.floor(x * width + 0.5)));
  const top = Math.min(height - 1, Math.max(0, Math.floor(y * height + 0.5)));
  const right = Math.min(width, Math.max(left + 1, Math.floor((x + rw) * width + 0.5)));
  const bottom = Math.min(height, Math.max(top + 1, Math.floor((y + rh) * height + 0.5)));
  return { left, top, width: right - left, height: bottom - top };
}

// 面板的「内容高度」：两行（选择 + 编辑遮罩）+ 舞台 + 底栏 + 内边距 + 自己的边框。
// 🔴 这里必须和 `root.append(row, ratioBar, stage, cropHint, cropActions, editRow, meta)` 对应：
//    开关搬进齿轮浮层之后普通态只有 **2 行 + 3 个 gap**，以前按 3 行 4 gap 算，
//    多出来 33px —— 面板比节点高出一截，底栏直接溢出到节点边框外面（用户 2026-10-26 报的）。
// 🔴 最小高度还要容得下**裁剪态**：那时 row/editRow 隐藏，换成 ratioBar + hint + actions
//    三行（净增约 28px，2026-12-18 在最小高度下实测底部尺寸行被面板的 overflow:hidden
//    裁掉 15px）。所以把净增并进最小高度，节点拖到最矮时打开裁剪也不再溢出；取 34 是再
//    留 ~6px 余量（前端给节点的最小尺寸换算与本面板量法不完全一致，实测最低到 386 时还贴边）。
const CROP_FLOOR_EXTRA = 34;
function panelFloor() {
  return PAD * 2 + ROW_H * 2 + GAP * 3 + STAGE_H + META_H + BORDER_H + CROP_FLOOR_EXTRA;
}

// 舞台一旦按比例定高，面板高度就是常数（行 + 舞台 + 说明），不再随节点高度变。
// 这一点很重要：面板高度跟着节点走的话，Vue 的外壳和 size 会互相追（自激）。
// 现在是反过来 —— 面板长高了，节点跟着长。
// 量的是面板本体而不是 widget 容器：Vue 的容器会被网格拉伸，量它等于量节点自己，
// 拖高之后就再也收不回来。
const panelOf = (node) => node.__qgLoadRoot ?? node.__qgLoadWidget?.element ?? null;

// 🔴 面板现在是**弹性**的（节点给多少高就长多少，预览区跟着长、底栏贴底），
// 所以这里再也不能反过来 `setSize(内容高度)` —— 那样用户一拖高就被拽回去，
// 预览区和底栏永远停在内容高度（用户 2026-10-26 两张红框圈的就是这个）。
function relayout(node) {
  const panelEl = () => panelOf(node) ?? node.__qgLoadStage?.parentElement;
  if (vueNodesEnabled()) {
    // Vue 下舞台是固定高的（Nodes 2.0 用内容推外壳），所以这里仍是「固定面板」：
    // 让 size 跟上外壳。弹性那套只在经典画布开。
    fitNodeToPanelHeight(node, panelEl(), (node.__qgLoadFit ??= {}));
    return;
  }
  // 经典画布也不动 size：ComfyUI-AusBoss 那支从头到尾只在创建时设一次初始高度，
  // 之后节点多大就是多大。高度分配全交给 CSS。
  node.setDirtyCanvas?.(true, true);
  // 图片盒子随节点尺寸变，裁剪框/轮廓跟着重画（面板已挂载时才有这个函数）。
  node.__qgLoadReflectCrop?.();
}

// 面板高度显式钉成内容高度：Vue 的 .lg-node-widgets 是网格，子项默认被拉伸，
// 于是节点被拖高时面板跟着拉长，底下就空出一大块带边框的荒地。
// 面板高度 = 节点给的空间：节点拖高，预览区跟着长，底栏自然贴到底。
// 🔴 以前是写死 `panelFloor`（内容高），节点一拖高下面就空一大块，底栏（尺寸 + 齿轮）
// 停在半截 —— 用户 2026-10-26 两张红框圈的就是这个。

function mountPanel(node) {
  ensureCss();

  const root = document.createElement("div");
  root.className = "qgtools-load-panel";
  node.__qgLoadRoot = root;

  // 第一行：带悬浮预览的选择器 + 上传
  const row = document.createElement("div");
  row.className = "qgtools-load-row";
  const picker = createMediaPicker({
    kind: "image",
    className: "qgtools-card-select",
    placeholder: zh("Choose an uploaded image…"),
    label: zh("Uploaded image"),
    // 类型从**原始**值取：output 项带 " [output]" 注解，剥掉后看不出目录。
    viewUrl: (value) => imageUrl(pictureOf(value), node.__qgLoadBust, imageType(value)),
    getOptions: () => {
      const target = widgetOf(node, "image");
      const list = target?.options?.values;
      const values = typeof list === "function" ? list(target, node) : list;
      return Array.isArray(values) ? values : [];
    },
    getValue: () => valueOf(node, "image"),
    onChange: (selection) => {
      const target = widgetOf(node, "image");
      if (target) commitWidgetValue(node, target, selection, app.canvas);
      notifyQgChange();
      sync();
    },
  });
  const upload = document.createElement("label");
  upload.className = "qgtools-load-upload";
  upload.title = zh("Upload an image into ComfyUI's input folder.");
  upload.append(document.createTextNode(zh("Upload")));
  const fileInput = document.createElement("input");
  fileInput.type = "file";
  fileInput.accept = "image/*";
  upload.append(fileInput);

  // 上传右侧：刷新 output 列表。行为照 ComfyUI 自带 LoadImageOutput 的
  // remote.refresh_button —— 拉一次 /internal/files/output，把最新一张选上。
  // 列表本身就是 image widget 的 options.values，刷新后 picker 自动拿到新项。
  const refresh = document.createElement("button");
  refresh.type = "button";
  refresh.className = "qgtools-load-refresh";
  refresh.title = zhPair(
    "Refresh the output folder and select the newest generated image.",
    "刷新输出目录并选中最新生成的图片。",
  );
  const refreshIcon = document.createElement("span");
  refreshIcon.className = "qgload-refresh-icon";
  refreshIcon.textContent = "↻";
  refresh.append(refreshIcon, document.createTextNode(zh("Refresh")));
  row.append(picker.element, upload, refresh);

  // 「保留透明通道」的开关本体。它现在住在齿轮弹层里（面板上不再占一行），
  // 点击照样写回 keep_alpha —— 视觉和值都还是同一个控件。
  const keepAlpha = document.createElement("button");
  keepAlpha.type = "button";
  keepAlpha.className = "qgtools-load-chip";
  // 开关胶囊只写「开 / 关」：左边的名字已经说清是什么了，两边都写全名反而看不清状态。
  const setChip = (chip, on) => {
    chip.textContent = on ? zhPair("On", "开") : zhPair("Off", "关");
    chip.classList.toggle("on", on);
  };
  keepAlpha.textContent = zhPair("Off", "关");
  keepAlpha.title = zhPair(
    "Keep four channels instead of compositing over white.",
    "保留四个通道，不合成到白底上。",
  );
  keepAlpha.addEventListener("click", () => {
    const target = widgetOf(node, "keep_alpha");
    if (!target) return;
    commitWidgetValue(node, target, !target.value, app.canvas);
    notifyQgChange();
    sync();
  });

  // 第三行：图
  const stage = document.createElement("div");
  stage.className = "qgtools-load-stage";
  node.__qgLoadStage = stage;
  const image = document.createElement("img");
  image.alt = "";
  image.hidden = true;
  image.draggable = false;
  // 遮罩色单独一层，压在原图上。它只画刷过的地方，其余透明 —— 两层叠出来的效果和
  // 合成一整张图一样，但省掉了编码：画完立刻就在屏幕上。
  const veil = document.createElement("canvas");
  veil.className = "qgtools-load-veil";
  veil.hidden = true;
  const empty = document.createElement("div");
  empty.className = "qgtools-load-empty";
  empty.textContent = zhPair("Choose an image or drop one here", "选择图片，或把图片拖到这里");
  // 拖放高亮盖在舞台最上层；pointer-events:none，不挡裁剪框和双击编辑。
  const dropHint = document.createElement("div");
  dropHint.className = "qgtools-load-drop-hint";
  dropHint.textContent = zhPair("Release to upload and use this image", "松开即可上传并选中这张图");
  dropHint.hidden = true;

  // 裁剪预览层：应用裁剪后，舞台上直接显示裁剪出来的画面（裁剪层关闭时）。
  // 和 veil 一样限长边 1024，按舞台那几百像素的显示尺寸够用，不按原图像素建
  // 大 canvas（6000×4000 就是 96MB）。裁剪层打开时它让位给完整原图，方便重选。
  const preview = document.createElement("canvas");
  preview.className = "qgtools-load-preview";
  preview.hidden = true;
  // 裁剪：一个覆盖在舞台上的交互层。几何全部按「图片显示区」算 —— object-fit:contain
  // 会在舞台里留出黑边，框必须贴着图片本身，不能贴着舞台盒子，否则选区和图错位。
  const cropLayer = document.createElement("div");
  cropLayer.className = "qgtools-load-crop";
  const cropFrame = document.createElement("div");
  cropFrame.className = "qgtools-load-crop-frame";
  const handles = {};
  for (const corner of ["nw", "ne", "sw", "se"]) {
    const handle = document.createElement("div");
    handle.className = "qgtools-load-crop-handle";
    handle.dataset.h = corner;
    cropFrame.append(handle);
    handles[corner] = handle;
  }
  // 九宫格参考线 + 中央移动柄：纯装饰，不抢指针事件，拖拽仍由 cropFrame 接管。
  const grid = document.createElement("div");
  grid.className = "qgtools-load-crop-grid";
  for (let i = 0; i < 4; i++) grid.append(document.createElement("i"));
  const moveGrip = document.createElement("div");
  moveGrip.className = "qgtools-load-crop-move";
  cropFrame.append(grid, moveGrip);

  // 比例预设横排：本包面板比同类节点窄，横排比侧栏更省地方，也不遮图片。
  // 只存宽/高数值，运行时按图片显示区换算成归一化矩形的宽高比。
  const ratioBar = document.createElement("div");
  ratioBar.className = "qgtools-load-crop-ratios";
  const RATIOS = [
    { label: zhPair("Free", "自由"), value: null },
    { label: "1:1", value: 1 },
    { label: "2:3", value: 2 / 3 },
    { label: "3:2", value: 3 / 2 },
    { label: "3:4", value: 3 / 4 },
    { label: "4:3", value: 4 / 3 },
    { label: "9:16", value: 9 / 16 },
    { label: "16:9", value: 16 / 9 },
    { label: "1:9", value: 1 / 9 },
    { label: "2:1", value: 2 },
  ];
  const ratioButtons = RATIOS.map((item) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "qgtools-load-crop-ratio";
    btn.textContent = item.label;
    if (item.value === null) btn.classList.add("active");
    ratioBar.append(btn);
    return btn;
  });

  const cropHint = document.createElement("div");
  cropHint.className = "qgtools-load-crop-hint";
  cropHint.textContent = zhPair(
    "Drag corners to select · drag inside to move",
    "拖四角选择 · 框内拖动可移动",
  );
  const cropActions = document.createElement("div");
  cropActions.className = "qgtools-load-crop-actions";
  const cropOk = document.createElement("button");
  cropOk.type = "button";
  cropOk.textContent = zhPair("Apply", "应用");
  const cropReset = document.createElement("button");
  cropReset.type = "button";
  cropReset.textContent = zhPair("Reset", "重置");
  const cropCancel = document.createElement("button");
  cropCancel.type = "button";
  cropCancel.textContent = zhPair("Cancel", "取消");
  cropActions.append(cropOk, cropReset, cropCancel);
  // 比例条 / 提示 / 操作按钮只在裁剪模式显示，平时是隐藏行（不占面板高度）。
  ratioBar.hidden = true;
  cropHint.hidden = true;
  cropActions.hidden = true;
  cropLayer.append(cropFrame);
  stage.append(image, veil, preview, empty, cropLayer, dropHint);

  // 舞台下面那行：裁切 + 打开遮罩编辑器。都在图边上，不用另接节点。
  const editRow = document.createElement("div");
  editRow.className = "qgtools-load-row";
  const cropBtn = document.createElement("button");
  cropBtn.type = "button";
  cropBtn.className = "qgtools-load-chip";
  cropBtn.textContent = zhPair("Crop", "裁剪");
  cropBtn.title = zhPair("Crop the picture to a chosen region.", "把图裁到选定的区域。");
  cropBtn.addEventListener("click", () => openCrop());
  cropBtn.disabled = true;
  const clearCropBtn = document.createElement("button");
  clearCropBtn.type = "button";
  clearCropBtn.className = "qgtools-load-chip";
  clearCropBtn.textContent = zhPair("Clear crop", "清除裁剪");
  clearCropBtn.title = zhPair("Restore the full picture.", "恢复整张图。");
  clearCropBtn.addEventListener("click", () => clearCrop());
  clearCropBtn.hidden = true;
  const editMask = document.createElement("button");
  editMask.type = "button";
  editMask.className = "qgtools-load-chip qgtools-load-edit";
  editMask.textContent = zh("Edit mask");
  editMask.title = zh("Paint the mask straight onto this picture.");
  editMask.addEventListener("click", () => openEditor());
  editRow.append(cropBtn, clearCropBtn, editMask);

  const meta = document.createElement("div");
  meta.className = "qgtools-load-meta";
  const size = document.createElement("span");
  size.className = "qgtools-load-size";
  const note = document.createElement("span");
  note.className = "qgtools-load-note";
  const gear = document.createElement("button");
  gear.type = "button";
  gear.className = "qgtools-load-gear";
  gear.title = zhPair("Panel settings", "面板设置");
  // 齿轮用 SVG 画：字体里的 ⚙ 各个系统渲染不一样，尺寸也对不齐。
  gear.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M19.4 13a7.7 7.7 0 0 0 .05-1 7.7 7.7 0 0 0-.05-1l2.1-1.6a.5.5 0 0 0 .12-.64l-2-3.46a.5.5 0 0 0-.6-.22l-2.5 1a7.3 7.3 0 0 0-1.73-1l-.38-2.65A.5.5 0 0 0 13.9 2h-4a.5.5 0 0 0-.5.42l-.37 2.65c-.63.26-1.2.6-1.74 1l-2.5-1a.5.5 0 0 0-.6.22l-2 3.46a.5.5 0 0 0 .12.64L4.4 11a7.7 7.7 0 0 0 0 2L2.3 14.6a.5.5 0 0 0-.12.64l2 3.46a.5.5 0 0 0 .6.22l2.5-1c.53.42 1.11.75 1.74 1l.37 2.65a.5.5 0 0 0 .5.42h4a.5.5 0 0 0 .5-.42l.38-2.65c.63-.25 1.2-.59 1.72-1l2.5 1a.5.5 0 0 0 .6-.22l2-3.46a.5.5 0 0 0-.12-.64ZM11.9 15.2a3.2 3.2 0 1 1 0-6.4 3.2 3.2 0 0 1 0 6.4Z"/></svg>';
  meta.append(size, note, gear);

  // 比例条在舞台上方、提示 + 操作按钮在舞台下方：都是面板里的独立行，不进舞台，
  // 免得压住图片和裁剪框（见 ensureCss 里 .qgtools-load-crop-ratios 上的注释）。
  root.append(row, ratioBar, stage, cropHint, cropActions, editRow, meta);

  // ---- 齿轮弹层 ----------------------------------------------------------
  // 🔴 「输出带色图」不在这里了：它跟编辑器顶栏那三段合并成一个决定（所见即所得，
  // 用户 2026-10-26 定的），改由编辑器存盘时回写 tint_output。面板上再放一颗开关
  // 就是两个地方改同一个值，必然打架。这里只留跟输出格式有关的「保留透明通道」。
  // 挂 body + fixed：面板 overflow:hidden，放里面会被裁掉一半。

  let pop = null;
  const onPopDismiss = () => closePop();
  const closePop = () => {
    if (!pop) return;
    pop.remove();
    pop = null;
    gear.classList.remove("on");
    document.removeEventListener("pointerdown", onDocumentDown, true);
    window.removeEventListener("keydown", onPopKey, true);
    // 画布一滚、窗口一改尺寸，浮层就飘到别处去了 —— 直接收起来，别留个错位的框。
    window.removeEventListener("wheel", onPopDismiss, true);
    window.removeEventListener("resize", onPopDismiss, true);
  };
  const onDocumentDown = (event) => {
    if (!pop) return;
    if (pop.contains(event.target) || gear.contains(event.target)) return;
    closePop();
  };
  const onPopKey = (event) => {
    if (event.key === "Escape") closePop();
  };
  const openPop = () => {
    if (pop) {
      closePop();
      return;
    }
    const box = document.createElement("div");
    box.className = "qgtools-load-pop";
    const line = (name, control, hint) => {
      const top = document.createElement("div");
      top.className = "qgtools-load-pop-row";
      const label = document.createElement("span");
      label.className = "qgtools-load-pop-name";
      label.textContent = name;
      top.append(label, control);
      box.append(top);
      const small = document.createElement("div");
      small.className = "qgtools-load-pop-hint";
      small.textContent = hint;
      box.append(small);
    };
    line(
      zhPair("Keep alpha channel", "保留透明通道"),
      keepAlpha,
      zhPair("Off: see-through pixels turn white.", "关：透明处变白。"),
    );
    box.style.visibility = "hidden";
    box.style.left = "0px";
    box.style.top = "0px";
    document.body.append(box);
    // 先量再摆：右边缘对齐齿轮右边，底边压在齿轮上方 6px。
    const gearRect = gear.getBoundingClientRect();
    const popRect = box.getBoundingClientRect();
    const left = Math.max(6, Math.min(gearRect.right - popRect.width, window.innerWidth - popRect.width - 6));
    const top = Math.max(6, gearRect.top - popRect.height - 6);
    box.style.left = `${Math.round(left)}px`;
    box.style.top = `${Math.round(top)}px`;
    box.style.visibility = "visible";
    pop = box;
    gear.classList.add("on");
    // capture 阶段听：ComfyUI 的画布会 stopPropagation，冒泡阶段收不到。
    document.addEventListener("pointerdown", onDocumentDown, true);
    window.addEventListener("keydown", onPopKey, true);
    window.addEventListener("wheel", onPopDismiss, { capture: true, passive: true });
    window.addEventListener("resize", onPopDismiss, true);
  };
  gear.addEventListener("click", (event) => {
    event.stopPropagation();
    openPop();
  });

  let serial = 0;

  const showPicture = (src, key, natural, sel = "") => {
    node.__qgLoadNatural = natural;
    image.src = src;
    image.dataset.key = key;
    // 选中的是哪张图单独记：`key` 还带缓存版本串（bust），提交裁剪会 +1，
    // 不能拿它判断「换没换图」，否则裁剪完再切个开关就把裁剪层关了、整张图重下。
    image.dataset.sel = sel;
    image.hidden = false;
    // 换图先把旧绿层收起来，等新的合成好再露出来，免得错位一格；同一张重进就别闪。
    // 🔴 比的是**选中值**（sel）不是带缓存版本串的 key：提交裁剪会让 bust +1，
    //    拿 key 比会把同一张图判成换图、把刚画好的绿层收起来。
    veil.hidden = node.__qgLoadVeilKey !== sel;
    empty.hidden = true;
    drawMeta();
    relayout(node);
    reflectCrop();
    // 节点缩放后图片盒子变了，裁剪框要跟着重画（下一帧量已经是新尺寸）。
    requestAnimationFrame(reflectCrop);
  };

  // 遮罩色那一层。按**选中值**去重，不跟 sync 的 serial 走 —— sync 一次加载会被连调
  // 好几遍（挂载一次、onConfigure 一次），跟着 serial 走的话第一遍的异步结果就被
  // 第二遍判废，第二遍又因为「同一张图」直接返回，绿层永远出不来。
  //
  // 🔴 去重键 / 显示键一律用**选中值**，不能带缓存版本串（bust）：提交裁剪会让
  //    bust +1，同一张图的 key 就变了。2026-12-18 实测踩过：遮罩还在下载时提交裁剪
  //    再触发一次 sync，key 被迁移成新值 → 下载完成的回调按旧 key 判废直接 return，
  //    而下一次 sync 又因为「去重键已是新 key」不再重发 —— 绿层永久消失、刷新前不恢复。
  //
  // 收的是「已经开跑的下载」而不是地址：成品和副本是两张独立的图，谁都等不着谁，
  // 串着下等于白等一个来回（首轮实测成品那张要 500ms 上下）。
  const overlayMask = (maskReady, sel, natural) => {
    if (node.__qgLoadOverlayKey === sel) return;
    node.__qgLoadOverlayKey = sel;
    maskReady
      .then((maskImage) => {
        if (!maskImage) {
          // 下载失败。清掉占位，下次 sync 还能再试。
          if (node.__qgLoadOverlayKey === sel) node.__qgLoadOverlayKey = "";
          return;
        }
        if (node.__qgLoadOverlayKey !== sel) return;
        if (!paintVeil(veil, maskImage, natural)) {
          node.__qgLoadOverlayKey = "";
          return;
        }
        node.__qgLoadVeilKey = sel;
        // 并行下载时遮罩可能先到、画面还没露面，那就先藏着，等画面到了再一起亮。
        // 舞台正显示裁剪图时绿层要画进裁剪预览里，统一交给 reflectCrop 决定。
        if (image.dataset.sel === sel) reflectCrop();
      })
      .catch(() => {
        // 叠不上（成品读不到、canvas 被污染）：纯画面照常显示，不影响使用。
        if (node.__qgLoadOverlayKey === sel) node.__qgLoadOverlayKey = "";
      });
  };

  // 成品那张（只用来取 alpha）。失败吞成 null，让调用方按「没有遮罩」处理。
  const loadMask = (src) => loadPicture(src).catch(() => null);

  const sync = () => {
    const selection = String(valueOf(node, "image") ?? "");
    picker.refresh(selection);
    setChip(keepAlpha, valueOf(node, "keep_alpha", false) === true);
    // 裁剪和编辑遮罩都等图加载完成后再放开（reflectCrop 里按 ready 重设），
    // 加载中/失败时它们点了没反应（裁剪量不到图盒，编辑器只能开出空画面）。
    cropBtn.disabled = true;
    editMask.disabled = true;
    const mine = ++serial;
    if (!selection) {
      cleanupCropDrag();
      image.hidden = true;
      image.removeAttribute("src");
      image.dataset.key = "";
      image.dataset.sel = "";
      veil.hidden = true;
      preview.hidden = true;
      preview.dataset.sig = "";
      empty.hidden = false;
      empty.textContent = zhPair("Choose an image or drop one here", "选择图片，或把图片拖到这里");
      note.textContent = "";
      size.textContent = "";
      clearCropBtn.hidden = true;
      node.__qgLoadNatural = null;
      node.__qgLoadOverlayKey = "";
      node.__qgLoadVeilKey = "";
      return;
    }
    // 类型从原始值取：pictureOf 会剥掉 " [output]" 注解，之后就猜不出目录了。
    const sourceType = imageType(selection);
    const url = imageUrl(pictureOf(selection), node.__qgLoadBust, sourceType);
    const key = `${selection}@@${node.__qgLoadBust ?? 0}`;
    // 先试画面那张（成品的原图副本），副本不在（老存档、手工删了）再看原文件。
    const sources = [url];
    const raw = imageUrl(selection, node.__qgLoadBust, sourceType);
    if (raw !== url) sources.push(raw);
    // 选中的就是成品时，画面底下还有一块遮罩要叠上去。
    const painted = raw !== url;
    const sameLoaded = image.dataset.sel === selection && image.complete && image.naturalWidth > 0;
    // 只有换图/重载才退出裁剪层；同图同步（切「保留透明通道」、核心预览回写等）保留裁剪态，
    // 下面的 reflectCrop 会按当前状态重画裁剪框。
    if (!sameLoaded) cleanupCropDrag();
    if (sameLoaded) {
      // 同一张图：不重新下载；绿层要是还没叠上（上一轮被打断），这里补一次。
      // 走 reflectCrop：crop widget 可能变了（存档载入 / 撤销），显示状态要跟着切。
      // 🔴 这里**不要**迁移任何带 bust 的键：遮罩的去重/显示键用的是选中值（见 overlayMask），
      //    迁移只会把还在下载的回调判废，绿层就永久没了。
      image.dataset.key = key;
      reflectCrop();
      if (painted) overlayMask(loadMask(raw), selection, node.__qgLoadNatural);
      return;
    }
    empty.textContent = zh("Loading…");
    note.textContent = "";
    // 画面和遮罩同时开下：两张图互不依赖，串着下等于白等一个来回。
    const maskReady = painted ? loadMask(raw) : null;
    const attempt = (index) => {
      if (mine !== serial) return;
      if (index >= sources.length) {
        image.hidden = true;
        image.removeAttribute("src");
        image.dataset.key = "";
        image.dataset.sel = "";
        // 失败后要把上一张图的绿层、裁剪按钮和去重键一并清掉，否则残留的
        // 绿色遮罩会盖在错误提示上，再选回同一张图时还会被去重键拦下。
        veil.hidden = true;
        preview.hidden = true;
        preview.dataset.sig = "";
        empty.hidden = false;
        empty.textContent = zh("Could not load this image.");
        note.textContent = "";
        size.textContent = "";
        clearCropBtn.hidden = true;
        node.__qgLoadNatural = null;
        node.__qgLoadOverlayKey = "";
        node.__qgLoadVeilKey = "";
        return;
      }
      const probe = new Image();
      probe.onload = () => {
        if (mine !== serial) return;
        const natural = { width: probe.naturalWidth, height: probe.naturalHeight };
        showPicture(sources[index], key, natural, selection);
        if (!painted) {
          node.__qgLoadOverlayKey = "";
          node.__qgLoadVeilKey = "";
          return;
        }
        overlayMask(maskReady, selection, natural);
      };
      probe.onerror = () => attempt(index + 1);
      probe.src = sources[index];
    };
    attempt(0);
  };

  // 存盘回来的是新文件名（clipspace/qg-painted-…）：塞进下拉、选中它，并换掉
  // 预览的版本号，否则浏览器拿缓存里的旧图，看起来像没保存。
  // 预览会自动换成配对的原图副本：成品自己的 alpha 是遮罩，直接显示是透明的。
  // 编辑器里选的颜色、透明度、输出档位一并带回来（前两个给带色图用，第三个
  // 直接就是 tint_output）。
  const adoptSaved = (filename, tint) => {
    const target = widgetOf(node, "image");
    if (target) {
      const list = target.options?.values;
      if (Array.isArray(list) && !list.includes(filename)) list.push(filename);
      commitWidgetValue(node, target, filename, app.canvas);
    }
    if (tint?.colour) {
      const colour = widgetOf(node, "tint_color");
      if (colour && colour.value !== tint.colour) commitWidgetValue(node, colour, tint.colour, app.canvas);
    }
    if (Number.isFinite(tint?.alpha)) {
      const alpha = widgetOf(node, "tint_alpha");
      const value = Math.round(tint.alpha);
      if (alpha && alpha.value !== value) commitWidgetValue(node, alpha, value, app.canvas);
    }
    // 输出档位是画的时候定的，编辑器存盘就统一到节点上（面板上已经没有这个开关了）。
    if (typeof tint?.tintOutput === "boolean") {
      const output = widgetOf(node, "tint_output");
      if (output && output.value !== tint.tintOutput) {
        commitWidgetValue(node, output, tint.tintOutput, app.canvas);
      }
    }
    node.__qgLoadBust = (node.__qgLoadBust ?? 0) + 1;
    notifyQgChange();
    sync();
  };

  // ── 裁剪 ────────────────────────────────────────────────────────────
  // crop widget 存 {"image": <选中值>, "rect":[x,y,w,h]}，比例 0~1，和后端
  // parse_crop / crop_bounds 的口径一致。换图后 image 对不上就当没裁。
  const cropValue = () => {
    const raw = valueOf(node, "crop", "");
    if (!raw) return null;
    let data;
    try { data = JSON.parse(raw); } catch { return null; }
    const selection = String(valueOf(node, "image") ?? "");
    if (!data || String(data.image ?? "") !== selection) return null;
    const r = data.rect;
    if (!Array.isArray(r) || r.length !== 4 || r.some((v) => !Number.isFinite(v))) return null;
    // 与后端 crop_bounds 同口径：只有宽或高 <= 0 才算没裁，其余至少裁 1px。
    // 不能在这里用更严的阈值 —— 否则后端生效的细条裁剪面板上看不到也清不掉。
    if (r[2] <= 0 || r[3] <= 0) return null;
    return r;
  };

  // 图片在舞台里的实际显示矩形（object-fit:contain 后 img 元素的盒子）。
  // 用 img 自己的 box 而不是 stage：contain 留出的黑边不属于图片，框贴着图才准。
  // 🔴 必须用 DOM 局部坐标：画布缩放（app.canvas.ds.scale≠1）时 getBoundingClientRect
  // 返回的是屏幕像素，把它当 CSS 像素写回 style 会让框整体缩小一圈，明显不对位。
  // img 的 offsetParent 就是 stage，减去 stage 边框即面板内的 CSS 坐标。
  const pictureBox = () => {
    if (image.hidden || !image.naturalWidth) return null;
    const w = image.offsetWidth;
    const h = image.offsetHeight;
    if (!w || !h) return null;
    return {
      left: image.offsetLeft - (stage.clientLeft || 0),
      top: image.offsetTop - (stage.clientTop || 0),
      width: w,
      height: h,
    };
  };

  // 把归一化 rect 画到框和常显轮廓上。两者都相对图片显示区定位。
  const placeRect = (target, rect, box) => {
    if (!box) { target.style.display = "none"; return; }
    const [x, y, w, h] = rect;
    target.style.display = "block";
    // 全图选区时四条边正好压在图片边缘，右/下两条边连同两个把手看起来像
    // 没画出来，只剩左上角一截。视觉上往里收 3px，让四边四角都看得见；
    // rect 数据不动，应用后仍是整张图，不会真的裁掉边缘。
    const full = x <= 0.001 && y <= 0.001 && w >= 0.999 && h >= 0.999;
    const inset = full ? 3 : 0;
    target.style.left = `${box.left + x * box.width + inset}px`;
    target.style.top = `${box.top + y * box.height + inset}px`;
    target.style.width = `${Math.max(2, w * box.width - inset * 2)}px`;
    target.style.height = `${Math.max(2, h * box.height - inset * 2)}px`;
  };

  // 把裁剪出来的画面画到预览 canvas 上：原图与已画好的遮罩绿层一起裁，
  // 输出比例与裁剪区一致，由 CSS 的 max-width / max-height contain 缩进舞台。
  // 🔴 缓存签名用**选中值**而不是带 bust 的 key：提交裁剪会让 bust +1，
  //    用 key 的话每次提交都要把整块预览重画一遍。
  const PREVIEW_MAX_SIDE = 1024;
  const renderCropPreview = (rect, sel) => {
    const nw = image.naturalWidth;
    const nh = image.naturalHeight;
    if (!nw || !nh) return false;
    const cut = cropPixels(rect, nw, nh);
    const shrink = Math.min(1, PREVIEW_MAX_SIDE / Math.max(cut.width, cut.height));
    const outW = Math.max(1, Math.round(cut.width * shrink));
    const outH = Math.max(1, Math.round(cut.height * shrink));
    const veilOn = node.__qgLoadVeilKey === sel && veil.width > 0 && veil.height > 0;
    const sig = `${sel}|${cut.left},${cut.top},${cut.width},${cut.height}|${veilOn ? `${veil.width}x${veil.height}` : "nov"}`;
    if (preview.dataset.sig === sig && preview.width === outW && preview.height === outH) return true;
    try {
      preview.width = outW;
      preview.height = outH;
      const ctx = preview.getContext("2d");
      if (!ctx) return false;
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(image, cut.left, cut.top, cut.width, cut.height, 0, 0, outW, outH);
      if (veilOn) {
        // veil 是按长边 1024 缩过的整图遮罩层，按同一比例取对应子块叠上去。
        const kx = veil.width / nw;
        const ky = veil.height / nh;
        ctx.drawImage(
          veil,
          cut.left * kx, cut.top * ky, cut.width * kx, cut.height * ky,
          0, 0, outW, outH,
        );
      }
      preview.dataset.sig = sig;
      return true;
    } catch {
      preview.dataset.sig = "";
      return false;
    }
  };

  // 决定舞台里显示什么：裁剪生效且裁剪层没打开 → 裁剪后的画面；其余 → 完整原图
  // （裁剪层打开时要能看见框外区域重新框选）。返回 true 表示正在显示裁剪图。
  const applyDisplay = (rect) => {
    const editing = cropLayer.classList.contains("on");
    const sel = image.dataset.sel || "";
    const ready = image.complete && image.naturalWidth > 0;
    if (rect && !editing && ready && renderCropPreview(rect, sel)) {
      preview.hidden = false;
      image.hidden = true;
      veil.hidden = true;
      return true;
    }
    preview.hidden = true;
    if (ready) image.hidden = false;
    veil.hidden = !(node.__qgLoadVeilKey && node.__qgLoadVeilKey === sel) || !veil.width;
    return false;
  };

  const reflectCrop = () => {
    const rect = cropValue();
    clearCropBtn.hidden = !rect;
    // 裁剪按钮只在图片真正加载出来、且不在裁剪层里时可用：加载中/失败时点了没反应
    // （openCrop 要量图片盒子，量不到直接 return）。加载完成由图片的 load 事件再补一次。
    const ready = image.complete && image.naturalWidth > 0;
    cropBtn.disabled = cropLayer.classList.contains("on") || !ready;
    // 遮罩编辑器同样要等图真的能读：加载失败时点开只会看到一个空编辑器。
    editMask.disabled = !ready;
    applyDisplay(rect);
    // 裁剪层打开时选区框就是 cropFrame 自己；关闭后舞台直接显示裁剪图，不再另画虚线。
    if (cropLayer.classList.contains("on")) placeRect(cropFrame, cropDraft, pictureBox());
    drawMeta();
  };

  // 拖拽状态：mode=move 整体平移，mode=<角> 缩放某个角。frac 始终是 0~1。
  let cropDrag = null;
  let cropDraft = [0, 0, 1, 1];
  let cropRatio = null; // null=自由；否则为宽/高比（如 16/9）
  const MIN_FRAC = 0.02;

  const setDraft = (rect) => {
    cropDraft = rect;
    placeRect(cropFrame, cropDraft, pictureBox());
  };

  // 比例预设：把「实际宽/高」换成归一化坐标里的 w/h（乘图片高/宽）。
  // 保持当前框的中心和面积，钳回图内；自由档只清状态、不动框。
  const selectRatio = (aspect) => {
    cropRatio = aspect;
    ratioButtons.forEach((btn, i) => btn.classList.toggle("active", RATIOS[i].value === aspect));
    const box = pictureBox();
    if (!box || aspect === null) return;
    const norm = aspect * box.height / box.width;
    const cur = cropDraft;
    const area = Math.max(MIN_FRAC * MIN_FRAC, cur[2] * cur[3]);
    let w = Math.sqrt(area * norm);
    let h = w / norm;
    const cap = 0.98;
    if (w > cap) { w = cap; h = w / norm; }
    if (h > cap) { h = cap; w = h * norm; }
    const cx = cur[0] + cur[2] / 2;
    const cy = cur[1] + cur[3] / 2;
    let x = cx - w / 2;
    let y = cy - h / 2;
    x = Math.min(1 - w, Math.max(0, x));
    y = Math.min(1 - h, Math.max(0, y));
    setDraft([x, y, w, h]);
  };
  ratioButtons.forEach((btn, i) => {
    btn.addEventListener("click", () => selectRatio(RATIOS[i].value));
  });

  const onCropMove = (event) => {
    if (!cropDrag) return;
    const box = pictureBox();
    if (!box) return;
    // box 是面板局部 CSS 像素，鼠标位移是屏幕像素；画布缩放时要换算回同一口径。
    const k = app.canvas.ds?.scale || 1;
    const dx = (event.clientX - cropDrag.x) / (box.width * k);
    const dy = (event.clientY - cropDrag.y) / (box.height * k);
    const [x0, y0, w0, h0] = cropDrag.start;
    let [x, y, w, h] = [x0, y0, w0, h0];
    if (cropDrag.mode === "move") {
      x = Math.min(1 - w, Math.max(0, x0 + dx));
      y = Math.min(1 - h, Math.max(0, y0 + dy));
    } else {
      // 按角拖：固定对侧那条边，只动当前角。
      const right = x0 + w0;
      const bottom = y0 + h0;
      if (cropDrag.mode.includes("w")) {
        x = Math.min(right - MIN_FRAC, Math.max(0, x0 + dx));
        w = right - x;
      } else {
        w = Math.min(1 - x0, Math.max(MIN_FRAC, w0 + dx));
      }
      if (cropDrag.mode.includes("n")) {
        y = Math.min(bottom - MIN_FRAC, Math.max(0, y0 + dy));
        h = bottom - y;
      } else {
        h = Math.min(1 - y0, Math.max(MIN_FRAC, h0 + dy));
      }
      if (cropRatio) {
        // 锁定比例：以变化幅度更大的轴为主导，另一轴按比例跟随。
        const norm = cropRatio * box.height / box.width;
        const west = cropDrag.mode.includes("w");
        const north = cropDrag.mode.includes("n");
        const maxW = west ? right : 1 - x0;
        const maxH = north ? bottom : 1 - y0;
        const relW = Math.abs(w - w0) / Math.max(w0, 0.001);
        const relH = Math.abs(h - h0) / Math.max(h0, 0.001);
        let nw, nh;
        if (relW >= relH) { nw = w; nh = nw / norm; }
        else { nh = h; nw = nh * norm; }
        const minW = Math.max(MIN_FRAC, MIN_FRAC * norm);
        // 先把宽的上限按"高度还放得下多少"压一刀：极窄比例（如超宽图配 1:9）下
        // 最小尺寸可能比可用空间还大，只按宽/高各自钳会互相顶，把框推出图片。
        // 边界优先，可用空间不足时允许小于 MIN_FRAC，但框绝不越出图片。
        const fitW = Math.min(maxW, maxH * norm);
        nw = Math.min(fitW, Math.max(Math.min(fitW, minW), nw));
        nh = nw / norm;
        w = nw;
        h = nh;
        x = west ? right - nw : x0;
        y = north ? bottom - nh : y0;
      }
    }
    setDraft([x, y, w, h]);
    event.preventDefault();
  };

  const endCropDrag = () => {
    if (!cropDrag) return;
    cropDrag = null;
    document.removeEventListener("pointermove", onCropMove, true);
    document.removeEventListener("pointerup", endCropDrag, true);
    document.removeEventListener("pointercancel", endCropDrag, true);
  };

  const beginCropDrag = (mode, event) => {
    event.preventDefault();
    event.stopPropagation();
    endCropDrag();
    cropDrag = { mode, start: [...cropDraft], x: event.clientX, y: event.clientY };
    // capture 阶段：ComfyUI 画布会 stopPropagation，冒泡阶段收不到移动。
    document.addEventListener("pointermove", onCropMove, true);
    document.addEventListener("pointerup", endCropDrag, true);
    document.addEventListener("pointercancel", endCropDrag, true);
  };

  cropFrame.addEventListener("pointerdown", (event) => {
    // 只认主键：右键在裁剪框上要留给画布的节点菜单，也不该开始拖框。
    if (event.button !== 0) return;
    const handle = event.target.closest(".qgtools-load-crop-handle");
    beginCropDrag(handle ? handle.dataset.h : "move", event);
  });

  const closeCrop = () => {
    endCropDrag();
    cropLayer.classList.remove("on");
    ratioBar.hidden = true;
    cropHint.hidden = true;
    cropActions.hidden = true;
    row.hidden = false;
    editRow.hidden = false;
    // 退出裁剪层：有裁剪就回到裁剪画面，没有就整图（裁剪按钮可用与否在 reflectCrop 里重设）。
    reflectCrop();
  };

  const commitCrop = (rect) => {
    const target = widgetOf(node, "crop");
    if (target) {
      const value = rect
        ? JSON.stringify({ image: String(valueOf(node, "image") ?? ""), rect })
        : "";
      commitWidgetValue(node, target, value, app.canvas);
    }
    node.__qgLoadBust = (node.__qgLoadBust ?? 0) + 1;
    notifyQgChange();
    closeCrop();
  };

  cropOk.addEventListener("click", () => commitCrop(cropDraft));
  cropCancel.addEventListener("click", closeCrop);
  cropReset.addEventListener("click", () => {
    selectRatio(null);
    setDraft([0, 0, 1, 1]);
  });

  const clearCrop = () => commitCrop(null);

  const openCrop = () => {
    if (!image.complete || !image.naturalWidth) return;
    const saved = cropValue();
    // 预览正显示裁剪图时先切回完整原图：框选要看得见框外，几何也要按原图量。
    // 先亮出比例条/提示/按钮行，stage 会被挤矮一点，随后 placeRect 按新几何摆框。
    cropLayer.classList.add("on");
    ratioBar.hidden = false;
    cropHint.hidden = false;
    cropActions.hidden = false;
    // 裁剪时藏起选图/上传行和底部的裁剪按钮行：前者换不了图，后者点不着（本就在裁剪态），
    // 留着只占位置、压小图片和裁剪框。
    row.hidden = true;
    editRow.hidden = true;
    applyDisplay(saved);
    selectRatio(null);
    setDraft(saved ?? [0, 0, 1, 1]);
    cropBtn.disabled = true;
    drawMeta();
    placeRect(cropFrame, cropDraft, pictureBox());
  };

  // 节点移除时把拖拽监听收干净，别在 document 上留孤儿。
  const cleanupCropDrag = () => {
    endCropDrag();
    cropLayer.classList.remove("on");
    ratioBar.hidden = true;
    cropHint.hidden = true;
    cropActions.hidden = true;
    row.hidden = false;
    editRow.hidden = false;
  };

  async function openEditor() {
    const selection = String(valueOf(node, "image") ?? "");
    if (!selection) return;
    const module = maskEditor ?? (await loadMaskEditor());
    if (!module) {
      note.textContent = zhPair(
        "Mask editor could not be loaded. Refresh the page and try again.",
        "遮罩编辑器没有加载出来，刷新页面再试。",
      );
      return;
    }
    // 画面用副本（不透明），遮罩另从成品自己的 alpha 里读回来 —— 这样二次编辑
    // 既能看见画面，又接着上次的遮罩改。
    const flat = pictureOf(selection);
    const view = flat === selection ? null : viewOf(selection);
    // 类型从原始值取：output 项带 " [output]" 注解，写死 input 会 404。
    const sourceType = imageType(selection);
    module.openMaskEditor({
      title: zh("Edit mask"),
      name: selection,
      imageUrl: imageUrl(flat, node.__qgLoadBust, sourceType),
      maskUrl: flat === selection ? null : imageUrl(selection, node.__qgLoadBust, sourceType),
      viewUrl: view ? imageUrl(view, node.__qgLoadBust, sourceType) : null,
      // 上次选的颜色、透明度和输出档位跟着打开，别每次都回到绿色 50% 仅遮罩。
      tint: valueOf(node, "tint_color", "green"),
      alpha: Number(valueOf(node, "tint_alpha", 50)),
      tintOutput: valueOf(node, "tint_output", false) === true,
      onSaved: adoptSaved,
    });
  }

  function drawMeta() {
    const natural = node.__qgLoadNatural;
    if (!natural) return;
    let width = natural.width;
    let height = natural.height;
    // 裁剪生效且没在裁剪层里操作时，底栏显示裁后的输出尺寸（与后端切出来的
    // 像素一致，不是估算值）；打开裁剪层看的是完整原图，就显示原图尺寸。
    const rect = cropValue();
    if (rect && !cropLayer.classList.contains("on")) {
      const cut = cropPixels(rect, natural.width, natural.height);
      width = cut.width;
      height = cut.height;
    }
    size.textContent = `${width} × ${height}`;
    note.textContent = "";
  }

  // 上传串行化：拖放和点上传按钮可能同时来，两个 fetch 并发时后写回的那个会
  // 覆盖前一个的选择，aria-busy 也会被先完成的那个提前解开。三条入口（按钮、
  // 面板拖放、标题栏拖放）统一走这里。
  let uploadBusy = false;
  const runUpload = async (file) => {
    if (!file) return false;
    if (uploadBusy) {
      showToast({
        severity: "warning",
        detail: zhPair("An upload is already in progress.", "正在上传，请稍候再拖。"),
      });
      return false;
    }
    uploadBusy = true;
    upload.setAttribute("aria-busy", "true");
    try {
      await uploadImage(node, file);
      notifyQgChange();
      sync();
      return true;
    } catch (error) {
      note.textContent = error?.message || String(error);
      return false;
    } finally {
      uploadBusy = false;
      upload.removeAttribute("aria-busy");
    }
  };

  fileInput.addEventListener("change", async () => {
    const file = fileInput.files?.[0];
    // 先清 input：忙时被拒的那次也要清，否则下次选同一文件不会触发 change。
    fileInput.value = "";
    if (file) await runUpload(file);
  });

  // 刷新 output：与 ComfyUI 自带 LoadImageOutput 的 remote.refresh_button 同一口径
  // —— 拉 /internal/files/output（按修改时间倒序），把第一张（最新）选上。
  // 只替换列表里的 output 段，input 项和用户上传的成品都留着。
  let refreshBusy = false;
  refresh.addEventListener("click", async () => {
    if (refreshBusy) return;
    refreshBusy = true;
    refresh.setAttribute("aria-busy", "true");
    try {
      const url = typeof api.internalURL === "function"
        ? api.internalURL("/files/output")
        : "/internal/files/output";
      const response = await fetch(url, { cache: "no-store" });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const listed = await response.json();
      // core 的 /internal/files/output 只列顶层、且不过滤文件类型（.latent 等
      // 也返回），本节点下拉却是「顶层 + 子目录、只列图片」。两处口径不同，
      // 刷新时按本节点的口径收口：
      //   1) 只把图片塞进下拉，避免最新一张恰好是 .latent 时被选中、加载失败；
      //   2) 只替换顶层的 output 项，core 接口根本不返回子目录项，别把下拉里
      //      已有的子目录项一起删掉（删了就再也刷不回来，除非重启）。
      const isOutputImage = (value) =>
        typeof value === "string" && OUTPUT_TAG_RE.test(value) &&
        IMAGE_NAME_RE.test(String(value).split("[")[0].trim());
      const outputs = Array.isArray(listed) ? listed.filter(isOutputImage) : [];
      const target = widgetOf(node, "image");
      const values = target?.options?.values;
      if (Array.isArray(values)) {
        for (let i = values.length - 1; i >= 0; i -= 1) {
          const text = String(values[i]);
          if (!OUTPUT_TAG_RE.test(text)) continue;
          const name = text.split("[")[0].trim();
          if (name.includes("/") || name.includes("\\")) continue; // 子目录项保留
          values.splice(i, 1);
        }
        for (const value of outputs) {
          if (!values.includes(value)) values.push(value);
        }
      }
      if (outputs.length) {
        // control_after_refresh: "first" —— 列表第一张就是最新生成的。
        if (target) commitWidgetValue(node, target, outputs[0], app.canvas);
        notifyQgChange();
        sync();
        showToast({
          severity: "info",
          detail: zhPair(
            `Output refreshed: ${outputs.length} image(s); newest selected.`,
            `输出已刷新：${outputs.length} 张，已选中最新一张。`,
          ),
        });
      } else {
        showToast({
          severity: "warning",
          detail: zhPair("No images in the output folder yet.", "输出目录里还没有图片。"),
        });
      }
    } catch (error) {
      note.textContent = error?.message || String(error);
    } finally {
      refreshBusy = false;
      refresh.removeAttribute("aria-busy");
    }
  });

  // 面板是 DOM widget，盖在画布上面：经典画布的 dragover/drop 只挂在 <canvas>
  // 上，拖到面板里根本走不到 node.onDragDrop —— 用户看到的就是「拖进去没反应」。
  // 所以面板自己接住图片：preventDefault 让浏览器允许投放，stopPropagation 让
  // 核心的画布落点处理器别再顺手新建一张 Load Image 节点。
  let dropHintTimer = null;
  const clearDropHint = () => {
    if (dropHintTimer) {
      clearTimeout(dropHintTimer);
      dropHintTimer = null;
    }
    root.classList.remove("qgtools-load-drop");
    dropHint.hidden = true;
  };
  const showDropHint = () => {
    root.classList.add("qgtools-load-drop");
    dropHint.hidden = false;
    // 从系统资源管理器拖进来时，按 Esc 取消页面收不到 dragend，只能靠超时收
    // 高亮；正常拖拽每 100~200ms 就有一次 dragover，1.5s 不会误清。
    if (dropHintTimer) clearTimeout(dropHintTimer);
    dropHintTimer = setTimeout(clearDropHint, 1500);
  };
  root.addEventListener("dragover", (event) => {
    if (!hasImageDrag(event)) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
    showDropHint();
  });
  root.addEventListener("dragleave", (event) => {
    // 面板内部子元素之间移动也会触发 dragleave；relatedTarget 还在面板里就别收。
    if (event.relatedTarget && root.contains(event.relatedTarget)) return;
    clearDropHint();
  });
  root.addEventListener("drop", async (event) => {
    const files = dragImageFiles(event);
    if (!files.length) return;
    event.preventDefault();
    event.stopPropagation();
    // 从标题栏一路拖进面板时，核心的 dragOverNode 还指着这个节点；面板把
    // drop 截了，核心的 drop handler 不会跑，这里自己清掉，别留到下次拖放。
    app.dragOverNode = null;
    clearDropHint();
    // 单图节点只认第一张，其余不会上传（提示由 toastOnlyFirstImage 说明）。
    const ok = await runUpload(files[0]);
    if (ok) toastOnlyFirstImage(files);
  });

  // 拖一张图到节点上就上传，跟核心的上传控件一致。返回 true 让画布的落点
  // 处理不再新建一个 Load Image 节点。这一支管标题栏/边缘（画布绘制的区域），
  // 面板区域由上面的 DOM 监听接管。
  node.onDragOver = (event) => hasImageDrag(event);
  node.onDragDrop = async (event) => {
    const files = dragImageFiles(event);
    const file = files[0];
    if (!file) return false;
    // 已经接住了：上传失败也不能返回 false，否则画布会按「本节点没处理」
    // 再走一遍 fallback 新建节点。
    await runUpload(file);
    toastOnlyFirstImage(files);
    return true;
  };
  root.addEventListener("pointerdown", (event) => {
    if (event.target.closest("button,select,input,label")) event.stopPropagation();
  });
  // 双击图打开编辑器：图就在那里，点它比找按钮快。
  // 裁剪层开着时双击（框内、把手或「应用」按钮上）是在操作裁剪框，不能弹遮罩编辑器。
  stage.addEventListener("dblclick", (event) => {
    event.preventDefault();
    event.stopPropagation();
    if (cropLayer.classList.contains("on")) return;
    // 图没加载出来（失败/加载中）双击舞台是空操作，不该弹一个空编辑器。
    if (!image.complete || !image.naturalWidth) return;
    if (valueOf(node, "image")) openEditor();
  });

  // 原生控件：`image` 换成选择器，`upload` 换成我们这一行里的按钮（两者都只
  // 是外观；widget 还在、还在 widgets_values 里，所以存档和右键遮罩编辑器不变）。
  // 🔴 `tint_output` / `tint_color` / `tint_alpha` 一起藏：颜色和浓度在编辑器底栏
  // 改，带色图开关收进右下角齿轮的浮层里（用户 2026-10-26 要求）。四个 widget 的
  // 值一个都没删 —— 后端照样收得到，编辑器存盘也照样回写。
  const hideNative = () => {
    hideWidget(widgetOf(node, "image"));
    hideWidget(widgetOf(node, "keep_alpha"));
    hideWidget(widgetOf(node, "upload"));
    hideWidget(widgetOf(node, "tint_output"));
    hideWidget(widgetOf(node, "tint_color"));
    hideWidget(widgetOf(node, "tint_alpha"));
    hideWidget(widgetOf(node, "crop"));
  };

  // 老存档的 widgets_values 是按位置排的：上一版的 `alpha`（combobox 字符串）会
  // 正好落在这一版 `keep_alpha` 的位置上。把字符串换算成布尔，别让「keep alpha」
  // 这种值被当成布尔真真假假地传进后端。
  const migrateLegacyValue = () => {
    const target = widgetOf(node, "keep_alpha");
    if (!target || typeof target.value === "boolean") return;
    const text = String(target.value ?? "").trim();
    const next = text === "true" || text === "keep alpha" || text === "keep picture";
    target.value = next;
    target.callback?.(next);
  };

  const widget = node.addDOMWidget(PANEL_WIDGET, PANEL_WIDGET, root, {
    serialize: false,
    hideOnZoom: false,
    getMinHeight: () => panelFloor(node),
  });
  keepDomWidgetWidthAuto(widget);
  widget.serialize = false;
  node.__qgLoadWidget = widget;
  fillNodeHeight(widget, {
    minWidth: MIN_WIDTH,
    minHeight: () => panelFloor(node),
    // 高度地板＝内容真实最小（面板不溢出所需），不是初始高度 —— 把初始的 405
    // 写在这里会让节点永远拖不矮。
    minNodeSize: [MIN_WIDTH, panelFloor(node)],
    exactMinWidth: true,
  });

  queueMicrotask(() => {
    // 核心的上传助手可能在我们之后才加控件。
    hideNative();
    suppressCoreImagePreview(node, () => sync());
    sync();
  });
  chainCallback(node, "onConfigure", function () {
    queueMicrotask(() => {
      migrateLegacyValue();
      hideNative();
      suppressCoreImagePreview(node, () => sync());
      // 🔴 存档重载 / 撤销（graph.configure）之后草稿已经失效：crop widget 可能被换掉，
      //    而 sync 对「同一张图」是保留裁剪层的，裁剪框会停在旧草稿上 —— 这时点「应用」
      //    就把刚撤销的裁剪原样写回去（2026-12-18 实测复现）。重载一律先退出裁剪层。
      cleanupCropDrag();
      sync();
    });
  });
  node.__qgLoadReflectCrop = reflectCrop;
  // 图片解码/换 src 是异步的：showPicture 当下可能还量不到 naturalWidth，
  // 加载完成后补一次，裁剪预览（和绿层）才不会停在上一步的状态。
  image.addEventListener("load", () => reflectCrop());
  // 经典画布拖节点边会改变图片显示区（图片盒子跟着伸缩），但不触发 Vue 外壳
  // 观察；虚线轮廓和正打开的裁剪框停在旧坐标就会对不上图。盯住 stage：尺寸
  // 一变就按当前图片显示区重画（都是绝对定位，不会反过来改 stage 的尺寸）。
  const cropGeometryObserver = typeof ResizeObserver === "function"
    ? new ResizeObserver(() => reflectCrop())
    : null;
  cropGeometryObserver?.observe(stage);
  chainCallback(node, "onRemoved", () => {
    // 浮层挂在 body 上，节点没了得自己收（不然留一个孤儿框在屏幕上）。
    closePop();
    clearDropHint();
    cleanupCropDrag();
    cropGeometryObserver?.disconnect();
    picker.dispose();
    unwatchVueShell(node);
  });

  watchVueShell(node, () => panelOf(node) ?? root, () => relayout(node));

  // 照 ComfyUI-AusBoss：只在创建时给一个初始尺寸，之后节点多大就是多大，
  // 谁都不再动 size —— 动一下就自激。
  // 初始 = 270 宽（同「导出图像」）× 405 高（2:3），内容地板比它矮时才抬到地板。
  node.setSize?.([
    Math.max(DEFAULT_WIDTH, Math.round(node.size?.[0] || 0)),
    Math.max(panelFloor(node), DEFAULT_HEIGHT),
  ]);
  sync();
}

async function uploadImage(node, file) {
  const body = new FormData();
  body.append("image", file, file.name);
  body.append("type", "input");
  const response = await api.fetchApi("/upload/image", { method: "POST", body });
  const text = await response.text();
  if (!response.ok) {
    let message = text;
    try { message = JSON.parse(text).error || text; } catch { /* 原样用文本 */ }
    throw new Error(message || "Upload failed.");
  }
  let result = {};
  try { result = JSON.parse(text); } catch { /* 只信 selection 的回退 */ }
  const selection = result.subfolder ? `${result.subfolder}/${result.name}` : String(result.name ?? file.name);
  const target = widgetOf(node, "image");
  if (target) {
    const list = target.options?.values;
    if (Array.isArray(list) && !list.includes(selection)) list.push(selection);
    commitWidgetValue(node, target, selection, app.canvas);
  }
  return selection;
}

// 面板接管了这两个控件的外观，所以在定义层就标 hidden：Nodes 2.0 会照着
// nodeData 重建控件和它自带的图片预览，只在活控件上藏不够（同 CropRotatePad）。
const HIDDEN_INPUTS = ["image", "keep_alpha", "tint_output", "tint_color", "tint_alpha", "crop"];

app.registerExtension({
  name: "QG.LoadImage",
  // 旧存档里这个节点有 7 个输出槽（彩色叠加 / 宽 / 高 / 帧数）。litegraph 在
  // configure 时会把存档里的槽补回来，光刷新页面修不掉 —— 所以趁图还没建起来
  // 先截断数据，并把从那些槽引出的线一起删掉（后端已经不返回它们，留着也是死线）。
  beforeConfigureGraph(graphData) {
    const nodes = graphData?.nodes;
    if (!Array.isArray(nodes)) return;
    const dropped = new Set();
    let trimmed = 0;
    for (const entry of nodes) {
      if (!entry || entry.type !== NODE_CLASS) continue;
      if (!Array.isArray(entry.outputs) || entry.outputs.length <= KEPT_OUTPUTS) continue;
      for (let index = KEPT_OUTPUTS; index < entry.outputs.length; index += 1) {
        const links = entry.outputs[index]?.links;
        if (Array.isArray(links)) links.forEach((id) => dropped.add(id));
      }
      entry.outputs = entry.outputs.slice(0, KEPT_OUTPUTS);
      trimmed += 1;
    }
    if (trimmed) {
      if (dropped.size && Array.isArray(graphData.links)) {
        graphData.links = graphData.links.filter((link) => {
          const id = Array.isArray(link) ? link[0] : link?.id;
          return !dropped.has(id);
        });
      }
      console.info("[QG-tools] 加载图像：%d 个节点带旧版多余输出槽，已截到两个", trimmed);
    }
  },
  beforeRegisterNodeDef(nodeType, nodeData) {
    if (nodeData?.name !== NODE_CLASS) return;
    hideInputsInDef(nodeData, HIDDEN_INPUTS);
    // 兜底：万一别的路径还在补旧槽（存档里 links 引用到的槽），这里直接拒绝。
    const addOutput = nodeType.prototype.addOutput;
    nodeType.prototype.addOutput = function (name) {
      if (Array.isArray(this.outputs) && this.outputs.length >= KEPT_OUTPUTS
          && LEGACY_OUTPUT_NAMES.has(String(name))) {
        return null;
      }
      return addOutput.apply(this, arguments);
    };
    chainCallback(nodeType.prototype, "onNodeCreated", function () {
      if (this.__qgLoadMounted) return;
      this.__qgLoadMounted = true;
      // 面板挂载失败也要在控制台喊一声：静默失败的样子是「原生控件全回来、
      // 按钮没了」，看起来像插件没装，实际是一行异常。
      try {
        mountPanel(this);
      } catch (error) {
        console.error("[QG-tools] load image panel failed to mount", error);
      }
    });
  },
});

// ── 核心加载节点的「编辑遮罩」─────────────────────────────────────────────
// QG_LoadImage 有自己面板上的按钮，核心的 Load Image / Load Image (Output) 只能
// 用官方那支编辑器 —— 而它保存时是**直接改写原图的 alpha**（server.py 的
// /upload/mask 把原文件重存一遍），画坏了没法回头。这两类节点选中的常常正是
// 想打遮罩的那张图，所以在右键菜单里补一项，用同一支编辑器（另存新文件、
// 原图一个字节不动）。
//
// 🔴 为什么是右键菜单而不是加控件：`addWidget` 加的东西会进 `widgets_values`，
//    等于往**别人的**存档里塞一个自家插件的值 —— 没装本插件的人打开那张图会多
//    出一列没人认识的数据，还可能顶掉后面的控件。菜单项不参与序列化，零副作用。
//
// 🔴 为什么能直接改核心节点的 COMBO 值：核心 `LoadImage.VALIDATE_INPUTS` 只问
//    `folder_paths.exists_annotated_filepath(image)`（文件在不在），不看它在哪个
//    目录。所以成品留在 input/clipspace、值写 "clipspace/qg-painted-….png" 一样
//    跑得通，不用把文件塞进 output 去污染用户的产图目录。
//
// 实测（8199 真机 /prompt）：`"0.jpg [input]"`、`"clipspace/qg-painted-x.png"`
// 都能过校验并跑通；`"nope-xyz.png [output]"` 被拒（文件不存在）。
const CORE_LOADERS = new Set(["LoadImage", "LoadImageOutput"]);

function coreImageWidget(node) {
  return node?.widgets?.find((widget) => widget?.name === "image") ?? null;
}

// 改值必须走 `widget.callback`：Nodes 2.0 里控件是 Vue 组件，光赋 `value` 不会
// 刷新显示，用户会以为没保存。
function setCoreImage(node, value) {
  const widget = coreImageWidget(node);
  if (!widget) return;
  widget.value = value;
  try {
    widget.callback?.(value, app.canvas, node, [0, 0]);
  } catch (error) {
    console.warn("[QG-tools] core image widget callback failed", error);
  }
  node.setDirtyCanvas?.(true, true);
  app.graph?.setDirtyCanvas?.(true, true);
  notifyQgChange();
}

async function openCoreEditor(node) {
  const selection = String(coreImageWidget(node)?.value ?? "");
  if (!selection) {
    showToast({
      severity: "warn",
      detail: zhPair("Pick an image first, then edit its mask.", "先选一张图，再编辑遮罩。"),
    });
    return;
  }
  const module = maskEditor ?? (await loadMaskEditor());
  if (!module) {
    showToast({
      severity: "error",
      detail: zhPair(
        "Mask editor could not be loaded. Refresh the page and try again.",
        "遮罩编辑器没有加载出来，刷新页面再试。",
      ),
    });
    return;
  }
  // 画面用原图副本（不透明），遮罩从成品自己的 alpha 读回来 —— 二次编辑接着改。
  // 🔴 type 要从**原始值**上取：它可能指着 output（核心节点）也可能是 input 里的
  //    成品，剥掉注解尾之后就看不出区别了。
  const type = imageType(selection);
  const flat = pictureOf(selection);
  const view = flat === selection ? null : viewOf(selection);
  module.openMaskEditor({
    title: zh("Edit mask"),
    name: selection,
    imageUrl: imageUrl(flat, undefined, type),
    maskUrl: flat === selection ? null : imageUrl(selection, undefined, type),
    viewUrl: view ? imageUrl(view, undefined, type) : null,
    // 核心节点没有 tint_output / tint_color / tint_alpha 三件套，所以颜色强度
    // 用编辑器默认值。成品 PNG 本身已经把颜色烘进去了，再打开还是那个颜色。
    onSaved: (stored) => setCoreImage(node, stored),
  });
}

app.registerExtension({
  name: "QG.CoreImageMask",
  // 用 litegraph 原生的 `getExtraMenuOptions`（节点级扩展点），不去补
  // `LGraphCanvas.prototype.getNodeMenuOptions` —— 后者已被核心标为 deprecated，
  // 控制台会直接点名我们的扩展，而且核心换实现时会静默失效。
  beforeRegisterNodeDef(nodeType, nodeData) {
    const kind = String(nodeData?.name ?? "");
    if (!CORE_LOADERS.has(kind)) return;
    chainCallback(nodeType.prototype, "getExtraMenuOptions", function (canvas, options) {
      if (!Array.isArray(options)) return;
      // 追加在末尾：别的插件（BlueBox / KOOK / rgthree）也在这张菜单里插条目，
      // 抢位置只会让顺序随加载时间变。
      options.push({
        content: zhPair("Edit mask (QG-tools)", "编辑遮罩（QG-tools）"),
        callback: () => {
          void openCoreEditor(this);
        },
      });
    });
  },
});

console.log("[QG-tools] load image node ready");
