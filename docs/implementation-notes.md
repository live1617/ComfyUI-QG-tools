# 实现说明与兼容性

> 本文收纳 README 里偏开发 / 实现机制的内容，让 README 专注讲"怎么用"。
> 功能用法请看 [README.md](../README.md)；改代码、加节点的约定请看 [DEVELOPMENT.md](../DEVELOPMENT.md)。

---

## Nodes 2.0（Vue 渲染）适配

ComfyUI 新版可以把节点渲染成 Vue 组件（设置里的「Nodes 2.0 / Vue 渲染」）。
开启后画布不再调用节点自己的 `onDrawForeground`，所以**把界面画在 canvas 上的节点会整块消失**。
本包把这类节点全部迁到了 DOM，两种渲染模式下表现一致：

- **数值 / 开关**：数值、布尔开关、运行计时
- **图像**：导出图像（含概要行与齿轮）

其余节点（各类加载器、显示任意、文本替换、加载文档、数学运算……）本来就以 DOM 卡片
或原生控件呈现，两种模式下一直在。

实现要点：

- **就地切换，不重载工作流** —— 改设置的那一刻，节点自己从旧容器搬到新外壳，位置、连线、
  选中状态、正在编辑的文字全部保留；撤销栈也不会被清掉。
- **双击进入编辑**（标签 / 便签类）—— Vue 模式下单击被用来拖节点，所以编辑改成双击，
  阈值放宽到 750ms，手慢一点也算。
- **不出双影** —— Vue 模式下 `draw()` 直接短路，画布上不重复画一遍。
- **尺寸按外壳换算** —— Vue 会额外加 30px 标题栏和最小宽度，插件按它算节点尺寸，
  切换瞬间节点不会突然变宽变高。
- **导出图像的布局两种模式一致** —— 概要行（如 `JPEG · 90 · 4:4:4 · 白底 · ComfyUI`）
  贴在节点底部、文字左对齐；设置齿轮在标题栏 `?` 徽章左侧，点它打开参数面板。

---

## 采样预览：不重启按工作流切换的机制

新版 ComfyUI 在读 `extra_data["preview_method"]`（`PromptExecutor.execute_async`
第一行就是 `set_preview_method(...)`，传 `None` 则恢复启动默认）。采样预览节点在排队**之前**由
`PromptServer.add_on_prompt_handler` 改写这个字段，一个字节的后端代码都没打补丁；
下个工作流不带这个节点，字段自然为空，ComfyUI 自己就复位了。

画面由 ComfyUI 的采样器自己逐步骤发出来，前端把那些帧接进节点里的画布；
STOP 调的是 ComfyUI 自己的中断接口，和工具栏上那个「取消」是同一个。

老版本 ComfyUI 没有 `extra_data` 字段时，退化成节点执行时直接改全局设置 ——
只能影响它之后执行的采样器，精度差一点，但总比整台服务器重启强。

---

## 中文界面：语言包与英文值

后端代码里写的是英文（节点标题、输入输出名、提示文字、下拉选项的值），中文来自插件
自带的 `locales/zh/nodeDefs.json`，ComfyUI 语言切到中文时自动叠上去。两边的对应关系
由 `tools/verify_bilingual.py` 双向体检：英文侧不许残留中文，中文侧不许漏条、不许
只是把英文抄一遍。

下拉是**逐个登记**的：本包 23 个带下拉的节点、40 个下拉输入、347 条选项值全部有中文名
（含翻译节点的 106 个语言码，`af` 显示成「南非荷兰语」）。文件名、模型名这类列表和
`JPEG` / `PNG` 这种中英同形的值是刻意不翻的。

节点菜单里的分类名后端写英文（`QG-tools/Loaders`、`QG-tools/Mask`），中文界面的
「加载器」「遮罩」来自插件自带的 `locales/zh/main.json` 里的 `nodeCategories`
—— 这是 ComfyUI 自己的分类翻译通道，跟节点标题一样，不用装汉化插件。

下拉选项的**值是英文**（`on-white` 这类），中文界面显示的是对应的中文译名（`合成白底`）。
存进工作流的是英文值，所以同一份工作流在两种界面下都能跑，也不会因为换界面而失效。
v0.9.4 之前的存档存的是中文选项值，打开时前端会就地换成英文值；绕过前端
（API 直连、脚本批量跑）也照样能执行，节点内部还会再兜一次。

