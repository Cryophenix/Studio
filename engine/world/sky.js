import { Program, textureOf } from './gl.js';
import { SUN_WAY } from './sun.js';

const ROWS = 1024;
const LOW = Math.asin(-0.03), RISE = Math.PI / 2 - LOW;
const NOISE = 256;

const n = (v) => v.toFixed(7);
const SCREEN = `#version 300 es
out vec2 vAt;
void main() { vAt = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2.0; gl_Position = vec4(vAt * 2.0 - 1.0, DEPTH, 1.0); }`;
export const screenVertex = (depth = '0.0') => SCREEN.replace('DEPTH', depth);

const PAINT = `#version 300 es
precision highp float;
uniform sampler2D uNoise;
uniform vec3 uSunWay;
in vec2 vAt;
out vec4 colour;
const vec3 zenith = vec3(0.0685, 0.2384, 0.6867), horizon = vec3(0.3916, 0.5776, 0.8714);
const float brightness = 1.55, offset = 0.411;
float fbm(vec2 p, int channel) {
  float sum = 0.0, amplitude = 0.5;
  mat2 turn = mat2(0.8, 0.6, -0.6, 0.8);
  for (int i = 0; i < 5; i++) {
    sum += amplitude * textureLod(uNoise, p, 0.0)[channel];
    p = turn * p * 2.03 + 0.17;
    amplitude *= 0.5;
  }
  return sum / 0.97;
}
float band(vec2 p, int channel) {
  float sum = 0.0, amplitude = 0.5;
  for (int i = 0; i < 5; i++) {
    sum += amplitude * textureLod(uNoise, p, 0.0)[channel];
    p = p * 2.0 + vec2(0.37, 0.61);
    amplitude *= 0.5;
  }
  return sum / 0.97;
}
void main() {
  float e = ${n(LOW)} + ${n(RISE)} * vAt.y * vAt.y, a = (vAt.x - 0.5) * 6.2831853;
  vec3 d = vec3(sin(a) * cos(e), sin(e), -cos(a) * cos(e));
  float up = max(d.y, 0.0), sunCos = max(dot(d, uSunWay), 0.0);
  vec3 c = mix(horizon, zenith, pow(up, 0.45));
  c += mix(horizon, vec3(1.0), 0.5) * (pow(sunCos, 6.0) * 0.35 + pow(sunCos, 48.0) * 0.5);
  c *= brightness;
  vec3 haze = horizon * brightness * 1.05;
  vec2 plane = d.xz / (up + 0.035) * 0.06 + offset;
  vec2 streak = mat2(0.866, 0.5, -0.5, 0.866) * plane;
  float wisps = smoothstep(0.5, 0.8, fbm(streak * vec2(0.4, 3.0), 0)) * smoothstep(0.4, 0.7, fbm(plane * 0.45, 1));
  wisps *= 0.4 + 0.9 * smoothstep(0.3, 0.7, fbm(streak * vec2(1.0, 8.0) + 3.1, 2));
  float fade = smoothstep(-0.01, 0.08, d.y);
  c = mix(c, mix(vec3(0.95, 0.97, 1.0), vec3(1.0, 0.95, 0.85), pow(sunCos, 3.0)) * brightness * 1.2, clamp(wisps, 0.0, 1.0) * 0.72 * fade * smoothstep(0.02, 0.15, up));
  float low = exp(-up * 4.0), detail = fbm(plane * 3.7 + 1.9, 2) - 0.5, heap = fbm(plane * 0.9 + 7.3, 3) + low * 0.3 + detail * 0.14, threshold = 0.67;
  float mask = smoothstep(threshold - 0.02, threshold + 0.1, heap) * clamp(0.3 + low, 0.0, 1.0);
  vec2 toSun = normalize(uSunWay.xz) * 0.025;
  float beside = fbm(plane * 0.9 + 7.3 + toSun, 3) + low * 0.3 + (fbm(plane * 3.7 + 1.9 + toSun, 2) - 0.5) * 0.14, over = fbm(plane * 0.9 + 7.3 - normalize(plane - offset + 1e-4) * 0.03, 3) + low * 0.3 + detail * 0.14;
  float lit = clamp(0.55 + (heap - beside) * 8.0 + (heap - over) * 6.0 * low + detail * 1.4 - smoothstep(threshold + 0.05, threshold + 0.3, heap) * 0.35, 0.0, 1.0);
  vec3 bright = mix(vec3(1.0, 0.98, 0.94), vec3(1.0, 0.93, 0.82), pow(sunCos, 4.0)) * brightness * 1.3, shade = mix(zenith, vec3(0.78, 0.82, 0.9), 0.65) * brightness;
  c = mix(c, mix(shade, bright, lit), mask * fade);
  float around = vAt.x, side = sin((around - (atan(uSunWay.x, -uSunWay.z) / 6.2831853 + 0.5)) * 6.2831853);
  float range = smoothstep(0.42, 0.62, band(vec2(around * 2.0, 0.3 + offset), 1)), ridge = 1.0 - abs(band(vec2(around * 7.0, 0.7 + offset), 2) * 2.0 - 1.0);
  float peak = range * (0.01 + 0.05 * ridge * ridge), slope = band(vec2(around * 7.0 + 0.004, 0.7 + offset), 2) - band(vec2(around * 7.0 - 0.004, 0.7 + offset), 2);
  vec3 cold = mix(zenith, horizon, 0.55) * brightness * 0.95, stone = mix(cold, vec3(1.0, 0.97, 0.92) * brightness * 1.15, clamp(0.5 + slope * side * 40.0, 0.0, 1.0));
  stone = mix(stone, cold * 0.8, smoothstep(0.55, 0.75, band(vec2(around * 64.0, up * 40.0 + offset), 3)) * 0.5);
  c = mix(c, mix(stone, haze, 0.35 + 0.4 * (1.0 - up / max(peak, 1e-3))), smoothstep(0.0, 0.002, peak - up));
  float top = max(0.02 + 0.16 * pow(band(vec2(around * 5.0, 0.5 + offset), 0), 2.5) + 0.035 * (band(vec2(around * 22.0, 0.2 + offset), 3) - 0.5), 0.0);
  float bank = smoothstep(0.0, 0.012, top - up) * smoothstep(0.35, 0.6, band(vec2(around * 3.0, 0.9 + offset), 1) + 0.25), deep = clamp((top - up) / max(top, 1e-3), 0.0, 1.0);
  float glow = clamp(1.0 - deep * 1.1 + (band(vec2(around * 40.0, up * 40.0 + offset), 0) - 0.5) * 0.9 + side * 0.15, 0.0, 1.0);
  c = mix(c, mix(mix(shade, bright, glow), haze, exp(-up * 45.0) * 0.6), bank * smoothstep(-0.02, 0.0, d.y));
  colour = vec4(mix(c, haze, exp(-up * 60.0) * 0.5), 1.0);
}`;

