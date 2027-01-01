// QG 加载图像列表 —— 一张紧凑卡片（前端）
//
// 后端的 4 个控件收进 shared/folder_card.mjs 的卡片：文件夹一行带
// 「选择文件夹」按钮（弹 shared/folder_browse.mjs 的目录浏览），下面是
// 张数/起始和含子文件夹开关。输出仍是 4 路（图像/遮罩/文件名/数量），由
// 节点自己的输出槽显示，卡片不管。

import {
  folderRow, rangeRow, subfoldersRow, registerFolderCard,
} from "../shared/folder_card.mjs?v=202701011340";

registerFolderCard({
  nodeClass: "QG_LoadImageList",
  extensionName: "QG.LoadImageList",
  rows: () => [folderRow(), rangeRow(), subfoldersRow()],
  globalKey: "__qgLoadImageList",
});
