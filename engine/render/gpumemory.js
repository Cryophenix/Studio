const MB = 1048576;
const GL = globalThis.WebGL2RenderingContext;

const TEXEL_BYTES = new Map([
  [0x8058, 4], [0x8c43, 4], [0x8051, 4], [0x8c41, 4], [0x881a, 8], [0x881b, 8], [0x8814, 16], [0x8815, 16],
  [0x8229, 1], [0x822b, 2], [0x822d, 2], [0x822f, 4], [0x822e, 4], [0x8230, 8], [0x8c3a, 4], [0x8059, 4], [0x8d62, 2],
  [0x81a5, 2], [0x81a6, 4], [0x8cac, 4], [0x88f0, 4], [0x8cad, 8], [0x8d48, 1],
  [0x1908, 4], [0x1907, 4], [0x190a, 2], [0x1909, 1], [0x1906, 1], [0x1902, 4], [0x84f9, 4],
]);
const ASTC_BLOCKS = [[4, 4], [5, 4], [5, 5], [6, 5], [6, 6], [8, 5], [8, 6], [8, 8], [10, 5], [10, 6], [10, 8], [10, 10], [12, 10], [12, 12]];
const BLOCK_8 = new Set([0x83f0, 0x83f1, 0x8c4c, 0x8c4d, 0x8dbb, 0x8dbc, 0x9274, 0x9275, 0x9276, 0x9277, 0x9270, 0x9271, 0x8d64]);

function blockOf(format) {
  if (format >= 0x93b0 && format <= 0x93bd) return [...ASTC_BLOCKS[format - 0x93b0], 16];
  if (format >= 0x93d0 && format <= 0x93dd) return [...ASTC_BLOCKS[format - 0x93d0], 16];
  if (BLOCK_8.has(format)) return [4, 4, 8];
  if ((format >= 0x83f2 && format <= 0x83f3) || (format >= 0x8c4e && format <= 0x8c4f) || (format >= 0x8e8c && format <= 0x8e8f) || format === 0x8dbd || format === 0x8dbe || (format >= 0x9272 && format <= 0x9279)) return [4, 4, 16];
  return null;
}

function levelBytes(format, width, height) {
  const block = blockOf(format);
  if (block) return Math.ceil(width / block[0]) * Math.ceil(height / block[1]) * block[2];
  return width * height * (TEXEL_BYTES.get(format) ?? 4);
}

const OWN_CODE = /\/studio\/(?!node_modules|render\/gpumemory|live\/perf)[^)]*?([\w-]+\.js)(?:\?[^:]*)?:(\d+)/;
const ownerOf = () => new Error().stack?.split('\n').map((line) => line.match(OWN_CODE)).find(Boolean)?.slice(1, 3).join(':') ?? 'three';

const ledgers = new WeakMap();
const ledgerOf = (gl) => {
  if (!ledgers.has(gl)) ledgers.set(gl, { buffers: new Map(), textures: new Map(), renderbuffers: new Map(), peak: 0 });
  return ledgers.get(gl);
};

