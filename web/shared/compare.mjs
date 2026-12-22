// 图像对比面板的纯决策逻辑：不碰 DOM，只做判断和数值。DOM 接线都在
// web/image_compare/index.js，这样这一份能在浏览器里单独 import 来测。
//
// 面板模式沿用一个历史键名 "toggle" —— 它现在显示成 A / B 两个按钮，但老
// 工作流里存的是 toggle，必须照旧打开到当初那一侧。

export const COMPARE_MODES = ["slide", "toggle", "erase", "diff"];

// 以前有个「按住才显示」的模式 hold，早被 A/B 锁替代了。老存档里读到 hold 时
// 映射到 toggle，免得静默退回 slide。
const OLD_MODE = { hold: "toggle" };

export function normalizeCompareMode(value) {
  const mapped = OLD_MODE[value] ?? value;
  return COMPARE_MODES.includes(mapped) ? mapped : COMPARE_MODES[0];
}

// 面板下方的尺寸说明。两边一般一样大，报 A 就够；不一样时两个都报，不偷偷
// 偏袒其中一边。还没载入图时是空串。
export function compareSizeLabel(refs) {
  const a = refs?.a;
  const b = refs?.b;
  if (!(a?.width > 0) || !(a?.height > 0)) return "";
  const differs = b?.width > 0 && b?.height > 0 && (b.width !== a.width || b.height !== a.height);
  return differs ? `A ${a.width}×${a.height} · B ${b.width}×${b.height}` : `${a.width}×${a.height}`;
}

// 指针在台面上的位置，换算成 0..1。退化或非法的输入按 0 处理。
function fractionAt(pointerX, rectLeft, rectWidth) {
  const width = Number(rectWidth);
  if (!Number.isFinite(width) || width <= 0) return 0;
  const raw = (Number(pointerX) - Number(rectLeft)) / width;
  return Number.isFinite(raw) ? Math.max(0, Math.min(1, raw)) : 0;
}

// 滑动时给两侧边缘留 6% 的吸附区：指针太靠边就整张吸过去，不卡在半开的缝里。
// 离开画面（leaving）时直接吸到最近的那张整图。
export function slideFraction(pointerX, rectLeft, rectWidth, leaving = false) {
  const f = fractionAt(pointerX, rectLeft, rectWidth);
  if (leaving) return f < 0.5 ? 0 : 1;
  if (f <= 0.06) return 0;
  if (f >= 0.94) return 1;
  return f;
}

// 一个露出比例对应的裁剪 CSS。整张盖住的那边不画（showA/showB），整张显示时不裁剪。
// 浏览器整像素画图、却按小数位置裁切，台面宽度不是整数时裁过的 A 会比 B 少一像素，
// B 就在 A 右缘露出一条线；所以 >=1 直接返回 none。
export function compareClip(fraction) {
  const value = Number(fraction);
  const f = Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 0;
  return {
    clipPath: f >= 1 ? "none" : `inset(0 ${((1 - f) * 100).toFixed(2)}% 0 0)`,
    seamLeft: `${(f * 100).toFixed(2)}%`,
    seamVisible: f > 0 && f < 1,
    showA: f > 0,
    showB: f < 1,
  };
}

// 从一次运行的回执里取出每一对预览。图片列表会让节点跑多次，ComfyUI 把各次
// 预览按次序放进同一条消息；只给一批图时仍然只有一对。
export function findComparePairs(message) {
  const aList = message?.a_images ?? [];
  const bList = message?.b_images ?? [];
  const n = Math.min(aList.length, bList.length);
  const pairs = [];
  for (let i = 0; i < n; i += 1) {
    const a = aList[i];
    const b = bList[i];
    if (!a?.filename || !b?.filename) continue;
    const pair = typeof message?.pair?.[i] === "string" ? message.pair[i] : null;
    const name = typeof message?.save_name?.[i] === "string" ? message.save_name[i] : "";
    pairs.push({ a, b, pair, name });
  }
  return pairs;
}

// 老的单对入口：取第一对，没有就 null。
export function findCompareImages(message) {
  return findComparePairs(message)[0] ?? null;
}

// 模式开关落在哪个按钮上。擦除和差异各自占一个按钮；toggle 看锁的是哪侧。
export function compareSwitchValue(mode, showingB) {
  if (mode === "erase" || mode === "diff") return mode;
  if (mode === "toggle") return showingB ? "b" : "a";
  return "slide";
}

// 指针离开后停在 A 还是 B，作为节点属性随工作流存。老工作流没有这个属性，
// 先按连线推断，但打开存档时不写回，免得把每个老存档都标成已改。
export const REST_PROPERTY = "qg_compare_rest";

export function savedRestSide(value) {
  return value === "A" || value === "B" ? value : null;
}

// A / B 两个小标签骑在缝两侧，跟着缝走；只剩一张时居中放一个。某一侧窄到放不下
// 标签就不放，避免盖住缝。返回的是相对台面左边缘的像素偏移，null 表示不显示。
export function compareBadges(fraction, stageWidth, badgeWidth = 22, gap = 5) {
  const width = Number(stageWidth);
  if (!Number.isFinite(width) || width <= 0) return { a: null, b: null };
  const value = Number(fraction);
  const f = Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 0;
  const centred = Math.round((width - badgeWidth) / 2);
  if (f <= 0) return { a: null, b: centred };
  if (f >= 1) return { a: centred, b: null };
  const seam = f * width;
  const a = Math.round(seam - gap - badgeWidth);
  const b = Math.round(seam + gap);
  return { a: a >= 4 ? a : null, b: b + badgeWidth <= width - 4 ? b : null };
}

