/**
 * QG 保留细节 —— 浏览器端实时预览算法。
 *
 * 与 nodes/_qg_detail_helpers.py 等价：线性光下把两张图拆成基底与细节，
 * 用编辑图的基底 + 原图的细节合成；纯 Float32Array，无外部依赖。
 * 数值与 Python 对齐（可通过 tests 逐像素比对）。
 */

const LIGHT_FLOOR = 2e-3;
const HUE_KEEP = 1e-6;
const EDGE_STEP = 0.15;
const LUMA = [0.2126, 0.7152, 0.0722];

export function makeImage(w, h, c, data = new Float32Array(w * h * c)) {
    return { w, h, c, data };
}

function pyRound(value) {
    const floor = Math.floor(value);
    const diff = value - floor;
    if (diff < 0.5) return floor;
    if (diff > 0.5) return floor + 1;
    return floor % 2 === 0 ? floor : floor + 1;
}

const clampIndex = (i, n) => (i < 0 ? 0 : i >= n ? n - 1 : i);

export function srgbToLinear(v) {
    const x = v < 0 ? 0 : v > 1 ? 1 : v;
    return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
}

export function linearToSrgb(v) {
    const x = v < 0 ? 0 : v;
    return x <= 0.0031308 ? x * 12.92 : 1.055 * Math.max(x, 1e-12) ** (1 / 2.4) - 0.055;
}

/** 与 torch F.avg_pool2d(replicate pad) 等价的方窗均值。 */
export function boxBlur(image, radius) {
    const r = Math.max(0, Math.floor(radius));
    if (r === 0) return image;
    const { w, h, c } = image;
    const win = 2 * r + 1;
    const across = new Float32Array(image.data.length);
    for (let y = 0; y < h; y += 1) {
        for (let ch = 0; ch < c; ch += 1) {
            const base = y * w * c + ch;
            let sum = 0;
            for (let k = -r; k <= r; k += 1) sum += image.data[base + clampIndex(k, w) * c];
            for (let x = 0; x < w; x += 1) {
                across[base + x * c] = sum / win;
                sum += image.data[base + clampIndex(x + r + 1, w) * c]
                    - image.data[base + clampIndex(x - r, w) * c];
            }
        }
    }
    const out = new Float32Array(image.data.length);
    const row = w * c;
    for (let x = 0; x < w; x += 1) {
        for (let ch = 0; ch < c; ch += 1) {
            const base = x * c + ch;
            let sum = 0;
            for (let k = -r; k <= r; k += 1) sum += across[base + clampIndex(k, h) * row];
            for (let y = 0; y < h; y += 1) {
                out[base + y * row] = sum / win;
                sum += across[base + clampIndex(y + r + 1, h) * row]
                    - across[base + clampIndex(y - r, h) * row];
            }
        }
    }
    return makeImage(w, h, c, out);
}

/** 与 nodes/_qg_detail_helpers.py 的 _gaussian 等价（可分离卷积、replicate）。 */
export function gaussianBlur(image, sigma) {
    const s = Math.max(Number(sigma), 0.5);
    const { w, h, c } = image;
    const radius = Math.max(1, Math.min(Math.ceil(3 * s), Math.max(1, Math.min(w, h) - 1)));
    const taps = new Float32Array(2 * radius + 1);
    let total = 0;
    for (let k = -radius; k <= radius; k += 1) {
        const value = Math.exp(-(k * k) / (2 * s * s));
        taps[k + radius] = value;
        total += value;
    }
    for (let i = 0; i < taps.length; i += 1) taps[i] /= total;
    const across = new Float32Array(image.data.length);
    for (let y = 0; y < h; y += 1) {
        for (let x = 0; x < w; x += 1) {
            for (let ch = 0; ch < c; ch += 1) {
                let sum = 0;
                for (let k = -radius; k <= radius; k += 1) {
                    sum += taps[k + radius] * image.data[(y * w + clampIndex(x + k, w)) * c + ch];
                }
                across[(y * w + x) * c + ch] = sum;
            }
        }
    }
    const out = new Float32Array(image.data.length);
    for (let y = 0; y < h; y += 1) {
        for (let x = 0; x < w; x += 1) {
            for (let ch = 0; ch < c; ch += 1) {
                let sum = 0;
                for (let k = -radius; k <= radius; k += 1) {
                    sum += taps[k + radius] * across[(clampIndex(y + k, h) * w + x) * c + ch];
                }
                out[(y * w + x) * c + ch] = sum;
            }
        }
    }
    return makeImage(w, h, c, out);
}

