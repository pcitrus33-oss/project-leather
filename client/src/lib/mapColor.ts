import * as THREE from 'three';
import mapUrl from '../assets/map-colors.webp';

/** Shared by both land meshes, so the switch is instant: no repainting. */
const uniforms = {
  mapColors: { value: null as THREE.Texture | null },
  mapStrength: { value: 0 },
};
let wanted = false;
let loading = false;

/** Colours the `mapped` vertices of a land material from the world map (made by scripts/build-map-colors.mjs). */
export function withMapColor<M extends THREE.Material>(material: M): M {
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
        '#include <common>\nuniform sampler2D mapColors;\nuniform float mapStrength;\nvarying float vMapped;\nvarying vec2 vMapUvs;',
      )
      .replace(
        '#include <color_fragment>',
        '#include <color_fragment>\ndiffuseColor.rgb *= mix(vec3(1.0), texture2D(mapColors, vMapUvs).rgb, vMapped * mapStrength);',
      );
  };
  material.customProgramCacheKey = () => `${keyBefore}-map`;
  return material;
}

/** Turns the map colours on or off. The image is only fetched the first time they're on; until then land is white. */
export function showMapColor(on: boolean) {
  wanted = on;
  uniforms.mapStrength.value = on && uniforms.mapColors.value ? 1 : 0;
  if (!on || uniforms.mapColors.value || loading) return;
  loading = true;
  // An ImageBitmap decodes off the main thread, so the globe doesn't stutter. Its first row is the north.
  new THREE.ImageBitmapLoader().load(
    mapUrl,
    (image) => {
      const texture = new THREE.Texture(image);
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.wrapS = THREE.RepeatWrapping; // shapes crossing the date line run on past 1
      texture.flipY = false;
      texture.anisotropy = 4; // stays smooth towards the globe's edge
      texture.needsUpdate = true;
      uniforms.mapColors.value = texture;
      uniforms.mapStrength.value = wanted ? 1 : 0;
    },
    undefined,
    () => (loading = false), // try again next time it's switched on
  );
}
