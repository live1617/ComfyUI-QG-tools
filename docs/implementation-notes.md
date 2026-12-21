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
- **扩展边界**：`plan_crop()` 新增 `frame_hw`，四向扩展量按孤海
  `min(grow, distance_to_edge)` 各侧钳到画布边缘，基础裁剪矩形不再越出原图；
  扩展量也改用 `int()` 截断（与孤海同口径，含 IEEE754 的 1px 尾差），不再用 `round()`。
  倍数取整 / 自定义档仍可能把框撑出画布，那部分继续走边缘填充。
- **缩放**：`resize_image_aa()` 缩小时仍用 area，放大时改成 antialiased bicubic（再 clamp），
  更接近孤海 `Image.LANCZOS` 的往返结果；包内通用 `resize_image()` 保持原样。
- **百分比口径**：CropRestore 的「遮罩扩张」「羽化」与孤海一样，是**涂色区域平均边长的百分比**，
  不是固定像素。`percent_to_pixels()` 用 `int((w+h)/2 × 百分比 / 100)`，最小 1px，
  所以孤海工作流里的 4%/5% 在 QG 里填 4/5 就是同一尺度。
- **自定义单边**：`custom` 只填一边、另一边为 0 时，非零值当作**长边尺寸**，方向由合成矩形
  决定（`width >= height` 落到宽，否则落到高），另一边 `int(long_side × 短边 / 长边)` 截断；
  两边再 floor 到 `multiple`。此前是「非零字段固定自己的轴 + `round()`」，竖条配 1024×0
  会得到 1024×2608 而非孤海的 400×1024；`tools/_check_mask_crop_vs_guhai.py` 逐例比对。
  独有边界保留：两边都填 0 回退 `native`、取整后小于 `multiple` 保底 `multiple`（孤海会除零崩溃）。
- **扩张**：`expand_mask_euclidean()` 用逐行圆盘并集做欧氏扩张，对应孤海
  `cv2.distanceTransform(1-fg, DIST_L2, 3) <= radius`，而不是普通方形膨胀。
- **羽化**：`feather_mask_softtail()` 的核外半段用 smoothstep 平滑收尾；
  `fade_mask_at_crop_edges()` 再对落在画布内部的裁剪边做 smoothstep 淡出，避免硬缝。
- **校色**：`match_colour()` 先降采样到 256 边，用高频残差算结构权重，再以
  「单通道差 ≤ 24/255、明度差 ≤ 18/255、结构权重 > 0.8」筛候选，3×3 腐蚀后要求样本 ≥ 5%；
  之后做 6 轮鲁棒 gain/offset 拟合（增益 0.9~1.1、偏移 ±24/255），稳定样本不足 60% 就整块放弃。
- **贴回**：`stitch_back()` 在羽化过渡区加确定性 `<1/255` 抖动，数字限制在两张源图之间，
  避免 uint8 截断时整圈少一级灰度。
- **空遮罩**（2026-12-19）：孤海 `遮罩裁剪V2` 在纯白像素少于 10 个时把遮罩整体置 1，
  `裁剪恢复` 因而把整张重绘图贴回。本包原先恰好相反：64×64 全零占位换成全 0 后
  `mask_bounds()` 返回 `None`，seam 里存的是全 0 遮罩，贴回时一个像素都不写，输出仍是原图，
  看起来像「重绘被忽略」。现在两处空分支（`is_unpainted_mask` 与 `bounds is None`）
  都改用全 1 遮罩，与孤海一致。实测同一张图 + 空遮罩 + 色相旋转 120°：修复前本包输出与原图
  平均像素差 0.886、孤海 35.272；修复后两边都是 35.272。
  `tools/_check_mask_crop_align.py` 的 `test_unpainted_mask_matches_guhai` 覆盖此行为。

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

## 加载图像 QG_LoadImage 的内置裁剪（自写，2026-12-18）

用户要的功能：像孤海那支加载图像一样，在面板里框选一块区域直接裁。孤海用一个隐藏的 `crop` STRING widget 存裁剪 JSON、后端解析后切输出；这里自写了一个 QG 版，数据格式与交互都独立设计。

