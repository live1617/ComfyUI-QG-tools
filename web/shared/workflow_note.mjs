// 工作流说明卡的纯数据层。
//
// 一张卡片就是一段隐藏 STRING 控件里的 JSON：标题、副标题、作者、Markdown
// 正文、模型清单、依赖包清单、链接。这个模块只处理数据与文本，不碰 DOM，
// 也不引入 ComfyUI 的任何东西，因此可以在 node 下直接跑断言。
//
// 安全底线：别人分享的工作流里那段 JSON 是"不可信输入"。这里把每个字段都
// 当成文本强制收口（长度封顶、类型归一），URL 只放行 http(s)，解析 Markdown
// 只产出数据结构 —— 调用方据此生成 DOM 节点，用户的字符串永远不会进 innerHTML。

export const NOTE_VERSION = 1;
export const LAYOUTS = ["card", "banner", "tile"];
// 模型行允许指向的唯一非模型目录：示例输入通常随工作流一起发，放在 input 下。
export const INPUT_FOLDER = "input";
// 编辑器目录下拉框里排在前面的常见目录，其余由 /models 接口补上。
export const COMMON_FOLDERS = [
  "diffusion_models",
  "text_encoders",
  "vae",
  "loras",
  "checkpoints",
  "clip_vision",
  "controlnet",
  "upscale_models",
  "embeddings",
  INPUT_FOLDER,
];

export const ROW_CAP = 60;
// 正文上限：20 万字（约 140 页手册）。编辑器保存前用 noteOverflow() 拦截，
// 说明超了多少字符并保留用户的文本，绝不静默截断。
export const BODY_CAP = 200000;
const HEX_COLOR = /^#[0-9a-f]{6}$/i;
const HTTP_URL = /^https?:\/\/\S+$/i;

// ComfyUI 的旧目录名：早期版本把文本编码器放 clip、扩散模型放 unet，现在统一
// 叫 text_encoders / diffusion_models，/models 只列新名字。老卡片和老工作流里
// 写的旧名照样按新目录去查（检查文件、拼路径都用它）。
export const FOLDER_ALIASES = { clip: "text_encoders", unet: "diffusion_models" };

// 目录名归一：旧名换成 ComfyUI 现在用的名字，其余原样返回。
export function resolvedFolder(dir) {
  const name = asText(dir, 120).trim();
  return FOLDER_ALIASES[name.toLowerCase()] ?? name;
}

// 把任意输入收成限定长度的文本。null / undefined 归零，其余一律 String()。
function asText(value, cap = 400) {
  if (value === undefined || value === null) return "";
  return (typeof value === "string" ? value : String(value)).slice(0, cap);
}

const trim = (value) => asText(value).trim();

// 只认 http(s)。工作流里若藏了 javascript: 或 data:，绝不能变成可点按钮。
export function safeUrl(value) {
  const text = asText(value, 2000).trim();
  return HTTP_URL.test(text) ? text : "";
}

// 下载地址按钮下面那行小字：从完整 URL 里取主机名。
export function hostLabel(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}

// 去掉路径前缀，只留文件名；正斜杠与反斜杠都算分隔符。
export function baseName(path) {
  const text = asText(path, 1000).trim();
  const cut = Math.max(text.lastIndexOf("/"), text.lastIndexOf("\\"));
  return cut >= 0 ? text.slice(cut + 1) : text;
}

export function subfolderOf(path) {
  const text = asText(path, 1000).replace(/\\/g, "/").trim();
  const cut = text.lastIndexOf("/");
  return cut > 0 ? text.slice(0, cut) : "";
}

export function folderPath(dir) {
  if (!dir) return "ComfyUI/models";
  if (dir === INPUT_FOLDER) return "ComfyUI/input";
  return `ComfyUI/models/${resolvedFolder(dir)}`;
}

export function emptyNote() {
  return {
    v: NOTE_VERSION,
    title: "",
    subtitle: "",
    author: "",
    body: "",
    models: [],
    packs: [],
    links: [],
    layout: "card",
    accent: "",
  };
}

