import { Matrix4, Vector3 } from 'three';
import { brokenIndices } from '../export/glb.mjs';
import { body, skeleton, studioName } from './contract.js';
import { localOf, rigid, treeOf, worldsOf } from './source.js';

const RATE = skeleton.clips.sample_rate;
const FRAME_DEG = 2;
const BIND_TOLERANCE = 1e-3;
const TIME_TOLERANCE = 1e-3;
const MOST_BETWEEN = 1 / 3;
const FACING_DEG = 20;
const HEIGHT_M = [0.3, 5];
const PART_SHARE = 0.5;
const WEIGHT_TOLERANCE = 0.01;
export const isPart = (meshHeight, skeletonHeight) => meshHeight < skeletonHeight * PART_SHARE;
const extraName = new RegExp(skeleton.extras.name);
const socketName = new RegExp(skeleton.sockets.name);
const RIGID_KEY = skeleton.rigid_parts.extras_key;

const degrees = (a, b) => (Math.acos(Math.min(1, Math.max(-1, a.clone().normalize().dot(b.clone().normalize())))) * 180) / Math.PI;
const isIdentity = (node) => !node.matrix && !(node.translation ?? []).some((x) => Math.abs(x) > 1e-6) && Math.abs(Math.abs(node.rotation?.[3] ?? 1) - 1) < 1e-6 && !(node.scale ?? []).some((x) => Math.abs(x - 1) > 1e-6);

function offRate(times) {
  const near = (a, b) => Math.abs(a - b) < TIME_TOLERANCE;
  const last = times.length - 1;
  let grid = 0, between = 0;
  for (let k = 1; k <= last; k++) {
    const below = grid / RATE;
    const above = (grid + 1) / RATE;
    if (near(times[k], above)) grid++;
    else if (k < last && near(times[k], (below + above) / 2) && near(times[k + 1], above)) between++;
    else if (k !== last || times[k] <= times[k - 1] || times[k] >= above) return { fault: `a key at ${times[k].toFixed(4)} s` };
  }
  if (between > times.length * MOST_BETWEEN) return { warning: `${between} of its ${times.length} keys sit halfway between samples, over ${Math.round(MOST_BETWEEN * 100)} %` };
  return {};
}

const jointNames = (json) => (json.skins?.[0]?.joints ?? []).map((joint) => json.nodes[joint]?.name ?? '');
const REQUIRED_BELOW_HIPS = skeleton.bones.filter((bone) => bone.required && bone.name !== 'Hips').map((bone) => bone.name);
const missingOnlyHips = (json) => {
  const names = new Set(jointNames(json));
  return names.size > 0 && REQUIRED_BELOW_HIPS.every((name) => names.has(name));
};
const partShaped = (json) => json.skins?.length === 1 && jointNames(json).some((name) => body.has(name)) && !missingOnlyHips(json);

function checkPart(src, facts) {
  const { json } = src;
  const faults = [];
  const names = jointNames(json);
  const unknown = names.filter((name) => !body.has(name) && (!extraName.test(name) || studioName(name) !== name));
  if (unknown.length) faults.push(`${unknown.length} joints are neither body bones nor extra bones by name: ${unknown.slice(0, 6).map((name) => (studioName(name) !== name ? `${name} (rig intake names it ${studioName(name)})` : name)).join(', ')}`);
  const twice = names.filter((name, k) => names.indexOf(name) !== k);
  if (twice.length) faults.push(`joints named twice: ${[...new Set(twice)].join(', ')}`);
  let vertices = 0;
  for (const node of json.nodes ?? []) {
    if (node.mesh === undefined || node.skin === undefined) continue;
    facts.mesh = true;
    (json.meshes[node.mesh].primitives ?? []).forEach((primitive, p) => {
      const where = `${node.name ?? `mesh ${node.mesh}`} primitive ${p}`;
      const { JOINTS_0: jointsAt, WEIGHTS_0: weightsAt } = primitive.attributes;
      if (jointsAt === undefined || weightsAt === undefined) {
        faults.push(`${where}: skinned without JOINTS_0 and WEIGHTS_0`);
        return;
      }
      const joints = src.read(jointsAt).values, weights = src.read(weightsAt).values;
      let outside = 0, unweighed = 0;
      for (let v = 0; v < weights.length; v += 4) {
        let sum = 0;
        for (let c = 0; c < 4; c++) {
          if (weights[v + c] > 0 && joints[v + c] >= names.length) outside++;
          sum += weights[v + c];
        }
        if (Math.abs(sum - 1) > WEIGHT_TOLERANCE) unweighed++;
      }
      vertices += weights.length / 4;
      if (outside) faults.push(`${where}: ${outside} weights go to joints the skin does not have (it has ${names.length})`);
      if (unweighed) faults.push(`${where}: ${unweighed} vertices whose weights do not add up to 1`);
    });
  }
  if (!facts.mesh) faults.push('a skin and no skinned mesh: nothing to judge as a part');
  Object.assign(facts, { part: true, joints: names.length, bones: names.filter((name) => body.has(name)).length, vertices });
  return { faults, warnings: [], facts };
}

