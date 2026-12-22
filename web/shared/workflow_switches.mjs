// 工作流开关：数据层（web/shared/workflow_switches.mjs）
//
// 2026-12-22 起完全自写：参考 ComfyUI-AusBoss「Workflow Switches 🆎」的用法（MIT），
// 数据层整体重写。纯函数，不碰 DOM、不引 app；开关卡片前端与 LoRA 堆 / LoRA 加载器
// 共用这一份规则。
//
// 这里只回答四件事：一个开关里有哪些节点（按 id 存进节点 properties 的
// SETTINGS_PROPERTY 键）、此刻读出来是开 / 关 / 混合 / 空、按下去要改哪些节点模式
// 与哪些控件值、以及粘贴后这些 id 跟着副本怎么走。真正的状态永远读节点自己的
// mode 和控件值，本模块不记「上次是开还是关」——所以重开工作流、撤销、手动旁通
// 某几个节点，卡片都会显示当下真实的样子。
//
// 一个自制开关可以有两面：正面（nodes / groups）在行亮时运行，反面
// （nodes_off / groups_off）在行灭时运行。点一下就把执行权从一条路交给另一条。
// 同一个节点只能在一面：加进一面时自动从另一面拿走，免得同时要求它跑和停。
// 开关也可以不切节点模式，而是记住若干节点控件的「开值 / 关值」（on / off 快照），
// 点一下只改变这些值；LoRA 堆 / 加载器的行切换也复用这套快照。

export const MODE_ALWAYS = 0;
export const MODE_NEVER = 2;
export const MODE_BYPASS = 4;

export const SETTINGS_PROPERTY = "qg_workflow_switches";

export const TITLE_MAX = 60;
export const SWITCHES_MAX = 40;
export const MEMBERS_MAX = 400;
// 改设置的开关：最多记几个节点、每节点几个控件、一段文本多长。
export const VALUE_NODES_MAX = 40;
export const VALUE_WIDGETS_MAX = 80;
export const VALUE_TEXT_MAX = 20000;
// 被删掉的分组行最多记多少条（只记标题 / id，不记节点）。
export const HIDDEN_MAX = 100;

export const DEFAULT_SETTINGS = Object.freeze({
  off: "bypass", // 关掉时：bypass（旁通）| mute（静音）
  groups: "all", // 哪些分组单独列一行：all | numbered | matching | none
  match: "", // groups 为 matching 时，逗号分隔的标题关键字
  order: "canvas", // 分组行排序：canvas（工作流阅读顺序）| title（标题自然序）
  exclusive: false, // 一次一个：打开一行时把其余行关掉
  hidden: Object.freeze([]), // 点 × 删掉的分组行记录：{ id, title }
  switches: Object.freeze([]), // 自制开关：{ id, title, nodes, groups, nodes_off?, groups_off?, on, off }
});

const SETTING_VALUES = {
  off: ["bypass", "mute"],
  groups: ["all", "numbered", "matching", "none"],
  order: ["canvas", "title"],
};

// ---------- 存档清洗 ----------

export function cleanTitle(title) {
  return String(title ?? "").replace(/\s+/g, " ").trim().slice(0, TITLE_MAX);
}

// 一个节点 / 分组 id。数字必须是非负整数；纯数字文本（1~15 位、无前导零）收回成
// 数字，其余非空文本原样保留（有的前端用字符串当 id）。小数、负数、对象、空白
// 一律 null。
function coerceId(raw) {
  if (typeof raw === "number") return Number.isInteger(raw) && raw >= 0 ? raw : null;
  if (typeof raw !== "string") return null;
  const text = raw.trim();
  if (!text) return null;
  return /^(0|[1-9]\d{0,14})$/.test(text) ? Number(text) : text;
}

// 去重并截断的一串 id。文本 "3" 与数字 3 指向同一个节点，只留先出现的那个。
export function cleanIds(list, limit = MEMBERS_MAX) {
  const out = [];
  const seen = new Set();
  for (const raw of Array.isArray(list) ? list : []) {
    const id = coerceId(raw);
    if (id === null) continue;
    const key = String(id);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(id);
    if (out.length >= limit) break;
  }
  return out;
}

// 一个能存进工作流文件、也能被控件读回的标量：布尔、有限数字、限长文本。
function cleanScalar(value) {
  if (typeof value === "boolean") return value;
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.length <= VALUE_TEXT_MAX) return value;
  return undefined;
}

// on / off 快照：{ 节点 id: { 控件名: 标量 } }。某个节点一个控件都没留下就整条丢掉，
// 免得一行看起来「存过设置」其实什么都没存。
export function cleanSnapshots(raw) {
  const out = {};
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return out;
  let nodes = 0;
  for (const [id, widgets] of Object.entries(raw)) {
    if (nodes >= VALUE_NODES_MAX) break;
    if (!widgets || typeof widgets !== "object" || Array.isArray(widgets)) continue;
    const kept = {};
    let fields = 0;
    for (const [name, value] of Object.entries(widgets)) {
      if (fields >= VALUE_WIDGETS_MAX) break;
      const scalar = cleanScalar(value);
      if (scalar === undefined || !name) continue;
      kept[name] = scalar;
      fields += 1;
    }
    if (!fields) continue;
    out[String(id)] = kept;
    nodes += 1;
  }
  return out;
}

