import { box, cross, dot, looking, times, unit } from './maths.js';
import { textureOf } from './gl.js';

export const SUN_WAY = unit([-0.45, 0.8, 0.55]);
const ACROSS = unit(cross([0, 1, 0], SUN_WAY));
const UP = cross(SUN_WAY, ACROSS);
const TILES = 4;
const BIAS = { slope: 1.5, flat: 1 };

class Map2 {
  constructor(gl, size) {
    this.gl = gl;
    this.size = size;
    this.texture = textureOf(gl, gl.TEXTURE_2D, { min: gl.LINEAR, mag: gl.LINEAR, compare: true });
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT16, size, size);
    this.frame = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.frame);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, this.texture, 0);
    gl.drawBuffers([gl.NONE]);
    gl.clearDepth(1);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    this.view = new Float32Array(16);
  }

  begin([x, y, w, h]) {
    const { gl } = this;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.frame);
    gl.viewport(0, 0, this.size, this.size);
    gl.enable(gl.SCISSOR_TEST);
    gl.scissor(x, y, w, h);
    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(true);
    gl.depthFunc(gl.LEQUAL);
    gl.disable(gl.BLEND);
    gl.disable(gl.CULL_FACE);
    gl.enable(gl.POLYGON_OFFSET_FILL);
    gl.polygonOffset(BIAS.slope, BIAS.flat);
    gl.clear(gl.DEPTH_BUFFER_BIT);
  }

  end() {
    const { gl } = this;
    gl.disable(gl.SCISSOR_TEST);
    gl.disable(gl.POLYGON_OFFSET_FILL);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }
}

const across = (point) => [dot(point, ACROSS), dot(point, UP), dot(point, SUN_WAY)];

function spanOf(boxes) {
  const low = [Infinity, Infinity, Infinity], high = [-Infinity, -Infinity, -Infinity];
  for (const b of boxes) for (let k = 0; k < 8; k++) across([b[k & 1 ? 3 : 0], b[k & 2 ? 4 : 1], b[k & 4 ? 5 : 2]]).forEach((v, a) => {
    low[a] = Math.min(low[a], v);
    high[a] = Math.max(high[a], v);
  });
  return { low, high };
}

export class Sun {
  constructor(gl, size) {
    this.far = new Map2(gl, size);
    this.waiting = [];
    this.span = null;
    this.redraws = 0;
  }

  covers(boxes) {
    const { low, high } = spanOf(boxes), half = Math.max(high[0] - low[0], high[1] - low[1]) / 2 + 1, middle = [0, 1].map((a) => (low[a] + high[a]) / 2);
    this.span = { half, middle };
    const centre = ACROSS.map((v, a) => v * middle[0] + UP[a] * middle[1] + SUN_WAY[a] * (high[2] + 1));
    this.far.view = times(box(half, 0, high[2] - low[2] + 2), looking(centre, ACROSS, UP, SUN_WAY));
    this.again();
  }

  again() {
    this.waiting = Array.from({ length: TILES * TILES }, (_, k) => k);
  }

  drawFar(draw, tiles) {
    const { size, view } = this.far, part = size / TILES;
    for (let n = 0; n < tiles && this.waiting.length; n++) {
      const k = this.waiting.shift(), x = k % TILES, y = Math.floor(k / TILES), [cx, cy] = this.span.middle, { half } = this.span;
      this.far.begin([x * part, y * part, part, part]);
      draw({ view, centre: [cx + ((x + 0.5) / TILES * 2 - 1) * half, cy + ((y + 0.5) / TILES * 2 - 1) * half], half: half / TILES, across: ACROSS, up: UP });
      this.far.end();
      this.redraws++;
    }
  }

  get uniforms() {
    return { uFar: this.far.texture, uFarSun: this.far.view, uFarTexel: 1 / this.far.size };
  }
}
