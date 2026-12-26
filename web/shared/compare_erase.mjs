// 图像对比 · 橡皮擦模式的纯逻辑（QG-tools 自写实现）：这里不碰 DOM，画布和
// 按钮在 compare_erase_stage.mjs，所以这一份能单独 import 来测。
//
// 存的是笔画，不是位图：面板用笔画画预览，服务端用同一批笔画按原图尺寸拼出
// 要保存的混合图（nodes/_qg_compare_helpers.py 是同一套数字）。
// 一笔 = { o: 1 擦掉/0 画回, d: 笔宽(图上像素), s: 软度(0~100), p: [x0,y0,...] }。
//
// fitRect / toPicture / CHECKER 这几个几何与显示常量也被别的节点（遮罩编辑器）
// 复用，所以保留在这里导出。

import { BRUSH_SOFT_DEFAULT, clampBrushSize, clampSoft, steppedBrushSize } from "./brush.mjs?v=202612252314";
import { zhPair } from "./zh.mjs?v=202612252314";

// 画笔本身就是全包共用那一支。
export {
  ADJUST_DEAD_ZONE,
  ADJUST_TURN,
  adjustAxis,
  adjustedBrush,
  brushCore,
  brushSigma,
  clampSoft,
  moveAdjust,
  startAdjust,
  steppedSoft,
} from "./brush.mjs?v=202612252314";

export const ERASE_SIZE = [2, 2000];
export const ERASE_MAX_STROKES = 400;
export const ERASE_MAX_STROKE_POINTS = 600;
export const ERASE_MAX_POINTS = 40000;
export const ERASE_OUTSIDE = 4096;
export const ERASE_SOFT_DEFAULT = BRUSH_SOFT_DEFAULT;
// 面板预览用的遮罩，长边最多这么大；保存的混合图与它无关（服务端按原尺寸重画）。
export const PREVIEW_SIDE = 2048;

const HARD_POINT_LIMIT = 20000;
const clamp = (value, low, high) => Math.min(high, Math.max(low, value));

export function clampSize(value) {
  return clampBrushSize(value, ERASE_SIZE);
}

// 一张图打开时笔多大：约长边的二十四分之一。
export function defaultBrushSize(width, height) {
  const side = Math.max(Number(width) || 0, Number(height) || 0);
  return side > 0 ? clampSize(Math.round(side / 24) * 2) : 64;
}

export function normalizeTop(value) {
  return value === "B" ? "B" : "A";
}

// 校验存下来的一笔；不是笔画的东西一律 null（工作流存的是别人写的文本）。
export function cleanStroke(raw, width, height) {
  const path = raw?.p;
  if (!Array.isArray(path) || path.length < 2 || path.length % 2) return null;
  if (path.length / 2 > ERASE_MAX_STROKE_POINTS) return null;
  const points = [];
  for (let i = 0; i < path.length; i += 2) {
    const x = Number(path[i]);
    const y = Number(path[i + 1]);
    if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
    points.push(
      clamp(Math.round(x), -ERASE_OUTSIDE, width + ERASE_OUTSIDE),
      clamp(Math.round(y), -ERASE_OUTSIDE, height + ERASE_OUTSIDE),
    );
  }
  return { o: raw.o === 0 ? 0 : 1, d: clampSize(raw.d), s: clampSoft(raw.s), p: points };
}

export function pointCount(strokes) {
  return strokes.reduce((total, stroke) => total + stroke.p.length / 2, 0);
}

// 再添一笔还塞得下吗？
export function strokeFits(strokes, stroke) {
  if (strokes.length + 1 > ERASE_MAX_STROKES) return false;
  return pointCount(strokes) + stroke.p.length / 2 <= ERASE_MAX_POINTS;
}

// 节点随工作流存下的笔迹：笔画 + 它们画在多大尺寸的图上。尺寸不同就丢掉。
export function readPaint(raw, width, height) {
  const empty = { w: width, h: height, strokes: [] };
  if (!raw || raw.w !== width || raw.h !== height || !Array.isArray(raw.strokes)) return empty;
  const strokes = [];
  for (const item of raw.strokes.slice(0, ERASE_MAX_STROKES)) {
    const stroke = cleanStroke(item, width, height);
    if (stroke && strokeFits(strokes, stroke)) strokes.push(stroke);
  }
  return { w: width, h: height, strokes };
}

function distanceToSegment(point, from, to) {
  const dx = to[0] - from[0];
  const dy = to[1] - from[1];
  const span = dx * dx + dy * dy;
  const along = span ? clamp(((point[0] - from[0]) * dx + (point[1] - from[1]) * dy) / span, 0, 1) : 0;
  return Math.hypot(point[0] - (from[0] + dx * along), point[1] - (from[1] + dy * along));
}

// 丢掉离「前后两点连线」不到 tolerance 的点（折线简化）；还超 limit 就再均匀稀一遍。
// 两端永远留着。
export function thinStroke(points, tolerance, limit = HARD_POINT_LIMIT) {
  if (points.length <= 2) return points.map((pair) => [pair[0], pair[1]]);
  const keep = new Uint8Array(points.length);
  keep[0] = 1;
  keep[points.length - 1] = 1;
  const spans = [[0, points.length - 1]];
  while (spans.length) {
    const [from, to] = spans.pop();
    let worst = 0;
    let at = -1;
    for (let i = from + 1; i < to; i += 1) {
      const distance = distanceToSegment(points[i], points[from], points[to]);
      if (distance > worst) { worst = distance; at = i; }
    }
    if (at >= 0 && worst > tolerance) {
      keep[at] = 1;
      spans.push([from, at], [at, to]);
    }
  }
  let kept = points.filter((_, i) => keep[i]);
  if (kept.length > limit) {
    const step = (kept.length - 1) / (limit - 1);
    kept = Array.from({ length: limit }, (_, i) => kept[Math.round(i * step)]);
  }
  return kept.map((pair) => [pair[0], pair[1]]);
}

