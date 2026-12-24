import { box, cross, dot, looking, times, unit } from './maths.js';
import { textureOf } from './gl.js';

export const SUN_WAY = unit([-0.45, 0.8, 0.55]);
const ACROSS = unit(cross([0, 1, 0], SUN_WAY));
const UP = cross(SUN_WAY, ACROSS);
const TILES = 4;
const NEAR_TILES = 2;
const STEP = 0.35;
const NOWHERE = new Float32Array([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 9, 9, 9, 1]);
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
  constructor(gl, size, { size: nearSize, half }) {
    this.far = new Map2(gl, size);
    this.near = new Map2(gl, nearSize);
    this.next = new Map2(gl, nearSize);
    this.near.view = NOWHERE;
    this.half = half;
    this.waiting = [];
    this.waitingNear = [];
    this.span = null;
    this.redraws = 0;
  }

  covers(boxes) {
    const { low, high } = spanOf(boxes), half = Math.max(high[0] - low[0], high[1] - low[1]) / 2 + 1, middle = [0, 1].map((a) => (low[a] + high[a]) / 2);
    this.span = { half, middle };
    this.top = high[2] + 1;
    this.deep = high[2] - low[2] + 2;
    this.far.view = this.viewOf(middle, half);
    this.again();
  }

  viewOf(middle, half) {
    return times(box(half, 0, this.deep), looking(ACROSS.map((v, a) => v * middle[0] + UP[a] * middle[1] + SUN_WAY[a] * this.top), ACROSS, UP, SUN_WAY));
  }

  again() {
    this.waiting = Array.from({ length: TILES * TILES }, (_, k) => k);
    this.at = null;
  }

  get settled() {
    return !this.waiting.length && !this.waitingNear.length;
  }

  // the near map is drawn beside the one in use, a tile at a time, once the eye has walked a share of its half width
  follow(eye) {
    const { half } = this, step = half * STEP, here = across(eye);
    if (this.at && Math.abs(here[0] - this.at[0]) < step && Math.abs(here[1] - this.at[1]) < step) return;
    this.at = [here[0], here[1]];
    this.next.view = this.viewOf(this.at, half);
    this.waitingNear = Array.from({ length: NEAR_TILES * NEAR_TILES }, (_, k) => k);
  }

  drawNear(draw, tiles) {
    if (!this.waitingNear.length) return;
    this.drawTiles(draw, this.next, this.waitingNear, { tiles, across: NEAR_TILES, middle: this.at, half: this.half });
    if (!this.waitingNear.length) [this.near, this.next] = [this.next, this.near];
  }

  drawFar(draw, tiles) {
    this.drawTiles(draw, this.far, this.waiting, { tiles, across: TILES, ...this.span });
  }

  drawTiles(draw, map, waiting, { tiles, across: count, middle: [cx, cy], half }) {
    const { size, view } = map, part = size / count;
    for (let n = 0; n < tiles && waiting.length; n++) {
      const k = waiting.shift(), x = k % count, y = Math.floor(k / count);
      map.begin([x * part, y * part, part, part]);
      draw({ view, centre: [cx + ((x + 0.5) / count * 2 - 1) * half, cy + ((y + 0.5) / count * 2 - 1) * half], half: half / count, across: ACROSS, up: UP });
      map.end();
      this.redraws++;
    }
  }

  get uniforms() {
    return { uFar: this.far.texture, uFarSun: this.far.view, uFarTexel: 1 / this.far.size, uNear: this.near.texture, uNearSun: this.near.view, uNearTexel: 1 / this.near.size };
  }
}
