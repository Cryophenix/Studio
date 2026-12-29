import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isMainThread } from 'node:worker_threads';
import jpeg from 'jpeg-js';
import { MeshoptSimplifier } from 'meshoptimizer';
import { Matrix4, Quaternion, Vector3 } from 'three';
import { PROJECT } from '../../config.mjs';
import { writeAtomic } from '../../tools/atomic.mjs';
import { decodePng, fit } from '../../tools/png.mjs';
import { openGlb } from '../export/glb.mjs';
import { UBYTE, USHORT, data, modelOf, glbOfModel } from '../rig/gltf.js';
import { codePrint, statPrint } from './inputs.mjs';
import { isSoftPart } from '../../engine/models/softparts.js';
import { defaultJobs, runPool, serveJobs, threadsFor } from './pool.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const SELF = fileURLToPath(import.meta.url);
const OUT = PROJECT.baked;
const PARTS = join(PROJECT.content, 'kit', 'parts');
const LISTING = join(OUT, 'figures.json');
const SKELETON = JSON.parse(readFileSync(join(HERE, '..', 'rig', 'skeleton.json'), 'utf8'));
const HUMANOID = new Set(Array.isArray(SKELETON.bones) ? SKELETON.bones.map((bone) => bone.name ?? bone) : Object.keys(SKELETON.bones));
const SOCKET = /^socket_/;
const LIGHT = { skinned: { triangles: 9000, error: 0.02 }, rigid: { triangles: 900, error: 0.02 }, cell: 512 };
const ACROSS = 3;
const FIGURES_ROLE = 'figures';
const BLEND = { normal: 0.4, uv: 1.2, colour: 0.6 };
const RIGID_DRIFT = 1e-3;
const FILE = /^figure\..+\.glb$/;
const COLOUR = { isUASTC: false, qualityLevel: 200, isPerceptual: true, generateMipmap: true };

const matrixOf = ({ matrix, translation = [0, 0, 0], rotation = [0, 0, 0, 1], scale = [1, 1, 1] }) => (matrix ? new Matrix4().fromArray(matrix) : new Matrix4().compose(new Vector3(...translation), new Quaternion(...rotation), new Vector3(...scale)));
const still = (node) => matrixOf(node).elements.every((value, i) => Math.abs(value - (i % 5 === 0 ? 1 : 0)) < 1e-6);

function pixelsOf(bytes) {
  if (bytes[0] === 0x89) return decodePng(Buffer.from(bytes));
  const { width, height, data: pixels } = jpeg.decode(bytes, { useTArray: true, formatAsRGBA: true, maxMemoryUsageInMB: 1024 });
  return { width, height, pixels };
}

function sheetOf(pictures, cell) {
  const columns = Math.min(ACROSS, pictures.length), rows = Math.ceil(pictures.length / columns);
  const width = columns * cell, height = rows * cell, sheet = new Uint8Array(width * height * 4).fill(255);
  pictures.forEach((picture, n) => {
    const image = fit(picture, cell, cell), channels = image.pixels.length / (cell * cell), left = (n % columns) * cell, top = Math.floor(n / columns) * cell;
    for (let y = 0; y < cell; y++) for (let x = 0; x < cell; x++) for (let c = 0; c < 3; c++) sheet[((top + y) * width + left + x) * 4 + c] = image.pixels[(y * cell + x) * channels + Math.min(c, channels - 1)];
  });
  const place = (n) => ({ u: (n % columns) / columns, v: Math.floor(n / columns) / rows, wide: 1 / columns, tall: 1 / rows });
  return { width, height, data: sheet, cell, place };
}

async function compressed(sheet) {
  const { encodeToKTX2 } = await import('ktx2-encoder');
  return encodeToKTX2(new Uint8Array(4), { ...COLOUR, imageDecoder: async () => ({ width: sheet.width, height: sheet.height, data: sheet.data }) });
}