// target 是不是在 start 的上游？feeds(id) 列出连进节点 id 的那些节点 id。
function feedsUpstream(target, start, feeds) {
  if (target == null || start == null) return false;
  const seen = new Set([start]);
  const stack = [start];
  while (stack.length) {
    const node = stack.pop();
    for (const id of feeds(node) ?? []) {
      if (id == null || seen.has(id)) continue;
      if (id === target) return true;
      seen.add(id);
      stack.push(id);
    }
  }
  return false;
}

// 哪一路是「结果」，也就是指针离开后停在哪张。节点把 image_a 往下游送，所以
// 没别的线索时 A 是结果；若 A 的图恰好喂给生成 B 的那条链，说明接线反过来了，
// 结果就是 B。
//
// a、b 是两张图的来源 {id, slot}；graph.feeds(id) 列出上游 id，graph.inside(id)
// 打开 subgraph（在里面用同样的两个函数，外加 output(slot) 取子图输出来源）。
export function compareResultSide(a, b, graph) {
  // 两张图都出自同一个子图：答案要到子图里面找。
  for (let level = 0; a && b && a.id === b.id && level < 16; level += 1) {
    const inner = graph.inside?.(a.id);
    if (!inner) return "A";
    [a, b, graph] = [inner.output(a.slot), inner.output(b.slot), inner];
  }
  if (!a || !b || a.id === b.id) return "A";
  if (feedsUpstream(b.id, a.id, graph.feeds)) return "A";
  if (feedsUpstream(a.id, b.id, graph.feeds)) return "B";
  return "A";
}

// 一次运行里看第几对：换图时尽量留着当前位置，图少了就落到最后一对。
export function keepCompareIndex(index, count) {
  if (!(count > 0)) return 0;
  const whole = Number.isFinite(index) ? Math.trunc(index) : 0;
  return Math.min(Math.max(whole, 0), count - 1);
}

// 翻页：step 只认方向（±1），到头回绕。
export function stepCompareIndex(index, count, step) {
  if (!(count > 0)) return 0;
  const next = keepCompareIndex(index, count) + Math.sign(Number(step) || 0);
  return ((next % count) + count) % count;
}

export function compareStepLabel(index, count) {
  return count > 1 ? `${keepCompareIndex(index, count) + 1} / ${count}` : "";
}

// 差异高亮：通道差超过阈值才算变了（挡住 JPEG 噪声和 VAE 往返漂移）。
export const DIFF_THRESHOLD = 10;
// 小变化放大到看得见；到 255 / DIFF_GAIN 就满强度。
export const DIFF_GAIN = 4;
const DIFF_RGB = [69, 214, 203];

// 差异视图：同尺寸两张 RGBA，B 压成暗灰，变化像素按强度亮青色。
// 返回新像素和变化像素占比（0..1）。
export function diffPixels(a, b) {
  const out = new Uint8ClampedArray(a.length);
  let changed = 0;
  for (let i = 0; i < a.length; i += 4) {
    const delta = Math.max(
      Math.abs(a[i] - b[i]),
      Math.abs(a[i + 1] - b[i + 1]),
      Math.abs(a[i + 2] - b[i + 2]),
    );
    if (delta > DIFF_THRESHOLD) changed += 1;
    const lit = Math.min(1, (delta * DIFF_GAIN) / 255);
    const gray = (0.2126 * b[i] + 0.7152 * b[i + 1] + 0.0722 * b[i + 2]) * 0.3;
    out[i] = gray + (DIFF_RGB[0] - gray) * lit;
    out[i + 1] = gray + (DIFF_RGB[1] - gray) * lit;
    out[i + 2] = gray + (DIFF_RGB[2] - gray) * lit;
    out[i + 3] = 255;
  }
  return { pixels: out, changed: a.length ? changed / (a.length / 4) : 0 };
}

// 说明行上的变化占比句子。
export function diffLabel(changed, zh = false) {
  if (!(changed > 0)) return zh ? "没有变化" : "No change";
  const percent = changed * 100;
  const amount = percent < 0.1 ? "<0.1" : percent.toFixed(percent < 10 ? 1 : 0);
  return zh ? `${amount}% 像素变化` : `${amount}% changed`;
}

// 擦除工具行的差异叠加：变化处盖青色，越不同越不透明，相同处全透明。
// 阈值和增益跟 diffPixels 一致，两处亮起的是同一批像素。
export const DIFF_OVERLAY_ALPHA = 0.7;

export function diffOverlay(a, b) {
  const out = new Uint8ClampedArray(a.length);
  for (let i = 0; i < a.length; i += 4) {
    const delta = Math.max(
      Math.abs(a[i] - b[i]),
      Math.abs(a[i + 1] - b[i + 1]),
      Math.abs(a[i + 2] - b[i + 2]),
    );
    if (delta <= DIFF_THRESHOLD) continue;
    out[i] = DIFF_RGB[0];
    out[i + 1] = DIFF_RGB[1];
    out[i + 2] = DIFF_RGB[2];
    out[i + 3] = 255 * DIFF_OVERLAY_ALPHA * Math.min(1, (delta * DIFF_GAIN) / 255);
  }
  return out;
}