// 指针移动时往笔画里加点：离上一点不到 gap 就不加（宽笔不需要那么密）。
export function extendStroke(points, x, y, gap) {
  const last = points[points.length - 1];
  if (last) {
    const dx = x - last[0];
    const dy = y - last[1];
    if (dx * dx + dy * dy < gap * gap) return false;
  }
  points.push([x, y]);
  return true;
}

// 指针留下的点收成一笔，坐标是图上像素。
export function makeStroke(points, { erase = true, size, soft }, width, height) {
  const d = clampSize(size);
  const thinned = thinStroke(points, Math.max(0.75, d / 40), ERASE_MAX_STROKE_POINTS);
  return cleanStroke({ o: erase ? 1 : 0, d, s: clampSoft(soft), p: thinned.flat() }, width, height);
}

// 一张图居中放进一个盒子时占哪块地方。
export function fitRect(boxWidth, boxHeight, width, height) {
  if (!(boxWidth > 0) || !(boxHeight > 0) || !(width > 0) || !(height > 0)) {
    return { left: 0, top: 0, width: 0, height: 0, scale: 0 };
  }
  const scale = Math.min(boxWidth / width, boxHeight / height);
  const fitWidth = width * scale;
  const fitHeight = height * scale;
  return { left: (boxWidth - fitWidth) / 2, top: (boxHeight - fitHeight) / 2, width: fitWidth, height: fitHeight, scale };
}

// 透明图铺在棋盘格上看，跟编辑软件一样。
export const CHECKER = { side: 8, light: "#4d4d4d", dark: "#383838" };

// 盒子里的一个位置换成图上的位置（图上像素）。
export function toPicture(fit, x, y) {
  if (!(fit?.scale > 0)) return null;
  return [(x - fit.left) / fit.scale, (y - fit.top) / fit.scale];
}

// 面板自己那张遮罩比原图小多少。
export function previewScale(width, height, cap = PREVIEW_SIDE) {
  const side = Math.max(width, height);
  return side > cap ? cap / side : 1;
}

// [ 和 ] 之后下一个笔宽。
export function steppedSize(size, up) {
  return steppedBrushSize(size, up, ERASE_SIZE);
}

// 默认文件名和长度上限（后端 nodes/_qg_compare_helpers.py 是同样两个）。
export const SAVE_NAME = "compare";
export const SAVE_NAME_MAX = 80;

// 名字框里能打进去的字符：只留字母数字空格点横线和下划线，目录永远混不进来。
// 开头必须是字母/数字/下划线 —— 后端 clean_save_name 的规则是 [\w][\w .\-]*，
// 开头的横线它一律拒。这里提前把开头那些非法字符去掉，免得界面看着正常、点保存却 400。
export function typedName(text) {
  return String(text ?? "")
    .replace(/[^\p{L}\p{N}_ .\-]/gu, "")
    .replace(/\.{2,}/g, ".")
    .replace(/^[^\p{L}\p{N}_]+/u, "")
    .slice(0, SAVE_NAME_MAX);
}

// 文件最后叫什么，给指针下面那行提示用。
export function nameHint(name, layers) {
  const base = typedName(name).trim().replace(/[ .]+$/, "") || SAVE_NAME;
  return layers
    ? zhPair(
      `${base}_00001.png, with ${base}_00001.psd and ${base}_00001_mask.png`,
      `${base}_00001.png，另加 ${base}_00001.psd 和 ${base}_00001_mask.png`
    )
    : `${base}_00001.png`;
}

// 点保存时发出去的东西：这轮运行那两张图的键（从不指名文件）+ 新文件名。
export function saveRequest({ pair, top, strokes, layers, name }) {
  return {
    pair: typeof pair === "string" ? pair : "",
    top: normalizeTop(top),
    strokes: strokes ?? [],
    layers: layers === true,
    name: typedName(name).trim(),
  };
}

// 保存完面板上说的那句。
export function savedMessage(files) {
  const names = (files ?? [])
    .map((file) => (file?.subfolder ? `${file.subfolder}/${file.filename}` : file?.filename))
    .filter(Boolean);
  if (!names.length) return zhPair("Saved.", "已保存。");
  return names.length > 1
    ? zhPair(
      `Saved ${names[0]}, with its PSD and mask, in the output folder.`,
      `已保存 ${names[0]}，连同它的 PSD 和遮罩，都在 output 目录里。`
    )
    : zhPair(`Saved ${names[0]} in the output folder.`, `已保存 ${names[0]}，在 output 目录里。`);
}

// 保存出来的文件做成图下面那排小链接，另一台机器上做的图也能从节点下载。
export function savedLinks(files) {
  return (files ?? []).filter((file) => file?.filename).map((file) => {
    const name = String(file.filename).toLowerCase();
    const label = name.endsWith("_mask.png") ? zhPair("MASK", "遮罩") : name.endsWith(".psd") ? "PSD" : "PNG";
    return { label, file };
  });
}
