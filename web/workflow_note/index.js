// 工作流说明卡 —— 画在节点上的一张"说明书"
//
// 卡片数据整段存在一个隐藏的 STRING 控件里：标题、副标题、作者、Markdown
// 正文、模型清单、依赖包清单、链接。这个文件负责把它画到节点表面、逐个
// 核对模型文件与节点包在本机装没装，并提供那个 ✎ 编辑对话框。数据的解析、
// 匹配全在 workflow_note.mjs（纯逻辑，可在 node 下测）。
//
// 安全约定：别人分享的工作流里那段文本是"外人写的东西"。这里一律不碰
// innerHTML —— 每个字符串都变成文本节点；链接只放行 http(s)，解析层已经滤过。

import { api } from "/scripts/api.js";
import { zh, zhPair } from "../shared/zh.mjs?v=202701011340";
import { app } from "/scripts/app.js";
import { heightFor, sizeFor } from "../shared/node_width.mjs?v=202701011340";
import { BRAND, chainCallback, keepDomWidgetWidthAuto, notifyQgChange, showToast } from "../shared/index.mjs?v=202701011340";
import { collectGraphNodes } from "../shared/appearance.mjs?v=202701011340";
import { copyToClipboard } from "../shared/clipboard.mjs?v=202701011340";
import { confirmDiscard } from "../shared/discard_prompt.mjs?v=202701011340";
import { WIDGET_FRAME, fillNodeHeight, holdNodeMinHeight } from "../shared/panel_layout.mjs?v=202701011340";
import { hideInputsInDef, hideWidget } from "../shared/widget_visibility.mjs?v=202701011340";
import {
  BODY_CAP,
  COMMON_FOLDERS,
  INPUT_FOLDER,
  LAYOUTS,
  MODEL_COLUMNS,
  ROW_CAP,
  baseName,
  groupModels,
  hostLabel,
  listedSpelling,
  loadersNeeding,
  loraRowsNeeding,
  matchInstalled,
  modelsFromGraph,
  noteFit,
  noteIsEmpty,
  noteOverflow,
  normalizeNote,
  packFolderOf,
  packsFromGraph,
  parseMarkdown,
  resolvedFolder,
  rowFromCells,
  serializeNote,
  subfolderOf,
  tileIconKind,
} from "../shared/workflow_note.mjs?v=202701011340";
import { comboValues, commitWidgetValue } from "../shared/widget_card_math.mjs?v=202701011340";
import { parseRows, serializeRows } from "../shared/lora_stack.mjs?v=202701011340";

const NODE_CLASS = "QG_WorkflowNote";
const STYLE_ID = "qgtools-workflow-note-css";
const PANEL_WIDGET = "qg_workflow_note_panel";
// 唯一副本自动指向开关：模型在子文件夹里只找得到一份、加载器还写着裸文件名时，
// 直接把这些加载器指过去，不用点「使用它」。可在设置里关掉。
const SETTING_AUTO_POINT = "QG.WorkflowNote.AutoPoint";
const PANEL_MIN_WIDTH = sizeFor("QG_WorkflowNote").minW;
const CARD_MIN_HEIGHT = 160;
const BANNER_MIN_HEIGHT = 64;
// 信息磁贴（layout: "tile"）：画布上只放一个按钮，点开阅读整张卡片。
const TILE_MIN_HEIGHT = 44;
const DEFAULT_SIZE = [sizeFor("QG_WorkflowNote").w, heightFor("QG_WorkflowNote") ?? 620];
const FOLDER_TTL = 30000;
// 缺包引导：本插件自己的包行（名字或仓库命中）永远算「已装但缺节点 → 更新」；
// 其他包看这次运行里有没有加载对应目录（custom_nodes.<目录>）。
const OWN_PACK_NAME = "comfyui-qg-tools";
const OWN_PACK_URL = /github\.com\/live1617\/ComfyUI-QG-tools/i;
// ComfyUI-Manager 的命令入口：新版有单独的更新列表，老版只有菜单 / 节点管理器。
const MANAGER_COMMANDS = {
  update: [
    "Comfy.Manager.ShowUpdateAvailablePacks",
    "Comfy.Manager.Menu.ToggleVisibility",
    "Comfy.Manager.CustomNodesManager.ToggleVisibility",
  ],
  install: [
    "Comfy.Manager.CustomNodesManager.ShowCustomNodesMenu",
    "Comfy.Manager.CustomNodesManager.ToggleVisibility",
    "Comfy.Manager.Menu.ToggleVisibility",
  ],
};
// /models 会把扩展注册的非模型目录也列出来（配置、代码、输出、字体、LUT、
// 提示词/数据集等）；它们不是模型目录，不进目录下拉框，也不参与抓模型时的
// 本机清单反查（免得同名文件被误配到那里）。注意 input 不在此列：工作流
// 说明卡的模型行允许指向 input 里的示例输入。全部用小写，比较时也转小写。
const NON_MODEL_FOLDERS = new Set([
  "configs",
  "custom_nodes",
  "output",
  "temp",
  "datasets",
  "saved_prompts",
  "vhs_video_formats",
  "kjnodes_fonts",
  "luts",
]);
const isModelFolder = (name) => !NON_MODEL_FOLDERS.has(String(name).toLowerCase());
// 经典画布把节点的第一个控件排在标题下方 2px；只在节点还没排过版时用，
// 排过之后就读控件自己的 y。
const PANEL_TOP = 2;

// ---------------------------------------------------------------------------
// 服务端查询：画布上所有卡片共用缓存
// ---------------------------------------------------------------------------

const folderCache = new Map(); // 目录名 -> { at, promise }
let modelFolderPromise = null; // /models 的 Promise<string[]>

// 返回三种状态而不是两种：数组=目录内容；null=本机没这个目录（404，像
// video_models 那样正常）；undefined=这次根本没查成（403/500/代理页/服务
// 没起来/断网）。把后两者混为一谈，一次网络抖动就会被说成"你没装这个"。
function fetchModelFiles(dir, forceRefresh = false) {
  const cached = folderCache.get(dir);
  if (!forceRefresh && cached && performance.now() - cached.at < FOLDER_TTL) return cached.promise;
  const promise = withTimeout(
    api
      .fetchApi(`/models/${encodeURIComponent(dir)}`)
      .then((response) => {
        if (response.ok) return response.json().then((files) => (Array.isArray(files) ? files : undefined));
        return response.status === 404 ? null : undefined;
      }),
    FOLDER_TIMEOUT,
  ).catch(() => undefined);
  folderCache.set(dir, { at: performance.now(), promise });
  // 超时/网络失败得到的 undefined 不留在缓存里：缓存只记明确答案（文件清单或 404），
  // 否则一次抖动会让这个目录在 TTL 内一直显示“查不成”，下次重试也要白等。
  promise.then((files) => {
    if (files === undefined && folderCache.get(dir)?.promise === promise) folderCache.delete(dir);
  });
  return promise;
}

// true=在；false=不在（404）；undefined=这次没查出来。
// /view 只把 filename 当根目录下的文件名，子目录要单独放进 subfolder；
// 把 "sub/a.png" 整串塞进 filename 会去 input 根目录找 a.png，误报缺失。
function probeInput(name) {
  const normalized = String(name ?? "").replace(/\\/g, "/");
  const query = new URLSearchParams({ filename: baseName(normalized), type: "input" });
  const subfolder = subfolderOf(normalized);
  if (subfolder) query.set("subfolder", subfolder);
  return withTimeout(
    api.fetchApi(`/view?${query}`, { method: "HEAD" }),
    FOLDER_TIMEOUT,
  )
    .then((response) => (response.ok ? true : response.status === 404 ? false : undefined))
    .catch(() => undefined);
}

// /models 只给编辑器的目录下拉框补建议值。这个请求要是挂住（后端不响应、
// 连接半开），编辑器开头那个 busy 标记会永远为真，✎ 从此点了没反应还不报错；
// 更糟的是缓存记的正是这个 promise，连重试机会都没有。所以给它加超时。
const FOLDER_TIMEOUT = 5000;

function withTimeout(promise, ms) {
  let timer = 0;
  return Promise.race([
    promise,
    new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error("timeout")), ms);
    }),
  ]).finally(() => clearTimeout(timer));
}

function fetchModelFolders() {
  modelFolderPromise ??= withTimeout(
    api.fetchApi("/models").then((response) => (response.ok ? response.json() : [])),
    FOLDER_TIMEOUT,
  )
    .then((list) => (Array.isArray(list) ? list.filter((item) => typeof item === "string") : []))
    .catch(() => {
      // 超时和失败都不进缓存：下拉框少几个建议值不影响编辑，下次开再试。
      modelFolderPromise = null;
      return [];
    });
  return modelFolderPromise;
}

function isNodeTypeRegistered(type) {
  return Boolean(type && globalThis.LiteGraph?.registered_node_types?.[type]);
}

function pythonModuleOf(type) {
  return globalThis.LiteGraph?.registered_node_types?.[type]?.nodeData?.python_module;
}

// 这次运行里已注册的所有节点模块名（去重），给「包是否已加载」的判断用。
function registeredModules() {
  const types = globalThis.LiteGraph?.registered_node_types ?? {};
  const out = [];
  for (const info of Object.values(types)) {
    const module = info?.nodeData?.python_module;
    if (typeof module === "string" && module) out.push(module);
  }
  return out;
}

function packIsOwn(row) {
  return String(row?.name ?? "").trim().toLowerCase() === OWN_PACK_NAME
    || OWN_PACK_URL.test(String(row?.url ?? ""));
}

// ComfyUI-Manager 的命令入口。新版前端把命令放在 app.extensionManager.command；
// 它的命令表在不同版本里结构不同（数组 / Map / {value}），这里都兼容着读。
function managerCommandIds() {
  try {
    const command = app.extensionManager?.command;
    if (!command || typeof command !== "object") return new Set();
    const raw = command.commands ?? command.allCommands ?? [];
    const list = Array.isArray(raw)
      ? raw
      : Array.isArray(raw?.value)
        ? raw.value
        : typeof raw === "object" && raw
          ? Object.values(raw)
          : [];
    return new Set(
      list
        .map((entry) => (typeof entry === "string" ? entry : entry?.id))
        .filter((id) => typeof id === "string" && id),
    );
  } catch {
    return new Set();
  }
}

function managerAvailable() {
  const ids = managerCommandIds();
  if (!ids.size) {
    // 旧版前端没有命令表可查：只要有 execute 就当能试一次。
    try {
      return typeof app.extensionManager?.command?.execute === "function";
    } catch {
      return false;
    }
  }
  return Object.values(MANAGER_COMMANDS).some((list) => list.some((id) => ids.has(id)));
}

// 打开 ComfyUI-Manager：先试更新列表（新版才有），再试菜单 / 节点管理器。
// 返回是否真的打开了一个入口。
async function openManager(kind) {
  let command = null;
  try {
    command = app.extensionManager?.command;
  } catch {
    return false;
  }
  if (typeof command?.execute !== "function") return false;
  const ids = managerCommandIds();
  for (const id of MANAGER_COMMANDS[kind] ?? MANAGER_COMMANDS.install) {
    if (ids.size && !ids.has(id)) continue;
    try {
      await command.execute(id);
      return true;
    } catch {
      // 换下一个入口
    }
  }
  return false;
}

function notifyInfo(summary, detail) {
  // 走共享的 showToast：新前端用 toast.info，旧前端才回退 toast.add。
  showToast({ summary, detail, life: 12000 });
}

// 设置还没注册（或没有设置接口）时按默认开处理。
function autoPointEnabled() {
  try {
    const value = app.ui?.settings?.getSettingValue?.(SETTING_AUTO_POINT);
    return value === undefined || value === null ? true : Boolean(value);
  } catch {
    return true;
  }
}

// 模型目录在默认 models 树之外的搜索路径（extra_model_paths.yaml、Stability
// Matrix 等启动器的共享目录）。后端读 folder_paths，只用来在目录标题下注明
// 「另读自 …」。读不到时留空，卡片照常工作。
let sharedFolderPromise = null;
let sharedFolders = {}; // 目录名（小写）-> 额外路径数组
function loadSharedFolders() {
  if (sharedFolderPromise) return sharedFolderPromise;
  sharedFolderPromise = withTimeout(
    api.fetchApi("/qg-tools/workflow_note/folders"),
    FOLDER_TIMEOUT,
  )
    .then((response) => (response.ok ? response.json() : null))
    .then((data) => {
      const folders = data?.ok ? data.folders : null;
      if (folders && typeof folders === "object" && !Array.isArray(folders)) {
        const clean = {};
        for (const [name, list] of Object.entries(folders)) {
          if (!Array.isArray(list)) continue;
          const paths = list.filter((item) => typeof item === "string" && item.trim()).map((item) => item.trim());
          if (paths.length) clean[name.toLowerCase()] = paths;
        }
        sharedFolders = clean;
      }
      return sharedFolders;
    })
    .catch(() => {
      // 这次没查成（旧版没有这个接口 / 服务刚起）不缓存，下次重试。
      sharedFolderPromise = null;
      return sharedFolders;
    });
  return sharedFolderPromise;
}