function movingJoints(model) {
  const [skin] = model.skins, parents = new Map(model.nodes.flatMap((node, i) => (node.children ?? []).map((child) => [child, i])));
  const inverse = skin.joints.map((_, k) => new Matrix4().fromArray(skin.inverseBindMatrices.values, k * 16)), slot = new Map(skin.joints.map((node, k) => [node, k]));
  const kept = [], renamed = new Array(skin.joints.length), at = new Matrix4();
  const moves = (node) => HUMANOID.has(model.nodes[node].name);
  skin.joints.forEach((node, k) => {
    if (moves(node)) renamed[k] = kept.push(k) - 1;
  });
  skin.joints.forEach((node, k) => {
    if (renamed[k] !== undefined) return;
    at.identity();
    let above = node;
    while (above !== undefined && !(moves(above) && slot.has(above))) {
      at.premultiply(matrixOf(model.nodes[above]));
      above = parents.get(above);
    }
    if (above === undefined) throw new Error(`the bone ${model.nodes[node].name} hangs on no bone of the skeleton`);
    const own = slot.get(above), drift = at.multiply(inverse[k]).elements.reduce((most, value, i) => Math.max(most, Math.abs(value - inverse[own].elements[i])), 0);
    if (drift > RIGID_DRIFT) throw new Error(`the bone ${model.nodes[node].name} rests ${drift.toFixed(4)} away from where it was bound`);
    renamed[k] = renamed[own];
  });
  return { renamed, joints: kept.map((k) => skin.joints[k]), inverse: Float32Array.from(kept.flatMap((k) => inverse[k].elements)) };
}

function merged(model, pieces, { sheet, joints }) {
  const count = pieces.reduce((sum, { primitive }) => sum + primitive.attributes.POSITION.values.length / 3, 0);
  const out = { position: new Float32Array(count * 3), normal: new Float32Array(count * 3), index: [], soft: new Float32Array(count), ...(sheet ? { uv: new Float32Array(count * 2) } : { colour: new Float32Array(count * 3) }), ...(joints && { joint: new Uint16Array(count * 4), weight: new Float32Array(count * 4) }) };
  // The head's painted atlas is multiplied by a linear vertex tint. Without
  // it the dragon's dark horns, for example, inherit their bright base map.
  // Leave the rest of the textured kit white and keep the existing UV error
  // metric so the same vertices survive the map reduction.
  if (sheet && pieces.some(({ primitive }) => primitive.attributes.COLOR_0)) out.colour = new Float32Array(count * 3).fill(1);
  let from = 0;
  for (const { primitive, picture, soft } of pieces) {
    const { POSITION, NORMAL, TEXCOORD_0, COLOR_0, JOINTS_0, WEIGHTS_0 } = primitive.attributes, size = POSITION.values.length / 3;
    out.position.set(POSITION.values, from * 3);
    out.soft.fill(Number(soft), from, from + size);
    out.normal.set(NORMAL.values, from * 3);
    if (sheet) {
      const { u, v, wide, tall } = sheet.place(picture), edge = 0.5 / sheet.cell;
      const stride = COLOR_0?.type === 'VEC4' ? 4 : 3;
      for (let i = 0; i < size; i++) {
        if (COLOR_0) for (let k = 0; k < 3; k++) out.colour[(from + i) * 3 + k] = COLOR_0.values[i * stride + k];
        const inside = [0, 1].map((k) => TEXCOORD_0.values[i * 2 + k]);
        if (inside.some((value) => value < -0.01 || value > 1.01)) throw new Error('its texture coordinates leave the picture');
        const [x, y] = inside.map((value) => Math.min(1 - edge, Math.max(edge, value)));
        out.uv.set([u + x * wide, v + y * tall], (from + i) * 2);
      }
    } else {
      const colour = model.materials[primitive.material]?.pbrMetallicRoughness?.baseColorFactor ?? [1, 1, 1];
      for (let i = 0; i < size; i++) out.colour.set(colour.slice(0, 3), (from + i) * 3);
    }
    if (joints) {
      for (let i = 0; i < size * 4; i++) out.joint[from * 4 + i] = joints.renamed[JOINTS_0.values[i]];
      out.weight.set(WEIGHTS_0.values, from * 4);
    }
    for (const i of primitive.indices.values) out.index.push(i + from);
    from += size;
  }
  return out;
}

function simplified(mesh, { triangles, error }) {
  const count = mesh.position.length / 3, extra = mesh.uv ?? mesh.colour, wide = mesh.uv ? 2 : 3, width = 3 + wide, blend = new Float32Array(count * width);
  for (let i = 0; i < count; i++) {
    blend.set(mesh.normal.subarray(i * 3, i * 3 + 3), i * width);
    blend.set(extra.subarray(i * wide, i * wide + wide), i * width + 3);
  }
  const weights = [BLEND.normal, BLEND.normal, BLEND.normal, ...new Array(wide).fill(mesh.uv ? BLEND.uv : BLEND.colour)];
  const source = Uint32Array.from(mesh.index), target = triangles * 3;
  if (source.length <= target) return source;
  return MeshoptSimplifier.simplifyWithAttributes(source, mesh.position, 3, blend, width, weights, null, target, error, ['Prune'])[0];
}

