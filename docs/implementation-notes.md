# 实现说明与兼容性

> 本文收纳 README 里偏开发 / 实现机制的内容，让 README 专注讲"怎么用"。
> 功能用法请看 [README.md](../README.md)；改代码、加节点的约定请看 [DEVELOPMENT.md](../DEVELOPMENT.md)。

---

## Kandinsky SR2 节点 P0 增强（2026-12-21）

依据桌面的《QG-KandinskySR2 改进任务包》建议报告，先实施 P0 三项，随后追加 P1 四项
（P1-8 GGUF 因需 pip 外部依赖 `gguf`、按用户约束未做；P2 观察项未做）。
包内 `plugin_current/` 与安装目录逐字节一致（权威版）；官方 1.1.1 参考只读语义、
实现独立编写（未复制其源码）。改动均在 `nodes/qg_kandinsky.py` 与
`nodes/qg_kandinsky_sr2/{constants,engine}.py`，节点 ID 不变、新输入全部 socketless
且默认值与现行行为逐位一致。

- **P0-1 时间步覆盖**：两节点加 `timestep_override`（字符串，默认 `auto`）。
  `execute` 透传给 `engine.upscale(..., override=)`；引擎本就支持 override，底层
  `resolve_timestep` 已校验"数值必须在烘焙表内"。遮罩双节点内部两通（base/protect）
  共用同一覆盖值；8/16 级联只作用于第一段（沿用既有语义）。
- **P0-2 1x 保锐参数化**：`QG_KandinskyUpscale` 加 `sharpen_strength`（0–2，默认 1.0）
  与 `sharpen_sigma`（0.5–3，默认 1.5），沿 `upscale → _upscale_single → residual_sharpen`
  透传；`strength=0` 时跳过高频回注。默认 1.0/1.5 即现行固定值，2x/4x/级联不受影响。
- **P0-3 旧权重档位自适应**：`constants.py` 新增 `LEGACY_CREATIVITY_LADDER`（2x/4x，
  数值与新版相同，1x 专有档不收录）。`engine._is_legacy_baked()` 按"19 行且不含 1x
  专有时间步"识别第一版权重：2x/4x 档位自动沿用旧表并回写一次告警日志；1x **整档拒绝**
  （开头即判，不看时间步数值），精确提示"第一版权重仅支持 2x/4x"，不再笼统说"换权重"。
  整档拒绝的原因：旧表后几行（0.07/0.086/0.1/0.118）虽与 1x 高档数值重合，但 1x 的
  编码路径（不重采样）与新权重配套，旧权重没有 1x 专项烘焙行，不能拿来凑 1x。26 行
  权重逻辑完全不变。本包的 19 行权重是纯 `LEGACY_ROWS`（不含 1x 的 7 行），与官方
  "含 x1 行但档位表不同"的旧 bundle 是两种东西，故未照搬官方的 x1 旧档位表。

验证：`_check_kandinsky_p0.py` 静态断言 + 契约测试覆盖 26/19 行 × creativity 0–8 ×
1x/2x/4x × alpha × 空 batch，以及 override 三类用例（合法/非法/auto）。备份
`backup/qg_kandinsky{,-engine,-constants}-before-p0-20261221.*`；材料在
`intake/qg-kandinsky-sr2-20261221/`。

## Kandinsky SR2 节点 P1 增强（2026-12-21）

同任务包 P1 四项，改 `qg_kandinsky.py` 与 `engine.py`；新输入全为 socketless、
默认值逐位保持现行行为，老工作流零改动可跑。官方 1.1.1 只读参考语义，实现独立编写。

- **P1-5 自动 tile_batch**：两节点 `tile_batch` 下限从 1 改为 0，`0`=按空闲显存自动估算。
  纯函数 `estimate_tile_batch(free, per_tile, cap=8)` 预留 512MiB 后整除、钳制 1–8，
  非法/零值回落 1；`_tile_peak_bytes` 按 latent 边长四次方缩放（128 latent 约 1.5GiB，
  由官方 H100 实测反推）。`_denoise` 的 OOM 回退：批大小>1 时若整块 forward 抛显存不足，
  把当前 chunk 降到 1 逐块重试，避免估算偏差导致整任务失败。默认 1 不变。
- **P1-6 级联参数开放**：`QG_KandinskyUpscale` 加 `refine_creativity`（0–4，默认 1），
  只作用于 8x/16x 第二段；第一段仍用 `creativity`。`upscale(... refine_creativity=)` →
  `_upscale_cascade`；默认 None/1 时沿用原锁定值 1，行为不变。`CASCADE_PLANS` 锁定值未改。
  遮罩双节点未加此输入（其两通语义不同）。
- **P1-7 1x 可选色彩对齐**：Upscale 加 `color_align`（off / mean-std / lab，默认 off），
  仅 1x 生效。`mean-std` 逐通道把增强图均值标准差对齐原图；`lab` 用独立实现的
  sRGB↔Lab（D65）只把原图 a/b 低频（高斯模糊后）换给增强图，L 保留增强结果，避免亮度回退。
  `off` 原样返回；2x/4x/级联不受影响。算法在本子包内独立实现，未引用 color match 节点。
- **P1-4 双 GPU 并行（实验性）**：Upscale 加 `multi_gpu`（布尔，默认关）。
  `can_use_multi_gpu(requested, device_count)` 纯函数判断是否启用；开启且 ≥2 卡时
  `_denoise_dual` 把 DiT deepcopy 到第二卡、奇偶 tile 分流、线程池交错执行，先各用真实 tile
  预热一次。任何异常由 `_denoise` 捕获后 `soft_empty_cache()` 并自动回退单卡；
  不足两卡时日志告警后直接走单卡。默认关，encode/decode 仍在主卡。
  🔴 本机单卡（device_count=1），仅验证了自动拒绝回退路径，双卡并行的吞吐收益未实测。

验证：`_check_kandinsky_p1.py` 静态断言 + 纯函数/张量契约（自动批大小边界、Lab 往返、
色彩对齐形状与范围、双卡判定与全链路签名透传）；备份
`backup/qg_kandinsky{,-engine,-constants,-checkpoint}-before-p1-20261221.*`。

---

## Nodes 2.0（Vue 渲染）适配

ComfyUI 新版可以把节点渲染成 Vue 组件（设置里的「Nodes 2.0 / Vue 渲染」）。
开启后画布不再调用节点自己的 `onDrawForeground`，所以**把界面画在 canvas 上的节点会整块消失**。
本包把这类节点全部迁到了 DOM，两种渲染模式下表现一致：

- **数值 / 开关**：数值、布尔开关、运行计时
- **图像**：导出图像（2026-12-30 起为共享卡片，见下文「导出图像卡片化」；此前是概要行与齿轮）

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
- **导出图像（历史）** —— 2026-11-21 时它在 Vue 下用 DOM 概要行（`JPEG · 90 · 4:4:4 · 白底 · ComfyUI`，贴节点底部）加标题栏 `?` 左侧的齿轮面板；2026-12-30 起整个节点改为共享卡片，两种渲染模式同一张卡片，不再有概要行与齿轮。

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

## 循环节点对标官方：P0/P1/P2 增强（2026-12-22）

依据《QG 循环节点与 ComfyUI 官方循环节点对比及借鉴建议报告》实施。官方 `nodes_loop.py` 是「入口静态全量展开 + `loop_boundary` 内核校验 + `external_block` 门控」，QG 是「终点尾递归逐轮展开 + 运行时图探测」，两套架构不兼容；所有借鉴均做**语义等价的独立实现**，不复制官方源码、不引入 `loop_boundary`（避免触发与尾递归冲突的内核校验）。

- **P0.1 显式副作用槽**：`QG_ForLoopEnd` 新增 `terminations`（`io.Autogrow.TemplatePrefix`，`termination0..49`，min=0，默认空）。关键坑：`Autogrow.TemplatePrefix` 的槽以 `termination0..N` **顶层参数**传给 execute（官方 `EndLoop.execute(cls, accumulate, **kwargs)` 即靠 `**kwargs` 接收），不是打包进 `terminations` 的 dict——第一版只收 `terminations` 导致 `TypeError: unexpected keyword argument 'termination0'`，已改为 `**kwargs` + `_termination_sources(terminations, kwargs)` 双形态兼容。展开时把 `termination` 源节点强制纳入 `contained`（每轮克隆执行）；槽为空时保留原 `_explore_output_nodes` 前缀拼接回退，老工作流零改动。
- **P0.2 提交期自检**：`_validate_pairing()` 在 execute 前检查 flow 是否指向起点、起点是否存在、一起点是否配多终点；`dynprompt is None` / `open_id is None` 改为抛带节点 ID 的 `ValueError`。关键坑：展开轮次里 `open_id` 带前缀（如 `1.0.0`），必须 `get_display_node_id()` 映射回原始 id 再与 `original_prompt` 比对，否则每轮误报。`total` / `list` 上游解析失败也改为明确报错。
- **P1.1 List 模式 + 首末轮**：`QG_ForLoopStart` 新增 `mode`（simple/List，optional，默认 simple）、`list`（optional）、`is_first` / `is_last` / `list_item` 三个输出（追加在末尾，不动 value1..4 槽位）。`mode` 必须 optional——新增 required 输入会破坏老工作流 API JSON。List 轮数取列表长度，终点 `_resolve_count()` 从 `output_cache` 读运行时 list。
- **P1.2 迭代缓存**：起点 `fingerprint_inputs()` 返回 `None`（开，允许复用）/ `float("NaN")`（关，强制重算），默认关。注意这是跨 prompt 复用，不降低单次运行峰值显存。
- **P2**：落地文本进度推送（终点 `show_progress`，`PromptServer.send_progress_text`，默认关）。**未做** `MatchType.Template`（收紧 AnyType 契约，与"老工作流零改动"硬约束冲突）、`accumulate`（输出变 list 与 4 槽冲突）、显式 `parent_iteration`（历史实测嵌套循环已可用，无需额外接口）——均在 README 与汇报中如实说明。

验证：8199 真机 `_verify_loop_p0p1p2.py` 覆盖老工作流零改动、List 模式、首末轮、terminations、错误场景；静态 `_check_qg_for_loop.py` 全过；V3 契约、汉化、js_check 见交付汇报。备份 `backup/*-before-loop-p0p1p2-20261222.*`。

## 图像对比补齐 AusBoss 的四项能力（2026-12-22）

`QG_ImageCompare` 原本是从 ComfyUI-AusBoss（MIT）移植的简化版。本次按用户要求把截图里缺的四项补回，仍保留 QG 的 V3 节点 ID、中文文案、结构化错误码与既有缓存失效版本串策略（本轮统一 bump 到 `202612221300`）。

- **Diff 模式**：模式条从 4 个按钮变 5 个（Slide / A / B / Erase / Diff）。`web/shared/compare.mjs` 新增 `diffPixels` / `diffLabel` / `diffOverlay`，阈值 10、增益 4、青色 `[69,214,203]` 与 AusBoss 同口径；`index.js` 把两张图按 A 的尺寸读到 2048 边长上限内的 canvas，变化像素亮青色，说明行写变化占比（中文走 `diffLabel(changed, true)`）。`COMPARE_MODES` 与 `compareSwitchValue` 同步收 `diff`，老存档里的旧模式值仍由 `normalizeCompareMode` 兜底。
- **擦除 Diff 叠加**：`compare_erase_stage.mjs` 新增 `qg_compare_erase_diff` 属性与 off/on 滑条；一对图只算一次叠加层（`picturesVersion` 失效），画过的地方用遮罩 `destination-out` 抠掉，所以擦到哪亮到哪。叠加层只在屏幕 canvas 上，保存 / 复制都不带。
- **多图翻页**：`findComparePairs()` 取一次运行里的全部 `a_images/b_images`，`findCompareImages()` 退化为取第一对；底部 `‹ 2 / 5 ›` 步进器只有多对时才显示。节点宽度下限改为随步进器 + 模式条实测宽度变化，箭头出现时把节点撑到够宽；对齐后的 B 写回 `state.pairs[state.index]`，擦除保存的也是当前那一对。后端不用改：列表输入仍由 ComfyUI 逐项执行，每次各自写 temp 预览与 pair 键。
- **右键结果侧**：`qg_compare_rest` 属性随工作流保存，`getExtraMenuOptions` 里切换「指针离开后停在 A / B」。老工作流没有该属性时继续按连线推断，不在打开时写回；`onConfigure` / `onConnectionsChange` 都清推断缓存。**保留 QG 原有的推断默认（无连线信息时 A）**，不把 AusBoss 的 B 默认搬过来，避免改变老工作流观感。

验证：`_check_image_compare_pure.cjs` 扩到 21 项新断言（模式、多对、停留侧、差异像素/文案）；`_check_image_compare_ui.cjs` 加五按钮与 Diff 双语检查；新 `_probe_image_compare_new_features.cjs` 在 8199 真点 Diff / 擦除 Diff / 翻页箭头全过，并已登记进 `live_harness.cjs`；`_check_image_compare_live.py` 51/0、`_check_image_compare.py` 140/0、`_check_image_compare_pixels.py` 40/0、`_probe_image_compare_empty.cjs` 与 `_probe_image_compare_pointer.cjs` 全过，`js_check.py` 98/0。README 中「输出只有 A」的旧说法已改成两路原样透传。

## 图像对比改为完全自写（2026-12-22）

按用户要求，把图像对比从搬运版改成完全自写：只借 AusBoss 的 A/B 对比用法，代码整体重写。节点 ID `QG_ImageCompare`、V3 schema、两路透传、属性名（`qg_compare_*`）、两条路由（`/qg/compare/save`、`/qg/compare/align`）、错误码 `code+params`、中英文案、五种模式、擦除/差异/翻页/右键结果侧的对外行为全部保持不变，老工作流与既有测试无需改动。

- 后端：`nodes/qg_image_compare.py` 与 `nodes/_qg_compare_helpers.py` 用自写结构重写（常量分组、阶段函数、别名层保持对外名）；底层画笔数字 / PSD / 对齐测量仍复用全包通用 helper，它们不属于本节点。
- 前端：`web/image_compare/index.js`、`web/shared/compare.mjs`、`web/shared/compare_erase.mjs`、`web/shared/compare_erase_stage.mjs` 全部重写；`compare_erase.mjs` 的 `fitRect` 等几何导出保留给遮罩编辑器共用。
- 文档：README 中英文、THIRD-PARTY-NOTICES 的来源标注从「搬运 / ported」改为「原创 / original（只借用法）」，致谢表把图像对比移到「只借思路算原创」一行；`ORIGINS.json` 同步改为 `origin: original`（`reference.relation = idea`，counts 102 原创 / 4 搬运），由 `sync_origin.py --apply` 与 `gen_third_party_notices.py --apply` 重生成 README 徽标、`NODE-ORIGINS.md` 与 `THIRD-PARTY-NOTICES.md`，`verify_origin.py` 全过。

备份：`.backup/image-compare-rewrite-20261222-1334/`（6 个核心文件，重写前）。复查修正：`_qg_compare_helpers.py` 补回 `_with_alpha` / `_load_picture` 旧名别名（`tools/_check_transparency.py` 按旧名取内部助手，重写后曾 `AttributeError`），修后 29/0。验证：静态 140/0、像素 40/0、笔画 47/0、透明度 29/0、纯逻辑 / UI 双语 / 真机 51/0 / 新功能 / 指针 / 空态探针全过，V3 契约 106 节点一致，js_check 98/0，`verify_origin.py` 106/106 徽标正确。

## 种子改为完全自写（2026-12-22）

按用户要求，把 `QG_Seed` 从搬运版改成完全自写：只借 AusBoss 的卡片交互与 rgthree 的种子取值/哨兵思路，前后端代码整体重写。节点 ID `QG_Seed`、V3 schema（`seed` 输入 / `SEED` 输出 / `control_after_generate` / MAX_SEED）、description / tooltip / 搜索别名、存档键、`ui.seed` 回包、卡片 DOM 类名与 `node.__qgSeedPanel`、历史属性 `qg_seed_history`（上限 8）、随机值 / 固定 / Step 三档、哨兵 `-1 / -2 / -3` 迁移、字典形 `widgets_values` 兼容、小数种子严格拒绝等对外行为全部保持不变。

- 后端：`nodes/qg_seed.py` 重写为常量分区 + 纯净 schema/execute 实现，默认值与文案逐字段与基线一致。
- 前端：`web/seed/index.js` 与 `web/shared/seed_history.mjs` 重写（状态绘制 `paint`、菜单 / 剪贴板 / 存档迁移拆分，共享 helper 与 CSS 类名保持不变）；前端模块版本串统一 bump 到 `202612221515`。
- 文档：`ORIGINS.json` 改为 `origin: original`（`reference.relation = idea`，counts 103 原创 / 3 搬运），重生成 README 徽标、`NODE-ORIGINS.md`、`THIRD-PARTY-NOTICES.md`；中英文 README 的来源说明与计数同步，致谢表把种子移到「只借思路算原创」一行。
- 备份：`.backup/seed-rewrite-20261222-1505/`（`nodes/qg_seed.py`、`web/seed/index.js`、`web/shared/seed_history.mjs` 与改前 `ORIGINS.json`）。

## 释放显存改为完全自写（2026-12-22）

按用户要求，把 `QG_FreeMemory` 从搬运版改成完全自写：只借 AusBoss「Free Memory 🆎」的四步释放思路，代码整体重写。节点 ID、V3 schema（通配输入 `value` 带 `forceInput` / 单路通配输出 `value`）、description / tooltip / 搜索别名、`free_gpu_memory()` 名称与返回步骤名列表、`WILDCARD` 指向全包唯一 `_qg_any_type.ANY`、`ui` 无额外输出、控制台日志前缀 `[QG-tools] Free Memory:` 全部保持不变。

- 后端：`nodes/qg_free_memory.py` 重写为「释放计划表 `_RELEASE_PLAN` + 四个单步函数 + `_attempt` fail-soft 兜底」，步骤顺序与成功条件不变（卸模型 / 清模型缓存 / gc / 清 CUDA 缓存；没有 CUDA 时不计入）；模块顶层仍只导入 `__future__`、`comfy_api.latest.io` 与包内 `_qg_any_type`。
- 文档：`ORIGINS.json` 改为 `origin: original`（`reference.relation = idea`，counts 104 原创 / 2 搬运），重生成 README 徽标、`NODE-ORIGINS.md`、`THIRD-PARTY-NOTICES.md`；中英文 README 的来源说明、来源统计与致谢表同步（释放显存移到「只借思路算原创」）。
- 备份：`.backup/free-memory-rewrite-20261222-1518/`（改前的 `nodes/qg_free_memory.py`、`ORIGINS.json`、中英文 README）。

## 工作流开关改为完全自写（2026-12-22）

按用户要求，把 `QG_WorkflowSwitches` 从搬运版改成完全自写：只借 AusBoss「Workflow Switches 🆎」的用法，代码整体重写。节点 ID `QG_WorkflowSwitches`、V3 schema（零输入零输出）、显示名 / 分类 / description / 搜索别名、`execute()` 返回空 `io.NodeOutput()` 保持不变；前端与数据层保留全部对外契约：存档键 `qg_workflow_switches` 及字段（`nodes` / `groups` / `nodes_off` / `groups_off` / `on` / `off` / `hidden` / `switches` 与快照格式）、窗口状态 `__qgWorkflowSwitches`、DOM 类名 `qgtools-ws*` / `qgtools-card-*`、`zh()` 文案键集、设置区 `SETTING_SPECS` 六项、粘贴重指向（`repointSwitches` + `shared/paste_remap.mjs`）、LoRA 堆行归属与强度恢复（`stackRowOwners` / `releaseStackRow` / `saveValues`）、Vue 与经典渲染下的卡片高度与节点宽度行为。

