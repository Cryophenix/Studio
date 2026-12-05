import * as THREE from 'three';
import { SKY_DEPTH, screenPass } from '../framechain.js';

const SKY = 60000;

const depthShader = `
  #include <packing>
  ${SKY_DEPTH}
  uniform sampler2D tDepth;
  uniform vec2 clip;
  uniform float stride;
  void main() {
    ivec2 at = min(ivec2(gl_FragCoord.xy * stride), textureSize(tDepth, 0) - 1);
    float d = texelFetch(tDepth, at, 0).r;
    gl_FragColor = vec4(fx_isSky(d) ?${SKY.toFixed(1)} : -perspectiveDepthToViewZ(d, clip.x, clip.y), 0.0, 0.0, 1.0);
  }`;

const viewAt = `
  uniform sampler2D tZ;
  uniform vec2 texel, unproject;
  vec3 viewAt(vec2 uv) {
    uv = (floor(uv / texel) + 0.5) * texel;
    float z = textureLod(tZ, uv, 0.0).r;
    return vec3((uv * 2.0 - 1.0) * unproject * z, -z);
  }
`;

const occlusionShader = `
  ${viewAt}
  uniform float radius, wideRadius, projectionScale, maxDistance;
  uniform int samples;
  varying vec2 vUv;

  float gather(vec3 p, vec3 n, float reach, float spin) {
    float pixels = clamp(reach * projectionScale / -p.z, 1.5, 300.0);
    float sum = 0.0;
    float reach2 = reach * reach;
    for (int i = 0; i < 32; i++) {
      if (i >= samples) break;
      float a = (float(i) + 0.5) / float(samples);
      float angle = a * 43.98 + spin;
      vec3 q = viewAt(vUv + vec2(cos(angle), sin(angle)) * a * pixels * texel);
      vec3 v = q - p;
      float vv = dot(v, v);
      float falloff = max(0.0, 1.0 - vv / reach2);
      sum += max(0.0, dot(v, n) * inversesqrt(vv + 1e-4) - 0.08) * falloff;
    }
    return clamp(1.0 - sum / float(samples) * 2.2, 0.0, 1.0);
  }

  void main() {
    vec3 p = viewAt(vUv);
    if (-p.z > min(maxDistance, ${(SKY - 1).toFixed(1)})) { gl_FragColor = vec4(1.0); return; }
    vec3 l = viewAt(vUv - vec2(texel.x, 0.0)), r = viewAt(vUv + vec2(texel.x, 0.0));
    vec3 b = viewAt(vUv - vec2(0.0, texel.y)), t = viewAt(vUv + vec2(0.0, texel.y));
    vec3 dx = abs(r.z - p.z) < abs(p.z - l.z) ? r - p : p - l;
    vec3 dy = abs(t.z - p.z) < abs(p.z - b.z) ? t - p : p - b;
    vec3 n = cross(dx, dy);
    float nl = length(n);
    if (!(nl > 1e-8)) { gl_FragColor = vec4(1.0); return; }
    n /= nl;
    float spin = 6.2831 * fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
    gl_FragColor = vec4(gather(p, n, radius, spin), gather(p, n, wideRadius, spin + 1.3), 0.0, 1.0);
  }`;

const blurShader = `
  uniform sampler2D tZ, tAo;
  uniform vec2 direction;
  varying vec2 vUv;
  void main() {
    float centre = textureLod(tZ, vUv, 0.0).r;
    vec2 sum = vec2(0.0);
    float total = 0.0;
    for (int i = -2; i <= 2; i++) {
      vec2 uv = vUv + direction * float(i);
      float w = exp(-float(4 * i * i) / 18.0) * max(0.0, 1.0 - abs(textureLod(tZ, uv, 0.0).r - centre) / (centre * 0.04 + 0.05));
      sum += textureLod(tAo, uv, 0.0).rg * w;
      total += w;
    }
    gl_FragColor = vec4(sum / max(total, 1e-4), 0.0, 1.0);
  }`;

const head = `
  uniform sampler2D ao_occlusion, ao_depth;
  uniform vec2 ao_size;
  uniform vec3 ao_tint;
  uniform float ao_strength, ao_wideStrength, ao_litProtect;
  vec2 ao_at(vec2 uv, float z) {
    vec2 pixel = uv * ao_size - 0.5, base = floor(pixel), f = pixel - base;
    vec2 sum = vec2(0.0);
    float total = 0.0;
    for (int i = 0; i < 4; i++) {
      vec2 o = vec2(float(i & 1), float(i >> 1));
      vec2 at = (base + o + 0.5) / ao_size;
      vec2 near = mix(1.0 - f, f, o);
      float w = near.x * near.y * exp(-abs(textureLod(ao_depth, at, 0.0).r - z) / (z * 0.02 + 0.03)) + 1e-6;
      sum += textureLod(ao_occlusion, at, 0.0).rg * w;
      total += w;
    }
    return sum / total;
  }
`;

