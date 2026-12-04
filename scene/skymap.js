import { Color, Vector3 } from 'three';
import { SUN_DIRECTION } from './sunlight.js';

const BELOW = -0.03;
export const LOWEST = Math.asin(BELOW);
export const RISE = Math.PI / 2 - LOWEST;

export const SKY_MAP = {
  skyMapTexture: { value: null },
  skyMapOn: { value: 0 },
  skyMapHaze: { value: new Color() },
  skyMapBelow: { value: new Color() },
  skyMapSunDirection: { value: new Vector3().copy(SUN_DIRECTION) },
  skyMapSun: { value: new Color(1, 0.94, 0.86).multiplyScalar(60) },
  skyMapSunSize: { value: 0.0122 },
};

const n = (x) => x.toFixed(7);

export const SKY_MAP_GLSL = `
uniform sampler2D skyMapTexture;
uniform float skyMapOn;
uniform vec3 skyMapHaze;
uniform vec3 skyMapBelow;
uniform vec3 skyMapSunDirection;
uniform vec3 skyMapSun;
uniform float skyMapSunSize;
vec3 skyMapSunDisc(vec3 d) {
  float toward = dot(d, skyMapSunDirection);
  float edge = cos(skyMapSunSize);
  float disc = smoothstep(edge - (1.0 - edge) * 0.6, edge, toward);
  float aureole = pow(max(toward, 0.0), 900.0) * 0.06;
  return skyMapSun * (disc + aureole);
}
vec3 skyMapped(vec3 direction, vec3 unmapped) {
  vec3 d = normalize(direction);
  vec3 c = unmapped;
  if (skyMapOn < 0.5) c = unmapped;
  else if (d.y < ${n(BELOW)}) c = mix(skyMapHaze, skyMapBelow, smoothstep(-0.02, -0.25, d.y));
  else c = textureLod(skyMapTexture, vec2(atan(d.x, -d.z) / 6.2831853 + 0.5, sqrt((asin(min(d.y, 1.0)) - ${n(LOWEST)}) / ${n(RISE)})), 0.0).rgb;
  return c + skyMapSunDisc(d);
}`;
