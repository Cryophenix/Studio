import * as THREE from 'three';
import { SUN_DIRECTION } from '../sunlight.js';
import { makeNoise, noiseTexture } from '../../render/kit.js';
import { LOWEST, RISE, SKY_MAP, SKY_MAP_GLSL } from '../skymap.js';

const ROWS = 1024;

const skyShader = `
  uniform sampler2D noise;
  uniform vec3 zenith, horizon, sunDirection, sunColour;
  uniform int octaves;
  uniform float brightness, sunGlow, cirrus, cumulus, horizonClouds, peaks, scale, wind, offset;

  float fbm(vec2 p, vec4 channel) {
    float sum = 0.0, amplitude = 0.5;
    mat2 turn = mat2(0.8, 0.6, -0.6, 0.8);
    for (int i = 0; i < 5; i++) {
      if (i >= octaves) break;
      sum += amplitude * dot(texture2D(noise, p).rgba, channel);
      p = turn * p * 2.03 + 0.17;
      amplitude *= 0.5;
    }
    return sum / 0.97;
  }

  float band(vec2 p, int channel) {
    float sum = 0.0, amplitude = 0.5;
    for (int i = 0; i < 5; i++) {
      if (i >= octaves) break;
      vec4 t = texture2D(noise, p);
      sum += amplitude * (channel == 0 ? t.r : channel == 1 ? t.g : channel == 2 ? t.b : t.a);
      p = p * 2.0 + vec2(0.37, 0.61);
      amplitude *= 0.5;
    }
    return sum / 0.97;
  }

  vec3 skyColour(vec3 d) {
    float up = max(d.y, 0.0);
    float sunCos = max(dot(d, sunDirection), 0.0);
    vec3 sky = mix(horizon, zenith, pow(up, 0.45));
    sky += mix(horizon, vec3(1.0), 0.5) * sunGlow * (pow(sunCos, 6.0) * 0.35 + pow(sunCos, 48.0) * 0.5);
    sky *= brightness;
    vec3 colour = sky;
    vec3 hazeColour = horizon * brightness * 1.05;
    vec3 belowSky = mix(hazeColour, vec3(0.74, 0.8, 0.9) * brightness, smoothstep(-0.02, -0.25, d.y));
    {
      vec2 plane = d.xz / (max(d.y, 0.0) + 0.035) * 0.06 * scale + offset;
      float cw = cos(radians(wind)), sw = sin(radians(wind));
      vec2 streak = mat2(cw, sw, -sw, cw) * plane;
      float wisps = fbm(streak * vec2(0.4, 3.0), vec4(1, 0, 0, 0));
      float wispMask = smoothstep(0.5, 0.8, wisps) * smoothstep(0.4, 0.7, fbm(plane * 0.45, vec4(0, 1, 0, 0)));
      float fine = fbm(streak * vec2(1.0, 8.0) + 3.1, vec4(0, 0, 1, 0));
      wispMask *= 0.4 + 0.9 * smoothstep(0.3, 0.7, fine);
      vec3 wispColour = mix(vec3(0.95, 0.97, 1.0), vec3(1.0, 0.95, 0.85), pow(sunCos, 3.0)) * brightness * 1.2;
      float fade = smoothstep(-0.01, 0.08, d.y);
      colour = mix(colour, wispColour, clamp(wispMask, 0.0, 1.0) * cirrus * 0.8 * fade * smoothstep(0.02, 0.15, up));

      float horizonBand = exp(-up * 4.0) * horizonClouds;
      float detail = fbm(plane * 3.7 + 1.9, vec4(0, 0, 1, 0)) - 0.5;
      float heap = fbm(plane * 0.9 + 7.3, vec4(0, 0, 0, 1)) + horizonBand * 0.3 + detail * 0.14;
      float threshold = 0.7 - cumulus * 0.1;
      float heapMask = smoothstep(threshold - 0.02, threshold + 0.1, heap) * clamp(cumulus + horizonBand, 0.0, 1.0);
      vec2 toSun = normalize(sunDirection.xz + 1e-4) * 0.025;
      float heapToward = fbm(plane * 0.9 + 7.3 + toSun, vec4(0, 0, 0, 1)) + horizonBand * 0.3 + (fbm(plane * 3.7 + 1.9 + toSun, vec4(0, 0, 1, 0)) - 0.5) * 0.14;
      float heapAbove = fbm(plane * 0.9 + 7.3 - normalize(plane - offset + 1e-4) * 0.03, vec4(0, 0, 0, 1)) + horizonBand * 0.3 + detail * 0.14;
      float lit = clamp(0.55 + (heap - heapToward) * 8.0 + (heap - heapAbove) * 6.0 * horizonBand + detail * 1.4 - smoothstep(threshold + 0.05, threshold + 0.3, heap) * 0.35, 0.0, 1.0);
      vec3 cloudLit = mix(vec3(1.0, 0.98, 0.94), vec3(1.0, 0.93, 0.82), pow(sunCos, 4.0)) * brightness * 1.3;
      vec3 cloudShade = mix(zenith, vec3(0.78, 0.82, 0.9), 0.65) * brightness * 1.0;
      colour = mix(colour, mix(cloudShade, cloudLit, lit), heapMask * fade);

      float around = atan(d.x, -d.z) / 6.2831853 + 0.5;
      float sunAround = atan(sunDirection.x, -sunDirection.z) / 6.2831853 + 0.5;
      float sunSide = sin((around - sunAround) * 6.2831853);
      float range = smoothstep(0.42, 0.62, band(vec2(around * 2.0, 0.3 + offset), 1));
      float ridge = 1.0 - abs(band(vec2(around * 7.0, 0.7 + offset), 2) * 2.0 - 1.0);
      float peakTop = peaks * range * (0.01 + 0.05 * pow(ridge, 2.0));
      float peakMask = smoothstep(0.0, 0.002, peakTop - up);
      float slope = band(vec2(around * 7.0 + 0.004, 0.7 + offset), 2) - band(vec2(around * 7.0 - 0.004, 0.7 + offset), 2);
      float rock = smoothstep(0.55, 0.75, band(vec2(around * 64.0, up * 40.0 + offset), 3));
      vec3 peakLit = vec3(1.0, 0.97, 0.92) * brightness * 1.15;
      vec3 peakShade = mix(zenith, horizon, 0.55) * brightness * 0.95;
      vec3 peakColour = mix(peakShade, peakLit, clamp(0.5 + slope * sunSide * 40.0, 0.0, 1.0));
      peakColour = mix(peakColour, peakShade * 0.8, rock * 0.5);
      peakColour = mix(peakColour, hazeColour, 0.35 + 0.4 * (1.0 - up / max(peakTop, 1e-3)));
      colour = mix(colour, peakColour, peakMask);

      float top = horizonClouds * (0.02 + 0.16 * pow(band(vec2(around * 5.0, 0.5 + offset), 0), 2.5));
      top += horizonClouds * 0.035 * (band(vec2(around * 22.0, 0.2 + offset), 3) - 0.5);
      top = max(top, 0.0);
      float bankMask = smoothstep(0.0, 0.012, top - up) * smoothstep(0.35, 0.6, band(vec2(around * 3.0, 0.9 + offset), 1) + 0.25);
      float depthIn = clamp((top - up) / max(top, 1e-3), 0.0, 1.0);
      float billows = band(vec2(around * 40.0, up * 40.0 + offset), 0);
      float bankLight = clamp(1.0 - depthIn * 1.1 + (billows - 0.5) * 0.9 + sunSide * 0.15, 0.0, 1.0);
      vec3 bankColour = mix(cloudShade, cloudLit, bankLight);
      bankColour = mix(bankColour, hazeColour, exp(-up * 45.0) * 0.6);
      colour = mix(colour, bankColour, bankMask * smoothstep(-0.02, 0.0, d.y));
      colour = mix(colour, hazeColour, exp(-up * 60.0) * 0.5);
    }
    return d.y > -0.02 ? colour : belowSky;
  }

  varying vec2 vUv;
  void main() {
    float e = ${LOWEST.toFixed(7)} + ${RISE.toFixed(7)} * vUv.y * vUv.y;
    float a = (vUv.x - 0.5) * 6.2831853;
    gl_FragColor = vec4(skyColour(vec3(sin(a) * cos(e), sin(e), -cos(a) * cos(e))), 1.0);
  }`;