- 后端：`nodes/qg_workflow_switches.py`（88 行注册壳）改为自写文件头与中文注释，仅保留注册所需的最小结构。
- 数据层：`web/shared/workflow_switches.mjs` 整体重写（归一化、几何、行/分组/开关读数、点击计划、成员编辑、快照保存、粘贴重指向、行归属等），与原实现做 300 轮随机差分，每个导出函数逐项 `JSON.stringify` 结果一致。
- 前端：`web/workflow_switches/index.js` 整体重写（卡片骨架、行渲染、菜单、设置区、汉化、尺寸保持、paste 监听），函数名 / `zh()` 键 / `qgtools-*` 类名集合与旧版逐一比对无增删；共享 helper 未改，模块版本串不变。
- 文档：`ORIGINS.json` 改为 `origin: original`（`reference.relation = idea`，counts 105 原创 / 1 搬运），经 `sync_origin.py --apply` 与 `gen_third_party_notices.py --apply` 重生成 README 徽标、`NODE-ORIGINS.md`、`THIRD-PARTY-NOTICES.md`；中英文 README 的来源说明、来源统计与致谢表同步（工作流开关移到「只借思路算原创」一行）。
- 备份：`.backup/workflow-switches-rewrite-202612221530/`（改前的 `nodes/qg_workflow_switches.py`、`web/workflow_switches/index.js`、`web/shared/workflow_switches.mjs`、`ORIGINS.json`、中英文 README）。

## LoRA 加载器改为完全自写（2026-12-22）

按用户要求，把 `QG_LoraLoader` 最后一块搬运前端（`web/lora_loader/index.js`）整体重写，至此该节点前后端全部为自写（后端 `nodes/qg_lora_loader.py` 与 `nodes/_qg_lora_helpers.py` 10-30 已重写，数据层 `web/shared/lora_stack.mjs` 10-31 已重写）。只借 AusBoss「LoRA Loader 🆎」的用法，保留全部对外契约：

- 节点 ID `QG_LoraLoader`、显示名 / 分类 / description / 搜索别名、V3 schema（`model` / `loras` / `clip` / `trigger_separator` / `on_missing` 与 24 个 `strength_N` 行强度外控槽）、三路输出（`model` / `clip` / `triggers`）、`execute` / `validate_inputs` / `fingerprint_inputs` 语义不变（本轮仅把文件头 docstring 改为自写说明，代码主体零改动）。
- 串行化栈格式与存档键 `loras`、`strength_N` 只覆盖第 N 行 model 强度而 `strength_clip` 保持行自身值、`qgLoraLinked`（模型 / CLIP 强度分开的存档属性，缺省 `true`）、`__qgLoraState` / `__qgLoraCards` 窗口状态、盒子卡片与子图行提升（`qg_lora_rows`）。
- 前端模块路径与导入版本串（`?v=202612221515`）、19 条 import 与旧版逐字相同；106 个顶层函数名一一保留，仅新增两个内部小助手（`summaryNode`、`pointAt`）；`qgtools-lora-*` 类名集合、`zh()` / `zhPair()` / `zhCount()` 文案键集合（55 / 39 / 5 条）与旧版完全一致；内嵌 CSS（`qgtools-lora-styles`，17848 字符）与旧版逐字节相同。
- 重写覆盖：行渲染 / 选择器 / 模板 / 齿轮与设置菜单 / 标题栏三按钮 / 键盘与行菜单 / 高度结算（`fitNode` / `settleHeight` / `fillNodeHeight`）/ 行强度外控槽（`ensureStrengthAnchors` / `externalStrengthValue` / `remapStrengthLinks`）/ 吸收链（`runImportChain` / `absorbChain`）/ 盒子卡片（`hookBox` / `watchBox` / `syncBoxCards` / `showRowsOnBox`）。
- 文档：`ORIGINS.json` 改为 `origin: original`（`upstream: null`，`reference.relation = idea`，counts 106 原创 / 0 搬运），经 `sync_origin.py --apply` 与 `gen_third_party_notices.py --apply` 重生成 README 徽标、`NODE-ORIGINS.md` 与 `THIRD-PARTY-NOTICES.md`；中英文 README 用词、来源统计（106 原创：61 思路重写 / 23 自有插件 / 22 从零）与致谢表同步（LoRA 加载器移到「只借思路算原创」一行）。
- 备份：`.backup/lora-loader-rewrite-202612221640/`（改前的 `nodes/qg_lora_loader.py`、`web/lora_loader/index.js`、`ORIGINS.json`、README 两版、PORTED.json、NODE-ORIGINS.md、THIRD-PARTY-NOTICES.md）。

验证（8199 真机）：`_check_lora_loader_ui`、`_check_lora_menu`、`_check_lora_picker`、`_check_lora_rows`、`_check_lora_templates`、`_check_lora_loader_info`、`_check_lora_box_live`、`_probe_lora_head_buttons`、`_probe_lora_row_slots`、`_probe_ws_lora_loader_rows`、`_check_workflow_switches_live` 全过；`_probe_lora_box_watch`、`_probe_lora_loader_heights`、`_probe_lora_loader_restore_rows`、`_probe_accent_scheme` 全过。旧有的三条滞后脚本（`_check_lora_import` D/E 段、`_check_civitai_toast` B 段静态检查、`_probe_lora_loader_strength_follow`）已用旧前端回放确认失败集合逐行一致，不是本次回归。静态：`_check_lora_shared` 32/0、`_check_lora_loader` 162/0、`_check_lora_switch_stack` 260/0、`_check_lora_rowlink` 17/0、`_check_lora_presets` 28/0、`_check_lora_stack.mjs` 270/0、`_check_review_fixes.mjs` 35/0、`_check_lora_shared_flow.mjs` 22/0、`_check_lora_box.mjs` 48/51（3 项旧有正则失败，重写前即如此）、`js_check` 98/0、`scan_violations` 6 规则 0 命中、`verify_v3_contract` 106 节点一致、`_check_audit_2` 117/0、`_check_declarations` 一致、`verify_origin` 106/106 徽标正确。

## Layout Box 合并进 QG-tools（2026-12-22）

独立插件 `ComfyUI-QG-LayoutBox`（单节点 `QGLayoutBox`，四输出 preview / bboxes / mask / h3_prompt）按移交报告合入主包，版本 v0.10.12 → **v0.11.0**，节点 106 → **107**。

- 来源：作者自有旧插件（`origin: original`、`reference.relation = own`，不抄第三方代码）。旧工作流需在 workflow JSON 里把类名 `QGLayoutBox` 替换成 `QG_LayoutBox`。
- 后端：算法原样拆到子包 `nodes/qg_layout_box_core/`（`layout_core.py` / `boxes.py` / `model_formats.py`，相对 import）；入口 `nodes/qg_layout_box.py` 改成 V3（`io.ComfyNode` + `define_schema`，`CATEGORY = QG-tools/Image`，`is_output_node = True`，`bboxes` 为 `MultiType[BoundingBox, Array, String]` 可选输入，`model` 为 Combo 四选项、默认 MiniMax H3 Image，`execute` 返回 `NodeOutput(preview, bboxes, mask, h3_prompt, ui={qg_layout_boxes: [note]})`）。`_qg_combo_legacy.py` 登记中文选项三腿（模型 4 项）。
- 前端：`web/js/qg_layout_board.js` → `web/qg_layout_box/index.js`，改为 ESM（`/scripts/app.js` 绝对路径 import、`sizeFor` 读 `node_width.mjs` 的 420 宽/最小宽，去掉 `getApp()` 动态加载；延时回调改为闭包保存 this，不用 bind）；`node_width.mjs` 登记 `QG_LayoutBox: { w: 420, minW: 420, own: true }`。
- 文档与词条：`locales/zh/nodeDefs.json`、汉化字典、`node_aliases.mjs`（22 个别名）、`combo_zh.mjs`、`zh_node_defs.mjs`、`ORIGINS.json`（counts 107 原创 / 0 搬运，61 思路 / 24 自有旧插件 / 22 从零）、中英文 README（新增 Layout Box 节，旧工作流改名提示）、`NODE-ORIGINS.md`、`THIRD-PARTY-NOTICES.md`、`DEVELOPMENT.md` 示例、`pyproject.toml`。模块版本串 bump 为 `202612221745`（250 处）。
- 测试：`tools/_check_layout_box.py`（契约 190/190，含 V3 schema / 四输出 / 四模型 / 前端 import 断言）与 `tools/_check_layout_box_js.cjs`（前端行为 166/166）登记进 `regress.py`（探针另登记 `SERVER_NEEDED`）与 `verify_i18n.py`。
- 真机验收时修的两处前端交互：①画板聚焦后 Delete/Backspace 删框、方向键移框改挂 `window` 捕获阶段并 `stopImmediatePropagation`（原先挂在冒泡阶段会被 ComfyUI 全局快捷键吞掉）；②滚轮缩放改挂 `window` 捕获且只接管 `e.target` 为本画板的事件，同时保留画布自身监听（Nodes 2.0 会把画板上的滚轮改道给图画布，导致滚轮缩放失效且误缩放整图）。
- 备份：`.backup/layoutbox-merge-20261222/`。

## 导出图像增加右侧直通输出（2026-12-22）

按用户要求，`QG_ExportImage` 右侧增加一路 `IMAGE` 输出（槽名 `images`，中文显示「图像」），把输入的那批图原样直通送出，不重新编码，方便夹在流程中间：存图的同时继续把原图传给下游。

- 后端 `nodes/qg_export_image.py`：`define_schema` 的 `outputs` 由空改为 `io.Image.Output("images", tooltip=...)`，`execute` 返回 `io.NodeOutput(images, ui={...})`；仍是 `is_output_node=True`、`fingerprint_inputs` 每次都写盘。description 同步补上直通说明。
- 词条：`locales/zh/nodeDefs.json` 与汉化字典 `ComfyUI-QG-tools.json` 补输出名「图像」与 tooltip（字典按槽名 `images` 作键），`zh_node_defs.mjs` 重新生成；中英文 README 的输出表与功能条目同步。
- 顺序：`reports/qg_object_info.json` 重新抓取，`reports/qg_object_info.v3-baseline.json` 因这是有意的契约变更而重建（旧基准备份在 `.backup/export-passthrough-20261222/`）。
- 测试：新增 `tools/_check_export_passthrough.py`（14 项，契约 + 张量/列表原样透传 + ui 回执）登记进 `regress.py`。
- 真机验证（8199）：`LoadImage/EmptyImage → QG_ExportImage → SaveImage` 跑通，下游取回的图与导出图同为 64×48 红图、逐像素一致；经典画布与 Vue 模式下右侧输出槽标签均为「图像」且能正常连线，无 JS 错误。

## 全节点审计（2026-12-22）

对照 ComfyUI 官方 V3 迁移指南 / 自定义节点属性文档与本机 `execution.py`、`comfy_api/latest/_io.py`，对 107 个节点做静态合规、模式扫描、边界/极值、输出契约与 8199 真机五层复查，报告见工作区 `reports/full-audit-20261222.md`（原始发现 `reports/full-audit-20261222-raw.json`）。

- 修复 1：`nodes/qg_image_mask_preview.py` 的 `validate_inputs(cls, index_scale=None)` 去掉 `**kwargs`；`nodes/qg_mask_order_filter.py` 的 `validate_inputs(cls, priority=None, direction=None)` 去掉 `**kwargs`。原因：`execution.py` 检测到 `validate_inputs` 带 `**kwargs` 会跳过该节点**所有**输入的 min/max 与列表校验，原写法本意只放行中文遗留下拉值，实际把 `index_ratio`/`index_opacity` 与 `start_index`/`count`/`group_threshold`/`overlap` 的边界校验一并关掉。8199 `/prompt` 实测：修复前 `index_ratio=99`、`overlap=9`、`start_index=-5` 均 HTTP 200 入队，修复后均 HTTP 400 `prompt_outputs_failed_validation`；合法值与老存档中文值（`跟随遮罩缩放`/`面积大小`/`正序`）仍 HTTP 200。
- 修复 2：`web/qg_layout_box/index.js` 改为 `zhPair(en, cn)` 双语（引入 `../shared/zh.mjs?v=202612221745`），输入/输出槽名表改为 `[英文, 中文]` 对，按钮/提示/设置面板/弹窗/状态栏等可见文案全部走 `zhPair`；`TEXT_PLACEHOLDER`、`GRID_SIZES` 等存档/数据值保持不译。`scan_frontend_zh.py` 由「新增 13 处」回到存量 0；8199 英文界面探针全英文、无 JS 报错；`_check_layout_box.py` 191/191、`_check_layout_box_js.cjs` 166/166。
- 工具链：`_probe_v3_migrated.cjs` 节点清单 102→107（补 `QG_BackgroundRemove`、`QG_ColorMatchExact`、`QG_IdeogramMagicPrompt`、`QG_ResizeImageMask`、`QG_LayoutBox`），输出槽比对归一化 `COMFY_MATCHTYPE_V3` → `*`（与核心 `ResizeImageMaskNode` 前端显示一致），真机 107/107；`_check_audit_4.py` 更新种子前端重命名后的断言（`savedModeOf`），50/50；`_check_stitch_inpaint.py` 登记上游 `Stitch Inpaint.seamless_edges`（未搬入，默认 False）与 `Crop For Inpaint.target_megapixels` 默认值漂移（上游 1.0，本包保留 0.0 以兼容既有工作流），均带过期自检，71/71。`reports/qg_object_info.json` 重抓（107 节点）。
- 未跟随上游：`Stitch Inpaint` 新增可选 `seamless_edges`；`Crop For Inpaint.target_megapixels` 默认值 0.0→1.0。两者不影响既有行为，待后续决定是否同步。
- 结论：未发现会导致节点崩溃的功能缺陷；静态审查 H=0 / M=13（`execute(**kw)` 8、hidden 误报 1、64 位种子 2、空模型下拉 2，均经核对非缺陷）/ L=111（风格提示）。`regress.py --fast` 153 项中 120 通过，33 项失败均为环境缺口（32 项依赖已清理的 `backup/v3-migration-*`、`backup/v3-pilot-20261111` 旧快照；1 项 `_check_match_colour.py` 缺测试图），非节点回归。

## 画板预览清晰度与缩放字号修复（2026-12-22）

按用户反馈修 `web/qg_layout_box/index.js` 三处显示问题（后端与契约不变）：

- 放大/缩小后标签文字大小反向变化：`draw()` 与 `_hit()` 里 `u = 1 / viewZoom` 是旧假设（以为画布被整体缩放），实际滚轮缩放只改内容坐标、画布本身不缩放，导致放大后字号缩成 5.5px、缩小后涨到 20px。改为常量 `u = 1`，标签/手柄/垃圾桶/旋转点在任意缩放比例下保持同一屏幕尺寸，命中区也一致。
- 预览图发虚：ComfyUI 主画布缩放（经典与 Vue 节点都会被整体 CSS 放大）时，画布位图仍只按 `devicePixelRatio` 建，浏览器拉伸后整块发糊。新增 `_graphScale()` / `_renderScale()` / `_syncGraphScale()`：位图缓冲按 `dpr × max(1, 图缩放)` 建（长边封顶 4096），绘制变换、`_canvasPoint()`、DOM widget 高度换算统一用 `_rs`；通过包装 `app.canvas.ds.onChanged`（保留前端原回调，只挂一次）在 Vibe/经典模式都能随图缩放重建缓冲，`onDrawForeground` 也补一次兜底；缓冲像素尺寸未变时不重建，避免连续缩放每帧重算背景缓存。图缩放 2 倍实测：buffer 788→1576、显示 788 CSS、effectiveUpscale=1，画板内拖框坐标仍精确。
- 回归：`_check_layout_box_js.cjs` 补 3 条（三种 viewZoom 下 `fillText` 字号不变；图缩放 2 倍/还原后缓冲同步，169/169）；`_check_layout_box.py` 更新绘制缩放断言并新增 2 条静态守卫（193/193）；8199 真机 `_probe_layout_box.cjs` 全过、`js_check` 99/0、`scan_frontend_zh` 0、`scan_violations` 0。

## 同步 AusBoss 上游两处变更（2026-12-22）

按用户指示（「同步」），把上一轮审计中「未跟随上游」的两处 AusBoss 变更搬入本包（仍按「参考用法、代码自写、纯 torch、无额外包」处理）：

- `QG_StitchInpaint` 新增可选输入 `seamless_edges`（BOOLEAN，`optional=True`，默认 `False`），对应中文名「边缘无缝」。`execute` 增加同名形参并透传给 `apply_stitch(..., seamless=seamless_edges is True)`。
- `QG_CropForInpaint` 的 `target_megapixels` schema 默认值改为 `1.0`（范围/步长不变），tooltip 同步上游语义「1 适合大多数模型；0 按裁剪原尺寸」；`execute` 的 Python 形参默认仍保留 `0.0`。理由与上游一致：ComfyUI 不会在 prompt 省略 V3 可选输入时注入 schema 默认值，而由 Python 形参默认兜底 —— 新建节点按前端 `/object_info` 的 `default` 初始化为 1.0（1 MP），API prompt 省略该字段与老存档（保存着 0.0）都保持原来的原尺寸行为。
- 无缝算法（`nodes/_qg_inpaint_crop_helpers.py` 新增 `seamless_colors` / `seamless_patch`，纯 torch）：对 classic 贴回，在 `alpha > 0` 区域把「原图 − 补丁」的色差场在补丁内部用拉普拉斯方程平滑（盒式 4 邻域，边界色差固定为贴回沿处的 `target - source`、外框自由），再叠加回补丁 RGB；内部用共轭梯度 + 对角预条件（`diag = 邻居数 + 1e-6`），`min(H,W) <= 24` 直接 `4*(H+W)` 步，否则先在半数尺寸求解再双线性插值当猜测、全尺寸 100 步，残差阈值 `1e-5 * max|rhs|`；只求解 `inside` 的外接框（外扩 1px），`inside` 全空/全满原样返回；fp16/bf16 在 float32 下算，每帧独立（多帧广播）；RGBA 只改前 3 通道。`apply_stitch` 在经典贴回羽化混合之前调用 `seamless_patch`，零权重像素与 `混合遮罩` 语义保持「与原始画面逐位相同」；`seam` 为 `blend in` 时该开关不生效（与原代码路径一致）。
- 词条：`locales/zh/nodeDefs.json` 更新 `QG_CropForInpaint.inputs.target_megapixels.tooltip`，并给 `QG_StitchInpaint` 增加 `seamless_edges` 的 name/tooltip；`gen_zh_node_defs.py --apply` 重生成 `web/shared/zh_node_defs.mjs`（107 节点）；`ORIGINS.json` 两节点 note 追加本轮同步说明，`sync_origin.py --apply` 重生成 `NODE-ORIGINS.md` 与 README 徽标；中英文 README 的「重绘裁剪 / 重绘缝合」章节同步说明。
- 测试：`tools/_check_stitch_inpaint.py` 删除 `known_upstream_extra` 与 `known_default_drift` 豁免表，改为严格逐项比对；接口断言新增 `seamless_edges`（BOOLEAN 默认 False）；新增 F 组 `compare_seamless_edges()` 11 条（整图偏移源 → 遮罩内残差 < 0.03、bbox 外保持原样；硬边画布节点默认/显式关与旧行为逐位相同、开时与 `apply_stitch(..., seamless=True)` 逐位相同且确实改变结果；零权重像素逐位等于原图；接缝色阶 0.3000 → 0.0000；多帧广播、RGBA 4 通道保留；与 AusBoss `apply_stitch` 互通可读）。结果 81/81 通过。
- 快照与基线：8199 启动后重新抓取 `reports/qg_object_info.json`（107 节点），以 `verify_v3_contract.py --make-baseline` 重建 `reports/qg_object_info.v3-baseline.json`（旧版备份 `.backup/sync-inpaint-20261222/qg_object_info.v3-baseline.json` 与 `reports/qg_object_info.v3-baseline.pre-20261222-inpaint-sync.bak.json`），复跑一致。
- 验证：`_audit_nodes_spec.py` 0 BUG / 0 WARN / 0 INFO；`_check_node_contract.py`、`verify_i18n.py`、`_check_zh_node_defs.py`、`_audit_zh_pack.py`、`scan_frontend_zh.py`、`scan_violations.py`、`js_check.py`、`verify_v3_contract.py`、`_check_declarations.py` 全部通过；`_check_stitch_inpaint.py` 81/0；`_probe_inpaint_e2e.py --port 8199` 5/5（裁→缝往返、未改裁剪贴回逐位相同、2560×3413）；8199 `/object_info` 核对 `QG_CropForInpaint.optional.target_megapixels.default == 1.0` 与 `QG_StitchInpaint.optional.seamless_edges == ['BOOLEAN', {'default': False, ...}]`，并用真实 prompt（`LoadImage → CropForInpaint(省略 target_megapixels) → StitchInpaint(seamless_edges=True) → SaveImage`）执行成功。
- 备份：`.backup/sync-inpaint-20261222/`（改前的两节点、helpers、nodeDefs、zh_node_defs、实现笔记、ORIGINS 相关、`_check_stitch_inpaint.py`、v3 基线）。
- 未改动：未提交、未发版、未触碰 8188 主实例（验证只在 8199 独立实例，收尾已停）；`ComfyUI/user/default/comfy.settings.json` 仍为 `Comfy.Locale=zh`、`Comfy.VueNodes.Enabled=false`。

