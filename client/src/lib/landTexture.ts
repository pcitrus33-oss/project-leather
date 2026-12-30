import * as THREE from 'three';
import mapUrl from '../assets/map-colors.webp';
import shadeUrl from '../assets/relief-shade.webp';

/** Shared by every land mesh, so the filter switches are instant: no repainting. */
const uniforms = {
  mapColors: { value: null as THREE.Texture | null },
  mapStrength: { value: 0 },
  reliefShade: { value: null as THREE.Texture | null },
  reliefStrength: { value: 0 },
};

/**
 * Lets a land material show the world images on its `mapped` vertices: the Map Color image
 * (scripts/build-map-colors.mjs) and the Topography slope shading (scripts/build-relief.mjs).
 */
export function withLandTextures<M extends THREE.Material>(material: M): M {
  const patchBefore = material.onBeforeCompile;
  const keyBefore = material.customProgramCacheKey();
  material.onBeforeCompile = (shader, renderer) => {
    patchBefore.call(material, shader, renderer);
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float mapped;\nvarying float vMapped;\nvarying vec2 vMapUvs;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvMapped = mapped;\nvMapUvs = uv;');
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform sampler2D mapColors;
        uniform float mapStrength;
        uniform sampler2D reliefShade;
        uniform float reliefStrength;
        varying float vMapped;
        varying vec2 vMapUvs;`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        diffuseColor.rgb *= mix(vec3(1.0), texture2D(mapColors, vMapUvs).rgb, vMapped * mapStrength);
        // Mid gray (128) is flat ground: brighter slopes face the light, darker ones face away.
        diffuseColor.rgb *= mix(1.0, texture2D(reliefShade, vMapUvs).r * 255.0 / 128.0, vMapped * reliefStrength);`,
      );
  };
  material.customProgramCacheKey = () => `${keyBefore}-textures`;
  return material;
}

/** A switch for one image, which is only fetched the first time it's turned on. */
function imageSwitch(url: string, texture: { value: THREE.Texture | null }, strength: { value: number }, setUp: (t: THREE.Texture) => void) {
  let wanted = false;
  let loading = false;
  return (on: boolean) => {
    wanted = on;
    strength.value = on && texture.value ? 1 : 0;
    if (!on || texture.value || loading) return;
    loading = true;
    // An ImageBitmap decodes off the main thread, so the globe doesn't stutter. Its first row is the north.
    new THREE.ImageBitmapLoader().load(
      url,
      (image) => {
        const t = new THREE.Texture(image);
        t.wrapS = THREE.RepeatWrapping; // shapes crossing the date line run on past 1
        t.flipY = false;
        t.anisotropy = 4; // stays smooth towards the globe's edge
        setUp(t);
        t.needsUpdate = true;
        texture.value = t;
        strength.value = wanted ? 1 : 0;
      },
      undefined,
      () => (loading = false), // try again next time it's switched on
    );
  };
}

export const showMapColor = imageSwitch(mapUrl, uniforms.mapColors, uniforms.mapStrength, (t) => (t.colorSpace = THREE.SRGBColorSpace));
/** One channel is enough for shading, and takes a quarter of the graphics memory. */
export const showReliefShade = imageSwitch(shadeUrl, uniforms.reliefShade, uniforms.reliefStrength, (t) => (t.format = THREE.RedFormat));
