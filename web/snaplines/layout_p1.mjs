// QG Arrange P1 纯几何逻辑（2026-12-29 自写）
// 无 DOM / 无 LiteGraph 依赖，供 web/snaplines/index.js 与离线单测共用。
// 所有矩形都是「视觉轮廓」（含节点标题条），因此沿任一轴步进时不吃标题条间距。

export const LAYOUT_P1_VERSION = "20261229";

const EPS = 1e-6;

const num = (v, fallback = 0) => (Number.isFinite(v) ? v : fallback);

export function overlaps(a, b) {
  return a.x < b.x + b.w - EPS && a.x + a.w > b.x + EPS &&
         a.y < b.y + b.h - EPS && a.y + a.h > b.y + EPS;
}

// ---------- 1. 匹配最大 / 最小（按面积统一宽高） ----------
export function sizeRectsP1(rects, how) {
  if (!rects.length) return [];
  if (how !== "largest" && how !== "smallest") {
    const ws = rects.map((r) => r.w);
    const hs = rects.map((r) => r.h);
    const w = how === "widest" ? Math.max(...ws) : how === "narrowest" ? Math.min(...ws) : null;
    const h = how === "tallest" ? Math.max(...hs) : how === "shortest" ? Math.min(...hs) : null;
    return rects.map((r) => ({ w: w ?? r.w, h: h ?? r.h }));
  }
  const area = (r) => r.w * r.h;
  const pick = how === "largest"
    ? rects.reduce((a, b) => (area(b) > area(a) ? b : a))
    : rects.reduce((a, b) => (area(b) < area(a) ? b : a));
  return rects.map(() => ({ w: pick.w, h: pick.h }));
}

// ---------- 2. 各自收紧到最小尺寸（只缩不放） ----------
// units: [{ rect, least:[minW,minH], extra:[dw,dh], eligible }];
// least 来自 computeSize()，extra 是视觉轮廓比 size 多出的宽高。
export function tightenRects(units) {
  return units.map((u) => {
    if (!u.eligible || !u.rect) return u.rect ? { w: u.rect.w, h: u.rect.h } : null;
    const targetW = Math.max(num(u.least?.[0], 0) + num(u.extra?.[0], 0), 0);
    const targetH = Math.max(num(u.least?.[1], 0) + num(u.extra?.[1], 0), 0);
    return {
      w: Math.max(0, Math.min(u.rect.w, targetW)),
      h: Math.max(0, Math.min(u.rect.h, targetH)),
    };
  });
}

// ---------- 3. 尺寸调整后推开新产生的重叠 ----------
// before/after 为同一批被改尺寸的视觉矩形；neighbours 是画布上其它矩形
// （带 fixed:true 的不动，此时改为推对应的被调整矩形）。
// 只处理「原本不重叠、改完才重叠」的对象，保留用户原有的有意叠放。
export function resolveSizeOverlaps({ before, after, neighbours, pad = 12, rounds = 8 }) {
  const p = Math.max(0, num(pad, 12));
  const resized = (after || []).map((r) => ({ ...r }));
  const beforeResized = (before || []).map((r) => ({ ...r }));
  const neigh = (neighbours || []).map((r) => ({ ...r, fixed: !!r.fixed }));
  const nShift = neigh.map(() => ({ x: 0, y: 0 }));
  const rShift = resized.map(() => ({ x: 0, y: 0 }));
  const shifted = (r, s) => ({ x: r.x + s.x, y: r.y + s.y, w: r.w, h: r.h });

  const escape = (mover, blocker, padX, padY) => {
    // 把 mover 推到与 blocker 不重叠的最近一侧，返回 [dx, dy]
    const opts = [
      [blocker.x + blocker.w + padX - mover.x, 0],
      [blocker.x - padX - mover.w - mover.x, 0],
      [0, blocker.y + blocker.h + padY - mover.y],
      [0, blocker.y - padY - mover.h - mover.y],
    ];
    let best = opts[0];
    for (const o of opts) {
      if (Math.hypot(o[0], o[1]) + EPS < Math.hypot(best[0], best[1])) best = o;
    }
    return best;
  };

  for (let round = 0; round < rounds; round++) {
    let changed = false;
    for (let ri = 0; ri < resized.length; ri++) {
      const was = shifted(beforeResized[ri], rShift[ri]);
      const now = shifted(resized[ri], rShift[ri]);
      for (let ni = 0; ni < neigh.length; ni++) {
        const nBefore = shifted(neigh[ni], nShift[ni]);
        if (!overlaps(now, nBefore) || overlaps(was, nBefore)) continue;
        if (neigh[ni].fixed) {
          if (isPinnedLike(resized[ri])) continue;
          const [dx, dy] = escape(now, nBefore, p, p);
          rShift[ri].x += dx;
          rShift[ri].y += dy;
        } else {
          const [dx, dy] = escape(nBefore, now, p, p);
          nShift[ni].x += dx;
          nShift[ni].y += dy;
        }
        changed = true;
      }
    }
    if (!changed) break;
  }
  return {
    neighbours: nShift.map((s) => (s.x || s.y ? s : null)),
    resized: rShift.map((s) => (s.x || s.y ? s : null)),
  };
}

function isPinnedLike(r) {
  return r?.pinned === true || r?.flags?.pinned === true;
}
