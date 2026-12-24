export function contextOf(canvas) {
  const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, depth: false, stencil: false, powerPreference: 'high-performance', preserveDrawingBuffer: false });
  if (!gl) throw new Error('this browser has no WebGL 2, which the world is drawn with');
  const extensions = Object.fromEntries(['WEBGL_multi_draw', 'EXT_color_buffer_float', 'EXT_texture_filter_anisotropic', 'KHR_parallel_shader_compile', 'EXT_disjoint_timer_query_webgl2', 'WEBGL_debug_renderer_info'].map((name) => [name, gl.getExtension(name)]));
  const card = extensions.WEBGL_debug_renderer_info ? gl.getParameter(extensions.WEBGL_debug_renderer_info.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
  return { gl, extensions, card };
}

function shaderOf(gl, type, source) {
  const shader = gl.createShader(type);
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  return shader;
}

export class Program {
  constructor({ gl, extensions }, name, vertex, fragment) {
    this.gl = gl;
    this.name = name;
    this.parallel = extensions.KHR_parallel_shader_compile;
    this.shaders = [shaderOf(gl, gl.VERTEX_SHADER, vertex), shaderOf(gl, gl.FRAGMENT_SHADER, fragment)];
    this.program = gl.createProgram();
    for (const shader of this.shaders) gl.attachShader(this.program, shader);
    gl.linkProgram(this.program);
    this.at = null;
  }

  get ready() {
    return Boolean(this.at) || !this.parallel || this.gl.getProgramParameter(this.program, this.parallel.COMPLETION_STATUS_KHR);
  }

  use() {
    const { gl, program } = this;
    if (!this.at) {
      if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(`the program ${this.name} does not link: ${this.shaders.map((shader) => gl.getShaderInfoLog(shader)).join('\n')} ${gl.getProgramInfoLog(program)}`);
      this.at = new Map();
      gl.useProgram(program);
      let unit = 0;
      for (let k = 0; k < gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS); k++) {
        const { name, type } = gl.getActiveUniform(program, k), location = gl.getUniformLocation(program, name), sampler = SAMPLERS[type];
        this.at.set(name.replace('[0]', ''), { location, sampler, unit: sampler ? unit : -1 });
        if (sampler) gl.uniform1i(location, unit++);
      }
      for (const shader of this.shaders) gl.deleteShader(shader);
    }
    gl.useProgram(program);
    return this;
  }

  set(name, value) {
    const held = this.at.get(name), { gl } = this;
    if (!held) return this;
    if (held.sampler) {
      gl.activeTexture(gl.TEXTURE0 + held.unit);
      gl.bindTexture(gl[held.sampler], value);
    } else if (typeof value === 'number') gl.uniform1f(held.location, value);
    else if (value.length === 16) gl.uniformMatrix4fv(held.location, false, value);
    else if (value.length > 16) gl.uniform3fv(held.location, value);
    else gl[`uniform${value.length}fv`](held.location, value);
    return this;
  }

  whole(name, value) {
    const held = this.at.get(name);
    if (held) this.gl.uniform1i(held.location, value);
    return this;
  }

  setAll(values) {
    for (const name in values) this.set(name, values[name]);
    return this;
  }
}

const SAMPLERS = {
  0x8b5e: 'TEXTURE_2D', 0x8b5f: 'TEXTURE_3D', 0x8b62: 'TEXTURE_2D', 0x8dc1: 'TEXTURE_2D_ARRAY', 0x8dd2: 'TEXTURE_2D', 0x8dd3: 'TEXTURE_3D',
};

export function textureOf(gl, target, { min = gl.NEAREST, mag = gl.NEAREST, wrap = gl.CLAMP_TO_EDGE, compare = false } = {}) {
  const texture = gl.createTexture();
  gl.bindTexture(target, texture);
  gl.texParameteri(target, gl.TEXTURE_MIN_FILTER, min);
  gl.texParameteri(target, gl.TEXTURE_MAG_FILTER, mag);
  for (const side of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T, gl.TEXTURE_WRAP_R]) if (side !== gl.TEXTURE_WRAP_R || target !== gl.TEXTURE_2D) gl.texParameteri(target, side, wrap);
  if (compare) {
    gl.texParameteri(target, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
    gl.texParameteri(target, gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL);
  }
  return texture;
}

const KINDS = {
  float: { format: 'RGBA', type: 'FLOAT', internal: 'RGBA32F', array: Float32Array, wide: 4 },
  pair: { format: 'RG_INTEGER', type: 'UNSIGNED_INT', internal: 'RG32UI', array: Uint32Array, wide: 2 },
  whole: { format: 'RED_INTEGER', type: 'UNSIGNED_INT', internal: 'R32UI', array: Uint32Array, wide: 1 },
};
export const TABLE_WIDTH = 1024;

export class Table {
  constructor(gl, kind, texels) {
    this.gl = gl;
    this.kind = KINDS[kind];
    this.rows = 0;
    this.low = Infinity;
    this.high = 0;
    this.grown(texels);
  }

  grown(texels) {
    const rows = Math.max(1, Math.ceil(texels / TABLE_WIDTH));
    if (rows <= this.rows) return;
    const { gl, kind } = this, held = this.values, size = Math.max(rows, this.rows * 2);
    this.values = new kind.array(size * TABLE_WIDTH * kind.wide);
    if (held) this.values.set(held);
    if (this.texture) gl.deleteTexture(this.texture);
    this.rows = size;
    this.texture = textureOf(gl, gl.TEXTURE_2D);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl[kind.internal], TABLE_WIDTH, size);
    if (held) this.touched(0, held.length / kind.wide);
  }

  touched(from, count) {
    this.low = Math.min(this.low, from);
    this.high = Math.max(this.high, from + count);
  }

  write(at, values) {
    this.grown(at + values.length / this.kind.wide);
    this.values.set(values, at * this.kind.wide);
    this.touched(at, values.length / this.kind.wide);
  }

  send() {
    if (this.high <= this.low) return;
    const { gl, kind } = this, from = Math.floor(this.low / TABLE_WIDTH), to = Math.ceil(this.high / TABLE_WIDTH);
    gl.bindTexture(gl.TEXTURE_2D, this.texture);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, from, TABLE_WIDTH, to - from, gl[kind.format], gl[kind.type], this.values, from * TABLE_WIDTH * kind.wide);
    this.low = Infinity;
    this.high = 0;
  }
}