// 给缺 id / 重 id 的开关分配一个最小可用整数 id。
function claimSwitchId(used, raw) {
  let id = Number(raw);
  if (!Number.isInteger(id) || id < 1 || used.has(id)) {
    id = 1;
    while (used.has(id)) id += 1;
  }
  used.add(id);
  return id;
}

// 清洗自制开关列表。每个开关有独立的小整数 id（不靠标题区分行）；一个节点被
// 改设置就不该再被切成两态，所以从 on / off 快照里出现过的节点不留在任何一面；
// 同一节点同时写在两面时留在正面（行亮时运行的那面）。
export function normalizeSwitches(raw) {
  const out = [];
  const usedIds = new Set();
  for (const item of Array.isArray(raw) ? raw : []) {
    if (out.length >= SWITCHES_MAX) break;
    if (!item || typeof item !== "object") continue;
    const id = claimSwitchId(usedIds, item.id);
    const on = cleanSnapshots(item.on);
    const off = cleanSnapshots(item.off);
    const snapIds = new Set([...Object.keys(on), ...Object.keys(off)]);
    const switchable = (ids) => ids.filter((member) => !snapIds.has(String(member)));
    const nodes = switchable(cleanIds(item.nodes));
    const groups = cleanIds(item.groups);
    const frontNodes = new Set(nodes.map(String));
    const frontGroups = new Set(groups.map(String));
    const nodesOff = switchable(cleanIds(item.nodes_off)).filter((member) => !frontNodes.has(String(member)));
    const groupsOff = cleanIds(item.groups_off).filter((member) => !frontGroups.has(String(member)));
    const entry = {
      id,
      title: cleanTitle(item.title) || `Switch ${id}`,
      nodes,
      groups,
    };
    // 空的一面不写字段，老存档的文件形状不变。
    if (nodesOff.length) entry.nodes_off = nodesOff;
    if (groupsOff.length) entry.groups_off = groupsOff;
    entry.on = on;
    entry.off = off;
    out.push(entry);
  }
  return out;
}

export function hasOffSide(entry) {
  return Boolean(entry?.nodes_off?.length || entry?.groups_off?.length);
}

// 一个分组行被 × 删掉后的记录。共享给写入与读取两处，保证两边认的是同一个分组。
function hiddenRecord(raw) {
  const source = raw && typeof raw === "object" ? raw : { title: raw };
  return {
    id: source.id === undefined || source.id === null ? "" : String(source.id),
    title: cleanTitle(source.title),
  };
}

// 读设置：枚举值不在白名单就回默认，任何东西都不许抛（打开工作流时一个坏值
// 不能拖垮整张图）。默认里的两个数组每次都是新数组，避免调用方改坏共用的默认值。
const MATCH_MAX = 200;

export function normalizeSettings(raw) {
  const source = raw && typeof raw === "object" ? raw : {};
  const settings = { ...DEFAULT_SETTINGS, hidden: [], switches: normalizeSwitches(source.switches) };
  for (const [key, allowed] of Object.entries(SETTING_VALUES)) {
    if (allowed.includes(source[key])) settings[key] = source[key];
  }
  if (typeof source.match === "string") settings.match = source.match.slice(0, MATCH_MAX);
  if (typeof source.exclusive === "boolean") settings.exclusive = source.exclusive;
  if (Array.isArray(source.hidden)) {
    const taken = new Set();
    for (const rawEntry of source.hidden.slice(0, HIDDEN_MAX)) {
      const record = hiddenRecord(rawEntry);
      const key = record.id ? `id:${record.id}` : `title:${record.title.toLowerCase()}`;
      if ((!record.id && !record.title) || taken.has(key)) continue;
      taken.add(key);
      settings.hidden.push(record);
    }
  }
  return settings;
}

export function offMode(settings) {
  return settings?.off === "mute" ? MODE_NEVER : MODE_BYPASS;
}

export function isRunning(mode) {
  return mode !== MODE_NEVER && mode !== MODE_BYPASS;
}

// ---------- 几何 ----------

// 四元组 [x, y, w, h]；允许零尺寸（画框请求要按原样回答）。
function finiteBox(value) {
  if (!value || typeof value !== "object") return null;
  if (typeof value.length !== "number" || value.length < 4) return null;
  const box = [Number(value[0]), Number(value[1]), Number(value[2]), Number(value[3])];
  return box.every(Number.isFinite) ? box : null;
}

// 能拿来定位的盒子：宽高至少有一个 > 0（没画过的节点会带 [0,0,0,0]，不能把它
// 当成真实位置，否则所有并集都会被拉回原点）。
function usableBox(value) {
  const box = finiteBox(value);
  return box && (box[2] > 0 || box[3] > 0) ? box : null;
}

// 半开区间，与 LiteGraph 的点击判定一致：右 / 下边上的点已经不在盒内。
export function isInRect(x, y, rect) {
  return x >= rect[0] && x < rect[0] + rect[2] && y >= rect[1] && y < rect[1] + rect[3];
}

// 前端分组归属规则：节点的中心点落在分组盒里就算这个分组的。
export function centreInside(rect, bounds) {
  return isInRect(bounds[0] + bounds[2] * 0.5, bounds[1] + bounds[3] * 0.5, rect);
}

