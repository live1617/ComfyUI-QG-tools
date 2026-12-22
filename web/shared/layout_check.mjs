// 画布布局体检的纯逻辑层：只吃普通对象（数字与数组），不碰 DOM、不引入
// ComfyUI，所以能在 node 下直接跑断言（tools/_check_layout_check.mjs）。
// web/layout_check/index.js 负责把画布读成这里的结构、展示结果并跳转；
// 这里不移动任何节点，也不改图数据。
//
// 图数据（画布坐标）：
//   nodes:  [{ id, x, y, w, h, titleH?, grows?, role? }]
//           x / y 是节点主体左上角；标题栏在主体上方，高 titleH（默认 30，
//           无标题栏传 0）。grows=true 表示运行后可能会自己变高（预览 / 保存）。
//           role 为 "reroute" 的中转点、说明卡 / 标注框另有标记：
//           "reroute" | "note" | "callout" | null。
//   groups: [{ id, x, y, w, h }]
//   links:  [{ id, from, to, points: [[x, y], ...] }]
//           points 依次是输出口、沿途折点（Reroute）、输入口。
//   linkStyle: "spline" | "straight" | "linear"（缺省 spline）
//   zoom:     画布缩放（只给顶层图传）
//   topLevel: 是否顶层图（决定检不检查说明卡）
//   note:     { state: "ok" | "empty" | "none", id? }（只给顶层图）

export const TITLE_BAR = 30;
// 预览 / 保存节点跑完后可能长高这么多，下面的节点离它太近就会被盖住。
export const GROW_CLEARANCE = 300;
// 连线的路线跑到起点节点左边这么多之外，就算「往回绕」。
export const BACKWARD_SLACK = 10;
// 低于这个缩放，ComfyUI 就停止绘制节点上的文字了。
export const READABLE_ZOOM = 0.6;
// 列表里的排列顺序：先列最挡视线的（重叠 / 挡线），再列分组 / 缩放 / 说明卡。
export const ISSUE_ORDER = [
  "overlap",
  "group-overlap",
  "under-grower",
  "wire-behind-node",
  "wire-backward",
  "no-groups",
  "loose-node",
  "zoom",
  "no-note",
];

const num = (value, fallback = 0) => {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
};
const nonNeg = (value) => Math.max(0, value);
const rank = (kind) => {
  const index = ISSUE_ORDER.indexOf(kind);
  return index < 0 ? ISSUE_ORDER.length : index;
};

// 节点外框（含标题栏）：[left, top, right, bottom]。
export function nodeBounds(node, defaultTitle = TITLE_BAR) {
  const x = num(node?.x);
  const y = num(node?.y);
  const title = Number.isFinite(node?.titleH) ? nonNeg(node.titleH) : nonNeg(num(defaultTitle));
  return [x, y - title, x + nonNeg(num(node?.w)), y + nonNeg(num(node?.h))];
}

export function groupBounds(group) {
  const x = num(group?.x);
  const y = num(group?.y);
  return [x, y, x + nonNeg(num(group?.w)), y + nonNeg(num(group?.h))];
}

// 两个矩形的重叠宽高（≤0 表示没碰上）。
export function overlapSize(a, b) {
  return {
    width: Math.min(a[2], b[2]) - Math.max(a[0], b[0]),
    height: Math.min(a[3], b[3]) - Math.max(a[1], b[1]),
  };
}

export function overlaps(a, b, slack = 1) {
  const size = overlapSize(a, b);
  return size.width > slack && size.height > slack;
}

// inner 是否完全落在 outer 里（允许 slack 的误差）。
export function encloses(outer, inner, slack = 1) {
  return (
    inner[0] >= outer[0] - slack &&
    inner[1] >= outer[1] - slack &&
    inner[2] <= outer[2] + slack &&
    inner[3] <= outer[3] + slack
  );
}