// ---------------------------------------------------------------------------
// 节点包仓库地址：整页只查一次
// ---------------------------------------------------------------------------

const QG_REPOSITORY = "https://github.com/live1617/ComfyUI-QG-tools";

// 包名 -> 仓库地址。ComfyUI 自己从不吐出包的仓库地址，本地唯一的来源是
// ComfyUI-Manager 的索引。两条经验（v0.4.0 踩过）：
//   * skip_update=true 必须带。不带的话 Manager 会在返回时顺手跑 git 更新
//     检查，把每个"可更新"的包塞进启动队列，下次启动直接 execv 重启。
//     看一眼页面绝不能有这种副作用。
//   * 即便带了，这个接口仍要在服务端拼 ~5MB 的数据（本机实测 2.6s），所以
//     查询是懒的：只在编辑器打开或按"探测"时才跑，绝不在页面加载时跑。
let packIndexPromise = null;
function packRepositoryIndex() {
  packIndexPromise ??= (async () => {
    const index = new Map();
    for (const path of [
      "/api/customnode/getlist?mode=cache&skip_update=true",
      "/customnode/getlist?mode=cache&skip_update=true",
    ]) {
      try {
        const res = await api.fetchApi(path);
        if (!res.ok) continue;
        const packs = (await res.json())?.node_packs;
        if (!packs || typeof packs !== "object") continue;
        for (const [id, entry] of Object.entries(packs)) {
          const url = (Array.isArray(entry?.files) && entry.files[0]) || entry?.reference;
          if (typeof url !== "string" || !url) continue;
          for (const key of [id, entry?.title]) {
            if (typeof key === "string" && key) index.set(key.toLowerCase(), url);
          }
        }
        if (index.size) break;
      } catch (e) {
        // 没装 Manager、或接口变了：地址留空，其余探测照常工作。
      }
    }
    return index;
  })();
  return packIndexPromise;
}
// 故意不在页面加载时预热。预热正是 v0.4.0 那次回归：每次看页面都无 skip_update
// 地打 getlist，把重启队列填满。编辑器打开时会预热，"探测"会等它，懒着不吃亏。

// ---------------------------------------------------------------------------
// 样式
// ---------------------------------------------------------------------------

function ensureCss() {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement("style");
  style.id = STYLE_ID;
  style.textContent = `
.qgtools-note{box-sizing:border-box;width:100%;height:100%;padding:2px 6px 6px;pointer-events:none;overflow:hidden;--accent:${BRAND};}
.qgtools-note *{box-sizing:border-box;}
.qgtools-note-card{position:relative;display:flex;flex-direction:column;width:100%;height:100%;overflow:hidden;border:1px solid rgba(0,180,170,.27);border-radius:6px;background:rgba(0,0,0,.28);color:#c8dddd;font:12px/1.45 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;}
.qgtools-note-scroll{flex:1 1 auto;min-height:0;overflow-y:auto;overflow-x:hidden;pointer-events:auto;padding:0 0 8px;}
.qgtools-note-head{position:relative;padding:12px 40px 10px 16px;border-left:4px solid var(--accent);}
.qgtools-note-title{margin:0;color:#f2f8f8;font-size:22px;font-weight:700;line-height:1.15;letter-spacing:-.01em;overflow-wrap:anywhere;}
.qgtools-note-subtitle{margin:5px 0 0;color:#a9c4c2;font-size:12.5px;line-height:1.35;overflow-wrap:anywhere;}
.qgtools-note-author{margin:6px 0 0;color:#78908e;font-size:10.5px;letter-spacing:.08em;text-transform:uppercase;}
.qgtools-note.is-banner .qgtools-note-head{padding:14px 40px 14px 18px;}
.qgtools-note.is-banner .qgtools-note-title{font-size:28px;}
.qgtools-note-edit{position:absolute;top:8px;right:8px;width:24px;height:24px;border:1px solid transparent;border-radius:5px;background:transparent;color:#78908e;font-size:13px;line-height:1;cursor:pointer;pointer-events:auto;}
.qgtools-note-edit:hover{border-color:#3a4047;background:#23272c;color:#fff;}
.qgtools-note-empty{padding:14px 16px 4px;color:#78908e;font-size:11.5px;line-height:1.4;}
.qgtools-note-section{padding:8px 16px 0;}
.qgtools-note-section + .qgtools-note-section{margin-top:6px;border-top:1px solid rgba(255,255,255,.06);padding-top:10px;}
.qgtools-note-h{display:flex;align-items:center;gap:8px;margin:0 0 6px;color:#78908e;font-size:10px;font-weight:700;letter-spacing:.1em;text-transform:uppercase;}
.qgtools-note-h .spacer{flex:1 1 auto;}
.qgtools-note-mini{height:18px;padding:0 7px;border:1px solid #3a4047;border-radius:4px;background:#23272c;color:#9ba2aa;font:10px/1 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;letter-spacing:.04em;text-transform:none;cursor:pointer;pointer-events:auto;}
.qgtools-note-mini:hover{border-color:var(--accent);color:#fff;}
.qgtools-note-body{user-select:text;-webkit-user-select:text;cursor:text;}
.qgtools-note-body p{margin:0 0 7px;overflow-wrap:anywhere;}
.qgtools-note-body h1,.qgtools-note-body h2,.qgtools-note-body h3{margin:8px 0 5px;color:#eaf4f3;font-weight:700;line-height:1.25;}
.qgtools-note-body h1{font-size:16px;}
.qgtools-note-body h2{font-size:14px;}
.qgtools-note-body h3{font-size:12.5px;text-transform:uppercase;letter-spacing:.06em;color:#a9c4c2;}
.qgtools-note-body ul,.qgtools-note-body ol{margin:0 0 7px;padding-left:20px;}
/* ComfyUI 的全局样式重置（Tailwind preflight）会把 list-style 清成 none，
   不显式写回来卡片里的有序/无序列表就看不到序号和圆点。 */
.qgtools-note-body ul{list-style:disc;}
.qgtools-note-body ol{list-style:decimal;}
.qgtools-note-body li{margin:2px 0;overflow-wrap:anywhere;}
.qgtools-note-body hr{margin:8px 0;border:0;border-top:1px solid rgba(255,255,255,.08);}
.qgtools-note-body code{padding:1px 4px;border-radius:3px;background:rgba(255,255,255,.08);font:11px ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;color:#e6f4f3;}
.qgtools-note-body pre{margin:0 0 7px;padding:7px 9px;overflow-x:auto;border-radius:5px;background:rgba(0,0,0,.35);font:11px/1.4 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;color:#e6f4f3;white-space:pre;}
.qgtools-note-body a,.qgtools-note-link{color:var(--accent);text-decoration:none;pointer-events:auto;}
.qgtools-note-body a:hover,.qgtools-note-link:hover{text-decoration:underline;}
/* 彩色标签（[teal]…[/teal] 等）与管道表格：说明卡对 Markdown 的小扩展。 */
.qgtools-note-tag{padding:1px 5px;border-radius:3px;font-weight:600;}
.qgtools-note-tag.teal{color:#8ff0e8;background:rgba(0,180,170,.2);}
.qgtools-note-tag.green{color:#8fe6a6;background:rgba(80,200,120,.2);}
.qgtools-note-tag.amber{color:#ffd79a;background:rgba(255,196,107,.2);}
.qgtools-note-tag.glow{color:#f2f8f8;background:rgba(255,255,255,.1);text-shadow:0 0 6px rgba(255,255,255,.5);}
.qgtools-note-body table{margin:0 0 7px;width:100%;border-collapse:collapse;font-size:11.5px;}
.qgtools-note-body th,.qgtools-note-body td{padding:4px 7px;border:1px solid rgba(255,255,255,.1);vertical-align:top;text-align:left;overflow-wrap:anywhere;}
.qgtools-note-body th{background:rgba(255,255,255,.05);color:#eaf4f3;font-weight:600;}
.qgtools-note-folder{margin:8px 0 4px;color:#a9c4c2;font:11px ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;}
.qgtools-note-folder:first-child{margin-top:0;}
/* 目录额外搜索路径（extra_model_paths / 共享目录）那一行小字。 */
.qgtools-note-also{margin:-2px 0 4px;color:#78908e;font:10px ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;overflow-wrap:anywhere;}
.qgtools-note-row{display:flex;align-items:center;gap:8px;min-height:30px;padding:3px 0;}
.qgtools-note-dot{flex:none;width:8px;height:8px;border-radius:50%;background:#4b5a5a;}
.qgtools-note-dot.checking{background:#4b5a5a;animation:qgtools-note-pulse 1s ease-in-out infinite;}
.qgtools-note-dot.ok{background:var(--accent);box-shadow:0 0 5px rgba(0,180,170,.55);}
.qgtools-note-dot.missing{background:#e0564b;box-shadow:0 0 5px rgba(224,86,75,.5);}
.qgtools-note-dot.unknown{background:#4b5a5a;}
@keyframes qgtools-note-pulse{0%,100%{opacity:.35;}50%{opacity:1;}}
.qgtools-note-file{flex:1 1 auto;min-width:0;display:flex;flex-direction:column;gap:1px;}
.qgtools-note-name{overflow:hidden;white-space:nowrap;text-overflow:ellipsis;color:#e6f4f3;font:11.5px ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;pointer-events:auto;cursor:copy;}
.qgtools-note-meta{overflow:hidden;white-space:nowrap;text-overflow:ellipsis;color:#78908e;font-size:10.5px;}
.qgtools-note-dl{flex:none;display:inline-flex;align-items:center;gap:6px;height:24px;padding:0 9px;border:1px solid var(--accent);border-radius:5px;background:rgba(0,180,170,.14);color:#e6f4f3;font-size:11px;font-weight:600;text-decoration:none;white-space:nowrap;pointer-events:auto;cursor:pointer;}
.qgtools-note-dl:hover{background:var(--accent);color:#08211f;}
.qgtools-note-dl .size{font-weight:400;opacity:.8;}
.qgtools-note-pill{flex:none;display:inline-flex;align-items:center;gap:5px;height:22px;padding:0 8px;border-radius:11px;background:rgba(0,180,170,.16);color:#9fe3dc;font-size:10.5px;white-space:nowrap;}
.qgtools-note-pill.missing{background:rgba(224,86,75,.16);color:#f0a59e;}
.qgtools-note-pill.elsewhere{background:rgba(255,196,107,.14);color:#ffd79a;}
.qgtools-note-action{flex:none;display:inline-flex;align-items:center;gap:6px;}
.qgtools-note-use{flex:none;height:22px;padding:0 9px;border:1px solid #ffc46b;border-radius:5px;background:rgba(255,196,107,.12);color:#ffe3b0;font:600 11px -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;cursor:pointer;pointer-events:auto;}
.qgtools-note-use:hover{background:#ffc46b;color:#2a1d05;}
.qgtools-note-pill a{color:inherit;text-decoration:none;pointer-events:auto;}
.qgtools-note-pill a:hover{text-decoration:underline;}
.qgtools-note-chips{display:flex;flex-wrap:wrap;gap:6px;}
.qgtools-note-chip{display:inline-flex;align-items:center;height:24px;padding:0 10px;border:1px solid #3a4047;border-radius:12px;background:#23272c;color:#d7dde2;font-size:11px;text-decoration:none;white-space:nowrap;pointer-events:auto;}
.qgtools-note-chip:hover{border-color:var(--accent);color:#fff;}
/* 信息磁贴（layout: "tile"）：画布上一个按钮，点开阅读整张卡片。 */
.qgtools-note-tile{display:flex;align-items:center;gap:8px;flex:1 1 auto;min-width:0;padding:6px 34px 6px 10px;border:0;background:transparent;color:#d7e6e5;font:600 12.5px/1.3 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;text-align:left;cursor:pointer;pointer-events:auto;}
.qgtools-note-tile:hover{background:rgba(255,255,255,.04);color:#fff;}
.qgtools-note-tile:focus-visible{outline:1px solid var(--accent);outline-offset:-1px;}
.qgtools-note-tile svg{flex:none;width:18px;height:18px;fill:none;stroke:var(--accent);stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round;}
.qgtools-note-tile span{overflow:hidden;white-space:nowrap;text-overflow:ellipsis;}
.qgtools-note.is-tile .qgtools-note-card{background:#0d1415;border-color:#344446;border-left:3px solid var(--accent);}
.qgtools-note.is-tile .qgtools-note-scroll{display:flex;align-items:stretch;padding:0;overflow:hidden;}
.qgtools-note.is-tile .qgtools-note-head{display:flex;flex:1 1 auto;min-width:0;align-items:center;margin:0;padding:0;border:0;}
.qgtools-note.is-tile .qgtools-note-edit{top:50%;right:6px;transform:translateY(-50%);opacity:.7;}
.qgtools-note.is-tile .qgtools-note-edit:hover{opacity:1;}
/* 右下角可见的缩放抓手（磁贴没有边框拖角；键盘方向键也能调，Shift 步长更小）。 */
.qgtools-note-resize{position:absolute;right:1px;bottom:1px;z-index:4;width:18px;height:18px;padding:0;border:0;border-radius:3px;background:transparent;color:#8fa9a7;opacity:.65;cursor:nwse-resize;touch-action:none;pointer-events:auto;}
.qgtools-note-resize::after{content:"";position:absolute;right:3px;bottom:3px;width:8px;height:8px;background:repeating-linear-gradient(135deg,transparent 0 2px,currentColor 2px 3px,transparent 3px 5px);clip-path:polygon(100% 0,100% 100%,0 100%);}
.qgtools-note-resize:hover,.qgtools-note-resize:focus-visible{opacity:1;background:rgba(0,180,170,.2);outline:1px solid var(--accent);outline-offset:-1px;}
/* 点磁贴打开的阅读弹窗：复用卡片的分区样式。 */
.qgtools-note-reader{width:min(760px,94vw);}
.qgtools-note-reader-titles{min-width:0;color:inherit;font-weight:400;}
.qgtools-note-reader-title{color:#f2f8f8;font-size:18px;font-weight:700;line-height:1.25;overflow-wrap:anywhere;}
.qgtools-note-reader-sub{margin-top:4px;color:#a9c4c2;font-size:12px;}
.qgtools-note-reader-author{margin-top:4px;color:#78908e;font-size:10.5px;letter-spacing:.08em;text-transform:uppercase;}
.qgtools-note-reader-body{gap:2px;}
.qgtools-note-reader-body .qgtools-note-section{padding:8px 2px 0;}
/* 编辑对话框 */
.qgtools-note-overlay{position:fixed;inset:0;z-index:10000;display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,.55);}
.qgtools-note-dialog{display:flex;flex-direction:column;width:min(860px,94vw);max-height:92vh;border:1px solid #3a4047;border-radius:9px;background:#1c1f23;box-shadow:0 12px 40px rgba(0,0,0,.6);color:#d7dde2;font:12px/1.4 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;}
.qgtools-note-dialog *{box-sizing:border-box;}
.qgtools-note-dhead{display:flex;align-items:center;gap:8px;padding:11px 14px;border-bottom:1px solid #2c3238;color:${BRAND};font-weight:600;}
.qgtools-note-dhead .spacer{flex:1 1 auto;}
.qgtools-note-dbody{flex:1 1 auto;min-height:0;overflow-y:auto;padding:12px 14px;display:flex;flex-direction:column;gap:12px;}
.qgtools-note-dfoot{display:flex;align-items:center;gap:8px;padding:10px 14px;border-top:1px solid #2c3238;}
.qgtools-note-dfoot .spacer{flex:1 1 auto;}
.qgtools-note-field{display:flex;flex-direction:column;gap:4px;}
.qgtools-note-field > label{color:#9ba2aa;font-size:10.5px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;}
.qgtools-note-field .hint{color:#78908e;font-size:10.5px;}
.qgtools-note-count{color:#78908e;font-size:10.5px;}
.qgtools-note-count.over{color:#f0a59e;font-weight:600;}
.qgtools-note-grid{display:grid;grid-template-columns:1fr 1fr;gap:10px;}
.qgtools-note-dialog input,.qgtools-note-dialog textarea,.qgtools-note-dialog select{width:100%;padding:5px 8px;border:1px solid #3a4047;border-radius:5px;background:#23272c;color:#e6f4f3;font:12px/1.4 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;outline:none;}
.qgtools-note-dialog textarea{min-height:120px;resize:vertical;font:12px/1.45 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;}
.qgtools-note-dialog textarea.json{min-height:320px;}
.qgtools-note-dialog input:focus,.qgtools-note-dialog textarea:focus,.qgtools-note-dialog select:focus{border-color:${BRAND};}
.qgtools-note-table{display:flex;flex-direction:column;gap:4px;}
.qgtools-note-trow{display:grid;gap:6px;align-items:center;}
.qgtools-note-trow.models{grid-template-columns:16px minmax(120px,1.5fr) 130px 70px minmax(100px,1fr) minmax(100px,1fr) 24px;}
.qgtools-note-trow.packs{grid-template-columns:16px minmax(120px,1fr) minmax(120px,1.4fr) minmax(120px,1fr) 24px;}
.qgtools-note-trow.links{grid-template-columns:16px minmax(120px,1fr) minmax(120px,2fr) 24px;}
.qgtools-note-trow.head{color:#78908e;font-size:10px;letter-spacing:.06em;text-transform:uppercase;}
/* 行首拖拽手柄：按下手柄上下拖即可调整清单顺序（卡片按这个顺序显示）。 */
.qgtools-note-grip{width:16px;height:24px;display:grid;place-items:center;padding:0;border:none;border-radius:4px;background:transparent;color:#6f7c83;cursor:grab;touch-action:none;}
.qgtools-note-grip:hover{color:#e6f4f3;background:#23272c;}
.qgtools-note-grip:active{cursor:grabbing;}
.qgtools-note-grip svg{display:block;width:8px;height:14px;fill:currentColor;pointer-events:none;}
.qgtools-note-trow.dragging{opacity:.45;}
.qgtools-note-trow.drop-above{box-shadow:0 -3px 0 0 ${BRAND};}
.qgtools-note-trow.drop-below{box-shadow:0 3px 0 0 ${BRAND};}
.qgtools-note-x{width:24px;height:24px;padding:0;border:1px solid transparent;border-radius:5px;background:transparent;color:#9ba2aa;cursor:pointer;}
.qgtools-note-x:hover{border-color:#3a4047;color:#fff;}
.qgtools-note-btn{height:26px;padding:0 10px;border:1px solid #3a4047;border-radius:5px;background:#23272c;color:#d7dde2;font:12px/1 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;cursor:pointer;}
.qgtools-note-btn:hover{border-color:${BRAND};color:#fff;}
.qgtools-note-btn.primary{border-color:${BRAND};background:${BRAND};color:#08211f;font-weight:600;}
.qgtools-note-btn.primary:hover{background:#19c9be;}
.qgtools-note-seg{display:inline-flex;border:1px solid #3a4047;border-radius:5px;overflow:hidden;}
.qgtools-note-seg button{height:26px;padding:0 10px;border:none;background:#23272c;color:#9ba2aa;font:12px/1 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;cursor:pointer;}
.qgtools-note-seg button + button{border-left:1px solid #3a4047;}
.qgtools-note-seg button.on{background:${BRAND};color:#08211f;font-weight:600;}
.qgtools-note-error{color:#f0a59e;font-size:11px;}
/* 编辑框里的实时排版预览（与卡片用同一个 Markdown 解析器）。 */
.qgtools-note-mdpreview{margin-top:2px;border:1px solid #344043;border-radius:6px;background:#171b1f;}
.qgtools-note-mdpreview summary{padding:6px 10px;color:#9fcec9;font-size:11px;cursor:pointer;user-select:none;}
.qgtools-note-mdpreview[open] summary{padding-bottom:2px;}
.qgtools-note-mdpreview-body{margin:6px 10px 10px;max-height:320px;overflow-y:auto;padding:8px 12px;border:1px solid #2c3238;border-radius:5px;background:#14181b;color:#c8dddd;font-size:12px;line-height:1.45;--accent:${BRAND};}
.qgtools-note-mdpreview-empty{color:#78908e;font-size:11px;}
`;
  document.head.appendChild(style);
}