// 节点在画布上的盒子。优先用画布每帧算好的 boundingRect；还没画过的节点按
// pos / size 自己补，pos 是标题栏下方左上角。
export function nodeBounds(node, { titleHeight = 30, collapsedWidth = 80 } = {}) {
  const cached = usableBox(node?.boundingRect);
  if (cached) return cached;
  const pos = node?.pos ?? [];
  const size = node?.size ?? [];
  const x = Number(pos[0]) || 0;
  const y = Number(pos[1]) || 0;
  const noBar = node?.title_mode === 1 || node?.title_mode === 2;
  const bar = noBar ? 0 : titleHeight;
  if (node?.flags?.collapsed) {
    return [x, y - bar, Number(node?._collapsed_width) || collapsedWidth, titleHeight];
  }
  return [x, y - bar, Number(size[0]) || 0, (Number(size[1]) || 0) + bar];
}

// 分组盒：画布算好的 boundingRect、前端私有的 _bounding、最后才自己 pos + size。
export function groupBounds(group) {
  const cached = usableBox(group?.boundingRect) ?? usableBox(group?._bounding);
  if (cached) return cached;
  const pos = group?.pos ?? [];
  const size = group?.size ?? [];
  return [Number(pos[0]) || 0, Number(pos[1]) || 0, Number(size[0]) || 0, Number(size[1]) || 0];
}

// 若干盒子的外接框；逐边扩展，嵌套盒子不会把结果越算越大。
export function unionRect(rects) {
  let left = Infinity;
  let top = Infinity;
  let right = -Infinity;
  let bottom = -Infinity;
  for (const value of rects ?? []) {
    const box = usableBox(value);
    if (!box) continue;
    left = Math.min(left, box[0]);
    top = Math.min(top, box[1]);
    right = Math.max(right, box[0] + box[2]);
    bottom = Math.max(bottom, box[1] + box[3]);
  }
  return right > left ? [left, top, right - left, bottom - top] : null;
}

// 准星按钮交给画布去展示的盒子。画布会把这个盒子铺满 view 的 fill 比例，两个小
// 节点会被放大到离谱：小盒子先以自身中心撑到视口的 fill 比例；够大或没尺寸的盒子
// 原样返回。
export function frameBounds(rect, view, fill = 0.8) {
  const box = finiteBox(rect) ?? [0, 0, 0, 0];
  const [x, y, w, h] = box;
  const wantW = Number(view?.[0]) * fill;
  const wantH = Number(view?.[1]) * fill;
  if (!(w > 0) || !(h > 0) || !(wantW > 0) || !(wantH > 0) || w >= wantW || h >= wantH) return box;
  const scale = Math.min(wantW / w, wantH / h);
  const grownW = w * scale;
  const grownH = h * scale;
  return [x - (grownW - w) / 2, y - (grownH - h) / 2, grownW, grownH];
}

// ---------- 读图 ----------

// 节点的 mode 会不会影响一次运行。子图节点会（关掉时里面都不跑），即使前端
// 把它标成 virtual；其它 virtual 节点（便签、primitive、reroute）以及没有输出
// 又不是输出节点的节点（说明卡、计时器）从不参与运行——它们跟着部分一起切换，
// 但不会让一行读成「混合」。
export function modeMatters(node) {
  if (node?.isSubgraphNode?.() === true) return true;
  if (node?.isVirtualNode) return false;
  const definition = node?.constructor?.nodeData;
  if (definition && !definition.output_node && !(node.outputs?.length > 0)) return false;
  return true;
}

// 一行的状态。counts 决定哪些成员的 mode 算数。pairs 是改设置的项（见 readPairs），
// offSide 是只在行灭时运行的反面节点——反面节点「停着」才算这一行开着。
export function partState(members, counts = () => true, pairs = [], offSide = []) {
  const front = members.filter(counts);
  const back = offSide.filter(counts);
  // 一组全是不影响运行的节点时，仍按全部节点来读，免得显示成「空」。
  const screened = front.length > 0 || back.length > 0 || pairs.length > 0;
  const frontUnits = screened ? front : members;
  const backUnits = screened ? back : offSide;
  const total = frontUnits.length + backUnits.length + pairs.length;
  if (!total) return { state: "empty", on: 0, total: 0 };
  const frontOn = frontUnits.filter((node) => isRunning(node.mode)).length;
  const backOn = backUnits.filter((node) => !isRunning(node.mode)).length;
  const pairsOn = pairs.filter((pair) => pair.now === "on").length;
  const pairsOff = pairs.filter((pair) => pair.now === "off").length;
  const on = frontOn + backOn + pairsOn;
  const off = (frontUnits.length - frontOn) + (backUnits.length - backOn) + pairsOff;
  const state = on === total ? "on" : off === total ? "off" : "mixed";
  return { state, on, total };
}

// ---------- 改设置的开关与 LoRA 行 ----------

// LoRA 堆的 rows_data 值：一段 JSON 数组，每行 { name, enabled, ... }。
export function stackRows(value) {
  if (typeof value !== "string" || !value.startsWith("[")) return null;
  let parsed;
  try {
    parsed = JSON.parse(value);
  } catch {
    return null;
  }
  if (!Array.isArray(parsed) || !parsed.length) return null;
  return parsed.every((row) => row && typeof row === "object"
    && typeof row.name === "string" && typeof row.enabled === "boolean") ? parsed : null;
}