- **数据**：`crop` widget（V3 `io.String.Input`，`socketless=True, advanced=True`，默认空）存 `{"image": <选中的 image 值>, "rect": [x, y, w, h]}`，矩形是 0~1 比例。绑定 image 是关键：换图后名字对不上，`parse_crop` 返回 None，绝不对新图套旧框。坏 JSON、零面积、非有限数一律当「没裁」——值来自存档或未认证的 /prompt，必须防御。
- **后端**：`parse_crop` / `crop_bounds` 两个纯函数；`crop_bounds` 把比例切成像素边界，两侧钳制、至少 1px。裁剪在循环末尾对每帧的 picture [H,W,C] 与 mask [H,W] 切同一块，再 stack；多帧图在 `load_image_frames` 里已保证尺寸一致，所以共用一组边界。`fingerprint_inputs` 把 crop 纳入指纹，画框改动立即触发重跑。`crop` 仍进 input_order（socketless 输入照样进），object_info 形态 `["STRING",{default,tooltip,advanced:true,socketless:true,multiline:false}]`。
- **前端**：`web/load_image/index.js` 自写裁剪层——覆盖在舞台上的绝对定位层，四角把手拖尺寸、框内拖动平移，坐标按「图片显示区」（`object-fit:contain` 后 img 元素的盒子）算，节点缩放/换图尺寸都不影响；`apply` 写回 crop widget，`clear` 清空，`reset` 恢复整图。拖拽监听走 document capture 阶段（画布会 stopPropagation）。节点移除/onRemoved 时收干净拖拽监听。
- **裁剪后显示裁剪图像**（2026-12-18）：舞台里加一层 `<canvas class="qgtools-load-preview">`（`applyDisplay()` 统一决定显隐）。crop 生效且裁剪层关闭时，隐藏原 `img` 与绿层 `veil`，按 `cropPixels()`（与后端 `crop_bounds` 同口径：四舍五入、钳位、至少 1px）把 `img` 的对应区域 `drawImage` 到预览 canvas，若 `veil` 有当前遮罩（`__qgLoadVeilKey === 选中值`）再按同一缩放比例把 `veil` 对应子块叠上去（`veil` 为长边 ≤1024 的整图半透明绿层）。预览 canvas 同样限长边 1024，靠既有 `max-width/max-height:100%` contain 等比缩进舞台；`drawImage` 用 `preview.dataset.sig`（选中值+裁区像素+veil 尺寸）缓存，不重复画。裁剪层打开时 `applyDisplay` 切回完整原图（要看得见框外才能重框选，几何才量得到原图盒子），取消/应用关闭后再切回。原「常显虚线轮廓 `.qgtools-load-crop-outline`」已移除（裁剪结果已用裁剪图呈现）。`drawMeta()` 随之改：裁剪生效且在裁剪层外时底栏显示裁后输出尺寸 `w × h`，裁剪层内/未裁显示原图尺寸。`overlayMask` 完成后不再直接 `veil.hidden=false`，统一走 `reflectCrop()`；`image` 的 `load` 事件也补一次 `reflectCrop()`（showPicture 当下可能还没解码完，量不到 `naturalWidth`）。`ResizeObserver(stage)` 现在只调 `reflectCrop()`（框位/预览都在里面重算）。
- **比例预设与九宫格**（参考同类节点的交互概念，代码自写）：裁剪时面板上方独立一行横排 10 档（自由 / 1:1 / 2:3 / 3:2 / 3:4 / 4:3 / 9:16 / 16:9 / 1:9 / 2:1，在舞台外、不压图片）；归一化坐标下的目标比 = 实际宽高比 × 图片高/宽。选中后拖角以变化幅度更大的轴为主导、另一轴按比跟随并钳到可用边界；框内九宫格虚线与中央十字移动柄为纯装饰（`pointer-events:none`），不抢拖拽。比例条、提示行、操作按钮三行都挂在面板根节点上（裁剪时才 `hidden=false`），不进舞台 —— 以前绝对定位压在舞台里，竖图铺满舞台时会盖住裁剪框上沿和上角手柄；`stage` 同时改成 `grid-template:minmax(0,1fr)/minmax(0,1fr)`，保证 `max-width/max-height:100%` 的 contain 约束有确定可用的轨道尺寸。横排而非侧栏是为了适配本包较窄的面板、不遮图片。裁剪层打开时再把顶部的选图/上传行和底部的裁剪/编辑遮罩行一并隐藏（`row.hidden / editRow.hidden`，`closeCrop`/`cleanupCropDrag` 恢复）：裁剪态下换不了图、底部按钮也点不着，藏起来把高度让给舞台和裁剪框。因 `.qgtools-load-row{display:flex}` 会压过浏览器的 `[hidden]`，CSS 须显式写 `.qgtools-load-row[hidden]{display:none}`。
- **裁剪界面复查补修**（2026-12-18 傍晚）：
  1. 最小高度容裁剪态：`panelFloor()` 增 `CROP_FLOOR_EXTRA = 34`（普通态 312 → 346）。裁剪态显示比例条/提示/操作三行、藏掉两行按钮行，比普通态高约 28px；不改最小高度时把节点拖到最矮再打开裁剪，底栏 `meta` 被面板 `overflow:hidden` 裁掉（实测最小高下面板 302 CSS、裁剪内容需 328 CSS，溢 15 屏 px）。hint 行加 `white-space:nowrap; overflow:hidden; text-overflow:ellipsis`，防窄面板英文换行又把高度撑出一行。
  2. 按钮可用性：`cropBtn` / `editMask` 在 `sync()` 顶部一律先禁用，由 `reflectCrop()` 按 `image.complete && naturalWidth > 0` 放开（裁剪中 `cropBtn` 保持禁用）。原来加载失败时按钮还亮着、点了 `openCrop` 直接 return 没反应；双击舞台打开编辑器也补了同样的 ready 判断。
  3. 同图 sync 不再打断裁剪：改用 `image.dataset.sel`（单独记选中值）判断换没换图，`key` 里的 `@@bust` 不参与。`commitCrop` 会给 bust +1，之前裁剪完再切「保留透明通道」时 `sync` 误判换图 → 关掉裁剪层并整张重下。现在 sameLoaded 只更新 `image.dataset.key`，不重下、不闪绿层。
  4. 裁剪框 `pointerdown` 只认主键（`event.button === 0`），右键留给画布节点菜单、不再开始拖框。
  5. 🔴 **遮罩去重键 / 显示键一律用「选中值」，不能带缓存版本串**（2026-12-18 深夜复现并修复）：上一条曾把 `__qgLoadVeilKey` / `__qgLoadOverlayKey` 连同 `image.dataset.key` 一起迁移到新 key，但**还在下载的遮罩回调是按旧 key 闭包判废的** —— 遮罩没下完时提交裁剪（bust +1）再触发一次 sync（核心回写 `node.imgs`、onConfigure、编辑器存盘都会），回调里 `__qgLoadOverlayKey !== key` 直接 return，而下一次 sync 又因「去重键已是新 key」不再重发，**绿层永久消失、刷新前不恢复**。现在 `overlayMask(maskReady, sel, natural)` / `showPicture(..., sel)` / `applyDisplay` / `renderCropPreview` 全部按选中值比对，bust 只用于 URL 与 `dataset.key`（只写不读）。复现脚本 `tmp/qg_veil_bust.cjs`（route 延迟遮罩请求 + CDP 禁缓存 + 提交裁剪 + `node.imgs = [{}]`），修复前绿层像素 0、修复后 7982。
  6. 🔴 **存档重载 / 撤销（`onConfigure`）一律先 `cleanupCropDrag()` 退出裁剪层**（2026-12-18 深夜复现并修复）：`sync` 对「同一张图」是保留裁剪态的，重载后 crop widget 已被换掉、裁剪框却还停在旧草稿上，这时点「应用」会把刚撤销的裁剪原样写回去。`tmp/qg_load_bugcheck4.cjs` 覆盖（遮罩图裁左半/裁右半的预览绿层、换图清绿层、加载失败后重选恢复、裁剪态重载退出）。
  验证：`_probe_load_crop.cjs` 33 项、`tmp/qg_load_bugcheck2/3/4.cjs`、`tmp/qg_veil_bust.cjs`、`_check_load_image.py`、`tmp/qg_recheck_probe.cjs`、`_probe_crop_geometry.cjs`、`js_check` 98/0 全过；另做 Vue(Nodes 2.0) 模式裁剪态专项探针（430×645 节点面板 clientH 627/644、无溢出、两行正确隐藏恢复）。