const BUFFER_BINDINGS = GL && new Map([[GL.ARRAY_BUFFER, GL.ARRAY_BUFFER_BINDING], [GL.ELEMENT_ARRAY_BUFFER, GL.ELEMENT_ARRAY_BUFFER_BINDING], [GL.UNIFORM_BUFFER, GL.UNIFORM_BUFFER_BINDING], [GL.COPY_READ_BUFFER, GL.COPY_READ_BUFFER_BINDING], [GL.COPY_WRITE_BUFFER, GL.COPY_WRITE_BUFFER_BINDING], [GL.PIXEL_PACK_BUFFER, GL.PIXEL_PACK_BUFFER_BINDING], [GL.PIXEL_UNPACK_BUFFER, GL.PIXEL_UNPACK_BUFFER_BINDING], [GL.TRANSFORM_FEEDBACK_BUFFER, GL.TRANSFORM_FEEDBACK_BUFFER_BINDING]]);
const isCubeFace = (target) => target >= GL.TEXTURE_CUBE_MAP_POSITIVE_X && target <= GL.TEXTURE_CUBE_MAP_NEGATIVE_Z;
const textureBinding = (target) => (target === GL.TEXTURE_2D ? GL.TEXTURE_BINDING_2D : target === GL.TEXTURE_3D ? GL.TEXTURE_BINDING_3D : target === GL.TEXTURE_2D_ARRAY ? GL.TEXTURE_BINDING_2D_ARRAY : GL.TEXTURE_BINDING_CUBE_MAP);
const sourceSize = (source) => [source?.videoWidth || source?.naturalWidth || source?.displayWidth || source?.width || 0, source?.videoHeight || source?.naturalHeight || source?.displayHeight || source?.height || 0];

function bufferBytes(size, offset, length) {
  if (typeof size === 'number') return size;
  if (!size) return 0;
  const each = size.BYTES_PER_ELEMENT ?? 1;
  if (length) return length * each;
  if (offset) return size.byteLength - offset * each;
  return size.byteLength;
}

function texturePart(gl, target, key, bytes, shape) {
  const texture = gl.getParameter(textureBinding(target));
  if (!texture) return;
  const { textures } = ledgerOf(gl);
  if (!textures.has(texture)) textures.set(texture, { parts: new Map(), shape, owner: ownerOf() });
  const entry = textures.get(texture);
  entry.parts.set(key, bytes);
  if (key === 'storage' || key.endsWith(':0')) entry.shape = shape;
}

function install() {
  if (!GL || GL.prototype.graphicsMemoryCounted) return;
  const own = GL.prototype;
  own.graphicsMemoryCounted = true;
  const wrap = (name, count) => {
    const call = own[name];
    own[name] = function (...args) {
      const result = call.apply(this, args);
      count(this, ...args);
      return result;
    };
  };
  wrap('bufferData', (gl, target, size, usage, offset, length) => {
    const buffer = gl.getParameter(BUFFER_BINDINGS.get(target));
    if (buffer) ledgerOf(gl).buffers.set(buffer, bufferBytes(size, offset, length));
  });
  wrap('deleteBuffer', (gl, buffer) => ledgerOf(gl).buffers.delete(buffer));
  wrap('texStorage2D', (gl, target, levels, format, width, height) => {
    let bytes = 0;
    for (let l = 0; l < levels; l++) bytes += levelBytes(format, Math.max(1, width >> l), Math.max(1, height >> l));
    texturePart(gl, target, 'storage', bytes * (target === GL.TEXTURE_CUBE_MAP ? 6 : 1), `${target === GL.TEXTURE_CUBE_MAP ? 'cube ' : ''}${width}x${height} 0x${format.toString(16)}`);
  });
  wrap('texStorage3D', (gl, target, levels, format, width, height, depth) => {
    let bytes = 0;
    for (let l = 0; l < levels; l++) bytes += levelBytes(format, Math.max(1, width >> l), Math.max(1, height >> l)) * (target === GL.TEXTURE_3D ? Math.max(1, depth >> l) : depth);
    texturePart(gl, target, 'storage', bytes, `${width}x${height}x${depth} 0x${format.toString(16)}`);
  });
  wrap('texImage2D', (gl, target, level, format, ...rest) => {
    const [width, height] = rest.length >= 6 ? rest : sourceSize(rest[rest.length - 1]);
    texturePart(gl, isCubeFace(target) ? GL.TEXTURE_CUBE_MAP : target, `${target}:${level}`, levelBytes(format, width, height), `${isCubeFace(target) ? 'cube ' : ''}${width}x${height} 0x${format.toString(16)}`);
  });
  wrap('texImage3D', (gl, target, level, format, width, height, depth) => {
    texturePart(gl, target, `${target}:${level}`, levelBytes(format, width, height) * depth, `${width}x${height}x${depth} 0x${format.toString(16)}`);
  });
  wrap('compressedTexImage2D', (gl, target, level, format, width, height) => {
    texturePart(gl, isCubeFace(target) ? GL.TEXTURE_CUBE_MAP : target, `${target}:${level}`, levelBytes(format, width, height), `${width}x${height} 0x${format.toString(16)}`);
  });
  wrap('compressedTexImage3D', (gl, target, level, format, width, height, depth) => {
    texturePart(gl, target, `${target}:${level}`, levelBytes(format, width, height) * depth, `${width}x${height}x${depth} 0x${format.toString(16)}`);
  });
  wrap('generateMipmap', (gl, target) => {
    const texture = gl.getParameter(textureBinding(target));
    const entry = texture && ledgerOf(gl).textures.get(texture);
    if (!entry || entry.parts.has('storage')) return;
    const base = [...entry.parts].filter(([key]) => key.endsWith(':0')).reduce((sum, [, bytes]) => sum + bytes, 0);
    entry.parts.set('mipmaps', Math.round(base / 3));
  });
  wrap('deleteTexture', (gl, texture) => ledgerOf(gl).textures.delete(texture));
  const storage = (gl, target, samples, format, width, height) => {
    const buffer = gl.getParameter(GL.RENDERBUFFER_BINDING);
    if (buffer) ledgerOf(gl).renderbuffers.set(buffer, { bytes: levelBytes(format, width, height) * Math.max(1, samples), shape: `${width}x${height} 0x${format.toString(16)}${samples > 1 ? ` x${samples}` : ''}`, owner: ownerOf() });
  };
  wrap('renderbufferStorage', (gl, target, format, width, height) => storage(gl, target, 1, format, width, height));
  wrap('renderbufferStorageMultisample', storage);
  wrap('deleteRenderbuffer', (gl, buffer) => ledgerOf(gl).renderbuffers.delete(buffer));
}