export function checkRig(src) {
  const { json } = src;
  const faults = [];
  const warnings = [];
  const tree = treeOf(json);
  const nodes = json.nodes ?? [];
  const skins = json.skins ?? [];
  const facts = { bones: 0, extras: [], sockets: [], helpers: [], clips: (json.animations ?? []).length, mesh: false };
  const broken = brokenIndices(json);
  if (broken.length) return { faults: broken, warnings, facts };
  if (skins.length > 1) faults.push(`${skins.length} skins: a character has one`);
  const hips = tree.order.filter((index) => nodes[index].name === 'Hips');
  if (!hips.length && partShaped(json)) return checkPart(src, facts);
  if (hips.length !== 1) {
    faults.push(hips.length ? 'two nodes named Hips' : `no node named Hips: not on the Studio skeleton (run rig intake)${missingOnlyHips(json) ? '; its skin holds every other required bone, so it is a character that lost its Hips, not a part' : ''}`);
    return { faults, warnings, facts };
  }
  const hipsIndex = hips[0];
  for (let at = tree.parent.get(hipsIndex); at !== undefined; at = tree.parent.get(at)) if (!isIdentity(nodes[at])) faults.push(`${nodes[at].name ?? `node ${at}`} above Hips carries a transform`);
  const skeletonNodes = [];
  const walk = (index) => {
    if (nodes[index].mesh !== undefined) return;
    skeletonNodes.push(index);
    for (const child of nodes[index].children ?? []) walk(child);
  };
  walk(hipsIndex);
  const joints = new Set(skins[0]?.joints ?? []);
  const world = worldsOf(tree, (index) => localOf(nodes[index]));
  const rest = new Map(skeletonNodes.map((index) => [index, rigid(world.get(index))]));
  const byName = new Map();
  const kindOf = new Map();
  for (const index of skeletonNodes) {
    const node = nodes[index];
    const name = node.name ?? '';
    if (byName.has(name)) faults.push(`two nodes named ${name}`);
    byName.set(name, index);
    if (node.matrix) faults.push(`${name} is given as a matrix, not translation and rotation`);
    if ((node.scale ?? []).some((x) => Math.abs(x - 1) > 1e-6)) faults.push(`${name} carries a scale`);
    const helper = skins.length && !joints.has(index) && index !== hipsIndex;
    kindOf.set(index, body.has(name) ? 'body' : socketName.test(name) ? 'socket' : !extraName.test(name) ? 'bad' : helper ? 'helper' : 'extra');
  }
  const named = (list) => `${list.slice(0, 6).join(', ')}${list.length > 6 ? ` and ${list.length - 6} more` : ''}`;
  const bad = skeletonNodes.filter((index) => kindOf.get(index) === 'bad').map((index) => nodes[index].name ?? `node ${index}`);
  if (bad.length) faults.push(`${bad.length} nodes are neither body bones, extra bones, helpers nor sockets by name:${named(bad.map((name) => (studioName(name) !== name ? `${name} (rig intake names it ${studioName(name)})` : name)))}`);
  const parentName = (index) => nodes[tree.parent.get(index)]?.name ?? null;
  for (const index of skeletonNodes) {
    const name = nodes[index].name;
    const kind = kindOf.get(index);
    const parentKind = kindOf.get(tree.parent.get(index));
    if (kind === 'body') {
      if (index !== hipsIndex && parentName(index) !== body.get(name).parent) faults.push(`${name} hangs on ${parentName(index)}, the skeleton wants ${body.get(name).parent}`);
      if (skins.length && !joints.has(index)) faults.push(`${name} is not a joint of the skin`);
    }
    if (kind === 'extra') {
      if (!['body', 'extra'].includes(parentKind)) faults.push(`extra bone ${name} hangs on ${parentName(index)}, not on a body or extra bone`);
      facts.extras.push(name);
    }
    if (kind === 'socket') {
      if (!['body', 'extra'].includes(parentKind)) faults.push(`socket ${name} hangs on ${parentName(index)}, not on a body or extra bone`);
      if (joints.has(index)) faults.push(`socket ${name} is a joint of the skin: a socket carries no weight`);
      facts.sockets.push(name);
    }
    if (kind === 'helper') facts.helpers.push(name);
  }
  const aboveHips = new Set();
  for (let at = tree.parent.get(hipsIndex); at !== undefined; at = tree.parent.get(at)) aboveHips.add(at);
  const inSkeleton = new Set(skeletonNodes);
  for (const index of tree.order) if (!inSkeleton.has(index) && !aboveHips.has(index) && nodes[index].mesh === undefined) facts.helpers.push(nodes[index].name ?? `node ${index}`);
  const clashing = tree.order.filter((index) => nodes[index].mesh !== undefined && byName.has(nodes[index].name)).map((index) => nodes[index].name);
  if (clashing.length) faults.push(`mesh nodes named like a skeleton node (a player finding one by name gets the other; rig intake renames them): ${named(clashing)}`);
  const missing = skeleton.bones.filter((bone) => bone.required && !byName.has(bone.name)).map((bone) => bone.name);
  if (missing.length) faults.push(`missing ${missing.length} required bones: ${named(missing)}`);
  facts.bones = skeleton.bones.filter((bone) => byName.has(bone.name)).length;
  if (missing.length) return { faults, warnings, facts };

  if (skins.length) {
    const skin = skins[0];
    const ibm = skin.inverseBindMatrices === undefined ? null : src.read(skin.inverseBindMatrices).values;
    const unbound = skin.joints.filter((joint, k) => {
      const product = (ibm ? new Matrix4().fromArray(ibm, k * 16) : new Matrix4()).premultiply(world.get(joint));
      return product.elements.some((value, i) => Math.abs(value - (i % 5 === 0 ? 1 : 0)) > BIND_TOLERANCE);
    }).map((joint) => nodes[joint].name);
    if (unbound.length) faults.push(`${unbound.length} joints have an inverse bind matrix that does not match their rest (the rest pose must be the node pose): ${named(unbound)}`);
  }

  const at = (name) => rest.get(byName.get(name))?.p;
  const axisOf = (name, axis) => axis.clone().applyQuaternion(rest.get(byName.get(name)).q);
  for (const bone of skeleton.bones) {
    if (!byName.has(bone.name)) continue;
    const aim = bone.aim && byName.has(bone.aim) ? bone.aim : null;
    const parentY = bone.parent && byName.has(bone.parent) ? axisOf(bone.parent, new Vector3(0, 1, 0)) : new Vector3(...bone.dir);
    const line = aim ? at(aim).clone().sub(at(bone.name)) : parentY;
    if (aim) {
      const off = degrees(line, new Vector3(...bone.dir));
      if (off > bone.tolerance_deg) faults.push(`${bone.name} points ${off.toFixed(1)} degrees from the T-pose direction (tolerance ${bone.tolerance_deg})`);
    }
    const y = axisOf(bone.name, new Vector3(0, 1, 0));
    const yOff = degrees(y, line);
    if (yOff > FRAME_DEG) faults.push(`${bone.name}: its local +Y is ${yOff.toFixed(1)} degrees off its line to ${aim ?? 'its parent line'}`);
    const roll = new Vector3(...bone.roll);
    const wanted = roll.clone().addScaledVector(y, -roll.dot(y));
    if (wanted.length() > 0.1) {
      const rollOff = degrees(axisOf(bone.name, new Vector3(0, 0, 1)), wanted);
      if (rollOff > skeleton.roll_tolerance_deg) faults.push(`${bone.name}: its roll (local +Z) is ${rollOff.toFixed(1)} degrees off (tolerance ${skeleton.roll_tolerance_deg})`);
    }
  }

  const left = at('LeftArm').clone().sub(at('RightArm'));
  const up = at('Head').clone().sub(at('Hips'));
  const front = left.clone().cross(up);
  if (degrees(left, new Vector3(1, 0, 0)) > FACING_DEG) faults.push(`the character's left is not on +X (left arm minus right arm points ${left.toArray().map((x) => x.toFixed(2)).join(' ')})`);
  if (degrees(up, new Vector3(0, 1, 0)) > FACING_DEG) faults.push('Y is not up: the head is not above the hips');
  if (degrees(front, new Vector3(0, 0, 1)) > FACING_DEG) faults.push('the character does not face +Z');
  const hipsAt = at('Hips');
  const tolerance = skeleton.placement.tolerance_m;
  if (Math.hypot(hipsAt.x, hipsAt.z) > tolerance) faults.push(`Hips is at x ${hipsAt.x.toFixed(3)} z ${hipsAt.z.toFixed(3)}, not over the origin`);

  facts.rigidParts = [];
  for (const index of tree.order) {
    const node = nodes[index];
    const asked = node.extras?.[RIGID_KEY];
    if (node.mesh === undefined || node.skin !== undefined || asked === undefined) continue;
    const name = node.name ?? `mesh ${node.mesh}`;
    facts.rigidParts.push(`${name} on ${asked}`);
    if (!byName.has(asked)) faults.push(`rigid part ${name} hangs on ${asked} by its glTF extras: the skeleton has no such bone or socket`);
    else if (tree.parent.get(index) !== byName.get(asked)) faults.push(`rigid part ${name} names ${asked} in its glTF extras but hangs on ${parentName(index) ?? 'the scene'}`);
  }

  let low = Infinity;
  let high = -Infinity;
  for (const index of tree.order) {
    const node = nodes[index];
    if (node.mesh === undefined || node.skin === undefined) continue;
    facts.mesh = true;
    if (node.skin !== 0) faults.push(`${node.name}: skinned to skin ${node.skin}, not the one skin`);
    if (!isIdentity(node) || tree.parent.has(index) && !isIdentity(nodes[tree.parent.get(index)])) faults.push(`${node.name}: a skinned mesh node carries a transform`);
    for (const primitive of json.meshes[node.mesh].primitives) {
      const accessor = json.accessors[primitive.attributes.POSITION];
      if (accessor.min && accessor.max) {
        low = Math.min(low, accessor.min[1]);
        high = Math.max(high, accessor.max[1]);
      } else {
        const { values } = src.read(primitive.attributes.POSITION);
        for (let i = 1; i < values.length; i += 3) {
          low = Math.min(low, values[i]);
          high = Math.max(high, values[i]);
        }
      }
    }
  }
  const skeletonHeight = +((at('HeadTop_End') ?? at('Head'))?.y ?? 0).toFixed(3);
  facts.part = facts.mesh && isPart(high - low, skeletonHeight);
  if (facts.mesh && !facts.part) {
    if (Math.abs(low) > tolerance) faults.push(`the lowest rest vertex is at y ${low.toFixed(3)}, not on the ground`);
    facts.height = +(high - low).toFixed(3);
  } else facts.height = skeletonHeight;
  if (facts.height < HEIGHT_M[0] || facts.height > HEIGHT_M[1]) faults.push(`${facts.height} m tall: not in metres`);

  const keyed = skeletonNodes.filter((index) => kindOf.get(index) === 'body' || kindOf.get(index) === 'extra');
  for (const animation of json.animations ?? []) {
    const name = animation.name ?? 'a clip';
    const rotated = new Set();
    let moved = false;
    const said = new Set();
    let warned = null;
    const once = (text) => {
      if (said.has(text)) return;
      said.add(text);
      faults.push(`clip ${name}: ${text}`);
    };
    for (const channel of animation.channels) {
      const node = channel.target.node;
      const sampler = animation.samplers[channel.sampler];
      if ((sampler.interpolation ?? 'LINEAR') !== 'LINEAR') once(`${sampler.interpolation} keys, not LINEAR`);
      if (channel.target.path === 'scale') once('keys scale');
      if (channel.target.path === 'translation') {
        if (node === hipsIndex) moved = true;
        else if (kindOf.get(node) !== 'extra' && kindOf.get(node) !== 'socket') once(`keys translation on ${nodes[node]?.name}, only Hips, extra bones and sockets may move`);
      }
      if (channel.target.path === 'rotation') rotated.add(node);
      const times = src.read(sampler.input).values;
      if (Math.abs(times[0]) > TIME_TOLERANCE) once(`starts at ${times[0].toFixed(3)} s, not 0`);
      const { fault, warning } = offRate(times);
      if (fault) once(`not sampled at ${RATE} a second (${fault})`);
      if (warning && !warned) warned = `clip ${name}: not sampled at ${RATE} a second (${warning})`;
    }
    if (warned) warnings.push(warned);
    const missing = keyed.filter((index) => !rotated.has(index));
    if (missing.length) once(`no rotation keys on ${missing.length} bones (${missing.slice(0, 4).map((index) => nodes[index].name).join(', ')}${missing.length > 4 ? ' ...' : ''})`);
    if (!moved) once('no translation keys on Hips');
  }
  return { faults, warnings, facts };
}
