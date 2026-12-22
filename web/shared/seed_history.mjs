// 种子节点的运行记忆（纯逻辑，不碰 DOM / ComfyUI）。
//
// 2026-12-22 重写：参考 ComfyUI-AusBoss「Seed 🆎」的历史记录思路（MIT）。
// 后端每次运行通过 ui.seed 回传实际使用的种子，「随机值」模式把框里的
// 数字换成下一枚之后，这里记录的仍是刚才真正跑过的那一个。

export const SEED_HISTORY_LIMIT = 8;

// 种子必须是非负整数：后端的 INT 输入只收整数，小数（如 1.5）如果混进
// 历史再被点选回填，会让整次排队在类型校验处失败，报错还指不到源头。
function wholeSeed(value) {
  return typeof value === "number" && Number.isInteger(value) && value >= 0;
}

// 从 onExecuted 拿到的 ui 回包里取种子：数字、纯数字字符串、
// 或者包在单元素数组里都认。
export function seedFromExecuted(message) {
  const payload = message && typeof message === "object" ? message.seed : undefined;
  const raw = Array.isArray(payload) ? payload[0] : payload;
  if (typeof raw === "string") return /^\d+$/.test(raw) ? Number(raw) : null;
  return wholeSeed(raw) ? raw : null;
}

// 最新一条放最前；重复的种子只保留这次的位置；最多保留 limit 条。
// 返回新数组，不修改传入的历史。
export function pushSeed(history, seed, limit = SEED_HISTORY_LIMIT) {
  const older = [];
  if (Array.isArray(history)) {
    for (const item of history) {
      if (item === seed || !wholeSeed(item)) continue;
      if (older.length >= limit) break;
      older.push(item);
    }
  }
  if (!wholeSeed(seed)) return older;
  return [seed, ...older].slice(0, limit);
}

export function formatSeed(seed) {
  return wholeSeed(seed) ? String(seed) : "—";
}
