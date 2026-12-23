import { DepthFormat, DepthTexture, GreaterEqualCompare, LessEqualCompare, Light, LightShadow, LinearFilter, Object3D, OrthographicCamera, RedFormat, ShaderChunk, UnsignedIntType, Vector4, WebGLRenderTarget } from 'three';
import { patched } from './kit.js';

const FADE_FROM = 0.7;

const SUN_SHADOW = /* glsl */ `
#if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0
uniform mat4 directionalShadowMatrix[NUM_DIR_LIGHT_SHADOWS];
float sunShadow(vec4 farAt, vec3 toSun, float ahead) {
  float share = 0.0;
  #if NUM_SUN_LIGHT_SHADOWS > 0
  share = 1.0 - smoothstep(${FADE_FROM.toFixed(2)} * sunShadowCascade[0].w, sunShadowCascade[0].w, distance(vSunShadowWorldPosition.xyz, sunShadowCascade[0].xyz));
  #endif
  float shadow = 0.0;
  if (share < 1.0) {
    DirectionalLightShadow far = directionalLightShadows[0];
    if (ahead > 0.0) farAt += directionalShadowMatrix[0] * vec4(toSun * (ahead + 2.0 * far.shadowNormalBias), 0.0);
    shadow = getShadow(directionalShadowMap[0], far.shadowMapSize, far.shadowIntensity, far.shadowBias, far.shadowRadius, farAt);
  }
  #if NUM_SUN_LIGHT_SHADOWS > 0
  if (share > 0.0) {
    SunLightShadow near = sunLightShadows[0];
    vec3 from = vSunShadowWorldPosition.xyz + vSunShadowWorldNormal * near.shadowNormalBias;
    if (ahead > 0.0) from += toSun * (ahead + 2.0 * near.shadowNormalBias);
    shadow = mix(shadow, getShadow(sunShadowMap[0], near.shadowMapSize, near.shadowIntensity, near.shadowBias, near.shadowRadius, sunShadowMatrix[0] * vec4(from, 1.0)), share);
  }
  #endif
  return shadow;
}
#endif
`;

const ONE_MAP = ['#define SUN_LIGHT_CASCADES 2', '#define SUN_LIGHT_CASCADES 1'];
const NOT_A_LIGHT = ['#if ( NUM_SUN_LIGHTS > 0 ) && defined( RE_Direct )', '#if 0'];
const NOT_A_MASK = ['#if NUM_SUN_LIGHT_SHADOWS > 0', '#if 0'];
const shadowOf = (shadow) => `getShadow( directionalShadowMap[ i ], ${shadow}.shadowMapSize, ${shadow}.shadowIntensity, ${shadow}.shadowBias, ${shadow}.shadowRadius, vDirectionalShadowCoord[ i ] )`;
const bothMaps = (shadow) => [shadowOf(shadow), `( UNROLLED_LOOP_INDEX == 0 ? sunShadow( vDirectionalShadowCoord[ 0 ], vec3( 0.0 ), 0.0 ) : ${shadowOf(shadow)} )`];

if (!ShaderChunk.shadowmap_pars_fragment.includes(SUN_SHADOW)) {
  ShaderChunk.shadowmap_pars_fragment = patched(ShaderChunk.shadowmap_pars_fragment, ONE_MAP) + SUN_SHADOW;
  ShaderChunk.lights_fragment_begin = patched(ShaderChunk.lights_fragment_begin, NOT_A_LIGHT, bothMaps('directionalLightShadow'));
  ShaderChunk.shadowmask_pars_fragment = patched(ShaderChunk.shadowmask_pars_fragment, NOT_A_MASK, bothMaps('directionalLight'));
}

class NearShadow extends LightShadow {
  constructor() {
    super(new OrthographicCamera());
    this._cascadeData = [new Vector4()];
  }

  getMatrix() {
    return this.matrix;
  }
}

export class NearSun extends Light {
  constructor() {
    super(0x000000, 0);
    this.isSunLight = true;
    this.type = 'SunLight';
    this.target = new Object3D();
    this.shadow = new NearShadow();
  }

  reachFrom(eye, reach) {
    this.shadow._cascadeData[0].set(eye.x, eye.y, eye.z, reach);
  }

  dispose() {
    super.dispose();
    this.shadow.dispose();
  }
}

export function sizeShadow(light, size, reversed) {
  const { shadow } = light;
  if (shadow.map && shadow.mapSize.x === size) return false;
  shadow.map?.dispose();
  shadow.mapSize.set(size, size);
  const depthTexture = new DepthTexture(size, size, UnsignedIntType);
  Object.assign(depthTexture, { name: `${light.name}.shadowMap`, format: DepthFormat, compareFunction: reversed ? GreaterEqualCompare : LessEqualCompare, minFilter: LinearFilter, magFilter: LinearFilter });
  shadow.map = new WebGLRenderTarget(size, size, { format: RedFormat, depthTexture });
  shadow.camera._reversedDepth = reversed;
  return true;
}