// 每个清单行的字段规格：键名、长度上限、是否 trim、是否按 URL 过滤。
// 归一化与编辑器表格共用这张表，表单里就不会漏掉卡片会显示的字段。
// 字段顺序就是存档里的键顺序，与 MODEL_COLUMNS 的展示顺序刻意不同：
// 展示时 URL 在 Size 前，存档里则相反。改动顺序会让同一张卡写出不同的 JSON。
const MODEL_FIELDS = [
  ["name", 400, true, false],
  ["dir", 120, true, false],
  ["url", 2000, false, true],
  ["size", 40, true, false],
  ["note", 300, true, false],
];
export const MODEL_COLUMNS = [
  { key: "name", label: "File", placeholder: "krea2_turbo_fp8_scaled.safetensors" },
  { key: "dir", label: "Folder" },
  { key: "size", label: "Size", placeholder: "13.1 GB" },
  { key: "url", label: "Download URL", placeholder: "https://huggingface.co/.../resolve/main/file.safetensors" },
  { key: "note", label: "Note", placeholder: "tip, credit, trigger word" },
];
const PACK_FIELDS = [
  ["name", 400, true, false],
  ["url", 2000, false, true],
  ["node", 200, true, false],
];
const LINK_URL_CAP = 2000;
const LINK_LABEL_CAP = 80;

// 按字段规格把一行压干净。返回 null 表示该行没有有效内容，应丢弃。
function cleanRow(row, fields) {
  if (!row || typeof row !== "object") return null;
  const result = {};
  for (const [key, cap, doTrim, isUrl] of fields) {
    const raw = asText(row[key], cap);
    result[key] = isUrl ? safeUrl(raw) : doTrim ? raw.trim() : raw;
  }
  return result;
}

function normalizeModel(row) {
  const result = cleanRow(row, MODEL_FIELDS);
  if (!result || !result.name) return null;
  result.dir = result.dir.replace(/^[\\/]+|[\\/]+$/g, "");
  return result;
}

function normalizePack(row) {
  const result = cleanRow(row, PACK_FIELDS);
  return result && result.name ? result : null;
}

function normalizeLink(row) {
  if (!row || typeof row !== "object") return null;
  const url = safeUrl(asText(row.url, LINK_URL_CAP));
  const label = asText(row.label, LINK_LABEL_CAP).trim();
  if (!url && !label) return null;
  return { label: label || hostLabel(url) || url, url };
}

// 清单统一入口：封顶行数、逐行清洗、丢弃空行。
function cleanList(list, normalizer) {
  if (!Array.isArray(list)) return [];
  const result = [];
  for (const item of list.slice(0, ROW_CAP)) {
    const clean = normalizer(item);
    if (clean) result.push(clean);
  }
  return result;
}

// 从控件字符串、已解析对象或空值里造出一张完整卡片。未知字段丢弃，坏值归零。
export function normalizeNote(raw) {
  let source = raw;
  if (typeof raw === "string") {
    try {
      source = raw.trim() ? JSON.parse(raw) : {};
    } catch {
      source = {};
    }
  }
  if (!source || typeof source !== "object" || Array.isArray(source)) source = {};

  const note = emptyNote();
  note.title = trim(source.title).slice(0, 200);
  note.subtitle = trim(source.subtitle).slice(0, 400);
  note.author = trim(source.author).slice(0, 120);
  note.body = asText(source.body, BODY_CAP);
  note.models = cleanList(source.models, normalizeModel);
  note.packs = cleanList(source.packs, normalizePack);
  note.links = cleanList(source.links, normalizeLink);
  note.layout = LAYOUTS.includes(source.layout) ? source.layout : "card";
  const accent = trim(source.accent).slice(0, 20);
  note.accent = HEX_COLOR.test(accent) ? accent.toLowerCase() : "";
  return note;
}