## 画布右键「QG 检查布局」（2026-12-22）

按用户要求，参考 AusBoss「Check layout」的用法写一套自己的画布布局体检（不含上游代码），表格右侧菜单多出「QG 检查布局」：

- 新文件：`web/shared/layout_check.mjs`（纯逻辑，不碰 DOM、不 import ComfyUI，可在 node 下断言）与 `web/layout_check/index.js`（扩展入口：读画布、画只读面板、点条目跳转）。不新增节点，后端 / `nodeDefs` / `object_info` 均无改动。
- 检查九类问题（`ISSUE_ORDER` 顺序）：节点重叠（含标题栏，标题栏单碰也算）、分组交叉（分组套分组不算）、预览 / 保存类节点（`PreviewImage` / `SaveImage` / `SaveAnimatedWEBP` / `SaveAnimatedPNG` / `SaveWEBM` / `SaveVideo` / `PreviewAny` / `PreviewAudio`）下方不足 300 像素、连线被无关节点挡住（同对节点的多根线合并并计数）、连线绕到起点左边（默认 slack 10）、有节点但没分组（只报一条）、有分组时节点散落在所有分组外（说明卡与说明卡同列的 Callout 豁免）、顶层画布缩放 < 0.60、顶层缺填好的工作流说明卡（有说明卡但标题或正文为空时选中它并提示）。顶层图和子图（递归 `subgraphs`）都查，子图问题附带路径。
- 判定参数：节点外框 = `[x, y - titleH, x+w, y+h]`（`titleH` 默认 30，`NO_TITLE` 时为 0，折叠节点按 `_collapsed_width` 宽、高 0）；连线按 `spline` / `linear` / `straight` 采样（`sampleWire`，spline 为水平切线三次贝塞尔，默认 16 步/段），中线点落入无关节点内缩 2px 内即算挡住；被挡节点不在端点里挑。
- 读画布兼容：新版前端的 `node.pos` / `node.size` / `group._bounding` 是 `Float64Array`（并且在这台环境里 `ArrayBuffer.isView` 对它返回 false，`Array.isArray` 也是 false），统一用「有数字 `length` 且带 `slice`」的序列判定 + `pairOf` / `quadOf` 读取，否则位置和尺寸全被读成 0；`graph.links` 用 `values()` 读（`LinkMap` 不保证 `instanceof Map`）；连线折点沿 `graph.reroutes` / `_reroutes` 的 `parentId` 回溯，最多 64 层；`links_render_mode === LiteGraph.HIDDEN_LINK` 时跳过连线检查；`links_render_mode` 0/1/2 对应 straight / linear / spline。
- 面板：固定在画布右侧（348px 宽，`z-index: 10040`），标题 + 计数（「N 处可以看一下 / Nothing to fix」）+ ↻ 再查一次 + ✕；按类别分组列条目，主行 + 小字补充（被谁挡、间隔多少像素、有几根线、在哪个子图、说明卡未填等）；节点名 / 分组名 / 子图名带 `data-no-i18n` 与 `translate="no"` 不翻译，界面文案全部走 `zhPair(英文, 中文)`；点条目用 `canvas.selectItems([...])` 选中相关节点 / 分组（回退到逐个 `canvas.select`），`canvas.animateToBounds(bounds, { zoom: 0.8, viewport })` 把视野移到目标并把右侧面板让开（`freeViewport` 计算左侧剩余宽度，不足 320 时退回整块画布）；改图后点 ↻ 重查并清掉选中态；`Esc`（输入框除外）/ ✕ / `afterConfigureGraph` 关闭面板。面板自身 `pointerdown` / `wheel` 阻止冒泡，不在画布上起拖拽或缩放。
- 注册：`app.registerExtension({ name: "QG.LayoutCheck", commands: [{ id: "QG.CheckLayout", ... }], getCanvasMenuItems(), afterConfigureGraph() })`；测试钩子 `window.__qgLayoutCheck = { open, close, inspect, menuItems, analyze }`。
- 测试：新增 `tools/_check_layout_check.mjs`（70 项：几何工具、样条采样、九类问题判定与边界、合并计数、排序 / 分组 / 多图路径、跳转视口、vm 里验证扩展注册与中英文右键菜单 / 命令 / 钩子）与 `tools/_probe_layout_check.cjs`（8199 真机：造重叠 + 分组 + 增长节点 + 空说明卡 + 0.5 缩放的图，真实右键菜单点开面板、计数 / 类别 / 位置断言、点条目选中两节点并跳转、改图后「再查一次」、Esc / ✕ 关闭、无 JS 报错）；两条都登记进 `regress.py`（探针进 `SERVER_NEEDED`）。真机验证时发现 1.55 前端的画布右键菜单已换成 Reka Vue 菜单（`[data-part="menu-item"]`，不再有 `.litecontextmenu`），探针同时认两种 DOM。
- 文档：中英文 README 的「画布对齐与排列」下新增「检查布局 / Check layout」小节；备份 `.backup/layout-check-20261222/`（被改的 README 两版、实现笔记、`regress.py`）。既有模块与版本串未动（新文件直接 import 现有 `zh.mjs?v=202612221745`）。

## QG 配色应用到其他节点（2026-12-22）

用户问「能不能让 QG 主题颜色也支持其他节点」。做法是在外观设置里加一个开关，默认关（保持原有行为不变）：

- 设置项 `QG.Appearance.AllNodes`（name「QG color on all nodes」，中文名「QG 配色应用到其他节点」），注册在 `QG.Appearance.NodeColor` 之后（面板倒序列，紧挨在它上方），归在「QG-tools → Appearance」分类；默认 `false`。
- 关着时：逻辑与之前完全一致，只有 `QG_` 节点参与自动上色与右键「QG 配色」菜单。
- 打开时（`isColorTarget(node)` = 所有节点）：
  - `nodeCreated` 给未上色的非 QG 节点按当前方案上色（自带颜色/手动色的节点照旧保留；说 `wearsLegacyScheme` 的旧旗舰色照旧升级）；QG 节点的 `?` 徽章与悬停提示补丁仍只装在 QG 节点上。
  - 换方案 / 改自定义色时的 `repaintAll` 用 `shouldRecolor` 同一套「跟随中才重画」规则，手动挑过色的非 QG 节点不被覆盖。
  - `getNodeMenuItems` 对所有节点返回「QG 配色」子菜单（非 QG 节点没有「关于此节点」项）；子菜单最后一项在开关打开时改为「把所有节点重刷为当前配色」（`repaintEveryNode`，含 QG 节点与手动色节点，用于一键统一），关着时仍是「把所有 QG 节点重刷为当前配色」（`repaintEveryQgNode`）。
  - 打开开关瞬间对当前图扫一遍（`colorOtherNodes`）：未上色节点与正穿着当前方案色的节点上色，自带颜色节点跳过（保守）。
  - 关掉开关时 `clearOtherNodes` 把正穿着当前方案色的非 QG 节点恢复主题默认（`applyScheme(node, null)`），QG 节点与手动色节点不动；开关关闭后非 QG 节点不再出现 QG 配色菜单。
- 标题栏自适应墨色（包装 `LGraphNode.prototype.drawTitleText`）判据从「是 QG 节点且颜色是方案色」改为「颜色是任一方案色或自定义色」——非 QG 节点被上色后标题同样可读，即使之后关掉开关但工作流里还留着方案色也不受影响。
- 中英文词条：`locales/zh/settings.json` 新增 `QG_Appearance_AllNodes`（name / tooltip）；本地汉化插件的 `zh-CN/Menus/ComfyUI-QG-tools.json` 同步补了英文名与 tooltip 的译文（与源码拼串逐字一致）。新增运行时文案「把所有节点重刷为当前配色」用 `zhPair()`（不依赖词典）。
- 文档：README.md / README_EN.md 的「QG 节点的外观 / QG node appearance」各补一条。
- 测试：新增真机探针 `tools/_probe_appearance_all_nodes.cjs`（21 项：设置默认值/false 与中文名、关着时非 QG 节点无菜单不上色、打开后补色且不覆盖自带色、换方案跟随、开关期间新建节点自动上色、非 QG 节点单独挑方案且换方案不被覆盖、重刷所有节点、关掉回主题默认且保留手动色/菜单复原），并登记进 `regress.py` 的 `SERVER_NEEDED` 与 `CHECKS`；既有 `_probe_i18n_settings.cjs`、`_probe_appearance_defaults_off.cjs`、`verify_appearance.py` 复跑通过；`js_check`（101 文件 0 失败）、`scan_violations`（0 命中）、`scan_frontend_zh`（无新增）通过。
- 备份：`.backup/appearance-all-nodes-20261222/`。
- 未触碰后端节点 / nodeDefs / object_info / 版本号；未提交、未发版；8188 未动。

## 布局框画板固定视口：图片长边适应画板（2026-12-22）

按用户要求「让显示图长边适应画板，而不是画板适应图片」，改 `web/qg_layout_box/index.js`（后端、契约、节点尺寸表不变）：

- 问题：接背景图后 `_dims()` 直接取图片真实尺寸，`_scale()` 把长边缩到节点宽度，画板 canvas 就成了图片比例的扁条（如 780×320 → 394×162），节点高度 / 空白随图片长宽比变化。
- 新模型：画板视口 `_frame()` 由 `width`/`height` 控件比例（默认 1024×1024 → 方形）缩到节点宽度（`_boardMax()` = 节点宽 - 26）；逻辑画布（有图为图片真实尺寸，无图为宽高控件）按长边缩放到画板内并居中：`_fitScale() = min(f.w/d.w, f.h/d.h)`，`_contentRect()` 返回居中矩形 `{x, y, w, h, s}`；滚轮缩放以画板中心为锚点只缩放内容矩形。没有背景图且使用宽高控件时内容正好铺满画板，行为与改前一致。
- 绘制与交互统一走 `_contentRect()`：背景图按内容矩形绘制并缓存（`_bgLayer` 按放大后物理分辨率），画板底色 `#1a1f20` 铺满留边区；网格用离屏点阵层只画可见交集（`_gridLayer` 改为按可见区域尺寸 + 原点偏移 + 步距缓存，原点对齐逻辑画布左上角）；框几何 `_boxGeom`、指针反算 `_toLogic`、拖拽建框临时框、缩放时逻辑坐标都计入居中偏移；`refresh()`/`_syncGraphScale()` 的 canvas 逻辑尺寸改用 `_frame()`；`_sizeKey` 改为 `宽x高x画板宽x画板高`（控件比例变化也会重排）。`_scale()` 由 `_fitScale()` 取代。
- 测试：`_check_layout_box_js.cjs` 新增 8 项（画板 4:3 视口 394×295.5；接 780×320 宽图画板与 canvas 尺寸不变、内容 394×162 垂直居中、背景按内容矩形绘制；框几何/指针反算计入偏移；接 320×780 竖图画板不变、内容贴高并水平居中；并修正缩放画框测试按内容矩形换算），177/177；`_check_layout_box.py` 更新静态断言并新增「画板视口固定、图片长边适应并居中」1 项，194/194；`_probe_layout_box.cjs` 真机探针补 2 项（接图后画板视口不变；图片长边适应画板、居中、比例不拉伸），8199 全部通过。
- 文档：中英文 README 的 Layout Box 段落补「画板固定、图片长边适应居中留边」说明；备份 `.backup/layout-box-fit-20261222/`。
- 未改后端 / nodeDefs / object_info / 版本号；未提交、未发版；8188 未动，8199 验证后已停。

## 布局框编辑弹窗对齐参考面板（2026-12-22）

按用户要求把双击框弹出的编辑弹窗（`web/qg_layout_box/index.js` 的 `_buildControls` 编辑卡 / `_buildEditDialog`）对齐参考布局框编辑面板的布局与视觉，按用户补充要求**保留原弹窗标题与工具按钮样式**：

- 弹窗：宽 330→400px，底色 `#0f1617`、边框 `#223637`、内边距 8/10；**保留标题栏**「框 N · 文字/物体」（`editDialogTitle`，`_setDialogTitle` 继续写原格式）+「完成」按钮，标题始终跟随选中框（含类型切换、删框后自动关窗）。
- 编辑卡（高 157px，`position:relative`）：`框 N 是` + 物体/文字分段按钮（外框深色圆角底、选中青色填充、未选透明）+ 右侧 4 个工具按钮**保持原样**（`⧉` 复制 / `↑` 上移 / `↓` 下移 / 粉色垃圾桶 SVG 删除，24×24，关闭位置禁用逻辑，不再换 SVG 图标或 ×）；顺序与键名 `copy,up,down,del` 不变。
- 字段：`文字`（仅文字框显示，高 36px）移到 `说明` 上方，两者都改为「标签嵌在输入框左上」样式（9px 灰标签 `#5f7674`，textarea 内边距 14px 8px 3px，深底 `#0b0f10`、圆角 6、聚焦可读）；文字占位「要写进图里的字，例如：营业中 24 小时」/ 英文 "Words to write, e.g. OPEN 24 HOURS"；说明占位按类型切换（文字框「文字看起来什么样，例如粉色霓虹字」/ "How the words look, e.g. pink neon letters"；物体框仍是「框里是什么，例如一辆红色自行车」）。说明框 `flex:1` 占满剩余高度。
- 底行合并为 `颜色`（52px 标签 + 已选色块，未选时隐藏 + 虚线 `+` 按钮，调色板浮层绝对定位不再占行高）与靠右的 `旋转`（`旋转` 标签 + 深色输入框含数字/`°`/上下微调箭头 + `0°` 复位按钮；无角度时显示 0，0° 按钮无角度时淡化禁用，点它 `_setAngle(0)` 归零）；新增 `_setAngle(angle)` 统一写回+刷新+重绘。
- 测试：`_check_layout_box_js.cjs` 更新弹窗相关断言（标题仍为「框 N · 类型」、工具按钮仍为原 4 个且删除是垃圾桶 SVG、未选透明、说明占位随类型、旋转输入 0/30 与 0° 复位、弹窗无独立 chip 顶部标签），179/179；`_check_layout_box.py` 静态断言更新为对齐后结构 + 工具按钮保留原样，196/196；`_probe_layout_box.cjs` 补「约 400 宽 / 编辑卡约 157 高 / 标题保留『框 2 · 文字』」检查，8199 真机全部通过并截图目检（标题、分段、原样工具按钮、嵌标签字段、颜色+旋转同一行）。
- 文档备份 `.backup/layout-box-fit-20261222/`（本轮沿用）；未改后端/契约；未提交、未发版；8188 未动，8199 验证后已停。

## 布局框默认宽高对齐「加载图像」（2026-12-22）

用户要求「节点默认宽度高度对齐加载图像的宽度高度」。此前新建 `QG_LayoutBox` 为 420×627（表 `w: 420`、不填 `h`，高度由 `_fitNodeHeight` 按 `computeSize` 自算），而 `QG_LoadImage` 与 `QG_OutpaintBoard` 都是 430×645。

- `web/shared/node_width.mjs`：`QG_LayoutBox` 改为 `{ w: 430, minW: 420, h: 645, own: true }` —— 默认宽高与「加载图像」逐值一致；`minW: 420` 保留画板自身的最小绘制宽度。
- `web/qg_layout_box/index.js`：`NODE_MIN_W` 从 `SIZE_ENTRY.w` 改为 `SIZE_ENTRY.minW || 420`，避免默认宽升到 430 后把最小宽也抬高；`CONTROL_H` 275→283，使 430 宽下 `_fitNodeHeight` 的 `computeSize()` 正好等于 645（与表里 `h` 一致，钉宽/钉高与内容自算不再打架）。
- 测试：`tools/_check_layout_box.py` 新增「默认宽高与加载图像一致（430×645）」静态断言（197/197）；`tools/_check_layout_box_js.cjs` 同步 `sizeFor` mock 与控件区高度断言（179/179）；`tools/_probe_layout_box.cjs` 改为断言新建 430×645 且尺寸表与 `QG_LoadImage` 同宽高（8199 真机全部通过）；`_probe_verify_sizes.cjs` 中 `QG_LayoutBox` 与表一致（其余 9 项为存量差异，与本轮无关）。
- 文档：中英文 README 的 Layout Box 段落补默认尺寸说明；备份 `.backup/layout-box-default-size-20261222/`。
- 未改后端 / `object_info` / 节点契约 / 版本号；未提交、未发版；8188 未动，8199 验证后已停。

## 数值节点「正常 / 大型」风格切换（2026-12-22）

按用户要求，参考 AusBoss「浮点数」节点的做法给 `QG_Number` 加上大小字体样式切换（自写，未搬用上游代码）：

