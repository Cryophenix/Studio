const head = `
  uniform float fx_vignette_strength, fx_vignette_reach;
`;

const body = `
  vec2 fx_vignette_off = vUv - 0.5;
  float fx_vignette_edge = smoothstep(fx_vignette_reach, 0.75, length(fx_vignette_off));
  c *= 1.0 - fx_vignette_strength * fx_vignette_edge;
`;

export default {
  create(_renderer, params) {
    const uniforms = { fx_vignette_strength: { value: 0 }, fx_vignette_reach: { value: 0.4 } };
    function apply(p) {
      uniforms.fx_vignette_strength.value = p.strength;
      uniforms.fx_vignette_reach.value = p.reach;
    }
    apply(params);
    return { uniforms, glsl: { head, body }, setSize() {}, update: apply, dispose() {} };
  },
};