// 行名的归一键：去掉目录与扩展名、转小写。加载器会把行名重写为找到文件的路径，
// 两边用同一把钥匙才对得上。
export const fileKey = (name) =>
  String(name).split("/").pop().split("\\").pop().toLowerCase().replace(/\.(safetensors|sft|ckpt|pt)$/, "");

// 在一堆行里找名字：精确名优先，否则按文件名唯一匹配；重名不猜。
export function findRow(rows, name) {
  const exact = rows.find((row) => row.name === name);
  if (exact) return exact;
  const wanted = fileKey(name);
  const same = rows.filter((row) => fileKey(row.name) === wanted);
  return same.length === 1 ? same[0] : undefined;
}

// 强度读法与加载器一致：缺省用 fallback，空串不是 0。
function readStrength(value, fallback) {
  const number = value === null || value === undefined || value === "" ? NaN : Number(value);
  return Number.isFinite(number) ? number : fallback;
}

function settingsOfRow(row) {
  const strength = readStrength(row.strength, 1);
  return { enabled: Boolean(row.enabled), strength, strength_clip: readStrength(row.strength_clip, strength) };
}

const STRENGTH_KEYS = ["strength", "strength_clip"];

// 一个开关在一行 LoRA 上怎么切：比较开 / 关两份快照，只有两边不同的字段才写
// （enabled 总写；强度只在两边不同才写，正常选行时两边强度相同，强度因此跟着
// 用户手调，不会每次点击被重置）。
function rowSides(onRow, offRow) {
  const a = settingsOfRow(onRow);
  const b = settingsOfRow(offRow);
  const on = { enabled: a.enabled };
  const off = { enabled: b.enabled };
  let differs = a.enabled !== b.enabled;
  for (const key of STRENGTH_KEYS) {
    if (a[key] === b[key]) continue;
    on[key] = a[key];
    off[key] = b[key];
    differs = true;
  }
  return differs ? [on, off] : null;
}

function rowHolds(row, side) {
  const now = settingsOfRow(row);
  return Object.keys(side).every((key) => now[key] === side[key]);
}

// 一个控件的一对值。普通控件就是两个值；LoRA 堆按行名拆开，只动有差异的行，
// 栈里别的改动留着。
function controlPairs(nodeId, widget, onValue, offValue) {
  if (offValue === onValue) return [];
  const onRows = stackRows(onValue);
  const offRows = stackRows(offValue);
  if (!onRows || !offRows) return [{ node: nodeId, widget, on: onValue, off: offValue }];
  const pairs = [];
  for (const row of onRows) {
    const other = findRow(offRows, row.name);
    const sides = other && rowSides(row, other);
    if (sides) pairs.push({ node: nodeId, widget, row: row.name, on: sides[0], off: sides[1] });
  }
  return pairs;
}

// 开关要改的全部设置对，两边都存过值的控件才比较得出来。
export function valuePairs(entry) {
  const pairs = [];
  // 记下归属开关：同一行能被几个开关管，恢复强度时只能查自己的 on 快照。
  const entryId = entry?.id;
  for (const [id, on] of Object.entries(entry?.on ?? {})) {
    const off = entry?.off?.[id];
    if (!off) continue;
    for (const [widget, onValue] of Object.entries(on)) {
      if (!(widget in off)) continue;
      for (const pair of controlPairs(id, widget, onValue, off[widget])) {
        pair.entryId = entryId;
        pairs.push(pair);
      }
    }
  }
  return pairs;
}

// 一个设置此刻在开值、关值还是别处（other）。
export function pairNow(pair, current) {
  if (pair.row === undefined) {
    if (current === pair.on) return "on";
    return current === pair.off ? "off" : "other";
  }
  const rows = stackRows(current);
  const row = rows && findRow(rows, pair.row);
  if (!row) return "other";
  if (rowHolds(row, pair.on)) return "on";
  return rowHolds(row, pair.off) ? "off" : "other";
}

// 一个设置按某一面该写的值。LoRA 堆只改这一行、只改这一面声明的字段。
export function pairValue(pair, side, current) {
  const wanted = side === "on" ? pair.on : pair.off;
  if (pair.row === undefined) return wanted;
  const rows = stackRows(current);
  if (!rows) return current;
  const target = findRow(rows, pair.row);
  return JSON.stringify(rows.map((row) => (row === target ? { ...row, ...wanted } : row)));
}

// 开关设置对在当前图上的读法；节点或控件不在了的项直接不算，免得凭空读成「改过」。
export function readPairs(entry, nodeById) {
  const live = [];
  for (const pair of valuePairs(entry)) {
    const node = nodeById.get(String(pair.node))?.node;
    const control = node?.widgets?.find((widget) => widget?.name === pair.widget);
    if (!control) continue;
    live.push({ ...pair, live: node, control, now: pairNow(pair, control.value) });
  }
  return live;
}

export function placeNodes(nodes, { skip = () => false, measure = {} } = {}) {
  const out = [];
  for (const node of nodes ?? []) {
    if (!node || skip(node)) continue;
    out.push({ node, rect: nodeBounds(node, measure) });
  }
  return out;
}

