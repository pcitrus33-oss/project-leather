import elevationUrl from '../assets/elevation.webp';

/** Height of the ground above sea level, as a fraction of the globe radius (already exaggerated). */
export type HeightAt = (lat: number, lng: number) => number;

/** Real heights are invisible at this scale (Everest is 0.14% of the Earth's radius), so they're multiplied by this.
 * Compared side by side: under 25 the Alps hardly rise, by 60 the Himalayas turn into spikes. */
const EXAGGERATION = 30;
const EARTH_RADIUS_M = 6_371_000;
/** Metres at full white; keep in sync with scripts/build-relief.mjs. */
const MAX_M = 8850;
/** Nothing on the globe rises higher than this (in globe radii). */
export const MAX_HEIGHT = (MAX_M * EXAGGERATION) / EARTH_RADIUS_M;

let heights: Promise<HeightAt> | null = null;

/** Loads the elevation image once; a failed load is retried on the next call. */
export function loadHeights(): Promise<HeightAt> {
  heights ??= read().catch((e) => {
    heights = null;
    throw e;
  });
  return heights;
}

async function read(): Promise<HeightAt> {
  const image = await createImageBitmap(await (await fetch(elevationUrl)).blob());
  const { width: w, height: h } = image;
  const ctx = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(image, 0, 0);
  image.close();
  const rgba = ctx.getImageData(0, 0, w, h).data;
  const grid = new Float32Array(w * h);
  // The image stores square roots, so lowlands keep their detail.
  for (let i = 0; i < grid.length; i++) grid[i] = ((rgba[i * 4] / 255) ** 2 * MAX_M * EXAGGERATION) / EARTH_RADIUS_M;

  return (lat, lng) => {
    const x = ((lng + 540) % 360) * (w / 360) - 0.5;
    const y = Math.min(h - 1, Math.max(0, (90 - lat) * (h / 180) - 0.5));
    const x0 = Math.floor(x), y0 = Math.floor(y);
    const fx = x - x0, fy = y - y0;
    const left = (x0 + w) % w, right = (x0 + 1) % w;
    const top = y0 * w, bottom = Math.min(h - 1, y0 + 1) * w;
    return (grid[top + left] * (1 - fx) + grid[top + right] * fx) * (1 - fy) + (grid[bottom + left] * (1 - fx) + grid[bottom + right] * fx) * fy;
  };
}