// 原始 JSON 超过上限的明细。normalizeNote() 会把正文截到 BODY_CAP、清单截到
// ROW_CAP 当作安全底线；编辑器保存前先用这个拦下并如实说明，绝不静默裁剪。
// 返回 { body: 正文超出 BODY_CAP 的字符数（0=没超）, rows: 超行的清单名数组 }。
export function noteOverflow(raw) {
  const result = { body: 0, rows: [] };
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return result;
  const body = raw.body === undefined || raw.body === null ? "" : String(raw.body);
  if (body.length > BODY_CAP) result.body = body.length - BODY_CAP;
  for (const key of ["models", "packs", "links"]) {
    if (Array.isArray(raw[key]) && raw[key].length > ROW_CAP) result.rows.push(key);
  }
  return result;
}

export function serializeNote(note) {
  return JSON.stringify(normalizeNote(note));
}

// 卡片除了占位提示什么都没有。
export function noteIsEmpty(note) {
  return !(
    note.title || note.subtitle || note.author || note.body.trim()
    || note.models.length || note.packs.length || note.links.length
  );
}

// 信息磁贴（layout: "tile"）上画哪个图标：标题写着下载/模型，或整张卡只有
// 模型清单时用下载箭头，其余（指南）用书本。只看数据，方便离线断言。
const DOWNLOAD_TITLE = /^(?:download models?|model downloads?|downloads?|models?|下载模型|模型下载|模型)$/i;
export function tileIconKind(note) {
  if (!note || typeof note !== "object") return "guide";
  const title = asText(note.title, 200).trim();
  const models = Array.isArray(note.models) ? note.models : [];
  if (DOWNLOAD_TITLE.test(title)) return "downloads";
  const onlyModels = models.length > 0
    && !asText(note.body, BODY_CAP).trim()
    && !(Array.isArray(note.packs) && note.packs.length)
    && !(Array.isArray(note.links) && note.links.length);
  return onlyModels ? "downloads" : "guide";
}

// 编辑器表格的一行：按列顺序取值，缺的补空串。
export function rowFromCells(columns, values) {
  return Object.fromEntries(columns.map(({ key }, index) => [key, values?.[index] ?? ""]));
}

// 按目录分组，保持首次出现顺序，读起来就像本机的模型目录树。
export function groupModels(models) {
  const groups = [];
  const byDir = new Map();
  for (const row of models) {
    let group = byDir.get(row.dir);
    if (!group) {
      group = { dir: row.dir, path: folderPath(row.dir), rows: [] };
      byDir.set(row.dir, group);
      groups.push(group);
    }
    group.rows.push(row);
  }
  return groups;
}

// 把一行文件名和服务器给的目录清单比对。同名文件挪进子目录后加载器仍能按
// 文件名找到，所以基名大小写不敏感即算命中；完整相对路径命中优先级更高。
export function matchInstalled(name, files) {
  const miss = { found: false, path: null };
  if (!Array.isArray(files) || !files.length) return miss;
  const wanted = asText(name, 1000).trim();
  const wantedBase = baseName(wanted).toLowerCase();
  if (!wantedBase) return miss;
  const normalized = files.map((file) => asText(file, 1000).replace(/\\/g, "/"));
  const slashWanted = wanted.replace(/\\/g, "/").toLowerCase();
  const exact = normalized.find((file) => file.toLowerCase() === slashWanted);
  if (exact) return { found: true, path: exact };
  const loose = normalized.find((file) => baseName(file).toLowerCase() === wantedBase);
  return loose ? { found: true, path: loose } : miss;
}

// 从画布节点类型里推断用了哪些第三方包：只看 python_module 的
// "custom_nodes.<包名>" 前缀，内置模块跳过。每个包用第一个见到的节点当探针。
export function packsFromGraph(nodeTypes, moduleOf) {
  const packs = [];
  const seen = new Set();
  for (const type of nodeTypes) {
    const module = asText(moduleOf(type), 300);
    const match = /^custom_nodes\.([^.]+)/.exec(module);
    if (!match) continue;
    const name = match[1];
    if (seen.has(name)) continue;
    seen.add(name);
    packs.push({ name, url: "", node: type });
  }
  return packs;
}

