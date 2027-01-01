// Folder browser dialog behind the "Browse folder" buttons of the
// folder-loading cards (Load Image Folder / Load Image List).
//
// A web page cannot open a native folder picker that returns a real path -
// the browser only ever hands back a picked folder's name - so the dialog
// lists one folder's sub-folders from /qg-tools/folder_browse/list
// (nodes/_qg_folder_browse.py) and walks the tree here. The caller only gets
// the chosen path back through onPick.
//
// One dialog at a time: opening another closes the first. Esc, the overlay,
// the close cross and Cancel all close it without picking.

import { api } from "/scripts/api.js";
import { BRAND } from "./index.mjs?v=202701011340";
import { keepKeyInField } from "./canvas_passthrough.mjs?v=202701011340";
import { zhPair } from "./zh.mjs?v=202701011340";

const CSS_ID = "qgtools-folder-browse-css";
const ROUTE = "/qg-tools/folder_browse/list";
const FONT = `-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif`;
const MONO = `ui-monospace,"SF Mono",Menlo,Consolas,monospace`;

let openDialog = null;

// 浏览弹窗与后端路径都按绝对路径解析；相对路径不作为起点，否则用户填的
// "auto/2026" 会被当成进程 cwd 下的路径而打不开，弹窗反而回退默认目录并报错。
export function isAbsolutePath(value) {
  return /^(?:[A-Za-z]:[\\/]|\/)/.test(String(value ?? "").trim());
}