function compact(mesh, index) {
  const at = new Map(), used = [];
  const renumbered = Uint16Array.from(index, (i) => {
    if (!at.has(i)) at.set(i, used.push(i) - 1);
    return at.get(i);
  });
  if (used.length > 65535) throw new Error(`${used.length} points are left`);
  const kept = (values, width) => values.constructor.from({ length: used.length * width }, (_, k) => values[used[Math.floor(k / width)] * width + (k % width)]);
  return { index: renumbered, position: kept(mesh.position, 3), normal: kept(mesh.normal, 3), soft: kept(mesh.soft, 1), ...(mesh.uv && { uv: kept(mesh.uv, 2) }), ...(mesh.colour && { colour: kept(mesh.colour, 3) }), ...(mesh.joint && { joint: kept(mesh.joint, 4), weight: kept(mesh.weight, 4) }) };
}

function treeWithout(model, dropped) {
  const kept = model.nodes.map((_, i) => i).filter((i) => !dropped.has(i)), to = new Map(kept.map((i, k) => [i, k]));
  const children = (list) => list.filter((i) => to.has(i)).map((i) => to.get(i));
  const nodes = kept.map((i) => {
    const { children: own, ...node } = model.nodes[i], left = children(own ?? []);
    return { ...node, ...(left.length && { children: left }) };
  });
  return { nodes, roots: children(model.roots), to };
}

const factorsOf = ({ pbrMetallicRoughness: { metallicFactor = 1, roughnessFactor = 1 } = {} } = {}) => ({ metallicFactor, roughnessFactor });

export async function lightFigure({ name, file }) {
  await MeshoptSimplifier.ready;
  const model = modelOf(openGlb(file));
  const holders = model.nodes.flatMap((node, i) => (node.mesh === undefined ? [] : [{ i, node }]));
  if (holders.some(({ node }) => (!still(node) && holders.length > 1) || node.children?.length) || model.skins.length > 1) return { glb: null };
  if (holders.some(({ node }) => node.name.startsWith('body-'))) return { glb: null };
  const pieces = holders.flatMap(({ node }) => model.meshes[node.mesh].primitives.map((primitive) => ({ primitive, soft: isSoftPart(node.name, model.materials[primitive.material]?.name) })));
  const skinned = model.skins.length === 1;
  const textureOf = ({ primitive }) => model.materials[primitive.material]?.pbrMetallicRoughness?.baseColorTexture;
  const painted = pieces.every(textureOf);
  if (!painted && pieces.some(textureOf)) return { glb: null };
  const images = [...new Set(painted ? pieces.map((piece) => model.textures[textureOf(piece).index].source) : [])];
  for (const piece of pieces) if (painted) piece.picture = images.indexOf(model.textures[textureOf(piece).index].source);
  const sheet = painted ? sheetOf(images.map((i) => pixelsOf(model.images[i].bytes)), LIGHT.cell) : null;
  const places = sheet && Object.fromEntries(pieces.map(({ primitive, picture }) => {
    const { u, v, wide, tall } = sheet.place(picture);
    return [model.materials[primitive.material].name, [u, v, wide, tall]];
  }));
  const joints = skinned ? movingJoints(model) : null;
  const whole = merged(model, pieces, { sheet, joints }), light = compact(whole, simplified(whole, skinned ? LIGHT.skinned : LIGHT.rigid));
  const [first] = holders, dropped = new Set(holders.slice(1).map(({ i }) => i));
  if (skinned) model.skins[0].joints.forEach((node) => { if (!joints.joints.includes(node) && !SOCKET.test(model.nodes[node].name)) dropped.add(node); });
  const { nodes, roots, to } = treeWithout(model, dropped);
  nodes[to.get(first.i)] = { ...nodes[to.get(first.i)], mesh: 0, ...(skinned && { skin: 0 }) };
  const attributes = { POSITION: data(light.position, 'VEC3'), NORMAL: data(light.normal, 'VEC3'), ...(light.soft.some(Boolean) && { _SOFT: data(light.soft, 'SCALAR') }), ...(light.uv ? { TEXCOORD_0: data(light.uv, 'VEC2') } : { COLOR_0: data(light.colour, 'VEC3') }), ...(light.joint && { JOINTS_0: data(light.joint, 'VEC4', USHORT), WEIGHTS_0: data(light.weight, 'VEC4') }) };
  if (light.uv && light.colour) {
    // Opaque RGBA8 keeps the vertex stride aligned to four bytes.
    const tint = new Uint8Array(light.colour.length / 3 * 4).fill(255);
    for (let i = 0; i < light.colour.length; i++) tint[i + Math.floor(i / 3)] = Math.round(Math.max(0, Math.min(1, light.colour[i])) * 255);
    attributes.COLOR_0 = { ...data(tint, 'VEC4', UBYTE), normalized: true };
  }
  const glb = glbOfModel({
    ...model, generator: 'studio bake figures', nodes, roots, animations: [],
    extensionsUsed: sheet ? ['KHR_texture_basisu'] : [], extensionsRequired: sheet ? ['KHR_texture_basisu'] : [],
    meshes: [{ name, primitives: [{ attributes, indices: data(light.index, 'SCALAR', USHORT), material: 0 }] }],
    skins: skinned ? [{ joints: joints.joints.map((node) => to.get(node)), inverseBindMatrices: data(joints.inverse, 'MAT4') }] : [],
    materials: [{ name, ...(places && { extras: { places } }), doubleSided: pieces.some(({ primitive }) => model.materials[primitive.material]?.doubleSided) || undefined, pbrMetallicRoughness: { ...factorsOf(model.materials[pieces[0].primitive.material]), ...(sheet && { baseColorTexture: { index: 0 } }) } }],
    textures: sheet ? [{ sampler: 0, extensions: { KHR_texture_basisu: { source: 0 } } }] : [],
    samplers: sheet ? [{ magFilter: 9729, minFilter: 9987, wrapS: 33071, wrapT: 33071 }] : [],
    images: sheet ? [{ mimeType: 'image/ktx2', bytes: await compressed(sheet) }] : [],
  });
  return { glb, whole: whole.index.length / 3, triangles: light.index.length / 3, bones: joints?.joints.length ?? 0 };
}