- 齿轮菜单（`web/number/index.js`）在「类型」下增加「风格」选择：`normal`（正常，默认）/ `big`（大型），显示名与提示全部走 `zhPair`（英文 Normal / Large，中文 正常 / 大型），`persist: false` —— 是每张节点自己的外观，不是新节点默认值。
- 外观存在节点 `properties.qg_number_look`（仅大型时写 `"big"`，切回正常即删除该属性，与从未改过的节点存档一致）；不动 `widgets_values`、不改后端 schema / `object_info` / API 契约。
- `applyLook(node, restoring)`：切换卡片上的 `look-big` 类并把行高从默认 26 改到 56（或改回），刷新 `state.refresh()` 让 `widget.computeSize` / 节点高度 / `--qgtools-card-corner`（大型时齿轮让位 0px）同步；手动切换设 `card.byHand = true` 保留用户拖出来的额外高度，读档恢复设 `card.restoring = true` 保持存档高度，避免读档时重复加高 30px。`onConfigure` 的 microtask 里补一次 `applyLook(this, true)`（properties 在 configure 后才恢复）。
- 专用 CSS（`qgtools-number-look-css`）：大型档隐藏「值」标签、数字框占满整行、30px 大号居中数字（颜色固定 `#6fe0d6` 青色 + `text-shadow:0 0 .35em rgba(0,180,170,.55)`，与参考浮点节点的大数字一致；初版跟随 `var(--qg-accent)`，后按用户要求改为固定青色）、左右 30px 圆形步进按钮（`display:contents` + `order: 3 / 0` 把上下箭头摆成 `< 数字 >`），齿轮浮在右上角透明显示；沿用原有 scrub 拖动/单击输入/Shift 细调与步进逻辑。
- 测试：新增 `tools/_probe_number_look.cjs`（11 项：默认正常档、中英文菜单、切大型属性/行高 56/字号 30/步进顺序/高度 +30、大型下步进与切浮点输入、存图重载恢复、切回正常删属性并复原高度、英文界面无汉字、无 JS 异常），登记进 `regress.py`；`_probe_card_text_i18n.cjs` 同步更新为「类型 / 风格」四项断言；`js_check`（101 文件 0 失败）、`scan_violations`、`scan_frontend_zh` 通过。
- 文档：中英文 README 的「数值」章节补充大型风格说明并顺手修正齿轮位置描述（卡片右上角，非标题栏）；备份 `.backup/number-look-20261222/`。
- 未改后端 / `object_info` / 节点契约 / 版本号；未提交、未发版；8188 未动，8199 验证后已停。

## 种子卡片外圈边距收窄（2026-12-23）

用户截图红框标出种子节点卡片左右与底部与节点边缘之间的空隙，要求「把边框改窄」：

- `web/seed/index.js`：`.qgtools-seed` 的 `padding:0 6px 6px` 改为 `0 2px 2px`，卡片向节点边缘贴近 4px，布局、高度常量与其余样式不变。
- 测试：`tools/_probe_seed_accent.cjs` 新增「卡片外圈边距收窄为 2px」断言（8199 真机通过）；`_probe_seed_accent.cjs`、`_probe_seed_bilingual.cjs`、`_check_seed_history.mjs`（48/48）、`js_check`、`scan_violations`、`scan_frontend_zh` 通过。备份 `.backup/seed-border-20261223/`。
- 仅前端样式改动；未改动后端 / 契约 / 版本号；未提交。

## 布局框改为「元素」输入输出、移除提示词输出与模型选择（2026-12-23）

用户对比工作流 `flux3_klein_distilled_image_edit测试.json` 时指出：官方 Create Bounding Boxes → FLUX 3 Image Layout Prompt 与 QG_LayoutBox 输出不一致，要求给布局框加入元素接口；随后要求移除提示词输出接口与节点设置里的模型选择，并确认第 4 个输出改为「元素」。

- 后端 `nodes/qg_layout_box.py`：输入收敛为 `background` / `bboxes` / `elements` / `width` / `height` / `layout`（移除 `model`、`prompt`、`character_boxes`、`background_desc`、`aesthetics`、`lighting`、`medium`）；输出仍为四项，但第 4 项由 `h3_prompt`（STRING）改为 `elements`（ARRAY，0-1000 网格，兼容官方 Create Bounding Boxes / FLUX 3 Image Layout Prompt）。`elements` 输入排在 `bboxes` 之后并优先于 `bboxes` 与画板 `layout`；`ui.qg_layout_boxes` 回执 `incoming` 记录生效来源的指纹与框列表。旧工作流的 `widgets_values` 前三项（width/height/layout）位置不变，向后兼容。
- `nodes/qg_layout_box_core/layout_core.py`：新增 `elements_from_input`（兼容 JSON 文本与双层帧）、`regions_from_elements`（0-1000 网格 → 比例框，图上文字原样保留，并在区域上保存 `grid_bbox` 原值）；`prompt_elements` 对带 `grid_bbox` 的区域原样透传网格坐标，避免像素往返 ±1 漂移。
- `nodes/qg_layout_box_core/boxes.py`：`to_normalized_frame` 识别 `grid_bbox` 并原样透传（整数值归一回 int，过滤零面积/非法框）；`model_formats.py` 保留为内部库但不再被节点使用。
- 前端 `web/qg_layout_box/index.js`：删除模型选择、总提示词与 MOSS/Ideogram 专属输入框及 ⚙ 面板里的模型按钮与提示词说明，⚙ 面板只留网格尺寸；`INPUT_LABELS` / `OUTPUT_LABELS` 收敛并将第 4 输出标注为「元素」。
- 中文：`locales/zh/nodeDefs.json` 更新描述、输入/输出译名与 tooltip；`gen_zh_node_defs.py --apply` 刷新 `web/shared/zh_node_defs.mjs`。
- 文档：中英文 README 同步更新布局框特性与输入输出表。
- 测试：`tools/_check_layout_box.py`（168/168）、`tools/_check_layout_box_js.cjs`（167/167）、`tools/_probe_layout_box.cjs` 同步新契约；新增用例含与官方 `CreateBoundingBoxes.build_elements` 逐项对照、小画布不漂移、优先级、像素框/遮罩/回执。
- 未提交；8188 未动。

## 布局框主画布图缩放对齐 AusBoss（2026-12-23）

用户要求「布局框节点缩放逻辑对齐 AusBoss 的同类节点」，确认范围为**仅节点图缩放**（保留 QG 现有的固定画板视口、内容长边适应与滚轮视图缩放，不改 AusBoss 的 `fitFrame` 画板适配）。

- `web/qg_layout_box/index.js` 对齐 `AUSBOSS_NODES_LayoutBoxes` 的 `syncZoom` / `watchZoom` / `ResizeObserver` 机制：
  - 新增 `_graphZoom()`：用 `canvasWrap.getBoundingClientRect().width / offsetWidth` 实测节点的屏幕缩放（经典 DOM widget 与 Nodes 2.0 图层都走 CSS transform），首帧未布局回落到 `ds.scale`；`_u() = 1 / graphZoom` 对应 AusBoss 的 `--lb-u`。
  - `draw()` 与 `_hit()` 的标记单位 `u` 由固定 `1` 改为 `this._u()`：框线、编号标签、手柄、旋转旋钮、垃圾桶在任意图缩放下保持屏幕像素恒定且命中区一致；滚轮 `viewZoom` 仍只改内容坐标，不重复计入 `u`。
  - 网格阈值由 `gx >= 4` 改为 `gx * graphZoom >= 5`（对齐 AusBoss `paintGrid` 的 5px 屏幕间距下限），避免节点缩小时网格糊成灰底。
  - `watchGraphZoom(scale)`：`ds.scale` 变化时排程 rAF + 160ms settle 后对所有活画板调用 `syncGraphZoom()`（阈值 0.001）；触发点同时在 `onDrawForeground` 与 `hookGraphScale` 的 `ds.onChanged`（覆盖 Vue 节点模式）。`ResizeObserver` 监听容器尺寸变化，`destroy()` 时断开并移出 `liveBoards`。
- 文档：中英文 README 同步补充「主画布缩放节点时标记保持屏幕像素恒定」说明。
- 测试：`tools/_check_layout_box.py` 更新静态断言并新增 2 项、170/170；`tools/_check_layout_box_js.cjs` 新增 12 项图缩放行为断言（2× 实测 / u / 框线宽 / 字号 / 手柄命中 / 网格阈值 / rAF+160ms settle），179/179。
- 备份 `.backup/layout-box-graph-zoom-20261223/index.js`（HEAD 基线）。
- 仅前端缩放同步改动；未改后端 / 契约 / 版本号；未提交、未发版；8188 未动。

## 布局框画板跟随节点缩放 + DOM 自绘框 + 背景蒙层（2026-12-23）

用户对照参考布局框节点截图，连续要求「对齐行为、去除缩放」「画布跟随节点缩放」「改成和参考节点一样的自绘框」「和参考节点一样也蒙上一层颜色」。

- 去除画板视图缩放：删除 `zoomBtn`、`viewZoom`、`qg_zoom`、滚轮缩放监听（含 window 捕获监听）、rAF 节流、`setViewZoom` / `_applyPendingZoom` / `_syncZoomUi`；滚轮交还 ComfyUI 主画布。保留上一轮的主画布图缩放同步（`_graphZoom` / `_u` / `watchGraphZoom`）。
- 画板跟随节点缩放：`canvasWidget` 只声明 `STAGE_MIN_H` 下限与 `computeLayoutSize`，不再用 `getHeight/getMaxHeight` 锁死节点高度；`_fitNodeHeight()` 只校正宽度与最小高度、不收紧已拖高的节点；新建节点默认 430×645 对齐「加载图像」，之后可自由拖拽改大小。新增 `_stageSize()` 量 DOM `clientWidth/clientHeight`（无布局时由节点尺寸推算），`_frame()` 按参考 `fitFrame` 用 `min(roomW/d.w, roomH/d.h)` 等比适配并居中；`ResizeObserver` 与 `onDrawForeground` 在 stage 尺寸变化时触发 `refresh()`。
- DOM 自绘框：`ensureCss()` 注入 `.qg-lb-*` 样式（`--qg-u = 1/主画布图缩放`）；`canvasWrap > .qg-lb-frame > canvas（背景/网格）+ .qg-lb-boxes（DOM 框层）`。新增 `_paintDomBoxes()`，把框体、编号标签、说明文字、8 个拖拽手柄、旋转圆点/短柄、色板与悬停垃圾桶全部改为 DOM div/CSS 自绘；原有 `_hit` / 拖拽 / 编辑弹窗 / 序列化逻辑与坐标换算保持不变（DOM 层 `pointer-events:none`）。
- 背景蒙层：`draw()` 有背景图时先铺 `#161c1d` 深色底，再以 `ctx.globalAlpha = 0.55` 叠图（等效参考节点 `<img opacity:.55>`），白底变灰、框线与文字更清晰，随后复位 `globalAlpha = 1`。
- 文档：中英文 README 同步更新画板适配、DOM 自绘框、蒙层与缩放说明。
- 测试：`tools/_check_layout_box.py`（172/172）、`tools/_check_layout_box_js.cjs`（161/161）、`tools/_probe_layout_box.cjs` 同步更新；备份 `.backup/layout-box-remove-view-zoom-20261223/index.js`。
- 未提交；8188 未动。

## 布局框全屏编辑按钮（2026-12-23）

用户要求在网格右侧增加 ↙↗ 全屏按钮，点击后像官方边界框控件一样全屏编辑；随后提供官方「边界框」全屏对话框截图，要求对齐其布局与逐框卡片列表。

- `web/qg_layout_box/index.js`：
  - 工具条 `gridBtn` 右侧新增 `fsBtn`（`FULLSCREEN_SVG` 为官方同款 ↙↗ 双向角箭头，`styleIconBtn` 与工具条同色系）；中英文 tooltip 走 `zhPair`。
  - `enterFullscreen()` 创建 `.qg-lb-fs` 全屏层（fixed inset:0，z-index 9500），对齐官方全屏对话框：
    - 顶部工具条：标题「▦ 边界框」+ 网格 / ↶ 撤销 / ↷ 重做 / 🗑 全部清除 / 关闭 ✕（Ctrl+Z / Ctrl+Y）。
    - 左侧画板：把 `canvasWrap` 搬入 `.qg-lb-fs-body` 占满剩余空间，按视口等比居中，`--qg-u` 归 1、`_graphScale()` 归 1；`h-full` 类由 CSS 覆盖，避免工具栏撑高挤掉画板。
    - 右侧栏：每个框一张独立编辑卡（框号 + 删除、对象/文字分段、图上文字、描述、调色板 + 色板浮层、旋转），选中框高亮边框；空画板显示「在画布上拖动以添加区域。」；底部为网格大小分段按钮，与设置面板共用 `gridSize`。
    - 卡片只在框数/类型签名变化时重建，输入时仅更新字段值，避免丢焦点；所有编辑直接写回同一个 `layout` 控件，退出时画板放回原 DOM widget 宿主。
  - 撤销/重做：`_hist` 保存 `boxes` 快照（上限 60），文本输入合并为一步；`_undo` / `_redo` / `_syncHistoryBtns` 与顶部按钮及快捷键联动。DOM 框标签与卡片统一用「对象 / 文字」。
  - 关闭方式：顶部「关闭 ✕」、Esc（捕获阶段截断全局快捷键）、点遮罩空白处、再次点全屏按钮；`destroy()` 先退出全屏并清理覆盖层与监听。
- 文档：中英文 README 同步补充全屏编辑说明（并修正元素契约的旧「主提示词」描述）。
- 测试：`tools/_check_layout_box_js.cjs`（198/198，含顶部工具条、逐框卡片编辑、撤销/重做与快捷键）、`tools/_probe_layout_box.cjs`（8199 真机全通过）；备份 `.backup/layout-box-fullscreen-20261223/index.js`。
- 未提交；8188 未动。

## 布局框深色背景画板框（2026-12-23）

用户提供官方「边界框」节点截图，要求画板区也用这种深色背景框：深色圆角底 + 青灰细边，图片按长边等比居中放在框内，两侧露出深色底。

- `web/qg_layout_box/index.js`：
  - `ensureCss()` 新增 `.qg-lb-stage{box-sizing:border-box;background:#0b0f10;border:1px solid rgba(0,180,170,.22);border-radius:8px}`，`canvasWrap` 挂 `qg-lb-stage`；`.qg-lb-frame` 去掉亮灰边框和浅底，统一 `#0b0f10`。
  - `draw()` 深色底统一 `#0b0f10`（与 stage 同色），55% 叠图蒙暗保持不变。
  - `_frame()` 仍按逻辑画布长边等比适配 stage 可用空间并居中，图片四周（尤其竖图两侧）自然露出深色底。
- 文档：中英文 README 同步更新。
- 测试：`tools/_check_layout_box_js.cjs`（199/199）、`tools/_probe_layout_box.cjs` 增加 stage 深色底/圆角/边框断言；备份 `.backup/layout-box-dark-stage-20261223/index.js`。
- 未提交；8188 未动。

## 布局框移除元素输入、常显宽高输入（2026-12-24）

用户截图红框标出左侧 `元素` 输入，要求移除元素输入、增加宽度高度输入。

- `nodes/qg_layout_box.py`：输入契约收敛为 `background` / `bboxes` / `width` / `height` / `layout`（移除 `elements` 输入）；`execute` 去掉 `elements` 参数与优先级分支，只从 `bboxes` 接收上游框（MultiType 已兼容 0-1000 网格元素，经像素往返容差 ±1）。四个输出不变，仍含 `elements`（0-1000 网格）。
- `web/qg_layout_box/index.js`：`INPUT_LABELS` 删除 `elements`；删除 `setWidgetHidden` / `_syncWidgetVisibility` / `_hasImageSource` 动态显隐逻辑，`width` / `height` 控件常显（有背景图时后端仍以图片真实尺寸为逻辑画布）。
- 文档与汉化：中英文 README 同步更新；`locales/zh/nodeDefs.json` 删除 `elements` 输入并更新描述/tooltip，经 `gen_zh_node_defs.py --apply` 重生成 `web/shared/zh_node_defs.mjs`；汉化插件 `ComfyUI-Global-Translation/zh-CN/Nodes/ComfyUI-QG-tools.json` 的 `QG_LayoutBox` 词条一并从旧契约同步到当前契约。
- 测试：`tools/_check_layout_box.py`（170/170）、`tools/_check_layout_box_js.cjs`（199/199）、`tools/_probe_layout_box.cjs` 同步新契约；`verify_i18n.py` 与 `audit_zh_pack.py` 全过；备份 `.backup/layout-box-remove-elements-input-20261224/`。
- 未提交；8188 未动。

## 布局框宽高输入接线驱动画布（2026-12-24）

用户要求：`width` / `height` 输入接口接线时隐藏对应控件，隐藏后不改变节点高度，只改变画布尺寸。

- 实测 ComfyUI 1.53 前端原生行为：widget 与 input socket 共存，连线到 `width`/`height` 槽会自动把对应 widget 设为 `hidden=true` 且不改变 `node.size`；断线自动恢复。因此不额外写显隐逻辑，也不在接线回调里调用 `_fitNodeHeight()`。
- `web/qg_layout_box/index.js`：
  - 新增 `_dimLink(name)`（兼容 `getInputLink` 与旧 `inputs[i].link`，并捕获 `onNodeCreated` 尚未挂入 graph 时的 `NullGraphError`）、`_linkedDimValue(name)`（从上游数值控件节点即时读尺寸，如 `PrimitiveNode`）、`_syncDimLinks()`（接线签名变化时只 `refresh()` 画布，不碰节点高度）。
  - `_dims()` 在背景图尺寸判定之后，对宽高分别取「接线即时上游值 > 接线时的后端执行回执 `note.size` > 自身控件值」，未接线维度互不干扰；背景图尺寸仍优先，与后端 `picture.width/height` 覆盖一致。
  - `onConnectionsChange` / `onConfigure` / `onExecuted` 同步调用 `_syncDimLinks()`。
- 文档：中英文 README 同步更新。
- 测试：`tools/_check_layout_box_js.cjs`（209/209，新增 10 项接线断言）、`tools/_probe_layout_box.cjs`（8199 真机 3 项接线断言全过：单路 768×1024、双路 768×640、断线回落，节点高度始终 645）；备份 `.backup/layout-box-linked-dims-20261224/index.js`。
- 未提交；8188 未动。

## 布局框左侧独立宽高输入口与控件隐藏（2026-12-24）

用户要求：像参考布局框一样，左侧除「背景图」「参考框」外再增加「宽度」「高度」两个独立输入口；不要改节点内「画布宽 / 画布高」控件对应的输入槽；只要有背景图输入或宽高输入接线，就隐藏这两个控件，隐藏后不改变节点高度、只改变画布。

- `web/qg_layout_box/index.js`：
  - 新增 `SLOT_LABELS`（`width` → Width/宽度，`height` → Height/高度）；`localizeNames` 中 slot 优先用 `SLOT_LABELS`，widget 仍用 `INPUT_LABELS`（画布宽/画布高），于是左侧输入口与节点内控件显示名互不干扰。
  - `_liftDimSlots()` 解除 `width` / `height` 两个 input slot 的 `slot.widget` 绑定（同时清 `_widget` / `pos`），使它们由「控件兼输入槽」提升为左侧独立圆点，与背景图/参考框并列；`node.widgets` 中的同名控件原样保留。在 `onNodeCreated` / `onConnectionsChange` / `onConfigure` / `onDrawForeground` 调用以防前端重建绑定。
  - `_syncDimWidgets()` 在「有背景图输入（连线、实时图片或执行回执 picture）」或「宽度/高度任一输入接线」时，同时隐藏「画布宽 / 画布高」两个控件；全断开时恢复。只在显隐状态变化时写 `hidden` 与 `options.hidden` 并触发画布重绘，绝不调用 `_fitNodeHeight()`，节点高度保持不变。
  - `_syncDimLinks()` 纳入 `background` 连线签名，调用 `_syncDimWidgets()` 后仅 `refresh()` 重算画布；`_syncLiveBg()` / `_syncNote()` 同步调用 `_syncDimWidgets()`。
  - `_dims()` 继续使用「背景图尺寸 > 接线即时上游值/执行回执 > 控件值」优先级，宽高两路独立判断。