const body = `
  if (!fx_sky) {
    vec2 ao = ao_at(vUv, -fx_viewZ);
    float darkness = clamp(1.0 - (1.0 - (1.0 - ao.r) * ao_strength) * (1.0 - (1.0 - ao.g) * ao_wideStrength), 0.0, 1.0);
    darkness *= 1.0 - smoothstep(0.35, 1.2, dot(c, vec3(0.2126, 0.7152, 0.0722))) * ao_litProtect;
    c *= mix(vec3(1.0), ao_tint, darkness);
  }
`;

const target = (format, type) => new THREE.WebGLRenderTarget(1, 1, { format, type, depthBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, generateMipmaps: false });

export default {
  create(_renderer, params) {
    let current = { ...params };
    const depth = screenPass(depthShader, { tDepth: { value: null }, clip: { value: new THREE.Vector2() }, stride: { value: 2 } });
    const occlusion = screenPass(occlusionShader, {
      tZ: { value: null }, texel: { value: new THREE.Vector2() }, unproject: { value: new THREE.Vector2() },
      radius: { value: 1 }, wideRadius: { value: 4 }, projectionScale: { value: 1 }, maxDistance: { value: 400 }, samples: { value: 16 },
    });
    const blur = screenPass(blurShader, { tZ: { value: null }, tAo: { value: null }, direction: { value: new THREE.Vector2() } });
    const z = target(THREE.RedFormat, THREE.HalfFloatType);
    const ao = [target(THREE.RGFormat, THREE.UnsignedByteType), target(THREE.RGFormat, THREE.UnsignedByteType)];
    const uniforms = {
      ao_occlusion: { value: ao[0].texture }, ao_depth: { value: z.texture }, ao_size: { value: new THREE.Vector2(1, 1) },
      ao_tint: { value: new THREE.Color() }, ao_strength: { value: 1 }, ao_wideStrength: { value: 1 }, ao_litProtect: { value: 0 },
    };
    let width = 1, height = 1;
    function resize() {
      const w = Math.max(1, Math.round(width * current.resolution)), h = Math.max(1, Math.round(height * current.resolution));
      for (const t of [z, ...ao]) t.setSize(w, h);
      occlusion.uniforms.texel.value.set(1 / w, 1 / h);
      depth.uniforms.stride.value = width / w;
      uniforms.ao_size.value.set(w, h);
    }
    function apply(p) {
      current = { ...p };
      occlusion.uniforms.radius.value = p.radius;
      occlusion.uniforms.wideRadius.value = p.wideRadius;
      occlusion.uniforms.samples.value = Math.round(p.samples);
      occlusion.uniforms.maxDistance.value = p.maxDistance;
      uniforms.ao_tint.value.set(p.tint);
      uniforms.ao_strength.value = p.strength;
      uniforms.ao_wideStrength.value = p.wideStrength;
      uniforms.ao_litProtect.value = p.litProtect;
      resize();
    }
    apply(params);
    return {
      uniforms,
      glsl: { head, body },
      prepare(frame) {
        const { camera } = frame;
        depth.uniforms.tDepth.value = frame.depth;
        depth.uniforms.clip.value.set(camera.near, camera.far);
        depth.draw(frame, z);
        occlusion.uniforms.tZ.value = z.texture;
        occlusion.uniforms.unproject.value.set(1 / camera.projectionMatrix.elements[0], 1 / camera.projectionMatrix.elements[5]);
        occlusion.uniforms.projectionScale.value = camera.projectionMatrix.elements[5] * 0.5 * z.height;
        occlusion.draw(frame, ao[0]);
        blur.uniforms.tZ.value = z.texture;
        blur.uniforms.tAo.value = ao[0].texture;
        blur.uniforms.direction.value.set(1 / z.width, 0);
        blur.draw(frame, ao[1]);
        blur.uniforms.tAo.value = ao[1].texture;
        blur.uniforms.direction.value.set(0, 1 / z.height);
        blur.draw(frame, ao[0]);
      },
      setSize(w, h) { width = w; height = h; resize(); },
      update: apply,
      dispose() { for (const p of [depth, occlusion, blur]) p.dispose(); for (const t of [z, ...ao]) t.dispose(); },
    };
  },
};