// 若干矩形的最小外接框；没有矩形返回 null。
export function hull(rects) {
  const list = (rects ?? []).filter(Boolean);
  if (!list.length) return null;
  let left = Infinity;
  let top = Infinity;
  let right = -Infinity;
  let bottom = -Infinity;
  for (const rect of list) {
    if (rect[0] < left) left = rect[0];
    if (rect[1] < top) top = rect[1];
    if (rect[2] > right) right = rect[2];
    if (rect[3] > bottom) bottom = rect[3];
  }
  return [left, top, right, bottom];
}

// 把一个连线路线按画法采样成一串点：
//   spline：每段是水平切线出门、水平切线进门的贝塞尔曲线；
//   straight / linear：直线分段。
export function sampleWire(points, style = "spline", steps = 16) {
  const list = (Array.isArray(points) ? points : [])
    .filter(
      (point) =>
        Array.isArray(point) &&
        point.length >= 2 &&
        Number.isFinite(Number(point[0])) &&
        Number.isFinite(Number(point[1])),
    )
    .map((point) => [Number(point[0]), Number(point[1])]);
  if (list.length < 2) return list;
  const per = Math.max(1, Math.min(64, Math.floor(num(steps, 16)) || 16));
  const out = [list[0]];
  for (let i = 1; i < list.length; i += 1) {
    const [ax, ay] = list[i - 1];
    const [bx, by] = list[i];
    if (style === "straight" || style === "linear") {
      for (let s = 1; s <= per; s += 1) {
        const t = s / per;
        out.push([ax + (bx - ax) * t, ay + (by - ay) * t]);
      }
      continue;
    }
    const bend = Math.max(24, Math.abs(bx - ax) * 0.5 + Math.abs(by - ay) * 0.08);
    const c1x = ax + bend;
    const c1y = ay;
    const c2x = bx - bend;
    const c2y = by;
    for (let s = 1; s <= per; s += 1) {
      const t = s / per;
      const u = 1 - t;
      const w0 = u * u * u;
      const w1 = 3 * u * u * t;
      const w2 = 3 * u * t * t;
      const w3 = t * t * t;
      out.push([
        w0 * ax + w1 * c1x + w2 * c2x + w3 * bx,
        w0 * ay + w1 * c1y + w2 * c2y + w3 * by,
      ]);
    }
  }
  return out;
}

const pointInside = (point, rect, inset = 2) =>
  point[0] > rect[0] + inset &&
  point[0] < rect[2] - inset &&
  point[1] > rect[1] + inset &&
  point[1] < rect[3] - inset;

const besideNote = (rect, noteRects) =>
  noteRects.some((note) => rect[0] >= note[0] && rect[2] <= note[2] + 1);