- 🔴 **画布缩放坑**：`getBoundingClientRect()` 返回屏幕像素，直接写回 `style.*` 会在 `app.canvas.ds.scale≠1` 时把框二次缩小一圈（实测 scale=0.9 时框 277px 对图片 314px，窄了 37px）。`pictureBox()` 改用 `image.offsetWidth/Height` 与 `offsetLeft/Top - stage.clientLeft/Top` 的局部 CSS 坐标；鼠标位移再按 `app.canvas.ds.scale` 换算回局部口径，拖拽手感才与框一致。
- 🔴 踩坑：在 editRow 加裁剪/清除两颗 chip 曾把 DOM widget 的 auto width 撑宽（270→430，连带高度和 Vue 舞台尺寸超界）。对照实验（临时换成 HEAD 版前端）证明这是 8199 环境的**既存**尺寸差异，非本改动引入；仍给编辑按钮加了 `flex:1 1 0; min-width:0`，三颗 chip 一起不撑破面板宽度。
- 联动同步：baseline `qg_object_info.v3-baseline.json` 精确加 crop（description 也改了）、`nodeDefs.json` 加 crop 中文词条、`_check_load_image.py` 契约断言加 crop + 15 项裁剪测试、`probe_load_image.cjs` 的 widget 列表断言加 crop。

