import { Euler, Matrix4, Quaternion, Vector3 } from 'three';
import { skeleton } from './contract.js';
import { renumberedTexture } from '../export/glb.mjs';

const RIGID_KEY = skeleton.rigid_parts.extras_key;
const RAD = Math.PI / 180;

const localOf = (node) => (node.matrix ? new Matrix4().fromArray(node.matrix) : new Matrix4().compose(new Vector3(...(node.translation ?? [0, 0, 0])), new Quaternion(...(node.rotation ?? [0, 0, 0, 1])), new Vector3(...(node.scale ?? [1, 1, 1]))));

function meshNodesOf(model) {
  const found = [];
  const walk = (index, parent) => {
    const node = model.nodes[index], world = parent.clone().multiply(localOf(node));
    if (node.mesh !== undefined && node.skin === undefined) found.push({ node, world });
    for (const child of node.children ?? []) walk(child, world);
  };
  for (const root of model.roots) walk(root, new Matrix4());
  return found;
}

function shifted(value, by) {
  if (Array.isArray(value)) return value.map((each) => shifted(each, by));
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).map(([key, inner]) => [key, key.endsWith('Texture') && Number.isInteger(inner?.index) ? { ...inner, index: inner.index + by } : shifted(inner, by)]));
}

export function attach(character, prop, { socket, offset = [0, 0, 0], turn = [0, 0, 0], name = 'part' }) {
  const byName = new Map(character.nodes.map((node, index) => [node.name, index]));
  let at = byName.get(socket);
  if (at === undefined) {
    const bone = skeleton.sockets.standard[socket];
    if (!bone || !byName.has(bone)) throw new Error(`no node ${socket} in the character, and it is not a standard socket of a bone it has (${Object.keys(skeleton.sockets.standard).join(', ')})`);
    at = character.nodes.push({ name: socket }) - 1;
    const holder = character.nodes[byName.get(bone)];
    holder.children = [...(holder.children ?? []), at];
  }
  const parts = meshNodesOf(prop);
  if (!parts.length) throw new Error('the prop has no still mesh to hang');
  const placing = new Matrix4().compose(new Vector3(...offset), new Quaternion().setFromEuler(new Euler(...turn.map((v) => v * RAD), 'XYZ')), new Vector3(1, 1, 1));
  const counts = { meshes: character.meshes.length, materials: character.materials?.length ?? 0, textures: character.textures?.length ?? 0, images: character.images?.length ?? 0, samplers: character.samplers?.length ?? 0 };
  character.materials = [...(character.materials ?? []), ...(prop.materials ?? []).map((material) => shifted(material, counts.textures))];
  character.textures = [...(character.textures ?? []), ...(prop.textures ?? []).map((texture) => ({ ...renumberedTexture(texture, (image) => image + counts.images), ...(texture.sampler !== undefined && { sampler: texture.sampler + counts.samplers }) }))];
  character.images = [...(character.images ?? []), ...(prop.images ?? [])];
  character.samplers = [...(character.samplers ?? []), ...(prop.samplers ?? [])];
  character.meshes.push(...prop.meshes.map((mesh) => ({ ...mesh, primitives: mesh.primitives.map((primitive) => ({ ...primitive, ...(primitive.material !== undefined && { material: primitive.material + counts.materials }) })) })));
  const taken = new Set(character.nodes.map((node) => node.name));
  const added = parts.map(({ node, world }, k) => {
    let label = parts.length === 1 ? name : `${name}_${node.name ?? k}`;
    while (taken.has(label)) label = `${label}_part`;
    taken.add(label);
    return character.nodes.push({ name: label, mesh: node.mesh + counts.meshes, matrix: placing.clone().multiply(world).toArray(), extras: { [RIGID_KEY]: socket } }) - 1;
  });
  character.nodes[at].children = [...(character.nodes[at].children ?? []), ...added];
  return { socket, nodes: added.map((index) => character.nodes[index].name), created: !byName.has(socket) };
}