export function readGroups(groups, placed, { counts = () => true } = {}) {
  const out = [];
  for (const group of groups ?? []) {
    if (!group) continue;
    const rect = groupBounds(group);
    const members = placed.filter((entry) => centreInside(rect, entry.rect)).map((entry) => entry.node);
    out.push({
      kind: "group",
      group,
      rect,
      title: String(group.title ?? ""),
      color: typeof group.color === "string" && group.color ? group.color : null,
      members,
      ...partState(members, counts),
    });
  }
  return out;
}

export function readSwitches(switches, placed, groupRows, { counts = () => true } = {}) {
  const nodeMap = new Map(placed.map((entry) => [String(entry.node.id), entry]));
  const groupMap = new Map();
  for (const row of groupRows ?? []) {
    const id = row.group?.id;
    if (id !== undefined && id !== null && !groupMap.has(String(id))) groupMap.set(String(id), row);
  }
  return (switches ?? []).map((entry) => {
    const members = [];
    const offMembers = [];
    const boxes = [];
    const taken = new Set();
    let gone = 0;

    const lookup = (map, id) => {
      const found = map.get(String(id));
      if (!found) gone += 1;
      return found ?? null;
    };
    const take = (node, rect) => {
      if (taken.has(node)) return false;
      taken.add(node);
      if (rect) boxes.push(rect);
      return true;
    };
    const takeNodeIds = (ids, target) => {
      for (const id of ids ?? []) {
        const found = lookup(nodeMap, id);
        if (found && take(found.node, found.rect)) target.push(found.node);
      }
    };
    const takeGroupIds = (ids, target) => {
      for (const id of ids ?? []) {
        const found = lookup(groupMap, id);
        if (!found) continue;
        boxes.push(found.rect);
        for (const node of found.members) if (take(node)) target.push(node);
      }
    };

    takeNodeIds(entry.nodes, members);
    takeNodeIds(entry.nodes_off, offMembers);
    takeGroupIds(entry.groups, members);
    takeGroupIds(entry.groups_off, offMembers);

    // 改设置的节点：定位、全选时算在内，但开关不会去改它的 mode，所以不属于任何一面。
    const valueNodes = [];
    const snapIds = new Set([...Object.keys(entry.on ?? {}), ...Object.keys(entry.off ?? {})]);
    for (const id of snapIds) {
      const found = lookup(nodeMap, id);
      if (!found) continue;
      valueNodes.push(found.node);
      boxes.push(found.rect);
    }
    const pairs = readPairs(entry, nodeMap);
    return {
      kind: "switch",
      entry,
      rect: unionRect(boxes),
      title: entry.title,
      color: null,
      members,
      offMembers,
      valueNodes,
      pairs,
      half: [...snapIds].some((id) => !(entry.on?.[id] && entry.off?.[id])),
      gone,
      ...partState(members, counts, pairs, offMembers),
    };
  });
}

// ---------- 分组筛选与排序 ----------

export function matchTerms(text) {
  return String(text ?? "")
    .split(",")
    .map((term) => term.trim().toLowerCase())
    .filter(Boolean);
}

function hiddenMatches(settings, id, title) {
  const key = id === undefined || id === null || id === "" ? "" : String(id);
  const lower = title.toLowerCase();
  return (settings?.hidden ?? []).some((raw) => {
    const record = hiddenRecord(raw);
    return record.id ? record.id === key : !key && record.title.toLowerCase() === lower;
  });
}

export function groupListed(title, settings, id) {
  const text = String(title ?? "").trim();
  const mode = settings?.groups ?? "all";
  if (mode === "none") return false;
  if (hiddenMatches(settings, id, text)) return false;
  if (mode === "numbered") return /^\d/.test(text);
  if (mode !== "matching") return true;
  const terms = matchTerms(settings?.match);
  return !terms.length || terms.some((term) => text.toLowerCase().includes(term));
}

// 画布顺序：先分列（按左边缘排序，一列的「脊柱」是目前最靠左的中心线；左边缘
// 越过脊柱就另起一列），列内从上到下。这样竖着叠的 1 / 2 与右边的 3 / 4 不会
// 来回跳。
export function canvasOrder(items, rectOf = (item) => item.rect) {
  const byLeft = [...items].sort((a, b) => rectOf(a)[0] - rectOf(b)[0] || rectOf(a)[1] - rectOf(b)[1]);
  const columns = [];
  let column = null;
  let spine = Infinity;
  for (const item of byLeft) {
    const [left, , width] = rectOf(item);
    if (!column || left >= spine) {
      column = [];
      columns.push(column);
      spine = Infinity;
    }
    column.push(item);
    spine = Math.min(spine, left + width * 0.5);
  }
  const vertical = (a, b) => rectOf(a)[1] - rectOf(b)[1] || rectOf(a)[0] - rectOf(b)[0];
  return columns.flatMap((list) => list.sort(vertical));
}

const TITLE_COLLATOR = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

export function titleOrder(items, titleOf = (item) => item.title) {
  const canvas = canvasOrder(items);
  const rank = new Map(canvas.map((item, index) => [item, index]));
  return [...items].sort((a, b) => TITLE_COLLATOR.compare(titleOf(a), titleOf(b)) || rank.get(a) - rank.get(b));
}

export function listedRows(switchRows, groupRows, settings) {
  const groups = (groupRows ?? []).filter((row) => groupListed(row.title, settings, row.group?.id));
  const sorter = settings?.order === "title" ? titleOrder : canvasOrder;
  return [...(switchRows ?? []), ...sorter(groups)];
}