// ---------------------------------------------------------------------------
// 建 DOM 的小工具
// ---------------------------------------------------------------------------

function elem(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function safeLink(url, className, text) {
  const link = elem("a", className, text);
  link.href = url;
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  // 点在链接上不能被当成拖动节点。
  link.addEventListener("pointerdown", (event) => event.stopPropagation());
  return link;
}

function appendSpans(parent, spans) {
  for (const span of spans) {
    if (span.type === "br") parent.append(document.createElement("br"));
    else if (span.type === "strong") parent.append(elem("strong", "", span.text));
    else if (span.type === "em") parent.append(elem("em", "", span.text));
    else if (span.type === "code") parent.append(elem("code", "", span.text));
    else if (span.type === "link") parent.append(safeLink(span.url, "", span.text));
    else if (span.type === "tag") parent.append(elem("span", `qgtools-note-tag ${span.tone}`, span.text));
    else parent.append(document.createTextNode(span.text));
  }
}

function appendMarkdown(parent, text) {
  for (const block of parseMarkdown(text)) {
    if (block.type === "heading") {
      const heading = elem(`h${block.level}`);
      appendSpans(heading, block.spans);
      parent.append(heading);
    } else if (block.type === "list") {
      const list = elem(block.ordered ? "ol" : "ul");
      for (const item of block.items) {
        const li = elem("li");
        appendSpans(li, item);
        list.append(li);
      }
      parent.append(list);
    } else if (block.type === "table") {
      const table = elem("table");
      const head = elem("thead");
      const headRow = elem("tr");
      block.head.forEach((cell, column) => {
        const th = elem("th");
        appendSpans(th, cell);
        if (block.align[column]) th.style.textAlign = block.align[column];
        headRow.append(th);
      });
      head.append(headRow);
      table.append(head);
      if (block.rows.length) {
        const tbody = elem("tbody");
        for (const row of block.rows) {
          const tr = elem("tr");
          row.forEach((cell, column) => {
            const td = elem("td");
            appendSpans(td, cell);
            if (block.align[column]) td.style.textAlign = block.align[column];
            tr.append(td);
          });
          tbody.append(tr);
        }
        table.append(tbody);
      }
      parent.append(table);
    } else if (block.type === "hr") parent.append(elem("hr"));
    else if (block.type === "code") parent.append(elem("pre", "", block.text));
    else {
      const paragraph = elem("p");
      appendSpans(paragraph, block.spans);
      parent.append(paragraph);
    }
  }
}

// 点一下文件名就把文字换成"已复制"，过一会儿换回来。
//
// 🔴 恢复原来靠"文本还等于我写进去的那句"判断，而这句话在中文界面下会被
// 汉化插件的 DOM 翻译器改写成"已复制"—— 判断永远为假，名字就停在提示上不回来
// （实测：点一下之后文件名永久变成"已复制"，看着像把名字改掉了）。现在把
// 真名存进 dataset，定时器只按它恢复，与自己写过什么无关。
async function copyWithFeedback(text, element) {
  const copied = await copyToClipboard(text);
  element.dataset.qgName ??= element.textContent;
  // 剪贴板被拦时如实说明；文件名还留在屏幕上手拷。
  element.textContent = copied ? zh("copied") : zh("copy blocked");
  setTimeout(() => {
    if (element.isConnected) element.textContent = element.dataset.qgName;
  }, copied ? 700 : 1400);
}

// ---------------------------------------------------------------------------
// 卡片渲染
// ---------------------------------------------------------------------------

function paintDot(dot, status, title) {
  dot.className = `qgtools-note-dot ${status}`;
  dot.title = title ?? "";
}

// 把图上还写着裸文件名 / 别的拼法的加载器与 LoRA 栈行指向刚找到的那一份。
// 「使用它」按钮和「唯一副本自动指向」共用这一段；只提交改动，不刷新界面。
function pointLoadersAt(path, loaders, loraRows, files) {
  for (const entry of loaders) {
    commitWidgetValue(entry.node, entry.widget, listedSpelling(path, entry.options), app.canvas);
    entry.node.setDirtyCanvas?.(true, true);
  }
  const stacks = new Map();
  for (const entry of loraRows) stacks.set(entry.widget, [...(stacks.get(entry.widget) ?? []), entry]);
  for (const [widget, entries] of stacks) {
    const rows = parseRows(widget.value);
    for (const entry of entries) {
      if (rows[entry.index]) rows[entry.index] = { ...rows[entry.index], name: listedSpelling(path, files) };
    }
    commitWidgetValue(entries[0].node, widget, serializeRows(rows), app.canvas);
    entries[0].node.setDirtyCanvas?.(true, true);
  }
  app.graph?.setDirtyCanvas?.(true, true);
  notifyQgChange();
}

function buildModelRow(state, row) {
  const line = elem("div", "qgtools-note-row");
  const dot = elem("span", "qgtools-note-dot checking");
  const file = elem("div", "qgtools-note-file");
  const name = elem("div", "qgtools-note-name", row.name);
  name.title = zhPair(
    `${row.name} - click to copy the file name`,
    `${row.name} —— 点一下复制文件名`);
  name.addEventListener("pointerdown", (event) => event.stopPropagation());
  name.addEventListener("click", () => copyWithFeedback(row.name, name));
  file.append(name);
  const metaBits = [];
  if (row.note) metaBits.push(row.note);
  const meta = elem("div", "qgtools-note-meta", metaBits.join(" · "));
  if (metaBits.length) file.append(meta);
  const action = elem("span", "qgtools-note-action");
  line.append(dot, file, action);

  const showDownload = () => {
    action.textContent = "";
    if (row.url) {
      const button = safeLink(row.url, "qgtools-note-dl", "");
      button.append(document.createTextNode(zh("Download")));
      if (row.size) button.append(elem("span", "size", row.size));
      const host = hostLabel(row.url) || row.url;
      button.title = zhPair(`Opens ${host} in a new tab`, `在新标签页打开 ${host}`);
      action.append(button);
    } else if (row.size) {
      action.append(elem("span", "qgtools-note-meta", row.size));
    }
  };
  const showInstalled = (path) => {
    action.textContent = "";
    const pill = elem("span", "qgtools-note-pill");
    pill.append(document.createTextNode(zh("✓ installed")));
    if (row.url) {
      const link = safeLink(row.url, "", "↗");
      const host = hostLabel(row.url) || row.url;
      link.title = zhPair(`Source: ${host}`, `来源：${host}`);
      pill.append(link);
    }
    pill.title = path ? zhPair(`Found: ${path}`, `已找到：${path}`) : zh("Found");
    action.append(pill);
  };
  // 文件在，但在子目录里，某个加载器还写着裸文件名：ComfyUI 会把那个加载器
  // 标红。"Use it" 把这些加载器指向刚找到的那一份。LoRA 栈的行也一样。
  const showElsewhere = (path, loaders, loraRows = [], files = []) => {
    action.textContent = "";
    const folder = subfolderOf(path);
    const pill = elem("span", "qgtools-note-pill elsewhere",
      zhPair(`in ${folder}/`, `在 ${folder}/ 里`));
    const asking = [...loaders, ...loraRows];
    const names = [...new Set(asking.map((entry) => entry.node.title || entry.node.type))].join(", ");
    // 这句带路径和节点名，进不了字典（zh() 只命中整串），两种语言各写一份。
    // 英文那份保留单复数 —— 中文不需要，别把英文一起写坏。
    pill.title = loaders.length
      ? zhPair(
        `Found as ${path}, but ${names} ${asking.length === 1 ? "asks" : "ask"} for ${row.name}, which ComfyUI cannot find.`,
        `实际在 ${path}，但 ${names} 要的是 ${row.name}，ComfyUI 找不到它。`)
      : zhPair(
        `Found as ${path}. ${names} still ${asking.length === 1 ? "has" : "have"} it as ${row.name} and will find it by name.`,
        `实际在 ${path}。${names} 里写的还是 ${row.name}，运行时会按文件名找到它。`);
    const use = elem("button", "qgtools-note-use", zh("Use it"));
    use.type = "button";
    use.title = zhPair(`Point ${names} at ${path}.`, `把 ${names} 指向 ${path}。`);
    use.addEventListener("pointerdown", (event) => event.stopPropagation());
    use.addEventListener("click", () => {
      pointLoadersAt(path, loaders, loraRows, files);
      verifyModels(state, false);
    });
    action.append(pill, use);
  };
  showDownload();
  state.rows.push({ row, dot, showDownload, showInstalled, showElsewhere });
  return line;
}

function buildPackRow(state, row) {
  const line = elem("div", "qgtools-note-row");
  const dot = elem("span", "qgtools-note-dot unknown");
  const file = elem("div", "qgtools-note-file");
  const name = elem("div", "qgtools-note-name", row.name);
  name.style.cursor = "default";
  file.append(name);
  const action = elem("span", "qgtools-note-action");
  line.append(dot, file, action);
  const installed = row.node ? isNodeTypeRegistered(row.node) : null;
  if (installed === true) {
    paintDot(dot, "ok", zhPair(`${row.node} is registered on this install`,
      `本机已注册 ${row.node}`));
    const pill = elem("span", "qgtools-note-pill", zh("✓ installed"));
    if (row.url) {
      const link = safeLink(row.url, "", "↗");
      link.title = row.url;
      pill.append(link);
    }
    action.append(pill);
    return line;
  }
  if (installed === null) {
    // 没有探测节点，无法判断缺不缺：保留原来的提示与链接。
    paintDot(dot, "unknown", zh("No probe node set, so this row is not checked"));
    if (row.url) {
      const button = safeLink(row.url, "qgtools-note-dl", zh("Open"));
      button.title = row.url;
      action.append(button);
    }
    return line;
  }
  // 明确缺节点：本插件自己的行（正在运行却缺节点）或本机已加载目录里有的包，
  // 都说明版本旧了 → 引导去 ComfyUI-Manager 更新；其余 → 引导去 Manager 安装。
  const own = packIsOwn(row);
  const loadedFolder = own ? "" : packFolderOf(row, registeredModules());
  const stale = own || Boolean(loadedFolder);
  paintDot(dot, "missing", stale
    ? zhPair(`${row.node} is not registered here - this pack is installed but may be an older version`,
      `本机没有注册 ${row.node} —— 包已安装，但可能版本较旧`)
    : zhPair(`${row.node} is not registered here - install the pack`,
      `本机没有注册 ${row.node} —— 需要安装这个节点包`));
  const manager = managerAvailable();
  if (!stale && !manager) {
    // 没有 Manager：沿用原来的「获取」链接；没地址时只显示缺失药丸。
    if (row.url) {
      const button = safeLink(row.url, "qgtools-note-dl", zh("Get it"));
      button.title = row.url;
      action.append(button);
    } else {
      action.append(elem("span", "qgtools-note-pill missing", zh("missing")));
    }
    return line;
  }
  const tip = stale
    ? zhPair(
      `This workflow needs a newer version of ${row.name} (${row.node} is missing). Update it in ComfyUI-Manager, then restart ComfyUI.`,
      `这个工作流需要更新版本的 ${row.name}（缺少 ${row.node}）。请在 ComfyUI-Manager 里更新，完成后重启 ComfyUI。`)
    : zhPair(
      `${row.name} is not installed here (${row.node} is missing). Install it from ComfyUI-Manager, then restart ComfyUI.`,
      `本机没有安装 ${row.name}（缺少 ${row.node}）。请在 ComfyUI-Manager 里安装，完成后重启 ComfyUI。`);
  const button = elem("button", "qgtools-note-dl",
    stale ? zhPair("Update", "更新") : zhPair("Install", "安装"));
  button.type = "button";
  button.title = tip;
  button.addEventListener("pointerdown", (event) => event.stopPropagation());
  button.addEventListener("click", async () => {
    const opened = await openManager(stale ? "update" : "install");
    if (opened) {
      notifyInfo(row.name || zh("Node packs"),
        stale
          ? zhPair(`Update ${row.name} in ComfyUI-Manager, then restart ComfyUI.`,
            `在 ComfyUI-Manager 里更新 ${row.name}，完成后重启 ComfyUI。`)
          : zhPair(`Install ${row.name} from ComfyUI-Manager, then restart ComfyUI.`,
            `在 ComfyUI-Manager 里安装 ${row.name}，完成后重启 ComfyUI。`));
    } else if (row.url) {
      // 没打开 Manager：退回原来的仓库链接，别让按钮点了没反应。
      window.open(row.url, "_blank", "noopener,noreferrer");
    } else {
      notifyInfo(row.name || zh("Node packs"), zhPair(
        "Could not open ComfyUI-Manager. Install or update the pack there, then restart ComfyUI.",
        "没能打开 ComfyUI-Manager。请在 Manager 里安装或更新这个节点包，完成后重启 ComfyUI。"));
    }
  });
  action.append(button);
  if (row.url) {
    const link = safeLink(row.url, "qgtools-note-pill", "↗");
    link.title = zhPair(`Open the repository: ${row.url}`, `打开仓库：${row.url}`);
    action.append(link);
  }
  return line;
}

function sectionTitle(text) {
  const heading = elem("div", "qgtools-note-h");
  heading.append(elem("span", "", text), elem("span", "spacer"));
  return heading;
}

// 前端会在每个自定义节点上方挂一个 which pack（属于哪个包）的徽章。横幅布局只是某列/
// 某阶段的标题条，徽章飘在空中不好看，所以横幅藏掉、卡片布局恢复。
function suppressBadges(node, hidden) {
  if (hidden === Boolean(node.__qgBadgesHidden)) return;
  try {
    if (hidden) {
      node.__qgBadgeStash = node.badges;
      Object.defineProperty(node, "badges", { configurable: true, get: () => [], set: () => {} });
    } else {
      delete node.badges;
      node.badges = node.__qgBadgeStash ?? [];
    }
    node.__qgBadgesHidden = hidden;
  } catch {
    // 节点被冻结时保留徽章；没有别的东西依赖这个。
  }
}

let activeReader = null;

// 信息磁贴上画图标：指南用书本、模型清单用下载箭头。
function tileIcon(note) {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  const path = document.createElementNS(ns, "path");
  path.setAttribute(
    "d",
    tileIconKind(note) === "downloads"
      ? "M12 4v10m0 0-4-4m4 4 4-4M5 19h14"
      : "M4 5.5c2.3-.8 4.7-.6 6.7.7v11.6c-2-1.3-4.4-1.5-6.7-.7zM20 5.5c-2.3-.8-4.7-.6-6.7.7v11.6c2-1.3 4.4-1.5 6.7-.7z",
  );
  svg.append(path);
  return svg;
}

// 磁贴右下角的缩放抓手：拖动 / 方向键改节点尺寸（Shift 步长更小），不动节点位置。
function buildTileResize(state) {
  const { node } = state;
  const grip = elem("button", "qgtools-note-resize");
  grip.type = "button";
  grip.title = zhPair(
    "Drag to resize. Arrow keys resize; Shift makes smaller changes.",
    "拖动调整大小；方向键也能调整，按住 Shift 步长更小。");
  grip.setAttribute("aria-label", zhPair("Resize tile", "调整磁贴大小"));
  const floor = () => {
    let computed = null;
    if (isClassicCanvas() && typeof node.computeSize === "function") {
      try {
        computed = node.computeSize();
      } catch {
        computed = null;
      }
    }
    const minWidth = Math.max(PANEL_MIN_WIDTH, Number.isFinite(computed?.[0]) ? computed[0] : 0);
    const minHeight = Math.max(TILE_MIN_HEIGHT + WIDGET_FRAME, Number.isFinite(computed?.[1]) ? computed[1] : 0);
    const width = node.size?.[0] ?? minWidth;
    const height = node.size?.[1] ?? minHeight;
    // 既有的小尺寸不被顶大（老存档 / 之前拖得更小）。
    return [Math.min(minWidth, width), Math.min(minHeight, height)];
  };
  const resizeTo = (w, h) => {
    const [minW, minH] = floor();
    node.setSize?.([Math.max(minW, Math.round(w)), Math.max(minH, Math.round(h))]);
    node.setDirtyCanvas?.(true, true);
  };
  grip.addEventListener("pointerdown", (event) => {
    event.stopPropagation();
    if (event.button !== 0) return;
    event.preventDefault();
    const zoom = app.canvas?.ds?.scale || 1;
    const start = {
      x: event.clientX,
      y: event.clientY,
      w: node.size?.[0] ?? PANEL_MIN_WIDTH,
      h: node.size?.[1] ?? TILE_MIN_HEIGHT + WIDGET_FRAME,
    };
    node.graph?.beforeChange?.();
    const move = (ev) => {
      if (!grip.isConnected) {
        up();
        return;
      }
      resizeTo(start.w + (ev.clientX - start.x) / zoom, start.h + (ev.clientY - start.y) / zoom);
    };
    const up = () => {
      document.removeEventListener("pointermove", move, true);
      document.removeEventListener("pointerup", up, true);
      document.removeEventListener("pointercancel", up, true);
      node.graph?.afterChange?.();
    };
    document.addEventListener("pointermove", move, true);
    document.addEventListener("pointerup", up, true);
    document.addEventListener("pointercancel", up, true);
  });
  grip.addEventListener("keydown", (event) => {
    const step = event.shiftKey ? 4 : 16;
    const delta = {
      ArrowLeft: [-step, 0],
      ArrowRight: [step, 0],
      ArrowUp: [0, -step],
      ArrowDown: [0, step],
    }[event.key];
    if (!delta) return;
    event.preventDefault();
    event.stopPropagation();
    resizeTo(
      (node.size?.[0] ?? PANEL_MIN_WIDTH) + delta[0],
      (node.size?.[1] ?? TILE_MIN_HEIGHT + WIDGET_FRAME) + delta[1],
    );
  });
  return grip;
}

function closeReader() {
  if (!activeReader) return;
  const reader = activeReader;
  activeReader = null;
  reader.abort?.abort();
  reader.element?.remove();
  if (reader.state) reader.state.reader = null;
}

// 点信息磁贴打开的阅读弹窗：整张卡片（含模型/节点包/链接），点「编辑」进编辑器。
function openReader(state) {
  closeReader();
  ensureCss();
  const { note } = state;
  const overlay = elem("div", "qgtools-note-overlay");
  const dialog = elem("div", "qgtools-note-dialog qgtools-note-reader");
  dialog.setAttribute("role", "dialog");
  dialog.setAttribute("aria-modal", "true");
  overlay.style.setProperty("--accent", note.accent || BRAND);
  const head = elem("div", "qgtools-note-dhead");
  const titles = elem("div", "qgtools-note-reader-titles");
  titles.append(elem("div", "qgtools-note-reader-title", note.title || zh("Untitled workflow")));
  if (note.subtitle) titles.append(elem("div", "qgtools-note-reader-sub", note.subtitle));
  if (note.author) {
    titles.append(elem("div", "qgtools-note-reader-author",
      zhPair(`by ${note.author}`, `作者：${note.author}`)));
  }
  const editButton = elem("button", "qgtools-note-btn", zhPair("Edit", "编辑"));
  editButton.type = "button";
  editButton.title = zh("Edit this note");
  const closeButton = elem("button", "qgtools-note-btn primary", zhPair("Close", "关闭"));
  closeButton.type = "button";
  head.append(titles, elem("span", "spacer"), editButton, closeButton);
  const body = elem("div", "qgtools-note-dbody qgtools-note-reader-body");
  dialog.append(head, body);
  overlay.append(dialog);

  const abort = new AbortController();
  const view = { note, rows: [], checkGeneration: 0 };
  renderSections(view, body);
  editButton.addEventListener("click", () => {
    closeReader();
    openEditor(state);
  }, { signal: abort.signal });
  closeButton.addEventListener("click", () => closeReader(), { signal: abort.signal });
  overlay.addEventListener("pointerdown", (event) => {
    event.stopPropagation();
    if (event.target === overlay) closeReader();
  }, { signal: abort.signal });
  overlay.addEventListener("keydown", (event) => {
    event.stopPropagation();
    if (event.key === "Escape") closeReader();
  }, { signal: abort.signal });
  overlay.addEventListener("wheel", (event) => event.stopPropagation(), { signal: abort.signal });
  document.body.append(overlay);
  activeReader = { element: overlay, abort, state };
  state.reader = activeReader;
  closeButton.focus();
}

function renderCard(state) {
  if (activeReader?.state === state) closeReader();
  const { note } = state;
  const root = state.root;
  const empty = noteIsEmpty(note);
  const banner = note.layout === "banner" && !empty;
  const tile = note.layout === "tile" && !empty;
  root.classList.toggle("is-banner", banner);
  root.classList.toggle("is-tile", tile);
  suppressBadges(state.node, (banner || tile) && !empty);
  root.style.setProperty("--accent", note.accent || BRAND);
  const scroll = state.scroll;
  scroll.textContent = "";
  state.rows = [];
  state.reader = null;
  // 每次重画先摘掉旧的缩放抓手（只有磁贴布局才挂）。
  state.card.querySelector(".qgtools-note-resize")?.remove();

  const head = elem("div", "qgtools-note-head");
  const edit = elem("button", "qgtools-note-edit", "✎");
  edit.type = "button";
  edit.title = zh("Edit this note");
  edit.addEventListener("pointerdown", (event) => event.stopPropagation());
  edit.addEventListener("click", () => openEditor(state));

  if (empty) {
    head.append(elem("h1", "qgtools-note-title", zh("Untitled workflow")), edit);
    scroll.append(head);
    scroll.append(elem("div", "qgtools-note-empty", zh(
      "Click ✎ to give this workflow a title, a how-to, the models it needs with download links, and your own links.")));
    state.domWidget.options.getMinHeight = () => CARD_MIN_HEIGHT + WIDGET_FRAME;
    return;
  }

  if (tile) {
    // 磁贴上只放一个按钮：图标 + 标题；点开才是整张卡片。
    const open = elem("button", "qgtools-note-tile");
    open.type = "button";
    open.setAttribute("aria-haspopup", "dialog");
    open.title = zhPair("Click to read this note", "点一下阅读整张说明卡");
    open.append(tileIcon(note), elem("span", "", note.title || zhPair("Workflow info", "工作流信息")));
    open.addEventListener("pointerdown", (event) => event.stopPropagation());
    open.addEventListener("click", () => openReader(state));
    head.append(open, edit);
    scroll.append(head);
    state.card.append(buildTileResize(state));
    state.fitHeight = null;
    state.domWidget.options.getMinHeight = () => TILE_MIN_HEIGHT + WIDGET_FRAME;
    return;
  }

  head.append(elem("h1", "qgtools-note-title", note.title || zh("Untitled workflow")));
  if (note.subtitle) head.append(elem("p", "qgtools-note-subtitle", note.subtitle));
  if (note.author) {
    head.append(elem("p", "qgtools-note-author",
      zhPair(`by ${note.author}`, `作者：${note.author}`)));
  }
  head.append(edit);
  scroll.append(head);
  if (banner) {
    state.domWidget.options.getMinHeight = () => BANNER_MIN_HEIGHT + WIDGET_FRAME;
    return;
  }
  state.domWidget.options.getMinHeight = () => CARD_MIN_HEIGHT + WIDGET_FRAME;
  renderSections(state, scroll);
}

// 正文、模型、节点包、链接四个分区。卡片与阅读弹窗共用同一段渲染：
// 传入的 state 只要有 { note, rows }。模型行渲染完顺手 verifyModels 更新状态。
function renderSections(state, scroll) {
  const { note } = state;
  if (note.body.trim()) {
    const section = elem("div", "qgtools-note-section");
    const body = elem("div", "qgtools-note-body");
    body.addEventListener("pointerdown", (event) => event.stopPropagation());
    appendMarkdown(body, note.body);
    section.append(body);
    scroll.append(section);
  }

  if (note.models.length) {
    const section = elem("div", "qgtools-note-section");
    const heading = sectionTitle(zh("Models"));
    const recheck = elem("button", "qgtools-note-mini", zh("↻ check files"));
    recheck.type = "button";
    recheck.title = zh("Look for each file again (after moving files in, or pressing R)");
    recheck.addEventListener("pointerdown", (event) => event.stopPropagation());
    recheck.addEventListener("click", () => verifyModels(state, true));
    heading.append(recheck);
    section.append(heading);
    for (const group of groupModels(note.models)) {
      const folder = elem("div", "qgtools-note-folder", `📂 ${group.path}`);
      section.append(folder);
      if (group.dir && group.dir !== INPUT_FOLDER && isModelFolder(resolvedFolder(group.dir))) {
        const folderName = resolvedFolder(group.dir).toLowerCase();
        void loadSharedFolders().then((folders) => {
          const paths = folders[folderName];
          // 重画后旧标题已经不在文档里：别往被丢弃的旧节点旁边插行。
          if (!paths?.length || !folder.isConnected || folder.dataset.qgShared) return;
          folder.dataset.qgShared = "1";
          section.insertBefore(
            elem("div", "qgtools-note-also", zhPair(
              `also read from ${paths.join(", ")}`,
              `另外也读取：${paths.join(", ")}`)),
            folder.nextSibling,
          );
        });
      }
      for (const row of group.rows) section.append(buildModelRow(state, row));
    }
    scroll.append(section);
  }

  if (note.packs.length) {
    const section = elem("div", "qgtools-note-section");
    section.append(sectionTitle(zh("Node packs")));
    for (const row of note.packs) section.append(buildPackRow(state, row));
    scroll.append(section);
  }

  if (note.links.length) {
    const section = elem("div", "qgtools-note-section");
    section.append(sectionTitle(zh("Links")));
    const chips = elem("div", "qgtools-note-chips");
    for (const row of note.links) {
      if (row.url) chips.append(safeLink(row.url, "qgtools-note-chip", row.label));
      else chips.append(elem("span", "qgtools-note-chip", row.label));
    }
    section.append(chips);
    scroll.append(section);
  }

  verifyModels(state, false);
}

async function verifyModels(state, fresh) {
  const generation = (state.checkGeneration = (state.checkGeneration || 0) + 1);
  const rows = state.rows;
  for (const entry of rows) paintDot(entry.dot, "checking", zh("checking…"));
  const byDir = new Map();
  for (const entry of rows) {
    const dir = entry.row.dir;
    if (!byDir.has(dir)) byDir.set(dir, []);
    byDir.get(dir).push(entry);
  }
  await Promise.all([...byDir.entries()].map(async ([dir, entries]) => {
    if (!dir) {
      for (const entry of entries) {
        paintDot(entry.dot, "unknown", zh("No folder set, so this file is not checked"));
      }
      return;
    }
    if (dir === INPUT_FOLDER) {
      await Promise.all(entries.map(async (entry) => {
        const found = await probeInput(entry.row.name);
        if (generation !== state.checkGeneration) return;
        if (found === undefined) {
          paintDot(entry.dot, "unknown", zhPair(
            "Could not check the input folder this time",
            "这次没能检查 input 文件夹"));
          entry.showDownload();
        } else if (found) {
          paintDot(entry.dot, "ok", zh("Found in ComfyUI/input"));
          entry.showInstalled(`input/${entry.row.name}`);
        } else {
          paintDot(entry.dot, "missing", zh("Not in ComfyUI/input yet"));
          entry.showDownload();
        }
      }));
      return;
    }
    // 旧目录名（clip / unet）按 ComfyUI 现在用的名字查：/models 只登记
    // text_encoders / diffusion_models，直接问 clip 会拿到 404。
    const mapped = resolvedFolder(dir);
    let files = await fetchModelFiles(dir, fresh);
    if (files === null && mapped !== dir) files = await fetchModelFiles(mapped, fresh);
    if (generation !== state.checkGeneration) return;
    for (const entry of entries) {
      if (files === undefined) {
        paintDot(entry.dot, "unknown", zhPair(
          "Could not read the model folders this time - press the refresh button to try again",
          "这次没能读到模型文件夹，按刷新按钮再试一次"));
        entry.showDownload();
        continue;
      }
      if (files === null) {
        paintDot(entry.dot, "unknown", mapped !== dir
          ? zhPair(
            `This install has neither "${dir}" nor "${mapped}" model folder, so the file is not checked`,
            `本机没有「${dir}」也没有「${mapped}」这个模型文件夹，因此不检查这个文件`)
          : zhPair(
            `This install has no "${dir}" model folder, so the file is not checked`,
            `本机没有「${dir}」这个模型文件夹，因此不检查这个文件`));
        entry.showDownload();
        continue;
      }
      const match = matchInstalled(entry.row.name, files);
      const elsewhere = match.found && subfolderOf(match.path);
      const loaders = elsewhere ? loadersNeeding(entry.row.name, match.path, collectComboWidgets()) : [];
      const loraRows = elsewhere ? loraRowsNeeding(entry.row.name, match.path, collectLoraStacks(), files) : [];
      // 唯一副本：目录里（含子目录）只有这一份同基名文件，指向它没有歧义。
      // 加载器还写着裸文件名（ComfyUI 会标红找不到）时直接指过去，不必等
      // 「使用它」；有两份以上时哪份是对的只有作者知道，留给按钮去点。
      const copies = elsewhere
        ? files.filter((file) => baseName(file).toLowerCase() === baseName(entry.row.name).toLowerCase()).length
        : 0;
      if (match.found && (loaders.length || loraRows.length) && copies === 1 && autoPointEnabled()) {
        pointLoadersAt(match.path, loaders, loraRows, files);
        const names = [...new Set([...loaders, ...loraRows].map((item) => item.node.title || item.node.type))].join(", ");
        paintDot(entry.dot, "ok", zhPair(
          `Found in ${subfolderOf(match.path)}/: ${match.path}; pointed ${names} at it`,
          `已在 ${subfolderOf(match.path)}/ 中找到：${match.path}；已把 ${names} 指向它`));
        entry.showInstalled(match.path);
      } else if (match.found && (loaders.length || loraRows.length)) {
        paintDot(entry.dot, "ok", zhPair(
          `Found in ${subfolderOf(match.path)}/: ${match.path}`,
          `已在 ${subfolderOf(match.path)}/ 中找到：${match.path}`));
        entry.showElsewhere(match.path, loaders, loraRows, files);
      } else if (match.found) {
        paintDot(entry.dot, "ok", zhPair(`Found: ${match.path}`, `已找到：${match.path}`));
        entry.showInstalled(match.path);
      } else {
        paintDot(entry.dot, "missing", zhPair(
          `Not found in ComfyUI/models/${mapped}`, `ComfyUI/models/${mapped} 里没有找到`));
        entry.showDownload();
      }
    }
  }));
  if (generation === state.checkGeneration) fitCard(state);
}

// ---------------------------------------------------------------------------
// 经典画布下按卡片内容调整节点高度
// ---------------------------------------------------------------------------

// Nodes 2.0 会自己把节点撑到卡片大小；经典画布保留工作流存下的高度。
function isClassicCanvas() {
  return globalThis.LiteGraph?.vueNodesMode !== true;
}

// 卡片在某个宽度下的自然高度。量一次时先让卡片占满这个宽度、去掉 100% 的
// 高度，内容就能完整铺开而不被滚动条挤窄；量完立刻还原，一切都发生在绘制前。
// 宽度取节点的，而不是外框的：外框刚出现时可能只有几像素宽。
function measureNaturalHeight(state, width) {
  const { root, card } = state;
  root.style.width = `${width}px`;
  root.style.height = "auto";
  card.style.height = "auto";
  const height = parseFloat(getComputedStyle(root).height);
  root.style.width = "";
  root.style.height = "";
  card.style.height = "";
  return Number.isFinite(height) && height > 0 ? height : null;
}

// 把节点撑高到卡片刚好全露出来，并把这个高度记成节点的下限。只长不缩：
// 一张曾经很高的卡片会留着空白，直到有人手动把它拖矮。
function fitCard(state) {
  if (!isClassicCanvas() || !state.node || state.root.classList.contains("is-tile")) return;
  const { node, root, domWidget } = state;
  const width = (node.size?.[0] ?? 0) - WIDGET_FRAME;
  if (!(width > 0)) return;
  let natural;
  if (root.isConnected) natural = measureNaturalHeight(state, width);
  else {
    // 还没挂到画布上 —— 工作流正在加载。把卡片挪到屏幕外排版。
    const host = elem("div");
    host.style.cssText = "position:fixed;left:-100000px;top:0;visibility:hidden;pointer-events:none;";
    host.append(root);
    document.body.append(host);
    natural = measureNaturalHeight(state, width);
    root.remove();
    host.remove();
  }
  const top = Number.isFinite(domWidget.computedHeight) && Number.isFinite(domWidget.y) ? domWidget.y : PANEL_TOP;
  const { fit, grow } = noteFit({ natural, nodeHeight: node.size[1], chrome: top + WIDGET_FRAME });
  if (fit === null) return;
  state.fitHeight = fit;
  if (grow) {
    node.setSize([node.size?.[0] ?? 0, fit]);
    node.setDirtyCanvas?.(true, true);
  }
}

// 保存后按新布局调尺寸。进到信息磁贴（之前不是非空磁贴）时把它收成按钮高度
// （保留宽度）；其余布局仍交给 fitCard 把卡片撑到刚好全露出来。
function applyLayoutSize(state, wasTile) {
  const { note, node } = state;
  if (note.layout === "tile" && !noteIsEmpty(note)) {
    state.fitHeight = null;
    if (!wasTile && node && isClassicCanvas()) {
      let computed = null;
      try {
        computed = node.computeSize?.() ?? null;
      } catch {
        computed = null;
      }
      const height = Number.isFinite(computed?.[1])
        ? computed[1]
        : TILE_MIN_HEIGHT + WIDGET_FRAME;
      const width = Math.max(node.size?.[0] ?? 0, Number.isFinite(computed?.[0]) ? computed[0] : 0);
      node.setSize([width, height]);
      node.setDirtyCanvas?.(true, true);
    }
    return;
  }
  fitCard(state);
}

// 图里所有下拉框控件（含子图），即"找到的文件"可以指过去的那些加载器。
// 只看本地：图里已经存着每个加载器的选项，就是 ComfyUI 服务端列出来那份。
function collectComboWidgets() {
  const out = [];
  const seen = new Set();
  const walk = (graph) => {
    if (!graph || seen.has(graph)) return;
    seen.add(graph);
    for (const node of graph._nodes ?? graph.nodes ?? []) {
      for (const widget of node.widgets ?? []) {
        if (widget?.type !== "combo" || typeof widget.value !== "string") continue;
        out.push({ node, widget, value: widget.value, options: comboValues(widget) });
      }
      if (node.subgraph) walk(node.subgraph);
    }
  };
  walk(app.rootGraph ?? app.graph);
  return out;
}

// 图里所有 LoRA 栈（含子图）及其行。文件名在行的文本里，不在下拉框里。
// 两类节点都存同一种行格式，只是控件名不同：加载器用 loras，开关栈用 rows_data。
// 只认 loras 会漏掉开关栈里的模型。
const LORA_STACK_WIDGETS = { QG_LoraLoader: "loras", QG_LoraSwitchStack: "rows_data" };
function collectLoraStacks() {
  const out = [];
  const seen = new Set();
  const walk = (graph) => {
    if (!graph || seen.has(graph)) return;
    seen.add(graph);
    for (const node of graph._nodes ?? graph.nodes ?? []) {
      const widgetName = LORA_STACK_WIDGETS[node.type];
      if (widgetName) {
        const widget = node.widgets?.find((item) => item.name === widgetName);
        if (widget && typeof widget.value === "string") out.push({ node, widget, rows: parseRows(widget.value) });
      }
      if (node.subgraph) walk(node.subgraph);
    }
  };
  walk(app.rootGraph ?? app.graph);
  return out;
}

// "从工作流抓模型"的候选来源：图上每个 combo 控件当前选的文件 + LoRA 栈每行。
// 只收集值，不判断是不是模型 —— 后缀过滤交给 shared 的 modelsFromGraph。
// 目录提示用控件名做弱线索：ckpt/unet/vae/lora 这些常见叫法能直接对上目录，
// 不认识的名字留空，最终以本机清单反查为准。
function collectModelCandidates() {
  const out = [];
  const hintOf = (widgetName) => {
    const name = String(widgetName ?? "").toLowerCase();
    if (/ckpt|checkpoint/.test(name)) return "checkpoints";
    if (/unet|diffusion_model|model_name/.test(name)) return "diffusion_models";
    if (/vae/.test(name)) return "vae";
    if (/lora/.test(name)) return "loras";
    if (/clip_vision/.test(name)) return "clip_vision";
    if (/control_net|controlnet/.test(name)) return "controlnet";
    if (/clip|text_encoder|t5/.test(name)) return "text_encoders";
    if (/upscale/.test(name)) return "upscale_models";
    if (/style_model/.test(name)) return "style_models";
    if (/embedding/.test(name)) return "embeddings";
    return "";
  };
  for (const entry of collectComboWidgets()) {
    out.push({ name: entry.value, hint: hintOf(entry.widget.name) });
  }
  for (const stack of collectLoraStacks()) {
    for (const row of stack.rows ?? []) out.push({ name: row.name, hint: "loras" });
  }
  return out;
}

// ---------------------------------------------------------------------------
// 编辑对话框
// ---------------------------------------------------------------------------

let activeDialog = null;
// openEditor 要先取回模型目录（一次 /models 请求）才建对话框。那段空档里
// 再点一次 ✎，第二个调用会再叠一个遮罩 —— 而 closeEditor() 只认最后建的
// 那个，下面那个再也关不掉，整块画布被半透明遮罩挡住点不动（真机：连点两
// 次 = 2 个遮罩 / 2 个对话框）。
let editorOpening = false;

function closeEditor() {
  if (!activeDialog) return;
  // 正在拖行时对话框被关掉（Esc / 点外部）：把 document 上的拖拽监听收掉。
  activeDialog.cleanup?.();
  activeDialog.abort.abort();
  activeDialog.element.remove();
  activeDialog = null;
}

let fieldSeq = 0;

function labeledField(labelText, control, hint) {
  const wrap = elem("div", "qgtools-note-field");
  const label = elem("label", "", labelText);
  // 点标签要聚焦到它的输入框；label 的 for 得指向一个 id。分段按钮那种
  // 一组控件没有单一目标，就不连。
  if (/^(INPUT|TEXTAREA|SELECT)$/.test(control?.tagName ?? "")) {
    control.id ||= `qgtools-note-field-${(fieldSeq += 1)}`;
    label.htmlFor = control.id;
  }
  wrap.append(label, control);
  // hint 可以是字符串，也可以是现成的节点（例如随输入更新的字数额度）。
  if (typeof hint === "string") wrap.append(elem("span", "hint", hint));
  else if (hint) wrap.append(hint);
  return wrap;
}

function textInput(value, placeholder) {
  const box = elem("input");
  box.type = "text";
  box.value = value ?? "";
  if (placeholder) box.placeholder = placeholder;
  return box;
}

function folderPicker(value, folders) {
  const select = elem("select");
  const options = [...folders];
  if (value && !options.includes(value)) options.push(value);
  if (!options.includes("")) options.unshift("");
  for (const folder of options) {
    const option = elem("option", "", folder || zhPair("(folder)", "（文件夹）"));
    option.value = folder;
    select.append(option);
  }
  select.value = value ?? "";
  return select;
}

// 行首拖拽手柄的六点图标（和 LoRA 栈的行手柄同一种视觉）。
const GRIP_SVG = '<svg viewBox="0 0 8 14" aria-hidden="true">'
  + '<circle cx="2" cy="2" r="1.3"/><circle cx="6" cy="2" r="1.3"/>'
  + '<circle cx="2" cy="7" r="1.3"/><circle cx="6" cy="7" r="1.3"/>'
  + '<circle cx="2" cy="12" r="1.3"/><circle cx="6" cy="12" r="1.3"/></svg>';

// 一张可编辑的小表。columns 描述每列表头；行是普通对象，read 时按编辑后的
// 值读回来。每行最左有拖拽手柄：按住上下拖可调整顺序，松手后 entries 与
// DOM 顺序一起变 —— 保存、JSON 切换、卡片渲染都按 entries 顺序读。
function editableTable(kind, columns, rows, makeRow, maxRows = ROW_CAP) {
  const box = elem("div", "qgtools-note-table");
  const head = elem("div", `qgtools-note-trow ${kind} head`);
  // 第一列是拖拽手柄（表头留白），最后一列是删除按钮（表头留白）。
  head.append(elem("span"));
  for (const column of columns) head.append(elem("span", "", column));
  head.append(elem("span"));
  box.append(head);
  const body = elem("div", "qgtools-note-table");
  box.append(body);
  const entries = [];

  // 拖拽状态：pointerdown 挂在手柄上，move/up 走 document capture 阶段
  // （ComfyUI 画布会 stopPropagation，冒泡阶段收不到）。移动超过 4px 才算
  // 拖拽，避免单纯点一下手柄就被当成重排。
  let drag = null;
  const stopDrag = () => {
    if (!drag) return null;
    const finished = drag;
    drag = null;
    document.removeEventListener("pointermove", onDragMove, true);
    document.removeEventListener("pointerup", onDragUp, true);
    document.removeEventListener("pointercancel", onDragUp, true);
    for (const entry of entries) entry.line.classList.remove("dragging", "drop-above", "drop-below");
    return finished;
  };
  const onDragMove = (event) => {
    if (!drag) return;
    if (!drag.active) {
      if (Math.abs(event.clientY - drag.startY) < 4 && Math.abs(event.clientX - drag.startX) < 4) return;
      drag.active = true;
      drag.line.classList.add("dragging");
    }
    event.preventDefault();
    // 插入位置：找到第一个中线还在鼠标下方的行，插到它前面；都不满足就放末尾。
    const lines = entries.map((entry) => entry.line).filter((line) => line !== drag.line);
    let target = null;
    for (const line of lines) {
      const rect = line.getBoundingClientRect();
      if (event.clientY < rect.top + rect.height / 2) { target = line; break; }
    }
    drag.target = target;
    for (const entry of entries) entry.line.classList.remove("drop-above", "drop-below");
    if (target) target.classList.add("drop-above");
    else if (lines.length) lines[lines.length - 1].classList.add("drop-below");
  };
  const onDragUp = (event) => {
    const finished = stopDrag();
    if (!finished || !finished.active || event.type !== "pointerup") return;
    const from = entries.indexOf(finished.entry);
    if (from < 0) return;
    // target=null 表示鼠标落在所有行下方：放到末尾。
    entries.splice(from, 1);
    const at = finished.target ? entries.findIndex((entry) => entry.line === finished.target) : -1;
    entries.splice(at >= 0 ? at : entries.length, 0, finished.entry);
    for (const entry of entries) body.append(entry.line);
  };

  const add = (row) => {
    // 超过上限的行会在 normalizeNote 保存时被静默截掉；这里直接拦住。
    if (entries.length >= maxRows) return null;
    const line = elem("div", `qgtools-note-trow ${kind}`);
    const grip = elem("button", "qgtools-note-grip");
    grip.type = "button";
    grip.title = zhPair("Drag to reorder", "拖动调整顺序");
    grip.setAttribute("aria-label", zhPair("Drag to reorder", "拖动调整顺序"));
    grip.innerHTML = GRIP_SVG;
    grip.addEventListener("pointerdown", (event) => {
      if (event.button !== 0 || entries.length < 2) return;
      event.preventDefault();
      event.stopPropagation();
      stopDrag();
      drag = { entry, line, startY: event.clientY, startX: event.clientX, active: false, target: null };
      document.addEventListener("pointermove", onDragMove, true);
      document.addEventListener("pointerup", onDragUp, true);
      document.addEventListener("pointercancel", onDragUp, true);
    });
    const controls = makeRow(row ?? {});
    const remove = elem("button", "qgtools-note-x", "✕");
    remove.type = "button";
    remove.title = zh("Remove this row");
    const entry = { line, controls };
    remove.addEventListener("click", () => {
      line.remove();
      // 🔴 indexOf 找不到时返回 -1，而 splice(-1, 1) 删的是"最后一个"——
      // 同一行被点两次就会静默少一条。只在真找到时删。
      const at = entries.indexOf(entry);
      if (at >= 0) entries.splice(at, 1);
    });
    line.append(grip, ...controls, remove);
    body.append(line);
    entries.push(entry);
    return entry;
  };
  for (const row of rows) add(row);
  return { box, add, entries, cancelDrag: stopDrag };
}

async function openEditor(state, seed = null) {
  if (editorOpening) return;
  editorOpening = true;
  try {
    // seed 是编辑器不从节点、而从别处起步时的初值：从 JSON 视图切回来时，
    // 那里面的文本才是较新的一份。打开编辑器时顺手关掉磁贴的阅读弹窗。
    closeReader();
    await openEditorOnce(state, seed);
  } finally {
    editorOpening = false;
  }
}

async function openEditorOnce(state, seed = null) {
  closeEditor();
  ensureCss();
  const folders = await fetchModelFolders();
  const folderOptions = [...new Set([
    ...COMMON_FOLDERS,
    ...folders.filter(isModelFolder),
  ])];
  // draft 是填充表单的起点。seed 是从 JSON 视图过来时较新的文本；节点
  // 本身在 Save 之前一直不动。
  const draft = normalizeNote(seed ?? state.note);
  // 存档本身超过上限（手改过的工作流 / 旧版写出的 JSON）时 normalizeNote 会
  // 裁掉多出来的内容（安全底线）；打开时先说清楚，别让用户点一下保存就悄悄
  // 少掉行或正文。
  let storedBodyOver = 0;
  let storedOverCap = false;
  if (!seed) {
    try {
      const over = noteOverflow(JSON.parse(state.valueWidget.value));
      storedBodyOver = over.body;
      storedOverCap = over.rows.length > 0;
    } catch {
      storedBodyOver = 0;
      storedOverCap = false;
    }
  }

  const overlay = elem("div", "qgtools-note-overlay");
  const dialog = elem("div", "qgtools-note-dialog");
  const head = elem("div", "qgtools-note-dhead");
  head.append(elem("span", "", zh("Workflow Note")), elem("span", "spacer"));
  const jsonToggle = elem("button", "qgtools-note-btn", "JSON");
  jsonToggle.type = "button";
  jsonToggle.title = zh("Edit the raw card JSON instead of the form");
  head.append(jsonToggle);
  const body = elem("div", "qgtools-note-dbody");
  const foot = elem("div", "qgtools-note-dfoot");
  const error = elem("span", "qgtools-note-error");
  const capMessage = () => zhPair(`Each list holds at most ${ROW_CAP} rows`, `每个清单最多 ${ROW_CAP} 行`);
  // 正文超限：说明超了多少字符并拒绝保存；文本框里的全文原样留着，让作者自己精简。
  const bodyMessage = (over) => zhPair(
    `The body is ${over.toLocaleString()} characters over the ${BODY_CAP.toLocaleString()}-character limit - shorten it or Cancel.`,
    `正文超出 ${BODY_CAP.toLocaleString()} 字上限 ${over.toLocaleString()} 个字符——请精简，或点取消。`);
  const storedBodyMessage = (over) => zhPair(
    `The saved body is ${over.toLocaleString()} characters over the limit; only the first ${BODY_CAP.toLocaleString()} characters were loaded. Trim it before saving.`,
    `已存正文超出上限 ${over.toLocaleString()} 个字符，编辑器只载入了前 ${BODY_CAP.toLocaleString()} 字；保存前请先精简。`);
  const cancel = elem("button", "qgtools-note-btn", zh("Cancel"));
  cancel.type = "button";
  const save = elem("button", "qgtools-note-btn primary", zh("Save"));
  save.type = "button";
  foot.append(error, elem("span", "spacer"), cancel, save);
  if (storedBodyOver) error.textContent = storedBodyMessage(storedBodyOver);
  else if (storedOverCap) error.textContent = capMessage();
  dialog.append(head, body, foot);
  overlay.append(dialog);

  // --- 表单页 --------------------------------------------------------------
  const form = elem("div", "qgtools-note-dbody");
  form.style.padding = "0";
  form.style.overflow = "visible";
  const title = textInput(draft.title, zh("Krea 2 Outpaint"));
  const subtitle = textInput(draft.subtitle, zh("One line on what this workflow does"));
  const author = textInput(draft.author, zh("your name"));
  const accent = textInput(draft.accent, "#00b4aa");
  let layout = draft.layout;
  const seg = elem("div", "qgtools-note-seg");
  const segButtons = LAYOUTS.map((option) => {
    // zh() 里别放三元：自检按"zh( 之后第一个字符串"取键，会把 "card" 当键。
    const label = option === "card"
      ? zh("Card")
      : option === "banner"
        ? zh("Banner")
        : zhPair("Info tile", "信息磁贴");
    const button = elem("button", option === layout ? "on" : "", label);
    button.type = "button";
    button.addEventListener("click", () => {
      layout = option;
      segButtons.forEach((other, index) => other.classList.toggle("on", LAYOUTS[index] === option));
    });
    seg.append(button);
    return button;
  });
  const grid = elem("div", "qgtools-note-grid");
  grid.append(
    labeledField(zh("Title"), title),
    labeledField(zh("Author"), author),
    labeledField(zh("Subtitle"), subtitle),
    labeledField(zh("Layout"), seg,
      zh("Banner shows only the title, subtitle and author - a label for a column or stage.")
        + zhPair(
          " Info tile puts one button on the canvas that opens the full note.",
          " 信息磁贴只在画布上放一个按钮，点开即可阅读整张卡片。")),
    labeledField(zh("Accent color"), accent, zh("Hex like #00b4aa; empty keeps the pack teal.")),
  );
  form.append(grid);

  const bodyBox = elem("textarea");
  bodyBox.value = draft.body;
  bodyBox.placeholder = zh(
    "## How it works\n\n1. Load your image\n2. Drag the padding edges\n3. Queue\n\nMarkdown: # headings, **bold**, `code`, [links](https://...), - lists");
  // 字数额度：边写边报已用多少字，超了变红；保存时再硬拦一次。
  const bodyCount = elem("span", "qgtools-note-count");
  const refreshBodyCount = () => {
    const used = bodyBox.value.length;
    bodyCount.textContent = zhPair(
      `${used.toLocaleString()} / ${BODY_CAP.toLocaleString()} characters`,
      `${used.toLocaleString()} / ${BODY_CAP.toLocaleString()} 字`);
    bodyCount.classList.toggle("over", used > BODY_CAP);
  };
  bodyBox.addEventListener("input", refreshBodyCount);
  refreshBodyCount();
  form.append(labeledField(zh("How-to (Markdown)"), bodyBox, bodyCount));

  // 实时排版预览：展开后用与卡片同一个 parseMarkdown / appendMarkdown 渲染，
  // 所见即所得；收起时不解析（20 万字正文只在真正要看预览时才算）。
  const previewWrap = elem("details", "qgtools-note-mdpreview");
  previewWrap.append(elem("summary", "", zhPair("Preview formatting", "预览排版")));
  const previewBody = elem("div", "qgtools-note-body qgtools-note-mdpreview-body");
  previewWrap.append(previewBody);
  let previewFrame = 0;
  const refreshPreview = () => {
    if (!previewWrap.open) return;
    previewBody.textContent = "";
    previewBody.style.setProperty("--accent", accent.value.trim() || BRAND);
    if (!bodyBox.value.trim()) {
      previewBody.append(elem("span", "qgtools-note-mdpreview-empty",
        zhPair("Nothing to preview yet.", "还没有可预览的内容。")));
      return;
    }
    appendMarkdown(previewBody, bodyBox.value);
  };
  const schedulePreview = () => {
    if (!previewWrap.open || previewFrame) return;
    previewFrame = requestAnimationFrame(() => {
      previewFrame = 0;
      refreshPreview();
    });
  };
  previewWrap.addEventListener("toggle", () => {
    if (previewWrap.open) refreshPreview();
  });
  bodyBox.addEventListener("input", schedulePreview);
  accent.addEventListener("input", schedulePreview);
  form.append(previewWrap);

  const models = editableTable("models", MODEL_COLUMNS.map((column) => zh(column.label)), draft.models, (row) =>
    MODEL_COLUMNS.map(({ key, placeholder }) => (key === "dir"
      ? folderPicker(row.dir, folderOptions)
      : textInput(row[key], placeholder ? zh(placeholder) : undefined))));
  const modelTools = elem("div");
  const addModel = elem("button", "qgtools-note-btn", zh("+ model"));
  addModel.type = "button";
  addModel.addEventListener("click", () => {
    // 成功时清掉上一次（比如触顶）留下的提示，别让旧错误挂在那里误导人。
    error.textContent = models.add({ dir: "diffusion_models" }) ? "" : capMessage();
  });
  const grabModels = elem("button", "qgtools-note-btn",
    zhPair("Detect models from this workflow", "从当前工作流抓取模型"));
  grabModels.type = "button";
  grabModels.title = zhPair(
    "Add the model files used by the current graph; download links stay blank",
    "把当前工作流用到的模型文件加进来；下载链接留空由你填写");
  grabModels.addEventListener("click", async () => {
    const candidates = collectModelCandidates();
    if (!candidates.length) {
      error.textContent = zhPair("No model files found on the current graph",
        "当前工作流里没有找到模型文件");
      return;
    }
    const existing = models.entries.map(({ controls }) =>
      rowFromCells(MODEL_COLUMNS, controls.map((control) => control.value)));
    // 查本机清单的目录：候选带的 hint、常见目录，以及 /models 报上来的全部目录
    // （unet_gguf / clip_gguf / LLM 等非默认目录也在这里面）；已知的非模型目录
    // 排除。查不到的目录存 undefined，纯函数会跳过它，不会把"没查成"当成
    // "文件不在这里"。
    const dirs = [...new Set([
      ...candidates.map((candidate) => candidate.hint).filter(Boolean),
      ...COMMON_FOLDERS,
      ...folders.filter(isModelFolder),
    ])];
    const idleText = grabModels.textContent;
    grabModels.disabled = true;
    grabModels.textContent = zhPair("Detecting…", "抓取中…");
    try {
      const pairs = await Promise.all(dirs.map(async (dir) => [dir, await fetchModelFiles(dir)]));
      const folderMap = {};
      for (const [dir, files] of pairs) if (Array.isArray(files)) folderMap[dir] = files;
      const added = modelsFromGraph(candidates, folderMap, existing);
      let addedCount = 0;
      for (const row of added) {
        if (!models.add(row)) break;
        addedCount += 1;
      }
      const skipped = added.length - addedCount;
      error.textContent = addedCount
        ? (skipped
          ? zhPair(`Added ${addedCount} model(s); the list is capped at ${ROW_CAP} rows, ${skipped} skipped`,
            `已加入 ${addedCount} 个模型；清单最多 ${ROW_CAP} 行，还有 ${skipped} 个未加入`)
          : zhPair(`Added ${addedCount} model(s); fill in the download links`,
            `已加入 ${addedCount} 个模型，请补充下载链接`))
        : (added.length
          ? capMessage()
          : zhPair("All models here are already in the list", "这些模型都已在清单里了"));
    } finally {
      grabModels.disabled = false;
      grabModels.textContent = idleText;
    }
  });
  modelTools.append(addModel, grabModels);
  form.append(labeledField(zh("Models"), models.box,
    zh("Each row shows a Download button until the file is found in its folder (subfolders count). The note shows in grey under the file name.")),
  modelTools);

  // packRepositoryIndex() 是模块级的单次查询（见文件开头）。这里调一次做懒预热：
  // 第一次开编辑器付一次 ~3s 的拉取，之后开、按"探测"都复用同一个 promise。
  void packRepositoryIndex();

  const packs = editableTable("packs", [zh("Pack"), zh("URL"), zh("Probe node class")], draft.packs, (row) => [
    textInput(row.name, "ComfyUI-QG-tools"),
    textInput(row.url, "https://github.com/user/repo"),
    textInput(row.node, "QG_LoraLoader"),
  ]);
  const packTools = elem("div");
  packTools.style.display = "flex";
  packTools.style.gap = "6px";
  const addPack = elem("button", "qgtools-note-btn", zh("+ pack"));
  addPack.type = "button";
  addPack.addEventListener("click", () => {
    error.textContent = packs.add({}) ? "" : capMessage();
  });
  const detect = elem("button", "qgtools-note-btn", zh("Detect from this workflow"));
  detect.type = "button";
  detect.title = zh("List every custom node pack the open graph uses");
  detect.addEventListener("click", async () => {
    const types = collectGraphNodes(app.rootGraph ?? app.graph).map((node) => node.type);
    const have = new Set(packs.entries.map((entry) => entry.controls[0].value.trim()));
    // Manager 索引是首次调用时服务端现拼的 ~5MB 数据；按钮上如实反映，别让它
    // 看着像死了。记下点击时的文案再恢复，这样翻译过的标签也不会被写坏。
    const idleText = detect.textContent;
    detect.disabled = true;
    detect.textContent = zh("Detecting…");
    error.textContent = "";
    try {
      // ComfyUI 本身不提供包的仓库地址；本地唯一来源是 Manager 的缓存索引
      // （离线可用）。没发布过的包地址留空。
      const known = await packRepositoryIndex();
      for (const pack of packsFromGraph(types, pythonModuleOf)) {
        if (have.has(pack.name)) continue;
        const url = pack.name === "ComfyUI-QG-tools"
          ? QG_REPOSITORY
          : known.get(pack.name.toLowerCase()) || "";
        if (!packs.add(url ? { ...pack, url } : pack)) {
          error.textContent = capMessage();
          break;
        }
      }
    } finally {
      detect.disabled = false;
      detect.textContent = idleText;
    }
  });
  packTools.append(addPack, detect);
  form.append(labeledField(zh("Node packs"), packs.box,
    zh("The probe node class is checked against this install; a missing one marks the pack missing.")), packTools);

  const links = editableTable("links", [zh("Label"), zh("URL")], draft.links, (row) => [
    textInput(row.label, "GitHub"),
    textInput(row.url, "https://github.com/you"),
  ]);
  const linkTools = elem("div");
  const addLink = elem("button", "qgtools-note-btn", zh("+ link"));
  addLink.type = "button";
  addLink.addEventListener("click", () => {
    error.textContent = links.add({}) ? "" : capMessage();
  });
  linkTools.append(addLink);
  form.append(labeledField(zh("Links"), links.box, zh("Your pages: GitHub, Civitai, YouTube, Discord…")), linkTools);

  // --- 原始 JSON 页 ---------------------------------------------------------
  const jsonBox = elem("textarea", "json");
  let showingJson = false;

  const readForm = () => normalizeNote({
    title: title.value,
    subtitle: subtitle.value,
    author: author.value,
    body: bodyBox.value,
    layout,
    accent: accent.value,
    models: models.entries.map(({ controls }) => rowFromCells(MODEL_COLUMNS, controls.map((control) => control.value))),
    packs: packs.entries.map(({ controls }) => ({
      name: controls[0].value, url: controls[1].value, node: controls[2].value,
    })),
    links: links.entries.map(({ controls }) => ({ label: controls[0].value, url: controls[1].value })),
  });

  body.append(form);
  jsonToggle.addEventListener("click", () => {
    if (!showingJson) {
      const formValue = readForm();
      // 还没保存的超限正文：readForm() 已按 BODY_CAP 截过，JSON 视图里要看到
      // 全文，否则只是切一下页签就静默丢掉了超出的部分。
      if (bodyBox.value.length > BODY_CAP) formValue.body = bodyBox.value;
      jsonBox.value = JSON.stringify(formValue, null, 2);
      body.textContent = "";
      body.append(labeledField(zh("Card JSON"), jsonBox,
        zh("The exact text stored in the workflow. Save applies it.")));
      jsonToggle.textContent = zh("Form");
    } else {
      // 切回表单时丢掉没解析成功的 JSON 改动。
      try {
        const raw = JSON.parse(jsonBox.value);
        const over = noteOverflow(raw);
        if (over.body) {
          error.textContent = bodyMessage(over.body);
          return;
        }
        if (over.rows.length) {
          error.textContent = capMessage();
          return;
        }
        const parsed = normalizeNote(raw);
        closeEditor();
        // 🔴 这里以前写的是 `state.note = parsed; openEditor(state)`，而
        // openEditor 一进去就用 `normalizeNote(widget.value)` 重新读 ——
        // 于是在 JSON 里改好的内容，点"表单"之后静默变回原来的样子。
        // 把解析结果作为这次编辑的起点交过去，Save 才写进节点，Cancel 丢弃。
        openEditor(state, parsed);
        return;
      } catch {
        error.textContent = zh("That JSON does not parse - fix it or Cancel.");
        return;
      }
    }
    showingJson = !showingJson;
  });

  const commit = () => {
    const wasTile = state.note.layout === "tile" && !noteIsEmpty(state.note);
    let next;
    if (showingJson) {
      let raw;
      try {
        raw = JSON.parse(jsonBox.value);
      } catch {
        error.textContent = zh("That JSON does not parse - fix it or Cancel.");
        return;
      }
      const over = noteOverflow(raw);
      if (over.body) {
        error.textContent = bodyMessage(over.body);
        return;
      }
      if (over.rows.length) {
        error.textContent = capMessage();
        return;
      }
      next = normalizeNote(raw);
    } else {
      // normalizeNote 会把正文按 BODY_CAP 截断（安全底线）；超限时绝不静默
      // 截断 —— 拒绝保存，文本框里的全文留着让作者自己精简。
      const overBody = bodyBox.value.length - BODY_CAP;
      if (overBody > 0) {
        error.textContent = bodyMessage(overBody);
        return;
      }
      next = readForm();
    }
    state.note = next;
    state.valueWidget.value = serializeNote(next);
    closeEditor();
    renderCard(state);
    applyLayoutSize(state, wasTile);
    state.node.setDirtyCanvas?.(true, true);
    notifyQgChange();
  };
  // 除了 Save 之外的每条退出路径：改过就先问，然后丢掉草稿（包括从 JSON 视图
  // 带过来的那份）。
  const saved = () => JSON.stringify(normalizeNote(state.valueWidget.value));
  const changed = () => {
    if (!showingJson) {
      if (bodyBox.value.length > BODY_CAP) return true;
      return JSON.stringify(readForm()) !== saved();
    }
    try {
      const raw = JSON.parse(jsonBox.value);
      // 超过上限的草稿也算改过：normalizeNote 会把它裁回上限，直接比会误判"没改"。
      const over = noteOverflow(raw);
      if (over.body || over.rows.length) return true;
      return JSON.stringify(normalizeNote(raw)) !== saved();
    } catch { return true; }
  };
  let asking = false;
  const discardEdits = async () => {
    if (asking) return;
    if (changed()) {
      asking = true;
      const discard = await confirmDiscard();
      asking = false;
      if (!discard) return;
    }
    state.note = normalizeNote(state.valueWidget.value);
    closeEditor();
  };
  save.addEventListener("click", commit);
  cancel.addEventListener("click", discardEdits);

  const abort = new AbortController();
  // 对话框里敲的键归对话框，别传给画布当快捷键。
  overlay.addEventListener("keydown", (event) => {
    event.stopPropagation();
    if (event.key === "Escape") void discardEdits();
    if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) commit();
  }, { signal: abort.signal });
  overlay.addEventListener("pointerdown", (event) => {
    event.stopPropagation();
    if (event.target === overlay) void discardEdits();
  }, { signal: abort.signal });
  overlay.addEventListener("wheel", (event) => event.stopPropagation(), { signal: abort.signal });
  document.body.append(overlay);
  activeDialog = {
    element: overlay,
    abort,
    cleanup: () => {
      models.cancelDrag();
      packs.cancelDrag();
      links.cancelDrag();
    },
  };
  title.focus();
}

