// Builds client/src/assets/map-colors.webp: the soft land colours of the globe's "Map Color" filter.
// Source: Natural Earth I land cover (public domain). Download and unzip
//   https://naciscdn.org/naturalearth/10m/raster/NE1_LR_LC.zip
// Usage (from repo root): node scripts/build-map-colors.mjs path/to/NE1_LR_LC.tif
import path from 'node:path';
import { createRequire } from 'node:module';

const sharp = createRequire(path.resolve('server/package.json'))('sharp');
const OUT = path.resolve('client/src/assets/map-colors.webp');
/** Source pixels per square: 2 makes 8100 x 4050 squares of ~5 km (at the equator). 1 is too heavy: a 2-4 s freeze. */
const BLOCK = 2;
/** Softness of the edges between squares, in squares. */
const BLUR = 0.6;
/** The source is pale: how much further from white, and how much more saturated, to make it. */
const DEPTH = 1.7;
const SATURATION = 1.35;

const { data, info } = await sharp(process.argv[2], { limitInputPixels: false }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
const W = info.width / BLOCK, H = info.height / BLOCK;

const isSea = (i) => data[i] === 255 && data[i + 1] === 255 && data[i + 2] === 255;
/** Shore pixels are blended with the white sea: they barely count, so they only matter on tiny islands. */
const SHORE_WEIGHT = 0.005;
const row = info.width * 3;
const NEARBY = [6, -6, 2 * row, -2 * row, row + 3, row - 3, 3 - row, -3 - row];

// Average each square over its land only (the source's sea is pure white), as r, g, b sums plus a weight,
// so coasts aren't washed out by the sea.
let grid = new Float32Array(W * H * 4);
for (let y = 0, i = 0; y < info.height; y++) {
  for (let x = 0; x < info.width; x++, i += 3) {
    if (isSea(i)) continue;
    const w = NEARBY.some((n) => isSea(i + n)) ? SHORE_WEIGHT : 1;
    const o = (Math.floor(y / BLOCK) * W + Math.floor(x / BLOCK)) * 4;
    for (let c = 0; c < 3; c++) grid[o + c] += data[i + c] * w;
    grid[o + 3] += w;
  }
}

// Gaussian blur, wrapping round the date line.
const reach = Math.ceil(BLUR * 3);
const kernel = Array.from({ length: reach * 2 + 1 }, (_, i) => Math.exp(-((i - reach) ** 2) / (2 * BLUR ** 2)));
function blur(src, dx, dy) {
  const out = new Float32Array(src.length);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const o = (y * W + x) * 4;
      for (let k = -reach; k <= reach; k++) {
        const sy = Math.min(H - 1, Math.max(0, y + k * dy));
        const s = (sy * W + ((x + k * dx + W) % W)) * 4;
        const w = kernel[k + reach];
        for (let c = 0; c < 4; c++) out[o + c] += src[s + c] * w;
      }
    }
  }
  return out;
}
grid = blur(blur(grid, 1, 0), 0, 1);

// Fill the sea from the nearest land, via ever coarser copies: our borders don't match the source exactly,
// and smooth sea also compresses to almost nothing.
function fill(src, w, h) {
  if (w === 1 && h === 1) return src;
  const cw = Math.ceil(w / 2), ch = Math.ceil(h / 2);
  const coarse = new Float32Array(cw * ch * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const s = (y * w + x) * 4;
      if (src[s + 3] < 1e-3) continue;
      const o = ((y >> 1) * cw + (x >> 1)) * 4;
      for (let c = 0; c < 3; c++) coarse[o + c] += src[s + c] / src[s + 3];
      coarse[o + 3] += 1;
    }
  }
  const filled = fill(coarse, cw, ch);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const s = (y * w + x) * 4;
      if (src[s + 3] >= 1e-3) continue;
      const o = ((y >> 1) * cw + (x >> 1)) * 4;
      for (let c = 0; c < 3; c++) src[s + c] = filled[o + c] / filled[o + 3];
      src[s + 3] = 1;
    }
  }
  return src;
}
fill(grid, W, H);

const out = Buffer.alloc(W * H * 3);
for (let i = 0; i < W * H; i++) {
  const rgb = [0, 1, 2].map((c) => 255 - (255 - grid[i * 4 + c] / grid[i * 4 + 3]) * DEPTH);
  const gray = rgb[0] * 0.3 + rgb[1] * 0.59 + rgb[2] * 0.11;
  rgb.forEach((v, c) => (out[i * 3 + c] = Math.min(255, Math.max(0, Math.round(gray + (v - gray) * SATURATION)))));
}
const file = await sharp(out, { raw: { width: W, height: H, channels: 3 } }).webp({ quality: 80 }).toFile(OUT);
console.log(`${W} x ${H}, ${Math.round(file.size / 1024)} KB`);