// 检查一张图，返回问题列表（按 ISSUE_ORDER 排好）。每条问题都带：
//   kind, nodes(节点 id 列表), groups(分组 id 列表), focus(跳转用的外接框 [x0,y0,x1,y1] | null)
// 不同 kind 还带各自的补充字段（behind / wires / links / gap / zoom / empty）。
export function inspectGraph(spec, options = {}) {
  const titleH = num(options.titleH, TITLE_BAR);
  const growRoom = Math.max(0, num(options.growRoom, GROW_CLEARANCE));
  const slack = Math.max(0, num(options.backwardSlack, BACKWARD_SLACK));
  const minZoom = num(options.minZoom, READABLE_ZOOM);

  const allNodes = (spec?.nodes ?? []).filter(
    (node) => node && node.id !== undefined && node.id !== null,
  );
  // 中转点（Reroute）只是连线的拐弯处，不参与布局检查。
  const nodes = allNodes.filter((node) => node.role !== "reroute");
  const groups = (spec?.groups ?? []).filter(
    (group) => group && group.id !== undefined && group.id !== null,
  );
  const links = Array.isArray(spec?.links) ? spec.links : [];

  const rects = new Map();
  for (const node of nodes) rects.set(node.id, nodeBounds(node, titleH));

  const issues = [];
  const addIssue = (kind, fields = {}) => {
    issues.push({ kind, nodes: [], groups: [], ...fields });
  };

  // 1. 节点互相重叠（标题栏也算节点的一部分）。
  const pairKey = (a, b) => `${String(a)}\u0001${String(b)}`;
  const overlappingPairs = new Set();
  for (let i = 0; i < nodes.length; i += 1) {
    for (let j = i + 1; j < nodes.length; j += 1) {
      const first = nodes[i];
      const second = nodes[j];
      const a = rects.get(first.id);
      const b = rects.get(second.id);
      if (!overlaps(a, b, 1)) continue;
      overlappingPairs.add(pairKey(first.id, second.id));
      overlappingPairs.add(pairKey(second.id, first.id));
      addIssue("overlap", {
        nodes: [first.id, second.id],
        focus: hull([a, b]),
      });
    }
  }

  // 2. 分组交叉（一个分组整个套在另一个分组里属于正常的嵌套，不算问题）。
  for (let i = 0; i < groups.length; i += 1) {
    for (let j = i + 1; j < groups.length; j += 1) {
      const a = groupBounds(groups[i]);
      const b = groupBounds(groups[j]);
      if (!overlaps(a, b, 1)) continue;
      if (encloses(a, b, 0) || encloses(b, a, 0)) continue;
      addIssue("group-overlap", {
        groups: [groups[i].id, groups[j].id],
        focus: hull([a, b]),
      });
    }
  }

  // 3. 运行后会变高的节点（预览 / 保存）下方留白不足。
  for (const grower of nodes) {
    if (grower.grows !== true) continue;
    const top = rects.get(grower.id);
    for (const other of nodes) {
      if (other === grower) continue;
      if (overlappingPairs.has(pairKey(grower.id, other.id))) continue;
      const below = rects.get(other.id);
      const sideBySide = Math.min(top[2], below[2]) - Math.max(top[0], below[0]);
      const gap = below[1] - top[3];
      if (sideBySide > 1 && gap >= -1 && gap < growRoom) {
        addIssue("under-grower", {
          nodes: [other.id, grower.id],
          gap: Math.max(0, Math.round(gap)),
          focus: hull([top, below]),
        });
      }
    }
  }

  // 4. 连线：被别的节点挡住、或往起点左边绕回去。
  // 同一对节点之间多根线（模型 + CLIP）只算一条，用 wires 计数。
  const style =
    spec?.linkStyle === "straight" || spec?.linkStyle === "linear"
      ? spec.linkStyle
      : "spline";
  const wireSteps = options.wireSteps ?? 16;
  const behindMap = new Map();
  const backwardMap = new Map();
  for (const link of links) {
    if (!link || link.id === undefined || link.from === undefined || link.to === undefined) {
      continue;
    }
    const points = sampleWire(link.points, style, wireSteps);
    if (points.length < 2) continue;
    const wireBox = hull(points.map((point) => [point[0], point[1], point[0], point[1]]));
    const fromRect = rects.get(link.from) ?? null;
    const toRect = rects.get(link.to) ?? null;

    const behind = [];
    for (const node of nodes) {
      if (node.id === link.from || node.id === link.to) continue;
      const rect = rects.get(node.id);
      if (points.some((point) => pointInside(point, rect, 2))) behind.push(node.id);
    }
    if (behind.length) {
      const key = `${String(link.from)}|${String(link.to)}|${behind.map(String).join(",")}`;
      const seen = behindMap.get(key);
      if (seen) {
        seen.wires += 1;
        seen.links.push(link.id);
        seen.focus = hull([seen.focus, wireBox]);
      } else {
        const issue = {
          kind: "wire-behind-node",
          nodes: [link.from, link.to, ...behind],
          groups: [],
          behind,
          links: [link.id],
          wires: 1,
          focus: hull([...behind.map((id) => rects.get(id)), wireBox]),
        };
        behindMap.set(key, issue);
        issues.push(issue);
      }
    }

    const limit = (fromRect ? fromRect[0] : points[0][0]) - slack;
    const goesBack = points.some((point, index) => index > 0 && point[0] < limit);
    if (goesBack) {
      const key = `${String(link.from)}|${String(link.to)}`;
      const seen = backwardMap.get(key);
      if (seen) {
        seen.wires += 1;
        seen.links.push(link.id);
        seen.focus = hull([seen.focus, wireBox]);
      } else {
        const issue = {
          kind: "wire-backward",
          nodes: [link.from, link.to],
          groups: [],
          links: [link.id],
          wires: 1,
          focus: hull([fromRect, toRect, wireBox]),
        };
        backwardMap.set(key, issue);
        issues.push(issue);
      }
    }
  }

  // 5. 分组：没分组时只提示一次「没有分组」；有分组时指出散落在外的节点。
  const contentNodes = nodes.filter(
    (node) => node.role !== "note" && node.role !== "callout",
  );
  if (contentNodes.length && !groups.length) {
    addIssue("no-groups", {
      focus: hull(nodes.map((node) => rects.get(node.id))),
    });
  } else if (contentNodes.length && groups.length) {
    const noteRects = nodes
      .filter((node) => node.role === "note")
      .map((node) => rects.get(node.id));
    const groupRects = groups.map(groupBounds);
    for (const node of nodes) {
      if (node.role === "note") continue;
      const rect = rects.get(node.id);
      if (node.role === "callout" && besideNote(rect, noteRects)) continue;
      if (groupRects.some((group) => encloses(group, rect, 1))) continue;
      addIssue("loose-node", { nodes: [node.id], focus: rect });
    }
  }

  // 6. 缩放太小（只查顶层图：当前视图）。
  if (spec?.topLevel) {
    const zoom = Number(spec?.zoom);
    if (Number.isFinite(zoom) && zoom > 0 && zoom < minZoom) {
      addIssue("zoom", { zoom: Math.round(zoom * 100) / 100 });
    }
  }

  // 7. 顶层图有没有一张填好的工作流说明卡。
  if (spec?.topLevel && contentNodes.length) {
    const state = spec?.note?.state === "ok"
      ? "ok"
      : spec?.note?.state === "empty"
        ? "empty"
        : "none";
    if (state !== "ok") {
      const noteId = spec?.note?.id;
      const noteRect =
        noteId !== undefined && noteId !== null && rects.has(noteId)
          ? rects.get(noteId)
          : null;
      addIssue("no-note", {
        empty: state === "empty",
        nodes: state === "empty" && noteId !== undefined && noteId !== null ? [noteId] : [],
        // 说明卡还没填时，点它可以选中那张卡；压根没有说明卡时只能当作一条提醒。
        focus: state === "empty" ? noteRect : null,
      });
    }
  }

  issues.sort((a, b) => rank(a.kind) - rank(b.kind));
  return issues;
}

