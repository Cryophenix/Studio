const FLOAT = 5126, UINT = 5125, ARRAY = 34962, ELEMENTS = 34963;
const MIME = { jpg: 'image/jpeg', png: 'image/png' };
const ATTRIBUTES = { positions: ['POSITION', 'VEC3', 3], normals: ['NORMAL', 'VEC3', 3], uvs: ['TEXCOORD_0', 'VEC2', 2], colours: ['COLOR_0', 'VEC3', 3] };

function chunk(bytes, fill) {
  const padded = Buffer.alloc(Math.ceil(bytes.length / 4) * 4, fill);
  bytes.copy(padded);
  return padded;
}

export function glbFile({ name, generator, primitives, pictures, materials }) {
  const views = [], accessors = [], parts = [];
  let offset = 0;
  const view = (bytes, target) => {
    const padded = chunk(bytes, 0);
    views.push({ buffer: 0, byteOffset: offset, byteLength: bytes.length, ...(target ? { target } : {}) });
    parts.push(padded);
    offset += padded.length;
    return views.length - 1;
  };
  const accessor = (values, type, size, component, target) => {
    const typed = component === FLOAT ? new Float32Array(values) : new Uint32Array(values);
    const entry = { bufferView: view(Buffer.from(typed.buffer), target), componentType: component, count: values.length / size, type };
    if (type === 'VEC3' && target === ARRAY) {
      entry.min = [0, 1, 2].map((i) => values.reduce((low, v, k) => (k % 3 === i && v < low ? v : low), Infinity));
      entry.max = [0, 1, 2].map((i) => values.reduce((high, v, k) => (k % 3 === i && v > high ? v : high), -Infinity));
    }
    accessors.push(entry);
    return accessors.length - 1;
  };
  const drawn = primitives.map(({ surface, material }) => ({
    attributes: Object.fromEntries(Object.entries(ATTRIBUTES).filter(([key]) => surface[key]).map(([key, [semantic, type, size]]) => [semantic, accessor(surface[key], type, size, FLOAT, ARRAY)])),
    indices: accessor(surface.indices, 'SCALAR', 1, UINT, ELEMENTS),
    material,
  }));
  const images = Object.entries(pictures).map(([key, { bytes, kind }]) => ({ name: key, mimeType: MIME[kind], bufferView: view(bytes) }));
  const gltf = {
    asset: { version: '2.0', generator },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ name, mesh: 0 }],
    meshes: [{ name, primitives: drawn }],
    materials: materials((key) => ({ index: Object.keys(pictures).indexOf(key) })),
    samplers: [{ magFilter: 9729, minFilter: 9987, wrapS: 10497, wrapT: 10497 }],
    textures: images.map((_, source) => ({ sampler: 0, source })),
    images,
    accessors,
    bufferViews: views,
    buffers: [{ byteLength: offset }],
  };
  const text = chunk(Buffer.from(JSON.stringify(gltf), 'utf8'), 0x20), binary = Buffer.concat(parts), header = Buffer.alloc(12), textHead = Buffer.alloc(8), binaryHead = Buffer.alloc(8);
  header.writeUInt32LE(0x46546C67, 0);
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(12 + 8 + text.length + 8 + binary.length, 8);
  textHead.writeUInt32LE(text.length, 0);
  textHead.writeUInt32LE(0x4E4F534A, 4);
  binaryHead.writeUInt32LE(binary.length, 0);
  binaryHead.writeUInt32LE(0x004E4942, 4);
  return Buffer.concat([header, textHead, text, binaryHead, binary]);
}
