import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Feature, MultiPolygon, Polygon } from 'geojson';
import { withLandTextures } from './landTexture';
import type { HeightAt } from './relief';
import { featureTest, polygonSurface, R, splitEdge, toVector } from './sphere';

/**
 * Lets a material raise or sink vertices by a per-vertex `lift` attribute (extra altitude, as a fraction
 * of the globe radius), on the GPU. Only vertices above the globe surface move, so a region's top and
 * the upper edge of its sides rise while the sides' bottom stays on the ground. A negative lift sinks the
 * region out of sight, flat just above the sea.
 * `hideable` adds a per-vertex `shown` (0 or 1): hidden lines collapse to a point at the globe's centre.
 */
function withLift<M extends THREE.Material>(material: M, hideable = false): M {
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\nattribute float lift;${hideable ? '\nattribute float shown;' : ''}`)
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        float liftR = length(transformed);
        if (liftR > ${R.toFixed(1)} * 1.0001) transformed *= (lift < 0.0 ? ${R.toFixed(1)} * 1.0005 : liftR + lift * ${R.toFixed(1)}) / liftR;
        ${hideable ? 'transformed *= shown;' : ''}`,
      );
  };
  // three.js caches shaders by the onBeforeCompile source, which is the same text either way.
  material.customProgramCacheKey = () => `lift-${hideable}`;
  return material;
}

/** Anything drawn as a flat shape on the globe: a country or a province. */
export interface Region {
  key: string;
  feature: Feature<Polygon | MultiPolygon>;
  /** Only ever seen from far away, so its relief can be coarser. */
  farOnly?: boolean;
}

/**
 * Many regions as ONE mesh plus ONE set of border lines. Drawing the 1,616 country pieces
 * (Canada alone is 141 islands) as separate meshes meant ~4,800 draw calls per frame and
 * ~10 fps; merged, the globe draws in a handful of calls.
 */
export interface LandMesh<T extends Region> {
  object: THREE.Group;
  /** Recolour one region's top and sides. `mapped` (0 to 1) is how strongly the map colours tint it while those are on. */
  setColor: (key: string, top: THREE.ColorRepresentation, side: THREE.ColorRepresentation, mapped: number) => void;
  /** Raise (or, if negative, sink out of sight just above the sea) one region and its borders by this much altitude. */
  setLift: (key: string, lift: number) => void;
  /** Show or hide one region's border lines. */
  setBorderShown: (key: string, shown: boolean) => void;
  dispose: () => void;
  /** The region at a point, or null. */
  regionAt: (lat: number, lng: number) => T | null;
}

/** Size of the triangles on relief: ~30 km. The slope shading (lib/landTexture.ts) is far finer. */
const RELIEF_EDGE_DEG = 0.3;
const FAR_RELIEF_EDGE_DEG = 0.8;

/**
 * @param alt height of the flat tops when not lifted (fraction of the globe radius); borders sit just above.
 * @param heightAt makes a finer mesh whose tops follow the ground's relief, on top of `alt`.
 */
export function buildLandMesh<T extends Region>(...args: Parameters<typeof buildSteps<T>>): LandMesh<T> {
  const steps = buildSteps(...args);
  for (;;) {
    const step = steps.next();
    if (step.done) return step.value;
  }
}

/** The same, a few milliseconds at a time so the page stays responsive. Null if `cancelled` along the way. */
export async function buildLandMeshGently<T extends Region>(cancelled: () => boolean, ...args: Parameters<typeof buildSteps<T>>): Promise<LandMesh<T> | null> {
  const steps = buildSteps(...args);
  let started = performance.now();
  for (;;) {
    const step = steps.next();
    if (step.done) return step.value;
    if (performance.now() - started < 8) continue;
    await new Promise((resolve) => setTimeout(resolve));
    if (cancelled()) return null;
    started = performance.now();
  }
}