- 汉化：`locales/zh/nodeDefs.json` 与 `web/shared/zh_node_defs.mjs`、汉化插件 `ComfyUI-QG-tools.json` 的 `inputs.width/height` 改为「宽度/高度」，`widgets.width/height` 保持「画布宽/画布高」。
- 文档：中英文 README 同步更新；后端契约注释同步。
- 测试：`tools/_check_layout_box_js.cjs`（210/210）、`tools/_check_layout_box.py`（170/170）、`tools/_probe_layout_box.cjs`（8199 真机全过：左侧 4 个独立输入口、接背景图与接宽度均隐藏两个控件且节点高度 645 不变、断线恢复）；备份 `.backup/layout-box-visible-dim-slots-20261224/`。
- 未提交；8188 未动。

## 画布上方 W/H 输入条与宽高范围提示（2026-12-24）

用户反馈：输入宽高时看不到范围，参考布局框在画布上方有「画布 W × H」数值输入条。

- `web/qg_layout_box/index.js`：新增 `qg_board_sizebar` DOM widget（高度 `SIZEBAR_H=30`，位于 canvas 之前），渲染「画布 W [input] × H [input]」；两个 `input[type=number]` 带 `min=64 / max=16384 / step=16`（与后端 `DIM_MIN/DIM_MAX/DIM_STEP` 一致），悬停 title 写明范围；⚙ 设置面板增加一行范围说明。
- `_buildSizeBar()` / `_setDimWidget()` / `_syncSizeBar()`：输入条改值夹取后写回同名 `width`/`height` 控件并触发其 callback；在 `refresh()` 中同步显示当前生效尺寸，有背景图或宽高接线时对应维度只读并显示来源，避免与接线值冲突。
- 高度核算：`_fitNodeHeight()` 与 `_stageSize()` fallback 额外扣除 `SIZEBAR_H`；`_controlsHeight()` 保持 83，节点尺寸 430×645 不变。底部说明仍恒定单行。
- 后端 `nodes/qg_layout_box.py`：`width`/`height` 的 tooltip 补上 `(64-16384, step 16)`。
- 测试：`tools/_check_layout_box.py`（172/172）、`tools/_check_layout_box_js.cjs`（216/216，含范围、写回、夹取、接线只读断言）、8199 真机探针（顶部输入条顺序/高度/范围/编辑联动全过，节点 430×645 不变，截图 `tmp/sizebar_node.png`）；备份 `.backup/layout-box-sizebar-20261224/`。
- 未提交；8188 未动。

## 画布本体突出显示与默认开网格（2026-12-24）

用户截图对比参考布局框，要求画布区域也突出显示。

- `web/qg_layout_box/index.js`：
  - `.qg-lb-stage` 边框提亮至 `rgba(0,180,170,.38)`；`.qg-lb-frame` 增加 `outline:1px solid rgba(0,180,170,.55);outline-offset:-1px` 与外阴影（不占布局、不影响 canvas 坐标），让画布本体从两侧深色边带中清晰分层。
  - 网格点由 `rgba(205,225,225,.32)` / 1.4px 提至 `rgba(205,225,225,.5)` / 1.6px。
  - 新增 `defaultGridOn(board)`：空白画布默认开启网格点阵、接入背景图时默认关闭；用户手动切换后以 `properties.qg_grid` 为准。
  - 保留深色底 `#0b0f10` 与背景图 55% 蒙暗逻辑。
- 测试：`tools/_check_layout_box.py`（173/173）、`tools/_check_layout_box_js.cjs`（217/217）、8199 真机截图确认画布亮边与点阵；备份 `.backup/layout-box-canvas-highlight-20261224/index.js`。
- 未提交；8188 未动。

## 画布灰底边界、移除原生宽高控件槽、自绘 W/H 条对齐参考（2026-12-24）

用户连续反馈「边界还是分辨不出来」「参考节点有明显能看出来的灰色」「移除原生的宽高输入槽」「把自绘的宽高那一行高度加高一点」「这个分割加大一点」「自绘的宽高对齐这个，然后画布改成画布尺寸」。

- `web/qg_layout_box/index.js`：
  - 画布本体底色改为 `#161c1d`（比 stage `#0b0f10` 亮一档），边框 `box-shadow:0 0 0 1px #2e3a3c`；stage 边框回到 `rgba(0,180,170,.22)`；`draw()` 底色同步 `#161c1d`，背景图仍 55% 蒙暗。画布轮廓与外围深色边带清晰分层。
  - 原生 `width`/`height` widget 常隐藏（`hideWidget`，仅保留 widget 对象存值供 `graphToPrompt` 序列化），左侧独立「宽度/高度」输入口与画布上方 W/H 输入条成为唯一宽高入口；`_syncDimWidgets()` 不再按接线显隐，节点高度恒定 430×645。
  - 自绘 W/H 输入条对齐参考显示条：`SIZEBAR_H=38`、`SIZEBAR_GAP=8`（输入条与画布之间 8px 分割），左标签改为「画布尺寸」（英文 `Canvas size`），左侧留白 + 右侧 70% 的 `W [灰底居中数字框] × H [灰底居中数字框]`；输入框 `#2d3134` 底、`#3a3f42` 边、高 28px、字号 12px 居中。
  - `_fitNodeHeight()` 与 `_stageSize()` fallback 扣除 `SIZEBAR_H + SIZEBAR_GAP`。
- 测试：`tools/_check_layout_box.py`（174/174）、`tools/_check_layout_box_js.cjs`（217/217）、8199 真机探针（输入条高 38px、分割 8px、标签「画布尺寸」、原生宽高控件 `hidden:true`、独立圆点保留、改值联动、节点 430×645、pageerrors 0，截图 `tmp/sizebar_node.png`）；全量静态与合规校验全过。
- 备份：`.backup/layout-box-canvas-border-20261224/`、`.backup/layout-box-remove-native-dim-widgets-20261224/`、`.backup/layout-box-sizebar-height-20261224/`、`.backup/layout-box-sizebar-gap-20261224/`。
- 未提交；8188 未动。

## 输入框贴合加减箭头高度与底部两行下移（2026-12-24）

用户反馈「输入框缩小到比加减箭头大一点」（后澄清是调高度、不是宽度）、「上面的箭头被隐藏了一部分」「这两行整体往下移，尽量给上面控件腾空间」。

- `web/qg_layout_box/index.js`：
  - W/H 输入框宽度恢复自适应（`flex:1 1 0`，W/H 组占 70%）；高度调至 22px、圆角 4px、字号 11px。实测 18px 会裁掉原生 spinner 上箭头，22px 上下两个三角均完整显示且紧贴箭头（悬停验证截图 `tmp/sizebar_closeup.png`）。
  - 底部控件区 `_controlsHeight()` 由 83 收紧至 72（`CONTROL_H - ... - 11`，下限 72），`this.controls` 加 `justify-content:flex-end` 贴底；两行整体下移 11px，画布向下扩展 11px，节点仍 430×645。注意不能降到 56，否则 LiteGraph 实际只给 controls 36px 导致内容溢出。
- 测试：`tools/_check_layout_box.py`（174/174）、`tools/_check_layout_box_js.cjs`（217/217）、8199 真机（悬停箭头完整、布局 38px/8px/72px、无报错）；备份 `.backup/layout-box-sizebar-compact-input-20261224/`、`.backup/layout-box-footer-lower-20261224/`。
- 未提交；8188 未动。

## 自绘 W/H 加减箭头替代原生 spinner（2026-12-24）

用户反馈刷新后上箭头仍被隐藏一部分。对照复现确认：这是 Chromium 原生 `<input type=number>` spinner 在紧凑高度下的固有渲染缺陷——上箭头尖顶被裁成梯形，实测 18/20/22/24/26/28/30/32px 及 DPR 1/1.25/1.5 下均如此，单纯增高输入框无法兼顾「紧凑 + 箭头完整」。此前 22px 判定「完整」属误判。

- `web/qg_layout_box/index.js`：
  - `ensureCss()` 注入 `-webkit-appearance:none` 隐藏原生 inner/outer spin button，新增 `.qg-lb-sizebar-inp` 相对定位容器与 `.qg-lb-spin` 自绘上下箭头（两个 CSS 三角，默认 `#b8c2c4`、hover 按钮 `#454b4f` + 三角 `#eef2f3`）；输入框仍 22px，箭头组 20px（上下各多 1px）。
  - 按钮支持单击与长按连续步进（`±DIM_STEP`，`pointerdown` 起 `setInterval(120ms)`，`pointerleave`/`pointercancel`/window `pointerup` 停止），同步触发 `change` 写回控件、刷新画布；`_syncSizeBar()` 在只读时同步禁用按钮。
- 测试：`tools/_check_layout_box.py`（175/175）、`tools/_check_layout_box_js.cjs`（219/219，含只读禁用、点击 +16 联动）、8199 真机悬停放大特写确认两个完整三角、点击 640→656 联动正常、pageerrors 0（`tmp/spinner_custom_zoom.png`）；全量静态与合规校验全过。备份 `.backup/layout-box-custom-spinner-20261224/`。
- 未提交；8188 未动。

## 画板向下补偿 LiteGraph widget 间隙（2026-12-24）

用户红框标出画布底边与底部工具行之间约 18px 空隙，要求「画布再往下扩一点」。

- 根因：LiteGraph 在 `qg_board_canvas` 与 `qg_board_controls` 两个 DOM widget 之间固定保留约 18px 间隔；收紧 `_controlsHeight()` 只会缩小控件区自身高度、让两行贴底上移，不会让画布增高。
- `web/qg_layout_box/index.js`：新增 `Board.prototype._expandStage()`，在 `refresh()` 开头测量 `controls.top - canvasWrap.bottom` 的间隙并累加到 `this._stageGapComp`，把 `canvasWrap.style.height` 设为 `calc(100% + <comp>px)`；补偿过度时自动回退，上限 60px。底部两行位置与节点 430×645 均不变。
- 测试：`tools/_check_layout_box.py`（176/176）、`tools/_check_layout_box_js.cjs`（219/219）、8199 真机（画布 238–679 高 441、控件区 679–731 无缝贴合、工具行 683–707、说明行 712–727、pageerrors 0，截图 `tmp/sizebar_node.png`）；全量静态与合规校验全过。备份 `.backup/layout-box-stage-expand-20261224/`。
- 未提交；8188 未动。

## 冗余代码与缺陷审计修复（2026-12-24）

- 真机复现三处缺陷并修复：
  1. `_editorMeasured` 在打开编辑弹窗后被设为 157，`_controlsHeight()` 从 72 跳到 115；一旦 LiteGraph 重排（如全屏切换），画布底边与工具行之间出现 47px 空隙。改为固定 `CONTROLS_H = 72`，删除 `_editorMeasured` / `EDITOR_FALLBACK_H` / `CONTROL_H` 伪扣减逻辑，弹窗开关不再改变节点布局。
  2. `_hit()` 只检测框顶上方旋钮，而 `_paintDomBoxes()` 在框靠近画布顶部时把旋钮移到框下方（`knob-below`）或框内（`knob-in`），导致可见旋钮无法拖动、不可见位置反而误命中。改为按同一条件计算 `knobY`。
  3. `_expandStage()` 全屏时误用节点内控件位置计算补偿，且未换算主画布图缩放。改为全屏直接返回、进入/退出全屏时重置补偿，并把屏幕像素 gap 除以 `_graphZoom()`。
- 清理死代码：删除未调用的 `showWidget` / `writeWidget` / `_wrapText`；修正 `nodes/qg_layout_box.py` 中「宽高控件按接线隐藏」的过时文档说明（现为常隐藏）。
- 测试：`tools/_check_layout_box.py`（178/178）、`tools/_check_layout_box_js.cjs`（220/220，新增 `knob-below` 命中断言）、8199 真机全场景（弹窗开关/全屏切换/顶部框旋钮均正常，画布 238–679 与控件区 679–731 恒定，pageerrors 0）、全量静态与合规校验全过。备份 `.backup/layout-box-audit-fix-20261224/`。
- 未提交；8188 未动。

## 清理布局框无生产调用的提示词死代码（2026-12-24）

移除提示词输出与 `elements` 输入后，后端仍留有一批无生产调用的旧算法与提示词拼装代码；用户确认清理。

- `nodes/qg_layout_box_core/layout_core.py`：删除 `elements_from_input`、`regions_from_elements`、`_grid_bbox_value`、placement 文字节（`_percent_box` / `placement_words` / `placement_prompt`）与 H3 提示词节（`_SHARE_BANDS` / `share_words` / `across_words` / `high_or_low` / `size_words` / `h3_prompt` 等共 15 个函数），`prompt_elements` 简化为直接用 `_grid_box`；同步更新模块 docstring（六项产物 → 四项）与 `__all__`。净减约 250 行。
- `nodes/qg_layout_box_core/model_formats.py`：该文件是 `h3_prompt` / `placement_prompt` 的唯一调用方，且自身已无生产调用（2026-12-23 记录即注明「不再被节点使用」）；一并删除以免留下引用已删函数的坏模块，并同步 `__init__.py` 模块说明。`boxes.py` 保留（契约测试仍用其 `build_elements` 与官方输出对照）。
- `tools/_check_layout_box.py`：删除 7 项仅针对已删函数的断言；保留 `bboxes` 接收元素 → 官方元素的兼容测试与全部其余断言。
- 测试：`tools/_check_layout_box.py`（171/171）、`tools/_check_layout_box_js.cjs`（220/220）、`js_check` 101/0、全量静态与合规校验全过。备份 `.backup/layout-core-deadcode-20261224/`（工作区）。
- 未提交；8188 未动。

## 发版 v0.11.1（2026-12-24，107 节点）

- 汇总 12-24 全部改动：布局框画板视觉与宽高输入收口、滚轮转发主画布、高缩放删除图标补偿、死代码清理与官方中文语言包同步。
- 版本号 0.11.0 → 0.11.1（7 处文本 / 5 文件）；因改动 `web/shared/combo_zh.mjs` 与 `web/shared/zh_node_defs.mjs`，模块串全站 bump `202612221745` → `202612241340`（253 处）。
- 基线 `reports/qg_object_info.v3-baseline.json` 精确更新 `QG_LayoutBox` 条目以匹配 v0.11.0 契约变更，其余 106 节点不变；`verify_v3_contract.py` 107/107 一致。
- 门禁全绿：`_check_layout_box.py` 171/171、`_check_layout_box_js.cjs` 220/220、`js_check.py` 101/0、三 `--check`、`_check_lora_shared` 32/32、`_check_zh_node_defs`、`verify_i18n` / `verify_bilingual` / `verify_display_names` / `verify_categories` / `verify_origin` / `_check_declarations` / `_check_note` / `_check_load_image` / `_check_obp_upstream_crop` / `_check_load_image_drag` / `scan_violations` / `scan_frontend_zh`；`git diff --check` 干净。
- 发布说明 `dist/release-notes-v0.11.1.md`；zip `dist/ComfyUI-QG-tools-v0.11.1.zip`。

## 新增 QG_TiledSquareUpscale 方形切块超分（2026-12-25，108 节点）

用户要求新增固定边长正方形切块节点；参考 ItsGemTools（MIT）「Tiled Square Upscale」的功能形态与 2048 训练切片口径，代码自行实现、零行复制。

- `nodes/qg_tiled_square_upscale.py`：V3 `io.ComfyNode`。`tile_size` 默认 2048、范围 512–2048（step 32），所有 tile 恒为 S×S 正方形；起点沿每轴等距均分、首尾贴边、实际重叠不小于请求值（上限 `side/2`）；成图按输入长宽比等比取整（`_aspect_size`），无 `multiple=32` 下的 ~1% 比例漂移；最多 144 块，超限报错。输出 6 路沿用 `QG_TILE_STITCHER`（`version=2`, `square=True`），可直接接现有 `QG_TiledUpscaleStitch` 拼回，老节点行为不变。
- 登记：`tools/add_node.py --spec tools/add_node.tiled_square_upscale.json --apply` 一次改完 14 处声明并生成 NODE-ORIGINS / THIRD-PARTY-NOTICES / zh_node_defs；同步 README_EN.md；模块串 `202612241340 → 202612250020`（253 处）；`reports/qg_object_info.v3-baseline.json` 精确追加新节点条目（108 节点），`verify_v3_contract.py` 108/108 一致。
- 修复 `tools/add_node.py` 来源说明正则以兼容当前 README 的「0 个搬运」措辞；把 `_check_output_tooltips.py` 门槛从 106 同步为 107（登记后自动 +1 到 108）。
- 测试：`tools/_check_tiled_square_upscale.py`（1470 项几何/契约/边界/拼回链路）收进 `regress.py:CHECKS`；SIZES 实测 `computeSize 210x254`，与登记 `h=254` 一致。
- 未提交；8188 未动。

## 修正尺寸表登记不足与 README 计数漏改（2026-12-25，108 节点）

全量实测 `web/shared/node_width.mjs` 的 `h` 与真机 `computeSize()`（本包 108 节点逐项），发现 9 个非自管理节点的登记表滞后，会因 `pinNodeSize` 在 `onNodeCreated` 写入 `node.size[1]` 而裁掉底部输出槽：

- `QG_TiledUpscale` 254→278、`QG_ColorCorrect` 178→322、`QG_ForLoopStart` 118→290、`QG_ForLoopEnd` 98→182、`QG_KandinskyUpscale` 300→370、`QG_MaskRefine` 270→342、`QG_StitchInpaint` 140→198、`QG_ImageMergeMask` 170→194、`QG_MaskColorize` 162→170；`minH` 同步回填，过时的注释一并更正。
- 顶部字段说明修正：`h` 并非「只作数据和展示用」，通用钉宽管线确实会写 `size[1]`，写小会裁槽。
- 另 2 项 `QG_LoraLoader`（430x202 vs cs 320x210）与 `QG_TripleLoader`（430x210 vs cs 210x218）为 `own: true` 自管理高度的探针假红，真机截图确认两节点底部输出槽完整，未改动。
- 修复 README 计数漏改：`README.md:16`「107 个节点覆盖」→108；`README_EN.md` 来源说明「Of the 107 nodes…107 are original…61 were inspired」→108/108/62。同步给 `tools/add_node.py` 补上这两处规则，避免后续新增节点再漏。
- 模块版本串 `202612250020 → 202612250045`（253 处）；全量 26 项门禁逐项单跑全绿，`_probe_sizes_vs_table.cjs` 本包 106/108 PASS（余 2 项即上述 own 假红），`git diff --check` 干净。备份 `.backup/sizes-h-fix-20261225/`（工作区）。

未提交；8188 未动。

## QG_TiledUpscaleStitch 四项增强（2026-12-25，108 节点）

对标 ItsGemTools「Tiled Upscale Stitch」的四项能力，按用户确认补齐；全部自研实现、零行复制，默认参数保持原有 AusBoss 兼容路径逐位一致。

