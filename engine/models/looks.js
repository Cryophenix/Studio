import { Color, DoubleSide } from 'three';
import { describeSurface, patchMaterial } from '../scene/surfacechain.js';
import { PANE_ROUGHNESS, REFLECTION, SKY_END, SKY_GLSL, SKY_TINT, skyUniforms } from '../scene/glass.js';
import { drawn } from '../render/switches.js';
import { after, forEachLight, patched } from '../render/kit.js';

const ICE = { color: new Color(0.38, 0.6, 0.95), emissive: new Color(0.16, 0.42, 0.92), emissiveIntensity: 0.75, roughness: 0.06, metalness: 0, opacity: 0.88 };
const FOLIAGE = { wrap: 0.45, through: 0.55, fill: 1, depth: 0.4, farCover: 0.4 };
const GLOW = { strength: 1.6, deepening: 2, saturation: [0.15, 0.5], brightness: [0.06, 0.25] };
const f = (x) => x.toFixed(3);

const FAR_LEAVES = `
{
  vec2 lookTexel = vMapUv * vec2(textureSize(map, 0));
  float lookMip = max(0.0, 0.5 * log2(max(dot(dFdx(lookTexel), dFdx(lookTexel)), dot(dFdy(lookTexel), dFdy(lookTexel)))));
  diffuseColor.a *= 1.0 + lookMip * ${f(FOLIAGE.farCover)};
}`;

const CLOTH = { through: 0.7, depth: 0.06 };
const BRONZE = { roughness: 0.42, tint: [0.92, 0.8, 0.66], tintShare: 0.5 };
const BLOSSOM = { glow: 0.28, from: [0.55, 0.85] };
const FLAME = { core: [1, 0.86, 0.6], edge: [1, 0.42, 0.1], strength: 8 };
const CRYSTAL = { roughness: 0.14, inner: [0.6, 0.82, 1], light: 0.45, sky: [0.25, 1.0], tint: [0.8, 0.9, 1], glint: [36, 3] };

const SUN_THROUGH = `
#if NUM_DIR_LIGHTS > 0
#if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0
uniform mat4 directionalShadowMatrix[NUM_DIR_LIGHT_SHADOWS];
#endif
vec3 lookSunThrough(float depth) {
  vec3 colour = directionalLights[0].color;
#if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0
  if (receiveShadow) {
    DirectionalLightShadow caster = directionalLightShadows[0];
    vec3 toSun = transformDirectionByInverseViewMatrix(directionalLights[0].direction, viewMatrix);
    vec4 at = vDirectionalShadowCoord[0] + directionalShadowMatrix[0] * vec4(toSun * (depth + 2.0 * caster.shadowNormalBias), 0.0);
    colour *= getShadow(directionalShadowMap[0], caster.shadowMapSize, caster.shadowIntensity, caster.shadowBias, caster.shadowRadius, at);
  }
#endif
  return colour;
}
#endif`;

const LEAF_LIGHT = (bloom = '') => `
#if NUM_DIR_LIGHTS > 0
if (lookLeaf) {
  vec3 lookSun = directionalLights[0].direction;
  float lookFacing = dot(normal, lookSun);
  float lookWrap = clamp((lookFacing + ${f(FOLIAGE.wrap)}) / ${f(1 + FOLIAGE.wrap)}, 0.0, 1.0);
  float lookThrough = pow(clamp(dot(normalize(vViewPosition), -lookSun), 0.0, 1.0), 2.0) * 0.6 + 0.22;
  reflectedLight.directDiffuse += diffuseColor.rgb * lookSunThrough(${f(FOLIAGE.depth)}) * RECIPROCAL_PI * (${f(FOLIAGE.fill)} * (lookWrap - clamp(lookFacing, 0.0, 1.0) + lookThrough * (1.0 - lookWrap) * ${f(FOLIAGE.through)})${bloom});
}
#endif`;

