import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Box3, Matrix4, Quaternion, Vector3 } from 'three';
import { replaceWith, temporaryName, writeAtomic, writeJsonAtomic } from './atomic.mjs';
import { PROJECT } from '../config.mjs';
import { flag, numberAs, readCommand } from './cli.mjs';
import { checkoutFile, readGlb, readJson } from './files.mjs';
import { buildCatalogue } from '../catalogue/index.js';
import { sceneNodesOnDisk } from '../scene/disk.mjs';
import { Asset } from '../catalogue/asset.js';
import { cut } from './cut.mjs';
import { lighten, pictureAsPng, readPicture } from './lighten.mjs';
import { assetAt, assetFile, catalogueAt } from '../catalogue/files.mjs';

const DESIGN = PROJECT.content;
const SOURCES = PROJECT.sources;
const WORKTREE = PROJECT.worktree;
const CATALOGUE = join(DESIGN, 'catalogue');
const MATERIALS = join(DESIGN, 'materials');
const GLB = 0x46546c67;
const JSON_CHUNK = 0x4e4f534a;
const BIN_CHUNK = 0x004e4942;
const ROOT_NAME = 'intake';
const FRONT_TURN = 90;
const SIDEWAYS_GAIN = 1.15;
const TEXTURE_MOST = 1024;
const OVER_BUDGET = 1.1;
const FLAT = 0.01;
const UP = new Vector3(0, 1, 0);

function fail(message) {
  console.error(`intake: ${message}`);
  process.exit(1);
}

function writeGlb(path, gltf, bin) {
  const text = Buffer.from(JSON.stringify(gltf), 'utf8');
  const json = Buffer.concat([text, Buffer.alloc((4 - (text.length % 4)) % 4, 0x20)]);
  const binHead = Buffer.alloc(8);
  binHead.writeUInt32LE(bin.length, 0);
  binHead.writeUInt32LE(BIN_CHUNK, 4);
  const rest = bin.length ? Buffer.concat([binHead, bin]) : bin;
  const head = Buffer.alloc(20);
  head.writeUInt32LE(GLB, 0);
  head.writeUInt32LE(2, 4);
  head.writeUInt32LE(20 + json.length + rest.length, 8);
  head.writeUInt32LE(json.length, 12);
  head.writeUInt32LE(JSON_CHUNK, 16);
  writeAtomic(path, Buffer.concat([head, json, rest]));
}

function localMatrix(node) {
  if (node.matrix) return new Matrix4().fromArray(node.matrix);
  return new Matrix4().compose(
    new Vector3(...(node.translation || [0, 0, 0])),
    new Quaternion(...(node.rotation || [0, 0, 0, 1])),
    new Vector3(...(node.scale || [1, 1, 1])),
  );
}

function measure(gltf, roots, base) {
  const box = new Box3();
  let triangles = 0;
  const visit = (index, parent) => {
    const node = gltf.nodes[index];
    const world = parent.clone().multiply(localMatrix(node));
    for (const primitive of gltf.meshes?.[node.mesh]?.primitives || []) {
      const position = gltf.accessors[primitive.attributes.POSITION];
      box.union(new Box3(new Vector3(...position.min), new Vector3(...position.max)).applyMatrix4(world));
      triangles += (primitive.indices === undefined ? position.count : gltf.accessors[primitive.indices].count) / 3;
    }
    for (const child of node.children || []) visit(child, world);
  };
  for (const root of roots) visit(root, base);
  return { box, triangles: Math.round(triangles) };
}

function contentRoots(gltf) {
  const scene = gltf.scenes[gltf.scene || 0];
  const only = scene.nodes.length === 1 ? gltf.nodes[scene.nodes[0]] : null;
  if (only?.name === ROOT_NAME) return { scene, wrapper: only, roots: only.children };
  const wrapper = { name: ROOT_NAME, children: scene.nodes };
  gltf.nodes.push(wrapper);
  scene.nodes = [gltf.nodes.length - 1];
  return { scene, wrapper, roots: wrapper.children };
}

function standInBox(id) {
  const asset = buildCatalogue(sceneNodesOnDisk(), catalogueAt(DESIGN)).find((entry) => entry.id === id);
  if (!asset) fail(`no asset "${id}" in the catalogue`);
  for (const variant of asset.variants) {
    const group = asset.build(variant.params);
    if (group.userData.broken) continue;
    const box = new Box3().setFromObject(group);
    if (!box.isEmpty()) return box;
  }
  fail(`the stand-in of "${id}" has no measurable size; give "model": { "fit": { "height": <metres> } } in catalogue/${id}.json`);
}

function move(from, to) {
  try {
    renameSync(from, to);
  } catch (error) {
    if (error.code !== 'EXDEV') throw error;
    copyFileSync(from, to);
    unlinkSync(from);
  }
}

const metres = (value) => value.toFixed(2);