---

## 中英文搜索：别名与排序机制

节点标题跟着界面语言走（中文界面 `添加水印`、英文界面 `Add Watermark`），
**中英文都能搜到**：中文靠语言包里的译名，英文靠标题本身。除此之外每个节点还登记了一组
口语叫法（`web/shared/node_aliases.mjs`），页面加载时写进节点定义的 `search_aliases`，
ComfyUI 的搜索框会把它们和标题一起做模糊匹配。

中文名里带空格的节点（比如 `空 Latent 分辨率`）另登记了**无空格写法**：
敲 `空latent`、`空Latent`、`空latent分辨率` 都能搜到。
只按字面子串比的话，`空 latent` 命中而 `空latent` 不命中，所以这层变体是必要的。

想加词就改 `web/shared/node_aliases.mjs` 里对应节点那一行，刷新页面即可。

**命中别名的节点会往前提一点，但最多 2 个**：搜索框只取前 64 条，
而 `text` 这类词能命中 480 多个节点，QG 文本原本排第 159 名——等于搜不到。所以扩展会把
「别名里正好有这个词」的 QG 节点提到前面，最多提 2 个，其余保持原位。

搜 `image` 这种上位词时，登记了该词的 QG 图像类节点会被提到前面（最多 2 个）；
搜 `text` 时是 `QG 文本`、`QG 文本按分隔符分割` 排前两位。不想看到这个行为的话，
把 `web/shared/node_aliases.mjs` 末尾那几个上位词（`image` / `mask` / `size` / `model` /
`document` / `workflow` / `text`）删掉即可，节点自己的英文名还会保留。

---

## 后端路由清单

后端共 15 条路由：LoRA 6 条 + 文档 3 条 + 图像面板的视频预览 4 条 +
图像对比保存 1 条 + 版本探针 1 条。快速自检：

```bash
curl http://127.0.0.1:8188/qg/pack_version
curl http://127.0.0.1:8188/qg/lora/list
```

---

## 纯前端注册节点的适配

工作流说明卡与工作流开关在源包是纯前端注册（`python_module` 写 `custom_nodes.frontend_only`），
节点右上角有绿色 `frontend_only` 徽标。本包每个节点都有后端定义（打包、语言包、尺寸表
都靠 `nodes/*.py` 对齐），所以补了两个空壳类，那个徽标不再显示。行为不变 ——
`isVirtualNode` 仍然成立，两个节点照样不进 prompt、不执行。

---

## 与 AusBoss 互通的内部标识

重绘缝合的槽类型是 `AUSBOSS_STITCHER`、数据里的 `kind` 是 `ausboss_inpaint_stitcher`，
这两个字符串**故意保留原样**：两个插件都装时，任意一边的裁剪都能喂任意一边的缝合，
结果逐像素一致（`tools/_check_stitch_inpaint.py` 里 52 项断言守着这条）。改名会让两边
互相不认识，老工作流直接断线。

---

## 裁剪恢复：按孤海口径对齐

QG_MaskCrop / QG_CropRestore 的裁剪与贴回链路按孤海口径对齐过；
这些改动只在裁剪恢复链路生效，不改变 `QG_ImageMergeMask` 等其他节点的缩放口径：

- **裁剪中心**：`plan_crop()` 用「四向扩展后矩形的中心」定位裁剪框，和孤海
  `遮罩裁剪V2` 一致，而不是原遮罩 bbox 的中心。扩展不对称时（上扩 197px、下扩 263px）
  旧口径会让取景偏 33px；同一遮罩同一参数下，两边裁框现在逐像素相同。
- **缩放**：`resize_image_aa()` 缩小时仍用 area，放大时改成 antialiased bicubic（再 clamp），
  更接近孤海 `Image.LANCZOS` 的往返结果；包内通用 `resize_image()` 保持原样。
- **百分比口径**：CropRestore 的「遮罩扩张」「羽化」与孤海一样，是**涂色区域平均边长的百分比**，
  不是固定像素。`percent_to_pixels()` 用 `int((w+h)/2 × 百分比 / 100)`，最小 1px，
  所以孤海工作流里的 4%/5% 在 QG 里填 4/5 就是同一尺度。