// 多张图（顶层 + 子图）：entries 是 [{ path: ["子图名", ...], spec }]。
export function inspectAll(entries, options = {}) {
  const out = [];
  for (const entry of entries ?? []) {
    const path = Array.isArray(entry?.path) ? entry.path : [];
    const spec = entry?.spec ?? entry;
    for (const issue of inspectGraph(spec, options)) out.push({ ...issue, path });
  }
  return out.sort((a, b) => rank(a.kind) - rank(b.kind));
}

// 按 kind 分组，顺序跟 ISSUE_ORDER 一致：[[kind, [issue, ...]], ...]。
export function groupIssues(issues) {
  const map = new Map();
  for (const issue of issues ?? []) {
    const kind = issue?.kind ?? "unknown";
    if (!map.has(kind)) map.set(kind, []);
    map.get(kind).push(issue);
  }
  return [...map.keys()]
    .sort((a, b) => rank(a) - rank(b))
    .map((kind) => [kind, map.get(kind)]);
}

// 跳转时把目标框进画布左边那块没被面板占住的区域。
// view / panel 是屏幕坐标盒（left / top / width / height）；
// 返回画布本地坐标的 viewport [x, y, w, h]；没有面板或剩余太窄返回 null。
export function freeViewport(view, panel, margin = 16, minimum = 320) {
  if (!view || !(num(view.width) > 0) || !(num(view.height) > 0)) return null;
  if (!panel) return null;
  const freeWidth = Math.min(num(view.width), num(panel.left) - num(view.left) - margin);
  if (!(freeWidth >= minimum)) return null;
  return [0, 0, freeWidth, num(view.height)];
}