验证：`tools/_check_load_image.py` 全过（含裁剪尺寸/换图失效/成品裁剪/多帧裁剪/纯函数边界/指纹）；`tools/_probe_load_crop.cjs` 真机前端 19 项全过（按钮、开层、拖角、写 JSON、绑定图、轮廓、清除）；V3 契约 `--only QG_LoadImage` 逐字段一致；i18n / 节点契约 / 显示名 / JS / py_compile 全绿。

## 加载图像面板接收拖放上传（自写，2026-12-20）

**问题**：节点实例上早就有 `onDragOver` / `onDragDrop`，画布绘制的标题栏/边缘拖图片能上传；但节点主体是 DOM widget，整个面板盖在 `<canvas>` 上。前端 `app.ts` 把 `dragover` / `drop` 监听挂在 canvas 元素上，拖到面板里时事件目标是 DOM 面板，走不到画布的落点链路 —— 用户看到的就是「拖进去什么也没发生」。

**方案**（全部自写，未搬运任何第三方实现）：

- 模块级三个纯函数：`isImageFile`（MIME 以 `image/` 开头或扩展名匹配）、`hasImageDrag`（dragover 阶段 `files` 常为空，退而看 `items` 的 `kind/type`，必要时 `getAsFile()` 取名字）、`dragImageFiles`（drop 阶段从 `files` 取真 File）。文件夹、文本、资产卡片一律不接管，留给画布按原样处理。
- 面板根节点 `root` 上挂三支监听：`dragover` 里 `preventDefault()`（否则浏览器不发 drop）+ `stopPropagation()`（否则画布会再新建一张 Load Image 节点）+ `dropEffect="copy"`，并加高亮类、显示舞台上的提示层；`dragleave` 用 `relatedTarget` 判断是不是面板内子元素之间移动，避免高亮闪烁；`drop` 里取第一张图片 File 走同一个 `uploadImage()`（POST `/upload/image` → 写回 `image` widget → `notifyQgChange()` → `sync()`），多文件只上传第一张，toast 明确说其余图片**未上传**（不能说「仍在 input 目录」，浏览器不会自动把其余文件传上去）。两条拖放路径共用 `toastOnlyFirstImage()`。
- `node.onDragOver` 改用同一个 `hasImageDrag()` 判定，`node.onDragDrop` 保留不动 —— 标题栏/边缘仍走画布链路，两条路径共用一套图片识别口径，且不会同一次拖放上传两遍（面板路径已 `stopPropagation`）。
- 提示层 `pointer-events:none`，不挡裁剪框和双击编辑；空态文案改为「选择图片，或把图片拖到这里」。