// 当前这次运行里已经加载的自定义节点包目录名（小写）。modules 是每个已注册
// 节点类型的 python_module 串。用来判断一张卡片上缺失的包到底是"没装"还是
// "装了但版本旧"——后者该引导去 ComfyUI-Manager 更新，而不是再克隆一份。
export function loadedPackFolders(modules) {
  const seen = new Set();
  for (const module of Array.isArray(modules) ? modules : []) {
    const match = /^custom_nodes\.([^.]+)/.exec(asText(module, 300));
    if (match && match[1]) seen.add(match[1].toLowerCase());
  }
  return [...seen];
}

// 节点包行对应的已加载目录：包名或仓库网址最后一段命中已加载目录就返回它，
// 否则返回空串（说明本机确实没装这个包）。
export function packFolderOf(row, modules) {
  const folders = loadedPackFolders(modules);
  if (!folders.length || !row || typeof row !== "object") return "";
  const names = [asText(row.name, 400).trim().toLowerCase()];
  const url = safeUrl(row.url);
  if (url) {
    try {
      const tail = new URL(url).pathname.replace(/\/+$/, "").split("/").pop();
      if (tail) names.push(tail.toLowerCase());
    } catch {
      // 坏网址解析不了：只按包名匹配。
    }
  }
  return folders.find((folder) => names.includes(folder)) ?? "";
}

// 从当前工作流里抓模型时用的权重文件后缀。图片/音频/文本控件不算模型。
// 只按后缀判断，不与任何具体节点类型绑定，第三方加载器也能识别。
const MODEL_FILE_EXTS = [
  ".safetensors", ".ckpt", ".pt", ".pt2", ".pth", ".bin", ".sft",
  ".gguf", ".onnx", ".engine", ".fp16", ".fp8",
];

function isModelFileName(name) {
  const text = asText(name, 1000).trim().toLowerCase();
  if (!text || text === "none" || text === "无") return false;
  return MODEL_FILE_EXTS.some((ext) => text.endsWith(ext));
}

// 把"从工作流抓到的模型"整理成说明卡的模型行。
//
// candidates: 图上收集来的候选，元素形如 { name, hint }。name 是控件当前的
//   值（可能带子目录）；hint 是控件名推断出的目录，仅在本机目录清单查不到时兜底。
// folders: 本机目录清单，形如 { diffusion_models: ["a.safetensors", ...], ... }。
//   由调用方从 /models/<dir> 拉取；没拉到的目录不在表里。
// existing: 表里已有的模型行，用来去重（同名不再加第二遍）。
//
// 目录判定先看候选值本身可能带的子目录前缀，再按本机清单逐个目录比对
// （基名大小写不敏感，兼容加载器写裸文件名的情况），最后才用 hint。判定
// 不出就留空，交给用户在下拉框里选——绝不猜一个看似合理的目录塞进去。
// 抓到的行只有文件名和目录；大小、下载链接、备注留给作者填。
export function modelsFromGraph(candidates, folders, existing = []) {
  const dirMap = folders && typeof folders === "object" ? folders : {};
  const dirOrder = [...new Set([...COMMON_FOLDERS, ...Object.keys(dirMap)])];
  const have = new Set();
  for (const row of Array.isArray(existing) ? existing : []) {
    const name = asText(row?.name, 1000).trim().toLowerCase();
    if (name) have.add(name);
  }
  const out = [];
  for (const candidate of Array.isArray(candidates) ? candidates : []) {
    const name = asText(candidate?.name, 1000).trim();
    if (!isModelFileName(name)) continue;
    const key = name.toLowerCase();
    if (have.has(key)) continue;
    let dir = "";
    // 控件值带子目录时（如 "sdxl/foo.safetensors"）子目录是**该模型目录下**的
    // 相对路径，不是模型目录本身：把它当 dir 会拼成 ComfyUI/models/sdxl 并去
    // 查一个不存在的 /models/sdxl。目录只能从本机清单反查或控件名 hint 得出。
    const normalized = name.replace(/\\/g, "/");
    const hint = asText(candidate?.hint, 120).trim().replace(/^[\\/]+|[\\/]+$/g, "");
    // hint 命中优先：同一个文件在 checkpoints 和 diffusion_models 都有时，
    // 以用它的那个加载器所在目录为准，而不是按目录清单的固定顺序猜。
    if (hint && matchInstalled(name, dirMap[hint]).found) dir = hint;
    if (!dir) {
      for (const folder of dirOrder) {
        if (matchInstalled(name, dirMap[folder]).found) {
          dir = folder;
          break;
        }
      }
    }
    if (!dir && hint) dir = hint;
    have.add(key);
    out.push({ name, dir, size: "", url: "", note: "" });
  }
  return out;
}

