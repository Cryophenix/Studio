import { Program, textureOf } from './gl.js';
import { screenVertex } from './sky.js';

const SIDE = 32;

const FINISH = (sharpen) => `#version 300 es
precision highp float;
precision highp sampler3D;
uniform sampler2D uPicture;
uniform sampler3D uGrade;
uniform vec2 uTexel;
uniform float uExposure, uSharpen;
in vec2 vAt;
out vec4 colour;
// the ACES fit of Stephen Hill, as three.js draws it
const mat3 INTO = mat3(0.59719, 0.07600, 0.02840, 0.35458, 0.90834, 0.13383, 0.04823, 0.01566, 0.83777);
const mat3 OUT = mat3(1.60475, -0.10208, -0.00327, -0.53108, 1.10813, -0.07276, -0.07367, -0.00605, 1.07602);
vec3 toned(vec3 c) {
  c = INTO * (c * uExposure / 0.6);
  c = OUT * ((c * (c + 0.0245786) - 0.000090537) / (c * (0.983729 * c + 0.4329510) + 0.238081));
  c = clamp(c, 0.0, 1.0);
  return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
}
void main() {
  vec3 c = toned(textureLod(uPicture, vAt, 0.0).rgb);
  ${sharpen ? `vec3 a = toned(textureLod(uPicture, vAt + uTexel, 0.0).rgb), b = toned(textureLod(uPicture, vAt - uTexel, 0.0).rgb);
  c = clamp(c + (c * 2.0 - a - b) * 2.0 * uSharpen, min(c, min(a, b)), max(c, max(a, b)));` : ''}
  colour = vec4(textureLod(uGrade, c * ${((SIDE - 1) / SIDE).toFixed(6)} + ${(0.5 / SIDE).toFixed(6)}, 0.0).rgb, 1.0);
}`;

export class Picture {
  constructor(context) {
    this.gl = context.gl;
    this.samples = 0;
    this.plain = new Program(context, 'the picture', screenVertex(), FINISH(false));
    this.sharp = new Program(context, 'the picture, sharpened', screenVertex(), FINISH(true));
    this.size = [0, 0];
    this.grade = this.table(null);
  }

  get ready() {
    return this.plain.ready && this.sharp.ready;
  }

  table(pixels) {
    const { gl } = this, values = new Uint8Array(SIDE ** 3 * 4);
    for (let b = 0; b < SIDE; b++) for (let g = 0; g < SIDE; g++) for (let r = 0; r < SIDE; r++) {
      const at = (r + SIDE * (g + SIDE * b)) * 4;
      // the picture of the table lays its 32 squares of blue out in rows of eight
      if (pixels) values.set(pixels.subarray(((b % 8) * SIDE + r + (Math.floor(b / 8) * SIDE + g) * SIDE * 8) * 4, ((b % 8) * SIDE + r + (Math.floor(b / 8) * SIDE + g) * SIDE * 8) * 4 + 4), at);
      else values.set([r, g, b, SIDE - 1].map((v) => v / (SIDE - 1) * 255), at);
    }
    const texture = textureOf(gl, gl.TEXTURE_3D, { min: gl.LINEAR, mag: gl.LINEAR });
    gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGBA8, SIDE, SIDE, SIDE, 0, gl.RGBA, gl.UNSIGNED_BYTE, values);
    return texture;
  }

  graded(image) {
    const canvas = new OffscreenCanvas(SIDE * 8, SIDE * 4), pen = canvas.getContext('2d', { willReadFrequently: true });
    pen.drawImage(image, 0, 0);
    this.gl.deleteTexture(this.grade);
    this.grade = this.table(new Uint8Array(pen.getImageData(0, 0, SIDE * 8, SIDE * 4).data.buffer));
  }

  fit(width, height, samples) {
    const { gl } = this;
    if (this.size[0] === width && this.size[1] === height && this.samples === samples) return;
    this.size = [width, height];
    this.samples = samples;
    for (const texture of [this.colour, this.depth]) if (texture) gl[this.samples ? 'deleteRenderbuffer' : 'deleteTexture'](texture);
    if (this.solved) gl.deleteTexture(this.solved);
    this.frame ??= gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.frame);
    if (samples) {
      [this.colour, this.depth] = [gl.R11F_G11F_B10F, gl.DEPTH_COMPONENT24].map((format, k) => {
        const held = gl.createRenderbuffer();
        gl.bindRenderbuffer(gl.RENDERBUFFER, held);
        gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, format, width, height);
        gl.framebufferRenderbuffer(gl.FRAMEBUFFER, k ? gl.DEPTH_ATTACHMENT : gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, held);
        return held;
      });
      this.solved = this.plane(gl.R11F_G11F_B10F, gl.LINEAR);
      this.second ??= gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.second);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.solved, 0);
    } else {
      this.colour = this.plane(gl.R11F_G11F_B10F, gl.LINEAR);
      this.depth = this.plane(gl.DEPTH_COMPONENT24, gl.NEAREST);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.colour, 0);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, this.depth, 0);
      this.solved = null;
    }
  }

  plane(format, filter) {
    const { gl } = this, texture = textureOf(gl, gl.TEXTURE_2D, { min: filter, mag: filter });
    gl.texStorage2D(gl.TEXTURE_2D, 1, format, ...this.size);
    return texture;
  }

  begin() {
    const { gl } = this;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.frame);
    gl.viewport(0, 0, ...this.size);
    gl.clearDepth(1);
    gl.depthMask(true);
    gl.clear(gl.DEPTH_BUFFER_BIT | gl.COLOR_BUFFER_BIT);
  }

  show(width, height, exposure) {
    const { gl } = this, [w, h] = this.size;
    if (this.samples) {
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.frame);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.second);
      gl.blitFramebuffer(0, 0, w, h, 0, 0, w, h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.frame);
      gl.invalidateFramebuffer(gl.READ_FRAMEBUFFER, [gl.COLOR_ATTACHMENT0, gl.DEPTH_ATTACHMENT]);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, width, height);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    const shrunk = w < width, program = shrunk ? this.sharp : this.plain;
    program.use().set('uPicture', this.solved ?? this.colour).set('uGrade', this.grade).set('uExposure', exposure).set('uTexel', [1 / w, 1 / h]).set('uSharpen', 0.3);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
}
