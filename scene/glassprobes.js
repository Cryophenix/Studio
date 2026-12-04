import { CubeTexture, DataTexture, Vector2, Vector4 } from 'three';

const black = () => new DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
const NONE = Object.assign(new CubeTexture(Array.from({ length: 6 }, black)), { needsUpdate: true });

export const GLASS_PROBES = {
  glassProbeA: { value: NONE },
  glassProbeB: { value: NONE },
  glassProbeAtA: { value: new Vector4(0, 0, 0, 1) },
  glassProbeAtB: { value: new Vector4(0, 0, 0, 1) },
  glassProbeOn: { value: new Vector2(0, 0) },
};

export function showProbes([a, b]) {
  const set = (probe, cube, at, k) => {
    GLASS_PROBES[cube].value = probe?.target?.texture ?? NONE;
    if (probe) GLASS_PROBES[at].value.set(probe.at.x, probe.at.y, probe.at.z, probe.radius);
    GLASS_PROBES.glassProbeOn.value.setComponent(k, probe?.target ? 1 : 0);
  };
  set(a, 'glassProbeA', 'glassProbeAtA', 0);
  set(b, 'glassProbeB', 'glassProbeAtB', 1);
}

export const hideProbes = () => showProbes([]);
