// Stand ComfyUI's own in-node previews down on nodes that draw their own.
//
// A node that returns a ui payload — or streams progress previews — gets a
// preview from the frontend automatically: an image one as the canvas widget
// named $$canvas-image-preview, a video one as the DOM widget named
// video-preview. Every QG-tools node here already presents that same result
// inside its own panel, so left alone the node shows it twice, once in the
// panel and once again underneath.
//
// The widgets are hidden rather than removed. The frontend re-adds a preview
// whenever it finds none and the node has images, so removing one just brings
// it back on the next frame; a hidden widget is still found by name and left
// alone. Its value is untouched either way, and neither serializes.

export const CORE_VIDEO_PREVIEW_WIDGET = "video-preview";
export const CORE_IMAGE_PREVIEW_WIDGET = "$$canvas-image-preview";
// An animated webp is a picture to the frontend, not a video, and it gets a
// third widget: a DOM one like the video preview, under a name of its own.
export const CORE_ANIMATED_PREVIEW_WIDGET = "$$comfy_animation_preview";

export function hideCanvasWidget(widget, element = null) {
  if (!widget || widget.__qgHidden) return;
  widget.__qgHidden = true;
  widget.hidden = true;
  widget._hidden = true;
  widget.computeSize = () => [0, -4];
  widget.computeLayoutSize = () => ({ minWidth: 0, minHeight: 0 });
  widget.draw = () => {};
  widget.mouse = () => false;
  if (element) element.style.display = "none";
}

// Wrap one of the node's own add*Widget methods so the named widget is hidden
// the moment the frontend creates it, and sweep any copy already present.
function suppressWidget(node, flag, method, targetName, elementOf) {
  if (!node || node[flag]) return;
  node[flag] = true;
  const prior = node[method];
  if (typeof prior === "function") {
    node[method] = function (...args) {
      const widget = prior.apply(this, args);
      if (widget?.name === targetName || args[0] === targetName) {
        hideCanvasWidget(widget, elementOf(widget, args));
      }
      return widget;
    };
  }
  for (const widget of node.widgets || []) {
    if (widget?.name === targetName) hideCanvasWidget(widget, elementOf(widget, []));
  }
}

export function suppressCoreVideoPreview(node) {
  // Nodes 2.0 has no video-preview widget to hide: it draws the node's
  // output under the widgets itself unless the node sets this flag (the
  // classic renderer never reads it). Without it a video-saving node showed its
  // clip twice there, once in the panel and once underneath.
  if (node) node.hideOutputImages = true;
  suppressWidget(
    node,
    "__qgCorePreviewSuppressed",
    "addDOMWidget",
    CORE_VIDEO_PREVIEW_WIDGET,
    (widget, args) => args[2] || widget?.element || node.videoContainer,
  );
  // A clip saved as an animated webp arrives in the animated widget instead.
  // Left alone, a video-saving node drew it a second time under its stage in the
  // classic renderer, and the node's smallest height grew to hold it.
  suppressWidget(
    node,
    "__qgCoreAnimatedPreviewSuppressed",
    "addDOMWidget",
    CORE_ANIMATED_PREVIEW_WIDGET,
    (widget, args) => args[2] || widget?.element,
  );
}

// 这里原本还有一个 `suppressCoreImagePreview(node)`：它是最早的写法，后来挪进
// `widget_visibility.mjs` 并加了 `followImage` 回调参数（要让预览跟着上游换图）。
// 两份同名函数并存过一阵，本文件这份**没有任何 import 指向它**，纯属死代码 ——
// 11-01 删掉，只留注释免得以后有人照着旧位置再写一份。
