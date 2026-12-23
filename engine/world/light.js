import { textureOf } from './gl.js';

export const TURNS = 128;
const BRICK = 8;
const FLIP = 0x808080;

export class LightRooms {
  constructor(gl, size) {
    this.gl = gl;
    this.size = size;
    this.bricks = size.map((n) => n / BRICK);
    this.used = new Uint8Array(this.bricks[0] * this.bricks[1] * this.bricks[2]);
    this.textures = ['RGB9_E5', 'RGBA8'].map((internal) => {
      const texture = textureOf(gl, gl.TEXTURE_3D, { min: gl.LINEAR, mag: gl.LINEAR });
      gl.texStorage3D(gl.TEXTURE_3D, 1, gl[internal], ...size);
      return texture;
    });
  }

  spot([w, h, d]) {
    const [nx, ny, nz] = this.bricks, { used } = this;
    for (let z = 0; z + d <= nz; z++) for (let y = 0; y + h <= ny; y++) search: for (let x = 0; x + w <= nx; x++) {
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

  take({ colour, way }, size) {
    const { gl } = this, need = size.map((n) => Math.ceil(n / BRICK)), spot = this.spot(need);
    if (!spot) return null;
    this.fill(spot, need, 1);
    const at = spot.map((n) => n * BRICK), words = new Uint32Array(way.buffer, way.byteOffset, way.byteLength / 4).map((word) => word ^ FLIP);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    gl.bindTexture(gl.TEXTURE_3D, this.textures[0]);
    gl.texSubImage3D(gl.TEXTURE_3D, 0, ...at, ...size, gl.RGB, gl.UNSIGNED_INT_5_9_9_9_REV, colour);
    gl.bindTexture(gl.TEXTURE_3D, this.textures[1]);
    gl.texSubImage3D(gl.TEXTURE_3D, 0, ...at, ...size, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(words.buffer));
    return { at, spot, need };
  }

  give({ spot, need }) {
    this.fill(spot, need, 0);
  }
}
