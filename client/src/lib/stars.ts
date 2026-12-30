import * as THREE from 'three';
import stars from '../data/stars.json';
import { siderealAngle } from './dayNight';
import { toVector } from './sphere';

/** Star colours by B-V index, from hot blue to cool orange; a little stronger than real life. */
const TINTS: [number, THREE.Color][] = [
  [-0.3, new THREE.Color('#a9c4ff')],
  [0.3, new THREE.Color('#ffffff')],
  [0.8, new THREE.Color('#fff0c9')],
  [1.6, new THREE.Color('#ffc08a')],
];
function tint(bv: number, out: THREE.Color) {
  const i = Math.max(1, TINTS.findIndex(([stop]) => bv <= stop));
  const [[from, a], [to, b]] = bv > 1.6 ? TINTS.slice(-2) : [TINTS[i - 1], TINTS[i]];
  return out.copy(a).lerp(b, THREE.MathUtils.clamp((bv - from) / (to - from), 0, 1));
}

/**
 * The real night sky (scripts/build-stars.mjs) around the globe, infinitely far away: each star stands over
 * the spot on Earth it is really above right now. One draw call.
 */
export function buildStars() {
  const count = stars.length / 4;
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const magnitudes = new Float32Array(count);
  const v = new THREE.Vector3();
  const c = new THREE.Color();
  for (let i = 0; i < count; i++) {
    const [ra, dec, magnitude, bv] = stars.slice(i * 4, i * 4 + 4);
    toVector(dec, ra, 0, v).toArray(positions, i * 3);
    tint(bv, c).toArray(colors, i * 3);
    magnitudes[i] = magnitude;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geometry.setAttribute('magnitude', new THREE.BufferAttribute(magnitudes, 1));

  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    vertexColors: true,
    uniforms: { pixelRatio: { value: window.devicePixelRatio } },
    vertexShader: /* glsl */ `
      attribute float magnitude;
      uniform float pixelRatio;
      varying vec4 vColor4;
      void main() {
        // Lower magnitude = brighter: Sirius is -1.5, the faintest visible stars about 6.5.
        gl_PointSize = clamp(9.0 - magnitude * 1.3, 2.0, 11.0) * pixelRatio;
        vColor4 = vec4(color, clamp(1.4 - magnitude * 0.15, 0.4, 1.0));
        // Only the camera's direction counts, not its position; just inside the far plane.
        gl_Position = projectionMatrix * vec4(mat3(modelViewMatrix) * position, 1.0);
        gl_Position.z = gl_Position.w * 0.999999;
      }`,
    fragmentShader: /* glsl */ `
      varying vec4 vColor4;
      void main() {
        float d = length(gl_PointCoord - 0.5) * 2.0;
        gl_FragColor = vec4(vColor4.rgb, vColor4.a * smoothstep(1.0, 0.45, d));
        #include <colorspace_fragment>
      }`,
  });
  const points = new THREE.Points(geometry, material);
  points.frustumCulled = false;
  points.renderOrder = -1; // behind the atmosphere's glow
  return {
    points,
    /** Turns the sky to the current time. */
    update() {
      points.rotation.y = -THREE.MathUtils.degToRad(siderealAngle());
    },
  };
}