**复查补修（2026-12-20 深夜）**：
1. `node.onDragOver` 已用 `hasImageDrag`（认扩展名），原 `node.onDragDrop` 却只读 `dataTransfer.files` 且只认 MIME —— 拖 type 为空但扩展名 `.png` 的文件到标题栏，over 认了、drop 放手，画布反而新建节点。改为共用 `dragImageFiles()`；上传失败也返回 `true`，不再让画布 fallback 建节点。
2. 按钮 / 面板拖放 / 标题栏拖放三条入口并发时，后写回的会覆盖前一个选择、`aria-busy` 被先完成的那个提前解开。统一封装 `runUpload()` 加串行锁，忙时 toast 提示；`fileInput.value` 提前清，避免忙时被拒的同名文件下次选不中。
3. 外部拖放按 Esc 取消时页面收不到 `dragend`，高亮会一直亮；加 1.5s 超时自收，节点 `onRemoved` 时连定时器一起清。
4. 从标题栏拖进面板时核心 `app.dragOverNode` 残留（面板截了 drop，核心 handler 不跑），面板 drop 自己清掉。
5. `dragover` 阶段 `getAsFile()` 在部分浏览器会抛，加 try/catch；`drop` 阶段 `files` 偶尔为空，用 `items` 兜底，两条路径口径不分叉。
6. 多文件提示原写「其余仍在 input 目录」，实际浏览器只上传第一张 —— 改为「其余图片未上传」，两条路径共用同一提示。

**验证**：`_check_load_image_drag.py` 42/0 静态钉住监听/拦截/清理/文案/串行锁/口径一致；`_probe_load_image_drag.cjs` 在临时 8199 上造 DataTransfer 拖放，经典画布与 Nodes 2.0（Vue）两种模式各 19/19 全过（含不新建节点、非图片不接管、扩展名兜底、高亮超时、dragOverNode 清理、并发只发一次请求、无 JS 异常）；`js_check.py` 98/0。合成 `DataTransfer` 的 `dropEffect` 在本环境只读（实测恒 `none`），故真机探针只断言 `defaultPrevented`，光标设置由静态检查覆盖。

## 加载图像合并 output 取图与刷新按钮（2026-12-21）

独立插件 `ComfyUI-QG-LoadImage` v0.2.3 从本包提取改造，新增三项功能。用户选择**形态 B（替换原节点）**：`QG_LoadImage` 的 ID 不变、旧工作流原地升级，所以只把功能改动搬进来，ID / CSS_ID / PANEL_WIDGET / 扩展名 / 右键菜单文案 / 日志前缀一律保持原值；提取版末尾的 `ComfyExtension` / `comfy_entrypoint` 也未搬 —— 本包由 `__init__.py` 汇总各 `nodes/*.py` 的 `NODE_CLASS_MAPPINGS` 注册，不走单模块 V3 入口。

- **后端 `_qg_media_helpers.py`**：新增 `list_output_images()`（列 output 目录图片，值格式 `相对路径 [output]`，按 mtime 倒序、同级路径小写序稳定）；`_outside_input_message()` 收窄为只拒绝 `temp`；新增 `_inside(path, root)`；`resolve_input_path()` 允许带 `[output]` 注解的值解析到 output 根，其余仍只认 input 根 —— 注解只在值显式携带时放行，`[temp]` 始终拒绝，不接受任意文件系统路径（安全边界不放松）。
- **后端 `qg_load_image.py`**：导入 `list_output_images`、新增 `_image_options()`（input + output 去重，空则 `[""]`）作为 `image` 下拉的 options；新增 `_finite_float()`，把 widget / 老存档 / `/prompt` 的 NaN / Inf / 字符串 / None 收敛为默认 50，用于 tint alpha 混色与缓存指纹，杜绝 `int(nan)` 抛错与 NaN 扩散。`coerce("QG_LoadImage", ...)` 键保持原值。
- **前端 `web/load_image/index.js`**：上传右侧加刷新按钮（↻），点击拉 `/internal/files/output`（`api.internalURL` 优先），只替换下拉里的 `[output]` 段、保留 input 项与上传成品，选中最新一张；`viewUrl` / 预览 / 遮罩编辑器三处的 `imageUrl` 改为从**原始值**取 `imageType`，避免 `pictureOf` 剥掉 `[output]` 注解后按 input 请求导致 404。
- **汉化**：后端 image 英文 tooltip 变了，中文 `nodeDefs.json` 的 `description` / `image.tooltip` 覆盖为 V2 文案（「MASK」内部术语改成本包口径「遮罩输出」），再跑 `gen_zh_node_defs.py --apply` 重生成帮助卡用的 `zh_node_defs.mjs`。三个前端补充汉化 mjs（combo_zh / node_aliases / zh_node_defs）的 `QG_LoadImage` 键保持原值。