// ---------------------------------------------------------------------------
// 挂到节点上
// ---------------------------------------------------------------------------

function mountPanel(node) {
  if (node.__qgNote) return node.__qgNote;
  ensureCss();
  const widget = node.widgets?.find((item) => item.name === "note");
  if (!widget) return null;
  hideWidget(widget);

  const root = elem("div", "qgtools-note");
  const card = elem("div", "qgtools-note-card");
  const scroll = elem("div", "qgtools-note-scroll");
  card.append(scroll);
  root.append(card);
  // 在卡片里选文字或滚动不能被当成拖节点；按在卡片空白处仍然让给画布。
  scroll.addEventListener("pointerdown", (event) => {
    if (event.target !== scroll) event.stopPropagation();
  });

  const domWidget = node.addDOMWidget(PANEL_WIDGET, "qg_workflow_note", root, {
    serialize: false,
    hideOnZoom: false,
    getMinHeight: () => CARD_MIN_HEIGHT + WIDGET_FRAME,
  });
  keepDomWidgetWidthAuto(domWidget);
  // 也不随工作流保存：options.serialize 只管不进 prompt，存下的值按位置回来。
  domWidget.serialize = false;
  fillNodeHeight(domWidget, {
    minWidth: PANEL_MIN_WIDTH,
    minHeight: () => (domWidget.options.getMinHeight?.() ?? CARD_MIN_HEIGHT + WIDGET_FRAME),
    minNodeSize: [PANEL_MIN_WIDTH, 120],
    exactMinWidth: true,
  });

  // valueWidget 是隐藏的 STRING（编辑器写进去的存档）；domWidget 是排版用的面板。
  const state = (node.__qgNote = {
    node, domWidget, valueWidget: widget, root, card, scroll, rows: [],
    note: normalizeNote(widget.value),
  });
  // 经典画布：拖角到卡片刚好全露就停；盒子变化时（第一次显示、节点被拉宽或
  // 拉窄导致文字重排）重新适配。磁贴布局不参与：它有自己的最小高度。
  holdNodeMinHeight(node, () => (isClassicCanvas() && state.note.layout !== "tile" ? state.fitHeight : undefined));
  // 回调里同步量高会改 root 的样式（被观察的元素本身），浏览器会报
  // "ResizeObserver loop completed with undelivered notifications"；放到下一帧。
  state.fitFrame = 0;
  state.scheduleFit = () => {
    if (state.fitFrame) return;
    state.fitFrame = requestAnimationFrame(() => {
      state.fitFrame = 0;
      fitCard(state);
    });
  };
  state.resizeObserver = new ResizeObserver(() => state.scheduleFit());
  state.resizeObserver.observe(root);
  renderCard(state);
  node.setSize?.([
    Math.max(node.size?.[0] ?? 0, DEFAULT_SIZE[0]),
    Math.max(node.size?.[1] ?? 0, DEFAULT_SIZE[1]),
  ]);
  return state;
}