const CLOTH_LIGHT = `
#if NUM_DIR_LIGHTS > 0
{
  float lookBehind = clamp(-dot(normal, directionalLights[0].direction), 0.0, 1.0);
  vec3 lookArrived = lookBehind > 0.0 ? lookSunThrough(${f(CLOTH.depth)}) : vec3(0.0);
  reflectedLight.directDiffuse += diffuseColor.rgb * (1.0 - metalnessFactor) * lookArrived * RECIPROCAL_PI * lookBehind * ${f(CLOTH.through)};
}
#endif`;

const SUNLIT = {
  foliage: LEAF_LIGHT(),
  blossom: LEAF_LIGHT(` + ${f(BLOSSOM.glow)} * smoothstep(${f(BLOSSOM.from[0])}, ${f(BLOSSOM.from[1])}, max(diffuseColor.r, max(diffuseColor.g, diffuseColor.b)))`),
  cloth: CLOTH_LIGHT,
};

const GLINT = `
  reflectedLight.directSpecular += directLight.color * RECIPROCAL_PI * lookGlint * pow(saturate(dot(reflect(-geometryViewDir, geometryNormal), directLight.direction)), ${f(CRYSTAL.glint[0])});`;

const LOOK_FRAGMENTS = {
  ice: `
{
  vec3 lookEye = normalize(vViewPosition);
  float lookFacing = clamp(dot(normal, lookEye), 0.0, 1.0);
  float lookRim = pow(1.0 - lookFacing, 2.0);
  totalEmissiveRadiance *= 1.0 + 2.5 * lookRim;
  totalEmissiveRadiance += skySeen(reflect(-lookEye, normal)) * vec3(0.7, 0.85, 1.0) * mix(0.12, 0.6, lookRim);
}`,
  glass: `
{
  float lookPane = paneShare(diffuseColor.rgb);
  vec3 lookEye = normalize(vViewPosition);
  float lookFacing = clamp(dot(normal, lookEye), 0.0, 1.0);
  metalnessFactor *= 1.0 - lookPane;
  roughnessFactor = mix(roughnessFactor, ${f(PANE_ROUGHNESS)}, lookPane);
  totalEmissiveRadiance += skySeen(reflect(-lookEye, normal)) * vec3(${SKY_TINT.map(f).join(', ')}) * lookPane * mix(${f(REFLECTION.facing)}, ${f(REFLECTION.grazing)}, pow(1.0 - lookFacing, 2.0));
}`,
  bronze: `
{
  float lookR = max(diffuseColor.r, 1e-4);
  float lookMetal = smoothstep(0.45, 0.7, (diffuseColor.r - diffuseColor.b) / lookR) * smoothstep(0.3, 0.45, diffuseColor.g / lookR) * (1.0 - smoothstep(0.85, 0.97, diffuseColor.g / lookR)) * smoothstep(0.04, 0.12, diffuseColor.r);
  diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(${BRONZE.tint.map(f).join(', ')}), lookMetal * ${f(BRONZE.tintShare)});
  metalnessFactor = mix(metalnessFactor, 1.0, lookMetal);
  roughnessFactor = mix(roughnessFactor, max(roughnessFactor, ${f(BRONZE.roughness)}), lookMetal);
}`,
  foliage: '',
  blossom: '',
  cloth: '',
  crystal: `
{
  vec3 lookEye = normalize(vViewPosition);
  float lookRim = pow(1.0 - clamp(abs(dot(normal, lookEye)), 0.0, 1.0), 2.0);
  vec3 lookMirror = reflect(-lookEye, normal);
  totalEmissiveRadiance += diffuseColor.rgb * vec3(${CRYSTAL.inner.map(f).join(', ')}) * ${f(CRYSTAL.light)};
  totalEmissiveRadiance += skySeen(lookMirror) * vec3(${CRYSTAL.tint.map(f).join(', ')}) * mix(${f(CRYSTAL.sky[0])}, ${f(CRYSTAL.sky[1])}, lookRim);
  lookGlint = ${f(CRYSTAL.glint[1])} * smoothstep(0.55, 0.85, max(diffuseColor.r, max(diffuseColor.g, diffuseColor.b)) + lookRim);
}`,
  flame: `
{
  float lookFacing = clamp(abs(dot(normal, normalize(vViewPosition))), 0.0, 1.0);
  totalEmissiveRadiance += mix(vec3(${FLAME.edge.map(f).join(', ')}), vec3(${FLAME.core.map(f).join(', ')}), lookFacing * lookFacing) * ${f(FLAME.strength)};
}`,
  glow: `
{
  float lookHigh = max(diffuseColor.r, max(diffuseColor.g, diffuseColor.b)), lookLow = min(diffuseColor.r, min(diffuseColor.g, diffuseColor.b));
  float lookLit = smoothstep(${f(GLOW.saturation[0])}, ${f(GLOW.saturation[1])}, (lookHigh - lookLow) / max(lookHigh, 1e-3)) * smoothstep(${f(GLOW.brightness[0])}, ${f(GLOW.brightness[1])}, lookHigh);
  totalEmissiveRadiance += pow(diffuseColor.rgb / max(lookHigh, 1e-3), vec3(${f(GLOW.deepening)})) * lookLit * (1.0 - metalnessFactor) * ${f(GLOW.strength)};
}`,
};

