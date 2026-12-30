// Cartoon clouds floating over the globe: puffs melted into one shape, solid from every side, with
// a flat base towards the ground. They circle the globe, showing their tops in front and their profile at its edge.
import * as THREE from 'three';
import { toVector } from './sphere';

/** Puffs as [east, up, south, radius]; the base is cut flat at up = 0. */
type Puff = [number, number, number, number];
const SHAPES: Puff[][] = [
  // Tall middle
  [
    [0.5, 4.6, -0.3, 4.4], [-4.6, 2.8, -1.4, 3.5], [5.2, 2.4, 0.8, 3.4], [-8.4, 1, 0.6, 2.4], [9, 0.9, -0.6, 2.3],
    [-2.4, 1.8, 3.8, 3], [2.6, 1.6, 4.2, 2.7], [1.8, 2, -4.2, 3.1], [-3, 1.2, -4.6, 2.4], [6, 1, -3.4, 2.3],
  ],
  // Long and low, two humps
  [
    [-5.4, 3, 0.4, 3.8], [4.2, 3.6, -0.6, 4.1], [-0.6, 2, 0.8, 3.4], [-10, 1, -0.4, 2.5], [9.2, 1.5, 0.8, 2.9], [12.4, 0.6, 0, 1.9],
    [-6.6, 1.2, 3.6, 2.5], [2, 1.4, 3.8, 2.8], [6.4, 1, 3.6, 2.2], [-3.4, 1.4, -3.4, 2.7], [1.6, 1.2, -4, 2.5], [6.4, 1.2, -3.8, 2.4],
  ],
  // Small and round
  [
    [0, 3.2, -0.2, 3.7], [-4.2, 1.4, 0.4, 2.7], [4, 1.7, -0.4, 2.8], [-1.6, 1.2, 3.4, 2.5], [2.4, 1, 3, 2.2], [0.8, 1.4, -3.4, 2.5], [-2.8, 1, -2.8, 2.1],
  ],
];
/** How softly puffs melt together: higher fills the creases between them. */
const BLEND = 0.9;

/** How far out to look for neighbouring puffs when shading creases. */
const CREASE = 1.6;

/** Where each cloud floats: [lat, lng, shape, size, mirrored]. */
const SPOTS: [number, number, number, number, boolean][] = [
  [40, -30, 0, 1, false],
  [10, 60, 1, 0.95, false],
  [-25, 140, 2, 1.1, true],
  [55, 120, 1, 0.8, true],
  [-40, -80, 0, 0.85, true],
  [20, -150, 1, 1.05, false],
  [-10, 20, 2, 0.9, false],
  [65, -100, 2, 0.8, true],
];

const smoothMin = (a: number, b: number) => {
  const h = Math.max(BLEND - Math.abs(a - b), 0) / BLEND;
  return Math.min(a, b) - (h * h * BLEND) / 4;
};

/** Distance from a point to the cloud's surface (negative inside). */
function distance(puffs: Puff[], x: number, y: number, z: number) {
  let d = Infinity;
  for (const [px, py, pz, r] of puffs) d = smoothMin(d, Math.hypot(x - px, y - py, z - pz) - r);
  return -smoothMin(-d, y); // cut flat below y = 0, with a rounded edge
}

const LIGHT = new THREE.Vector3(0, 0.6, -0.8).normalize(); // from the north, which is always up on screen
const LIT = new THREE.Color('#ffffff');
const SHADE = new THREE.Color('#8fb4de');

/** Shrink-wraps a sphere onto the puffs, with the shading painted in. */
function cloudGeometry(puffs: Puff[]) {
  const geometry = new THREE.SphereGeometry(1, 96, 64);
  const position = geometry.getAttribute('position');
  const colors = new Float32Array(position.count * 3);
  const dir = new THREE.Vector3();
  const p = new THREE.Vector3();
  const normal = new THREE.Vector3();
  const color = new THREE.Color();
  const e = 0.05;
  for (let i = 0; i < position.count; i++) {
    dir.fromBufferAttribute(position, i);
    let reach = 20;
    for (let step = 0; step < 60; step++) {
      p.copy(dir).multiplyScalar(reach);
      p.y += 1.8; // the wrap's centre, inside every shape
      const d = distance(puffs, p.x, p.y, p.z);
      if (d < 0.01) break;
      reach -= d;
    }
    position.setXYZ(i, p.x, p.y, p.z);
    const at = distance(puffs, p.x, p.y, p.z);
    normal
      .set(distance(puffs, p.x + e, p.y, p.z) - at, distance(puffs, p.x, p.y + e, p.z) - at, distance(puffs, p.x, p.y, p.z + e) - at)
      .normalize();
    // Creases have cloud close in front of them, so they go darker: that's what makes the puffs stand out.
    p.addScaledVector(normal, CREASE);
    const open = THREE.MathUtils.clamp(distance(puffs, p.x, p.y, p.z) / CREASE, 0, 1);
    const light = THREE.MathUtils.smoothstep(normal.dot(LIGHT), -0.7, 0.6) * THREE.MathUtils.smoothstep(open, 0.1, 0.95);
    color.lerpColors(SHADE, LIT, light).toArray(colors, i * 3);
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geometry;
}

export function makeClouds() {
  const group = new THREE.Group();
  const material = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, side: THREE.DoubleSide });
  const shapes = SHAPES.map(cloudGeometry);
  const [up, east, south] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  const basis = new THREE.Matrix4();
  for (const [lat, lng, shape, size, mirrored] of SPOTS) {
    const cloud = new THREE.Mesh(shapes[shape], material);
    cloud.renderOrder = 11; // after the night shade, which would otherwise darken them
    toVector(lat, lng, 0.17, cloud.position);
    up.copy(cloud.position).normalize();
    east.set(0, 1, 0).cross(up).normalize();
    cloud.quaternion.setFromRotationMatrix(basis.makeBasis(east, up, south.crossVectors(east, up)));
    cloud.scale.set(mirrored ? -size : size, size, size);
    group.add(cloud);
  }
  return { group, material };
}
