// QG 文件夹类节点共享卡片（前端）
//
// QG_LoadImageFolder 与 QG_LoadImageList 共用同一套「文件夹 / 张数 / 子文件夹」
// 卡片行、目录浏览按钮与挂载逻辑。值仍由原来的标准 widget 承载：卡片只是把它们
// 藏起来并镜像显示，存档 / 读档 / 撤销 / API 提交 / 控件接线的顺序全都照旧。
// 行文案用 zhPair 在挂载时求值：模块顶层求值时界面语言可能还没挂上。

import { app } from "/scripts/app.js";
import { sizeFor } from "./node_width.mjs?v=202701011340";
import { chainCallback, notifyQgChange, zhPair } from "./index.mjs?v=202701011340";
import { commitWidgetValue, mountWidgetCard } from "./widget_card.mjs?v=202701011340";
import { openFolderBrowser, isAbsolutePath } from "./folder_browse.mjs?v=202701011340";

export function widgetOf(node, name) {
  return (node.widgets ?? []).find((widget) => widget.name === name) ?? null;
}

// 「选择文件夹」按钮：弹目录浏览，选中的路径写回 folder 控件。
export function browseFolder(node) {
  const current = String(widgetOf(node, "folder")?.value ?? "").trim();
  openFolderBrowser({
    start: isAbsolutePath(current) ? current : "",
    onPick: (path) => {
      const widget = widgetOf(node, "folder");
      if (!widget || String(widget.value ?? "") === path) return;
      commitWidgetValue(node, widget, path, app?.canvas ?? null);
      node.graph?.setDirtyCanvas?.(true, true);
      notifyQgChange();
    },
  });
}

export function folderRow() {
  return {
    widget: "folder",
    kind: "text",
    label: zhPair("Folder", "文件夹"),
    tightLabel: true,
    placeholder: zhPair("Absolute folder path", "文件夹绝对路径"),
    title: zhPair(
      "Absolute path of the folder to load. UNC network paths are refused.",
      "要加载的文件夹绝对路径，不支持网络（UNC）路径。",
    ),
    button: {
      text: zhPair("Browse…", "选择文件夹"),
      title: zhPair("Browse this computer's folders and pick one", "浏览本机文件夹并选一个"),
      onClick: (node) => browseFolder(node),
    },
  };
}

export function rangeRow() {
  return {
    pair: ["image_load_cap", "start_index"],
    label: zhPair("Range", "张数"),
    title: zhPair(
      "First field: the most images to load (0 = no limit). Second: how many images to skip first, in sorted order.",
      "前一个：最多加载几张（0 = 不限）。后一个：按排序先跳过前几张。",
    ),
  };
}

export function subfoldersRow() {
  return {
    widget: "include_subfolders",
    kind: "switch",
    label: zhPair("Subfolders", "子文件夹"),
    onText: zhPair("include", "包含"),
    offText: zhPair("skip", "仅当前"),
    title: zhPair(
      "Also walk into sub-folders. Everything is sorted together before the range is applied.",
      "连子文件夹一起加载。所有图片排序后再按张数范围截取。",
    ),
  };
}

// 注册一张文件夹类卡片：挂载 + 按尺寸表补宽 + 复制粘贴/撤销重做/子图进出都能补挂。
export function registerFolderCard({ nodeClass, extensionName, rows, globalKey }) {
  const minWidth = sizeFor(nodeClass).minW;
  const getRows = typeof rows === "function" ? rows : () => rows;
  const mount = (node) => {
    if (node.__qgFolderCard && !node.__qgFolderCard.disposed) return;
    node.__qgFolderCard = mountWidgetCard(node, { rows: getRows(), minWidth });
    // mountWidgetCard 的首次 refresh 在节点还没有宽度时退回 minWidth，尺寸表里的
    // 默认宽（w）会被挤没（实测新建出来是 270，表里 320）。这里按表把新节点补到 w；
    // 读档时 onConfigure 会把存档尺寸盖回来，用户拖过的宽不受影响。
    const width = sizeFor(nodeClass).w;
    if (width && Number.isFinite(Number(node.size?.[0])) && Math.abs(node.size[0] - width) > 0.5) {
      const height = Number(node.size[1]);
      if (typeof node.setSize === "function") node.setSize([width, Number.isFinite(height) ? height : 0]);
      else node.size[0] = width;
    }
  };
  app.registerExtension({
    name: extensionName,
    beforeRegisterNodeDef(nodeType, nodeData) {
      if (nodeData?.name !== nodeClass) return;
      chainCallback(nodeType.prototype, "onNodeCreated", function () {
        mount(this);
      });
      // 复制粘贴 / 撤销重做 / 子图进出都会走 onAdded —— 只挂 onNodeCreated 会漏。
      chainCallback(nodeType.prototype, "onAdded", function () {
        mount(this);
      });
    },
    setup() {
      if (globalKey) window[globalKey] = { version: 1, browse: (node) => browseFolder(node) };
    },
  });
}