export async function bakeFigures(log = console.log, { force = false, jobs = defaultJobs() } = {}) {
  if (!existsSync(PARTS)) return { failures: [], remade: [], said: '' };
  const began = performance.now(), before = existsSync(LISTING) ? JSON.parse(readFileSync(LISTING, 'utf8')).figures ?? {} : {}, figures = {}, failures = [], remade = [], work = [];
  mkdirSync(OUT, { recursive: true });
  for (const part of readdirSync(PARTS).filter((file) => file.endsWith('.glb')).sort()) {
    const name = basename(part, '.glb'), file = join(PARTS, part), kept = before[name], source = statPrint(file, kept?.source), stamp = `${source.print}/${codePrint(SELF)}`;
    const whole = !force && kept?.stamp === stamp && (!kept.light || existsSync(join(OUT, kept.light.file)));
    figures[name] = { stamp, source, light: whole ? kept.light : null };
    if (!whole) work.push({ name, file });
  }
  const results = await runPool(SELF, FIGURES_ROLE, work, threadsFor(work.length, jobs, 1), lightFigure);
  results.forEach(({ error, glb, whole, triangles, bones }, n) => {
    const { name } = work[n];
    if (error) {
      failures.push(`the light version of ${name}: ${error}`);
      delete figures[name];
    }
    if (error || !glb || !figures[name]) return;
    const file = `figure.${name}.glb`;
    writeAtomic(join(OUT, file), glb);
    figures[name].light = { file, version: createHash('sha1').update(glb).digest('hex').slice(0, 12), triangles, bones, bytes: glb.length };
    remade.push(`${name} ${whole}/${triangles}`);
  });
  const files = new Set(Object.values(figures).flatMap(({ light }) => light?.file ?? []));
  for (const name of readdirSync(OUT)) if (FILE.test(name) && !files.has(name)) rmSync(join(OUT, name), { force: true });
  writeAtomic(LISTING, JSON.stringify({ figures }));
  const said = `figures: ${remade.length ? `${remade.length} of ${files.size} light versions remade` : `unchanged (${files.size} light versions)`}`;
  log(`${said} (${((performance.now() - began) / 1000).toFixed(1)} s)${remade.length ? `\n  ${remade.join(', ')}` : ''}`);
  return { failures, remade, said };
}

if (!serveJobs(FIGURES_ROLE, lightFigure) && isMainThread && process.argv[1] && resolve(process.argv[1]) === SELF) {
  const { failures } = await bakeFigures(console.log, { force: process.argv.includes('--force') });
  for (const failure of failures) console.error(failure);
  if (failures.length) process.exit(1);
}