/** Pauses after every polygon, then returns the finished mesh. */
function* buildSteps<T extends Region>(regions: T[], alt: number, borderColor = '#2b3a67', heightAt?: HeightAt): Generator<void, LandMesh<T>> {
  const pieces: THREE.BufferGeometry[] = [];
  const ranges = new Map<string, { top: [number, number][]; side: [number, number][]; border: [number, number] }>();
  const borders: number[] = [];
  let vertexCount = 0;
  const v = new THREE.Vector3();

  const add = (geo: THREE.BufferGeometry, list: [number, number][]) => {
    const count = geo.attributes.position.count;
    geo.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(count * 3), 3));
    list.push([vertexCount, count]);
    vertexCount += count;
    pieces.push(geo);
  };

  for (const region of regions) {
    const g = region.feature.geometry;
    // Edges up to 3° keep a flat top within ~0.03 units of the curved surface.
    const maxEdge = !heightAt ? 3 : region.farOnly ? FAR_RELIEF_EDGE_DEG : RELIEF_EDGE_DEG;
    const range = { top: [] as [number, number][], side: [] as [number, number][], border: [borders.length / 3, 0] as [number, number] };
    ranges.set(region.key, range);
    for (const coords of g.type === 'Polygon' ? [g.coordinates] : g.coordinates) {
      const { top, sides } = polygonSurface(coords, alt, maxEdge, true, heightAt);
      add(top, range.top);
      add(sides!, range.side);
      for (const ring of coords) {
        for (let i = 1; i < ring.length; i++) {
          // Split long edges (the 49th parallel is one 27° edge) like the tops, so the line follows the curve.
          const [a, b] = [ring[i - 1], ring[i]];
          // (Edges jumping across the date line stay one segment, or they'd wrap round the globe.)
          const along = Math.abs(b[0] - a[0]) > 180 ? [a, b] : splitEdge(a, b, maxEdge, !!heightAt);
          for (let k = 1; k < along.length; k++) {
            for (const [lng, lat] of [along[k - 1], along[k]]) {
              toVector(lat, lng, alt + 0.0005 + (heightAt?.(lat, lng) ?? 0), v);
              borders.push(v.x, v.y, v.z);
            }
          }
        }
      }
      yield;
    }
    range.border[1] = borders.length / 3 - range.border[0];
  }

  // (With no regions at all, e.g. relief before anything is unlocked, there's nothing to merge.)
  const merged = pieces.length ? mergeGeometries(pieces)! : new THREE.BufferGeometry().setAttribute('color', new THREE.Float32BufferAttribute([], 3));
  pieces.forEach((p) => p.dispose());
  const colors = merged.attributes.color as THREE.BufferAttribute;
  const lifts = new THREE.Float32BufferAttribute(new Float32Array(vertexCount), 1);
  merged.setAttribute('lift', lifts);
  const mappeds = new THREE.Float32BufferAttribute(new Float32Array(vertexCount), 1);
  merged.setAttribute('mapped', mappeds);
  const land = new THREE.Mesh(merged, withLandTextures(withLift(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }))));

  const lineGeo = new THREE.BufferGeometry();
  lineGeo.setAttribute('position', new THREE.Float32BufferAttribute(borders, 3));
  const lineLifts = new THREE.Float32BufferAttribute(new Float32Array(borders.length / 3), 1);
  lineGeo.setAttribute('lift', lineLifts);
  const lineShown = new THREE.Float32BufferAttribute(new Float32Array(borders.length / 3).fill(1), 1);
  lineGeo.setAttribute('shown', lineShown);
  const lines = new THREE.LineSegments(lineGeo, withLift(new THREE.LineBasicMaterial({ color: borderColor }), true));

  const object = new THREE.Group();
  object.add(land, lines);

  const color = new THREE.Color();
  const paint = (list: [number, number][], c: THREE.ColorRepresentation) => {
    color.set(c);
    for (const [start, count] of list) for (let i = start; i < start + count; i++) colors.setXYZ(i, color.r, color.g, color.b);
  };

  // Skipping repeats keeps hovering cheap: every region is repainted each time, but only one or two change.
  const lastColor = new Map<string, string>();
  const lastLift = new Map<string, number>();

  // Point-in-region lookup for hover and clicks, with a bounding-box shortlist.
  const tests = regions.map((r) => {
    const [[w, s], [e, n]] = boundsOf(r);
    return { region: r, w, s, e, n, contains: featureTest(r.feature) };
  });

  return {
    object,
    setColor(key, top, side, mapped) {
      const range = ranges.get(key);
      const look = `${top} ${side} ${mapped}`;
      if (!range || lastColor.get(key) === look) return;
      lastColor.set(key, look);
      paint(range.top, top);
      paint(range.side, side);
      for (const [start, count] of [...range.top, ...range.side]) for (let i = start; i < start + count; i++) mappeds.setX(i, mapped);
      colors.needsUpdate = true;
      mappeds.needsUpdate = true;
    },
    setLift(key, lift) {
      const range = ranges.get(key);
      if (!range || lastLift.get(key) === lift) return;
      lastLift.set(key, lift);
      for (const [start, count] of [...range.top, ...range.side]) for (let i = start; i < start + count; i++) lifts.setX(i, lift);
      for (let i = range.border[0]; i < range.border[0] + range.border[1]; i++) lineLifts.setX(i, lift);
      lifts.needsUpdate = true;
      lineLifts.needsUpdate = true;
    },
    setBorderShown(key, shown) {
      const range = ranges.get(key);
      if (!range) return;
      for (let i = range.border[0]; i < range.border[0] + range.border[1]; i++) lineShown.setX(i, shown ? 1 : 0);
      lineShown.needsUpdate = true;
    },
    dispose() {
      for (const o of [land, lines]) {
        o.geometry.dispose();
        o.material.dispose();
      }
    },
    regionAt(lat, lng) {
      for (const t of tests) {
        const inBox = t.w <= t.e ? lng >= t.w && lng <= t.e : lng >= t.w || lng <= t.e;
        if (inBox && lat >= t.s && lat <= t.n && t.contains([lng, lat])) return t.region;
      }
      return null;
    },
  };
}

function boundsOf(region: Region): [[number, number], [number, number]] {
  let w = 180, e = -180, s = 90, n = -90;
  const g = region.feature.geometry;
  for (const coords of g.type === 'Polygon' ? [g.coordinates] : g.coordinates) {
    for (const [lng, lat] of coords[0]) {
      w = Math.min(w, lng); e = Math.max(e, lng); s = Math.min(s, lat); n = Math.max(n, lat);
    }
  }
  return [[w, s], [e, n]];
}