// 经典画布下把节点高度撑到卡片刚好全露出来。三个尺寸由页面测量后传入。
// Chrome 画滚动条前会先对两个高度取整，所以差半个像素其实已经全露出来了，
// 这时不必再长高（grow=false）。
export function noteFit({ natural, nodeHeight, chrome }) {
  const values = [natural, nodeHeight, chrome].map(Number);
  if (!values.every(Number.isFinite) || values[0] <= 0) return { fit: null, grow: false };
  const [content, node, frame] = values;
  return { fit: content + frame, grow: Math.round(content) > Math.round(node - frame) };
}

// ---------------------------------------------------------------------------
// 轻量 Markdown：标题、段落、无序/有序列表、分隔线、代码块、管道表格，以及
// 行内的加粗 / 斜体 / 行内代码 / 链接 / 彩色标签。产物是数据结构，渲染方据此
// 建 DOM 节点。
// ---------------------------------------------------------------------------

// 加粗、行内代码、链接、斜体、彩色标签五类行内标记。斜体两侧要求非单词非
// 星号，免得把 foo_bar_baz 里的下划线段误判（这里用星号，同理）。
// 彩色标签是本插件对 Markdown 的小扩展：[teal]…[/teal]、[green]…[/green]、
// [amber]…[/amber]、[glow]…[/glow]，只收纯文字（不解析内部标记），未配对或
// 首尾标签名不一致时原样当文本显示。
const TONE_NAMES = "teal|green|amber|glow";
const INLINE = new RegExp(
  "(\\*\\*[^*\\n]+?\\*\\*|`[^`\\n]+?`|\\[[^\\]\\n]+?\\]\\([^)\\s]+?\\)"
  + "|(?<![\\w*])\\*[^*\\n]+?\\*(?![\\w*])"
  + "|\\[(?:" + TONE_NAMES + ")\\][^\\n]+?\\[\\/(?:" + TONE_NAMES + ")\\])",
);
const TONE_TAG = new RegExp(`^\\[(${TONE_NAMES})\\]([\\s\\S]*)\\[\\/(${TONE_NAMES})\\]$`);

export function parseInline(text) {
  const spans = [];
  let rest = asText(text, BODY_CAP);
  while (rest.length) {
    const match = INLINE.exec(rest);
    if (!match) {
      spans.push({ type: "text", text: rest });
      break;
    }
    if (match.index > 0) spans.push({ type: "text", text: rest.slice(0, match.index) });
    const token = match[0];
    if (token.startsWith("**")) {
      spans.push({ type: "strong", text: token.slice(2, -2) });
    } else if (token.startsWith("`")) {
      spans.push({ type: "code", text: token.slice(1, -1) });
    } else if (token.startsWith("[") && token.indexOf("](") > 0) {
      const split = token.indexOf("](");
      const label = token.slice(1, split);
      const url = safeUrl(token.slice(split + 2, -1));
      spans.push(url ? { type: "link", text: label, url } : { type: "text", text: label });
    } else if (token.startsWith("[")) {
      const tag = TONE_TAG.exec(token);
      // 首尾标签必须同名：[teal]x[/green] 这种当普通文本，不能悄悄染上颜色。
      spans.push(tag && tag[1] === tag[3]
        ? { type: "tag", tone: tag[1], text: tag[2] }
        : { type: "text", text: token });
    } else {
      spans.push({ type: "em", text: token.slice(1, -1) });
    }
    rest = rest.slice(match.index + token.length);
  }
  return spans;
}