install();

function canvasBytes(gl) {
  const { antialias, depth, stencil } = gl.getContextAttributes() ?? {};
  const pixels = gl.drawingBufferWidth * gl.drawingBufferHeight;
  const drawn = (4 + (depth || stencil ? 4 : 0)) * (antialias ? 4 : 1);
  return pixels * (drawn + (antialias ? 4 : 0) + 4);
}

const sum = (values) => [...values].reduce((total, value) => total + value, 0);
const rounded = (bytes) => Math.round((bytes / MB) * 10) / 10;

export function graphicsMemory(gl, largest = 0) {
  const ledger = ledgerOf(gl);
  const textures = [...ledger.textures.values()].map((entry) => ({ kind: 'texture', shape: entry.shape, owner: entry.owner, bytes: sum(entry.parts.values()) }));
  const renderbuffers = [...ledger.renderbuffers.values()].map((entry) => ({ kind: 'renderbuffer', ...entry }));
  const bytes = { buffers: sum(ledger.buffers.values()), textures: sum(textures.map((t) => t.bytes)), renderbuffers: sum(renderbuffers.map((r) => r.bytes)), canvas: canvasBytes(gl) };
  const total = bytes.buffers + bytes.textures + bytes.renderbuffers + bytes.canvas;
  ledger.peak = Math.max(ledger.peak, total);
  const counted = { totalMB: rounded(total), peakMB: rounded(ledger.peak), ...Object.fromEntries(Object.entries(bytes).map(([kind, value]) => [`${kind}MB`, rounded(value)])) };
  if (!largest) return counted;
  const items = [...textures, ...renderbuffers].sort((a, b) => b.bytes - a.bytes).slice(0, largest).map(({ kind, shape, owner, bytes: size }) => `${rounded(size)} MB ${kind} ${shape} (${owner})`);
  return { ...counted, largest: items };
}
