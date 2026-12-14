/**
 * Vendored from LinearAbiltyCastingThreeJS (MIT, Copyright (c) 2026
 * mohamedachrefelouafi) — core/FrameUniforms.js.
 * Unmodified.
 * See ATTRIBUTION.md.
 */
import { Vector2, Vector3 } from 'three';

export const frame = {
  uTime: { value: 0 },
  uDelta: { value: 0 },
  uResolution: { value: new Vector2(1, 1) },
  uSceneDepth: { value: null },
  uCameraNear: { value: 0.1 },
  uCameraFar: { value: 400 },
  uEnvMap: { value: null },
  uLightDir: { value: new Vector3(0.45, 0.78, 0.44).normalize() },
  uShaderIntensity: { value: 1 },
  uGlobalGlow: { value: 1 }
};

export function sharedUniforms(extra = {}) {
  return {
    uTime: frame.uTime,
    uResolution: frame.uResolution,
    uSceneDepth: frame.uSceneDepth,
    uCameraNear: frame.uCameraNear,
    uCameraFar: frame.uCameraFar,
    uLightDir: frame.uLightDir,
    uShaderIntensity: frame.uShaderIntensity,
    uGlobalGlow: frame.uGlobalGlow,
    ...extra
  };
}
