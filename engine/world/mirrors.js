import { textureOf } from './gl.js';

const NONE = [0, 0, 0];

export class Mirrors {
  constructor(gl, { size, steps, range } = { size: 8, steps: [0, 1], range: 1 }, rooms) {
    this.gl = gl;
    this.size = size;
    this.steps = steps;
    this.range = range;
    this.texture = textureOf(gl, gl.TEXTURE_2D_ARRAY, { min: gl.LINEAR_MIPMAP_LINEAR, mag: gl.LINEAR });
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAX_LEVEL, steps.length - 1);
    gl.texStorage3D(gl.TEXTURE_2D_ARRAY, steps.length, gl.SRGB8_ALPHA8, size, size, Math.max(1, rooms));
    this.layers = new Map();
  }

  // the levels stand under each other in one picture, the widest on top
  async decoded(bytes) {
    const blob = new Blob([bytes]);
    let top = 0;
    return Promise.all(this.steps.map((_, k) => {
      const wide = this.size >> k, from = top;
      top += wide;
      return createImageBitmap(blob, 0, from, wide, wide, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
    }));
  }

  take(k, images) {
    const { gl, layers } = this, layer = layers.get(k) ?? layers.size;
    layers.set(k, layer);
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.texture);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    images.forEach((image, level) => {
      gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, level, 0, 0, layer, image.width, image.height, 1, gl.RGBA, gl.UNSIGNED_BYTE, image);
      image.close();
    });
  }

  rowOf(k, mirror) {
    const layer = this.layers.get(k);
    if (layer === undefined || !mirror) return [...NONE, 0, ...NONE, 0, ...NONE, 0];
    const { low, high, eye, round } = mirror;
    return [...low, layer + 1, ...high, round ? 1 : 0, ...eye, 0];
  }
}

export const mirrorGlsl = ({ size, steps, range }) => `
uniform sampler2DArray uMirrors;
vec3 met;
vec3 mirrored(vec3 way, float rough) {
  vec3 low = fMirror.xyz, middle = (low + fHigh.xyz) * 0.5, reach = (fHigh.xyz - low) * 0.5 - 0.05, at = clamp(vWorld - middle, -reach, reach);
  vec3 ends = (sign(way) * reach - at) / (sign(way) * max(abs(way), vec3(1e-4)));
  float far = min(ends.x, ends.z);
  if (fHigh.w > 0.5) {
    float a = max(dot(way.xz, way.xz), 1e-6), over = length(at.xz) / reach.x;
    if (over > 1.0) at.xz /= over;
    float b = dot(at.xz, way.xz), c = dot(at.xz, at.xz) - reach.x * reach.x;
    far = (sqrt(max(b * b - a * c, 0.0)) - b) / a;
  }
  met = middle + at + way * min(far, ends.y);
  vec3 to = met - fEye;
  to /= abs(to.x) + abs(to.y) + abs(to.z);
  vec2 lay = to.y >= 0.0 ? to.xz : (1.0 - abs(to.zx)) * vec2(to.x < 0.0 ? -1.0 : 1.0, to.z < 0.0 ? -1.0 : 1.0);
  float edge = ${(0.5 / (size >> (steps.length - 1))).toFixed(6)}, level = ${steps.slice(1).map((step, k) => `clamp((rough - ${steps[k].toFixed(3)}) / ${(step - steps[k]).toFixed(3)}, 0.0, 1.0)`).join(' + ')};
  return textureLod(uMirrors, vec3(mix(vec2(edge), vec2(1.0 - edge), lay * 0.5 + 0.5), fMirror.w - 1.0), level).rgb * ${range.toFixed(2)};
}`;
