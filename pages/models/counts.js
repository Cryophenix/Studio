import { Box3, Matrix4, Quaternion, Vector3 } from 'three';

const MAGIC = 0x46546c67, JSON_CHUNK = 0x4e4f534a, BIN_CHUNK = 0x004e4942;
const TRIANGLES = 4, STRIP = 5, FAN = 6;
const TEXTURE_USES = { baseColorTexture: 'base colour', metallicRoughnessTexture: 'roughness and metalness', normalTexture: 'normal', occlusionTexture: 'occlusion', emissiveTexture: 'emissive' };

export function glbParts(bytes) {
  const data = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.byteLength < 20 || data.getUint32(0, true) !== MAGIC) throw new Error('not a binary glTF');
  let json = null, bin = new Uint8Array(0);
  for (let at = 12; at + 8 <= bytes.byteLength;) {
    const length = data.getUint32(at, true), type = data.getUint32(at + 4, true), body = bytes.subarray(at + 8, at + 8 + length);
    if (type === JSON_CHUNK) json = JSON.parse(new TextDecoder().decode(body));
    if (type === BIN_CHUNK) bin = body;
    at += 8 + length;
  }
  if (!json) throw new Error('no JSON chunk');
  return { json, bin };
}

function pictureSize(bytes) {
  if (!bytes || bytes.length < 30) return null;
  const data = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const text = (at, length) => String.fromCharCode(...bytes.subarray(at, at + length));
  if (data.getUint32(0) === 0x89504e47) return { width: data.getUint32(16), height: data.getUint32(20) };
  if (data.getUint16(0) === 0xffd8) {
    for (let at = 2; at + 9 < bytes.length;) {
      if (bytes[at] !== 0xff) return null;
      const marker = bytes[at + 1];
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) return { width: data.getUint16(at + 7), height: data.getUint16(at + 5) };
      at += 2 + data.getUint16(at + 2);
    }
    return null;
  }
  if (text(0, 4) === 'RIFF' && text(8, 4) === 'WEBP') {
    const kind = text(12, 4);
    if (kind === 'VP8 ') return { width: data.getUint16(26, true) & 0x3fff, height: data.getUint16(28, true) & 0x3fff };
    if (kind === 'VP8L') {
      const bits = data.getUint32(21, true);
      return { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 };
    }
    if (kind === 'VP8X') return { width: (data.getUint32(24, true) & 0xffffff) + 1, height: (data.getUint32(27, true) & 0xffffff) + 1 };
  }
  return null;
}

const localMatrix = (node) => (node.matrix ? new Matrix4().fromArray(node.matrix) : new Matrix4().compose(new Vector3(...(node.translation ?? [0, 0, 0])), new Quaternion(...(node.rotation ?? [0, 0, 0, 1])), new Vector3(...(node.scale ?? [1, 1, 1]))));

function placedNodes(json) {
  const nodes = json.nodes ?? [], out = [];
  const visit = (index, parent) => {
    const world = parent.clone().multiply(localMatrix(nodes[index]));
    out.push({ node: nodes[index], world });
    for (const child of nodes[index].children ?? []) visit(child, world);
  };
  const children = new Set(nodes.flatMap((node) => node.children ?? []));
  const roots = json.scenes?.[json.scene ?? 0]?.nodes ?? nodes.map((_, k) => k).filter((k) => !children.has(k));
  for (const root of roots) visit(root, new Matrix4());
  return out;
}

function trianglesOf(json, primitive) {
  const count = json.accessors?.[primitive.indices ?? primitive.attributes.POSITION]?.count ?? 0;
  const mode = primitive.mode ?? TRIANGLES;
  if (mode === TRIANGLES) return Math.floor(count / 3);
  if (mode === STRIP || mode === FAN) return Math.max(0, count - 2);
  return 0;
}

function texturesOf(material) {
  const found = [];
  const walk = (value, key) => {
    if (!value || typeof value !== 'object') return;
    if (Number.isInteger(value.index) && /Texture$/.test(key ?? '')) found.push({ index: value.index, use: TEXTURE_USES[key] ?? key.replace(/Texture$/, '') });
    for (const [inner, child] of Object.entries(value)) walk(child, inner);
  };
  walk(material);
  return found;
}