const SETTINGS = {
  ice(material) {
    material.color.multiply(ICE.color);
    material.emissive.copy(ICE.emissive);
    material.emissiveMap = material.map;
    Object.assign(material, { emissiveIntensity: ICE.emissiveIntensity, roughness: ICE.roughness, metalness: ICE.metalness, roughnessMap: null, metalnessMap: null, transparent: true, opacity: ICE.opacity });
  },
  glass: () => {},
  bronze: () => {},
  cloth: () => {},
  glow: () => {},
  flame(material) {
    Object.assign(material, { color: new Color(0, 0, 0), roughness: 1, metalness: 0 });
  },
  crystal(material) {
    Object.assign(material, { roughness: CRYSTAL.roughness, metalness: 0, roughnessMap: null, metalnessMap: null });
    if (material.alphaTest > 0) Object.assign(material, { side: DoubleSide, alphaToCoverage: true });
  },
  foliage(material) {
    if (material.alphaTest > 0) Object.assign(material, { side: DoubleSide, alphaToCoverage: true });
  },
  blossom(material) {
    SETTINGS.foliage(material);
  },
};

export function dress(object, asset) {
  if (!drawn('looks') || !asset?.look || asset.painted) return;
  const looks = new Map();
  object.traverse((node) => {
    if (!node.isMesh) return;
    for (const material of [node.material].flat()) if (!looks.has(material)) looks.set(material, asset.lookFor(node.name, material.name));
  });
  for (const [material, word] of looks) {
    if (!word) continue;
    if (!LOOK_FRAGMENTS[word]) {
      console.warn(`unknown look ${word}: ${material.name || 'this part'} is drawn as it is`);
      continue;
    }
    if (!material.isMeshStandardMaterial) {
      console.warn(`look ${word} needs a lit material: ${material.name || 'this part'} is drawn as it is`);
      continue;
    }
    lookMaterial(material, word);
    describeSurface(material, { look: word });
  }
}

const CARD_LOOKS = new Set(['foliage', 'blossom', 'crystal']);

export function lookMaterial(material, look) {
  SETTINGS[look](material);
  patchMaterial(material, 'look', (shader) => {
    Object.assign(shader.uniforms, skyUniforms());
    shader.fragmentShader = patched(shader.fragmentShader,
      after('common', `${SKY_GLSL} const bool lookLeaf = ${material.alphaTest > 0};`),
      after('emissivemap_fragment', LOOK_FRAGMENTS[look])) + SKY_END;
    if (SUNLIT[look]) shader.fragmentShader = patched(shader.fragmentShader, after('shadowmap_pars_fragment', SUN_THROUGH), after('lights_fragment_end', SUNLIT[look]));
    if (look === 'crystal') shader.fragmentShader = patched(shader.fragmentShader, after('common', '\nfloat lookGlint;'), forEachLight('lookDirect', GLINT));
    if (CARD_LOOKS.has(look) && material.alphaTest > 0) {
      shader.fragmentShader = patched(shader.fragmentShader,
        ['#include <normal_fragment_begin>', 'vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;'],
        after('map_fragment', FAR_LEAVES));
    }
  }, `look|${look}|${material.alphaTest > 0}`);
  material.needsUpdate = true;
}
