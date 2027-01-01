// QG 导出图像列表 —— 常驻黑色预览舞台 + 右下角齿轮设置浮层（前端）
//
// 与「导出图像」完全同款：整套 DOM / 样式 / 浮层 / 输出同步由
// shared/export_panel.mjs 提供；这里只给 7 行参数定义（多一行「命名」）。
//
// 点齿轮弹出浮层面板，里面是原来那 7 行：格式 / 质量 / 色度 / 透明 / 命名 /
// 前缀 / 保存路径（带「选择文件夹」按钮，复用 shared/folder_browse.mjs）。
// 当前格式用不上的行（PNG 的质量、非 JPEG 的色度采样）用 muted 变暗并停用输入。
//
// 值仍由原来的 7 个标准 widget 承载：挂载时用 hideWidget 收起（不删），
// 存档 / 读档 / 撤销 / API 提交 / 控件接线的顺序全都照旧。
// 卡片行文案用 zhPair 在挂载时求值：模块顶层求值时界面语言可能还没挂上。

import { app } from "/scripts/app.js";
import { zhPair } from "../shared/index.mjs?v=202701011340";
import { COMBO_ZH } from "../shared/combo_zh.mjs?v=202701011340";
import { makeController } from "../shared/export_panel.mjs?v=202701011340";

const NODE_CLASS = "QG_ExportImageList";
// 折叠的顺序 = widgets_values 的顺序，别动。
const WIDGETS = ["format", "quality", "subsampling", "alpha_mode", "naming", "filename_prefix", "save_path"];
// 完整选项文案沿用下拉汉化表（combo_zh.mjs），浮层小标签放不下全文时挂在 title 里。
const COMBO = COMBO_ZH?.QG_ExportImageList ?? {};
const SUB_ZH = COMBO.subsampling ?? {
  "4:4:4": "4:4:4（最高画质）",
  "4:2:2": "4:2:2（均衡）",
  "4:2:0": "4:2:0（最省体积）",
};
const ALPHA_ZH = COMBO.alpha_mode ?? {
  "on-white": "合成白底",
  "on-black": "合成黑底",
  "keep-alpha": "保留透明（PNG / WEBP）",
};

const controller = makeController({
  nodeClass: NODE_CLASS,
  extensionName: "QG.ExportImageList",
  debugName: "__qgExportImageList",
  stateKey: "__qgExportListUi",
  panelWidget: "qgtools_export_list_panel",
  widgets: WIDGETS,
  title: () => zhPair("Export Image List settings", "导出图像列表设置"),
  emptyText: () => zhPair("Run once to load the export preview", "运行一次，载入导出预览"),
  version: 4,
  rows: () => [
    {
      widget: "format",
      kind: "segment",
      label: zhPair("Format", "格式"),
      labels: { JPEG: "JPEG", PNG: "PNG", WEBP: "WEBP" },
      titles: {
        JPEG: zhPair("Lossy and the smallest", "有损压缩，体积最小"),
        PNG: zhPair("Lossless and bulky", "无损，体积大"),
        WEBP: zhPair("Between the two, keeps transparency", "介于两者之间，可保留透明"),
      },
    },
    {
      widget: "quality",
      kind: "scrub",
      label: zhPair("Quality", "质量"),
      title: zhPair(
        "Encoding quality, 1-100, used by JPEG and WEBP only. PNG is lossless and ignores it.",
        "编码质量 1–100，只对 JPEG / WEBP 生效；PNG 无损，不读它。",
      ),
      mute: (values) => values.format === "PNG",
      muteTitle: zhPair("PNG is lossless — quality is ignored", "PNG 无损，不用质量"),
    },
    {
      widget: "subsampling",
      kind: "segment",
      label: zhPair("Chroma", "色度"),
      labels: { "4:4:4": "4:4:4", "4:2:2": "4:2:2", "4:2:0": "4:2:0" },
      titles: {
        "4:4:4": zhPair("Keep every bit of colour detail", SUB_ZH["4:4:4"]),
        "4:2:2": zhPair("Save around 15%, softens red and orange edges", SUB_ZH["4:2:2"]),
        "4:2:0": zhPair("Save a little more", SUB_ZH["4:2:0"]),
      },
      mute: (values) => values.format !== "JPEG",
      muteTitle: zhPair("JPEG only", "只对 JPEG 生效"),
    },
    {
      widget: "alpha_mode",
      kind: "segment",
      label: zhPair("Alpha", "透明"),
      labels: {
        "on-white": zhPair("White", "白底"),
        "on-black": zhPair("Black", "黑底"),
        "keep-alpha": zhPair("Keep", "保留"),
      },
      titles: {
        "on-white": zhPair("Composite onto white and save an opaque image", ALPHA_ZH["on-white"]),
        "on-black": zhPair("Composite onto black and save an opaque image", ALPHA_ZH["on-black"]),
        "keep-alpha": zhPair(
          "Keep the transparency (PNG / WEBP only; JPEG falls back to white)",
          ALPHA_ZH["keep-alpha"],
        ),
      },
    },
    {
      widget: "naming",
      kind: "segment",
      label: zhPair("Naming", "命名"),
      labels: {
        keep: zhPair("Keep", "保持"),
        prefix: zhPair("Prefix", "前缀"),
        suffix: zhPair("Suffix", "后缀"),
        number: zhPair("Number", "编号"),
      },
      titles: {
        keep: zhPair("Use the original names from the names input", "保持原名：用文件名列表里的原名，重名自动加 _001"),
        prefix: zhPair("filename_prefix in front of the original name", "前缀+原名：文件名前缀加在原名前面"),
        suffix: zhPair("filename_prefix after the original name", "原名+后缀：文件名前缀加在原名后面"),
        number: zhPair("Ignore the names and count prefix_00001_", "编号命名：忽略名字，用 前缀_00001_ 递增"),
      },
    },
    {
      widget: "filename_prefix",
      kind: "text",
      label: zhPair("Prefix", "前缀"),
      tightLabel: true,
      placeholder: "ComfyUI",
      title: zhPair(
        "The word used by numbered naming and as the added part in prefix / suffix naming. Supports %date:yyyyMMdd%, %time:HHmmss%, %INDEX% and %BATCH%.",
        "编号命名与前缀 / 后缀命名用的文字。支持 %date:yyyyMMdd%、%time:HHmmss%、%INDEX%、%BATCH%。",
      ),
    },
    {
      widget: "save_path",
      kind: "text",
      label: zhPair("Save to", "保存到"),
      tightLabel: true,
      placeholder: zhPair("Empty = output folder", "留空 = 输出目录"),
      title: zhPair(
        "Empty writes into ComfyUI's output folder. A subfolder name, an absolute path, a network share, %USERPROFILE%-style variables and a leading ~ are accepted; system folders and drive roots are refused.",
        "留空写入 ComfyUI 的 output 目录。可填子目录名、绝对路径、网络共享、%USERPROFILE% 类环境变量或 ~ 开头；系统目录和盘符根会被拒绝。",
      ),
      button: {
        text: zhPair("Browse…", "选择文件夹"),
        title: zhPair("Browse this computer's folders and pick one", "浏览本机文件夹并选一个"),
        onClick: (node) => controller.browse(node),
      },
    },
  ],
});

app.registerExtension({
  name: "QG.ExportImageList",
  beforeRegisterNodeDef(nodeType, nodeData) {
    controller.registerNode(nodeType, nodeData);
  },
  onNodeOutputsUpdated() {
    controller.onNodeOutputsUpdated();
  },
  setup() {
    controller.setup();
  },
});