const imageOfTexture = (texture) => [...Object.values(texture?.extensions ?? {}).map((extension) => extension?.source), texture?.source].find(Number.isInteger);

export function hasSkeleton(json) {
  return Boolean(json.skins?.length) || (json.nodes ?? []).some((node) => node.name === 'Hips' && node.mesh === undefined);
}

export const kindWords = (kind) => (!kind ? '' : kind.clips ? `${kind.rigged ? '' : 'static, '}${kind.clips} clip${kind.clips === 1 ? '' : 's'}` : kind.rigged ? 'rigged' : '');

export function countsOf({ json, bin }, fileBytes) {
  const counts = { bytes: fileBytes, triangles: 0, vertices: 0, draws: 0, materials: 0, textures: [], box: null, nodes: (json.nodes ?? []).length, meshes: (json.meshes ?? []).length, skins: (json.skins ?? []).length, clips: (json.animations ?? []).length };
  const box = new Box3(), corner = new Vector3(), materials = new Set();
  for (const { node, world } of placedNodes(json)) {
    const mesh = json.meshes?.[node.mesh];
    if (!mesh) continue;
    const placedBy = node.skin !== undefined ? new Matrix4() : world;
    for (const primitive of mesh.primitives ?? []) {
      const position = json.accessors?.[primitive.attributes?.POSITION];
      if (!position) continue;
      counts.triangles += trianglesOf(json, primitive);
      counts.vertices += position.count;
      counts.draws += 1;
      materials.add(primitive.material ?? -1);
      if (!position.min || !position.max) continue;
      for (let k = 0; k < 8; k++) box.expandByPoint(corner.set(k & 1 ? position.max[0] : position.min[0], k & 2 ? position.max[1] : position.min[1], k & 4 ? position.max[2] : position.min[2]).applyMatrix4(placedBy));
    }
  }
  counts.materials = materials.size;
  if (!box.isEmpty()) counts.box = { min: box.min.toArray(), max: box.max.toArray(), size: box.getSize(new Vector3()).toArray() };
  const uses = new Map();
  for (const material of json.materials ?? []) for (const { index, use } of texturesOf(material)) {
    const image = imageOfTexture(json.textures?.[index]);
    if (image === undefined) continue;
    if (!uses.has(image)) uses.set(image, new Set());
    uses.get(image).add(use);
  }
  counts.textures = [...uses].sort(([a], [b]) => a - b).map(([index, used]) => {
    const image = json.images[index];
    const view = json.bufferViews?.[image.bufferView];
    const bytes = view ? bin.subarray(view.byteOffset ?? 0, (view.byteOffset ?? 0) + view.byteLength) : null;
    const size = pictureSize(bytes);
    return { name: image.name ?? image.uri ?? `image ${index}`, type: image.mimeType ?? '', bytes: bytes?.byteLength ?? null, width: size?.width ?? null, height: size?.height ?? null, uses: [...used] };
  });
  return counts;
}

const megabytes = (bytes) => (bytes >= 1e6 ? `${(bytes / 1e6).toFixed(2)} MB` : `${Math.ceil(bytes / 1e3)} kB`);
const thousands = (n) => n.toLocaleString('en-US');
const boxWords = (box) => (box ? `${box.size[0].toFixed(2)} x ${box.size[2].toFixed(2)} x ${box.size[1].toFixed(2)} m` : 'no geometry');
const textureWords = (texture) => `${texture.width && texture.height ? `${texture.width}x${texture.height}` : 'size unknown'} ${texture.type.replace('image/', '')}${texture.bytes ? ` ${megabytes(texture.bytes)}` : ''}`;

export const countRows = (counts) => [
  ['file', megabytes(counts.bytes)],
  ['triangles', thousands(counts.triangles)],
  ['vertices', thousands(counts.vertices)],
  ['draws', thousands(counts.draws)],
  ['materials', thousands(counts.materials)],
  ['textures', thousands(counts.textures.length)],
  ['box w x d x h', boxWords(counts.box)],
];

export const textureRows = (counts) => counts.textures.map((texture) => [texture.uses.join(', '), textureWords(texture), texture.name]);
