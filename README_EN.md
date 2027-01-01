<div align="center">

# ComfyUI-QG-tools ✨ QG Tools

[![Stars](https://img.shields.io/github/stars/live1617/ComfyUI-QG-tools?style=flat-square&logo=github)](https://github.com/live1617/ComfyUI-QG-tools/stargazers)
[![Docs](https://img.shields.io/badge/Docs-blue?style=flat-square)](https://github.com/live1617/ComfyUI-QG-tools/tree/main/docs)
[![Download / Install](https://img.shields.io/badge/Download%20%2F%20Install-brightgreen?style=flat-square)](https://github.com/live1617/ComfyUI-QG-tools/releases)
[![Report a Bug](https://img.shields.io/badge/Report%20a%20Bug-orange?style=flat-square)](https://github.com/live1617/ComfyUI-QG-tools/issues/new/choose)

**English** | [简体中文](README.md)

</div>

---

> 🎉 **Continuously updated** — 124 nodes covering images, masks, text, logic, numbers, loaders, Latent, super-resolution and workflow helpers; crop restore has been reworked to align with common tool conventions, and commonly used nodes such as batch frame extraction, image folder loading, smart sharpening, and Levels have been added.

> A ComfyUI custom node pack, currently containing 119 nodes:

---

| Category | Nodes |
|---|---|
| **Loaders** | Triple Loader, LoRA Loader, LoRA Switch Stack |
| **Canvas Editing** | Image Crop + Rotate + Pad, Outpaint Board, Layout Box, Image Compare, Load Image, Export Image, Step Preview, Image Mask Preview |
| **Masks** | Remove BG by Mask, One-click BG Remove, Mask Blend, Mask Analysis, Mask Detect, Mask Refine, Mask Crop, Crop Restore, Mask Align, Mask Colorize, Mask Concat, Mask Order Filter, Crop For Inpaint, Stitch Inpaint, Mask Invert, Image To Mask |
| **Images** | Image Scale, Image Fit Resize, Resize Image / Mask, Aspect Ratio Scale, Batch Split, Batch Merge, Batch Every Nth, Batch Frame, Load Image Folder, Load Image List, Export Image List, Image Smart Sharpen, Frequency Detail Restore, Levels, Image Batch Builder, Image Composite, Realign to Source, Tiled Upscale, Tiled Square Upscale, Tiled Upscale Stitch, Seam Tile Merge, Tiled Redraw, Seam Metrics, Image Normalize, Add Watermark, Color Correct, Color Match, Color Match (Exact), Color Match Pro, Image Grid, Image Merge (Mask), Solid Color Image, Image Scale (Range), Set Alpha, Skin Beauty, Color Calibrator, Image Blend, Channel Split, Channel Merge |
| **Upscale** | Kandinsky SR2 Upscale, Kandinsky SR2 Whole Upscale, Kandinsky SR2 Masked Dual |
| **Colors** | Color Picker, Dual Color Picker, Color Convert, Custom Color, Dominant Color |
| **Text** | Prompt Line, Ideogram Magic Prompt, Text, String Constant, String Constant Multiline, Text Concat, Text Replace, Text Split, String Select, Load Document |
| **Logic** | Any Switch, Display Any, Route Blocker, If / Else, Exists, String Switch, Boolean Toggle, Bool To Int, Batch Count, For Loop Start, For Loop End, Folder Queue Next, Text Condition |
| **Numbers** | Number, Number Slider, Math Expression, Dual Math Expression, Long / Short Sides, Seed, Size Selector, Empty Latent Resolution, Image or Latent Size, Ratio Resolution, Free Memory, Latent Scale, Latent Crop |
| **Workflow** | Workflow Note, Workflow Switches, Run Timer, Note, Clear Cache |

> The table above groups nodes by **purpose**; in the node menu they are arranged under thirteen subcategories under `QG-tools` (Loaders / Text / Logic /
> Display / Workflow / Mask / Image / Color / Tiling / Size / Loop / Latent / Upscale), which do not correspond one-to-one.

> Which nodes are **original to this plugin** and which are **ported from other plugins** (with the upstream node names and licenses): see
> [NODE-ORIGINS.md](NODE-ORIGINS.md) for the complete source list; each node section also has a line under its heading.

---

- **Current version**: v0.11.6 (supports Nodes 2.0 / Vue rendering)
- **Nodes**: 119 (see the purpose-grouped table at the top for the complete list; not repeated here —
  duplicating two lists just means both will drift)
- **Categories**: all under `QG-tools`, in thirteen subcategories
  `Loaders` / `Text` / `Logic` / `Display` / `Workflow` / `Mask` / `Image` / `Color` /
  `Tiling` / `Size` / `Loop` / `Latent` / `Upscale`
  (shown in the Chinese UI as 加载器 / 文本 / 逻辑 / 展示 / 工作流 / 遮罩 / 图像 / 颜色 /
  分块处理 / 尺寸 / 循环与批处理 / 潜空间 / 视频 / 超分)
- **Dependencies**: no extra pip packages. Only modules bundled with the ComfyUI runtime are used (torch / numpy / PIL / PyAV / folder_paths / comfy.*);
  `scipy` and `pymatting` are used only when available, with built-in fallbacks if missing, no errors.
- **License**: [GPL-3.0-or-later](LICENSE)

---

## Installation

> **Version requirement**: ComfyUI **0.3.47 or newer** (`comfy_api.latest` is available from this version). Older versions
> can still be installed and used, but the VIDEO preview branch of `QG_DisplayAny` won't work (there is a fallback in the code, no error).
> A frontend of **1.5x+** is recommended: panel heights under Nodes 2.0 depend on it; classic canvas is unaffected.


**Option 1: ComfyUI Manager**

Open ComfyUI Manager → `Install Custom Nodes` → search for `ComfyUI-QG-Tools`.

> This is only available after the plugin is published to [Comfy Registry](https://registry.comfy.org);
> until then, use Option 2 / Option 3 below.

**Option 2: git clone**

```bash
cd <your ComfyUI directory>/custom_nodes
git clone https://github.com/live1617/ComfyUI-QG-tools
```

**Option 3: Manual download**

Download the zip from [Releases](https://github.com/live1617/ComfyUI-QG-tools/releases), extract it under `custom_nodes/`, and confirm the directory name is `ComfyUI-QG-tools`.

After installation, **restart ComfyUI completely**; the console should show:

```
----------------------------------------------------------------------
  QG-tools v0.11.6  |  124 nodes loaded  |  13 categories
  https://github.com/live1617/ComfyUI-QG-tools
----------------------------------------------------------------------
```

No `pip install` is needed. All 119 nodes are under the `QG-tools` category
(subdivided into: Loaders / Text / Logic / Display / Workflow / Mask / Image / Color /
Tiling / Size / Loop / Latent / Upscale, shown in the Chinese UI as 加载器 / 文本 / 逻辑 / 展示 / 工作流 /
遮罩 / 图像 / 颜色 / 分块处理 / 尺寸 / 循环与批处理 / 潜空间 / 超分);
node titles follow the UI language (Chinese UI `添加水印`, English UI `Add Watermark`),
and searching for English words such as `lora`, `crop`, `note`, `switch`, `timer`, `text`, `load`,
`watermark`, `mask`, `size`, `compare` works too (see "Chinese and English search" below).

---

**Image Crop + Rotate + Pad —— straighten, crop, and pad the canvas right on the node**

- **Edit visually** — the node itself is an editing panel: drag the image to rotate, drag corners to crop, drag edges to pad, no back-and-forth parameter tweaking
- **Padded areas automatically go into the mask** — newly padded edges, corners left by rotation, and transparent areas in the source all count as "areas to generate" and are output through `mask`
- **Comes with a stitcher** — the `stitcher` output pastes the generated result back onto the original; just connect it to a downstream stitching node
- **Can produce regular sizes** — "Divisible by" makes the output width and height divisible by 8/16/32, keeping both model and VAE happy

**Outpaint Board —— expand the canvas outward, with the mask growing along with it**

- **Click where you want to expand** — click outside a border edge to snap that side to the mouse position; click outside the bottom-right corner to change both bottom and right; drag a border for continuous adjustment
- **Expand and shrink** — edges clicked back or dragged back count too; expanding is not a one-way door
- **The image doesn't jump when expanding** — zoom is pinned; a click only changes the canvas; to expand further, zoom out with the scroll wheel, and the visible range is the limit
- **Pixels copied exactly** — no resampling; the original portion of the output is bit-for-bit identical to the input
- **Controlled size** — the long-side limit only trims padding, not the image; the divisor rounds the canvas up, with the difference added at the bottom and right

**Layout Box —— draw boxes on a board, get four outputs at once**

- **Draw boxes** — left-drag for an object box, right-drag for a text box; move / resize / rotate / delete right on the canvas, double-click for focused description and text editing
- **Follows the background** — connect a background picture and the board, preview, pixel boxes and mask all use the picture's real size; the board viewport stays fixed and the picture's long side fits it, centred with letterboxing
- **Four outputs** — `preview`, `bboxes`, `mask`, `elements`
- **Elements output** — 0-1000 grid elements ready for the official FLUX 3 Image Layout Prompt; `bboxes` also accepts pixel boxes or 0-1000 grid elements

**LoRA Loader —— manage a whole stack of LoRAs in one node**

- **Add a batch at once** — every file in the selector has a checkbox: Ctrl-click to check one by one, Shift-click to check a range, add them all at the bottom; files already in the stack are grayed out automatically so you can't check them twice
- **Auto-fetch Civitai cover images** — while looking up Civitai info, the first image is saved as a preview for hover; the rating is adjustable, and **images you add yourself are never overwritten**
- **One node manages the whole stack** — a list-style row editor where each row lets you search for a file, drag to adjust strength, toggle on/off at any time, and drag to reorder
- **Trigger words auto-collected** — trigger words from all enabled rows are deduplicated and joined into one string output, ready to plug into your prompt
- **Save the stack as a template** — save common LoRA combinations and apply them with one click on any similar node
- **Absorb LoRAs on the model chain** — merge all other LoRA loaders upstream and downstream on the model chain into this one, with the original nodes automatically bypassed, **without changing the output**

**Triple Loader —— three-in-one: diffusion model + CLIP + VAE selected at once**

- One node replaces the three nodes "UNET Loader + Load CLIP + Load VAE", outputting standard `MODEL` / `CLIP` / `VAE`
- The dropdown is read live from the local machine, not tied to a model family; only short filenames are shown on the node so it won't widen the canvas

**Workflow Note —— let others know how to use your workflow when they open it**

- Card-style documentation: big title + Markdown body + author + links, drawn right on the node
- Lists required models and dependent node packs, **automatically checked against local installs**, with "✓ Installed / Missing" marked on each line and a download button
- One-click "Detect from current workflow" lists all custom node packs used in the graph

**Workflow Switches —— toggle workflow blocks from one card**

- Select several nodes → create a switch to bypass/restore that whole block with one click (e.g. the "upscale + save" set)
- Can also serve as parameter presets: save one set of selected-node values for "on" and another for "off", and switch with one click
- When collapsed, only the label and switch remain, taking no canvas space

**Run Timer —— how long this generation took, written right on the canvas**

- Stopwatch for the whole queue: starts counting when a run begins, stops with the total duration when it finishes
- Right-click to see recent records; after changing settings, compare with the last run
- Time is saved with the workflow, so others opening your graph know how long the author's run took

**Text —— a scratch text box on the canvas**

- Text typed by hand is output as a single string, ready for any downstream text input
- Pure Python node, zero dependencies, no model loading

**Load Document —— read a Markdown file as a string**

- Pick a document in the dropdown (.md / .markdown / .txt all work); preview its content right on the node, switch between "rendered view / plain text view", zoom in, and copy with one click
- Outputs STRING, ready for prompt boxes, CLIP Text Encode, or note cards
- Plain text mode strips markers like `#`, `*`, and table pipes so it reads like a prompt; raw mode outputs the file exactly as-is
- Put files in ComfyUI's `input` directory (or the `md` / `prompts` directory next to it), or enter an absolute path directly in `custom_path`

> The remaining logic / number nodes (Any Switch, Display Any, If / Else, Exists, Route Blocker, String Switch, Boolean Toggle, Number, Number Slider, Math Expression) are not repeated here; see their own sections below.

**Image Scale —— image + mask scaled together, 10 controls**

- Three sizing methods: `By long side, proportional` / `By short side, proportional` (using "Scale side to") / `Custom width & height` (0 derives the other side)
- Six scaling modes (stretch / crop / three paddings / proportional by total pixels) + five interpolations; the mask follows the exact same geometry and interpolation as the image
- Also outputs the **actual width and height** as integers; parameters align item by item with Goohai's "Image Scale V2"

**Image or Latent Size —— tells you width and height whatever you connect**

- Input is wildcard: IMAGE / MASK / LATENT all work; latents store internal dimensions divided by 8, which is multiplied back by 8 here
- Outputs two integers, WIDTH / HEIGHT, for driving nodes that branch by size
- **Recognizes all mask shapes** — `(B,H,W)`, `(B,1,H,W)`, and `(H,W)` are all read correctly. ComfyUI's
  `ImageToMask` and `LoadImage` both produce 3D `(B,H,W)`, which is the most common form
- When nothing is connected, width and height are both 0, no error

> Written in-house. Idea from rgthree-comfy's `Image or Latent Size` (MIT), rewritten 10-30: fixed
> "only recognizing 4D tensors" — previously connecting the most common 3D mask would give 0×0 with no warning.

**Seed —— one card controls one seed**

- Change the seed directly in the large number box; the "Random / Fixed / Step" segment decides how it changes after each queue (Step changes by −1 with one more click)
- "New seed" draws one and fixes it; "Use last" fills back the seed actually used in the last run; `▾` holds the 8 most recent seeds used
- The bottom line shows the seed used for the "last run" in real time — in Random mode the box already holds the next one, so only the value returned by the backend is accurate
- Old workflows using `-1 / -2 / -3` are automatically translated to "Random / Step +1 / Step −1" on open, no rewiring needed

**Image Grid —— combine multiple images into one, previewed right on the node**

- Up to 16 images, defaulting to the first image's size, scaled proportionally and centered in each cell without cropping; cell gap and background color are configurable
- The `Drop black frames` switch automatically discards black placeholder frames added by upstream batch nodes for unconnected inputs, or can be turned off to include them as usual

**Mask Colorize / Mask Concat —— two small tools for masks**

- Colorize: paint mask areas a solid color using six built-in colors or a custom RGB, with a hard cut at 0.5; a single mask is applied to the whole batch
- Concat: join two masks left/right or top/bottom into one, outputting standard `(1, H, W)`; size unification can be enabled to scale the smaller up to the larger

**Text Replace —— configure three replacement groups at once**

- Up to three "find → replace" groups, applied in order 1 → 2 → 3, with each rule seeing the result of the previous one
- **Literal by default, regex optional**: in literal mode parentheses, dots, and pipes are ordinary characters, so `(red:1.3)` in a prompt can be removed as a whole;
  switch to regex mode to use `\d+` and `\1` backreferences; a bad pattern raises an error instead of silently degrading
- **Empty find skips the whole group** — it does not "insert the replacement between every character" (`str.replace("", x)` would do that)
- **In regex mode the replacement is a template** — `\1` is group 1, so to insert a literal backslash you must write it twice:
  `C:\temp` silently becomes "C: + tab + emp", and `C:\xyz` raises an error. To insert a Windows path without
  worrying about escaping, switch that rule back to literal mode
- Errors name **which rule** failed and whether the problem is in "find" or "replace"

> Written in-house. Idea from Comfyroll's `CR_TextReplace` (MIT), rewritten 10-30: output type changed from Any to
> `STRING`, and regex-mode replacement errors changed from raw English to naming the specific field.

**Text Split by Delimiter —— cut out thinking blocks, split paragraphs**

- The delimiter supports regex; the default `<think>` is exactly for cutting out a model's thinking block
- Three outputs: `All Segments` (the collection), `Single Split` (the full split of the selected input), and `Selected Segment` (segment N)
- **The three indices are independent** — setting the list index to 0 only empties "Single Split"; "Selected Segment" still takes its own position
- Empty segments are dropped, so indices count **non-empty segments**: if the text starts with a delimiter, no empty segment shifts the indices
- If the regex uses capturing groups, the delimiter itself is kept in the results (`(,)` splitting `a,b` gives `a`, `,`, `b`) —
  this is Python's `re.split` semantics; write it this way only when you want to keep the delimiter too

> Written in-house. Idea from ComfyUI_Muye's `TextSplitByDelimiterEnhanced` (MIT), rewritten 10-30: fixed
> "setting the list index to 0 also cleared the selected segment", and changed illegal-regex errors to Chinese naming the delimiter.

**Text Concatenate —— join multiple pieces of text into one**

- It is simply `text1 + delimiter + text2 + …`, concatenated as-is with no whitespace trimming; put spaces or newlines in the delimiter if you want them
- Text inputs are **input slots**, connected from upstream; the delimiter is a text box, filled in directly (often used for "，", " " or a newline)
- **Slots grow automatically** — only `Text1` and `Text2` are exposed by default; once the last one is connected, the next appears,
  **up to eight**; disconnecting the trailing slot retracts it automatically. The keys for all eight slots have existed since older versions, so old workflows still open
- **Clean with only one connected** — an unconnected piece is omitted along with its delimiter. With a single piece connected the result is just that piece,
  with no stray `-` at the end (and don't count on it to "add a delimiter")
- **Empty text still counts** — a connected but empty string still participates: `empty + "-" + X` is still `-X`.
  "Not connected" and "connected but empty" are two different things, unlike other concatenate nodes
- Only one output (the upstream declared a second "Show Help" output but never returned a value; removed here)

> Written in-house. Idea from Comfyroll's `CR_TextConcatenate` (MIT), rewritten 10-30: fixed
> "a lone delimiter left over when only one input is connected", and changed the output type from Any to `STRING`.

**Size Selector —— pick a ratio and output an empty latent directly**

- Preset resolutions + ratio dropdown, with optional long-side scaling, megapixel tier, width/height alignment multiple, and frame count (greater than 0 means a video model)
- In `Ratio`, choose **`Use Ratio`** — use the ratio written in the preset **label**. Preset pixel dimensions are often only approximate
  (`2304×1280` is actually 9:5 while the label says `16:9`); only selecting this computes the true 16:9; for an arbitrary ratio
  use `Custom Ratio` on the line below (e.g. `2.39:1`)
- Latent channels can be 4 / 16 — SD1.5 / SDXL use 4, Flux / SD3 / video models use 16
- When `Align Multiple` is left at 0 there is no extra rounding, but **multiples of 8 are still guaranteed when solving ratio / megapixels / long side** —
  latents expand by 8, and non-multiples of 8 are silently truncated (the node reports 1215 but the image is only 1208)
- Fixed two upstream bugs: channel count hardcoded to 16, and when ratio is "None" the long side applied to both width and height, making the image square
- Additionally fixed two of our own: the ratio was skewed by "rounding up" (16:9 once computed as 7:4); the output latent did not declare
  8× downsampling, so 16× models produced doubled images

**Empty Latent Resolution —— ratio + megapixels, latent in one step**

- The official "Resolution Selector" computes width/height and "Empty Latent" consumes them, requiring two connections; this node combines it into one step:
  pick a ratio, give megapixels, get an empty latent directly, with the computed width and height sent out too
- The sizing algorithm matches the official `ResolutionSelector` line by line (same sqrt scaling, same alignment to multiples of 8),
  verified identical across 128 parameter sets
- Advanced settings let you change the alignment multiple (8 / 16 / 32 / 64), leaving room for other models
- A preview row on the node (width × height + megapixels) shows only in Nodes 2.0 — the official one also doesn't draw in classic canvas

**Image Compare —— one panel to compare A and B**

- Five viewing modes: `Slider` (a vertical line follows the pointer, A on the left, B on the right), `A`, `B`, `Erase`, and `Diff` (lights up only what differs between A and B)
- When the pointer leaves, it automatically settles on the "Result" image — which side is the result is determined by the connections (B is usually the one derived from A), or you can pick one via the node's right-click menu
- With image lists on the inputs, paging arrows appear and A / B flip together
- Both A and B are passed through to the outputs unchanged, so this node can be inserted mid-flow without affecting downstream

---

## Levels (Black/White Point + Midtones)

<!-- QG-ORIGIN:BEGIN -->
> **Source**: Original (`QG_Levels`) · based on the approach of ComfyUI_LayerStyle (MIT) "LayerColor: Levels", code written from scratch
<!-- QG-ORIGIN:END -->

Classic Photoshop levels: first remap the input black and white points, then adjust midtones with the gray point (gamma), and finally remap to the output black and white points. Channels can be RGB or an individual red/green/blue channel.

```
Image + RGB + black point 0 / white point 255 / gray point 1.00 / output 0~255  →  unchanged (8-bit quantization only)
Black point 40 / white point 200  →  stretch contrast, crush shadows, lift highlights
Gray point 0.6  →  brighten midtones; 1.5  →  darken midtones
Output black point 20 / output white point 230  →  compress the result into the 20~230 range
```

- **Channel**: RGB adjusts all three channels; red / green / blue adjust only the corresponding channel.
- **Gray point**: midtone gamma; 1.0 unchanged, above 1 darkens, below 1 brightens.
- **Quantization**: handled at 8-bit precision, pixel-for-pixel identical to similar levels tools. Pure torch implementation, no cv2 needed.

---

## Image Smart Sharpen (Edge-Preserving Denoise + Sharpen)

<!-- QG-ORIGIN:BEGIN -->
> **Source**: Original (`QG_ImageSmartSharpen`) · based on the approach of ComfyUI_essentials (MIT) "ImageSmartSharpen+", code written from scratch
<!-- QG-ORIGIN:END -->

First filter out noise while preserving edges, then sharpen details back, and blend the two paths by a ratio. The four parameters match common smart sharpen tools.

```
Image + noise radius 7 / avoid edges 0.75 / sharpen 5.0 / ratio 0.5  →  sharpened image
Noise radius 1  →  disable bilateral filtering (sharpen only)
Sharpen 0  →  disable sharpening (denoise only)
```

- **Noise radius**: bilateral filter neighborhood diameter; larger means wider denoising; set to 1 to disable denoising.
- **Avoid edges**: how strongly edges are protected during denoising; higher values are less likely to blur edges.
- **Sharpen**: 3×3 sharpen kernel strength; 0 off, 1 neutral, above 1 enhanced.
- **Ratio**: 0 keeps only the denoised result, 1 only the sharpened result, 0.5 half and half.
- Processes image batches frame by frame, with the output frame count matching the input.

---

## Load Image Folder (Batch-Load Images into a Batch)

<!-- QG-ORIGIN:BEGIN -->
> **Source**: Original (`QG_LoadImageFolder`) · based on the approach of ComfyUI-KJNodes (GPL-3.0-or-later) "LoadImagesFromFolderKJ", code written from scratch
<!-- QG-ORIGIN:END -->

Load all images in a folder into an image batch at once. Enter the absolute folder path manually and scale by crop / pad / stretch to the given width and height; outputs images, masks, the actual count, and a path list.

```
Folder D:\photos + width 1024 / height 1024 + crop  →  image batch + mask batch + count N + path list
Load limit 8 + start index 2  →  take at most 8 images starting from the 3rd
```

- **Card and Browse folder**: all settings sit in one compact card (Folder / Size / Fit / Range / Subfolders). The folder row has a **Browse…** button that opens a folder browser (drive letters plus Input / Output / Home shortcuts, type or paste a path and press Enter to jump, click a subfolder to enter, ↑ for the parent, current folder shown at the bottom); "Use this folder" writes the path back into the folder field. Pasting a path straight into the card's field also works. Widget order and saved workflows are unchanged.
- **Path**: enter an absolute path; UNC network paths (\\server\share) are rejected. Only jpg/jpeg/png/webp/tga/bmp are recognized.
- **Scaling**: crop fills by center-cropping, pad scales proportionally and center-pads with a neutral background, stretch stretches; if both width and height are -1, the first image's size is used for the whole batch.
- **Mask**: taken from the image alpha channel; images without alpha get an all-zero mask.
- **Auto-refresh**: when images are added, removed, or modified in the folder, the node re-runs automatically, no manual clicking.
- Division of labor with Load Image: that one loads a single image with a mask editor; this one batch-reads an entire folder.

---

## Load Image List (Mixed Sizes, One Image per Item)

<!-- QG-ORIGIN:BEGIN -->
> **Source**: Original (`QG_LoadImageList`) · written from scratch for a user request
<!-- QG-ORIGIN:END -->

Read every image in a folder as a list at its **own original size** — no scaling, no batch stacking: mixed sizes can go down the same single-image chain. Ordinary downstream nodes run once per item, and Export Image saves each result under its original name when the names output is wired into its filename input.

```
Folder D:/photos → image list (one item per picture, original size) + mask list + name list + count N
name list → Export Image (filename input) → saved under original names (clashes get _001)
```

- **Card and Browse folder**: all settings sit in one compact card (Folder / Range / Subfolders). The folder row has a **Browse…** button that opens the same folder browser as Load Image Folder (drive letters plus Input / Output / Home shortcuts, Enter to jump to a typed path, click into subfolders, ↑ for the parent); "Use this folder" writes the path back into the folder field. Widget order and saved workflows are unchanged.
- **Versus Load Image Folder**: that one scales everything to one width x height and stacks a batch (for batch-style chains); this one never resizes and gives one item per picture, for mixed sizes processed one by one and saved under original names.
- **Path and filters**: absolute paths, UNC network paths refused; only jpg/jpeg/png/webp/tga/bmp; sorted by path; load limit, start index and include subfolders work like Load Image Folder.
- **Outputs**: `images` (each [1,H,W,C], EXIF orientation applied), `masks` (each [1,H,W], 1 - alpha, all zero without alpha), `names` (same order, no folders), `count`.
- **Save under original names**: wire `names` into Export Image's `filename` input; the extension follows the export format, clashes become `_001`, `_002` and never overwrite; keep the chain one-in-one-out and in order — the export node raises an error if it receives several images per call.
- **Auto-refresh**: adding, removing or modifying files in the folder re-runs the node.

---

## Export Image List (whole list in one call, saved under original names)

<!-- QG-ORIGIN:BEGIN -->
> **Source**: Original (`QG_ExportImageList`) · written from scratch for a user request
<!-- QG-ORIGIN:END -->

Save a whole list of images **in one call**: wire the image list and the name list in, and every picture is written under its own original name. Division of labor with Export Image: that one is an ordinary node — when a list output is wired to it, ComfyUI runs it once per image; this one receives the entire list at once, so mixed sizes, any count, and a name list aligned item by item all finish in a single execution, suited to the end of a Load Image List chain.

```
image list (Load Image List) → …chain… → Export Image List (images / names) → saved under original names (clashes get _001)
```

- **Card and Browse folder** — all settings sit in one compact card (Format / Quality / Chroma / Alpha / Naming / Prefix / Save to); rows the current format does not use are dimmed and disabled (quality for PNG, chroma unless JPEG); the Save to row has a **Browse…** button that opens the same folder browser as Load Image Folder and writes the folder back on "Use this folder". Widget order and saved workflows are unchanged
- **Whole list in one call** — an `is_input_list` node: it gets all images and all names at once and encodes each frame independently without stacking tensors; an item that carries a batch (`[B,H,W,C]`) is split into one file per frame
- **Naming** — `keep` (default, the original name from the names list, folder and source extension stripped) / `prefix` (`filename_prefix` in front of the original name) / `suffix` (`filename_prefix` after it) / `number` (ignore the names, count `prefix_00001_` like Export Image)
- **Names kept, never overwritten** — a taken name gets `_001`, `_002`; invalid characters become underscores; an empty or dots-only name falls back to numbered naming
- **Count mismatch falls back** — when the names list does not match the images, numbered naming is used and the node output notes "names 2 entries for 4 images"; an unwired names input uses numbered naming directly
- **Format and quality parameters follow Export Image** — `format` JPEG / PNG / WEBP, `quality` (JPEG / WEBP), `chroma subsampling` (JPEG), `transparency handling` (white / black / keep alpha); directory safety, thumbnail previews for custom folders and never-skipped-by-cache work the same
- **Templates** — in `filename_prefix`, `%INDEX%` is the frame position in the whole list and `%BATCH%` the total frames; date/time and `%width%`-style variables work like Export Image. `save_path` templates are resolved once for the whole list
- **Two list outputs** — `images`: the incoming list passed straight through; `files`: absolute paths of the written files, in the same order

| Direction | Name | Description |
|---|---|---|
| Input | `Images` | Image list (wire Load Image List's images output) |
| Input (optional) | `Names` | File name list (wire Load Image List's names output), one name per image |
| Input | `Format` | JPEG / PNG / WEBP |
| Input | `Quality` | 1–100, default 90 (JPEG / WEBP only) |
| Input | `Chroma subsampling` | 4:4:4 / 4:2:2 / 4:2:0 (JPEG only) |
| Input | `Transparency handling` | Composite onto white / composite onto black / keep transparency |
| Input | `Naming` | keep / prefix / suffix / number |
| Input | `Filename prefix` | Word used by numbered naming and prefix/suffix naming; date/time and sequence templates supported |
| Input (optional) | `Save path` | Target directory; empty = `output` |
| Output | `Images` | The incoming image list passed straight through (list) |
| Output | `Files` | Absolute paths of the written files (list) |

> Original. Encoding, directory resolution, templates and exclusive claiming reuse this pack's Export Image implementation, so naming rules and safety policy match exactly.

---

## Load Image

<!-- QG-ORIGIN:BEGIN -->
> **Source**: Original (`QG_LoadImage`) · based on the approach of Goohaitools-comfyui (GPL-3.0) "Load Image", code written from scratch
<!-- QG-ORIGIN:END -->

The official Load Image has two places where you silently lose out: transparent PNGs are flattened to three channels, and the **original color** of transparent areas (usually black) follows into downstream processing, leaving a dirty fringe after compositing a cutout; files without alpha fall back to a **64 × 64 mask** that has nothing to do with the image size.

Transparency is controlled by a single switch:

| Keep Alpha Channel | Image Output |
|---|---|
| Off (default) | Transparent areas composited on white, same as what image viewers show, three channels |
| On | Original four-channel RGBA output |

The mask output is always the same size as the image, with 1 where painted and 0 where not, ready for inpainting.
There are only these two outputs; width, height, and frame count are written below the panel image instead of taking output slots (there used to be a "filename" slot for naming exports — a string node can do that, not worth a wire).

To see the mask area directly on an image, enable **Output Colored Image**: bring out the colors painted in the editor —
**each stroke keeps its chosen color** (one red stroke, one blue stroke, both fine), with density set by the opacity slider in the editor.
Off by default — when off, `IMAGE` is the clean original. The color is burned into the RGB of the finished PNG, while the clean image is taken from a paired copy of the original, so no matter how you paint, color never leaks into the clean output.

| Input | Description |
|---|---|
| `image` | Images uploaded into input, plus generated images from output (marked ` [output]`); upload, drag-and-drop, and the selector all land here |
| `Keep Alpha Channel` | Off: transparent areas composited on white, three channels; On: original four channels |
| `Output Colored Image` | Determined by the three segments in the editor top bar (not a panel toggle anymore): color overlay is colored, the other two store only the mask |
| `upload` | Upload button; only the appearance is hidden, widget order is unchanged |

**Using generated images**: the selector lists images from both input and output. The **Refresh (↻)** button next to Upload re-reads the output folder and selects the newest image — handy for feeding a sampling result back here for masking or cropping without saving it into input first. Output images are marked ` [output]`; thumbnails and the mask editor load them from the correct folder.

Only four things remain on the panel: **filename + upload + refresh, image, crop / clear crop / edit mask, `width × height` + a gear**. The gear now contains only
"Keep Alpha Channel" (related to output format, not part of mask painting). Clicking outside the panel, scrolling the canvas, or pressing Esc collapses it.

**Built-in crop**: click "Crop", drag the four corners to frame the region to keep (drag inside to move it), then click "Apply".
A row of aspect presets sits above the picture while cropping (its own row, never covering the image): Free / 1:1 / 2:3 / 3:2 / 3:4 / 4:3 / 9:16 / 16:9 / 1:9 / 2:1.
While cropping, the top image-picker/upload row and the bottom Crop / Clear Crop / Edit Mask row are hidden so the picture and crop box get the room; they come back when you leave cropping (Apply or Cancel).
Picking one locks that ratio while dragging corners; a rule-of-thirds grid helps composition, and "Free" leaves the ratio unconstrained.
The image and the mask are cropped to the same box, so the output size is exactly the framed area. Once applied, the panel shows the **cropped picture** itself,
and the `width × height` readout switches to the cropped output size. Clicking "Crop" again brings back the full picture for re-framing (Cancel returns to the cropped view);
click "Clear Crop" to restore the full picture. The crop belongs to the current image — switching images invalidates an old box, so it never cuts the wrong one.
"Reset" restores the box to the full image. The crop is stored in the workflow and survives reopening.

**Whether it's colored is decided in the editor while painting** (following Goohai's approach): the three top-bar segments "Color Overlay / Mask Only / Original"
determine the saved result — only Color Overlay burns color into RGB; the other two save only the mask. **On screen, except for the "Original" mode,
what you see is always the colored image**, so "Mask Only" won't leave you staring at black. Which color dot you pick and how much density you drag are also set in the
editor's bottom bar, and are written back to the node along with the output mode when saved.

**The result painted in the mask editor does not enter the image by default.** This also follows Goohai's version: on save, three PNGs are written under `input/clipspace` —
a copy of the original (keeping its own alpha), an opaque colored image (for the editor to sample colors from), and a finished image with the mask in the alpha channel; when read back, the copy's alpha replaces the finished image's alpha, so `IMAGE` is the image before painting and
the mask goes only through `MASK`. Goohai makes "colored or not" two mutually exclusive modes; here there is one switch: off by default,
only when on does it brush the colors and density chosen in the editor into `IMAGE`. Both versions can produce the same colored image; the difference is that
the default here stands on the "clean" side.

**Hole filling happens in the editor, and it's automatic** (Goohai's version is automatic too: check its "Fill Holes", and after each stroke lift it recomputes the fill layer in `setTimeout` without clicking a button). We enable it by default and refill after every stroke lift.

During a stroke you see **the brush strokes themselves**, not the fill layer — Goohai separates them the same way: while drawing, use
`drawingPreviewPaint` (raw strokes), and only after `pointerup` switch to `filledPaint`. So the moment a hole fills in jumps a step; that's an action that only happens after the stroke ends.

It only fills "holes enclosed by the mask": flood fill uses `alpha > 5` as the wall (exactly the same as Goohai), and **the flood fill itself doesn't dilate**, so
the outer edge doesn't get fatter with each fill. Don't raise the wall threshold — at 128, a circle drawn with a soft brush would have its edge treated as "unpainted" because of the
semi-transparent rim, and the flood fill would leak out along the edge (measured with a 100% softness, 200px-wide brush circle: `> 5` fills 41418 px,
`>= 128` fills only 13326 px). Earlier versions dilated 2 pixels before flood fill, which had the benefit of closing a 1px gap at the end of a stroke,
at the cost of the mask getting one ring fatter with every stroke lift; in automatic mode that runs on every lift, a cost we can't afford, so we'd rather under-fill.
The fill is just a **visible layer**: it is recomputed from the raw strokes every time, doesn't count as strokes, undo reverts the stroke itself,
and turning the switch off immediately returns to the hand-drawn appearance.

However, **after computing holes it grows the holes 3 pixels into the strokes** (`growIntoWall`). The boundary between hole and stroke is originally
"solid 255 right against anti-aliased alpha≈6", with a faint gutter between; at 50% preview, especially on white images,
that ring looks like a dashed light mark. Goohai doesn't have this problem because it paints the wall solid too (`rebuildSingleColorFill`
treats everything except "blank outside the wall" as 255), at the cost of hardening the stroke edges. We only fill solid on the **hole side**, leaving the stroke's
soft outer edge as-is. Those extra 3 pixels only grow into pixels that "already have color", never pushing into blank areas to fatten the mask.

The brush cursor ring has **two strokes: a dark base plus a thin white line**; with only the white line, the whole ring disappears on a white image.

**Fills are stored per color, each following its own strokes** (`fillLayers`). Previously "holes of all colors were merged into one image and placed on top of all strokes", so after painting a red circle and filling it, then switching to green on the red block, the green stroke would be completely covered by the red hole. Now each color's holes are grouped with its own color layer, and groups are ordered by
**when that color last had a stroke** — the later group is entirely on top:

| Your painting order | Result |
|---|---|
| Red circle + fill first, then green stroke | Green group painted last, green stroke lies on top of the red hole, visible |
| Green block + fill first, then red circle | Red group painted last, red hole covers the green as well, whole circle turns red |

Holes **only fill areas that were not previously masked**: when opening a finished image, the 9 color layers are fragments split by color, and flood-filling a fragment treats the small gaps between fragments as holes — measured, reopening one finished image once created over 50,000 pixels of false holes, with colors getting whiter each save. Areas that already have a mask are not touched by a single pixel, so repeatedly saved colors stay stable (verified pixel-identical across four saves).

### How to Use the Panel

| Action | Effect |
|---|---|
| Click the selector | Lists images in input, hovering previews on the right |
| Upload / drag a file onto the node | Uploads into ComfyUI's input folder and selects it |
| Right-click → Open in Mask Editor | Uses the **official** mask editor to paint. On save it rewrites the original image's alpha directly; mistakes can't be undone |
| Right-click → Edit Mask (QG-tools) | Uses this plugin's editor (same as below), saves a new file, leaves the original byte-for-byte untouched; also available in the right-click menu of core `Load Image` / `Load Image (Output)` |
| Click the "Keep Alpha Channel" capsule | Toggle four channels / white compositing |
| Click "Crop" | Drag the four corners to select, drag inside to move; "Apply" crops image and mask, "Reset" restores the full image, "Cancel" discards |
| Click "Clear Crop" | Remove the crop and restore the full image (appears only after cropping) |
| Click "Edit Mask" / double-click the image | Opens the mask editor to paint a mask directly on this image |
| Drag the node's left/right edges | Preview widens with it; height is a constant 200px, independent of the image |

The green layer on the panel is only a hint of the "mask range", unrelated to the output color; to change the output color and density, use `Mask Color` / `Mask Opacity` on the right, or pick directly in the editor (written back to these two controls on save).
The color dots in the editor are the **brush color**: click red to paint red, blue to paint blue, one color per stroke in the finished image.

**The core `Load Image` and `Load Image (Output)` also have "Edit Mask (QG-tools)" in their right-click menu**,
using the same editor: the finished image is saved to `input/clipspace/`, the node value is changed to that finished image, and the original is untouched.
`Load Image (Output)` is often used to feed the previous round's generated result; now you can mask it without first copying it into input.
(That node's dropdown won't show the finished image's name — the value is written in directly; the core only checks whether the file exists,
so it still works.)

### Mask Editor

Clicking "Edit Mask" (or double-clicking the image) opens a full-screen editor with brush, eraser, box, three sliders for width / softness / opacity,
undo/redo, clear, invert, auto-fill holes, and a nine-color palette (which is also the brush color); brush usage follows the same scheme as the Image Compare eraser
(`[` `]` change width, `Shift` + `[` `]` change softness, hold `Alt` + right-drag to adjust, right-click or `Ctrl`
to use the current brush in reverse). **Brush width is fixed at 50px on every open and softness defaults to 0** (hard brush): it does not scale with image size,
hard edges are easier to align when cutting hair or collars; adjust upward yourself if you want softness or a different width.

**Box** (third tool in the toolbar, or press `M` / `F`): drag a rectangle and release to fill the whole area into the mask — faster than painting along edges when you want to enclose a whole region. During the drag there's a **live dashed preview box**: yellow is the start point, white (red when erasing a box) is the end point, and the box shows width × height in original-image units directly; the mask isn't modified until you release. Hold `Shift` for a square; right-click or `Ctrl` + drag subtracts a rectangle. The box has hard edges and ignores brush width and softness; its color follows the current color dot, and undo/redo works as usual. Switching to the box tool **automatically turns off "Auto Fill Holes"** (otherwise it refills the rectangle you just subtracted), and restores your original setting when you switch back to the brush.

**Scroll wheel zooms the image, hold Space or middle-drag to pan** (same as Goohai: the wheel anchors at the pointer, 0.05 ~ 12×).
Zooming only changes the image's CSS transform; the mask bitmap isn't recomputed by a single pixel, so it stays smooth when zoomed in; strokes still land under the
pointer, and the more you zoom in the easier it is to cut fine details.

| Display Mode | What You See |
|---|---|
| Display: Color Overlay (default) | Mask area covered with the current color, density set by the opacity slider in the bottom bar |
| Display: Mask Only | Base image dimmed, mask area pure white |
| Display: Original | No mask drawn, for checking alignment |

**Saving writes two files to `input/clipspace/`, leaving the original untouched.** The official mask editor burns the mask back into
the original and overwrites the file in input (the `[input]` at the end of the filename is just a path hint, not part of the filename),
so one mistake destroys the original; here the original is always there, and to start over you just go back to the original and paint again.

| File | Content |
|---|---|
| `qg-src-<timestamp>.png` | Copy of the original, only to keep its own alpha |
| `qg-painted-<original-name>-<timestamp>.png` | Finished image: RGB is the picture, alpha is the mask |

The two files are paired by the same 13-digit timestamp (`PAINTED_NAME` in `qg_load_image.py`). When read, the alpha in the finished image
is replaced by the copy's alpha, so `IMAGE` is the image before painting and the mask appears only on `MASK`.
The finished image's name carries the original filename just to make it recognizable to humans; no separate output slot for it.

**The preview in the node and the base image in the editor show the copy, not the finished image.** The finished image's alpha is the mask,
and as soon as a browser renders it the mask area becomes transparent — so everywhere we need to "see the picture" we use the copy, and read the mask back
from the finished image's alpha. That's how second-time editing continues from the previous mask.

**The mask range is shown in the preview as a fixed semi-transparent green layer** (`42, 210, 112` @ 50%, just a hint layer,
not tied to the output color), drawn only on the node panel's canvas; the source file isn't changed by a single byte. This layer and the original
are two stacked layers: the original displays normally, and the canvas on top draws only painted areas, transparent elsewhere.
**No PNG encoding** — earlier versions composited the two layers into one image and called `toBlob`; encoding a 1-megapixel image alone took
1.1 seconds (90ms even warm), and that image was only so the browser could immediately decode it back for display. The official core's mask
editor uses the same approach: the mask is a separate canvas layer, stacked via `opacity` / `mixBlendMode`, and changing color writes only three RGB bytes.

> Goohai uses the same set of practices (it has three `painted-*` files); the difference is that we write only two, and the original
> copy is only read for alpha, not used in the output. Its green preview uses another approach: three `<img>` layers stacked, with the green layer directly
> reusing the original image URL plus a series of CSS `filter` rules for tinting, and the top "image with holes cut out" serving as the mask.

The preview height is **a constant 200px**, regardless of the image's size or aspect ratio — pick a 2560 × 3413 portrait and
the node won't stretch into a tall thin strip. The image scales proportionally to fit inside its frame (`object-fit: contain`),
with no cropping and no change to the node size. To look closer, double-click into the mask editor, which is full-screen.
Both canvases use the same panel: classic canvas and Nodes 2.0 both work.

### Inputs / Outputs

| Output | Description |
|---|---|
| `IMAGE` | The image itself. By default the image before painting (mask doesn't enter the picture); with "Output Colored Image" on, the multi-color from the editor is brought out. Three channels when "Keep Alpha Channel" is off |
| `MASK` | 1 where painted, 0 where not; always the same size as the image |

Only these two. Width, height, and frame count are already written below the panel image (`1036 × 584`), and the filename can be obtained
with a string node — making them output slots just means more wires on the canvas.

---

## Set Alpha (write transparency on the whole image or inside a mask)

<!-- QG-ORIGIN:BEGIN -->
> **Source**: Original (`QG_SetAlpha`) · based on the approach of ItsGemTools (MIT) "Set Image Alpha / Set Masked Alpha", code written from scratch
<!-- QG-ORIGIN:END -->

Write a constant alpha into an image. Without a mask the whole picture gets that value; with a mask, masked pixels get **Alpha** and the rest get **Outside Alpha**, and a partly transparent mask gives a partly transparent result.

```
Load Image ──→ [Set Alpha] ──→ save / preview
                  mask ← optional, limits the change to that area
```

Outputs the RGBA image, the alpha it wrote as a MASK, and the value itself.

---

## Skin Beauty (eight sliders for skin)

<!-- QG-ORIGIN:BEGIN -->
> **Source**: Original (`QG_SkinBeauty`) · based on the approach of ItsGemTools (MIT) "Skin Beauty", code written from scratch
<!-- QG-ORIGIN:END -->

Frequency-separation smoothing plus soft skin-tone detection, so texture is kept while blemishes are softened. The mask is a YCbCr skin-tone test, so hair and background are not smeared.

---

## Color Calibrator (match an edited image back to the source)

<!-- QG-ORIGIN:BEGIN -->
> **Source**: Original (`QG_ColorCalibrator`) · based on the approach of ItsGemTools (MIT) "GemColorCalibrator", code written from scratch
<!-- QG-ORIGIN:END -->

Compares a base image with an edited copy and applies the difference back onto the base, optionally limited by a mask. Useful when an AI pass shifts the colours of an untouched area.

---

## Mask Invert (swap black and white)

<!-- QG-ORIGIN:BEGIN -->
> **Source**: Original (`QG_MaskInvert`)
<!-- QG-ORIGIN:END -->

Flips a mask: white becomes black, black becomes white, and partial values flip symmetrically (0.25 → 0.75).

- **Strength**: 0 returns the original, 1 fully inverts, 0.5 collapses everything to mid-grey.
- Batch frames are inverted one by one; out-of-range values are clamped to 0..1.
- Unlike the `subtract` mode of Mask Blend, this needs no all-white second input.

---

## Image To Mask (luminance / channel / alpha / colour)

<!-- QG-ORIGIN:BEGIN -->
> **Source**: Original (`QG_ImageToMask`)
<!-- QG-ORIGIN:END -->

Builds a mask straight from a picture, filling the gap where a mask could only come from a detector or another mask.

| Source | What it reads | Typical use |
|---|---|---|
| luminance | Rec.709 luma | white-on-black shapes, bright areas |
| red / green / blue | a single channel | single-colour marks |
| max_channel | brightest channel per pixel | saturated shapes that are dark in luma |
| alpha | the image's own alpha | transparent PNG outlines; all white when there is none |
| color_range | distance to a target colour | flat / green-screen backdrops |

- **Threshold + Softness** give a hard or a feathered cut; **colour range** uses **Tolerance** instead (0 keeps only exact matches).
- **Invert** runs after the cut, before **Blur** (a gaussian feather in pixels).
- The colour is `#RRGGBB` or `#RGB`; a typo raises an error instead of silently turning grey.

---

## Image Blend (eleven blend modes)

<!-- QG-ORIGIN:BEGIN -->
> **Source**: Original (`QG_ImageBlend`) · based on the approach of W3C Compositing and Blending Level 1 (W3C Specification) "blend modes (multiply / screen / overlay / soft-light ...)", code written from scratch
<!-- QG-ORIGIN:END -->

Blends two images pixel by pixel, without needing a mask.

- Modes: normal, multiply, screen, overlay, soft light, hard light, darken, lighten, difference, add, subtract.
- **Opacity** scales the effect (0 returns the background); an optional **Mask** limits it to an area.
- **Size Match** resizes the foreground by default, or the background, or raises an error.
- Single frames repeat across the batch; the output is always three channels.

---

## Channel Split (R / G / B / Alpha)

<!-- QG-ORIGIN:BEGIN -->
> **Source**: Original (`QG_ChannelSplit`) · based on the approach of ComfyUI_LayerStyle (GPL-3.0-or-later) "LayerUtility: ImageChannelSplit / ImageChannelMerge", code written from scratch
<!-- QG-ORIGIN:END -->

Splits an image into three single-channel images plus an alpha MASK.

- Colour outputs are single-channel images; alpha is a MASK you can feed into Set Alpha, Mask Blend or a sampler.
- An image without alpha yields an all-white mask (opaque), not an all-black one.
- 1-channel input feeds all three outputs; 2-channel input is read as grey + alpha.

---

## Channel Merge (R / G / B + optional Alpha)

<!-- QG-ORIGIN:BEGIN -->
> **Source**: Original (`QG_ChannelMerge`) · based on the approach of ComfyUI_LayerStyle (GPL-3.0-or-later) "LayerUtility: ImageChannelSplit / ImageChannelMerge", code written from scratch
<!-- QG-ORIGIN:END -->

The reverse of Channel Split: three greyscale images (plus an optional mask) become one RGB or RGBA image.

- Unconnected channels are filled with **Fill** (0 black, 1 white); a 3-channel input contributes the average of its channels.
- **Keep Alpha** writes the mask as channel 4; off gives plain RGB.
- Inputs that differ in size are resized to the first connected channel; a Split → Merge round trip is bit-exact.

---

## Latent Scale (resize a LATENT in place)

<!-- QG-ORIGIN:BEGIN -->
> **Source**: Original (`QG_LatentScale`)
<!-- QG-ORIGIN:END -->

Scale a LATENT without decoding it to pixels, so the noise layout and the seed stay meaningful.

```
Latent ──→ [Latent Scale] ──→ Latent ──→ KSampler
             mode / factor / interpolation
```

- **Modes**: multiply both edges by a factor, set an exact pixel size, or give a long-edge target while keeping the aspect ratio.
- **Interpolation**: bilinear, nearest, bicubic, area, bislerp and lanczos; the last two are smoother but slower.
- **Align cells** rounds the latent size down to a multiple of N latent cells.
- Outputs the pixel width and height as well. Every other latent key (including the downscale ratio) is preserved; video latents keep their time dimension.

---

## Latent Crop (pixel or 0..1 coordinates)

<!-- QG-ORIGIN:BEGIN -->
> **Source**: Original (`QG_LatentCrop`)
<!-- QG-ORIGIN:END -->

Cut a region out of a LATENT without a decode / re-encode round trip.

```
Latent ──→ [Latent Crop] ──→ Latent ──→ KSampler
             X / Y / width / height
```

- **Coordinates** are pixels by default (converted to latent cells internally); normalized mode reads all four values as 0..1 fractions of the source.
- **Out of bounds**: clamp keeps only the overlapping part; pad black keeps the requested size and fills the rest with zero, including negative origins.
- **Align cells** rounds the crop size down to a multiple of N latent cells, and the pixel width and height are returned.

---

## Text Condition (boolean from text content)

<!-- QG-ORIGIN:BEGIN -->
> **Source**: Original (`QG_TextCondition`)
<!-- QG-ORIGIN:END -->

Feeds If / Else with a boolean derived from text, which the pack previously could only get from a numeric comparison.

```
Text ──→ [Text Condition] ──→ Boolean ──→ [If / Else]
           pattern / mode
```

- Modes: contains, not contains, equals, starts with, ends with and regular expression.
- Case-insensitive by default; **Invert** flips the final answer.
- Regex uses `re.search`; a bad pattern raises an error instead of silently returning false, so a workflow cannot take the wrong branch unnoticed.

---

## Moved: Save Video → ComfyUI-QG-VideoTools

> **Note**: `QG_SaveVideo` (Save Video) has been **removed** from this pack and moved to the standalone plugin **[ComfyUI-QG-VideoTools](https://github.com/live1617/ComfyUI-QG-VideoTools)**. The node ID stays `QG_SaveVideo`, the category is now `QG-VideoTools/Video`, and the parameters (fps / container / codec / quality / filename prefix) and behaviour are unchanged, plus an in-UI video preview.

- **Existing workflows**: workflows that still contain Save Video keep working after installing ComfyUI-QG-VideoTools; without it the node shows as missing.
- **Install**: `cd ComfyUI/custom_nodes && git clone https://github.com/live1617/ComfyUI-QG-VideoTools`, then restart ComfyUI.
- This pack no longer ships a video output node; all other nodes and workflows are unaffected.

---

## Image Crop + Rotate + Pad (Crop + Rotate + Pad)

<!-- QG-ORIGIN:BEGIN -->
> **Source**: Original (`QG_ImageCropRotatePad`) · based on the approach of ComfyUI-AusBoss (MIT) "Image Crop + Rotate + Pad 🆎", code written from scratch
<!-- QG-ORIGIN:END -->


Load an image and perform **one** rotation / crop / pad in the editing panel on the node, outputting a straightened, padded canvas
plus a mask marking "where generation should happen".

### How to Use the Panel

| Action | Effect |
|---|---|
| Drag the image | Pan the image inside the viewfinder |
| Drag corners / edges | Change the crop box |
| Rotate | Rotate clockwise (`rotation_degrees`, -180 ~ 180) |
| Drag canvas edges | Add a `fill_color` border to that side (what you drag out is the padding) |
| Ratio | `crop_aspect_ratio`: lock the crop box ratio, `free` for any, `source` to follow the original |

Changes made in the panel are written straight back to node parameters, so saving, undo, and API calls all go through ComfyUI's native paths.

### What's in the Mask

`mask` white areas are where "the model is allowed to paint":

- Padded edges (padding);
- Empty corners left by rotation;
- Areas that are **see-through** in the original (pixels with solidity below 90%, e.g. transparent fringes left by cutouts).

If you don't want transparent areas treated as regions to generate, set `painted_area` to `keep picture` — the underlying content is kept as-is,
marked only by the mask.

### Stitcher

`stitcher` is a set of instructions on "how to paste the generated result back onto the original"; connect it to a downstream stitching node
(AusBoss's Stitch Inpaint, or a similar node ported into this plugin in the future) to align and paste automatically.
`stitch_blend` controls the width of the transition band when pasting back, and `stitch_grow` controls which way the paste boundary shifts.

### Regular Sizes

`canvas_multiple` (Divisible by) rounds the output width and height up to a multiple of it: the side with padding gets a few more pixels,
the side without padding is cropped by a few (half from each side). Set this for models needing divisibility by 8/16/32; `1` = off.
`resize_to_megapixels` + `megapixels` can further scale the result to a given pixel budget (same semantics as core's
Scale Image to Total Pixels).

### Inputs / Outputs

14 required + 7 optional, all parameters on the canvas; some commonly used ones on the image
(e.g. rotation, crop, padding) are hidden in the panel so they don't crowd the node.

| Output | Description |
|---|---|
| `image` | The transformed image |
| `mask` | Areas to generate (padding / rotation corners / transparent areas) |
| `stitcher` | Stitcher (for pasting back onto the original) |
| `original` | The original image before transformation |
| `width` / `height` | Output dimensions |
| `prompt_image` | Prompt image for the model (with an indication of areas to generate) |

### Custom Ratio Presets (Optional)

Copy `qg_presets_example.json` from the plugin root to `qg_presets.json` and edit it to add your own `W:H` entries to the ratio dropdown.
A bad entry in the file only produces a warning once and is skipped, without affecting node registration.

---

## Layout Box

<!-- QG-ORIGIN:BEGIN -->
> **Source**: Original (`QG_LayoutBox`) · merged from the author's own older plugin ComfyUI-QG-LayoutBox (GPL-3.0-or-later) "QG 布局框（画板·四输出）"
<!-- QG-ORIGIN:END -->

Draw boxes on a board or over a background picture and get four outputs at once: a preview, pixel boxes, a mask, and layout `elements` (ready for the official FLUX 3 Image Layout Prompt); the node itself neither composes prompts nor picks a model.

> Merged on 2026-12-22 from the author's own older plugin ComfyUI-QG-LayoutBox (the node class and geometry were already written in-house). The node id changed from `QGLayoutBox` to `QG_LayoutBox`; for old workflows replace the class name in the workflow JSON with `QG_LayoutBox` or reconnect the node.

### How to Use

| Action | Effect |
|---|---|
| Left-drag on empty space | Draw an object box |
| Right-drag on empty space | Draw a text box (on-image text) |
| Drag inside a box / drag edges or corners / drag the top knob | Move, resize, rotate (hold Shift to rotate in 5° steps) |
| Double-click a box / Delete / arrow keys | Open the edit card for description and text / delete / nudge |
| Toolbar | Grid toggle, ↙↗ fullscreen editor, clear, ⚙ settings (grid size); no board view zoom, the wheel goes back to the main graph canvas |
| Hover the trash icon at a box's bottom-right | Delete that box |

A newly created node defaults to **430×645**, the same size as **Load Image**, so the two line up when placed side by side (minimum width remains 420).

The board sits inside a **dark rounded frame** (`#0b0f10` with a subtle teal-grey border, matching the official bounding boxes widget). The **logical canvas** (the picture's real size, or the connected/widget `width`/`height` when no picture is connected) fits it by its long edge, centred at its own aspect ratio with no stretching; the picture is laid at **55% opacity over the dark base** so the boxes and labels stay readable, leaving the dark background visible on the sides. Dragging the node edge resizes the board along with it. There is no board view zoom. Boxes, grid, dragging and pixel conversion still use the picture's real size as the logical canvas, so swapping pictures or editing boxes keeps working.

Boxes, number tags, description text, drag handles, rotation knobs, colour strips and the trash icon are all **drawn with DOM/CSS** rather than canvas bitmaps (matching the reference layout box). `--qg-u = 1 / main graph zoom` keeps those markings at a constant screen size at any graph zoom.

When you zoom the node on the main graph canvas, box outlines, number tags, handles and grid dots stay at a **constant screen size**: zooming the node never scales the markings with it, and grid dots are hidden once their on-screen spacing drops below 5px.

Click the **↙↗ fullscreen button** next to Grid to open the fullscreen editor (matching the official Bounding Boxes dialog): a top toolbar with Grid / Undo / Redo / Clear all / Close (Ctrl+Z / Ctrl+Y supported), the aspect-fitted board on the left, and **one editor card per box** on the right (box number & delete, Object/Text, on-image text, description, palette, rotation; a drag hint when empty) plus grid size. Drawing, dragging and card edits share the exact same layout data and write straight back to the `layout` widget; press **Esc**, click **Close ✕**, or click the backdrop to exit and restore the original node size and graph zoom factor.

### Inputs and Outputs

| Item | Description |
|---|---|
| `background` | Optional background picture; its size decides the canvas size, and preview, boxes and mask all follow |
| `bboxes` | Optional existing boxes (pixel boxes / 0-1000 grid elements / JSON text) laid out on the board, taking priority over the board |
| `width` / `height` | Dedicated `Width` / `Height` input sockets on the left (accept upstream integers); when a background picture is connected or either width/height input is wired, the node's `Canvas width` / `Canvas height` widgets are both hidden without changing the node height — only the board changes size. With a background picture the canvas still follows the picture's real size |
| `layout` | Hidden layout JSON written by the board automatically; no need to edit |
| Output `preview` | Board preview with numbers and text |
| Output `bboxes` | Pixel boxes on the canvas (double frame, compatible with the official Bounding Box type) |
| Output `mask` | Mask that is white inside every box, ready for inpainting |
| Output `elements` | 0-1000 grid prompt elements, ready for the official FLUX 3 Image Layout Prompt |

---

## Outpaint Board (Outpaint Canvas)

<!-- QG-ORIGIN:BEGIN -->
> **Source**: Original (`QG_OutpaintBoard`) · based on the approach of Goohai's toolbox Goohaitools-comfyui (GPL-3.0) "Outpaint Board (Visual)", code written from scratch
<!-- QG-ORIGIN:END -->

Expand the canvas outward while producing a mask marking "where painting is needed". The expanded dimensions, mask, and preview stay in sync,
source image pixels are copied in, **never resampled**, and the image stays pinned in place — so the portion of the output belonging to the original is bit-for-bit identical to the input.

### How to Use the Panel

| Action | Effect |
|---|---|
| Click outside a border edge | That side snaps to the mouse position (clicking below the image only changes the bottom padding; clicking outside the bottom-right corner changes both bottom and right) |
| Drag a border | Continuously change that side; dragging out expands, dragging back shrinks |
| **Drag border + hold Shift** | **The opposite side expands/shrinks by the same amount (symmetric outpainting)**: drag left and right change equally, drag a corner and all four edges pair up; holding Shift while dragging in the padding strip / outside the canvas also works symmetrically; pressing/releasing Shift mid-drag takes effect immediately (the inside of the canvas gets a cyan outline to show Shift was detected) |
| Click an existing padded area | That side's padding retracts to the mouse position (expanded areas can be shrunk back) |
| Scroll wheel | Zoom the preview anchored at the mouse. **This is the only direct zoom method** |
| Middle-drag | Pan the canvas to see details; the source image can't be dragged out of the preview area |
| Toolbar dropdown | `Fit` (default) / 12.5% / 25% / 50% / 100% |
| Toolbar gear | Parameters tucked into a floating panel on the right, so the node doesn't grow tall with controls |

**Zoom is pinned while expanding**: a click or drag only changes the canvas; the image's position and size on screen don't move.
The visible range is the limit — to expand further, zoom out with the wheel first.

### Three Size Rules (Fixed Order)

1. **Units** — `pixels` applies pixels in all four directions; `percent` uses width for left/right and height for top/bottom.
2. **Long-side limit** — when `max_output_side > 0`, **only padding is trimmed; the image is neither cropped nor scaled**.
   If the original itself already exceeds the limit, all padding is cancelled and a note is printed, rather than silently cropping the image.
3. **Divisor** — when `divisible_by > 1`, canvas width and height are **rounded up** to a multiple of it, with the extra added at the right and bottom,
   still leaving the image untouched.

### Outputs

| Output | Description |
|---|---|
| `image` | The padded canvas, ready for VAE Encode |
| `mask` | Padded areas = 1.0, original area uses the input mask (0 if unconnected) |
| `has_padding` | True only if padding was actually added on any side; can be used to skip downstream nodes |

### Differences from Common Similar Implementations

| Aspect | This Node | Common Implementations |
|---|---|---|
| Zoom while expanding | Pinned, only wheel / dropdown can change it | Auto-shrinks with the canvas |
| Shrinking | Click or drag can retract expanded edges | Expand only |
| Parameter location | Tucked into a floating panel on the right | Laid out on the panel |
| Accent color | Amber orange `#FFA23A` | Cyan |

---

## LoRA Switch Stack

<!-- QG-ORIGIN:BEGIN -->
> **Source**: Original (`QG_LoraSwitchStack`) · based on the approach of ComfyUI-AusBoss (MIT) "LoRA Loader 🆎", code written from scratch
<!-- QG-ORIGIN:END -->

**LoRA Switch Stack** (Chinese UI `QG LoRA堆`) uses the same stack format as LoRA Loader, except **each row's toggle can be connected**: the small dot to the left of a row is that row's boolean input; connect a switch, a comparison, or any boolean source and the row follows the wire; leave it unconnected and the row's own toggle still decides.

```
Switch node ──┐
           ├─→ [Row 1 ◉] detail.safetensors  ◀ 0.80 ▶
           └─→ [Row 2 ◉] style.safetensors   ◀ 0.60 ▶
```

- **See on/off at a glance**: each row is wrapped in a 1px rounded thin border — green = on, gray = off (row dimmed, name struck through with a thin line), cyan = controlled by an external boolean but the frontend can't read the value. Rows with a connected wire get an extra cyan dashed ring around the toggle and are read-only; when the boolean source's value can be read (e.g. QG Boolean Switch), it is drawn with the **actual on/off** state instead of always pretending to be on. **When the same LoRA is selected twice, those rows' borders turn yellow** (on/off is still shown by the toggle color) to remind you to remove duplicates.
- **Works in both classic mode and Nodes 2.0 (Vue rendering)**: adding rows, deleting rows, dragging strength, toggling, and the trigger-word card all behave the same in both rendering modes.
- **Up to 24 rows**, and each row's toggle (on_1..on_24) can be controlled externally by a wire from the graph. The row count follows only the rows **in use**: a newly dropped node has zero rows, shows no "empty row", and doesn't automatically leave a spare empty row at the end. Clicking **"+ Add LoRA"** at the bottom **opens the LoRA list directly**; pick one to add a row (cancel with Esc and no blank row is left). At 24 rows the button reads "All 24 rows shown" and adds no more; clicking `×` at the end of a row **deletes that row**, later rows shift up automatically, no blank row is left in the middle, and any toggle wire connected to the row goes with it.
- Strength is the **"◀ 0.80 ▶"** at the end of the row: clicking the left/right arrows changes by ±0.05, **holding repeats** (going from 1.00 to 2.00 doesn't take twenty clicks); the middle value can still be dragged left/right (4 canvas pixels per 0.05 step) or **clicked to type an exact value**. Holding Shift changes the CLIP strength; fine-tuning by 0.01 means "start dragging, then hold Ctrl", or just type it. The thin line below the value is the strength bar, with 0 in the exact middle; when model and CLIP strengths differ it displays as `3.00/2.20`, automatically shrinking the font so it doesn't hit the arrows. These step sizes and bounds share one definition with LoRA Loader in `web/shared/lora_stack.mjs`, so changing one updates both.
- The small square icon at the end of a row is that row's trigger-word card: file-bundled / Civitai / trigger words (words you added); click a word to add it, add your own words on the spot, and delete them one by one; selected words are highlighted in cyan in the word list instead of being listed in a separate block. The card is now landscape, with a thumbnail on the left and the title, base model, editable suggested strength, and word list grouped on the right; at the bottom, like the loader's ⓘ, you can **look up Civitai** (compute the hash, save info, and save a preview image along the way), and once there are words they automatically go into the `triggers` output. Both cards share the same lookup chain, word splitting, LoRA info reading, and selector filtering implementation in `web/shared/`, so changing one updates both.
- Filling in bounds for suggested strength **hard-limits** that row's model strength and CLIP strength: dragging, arrows, manual typing, and batch multipliers are all clamped into the range; an empty bound still uses the global limit. Out-of-range values already in a saved file aren't silently rewritten; they get clamped the next time you adjust them.
- "Settings" in the title-bar gear shares the same preferences as LoRA Loader: default strength, strength step, separate model / CLIP strength, strength bars, trigger word separator, missing-file policy, hide extension / folder names, Civitai button and images, long-name truncation, scrub strength on the name, and preview thumbnails — 13 items in all. Only "Separate model / CLIP strength" is saved per node rather than into the shared preferences. The gear menu also has **"Absorb chain LoRAs"** (click the text to run): it walks up and down the model chain, moving LoRA loaders encountered along the way into this stack and bypassing them, without changing the output (sharing one implementation with the loader's feature of the same name); if any row has an external toggle or strength wire, absorption is refused and you're asked to disconnect first, to avoid rewiring to the wrong row after reordering. Every item in the gear menu runs by clicking its text; there's no "Open" button on the right anymore.
- With "Preview thumbnails" on, besides hovering a LoRA in the selector, **hovering a row's name right in the node** also pops up that row's preview image (same as row-name hover in LoRA Loader); it auto-hides when dragging strength, dragging rows, or moving the mouse away.
- Shares the trigger-word library and missing-file detection with LoRA Loader; the same stack produces the same result in both.

### Stack Tools (11-12 First-Layer Extension)

**Right-click on the node → "Stack Tools (Presets / Strength)"** opens a floating panel with all four features, either inside it or in the row-end trigger-word card:

| Feature | How to Use |
|---|---|
| **Stack presets** | Name the current LoRA combination and save it for reuse across workflows; load and delete in the panel. Stored in the user directory `QG-tools/lora_stack_presets.json`, same name overwrites, empty stacks aren't saved |
| **Global strength multiplier** | Enter `0.8` and click "Apply to Stack" to multiply both model and CLIP strength of every named row by 0.8; empty rows untouched. Written back to each row at once; to undo, apply the reciprocal or load a preset |
| **Base model badge** | At the top of the trigger-word card opened by the T icon at the end of a row, the LoRA's declared base model is shown (e.g. `SDXL`, `Flux`), so a wrong base model is obvious at a glance |
| **One-click suggested strength** | In the same card, your saved suggested range is shown with an "Apply Midpoint" button; click to set both strengths of that row to the midpoint |

These four features **add no nodes and change no node interface**, so existing workflows and saved files need no changes. For full steps, screenshots, and FAQ see 📖 [LoRA Stack · Stack Tools Guide](https://github.com/live1617/ComfyUI-QG-tools/blob/main/docs/lora-stack-tools.md).

**Right-click on any row** brings up a **row action menu** in ComfyUI's native style (no button at the row end anymore): insert a blank row above/below, move up, move down, duplicate this row, remove this LoRA, delete all LoRAs (red, requires confirmation). On insert, later LoRAs and their `on_N` external control wires shift back together; moving up/down swaps both wires together, so toggles don't get mismatched to another row; the first row can't move up and the last can't move down, with disabled items grayed out. The original one-click delete `×` is kept.

The same right-click menu also has a parallel **"Delete (Row / Preset)"** item; click to expand a submenu: delete blank rows, delete duplicate rows (keep the first), clear the whole stack, delete saved presets. No need to open the panel or click the tiny `×` at each row end; when deleting rows the `on_N` external control wires move forward with them, so no mismatch. On phones there's no hover, so the submenu expands on tap.

> This change touched the backend (new preset endpoints), so **ComfyUI needs one restart**; after that a normal browser refresh is enough. The delete menu is a pure frontend addition, so refreshing is enough when updating just that.

---

## LoRA Loader

<!-- QG-ORIGIN:BEGIN -->
> **Source**: Original (`QG_LoraLoader`) · based on the approach of ComfyUI-AusBoss (MIT) "LoRA Loader 🆎", code written from scratch
<!-- QG-ORIGIN:END -->


One node manages a whole stack of LoRAs: connect `MODEL` (optionally `CLIP`), list all the LoRAs you want below,
and output the patched model plus a line of trigger words.

### What's in Each Row

| Control | Purpose |
|---|---|
| Drag handle | Hold and drag up/down to change the order in which LoRAs are applied |
| Toggle | Temporarily bypass this row without deleting it |
| Name / selector | Click to open the search box and pick a file; overly long names are truncated per settings |
| Strength | Drag left/right directly on the name to adjust, or click into the number box; a center-zero strength bar sits beside it |
| ⓘ | Hover for preview image, base model, trigger words, and optionally look up Civitai |

### Trigger Words

Each LoRA's trigger words are automatically collected, **deduplicated**, and joined with `trigger_separator` (default `, `) into one `triggers`
output, ready for your prompt. You can also **manually enter your own trigger words** for any row.

There are two deliberate design choices:

- Setting a row's strength to **0** still **keeps its trigger words** — so comparing "with / without this LoRA" only requires changing the weight, not the prompt.
- A row **skipped because its file is missing** contributes no words.

### Save the Stack as a Template

The ▤ button in the strength-bar row saves the current whole stack as a named template (stored locally in the browser).
Afterwards, open ▤ on any LoRA Loader to apply it with one click, or delete it.

### Absorb LoRAs on the Model Chain

**Absorb chain LoRAs** in the gear menu walks up and down this node's model chain, merging all LoRAs from other LoRA loaders
encountered along the way (including nodes from plugins like rgthree, JPS, and Pixaroma) into this node, then bypassing those nodes automatically —
**the output is completely unchanged**, the whole stack is just centralized in one place.

This requires that those nodes' LoRAs are not dynamically connected via wires (e.g. rgthree's Power Lora Loader with external inputs);
in that case the menu prompts you to disconnect first. The stack also has a row limit; when exceeded, you're asked to clean up a few rows first.

### Inputs / Outputs

| Direction | Name | Description |
|---|---|---|
| Input (required) | `model` | The diffusion model to patch with LoRAs |
| Input (required) | `loras` | Serialized LoRA stack, **managed by the panel** — edit rows, don't change this value |
| Input (optional) | `clip` | If unconnected, CLIP strength is ignored |
| Input (optional) | `trigger_separator` | Separator between trigger words, default `, `; changed in the gear menu, hidden on canvas |
| Input (optional) | `on_missing` | What to do when a file is missing, see below |
| Output | `model` | Model with all enabled LoRAs applied in row order |
| Output | `clip` | CLIP processed the same way |
| Output | `triggers` | Trigger words of all enabled rows, deduplicated and joined into one string |

### When a File Can't Be Found

- If a LoRA was **only moved** (still in the `loras` directory, in a different subfolder), it is found automatically by filename at runtime; nothing to do.
- If it's **really missing**, the default is to **raise an error and stop before sampling**, naming the file in the error message —
  unattended or scripted runs won't silently apply one fewer LoRA.
- To just warn on the console and skip that row, turn off **Stop on missing LoRA** in the gear menu
  (corresponds to `on_missing: "skip"` in API calls).

### Settings

The gear button holds preferences for this node type, stored locally in the browser and following all your workflows:

| Setting | Default | Purpose |
|---|---|---|
| Default strength | 1.0 | Initial strength when a new row is added |
| Strength step | 0.05 | Step for dragging and arrow keys (always 0.01 with Shift held) |
| Separate model / CLIP strength | Off | Show two strength boxes per row, controlling model and CLIP separately |
| Strength bars | On | Center-zero strength bar after the name (cyan right = positive, red left = negative) |
| Trigger word separator | `, ` | Separator used to join the `triggers` output |
| Stop on missing LoRA | On | When off, missing files only warn and are skipped |
| Hide file extension | On | Don't show `.safetensors` in names |
| Hide folder names | On | Show only the filename (full path still in the tooltip) |
| Civitai lookup button | On | Provide a "Look up Civitai" button in the info card |
| Long names | end | How to truncate long names; `middle` preserves trailing numbers |
| Scrub strength on the name | On | Drag left/right on the name to change strength (single click still opens the selector) |
| Preview thumbnails | On | Show a preview image when hovering the selector |

---

## Triple Loader (Three-in-One Loader)

<!-- QG-ORIGIN:BEGIN -->
> **Source**: Original (`QG_TripleLoader`) · from the author's own plugin ComfyUI-TripleLoader (MIT) "TripleLoader", merged in
<!-- QG-ORIGIN:END -->


Combine **diffusion model + text encoder + VAE** into one node: select each once,
and get three standard outputs `MODEL` / `CLIP` / `VAE`, ready to connect to a sampler. What used to be three nodes with three dropdowns to keep in sync
is now one panel.

- **Not tied to a model family** — underneath are ComfyUI's three native loaders; the file list in the dropdown, weight type, CLIP type, and load device are all read live from the local machine at startup, so Qwen-Image / Flux / SD series all work as usual;
  options follow ComfyUI upgrades automatically, no plugin update needed
- **Full paths in the dropdown, short names on the node** — the dropdown shows full paths to distinguish files with the same name;
  after selection only the filename remains on the node so it won't widen it (the stored value is still the real path, unchanged)
- **Old workflows won't break** — if a row stores a bare filename or uses a different path separator,
  it is found automatically by filename under `models/` at runtime; a real miss raises an error naming the file

### Inputs / Outputs

| Direction | Name | Description |
|---|---|---|
| Input (required) | `unet_name` | UNET / diffusion model |
| Input (required) | `weight_dtype` | Weight precision; use `fp8_e4m3fn` if VRAM is tight |
| Input (required) | `clip_name` | CLIP / text encoder |
| Input (required) | `clip_type` | Text encoder type (choose `qwen_image` for Qwen-Image) |
| Input (required) | `device` | Text encoder load device; choose `cpu` to save VRAM (slower) |
| Input (required) | `vae_name` | VAE |
| Output | `MODEL` / `CLIP` / `VAE` | Three standard outputs, directly to the sampler |

---

## Workflow Note (Workflow Info Card)

<!-- QG-ORIGIN:BEGIN -->
> **Source**: Original (`QG_WorkflowNote`) · based on the approach of ComfyUI-AusBoss (MIT) "Workflow Note 🆎", code written from scratch
<!-- QG-ORIGIN:END -->


A workflow manual for others (or for yourself six months later). The node itself takes no part in generation — no inputs, no outputs, not in the prompt,
just a card drawn on the canvas.

### What's on the Card

| Section | Content |
|---|---|
| Title / Subtitle / Author | Card header, plain text, click the pencil to edit |
| Body | Markdown: headings, ordered/unordered lists, code blocks, links, pipe tables, and four colour tags `[teal]` / `[green]` / `[amber]` / `[glow]` (plain text only; up to 200,000 characters) |
| Models | Models needed by the workflow: name, target folder, download button |
| Node packs | Dependent custom node packs: package name, repository URL, node class used for detection |
| Links | Your own links (GitHub, Civitai, tutorials…) |

### Automatic Check Against Local Installs

- **Model rows**: clicking `↻ check files` checks whether the file exists in the corresponding `ComfyUI/models/<folder>`.
- **Node pack rows**: uses the "detection node class" to determine whether the pack is installed locally.
  Installed packs show `✓ Installed`. When that node is missing but the pack itself is already loaded (this
  plugin's own row, or a matching folder under `custom_nodes`), the row knows the version is old and offers
  **Update**; packs not installed show **Install**. Both open **ComfyUI-Manager** (the update list / custom node
  manager on newer versions, the Manager menu as a fallback) and toast a reminder to restart ComfyUI afterwards;
  the ↗ link to the repository stays next to them. Without ComfyUI-Manager, uninstalled packs keep the old
  "Get it" link.
- **Old folder names** `clip` / `unet` are checked as `text_encoders` / `diffusion_models`, the names ComfyUI uses now
  (`/models` only lists the new names); the folder heading shows the new name too.
- **Shared folders** (`extra_model_paths.yaml`, Stability Matrix and similar launchers) count as well; a small line
  under the folder heading names the extra paths ("also read from ...").
- Files elsewhere (e.g. in a subfolder) are also pointed out. When only one copy of the file exists in its folder and
  a loader in the workflow still asks for the bare file name (which ComfyUI marks red), the note **points that loader
  at the found copy automatically** and says so in the row tooltip; with two or more copies only the author knows
  which is right, so the row still shows `in <subfolder>/` with a "Use it" button. Turn the automatic pointing off in
  **Settings → QG-tools → Workflow → Workflow Note → Point loaders at a model's only copy in a subfolder (QG)**.

### Layout and Data

- Three layouts: **Card** (default, full styling), **Banner** (just a title label) and **Info tile**.
- An **Info tile** puts a single button on the canvas (icon + title): a book for guides, a download arrow when
  the title says Download models or the card only has model rows. Click it to open a reader that shows the full
  card (body, models, node packs, links — with the same checks and buttons), with **Edit** and **Close** in its
  header. Switching to Info tile shrinks the node to button height; the striped grip in the bottom-right corner
  resizes by dragging without moving the node, or focus it and use the arrow keys (Shift for smaller steps).
- Card content is stored in a hidden STRING field on the node (JSON), so saving, undo, and API format all go through ComfyUI's native paths.
- The editor has two tabs, Form and "Raw JSON"; the JSON tab is how you copy-paste the card to someone else.
- Under the How-to field, the **Preview formatting** fold-out renders the current Markdown live with the same
  renderer the card uses (headings, lists, tables, colour tags, links), updating as you type; an accent colour
  change is reflected in the preview too.
- **Body text is capped at 200,000 characters** (about a 140-page manual): the editor shows a live count and turns
  it red past the limit; saving then says how many characters over it is and is refused, with your text still in the
  box until you shorten it. The JSON tab enforces the same cap and the 60-row list cap, never truncating silently.
- Every row in the Models, Node packs and Links tables has a six-dot drag handle on the far left:
  hold and drag up or down to reorder, applied on release; the card renders in that order, so rows in the same folder end up grouped together.

### Inputs / Outputs

| Direction | Name | Description |
|---|---|---|
| Input (required) | `note` | Card data (JSON), managed by the panel — edit with the card's editor, don't change this value directly |
| Output | —— | None. The node never enters the execution queue |

---

## Note (Canvas Sticky Note)

<!-- QG-ORIGIN:BEGIN -->
> **Source**: Original (`QG_Note`) · from the author's own plugin ComfyUI-QG-Multipack v0.1.0 (GPL-3.0-or-later) "QG_Note", merged in
<!-- QG-ORIGIN:END -->


A sticky note drawn on the canvas. Double-click to edit; text goes into the workflow and takes no part in generation — no inputs, no outputs, not in the prompt.

- **A toolbar floats above while editing** — font size, alignment, line spacing, text color, background color and opacity, corner radius, and stroke;
  click blank space (or Ctrl+Enter) to save, Esc to discard this edit
- **Automatic Chinese line wrapping** — in mixed Chinese/Western text, Western words break at spaces where possible, and line-start rules are applied (punctuation like commas and periods
  won't be left alone at the start of the next line)
- **Clickable links** — `http(s)://…`, `www.…`, and `[[display text|URL]]` in the text become
  blue underlined clickable links
- **Right-drag left/right = proportional scaling** — font size and backing board scale together; dragging the bottom-right corner only changes the board size (text unchanged)
- **Right-click menu** — Edit Text / Pin Node (after pinning, clicks pass through so you can operate nodes under the note) /
  Copy Text / four color presets / Reset Style

| Direction | Name | Description |
|---|---|---|
| Input | —— | None |
| Output | —— | None. Doesn't enter the execution queue |

> 🔴 One intentional difference from the source package: "Reset Style" only resets font size / colors / corner radius / line spacing, **not the text**.
> The source package's `DEFAULTS` includes default text, so one click on reset cleared the note's content — clearly not what
> "Reset Style" should do.
>
> Not redundant with "Workflow Note": that one is **a manual for others** (model download list, dependent node packs, line-by-line check of local
> installation status) with structured fields; this one is **a quick note**, a board you can write on and lay out however you like.
>
> It takes the place of the Canvas Label / Markdown Note nodes removed in the previous round — but the implementation is different (this one uses
> canvas self-drawing + a floating editor, not a DOM card).

---

## Set Point / Get Point (Collapse a Long Connection into a Pair)

> **Form**: frontend-only nodes (`python_module: custom_nodes.frontend_only`) - no backend
> registration, not in `/object_info`, no VRAM cost; they exist only in the browser and
> carry the `frontend_only` badge. They are therefore **not counted** in the node total above.
> Both were merged in from the author's own plugin ComfyUI-QG-Multipack v0.1.0.


A wire running from the top-left to the bottom-right through seven or eight nodes is impossible for a reader to follow. These two nodes split it into two segments:
**Set Point** gives the wire a name, and **Get Point** retrieves the name anywhere in the graph. Both nodes are virtual —
they don't enter the prompt, don't execute, don't use VRAM, and exist only in the frontend.

- **Used in pairs** — Get Point's dropdown lists the names of all Set Points in the same graph. Duplicate names are automatically changed by Set Point to
  `name_0`, `name_1`, so there's no collision
- **Type follows automatically** — whatever is connected to Set Point's left input determines the title and port type (image / model / latent…),
  and the color follows the type; Get Point follows Set Point
- **Right-click menu** — Set Point: add a paired Get Point, convert to a normal wire, show/hide the wire, jump to each Get Point;
  Get Point: jump to Set Point, convert to a normal wire. Every entry carries the `QG` prefix
- **Right-click any node** — "QG Add Get Node / QG Add Set Node / QG Convert All Outputs to Set/Get"; if multiple nodes are selected, they're all processed
- **Right-click a wire** — "QG Convert to Set/Get", turning a real wire into a pair in place
- **Right-click the canvas** — "QG Set / Get Points" submenu: batch-convert selected nodes' outputs to Set/Get, or convert selected Set/Get back to wires
- **Subgraphs** — a Set Point in a parent graph is visible to Get Points inside subgraphs (looked up along the parent chain);
  if several Set Points share the name in scope, the Get Point reports an error instead of silently picking one
- **Settings** — Settings → QG-tools → Set & Get: auto-naming on connect (empty / slot name / lowercase / UPPERCASE),
  virtual link display (never / selected / always), auto-colour, disable the Set_/Get_ prefix
- **When sharing with others** — if they don't have this plugin, use "Convert to Normal Wire" to restore normal wires before saving

| Direction | Name | Description |
|---|---|---|
| Input (Set Point) | `*` | Wildcard, becomes whatever is connected |
| Output (Set Point) | `*` | Same, connects downstream as usual |
| Input (Get Point) | —— | None. Value is resolved via the same-named Set Point |
| Output (Get Point) | `*` | Equals the value of the wire on the same-named Set Point's left input |

> **Coexists with KJNodes**: the wire menu, connection menu, node right-click menu and canvas menu each carry
> both sets of entries, and every entry from this pack is prefixed with `QG` so they are easy to tell apart.
> Only Shift+middle-click is handed over to KJ when its Set/Get nodes are installed (both patch the same
> handler, so taking over together would create two nodes at once).
>
> Both nodes are pure frontend nodes that don't enter the prompt or execute; this pack adds backend definitions for them to align with packaging/language packs/
> the size table, so they don't have the source package's `frontend_only` badge. Behavior is unchanged. For implementation details see
> [Implementation Notes · Adapting Frontend-Only Registered Nodes](docs/implementation-notes.md#纯前端注册节点的适配).

---

## Workflow Switches (Workflow Toggle)

<!-- QG-ORIGIN:BEGIN -->
> **Source**: Original (`QG_WorkflowSwitches`) · based on the approach of ComfyUI-AusBoss (MIT) "Workflow Switches 🆎", code written from scratch
<!-- QG-ORIGIN:END -->


Split a workflow into several blocks and switch them all from one node. Good for comparing "with or without this block" or making a "Quick Mode / Full Mode".
The node itself doesn't run and doesn't connect to any wires; it's purely a canvas controller.

### Create a Switch

1. **Select a group of nodes** on the canvas (e.g. an upscale node + its save node).
2. Click `+ Switch` on the switch card.
3. Give it a name (e.g. "Hi-Res Upscale").

That switch is now the Off | On button for that group. **Off** bypasses those nodes by default and the graph passes through;
in Settings you can change it to **Mute** (downstream can't get input and stops).

### Three Switch Granularities

| Type | Created From | Controls |
|---|---|---|
| Node switch | Select any number of nodes | On/off for that group |
| Group switch | Select one group | On/off for the whole group |
| Global switch | Grouping strategy in Settings | Batch-generated by "No Grouping / Per Group / Grouped by Number" |

With "**One at a Time**" enabled, turning one row on automatically turns the others off — good for "choose one of two upscale models" scenarios.

### Directly Managing Rows of a LoRA Stack

A switch can also act on just a few rows of a LoRA stack: in the ⋯ menu of a switch row, click "**Select LoRA Rows**",
check the rows you want to manage (the UI lets you filter, see each row's current on/off state and strength, and see whether a row is already
claimed by another switch). After clicking "Done", one press of the switch toggles those rows as a group,
and remembers each row's currently adjusted strength, restoring it when turned on.

A small `⇄` badge appears at the end of the LoRA stack row, showing which switch manages that row; hover to see the switch name,
click to jump straight to that card. After changing row selection in the switch, the badge updates immediately.

> The old "Save selected nodes' current values as On / Off sets" entry was replaced on 2026-11-22 by "Select LoRA Rows"
> (which also remembers strength). **Already saved old snapshots still work**, but creating and editing them is no longer offered in the UI.

### Inputs / Outputs

| Direction | Name | Description |
|---|---|---|
| Input | —— | None |
| Output | —— | None |

Switch state is stored in the node's own properties, so it's saved with the workflow.

---

## Run Timer (Execution Timer)

<!-- QG-ORIGIN:BEGIN -->
> **Source**: Original (`QG_RunTimer`) · from the author's own plugin ComfyUI-QG-Multipack v0.1.0 (GPL-3.0-or-later) "QG_Timer", merged in
<!-- QG-ORIGIN:END -->


A dark rounded panel on the canvas showing the elapsed time of the whole run in real time using the bundled Capture It font; a small dot on the left shows status: gray = idle, green = running, blue = finished, red = error. It connects to no wires and works by listening to queue events.

| Behavior | Description |
|---|---|
| Timing | Starts when the queue begins executing, refreshes every 100ms while running, stops with the total when done |
| Fallback | Besides `execution_*` events, it also watches `status` broadcasts and a once-per-second `/queue` poll; it can still start and stop if the whole WS execution event stream is lost |
| Status | Dot has four colors: idle / running / finished / error |
| Appearance | Right-click to switch theme, font color (preset colors + system color picker), and to reset the timer or view history |
| Font | Bundled `assets/capture_it.ttf`, served via the `/qg/timer/font` route; no system font install needed |
| New frontend | Under Nodes 2.0 drawn by a separate overlay canvas, not relying on `drawNode` |

No inputs and no outputs; it is an `OUTPUT_NODE`, and the backend `tick()` only returns an empty UI result, taking no part in image computation.

⚠️ The save key changed on 2026-11-08: older versions stored history in `properties.qg_run_timer`, newer ones store `lastMs / lastStatus / theme / textColor`. Old workflows still open normally, but history readings start from zero.

### Inputs / Outputs

| Direction | Name | Description |
|---|---|---|
| Input | —— | None (just a hidden `unique_id`) |
| Output | —— | None |

---

## Free Memory (Free Up VRAM During Generation)

<!-- QG-ORIGIN:BEGIN -->
> **Source**: Original (`QG_FreeMemory`) · based on the approach of ComfyUI-AusBoss (MIT) "Free Memory 🆎", code written from scratch
<!-- QG-ORIGIN:END -->


Pass any wire through unchanged while unloading models and clearing the VRAM cache. Put one between two heavy stages so the second starts with free VRAM instead of crashing into an out-of-memory error.

- **Any wire works** — images, latents, models, text, numbers; the slot type is `*`, connect anything
- **Four release steps, each independent** — unload models / clear model cache / collect garbage / clear CUDA cache; if one step's API changes, only that step is skipped and the wire still passes
- **No cache busting** — like other nodes it only re-runs when inputs change, so downstream caching isn't affected

### Inputs / Outputs

| Direction | Name | Description |
|---|---|---|
| Input | `Value` | Any wire. When this node runs it frees VRAM once, then the value passes through unchanged |
| Output | `Value` | Not a single byte changed |

The console prints a line `[QG-tools] Free Memory: unloaded models, emptied the model cache, ...`,
telling you which steps actually ran and which were skipped.

> Original. Based on the approach of ComfyUI-AusBoss "Free Memory" (MIT), code written from scratch.

---

## Load Document (Read Markdown into the Workflow)

<!-- QG-ORIGIN:BEGIN -->
> **Source**: Original (`QG_MDReader`) · from the author's own plugin ComfyUI-MD-Reader (MIT) "MarkdownFileReader", merged in
<!-- QG-ORIGIN:END -->

Read a `.md` / `.txt` file into a single `STRING`: write prompts, descriptions, and glossaries in the file and just edit the file, no need to go back to the canvas to change a text box. Put the file in ComfyUI's `input` directory and it appears in the dropdown; once selected, the lower half of the node displays the document.

- **Two ways to read** — `plain` strips Markdown markers (`#`, `*`, `-`, `[]()`, table pipes) and gives clean text usable directly as a prompt; `raw` outputs it as-is for cases that need formatting preserved
- **Can take an absolute path directly** — when the document isn't in those directories, enter the full path in `custom_path`; if set, it takes precedence over the dropdown selection
- **Re-runs only when the file changes** — judged by modification time; if the document hasn't changed, the cache is reused so downstream doesn't recompute for nothing
- **Encoding handled correctly** — tries UTF-8 (with / without BOM), GBK, and Latin-1 in order, so Chinese documents don't turn into mojibake
- **Remembers the last file** — switching workflows or reopening the page keeps the dropdown on the document you were viewing

### Preview on the Node

Once a file is selected, the node contains a scrollable preview area:

- Four buttons in the top bar: **Refresh File List** (rescan the directory, reports how many documents were found), **Zoom In** (Esc to close),
  **Copy the text currently shown**, and **Toggle Between "Rendered Document / Output Plain Text"**
- A status line at the bottom: character count · file modification time · current view
- The preview area stretches with the node height — however tall you drag the node, that's how much it shows; the default on creation is 380 × 360

### Inputs / Outputs

| Direction | Name | Description |
|---|---|---|
| Input (required) | `md_file` | Scanned document list: within 4 levels of the `input` directory, and within 3 levels of `md` / `markdown` / `prompts` / `prompt` directories at the ComfyUI root; recognizes `.md` `.markdown` `.mdown` `.mdx` `.txt`, up to 500 listed |
| Input (required) | `mode` | `plain` for text with markers stripped / `raw` for the original |
| Input (optional) | `custom_path` | Absolute path; if set, used instead of the dropdown |
| Output | `text` | Document body (`STRING`, single element) |

The scan skips directories like `.git`, `__pycache__`, `node_modules`, `venv`, `models`, `custom_nodes`, `web`,
`output`, to avoid listing all the READMEs bundled with dependencies. When there are no documents at all, the dropdown only has
`<no document>`, and the node prompts you to put a file in place and click Refresh.

---

## Ideogram Magic Prompt

<!-- QG-ORIGIN:BEGIN -->
> **Source**: Original (`QG_IdeogramMagicPrompt`)
<!-- QG-ORIGIN:END -->

- One node replaces the "magic prompt LoRA loader + Ideogram 4.6 Magic Prompt" pair: it internally applies the LoRA at model strength 0 / CLIP strength 1 to the text encoder and directly outputs a JSON caption readable by Ideogram 4.6
- **The original CLIP is never modified** — the LoRA is applied only temporarily inside the node; downstream still encodes the caption with the unmodified encoder, so no strength leaks into the actual generation
- Two paths: **no image connected** goes text-to-image (first expands the short prompt into a brief, then assembles the caption); **reference image connected** goes the editing route (JSON generated to the reference's aspect ratio, first image is the one being edited)
- The LoRA dropdown lists only weights in `models/loras/`; names containing ideogram / magic / prompt are sorted first; with no magic prompt weight installed the dropdown is empty — put one there first
- Each LoRA weight is read from disk only once and each encoder+LoRA combination patched only once, so repeated seed changes don't keep reloading the 8B text encoder
- Output is a compact JSON string (Chinese not escaped), ready for the Ideogram 4.6 text encoding chain

```text
CLIP + LoRA weight + prompt → Ideogram Magic Prompt → JSON caption (→ Ideogram 4.6 encoding)
```

- Division of labour with "LoRA Loader / LoRA Switch Stack": those two permanently apply LoRA to the model; this one borrows the LoRA only internally to generate the prompt and leaves your model untouched
- This node needs the matching magic prompt LoRA weight (same one used by ComfyUI core's Ideogram 4.6 workflows); without the weight it's just an empty dropdown

---

## Text

<!-- QG-ORIGIN:BEGIN -->
> **Source**: Original (`QG_TextEditOutput`) · based on the approach of ComfyUI_Muye (MIT) "Text Edit Output", code written from scratch
<!-- QG-ORIGIN:END -->


A scratch text box on the canvas: text typed here is output as a single string, ready for any downstream text input
(prompts, filenames, descriptions are all fine).

- **Output as one piece, no splitting** — multi-line text is passed as one element, not split into multiple outputs because of line breaks
- **Can accept upstream** — the text in the box is the default; connect a string to `text` and this run uses the upstream value, while the stored content in the box is unchanged. So it can also serve as a fallback
- **What it outputs is a "list with one item"** — ordinary string consumers (text encoders, filenames, text concatenate)
  are automatically unwrapped by ComfyUI and get the string itself; only nodes that declare a list input get the list.
  So it can connect anywhere, no need to pick a special downstream
- **Zero dependencies** — pure Python output node, loads no models, needs no pip packages

### Inputs / Outputs

| Direction | Name | Description |
|---|---|---|
| Input (required) | `text` | Manually entered multi-line text; if connected upstream, the upstream takes precedence for that run |
| Output | `text` | The whole text (single-element STRING list) |

---

## Any Switch (dynamic multi-input switch)

<!-- QG-ORIGIN:BEGIN -->
> **Source**: Original (`QG_AnySwitch`) · based on the usage of "GoohaiAnySwitch" from the Goohai toolbox (Goohaitools-comfyui, GPL-3.0); code written from scratch
<!-- QG-ORIGIN:END -->


Connect any number of inputs of the same type to the node, and it outputs the **first non-empty, connected one** —
wire up as many as you like and the node's slots grow or shrink automatically (minimum 2, maximum 16); empty slots in the middle keep their position,
so the priority stays stable and nothing shifts out of place when a middle connection is removed.

- **Fallback wiring** — connect the "HD model" at the top and the "standard model" below; if the former is present it's used, and if not it automatically falls back to the latter
- **Types must match** — all inputs must be of the same type. Mixing types (say one IMAGE and one LATENT) makes the node raise a clear error naming both types, rather than feeding bad data downstream
- **All empty is an error** — if nothing is connected or all values are empty, the node reports an error instead of silently passing `None` and letting downstream crash for no obvious reason

### Inputs / Outputs

| Direction | Name | Description |
|---|---|---|
| Input (optional) | `any_01 … any_16` | Inputs of any type; whichever is connected appears; outputs the first non-empty one |
| Output | `any` | The first non-empty, connected input (same type as the input; once wired, the slot is marked with the concrete type, e.g. "Image") |

---

## Display Any (preview any input + pass through)

<!-- QG-ORIGIN:BEGIN -->
> **Source**: Original (`QG_DisplayAny`) · based on the usage of "GoohaiDisplayAny" from the Goohai toolbox (Goohaitools-comfyui, GPL-3.0); code written from scratch
<!-- QG-ORIGIN:END -->


Connect anything to the `Any` port and see its content right on the node, while **passing it through unchanged** downstream — no more hanging up SaveImage / preview nodes of a bunch of different types just to debug intermediate results:

- **See anything** — text / integers / floats / booleans are displayed directly (booleans with red/green coloring); images and masks show thumbnails;
  audio gets a player; video plays embedded; Latents, tensors, etc. show a structural summary (shape/dtype/device)
- **Batches and galleries** — image batches are automatically laid out in a grid; click to enlarge, then use the ← / → keys or buttons to page through, Esc to go back
- **Adjustable text style** — right-click "Display Text Settings..." (Chinese UI: 展示文本设置…) to change font size and color (INT/FLOAT/BOOLEAN have default colors)
- **Copy / save** — hovering over text reveals a "Copy" button; right-click images/audio/video to copy to the clipboard or save to disk
- **Doesn't affect execution** — when something is connected downstream it executes as a normal dependency; with no downstream connection it still executes proactively to refresh the preview;
  if preview conversion fails it only logs, and the data passes through as usual, so the pipeline never breaks
- **Inactive branches aren't rendered** — when the upstream chain is blocked (e.g. the cut mode of "Route Blocker") or the branch isn't selected,
  the node shows a grayed-out "This branch is inactive" placeholder; it won't render the block signal as a string of class names, nor leave the previous stale image behind;
  the block signal still passes through unchanged to nodes further downstream, so the whole chain skips together

### Inputs / Outputs

| Direction | Name | Description |
|---|---|---|
| Input (optional) | `Any` | Any type; the slot is automatically labeled with the upstream output type (Image / Model / CLIP…) |
| Output | `Any` | Input passed through unchanged, same type |

> Original. Based on the approach of the Goohai toolbox (Display Any GH, GPL-3.0), code written from scratch.

---

## If / Else (lazy boolean branch)

<!-- QG-ORIGIN:BEGIN -->
> **Source**: Original (`QG_IfElse`) · based on the usage of "easy ifElse" from ComfyUI-Easy-Use (GPL-3.0); code written from scratch
<!-- QG-ORIGIN:END -->


When the condition is true, pass through the "If True" input; when false, pass through the "If False" input — the most straightforward if/else:

- **Lazy evaluation** — the branch that isn't selected is **not evaluated at all**: an expensive subgraph (large model loading, batch rendering)
  hanging off the unused path won't run, and won't error just because nothing is connected
- **Any type** — inputs and outputs are all any-type; images, models, and strings can all be connected;
  it's best for both paths to be the same type, and the output slot follows the connection to show the concrete type

### Inputs / Outputs

| Direction | Name | Description |
|---|---|---|
| Input | `Is True` | Boolean condition (can take the boolean output of a comparison node, a toggle, etc.) |
| Input (optional) | `If True` / `If False` | Values for the two branches; the unselected one is not evaluated |
| Output | `Output` | Value of the selected branch, same type as the input |

> Original. Based on the approach of Easy-Use (easy ifElse, GPL-3.0), code written from scratch.

---

## Exists (is anything connected?)

<!-- QG-ORIGIN:BEGIN -->
> **Source**: Original (`QG_Exists`)
<!-- QG-ORIGIN:END -->


Asks "is anything actually coming from upstream?", and passes the value along unchanged — detection and pass-through in one go:

- **Detection** — outputs true if there's a value, false if not. The input slot is **optional**, so "nothing connected" is itself a state that can be detected,
  rather than an error thrown before execution
- **Pass-through** — the same value goes out from "Any" unchanged, no need to split the chain in two
- **What counts as "nothing"** — no connection, `None`, empty text `""`, empty list / empty dict, **an all-black mask**, and **an all-zero latent** all count;
  **`0` and `False` count as present** — they're valid data, not absence;
  **an all-black image also counts as present** — it's a valid black image, not something missing
- **The detection criteria are basically the same as the Goohai toolbox's "Universal Exists (GH)"** — residual values below `0.02` on a mask are smoothed away as noise before checking
  (Qwen Image 2.1 RGBA saved and reloaded picks up a 1/255~3/255 residue, though the preview is completely black).
  Two **deliberate differences**: ① latents are also treated as empty at `0.02` (that implementation uses strict equality to zero for latents, so a 1/255 residue is judged "present");
  ② for empty values here we **output `None` as-is**, without fabricating placeholder data like a 64×64 black image, and without **rewriting** the pass-through mask
  (that implementation zeroes pixels ≤0.02 before passing them on, so edges disappear when downstream does mask subtraction / inversion).
- **The input port displays the upstream's real type** — "Image" for an image, "Mask" for a mask, "Text" for text, back to "Any" when disconnected;
  the output port follows suit. This is **display only**: the slot type is always the wildcard `*`, so you can connect an image, disconnect it, and connect a mask directly without reopening the node,
  and this label isn't written into the saved workflow, so old workflows still open fine.
  The only difference: **we only detect, we don't modify** — the passed-through value stays exactly as it was; we don't actually zero out those pixels
- **Typical wiring** — connect "Boolean" to the condition of "If / Else" or "Boolean Toggle", and "Any" to the downstream node that branch needs:
  when an optional model isn't loaded, take the fallback instead of erroring out the whole graph

### Inputs / Outputs

| Direction | Name | Description |
|---|---|---|
| Input (optional) | `Any` | Accepts anything; not connecting it / an empty value is exactly the state this node reports |
| Output | `Any` | The value passed through unchanged (empty when nothing is connected) |
| Output | `Boolean` | True if a value is present, false if not |

> The input is "optional" rather than "required" — that's the core of the design: if it were required, ComfyUI would throw
> "missing input" before execution and this node would never get the chance to output false.

---

## Route Blocker (allow or block a wire)

<!-- QG-ORIGIN:BEGIN -->
> **Source**: Original (`QG_RouteBlocker`) · based on the usage of "GoohaiRouteBlocker" from the Goohai toolbox (Goohaitools-comfyui, GPL-3.0); code written from scratch
<!-- QG-ORIGIN:END -->


A switch placed in the middle of a wire — when passing, it's just a wire; when blocked, it handles things the way you choose:

- **Output empty value only** — the value is replaced with an empty one, and downstream **executes as usual**, handling the empty value itself. Good for flows like "turn off this extra
  description" that still need to run to completion
- **Interrupt downstream branches** — outputs ComfyUI's native execution-block signal, so downstream nodes are **silently skipped** — effectively
  pressing Ctrl+M on that wire programmatically; other branches in the graph keep running
- **Can take upstream** — "Block?" is a boolean input; connect a Boolean Toggle, a comparison node, or another "Exists" node to let the flow decide for itself whether to proceed
- **Free when open** — when the switch is open, **none of the nodes upstream on this wire are evaluated**. So "don't run this whole section unless the condition is met" no longer
  requires dragging the sampler out to bypass it manually; just cut it here: the expensive branch costs not a single byte

The division of labor with "If / Else" is clear: that one **picks one of two, taking only one path**; this one decides
**whether to go at all, and how far**, without splitting the wire in two — just drop it anywhere in the line.

### Inputs / Outputs

| Direction | Name | Description |
|---|---|---|
| Input | `Block?` | Off = pass through unchanged; on = handle according to "Block Mode". Can take an upstream boolean |
| Input | `Block Mode` | `Output empty value only` / `Interrupt downstream branches` |
| Input (optional) | `Any` | The value to pass or block; accepts anything; when nothing is connected the output is empty |
| Output | `Any` | Original value when passing; an empty value or execution-block signal when blocked |

---

## For Loop End (used with For Loop Start)

<!-- QG-ORIGIN:BEGIN -->
> **Source**: Original (`QG_ForLoopEnd`) · based on the usage of "For Loop - End / easy forLoopEnd" from ComfyUI-Easy-Use (GPL-3.0); code written from scratch
<!-- QG-ORIGIN:END -->

"For Loop End" must be paired with "For Loop Start": route the start node's "Flow" into its "Flow" input, and connect the two carried values from the start to the end. Put the loop body between the two. When the total is reached, the end node stops looping back and outputs Value 1 / Value 2 unchanged.

---

## For Loop (for-loop, zero dependencies)

<!-- QG-ORIGIN:BEGIN -->
> **Source**: Original (`QG_ForLoopStart`) · based on the usage of "For Loop - Start / easy forLoopStart" from ComfyUI-Easy-Use (GPL-3.0); code written from scratch
<!-- QG-ORIGIN:END -->

A genuinely loop-back pair of nodes that depends only on the ComfyUI core (GraphBuilder + node expansion); no need to install Easy-Use / KJNodes.

- **For Loop Start**: fill in the total and two initial values; outputs "Flow / Index / Value1 / Value2".
- Build the loop body in between and run the "Flow" all the way to "For Loop End"; the loop body re-executes every round.
- **For Loop End**: take back the flow and both values, increment the index; exit when the total is reached and send the values out.

```
For Loop Start (total=3) → loop body → For Loop End → output
Index runs 0, 1, 2 for 3 rounds in total
```

- All four carried values are handed back from the end to the start each round, so you can process them in the loop body before passing them on.
- When the total is 0, the loop body doesn't execute and the initial values are output directly.

**Modes and first/last flags** (enhanced 2026-12-22):
- **Mode**: `simple` runs N iterations by total (default, no changes for existing workflows); `List` iterates over the "List" input, with the iteration count equal to the list length. Note: connect a node that outputs a **single list value** (e.g. a string); do not connect `CreateList`-style "output-is-list" nodes directly — the kernel expands them into multiple single-item executions, which conflicts with the loop-back.
- **Is First / Is Last**: let the loop body do first-iteration setup and last-iteration cleanup (both True when N=1).
- **List Item**: the current item in List mode; None in simple mode.

**Side-effect slots and reliability** (enhanced 2026-12-22):
- **Terminations** (end node): explicitly connect outputs of nodes that must run every iteration (e.g. Save Image / Preview Image); expansion guarantees each is cloned and executed every round. Leave empty to auto-detect loop-body output nodes (legacy behavior).
- **Submit-time validation**: unconnected flow, missing start, one-to-many pairing, unresolved total/list upstream now raise clear errors naming the node ID instead of silently skipping.
- **Show progress** (end node): pushes "Iteration N / total" text progress each round; off by default.
- **Cache iterations** (start node): reuse unchanged iteration results across submissions to shorten repeated-tuning cycles; off by default (caching does not reduce peak VRAM of a single run).

---

## Batch Count

<!-- QG-ORIGIN:BEGIN -->
> **Source**: Original (`QG_BatchCount`) · based on the usage of "BatchCount+ / Batch Count" from ComfyUI_essentials (GPL-3.0); code written from scratch
<!-- QG-ORIGIN:END -->

Count how many items are in the incoming batch and output an integer:

- Images / tensors: take `shape[0]`
- LATENT: take `samples.shape[0]`
- List / dict: take `len()`
- Nothing connected or an unsupported type: output `0`

The input port is any-type (`*`); images, latents, and lists can all be connected directly.

- Difference from "Image or Latent Size": that one gives width, height, and frame count all at once; this one only counts the batch, with narrower input and output.

---

## String Select

<!-- QG-ORIGIN:BEGIN -->
> **Source**: Original (`QG_StringSelect`) · based on the usage of "ImpactStringSelector / String Selector" from ComfyUI-Impact-Pack (MIT); code written from scratch
<!-- QG-ORIGIN:END -->

Pick the Nth candidate from a block of multi-line text. How candidates are split is decided by the "Multiline" switch:

- `disabled` (default): each line is one candidate, and `Select` is the line number, starting from 0.
- `enabled`: a line starting with `#` begins a new section, which can span multiple lines; the leading `#` is stripped from the output.

```
strings = "A\nB\nC", Select = 1  →  "B"
strings = "#Title1\nBody\n#Title2\nAnother paragraph", Multiline = enabled, Select = 1  →  "Title2\nAnother paragraph"
```

- Out-of-range indices wrap around automatically with no exception; if there are no candidates the whole text is output as-is.
- Difference from "String Switch": that one picks one of two strings via two wires; this one picks by line / section from a single text box.

---

## String Switch (pick one of two prompts)

<!-- QG-ORIGIN:BEGIN -->
> **Source**: Original (`QG_StringSwitch`) · based on the usage of "Switch string [Crystools]" from ComfyUI-Crystools (GPL-3.0); code written from scratch
<!-- QG-ORIGIN:END -->


Put two versions of a prompt on the same node and use a boolean to choose which one to output — for A/B try-ons, style changes, or toggling extra descriptions,
there's no need to pull a separate text node and wire for each block of text.

- **Both texts live right on the node** — "If True Text" on top, "If False Text" below; neither needs a connection
- **Can be wired for dynamic values too** — drag either text box into an input slot (or just connect to it), and the upstream value overrides what's typed in the box
- **The unselected path doesn't execute** — both inputs are declared lazy, so LLM calls or file-reading nodes hanging off the false branch won't run for nothing
- Division of labor with "If / Else": that one switches **slots of any type**; this one switches **strings written into the node**

### Inputs / Outputs

| Direction | Name | Description |
|---|---|---|
| Input | `Is True` | Boolean condition |
| Input | `If True Text` / `If False Text` | Two texts; both editable boxes and connectable to upstream |
| Output | `String` | The selected text |

> Idea based on Crystools' `Switch string`, rewritten to this plugin's conventions (different display name, Chinese tooltips, and lazy evaluation).

---

## Bool To Int

<!-- QG-ORIGIN:BEGIN -->
> **Source**: Original (`QG_BoolToInt`)
<!-- QG-ORIGIN:END -->

Turn a boolean into an integer: `A` true outputs `1`, false outputs `0`. The input is a required slot; with nothing connected it's treated as false and outputs `0` without breaking the flow.

```
True  →  1
False →  0
```

- Difference from "Boolean Toggle": here it's a one-time conversion producing an integer, not a flow switch.
- Typical use: wire a switch signal in and connect the output to any input that needs an integer.

---

## Boolean Toggle (the whole node is a switch)

<!-- QG-ORIGIN:BEGIN -->
> **Source**: Original (`QG_BoolToggle`)
<!-- QG-ORIGIN:END -->


When a row of boolean conditions needs to be switched on and off together, clicking them one by one is tedious. This node puts the switch itself on the canvas: the
**whole node is one switch** — a big label on the left and a capsule on the right; click the capsule to toggle, and connect the output to as many downstream booleans as you like;
flip it once and they all follow.

- **Can be named** — double-click the card (or right-click "Rename Label...") to give it a name like "Beauty" or "HD Boost";
  the input box floats right over the card's text; Enter confirms, Esc discards, no pop-up; leaving it empty falls back to "On / Off".
  With a row of toggles side by side, you can tell at a glance which is which
- **Status at a glance** — the card border turns brand cyan when "On", the capsule slides to the right and its background turns green; the name also brightens from gray
- **Card scales with the node** — widen the node and the text and capsule grow together; height follows automatically (it won't be stretched into a thin strip)
- **State is a native boolean** — underneath it's still a normal BOOLEAN widget (just collapsed), so saving, undo, copy/paste, and API export all behave exactly like native nodes
- **Right-click also toggles** — the node's right-click menu has "Turn On / Turn Off", so you don't have to aim at the capsule
- Only the capsule responds to clicks; the rest of the card still drags the node normally; the four corners are reserved for resizing

### Inputs / Outputs

| Direction | Name | Description |
|---|---|---|
| Input | `Label` | Name shown on the card; "On / Off" if empty. There's no input slot — double-click the card to edit |
| Output | `Boolean` | Switch state, can drive multiple downstream nodes; the slot name is drawn above the card so the card doesn't cover it |

> Interaction based on Goohaitools' "Boolean" (Goohai); card colors, proportional scaling, and hit areas are this project's own implementation.

---

## Number (integer and float in one)

<!-- QG-ORIGIN:BEGIN -->
> **Source**: Original (`QG_Number`)
<!-- QG-ORIGIN:END -->


One number, one card: a small "Value" label on the left and a number box on the right —
**drag left/right to change it, single-click to type directly, or use the up/down arrows on the right for step adjustments** (Shift for fine steps),
the same widget as the LoRA loader's strength field in this pack.

- **Type and look live in the card's top-right gear** — open "Number Settings" to choose integer or float, and pick **Normal** or **Large** under "Look".
  A full-width dropdown for a binary choice is wasteful and easy to bump, so it's tucked into the gear
- **Large look** — a 56px tall box with one large centred number and round step buttons on either side, for a setting you change on every run.
  The look lives only in the node's own properties and travels with the workflow: widget values and the API contract never change, and switching back to Normal restores the usual box
- **Type decides the output** — integer outputs `INT` (decimals rounded off), float outputs `FLOAT`;
  the output slot is fixed as "Any" (`*`), so both modes can feed a `FLOAT` input (e.g. LoRA strength)
- **Step follows the type** — integers step by 1 with no decimal point shown; floats step by 0.1 and display two decimals
- **Switching back to integer rounds** — no awkward "shows 4 but is actually 3.7" state in the card
- **Value is stored like native** — saving, undo, copy/paste, and API export all match ComfyUI's built-in nodes
- One node does the job of two, no more agonizing over dragging "Integer" versus "Float"

| Direction | Name | Description |
|---|---|---|
| Input | `Type` | Integer / float, switched in the card's top-right gear |
| Input | `Value` | The number itself; drag / click to type / arrow step |
| Output | `Number` | Type decided by "Type"; can drive multiple downstream nodes |

> The output slot is declared "Any" (`*`) because ComfyUI types are static at class level and can't be changed at runtime,
> the real type is decided by the value actually returned. **Don't "clean it up" by changing it to `INT` / `FLOAT`** — the front end uses it for connection validation,
> so in integer mode you'll never be able to connect to a `FLOAT` input (LoRA strength) again, and `connect()` **fails silently**
> (no error, no wire created), which is the hardest thing to debug.

---

## Number Slider (set your own range)

<!-- QG-ORIGIN:BEGIN -->
> **Source**: Original (`QG_Slider`)
<!-- QG-ORIGIN:END -->


A slider for picking a number. The only difference from "Number" is that there it's a plain number box, while here it's a **draggable**
slider with a **range you set yourself** (min / max) — good for parameters with clear bounds like "strength 0–1" or "steps 20–50". For precision, **click the number at the right end and type it in**.

**Out of the box it's 0 – 1, step 0.1, decimal output** — the most common range for LoRA strength / weight / denoise strength, so a newly created node is usable with a couple of drags. To use it as a counter, set the range to 0 – 100 in the gear and adjust the step as needed. The type is fixed to float; there's no integer switch.

The card is a single row, read left to right as the usage:

| Position | Content | Purpose |
|---|---|---|
| Left | Slider track | The only value input: wherever you drag it is the value (one notch = one step), spanning the whole row |
| Middle | Current value | Live readout, decimal places follow the step (step 0.25 shows two places); **click to type directly**, Enter confirms, Esc cancels |
| Right | Gear | Click to open "Slider Settings": type, min, max, and step all live here |

- **Range and step are in the gear** — min, max, and how much each notch moves (default 0.1 means one decimal; 0.01 means two)
- **Always outputs a decimal** — no integer switch; the readout's decimal places follow the step
- **Output slot is "Any"** — it outputs a decimal, so it can feed `FLOAT` inputs like LoRA strength
- **Out-of-range values are clamped** — whether from dragging the slider or a value pushed in by another plugin, on the way out it's clamped between min / max; narrowing the range also clamps the current value back
  (no "slider pinned at the right end but output says 80")
- Front end and back end align the step by the same rules, so you won't see "card shows 0.3, output 0.2"
- **The value can be typed directly** — click the readout at the right end to pop up an input box (prefilled with the current value), Enter confirms, Esc cancels;
  a typed value is still step-aligned and range-clamped exactly like a dragged one
- The track is **thick and long** (12px high + 20px thumb), node size 320×58 out of the box — **exactly the same size as "Boolean Toggle"**, so two side by side line up; the readout only takes a cell as wide
  as "the largest number in the range" (just 22px for the default 0–1), and the track runs up to 4px before its left edge (about 237px)
- On the canvas this whole row is **drawn directly** (same approach as Boolean Toggle), so node height can be compressed to 58; under Nodes 2.0 it's replaced by a DOM card, whose height is determined by the card itself

| Direction | Name | Description |
|---|---|---|
| Input | `Value` | Current number, changed by dragging the slider |
| Input | `Min` | Left end of the slider, set in the gear |
| Input | `Max` | Right end of the slider, set in the gear |
| Input | `Type` | Compatibility slot for old workflows, ignore it; always outputs a decimal |
| Input | `Step` | How much each notch moves, set in the gear |
| Output | `Number` | Decimal from the slider, can drive multiple downstream nodes |

> The card keeps only the slider as an input: range and step live in the gear menu, and the five widgets themselves are hidden on the canvas —
> the saved structure is unchanged (including the `Type` slot), so old workflows still line up;
> integers stored in old graphs are treated as floats.

---

## Math Expression (one-line expression)

<!-- QG-ORIGIN:BEGIN -->
> **Source**: Original (`QG_Math`)
<!-- QG-ORIGIN:END -->


A single line on the card: write the formula. Variables are `a`, `b`, `c`… on the node's left side.
For things like "width computed from height", "percentages", or "Pythagoras", one line is enough — no need to chain three nodes.

```
round(a / b * 2, 2)        # ratio to size, two decimals
sqrt(a**2 + b**2)          # Pythagoras
100 * 2                    # constants can be written right in the expression
a if a > b else b          # take the larger one
```

- **Variables only come from upstream** — by default three slots `a` / `b` / `c` at the upper left, and **a new one grows as soon as one is filled** (up to 25, skipping `e` — `e` is a constant, so `2 * e` is always available);
  integers (width, height, frames), decimals, and booleans can all be connected. **Unconnected inputs count as 0** — write constants directly into the expression; there's no number box on the card
- **One result, three ways to give it** — `Number` (decimal), `Integer` (rounded), `Boolean` (nonzero is true);
  when writing a comparison like `a > b`, connect `Boolean` directly as a condition downstream
- **There's a dedicated manual for functions** — 📖 [Math Expression · expression and function manual](https://github.com/live1617/ComfyUI-QG-tools/blob/main/docs/math.md):
  what each function does, how to use it, and its limits are all in there; the `?` on the node is the quick-reference version
- **Errors speak up** — syntax errors, unknown names, and division by zero all report the original expression and the reason, never silently returning 0
- **Parsed, not executed** — expressions go through a syntax-tree whitelist, so a shared workflow can't smuggle in code

| Category | Usage |
|---|---|
| Operators | `+` `-` `*` `/` `//` (floor division) `%` (modulo) `**` (power) |
| Comparison / logic | `==` `!=` `>` `<` `>=` `<=`, `and` `or` `not` |
| Conditional | `a if a > b else b` |
| Constants | `pi` `e` `tau` |
| Rounding | `round(x, n)` `floor` `ceil` `trunc` `abs` `sign` |
| Numeric | `min` `max` `sum` `pow` `sqrt` `log` `log2` `log10` `exp` `hypot` |
| Trig | `sin` `cos` `tan` `asin` `acos` `atan` `atan2`, `degrees` / `radians` for angle conversion |
| Other | `int` `float` `bool` `factorial` `gcd` `lcm` `fmod` `copysign` |

| Direction | Name | Description |
|---|---|---|
| Input | `Expression` | The formula itself; empty outputs 0 |
| Input (optional) | `a` … `z` | Auto-growing variable slots, 3 exposed by default; integers / decimals / booleans all accepted, unconnected counts as 0 |
| Output | `Number` / `Integer` / `Boolean` | Three forms of the same result |

> `^` is **bitwise XOR** (Python semantics); use `**` for power. Full-width `（ ）＋ × ÷` and the ratio notation `3：4` are normalized automatically.
> For complete usage and examples of every function, see [docs/math.md](https://github.com/live1617/ComfyUI-QG-tools/blob/main/docs/math.md).

---

## Dual Math Expression (two lines, 25 shared variables)

<!-- QG-ORIGIN:BEGIN -->
> **Source**: Original (`QG_DualMath`) · based on the usage of "Math Expression Goohai" from the Goohai toolbox (Goohaitools-comfyui, GPL-3.0); code written from scratch
<!-- QG-ORIGIN:END -->

Two formulas, each written separately, but sharing the same set of variables `a` to `z` (skipping `e`) on the left: one node gives two decimal and two integer outputs
at once, good for paired calculations like "compute width and height separately" or "compute seed and strength separately" — no need to chain two math nodes. An empty expression is 0.

```
a * 2                          # first line: double the width
round(sqrt(a**2 + b**2), 2)   # second line: Pythagoras, two decimals
```

- **Variables are a to z (skipping e)** — integers / decimals / booleans / text can all be connected; unconnected counts as 0;
  `e` is deliberately skipped so math constants like `pi` / `e` / `tau` remain usable
- **Slots grow on their own** — 4 exposed by default (a/b/c/d), and a new one grows as soon as one is filled
  (up to 25), always leaving one empty slot so the node isn't tall with empty slots from the start
- **The two expression lines use the same card style as "Math Expression"** — small labels on the left, dark input boxes on the right,
  both lines aligned to the same width; not two full-width native input boxes
- **Each line gives results two ways** — float + integer per line, integers rounded (`.5` away from zero)
  and limited to the INT32 range; when a text result is computed the numeric slot gives 0
- **No `eval`** — expressions go through the pack's whitelist evaluator (same as "Math Expression" above); attribute access,
  `__import__`, and arbitrary function calls are rejected, and the error names which line failed

> Concept based on the two-line expression form of the Goohai toolbox's "Math Expression Goohai"; code written for this pack,
> with keys, descriptions, and errors all in English.

---

## Long / Short Sides (long side, short side, aspect ratio)

<!-- QG-ORIGIN:BEGIN -->
> **Source**: Original (`QG_LongShortSide`) · based on the usage of "Long Side Short Side" from the Goohai toolbox (Goohaitools-comfyui, GPL-3.0); code written from scratch
<!-- QG-ORIGIN:END -->

All three inputs are optional: `Image`, `Width`, `Height`. **If an image is connected, its dimensions are used** and the width/height inputs yield;
only when no image is connected are those two integers used. Outputs `Long Side`, `Short Side`, and `Ratio` (width / height).

```
1920 × 1080  →  long 1920, short 1080, ratio 1.777…
1080 × 1920  →  long 1920, short 1080, ratio 0.5625
Width 100 only →  long 100, short 100, ratio 0
```

- **Only one side given → both sides get the same value and ratio is 0** — there's no real aspect ratio to report, so we don't invent a 1.0
- **Safe size fallback** — if nothing is connected, the image's shape can't be read, or a value isn't numeric, it returns `(0, 0, 0.0)` across the board,
  without blowing up the whole workflow; an English message is left in the console
- **Different division of labor from the other two size nodes** — `Image or Latent Size` gives width / height / frames,
  `Ratio and Resolution` gives a ratio string and target size, while this one only measures "how big is what you already have"

> Concept based on the Goohai toolbox's "Long Side Short Side"; code written for this pack, with keys, descriptions, and messages all in English.

---

## Clear Cache (pass-through + two cleanup switches)

<!-- QG-ORIGIN:BEGIN -->
> **Source**: Original (`QG_ClearCache`) · based on the approach of a third-party single-file node (user-provided) (unlicensed) "清理缓存-Heihe", code written from scratch
<!-- QG-ORIGIN:END -->

Passes any wire straight through and, once the current prompt finishes, can clear the execution cache and/or unload models. The two switches are exactly the two buttons at the top of ComfyUI-Manager; underneath they set ComfyUI's native `POST /free` flags:

- **Clear cache** — sets `free_memory`, so the prompt worker calls `e.reset()` to drop the execution/node cache
- **Clear models** — sets `unload_models`, so the prompt worker calls `unload_all_models()`

```
any output --→ [Clear Cache] --→ any input
                clear cache [x]   clear models [x]
```

How it differs from **Free Memory**: that one releases VRAM immediately when the node runs; this one only raises flags, and the actual cleanup happens **after the current run**, so it never interrupts the graph mid-execution. With both switches off it is a plain pass-through.

---

## Seed (one number on its own wire)

<!-- QG-ORIGIN:BEGIN -->
> **Source**: Original (`QG_Seed`) · based on the approach of ComfyUI-AusBoss + rgthree-comfy (MIT) "Seed 🆎 / Seed", code written from scratch
<!-- QG-ORIGIN:END -->


Pull the seed **out of the sampler and put it on its own**: one `INT` wire feeds several samplers, change it in one place and they all follow;
later, when you want to reproduce an image, the seed used is sitting right there.

The card is one block from top to bottom: a big number, below it a three-way choice of "Randomized / Fixed / Step",
and at the very bottom "New Seed / Use Last / History".

- **Randomized** — a new value is drawn after each queue, in the range 0 – 2⁵⁰−1 (deliberately not up to 2⁶⁴, because beyond that JS double precision loses bits).
  Newly created nodes default to this mode
- **Don't type more than 2⁵³** — the number in the box is a double-precision float in the browser, so larger values are silently rounded;
  even though the stated upper limit is 2⁶⁴−1, the practical range is within 2⁵³ (random draws only go up to 2⁵⁰ anyway)
- **Fixed** — always uses the one value in the box
- **Step +1 / −1** — add or subtract one after each queue, for scanning a continuous range
- **It remembers what it actually ran** — in randomized mode, as soon as you queue, the number in the box changes to the next one,
  so "which seed did that last image use" can't be told from the box alone. Every run sends back the **actually used value**:
  the bottom line "Last Run" shows it, "Use Last" fills it back into the box and switches to Fixed, and the "History" menu keeps the last 8 seeds —
  click one to fill it back and fix it. History is saved with the workflow
- **Old workflows still open** — v0.8.4 and earlier used `-1 / -2 / -3` sentinel values,
  which the front end translates into "mode + concrete seed" on load, so seeds are now always non-negative integers
- **Height is pinned** — the card content is fixed, so dragging the corner taller only adds blank space below; resizing that way is disabled

| Direction | Name | Description |
|---|---|---|
| Input | `Seed` | 0 – 18446744073709551615; the three modes decide how it changes after each queue |
| Output | `Seed` | Value actually used this time, can feed multiple samplers |

> Interaction based on AusBoss (card appearance) and rgthree-comfy (value and random logic), MIT; the front-end and back-end code were rewritten from scratch.

---

## Color Correct (twelve sliders for full color grading)

<!-- QG-ORIGIN:BEGIN -->
> **Source**: Original (`QG_ColorCorrect`) · based on the usage of "ColorCorrect" from comfyui-art-venture (MIT); code written from scratch
<!-- QG-ORIGIN:END -->

Twelve sliders make one complete color grade, no need to chain a long string of nodes. They act in the order of photographic color grading:

**Temperature → Brightness → Contrast → Zones (Highlights / Shadows / Whites / Blacks) → Gamma → Saturation / Vibrance → Hue → Light Feel**

- **Temperature** — warm/cool. Negative adds blue, positive adds yellow. The three-channel gains are normalized by Rec.709 luma weights,
  so **adjusting it only changes color, not overall brightness**
- **Hue** — rotates the hue of the whole image, ±180 is a full circle. It goes through HSV and rotates H only, leaving saturation and value untouched,
  so **pure red rotated 120° is pure green**, not a muddy gray
- **Brightness / Contrast** — brightness is an overall multiplier (−100 all black, +100 doubles brightness);
  contrast stretches around middle gray 0.5 (−100 turns the whole image to 0.5 gray)
- **Saturation** — blended by luminance, so **−100 is pure black-and-white with brightness unchanged**, +100 doubles color intensity
- **Gamma** — affects only midtones, leaving the two ends alone. Better than adjusting brightness directly when you want to lift shadows without blowing out highlights
- **Zones** — highlights / shadows / whites / blacks each apply a soft weight to their own range only: positive highlights pull down the bright areas,
  positive shadows lift the dark areas, whites touch only the brightest slice, and blacks lift only the darkest slice
- **Vibrance** — boosts muted colors more than already saturated ones, so skin and skies rarely clip
- **Light Feel** — a gentle S-curve that adds clarity and depth in one move

Everything is computed in float: no 8-bit round trip, no per-frame PIL conversion, no OpenCV dependency, so gradients don't band and the whole batch is processed at once. Parameters at their defaults skip that step — with gamma at 1.0 and everything else at 0, the output is **byte-for-byte identical** to the input.

### Inputs / Outputs

| Direction | Name | Description |
|---|---|---|
| Input | `Image` | Whole batch processed at once; alpha channel preserved as-is |
| Input | `Temperature` / `Hue` / `Brightness` / `Contrast` / `Saturation` / `Gamma` | See above; these six are the original parameters |
| Input | `Vibrance` / `Highlights` / `Shadows` / `Whites` / `Blacks` / `Light Feel` | Added 2026-12-06, all default to 0 — leave them alone for the original grading result |
| Output | `Image` | Same size and batch count as the input |

---

## Color Match (transfer one image's palette to another)

<!-- QG-ORIGIN:BEGIN -->
> **Source**: Original (`QG_ColorMatch`)
<!-- QG-ORIGIN:END -->

Give it a target image and a reference image, and it transfers the reference's **hue, contrast, and overall color cast** while keeping the target's composition and tonal layering. Typical uses: matching a generated image to a real-world plate, unifying the look of a video, or keeping color consistent when cutting together footage from different sources.

**Nine methods** (plus a mean-only option), ordered by "how aggressively color is changed":

| Method | What it does | When to use |
|---|---|---|
| **Wavelet Transform** | Haar wavelet decomposition, 3 levels; the **lowest-frequency subband is replaced wholesale by the reference's**, while the target's detail subbands stay untouched. Wherever the reference is red or blue lands at the corresponding spot in the output | Material with lots of detail (fabric, skin, hair, text) where you also want to keep the reference's spatial color layout (e.g. red-background ID photo color matching). Texture, edges, and noise stay put |
| **Adaptive Instance Normalization** | AdaIN's per-channel `(x-μ)/σ`, done **in sRGB** | Same-source material, stylized transfer. "Harder" than Reinhard, doesn't separate luminance from chroma |
| **Maximum Mean Discrepancy** | Minimizes MMD²(P′,Q) under an RBF kernel, 60 iterations to solve for an affine mapping | When the reference distribution is multimodal rather than Gaussian-like: a closer fit than covariance methods |
| **Histogram Matching** | Per-channel quantile remapping to the reference's distribution (CDF matching) | When you want an "exact match". Mean, variance, and skew all line up, but it's also the most prone to distortion |
| **Reinhard Color Transfer** | Convert to CIELAB then per-channel `(x-μ)/σ` alignment (Reinhard 2001) | **The default.** Decouples luminance from chroma, so color changes without altering tonal layering |
| **Multivariate Gaussian Distribution** | 3×3 covariance matching in LAB (the core of Pitié 2007 linear MKL: whiten then recolor) | Cleanest for fixing color casts; accounts for cross-channel correlations beyond per-channel methods |
| **Histogram Matching–Multivariate Gaussian–Histogram Matching** | Three steps in series: bring marginal distributions closer, correct correlations, finish with a histogram pass | When marginal distributions also need to be precisely aligned; more stable than a single histogram pass |
| **Histogram Matching–Maximum Mean Discrepancy–Histogram Matching** | Same as above with kernel mean matching in the middle | Same as above, and when the reference distribution is clearly non-Gaussian |
| **Reinhard Lab GPU Algorithm** | The same math as Reinhard, but broadcast over the whole 4D batch tensor with no per-frame loop | Faster on large images, long batches, or GPU. Pixel-identical to Reinhard |
| **Mean Only** | Transfers only the average color, leaving contrast alone | Most conservative. When you only want to change the overall cast without altering the look |

A few implementation trade-offs:

- **Wavelet only touches low frequencies on purpose** — matching the detail subbands too would alter the texture, turning it into a "repaint"
- **Wavelet is a spatial swap, not a statistics transfer** — it moves the reference's lowest-frequency subband onto the target (red here, blue there lands in the same place), while the other methods move global statistics such as mean / variance / distribution. Use wavelet for full-image color chasing that keeps the reference's spatial layout; use Reinhard / MKL when you only want a unified tone and don't care about spatial layout
- **MMD solves for an affine mapping**, not per-pixel kernel regression. The latter is mathematically more "orthodox", but the variance of E[Y|X] can't exceed that of Y; in testing the output σ was down to 40% of the reference and the image went gray, while the affine version matches both first- and second-order statistics and preserves the image's own local structure
- **In "Histogram Matching–…–Histogram Matching", the reference doesn't change in the middle step** — all three steps work against the same reference image, not passed along from one step to the next
- **No hard clamping at the exit** — colors that fall outside sRGB after matching have their saturation reduced along LCh's C axis (hue and lightness unchanged). Per-channel clamping changes the ratio of the three primaries, i.e. **changes the hue** (measured saturated-color shift of 2–8°), which the W3C gamut-mapping guidelines explicitly say to avoid
- **Source-side statistics have a floor** — when the target is very flat (fog, solid background, underexposed shadows), σ can be so small that σ_reference/σ_source blows up dozens of times, amplifying noise and banding together. The floor is set to 2% of normalized L (about 5/255); on the same near-solid-color image, deviation was 0.12 without the floor and 0.013 with it
- **A mask has two jobs — don't mix them up** — one is "where the result is applied", the other is "where statistics are taken from". The latter is Photoshop's "Use Selection to Calculate Colors" in Match Color: when compositing a subject into a new background, background pixels shouldn't contribute to the target-side mean / covariance or the subject's statistics get diluted. On a test image with the subject on the left and a strong green right half, leaving statistics unrestricted skewed the result by 0.17 (normalized Lab), while restricting them landed exactly on the reference mean
- **The reference can also take its own mask** — when the reference contains large irrelevant areas (sky, water, watermarks, subtitles), only the selected region contributes to statistics. On a test reference warm orange on the left and cool blue on the right, whole-image statistics pulled the result to the middle (b −0.06), while restricting to the left half brought b to 0.21, right on the left half's real value
- **Detail restoration fills in the difference, not the original value** — when histogram matching stretches low-contrast material, grain and noise get amplified along with it (called the grain effect in the literature; measured high-frequency energy 0.047 → 0.086); compressing in the other direction smooths detail away. Restoring by "original high frequency − result high frequency" works in both directions, and the difference is mean-subtracted per channel, so the measured sRGB channel-mean change is < 1e-4 — texture changes, brightness doesn't
- **Wavelet masks are spatial switches** — wavelet swaps the low-frequency subband rather than computing pixel statistics, so `Mask Usage` / `Reference Mask` no longer mean "statistical scope" but "which regions receive / provide the reference's low frequencies": the source mask's white area receives the reference's low frequencies and its black area keeps its own; the reference mask's black area provides nothing and falls back to the target's own low frequencies. The mask is downsampled to the lowest-frequency subband size first, decided by "more than half inside the block"

Common parameters:

- **Strength** — linear blend between the result and the original. 0 = original, 1 = full match, and **around 0.5 usually looks most natural** (keeping half the original's character). For a "slight look unification" don't push it to 1
- **Reference Frames** — when the reference is a batch: `Merge All` (all frames pooled into one sample set for statistics, most stable) / `First Frame Only` / `Frame by Frame` (cycles through reference frames if there aren't enough)
- **Target Statistics** — how source-side statistics are computed when the target is a batch: `Per Frame` (one set per frame, closest for stills) / `Whole Batch` (one set for the whole batch, preserving relative differences between frames, so **video doesn't flicker**). Always use `Whole Batch` for video / sequences / AnimateDiff; with a single frame the two are equivalent
- **Match Range** — `All` (change both luminance and chroma) / `Chroma Only` (keep the original's tonal layering, change only hue) / `Luminance Only` (keep the original hue, change only contrast and overall brightness). Useful for compositing or when you only want to unify the look
- **Mask Usage** — `Result Only` (only decides where the result is applied; statistics still come from the whole image) / `Also Limit Target Statistics` (statistics also taken only from inside the mask). **Use the latter when compositing a subject into another background** — the background no longer dilutes the subject's statistics
- **Detail Restoration** — bring high frequencies (texture, grain, edge sharpness) back to the original's level. Set to 0.3–0.6 when histogram matching turns gradients into bands or blows up noise in low-contrast material; 0 = leave it alone
- **Mask Feather** — Gaussian feather width at the mask edge (pixels), 0 = hard edge. Set 8–32 when using a mask for local color changes and the seam will disappear
- **Mask** — **area of effect**: matching is applied where it's white, the original is kept where it's black. Just connect a mask for local recoloring or to unify only the background's color
- **Reference Mask** (optional) — **statistical region on the reference**: only white pixels contribute to statistics. Connect one when the reference contains large irrelevant areas (sky, background, watermarks) so they don't skew the palette

The reference **doesn't need to be the same size as the target** — it's statistics that are taken, not a pixel-by-pixel correspondence.

### Inputs / Outputs

| Direction | Name | Description |
|---|---|---|
| Input | `Image` | Target image to change; processed frame by frame in a batch; alpha channel preserved as-is |
| Input | `Reference Image` | Palette is taken from this; any size |
| Input | `Method` | Nine methods plus mean-only, see table above; defaults to "Reinhard Color Transfer" |
| Input | `Strength` | 0–1, default 1.0 |
| Input | `Reference Frames` | Merge All / First Frame Only / Frame by Frame, default Merge All |
| Input | `Target Statistics` | Per Frame / Whole Batch, default Per Frame |
| Input | `Match Range` | All / Chroma Only / Luminance Only, default All |
| Input | `Mask Feather` | 0–256 pixels, default 0 (hard edge) |
| Input | `Mask Usage` | Result Only / Also Limit Target Statistics, default Result Only |
| Input | `Detail Restoration` | 0–1, default 0 (none) |
| Input | `Mask` (optional) | Area of effect; the whole image if not connected |
| Input | `Reference Mask` (optional) | Statistical region on the reference; the whole reference if not connected |
| Output | `Image` | Same size and batch count as the target |

Everything is computed in float: LAB goes sRGB → linear → XYZ → Lab (D65), out-of-gamut colors have their chroma reduced before being clamped back to `[0,1]`, with no 8-bit round trip in between, so gradients don't band. The wavelet uses orthonormal Haar, with forward/inverse round-trip error on the order of `1e-7`.

---

## Color Match (Exact)

<!-- QG-ORIGIN:BEGIN -->
> **Source**: Original (`QG_ColorMatchExact`)
<!-- QG-ORIGIN:END -->

- Adds the capability the Color Match family had been missing: when the reference and target are the **same subject, just recolored or relit**, it reproduces the reference colors almost pixel for pixel while the target keeps its texture, edges, and tonal layering
- Unlike the two Color Match nodes above, which do **global statistical transfer**, this does **local exact fitting** — use it for product recoloring, local grading, or different color versions of one image
- Three-stage pipeline: **multi-scale optical-flow alignment** (shifts / scales / stretches a slightly offset reference onto the target; local edits are rejected as outliers by a robust affine fit, and alignment is skipped automatically when it fails or does not help) → **per-pixel color fitting** (fits a 3×3 target-to-reference color map over each pixel's neighborhood, yielding a smooth varying transform field) → **feathered mask compositing** (only white areas change, edges are feathered, pixels outside the mask do not enter the statistics)
- The reference **should ideally be the same subject**; turn off "Align reference" to save time when the two images are already pixel-aligned
- Accepts a **reference mask** to exclude large background areas / watermarks in the reference so the fit is not pulled off course
- Strength 0 equals the original, 1 is a full match; all accumulation is float, pure torch, no third-party color library and no ComfyUI private modules
- Division of labor with Color Calibrator: the calibrator fixes color drift in areas **the edit did not touch**; this one performs a **whole-subject exact recolor** toward a reference

```text
Target image + reference image (+ mask) → Color Match (Exact) → recolored image
```

---

## Color Match Pro (nine methods + built-in preview)

<!-- QG-ORIGIN:BEGIN -->
> **Source**: Original (`QG_ColorMatchPro`)
<!-- QG-ORIGIN:END -->

Transfers the reference's palette onto the target. This section is the **all-in-one integration** of "Color Match" above: method names match that Pro node (default `mkl`) and the controls are laid out to match it too — the only additions are "Preserve Luminance", "Multithreading", and "Preview". The algorithms **all reuse this plugin's existing pure-torch implementations** — no `color-matcher` download, no kornia, and no external code ported in.

| Method | Corresponding self-written algorithm |
|---|---|
| `mkl` | LAB 3×3 covariance matching (the core of Pitié 2007 linear MKL: whiten then recolor) |
| `hm` | Per-channel CDF quantile matching, marginal distributions aligned exactly |
| `reinhard` / `mvgd` | Reinhard LAB mean/variance / multivariate Gaussian distribution |
| `hm-mvgd-hm` / `hm-mkl-hm` | Histogram–Multivariate Gaussian–Histogram / Histogram–MMD–Histogram in series |
| `reinhard_lab` | Reinhard LAB over the whole 4D batch tensor, fastest |
| `wavelet` / `adain` | Haar wavelet replacing the target's low frequencies with the reference's / per-channel instance normalization in sRGB |

| Direction | Name | Description |
|---|---|---|
| Input | `Target Image` / `Reference Image` | Composition from the target, color from the reference; the reference **always takes the first frame**, so batches never get mis-paired |
| Input | `Mask` | Recolor only white areas; black areas keep the original pixel for pixel |
| Control | `Method` | Nine methods in the table above, default `mkl` |
| Control | `Strength` | 0 = original (passed straight through, no computation), 1 = full match, above 1 overshoots the reference and is clamped at the exit |
| Control | `Mask Feather` | Gaussian feather in pixels, 8~32 usually natural, 0 = hard edge |
| Control | `Preserve Luminance` | Change only hue / chroma, reusing the target's Lab L channel — change the ambient light while keeping the subject's sense of depth |
| Control | `Multithreading` | UI compatibility item: the built-in torch algorithm is already vectorized by batch, so this switch doesn't change the result |
| Control | `Preview` | Result is shown directly in the preview panel; when off, only the IMAGE tensor is output |
| Output | `image` | Same size and batch count as the input, alpha channel carried through as-is |

Difference from "Color Match": here it's a **deterministic single reference** (always the first frame); a broken frame falls back to the original rather than dropping the whole batch, and the preview is built into the node itself. For more control (reference mask, target statistics mode, detail restoration), use "Color Match" above.

---

## Add Watermark (text or image, 3x3 anchors + tile + rotate)

<!-- QG-ORIGIN:BEGIN -->
> **Source**: Original (`QG_AddWatermark`) · merged in from the author's own plugin ComfyUI-QG-Multipack v0.1.0 (GPL-3.0-or-later) "QG_AddWatermark"
<!-- QG-ORIGIN:END -->


Overlay a text or image watermark on an image; both kinds of watermark share the same positioning and opacity settings.

- **Text watermark** — font size is a percentage of the **base image's height**, color is `#RRGGBB`, font is picked from the system font directory (a `fonts/` folder placed in the plugin directory takes priority)
- **Image watermark** — connect an image to use as the watermark, scaled by a percentage of **the watermark's own size**; when connected, all the text settings are ignored
- **3x3 anchors + percentage offset** — choose any of nine anchors, then shift it inward by a percentage of the base image's width / height
- **Tile** — fill the whole image, with spacing as a percentage of the base image's height; in tile mode the anchor and both offsets are ignored
- **Rotate** — ±90°, the canvas auto-expands after rotation so corners aren't cropped
- **Alpha channel** — switch decides whether the output is RGB or RGBA

⚠️ **Only the first frame of a batch is processed**, and the output is a single frame — this is the reference implementation's behavior, not an omission.

### Inputs / Outputs

| Direction | Name | Description |
|---|---|---|
| Input | `Image` | Image to watermark; only the first frame is used |
| Input | `Watermark Text` / `Font` / `Text Color` | Content and appearance of the text watermark |
| Input | `Watermark Size %` / `Watermark Opacity` / `Watermark Angle` | Size as a percentage of base image height; image watermark by its own size |
| Input | `Horizontal Position` / `Vertical Position` / `X Offset %` / `Y Offset %` | 3x3 anchor positioning |
| Input | `Watermark Tile` / `Watermark Spacing` / `Output Alpha Channel` | Tiling and output format |
| Input (optional) | `Watermark Image` | When connected, used as the watermark and all text settings are ignored |
| Output | `Image` | Watermarked image (single frame) |

> Parameters align item by item with "Goohai – Add Image Watermark": the same settings produce bit-identical results on both sides, so they're directly interchangeable.

---

## Image Grid

<!-- QG-ORIGIN:BEGIN -->
> **Source**: Original (`QG_ImageGrid`) · based on the usage of "MuyeGridImageConcat" from ComfyUI_Muye (MIT); code written from scratch
<!-- QG-ORIGIN:END -->


Combine multiple images into one grid image, with the result previewed right on the node.

- **Up to 16 images** — accepts a batch tensor or a list of tensors
- **Uniform size** — on: all cells match the first image's size, with the image centered proportionally inside the cell without cropping; off: each image keeps its original size
- **Drop all-black frames** — black placeholders added by upstream batch nodes for unconnected inputs would pollute the grid, so they're discarded by default; turn off if not needed
- **Gap and background** — pixel gap between cells, and the fill color for gaps / padding (black / white)

### Inputs / Outputs

| Direction | Name | Description |
|---|---|---|
| Input | `Image List` | Batch tensor or list; only the first 16 images are used |
| Input | `Uniform Size` / `Drop All-Black Frames` / `Cell Gap` / `Background Color` | Layout options |
| Output | `Image` | Assembled grid image (also previewed on the node) |

> Original. Based on the approach of ComfyUI_Muye (Image Grid, MIT), code written from scratch.

---

## Image Scale (Range)

<!-- QG-ORIGIN:BEGIN -->
> **Source**: Original (`QG_ImageScaleRange`) · based on the usage of "Image Scale (Range) Goohai" from Goohaitools-comfyui (GPL-3.0-or-later); code written from scratch
<!-- QG-ORIGIN:END -->

Scale images and masks with range limits: pick a **Limit Mode** to decide which edge the range governs; if the image exceeds the range it's scaled down proportionally, keeping the aspect ratio.

- **Limit Mode** — long side / short side / width / height / width and height; the range `[Min Size, Max Size]` governs that edge
- **Min Size / Max Size** — 1024 / 3000 by default, 10~10240
- **Divisor** — when greater than 0, round to a multiple of it using cover-style proportional scaling followed by **center cropping**, so the subject isn't squashed and the excess edges are cut off; 0 disables this

Images and masks go through the same geometry frame by frame; when both are connected their batch counts must match. When the mask is all black or not connected, the output is an all-black mask the same size as the result image; when only a mask is connected, the image output is empty.

The size calculations were checked item by item against golden references obtained by running the Goohai node on a real machine (13 cases across the five modes plus divisor). The reference implementation's "Width and Height" mode, on an extreme strip (e.g. 4000×100), only scales the short side up to the minimum while missing the max check on the long side, and in testing emits a giant 40960×1024 image; this node prioritizes the maximum size when the two constraints conflict, avoiding memory blowups, while matching the reference item by item at normal ratios.

### Inputs / Outputs

| Direction | Name | Description |
|---|---|---|
| Input (optional) | `Image` / `Mask` | At least one must be connected; batch counts must match when both are connected |
| Input | `Limit Mode` | Long Side / Short Side / Width / Height / Width and Height, default Long Side |
| Input | `Min Size` / `Max Size` | Lower / upper bound of the range, default 1024 / 3000 |
| Input | `Divisor` | Round to a multiple (cover + center crop), default 0 |
| Output | `Image` / `Mask` | Scaled image and mask (mask is all black if missing) |

> Self-written. Functionally matches the Goohai toolbox's "Image Scale (Range)"; code rewritten, no source copied.

---

## Solid Color Image

<!-- QG-ORIGIN:BEGIN -->
> **Source**: Original (`QG_ColorImage`) · based on the usage of "LayerUtility: ColorImage V2" from ComfyUI_LayerStyle (GPL-3.0-or-later); code written from scratch
<!-- QG-ORIGIN:END -->

Generate a solid-color image from a color. Size comes from three sources, in priority order:

1. **Reference Size** — if an image / mask / latent is connected, take its width and height (latent read from `[B,C,H,W]` of `samples`);
2. **Size** — a preset such as `1024x1024` uses that preset's width and height;
3. **Custom** — when Size is `custom`, use Custom Width / Custom Height.

**Color** is written as `#RRGGBB` (`#RGB` and values without `#` are also accepted), filled into a float32 tensor as 0~1 floats, and can be fed straight into any node that takes an IMAGE.

### Inputs / Outputs

| Direction | Name | Description |
|---|---|---|
| Input | `Size` | Preset (256²~1536×1024) or `custom` |
| Input | `Custom Width` / `Custom Height` | Used when Size is `custom`, default 512×512 |
| Input | `Color` | Hex fill color, default `#000000` |
| Input (optional) | `Reference Size` | Take width / height from a connected image / mask / latent; overrides all the size settings above |
| Output | `Image` | A solid image, all one color |

> Self-written. Functionally matches LayerStyle's "ColorImage V2"; code rewritten, no source copied.

---

## Image Merge (Mask)

<!-- QG-ORIGIN:BEGIN -->
> **Source**: Original (`QG_ImageMergeMask`) · based on the usage of "Goohai – Image Merge (Mask)" from Goohaitools-comfyui (GPL-3.0-or-later); code written from scratch
<!-- QG-ORIGIN:END -->

Overlay an overlay image onto a background image using a mask: **white areas of the mask take the overlay, black areas keep the background**, with intermediate values blending. Good for local face swaps / outfit changes / pasting elements and then merging the result back into the original — the rest of the background is neither scaled nor rewritten.

- **Opacity** — overall weight of the overlay within the masked area; 0 keeps the background completely
- **Mask Grow** — expand (positive) or shrink (negative) the painted area by pixels before compositing; outside the canvas is treated as unpainted
- **Blur Radius** — Gaussian feather on the mask edge, 0 = hard edge
- **Match Image Size** — when on, scale the overlay to the background's size before compositing; when off, the overlay **keeps its own size and is pasted centered**, with anything past the bottom-right corner cropped off, without squashing the subject
- **Mask** — optional; if not connected the whole image is selected

Processed frame by frame for the whole batch: an overlay or mask with only one frame is broadcast to every background frame. The mask is composited as continuous alpha, never quantized to 8 bits, so soft feathered edges leave no steps.

### Inputs / Outputs

| Direction | Name | Description |
|---|---|---|
| Input | `Background Image` / `Overlay Image` | Base image, and the image to paste on it |
| Input (optional) | `Mask` | White = fully shown, black = hidden, gray = blend; leaving it empty selects the whole image |
| Input | `Opacity` | Overlay's weight in the masked area, 0~1 default 1 |
| Input | `Mask Grow` | Expand / shrink the mask by pixels, -100~100 default 0 |
| Input | `Blur Radius` | Feather the mask edge, 0~100 default 0 |
| Input | `Match Image Size` | Whether to scale the overlay to the background's size, default off |
| Output | `Image` | Composited result |

> Self-written. Functionally matches the Goohai toolbox (GPL-3.0) "Image Merge (Mask)"; code rewritten, no source copied.

---

## Mask Colorize

<!-- QG-ORIGIN:BEGIN -->
> **Source**: Original (`QG_MaskColorize`) · based on the usage of "MaskColorize" from ComfyUI_Muye (MIT); code written from scratch
<!-- QG-ORIGIN:END -->


Paint a mask region a solid color, for visually checking a mask or flattening the area before local redraw.

- **Six built-in colors** — black / white / gray / red / green / blue, or connect `[R, G, B]` for a custom color
- **Hard cut at 0.5** — a soft mask is treated as a hard edge at the 0.5 threshold, so the painted boundary is clean
- **Batch support** — a single mask is applied to the whole batch; one mask per frame paints each frame separately

### Inputs / Outputs

| Direction | Name | Description |
|---|---|---|
| Input | `Base Image` / `Mask` | Areas where the mask is white (>0.5) are painted; black areas keep the original |
| Input | `Built-in Color` | One of six |
| Input (optional) | `Custom RGB` | When connected, takes precedence |
| Output | `Image` | Colorized image |

> Original. Based on the approach of ComfyUI_Muye (Colorize Mask Area, MIT), code written from scratch.

---

## Mask Concat

<!-- QG-ORIGIN:BEGIN -->
> **Source**: Original (`QG_MaskConcat`) · based on the usage of "MaskConcatenate" from ComfyUI_Muye (MIT); code written from scratch
<!-- QG-ORIGIN:END -->


Join two masks side by side or top and bottom into one.

- **Two directions** — `Left/Right` joins horizontally, `Top/Bottom` joins vertically
- **Uniform size** — on: stretch the smaller mask to the larger one's size; off: keep each at its original size
- **Standard tensor** — outputs `(1, H, W)`, so downstream MASK dimension checks won't be off

### Inputs / Outputs

| Direction | Name | Description |
|---|---|---|
| Input | `Mask 1` / `Mask 2` | The two masks to join |
| Input | `Uniform Size` / `Concat Direction` | Layout options |
| Output | `Mask` | Joined mask |

> Original. Based on the approach of ComfyUI_Muye (Mask Concat, MIT), code written from scratch.

---

## Mask Blend

<!-- QG-ORIGIN:BEGIN -->
> **Source**: Original (`QG_MaskBlend`) · merged in from the author's own plugin ComfyUI-QG-Multipack v0.1.0 (GPL-3.0-or-later) "QG_MaskBlend"
<!-- QG-ORIGIN:END -->

Run two masks through a boolean operation, then draw the result's bounding box as a solid white rectangle using BBOX rules, and also report the rectangle's width and height — no separate measurement needed when feeding an "output size" node.

| Mode | What it does |
|---|---|
| Add / Subtract / Intersect / Exclude | Per pixel. Exclude is NOR (where neither mask covers), not XOR |
| Take Left / Right / Top / Bottom Half | Compare the two masks' actual extents, cut along the nearer edge, and keep only that half of Mask 1 |

Six BBOX options: Off (output the blended mask as-is, with width / height still reported from the bounding box), Original Ratio, Long-Side Square, Short-Side Square, Width-Based Square, Height-Based Square. The alignment (Left / Right / Center / Top / Bottom) decides where the new rectangle lands; when the rectangle extends beyond the canvas it's translated back into view, and **the reported width / height are the size actually drawn**, never inflated.

- Masks of different sizes are scaled automatically; no "sizes must match" error.
- For a multi-frame batch the bounding box is computed from **all frames** together, not just frame 0; in BBOX mode every frame draws the same rectangle.
- When neither input is connected, it returns a 1×1 empty mask and 0/0 rather than faking a size.

### Inputs / Outputs

| Direction | Name | Description |
|---|---|---|
| Input | Mask 1 / Mask 2 | Optional. Canvas follows Mask 1; if Mask 2 isn't connected it's treated as an all-black mask of the same size |
| Output | Mask / Width / Height | Slot names `mask` / `width` / `height` |

> Not to be confused with "Mask Concat": that one places two masks side by side on a larger canvas, this one does per-pixel operations and produces a bounding box. Both coexist.

---

## Mask Analysis

<!-- QG-ORIGIN:BEGIN -->
> **Source**: Original (`QG_MaskAnalysis`) · merged in from the author's own plugin ComfyUI-QG-Multipack v0.1.0 (GPL-3.0-or-later) "QG_MaskAnalysis"
<!-- QG-ORIGIN:END -->

Measure the box of a mask's nonzero region, push each of the four edges outward or inward by a percentage, fill the result as a solid white rectangle, and report the canvas size, rectangle size, and rectangle center — no separate measurement needed when feeding nodes like "output size" or "center placement".

- Percentages are computed against the original box size **on that edge's axis**: top / bottom use box height, left / right use box width. Positive pushes outward, negative pulls inward.
- 🔴 Shrink protection is aligned item by item with "Goohai – Mask Analysis": it compares "the sum of the two sides' percentages" with "0.9 × the box's pixel count", which are inconsistent units, and when shrinking it also swallows the other side's positive expansion into 0. It looks like a bug, but so that the same set of parameters can be swapped directly between the two nodes, it's **kept deliberately** and not "fixed".
- Valid pixels are judged by `>= 0.5`; darker parts of a soft mask don't count toward the box.
- For a multi-frame batch one box is computed from **all frames** together; the output keeps all frames, each drawing the same rectangle (it doesn't collapse to frame 0).
- An all-black mask no longer pretends to have a size: box width and height are reported truthfully as 0, and the center is the canvas center.
- When the box goes outside the canvas it's clamped into view first, and **the reported width / height are the size actually drawn**.

### Inputs / Outputs

| Direction | Name | Description |
|---|---|---|
| Input | `Mask` | Mask to measure. Accepts 2D / 3D / 4D, always output as 3D |
| Input | `Top Expand %` / `Bottom Expand %` / `Left Expand %` / `Right Expand %` | -90 ~ 1000, default 0 |
| Output | `Mask` / `Canvas Width` / `Canvas Height` / `Mask Width` / `Mask Height` / `Mask Center X` / `Mask Center Y` | Slot names `mask` / `canvas_width` / `canvas_height` / `mask_width` / `mask_height` / `center_x` / `center_y` |

> Not the same as "Mask Crop" or "Mask Align": one crops an image by a mask, the other translates a mask into alignment; this one only measures size, outputting a white mask filling the rectangle plus coordinates, without touching the original or moving content.

---

## Mask Detect (is the usable area large enough?)

<!-- QG-ORIGIN:BEGIN -->
> **Source**: Original (`QG_MaskDetect`) · merged in from the author's own plugin ComfyUI-QG-Multipack v0.1.0 (GPL-3.0-or-later) "QG_MaskDetect"
<!-- QG-ORIGIN:END -->

One mask in, one boolean out: is this mask big enough to be worth running? Connect it as the condition for nodes like "If / Else" or "Route Blocker" to avoid running a whole chain with an empty mask.

- **Valid pixels are strictly > 0.5** — the rest of this pack usually uses `>= 0.5`; here it's deliberately not applied, to stay consistent with the reference node.
- **Ratio is computed over the whole batch** — after `squeeze()` all frames share one denominator, not a per-frame judgment. With 1 of 10 frames having content and 9 all black, the result is 10%, not True.
- **Set the minimum filter to 0 to skip the area check** — as long as there's one valid pixel it's True, for asking "is there any?" rather than "is there enough?".
- **All black is always False** — whatever the threshold.
- The ratio is expressed as a percentage (0 ~ 10), default 3.0.

### Inputs / Outputs

| Direction | Name | Description |
|---|---|---|
| Input | `Mask` | Mask to check; accepts 2D ~ 5D |
| Input | `Minimum Filter` | 0 ~ 10, default 3.0; 0 only checks whether any valid pixel exists |
| Output | `Mask Exists` | Boolean, slot name `has_mask` |

> **Not the same as "Exists"**: that one asks "did any value arrive" (any type accepted, a mask whose maximum is below 0.02 counts as empty, an all-zero latent counts as empty) and is used as the condition for "nothing is connected"; this one accepts only masks and asks "is it big enough" (hard cut at 0.5 + adjustable area percentage), used as the condition for "mask too small to be worth running".

---

## Mask Refine

<!-- QG-ORIGIN:BEGIN -->
> **Source**: Original (`QG_MaskRefine`) · based on the usage of "Mask Refine 🆎" from ComfyUI-AusBoss (MIT); code written from scratch
<!-- QG-ORIGIN:END -->


Refine a mask in a **fixed order** — the sequence is hard-coded, no need to assemble nodes yourself:

`Grow/Shrink → Fill Holes → Smooth → Feather → Edge Refine → Levels`

- **Grow/Shrink** — grow outward or shrink inward by whole pixels, using separable max / min pooling, always two passes no matter the distance
- **Fill Holes** — only fill enclosed holes; a gap touching the image edge is never a hole; `Max Hole Fill` limits by area percentage, so 2% closes a stray pen stroke while preserving a person you deliberately left unpainted
- **Smooth** — binarize → Gaussian → binarize again, and **add only the difference back**: jaggies are smoothed away while the soft mask's original alpha isn't lost at all
- **Feather** — separable Gaussian, 0 keeps a hard edge
- **Edge Refine** — use a guide image to snap edges to hair strands and collars; guided filtering needs `opencv-contrib-python` and matting needs `pymatting`; if they're missing you only get a clear dependency message, other settings are unaffected
- **Levels** — one black / white point pass to clean up the gray haze left by soft segmentation

### Inputs / Outputs

| Direction | Name | Description |
|---|---|---|
| Input | `Mask` | BHW mask, white = selected |
| Input | `Grow/Shrink` / `Feather` | Pixel-level grow / shrink, Gaussian feather strength |
| Input | `Fill Holes` / `Max Hole Fill` | Whether to fill holes, and the maximum percentage of the image to fill |
| Input | `Smooth` | Number of pixels to smooth away jaggies, without adding feather |
| Input | `Edge Refine` / `Guide Image` | Off / Guided Filter / Matting; the latter two need a guide image connected |
| Input | `Black Point` / `White Point` | Levels, the last step |
| Input (optional) | `Preview` | Draw the result on the node face, on by default |
| Output | `Mask` | Refined mask |
| Output | `Inverted Mask` | Inverted, for nodes that process the background |

> Original. Based on the approach of ComfyUI-AusBoss "Mask Refine" (MIT), code written from scratch.

---

## Mask Crop / Crop Restore

<!-- QG-ORIGIN:BEGIN -->
> **Source**: Original (`QG_MaskCrop`) · based on the usage of "GH_MaskCropV2" from the Goohai toolbox (Goohaitools-comfyui, GPL-3.0); code written from scratch
> **Source**: Original (`QG_CropRestore`) · based on the usage of "GH_CropRestore" from the Goohai toolbox (Goohaitools-comfyui, GPL-3.0); code written from scratch
<!-- QG-ORIGIN:END -->

A companion pair of nodes following the pattern "crop the small piece, work on it, then paste it back in place":

`Extract by mask → send for upscale / redraw → paste back`

- **Mask Crop** — measure the bounding box from the drawn mask, leave an adjustable margin on each side (as a multiple of the mask's **shortest side**; 1.4 means 40% extra), then round to a multiple of 8 for latent input. Each side's margin stops at the canvas edge, so the crop box never leaves the picture (same as Goohai "Mask Crop V2"). Any area that still hangs out after multiple rounding is filled with the edge's own color rather than black
- **Crop Restore** — scale the processed crop back to the original rectangle and blend it into the original via the mask. **Pixels outside the mask are pixel-for-pixel identical to the original**; not a single pixel of the rest of the image goes through scaling

There are three ways to determine the size:

| Size Mode | What it does | When to use |
|---|---|---|
| `Original Size` | Mask + margin, rounded up to a multiple | The common "crop just right" case |
| `Square` | Pad to a square of the longest side | For resolution presets that only take square images |
| `Custom` | Frame to a specified width / height (**cover**, not fit) | When the model requires e.g. 1024×1024 |

With `Custom`, if only one side is filled and the other is 0, the filled number is treated as the **long side**: whichever dimension of the composed rectangle is longer receives it (width when width ≥ height, height otherwise), and the other side is derived proportionally (same as Goohai "Mask Crop V2"). Framing is **cover**: first pad the rectangle to the target ratio, then scale to the target size, so the subject **isn't squashed** and the excess is fill color.

### Inputs / Outputs

**Mask Crop**

| Direction | Name | Description |
|---|---|---|
| Input | `Image` / `Mask` | Image to crop, and the region to keep |
| Input | `Size Mode` | Original Size / Square / Custom |
| Input | `Custom Width` / `Custom Height` | Used only in Custom, default 1024 × 1024 |
| Input | `Round to Multiple` | Round up to an integer multiple of it, default 8; 1 disables |
| Input | `Top Expand` / `Right Expand` / `Bottom Expand` / `Left Expand` | Multiples of the mask's shortest side; 1.0 hugs the edge. Each side stops at the canvas edge, so the box stays inside the picture (matches Goohai Mask Crop V2) |
| Input | `Fill Holes in Mask` | Fill holes enclosed by the mask itself before measuring |
| Input | `Fill Method` | Edge color / Edge stretch / Black |
| Output | `Seam` | Everything needed to restore (original image + rectangle + crop size), connect to Crop Restore |
| Output | `Cropped Image` / `Cropped Mask` | The cropped piece |

**Crop Restore**

| Direction | Name | Description |
|---|---|---|
| Input | `Seam` / `Image` | Crop seam + processed crop (any size, it'll be scaled back) |
| Input | `Mask Grow` | Enlarge the mask a few pixels before pasting; 4~16 covers redraw seams |
| Input | `Feather` | Edge transitions over this many pixels, 0 = hard edge |
| Input | `Color Match` | Median color alignment to remove brightness drift from the scale round trip |
| Input (optional) | `Cropped Mask` / `Background Image` | Modified crop mask; paste onto a different background |
| Output | `Image` | Whole image after pasting back |

The whole batch (multiple frames) shares **one** crop rectangle (the union of all frames' masks), so video doesn't jitter with a different framing each frame.

**No error if no mask has been drawn yet** — the whole image passes through unchanged (with a note in the log). This usually means the workflow isn't finished yet, and that's no reason to interrupt the whole flow. Once the mask is drawn, a normal run performs the crop.

> Self-written. Functionally matches the Goohai toolbox (GPL-3.0) "Mask Crop V2 / Crop Restore"; code rewritten.

---

## One-click BG Remove

<!-- QG-ORIGIN:BEGIN -->
> **Source**: Original (`QG_BackgroundRemove`) · merged in from the author's own plugin QG-BGRemove v0.1.0 (GPL-3.0-or-later)
<!-- QG-ORIGIN:END -->

Generate a foreground mask and a transparent-background image in one node — no separate "load model → produce mask → merge alpha" chain.

| Behavior | Description |
|---|---|
| Model dropdown | Lists weights from `models/background_removal`; only files recognized by the current ComfyUI core are shown (BiRefNet v1 and v2, including v2 lite) |
| Model caching | Weights are cached by path, so consecutive images do not re-read hundreds of MB from disk |
| Image input | 3- or 4-channel images are accepted; RGB is the first three channels and the generated mask becomes alpha |
| Resolution | Square side length for inference (default 1024; 2048 for BiRefNet_HR); must be a multiple of 32 between 256 and 4096 |

### Inputs / Outputs

| Direction | Name | Description |
|---|---|---|
| Input | Image / Model / Resolution | The model is a runtime dropdown; resolution is a socketless advanced widget |
| Output | RGBA image / Mask | `rgba` is the original RGB plus the mask as alpha; `mask` is the foreground mask `[B, H, W]` |

If no compatible weight is installed, the dropdown is empty — put a BiRefNet v1 or v2 weight (e.g. `birefnet_v2_dis5k_bf16.safetensors`) in `models/background_removal` first. Unlike **Remove BG by Mask**, which cuts an existing mask, this node generates the mask from the image directly.

---

## Remove BG by Mask

<!-- QG-ORIGIN:BEGIN -->
> **Source**: Original (`QG_RemoveBGByMask`) · merged in from the author's own plugin ComfyUI-QG-Multipack v0.1.0 (GPL-3.0-or-later) "QG_RemoveBGByMask"
<!-- QG-ORIGIN:END -->

Given an image and a mask, keep the foreground according to the mask and cut everything else out to transparent. Three outputs: RGBA image (transparent background), RGB image (transparent areas filled with the outline color, so you can see the effect directly), and the cropped mask. Ideal for turning a mask from something like BiRefNet into a finished PNG.

| Behavior | Description |
|---|---|
| Hole filling | Only fills enclosed holes surrounded by the foreground, leaving the outside background untouched; three-tier fallback of `scipy → cv2 → pass-through`, which runs even if neither is installed, just skipping this step |
| Auto crop | Trims the surrounding blank space according to the foreground bounding box; `Crop factor` 1.0 is tight, 1.2 leaves a little margin; multiple frames in a batch share the union of their bounding boxes, so output sizes are uniform |
| Outline | Expands outward from the foreground edge by the specified number of pixels; the color supports `#RRGGBB` / `#RGB`, and a typo falls back to the default color rather than raising an error |
| Out-of-bounds padding | The crop box may extend beyond the original image boundaries; out-of-bounds areas are filled with transparent pixels and a zero mask, without compressing the picture |

Does not call `_qg_mask_helpers`; self-contained implementation; `binary_dilation` / `cv2.dilate` / `binary_fill_holes` all treat "outside the canvas = 0", consistent with this pack's mask semantics. Unlike `Mask Crop / Crop Restore`, there is no pasting back here — the output is the finished cutout.

### Inputs / Outputs

| Direction | Name | Description |
|---|---|---|
| Input | Image / Mask | Mask brighter than 127 is kept; size mismatches are automatically scaled to the image size; if there are too few frames, the last one is reused |
| Output | RGBA image / RGB image / Mask | Three outputs, with slot names `rgba` / `rgb` / `mask` |

---

## Mask Align

<!-- QG-ORIGIN:BEGIN -->
> **Source**: Original (`QG_MaskAlign`) · based on the usage of "Guohai - Mask Align" from Goohai Toolbox (Goohaitools-comfyui) (GPL-3.0), code written from scratch
<!-- QG-ORIGIN:END -->

Translate a drawn region to align it with another mask; if no reference is connected, align to the canvas itself.

`Horizontal` and `Vertical` each choose an anchor:

| Anchor | Effect |
|---|---|
| `Center` | Center the subject within the reference |
| `Left` / `Top` | Align the two **near edges** |
| `Right` / `Bottom` | Align the two **far edges** |
| `Unchanged` | Leave this axis as-is |

Choose one of two outputs: `Mask` is the moved mask itself (**soft edges move along with it**, it is not redrawn as a hard-edged rectangle), while `Bounding box` is a solid rectangle covering the landing spot — the bounding box is exactly what the crop node wants to receive; checking `Merge bounding boxes` also includes the reference's box.

Only **one** offset is computed for the whole batch (bounding boxes are unioned), so video frames stay aligned and don't each drift by a few pixels.

### Inputs / Outputs

| Direction | Name | Description |
|---|---|---|
| Input | `Mask` | The mask to move |
| Input | `Horizontal align` / `Vertical align` | Anchor for each axis |
| Input | `Output` | Mask / Bounding box |
| Input | `Merge bounding boxes` | In bounding-box mode, include the reference's box as well |
| Input (optional) | `Reference mask` | Alignment reference; anything not fully transparent counts |
| Output | `Mask` | The moved mask, unchanged in size |

> Written from scratch. Functionally equivalent to "Mask Align v2" from Goohai Toolbox (GPL-3.0), with the code rewritten.

---

## Crop For Inpaint / Stitch Inpaint

<!-- QG-ORIGIN:BEGIN -->
> **Source**: Original (`QG_CropForInpaint`) · based on the usage of "Crop For Inpaint 🆎" from ComfyUI-AusBoss (MIT), code written from scratch
> **Source**: Original (`QG_StitchInpaint`) · based on the usage of "Stitch Inpaint 🆎" from ComfyUI-AusBoss (MIT), code written from scratch
<!-- QG-ORIGIN:END -->

A pair of nodes for "inpainting": `Crop For Inpaint` cuts out the area to be painted according to the mask, and `Stitch Inpaint` pastes the finished result back.

How it differs from `Mask Crop → Crop Restore`:

| | Mask Crop → Crop Restore | Crop For Inpaint → Stitch Inpaint |
|---|---|---|
| Purpose | Pure geometric cropping, cut out for upscaling, face swapping, or individual processing | Inpainting / outpainting, where the model needs to understand the surroundings |
| Context | Expands by a multiple of the shortest side | `Context multiplier` + `Extra context`, and can also resample by target area |
| Pasting back | Hard paste, blended only by feathering | Feather blending + color matching + edge halo repair + gradient along the image's own edges |
| Data | Its own pair `QGSeam` | `AUSBOSS_STITCHER`, interoperable with AusBoss |

### Crop For Inpaint

Crops the region according to the mask bounding box, with context around it, scales it to a size the sampler accepts, and outputs a copy of **stitching data** at the same time.

- `Context multiplier` — 1.0 hugs the mask, 1.2 is the default
- `Paste-back feathering` — feathers only the paste-back edge, leaving the sampling mask untouched; to change the inpaint range use `Mask Grow/Shrink` / `Mask Feather`
- `Target area` / `Target width & height` — scales the cropped image to the target size; `Size alignment` ensures it is accepted by the sampler; `Target area` defaults to 1.0 megapixels on a newly added node, while old workflows / API prompts that omit it keep the crop's own size (0 means the original size too)
- `Expand left / right / top / bottom` — directly grows the canvas; this is its outpainting usage
- `No overflow` (on by default) — context stops when it hits the image edge, so the model only sees real pixels

Three outputs: `Cropped image`, `Sampling mask`, `Stitching data`.

**If the mask is empty, the whole image is selected**, and stitching back leaves it unchanged. The 64×64 placeholder given by the core "Load Image" when no mask is drawn counts as "empty", not "error", so it won't block the entire prompt.

### Stitch Inpaint

- `Stitching data` — connect to `Crop For Inpaint`; when outpainting with a padded canvas, it can also come from `Crop + Rotate + Pad`
- `Inpainted image` — the result from the sampler; it's fine if the sampler changed the size, it will first be scaled back to the crop window
- `Seam method` — `Classic paste-back` (default, used by existing workflows) / `Blend into image` (more natural for outpainting and diagonal rotations, with the gradient along the image's own edges handled by the original image)
- `Color matching` — pulls newly generated areas back when they come out too bright, too dark, or too warm; only meaningful with feathering
- `Edge halo repair` — turn on when a feathered seam leaves a dark or bright ring; requires the optional `pymatting`
- `Seamless edges` — turn on when the new area comes back a little lighter, darker or a different colour and the seam shows; its colours bend to meet the picture right at the paste edge and its detail stays, classic paste-back only (pure torch solver, no extra package)

Pixels untouched by stitching are **bit-for-bit identical to the original image**, with no resampling. The `Blend mask` marks the changed area and can be fed to color matching or composite nodes.

### Interoperability with AusBoss

When both plugins are installed, either side's crop can feed either side's stitch, with pixel-identical results — the
type name used for interoperability is deliberately preserved; renaming it would make the two sides fail to recognize each other and break old workflows outright. See the internal identifiers and assertions in
[Implementation Notes · Interoperability with AusBoss](docs/implementation-notes.md#与-ausboss-互通的内部标识).

---

## Text Replace

<!-- QG-ORIGIN:BEGIN -->
> **Source**: Original (`QG_TextReplace`) · based on the usage of "CR_TextReplace" from ComfyUI_Comfyroll_CustomNodes (MIT), code written from scratch
<!-- QG-ORIGIN:END -->


Up to three "find → replace" pairs, letting you set up a whole cleanup chain at once.

- **Selectable mode** — `Literal` (default): parentheses, dots, vertical bars, and backslashes are ordinary characters, so `(red:1.3)`
  in a prompt can be removed as a whole; `Regex`: processed as a regular expression, and the replacement can use `\1` backreferences — **a malformed regex raises an error directly**
- **Three rule sets** — applied in order 1 → 2 → 3; later rules see the results of earlier ones
- **Skip when empty** — if a "find" field is left empty, that whole rule set is skipped. The upstream inserts the replacement between every character
  (`hello` → `XhXeXlXlXoX`); QG adds a guard so an accidental replacement value won't ruin the text

### Inputs / Outputs

| Direction | Name | Description |
|---|---|---|
| Input (required connection) | `Text` | The text to change, connected from upstream |
| Input (dropdown) | `Mode` | `Literal` / `Regex`, default Literal |
| Input (optional) | `Find 1` / `Replace 1` … `Find 3` / `Replace 3` | Three replacement rules |
| Output | `String` | The replaced text |

> Original. Based on the approach of Comfyroll Studio (`CR Text Replace`, MIT), code written from scratch.

> **Automatic migration of old workflows**: in v0.9.3 and earlier this node was ported from elsewhere; `Text` was a
> text box typed directly into the node, with an extra "Text List" slot. Now `Text` can only be connected from upstream; when opening an old save, the mode is reset automatically,
> the originally hand-typed text gets a "Multiline Text" node connected to it, and the empty "Text List" slot is removed.
> If "Text List" in an old save **has a wire connected**, that wire is left untouched; you need to reconnect the upstream to `Text`.

---

## Text Split

<!-- QG-ORIGIN:BEGIN -->
> **Source**: Original (`QG_TextSplit`) · based on the usage of "TextSplitByDelimiterEnhanced" from ComfyUI_Muye (MIT), code written from scratch
<!-- QG-ORIGIN:END -->


Splits text by a delimiter; the default delimiter is `<think>` — exactly cutting out the model's thinking block.

- **Three outputs** — `All segments` (the combined result of splitting all inputs), `Single split` (the complete split of the selected input), `Specified segment` (the Nth segment)
- **Each with its own index** — the pick position for the three outputs is controlled by `Summary index` / `List index` / `Segment index` respectively (1-based; 0 = empty)
- **Regex delimiter support** — turn on `Use regex` to interpret the delimiter as a regular expression

### Inputs / Outputs

| Direction | Name | Description |
|---|---|---|
| Input | `Input source` | `Text box` uses the single text below; `External list` uses the connected `External text list` |
| Input | `Text` / `Delimiter` / `Use regex` | Splitting criteria |
| Input | `Segment index` / `List index` / `Summary index` | Pick position for the three outputs |
| Input (optional) | `External text list` | Input in `External list` mode |
| Output | `All segments` / `Single split` / `Specified segment` | The first two are lists, the third is a single string |

> Original. Based on the approach of ComfyUI_Muye (Text Split by Delimiter, MIT), code written from scratch.

---

## String Constant / String Constant Multiline

<!-- QG-ORIGIN:BEGIN -->
> **Source**: Original (`QG_StringConstant`) · based on the usage of "StringConstant" from ComfyUI-KJNodes (GPL-3.0-or-later), code written from scratch
> **Source**: Original (`QG_StringConstantMultiline`) · based on the usage of "StringConstantMultiline" from ComfyUI-KJNodes (GPL-3.0-or-later), code written from scratch
<!-- QG-ORIGIN:END -->

Write a fixed piece of text on the node and feed it directly downstream as a STRING output — no need to connect an upstream text node for fixed prompts, filename fragments, or tags.

- **Single-line version**: one text box; whatever you type is output as-is, with no trimming or rewriting
- **Multiline version**: a multiline text box plus a `Remove line breaks` toggle. When on (default), all line breaks and leading/trailing whitespace are removed, turning a prompt written across lines into a clean single line; when off, output is verbatim
- Both versions are plain strings; the save key is the English `string`, shown as "字符串" (String) in the Chinese interface via the language pack

| Direction | Name | Description |
|---|---|---|
| Input | `String` | The fixed text entered on the node (can span lines in the multiline version) |
| Input (multiline version) | `Remove line breaks` | On = remove all line breaks and leading/trailing whitespace; Off = pass through verbatim |
| Output | `String` | The constant text, output verbatim or cleaned according to the toggle |

---

## Text Concat

<!-- QG-ORIGIN:BEGIN -->
> **Source**: Original (`QG_TextConcat`) · based on the usage of "CR_TextConcatenate" from ComfyUI_Comfyroll_CustomNodes (MIT), code written from scratch
<!-- QG-ORIGIN:END -->


`text1 + delimiter + text2 + …`. Text inputs are all **slots** (must be connected from upstream); the delimiter is a widget.

- **Slots grow automatically** — the backend declares eight slots, `text1`–`text8`, while the UI shows only the first two by default;
  connecting the last one automatically grows the next, up to eight, and disconnecting the last slot retracts it.
  All eight keys existed before the refactor (older versions had only `text1`/`text2`), so old workflows still open
- **No trimming at all** — joining an empty string and `b` with `-` gives `-b`. If you want a space, put a space in the
  delimiter; for something like `subject, modifier`, fill in `, `
- **Delimiter inserted verbatim** — a line break gives a line break, `|` gives a vertical bar; no escaping
- **The useless upstream output was removed** — the original declared two output ports, but the function returned only one item,
  so the second port never got a value; it was dropped when porting

| Direction | Name | Description |
|---|---|---|
| Input | `Text 1` … `Text 8` | The segments to concatenate, all connected from upstream; only the first two shown by default |
| Input | `Delimiter` | What is inserted between segments, copied verbatim |
| Output | `String` | The concatenated whole |

> Original. Based on the approach of Comfyroll Studio (`CR_TextConcatenate`, MIT), code written from scratch.

---

## Prompt Line

<!-- QG-ORIGIN:BEGIN -->
> **Source**: Original (`QG_PromptLine`) · merged in from the author's own plugin ComfyUI-QG-Multipack v0.1.0 (GPL-3.0-or-later) "QG_PromptLine"
<!-- QG-ORIGIN:END -->


A big block of prompts, one per line, split entirely into a list for downstream to use line by line. Both output ports carry the same content:
`STRING` is a list of strings, `COMBO` is the same data as a list of options (which can directly drive a downstream dropdown input).

- **Splits only on line breaks** — ignores commas, vertical bars, and spaces, and does not support regex. To split by a delimiter use "Text Split"
- **Remove empty lines** — when on (default), blank lines and whitespace-only lines are dropped before slicing by start index / maximum rows;
  when off, they are preserved verbatim and empty lines still occupy a position
- **Start index never errors out of range** — if it exceeds the last line, the last line is used; if the text is entirely empty, an empty list is returned
- **Get values from COMBO link** — a button on the canvas. After connecting this node's `COMBO` port to a dropdown input and clicking it,
  all options of that dropdown are filled into the text box line by line, saving you from copying a long list of model names / sampler names by hand

| Direction | Name | Description |
|---|---|---|
| Input (required) | `prompt` | Multiline text, one item per line |
| Input (required) | `start_index` | Which line to start from (0 is the first line) |
| Input (required) | `max_rows` | Maximum number of lines to take; if fewer are available, the actual count is used |
| Input (required) | `remove_empty_lines` | Whether to drop blank and whitespace-only lines first |
| Output | `STRING` | The selected lines, in order, as a list of strings |
| Output | `COMBO` | The same line data, output as a list of options |

> Not redundant with "Text Split": that one splits by a delimiter (regex supported) and then picks a segment by index, with mixed scalar +
> list outputs; this one splits only on line breaks and outputs the whole list, with no notion of delimiters or picking segments, and adds the COMBO port and the button for copying options.

---

## Size Selector

<!-- QG-ORIGIN:BEGIN -->
> **Source**: Original (`QG_SizeSelector`) · based on the usage of "MuyeSizeSelector" from ComfyUI_Muye (MIT), code written from scratch
<!-- QG-ORIGIN:END -->


Pick a ratio and the node directly gives you an empty Latent plus the actual width and height.

- **Presets + custom** — the preset list covers common ratios; you can also enter your own in `Ratio`, e.g. `16:9`, `2.39:1`, `1 1`
- **Long-side scaling** — `Long side` = 0 uses the preset's original size; set it to N to scale the long side to N while keeping the ratio
- **Megapixels** — `Megapixels` = `1.0` / `2.0` determines size by area, with shape still decided by the ratio
- **Latent channels** — 4 for SD1.5 / SDXL, 16 for Flux / SD3 / video models (**upstream hardcodes 16, here it is optional**)
- **Frame count and alignment** — `Frame count` greater than 0 means a video model; `Alignment multiple` snaps width and height to multiples of 8/16/32
- **No ratio drift** — when ratio and alignment multiple are both active, solve as `w = rx·k`, `h = ry·k`, so both dimensions
  land on the grid while the ratio stays exact; upstream instead "changes the ratio first, then rounds each up separately", which drifts (16:9 at 32
  was once computed as 1344×768 = 7:4)
- **Automatically adapts to the model's downscale factor** — the output Latent declares "made with 8× downsampling"; 16× models
  (Qwen Image 2.x, Flux 2 Klein) are converted by the sampler itself; without this declaration, the output would be exactly twice the set value

### Inputs / Outputs

| Direction | Name | Description |
|---|---|---|
| Input | `Preset size` / `Batch size` | Starting size and batch size |
| Input | `Long side` / `Ratio` / `Frame count` / `Alignment multiple` / `Latent channels` | Fine-tuning of size |
| Input (optional) | `Width (override)` / `Height (override)` | Connect any value; if greater than 0, it takes priority |
| Input (optional) | `Megapixels` | 0 = unused; non-zero determines size by this area |
| Output | `Latent` / `Width` / `Height` / `Frame count` | Empty latent tensor + the values actually used |

> Original. Based on the approach of ComfyUI_Muye (Size Selector, MIT), code written from scratch.

---

## Empty Latent Resolution (ratio + megapixels in one step)

<!-- QG-ORIGIN:BEGIN -->
> **Source**: Original (`QG_EmptyLatentResolution`) · merged in from the author's own plugin ComfyUI-EmptyLatentResolution (MIT) "EmptyLatentResolution"
<!-- QG-ORIGIN:END -->

The official "Resolution Selector" computes width and height, and the official "Empty Latent" consumes them, requiring two wires in between. This node combines the two steps into one:
pick a ratio, give megapixels, and get an empty Latent directly, with the computed width and height also sent out.

- **Two wires saved** — width and height are computed and used inside the node, while `width` / `height` are also output as integers,
  so places downstream that need dimensions no longer need an extra measurement node
- **Eight ratios, named in photographic terms** — `1:1` / `3:2` / `2:3` / `4:3` / `3:4` / `16:9` / `9:16` / `21:9`,
  labeled in the dropdown as Square / Portrait Photo / Widescreen and so on; those with Portrait are portrait orientation
- **Size by area** — `Megapixels` = `1.0` / `2.0` computes by total pixels, with shape still set by the ratio:
  1.0 MP at 1:1 is about 1024×1024, and 2.0 MP at 3:4 is 1256×1672
- **Adjustable alignment multiple** — `Alignment multiple` defaults to 8 (aligned with the latent's 8× downsampling); 16 / 32 / 64 are for newer-generation models;
  width and height are first rounded to the multiple and then aligned, so no half-cells occur
- **Same as the official calculation** — the sizing algorithm is line-for-line identical to the official `ResolutionSelector` (same `sqrt` scaling,
  same multiple rounding), with **all 128 parameter combinations tested identical** across 8 ratios × 4 megapixel levels × 4 multiples;
  the latent structure also matches the official `EmptyLatentImage` (4 channels, same `intermediate_device` /
  `intermediate_dtype`, and likewise carrying `downscale_ratio_spacial=8`) — so replacing those two nodes with this one
  does not change the output size
- **See the result right on the node** — comes with a resolution preview box that draws the resulting shape live as you drag the ratio or megapixels,
  so you don't have to run once to find out the computed size

### Inputs / Outputs

| Direction | Name | Description |
|---|---|---|
| Input | `Aspect ratio` (`aspect_ratio`) | Eight preset ratios, determining the shape |
| Input | `Megapixels` (`megapixels`) | Target total pixels (in millions), determining the size |
| Input | `Batch size` (`batch_size`) | How many empty latents to produce at once |
| Input (advanced) | `Alignment multiple` (`multiple`) | Width and height are rounded to this multiple, default 8 |
| Input (optional) | `Resolution preview` (`preview`) | Preview widget, reads the three widgets above, not part of submission |
| Output | `Latent` / `Width` / `Height` | Empty latent tensor + final pixel width and height |

---

## Resize Image / Mask (10 scaling modes)

<!-- QG-ORIGIN:BEGIN -->
> **Source**: Original (`QG_ResizeImageMask`)
<!-- QG-ORIGIN:END -->

- A from-scratch equivalent of ComfyUI's built-in "Resize Image/Mask" node — a drop-in replacement for existing wires
- Ten modes: exact width & height, scale by factor, longest side, shortest side, width only, height only, total pixels, match another input's size, scale + crop, scale + stretch
- **Image in, image out; mask in, mask out**: the output type follows the input type automatically
- When sizes differ, choose stretch or center-crop (preserving aspect ratio); interpolation: area / lanczos / bicubic / bilinear / nearest-exact
- Resampling calls the exact same underlying function as the built-in node, so results are pixel-identical; dropdown values reuse the built-in English strings, keeping saved workflows / API compatible
- Division of labor with Image Scale: that one uses a different parameter system (long / short side, fill color, etc.); this one is a drop-in equivalent of the built-in node, operated the built-in way

```text
image or mask → Resize Image / Mask (pick a scaling mode) → resized image or mask
```

---

## Image Fit Resize

<!-- QG-ORIGIN:BEGIN -->
> **Source**: Original (`QG_ImageFitResize`) · based on the usage of "Image Resize" from ComfyUI-AusBoss (MIT), code written from scratch
<!-- QG-ORIGIN:END -->

Resizes images by "pixel budget / side length / width & height / multiple", adding two more targets and "fit to canvas" compared with Image Scale:

```
Image 1024×768  →  target = pixel budget 1.0MP  →  1155×866 (~1.00MP)
Image 1024×768  →  target = width/height 1000×1000 + fit to canvas  →  1000×750 (no crop, no padding)
Image 1024×768  →  target = width/height 1000×1000 + crop  →  1000×1000 (center-crop the overflow)
```

- The mask follows exactly the same geometry as the image; strips added by padding modes are 1.0 in the mask and can be used directly as an inpaint mask
- Only "width/height" mode can actually encounter a ratio mismatch; in other modes the target box is derived from the source ratio (no cropping or padding)
- **Anchor** (center / top / bottom / left / right) determines which side is kept when cropping and which side gets the padding strip; it appears only in those two strategies, since stretch and fit-to-canvas have no spare space
- Divisible-by snaps the final width and height to the nearest multiple (16 for WAN), meeting latent-space size requirements
- Nearest neighbor uses `nearest-exact` (in phase with `common_upscale` in the ComfyUI ecosystem), not torch's default `nearest` — the latter is offset by half a pixel overall, causing a one-pixel shift when combined with other nodes

---

## Aspect Ratio Scale

<!-- QG-ORIGIN:BEGIN -->
> **Source**: Original (`QG_AspectRatioScale`) · based on the usage of "LayerUtility: ImageScaleByAspectRatio V2" from ComfyUI_LayerStyle (GPL-3.0-or-later), code written from scratch
<!-- QG-ORIGIN:END -->

Pick the target aspect ratio first, then derive the canvas from an edge or a pixel budget. The original size and the final width/height are also output as values.

```
Image / mask → [Aspect Ratio Scale] → Image / Mask / Original Size / Width / Height
                Ratio / Scale To Side / Scale To Length
```

- **Aspect ratio**: source ratio, a custom width/height ratio, or presets such as 1:1, 3:2, 4:3 and 16:9
- **Scale to side**: `scale_to_length` can mean the longest side, shortest side, width, height, or total kilopixels; `None` keeps the source size and only applies the new ratio
- **Fit**: letterbox (scale inside the canvas and pad with a background colour), crop (cover and centre-crop), or fill (stretch)
- **Round to multiple**: snap the final width/height up to 8, 16, etc.; choose `None` to keep the exact size
- Image and mask share one geometry and must have the same size; when only one is connected, the other is filled with black so the output ports stay valid

---

## Batch Split

<!-- QG-ORIGIN:BEGIN -->
> **Source**: Original (`QG_BatchSplit`) · based on the usage of "Split Batch" from ComfyUI-AusBoss (MIT), code written from scratch
<!-- QG-ORIGIN:END -->

Splits a batch of images into two segments by frame number, to be sent to different processing:

```
6 frames + split point 2  →  a: frames 1–2   b: frames 3–6
```

- Both segments must keep at least one frame — the valid range is stated directly in the error, rather than silently returning an empty half
- The cut parts are slice views; pixels are not copied

---

## Batch Merge

<!-- QG-ORIGIN:BEGIN -->
> **Source**: Original (`QG_BatchMerge`) · based on the usage of "Merge Batches" from ComfyUI-AusBoss (MIT), code written from scratch
<!-- QG-ORIGIN:END -->

Merges two batches back into one, with A's frames first:

```
A (3 frames) + B (2 frames)  →  5 frames
```

- When resolutions differ, "size mismatch" decides which side to scale (bilinear) or raises an error directly
- A channel-count mismatch raises an error directly — silently adding / dropping the alpha channel is not this node's job

---

## Seam Metrics

<!-- QG-ORIGIN:BEGIN -->
> **Source**: Original (`QG_TileSeamMetrics`) · ported from the workspace's own ComfyUI-SeamLab `SEAM_SeamMetrics`, code written from scratch
<!-- QG-ORIGIN:END -->

No-reference seam quality check: it compares gradient discontinuity and Lab colour jumps inside the expected overlap bands against the image's own in-tile baseline and returns a seam index (lower means less visible seams) plus a text report. Use it to A/B compare stitching settings (for example before and after changing Seam Tile Merge blend or colour fit).

```
finished image + (optional) stitcher / reference
     ↓ Seam Metrics
seam score + report
```

- **Stitcher**: connect the stitcher from Tiled Upscale / Tiled Square Upscale to evaluate against the real grid (non-square tiles and real overlap); leave it unplugged to rebuild a square grid from Tile Size and Overlap
- **Reference**: connect a clean source to also get PSNR / MAE in the report
- **Batches**: each frame is evaluated on its own; the score is the mean over frames and the report is split per frame
- Shares the same evaluator as the seam score output of Seam Tile Merge (Seam Tile Merge scores its own result; this node scores any finished image)

---

## Seam Tile Merge

<!-- QG-ORIGIN:BEGIN -->
> **Source**: Original (`QG_TileMerge`) · based on the usage of "Tiled Upscale Stitch 🆎" from ComfyUI-AusBoss (MIT), code written from scratch
<!-- QG-ORIGIN:END -->

The advanced sibling of Tiled Upscale Stitch: same stitcher from Tiled Upscale / Tiled Square Upscale, with blending, colour fitting, alignment, seams and edge repair all exposed, plus a seam quality score for tuning and A/B comparison.

```
repainted tiles + stitcher from Tiled Upscale / Tiled Square Upscale
     ↓ Seam Tile Merge (stitcher required)
finished image + diagnostics (per-step summary + seam report) + seam score
```

- **Blend mode**: multi_band (Laplacian pyramid, default) / gaussian (smoothstep) / linear (triangle) / none (later tile overwrites); **Blend strength** interpolates between hard overwrite and full blend
- **Colour fit**: overlap (joint least-squares gain/bias across shared bands, default) / histogram (per-channel CDF match to the source tiles) / none; **Colour strength** 0 is off, 1 is full
- **Seam mode**: dp finds a minimum-energy seam inside the overlap (gaussian / linear only); **Blend band** above 0 switches to narrow exclusive blending
- **Align mode**: translation estimates a sub-pixel shift against already placed neighbours and writes each tile's shift or skip reason to diagnostics; estimates above **Max align shift** are skipped
- **Final colour match**: aligns low-frequency colour of the finished image to the source while keeping high-frequency detail (0 is off); **Edge repair** repairs noticeably dark outer edge bands of each tile (pixels, 0 is off)
- **Outputs**: image, diagnostics (per-step summary + seam report, split per frame for batches), seam score (lower = less visible; mean over frames)
- Compared with Tiled Upscale Stitch: that one is the default pairing with few controls; this one opens every advanced control. Both use the same `QG_TILE_STITCHER`; pick one per workflow
- New nodes show only Blend mode and Colour fit; the rest fold under the Advanced options toggle (state saved with the workflow)

---

## Tiled Upscale Stitch

<!-- QG-ORIGIN:BEGIN -->
> **Source**: Original (`QG_TiledUpscaleStitch`) · based on the usage of "Tiled Upscale Stitch 🆎" from ComfyUI-AusBoss (MIT), code written from scratch
<!-- QG-ORIGIN:END -->

After the sampler has repainted each tile, use this to stitch the tiles back to the original image size:

```
4 tiles repainted by the sampler + the tiled-upscale stitcher → 1 finished image + per-tile diagnostics
```

- The overlapping bands of adjacent tiles are gradient-blended (triangular weights summing to 1), leaving no hard seams
- By default, each tile's color is pulled back to the corresponding area of the original image using LAB (linear fitting, noise-resistant), avoiding color differences between tiles
- Set "Keep original colors" to 0 to use the model's colors entirely; a batch of images in gives a batch of finished images out
- "Registration alignment" is a legacy switch: when on, each tile is first aligned to its corresponding area in the original image with ECC before stitching; off by default, behavior is exactly as before
- "Align mode" = translation registers each redrawn tile against the tiles already placed using sub-pixel phase correlation, writing each tile's shift or skip reason to "Diagnostics"; shifts above "Max align shift" pixels are rejected as unreliable. Off by default
- "Blend band" = 0 uses the symmetric full-overlap gradient; above 0, the overlap body belongs to the later tile with a narrow blend at the seam plus a tone match against placed neighbours. Use only if full-overlap blending shows ghosting without stray hallucinations
- The enhanced path (Align mode = translation or Blend band > 0) also repairs noticeably dark outer edge bands of each tile (up to 6 px; only clearly darker edges are touched, normal tiles stay unchanged)
- "Color matching method" can be Wavelet / Lab / AdaIN / Covariance, with strength controlled by "Keep original colors"; the default "Keep original colors" keeps the original LAB fitting

---

## Tiled Square Upscale

<!-- QG-ORIGIN:BEGIN -->
> **Source**: Original (`QG_TiledSquareUpscale`) · based on the usage of "Tiled Square Upscale (ItsGemTools)" (MIT), code written from scratch
<!-- QG-ORIGIN:END -->

Cuts the picture into square tiles of one fixed side length (2048×2048 by default, matching 2048×2048 training crops), so every tile matches the resolution the model was trained on. Its stitcher uses the same `QG_TILE_STITCHER` contract as Tiled Upscale and connects directly to Tiled Upscale Stitch.

```
A 1088×1920 image → target 16MP + tile size 2048
     ↓ Tiled Square Upscale
Output: 6 square 2048×2048 tiles + stitcher + reference image + 3008×5312
     ↓ sampler repaints each tile → Tiled Upscale Stitch
```

- **Tile Size**: 512–2048 (step 32), default 2048. It only decides how many tiles you get and how much each one sees, **not the finished size**. Lower it one notch at a time (1536 → 1024 → 768 → 512) if you run out of memory; tile count and seams grow quickly.
- **Exact aspect ratio**: the finished size is derived from the input aspect ratio with minimal rounding error, avoiding the ~1% drift from snapping each side independently.
- **Flush edges**: tile starts are spread evenly along each axis with the first and last tiles flush to the edges. To keep every tile square, the actual overlap is capped at half the tile side and can also be larger when starts are spread evenly; the report states the real overlap.
- **Safety limits**: more than 144 tiles raises an error asking for a larger tile size or fewer megapixels; a side below 1024 with multiple tiles adds a note about reduced global context.
- Compared with Tiled Upscale: that node finds the fewest tiles of roughly square shape; this one pins every tile to an exact square for fixed-resolution trained models.

---

## Tiled Upscale

<!-- QG-ORIGIN:BEGIN -->
> **Source**: Original (`QG_TiledUpscale`) · based on the usage of "Tiled Upscale 🆎" from ComfyUI-AusBoss (MIT), code written from scratch
<!-- QG-ORIGIN:END -->

Cuts a large image into tiles the model can handle, repaints each tile, then stitches them back:

```
A 512×768 image → target 4MP
     ↓ Tiled Upscale
Output: 4 tiles (sent to the sampler for per-tile repaint) + stitcher + reference image + 2464×1632
     ↓ sampler repaints each tile
     ↓ Tiled Upscale Stitch (connect the stitcher)
Finished: 2464×1632, seams gradient-blended, each tile's color pulled back to the original
```

- Images smaller than "megapixels per tile" stay whole and uncut; every side of the target size is snapped to "Divisible-by"
- Small images are not force-repainted to a size far beyond their own detail ("Repaint limit"); the remainder uses ordinary upscaling
- Default overlap is 128px; when stitching back, the overlapping bands are gradient-blended, so no hard seams are visible
- The "Reference image" is the original image simply upscaled, for side-by-side comparison with the finished result
- The report states whether "image too small, suggested target megapixels" was triggered

---

## Tiled Redraw

<!-- QG-ORIGIN:BEGIN -->
> **Source**: Original (`QG_TiledRedraw`) · based on the usage of "TiledUpscale" from ComfyUI-TiledUpscale (MIT), code written from scratch
<!-- QG-ORIGIN:END -->

Cuts the picture into overlapping tiles, runs each tile through encode → sample → decode on its own, and blends them back with feather weights: one node does "split + per-tile sampling + stitch". Output keeps the input size — **this node does not enlarge**; to upscale, enlarge first with Tiled Upscale or an upscale model, then refine here.

```
A 1024×1024 image → 4 columns, 4 rows, overlap 0.25
     ↓ Tiled Redraw (model / positive / negative / VAE)
Finished: 1024×1024 (same size), overlaps feather-blended, colours pulled back to the original
```

- **Split**: `tiles_x` / `tiles_y` set the columns / rows; each tile side is snapped to a multiple of `multiple` (16 works for 8× and 16× VAEs; values below the VAE's own stride are raised to it); first and last tiles sit flush on the edges; 1 means no split
- **Per-tile sampling**: each tile is encoded alone (batch of one), so video-style VAEs never pack tiles into frames; `steps` is the sigma-grid length (distilled LoRAs need their native count), `start_at_step` / `end_at_step` pick the slice, default 3→4 runs only the last step; tile k uses `seed + k`
- **Stitch**: overlaps are feather-weighted; `keep_colors` (default 1) pulls each tile's colour to its source area with a LAB straight-line fit; 0 turns it off
- **Stitcher**: the `stitcher` output is the same `QG_TILE_STITCHER` as the tiling nodes — connect it to Seam Metrics, or to Tiled Upscale Stitch / Seam Tile Merge to rejoin
- **Batches**: frames are processed one after another, each restarting tile seeds from `seed`
- Compared with Tiled Upscale + sampler + Tiled Upscale Stitch: the split chain lets you swap the sampler or intermediate nodes and tune the advanced stitch; this node is the one-node shortcut with fewer controls

---

## Kandinsky SR2 Upscale

<!-- QG-ORIGIN:BEGIN -->
> **Source**: Original (`QG_KandinskyUpscale`)
<!-- QG-ORIGIN:END -->

One-step generative super-resolution. The model and VAE are selected directly in dropdowns; no separate loader node is needed.

```
Image → [Kandinsky SR2 Upscale] → Image
         Model / VAE / Scale Factor / Creativity
```

- **Scale factor**: 1x native enhancement without changing size; 2x/4x in a single pass; 8x/16x in two cascaded stages (long edge capped at 12288)
- **Creativity**: 0–8; 0 is the most faithful, 4 is balanced, 8 adds the most detail and may invent some (applies to the first cascade stage only)
- **Refine creativity**: 8x/16x second stage only, 0–4, default 1 (faithful). Higher values add more detail to the second pass but may introduce fake detail.
- **Tile batch**: tiles sent through the model at once. Default 1; set 0 to auto-estimate from free VRAM (1–8, falls back to 1 on low VRAM); retries tile-by-tile if VRAM runs out.
- **Sharpen strength / sigma**: 1x only. 1x enhancement can smooth away some of the source's high frequencies; these control how strongly the source detail is re-injected and the Gaussian radius used to split it. Strength defaults to 1.0 (current behavior), sigma to 1.5; set strength to 0 to disable. No effect at 2x/4x/8x/16x.
- **Color align**: 1x only, to suppress overall color cast. `off` (default) keeps the model's colors; `mean-std` matches the enhanced image's per-channel mean/std to the source; `lab` transfers only the source's low-frequency chroma while luminance stays with the model. No effect at 2x/4x/8x/16x.
- **Multi-GPU**: experimental, off by default. When enabled with two or more GPUs, DiT tiles are split across them alternately; it automatically falls back to a single GPU with a log note if fewer than two GPUs are available or an error occurs.
- **Timestep override**: `auto` (default) picks the timestep from the creativity ladder; enter a baked value (e.g. `0.18`) to specify it directly and bypass the ladder. Values outside the baked table are rejected. At 8x/16x a numeric override applies only to the first cascade stage.
- **Model**: int8_convrot, official BF16 or packed v2 weights under `models/diffusion_models`; filenames must contain `kandinsky`, `imagesr` or `image_sr`. First-generation weights (19-row baked table) support 2x/4x only; selecting 1x gives a clear hint to switch weights.
- **VAE**: FLUX.1 `ae.safetensors` under `models/vae`
- **Kernel backend (`kernels`)**: execution backend for the DiT per-layer operators — `auto` (default), `triton`, or `exact`. `auto` prefers `comfy-kitchen` AdaLN and RMSNorm+RoPE, and uses self-written Triton kernels for the two gated-residual steps; it falls back to the self-written kernels when kitchen is unavailable or shape-incompatible, then warns and falls back to standard ops on non-CUDA or no-Triton setups. `triton` forces the self-written kernels (kitchen-free comparison); `exact` is the pure standard path for numerical debugging. Older workflows leave this unset and run as `auto`; output contracts are unchanged
- Weights are cached by path and precision, so the same model is read only once; no extra pip package is required

The companion node "Kandinsky SR2 Masked Dual" rebuilds the masked region faithfully at low creativity and adds detail outside the mask at high creativity.

---

## Kandinsky SR2 Masked Dual

<!-- QG-ORIGIN:BEGIN -->
> **Source**: Original (`QG_KandinskyMaskedDual`)
<!-- QG-ORIGIN:END -->

Uses low creativity inside the mask and high creativity outside it, then feather-blends the two results at the boundary.

```
Image + Mask → [Kandinsky SR2 Masked Dual] → Image
               Model / VAE / Scale Factor / Base Creativity / Protect Creativity / Feather
```

- **Base creativity**: creativity outside the mask; higher values add more detail
- **Protect creativity**: creativity inside the mask; lower values stay closer to the source
- **Feather**: transition radius at the mask boundary, avoiding a visible seam between the two results
- **Timestep override**: `auto` (default) picks each region's timestep from its own creativity ladder; a baked value makes both regions share that single timestep
- **Kernel backend**: same as in Kandinsky SR2 Upscale (default `auto`)
- Other inputs (model, precision, VAE, scale factor, overlap, tile batch) behave the same as in Kandinsky SR2 Upscale

---

## Kandinsky SR2 Whole Upscale (no tiling)

<!-- QG-ORIGIN:BEGIN -->
> **Source**: Original (`QG_KandinskyWholeUpscale`)
<!-- QG-ORIGIN:END -->

Kandinsky ImageSR 2.0 whole-image super-resolution: the full picture is encoded once, run through the DiT once and decoded once - no tiling and no stitching.

```
Image → [Kandinsky SR2 Whole Upscale] → Image
         Model / VAE / Scale Factor / Creativity / Decode mode
```

- **Compared with "Kandinsky SR2 Upscale"**: that node cuts the picture into 1024-pixel tiles, upscales each tile and feather-blends them back, which suits arbitrarily large images. This node sends the whole picture through the model in one pass, so there are no tile seams, at the cost of memory and time growing quickly with output area (a 1024x1024 output is about one tile of the tiled node; 2048x2048 has 4x the tokens and about 16x the attention cost).
- **Sizes**: 1x/2x/4x outputs are exact integer multiples. When a side is not a multiple of 16, the image is padded to the next multiple with replicate padding (right/bottom), then cropped back to the target size after decoding. 8x/16x run as a two-stage cascade (long edge capped at 12288), each stage still whole-image.
- **Scale factor / creativity / refine creativity**: same as in Kandinsky SR2 Upscale (1x native enhancement, 2x/4x single pass, 8x/16x cascade; creativity 0-8; refine creativity applies to the second cascade stage only).
- **Decode mode**: `fast` (default) uses the quick VAE path; `bf16` forces BF16 decode; `stock` uses the standard VAE decode as a reference/debug option. Non-CUDA setups fall back to the standard path automatically.
- **Sharpen strength / sigma / color align**: 1x only, identical meaning to Kandinsky SR2 Upscale.
- **Timestep override / kernel backend**: same as in Kandinsky SR2 Upscale.
- **Out of memory**: raises a clear error suggesting the tiled "Kandinsky SR2 Upscale" node; it never silently falls back to tiling.

---

## Realign to Source

<!-- QG-ORIGIN:BEGIN -->
> **Source**: Original (`QG_RealignToSource`) · based on the usage of "Realign to Source (EXPERIMENTAL) 🆎" from ComfyUI-AusBoss (MIT), code written from scratch
<!-- QG-ORIGIN:END -->

Measures an "edited image" back onto the position of the "original image":

```
Editing model finishes → image was scaled up by 3.8% and translated by (6, -4)
     ↓ this node
Measure the drift → one-shot affine pull-back → output an edited image that aligns pixel-for-pixel with the original
```

- Phase correlation + block matching to measure drift (sub-second on CPU within 768px); integer-pixel translations are cropped directly, without resampling
- "Empty strip fill" handles strips sliding off the edge: stretch the edge / fill from the original image / fill flat gray for repainting
- If the image was padded before editing, connect the stitcher — the result returns directly to the unpadded size, with real image content all the way to the edges
- The output "Report" is a one-line plain-language note: drift amount, confidence, and how many pixels to pad next time

---

## Batch Frame (one frame by integer index + index string)

<!-- QG-ORIGIN:BEGIN -->
> **Source**: Original (`QG_BatchFrame`) · based on the usage of "GetImagesFromBatchIndexed" from ComfyUI-KJNodes (GPL-3.0-or-later), code written from scratch
<!-- QG-ORIGIN:END -->

Takes **one frame** from an image batch by integer index, and outputs the index converted to a string verbatim. Designed for loops: connect the loop's incrementing index directly, take one frame at a time, and use the string to name files by sequence number.

```
Image batch (5 frames) + index 2  →  frame 2 + "2"
Index -1  →  last frame + "-1"
Index 7 + index wraparound on  →  frame 2 (7 mod 5) + "7"
```

- **Negative indexing**: -1 is the last frame, -2 is the second-to-last.
- **Out of range**: by default an error is raised with the batch length, making it easy to spot a misconfigured loop count; turn on "Index wraparound" to use modulo instead, so the loop never breaks due to an out-of-range index.
- The two outputs each do one job: "Image" goes to sampling/saving, "Index string" goes to filenames; leaving either unconnected does not affect the other.

---

## Batch Every Nth

<!-- QG-ORIGIN:BEGIN -->
> **Source**: Original (`QG_BatchEveryNth`) · based on the usage of "Select Every Nth" from ComfyUI-AusBoss (MIT), code written from scratch
<!-- QG-ORIGIN:END -->

Picks one image every n frames, thinning out the batch:

```
7 frames + interval 2 + skip 0  →  frames 1, 3, 5, 7 (4 frames)
7 frames + interval 2 + skip 1  →  frames 2, 4, 6
```

- Connect the video loader's fps and the output gives fps ÷ interval — the clip duration stays the same after thinning
- The skip count must be less than the number of frames in the batch; skipping them all is illegal, just like an empty batch

---

## Image Scale (image + mask together, 10 controls)

<!-- QG-ORIGIN:BEGIN -->
> **Source**: Original (`QG_ImageScale`) · merged in from the author's own plugin ComfyUI-QG-Multipack v0.1.0 (GPL-3.0-or-later) "QG_ImageScale"
<!-- QG-ORIGIN:END -->


The image and its accompanying mask are scaled together, and **the actual width and height are output as integers along the way**, so places downstream that compute dimensions no longer need a measurement node.

- **Three sizing methods** — `By long side, proportional` / `By short side, proportional` (both use the length in "Scale side to") / `Custom width & height` (uses the width and height above; 0 means derive from the other side)
- **Six scaling modes** — stretch / crop / three paddings (custom color, border color, edge pixels) / proportional by total pixels
- **Five interpolations** — bilinear / bicubic / area / nearest-exact / Lanczos. **The mask uses the same interpolation as the image**, not nearest, which is common for masks
- **Fixed direction** — which side to keep when cropping or padding: center / top / bottom / left / right
- **Execution condition** — always run, or only act when the longest side is greater than / the shortest side is less than the target
- **Divisible-by** — aligns the result to a multiple such as 8 / 16 / 64; rounding direction differs by mode
- **Connect at least one** — if only the mask is connected, the image output is a black placeholder; if the mask is not connected, the output is all black

🔴 **Several behaviors that "look wrong" but are preserved as-is** (so the same set of parameters can be swapped directly with "Image Scale V2 Guohai"):

- When scaling proportionally by long/short side and Divisible-by ≤ 1, the **scaling mode is completely ignored** — cropping and all padding modes have no effect
- The four corners of Fill\_Edge Pixels stay black and are not extended outward
- Total Pixels\_Proportional starts from `sqrt(total pixels / original aspect ratio)`, and picks a candidate within ±1 when necessary
- In the "no scaling needed" branch, a smaller Divisible-by causes a direct crop, with no re-interpolation

| Direction | Name | Description |
|---|---|---|
| Input | `Width` / `Height` | Used in custom width & height mode; 0 means derive from the other side |
| Input | `Scaling method` | By long side, proportional / By short side, proportional / Custom width & height |
| Input | `Scale side to` | Target side length in proportional modes; also used in condition checks |
| Input | `Scaling interpolation` | Five interpolations, shared by image and mask |
| Input | `Scaling mode` | Stretch / crop / three paddings / proportional by total pixels |
| Input | `Fixed direction` | Center / top / bottom / left / right |
| Input | `Execution condition` | Always / when longest side is greater / when shortest side is less |
| Input | `Fill color` | `#RRGGBB`, default `#364254` (this pack has no color picker; enter it manually) |
| Input | `Divisible-by` | 0 or 1 means no alignment |
| Input (optional) | `Image` / `Mask` | Connect at least one |
| Output | `Image` / `Width` / `Height` / `Mask` | Scaled result + actual width and height + the synchronously scaled mask |

> Parameters are aligned item by item with Goohaitools' "Image Scale V2 Guohai", so the same values can be carried straight over.
>
> This node **replaces** the former "Image Scale (pixels or percentage, crop / pad / contain)". The two are interface-incompatible
> (old: 6 widgets / 3 outputs; new: 10 widgets / 4 outputs), so the ID was changed instead of reused — opening an old workflow will
> report "node type does not exist", rather than packing 5 values positionally into 10 widgets and producing a wrong image.

---

## Image Normalize (fit images into model resolution buckets)

<!-- QG-ORIGIN:BEGIN -->
> **Source**: Original (`QG_ImageNormalize`) · merged in from the author's own plugin ComfyUI-QG-Multipack v0.1.0 (GPL-3.0-or-later) "QG_ImageNormalize"
<!-- QG-ORIGIN:END -->


Models like Qwen-Image, SDXL, and Flux don't "accept just any size" — each has a set of
standard sizes used during training (resolution buckets). This node fits an image of any size into one of those buckets: **pick the nearest bucket by ratio → scale proportionally to
cover it → center-crop the excess**. The output is always that bucket's standard size, with no stretching or distortion.

- **Model family and tier in one pick** — `Qwen-Image 1K` / `2K`, `SDXL 1K`, `SD 1.5 512` / `768`,
  `Flux 1MP` / `2MP`. ComfyUI dropdowns are static, so model family and resolution tier cannot be linked; hence the combined item
- **13 ratios** — 1:1, 4:3, 3:4, 5:4, 4:5, 3:2, 2:3, 16:9, 9:16, 21:9, 9:21, 2:1, 1:2.
  Official SDXL has only 9; ratios like 5:4 / 2:1 match the nearest neighbor
- **The cost is cropping, not distortion** — fitting a 5:4 image into a 16:9 bucket cuts off a large chunk on the left and right. To keep the whole frame, use
  the padding mode of "Image Scale"
- **Reports how much was cropped** — `Matched ratio` tells you which tier it landed in; `Width` / `Height` are the actual output dimensions,
  and `Base side length` is that tier's square side length (used to infer the scaling factor)

| Direction | Name | Description |
|---|---|---|
| Input (required) | `Image` | The image to normalize; frame count unchanged |
| Input (required) | `Model tier` | Seven model families + tier combinations |
| Input (required) | `Scaling algorithm` | lanczos (default, sharpest) / bicubic / bilinear / nearest |
| Output | `Image` | The image after cropping to the matched bucket |
| Output | `Width` / `Height` | The matched bucket dimensions |
| Output | `Matched ratio` | The bucket's ratio name, e.g. `16:9` |
| Output | `Base side length` | The 1:1 side length of that tier |

> **Not redundant with "Image Scale"**: that one is free (you decide all ten widgets — scaling mode, interpolation, Divisible-by, mask sync, fill color),
> so it is whatever size you make it; here the size is not up to you but determined by the **model tier**, and all it does is
> "fit into the nearest bucket". Choose this for images destined for Qwen-Image; choose that one for precise pixel control.

---

## Image or Latent Size (width / height / frame count in one place)

<!-- QG-ORIGIN:BEGIN -->
> **Source**: Original (`QG_ImageOrLatentSize`) · based on the usage of "Image or Latent Size" from rgthree-comfy (MIT), code written from scratch
<!-- QG-ORIGIN:END -->


Anything goes — image, mask, or Latent; the node returns three integers: `Width` / `Height` / `Frame count`.

- **Latent is automatically ×8** — a Latent stores the downsampled dimensions (`(B, 4, H/8, W/8)`);
  this multiplies them back to give you the real pixel size
- **`Frame count` is the batch dimension** — 8 images give 8, a single `(H,W)` mask gives 1, and an empty batch gives 0.
  It can be used directly to connect the batch of `EmptyLatentImage`, compute total frames, or check "whether this batch is empty"
- **Masks and images are distinguished automatically by dimensionality** — 2 / 3 / 4 dimensions are all recognized: `(B,H,W)`, `(B,1,H,W)`, `(H,W)`
  count as masks, and `(B,H,W,C)` as an image. In 4D the two look alike, so the criterion is **whether the last dimension is a channel count**
  (1 / 3 / 4); therefore **an image with height 1 is also read correctly** — one more thing this does than upstream
- **Non-torch inputs are accepted too** — numpy arrays and nested lists can all be read for shape, without falling into "cannot read"
- **Nothing connected returns 0 / 0 / 0** — no error, convenient for laying wires first and connecting upstream later
- Typical uses: connect after "Image Scale" to see the actual size, provide
  input to branches that "compute a scaling ratio from the current size", check the original size before upscaling, and use `Frame count` to assemble total duration

| Direction | Name | Description |
|---|---|---|
| Input (optional) | `Input` | Accepts image / mask / Latent |
| Output | `Width` / `Height` | Width and height; Latent already multiplied back by 8 |
| Output | `Frame count` | The batch dimension. A single `(H,W)` mask counts as 1; for Latent, dimension 0 of samples is used |

> 🔴 **Behavior change (2026-11-08)**: when something is connected but **width and height cannot be read**, it now **raises an error** instead of silently returning
> `0 / 0`. Previously, connecting a 1D tensor or a string gave 0 here, and eventually blew up at `EmptyLatentImage` with
> "width must be > 0", with no way to tell where the 0 came from. **Nothing connected still returns 0** — that is the contract.
>
> The `Frame count` output was merged this round from the author's own plugin `QG_GetImageSize` (almost entirely overlapping with this node, so no
> second similar node was ported in). The same set of shapes was compared group by group on both sides: 108 groups in 4D, 27 in 3D, and 9 in 2D,
> with width / height / frame count all identical. For 5D video latents the **time dimension is not guessed** (there is no standard dimension order);
> only batch is reported.

> Original. Based on the approach of rgthree-comfy (`Image or Latent Size`, MIT), code written from scratch.

---

## Ratio Resolution (compute width and height from a ratio)

<!-- QG-ORIGIN:BEGIN -->
> **Source**: Original (`QG_RatioResolution`) · merged in from the author's own plugin ComfyUI-QG-Multipack v0.1.0 (GPL-3.0-or-later) "QG_RatioResolution"
<!-- QG-ORIGIN:END -->


Given a ratio and a sizing method, compute width and height. **It does not produce a latent** — it only computes numbers, to be connected to anything that needs dimensions.

- **Six sizing methods** — fixed long side / fixed short side / fixed width / fixed height / total pixels / long-side range
- **Total pixels uses the same formula as the official one** — megapixels are computed as area via 1024² and then square-rooted, just like ComfyUI's built-in Resolution Selector
- **Long-side range follows the source image** — connect an image and its long side is clamped between "Long side min ~ Long side max"; without an image, 1536 is the fallback. If min is set larger than max, the two are swapped automatically
- **Original ratio** — with an image connected, its aspect ratio is used; otherwise 1:1
- **Cyan live preview next to the outputs** — change any widget and the predicted values appear immediately beside Width / Height; after execution the real result is shown (when other image nodes sit in between and dimensions can't be read before the run, the values appear only after execution finishes)
- **Widgets show/hide automatically** — selecting "Custom width & height" leaves only the two width/height boxes; "Total pixels" leaves only megapixels; "Long-side range" leaves only min / max. Unused items take no space
- **Multiple rounding** — width and height are each rounded to the nearest multiple of N (default 16). When the result is below one multiple, one multiple is still returned, never 0

### Inputs / Outputs

| Direction | Name | Description |
|---|---|---|
| Input | `Ratio` / `Mode` | 13 ratios (including Original / Custom) + 6 sizing methods |
| Input | `Fixed side pixels` | Side length used by fixed long side / short side / width / height, default 1024 |
| Input | `Megapixels` | Area in total-pixels mode, default 2.0 |
| Input | `Long side min` / `Long side max` | Clamp range for long-side-range mode, default 512 ~ 2048 |
| Input | `Custom width` / `Custom height` | Values used directly in custom width & height mode, default 1024 |
| Input | `Multiple rounding` | Default 16; 0 means round to an integer |
| Input (optional) | `Image` | Original ratio reads its aspect ratio; long-side range reads its long side |
| Output | `Ratio` / `Width` / `Height` | Ratio string (Original / Custom give the simplest integer ratio) + two integers |

> 🔴 **Not the same as "Empty Latent Resolution" or "Size Selector"**: those two produce a `LATENT` directly, for "generating a blank canvas"; this node only computes numbers and outputs integers that can be connected to any width / height parameter. To create a canvas, connect an `Empty Latent Image` after it.
>
> The algorithm is aligned item by item with Goohaitools' "Ratio Resolution", with identical results on both sides for the same parameters (1248 comparison groups).

---

## Image Compare

<!-- QG-ORIGIN:BEGIN -->
> **Source**: Original (`QG_ImageCompare`) · based on the approach of ComfyUI-AusBoss (MIT) "Image Compare A/B 🆎", code written from scratch (including Diff view, the erase Diff overlay, multi-pair stepping and the right-click result side)
<!-- QG-ORIGIN:END -->


View two versions (before / after) of an image side by side, without toggling nodes back and forth.

- **Slide** — move the pointer over the image and a vertical line follows: A is revealed on the left, B on the right. Two small A / B labels sit on either side of the line
- **A only / B only** — click `A` or `B` on the switch bar below and the panel locks to that image
- **Diff** — lights up only what changed: B is dimmed to gray and changed pixels glow teal in proportion to the change; the caption reports the changed share. Different sizes are fitted to A first
- **Erase** — one image is layered over the other, and the brush erases a patch of the top one to reveal the one underneath.
  The tool row lets you change brush width, softness, and which image is on top; `Undo` / `Clear` manage the strokes:
  - Keyboard: `[` `]` change brush width, `Shift` + `[` `]` change softness, `E` erases, `B` paints back,
    `Ctrl+Z` undoes, `Esc` cancels the stroke in progress
  - Mouse: hold `Ctrl` or the right mouse button to do the inverse of the current tool; `Alt` + right-drag adjusts the brush directly
  - **Diff switch** — what still differs from the other picture glows teal. Paint over a glowing spot to take the other picture there, and the glow goes. The glow is on screen only: Save and Copy never include it
  - **Save** — writes the blended image at its original size into ComfyUI's output directory (not an upscaled preview).
    Checking `PSD` also saves a two-layer PSD (with the strokes as the layer mask of the top layer) and a mask PNG
  - **Copy** — goes straight to the clipboard, paste into an editor or chat window (only for pages opened via localhost / https)
- **Stay on result** — when the pointer leaves the image, it returns to the "result" image. Which side counts as the result is decided by the wiring:
  B is by default the one edited from A; if B in turn feeds the source of "the image that made A", then A is treated as the result instead.
  This can be turned off in settings (`QG-tools › Image Compare › Stay on result`); when off, it snaps to whichever whole image is nearest
- **Right-click the result side** — choose whether the panel rests on A or B when the pointer leaves; the choice is saved with the workflow. Older workflows stay inferred from the wiring and are not rewritten
- **Multiple pairs** — wire a picture list to the node and one run brings several pairs; `‹ 2 / 5 ›` appears beside the caption and A / B step together. Erase saves the pair currently on screen
- **Pass-through verbatim** — both outputs are the entire batches of input A and B, so the node can be inserted in the middle of a flow and downstream continues as normal

### Inputs / Outputs

| Direction | Name | Description |
|---|---|---|
| Input | `Image A` / `Image B` | Two IMAGE inputs, each using its first frame for the preview |
| Optional input | `Filename` | Connect a wire to name the saved file (e.g. the source image's filename); directory and extension are stripped. If unconnected, the name typed in the erase row is used |
| Output | `Image A` / `Image B` | Both whole batches sent through verbatim, so downstream nodes keep working |

> Written from scratch in this project; the approach is based on ComfyUI-AusBoss (Image Compare A/B, MIT).
> Strokes are stored as **strokes** rather than a bitmap, so saving redraws them at the original image size regardless of the panel's display size;
> when the image is changed (and its size differs), old strokes are discarded automatically.

---

## Export Image (JPEG / PNG / WEBP, quality set at save time)

<!-- QG-ORIGIN:BEGIN -->
> **Source**: Original (`QG_ExportImage`)
<!-- QG-ORIGIN:END -->


The native `SaveImage` only writes PNG. Most community JPG save nodes hardcode `quality` to 90 and have you put a
"compress" node in front — that **doesn't work**: the compress node hands over a tensor, the save node re-encodes it,
and final quality is decided by the save node; that earlier knob only ruins the image once for nothing.

So here the quality knob is placed at **the step that actually encodes**:

- **Collapsed by default + gear panel at bottom right** — the node keeps a black preview stage on screen, with a small gear button at the bottom right (the same one as the Load Image footer; it lights up while the panel is open): clicking it opens a floating panel holding the six rows (Format / Quality / Chroma / Alpha / Prefix / Save to). Rows the current format does not use are dimmed and disabled (quality for PNG, chroma unless JPEG), and picking "Keep" under JPEG snaps straight back to white; the Save to row has a **Browse…** button that opens the same folder browser as Load Image Folder and writes the folder back on "Use this folder". Click outside / Esc / × / the gear again closes it; widget order and saved workflows are unchanged
- **Two-layer preview frame (same as Image Compare / Load Image)** — default size matches Image Compare (430x645); the content and preview sit inside a thin teal rounded outer frame, with the same pure black stage as Image Compare inside (1px teal border, 6px radius, image centered; before running it shows "Run once to load the export preview"); the footer bar shows the dimensions on the left, the saved filename plus format in the middle (e.g. `ComfyUI_00001_.jpg · JPEG`), and the gear at the bottom right, fully inside the outer frame
- **Three formats** — `JPEG` (lossy, smallest) / `PNG` (lossless, largest) / `WEBP` (a compromise, supports transparency)
- **`Quality` affects JPEG / WEBP only** — PNG is lossless, so the value is ignored (compression level fixed at 4,
  the same as native SaveImage)
- **`Chroma subsampling` affects JPEG only** — `4:4:4` keeps all color detail; `4:2:2` saves about 15% in size,
  with red/orange edges starting to soften; `4:2:0` saves a bit more
- **How transparency is handled** — composite onto white / composite onto black / keep transparency (supported by PNG and WEBP). When JPEG is selected,
  "Keep transparency" automatically degrades to white, so no black fringe appears
- **Filenames match the native format** — `ComfyUI_00001_.jpg`, five-digit increment, scanning the directory for the maximum and adding 1,
  so saving to the same folder as native `SaveImage` **never overwrites each other**
- **Prefix supports templates** — inside `%date:yyyyMMdd%` / `%time:HHmmss%` you can use
  `yyyy yy MM dd HH hh mm ss`; there is also `%INDEX%` (the image's position in the batch) and `%BATCH%` (the total).
  The native set `%width% %height% %year% %month% %day% %hour% %minute% %second% %batch_num%`
  is also recognized, and the two sets can be mixed
- **Can save to any directory** — leave empty to write to `output`; `auto images/2026` means a subdirectory under output;
  absolute paths, network shares (`\\NAS\share\images`), environment variables (`%USERPROFILE%\Desktop\images`), or
  `~\Desktop\images` also work. **System directories, drive roots, and a bare drive letter (`D:`) are rejected outright**,
  and relative paths may not escape `output`
- **Previews work in custom directories too** — ComfyUI's `/view` only serves `output`, so a thumbnail with the long side at most
  1600 is saved separately to `temp` for the node to display, without saving another full image just for the preview
- **Never skipped by caching** — the save node really writes to disk every time; it won't skip saving because "the input hasn't changed"
- **A passthrough output on the right** — the incoming image batch leaves unchanged, without re-encoding, so the node can sit in the middle of a chain and keep sending images downstream while saving a copy
- **Optional `Filename` input (save under original names)** — wire Load Image List's names output here: the node then runs once per image and writes each file under its own name (extension follows the chosen format); a taken name gets `_001`, `_002` instead of being overwritten. Leave it unwired for prefix + counter naming. The chain in between must stay one-in-one-out and keep order; a call that receives several images raises a clear error

| Direction | Name | Description |
|---|---|---|
| Input | `Image` | Image batch; each image is saved as a separate file |
| Input | `Format` | JPEG / PNG / WEBP |
| Input | `Quality` | 1–100, default 90 (JPEG / WEBP only) |
| Input | `Chroma subsampling` | 4:4:4 / 4:2:2 / 4:2:0 (JPEG only) |
| Input | `Transparency handling` | Composite onto white / composite onto black / keep transparency |
| Input | `Filename prefix` | Prefix + date/time and sequence-number templates |
| Input (optional) | `Save path` | Target directory; empty = `output` |
| Input (optional) | `Filename` | One name per image (wire Load Image List's names output): saved under that name, extension follows the format, clashes get `_001`; unwired uses prefix + counter |
| Output | `Image` | The incoming image batch, passed straight through unchanged (no re-encoding) |

> Original. Only borrowed the conclusion from similar nodes that "the quality knob belongs at the encoding step"; no code was ported.

---

## Color Picker (click a swatch, output HEX / RGB / HSL)

<!-- QG-ORIGIN:BEGIN -->
> **Source**: Original (`QG_ColorPicker`) · merged in from the author's own plugin ComfyUI-QG-Multipack v2.22.13 (GPL-3.0-or-later) "QG Color Picker"
<!-- QG-ORIGIN:END -->

Click the swatch to pop up a palette and pick a color; you can also type a hex value directly without picking.

- **Two outputs**: "Color widget" gives a lowercase 3/6-digit color value (all downstream color inputs accept this), while "String" is formatted by mode — HEX outputs uppercase `#RRGGBB`, RGB outputs `255, 128, 0`, and HSL outputs `120, 80%, 50%` (with a space after each comma, consistent with Guohai's color picker, whose downstream parser is written to expect this).
- Invalid color values fall back to `#213d50`; dirty strings are not passed downstream.
- Division of labor with "Color Convert": this is the color **source** (the starting point of a workflow), while that is an **intermediate converter**.

---

## Dual Color Picker (mode + primary + secondary, three outputs)

<!-- QG-ORIGIN:BEGIN -->
> **Source**: Original (`QG_DualColorPicker`) · merged in from the author's own plugin ComfyUI-QG-Multipack v2.22.13 (GPL-3.0-or-later) "QG Dual Color Picker"
<!-- QG-ORIGIN:END -->

Get "color mode + primary color + secondary color" in one go, designed as the upstream for gradient-type nodes.

- The `mode` output is a combo type and can connect directly to a downstream mode dropdown (such as `mode` on Custom Color); the two have exactly the same set of values.
- Both colors are normalized to lowercase `#rrggbb` before output.
- All three outputs can be used independently; with mode unconnected it simply acts as two color pickers.

---

## Color Convert (hex / RGB / HSL / 0-1 float conversion)

<!-- QG-ORIGIN:BEGIN -->
> **Source**: Original (`QG_ColorConvert`) · merged in from the author's own plugin ComfyUI-QG-Multipack v2.22.13 (GPL-3.0-or-later) "QG Color Convert"
<!-- QG-ORIGIN:END -->

Accepts any common notation, outputs in the target format, and additionally gives a normalized hex output.

- Recognizes: `#abc` / `abc` / `#aabbcc` / `255,128,0` / `120,80%,50%` / `1,0.5,0`; full-width commas, parentheses, and spaces are all handled.
- Output options: `#HEX` (with the hash), `HEX` (without), `RGB` (integers), `HSL` (percentages).
- Parse failures fall back to white, without raising an error that would interrupt the pipeline.

---

## Custom Color (solid / vertical gradient / center gradient backdrop)

<!-- QG-ORIGIN:BEGIN -->
> **Source**: Original (`QG_CustomColor`) · merged in from the author's own plugin ComfyUI-QG-Multipack v2.22.13 (GPL-3.0-or-later) "QG Custom Color"
<!-- QG-ORIGIN:END -->

Generates a solid-color or gradient canvas at the given width and height, with optional grayscale grain.

- **Three modes**: solid color, vertical gradient (top to bottom), center gradient (center to edge).
- **Scale** controls how fast the gradient advances or its radius; 100 is standard; at 0, the vertical gradient degrades to a normal gradient and the center gradient takes color 1 across the whole image; above 100 the transition is stretched (the interpolation coefficient is clamped to 0–1, so no color overflow).
- **Grain** is grayscale noise with the same value in all three channels; intensity = Grain/100 × 0.15.
- Large images are computed in blocks, so even an 8192-wide image won't consume hundreds of MB at once.

---

## Dominant Color (outputs uppercase #RRGGBB)

<!-- QG-ORIGIN:BEGIN -->
> **Source**: Original (`QG_DominantColor`) · merged in from the author's own plugin ComfyUI-QG-Multipack v2.22.13 (GPL-3.0-or-later) "QG Dominant Color"
<!-- QG-ORIGIN:END -->

Counts the most prevalent color in an image and gives it directly as `#RRGGBB`.

- **Downsample first**: shrink by a factor before counting, so a few stray pixels don't steal the dominant color; 8× by default.
- **Discard black/white borders**: pixels with average luminance below 15 or above 240 are thrown out as black/white borders; if all are discarded, fall back to all pixels.
- **Tolerance bucketing**: each channel is quantized by the tolerance before counting buckets, tolerating similar colors; tolerance 0 means counting exact original colors.
- Ties in frequency go to the bucket with higher luminance; only the first frame of a batch is examined. An empty batch gives an explicit error rather than silently returning a default color.

---

## Image Batch Builder (24 slots, combine as many as connected)

<!-- QG-ORIGIN:BEGIN -->
> **Source**: Original (`QG_ImageBatchBuilder`) · merged in from the author's own plugin ComfyUI-QG-Multipack v2.22.13 (GPL-3.0-or-later) "QG Image Batch Builder"
<!-- QG-ORIGIN:END -->

No need to chain a bunch of "Batch Merge" nodes — connect one slot, add another, up to 24 images.

- One slot is shown by default; connect an image to the last slot and an empty slot appears automatically; disconnect the last wire and the extra empty slot retracts.
- Each slot can hold a single image or a whole batch, which is expanded in order.
- **Size mismatch**: `Scale to the first image` aligns with bicubic (default), or `Error on size mismatch` (catch a wrong crop spec early).
- Channel count is unified to the first frame: RGBA to RGB drops alpha, RGB to RGBA adds opaque alpha.
- The output includes the actual number of frames combined.

---

## Image Composite (paste a source image onto a canvas by coordinates)

<!-- QG-ORIGIN:BEGIN -->
> **Source**: Original (`QG_ImageComposite`) · merged in from the author's own plugin ComfyUI-QG-Multipack v2.22.13 (GPL-3.0-or-later) "QG Image Composite"
<!-- QG-ORIGIN:END -->

The backdrop has a fixed size; the source image is placed at `(x + offset_x, y + offset_y)`, with optional mask blending.

- **Negative coordinates mean cropping**, unlike direct slicing, which would take pixels from the other side of the canvas and paste the left onto the right.
- **Out-of-bounds on all four sides is cropped uniformly**; when the source image falls entirely outside the canvas, the backdrop is returned unchanged with a one-line notice.
- **Frame count is the larger of the two**; the shorter side repeats its last frame to fill, so extra frames in the backdrop are not lost.
- A mask with a mismatched size is bicubically scaled to the source image size; a single-frame mask is applied to all frames.
- `offset` is an additive amount, convenient for letting an upstream dynamic value drive the position; leave it 0 when used alone.

---

## Mask Order Filter (sort / group / filter / dedupe / merge)

<!-- QG-ORIGIN:BEGIN -->
> **Source**: Original (`QG_MaskOrderFilter`) · merged in from the author's own plugin ComfyUI-QG-Multipack v2.22.13 (GPL-3.0-or-later) "QG Mask Order Filter"
<!-- QG-ORIGIN:END -->

Sorts a batch of masks by area, width/height, or position, then picks the needed segments by index.

- **Priority rule**: Area / Width / Height (forward order, largest to smallest); Top-Bottom Left-Right (columns by X, columns left to right, within a column top to bottom); Bottom-Top Left-Right (within a column bottom to top).
- **Grouping threshold**: if a left edge differs from the first segment in the same column by no more than this many pixels, it counts as the same column; 0 counts only exactly identical left edges. The group's first item is the reference, not a chained comparison, so people standing in a horizontal row won't be merged into one column.
- **Start index / Filter count**: which segment to start from and how many to take; count 0 means take to the end, and going past the tail wraps around to the beginning to fill the count.
- **Overlap factor**: skip any segment whose bounding-box IoU with an already-kept segment exceeds this ratio; 0 disables deduplication.
- **Merge masks**: Merge = take the per-pixel maximum to produce one image; Frame by frame = stack in order into a batch.
- Two outputs: `segs` on top (a custom `QG_SEGS` carrying each segment's box/label/score) and `MASK` below. A `segs` input port is also accepted (same type as Multipack's detection nodes, so it can be connected across packs).

---

## Image Mask Preview (colorized mask + segment numbers)

<!-- QG-ORIGIN:BEGIN -->
> **Source**: Original (`QG_ImageMaskPreview`) · merged in from the author's own plugin ComfyUI-QG-Multipack v2.22.13 (GPL-3.0-or-later) "QG Image and Mask Preview"
<!-- QG-ORIGIN:END -->

Colorizes the mask regions and numbers each segment, so you can tell at a glance who is who.

- Each frame of a mask batch `[B,H,W]` is treated as a separate object, colored and numbered individually (starting from 1).
- **Mask opacity** controls the strength of the coloring; **Number opacity** controls the transparency of the numbers.
- **Number scaling**: scale with the mask (font size based on each mask's own height) or fixed size (one font size for all, based on the tallest mask).
- **Number ratio** is the font size as a multiple of mask height; 0.1–0.2 is recommended for dense crowd scenes.
- The font dropdown lists files that can actually be read in the plugin's `fonts/` directory and the system font directory; without a Chinese font, numbers may show as boxes — just drop a TTF into the plugin directory.
- Colors are ordinary hex strings; pick with the swatch or type them in manually.

---

## Step Preview

<!-- QG-ORIGIN:BEGIN -->
> **Source**: Original (`QG_StepPreview`)
<!-- QG-ORIGIN:END -->


`--preview-method` is a **startup argument**: once written into the launcher, every workflow on the server follows it,
and changing it requires restarting ComfyUI. So you either turn it off globally (to peek at the sampling process you must restart),
or leave it on globally (workflows that don't want a preview are slowed down too).

This node gives the switch **per workflow**: drop it anywhere on the canvas, no wiring needed, and only the workflow it lives in
shows intermediate sampling steps; it resets automatically after the run, leaving other workflows and the next queue unaffected.

- **See the image right in the node** — the picture grows inside this node during sampling, no need to watch the KSampler
- **Step count at a glance** — the status bar at the bottom reads `step 7 / 20` and changes to "Done" when finished
- **Can be stopped anytime** — there is a STOP at the bottom. If the output goes off track, you don't have to wait for it to finish; after interruption the image stays on the node
- **Three preview modes** — `Fast` (direct Latent2RGB mapping, loads no model) / `Clear` (TAESD decoding, close to the real image) / `Off`
- **Adjustable preview size** — maximum side length 64–2048, default 512. When connected to a remote server, setting it to 256 noticeably reduces data transfer
- **No wiring needed** — just drop it anywhere on the canvas; it is not in the data flow and only flips the switch
- **Can turn it off even when globally enabled** — if the startup argument is `auto` but this workflow doesn't want a preview, just set the mode to `Off`.
  **What gets turned off is the intermediate sampling frames, not the finished image**: when the run completes, the finished image from `Preview Image` / `Save Image` still shows
  (the finished image comes from ComfyUI's execution results and has nothing to do with sampling preview)
- **Three parameters tucked into the gear** — preview mode / maximum side length / hide thumbnails do not take up node space;
  click the ⚙ at the bottom right to expand; when collapsed, the node is just one block of image
- **Thumbnails only in the panel** — check "Hide sampler thumbnails" and the image appears only in this node,
  with no duplicate small image attached to the KSampler. This is a display-layer matter; the preview itself keeps running,
  **saving no server overhead** — it just tidies up the canvas

All three parameters are in the ⚙ at the bottom right:

| Name | Description |
|---|---|
| `Preview mode` | Auto / Fast / Clear / Off |
| `Maximum side length` | Maximum pixel side length of the preview; affects only the preview, not the output image |
| `Hide sampler thumbnails` | When checked, no thumbnail is shown on the sampler node; the image appears only in the panel |

After the run, if there is a `Preview Image` / `Save Image`, the node switches to the **finished image**; otherwise it keeps the last preview frame
(which is a blurry Latent2RGB image — normal). The `Off` mode has no intermediate frames, so only the finished image appears —
when the workflow has no `Preview Image` / `Save Image` at all, the node is empty after the run.

**How it takes effect**: newer ComfyUI reads `extra_data["preview_method"]` (the first line of `PromptExecutor.execute_async`
is `set_preview_method(...)`, and passing `None` restores the startup default). This node rewrites that field **before** queuing via
`PromptServer.add_on_prompt_handler`, without patching a single byte of backend code;
the next workflow without this node leaves the field naturally empty, and ComfyUI resets itself.

The image is emitted step by step by ComfyUI's sampler itself, and the frontend feeds those frames into the canvas inside the node;
STOP calls ComfyUI's own interruption interface, the same one as "Cancel" on the toolbar.

On older ComfyUI versions without the `extra_data` field, it falls back to changing the global setting directly when the node executes —
this only affects samplers executed afterwards and is slightly less precise, but still better than restarting the whole server.
See [Implementation Notes](docs/implementation-notes.md#采样预览不重启按工作流切换的机制) for the ComfyUI internals used here.

---

## Text Card

<!-- QG-ORIGIN:BEGIN -->
> **Origin**: Original (`QG_Text`)
<!-- QG-ORIGIN:END -->

A card-style multiline text box: write a prompt, caption, or shared text and output it verbatim as a STRING, ready for multiple encoders or simply kept next to the nodes that use it.

```
Text Card (e.g. "a red fox in snow, cinematic light")  ->  CLIP Text Encode / Show Text / any STRING input
```

- **Versus Text (`QG_TextEditOutput`)**: both output a STRING; Text Card is a card-style input with a Chinese placeholder and big-letter mode that always passes text through unchanged, while Text is a canvas scratch pad that can also display an incoming wire.
- **Verbatim**: unlike Multiline String Constant (which collapses newlines by default), this node neither trims nor rewrites your text.
- **Card look**: Chinese placeholder "提示词、字幕或共用文字", native pencil and assistant icons; the title-bar gear (left of the `?`) or the node menu "Use big letters" switches to centred big letters, saved with the workflow.
- **Keys**: both input and output are named `text`; the box can be converted into an input socket.

---

## Edit Lock

<!-- QG-ORIGIN:BEGIN -->
> **Origin**: Original (`QG_EditLock`) - inspired by ComfyUI-AusBoss (MIT) "Edit Lock 🆎"; backend algorithm helpers ported from AusBoss (MIT), see THIRD-PARTY-NOTICES.md
<!-- QG-ORIGIN:END -->

Sits between an edit model and the sampler so local edits do not drift in untouched areas. Every sampling step compares the prediction with the original and puts the unchanged regions back before continuing.

```
Model -> Edit Lock (same source image + same VAE) -> Sampler -> VAE Decode -> Edit Lock Restore
```

- **No mask required**: without a mask it infers the edited region from the difference; with a mask, white is editable and everything else stays locked.
- **Lock mode**: `auto` (default) yields on global style/light/weather changes; `always` locks even when the whole image changes; `off` passes through.
- **Tolerance**: raise to tighten the lock and suppress subtle drift, lower to allow finer edits.
- **Pairing**: wire this node's `edit_lock` output to Edit Lock Restore's `edit_lock` input (shared `QG_EDIT_LOCK` contract).

---

## Edit Lock Restore

<!-- QG-ORIGIN:BEGIN -->
> **Origin**: Original (`QG_EditLockRestore`) - inspired by ComfyUI-AusBoss (MIT) "Edit Lock Restore 🆎"; backend algorithm helpers ported from AusBoss (MIT), see THIRD-PARTY-NOTICES.md
<!-- QG-ORIGIN:END -->

Follows VAE Decode and replaces the regions Edit Lock remembered with the source pixels, so untouched areas match bit-for-bit and only the edited area is new.

```
VAE Decode -> Edit Lock Restore (with edit_lock) -> image / edit mask / report
```

- **Feather**: soft transition width in pixels between source and edited regions, applied outside the edit so it never erodes the edit itself.
- **Remove tint**: detects and removes the even pinkish tint some edit models add to the whole image; turn it off when a global color grade is intentional.
- **Outputs**: `image`, `edit_mask` (white = changed), and `report` (kept ratio and tint handling; wire to Show Any to inspect).

---

## Keep Detail

<!-- QG-ORIGIN:BEGIN -->
> **Origin**: Original (`QG_KeepDetail`) - inspired by ComfyUI-AusBoss (MIT) "Keep Detail 🆎"; linear-light detail split ported from AusBoss (MIT), see THIRD-PARTY-NOTICES.md
<!-- QG-ORIGIN:END -->

After editing, relighting or upscaling, skin and fabric can look too smooth. This node puts the original's fine texture back: the edited picture keeps its shapes, light and color, while details smaller than "detail size" come from the source.

```
Edited image -> Keep Detail (detail source = original) -> output image
```

- **Must be aligned**: both images need pixel alignment. Use Realign to Source first if the edit was scaled or shifted, otherwise textures land in the wrong place.
- **Detail size**: details smaller than this many pixels come from the original; 2-6 is typical for skin and fabric. Larger values also bring back the original's light and shapes.
- **Strength**: 0 outputs the edited image unchanged, 1 replaces its detail with the original's, >1 boosts it.
- **Detail mode**: `Luma only` moves brightness detail only (colors stay exact); `Color + Luma` also restores colored details such as freckles and woven fabric.
- **Protect edges**: always visible, on by default; prevents luma halos along strong edges (jawline against a bright wall). Turn off if the edit also blurred a strong edge you want back.
- **Mask**: optional; detail is restored only where the mask is white (e.g. skin only).
- **Preview / live preview**: `Preview` is off by default (no temporary preview image written when off); "Fit / 100%" switches between whole image and true pixels (drag to pan at 100%), and dragging parameters recomputes live in the browser with an equivalent algorithm.

---

## High/Low Frequency Detail Restore (high-frequency detail on a low-frequency base + mask)

<!-- QG-ORIGIN:BEGIN -->
> **Origin**: Original (`QG_FrequencyDetailRestore`) - based on the approach of ComfyUI_LayerStyle (MIT) "LayerUtility: HLFrequencyDetailRestore"; code written from scratch
<!-- QG-ORIGIN:END -->

Splits a picture into low frequencies (shapes, colour) and high frequencies (texture, detail): the base picture is low-passed so only shapes and colour stay, then the detail picture's high frequencies are laid on top. Use it to carry one picture's texture onto another, or with a mask to restore only part of the detail.

```
Base image + Detail image + Keep high 64 / Erase low 32 / Mask blur 16  ->  restored image
Keep high 0  ->  no detail is laid on (only the low-passed base)
Erase low 0  ->  base stays sharp; the detail's high frequencies go straight on top
```

- **Keep high freq**: high-frequency radius in pixels. Detail smaller than this blur radius comes back; larger values keep more fine detail (and more mid frequency); 0 keeps none.
- **Erase low freq**: low-pass radius in pixels for the base. The base is blurred by this first so its own texture is removed before the detail goes on; 0 leaves the base as it is.
- **Mask blur**: feather radius for the mask edge; only used when a mask is present.
- **Mask**: optional. White restores detail, black keeps the original image; when no mask is wired in and the detail picture has an alpha channel, that alpha is used as the mask.
- A detail picture of another size is resized to the base size first; batches of 1 frame broadcast, other mismatched frame counts raise an error.
- Output matches the base size; the base's alpha and extra channels pass through unchanged; an unpainted 64x64 all-zero mask raises the usual "paint a mask" error.
- Pure torch: small radii use gaussian convolution, large radii a three-pass box approximation, so big radii stay fast.
- The node is a custom-drawn card: three number boxes (Keep high / Erase low / Mask blur, in px) - drag left/right to scrub, click to type, chevrons to step (Shift = fine), or drag a label. The native sliders stay (hidden, not removed), so saving, undo, API export and widget-to-input links keep working.

---

## Ignore Groups

<!-- QG-ORIGIN:BEGIN -->
> **Origin**: Original (`QG_IgnoreGroups`) - inspired by Goohaitools-comfyui (GPL-3.0) "忽略多组 孤海"; code written in-house
<!-- QG-ORIGIN:END -->

Turns every group in the workflow into a toggle row so a whole group can be bypassed or disabled in one click, without box-selecting nodes. Handy for switching branches inside one workflow ("1. Image & Mod…", "2. Upscale Setti…", "3. Resize & Tiling", ...).

- **Route control**: turning a group off uses Bypass (mode=4, data passes through) or Disable (mode=2, fully inactive); turning it back on restores mode=0.
- **Switch mode**: Default (any number on), Always 1 on (single choice, cannot turn all off), At most 1 on (single choice, all off allowed).
- **Filter and sort**: keyword filter, quick group selection, sort by canvas position or name; groups inside subgraphs are marked with ↳.
- **Look**: the title-bar gear (left of `?`) adjusts UI scale and text color; light/dark follows the QG palette. External `Ctrl+B` / `Ctrl+M` and extensions such as rgthree are synced automatically.
- No inputs, no outputs, no wires; all settings live in `node.properties` and travel with the workflow.

---

## Align Image

<!-- QG-ORIGIN:BEGIN -->
> **Origin**: Original (`QG_AlignImage`) - inspired by ComfyUI-AusBoss (MIT) "Align Image 🆎"; backend alignment helpers ported from AusBoss (MIT), see THIRD-PARTY-NOTICES.md
<!-- QG-ORIGIN:END -->

Snaps image width and height to a model-friendly multiple (8 / 16 / 32 / 64...) without manual arithmetic. Width and height are also emitted as INTs so downstream empty-latent or scale nodes always match the real image.

```
Load Image -> Align Image (multiple 16) -> image / width / height
```

- **Scale**: resize to the nearest multiple (ties round up); slight stretch, nothing cropped. Default.
- **Crop**: crop down to the previous multiple, no distortion; `anchor` picks which side is kept.
- **Pad**: pad up to the next multiple, no distortion; `anchor` picks where the new pixels go, and `fill` offers edge extend or solid color (`color` accepts hex / RGB / CSS names).
- If either dimension is smaller than one multiple, every mode pads it up to exactly one multiple, never cropping to zero.

---

## Canvas Size

<!-- QG-ORIGIN:BEGIN -->
> **Origin**: Original (`QG_CanvasSize`) - inspired by ComfyUI-AusBoss (MIT) "Latent Size 🆎"; pure geometry module ported from AusBoss (MIT), see THIRD-PARTY-NOTICES.md
<!-- QG-ORIGIN:END -->

Pick a canvas by "shape x budget": ratio buttons set the shape, the central stage lets you drag edges and corners of the rectangle directly, and the size ladder below lists common grid-aligned sizes for the current ratio. Outputs width, height (both INT) and a matching empty `LATENT`, ready for KSampler in place of Empty Latent Image.

```
Canvas Size (width / height / latent) -> KSampler
```

- **Shape**: the flip button swaps portrait/landscape; ratio buttons convert at the current megapixel budget (`1:1 / 4:3 / 3:2 / 16:9 / 7:4 / 2:1`, editable in the gear, custom ratios such as `21:9` supported).
- **Stage**: dragging left/right/bottom edges changes one axis; dragging the bottom-right corner scales proportionally; `Shift` unlocks the corner ratio, `Alt` temporarily disables grid snap, `Esc` cancels a drag; arrow keys nudge when the stage is focused. Teal curves mark equal-cost lines (0.5 / 1 / 2 MP); an amber dot means the current size is off the snap grid.
- **Size & budget**: W / H / MP can be scrubbed or typed; typed values stay exact and are not forced onto the grid. "⇄" swaps width and height; the gear sets snap step (8/16/32/64), latent family, batch size and workflow sizes.
- **Workflow sizes**: the gear accepts a list of allowed `W x H` pairs as suggestions or a strict whitelist; with "only allow listed sizes" enabled, connected width/height values are validated at runtime too.
- **Latent family**: `16ch` (8x, SD3 / Flux 1 / Krea 2 / Qwen / Z-Image), `4ch` (8x, SD1.5 / SDXL), `128ch` (16x, Flux 2 Klein). Unlike Size Selector and Empty Latent Resolution (widget-driven), this node picks sizes on a draggable canvas with a ratio ladder.

---

## Nodes 2.0 (Vue rendering)

With Vue rendering enabled, this pack migrates the nodes originally drawn on canvas (number / toggle / run timer / Export Image)
to the DOM, with consistent behavior in both rendering modes; switching in place does not reload the workflow, and positions and wires are preserved.
For implementation details (why canvas nodes disappear, how `draw()` short-circuits, and how sizes are computed from the shell) see
[Implementation Notes · Nodes 2.0 adaptation](docs/implementation-notes.md#nodes-20vue-渲染适配).

---

## QG node appearance

All QG nodes share one color-theme extension:

- New nodes are colored automatically according to the current theme, and the title bar has a `?` badge (click for the description).
- Right-click any QG node → **QG color theme** to change just that node, or switch the whole theme.
- To use the same theme on **non-QG nodes**, turn on **"QG color on all nodes"** in
  Settings → QG-tools → Appearance (off by default). New non-QG nodes are then colored automatically,
  they follow theme changes, and every node gets the **QG color theme** menu (its last item becomes
  "Recolor every node"). Nodes with colors of their own keep them; turning the switch off returns
  non-QG nodes that were still following the theme to the default look.
- Nodes whose colors were manually chosen **are not overwritten automatically** — to unify them, click the last item in the color-theme submenu,
  "Refresh all QG nodes with the current theme" (choosing `Theme default` clears the color).
- 15 built-in themes: QG-tools, Graphite, Slate Gray, Cyan-Green, Moss Green, Plum Purple, Rust, Navy Blue,
  Amber, Wine Red, Indigo, Emerald, Sand Brown, plus "Theme default" (no coloring) and "Custom" (pick the title color yourself,
  with the body color automatically darkened).
- Highlights on the node panel ("Off | On", the Done button, segment selection, input focus) follow the theme:
  choose Plum Purple and the whole card is purple, not a purple shell with cyan highlights inside.
- Panel highlights use the color from the "QG custom accent color" palette by default (the factory value is the QG-tools cyan);
  to make them follow the theme, turn off the "Use custom accent color" toggle. Right next to it,
  "Use custom guide color" is the toggle and palette for the canvas alignment guides (off by default, following the theme),
  controlling those alignment lines during drag/zoom, independently of panel highlights.
- "QG custom node color" takes effect only when "QG node color theme" is set to "Custom"; it controls the title bar color of the node shell
  (the body color is derived by darkening automatically).

---

## Canvas alignment and arrangement

Once this pack is installed, the canvas gains a few drag helpers. All of them are **toggles in Settings** — they take no node and do not enter the workflow:

- **Alignment guides while dragging**: dragging or resizing a node / group shows alignment guides and snaps automatically; hold `Shift` while dragging to temporarily disable. The line color follows the guide color in the appearance settings.
- **Arrange selection**: with two or more nodes selected, arrange buttons appear above the selection (align / same size / distribute); the canvas right-click menu has the matching entries too.
- **Resize together**: with two or more nodes selected, dragging the edge or corner of one resizes the others in sync — nodes in the same column share the width, those in the same row share the height, and a grid shares both. Each node keeps its own minimum size.
  This can be turned off in the setting `QG-tools → Canvas → Resize together`.

These helpers coexist with similar canvas plugins; if you have two alignment plugins installed and get duplicate snapping, just turn one of them off.
Implementation details: [Implementation notes · canvas resize together](docs/implementation-notes.md#画布选中节点联动缩放).

### Check layout

Right-click an empty spot on the canvas → **QG Check layout** (or search `QG Check layout` in the command palette) to open a read-only check panel:

- Lists nine things that make a workflow hard to read: **overlapping nodes** (title bars count), **crossing groups**
  (a group inside another group is fine), **too little room under a preview / save node** (it grows after a run and may
  cover what is below), **a wire hidden behind a node**, **a wire running backwards**, **no groups**, **nodes outside
  every group**, **the canvas zoomed out too far** (below 0.60 text stops drawing), and **no filled-in Workflow Note**.
  Both the top level and every subgraph are checked.
- **Click an entry to jump to it**: it selects the nodes / groups and moves the view there (keeping clear of the panel);
  nothing is moved or edited.
- Click **↻ in the header** to check again after a change; press `Esc` or `✕` to close; switching workflows closes it.
- Panel text follows the interface language; it coexists with AusBoss's check, each with its own right-click entry.

---

## Chinese interface

Just switch ComfyUI's own interface language: **the Chinese interface shows Chinese, the English interface shows English** — no translation plugin needed.

- Coverage: node titles, input / output names, each input's tooltip, the `?` description card on the right, and the display names of dropdown options.
  Dropdowns are **registered one by one**: all 23 nodes with dropdowns, 40 dropdown inputs, and 347 option values in this pack have Chinese names
  (including the translation node's 106 language codes, with `af` shown as "南非荷兰语" (Afrikaans)). Lists such as filenames and model names, and
  values identical in Chinese and English like `JPEG` / `PNG`, are deliberately left untranslated.
- Dropdown option **values are in English** (like `on-white`), while the Chinese interface shows the corresponding translated name (`合成白底`, "composite onto white").
  What is saved into the workflow is the English value, so the same workflow runs in both interfaces and won't break when you switch languages.
- **Old workflows need no changes**: saves from before v0.9.4 stored Chinese option values; on opening, the frontend replaces them in place with English values;
  bypassing the frontend (direct API calls, batch scripts) still works, with a second fallback inside the node.
- When a translation plugin such as [ComfyUI-Chinese-Translation](https://github.com/DrippyForever/ComfyUI-Chinese-Translation) is installed,
  this pack additionally provides Chinese text for frontend panel copy (buttons, menus, status messages).
- Node titles have no `QG` prefix (the category remains under `QG-tools`), so title bars are clean and the search box isn't flooded with a string of identical prefixes.

For how the language pack is layered on, why dropdowns store English values, and how old saves are migrated, see
[Implementation Notes · Chinese interface](docs/implementation-notes.md#中文界面语言包与英文值).

> Node and option names in this document (`Add Watermark` / `Composite onto white` / `Use ratio`, displayed as `添加水印` / `合成白底` / `采用比例` in the Chinese interface) are all
> **names as seen in the Chinese interface**; in the English interface they are equivalent English values, with option values like `on-white` and
> `from-preset` (lowercase + hyphens). Both forms refer to the same thing, and Chinese values in old workflows
> are migrated automatically, with no manual edit needed.

---

## Searching in English and Chinese

Node titles follow the interface language (`Add Watermark` in English, `添加水印` in the Chinese interface),
and **both Chinese and English searches work**: Chinese via the translated names in the language pack, English via the title itself. In addition, every node registers a set of
colloquial names, written into the node definition as search aliases when the page loads; ComfyUI's search box fuzzy-matches them together with the title.

Nodes whose Chinese names contain spaces (such as `空 Latent 分辨率`, "Empty Latent Resolution") also register **spaceless forms**:
typing `空latent`, `空Latent`, or `空latent分辨率` all find it.

| Looking for | Try searching |
|---|---|
| Image Compare | `compare` / `image compare` / `ab compare` / `diff` / `before after` |
| Add Watermark | `watermark` / `logo` / `stamp` |
| Image Crop + Rotate + Pad | `crop` / `rotate` / `pad` / `outpaint` |
| Model Loader | `triple loader` / `model loader` / `checkpoint` / `unet clip vae` |
| Size Selector | `size selector` / `aspect ratio` / `resolution` |
| Empty Latent Resolution | `空latent` / `空 latent` / `empty latent` / `megapixel` / `百万像素` |
| Mask Colorize / Concat | `mask colorize` / `mask concat` / `merge masks` |

When searching a hypernym like `image`, this pack's image-related nodes are promoted; searching `text` puts
"QG Text" and "QG Text Split" in the top two slots (the search box only takes the first 64 results, so if they aren't promoted they won't be found).
For where the alias file lives, how to add terms, and why at most 2 are promoted, see
[Implementation Notes · English/Chinese search](docs/implementation-notes.md#中英文搜索别名与排序机制).

---

## Activation and troubleshooting

1. On first installation, **fully restart ComfyUI** (not just refresh the page).
2. Afterwards, when the frontend is updated, hard-refresh the browser with `Ctrl+Shift+R` — ComfyUI reads the extension list only once at page load.
   (This plugin's frontend submodules all carry version strings, so under normal circumstances a plain F5 will also fetch the new code.)
3. To confirm the backend extension loaded correctly, run these commands and check that the version and LoRA list return:

   ```bash
   curl http://127.0.0.1:8188/qg/pack_version
   curl http://127.0.0.1:8188/qg/lora/list
   ```

4. Don't see the orange alignment guides while dragging? First check that grid snapping is off. Both change the drag landing point (one rounds to the grid,
   the other aligns to other nodes), and when both are on they override each other, so the guides **yield by default** — with no error and no notice,
   so it looks like the feature is broken. Run this line in the console; a return of `true` means it has been taken over:

   ```js
   LiteGraph.alwaysSnapToGrid
   ```

   This value is controlled by the ComfyUI-Custom-Scripts (pysssss) setting "🐍 Always snap to grid".
   Two ways to handle it; pick whichever you need:

   - **Keep grid snapping and still see the guides**: enable this plugin's setting
     "Show guides even when grid snapping is on (QG)" (`QG-tools › Canvas › Snap into line`).
     In this mode only the lines are drawn, without changing the landing point — the grid requires positions to be multiples of 10 px,
     and node-edge alignment rarely lands on the grid; forcing a write would be pulled back by the grid on mouse release.
   - **Want the snapping behavior of the guides**: turn off grid snapping. Takes effect immediately, no page refresh needed:

     ```js
     app.ui.settings.setSettingValue("pysssss.SnapToGrid", false)
     ```

   Also, holding Shift while dragging temporarily disables guide snapping.

---
## Conditional Resize (Shrink Only)

<!-- QG-ORIGIN:BEGIN -->
<!-- QG-ORIGIN:END -->

Sets a size limit for either the long or the short side: only when the chosen side exceeds the limit (+ tolerance) is the image scaled down proportionally and aligned down to the chosen multiple; otherwise the input is passed through bitwise unchanged. An optional MASK is resized with bilinear filtering (all-black placeholder when omitted). Width, height, whether scaling occurred and a decision note are also returned.

- **Versus Image Scale**: the condition always targets the chosen side and takes a single limit value
- **Versus Image Scale (Range)**: the resampling filter is selectable, with VAE-multiple alignment and tolerance pass-through
- **Shrink only**: alignment is downward and capped by the input size, so images are never enlarged

## Retouch Prompt Builder

<!-- QG-ORIGIN:BEGIN -->
<!-- QG-ORIGIN:END -->

Assembles a stable retouching instruction from action, target, keep list and extra notes. The keep list is managed as a single tag line (equivalent to a multi-select card), with Chinese / English output ready for text encoders or prompt enhancers.

- **Scene templates**: object removal, background change, outfit change, light retouching, old photo restoration, text replacement, color grading, watermark removal, sharpening, custom
- **Text replacement**: switches to source / destination text inputs and generates an exact "change X to Y" instruction; legacy "X改为Y" in the target field is still accepted
- **Conflict guard**: keep items inherently changed by the scene are ignored automatically

---
<!-- QG-ORIGINS-LINK:START -->## Node Origins (Original / Ported)

119 nodes = **119 original** (of which 70 were rewritten based on upstream ideas and 26 were ported from the author's own plugins) + **0 ported**.

Convention: **original means the code was written in-house; ported means it's a wholesale copy.** See the badge line under each section heading for each node's origin. Five original nodes include ported MIT algorithm helpers from ComfyUI-AusBoss; see [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md) for the exact file list.

See [NODE-ORIGINS.md](NODE-ORIGINS.md) for the **complete source list of all 119 nodes** (ID / display name / type / upstream and license / modification notes). The machine-readable version is in `ORIGINS.json`, and third-party notices are in [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).
<!-- QG-ORIGINS-LINK:END -->

---

## License

This project is released under **GPL-3.0-or-later**; see [`LICENSE`](LICENSE) for the full text.

Node extraction sources:

Of the 124 nodes, **0 are ported** and **124 are original** — of those, 75
were inspired by others' ideas but rewritten from scratch, 26 come from the author's own older plugins, and 23 were written from zero.
The criterion: **original if the code was written in-house; ported if whole blocks were copied** —
referencing someone else's idea but implementing the code yourself still counts as original (the reference is still credited); only wholesale copying of upstream, changing just names
and copy, counts as ported.
For the file-level mapping of each node see [`PORTED.json`](PORTED.json); the authoritative list is [`ORIGINS.json`](ORIGINS.json).
For a **standalone distributable** third-party notice (upstream authors / licenses / contributed nodes / summary of changes), see
[`THIRD-PARTY-NOTICES.md`](THIRD-PARTY-NOTICES.md).

| Source | License | Nodes contributed |
|---|---|---|
| [ComfyUI-AusBoss](https://github.com/ausboss/ComfyUI-AusBoss) | MIT | Image Crop + Rotate + Pad, Run Timer; the Workflow Note was written from scratch based on the approach of a similar node |
| [ComfyUI-Muye-nodes](https://github.com/muyexiuluo/ComfyUI-Muye-nodes) | MIT | Text, Grid Image Concat, Mask Colorize, Mask Concat, Text Split, Size Selector (the former "Image Watermark / Text Overlay on Image" two nodes were removed and merged into Add Watermark) |
| [ComfyUI_Comfyroll_CustomNodes](https://github.com/Suzie1/ComfyUI_Comfyroll_CustomNodes) | MIT | Text Replace, Text Concat |
| [rgthree-comfy](https://github.com/rgthree/rgthree-comfy) | MIT | Image Scale, Image or Latent Size |
| Goohai Toolbox (Goohaitools-comfyui) | GPL-3.0 | Any Switch, Show Any, Route Block |
| [ComfyUI-Easy-Use](https://github.com/yolain/ComfyUI-Easy-Use) | GPL-3.0 | If/Else check (the unselected branch is lazily executed) |
| [ComfyUI-Crystools](https://github.com/crystian/ComfyUI-Crystools) | GPL-3.0 | String Switch (**idea only, counts as original**: code and copy fully rewritten) |
| [comfyui-art-venture](https://github.com/kaibioinfo/comfyui-art-venture) | MIT | Color Correction (**only the six-slider parameter split borrowed, counts as original**: rewritten in pure torch) |
| [ComfyUI-AusBoss](https://github.com/ausboss/ComfyUI-AusBoss) | MIT | Image Compare (**only the A/B compare approach borrowed, code written from scratch, counts as original**: backend and front-end panel fully rewritten) |
| [ComfyUI-AusBoss](https://github.com/ausboss/ComfyUI-AusBoss) | MIT | Free Memory (**only the four-step release approach borrowed, code written from scratch, counts as original**: rewritten as a release plan plus per-step functions with fail-soft handling) |
| [ComfyUI-AusBoss](https://github.com/ausboss/ComfyUI-AusBoss) | MIT | Workflow Switches (**only the usage borrowed, code written from scratch, counts as original**: front end, back end and data layer fully rewritten) |
| [ComfyUI-AusBoss](https://github.com/ausboss/ComfyUI-AusBoss) | MIT | LoRA Loader (**only the usage borrowed, code written from scratch, counts as original**: front end, back end, data layer and panel fully rewritten) |
| [ComfyUI-AusBoss](https://github.com/ausboss/ComfyUI-AusBoss) + [rgthree-comfy](https://github.com/rgthree/rgthree-comfy) | MIT | Seed (**only the card UI and value/random approach borrowed, code written from scratch, counts as original**: front end and back end fully rewritten) |
| Author's own older plugins (ComfyUI-MD-Reader / ComfyUI-TripleLoader / ComfyUI-EmptyLatentResolution / ComfyUI-QG-LayoutBox) | This project | Load Document, Model Loader, Empty Latent Resolution, Layout Box (**originally written in-house, counts as original**) |
| Original (no upstream code) | This project | Boolean Toggle, Number, Number Slider, Math, Existence Check, Color Match, Export Image |

Full original license texts for MIT sources are kept in [`licenses/`](licenses/); GPL-3.0 sources share this project's license,
and source attributions are kept at the end of each node's section as required by the GPL. Original copyright of rewritten parts remains with the original authors.
MIT is compatible with GPLv3, so distributing the whole under GPLv3 is compliant.

The parts written by the author (the three-in-one Model Loader, Load Document, Empty Latent Resolution, String Switch, Color Correction, Color Match, and those 7
nodes with no upstream code above) are copyrighted by the author and likewise released under GPL-3.0-or-later.
