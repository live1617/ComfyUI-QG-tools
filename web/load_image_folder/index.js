// QG 加载图像文件夹 —— 一张紧凑卡片（前端）
//
// 后端的 7 个控件全收进 shared/folder_card.mjs 的卡片：文件夹一行带
// 「选择文件夹」按钮（弹 shared/folder_browse.mjs 的目录浏览），下面依次是
// 尺寸对、缩放方式、张数/起始、含子文件夹开关。

import { zhPair } from "../shared/index.mjs?v=202701011340";
import { COMBO_ZH } from "../shared/combo_zh.mjs?v=202701011340";
import {
  folderRow, rangeRow, subfoldersRow, registerFolderCard,
} from "../shared/folder_card.mjs?v=202701011340";

// 中文标签沿用下拉汉化表（combo_zh.mjs）里的那一套，界面两处说法一致。
const ASPECT_ZH = COMBO_ZH?.QG_LoadImageFolder?.keep_aspect_ratio ?? { crop: "裁切填满", pad: "补边适配", stretch: "拉伸" };
const ASPECT_EN = { crop: "Crop", pad: "Pad", stretch: "Stretch" };

const folderRows = () => [
  folderRow(),
  {
    pair: ["width", "height"],
    label: zhPair("Size", "尺寸"),
    suffix: "px",
    title: zhPair(
      "Target width and height. Set both to -1 to keep each image's own size. crop / pad / stretch decides how an image that does not match is fitted.",
      "目标宽和高。两个都填 -1 时保持每张图自己的尺寸。裁剪 / 补边 / 拉伸决定尺寸不合的图怎么适配。",
    ),
  },
  {
    widget: "keep_aspect_ratio",
    kind: "segment",
    label: zhPair("Fit", "缩放"),
    labels: Object.fromEntries(Object.keys(ASPECT_EN).map((value) => [
      value,
      zhPair(ASPECT_EN[value], ASPECT_ZH[value] ?? value),
    ])),
    titles: {
      crop: zhPair("Scale to cover the target, then centre-crop", "等比放大到盖住目标尺寸，再居中裁剪"),
      pad: zhPair("Fit inside the target, then centre on a neutral canvas", "等比缩到装得下，再居中补边到目标尺寸"),
      stretch: zhPair("Stretch to the target, ignoring the aspect ratio", "直接拉伸到目标尺寸，忽略原比例"),
    },
  },
  rangeRow(),
  subfoldersRow(),
];

registerFolderCard({
  nodeClass: "QG_LoadImageFolder",
  extensionName: "QG.LoadImageFolder",
  rows: folderRows,
  globalKey: "__qgLoadImageFolder",
});