- `nodes/_qg_tile_stitch_enhance.py`（新增）：高通去低频 + Hann 窗 + 普通相位相关 + 抛物线亚像素插值，用归位前后归一化相关性核实（《0.45 或增益 <0.05 即跳过》），返回 `(dx, dy, contrast, corr)`；`apply_shift`、`fix_edge_band`（只回退明显偏暗的外缘）、`ramp_edge`（窄带独占，band=0 退化为 `_ramp`）、`tone_match`（共享带逐通道 gain+bias 限幅拉齐）。
- `nodes/_qg_tile_image_helpers.py`：`_join` 扩展 `align_mode / max_align_shift / blend_band / diagnostics`。行优先处理，维护 `raw_total/coverage`；translation 模式仅在已拼入的共享区做掩膜配准，超限与低置信写入诊断；增强路径（`align_mode='translation'` 或 `blend_band>0`）启用边缘修复（`fix_edge_band`，最多 6 px，只改明显偏暗外缘），`blend_band>0` 再用窄带权重与色调拉齐；默认路径与旧公式逐位一致。
- `nodes/qg_tiled_upscale_stitch.py`：保留 `align` 布尔（旧工作流兼容，ECC），新增 `align_mode`（off/translation，默认 off）、`max_align_shift`（默认 64）、`blend_band`（默认 0）与 `diagnostics` STRING 输出；`is_input_list` 下所有标量统一解包，多图诊断带 `--- Picture N ---` 分隔。
- 同步：`node_width.mjs` 实测 `h 126→198`；`locales/zh/nodeDefs.json` + 生成 `zh_node_defs.mjs`（含修 color_match tooltip「三种」→「四种」）；README 中英同步；模块串 `202612250045 → 202612250110`（253 处）；`reports/qg_object_info.v3-baseline.json` 精确替换本节点条目，其余 107 节点不变。
- 测试：`tools/_check_tiled_stitch_enhanced.py`（41 项）收进 `regress.py:CHECKS`；更新历史门禁 `_check_tiled_stitch_v3_offline.py` 以兼容新增输出（其 V1 备份目录已缺失，属于既有历史遗留）。备份 `.backup/stitch-enhance-20261225/`。

未提交；8188 未动。

## 切块超分与拼回代码审查修复（2026-12-25）

- 修复 `ramp_edge` 窄带权重错位（严重）：原实现把先写块的 fall 渐变放在共享区开头、后写块的 rise 渐变放在共享区末尾，两者在共享区不重叠，中间出现权重全 0 的黑带（实测 band=8 时共享区像素跌至 0.000）。改为两侧渐变都落在共享区靠前侧、逐点互补和恒为 1；3x3 网格二维权重和实测恒为 1.0000。
- 修复 `_side_length` 倍数吸附：`max(SIDE_MIN, wanted)` 在 `multiple` 非 512 约数时会返回非倍数边长（如 multiple=100 → 512）。改为 `min(cap, max(ceil(SIDE_MIN/step)*step, wanted))`，并把 step 夹在 2048 内。
- 修正 overlap 文案：代码把实际重叠封顶在边长一半（`min(overlap, side//2)`），而英文/中文 tooltip 与 README 只写「可能更大」。同步校正中英 tooltip、README 中英与 `plan_square_tiles` 注释；模块串 `202612250110 → 202612250130`（253 处）。
- 测试：`_check_tiled_stitch_enhanced.py` 把错误的错位互补断言改为按共享区真实对齐（`fall[72:96] + rise[0:24]`），新增窄带拼回无黑带集成断言（47/47）；`_check_tiled_square_upscale.py` multiple 覆盖扩至 6 档并加 `_side_length` 吸附断言（2911/2911）。备份 `.backup/stitch-bugfix-20261225/`。

未提交；8188 未动。

## 发版 v0.11.2（2026-12-26，110 节点）

- 新增 3 个原创节点：`QG_TiledSquareUpscale`（切块(分辨率)）、`QG_TileMerge`（切块拼回(高级)）、`QG_TileSeamMetrics`（接缝评估）；`QG_TiledUpscaleStitch` 新增 `align_mode/max_align_shift/blend_band/diagnostics`。节点总数 107→110，全部原创，node_id 不变。
- 中文显示名统一：`QG_TiledUpscale`→切块(像素)、`QG_TiledSquareUpscale`→切块(分辨率)、`QG_TiledUpscaleStitch`→切块拼回、`QG_TileMerge`→切块拼回(高级)；旧名保留为搜索别名，英文 display_name 未改。
- 拼回算法审查修复：`_narrow_band` 渐变方向、`shared_bbox` 细长共享带配准、`_grey_window` 逐轴缩放与加窗前细节 std 判据、多帧逐帧参考与裁块后除、极小画布 seam_metrics 空切片 NaN、Tensor 型 `stitcher.tiles` 布尔歧义、`blend_band`+`multi_band` 提示；合并重复相位相关实现，移除死函数 `official_grid_plan`。
- 同步：模块串 `202612251055 → 202612252314`（253 处）；`sync_translation_pack --apply` 重导汉化包；V3 基线更新 4 个改名节点别名（110 节点契约一致）。
- 发版说明 `dist/release-notes-v0.11.2.md`；zip `dist/ComfyUI-QG-tools-v0.11.2.zip`（3.0 MB，286 条目）。8188 主实例未动。


## Kandinsky SR2 整图超分（不分块，2026-12-30，自写）

`QG_KandinskyWholeUpscale`（`nodes/qg_kandinsky.py` + `nodes/qg_kandinsky_sr2/engine.py:upscale_whole`）把整张图一次性送进模型，不做切块 / 羽化 / 拼接。数学口径与分块版 `QG_KandinskyUpscale` 完全同源（同一 `resolve_timestep`、`_fast_encode`、`net.forward`、`_fast_decode`、`residual_sharpen`、`color_align`、`CASCADE_PLANS`），单块情形与分块版逐像素相同。

- **尺寸对齐**：1/2/4 倍输出为精确整数倍（`whole_target_size`）；送模型前把长宽向上补齐到 16 的倍数（VAE 8× 下采样 × DiT 2×2 patch → latent 偶数边长），右侧 / 下侧 `replicate` 填充（`whole_pad_size`），解码后裁回目标尺寸。
- **一次前向**：`_denoise_whole` 用 `net.rope_for(lat_h, lat_w, device)` 按实际 latent 尺寸构造 RoPE，`net.row_of(timestep)` 取预烘焙调制行，单次 `net.forward` 后做向量流校正 `latent - timestep * pred`。RoPE 与调制表都不依赖 1024，所以输出可以超过 1024，只受显存限制。
- **解码**：`_decode_whole` 走 `_fast_decode`（`fast` / `bf16`）或标准 `vae.decode`（`stock`），`resolve_whole_decode_mode` 负责把 7 个名字（含旧分块 blend 名）收敛到三档；非 CUDA 环境回落标准路径。
- **级联**：8/16 倍沿用 `_cascade_stage_plan`（与分块版共用的阶段反推，长边上限 12288），每段调 `_upscale_whole_single`，`refine_creativity` 只覆盖第二段；1 倍时保留 `residual_sharpen` / `color_align`；RGBA 的 alpha 单独 bilinear 放大并拼回。
- **显存**：OOM 统一转 `RuntimeError`，报错文案指向带分块的「Kandinsky SR2 超分」节点，不静默回退切块。
- **对照**：真机 4GB 卡 4x 256→1024 成功（101 s / 峰值 3406 MB），同图与分块版（实际只生成 1 块）内存中逐像素一致（maxdiff 0）。测试见 `tools/_check_qg_kandinsky_whole_upscale.py`（离线 85 项）与 `tools/_probe_kandinsky_whole_e2e.py`（真机 GPU）。

## 导出图像列表（is_input_list 整表一次保存，2026-12-30，自写）

`QG_ExportImageList`（`nodes/qg_export_image_list.py`）是 `QG_ExportImage` 的 `is_input_list` 版：一次调用收到整列图像与文件名列表，整表按原名落盘。

- **输入形态**：`images`（list，顶层项可为 `[1,H,W,C]` 或带批 `[B,H,W,C]`，4D 按批拆帧）、`names`（可选 forceInput，`STRING`，从 `QG_LoadImageList.names` 直连）；标量控件（`format/quality/subsampling/alpha_mode/naming/filename_prefix/save_path`）收到单元素 list，`_one` 拆包。
- **名字对齐**（`_assign_names`）：`len(names) == 总帧数` → 逐帧对应；`len(names) == 顶层项数` → 同一项拆出的多帧共用一个名字；都对不上 → 全部回退编号命名并在 `ui.text` 追加提示 `names input has N entries for M images`。`names` 未接 / 全空 → 编号命名不提示。
- **命名**：`naming` 四模式 `keep`（默认，原名）/ `prefix`（`{prefix}_{原名}`）/ `suffix`（`{原名}_{prefix}`）/ `number`（`prefix_00001_` 计数）；文件名清理、独占占位 `_claim_named`（同名 `_001`）、`_next_counter`、`%INDEX%`/`%BATCH%` 模板全部复用 `qg_export_image` 的内部函数；空名 / 点号名（`_clean_name` 后为空）回退编号。
- **目录与预览**：`_resolve_directory` 同源（错误文案改成 `Export Image List:`）；`inside_output` 走 `{"type":"output"}`，自定义目录在 temp 里另存缩略图（`QG_export_list_` 前缀）；`is_output_node=True`，`fingerprint_inputs` 返回 `time.time()` 保证每次都写盘。
- **输出**：`images`（`is_output_list=True`，直通列表，每项 `[1,H,W,C]`）与 `files`（`is_output_list=True`，落盘绝对路径）。`ui` 回执与 `QG_ExportImage` 同构：`{"images": previews, "text": [paths...]}`。
- **注册**：`_qg_combo_legacy.py` 新增 `QG_ExportImageList`（`subsampling`/`alpha_mode`/`naming` 中文；`format` 加进 `verify_combo_coverage.py:EXEMPT` 与 `_qg_audit_common.py:NO_TRANSLATE`）；`gen_combo_zh.py --apply`（60 节点 / 432 条）；`add_node.py --spec tools/add_node.export_image_list.json --apply`（122→123，原创 123，14 文件）；SIZES 实测 `computeSize=210x222` 回填 `320/260/222/222`；快照 123；V3 基线重建 123（备份 `backup/qg_object_info.v3-baseline.pre-20261230-exportlist.json`）；`?v=202612301645`（300 处）。
- **测试**：`tools/_check_export_image_list.py` 离线 63/63；`tools/_check_export_image_list_live.py` 真机 32/32（/prompt：原名整表一次写出 4 张、同名 `_001`、prefix/number、names 数量不匹配回退+提示、未接 names 编号）；均登记 `regress.py`（CHECKS / SERVER_NEEDED+真机块）。截图 `reports/qg_export_image_list_node_zh.png`。

## 导出图像列表卡片化（2026-12-30，自写）

用户「这个能做成卡片样式吗？」→ `QG_ExportImageList` 从标准控件改成 `web/shared/widget_card.mjs` 的 7 行卡片。

- 前端 `web/export_image_list/index.js`（新）：`rows` = 格式（segment JPEG/PNG/WEBP）、质量（scrub 1–100；`mute` 当 format=PNG）、色度（segment 4:4:4/4:2:2/4:2:0，完整中文挂 title；`mute` 当 format≠JPEG）、透明（segment 白底/黑底/保留，title 取 combo_zh）、命名（segment 保持/前缀/后缀/编号）、前缀（text）、保存到（text + 「选择文件夹」按钮）。`mount` 同 load_image_list（按 `sizeFor().w` 补宽），挂 `onNodeCreated`/`onAdded`，`window.__qgExportImageList`。
- 保存路径按钮：复用 `web/shared/folder_browse.mjs`；`save_path` 是绝对路径（`/^(?:[A-Za-z]:[\\/]|\/)/`）时弹窗从该目录起步，留空 / 相对子目录 / 带模板 → 默认目录；选中写回 `commitWidgetValue`。
- 隐藏不删：7 个控件仍是唯一真相源，`widgets_values` 顺序不变（7 项）；切换格式时用不上的行 `mute`（行保留、变暗停用，卡片高度恒 228）。
- 尺寸：`node_width.mjs` `QG_ExportImageList: { w: 320, minW: 260, h: 342, minH: 342, own: true }`；卡片 228 + 外壳 114 = 342（Vue 下 computeSize=260x302，槽 11 / 控件 8）；`?v=202612301730`（305 处）。
- 测试：`tools/_probe_export_list_card.cjs` 54/54（中文 7 行/默认选中/序列化、PNG/WEBP 切换 mute、命名分段、前缀文本、弹窗写回与绝对路径起步/相对走默认目录/Esc、graphToPrompt、英文、经典模式、执行后卡片不被撑坏）；登记 regress.py（SERVER_NEEDED + 真机块）。
- 截图 `reports/qg_export_image_list_card_zh.png`（加载图像列表 → 导出图像列表中文卡片）。
- 注意：执行一次（/prompt EmptyImage → ExportImageList）后经典与 Vue 都不挂 `$$canvas-image-preview`（is_input_list 两路列表输出本就不挂），卡片维持 7 行；新建节点按 `SIZES` 为 320x342。

## 2026-12-30 复查修复：目录弹窗初始起点不存在时回退默认目录（自写）

`web/shared/folder_browse.mjs`：`load(path, retryDefault)` 现在返回 `"ok" | "fail" | "stale"`。初始加载（`load(start, true)`）失败时（例如「保存到」填了尚未创建的绝对路径）自动 `await load("")` 退回默认目录，盘符 chips、子目录列表与「选择此文件夹」保持可用，错误文案以 `.qgtools-fb-note` 钉在列表顶部；`stale` 防止回退结果覆盖用户随后发出的新加载。其它调用不传 `retryDefault`，手输路径回车失败仍是单条提示（原行为）。三个使用该弹窗的节点一并生效。`?v=202612301800`。

## 导出图像卡片化（2026-12-30，自写）

用户「这个也改成卡片模式」→ `QG_ExportImage` 从「底部概要行 + 标题栏齿轮面板」改成 `web/shared/widget_card.mjs` 的 6 行卡片（与导出图像列表同一套）。

- 前端 `web/export_image/index.js`（整篇重写，976 行 → 223 行）：`rows` = 格式（segment JPEG/PNG/WEBP）、质量（scrub 1–100；`mute` 当 format=PNG）、色度（segment 4:4:4/4:2:2/4:2:0，`mute` 当 format≠JPEG）、透明（segment 白底/黑底/保留）、前缀（text，占位 ComfyUI）、保存到（text + 「选择文件夹」按钮）。删除概要行 / 齿轮 / 浮动面板 `.qgtools-exp-pop` / Vue 专属 DOM 概要行（`__qgExportSummary` 与标题栏齿轮注入） / `shareBottomRow` 预览协调，以及旧的 `badgeCenter`/`gearIconSvg`/`vue_mode`/`vue_panel_fit` 依赖。
- 保存路径按钮：复用 `folder_browse.mjs`，绝对路径起步、留空 / 相对子目录走默认目录、不存在的绝对路径回退默认目录（同导出图像列表）。
- 保留的兼容逻辑：① `migratePrefix` —— 老存档 `filename_prefix === "QG"` 在 `onConfigure` 里一次性迁到 `"ComfyUI"` 并写 `properties.__qgPrefixMigrated`（已有标记则不再动）；② `normalize` —— JPEG 下 `alpha_mode === "keep-alpha"` 立刻回 `"on-white"`，挂在 format / alpha_mode 的 widget callback 链上（卡片点选与外部改值都兜住；旧面板是禁用该选项，卡片没有单按钮禁用，改为自动回弹）；③ 隐藏不删：6 个原控件仍承载值，`widgets_values` 顺序不变（6 项）。
- `window.__qgExportImage` 改为 `{ version: 2, browse }`（旧的 `summary/open/close/gear/migratePrefix/prefixDefault` 已移除）。
- 尺寸：`node_width.mjs` `QG_ExportImage: { w: 320, minW: 260, h: 311, minH: 311, own: true }`；卡片 197 + 外壳 114 = 311（Vue 下 computeSize=260x271，槽 9 / 控件 7）；`?v=202612301930`（303 处）。
- 执行后预览：经典模式前端执行后自动追加 `$$canvas-image-preview`（y=263，在卡片底 259 下方），卡片保持 197、6 行；Vue 模式不挂该 widget（前端 `surfaces.vueNode:"never"`），卡片同样不变。真机探针要用 `app.queuePrompt` 提交才认领得到输出（裸 `fetch /prompt` 不是前端发起的执行，`executed` 事件认领不到 → 预览不挂、`app.nodeOutputs` 为空）。
- 测试：`tools/_probe_export_card.cjs` 66/66（中文 6 行 / 默认选中 / 序列化、PNG/WEBP 切换 mute、JPEG 下点保留回白底、PNG 选保留后切 JPEG 自动回白底、前缀文本、弹窗写回与绝对路径起步 / 相对走默认目录 / 不存在绝对路径回退+提示 / Esc、老存档前缀迁移四条、graphToPrompt、英文、经典模式、执行后卡片与预览）；登记 regress.py（SERVER_NEEDED + 真机块）。
- 截图 `reports/qg_export_image_card_zh.png`。
- 旧面板 / 齿轮 / 概要行探针（`tools/probe_export_panel.py`、`probe_gear_click.py`、`_check_export_panel_zh.cjs`、`probe_export_preview.py`、`probe_export_row.py`、`probe_export_summary_row.py`、`probe_export_vue.py`、`probe_export_align.py`、`probe_export_resize.py`、`probe_export_defaults.py`、`probe_export_naming.py`、`shot_export_*.py`、`_probe_export_vue_layout.cjs`、`_check_export_vue_layout.py`、`_diag_export_vue_dom.cjs`）依赖旧接口，卡片化后不再适用（均不在 regress.py 中）。

## 导出图像：默认收起 + 设置浮层面板 + 预览细边框（2026-12-30，自写）

用户「底部右侧增加设置按钮，把上面6行收进去，预览图像增加框」，并确认：浮层面板、默认收起、细边框。取代上一节「导出图像卡片化」的常驻 6 行卡片。

- 前端 `web/export_image/index.js` 重写（state version 3）：
  - 6 个原 widget 挂载时 `hideWidget()` 收起（仍在 `node.widgets`、`widgets_values` 6 项顺序不变）；不再有 DOM 卡片 widget，`mountWidgetCard` 不再使用。
  - 齿轮设置按钮（19×19 小方块 + 12px SVG 齿轮，样式与「加载图像」右下角 `.qgtools-load-gear` 同一套；`title` / `aria-label` 为「导出图像设置」/ Export settings；面板开着时加 `.on` 青边高亮）：Vue 模式挂节点外壳 `.lg-node`（外壳打 `data-qg-export="1"`，按钮 `.qgtools-export-settings.qgtools-export-vue`，absolute right 22px / bottom 13px / z-index 6）；经典模式挂 `document.body`（`.qgtools-export-float`，fixed，初始 visibility hidden），由叠在 `app.canvas.onDrawForeground` 上的全局钩子 `syncAllClassicButtons()` 每帧按 `(pos + offset) * scale` 定位并 `transform: scale(scale)`；节点移出视口 / 折叠 / Vue 激活时隐藏。
  - 浮层面板 `.qgtools-export-panel`（挂 body，fixed，z-index 10000，宽 300px，超高可滚）：头部标题 + ×，下面复用 `.qgtools-card-*` 样式的 6 行（`exportRows()`：segment / scrub / text，save_path 带「选择文件夹」button）。写值统一 `setWidget → commitWidgetValue + setDirtyCanvas + refreshPanel + notifyQgChange`（scrub 拖动中不 notify，settle 再 notify）。
  - 关闭：×、再点设置按钮、点面板外（document capture pointerdown，豁免面板 / 按钮 / 文件夹弹窗）、Esc（文件夹弹窗开着时先不关面板）；window resize 重定位。
  - 600ms `sweep()` 按 `vueNodesEnabled()` 挂 / 摘 Vue 或经典按钮；Vue 折叠时摘按钮并清 `data-qg-export`，展开恢复；`onRenderModeSwitch` 先收浮层再 sweep；`onRemoved` → `disposeNode` 清面板与两种按钮。
  - `pinNewNodeWidth()`：新建节点（未 `onConfigure`）宽度被前端异步拨回 270 时补回 `SIZES.w=320`（mount 首进 / onAdded 再次进入 / 一帧 rAF 各钉一次）。
  - Vue 节点高度跟随：`watchVueShell(..., fitNodeToPanelHeight)`；执行后预览出现节点随外壳长高（实测 320×286 ↔ 外壳 316）。
  - 预览细边框：Vue 用 CSS `outline:1px solid rgba(139,163,161,.6); outline-offset:-1px; border-radius:4px` 配 `width/height:auto; max-width/max-height:100%; margin:auto`（按原比例居中、不改变显示大小）；经典包住 `$$canvas-image-preview` 的 `drawWidget`，按 `renderPreview` 口径在图片矩形外扩 1px 画 `roundRect`（r=4）——外扩 1px 是因为前端 `scheduleDeferredImageRender` 的 drawImage 在微任务里跑、会盖住内描边。
  - `window.__qgExportImage = { version: 3, browse, open, close, toggle, panelOpen }`。