const mapImage = (image, fn) => makeImage(image.w, image.h, image.c, Float32Array.from(image.data, fn));

export function boxRadius(sigma) {
    return Math.max(1, pyRound(Math.sqrt(3 * Number(sigma) ** 2 + 0.25) - 0.5));
}

function guided(image, radius) {
    const mean = boxBlur(image, radius);
    const squares = boxBlur(mapImage(image, (v) => v * v), radius);
    const keep = makeImage(image.w, image.h, image.c, new Float32Array(image.data.length));
    const offset = makeImage(image.w, image.h, image.c, new Float32Array(image.data.length));
    for (let i = 0; i < image.data.length; i += 1) {
        const spread = Math.max(squares.data[i] - mean.data[i] * mean.data[i], 0);
        keep.data[i] = spread / (spread + EDGE_STEP ** 2);
        offset.data[i] = mean.data[i] - keep.data[i] * mean.data[i];
    }
    const keepBlur = boxBlur(keep, radius);
    const offsetBlur = boxBlur(offset, radius);
    const out = new Float32Array(image.data.length);
    for (let i = 0; i < out.length; i += 1) {
        out[i] = keepBlur.data[i] * image.data[i] + offsetBlur.data[i];
    }
    return makeImage(image.w, image.h, image.c, out);
}

export function baseLight(light, detailSize, edgeSafe) {
    const curved = mapImage(light, linearToSrgb);
    const smooth = edgeSafe
        ? guided(curved, boxRadius(detailSize))
        : gaussianBlur(curved, Math.max(Number(detailSize), 0.5));
    return mapImage(smooth, srgbToLinear);
}

function lightOf(rgb, colorDetail) {
    const { w, h, c } = rgb;
    if (colorDetail) {
        const out = new Float32Array(w * h * 3);
        for (let i = 0; i < w * h; i += 1) {
            for (let k = 0; k < 3; k += 1) out[i * 3 + k] = srgbToLinear(rgb.data[i * c + Math.min(k, c - 1)]);
        }
        return makeImage(w, h, 3, out);
    }
    const out = new Float32Array(w * h);
    for (let i = 0; i < w * h; i += 1) {
        let sum = 0;
        for (let k = 0; k < 3; k += 1) sum += LUMA[k] * srgbToLinear(rgb.data[i * c + Math.min(k, c - 1)]);
        out[i] = sum;
    }
    return makeImage(w, h, 1, out);
}

/**
 * 编辑图 + 原图细纹理；两图等尺寸（c=3 或 4，alpha 原样保留），mask 为单平面或 null。
 */
export function keepDetail(edit, original, {
    detailSize = 4, strength = 1, colorDetail = false, edgeSafe = true, mask = null,
} = {}) {
    const s = Math.max(Number(strength), 0);
    if (s === 0) return edit;
    const own = Math.max(0, 1 - s);
    const { w, h, c } = edit;
    const editLight = lightOf(edit, colorDetail);
    const origLight = lightOf(original, colorDetail);
    const editBase = baseLight(editLight, detailSize, edgeSafe);
    const origBase = baseLight(origLight, detailSize, edgeSafe);
    const lc = editLight.c;
    const out = new Float32Array(edit.data);
    for (let i = 0; i < w * h; i += 1) {
        const factor = [0, 0, 0];
        for (let k = 0; k < lc; k += 1) {
            const at = i * lc + k;
            const base = editBase.data[at] + LIGHT_FLOOR;
            const origDetail = (origLight.data[at] + LIGHT_FLOOR) / (origBase.data[at] + LIGHT_FLOOR);
            const editDetail = (editLight.data[at] + LIGHT_FLOOR) / base;
            const target = base * origDetail ** s * editDetail ** own;
            factor[k] = target / (editLight.data[at] + LIGHT_FLOOR);
        }
        const gate = mask ? mask[i] : 1;
        const linears = [0, 1, 2].map((k) => srgbToLinear(edit.data[i * c + k]));
        const luma = linears[0] * LUMA[0] + linears[1] * LUMA[1] + linears[2] * LUMA[2];
        for (let k = 0; k < 3; k += 1) {
            const f = lc === 1 ? factor[0] : factor[k];
            const rgb = edit.data[i * c + k];
            const linear = linears[k];
            const share = lc === 1 ? (linear + HUE_KEEP) / (luma + HUE_KEEP) : 1;
            const lit = linear * f + LIGHT_FLOOR * (f - 1) * share;
            const change = (linearToSrgb(lit) - linearToSrgb(linear)) * gate;
            const next = rgb + change;
            out[i * c + k] = next < 0 ? 0 : next > 1 ? 1 : next;
        }
    }
    return makeImage(w, h, c, out);
}

