import * as THREE from 'three';
import { geoContains } from 'd3-geo';
import type { Country } from './countries';
import type { HeightAt } from './relief';

/** Globe radius in three-globe units. */
export const R = 100;

/** Same convention as three-globe's polar2Cartesian, so our meshes line up with the globe. */
export function toVector(lat: number, lng: number, alt: number, out = new THREE.Vector3()) {
  const phi = ((90 - lat) * Math.PI) / 180;
  const theta = ((90 - lng) * Math.PI) / 180;
  const r = R * (1 + alt);
  return out.set(r * Math.sin(phi) * Math.cos(theta), r * Math.cos(phi), r * Math.sin(phi) * Math.sin(theta));
}

// ---------- Point in polygon ----------

export type PointTest = (p: number[]) => boolean;

/** Even-odd ray casting on plain lng/lat: fine at country scale and far faster than geoContains. */
function inRing(ring: number[][], [x, y]: number[]) {
  let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
}

/**
 * "Is this lng/lat inside the polygon?" The exact spherical geoContains was far too slow for
 * Canada-sized shapes (~15 s), so this uses a bounding box plus flat ray casting, falling back to geoContains only
 * for rings spanning more than 180° of longitude (date-line cases).
 */
function polygonTest(coords: number[][][]): PointTest {
  const outer = coords[0];
  let w = Infinity, e = -Infinity, s = Infinity, n = -Infinity;
  for (const [lng, lat] of outer) {
    w = Math.min(w, lng); e = Math.max(e, lng); s = Math.min(s, lat); n = Math.max(n, lat);
  }
  if (e - w > 180) {
    const polygon = { type: 'Polygon' as const, coordinates: coords };
    return (p) => geoContains(polygon, p as [number, number]);
  }
  return (p) =>
    p[0] >= w && p[0] <= e && p[1] >= s && p[1] <= n && inRing(outer, p) && !coords.slice(1).some((hole) => inRing(hole, p));
}

export function featureTest(feature: Country['feature']): PointTest {
  const g = feature.geometry;
  const parts = (g.type === 'Polygon' ? [g.coordinates] : g.coordinates).map(polygonTest);
  return (p) => parts.some((t) => t(p));
}

// ---------- Polygon surfaces ----------

/** Position on a flat world map (0..1, from its top left); past the date line it runs on beyond 1. */
const mapUv = (lng: number, lat: number) => [(lng + 180) / 360, (90 - lat) / 180];

/** cos(latitude) per quarter degree, but at least 0.2: a table, because edgeLength runs millions of times. */
const COS = Array.from({ length: 361 }, (_, i) => Math.max(0.2, Math.cos((i * Math.PI) / 720)));

/** Length of an edge in degrees. On relief, degrees of longitude count for less towards the poles, or the mesh gets needlessly fine there. */
function edgeLength(a: number[], b: number[], relief: boolean) {
  const dx = (a[0] - b[0]) * (relief ? COS[Math.round(Math.abs(a[1] + b[1]) * 2)] : 1);
  const dy = a[1] - b[1];
  return Math.sqrt(dx * dx + dy * dy);
}

/** The points along an edge, halved until short enough: exactly how polygonSurface splits it, so lines and sides match the tops. */
export function splitEdge(a: number[], b: number[], maxEdgeDeg: number, relief: boolean): number[][] {
  if (edgeLength(a, b, relief) <= maxEdgeDeg) return [a, b];
  const m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  return [...splitEdge(a, m, maxEdgeDeg, relief), ...splitEdge(m, b, maxEdgeDeg, relief).slice(1)];
}

/**
 * A polygon drawn on the globe at a fixed altitude: a flat top (earcut triangulation, with big
 * triangles split until no edge is longer than maxEdgeDeg so they follow the curve instead of
 * sagging below it) and, optionally, sides down to the surface. With `heightAt`, the top follows the ground's relief.
 *
 * Replaces three-conic-polygon-geometry for flat shapes: that library computes a spherical
 * Delaunay triangulation and took ~3.5 s in the browser for all countries; this takes a fraction.
 */