// 一个管道表格行切成单元格。必须以 | 开头，结尾的 | 可省；\| 表示字面竖线。
// 返回 null 表示这一行不是表格行。
function splitTableRow(line) {
  const text = asText(line, BODY_CAP).trim();
  if (!text.startsWith("|")) return null;
  let end = text.length;
  if (text.endsWith("|")) {
    // 行尾的 | 前面有奇数个反斜杠时它是转义出来的字面竖线，不是结束符。
    let slashes = 0;
    for (let i = text.length - 2; i >= 0 && text[i] === "\\"; i -= 1) slashes += 1;
    if (slashes % 2 === 0) end -= 1;
  }
  const inner = text.slice(1, end);
  const cells = [];
  let cell = "";
  for (let i = 0; i < inner.length; i += 1) {
    const ch = inner[i];
    if (ch === "\\" && inner[i + 1] === "|") {
      cell += "|";
      i += 1;
      continue;
    }
    if (ch === "|") {
      cells.push(cell.trim());
      cell = "";
      continue;
    }
    cell += ch;
  }
  cells.push(cell.trim());
  return cells;
}

// 分隔行（| --- | :---: | ---: |）的对齐方式；不是分隔行就返回 null。
function tableAlignments(cells) {
  if (!Array.isArray(cells) || !cells.length) return null;
  const align = [];
  for (const cell of cells) {
    if (!/^:?-{2,}:?$/.test(cell)) return null;
    if (cell.startsWith(":") && cell.endsWith(":")) align.push("center");
    else if (cell.startsWith(":")) align.push("left");
    else if (cell.endsWith(":")) align.push("right");
    else align.push("");
  }
  return align;
}

