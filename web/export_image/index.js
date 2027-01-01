// QG 导出图像 —— 常驻黑色预览舞台 + 右下角齿轮设置浮层（前端）
//
// 布局与「图像对比」同一口径；整套 DOM / 样式 / 浮层 / 输出同步由
// shared/export_panel.mjs 提供（与导出图像列表同款），这里只给 6 行参数定义
// 与老存档前缀迁移逻辑。
//
// 点齿轮弹出浮层面板，里面是原来那 6 行：格式 / 质量 / 色度 / 透明 / 前缀 /
// 保存路径（带「选择文件夹」按钮，复用 shared/folder_browse.mjs）。关闭：
// 点面板外 / Esc / 再点齿轮 / 右上角 ×。
//
// 6 行的外观直接复用 widget_card 的 .qgtools-card-* 样式与行控件，但浮层卡片
// DOM 挂在 document.body（position:fixed），不占节点高度。
//
// 值仍由原来的 6 个标准 widget 承载：挂载时用 hideWidget 把它们收起来（不删），
// 存档 / 读档 / 撤销 / API 提交 / 控件接线的顺序全都照旧。当前格式用不上的行
// （PNG 的质量、非 JPEG 的色度）用 muted 变暗并停用输入；JPEG 下点「保留」立刻
// 落回白底。老存档里前缀的旧默认值 "QG" 仍按 properties.__qgPrefixMigrated
// 一次性迁到 "ComfyUI"。

import { app } from "/scripts/app.js";
import { chainCallback, notifyQgChange, zhPair } from "../shared/index.mjs?v=202701011340";
import { commitWidgetValue } from "../shared/widget_card_math.mjs?v=202701011340";
import { COMBO_ZH } from "../shared/combo_zh.mjs?v=202701011340";
import { makeController } from "../shared/export_panel.mjs?v=202701011340";

const NODE_CLASS = "QG_ExportImage";
// 折叠的顺序 = widgets_values 的顺序，别动。
const WIDGETS = ["format", "quality", "subsampling", "alpha_mode", "filename_prefix", "save_path"];
// 完整选项文案沿用下拉汉化表（combo_zh.mjs），浮层小标签放不下全文时挂在 title 里。
const COMBO = COMBO_ZH?.QG_ExportImage ?? {};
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
// 前缀默认值同 ComfyUI 原生 SaveImage（后端 INPUT_TYPES 也是 "ComfyUI"）。
// 老工作流里存的可能是这个节点从前的默认值 "QG"，读档时一次性迁到新值。
const DEFAULT_PREFIX = "ComfyUI";
const LEGACY_PREFIX = "QG";

function widgetOf(node, name) {
  return (node.widgets ?? []).find((widget) => widget.name === name) ?? null;
}

// 老存档里前缀是旧默认值 "QG"，统一换成 "ComfyUI"。只做一次：迁移后在
// properties 里留个标记（会跟着工作流存盘），之后用户自己写回 "QG" 不会再被改。
function migratePrefix(node) {
  const props = node.properties || (node.properties = {});
  if (props.__qgPrefixMigrated) return;
  props.__qgPrefixMigrated = true;
  const prefix = widgetOf(node, "filename_prefix");
  if (!prefix) return;
  if (String(prefix.value ?? "").trim() !== LEGACY_PREFIX) return;
  commitWidgetValue(node, prefix, DEFAULT_PREFIX, app?.canvas ?? null);
  node.graph?.setDirtyCanvas?.(true, true);
}

const controller = makeController({
  nodeClass: NODE_CLASS,
  extensionName: "QG.ExportImage",
  debugName: "__qgExportImage",
  stateKey: "__qgExportUi",
  panelWidget: "qgtools_export_panel",
  widgets: WIDGETS,
  title: () => zhPair("Export settings", "导出图像设置"),
  emptyText: () => zhPair("Run once to load the export preview", "运行一次，载入导出预览"),
  version: 4,
  onConfigure: (node) => migratePrefix(node),
  // 6 行的定义（文案与旧卡片一致）。kind 直接给出，不靠控件类型猜。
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
      widget: "filename_prefix",
      kind: "text",
      label: zhPair("Prefix", "前缀"),
      tightLabel: true,
      placeholder: DEFAULT_PREFIX,
      title: zhPair(
        "File name prefix — the name only, no folder. Naming matches the core Save Image node: ComfyUI_00001_.png and upward. Supports %date:yyyyMMdd%, %time:HHmmss%, %INDEX%, %BATCH% and the native width / height / year / month / day / hour / minute / second / batch_num tokens. When the filename input is wired, its names are used instead.",
        "文件名前缀——只写名字，不写目录。命名同 ComfyUI 原生保存节点：ComfyUI_00001_.png 起递增。支持 %date:yyyyMMdd%、%time:HHmmss%、%INDEX%、%BATCH% 以及原生的 宽 / 高 / 年 / 月 / 日 / 时 / 分 / 秒 / 批次数 变量。filename 输入接线时改用接线的名字。",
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
  name: "QG.ExportImage",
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