- 尺寸：`web/shared/node_width.mjs` `QG_ExportImage: { w: 320, minW: 260, h: 150, minH: 110, own: true }`（经典收起态 computeSize 210×54）；`?v=` bump 到 `202612302100`（309 处）。
- 测试：`tools/_probe_export_card.cjs` 重写，92/92（默认收起 / 齿轮按钮（SVG、title、高亮 .on）/ 面板 6 行与交互 / 文件夹弹窗 / 老存档迁移 / 英文 / 经典 / 执行后预览带框与按钮位置 / 节点删除清理）；`_probe_sizes_vs_table.cjs QG_ExportImage` PASS；`_probe_all_nodes_boot.cjs` 123/123。截图 `reports/qg_export_image_settings_zh.png`（Vue 收起态）、`reports/qg_export_image_settings_panel_zh.png`（面板打开、齿轮高亮）、`reports/qg_export_image_settings_classic_zh.png`（经典模式）。
- 注意：上一节卡片化阶段的断言（6 行常驻节点内、`.qgtools-card` 在节点里、SIZES h=311、`version===2`）已失效，探针同步改为 version 3 / 320×150。

## 导出图像预览框改为「加载图像」同款棋盘格舞台（2026-12-30，自写）

用户发两张对比图问「这个框呢」：加载图像的预览区是棋盘格底 + 1px 圆角边框、图片四周留边；此前导出图像只贴着图片画了一条 outline（贴边、几乎看不出来）。改为同款舞台框，取代上一节「预览细边框」的贴边描边。

- Vue：`ensureCss()` 给 `.lg-node[data-qg-export="1"] .image-preview` 加 `margin:6px 8px 34px; padding:6px; border:1px solid #2a3437; border-radius:6px; background:#0b0f10 repeating-conic-gradient(#151a1c 0 25%,#0b0f10 0 50%) 0 0/16px 16px; overflow:hidden`；保留前端 `min-height:220px`（覆盖成 0 会让图片区塌陷成 45px）；img 去掉 outline、仍按原比例居中，四周露棋盘格边；舞台下方 34px 深色底栏给尺寸文字与齿轮同排。
- 经典：`framePreviewWidget` 重画 —— 先在 `$$canvas-image-preview` 区域上方 `h0 - STAGE_BAR(34)` 自绘 16px 棋盘格（clip 到圆角），再把 `info.width` 减 `2*STAGE_PAD(16)`、临时把 `widget.y += STAGE_PAD` 与 `computedHeight = stageH - 2*STAGE_PAD` 传给原 `drawWidget`（前端 `renderPreview` 按这几个值算图片缩放居中并写尺寸字），finally 还原并画 1px 圆角边框；前端 drawImage 在微任务里跑但落在内缩区域内，不会盖住边框；舞台下 34px 深色底栏让齿轮不压棋盘格。
- `BTN_BOTTOM` 13→8；`?v=` bump `202612302115`（309 处）。
- 测试：`tools/_probe_export_card.cjs` 92/92（新增棋盘格边框 CSS、图片四周留边居中、经典 `__qgExportStage` 标记断言）；截图 `reports/qg_export_image_settings_zh.png`、`qg_export_image_settings_panel_zh.png`、`qg_export_image_settings_classic_zh.png` 全部重拍。

## 导出图像补齐外层浅青卡片框 + 尺寸文字/齿轮归位（2026-12-30，自写）

用户先看「棋盘格外是不是还有一个框」：加载图像是两层框（外层 `.qgtools-load-panel` 浅青 1px 圆角 8 + 暗底留边，内层 `.qgtools-load-stage` 棋盘格 1px 细边）。随后红框圈出导出图像当时的两处问题并说「这两个处理一下」：尺寸字压在棋盘格内底部、齿轮越出外层卡片底边。

- 外层卡片框：Vue 给 `.lg-node[data-qg-export="1"] .lg-node-content` 加 `margin:0 8px 6px; border:1px solid rgba(0,180,170,.22); border-radius:8px; background:rgba(0,0,0,.28); overflow:hidden`（输入槽留框外）；经典在 `canvas.onDrawForeground` 里由 `drawClassicOuterFrames(ctx)` 按预览 widget 坐标画同色 1px 圆角 8 描边（`node.__qgExportOuterFrame` 供探针核对）。同时经典棋盘格舞台左右内缩 `STAGE_MARGIN=8`、外框坐标收进节点内，使外框真正包在舞台之外。
- 尺寸文字归位：Vue 把前端 `.image-preview > div.pt-2`（`512 x 512`）改为 `position:absolute; left:14px; bottom:-28px; text-align:left; color:#9fb8b6`，并把 `.image-preview` 的 `overflow` 改 `visible`，文字落到棋盘格外下方底栏左侧；经典先用棋盘格擦掉前端画在舞台底部的尺寸字（28px 条，图片由微任务稍后绘制不受影响），再在底栏左侧自绘 `${nw} × ${nh}`。
- 齿轮归位：`BTN_RIGHT` 22→14；Vue 因外层 `.bg-node` 还有 12px padding-bottom，单独用 `VUE_BTN_BOTTOM=26`（齿轮完全在外框内、与尺寸字同行）；经典 `CLASSIC_BTN_BOTTOM=8`（底栏就在预览 widget 内）。
- `?v=` bump `202612302200` → `202612302215`（309 处）。
- 测试：`tools/_probe_export_card.cjs` 97/97（新增 Vue 尺寸字底栏左齐 / Vue+经典齿轮完全在外框内 / 经典外框描边断言）；三张 `reports/qg_export_image_settings*_zh.png` 重拍，Vue 与经典目视均与加载图像同款。

## 尺寸表实测回填与全节点审计（2026-12-30，自写）

按任务列表「核对尺寸表与节点实际尺寸 → 全节点静态与运行时审计 → 修复确认的缺陷并复验」做了一轮全量体检。

- 静态审计：`_audit_nodes_spec.py` 123/0、js_check 117/0、`_audit_combo_coverage.py` 3690 项 0 缺口、`_audit_frontend_159.py` PASS、scan_frontend_zh、verify_i18n、verify_combo_coverage、verify_port、`_check_lora_shared` 32、`_check_output_tooltips` 4/4、verify_node_sizes 375 项全过；`audit_all_nodes.py` BUG 0 / RISK 1（存量 `lora_switch_stack` 强度值 `Number.isFinite`，非 id 用途，属误报）。`_audit_full_nodes_20261222.py` 是旧脚本（期望 107 节点，当前 123），[H]/[M]/[L] 为历史存量提示，不作为本轮缺陷。
- 尺寸核对：`_probe_sizes_vs_table.cjs` 全 123 节点发现 4 处 SIZES.h 低于经典 computeSize（会裁底部）：
  - `QG_AlignImage` 184→188（minH 176→184）；
  - `QG_FrequencyDetailRestore` 200→210（minH 200→210）；
  - `QG_KeepDetail` 256→264（minH 256→264）；
  - `QG_TripleLoader` 210→218（minH 210→218，前端 `DEFAULT_HEIGHT` 同源自动跟随）。
  回填 `web/shared/node_width.mjs` 并同步注释；`?v=` bump `202612302215` → `202612302250`（309 处）。
- 运行时审计：`_probe_all_nodes_boot.cjs` 123/123（4 条 console.error / HTTP 4xx 均来自 ArtVenture / crystools / TimeImage 等第三方扩展，非 QG）；`probe_audit_all_nodes.cjs` 38 节点经典/Nodes 2.0 双模式 FAIL 0（回填后 4 节点的原生行高差一并消失）；`_probe_export_card.cjs` 97/97。
- 复验：`_probe_sizes_vs_table.cjs` 123/123 PASS；静态门禁全绿；`regress.py --fast` 无新增失败。

## 导出图像预览面板改为「图像对比」同款常驻黑框（2026-12-30~31，自写）

用户连续三轮反馈「我要的框呢？按这样改」「这个框呢」「舞台外再加一个框，然后节点尺寸默认对齐图像对比节点」「修复一下 / 这里显示名称和格式」。此前版本依赖前端自带 `.image-preview` / `$$canvas-image-preview`，未运行时节点内一片空白、无法出现黑框；改为与「图像对比」同一套自绘 DOM 面板 widget。

- `web/export_image/index.js` 重写（state version 4，713→~740 行）：
  - 新增 `qgtools_export_panel` DOM widget（`.qgtools-export-root` 外层浅青 1px `rgba(0,180,170,.22)` 圆角 8 暗底框，包住纯黑舞台与底栏；`.qgtools-export-stage` 同「图像对比」`background:#000; border:1px solid rgba(0,180,170,.34); border-radius:6px; box-shadow:inset 0 0 0 1px rgba(255,255,255,.025)`；`img object-fit:contain`）与 `fillNodeHeight` + `keepDomWidgetWidthAuto`；`suppressCoreImagePreview(node, () => syncOutputs())` 抑制前端原生预览，两种渲染模式共用同一套 DOM，不再有 Vue 外壳绝对定位按钮 / 经典 body fixed 按钮 / 600ms sweep / canvas 自绘棋盘格。
  - 空态居中「运行一次，载入导出预览」/ Run once to load the export preview；执行后 `showPreview` 清空提示、把 `ui.images[0]` 经 `api.apiURL('/view?' + mediaViewQuery(...))` 填进 `<img>`，底栏左显示 `naturalWidth × naturalHeight`、中间显示落盘文件名 + 格式（取 `ui.text` 最后一行 basename + `format` widget，如 `ComfyUI_00001_.jpg · JPEG`）、右下齿轮（SVG，`.on` 青边高亮）。
  - 6 行设置浮层与写值逻辑沿用 version 3（挂 body fixed，锚点改为底栏齿轮 `getBoundingClientRect()`，点外 / Esc / × / 再点齿轮关；文件夹弹窗开着时 Esc 先关弹窗）。
  - 输出回执：`onExecuted` + `onNodeOutputsUpdated` + 250ms `syncOutputs()` 比对 `app.nodeOutputs` 的图片数组与 `ui.text` 数组引用；仅在 `ui.text` 非空且引用相对创建时基线变化时刷新，避免清空画布后新节点复用旧 id 误显上一次或 LoadImage 的旧输出。`mount` 时记录 `lastOutputImages` / `lastOutputText` 基线。
  - 新建尺寸 `DEFAULT_NODE_SIZE` 与「图像对比」同公式（`responsivePreviewHeight(width,132,520)+12+24+60`），`onNodeCreated` 里 `setSize` 对齐；`SIZES` 改 `{ w:430, minW:220, h:645, minH:220, own:true }`。
- `?v=` bump `202612302250` → `202612310035`（311 处）；测试 `tools/_probe_export_card.cjs` 重写 92/92（含外框样式、空态提示、底栏名称格式、非空态清空提示、旧 id 输出隔离、Vue/经典双模式执行与删节点清理）；截图 `reports/qg_export_image_settings_zh.png`（执行后）、`_empty_zh.png`（空态）、`_panel_zh.png`（浮层）、`_classic_zh.png`（经典）全部重拍。
- 探针环境隔离：8199 上第三方 `pysssss-image-feed` 底部横条会盖住高节点底栏齿轮，探针 `waitReady` 里临时 `display:none`；`runOnce` 节点放左侧避开遮挡。

## QG_ExportImageList 同款预览面板与共享 export_panel（2026-12-31，自写）

用户「这个也按导出图像的样式改」→ 导出图像列表由 7 行卡片改为与导出图像一致的常驻黑色舞台 + 齿轮设置浮层；两节点共用同一套实现。

- `web/shared/export_panel.mjs`：`makeController(config)` 参数化 `nodeClass / widgets / rows / title / emptyText / stateKey / panelWidget / debugName / onConfigure / version`，统一 DOM widget、CSS、浮层定位与关闭、文件夹浏览、输出回执同步、新建尺寸对齐与删除清理；底栏中间统一显示 `落盘文件名 · 格式`，`lastWritten` 兼容单行与多行 `ui.text`。
- 两个 `web/<节点>/index.js` 仅保留行定义与差异钩子：`QG_ExportImage` 保留老存档 `QG`→`ComfyUI` 迁移；`QG_ExportImageList` 保留 7 行（多「命名」行）且无迁移。原 widget 顺序与 `widgets_values` 完全不变，`hideWidget` 收起。
- `node_width.mjs` `QG_ExportImageList: { w:430, minW:220, h:645, minH:220, own:true }`；`?v=202612310100`（311 处）。
- 测试：`_probe_export_list_card.cjs` 89/89、`_probe_export_card.cjs` 92/92；两节点 `_probe_sizes_vs_table.cjs` PASS；`_probe_all_nodes_boot.cjs` 123/123；截图 `reports/qg_export_image_list_settings_zh.png`、`qg_export_image_list_panel_zh.png`。

## QG_FolderQueueNext 逐张队列合入（2026-12-31）

用户确认按加节点规范合入逐张队列开发资料包（参考 Newgolem-gg/ComfyUI-FolderQueue MIT「FolderQueueNext」思路，ORIGINS 标注 reference idea）。节点数 123 → 124。

- `nodes/qg_folder_queue_next.py`：V3 输出节点，`images` forceInput 作完成后触发依赖；复用 `qg_load_image_folder._list_images / _resolve_folder` 保证计数与加载同源；首轮自动计数锁 total、强制 `image_load_cap=1`、`loader_node_id` 自动识别/显式指定/回退提示、`seed_mode=from_index` 与 `seed_targets`、入队 6 元组 + `server.number += 1` + `loop.call_soon_threadsafe`、全程 fail-soft；中文只在 SEARCH_ALIASES。
- 登记：`tools/add_node.folder_queue_next.json` 驱动 `add_node.py --apply`（14 文件 + 3 生成物）；两套下拉豁免 `verify_combo_coverage.py:EXEMPT` 与 `_qg_audit_common.py:NO_TRANSLATE`；`tools/_check_folder_queue_next.py` 17/17 收进 regress；`SIZES { w:300, minW:260, h:240, minH:226 }`（实测 computeSize 210x226）；`?v=202612311023`；两份 object_info 快照刷新到 124。
- 验证：22 项静态门禁全绿；8199 启动探针 124/124、尺寸 PASS；真机端到端 3 张图逐张续排（history 3、落盘 3、start_index 0→1→2、total 锁 3、seed 999→1001→1002、done 3/3）；`regress --fast` 176/78/34（与既有基线一致，无新增失败）。

## 最近修改缺陷修复（2026-12-31）

按 `reports/recent_changes_bug_audit_20261231.md` 修复 BUG-1/3/4 及低风险边界项，`?v=202612311120`：

- `nodes/qg_folder_queue_next.py`：`_queue_node_id` 精确/子图尾段/class_type 三重定位并拒绝无队列节点入队；`_resolve_linked_value` + `_folder_from_loader` 解析 loader 上游字符串常量连线，不可解析时提示 `unknown total (set folder)` 引导设置 `folder` 覆盖。
- `web/shared/export_panel.mjs`：`img error` 恢复「预览加载失败 / Preview unavailable」，重复 URL 按 `complete/naturalWidth` 同步舞台；`sharedPanel` 模块级单例实现两导出节点设置浮层互斥。
- `web/shared/folder_browse.mjs` 导出 `isAbsolutePath`，两个加载卡片与导出面板统一仅绝对路径作弹窗起点；离线桩 `FakeServer.client_id=None` 反映真实 ComfyUI（23/23），保留 `client_id` 透传；确认 `InterruptProcessingException(BaseException)` 不被 `except Exception` 吞。
- 验证：`_check_folder_queue_next.py` 23/23、`_probe_export_card.cjs` 95/95、`_probe_export_list_card.cjs` 89/89、20 项静态门禁全绿、`regress --fast` 175/79/34（无新增失败）。

## 新增 Lake Blue 湖蓝配色方案（2026-12-31）

按 `web/shared/appearance.mjs` 方案规范在 `NODE_COLOR_SCHEMES` 末尾新增 `Lake Blue`；前两版 `#2fa8c6`、`#0ea5e9` 均未被用户认可，随后用户指出「你改的是强调色」并给出标准湖蓝 `#1E90FF`，节点底色一度改为 `#1769b8`/`#123c66`；最终用户发色块指定 `#0b87b8`，定稿为 `title #0b87b8` / `body #0b2130` / `accent #0b87b8`（H=197°，标题栏与强调色统一，accent↔body 4.06:1，accent 与其余方案互不重复）。同步 `tools/_probe_accent_scheme.cjs` 的 `NEW_ACCENTS` 与 `SCHEME_PAIRS`；`?v=` 由 `202612311120` 经 `202612311430`、`202612311600`、`202612311700`、`202612311730`、`202612311800` 最终 bump 至 `202612311830`（312 处）。默认 QG-tools 不变；色卡 `reports/qg_lake_blue_palette.html` 为初版提案，候选表 `reports/qg_lake_blue_candidates.html`，正式值以方案表为准。

同日跟进导出面板配色割裂：`appearance/index.js` 的 `applyAccent()` 补 `--qg-accent-hair`（.22）与 `--qg-accent-line`（.34），`shared/export_panel.mjs` 外层框/舞台框/齿轮 hover/on 接入变量、偏青文字改中性灰蓝；`?v=` bump → `202612311600`（312 处）。两导出探针断言改读方案变量并实时采样，验证 95/95、89/89；截图 `reports/qg_lake_blue_export_card_zh.png` 与 `qg_lake_blue_export_settings_zh.png`。

