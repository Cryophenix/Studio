import { textureOf } from './gl.js';

const KINDS = { colour: ['uColour', 'uColourWide'], normal: ['uBump', 'uBumpWide'], orm: ['uOrm', 'uOrmWide'] };
const WIDE = 256;
const MOST_ORM = 256;
const FORMS = { colour: { internal: 'SRGB8_ALPHA8', format: 'RGBA' }, normal: { internal: 'RG8', format: 'RG' }, orm: { internal: 'RGB565', format: 'RGB' } };
const BLANK = { colour: [255, 255, 255, 255], normal: [128, 128, 0, 0], orm: [255, 128, 0, 255] };
const isFull = ({ pictures }) => Boolean(pictures.normal || pictures.orm);

export class Pictures {
  constructor({ gl, extensions }, sets, { size, kinds, aniso }) {
    this.gl = gl;
    this.size = size;
    this.uniforms = {};
    const layers = [0, 0], rough = [0, 0];
    this.layers = [];
    for (const [k, set] of [...sets.entries()].sort(([, a], [, b]) => isFull(b) - isFull(a))) {
      const layer = layers[set.shape]++;
      set.layer = layer + (set.shape ? WIDE : 0);
      if (isFull(set)) rough[set.shape]++;
      this.layers[k] = { layer, shape: set.shape };
    }
    this.filter = extensions.EXT_texture_filter_anisotropic;
    for (const kind of kinds) KINDS[kind].forEach((name, shape) => {
      const texture = textureOf(gl, gl.TEXTURE_2D_ARRAY, { min: gl.LINEAR_MIPMAP_LINEAR, mag: gl.LINEAR, wrap: gl.REPEAT }), high = this.sizeOf(kind), wide = shape ? high * 2 : high;
      gl.texStorage3D(gl.TEXTURE_2D_ARRAY, Math.log2(wide) + 1, gl[FORMS[kind].internal], wide, high, Math.max(1, (kind === 'colour' ? layers : rough)[shape]));
      gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, Math.log2(wide), 0, 0, 0, 1, 1, 1, gl[FORMS[kind].format], gl.UNSIGNED_BYTE, new Uint8Array(BLANK[kind]));
      this.uniforms[name] = texture;
    });
    this.frames = [gl.createFramebuffer(), gl.createFramebuffer()];
    this.stale = new Map();
    this.slant(aniso);
  }

  slant(aniso) {
    const { gl, filter } = this;
    if (filter) for (const texture of Object.values(this.uniforms)) {
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, texture);
      gl.texParameterf(gl.TEXTURE_2D_ARRAY, filter.TEXTURE_MAX_ANISOTROPY_EXT, aniso);
    }
  }

  sizeOf(kind) {
    return kind === 'orm' ? Math.min(this.size, MOST_ORM) : this.size;
  }

  decoded(set, kind, bytes) {
    const size = this.sizeOf(kind);
    return createImageBitmap(new Blob([bytes]), { resizeWidth: this.layers[set].shape ? size * 2 : size, resizeHeight: size, resizeQuality: 'medium', premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
  }

  take(set, kind, image) {
    const names = KINDS[kind], { layer, shape } = this.layers[set], texture = this.uniforms[names[shape]], { gl } = this, high = this.sizeOf(kind), wide = shape ? high * 2 : high;
    if (!texture) return;
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, texture);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, layer, wide, high, 1, gl[FORMS[kind].format], gl.UNSIGNED_BYTE, image);
    this.stale.set(`${names[shape]}/${layer}`, { texture, layer, wide, high });
  }

  send() {
    if (!this.stale.size) return;
    const { gl, frames: [read, draw] } = this;
    gl.disable(gl.SCISSOR_TEST);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, read);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, draw);
    for (const { texture, layer, wide, high } of this.stale.values()) {
      for (let level = 1, w = wide, h = high; w > 1 || h > 1; level++) {
        const [nextW, nextH] = [Math.max(1, w >> 1), Math.max(1, h >> 1)];
        gl.framebufferTextureLayer(gl.READ_FRAMEBUFFER, gl.COLOR_ATTACHMENT0, texture, level - 1, layer);
        gl.framebufferTextureLayer(gl.DRAW_FRAMEBUFFER, gl.COLOR_ATTACHMENT0, texture, level, layer);
        gl.blitFramebuffer(0, 0, w, h, 0, 0, nextW, nextH, gl.COLOR_BUFFER_BIT, gl.LINEAR);
        [w, h] = [nextW, nextH];
      }
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this.stale.clear();
  }
}