function pngSize(path) {
  const bytes = readFileSync(path);
  return bytes.readUInt32BE(0) === 0x89504e47 ? [bytes.readUInt32BE(16), bytes.readUInt32BE(20)] : null;
}

async function keepPicture(picture, kept) {
  if (resolve(picture) === kept && pngSize(kept)) return pngSize(kept);
  const arriving = temporaryName(kept);
  move(resolve(picture), arriving);
  if (!pngSize(arriving)) {
    try {
      writeFileSync(arriving, await pictureAsPng(readFileSync(arriving)));
    } catch (error) {
      move(arriving, resolve(picture));
      fail(`could not turn ${picture} into a PNG: ${error.message}`);
    }
  }
  replaceWith(arriving, kept);
  return pngSize(kept);
}

async function keepConcept(id, picture, note) {
  const bytes = readFileSync(resolve(picture));
  const image = `gpt/results/props/${id}.${bytes.readUInt32BE(0) === 0x89504e47 ? 'png' : 'webp'}`;
  mkdirSync(join(DESIGN, 'gpt', 'results', 'props'), { recursive: true });
  const { width, height } = await readPicture(resolve(picture));
  const kept = join(DESIGN, image);
  if (resolve(picture) !== kept) {
    const arriving = temporaryName(kept);
    move(resolve(picture), arriving);
    replaceWith(arriving, kept);
  }
  note.concept = { image, crop: [0, 0, width, height] };
}

async function intakeMaterial(name, picture) {
  if (WORKTREE) fail('materials are taken in in the main checkout');
  const notePath = join(MATERIALS, `${name}.json`);
  if (!existsSync(notePath)) fail(`no material "${name}" in the content's materials`);
  if (!picture) fail('give the downloaded image after the material name');
  const [width, height] = await keepPicture(picture, join(MATERIALS, `${name}.png`));
  const note = readJson(notePath);
  note.status = 'texture';
  writeJsonAtomic(notePath, note);
  console.log(`${name}  ${width} x ${height} px  one tile is ${note.tile} m`);
  console.log(join(MATERIALS, `${name}.png`));
}

function existingModel(id, target) {
  try {
    return checkoutFile(join(relative(PROJECT.root, DESIGN), 'assets', `${id}.glb`));
  } catch {
    fail(`no model at ${target} nor a heavy one at ${join(SOURCES, `${id}.glb`)}; give the downloaded file as the second argument (main checkout only)`);
  }
}

async function lightFrom(heavy, id, budget) {
  const { gltf } = readGlb(heavy);
  const { triangles } = measure(gltf, contentRoots(gltf).roots, new Matrix4());
  const over = budget && triangles > budget * OVER_BUDGET;
  const cutModel = over ? join(tmpdir(), `intake-${process.pid}-${id}.glb`) : null;
  const light = join(tmpdir(), `intake-${process.pid}-${id}-light.glb`);
  if (cutModel) await cut(heavy, cutModel, { triangles: budget });
  try {
    await lighten(cutModel || heavy, light, TEXTURE_MOST);
  } catch (error) {
    fail(`could not lighten ${heavy}: ${error.message}`);
  }
  if (cutModel) unlinkSync(cutModel);
  return light;
}