## 还原 QG_LoadImage 至 v0.11.5 发布版（2027-01-01）
按用户要求把加载图像节点精确还原到上次发布版 `2a5e2fa`：后端无 13 个 transform 参数，前端底栏恢复「裁剪 / 清除裁剪 / 编辑遮罩」内嵌裁剪层，`web/shared/transform_editor.mjs` 移除 `attachTransformEditorState`。同步清理中文词典、两套豁免、两份快照、测试与回归登记；`?v=` bump `202701010810` → `202701011035`。其它工作树改动不动。
## 把矩形裁剪直接集成进「编辑遮罩」（2027-01-01）
用户选择「仅矩形裁剪」并移除底栏「裁剪 / 清除裁剪」：`mask_editor.mjs` 的 `openMaskEditor` 增 `enableCrop` / `initialCrop`，同窗口提供「裁剪 / 应用裁剪 / 恢复整图」与框选、拖角、移动交互；应用裁剪按后端 `crop_bounds` 同口径把画面与所有遮罩层同比裁成新画布，保存链路零改动。`load_image/index.js` 删内嵌裁剪层与按钮，只留「编辑遮罩」，带入旧 `crop` 并在保存后复位以防二次裁剪；核心节点右键菜单不受影响。`?v=` `202701011035` → `202701011205`。新增 `_probe_crop_in_mask.cjs` 并登记 regress，替换过时的 `_probe_load_crop.cjs`；真机 14/14 与静态门禁 7 项全绿，截图 `reports/crop_in_mask_editor_zh.png`。备份在 `backup/qg_tools_before_crop_in_mask_20270101_1116`。

## 裁剪交互优化（2027-01-01）
用户反馈裁剪时仍显示圆形笔刷且不便。裁剪模式改成 `qgtools-crop-mode`（十字光标、不绘制笔尖圈、隐藏笔宽/软度/透明度/色板底栏），裁框升级为 8 把手（四角方块 + 四边中点短条，悬停高亮、按方向给 resize/move 光标），支持 Shift 正方形、单击不误清选框、双击选框或 Enter 应用；「恢复整图」分两步语义：先清未应用的选框，无选框才撤销已应用裁剪。`?v=` `202701011205` → `202701011215`；`_probe_crop_in_mask.cjs` 增至 18 项断言全过，截图 `reports/crop_mode_no_brush_zh.png`。

## 切工具自动应用裁剪（2027-01-01）
`setTool(next)` 统一处理工具栏点击与快捷键（B/E/M/F/C）：从 `crop` 切往其他工具且存在非全图选框时，先 `applyCrop(ed.crop)` 把画面与遮罩一起裁掉并复位选框，再设置目标工具；无选框或全图框则仅切工具，不产生多余快照。裁剪提示同步写明「切换工具即应用」。`?v=` `202701011215` → `202701011220`；`_probe_crop_in_mask.cjs` 新增点「擦除」、按 B 两条自动应用断言，18/18 全过。

## 切工具画面尺寸稳定（2027-01-01）
裁剪模式原先 `foot.hidden = cropping` 直接撤掉底栏行，画布行（`minmax(0,1fr)`）随之增高，`ResizeObserver → relayout()` 重算 `fit`，导致裁剪与画笔来回切换时画面一大一小。改为底栏保留占位、加 `qgtools-crop-foot` 类仅对其子元素设 `visibility:hidden`，并把底栏背景与分隔线颜色融进画布底色 `#080b0c`：笔参数依旧不可见、不可点，画布行高度与 `fit` 全程不变。`?v=` `202701011220` → `202701011225`；探针新增裁剪↔涂抹来回切换 `fit.scale`/`stageH`/`footH` 一致断言，19/19 全过。

## 画框光标统一为裁剪十字（2027-01-01）
用户先反馈画框十字太小，放大自绘十字后用户要求「跟裁剪的十字光标一样就行」。遂移除 `drawCursor()` 里的画框自绘十字分支，`syncCropCursor()` 在 `frame` 模式且非平移/调笔时直接设 `view.style.cursor = "crosshair"`，与裁剪未命中把手时的系统十字完全一致；画框草稿虚线、四角方块、起点终点与尺寸标注保持不变。`?v=` `202701011225` → `202701011235`；探针断言画框 `cursor === "crosshair"` 且 40×40 范围自绘像素为 0，20/20 全过，截图 `reports/frame_cursor_zh.png`。

## 画笔大小与坐标漂移优化（2027-01-01）
联网核对 W3C Pointer Events Level 3、`getBoundingClientRect()`、`getCoalescedEvents()`、`setTransform()`、MDN `devicePixelRatio` 及 Procreate/Clip Studio 笔宽滑条资料后，定位并修复两类问题：

- **笔宽手感**：线性 2..600px/110px 滑条导致常用 2~50px 只占前 10px 行程。改为对数刻度 0..1000（`sizeToSlider`/`sliderToSize`），2~50px 占约 56% 行程，读数始终显示真实 px；`makeSlider` 增 `encode/decode/format/nudge`，方向键走 `steppedBrushSize`。Alt+右键调笔 `perPixel` 由固定 1 改为 `1/(ed.fit.scale * ed.zoom)`，与屏幕→原图口径一致。
- **偶发漂移**：`toPicture()` 原先读带 `will-change:transform` 的 `frame.getBoundingClientRect()`，缩放/平移那一帧可能拿到上一帧的 rect，且与 `ed.pointer` 读的 `view` rect 来源不统一。改为统一读未变换的 `stage.getBoundingClientRect()` + 显式中心/pan/zoom 公式（与 `zoomAt` 同源）；落笔/裁剪拖拽开始时锁 `ed.activeFit`，中途 resize 不换坐标系；`pointermove` 走 `getCoalescedEvents()` 逐点补笔，`pointerup` 也补末点，避免快速划动掉点导致笔迹滞后。
- `?v=` `202701011235` → `202701011245`；新增 `tools/_probe_brush_precision.cjs` 并登记 `tools/regress.py`，11/11 全过（3 组 zoom/pan 落点误差 0.00px、画中 fit 突变误差 0.00px、合并事件 5 点、对数滑条读数与步进）；`_probe_crop_in_mask.cjs` 20/20 回归通过。截图 `reports/brush_precision_zh.png`。

## 裁剪取整倍数（2027-01-01）
用户要求「裁剪加一个取整倍数」。在 `web/shared/mask_editor.mjs` 的裁剪工具行加了「取整倍数」数字输入（仅 `enableCrop` 宿主显示；默认 8，1 = 不取整，范围 1..1024，datalist 候选 1/8/16/32/64/128；非裁剪模式禁用，选择持久化到 `localStorage["qgtools.mask.cropMultiple"]`）。
- `snapCrop()` 先把归一化框按 `cropPixels` 同口径转成像素，再对宽高与左上/右下边界同时吸附到 n 的倍数：`w/h = clamp(round(size/n)*n, min(n,max), max)`，`left/top = clamp(round(edge/n)*n, 0, floor((limit - size)/n)*n)`，保证起点与终点都落在网格上且不出画幅；n=1 或大于画幅时退回普通取整。
- `updateCropDrag()` 每次拖拽都走 `cropRectOf()` 实时吸附；改倍数时对已有非全图选框即时重吸附；`applyCrop(rect, snap=true)` 兜底取整；旧工作流 `initialCrop` 用 `applyCrop(initial, false)` 保持原尺寸不被悄悄改动。
- 裁剪提示末尾追加 `· 取整 Npx` / `· 不取整`，并放宽提示条 `max-width` 到 760px 避免换行。
- `?v=` `202701011245` → `202701011255`；新增 `tools/_probe_crop_multiple.cjs` 并登记 `regress.py`，10/10 全过；`_probe_crop_in_mask.cjs` 20/20 回归通过；截图 `reports/crop_multiple_box_zh.png`。

## 单边取整不带动对边（2027-01-01）
用户要求测试「调整一边，另一边会不会因为取整而裁剪」。真机探针 `_probe_crop_edge_snap.cjs` 先复现出问题：常规网格对齐时 8 个把手对边都不动，但对边贴着非倍数尺寸的画幅下边界（3413，64 不整除）时，旧的 `snapCrop()` 独立取整宽高与起点，会把下边往里裁到 3392（21px）。
- `updateCropDrag()` 把手分支改为按「动边 ↔ 对边的跨度」吸附：`snapSpan(d, limit) = clamp(round(d/n)*n, min(n,limit), limit)`，对边像素直接取 `drag.start` 的 `baseL/baseR/baseT/baseB`，绝不参与取整；`move` 分支按倍数走整格；`new` 分支才用 `cropRectOf()` 四边统一吸网格。
- `snapCrop()` 改为四边各自吸网格，且距画幅边界 ≤ n/2 的边优先钉在边界（用于新拉框与改倍数时重吸附已有框）。
- `applyCrop()` 去掉 `snap` 参数与二次 `snapCrop()`，避免应用时再挪动已钉死的对边；`initialCrop` 恢复 `applyCrop(initial)`。
- `?v=` `202701011255` → `202701011300`；`_probe_crop_edge_snap.cjs` 登记 `regress.py`，13/13 全过（n/s/e/w 与四角对边不动、贴底 3413 不被裁到 3392、拖上边后底边仍 3413 且跨度 2688 整除 64），截图 `reports/crop_edge_snap_zh.png`。

## 仅调高度不裁宽度的验证（2027-01-01）
用户追问「调整高度，宽度会不会因为取整而裁剪」。核对 `updateCropDrag()`：n/s 分支只改 `t`/`b`，`l`/`r` 直接取 `drag.start`，且末尾已不再对已有框调用 `cropRectOf()`；`applyCrop()` 也不再二次取整。故结论为不会。新增正式探针 `tools/_probe_crop_height_width.cjs` 并登记 `regress.py`，11/11 全过：64 倍数常规框拖 n/s 宽度不变、宽度 501（非 64 倍数）调高度仍 501、画布宽 501 且左右贴边界时调高度不被吸到 448、应用裁剪后宽度一致。截图 `reports/crop_height_width_zh.png`。产品代码未改动，`?v=` 维持 `202701011300`。

## Lake Blue 节点背景改湖蓝（2027-01-01）
用户要求「湖蓝配色的节点背景也改成湖蓝」。此前 `Lake Blue = title #0b87b8 / body #0b2130 / accent #0b87b8`，body 虽是同色相深蓝但观感偏黑；先试 `title/body/accent` 全 `#0b87b8`，用户反馈「暗一点，现在和标题融合在一起了」，遂定稿 `title #0b87b8 / body #0a5778 / accent #0b87b8`：body 与标题同为 H=197° 湖蓝，但明度 25.5% 对比标题 38.2%，标题栏与节点背景拉开层次且整块仍是湖蓝。同步 `web/shared/appearance.mjs` 注释与 `tools/_probe_accent_scheme.cjs` 的 `SCHEME_PAIRS`；`?v=` `202701011300` → `202701011310`。真机 `_probe_accent_scheme.cjs` 全过（Lake Blue 节点壳 `#0b87b8/#0a5778`）、湖蓝导出面板专项 7/7；`js_check` 118/0、`scan_frontend_zh` 通过；截图 `reports/lake_blue_node_body_zh.png`。

## 遮罩编辑器自写修复与性能热路径优化（2027-01-01）
联网资料 + 真机诊断后按用户要求自写实现（`web/shared/mask_editor.mjs`）：
- **Bug 1 取整倍数空值写盘**：`normalizeCropMultiple("")` 原先把 `Number("")=0` 夹成 1 并写 `localStorage`。改为空串 / 非数字回退当前倍数；倍数输入去掉 `input` 监听（避免输 `64` 经 `6` 反复吸附），只由 `change` 定稿：变化才写盘，并对当前框重吸附一次（同倍数提交也生效）。
- **Bug 2 快捷键串扰**：document capture 的 `onKey` 增加输入控件焦点守卫（`INPUT/TEXTAREA/SELECT`/contentEditable），在倍数框输入 `1e3` 不再切擦除并触发自动应用裁剪；`Escape` 与 `Ctrl/Cmd+S` 仍全局有效；`keyup` Space 也只在 `ed.spaceDown` 时处理。
- **P1 合并事件单次补笔**：`extendTo()` 只 `pushPoint`，新增 `flushStroke()` 按 `ed.strokeDrawn` 从衔接点起把本帧新增点合成一段尾线、只调一次 `strokeInto`；8 点合并事件的绘制次数从 22 次降到与 1 点相同的 2 次（各层一次），同时消除软笔逐段叠加导致的抬笔变淡。
- **P1 滑条轻更新**：size / soft 滑条与 `[ ]` 键改 `scheduleCursor()`（只重画笔尖圈），alpha 滑条改 `drawTint()`（只重贴 `ed.tinted` 一次），不再重染整套遮罩。
- **P2 DOM 写入守卫与热路径瘦身**：`syncTools` 拆出 `syncHint()`，DOM 文本/值/类/禁用写入均加「值变才写」守卫；`panning` / `adjust` 的 pointermove 走 `syncHint()`，不再全量刷 DOM。
- **P2 relayout 幂等**：比较新旧 `fit` 五字段，相同则跳过 `baseDirty = true` 与重画。
- `tools/regress.py` 删除 `_probe_crop_in_mask.cjs` 重复登记；`?v=` `202701011310` → `202701011320`（312 处）。
- 新增自写专项验证 `tools/tmp/_verify_self_written_fixes.cjs`（8/8 全过）；真机 6 条探针全过；静态门禁 7 项全绿（`js_check` 118/0、`verify_i18n`、`verify_node_sizes`、`verify_v3_contract`、`verify_combo_coverage`、`scan_frontend_zh`、`_check_load_image.py`）。未 commit / 发版。

## 色层 / 洞层脏标记与 P3 空层跳过（2027-01-01）
用户要求补上 P3 并「先给色层和洞层标脏标记」。在 `web/shared/mask_editor.mjs` 给每个层 canvas 挂 `__qgLayerInk`（`LAYER_INK`）标记，采用保守策略：宁可多复制一层，绝不因漏标把有内容的层裁丢。
- **标脏**：`paintStroke()` 入口对目标 canvas 置 `true`（含擦除与所有色层/洞层/基线层）；`refreshFill()` 给新算出的洞层置 `true`；`loadBaseColours()` 仅对实际分到像素的颜色层置 `true`；`baseColourCanvas()` 铺色后置 `true`。
- **归零**：`sized()` 改尺寸会清空画布，同步置 `false`；`clearColourLayers()` / `clearFillLayers()` 清空后置 `false`。
- **消费**：`applyCrop()` 的 `clipMap()` 跳过 `__qgLayerInk === false` 的空层（`undefined` 保守复制），复制成功的新 canvas 继承标记；快照 / 恢复整图直接复用 canvas 引用，标记随之保留。
- **顺带修复 P1 尾段回归**：验证 P3 时发现上一轮 `flushStroke()` 把 `ed.strokeDrawn`（`p` 的数字个数，每点 2 个数）当成点索引 `slice(drawn - 1)`，导致尾段只剩奇数个坐标、被 `paintStroke` 当单点圆画，闭合笔迹只落下 748 像素且无法生成洞。改为 `slice(Math.max(0, drawn - 2))` 回退一个完整坐标对后，线段连续、自动填洞恢复；专项脚本补充「新增像素 ≥ 400」断言（实测 35126）。
- `?v=` `202701011320` → `202701011330`（312 处）。新增 `tools/tmp/_verify_layer_ink.cjs`（5/5 全过：`paintStroke` 标脏、`clearFillLayers` 归零、`refreshFill` 重标、`applyCrop` 跳过 2 个空层且 6 次 vs 不跳过 8 次 drawImage）；`_verify_self_written_fixes.cjs` 扩至 9/9 全过；真机 6 条探针全过；静态门禁 7 项全绿。未 commit / 发版。

## 复查落差修正与 6 项优化落实（2027-01-01）
按全量复查报告逐项落实，均为自写。
- **3 处测试/校验落差**：`_probe_qg_frequency_detail_card.cjs` 尺寸断言同步为 `320x210` / `minH 210`；`_probe_seed_look.cjs` 底栏按钮改为 `/^(完成|已完成)$/`（兼容 CT 译文）；CT 汉化包按本包 `locales/zh/nodeDefs.json` 补齐 5 个新节点条目（125 键），`verify_i18n.py` 5 条 FATAL 清零。CT 改动仅本地文件，未 push / 未更新 PR #34。
- **① 死代码清理**：`web/load_image/index.js` 删裁剪集成遗留的 36 行 `.qgtools-load-crop*` CSS、`cropGeometryObserver` 及过时坐标注释，保留旧工作流 `crop` 的只读预览。
- **② 共享文件夹卡片**：新增 `web/shared/folder_card.mjs`（`widgetOf`/`browseFolder`/`folderRow`/`rangeRow`/`subfoldersRow`/`registerFolderCard`），`web/load_image_folder/index.js` 与 `web/load_image_list/index.js` 改为薄配置，消除约 70 行重复。
- **③ 合并轮询**：`web/shared/export_panel.mjs` 两个 controller 共用模块级 `watched` 与单个 250ms `setInterval`（全文件仅 1 处），`state.watchEntry` 防重复跟踪，节点移除时 `stopOutputWatch()`。
- **④ 目录枚举缓存**：`nodes/_qg_folder_browse.py` 用 `lru_cache(1)` 缓存 `_roots_cached()`/`_quick_cached()`，对外返回浅拷贝并提供 `_invalidate_cache()`。
- **⑤ 子图兜底收敛**：`nodes/qg_folder_queue_next.py:_queue_node_id` 精确 id 优先；子图尾段与 `class_type` 两类回退都要求同类型节点唯一，多实例且子图路径全未命中时返回 `None`（当晚深度排查补修了尾段仍可能命中另一顶层实例的残留分支，见下）。
- **⑥ `_box_1d` 精度评估与落地**：`tools/tmp/_eval_box_1d_precision.py` 对照 float64/float32，4096×4096 / sigma=128 三遍箱式模糊后最大差 1.19e-6（0.0003/255），遂将 `cumsum` 改为 `dtype=torch.float32`，中间张量显存减半。
- `?v=` `202701011330` → `202701011340`（311 处）。验证：88 JS/MJS `node --check` + 11 PY `py_compile` 全过、静态门禁 7 项全绿（`js_check` 119/0、`verify_i18n` 全部通过）、8199 真机 11 条探针 + 2 条专项全过（`_probe_seed_look` 首轮 4 项布局抖动，单独复跑两次 35/35）、后端 3 项离线检查全过。未 commit / 发版。

## 深度边界排查与队列候选收敛补修（2027-01-01 晚）
- 自写真机边界探针 `tools/tmp/_verify_deep_edge_cases.cjs` 16/16：导出面板双节点互斥/删除清理、文件夹卡片共享与不存在目录/UNC 回退、遮罩编辑器 128 倍取整与频繁切工具、种子外观切换、说明卡特殊字符串纯文本渲染、无 QG 相关页面异常。
- 自写资源泄漏压测 `tools/tmp/_verify_leak_stress.cjs` 5/5：目录浏览 12 次、导出设置 12 次、遮罩编辑器 12 次、节点增删 10 轮均无累积（遮罩编辑器首次打开一次性注入 CSS/缓存 DOM，之后 12 次 DOM 数恒为 1294）。
- **补修真实缺陷**：上轮 ⑤ 只收敛了 `class_type` 兜底，`_queue_node_id` 的子图尾段回退仍可能命中多实例工作流中另一个顶层节点（`unique_id="12:3"`、prompt 同时有 `'3'`/`'7'` 时误返回 `'3'`，会改错实例的 `start_index`）。现改为精确 id 优先，尾段与 `class_type` 回退统一要求同类型候选唯一；`tools/_check_folder_queue_next.py` 新增 `test_24` 覆盖该分支，24/24 通过。
- 复核既有回归失败：`_check_load_image_drag.py` 为移除独立裁剪层后的过时字符串断言，`_check_any_switch.py` 为旧节点离线加载器缺 `ANY` 属性，`verify_i18n_reverse.py` 9 条死键均属既有；6 项关键静态门禁全绿（`js_check` 119/0、`verify_i18n` 全部通过、`verify_node_sizes` 378 等）。未 commit / 发版。