const DOME = `#version 300 es
precision highp float;
uniform sampler2D uSky;
uniform vec3 uRight, uUp, uWay, uSunWay;
in vec2 vAt;
out vec4 colour;
const float SEEN = 0.66;
void main() {
  vec2 at = vAt * 2.0 - 1.0;
  vec3 d = normalize(uWay + uRight * at.x + uUp * at.y);
  vec3 c = mix(vec3(0.6373, 0.9400, 1.4182), vec3(1.147, 1.24, 1.395), smoothstep(-0.02, -0.25, d.y));
  if (d.y >= -0.03) c = textureLod(uSky, vec2(atan(d.x, -d.z) / 6.2831853 + 0.5, sqrt((asin(min(d.y, 1.0)) - ${n(LOW)}) / ${n(RISE)})), 0.0).rgb;
  float toward = dot(d, uSunWay);
  colour = vec4(c * SEEN + vec3(60.0, 54.0, 45.0) * (smoothstep(0.99988, 0.999925, toward) + pow(max(toward, 0.0), 900.0) * 0.06), 1.0);
}`;

function noise(seed) {
  const values = new Uint8Array(NOISE * NOISE * 4), lattice = 32;
  let state = seed;
  const random = () => {
    state = Math.imul(state ^ (state >>> 15), state | 1);
    state ^= state + Math.imul(state ^ (state >>> 7), state | 61);
    return ((state ^ (state >>> 14)) >>> 0) / 4294967296;
  };
  const grid = Float32Array.from({ length: lattice * lattice * 4 }, random), smooth = (t) => t * t * (3 - 2 * t), at = (x, y, c) => grid[((x % lattice) + (y % lattice) * lattice) * 4 + c];
  for (let y = 0; y < NOISE; y++) for (let x = 0; x < NOISE; x++) {
    const u = x / NOISE * lattice, v = y / NOISE * lattice, i = Math.floor(u), j = Math.floor(v), s = smooth(u - i), t = smooth(v - j);
    for (let c = 0; c < 4; c++) values[(x + y * NOISE) * 4 + c] = 255 * ((at(i, j, c) * (1 - s) + at(i + 1, j, c) * s) * (1 - t) + (at(i, j + 1, c) * (1 - s) + at(i + 1, j + 1, c) * s) * t);
  }
  return values;
}

export class Sky {
  constructor(context, width) {
    const { gl } = context;
    this.gl = gl;
    this.width = width;
    this.paint = new Program(context, 'the painting of the sky', screenVertex(), PAINT);
    this.dome = new Program(context, 'the sky', screenVertex('0.9999999'), DOME);
    this.painted = false;
    this.map = textureOf(gl, gl.TEXTURE_2D, { min: gl.LINEAR, mag: gl.LINEAR });
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.R11F_G11F_B10F, width, ROWS / (width < 4096 ? 2 : 1));
  }

  get ready() {
    return this.paint.ready && this.dome.ready;
  }

  prepare() {
    if (this.painted) return;
    this.painted = true;
    const { gl } = this, frame = gl.createFramebuffer(), grain = textureOf(gl, gl.TEXTURE_2D, { min: gl.LINEAR, mag: gl.LINEAR, wrap: gl.REPEAT });
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, NOISE, NOISE, 0, gl.RGBA, gl.UNSIGNED_BYTE, noise(0x51ab3));
    gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.map, 0);
    gl.viewport(0, 0, this.width, ROWS / (this.width < 4096 ? 2 : 1));
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    this.paint.use().set('uNoise', grain).set('uSunWay', SUN_WAY);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.deleteFramebuffer(frame);
    gl.deleteTexture(grain);
  }

  draw({ way, right, up, wide, high }) {
    const { gl } = this;
    this.dome.use().set('uSky', this.map).set('uSunWay', SUN_WAY).set('uWay', way).set('uRight', right.map((v) => v * wide)).set('uUp', up.map((v) => v * high));
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
}