- **扩张**：`expand_mask_euclidean()` 用逐行圆盘并集做欧氏扩张，对应孤海
  `cv2.distanceTransform(1-fg, DIST_L2, 3) <= radius`，而不是普通方形膨胀。
- **羽化**：`feather_mask_softtail()` 的核外半段用 smoothstep 平滑收尾；
  `fade_mask_at_crop_edges()` 再对落在画布内部的裁剪边做 smoothstep 淡出，避免硬缝。
- **校色**：`match_colour()` 先降采样到 256 边，用高频残差算结构权重，再以
  「单通道差 ≤ 24/255、明度差 ≤ 18/255、结构权重 > 0.8」筛候选，3×3 腐蚀后要求样本 ≥ 5%；
  之后做 6 轮鲁棒 gain/offset 拟合（增益 0.9~1.1、偏移 ±24/255），稳定样本不足 60% 就整块放弃。
- **贴回**：`stitch_back()` 在羽化过渡区加确定性 `<1/255` 抖动，数字限制在两张源图之间，
  避免 uint8 截断时整圈少一级灰度。

离线门禁 `_check_match_colour.py` 12 项、`_exp_align_guhai.py` 19 项；后者与孤海
`匹配裁剪颜色` 在真实案例上的平均差约 0.00294（0~1 刻度）。
`tools/_compare_qg_vs_guhai_nodes.py` 用同一张图、同一个遮罩、同一组参数跑两边节点，
裁框、裁剪图、贴回图都逐项对照，报告落在 `dist/裁剪恢复双节点对照-QGvs孤海-*.md`。

---

## 画布：选中节点联动缩放

`web/snaplines/index.js` 的第三个模块（`QG.Align.ResizeTogether` 开关，默认开）：
选中两个以上节点后，拖动其中一个的边或角，其余节点同步缩放。属纯前端交互，
不进 prompt。借鉴通用做法，代码在 `web/snaplines/index.js` 的「模块三」独立实现。

- **共享轴**：按下瞬间按选区的投影重叠算一次并缓存——同一列（x 投影重叠、y 分开）共宽，
  同一行（y 重叠、x 分开）共高，网格两者都共，斜散/完全重叠默认共宽。判定只在拖动
  真正开始（抓握节点尺寸变化）时做一次，不会中途改轴。
- **无累积误差**：每个跟随节点都从 pointerdown 时的快照 `{pos, size, least}` 出发套用
  抓握节点的新尺寸，不读自己的当前值；拉左/上边时钉住对侧边缘（只动起点）。
- **最小值**：每个节点用 `computeSize()` 夹住，缩不到 widget 塞不下的宽度。
- **事件隔离**：独立的 window 指针监听 + rAF 排在前端写入之后读最终尺寸，不碰模块一的
  参考线吸附状态；分组、折叠、固定、极小对象不参与（`setSize` 语义不同）。
- **与同类插件共存**：AusBoss 也带一个默认开启的「Resize selected nodes together」，
  两边会各自同步同一批节点（结果一致，不冲突）。真机验证时需先关掉对方那个开关，
  否则分不清是哪边在联动（`tools/_probe_link_resize.cjs` 已按此处理）。

验证：`tools/_probe_link_resize.cjs`（15 项真机，含共享轴/开关隔离/最小值，全过）；
几何纯函数 `sharedAxesOf`/`edgeTarget` 另有 11 项离线断言。

---

## Kandinsky SR2：VAE 编解码加速通道

`nodes/qg_kandinsky_sr2/fast_vae.py` 提供快速 VAE 通道，替代标准
`comfy.sd.VAE.encode()/decode()` 在**每个分块**上的重复开销。问题根因：标准包装
每次都做 `load_models_gpu` + 显存估算 + `get_free_memory` + 把结果搬到
`output_device`（CPU），分块多时这些固定开销被乘以块数。`decode_mode` 以前是
校验后未使用的死参数，现在真正接上四种路径：

- **快速编码**：复用 VAE 自身的 `process_input` 保持口径一致（不硬编码 `x*2-1`），
  `crop` 本就是 BCHW，直调 `first_stage_model.encode(x).float()`。
- **快速解码**：`fused_module_view()` 浅拷贝 decoder 模块树、对带 `fused_norm` /
  `comfy_cast_weights` 属性的模块置位（共享权重、不污染原 VAE）；fp16 解码时临时打开
  `torch.backends.cuda.matmul.allow_fp16_accumulation` 并在 finally 恢复；复用
  `process_output` 保持输出口径。返回 BCHW，由 `_fast_decode` 转 BHWC 给拼接逻辑。
