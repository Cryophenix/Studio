const head = `
  uniform float sharpen_amount, sharpen_radius, sharpen_limit;
`;

const body = `
  float o = sharpen_radius;
  vec3 ring = fx_tap(vec2(o, 0.0)) + fx_tap(vec2(-o, 0.0)) + fx_tap(vec2(0.0, o)) + fx_tap(vec2(0.0, -o));
  vec3 corners = fx_tap(vec2(o, o)) + fx_tap(vec2(-o, -o)) + fx_tap(vec2(o, -o)) + fx_tap(vec2(-o, o));
  vec3 blurred = (c * 4.0 + ring * 2.0 + corners) / 16.0;
  c = clamp(c + clamp(c - blurred, -sharpen_limit, sharpen_limit) * sharpen_amount * 2.0, 0.0, 1.0);
`;

export default {
  create(_renderer, params) {
    const uniforms = { sharpen_amount: { value: 0 }, sharpen_radius: { value: 1 }, sharpen_limit: { value: 0.1 } };
    function apply(p) {
      uniforms.sharpen_amount.value = p.amount;
      uniforms.sharpen_radius.value = p.radius;
      uniforms.sharpen_limit.value = p.limit;
    }
    apply(params);
    return { uniforms, glsl: { head, body }, taps: true, setSize() {}, update: apply, dispose() {} };
  },
};