// ---------- 点击计划 ----------

// 点一行胶囊想要开还是关：已开 -> 关，已关 -> 开，混合态由点的那半边决定。
export function flipTo(state, side) {
  if (state === "on") return false;
  if (state === "off") return true;
  return Boolean(side);
}

// 一组行全部设为开 / 关时，每个节点的目标 mode。先写停（正面灭 / 反面跑），
// 再写跑（正面跑 / 反面停），共享节点最终是跑。
function planModes(rows, on, offTarget) {
  const modes = new Map();
  const stopping = (row) => (on ? row.offMembers : row.members) ?? [];
  const running = (row) => (on ? row.members : row.offMembers) ?? [];
  for (const row of rows) for (const node of stopping(row)) modes.set(node, offTarget);
  for (const row of rows) for (const node of running(row)) modes.set(node, MODE_ALWAYS);
  return modes;
}

function absorbModes(into, from) {
  for (const [node, mode] of from) into.set(node, mode);
}

function changedModes(modes) {
  return [...modes].filter(([node, mode]) => node.mode !== mode);
}

// 点一行的 mode 变更表。一次一个时先关掉其它行（启动它们的反面），再打开目标行。
export function switchPlan(rows, target, on, settings) {
  const offTarget = offMode(settings);
  const modes = new Map();
  if (on && settings?.exclusive) {
    absorbModes(modes, planModes(rows.filter((row) => row !== target), false, offTarget));
  }
  absorbModes(modes, planModes(target ? [target] : [], on, offTarget));
  return changedModes(modes);
}

export function switchAllPlan(rows, on, settings) {
  return changedModes(planModes(rows, on, offMode(settings)));
}

const settingKey = (pair) => `${pair.node}|${pair.widget}|${pair.row ?? ""}`;

function changedSettings(sides) {
  return [...sides.values()].filter(([pair, side]) => pair.now !== side);
}

// 点一行的设置变更表；一次一个时先把它行的设置推到关。
export function valuePlan(rows, target, on, settings) {
  const sides = new Map();
  if (on && settings?.exclusive) {
    for (const row of rows) {
      if (row === target) continue;
      for (const pair of row.pairs ?? []) sides.set(settingKey(pair), [pair, "off"]);
    }
  }
  for (const pair of target?.pairs ?? []) sides.set(settingKey(pair), [pair, on ? "on" : "off"]);
  return changedSettings(sides);
}

export function valueAllPlan(rows, on) {
  const sides = new Map();
  for (const row of rows) {
    for (const pair of row.pairs ?? []) sides.set(settingKey(pair), [pair, on ? "on" : "off"]);
  }
  return changedSettings(sides);
}

export function rowLabel(row) {
  if (row?.title) return row.title;
  return row?.kind === "switch" ? "Switch" : "Group";
}

// ---------- 增删改 ----------

// 任何改动都按打开工作流的同一套规则清洗后写回：空的一面不落字段，重复 id 去掉。
function withSwitches(settings, switches) {
  return { ...normalizeSettings(settings), switches: normalizeSwitches(switches) };
}

function pickedIds(picked) {
  return { nodes: cleanIds(picked?.nodes), groups: cleanIds(picked?.groups) };
}

// 给新开关起名：选中唯一一个盒子（子图）就用它，否则唯一分组，否则第一个节点，
// 否则第一个分组；和现有标题重名时加序号，序号的位置预留在 TITLE_MAX 内。
export function suggestTitle(picked, taken = []) {
  const nodes = picked?.nodes ?? [];
  const groups = picked?.groups ?? [];
  const boxes = nodes.filter((node) => node?.box);
  let chosen = null;
  if (boxes.length === 1) chosen = boxes[0];
  else if (groups.length === 1) chosen = groups[0];
  else if (nodes.length) chosen = nodes[0];
  else if (groups.length) chosen = groups[0];
  const base = cleanTitle(chosen?.title) || "Switch";
  const used = new Set(taken.map((title) => cleanTitle(title).toLowerCase()));
  if (!used.has(base.toLowerCase())) return base;
  const stem = base.slice(0, TITLE_MAX - 4);
  for (let n = 2; n < 1000; n += 1) {
    const candidate = cleanTitle(`${stem} ${n}`);
    if (!used.has(candidate.toLowerCase())) return candidate;
  }
  return base;
}

export function addSwitch(settings, { title, nodes, groups } = {}) {
  const current = normalizeSettings(settings);
  if (current.switches.length >= SWITCHES_MAX) return { settings: current, id: null };
  const id = current.switches.reduce((highest, entry) => Math.max(highest, entry.id), 0) + 1;
  const entry = {
    id,
    title: cleanTitle(title) || `Switch ${id}`,
    ...pickedIds({ nodes, groups }),
    on: {},
    off: {},
  };
  return { settings: withSwitches(current, [...current.switches, entry]), id };
}

function editSwitch(settings, id, mutate) {
  const current = normalizeSettings(settings);
  return withSwitches(current, current.switches.map((entry) => (entry.id === id ? { ...entry, ...mutate(entry) } : entry)));
}

export function renameSwitch(settings, id, title) {
  const clean = cleanTitle(title);
  return editSwitch(settings, id, (entry) => ({ title: clean || entry.title }));
}