- **一次驻留**：`_prepare_models()` 把 DiT patcher 与 `vae.patcher` 一次
  `load_models_gpu`，避免标准包装反复换入换出；双模型驻留失败时退回仅加载 DiT。
- **精度选择**：`auto` 跟随 VAE 权重 dtype；原生 bf16 需算力 ≥8.0（Turing 上
  `is_bf16_supported()` 会误报 True，故叠加算力判断），不满足则 fp16；
  `bf16_fused_pixel_blend` 强制 bf16。
- **latent 域拼接**（`fast_latent_blend`）：先在 latent 空间用 Hann 窗羽化累加，
  整图只 decode 一次（块多时更快）；输出面积超过 `LATENT_STITCH_MAX_AREA`（4096²）
  自动回退像素域逐块拼接，避免整图 latent + 解码结果同时占显存。
- **回退**：非 CUDA、`fused` 构造失败、或 `exact_stock_pixel_blend` 模式都走标准路径，
  功能不受影响。

### 1x 原生增强的残差保锐

1x 档把已清晰的原图直接送进为低清输入训练的单步 DiT，小时间步会把一部分
高频当噪声抹平；再叠加 VAE 往返的有损重建，输出会比原图略软。`engine.py`
的 `residual_sharpen()` 在 1x 分支把原图高频换回结果：
`G(enhanced) + (source - G(source))`，低频（模型的去噪/重建）保持不变。
用可分离高斯卷积（`_gaussian_blur`，不依赖 torchvision），默认 `sigma=1.5`、
`strength=1.0`；`strength=0` 为恒等。2x/4x/8x/16x 不走此分支——那些档位的
细节由模型生成，叠加原图高频反而会把低清伪影带进放大结果。高频是"替换"
而非"叠加"，避免细节翻倍产生光晕。

验证：
- **真机端到端**（`tools/_probe_kandinsky_1x_e2e.py`，本机 GTX1650 4G 显式
  fp16 加载 4GB INT8 权重，256×256、创造力 4）：关锐化 PSNR 30.54 dB，
  开锐化 38.23 dB；`reports/kandinsky_1x_{orig,no_sharpen,x1_sharpen}.png`
  肉眼对比——关锐化是涂抹/油画感（文字边缘糊），开锐化恢复到接近原图。
  每轮约 61 秒，两轮共约 124 秒。显式 fp16 是关键：auto 在本机回退 fp32
  会持续换页，14 分钟跑不完。
- `tools/_check_kandinsky_residual_sharpen.py`：真实 `ae.safetensors` 上用 VAE
  往返模拟软化，256/512 两档锐度恢复 98%/57%，与原图 PSNR 50/45 dB；
  边界含 strength=0 恒等、纯色图不放大噪声、有限值，以及 **[H,W,3] 无 batch
  维**与 [1,H,W,3] 结果一致——后者是真机踩过的坑：`_decode_stitch` 返回
  无 batch 维，初版按 [1,H,W,3] 写会在 conv2d 处 channels 错位崩溃，已修。
- `tools/_probe_vae_roundtrip_blur.py`：量化纯 VAE 往返锐度保留约 95%，
  stock 与 fast(fp16) 解码 PSNR/锐度一致（35.4 vs 35.4 dB），证明快速通道
  精度无损。真机 1x 的问题不在 VAE，而在 DiT 把清晰原图当低清输入做增强，
  生成了非原图的伪高频（数值锐度反升、观感却糊），残差锐化把高频换回原图。

其它验证：
- `tools/_check_kandinsky_fast_vae.py`：29 项——模式映射、fused 置位不污染/共享权重、
  encode/decode 口径、dtype 选择、窗口边界、fp16 累加开关恢复。
- `tools/_check_kandinsky_fused_real.py`：6 项——真实 VAE 上构造安全、不支持
  `fused_norm` 的 VAE 上条件降级不破坏原模块。
- `py_compile` + V3 契约 / 显示名 / 节点契约 / 分类 / 双语 / JS 门禁全过。
- 目标机 RTX 5060Ti（Blackwell，算力 12.0）原生支持 bf16 与 fused_norm，走完整快速路径。
