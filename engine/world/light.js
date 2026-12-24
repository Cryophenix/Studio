import { textureOf } from './gl.js';

export const TURNS = 128;
export const TURN = 124;
const BRICK = 8;
const LEAST_HIGH = 9;
const LONG = 8;
const FLIP = 0x808080;
const BODY = 0.45;
export const LAMP_NEAR = 1.8;

// a lamp is a body of light, not a point: its square law is 1 / (d^2 + body), the body in square metres; it ends smoothly at its reach
export function lampFall(d, scale, reach) {
  const share = (d * d) / (reach * reach * scale);
  return share < 1 ? (scale * (1 - share * share) ** 2) / (d * d + BODY * scale) / Math.PI : 0;
}

export const farShare = (d) => {
  const t = Math.min(1, Math.max(0, (d * 2) / LAMP_NEAR - 1));
  return t * t * (3 - 2 * t);
};

export const LAMP_GLSL = `
uniform highp usampler3D uNearest;
uniform sampler2D uLamps;
uniform vec3 uLightSize;
uniform float uReach;
float lampFall(float d, float scale) {
  float share = d * d / (uReach * uReach * scale);
  return share < 1.0 ? scale * (1.0 - share * share) * (1.0 - share * share) / (d * d + ${BODY} * scale) * 0.3183099 : 0.0;
}`;

export const bricksIn = (size) => size.reduce((product, n) => product * Math.ceil(n / BRICK), 1);

export class LightRooms {
  constructor(gl, [width, highest, deep], bricks, tallest) {
    this.gl = gl;
    const size = this.size = [width, Math.min(highest, Math.max(LEAST_HIGH, Math.ceil(tallest / BRICK), Math.ceil(bricks / bricksIn([width, 1, deep]))) * BRICK), deep];
    this.bricks = size.map((n) => n / BRICK);
    this.used = new Uint8Array(this.bricks[0] * this.bricks[1] * this.bricks[2]);
    this.textures = ['RGB9_E5', 'RGBA8', 'R16UI'].map((internal) => {
      const filter = internal === 'R16UI' ? gl.NEAREST : gl.LINEAR, texture = textureOf(gl, gl.TEXTURE_3D, { min: filter, mag: filter });
      gl.texStorage3D(gl.TEXTURE_3D, 1, gl[internal], ...size);
      return texture;
    });
  }

  // the long ones are laid from the top, the others from the bottom, so that neither breaks up the room of the other
  spot([w, h, d]) {
    const [nx, ny, nz] = this.bricks, { used } = this;
    for (let z = 0; z + d <= nz; z++) for (let up = 0; up + h <= ny; up++) search: for (let x = 0, y = d > LONG ? ny - h - up : up; x + w <= nx; x++) {
      for (let k = z; k < z + d; k++) for (let j = y; j < y + h; j++) for (let i = x + w - 1; i >= x; i--) if (used[i + nx * (j + ny * k)]) {
        x = i;
        continue search;
      }
      return [x, y, z];
    }
    return null;
  }

  fill([x, y, z], [w, h, d], value) {
    const [nx, ny] = this.bricks;
    for (let k = z; k < z + d; k++) for (let j = y; j < y + h; j++) this.used.fill(value, x + nx * (j + ny * k), x + w + nx * (j + ny * k));
  }

  take({ colour, way, nearest }, size) {
    const { gl } = this, need = size.map((n) => Math.ceil(n / BRICK)), spot = this.spot(need);
    if (!spot) return null;
    this.fill(spot, need, 1);
    const at = spot.map((n) => n * BRICK), words = new Uint32Array(way.buffer, way.byteOffset, way.byteLength / 4).map((word) => word ^ FLIP);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    gl.bindTexture(gl.TEXTURE_3D, this.textures[0]);
    gl.texSubImage3D(gl.TEXTURE_3D, 0, ...at, ...size, gl.RGB, gl.UNSIGNED_INT_5_9_9_9_REV, colour);
    gl.bindTexture(gl.TEXTURE_3D, this.textures[1]);
    gl.texSubImage3D(gl.TEXTURE_3D, 0, ...at, ...size, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(words.buffer));
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 2);
    gl.bindTexture(gl.TEXTURE_3D, this.textures[2]);
    gl.texSubImage3D(gl.TEXTURE_3D, 0, ...at, ...size, gl.RED_INTEGER, gl.UNSIGNED_SHORT, nearest);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    return { at, spot, need };
  }

  give({ spot, need }) {
    this.fill(spot, need, 0);
  }
}