app.registerExtension({
  name: "QG.WorkflowNote",
  settings: [
    {
      id: SETTING_AUTO_POINT,
      category: ["QG-tools", "Workflow", "Workflow Note"],
      name: zhPair(
        "Point loaders at a model's only copy in a subfolder (QG)",
        "模型在子文件夹里只有一份副本时自动指向加载器（QG）",
      ),
      tooltip: zhPair(
        "When a model file sits in a subfolder and is the only copy in its folder, " +
          "and a loader in the workflow still asks for the bare file name (ComfyUI " +
          "marks that loader red), the note points the loader straight at the found " +
          "copy instead of waiting for the Use it button. Turn off to always choose " +
          "yourself with Use it.",
        "模型文件在子文件夹里、同目录只有这一份副本，而工作流里的加载器还写着裸文件名" +
          "（ComfyUI 会标红找不到）时，说明卡直接把加载器指向找到的那份，不用点「使用它」。" +
          "关闭后一律由你点「使用它」来选择。",
      ),
      type: "boolean",
      defaultValue: true,
    },
  ],
  beforeRegisterNodeDef(nodeType, nodeData) {
    if (nodeData?.name !== NODE_CLASS) return;
    hideInputsInDef(nodeData, ["note"]);
    chainCallback(nodeType.prototype, "onNodeCreated", function () {
      mountPanel(this);
    });
    chainCallback(nodeType.prototype, "onConfigure", function () {
      // 存下的控件值比 onNodeCreated 晚到：这里重读一遍，并保留存下的尺寸，
      // 别用面板要的默认尺寸。适配跑在 ComfyUI 给打开的工作流拍快照之前，
      // 所以把一张存矮了的卡片撑高不会把它标成"已修改"。
      queueMicrotask(() => {
        const state = mountPanel(this);
        if (!state) return;
        state.note = normalizeNote(state.valueWidget.value);
        renderCard(state);
        fitCard(state);
      });
    });
    chainCallback(nodeType.prototype, "getExtraMenuOptions", function (_canvas, options) {
      const state = this.__qgNote;
      if (!state || !Array.isArray(options)) return;
      // 在画布上点的时候现编，翻译插件的 DOM 监视器看不到这个标签：得自己过 zh()。
      options.unshift({ content: zh("✎ Edit Workflow Note"), callback: () => openEditor(state) }, null);
    });
    chainCallback(nodeType.prototype, "refreshComboInNode", function () {
      const state = this.__qgNote;
      if (state) verifyModels(state, true);
    });
    chainCallback(nodeType.prototype, "onRemoved", function () {
      const state = this.__qgNote;
      if (activeReader?.state === state) closeReader();
      closeEditor();
      state?.resizeObserver?.disconnect();
      if (state?.fitFrame) cancelAnimationFrame(state.fitFrame);
      this.__qgNote = null;
    });
  },
});