export function parseMarkdown(text) {
  const lines = asText(text, BODY_CAP).replace(/\r\n?/g, "\n").split("\n");
  const blocks = [];
  let paragraph = [];
  let list = null;
  let code = null;

  const endParagraph = () => {
    if (!paragraph.length) return;
    const spans = [];
    paragraph.forEach((line, index) => {
      if (index) spans.push({ type: "br" });
      spans.push(...parseInline(line));
    });
    blocks.push({ type: "paragraph", spans });
    paragraph = [];
  };
  const endList = () => {
    if (list) blocks.push(list);
    list = null;
  };

  for (let at = 0; at < lines.length; at += 1) {
    const raw = lines[at];
    const line = raw.trimEnd();
    if (code) {
      if (/^```/.test(line)) {
        blocks.push(code);
        code = null;
      } else {
        code.text += (code.text ? "\n" : "") + raw;
      }
      continue;
    }
    if (/^```/.test(line)) {
      endParagraph();
      endList();
      code = { type: "code", text: "" };
      continue;
    }
    if (!line.trim()) {
      endParagraph();
      endList();
      continue;
    }
    // 管道表格：表头行 | a | b |，紧接着一行分隔行 | --- | --- |。
    // 表头与分隔行的列数必须一致，数据行以 | 开头即继续，直到遇到别的行。
    if (line.trimStart().startsWith("|")) {
      const head = splitTableRow(line);
      const divider = splitTableRow(lines[at + 1] ?? "");
      const align = divider && divider.length === head.length ? tableAlignments(divider) : null;
      if (align) {
        endParagraph();
        endList();
        const rows = [];
        let next = at + 2;
        while (next < lines.length) {
          const cells = splitTableRow(lines[next]);
          if (!cells) break;
          // 列数不齐的行补齐或截断到表头列数，保证表格始终是矩形。
          rows.push(align.map((_, column) => parseInline(cells[column] ?? "")));
          next += 1;
        }
        blocks.push({
          type: "table",
          align,
          head: head.map((cell) => parseInline(cell)),
          rows,
        });
        at = next - 1;
        continue;
      }
    }
    const heading = /^(#{1,3})\s+(.*)$/.exec(line);
    if (heading) {
      endParagraph();
      endList();
      blocks.push({ type: "heading", level: heading[1].length, spans: parseInline(heading[2]) });
      continue;
    }
    if (/^(-{3,}|\*{3,})$/.test(line.trim())) {
      endParagraph();
      endList();
      blocks.push({ type: "hr" });
      continue;
    }
    const bullet = /^\s*[-*]\s+(.*)$/.exec(line);
    const ordered = /^\s*\d+[.)]\s+(.*)$/.exec(line);
    if (bullet || ordered) {
      endParagraph();
      const isOrdered = Boolean(ordered);
      if (!list || list.ordered !== isOrdered) {
        endList();
        list = { type: "list", ordered: isOrdered, items: [] };
      }
      list.items.push(parseInline((bullet || ordered)[1]));
      continue;
    }
    if (list) {
      // 缩进的续行接到上一条列表项里。
      if (/^\s{2,}/.test(raw)) {
        list.items[list.items.length - 1].push({ type: "br" }, ...parseInline(line.trim()));
        continue;
      }
      endList();
    }
    paragraph.push(line);
  }
  if (code) blocks.push(code);
  endParagraph();
  endList();
  return blocks;
}

// 图里那些"下拉框还写着裸文件名、而文件其实在子目录"的加载器：ComfyUI 会
// 把它们标红。widgets 是 [{ node, widget, value, options }]，返回需要修正的项。
export function loadersNeeding(name, foundPath, widgets) {
  const wanted = baseName(name).toLowerCase();
  const found = asText(foundPath, 1000).replace(/\\/g, "/");
  if (!wanted || !found || !Array.isArray(widgets)) return [];
  return widgets.filter((entry) => {
    const options = Array.isArray(entry?.options)
      ? entry.options.map((item) => asText(item, 1000).replace(/\\/g, "/"))
      : [];
    const current = asText(entry?.value, 1000).replace(/\\/g, "/");
    return baseName(current).toLowerCase() === wanted
      && current !== found
      && !options.includes(current)
      && options.includes(found);
  });
}

// LoRA 栈里写着别的拼法、但本机只有子目录里那一份的行。loaders 是
// [{ node, widget, rows }]（rows 为 { name }），files 是 loras 目录清单。
export function loraRowsNeeding(name, foundPath, loaders, files) {
  const wanted = baseName(name).toLowerCase();
  const found = asText(foundPath, 1000).replace(/\\/g, "/");
  const have = new Set((Array.isArray(files) ? files : []).map((item) => asText(item, 1000).replace(/\\/g, "/")));
  if (!wanted || !found || !have.has(found) || !Array.isArray(loaders)) return [];
  const hits = [];
  for (const loader of loaders) {
    (Array.isArray(loader?.rows) ? loader.rows : []).forEach((row, index) => {
      const current = asText(row?.name, 1000).replace(/\\/g, "/");
      if (baseName(current).toLowerCase() === wanted && current !== found && !have.has(current)) {
        hits.push({ node: loader.node, widget: loader.widget, index });
      }
    });
  }
  return hits;
}

// 找到的文件按服务器列出的原样拼写返回：Windows 列的是 "Krea 2\model.safetensors"，
// 而加载器只认列表里的精确条目，笔记里用的 "/" 写法在那里不是可选项。
export function listedSpelling(foundPath, listed) {
  const found = asText(foundPath, 1000).replace(/\\/g, "/");
  const hit = (Array.isArray(listed) ? listed : [])
    .find((item) => asText(item, 1000).replace(/\\/g, "/") === found);
  return hit === undefined ? found : asText(hit, 1000);
}
