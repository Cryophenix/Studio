import * as THREE from 'three';
import { SUN_DIRECTION } from '../sunlight.js';
import { makeNoise, noiseTexture } from '../../render/kit.js';

const vertexShader = `
  varying vec3 vWorld;
  void main() {
    vec4 world = modelMatrix * vec4(position, 1.0);
    vWorld = world.xyz;
    gl_Position = projectionMatrix * viewMatrix * world;
  }`;

const fragmentShader = `
  uniform sampler2D noise;
  uniform float top, thickness, size, brightness, steps, stride;
  uniform vec3 sunDirection, litColour, shadeColour, horizonColour;
  uniform vec2 offset;
  varying vec3 vWorld;

  float billow(vec2 p, float lod, int octaves) {
    float h = 0.0, a = 0.5;
    mat2 turn = mat2(0.8, 0.6, -0.6, 0.8);
    for (int i = 0; i < 6; i++) {
      float fadeOut = clamp(5.0 - lod - float(i), 0.0, 1.0);
      if (i >= octaves || fadeOut <= 0.0) break;
      float n = textureLod(noise, p, lod + float(i)).r * 2.0 - 1.0;
      h += a * fadeOut * (1.0 - n * n * 2.2);
      p = turn * p * 2.07 + 0.31;
      a *= 0.38;
    }
    float norm = 0.5 * (1.0 - pow(0.38, float(octaves))) / 0.62;
    return clamp(h / norm * 0.5 + 0.5, 0.0, 1.0);
  }

  float surface(vec2 xz, float lod, int octaves) {
    float b = billow(xz / size + offset, lod, octaves);
    float tall = 0.45 + 0.75 * textureLod(noise, xz / (size * 9.0) + offset * 0.3, max(lod - 3.0, 0.0)).g;
    b = clamp(b * tall, 0.0, 1.0);
    return top - thickness * (1.0 - b * b * (3.0 - 2.0 * b));
  }

  void main() {
    vec3 ray = normalize(vWorld - cameraPosition);
    float footprint = length(fwidth(vWorld.xz)) / size * 256.0;
    float lod = max(log2(max(footprint, 1e-4)), 0.0);
    float span = min(thickness / max(-ray.y, 0.03), 4000.0);
    int count = int(clamp(ceil(span * length(ray.xz) / (size * stride)) + 3.0, 4.0, steps));
    float stepLength = span / float(count);
    vec3 p = vWorld;
    float t = 0.0, previous = 0.0;
    bool hit = false;
    for (int i = 0; i < 64; i++) {
      if (i >= count) break;
      p = vWorld + ray * t;
      if (p.y <= surface(p.xz, lod, 2)) { hit = true; break; }
      previous = t;
      t += stepLength;
    }
    if (hit) {
      float lo = previous, hi = t;
      for (int k = 0; k < 8; k++) {
        if (k >= 4 && hi - lo < size * 0.001) break;
        float mid = 0.5 * (lo + hi);
        vec3 q = vWorld + ray * mid;
        if (q.y <= surface(q.xz, lod, 3)) hi = mid; else lo = mid;
      }
      p = vWorld + ray * hi;
    }
    float e = size * 0.05 * exp2(lod);
    float h = surface(p.xz, lod, 4);
    float hx = surface(p.xz + vec2(e, 0.0), lod, 4);
    float hz = surface(p.xz + vec2(0.0, e), lod, 4);
    vec3 normal = normalize(vec3(h - hx, e, h - hz));
    float depthIn = clamp((h - (top - thickness)) / thickness, 0.0, 1.0);
    float diffuse = clamp(dot(normal, sunDirection) * 0.65 + 0.35, 0.0, 1.0);
    float towardSunLight = clamp((surface(p.xz + sunDirection.xz * size * 0.05, lod, 3) - h) / thickness, 0.0, 1.0);
    float light = pow(diffuse, 1.6) * mix(0.15, 1.0, depthIn * depthIn) * (1.0 - 0.7 * towardSunLight);
    vec3 colour = mix(shadeColour, litColour, light);
    colour += litColour * pow(1.0 - clamp(normal.y, 0.0, 1.0), 2.0) * 0.25 * depthIn;
    colour = mix(colour, mix(shadeColour, litColour, 0.55), pow(1.0 - depthIn, 2.0) * 0.55);
    float forward = pow(max(dot(ray, sunDirection), 0.0), 6.0);
    colour += litColour * forward * 0.2;
    colour *= brightness;
    float distanceToEye = length(p - cameraPosition);
    float haze = 1.0 - exp(-distanceToEye / 5200.0);
    float rim = smoothstep(5200.0, 7400.0, length(vWorld.xz - cameraPosition.xz));
    colour = mix(colour, horizonColour * brightness, clamp(max(haze * 0.85, rim), 0.0, 1.0));
    gl_FragColor = vec4(colour, 1.0);
  }`;

export default {
  load: (params) => makeNoise(params.seed),
  attach({ frame }, params) {
    let seed = params.seed;
    let noise = noiseTexture(seed);
    const material = new THREE.ShaderMaterial({
      fog: false,
      uniforms: {
        noise: { value: noise },
        top: { value: 0 }, thickness: { value: 0 }, size: { value: 1 }, brightness: { value: 1 }, steps: { value: 16 }, stride: { value: 0.02 },
        sunDirection: { value: new THREE.Vector3() },
        litColour: { value: new THREE.Color() }, shadeColour: { value: new THREE.Color() }, horizonColour: { value: new THREE.Color() },
        offset: { value: new THREE.Vector2() },
      },
      vertexShader,
      fragmentShader,
    });
    const disc = new THREE.Mesh(new THREE.CircleGeometry(7500, 96).rotateX(-Math.PI / 2), material);
    disc.name = 'fx-cloud-sea';
    disc.frustumCulled = false;
    const sky = frame.plug('sky', { objects: [{ object: disc, layer: 'clouds', height: () => material.uniforms.top.value }] });
    function apply(p) {
      const u = material.uniforms;
      if (p.seed !== seed) { noise.dispose(); seed = p.seed; noise = noiseTexture(seed); u.noise.value = noise; }
      u.top.value = p.height;
      u.thickness.value = p.thickness;
      u.size.value = p.size;
      u.brightness.value = p.brightness;
      u.steps.value = p.steps;
      u.stride.value = p.stride;
      u.sunDirection.value.copy(SUN_DIRECTION);
      u.litColour.value.set(p.litColour);
      u.shadeColour.value.set(p.shadeColour);
      u.horizonColour.value.set(p.horizon);
      u.offset.value.set(p.seed * 0.173, p.seed * 0.291);
    }
    apply(params);
    return {
      update: apply,
      detach() {
        sky.unplug();
        disc.geometry.dispose();
        material.dispose();
        noise.dispose();
      },
    };
  },
};