/** 把 HTMLImageElement 的像素读成归一化 Float32 图像（c=3，丢弃 alpha）。 */
export function imageElementToImage(element, maxSide = 0) {
    const srcW = element.naturalWidth || element.width;
    const srcH = element.naturalHeight || element.height;
    const scale = maxSide > 0 ? Math.min(1, maxSide / Math.max(srcW, srcH)) : 1;
    const w = Math.max(1, Math.round(srcW * scale));
    const h = Math.max(1, Math.round(srcH * scale));
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    ctx.drawImage(element, 0, 0, w, h);
    const bytes = ctx.getImageData(0, 0, w, h).data;
    const data = new Float32Array(w * h * 3);
    for (let i = 0; i < w * h; i += 1) {
        data[i * 3] = bytes[i * 4] / 255;
        data[i * 3 + 1] = bytes[i * 4 + 1] / 255;
        data[i * 3 + 2] = bytes[i * 4 + 2] / 255;
    }
    return makeImage(w, h, 3, data);
}

/** 双线性缩放到指定尺寸，供 detail_from / mask 对齐编辑图。 */
export function resizeImage(image, outW, outH) {
    if (image.w === outW && image.h === outH) return image;
    const { w, h, c } = image;
    const out = new Float32Array(outW * outH * c);
    for (let y = 0; y < outH; y += 1) {
        const sy = ((y + 0.5) * h) / outH - 0.5;
        const y0 = clampIndex(Math.floor(sy), h - 1);
        const y1 = clampIndex(y0 + 1, h - 1);
        const fy = Math.max(0, Math.min(1, sy - y0));
        for (let x = 0; x < outW; x += 1) {
            const sx = ((x + 0.5) * w) / outW - 0.5;
            const x0 = clampIndex(Math.floor(sx), w - 1);
            const x1 = clampIndex(x0 + 1, w - 1);
            const fx = Math.max(0, Math.min(1, sx - x0));
            for (let ch = 0; ch < c; ch += 1) {
                const a = image.data[(y0 * w + x0) * c + ch] * (1 - fx) + image.data[(y0 * w + x1) * c + ch] * fx;
                const b = image.data[(y1 * w + x0) * c + ch] * (1 - fx) + image.data[(y1 * w + x1) * c + ch] * fx;
                out[(y * outW + x) * c + ch] = a * (1 - fy) + b * fy;
            }
        }
    }
    return makeImage(outW, outH, c, out);
}

/** 浮点图像写进 canvas 显示。 */
export function drawImage(image, canvas) {
    canvas.width = image.w;
    canvas.height = image.h;
    const ctx = canvas.getContext("2d");
    const out = ctx.createImageData(image.w, image.h);
    for (let i = 0; i < image.w * image.h; i += 1) {
        for (let k = 0; k < 3; k += 1) {
            out.data[i * 4 + k] = Math.round(Math.max(0, Math.min(1, image.data[i * image.c + k])) * 255);
        }
        out.data[i * 4 + 3] = 255;
    }
    ctx.putImageData(out, 0, 0);
}