export function polygonSurface(coords: number[][][], alt: number, maxEdgeDeg: number, withSides: boolean, heightAt?: HeightAt) {
  // Rings arrive closed (first point repeated); earcut wants them open.
  let rings = coords.map((ring) => ring.slice(0, -1));
  // Keep date-line-crossing polygons continuous by shifting western points east by 360°.
  const lngs = rings[0].map((p) => p[0]);
  if (Math.max(...lngs) - Math.min(...lngs) > 180) rings = rings.map((r) => r.map(([x, y]) => [x < 0 ? x + 360 : x, y]));

  const points: number[][] = rings.flat();
  const tris = THREE.ShapeUtils.triangulateShape(
    rings[0].map(([x, y]) => new THREE.Vector2(x, y)),
    rings.slice(1).map((r) => r.map(([x, y]) => new THREE.Vector2(x, y))),
  );

  // Subdivide long triangles, sharing midpoints between neighbours so there are no cracks.
  const index: number[] = [];
  const midpoints = new Map<number, number>();
  const mid = (a: number, b: number) => {
    const key = Math.min(a, b) * 2 ** 26 + Math.max(a, b);
    let i = midpoints.get(key);
    if (i === undefined) {
      i = points.push([(points[a][0] + points[b][0]) / 2, (points[a][1] + points[b][1]) / 2]) - 1;
      midpoints.set(key, i);
    }
    return i;
  };
  const len = (a: number, b: number) => edgeLength(points[a], points[b], !!heightAt);
  // Halve the longest edge until all edges are short enough. (Splitting into four instead blows up
  // quadratically on the long thin slivers earcut produces: millions of triangles for France.)
  const split = (a: number, b: number, c: number, ab: number, bc: number, ca: number, depth: number): void => {
    const longest = Math.max(ab, bc, ca);
    if (depth > 40 || longest <= maxEdgeDeg) {
      index.push(a, b, c);
    } else if (longest === ab) {
      const m = mid(a, b), mc = len(m, c);
      split(a, m, c, len(a, m), mc, ca, depth + 1);
      split(m, b, c, len(m, b), bc, mc, depth + 1);
    } else if (longest === bc) {
      const m = mid(b, c), ma = len(m, a);
      split(a, b, m, ab, len(b, m), ma, depth + 1);
      split(a, m, c, ma, len(m, c), ca, depth + 1);
    } else {
      const m = mid(c, a), mb = len(m, b);
      split(a, b, m, ab, mb, len(m, a), depth + 1);
      split(m, b, c, mb, bc, len(c, m), depth + 1);
    }
  };
  for (const [a, b, c] of tris) split(a, b, c, len(a, b), len(b, c), len(c, a), 0);

  const v = new THREE.Vector3();
  const positions = new Float32Array(points.length * 3);
  const normals = new Float32Array(points.length * 3);
  points.forEach(([lng, lat], i) => {
    toVector(lat, lng, alt + (heightAt?.(lat, lng) ?? 0), v).toArray(positions, i * 3);
    v.normalize().toArray(normals, i * 3); // sphere normal: smooth, even lighting across the top
  });
  const top = new THREE.BufferGeometry();
  top.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  top.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  top.setAttribute('uv', new THREE.Float32BufferAttribute(points.flatMap(([lng, lat]) => mapUv(lng, lat)), 2));
  top.setIndex(index);

  let sides: THREE.BufferGeometry | null = null;
  if (withSides) {
    const pos: number[] = [];
    const uv: number[] = [];
    const lo = new THREE.Vector3(), hi = new THREE.Vector3(), lo2 = new THREE.Vector3(), hi2 = new THREE.Vector3();
    for (const ring of rings) {
      for (let i = 0; i < ring.length; i++) {
        const edge = [ring[i], ring[(i + 1) % ring.length]];
        const along = heightAt ? splitEdge(edge[0], edge[1], maxEdgeDeg, true) : edge;
        for (let k = 1; k < along.length; k++) {
          const [x1, y1] = along[k - 1], [x2, y2] = along[k];
          toVector(y1, x1, 0, lo); toVector(y1, x1, alt + (heightAt?.(y1, x1) ?? 0), hi);
          toVector(y2, x2, 0, lo2); toVector(y2, x2, alt + (heightAt?.(y2, x2) ?? 0), hi2);
          for (const p of [lo, lo2, hi, hi, lo2, hi2]) pos.push(p.x, p.y, p.z);
          const a = mapUv(x1, y1), b = mapUv(x2, y2);
          uv.push(...a, ...b, ...a, ...a, ...b, ...b);
        }
      }
    }
    sides = new THREE.BufferGeometry();
    sides.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    sides.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    sides.computeVertexNormals();
    // Indexed like the tops, so the two merge into one geometry.
    sides.setIndex([...Array(pos.length / 3).keys()]);
  }
  return { top, sides };
}