async function intake(id, incoming, { concept: picture, tripo, anyName, triangles: budget }) {
  if (WORKTREE && incoming) fail('a new model is taken in in the main checkout only; report the file to the orchestrator instead');
  if (incoming && !anyName && basename(incoming) !== `${id}.glb`) fail(`the model file is named ${basename(incoming)}, not ${id}.glb: it may be another asset's export. Give the right file, or add --any-name if this one is really ${id}`);
  if (incoming && !existsSync(incoming)) fail(`no file ${incoming}`);
  if (picture && !existsSync(picture)) fail(`no file ${picture}`);
  if (incoming) mkdirSync(SOURCES, { recursive: true });
  mkdirSync(CATALOGUE, { recursive: true });
  const target = join(DESIGN, 'assets', `${id}.glb`), heavy = join(SOURCES, `${id}.glb`);
  const notePath = assetFile(DESIGN, id);
  const asset = assetAt(DESIGN, id) ?? new Asset(id, { status: 'stand-in', notes: '' });
  const note = { ...asset.note };
  if (budget !== undefined) note.request = { ...note.request, triangles: budget };
  if (incoming) move(resolve(incoming), heavy);
  const light = existsSync(heavy) ? await lightFrom(heavy, id, budget ?? asset.request?.triangles) : null;
  if (!light && budget !== undefined) fail(`no heavy model at ${heavy} to cut at ${budget} triangles`);
  const delivered = light ?? existingModel(id, target);

  const wanted = { ...note.model };
  if (picture) await keepConcept(id, picture, note);

  mkdirSync(dirname(target), { recursive: true });
  const { gltf, bin } = readGlb(delivered);
  if (light) unlinkSync(light);
  const { wrapper, roots } = contentRoots(gltf);
  const fitted = (degrees) => {
    const turn = new Quaternion().setFromAxisAngle(UP, (degrees * Math.PI) / 180);
    const { box, triangles } = measure(gltf, roots, new Matrix4().makeRotationFromQuaternion(turn));
    if (box.isEmpty()) fail(`${target} holds no geometry`);
    const size = box.getSize(new Vector3());
    let scale;
    let foot = new Vector3();
    if (asset.model.fit?.height) {
      scale = asset.model.fit.height / size.y;
    } else {
      const stand = asset.size ? new Box3(new Vector3(-asset.size[0] / 2, 0, -asset.size[1] / 2), new Vector3(asset.size[0] / 2, asset.size[2], asset.size[1] / 2)) : standInBox(id);
      const room = stand.getSize(new Vector3());
      scale = Math.min(...['x', 'y', 'z'].filter((axis) => room[axis] > FLAT && size[axis] > 0).map((axis) => room[axis] / size[axis]));
      foot = new Vector3((stand.min.x + stand.max.x) / 2, stand.min.y, (stand.min.z + stand.max.z) / 2);
    }
    return { turn, box, triangles, size, scale, foot };
  };
  const frontOnX = fitted(FRONT_TURN + (asset.model.turn || 0));
  const frontOnZ = asset.model.turn === undefined && !asset.model.fit?.height ? fitted(0) : null;
  const sideways = frontOnZ && frontOnZ.scale > frontOnX.scale * SIDEWAYS_GAIN;
  const { turn, box, triangles, size, scale, foot } = sideways ? frontOnZ : frontOnX;
  const centre = new Vector3((box.min.x + box.max.x) / 2, box.min.y, (box.min.z + box.max.z) / 2);
  wrapper.translation = foot.sub(centre.multiplyScalar(scale)).toArray();
  wrapper.rotation = turn.toArray();
  wrapper.scale = [scale, scale, scale];
  writeGlb(target, gltf, bin);

  note.status = 'model';
  if (tripo) wanted.tripo = tripo;
  note.model = { ...wanted, front: sideways ? '+Z' : '+X', scale: Number(scale.toFixed(4)), size: ['x', 'z', 'y'].map((axis) => Number((size[axis] * scale).toFixed(3))), triangles };
  writeJsonAtomic(notePath, note);

  const megabytes = (statSync(target).size / 1e6).toFixed(1);
  console.log(`${id}  ${metres(size.x * scale)} x ${metres(size.z * scale)} x ${metres(size.y * scale)} m (length, depth, height)  ${triangles} triangles  ${megabytes} MB  scale ${scale.toFixed(3)}  front ${sideways ? '+Z' : '+X'}  turn ${asset.model.turn || 0}`);
  const budgetAsked = budget ?? asset.request?.triangles;
  if (light && budgetAsked && triangles > budgetAsked * OVER_BUDGET) console.log(`${id}  asked for ${budgetAsked} triangles: the cut stops before the shape drifts too far from the heavy model's`);
  if (!asset.family) console.log(`${id}  has no family: the props page shows it under "unsorted"; write one into catalogue/${id}.json, such as "family": "furniture/table"`);
  if (!(gltf.images ?? []).length) {
    const regions = spawnSync(process.execPath, [join(dirname(fileURLToPath(import.meta.url)), 'regions.mjs'), id, '--again'], { encoding: 'utf8' });
    console.log(`${id}  ${(regions.stdout || regions.stderr).trim()}`);
  }
  console.log(target);
}

const INTAKE = {
  name: 'intake',
  usage: `usage: studio intake <id> [<downloaded 2k file named <id>.glb>] [flags]
       studio intake --material <name> <downloaded image>
  <id> alone rebuilds the light model <content>/assets/<id>.glb and its catalogue fields from the heavy model in the main checkout's
  <content>/assets/source/, here or in a worktree (the light model and catalogue file are written where the command runs);
  a downloaded model or material is taken in in the main checkout only`,
  flags: [
    flag('--concept <isolated image>', "keeps the asset's isolated image as its concept"),
    flag('--tripo <model id>', "notes the Tripo model's id in the catalogue file"),
    flag('--any-name', 'takes a model file whose name is not <id>.glb'),
    flag('--triangles <n>', "cuts the heavy model to that many triangles and keeps the number as the request's budget (default the request's triangles)", { as: numberAs('takes a whole number of triangles, at least 100', (n) => Number.isInteger(n) && n >= 100) }),
    flag('--material <name>', 'takes in a picture for a material of <content>/materials instead of a model'),
  ],
  check: (options) => {
    if (!options.material && !options.args[0]) throw new Error('give an asset id');
    return options;
  },
};

const options = readCommand(INTAKE);
try {
  if (options.material) await intakeMaterial(options.material, options.args[0]);
  else await intake(options.args[0], options.args[1], options);
} catch (error) {
  fail(error.message);
}