export function removeSwitch(settings, id) {
  const current = normalizeSettings(settings);
  return withSwitches(current, current.switches.filter((entry) => entry.id !== id));
}

export function hideGroup(settings, { id, title } = {}) {
  const current = normalizeSettings(settings);
  const record = hiddenRecord({ id, title });
  if (!record.id && !record.title) return current;
  const exists = current.hidden.some((raw) => {
    const other = hiddenRecord(raw);
    return record.id
      ? other.id === record.id
      : !other.id && other.title.toLowerCase() === record.title.toLowerCase();
  });
  if (exists) return current;
  return { ...current, hidden: [...current.hidden, record].slice(-HIDDEN_MAX) };
}

export function moveSwitch(settings, id, step) {
  const current = normalizeSettings(settings);
  const from = current.switches.findIndex((entry) => entry.id === id);
  const to = from + (step < 0 ? -1 : 1);
  if (from < 0 || to < 0 || to >= current.switches.length) return current;
  const switches = [...current.switches];
  [switches[from], switches[to]] = [switches[to], switches[from]];
  return withSwitches(current, switches);
}

// 两面的字段名只在这里出现：正面 nodes / groups，反面 nodes_off / groups_off。
function sideMembers(entry, side) {
  return side === "off"
    ? { nodes: entry.nodes_off ?? [], groups: entry.groups_off ?? [] }
    : { nodes: entry.nodes, groups: entry.groups };
}

function sideFields(side, members) {
  return side === "off"
    ? { nodes_off: members.nodes, groups_off: members.groups }
    : { nodes: members.nodes, groups: members.groups };
}

function opposite(side) {
  return side === "off" ? "on" : "off";
}

// 选中项的比较键：节点用文本 id，数字和数字串视为同一个。
function pickedKeys(picked) {
  const ids = pickedIds(picked);
  return { nodes: ids.nodes.map(String), groups: ids.groups.map(String) };
}

function dropIds(list, removed) {
  return (list ?? []).filter((member) => !removed.has(String(member)));
}

function dropKeys(map, removed) {
  return Object.fromEntries(Object.entries(map ?? {}).filter(([id]) => !removed.has(id)));
}

function countHeld(keys, nodes, groups) {
  return keys.nodes.filter((id) => nodes.has(id)).length + keys.groups.filter((id) => groups.has(id)).length;
}

function countFree(keys, nodes, groups) {
  return keys.nodes.filter((id) => !nodes.has(id)).length + keys.groups.filter((id) => !groups.has(id)).length;
}

// 选中项加入一面、从另一面离开；被改设置的节点两面都不进。
function joinSide(entry, picked, side) {
  const added = pickedIds(picked);
  const mine = sideMembers(entry, side);
  const theirs = sideMembers(entry, opposite(side));
  const snapIds = new Set([...Object.keys(entry.on ?? {}), ...Object.keys(entry.off ?? {})]);
  const nodes = cleanIds([...mine.nodes, ...added.nodes]).filter((member) => !snapIds.has(String(member)));
  const groups = cleanIds([...mine.groups, ...added.groups]);
  const nodeKeys = new Set(nodes.map(String));
  const groupKeys = new Set(groups.map(String));
  return {
    ...sideFields(side, { nodes, groups }),
    ...sideFields(opposite(side), {
      nodes: dropIds(theirs.nodes, nodeKeys),
      groups: dropIds(theirs.groups, groupKeys),
    }),
  };
}

export function addMembers(settings, id, picked) {
  return editSwitch(settings, id, (entry) => joinSide(entry, picked, "on"));
}

export function addOffMembers(settings, id, picked) {
  return editSwitch(settings, id, (entry) => joinSide(entry, picked, "off"));
}

export function removeOffMembers(settings, id, picked) {
  const keys = pickedKeys(picked);
  const nodes = new Set(keys.nodes);
  const groups = new Set(keys.groups);
  return editSwitch(settings, id, (entry) => ({
    nodes_off: dropIds(entry.nodes_off, nodes),
    groups_off: dropIds(entry.groups_off, groups),
  }));
}

// 整块拿走：两面和两面的设置快照一起清掉。
export function removeMembers(settings, id, picked) {
  const keys = pickedKeys(picked);
  const nodes = new Set(keys.nodes);
  const groups = new Set(keys.groups);
  return editSwitch(settings, id, (entry) => ({
    nodes: dropIds(entry.nodes, nodes),
    groups: dropIds(entry.groups, groups),
    nodes_off: dropIds(entry.nodes_off, nodes),
    groups_off: dropIds(entry.groups_off, groups),
    on: dropKeys(entry.on, nodes),
    off: dropKeys(entry.off, nodes),
  }));
}

export function heldCount(entry, picked) {
  const keys = pickedKeys(picked);
  const nodes = new Set([
    ...(entry?.nodes ?? []).map(String),
    ...Object.keys(entry?.on ?? {}),
    ...Object.keys(entry?.off ?? {}),
  ]);
  return countHeld(keys, nodes, new Set((entry?.groups ?? []).map(String)));
}

export function offHeldCount(entry, picked) {
  return countHeld(
    pickedKeys(picked),
    new Set((entry?.nodes_off ?? []).map(String)),
    new Set((entry?.groups_off ?? []).map(String)),
  );
}