备份：`backup/*-before-v2merge-20261221.*`（4 个文件）。提取材料在 `intake/qg-loadimage-v2-20261221/`。

**复查修复（同日）**：上网核对 ComfyUI 0.49 的 `api_server/routes/internal/internal_routes.py` 与 `folder_paths.py` 后发现两处 V2 源材料自带的口径不一致，本地实测复现（output 顶层 948 项含 36 个 `.latent`，下拉 988 项含 76 个子目录项）：
1. 刷新按钮只按 `[output]` 注解过滤 core 列表，而 `/internal/files/output` **不过滤文件类型**（`os.scandir` 只跳隐藏文件、不查 MIME），`.latent` 等会被塞进下拉；若最新一项恰是 `.latent`（按 mtime 倒序排第一），`outputs[0]` 会被选中、加载失败。改为复用 `IMAGE_NAME_RE` 再按图片扩展名过滤。
2. 刷新时把下拉里所有 `[output]` 项删掉再补 core 列表；但 core 接口**只列顶层**（`os.scandir(directory)` 不递归），而后端 `list_output_images()` 用 `rglob` 含子目录，导致 76 个子目录项被删后刷不回来（除非重启 ComfyUI 重建 options）。改为删除时跳过名字含 `/` 或 `\` 的子目录项，只替换顶层项。
`imageUrl` 早已按文件名拆出 `subfolder`，子目录项预览不带 404；遮罩编辑器三处取图从原始值读 `imageType`，成品仍写 input 且不带注解，链路不受影响。备份 `backup/load-index-before-refresh-fix-20261221.js`。

## 工作流说明卡编辑表格：拖拽排序（2026-12-18）

`web/workflow_note/index.js` 的 `editableTable`（模型 / 节点包 / 链接三张清单共用）：每行最左加了一个 16px 的拖拽手柄 `.qgtools-note-grip`（表头对应列留白），三张表的 `grid-template-columns` 首列都插入 `16px`。

- 交互：手柄 `pointerdown` 起手，移动超过 4px 才算拖拽（单纯点手柄不触发重排）；`pointermove` / `pointerup` / `pointercancel` 走 document capture 阶段（画布会 stopPropagation）。拖动中当前行加 `.dragging`，目标行加 `.drop-above` / 末尾行 `.drop-below` 画青色落点线。松手时按 `entries` 数组做 splice 重排并依次 `body.append(line)` 同步 DOM；`target` 为 null 表示落到所有行下方（末尾）。
- 数据流不变：保存（`readState`）、JSON 切换、抓取模型/检测节点包的去重、卡片渲染（`groupModels` 按首次出现顺序分组）都按 `entries` 顺序读，拖拽后自动生效。
- 清理：`editableTable` 返回 `cancelDrag`，`closeEditor()` 经 `activeDialog.cleanup` 调用三张表的 `cancelDrag`，拖拽中按 Esc / 点外部关闭对话框不会在 document 上留监听。

验证：8188 真机拖拽探针（三张表各测拖到前面/末尾、单纯点手柄不变、保存顺序、重开保持）全过；`_probe_load_crop.cjs` 29 项、`tmp/qg_recheck_probe.cjs`、`_check_review_fixes.mjs` 35/0、`_check_note.py` 55/0、`verify_i18n` / `reverse` / `bilingual`、`js_check` 98/0 全过。
