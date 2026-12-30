// Builds the two images behind the globe's Topography filter, in client/src/assets:
//   elevation.webp     heights, which raise the land (square-root scale, so lowlands keep their detail)
//   relief-shade.webp  sunlit and shaded slopes, much finer than the raised surface itself (mid gray = flat)
// Source: NOAA ETOPO 2022, 60 arc-second ice surface (public domain, 466 MB):
//   https://www.ngdc.noaa.gov/mgg/global/relief/ETOPO2022/data/60s/60s_surface_elev_gtif/ETOPO_2022_v1_60s_N90W180_surface.tif
// Usage (from repo root): node scripts/build-relief.mjs path/to/that.tif
import path from 'node:path';
import { createRequire } from 'node:module';

const sharp = createRequire(path.resolve('server/package.json'))('sharp');
const OUT = path.resolve('client/src/assets');
/** Metres at full white in elevation.webp. Keep in sync with client/src/lib/relief.ts. */
const MAX_M = 8850;
/** How much steeper than real life the slopes are lit. */
const SHADE_EXAGGERATION = 14;
/** Brightness of the darkest slopes: near-black shadows look too harsh on the cartoon globe. */
const DARKEST = 0.4;

const { data, info } = await sharp(process.argv[2], { limitInputPixels: false }).raw({ depth: 'float' }).toBuffer({ resolveWithObject: true });
const source = new Float32Array(data.buffer, data.byteOffset, data.byteLength / 4);

/** Averages blocks of n x n source pixels; the sea floor counts as sea level. */
function average(n) {
  const w = info.width / n, h = info.height / n;
  const out = new Float32Array(w * h);
  for (let y = 0; y < info.height; y++) {
    const row = Math.floor(y / n) * w;
    for (let x = 0; x < info.width; x++) out[row + Math.floor(x / n)] += Math.max(0, source[(y * info.width + x) * info.channels]) / (n * n);
  }
  return { w, h, out };
}
async function save(name, { w, h, out }, toByte, quality) {
  const bytes = Buffer.from(Uint8Array.from(out, (v) => Math.min(255, Math.max(0, Math.round(toByte(v))))));
  const file = await sharp(bytes, { raw: { width: w, height: h, channels: 1 } }).webp({ quality }).toFile(path.join(OUT, name));
  console.log(`${name}: ${w} x ${h}, ${Math.round(file.size / 1024)} KB`);
}

await save('elevation.webp', average(10), (m) => 255 * Math.sqrt(m / MAX_M), 95);

// Light from the upper left (north-west), like the globe's own sun.
const fine = average(3);
const { w, h, out: z } = fine;
const shade = new Float32Array(z.length);
const cellM = 40_030_000 / w;
const LIGHT = [-0.5, 0.5, Math.SQRT1_2];
for (let y = 0; y < h; y++) {
  const cos = Math.max(0.1, Math.cos(((y + 0.5) / h - 0.5) * Math.PI));
  const up = Math.max(0, y - 1) * w, down = Math.min(h - 1, y + 1) * w;
  for (let x = 0; x < w; x++) {
    const left = (x + w - 1) % w, right = (x + 1) % w;
    // Sobel: averages neighbouring rows, so slopes come out smooth.
    const east = (z[up + right] + 2 * z[y * w + right] + z[down + right] - z[up + left] - 2 * z[y * w + left] - z[down + left]) / (8 * cellM * cos);
    const north = (z[up + left] + 2 * z[up + x] + z[up + right] - z[down + left] - 2 * z[down + x] - z[down + right]) / (8 * cellM);
    const nx = -east * SHADE_EXAGGERATION, ny = -north * SHADE_EXAGGERATION;
    shade[y * w + x] = Math.max(0, nx * LIGHT[0] + ny * LIGHT[1] + LIGHT[2]) / Math.hypot(nx, ny, 1) / LIGHT[2];
  }
}
await save('relief-shade.webp', { w, h, out: shade }, (s) => 128 * (s < 1 ? DARKEST + (1 - DARKEST) * s : s), 80);