export function offFreshCount(entry, picked) {
  const takenNodes = new Set([
    ...(entry?.nodes_off ?? []).map(String),
    ...Object.keys(entry?.on ?? {}),
    ...Object.keys(entry?.off ?? {}),
  ]);
  return countFree(pickedKeys(picked), takenNodes, new Set((entry?.groups_off ?? []).map(String)));
}

// 保存某一面要改的设置。记下设置的节点从两面退出，点击时不会再被切 mode。
export function saveValues(settings, id, side, snapshots) {
  if (side !== "on" && side !== "off") return normalizeSettings(settings);
  const saved = {};
  for (const item of snapshots ?? []) {
    const [nodeId] = cleanIds([item?.id]);
    if (nodeId === undefined) continue;
    saved[String(nodeId)] = item.values;
  }
  const dropped = new Set(Object.keys(saved));
  return editSwitch(settings, id, (entry) => ({
    nodes: dropIds(entry.nodes, dropped),
    nodes_off: dropIds(entry.nodes_off, dropped),
    [side]: cleanSnapshots({ ...entry[side], ...saved }),
  }));
}

// 放手：两面同时忘掉这些节点的设置（LoRA 行按对存，只删一面会留下半个归属）。
export function dropValues(settings, id, nodeIds) {
  const drop = new Set((nodeIds ?? []).map(String));
  if (!drop.size) return normalizeSettings(settings);
  return editSwitch(settings, id, (entry) => ({
    on: dropKeys(entry.on, drop),
    off: dropKeys(entry.off, drop),
  }));
}

// ---------- 粘贴重指向 ----------

// 粘贴后把卡片里的 id 指向副本。nodes / groups 是旧 id（文本）→ 新 id 的映射；
// 映射里没有的 id（单独粘卡片、没带节点）保持原样。没有任何 id 真变了就返回 null，
// 调用方据此不动节点。
export function repointSwitches(raw, nodes, groups) {
  const settings = normalizeSettings(raw);
  let changed = false;

  const follow = (map, id) => {
    const copy = map?.get(String(id));
    if (copy === undefined || copy === null) return id;
    if (String(copy) === String(id)) return id;
    changed = true;
    return copy;
  };
  const followList = (map, list) => (Array.isArray(list) ? list.map((id) => follow(map, id)) : list);
  const followSnapshots = (values) => {
    if (!values || typeof values !== "object") return values;
    return Object.fromEntries(Object.entries(values).map(([id, held]) => [String(follow(nodes, id)), held]));
  };

  const switches = settings.switches.map((entry) => {
    const next = {
      ...entry,
      nodes: followList(nodes, entry.nodes),
      groups: followList(groups, entry.groups),
    };
    if (entry.nodes_off) next.nodes_off = followList(nodes, entry.nodes_off);
    if (entry.groups_off) next.groups_off = followList(groups, entry.groups_off);
    next.on = followSnapshots(entry.on);
    next.off = followSnapshots(entry.off);
    return next;
  });

  const hidden = settings.hidden.map((item) => {
    if (item.id === "") return item;
    const copy = follow(groups, item.id);
    return String(copy) === item.id ? item : { ...item, id: String(copy) };
  });

  return changed ? normalizeSettings({ ...settings, switches, hidden }) : null;
}

// ---------- 变更检测 ----------

export function rowsSignature(rows, settings, keyOf = (row) => row.title) {
  return JSON.stringify([
    settings,
    rows.map((row) => [
      row.kind, keyOf(row), row.title, row.color, row.state, row.on, row.total,
      row.members?.length ?? 0, row.gone ?? 0, row.pairs?.length ?? 0,
      row.half ?? false, row.offMembers?.length ?? 0,
    ]),
  ]);
}

// 两个 LoRA 行名是不是同一个文件：精确同名，或者去掉目录后同名。
export function sameFile(a, b) {
  return a === b || (Boolean(a) && Boolean(b) && fileKey(a) === fileKey(b));
}

// 一个设置对是否作用于「这个控件上的这一行」。
function movesRow(pair, nodeId, widget, rowName) {
  return pair.row !== undefined
    && String(pair.node) === String(nodeId)
    && pair.widget === widget
    && sameFile(pair.row, rowName);
}

// 哪些开关管着某个 LoRA 堆控件的一行。boards 是 [{ node, settings }]。
export function stackRowOwners(boards, nodeId, widget, rowName) {
  const owners = [];
  if (!rowName) return owners;
  for (const { node, settings } of boards ?? []) {
    for (const entry of normalizeSettings(settings).switches) {
      if (valuePairs(entry).some((pair) => movesRow(pair, nodeId, widget, rowName))) {
        owners.push({ node, id: entry.id, title: entry.title });
      }
    }
  }
  return owners;
}

// 让一个开关放开一行 LoRA：两面都删掉这一行，别的行与别的控件原样。
export function releaseStackRow(settings, id, nodeId, widget, rowName) {
  const forget = (side) => {
    const values = side?.[String(nodeId)];
    const rows = stackRows(values?.[widget]);
    const row = rows && findRow(rows, rowName);
    if (!row) return side;
    const kept = rows.filter((other) => other !== row);
    return { ...side, [String(nodeId)]: { ...values, [widget]: JSON.stringify(kept) } };
  };
  return editSwitch(settings, id, (entry) => ({ on: forget(entry.on), off: forget(entry.off) }));
}