const domeShader = `${SKY_MAP_GLSL}
  varying vec3 vDirection;
  void main() {
    gl_FragColor = vec4(skyMapped(vDirection, vec3(0.0)), 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

const PARAMS = ['brightness', 'sunGlow', 'cirrus', 'cumulus', 'horizonClouds', 'peaks', 'scale', 'wind'];

export default {
  load: (params) => makeNoise(params.seed),
  attach({ frame }, params) {
    let noise = noiseTexture(params.seed);
    let seed = params.seed;
    const bake = new THREE.ShaderMaterial({
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
      uniforms: {
        noise: { value: noise },
        zenith: { value: new THREE.Color() },
        horizon: { value: new THREE.Color() },
        sunDirection: { value: SUN_DIRECTION.clone() },
        sunColour: { value: new THREE.Color(1, 0.9, 0.75) },
        octaves: { value: 5 }, offset: { value: 0 },
        ...Object.fromEntries(PARAMS.map((name) => [name, { value: 1 }])),
      },
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: skyShader,
    });
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), bake);
    quad.frustumCulled = false;
    const bakeScene = new THREE.Scene().add(quad);
    const bakeCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    const map = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false, wrapS: THREE.RepeatWrapping, wrapT: THREE.ClampToEdgeWrapping, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false });
    const material = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      depthTest: true,
      fog: false,
      uniforms: SKY_MAP,
      vertexShader: `
        varying vec3 vDirection;
        void main() {
          vDirection = position;
          vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          #ifdef USE_REVERSED_DEPTH_BUFFER
          gl_Position = vec4(p.xy, 0.0, p.w);
          #else
          gl_Position = p.xyww;
          #endif
        }`,
      fragmentShader: domeShader,
    });
    const dome = new THREE.Mesh(new THREE.SphereGeometry(100, 64, 32), material);
    dome.name = 'fx-sky-clouds';
    dome.frustumCulled = false;
    const sky = frame.plug('sky', { objects: [{ object: dome, layer: 'dome' }], offscreen: [{ scene: bakeScene, camera: bakeCamera, target: map }] });
    function apply(p) {
      const u = bake.uniforms;
      if (p.seed !== seed) { noise.dispose(); noise = noiseTexture(p.seed); seed = p.seed; u.noise.value = noise; }
      u.zenith.value.set(p.zenith);
      u.horizon.value.set(p.horizon);
      for (const name of PARAMS) u[name].value = p[name];
      u.offset.value = p.seed * 0.137;
      u.octaves.value = Math.round(p.octaves);
      const width = Math.round(p.mapWidth);
      if (map.width !== width) map.setSize(width, ROWS);
      SKY_MAP.skyMapTexture.value = map.texture;
      SKY_MAP.skyMapOn.value = 1;
      SKY_MAP.skyMapHaze.value.set(p.horizon).multiplyScalar(p.brightness * 1.05);
      SKY_MAP.skyMapBelow.value.setRGB(0.74, 0.8, 0.9, THREE.LinearSRGBColorSpace).multiplyScalar(p.brightness);
      SKY_MAP.skyMapSun.value.set(p.sunColour).multiplyScalar(p.sunDisc);
      SKY_MAP.skyMapSunSize.value = THREE.MathUtils.degToRad(p.sunSize);
      sky.redraw();
    }
    apply(params);
    return {
      update: apply,
      detach() {
        sky.unplug();
        SKY_MAP.skyMapTexture.value = null;
        SKY_MAP.skyMapOn.value = 0;
        dome.geometry.dispose();
        quad.geometry.dispose();
        material.dispose();
        bake.dispose();
        map.dispose();
        noise.dispose();
      },
    };
  },
};