function ensureCss() {
  if (document.getElementById(CSS_ID)) return;
  const style = document.createElement("style");
  style.id = CSS_ID;
  style.textContent = `
.qgtools-fb-overlay{position:fixed;inset:0;z-index:10002;display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,.45);font:12px/1.35 ${FONT};color:#d7dde2}
.qgtools-fb-dialog{display:flex;flex-direction:column;gap:8px;width:min(560px,92vw);max-height:min(540px,84vh);padding:12px;box-sizing:border-box;border:1px solid #3a4047;border-radius:10px;background:#1c1f23;box-shadow:0 18px 48px rgba(0,0,0,.55)}
.qgtools-fb-head{display:flex;align-items:center;justify-content:space-between;gap:8px}
.qgtools-fb-title{font:600 13px/1.2 ${FONT};color:#eef7f6}
.qgtools-fb-x{flex:none;width:24px;height:24px;display:grid;place-items:center;padding:0;border:1px solid transparent;border-radius:6px;background:transparent;color:#8ba3a1;font:15px/1 ${FONT};cursor:pointer}
.qgtools-fb-x:hover{border-color:#2a3437;color:#fff}
.qgtools-fb-bar{display:flex;align-items:center;gap:6px}
.qgtools-fb-up{flex:none;width:30px;height:28px;display:grid;place-items:center;padding:0;border:1px solid #2a3437;border-radius:6px;background:#16201f;color:#d8ecea;font:600 13px/1 ${FONT};cursor:pointer}
.qgtools-fb-up:hover:not(:disabled){border-color:${BRAND};color:#fff}
.qgtools-fb-up:disabled{opacity:.35;cursor:default}
.qgtools-fb-path{flex:1 1 auto;min-width:0;height:28px;padding:0 8px;box-sizing:border-box;border:1px solid #2a3437;border-radius:6px;background:#0b0f10;color:#eef7f6;font:11.5px ${MONO};outline:0}
.qgtools-fb-path:focus{border-color:${BRAND}}
.qgtools-fb-path::placeholder{color:#4f6462;font-family:${FONT}}
.qgtools-fb-quick{display:flex;flex-wrap:wrap;gap:5px;min-height:0}
.qgtools-fb-chip{height:22px;padding:0 8px;border:1px solid #2a3437;border-radius:6px;background:#16201f;color:#b9cfcd;font:600 10.5px/1 ${FONT};cursor:pointer;white-space:nowrap}
.qgtools-fb-chip:hover{border-color:${BRAND};color:#fff}
.qgtools-fb-list{flex:1 1 auto;min-height:140px;overflow:auto;border:1px solid #2a3437;border-radius:6px;background:#0b0f10;overscroll-behavior:contain}
.qgtools-fb-item{display:flex;align-items:center;gap:7px;width:100%;padding:5px 9px;box-sizing:border-box;border:none;border-radius:0;background:transparent;color:#d7dde2;font:12px/1.3 ${FONT};text-align:left;cursor:pointer}
.qgtools-fb-item:hover,.qgtools-fb-item:focus-visible{background:#2c3238;color:#fff;outline:none}
.qgtools-fb-glyph{flex:none;color:#8ba3a1}
.qgtools-fb-name{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.qgtools-fb-note{padding:14px 10px;color:#8ba3a1;text-align:center}
.qgtools-fb-foot{display:flex;align-items:center;gap:6px}
.qgtools-fb-now{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:#8ba3a1;font:11px/1.2 ${MONO}}
.qgtools-fb-btn{flex:none;height:28px;padding:0 12px;border:1px solid #2a3437;border-radius:6px;background:#16201f;color:#d8ecea;font:600 11px/1 ${FONT};cursor:pointer;white-space:nowrap}
.qgtools-fb-btn:hover:not(:disabled){border-color:${BRAND};color:#fff}
.qgtools-fb-pick{border-color:${BRAND};background:rgba(0,180,170,.18);color:#fff}
.qgtools-fb-pick:hover:not(:disabled){background:rgba(0,180,170,.3)}
.qgtools-fb-btn:disabled{opacity:.45;cursor:default}
`;
  document.head.append(style);
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

/** Close the open dialog, if any (Escape does the same). */
export function closeFolderBrowser() {
  openDialog?.close();
}

/**
 * Open the folder browser.
 *
 * @param {object} [options]
 * @param {string} [options.start] folder to open first (blank: the server default)
 * @param {(path: string) => void} [options.onPick] called with the chosen folder
 */
export function openFolderBrowser({ start = "", onPick = null } = {}) {
  ensureCss();
  openDialog?.close();

  const title = zhPair("Choose a folder", "选择文件夹");
  const overlay = el("div", "qgtools-fb-overlay");
  const dialog = el("div", "qgtools-fb-dialog");
  dialog.setAttribute("role", "dialog");
  dialog.setAttribute("aria-modal", "true");
  dialog.setAttribute("aria-label", title);

  const head = el("div", "qgtools-fb-head");
  head.append(el("span", "qgtools-fb-title", title));
  const closeX = el("button", "qgtools-fb-x", "×");
  closeX.type = "button";
  closeX.title = zhPair("Close", "关闭");
  closeX.setAttribute("aria-label", closeX.title);
  head.append(closeX);

  const bar = el("div", "qgtools-fb-bar");
  const up = el("button", "qgtools-fb-up", "↑");
  up.type = "button";
  up.title = zhPair("Up one level", "上一级");
  up.setAttribute("aria-label", up.title);
  up.disabled = true;
  const pathInput = el("input", "qgtools-fb-path");
  pathInput.type = "text";
  pathInput.spellcheck = false;
  pathInput.placeholder = zhPair("Type or paste a folder path, Enter to open", "输入或粘贴文件夹路径，回车打开");
  pathInput.setAttribute("aria-label", zhPair("Folder path", "文件夹路径"));
  bar.append(up, pathInput);

  const quick = el("div", "qgtools-fb-quick");
  const list = el("div", "qgtools-fb-list");
  list.setAttribute("role", "listbox");
  list.setAttribute("aria-label", title);

  const foot = el("div", "qgtools-fb-foot");
  const now = el("span", "qgtools-fb-now");
  const cancel = el("button", "qgtools-fb-btn", zhPair("Cancel", "取消"));
  cancel.type = "button";
  const pick = el("button", "qgtools-fb-btn qgtools-fb-pick", zhPair("Use this folder", "选择此文件夹"));
  pick.type = "button";
  pick.disabled = true;
  foot.append(now, cancel, pick);

  dialog.append(head, bar, quick, list, foot);
  overlay.append(dialog);
  document.body.append(overlay);

  const state = { path: "", parent: null, dirs: [], roots: [], quick: [], closed: false };
  let serial = 0;

  const close = () => {
    if (state.closed) return;
    state.closed = true;
    overlay.remove();
    if (openDialog === handle) openDialog = null;
  };
  const handle = { close };

  const quickLabel = (label) => {
    if (label === "input") return zhPair("Input folder", "输入目录");
    if (label === "output") return zhPair("Output folder", "输出目录");
    if (label === "home") return zhPair("Home", "主目录");
    return String(label ?? "");
  };

  const renderChips = () => {
    quick.replaceChildren();
    for (const place of [...(state.roots ?? []), ...(state.quick ?? [])]) {
      if (!place?.path) continue;
      const chip = el("button", "qgtools-fb-chip", quickLabel(place.label ?? place.name ?? place.path));
      chip.type = "button";
      chip.title = place.path;
      chip.addEventListener("click", () => load(place.path));
      quick.append(chip);
    }
  };

  const showNote = (text) => {
    list.replaceChildren(el("div", "qgtools-fb-note", text));
  };

  const renderList = () => {
    list.replaceChildren();
    if (!state.dirs.length) {
      showNote(zhPair("No sub-folders here", "这里没有子文件夹"));
      return;
    }
    for (const dir of state.dirs) {
      const item = el("button", "qgtools-fb-item");
      item.type = "button";
      item.setAttribute("role", "option");
      item.title = dir.path;
      item.append(el("span", "qgtools-fb-glyph", "▸"), el("span", "qgtools-fb-name", dir.name));
      item.addEventListener("click", () => load(dir.path));
      list.append(item);
    }
    if (state.truncated) {
      const limit = Number(state.limit) > 0 ? String(state.limit) : "";
      list.append(el("div", "qgtools-fb-note",
        zhPair(`Showing the first ${limit} folders only`, `只列出前 ${limit} 个子文件夹`)));
    }
  };

  const apply = (data) => {
    state.path = data.path ?? "";
    state.parent = data.parent ?? null;
    state.dirs = Array.isArray(data.dirs) ? data.dirs : [];
    state.roots = Array.isArray(data.roots) ? data.roots : state.roots;
    state.quick = Array.isArray(data.quick) ? data.quick : state.quick;
    state.truncated = Boolean(data.truncated);
    state.limit = Number(data.limit) || 0;
    pathInput.value = state.path;
    now.textContent = state.path;
    now.title = state.path;
    up.disabled = !state.parent;
    pick.disabled = !state.path;
    renderChips();
    renderList();
  };

  // Returns "ok" | "fail" | "stale" ("stale" = a newer load or close won the race).
  // retryDefault: only for the very first load. A starting folder can simply not
  // exist yet (e.g. a save path the user has not created), so on failure fall back
  // to the default folder — chips and the folder list stay usable — with the
  // reason pinned on top of the list.
  async function load(path, retryDefault = false) {
    const mine = ++serial;
    const target = String(path ?? "").trim();
    showNote(zhPair("Reading…", "读取中…"));
    let data;
    try {
      const query = target ? `?path=${encodeURIComponent(target)}` : "";
      const response = await api.fetchApi(`${ROUTE}${query}`);
      data = await response.json();
    } catch (_error) {
      data = null;
    }
    if (state.closed || mine !== serial) return "stale";
    if (!data || data.ok !== true) {
      const why = data?.error ? String(data.error) : "";
      const text = zhPair("Cannot open this folder", "打不开这个文件夹") + (why ? ` · ${why}` : "");
      if (retryDefault && target) {
        const fallback = await load("");
        if (state.closed || fallback === "stale") return "stale";
        if (fallback === "fail") {
          showNote(text);
          return "fail";
        }
        list.prepend(el("div", "qgtools-fb-note", text));
        return "fail";
      }
      showNote(text);
      return "fail";
    }
    apply(data);
    return "ok";
  }

  // ---- events
  closeX.addEventListener("click", close);
  cancel.addEventListener("click", close);
  overlay.addEventListener("pointerdown", (event) => {
    if (event.target === overlay) close();
  });
  overlay.addEventListener("keydown", (event) => {
    keepKeyInField(event);
    if (event.key === "Escape") {
      event.preventDefault();
      close();
    }
  });
  up.addEventListener("click", () => {
    if (state.parent) load(state.parent);
  });
  pick.addEventListener("click", () => {
    if (!state.path) return;
    try { onPick?.(state.path); } finally { close(); }
  });
  pathInput.addEventListener("keydown", (event) => {
    keepKeyInField(event);
    if (event.key === "Enter") {
      event.preventDefault();
      load(pathInput.value);
    } else if (event.key === "Escape") {
      event.preventDefault();
      close();
    }
  });

  openDialog = handle;
  loadInputFocus(pathInput);
  void load(start, true);
}

function loadInputFocus(input) {
  try {
    input.focus({ preventScroll: true });
    input.select();
  } catch {
    /* focus is best effort */
  }
}
