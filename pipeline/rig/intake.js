import { Matrix3, Matrix4, Quaternion, Vector3 } from 'three';
import { USHORT, UINT, data, imagesOf } from './gltf.js';
import { studioSkeleton, localsOf } from './build.js';
import { convertClips, legLength } from './clips.js';
import { sourceRig, worldsOf, localOf, rigid } from './source.js';
import { skeleton, studioName, uniqueNames } from './contract.js';
import { askedOf, itemNamed, separateRigs } from './apart.js';
import { isPart } from './check.js';

const STRAY_WEIGHT = 0.1;
const SKIN_ATTRIBUTES = /^(JOINTS|WEIGHTS)_\d+$/;
const RIGID_KEY = skeleton.rigid_parts.extras_key;

function askedBone(rig, index) {
  for (let at = index; at !== undefined && !rig.boneAt.has(at); at = rig.tree.parent.get(at)) {
    const asked = askedOf(rig.tree.nodes[at]);
    if (asked) return asked;
  }
  return null;
}

function influences(primitive, read) {
  const sets = [];
  for (let k = 0; primitive.attributes[`JOINTS_${k}`] !== undefined; k++) sets.push([read(primitive.attributes[`JOINTS_${k}`]).values, read(primitive.attributes[`WEIGHTS_${k}`]).values]);
  return sets;
}

function skinPrimitive({ primitive, read, joints, weightTo, rig, faults, stray, toScene }) {
  const position = read(primitive.attributes.POSITION);
  const count = position.count;
  const sets = influences(primitive, read);
  const perVertex = [];
  const onto = new Map();
  let apart = 0;
  for (let v = 0; v < count; v++) {
    const total = new Map();
    for (const [jointSet, weightSet] of sets) {
      for (let c = 0; c < 4; c++) {
        const w = weightSet[v * 4 + c];
        if (w <= 0) continue;
        const node = joints[jointSet[v * 4 + c]];
        const bone = rig.boneAt.get(node);
        const item = bone ? weightTo(bone) : null;
        if (!item) {
          const kind = bone ? rig.kinds.get(bone.index).kind : 'outside';
          const name = rig.tree.nodes[node].name;
          if (kind === 'apart') {
            apart++;
            onto.set(node, (onto.get(node) ?? 0) + w);
          } else if (w > STRAY_WEIGHT) faults.add(`${name} carries skin weight but is ${kind === 'drop' ? 'dropped' : kind === 'above' ? 'above the hips' : kind}`);
          else stray.set(name, (stray.get(name) ?? 0) + 1);
          continue;
        }
        total.set(item, (total.get(item) ?? 0) + w);
      }
    }
    perVertex.push([...total].sort((a, b) => b[1] - a[1]).slice(0, 4));
  }
  if (apart && apart >= count * 0.5) return { apart: true, onto };
  const matrix = toScene;
  const normalMatrix = new Matrix3().getNormalMatrix(matrix);
  const linear = new Matrix3().setFromMatrix4(matrix);
  const get = (name) => (primitive.attributes[name] !== undefined ? read(primitive.attributes[name]) : null);
  const normal = get('NORMAL');
  const tangent = get('TANGENT');
  const positions = new Float32Array(count * 3);
  const normals = normal ? new Float32Array(count * 3) : null;
  const tangents = tangent ? new Float32Array(count * 4) : null;
  const targets = (primitive.targets ?? []).map((target) => Object.fromEntries(Object.entries(target).filter(([name]) => name === 'POSITION' || name === 'NORMAL').map(([name, index]) => [name, { from: read(index).values, to: new Float32Array(count * 3) }])));
  const v = new Vector3();
  const sum = new Vector3();
  const part = new Vector3();
  for (let i = 0; i < count; i++) {
    const list = perVertex[i];
    const weightSum = list.reduce((s, [, w]) => s + w, 0) || 1;
    const place = (from, into, at, asPoint, base) => {
      v.fromArray(from, at);
      if (base === 'normal') v.applyMatrix3(normalMatrix).normalize();
      else if (asPoint) v.applyMatrix4(matrix);
      else v.applyMatrix3(linear);
      sum.set(0, 0, 0);
      for (const [item, w] of list) {
        part.copy(v);
        if (asPoint) part.applyMatrix4(item.turn);
        else part.applyMatrix3(item.turnLinear);
        sum.addScaledVector(part, w / weightSum);
      }
      if (!list.length) sum.copy(v);
      if (base === 'normal') sum.normalize();
      into[at] = sum.x;
      into[at + 1] = sum.y;
      into[at + 2] = sum.z;
    };
    place(position.values, positions, i * 3, true);
    if (normal) place(normal.values, normals, i * 3, false, 'normal');
    if (tangent) {
      const from = Float32Array.from([tangent.values[i * 4], tangent.values[i * 4 + 1], tangent.values[i * 4 + 2]]);
      const into = new Float32Array(3);
      place(from, into, 0, false, 'normal');
      tangents.set([into[0], into[1], into[2], tangent.values[i * 4 + 3]], i * 4);
    }
    for (const target of targets) {
      if (target.POSITION) place(target.POSITION.from, target.POSITION.to, i * 3, false);
      if (target.NORMAL) place(target.NORMAL.from, target.NORMAL.to, i * 3, false);
    }
  }
  return { positions, normals, tangents, perVertex, targets };
}

function facingSaid({ turn, snapped, off }) {
  if (!snapped) return `measured, ${off.toFixed(1)} degrees from any axis, that turn applied`;
  const degrees = Math.round((2 * Math.acos(Math.min(1, Math.abs(turn.w))) * 180) / Math.PI);
  const kept = off < 0.5 ? '' : `, the ${off.toFixed(1)} degrees it stands off the axes kept`;
  return `${degrees ? `turned ${degrees} degrees onto the axes` : 'as delivered'}${kept}`;
}

function keptHelpers({ rig, studio, sceneWorld, final, finalWorld, nodes, roots, taken }) {
  const { tree } = rig;
  const holding = new Set();
  for (const index of tree.order) {
    if (tree.nodes[index].mesh === undefined && !rig.boneAt.get(index)?.joint) continue;
    for (let at = index; at !== undefined && !holding.has(at); at = tree.parent.get(at)) holding.add(at);
  }
  const inPart = (index) => {
    for (let at = index; at !== undefined; at = tree.parent.get(at)) if (rig.kinds.get(at)?.kind === 'apart') return true;
    return false;
  };
  const isHelper = (index) => {
    if (holding.has(index) || tree.nodes[index].mesh !== undefined) return false;
    return !rig.boneAt.has(index) || (rig.kinds.get(index).kind === 'helper' && !inPart(index));
  };
  const kept = new Map();
  const names = [];
  for (const index of tree.order) {
    if (!isHelper(index)) continue;
    let parent = null;
    let item = null;
    for (let at = tree.parent.get(index); at !== undefined; at = tree.parent.get(at)) {
      if (kept.has(at)) {
        parent = kept.get(at);
        item = parent.item;
        break;
      }
      if (studio.itemOfSource.has(at)) {
        item = studio.itemOfSource.get(at);
        break;
      }
    }
    const sceneOf = rig.scene.get(index) ?? sceneWorld.get(index);
    const world = rigid(final.clone().multiply(item ? item.turn : new Matrix4()).multiply(rig.normalise).multiply(sceneOf));
    const above = parent ? parent.world : item ? finalWorld(item) : { p: new Vector3(), q: new Quaternion() };
    const inverse = above.q.clone().invert();
    const [name] = uniqueNames([studioName(tree.nodes[index].name ?? `node${index}`)], taken);
    taken.add(name);
    const k = nodes.length;
    const extras = tree.nodes[index].extras;
    nodes.push({ name, translation: world.p.clone().sub(above.p).applyQuaternion(inverse).toArray(), rotation: inverse.multiply(world.q).normalize().toArray(), ...(extras ? { extras } : {}) });
    if (parent) (nodes[parent.k].children ??= []).push(k);
    else if (item) (nodes[studio.ordered.indexOf(item)].children ??= []).push(k);
    else roots.push(k);
    kept.set(index, { k, world, item });
    names.push(name);
  }
  return names;
}

export async function intake(src, { family, height, keepClips, withParts = true }) {
  const rig = sourceRig(src, { family });
  const faults = new Set(rig.faults);
  const report = { family: rig.family };
  if (faults.size) return { faults: [...faults], report };
  const studio = studioSkeleton(rig);
  for (const item of studio.items.values()) item.turnLinear = new Matrix3().setFromMatrix4(item.turn);
  const { json, read } = { json: src.json, read: src.read };
  const jointItems = studio.ordered.filter((item) => item.kind !== 'socket');
  const jointIndex = new Map(jointItems.map((item, k) => [item, k]));
  const names = new Map();
  for (const item of studio.ordered) {
    if (names.has(item.name)) faults.add(`two bones would be named ${item.name}: ${names.get(item.name).source?.name} and ${item.source?.name}`);
    names.set(item.name, item);
  }

  const meshes = [];
  const leftOut = [];
  const stray = new Map();
  let low = Infinity;
  let high = -Infinity;
  for (const index of rig.tree.order) {
    const node = json.nodes[index];
    if (node.mesh === undefined || node.skin === undefined) continue;
    const joints = json.skins[node.skin].joints;
    const toScene = rig.normalise.clone().multiply(rig.skinSpace.get(node.skin));
    const primitives = [];
    for (const primitive of json.meshes[node.mesh].primitives) {
      const skinned = skinPrimitive({ primitive, read, joints, weightTo: studio.weightTo, rig, faults, stray, toScene });
      if (skinned.apart) {
        leftOut.push({ name: node.name ?? `mesh ${node.mesh}`, mesh: json.meshes[node.mesh], primitive, joints, toScene, onto: skinned.onto });
        continue;
      }
      for (let i = 1; i < skinned.positions.length; i += 3) {
        low = Math.min(low, skinned.positions[i]);
        high = Math.max(high, skinned.positions[i]);
      }
      primitives.push({ primitive, skinned });
    }
    if (primitives.length) meshes.push({ node, name: node.name ?? json.meshes[node.mesh].name, mesh: json.meshes[node.mesh], primitives });
  }
  if (!meshes.length) faults.add('no skinned mesh on the body');
  if (rig.map.traps.includes('height_normalised') && !height) faults.add(`the ${rig.family} family delivers no true height: give --height <metres>`);
  if (faults.size) return { faults: [...faults], report };

  const skeletonTop = (studio.items.get('HeadTop_End') ?? studio.items.get('Head')).p.y;
  const part = isPart(high - low, skeletonTop);
  if (part) report.part = 'the mesh is under half the skeleton\'s height: a part, placed and sized by its skeleton, not by its own mesh';
  const measured = part ? skeletonTop : high - low;
  const scale = height ? height / measured : 1;
  const hipsAt = studio.items.get('Hips').p;
  const offset = new Vector3(-hipsAt.x * scale, part ? 0 : -low * scale, -hipsAt.z * scale);
  const place = (p) => p.clone().multiplyScalar(scale).add(offset);
  const finalWorld = (item) => ({ p: place(item.p), q: item.frame.clone() });
  const locals = localsOf(studio.ordered, finalWorld);

  const nodes = [];
  const roots = [];
  const hipsSource = studio.items.get('Hips').source.index;
  const aboveHips = [];
  for (let at = rig.tree.parent.get(hipsSource); at !== undefined; at = rig.tree.parent.get(at)) aboveHips.unshift(at);
  const extrasOf = (item) => {
    const own = item.source ? json.nodes[item.source.index].extras : undefined;
    if (item.source?.index !== hipsSource) return own;
    const merged = Object.assign({}, ...aboveHips.map((index) => json.nodes[index].extras ?? {}), own ?? {});
    return Object.keys(merged).length ? merged : undefined;
  };
  studio.ordered.forEach((item, k) => {
    const local = locals[k];
    const extras = extrasOf(item);
    nodes.push({ name: item.name, translation: local.p.toArray().map((x) => +x.toFixed(6)), rotation: local.q.toArray().map((x) => +x.toFixed(7)), ...(extras ? { extras } : {}) });
  });
  const taken = new Set(nodes.map((node) => node.name));
  const renamed = [];
  const meshNodeName = (name) => {
    if (name === undefined) return undefined;
    const [safe] = uniqueNames([name], taken);
    taken.add(safe);
    if (safe !== name) renamed.push(`${name} (mesh node) named ${safe}`);
    return safe;
  };
  studio.ordered.forEach((item, k) => {
    if (item.parent) (nodes[studio.ordered.indexOf(item.parent)].children ??= []).push(k);
    else roots.push(k);
  });
  for (const node of nodes) {
    const [x, y, z, w] = node.rotation;
    const length = Math.hypot(x, y, z, w);
    node.rotation = [x / length, y / length, z / length, w / length];
  }
  const inverseBinds = new Float32Array(jointItems.length * 16);
  jointItems.forEach((item, k) => {
    const world = finalWorld(item);
    new Matrix4().compose(world.p, world.q, new Vector3(1, 1, 1)).invert().toArray(inverseBinds, k * 16);
  });
  const skin = { name: 'studio', joints: jointItems.map((item) => studio.ordered.indexOf(item)), skeleton: studio.ordered.indexOf(studio.items.get('Hips')), inverseBindMatrices: data(inverseBinds, 'MAT4') };

  const outMeshes = [];
  for (const { node, name, mesh, primitives } of meshes) {
    const outPrimitives = primitives.map(({ primitive, skinned }) => {
      const count = skinned.positions.length / 3;
      for (let i = 0; i < skinned.positions.length; i += 3) {
        const at = place(new Vector3().fromArray(skinned.positions, i));
        skinned.positions.set([at.x, at.y, at.z], i);
      }
      const jointsOut = new Uint16Array(count * 4);
      const weightsOut = new Float32Array(count * 4);
      skinned.perVertex.forEach((list, i) => {
        const sum = list.reduce((s, [, w]) => s + w, 0);
        if (!list.length) {
          jointsOut[i * 4] = jointIndex.get(studio.items.get('Hips'));
          weightsOut[i * 4] = 1;
          return;
        }
        list.forEach(([item, w], c) => {
          jointsOut[i * 4 + c] = jointIndex.get(item);
          weightsOut[i * 4 + c] = w / sum;
        });
      });
      const attributes = {};
      for (const [semantic, index] of Object.entries(primitive.attributes)) {
        if (SKIN_ATTRIBUTES.test(semantic) || ['POSITION', 'NORMAL', 'TANGENT'].includes(semantic)) continue;
        const values = read(index);
        attributes[semantic] = data(values.values, values.type);
      }
      attributes.POSITION = data(skinned.positions, 'VEC3');
      if (skinned.normals) attributes.NORMAL = data(skinned.normals, 'VEC3');
      if (skinned.tangents) attributes.TANGENT = data(skinned.tangents, 'VEC4');
      attributes.JOINTS_0 = data(jointsOut, 'VEC4', USHORT);
      attributes.WEIGHTS_0 = data(weightsOut, 'VEC4');
      const out = { attributes, ...(primitive.material !== undefined ? { material: primitive.material } : {}), ...(primitive.mode !== undefined ? { mode: primitive.mode } : {}), ...(primitive.extras ? { extras: primitive.extras } : {}) };
      if (primitive.indices !== undefined) out.indices = data(read(primitive.indices).values, 'SCALAR', UINT);
      if (skinned.targets.length) out.targets = skinned.targets.map((target) => Object.fromEntries(Object.entries(target).map(([semantic, { to }]) => [semantic, data(semantic === 'POSITION' ? to.map((x) => x * scale) : to, 'VEC3')])));
      return out;
    });
    outMeshes.push({ name: mesh.name ?? name, primitives: outPrimitives, ...(mesh.weights ? { weights: mesh.weights } : {}), ...(mesh.extras ? { extras: mesh.extras } : {}) });
    roots.push(nodes.length);
    nodes.push({ name: meshNodeName(name), mesh: outMeshes.length - 1, skin: 0, ...(node.extras ? { extras: node.extras } : {}) });
  }

  const sceneWorld = worldsOf(rig.tree, (index) => localOf(json.nodes[index]));
  const final = new Matrix4().makeTranslation(offset.x, offset.y, offset.z).multiply(new Matrix4().makeScale(scale, scale, scale));
  const rigidParts = [];
  for (const index of rig.tree.order) {
    const node = json.nodes[index];
    if (node.mesh === undefined || node.skin !== undefined) continue;
    let holder = null;
    let sceneOf = sceneWorld.get(index);
    const asked = askedBone(rig, index);
    if (asked) {
      holder = itemNamed(studio, asked);
      if (!holder) faults.add(`rigid part ${node.name ?? `mesh ${node.mesh}`} names ${asked.bone} in its glTF extras (${asked.key}): the character has no such bone or socket`);
    } else for (let at = rig.tree.parent.get(index); at !== undefined; at = rig.tree.parent.get(at)) {
      const item = studio.itemOfSource.get(at);
      if (item) {
        holder = item;
        sceneOf = rig.scene.get(at).clone().multiply(sceneWorld.get(at).clone().invert()).multiply(sceneWorld.get(index));
        break;
      }
    }
    let world = final.clone().multiply(rig.normalise).multiply(sceneOf);
    if (holder) world = final.clone().multiply(holder.turn).multiply(rig.normalise).multiply(sceneOf);
    const parentWorld = holder ? (() => {
      const w = finalWorld(holder);
      return new Matrix4().compose(w.p, w.q, new Vector3(1, 1, 1));
    })() : new Matrix4();
    const local = parentWorld.clone().invert().multiply(world);
    const p = new Vector3();
    const q = new Quaternion();
    const s = new Vector3();
    local.decompose(p, q, s);
    const mesh = json.meshes[node.mesh];
    outMeshes.push({
      name: mesh.name,
      primitives: mesh.primitives.map((primitive) => {
        const attributes = Object.fromEntries(Object.entries(primitive.attributes).filter(([semantic]) => !SKIN_ATTRIBUTES.test(semantic)).map(([semantic, index]) => {
          const values = read(index);
          return [semantic, data(values.values, values.type)];
        }));
        return { attributes, ...(primitive.indices !== undefined ? { indices: data(read(primitive.indices).values, 'SCALAR', UINT) } : {}), ...(primitive.material !== undefined ? { material: primitive.material } : {}), ...(primitive.mode !== undefined ? { mode: primitive.mode } : {}), ...(primitive.extras ? { extras: primitive.extras } : {}) };
      }),
      ...(mesh.extras ? { extras: mesh.extras } : {}),
    });
    const k = nodes.length;
    const extras = asked && holder ? { ...node.extras, [RIGID_KEY]: holder.name } : node.extras;
    nodes.push({ name: meshNodeName(node.name), mesh: outMeshes.length - 1, translation: p.toArray(), rotation: q.toArray(), scale: s.toArray(), ...(extras ? { extras } : {}) });
    if (holder) (nodes[studio.ordered.indexOf(holder)].children ??= []).push(k);
    else roots.push(k);
    rigidParts.push(`${node.name ?? 'mesh'} on ${holder ? holder.name : 'the scene'}${asked ? ` (named in its extras: ${asked.bone})` : ''}`);
  }
  const helpers = keptHelpers({ rig, studio, sceneWorld, final, finalWorld, nodes, roots, taken });
  if (faults.size) return { faults: [...faults], report };
  const parts = withParts ? separateRigs({ src, rig, studio, leftOut, final, finalWorld, scale }) : [];

  let animations = [];
  if (keepClips) {
    const target = studio.ordered.map((item, k, list) => {
      const own = finalWorld(item);
      const parentIndex = item.parent ? list.indexOf(item.parent) : -1;
      return { node: studio.ordered.indexOf(item), name: item.name, key: item.kind === 'body' ? item.name : `${item.kind}:${item.name}`, parent: parentIndex, rest: own, local: locals[studio.ordered.indexOf(item)] };
    });
    animations = convertClips(rig, studio, target, scale).clips;
  }

  const counts = {};
  for (const result of rig.kinds.values()) counts[result.kind] = (counts[result.kind] ?? 0) + 1;
  const at = (name) => finalWorld(studio.items.get(name)).p;
  Object.assign(report, {
    bones: { body: studio.ordered.filter((item) => item.kind === 'body' && item.source).length, folded: counts.fold ?? 0, dropped: counts.drop ?? 0, extra: counts.extra ?? 0, sockets: counts.socket ?? 0, apart: counts.apart ?? 0 },
    inserted: studio.inserted,
    turned: studio.turned,
    helpers,
    renamed,
    facing: facingSaid(rig.facing),
    unit: rig.unit === 1 ? 'metres' : 'centimetres',
    height: +(measured * scale).toFixed(3),
    heightGiven: !!height,
    legLength: +legLength(at).toFixed(3),
    leftOut: [...new Set(leftOut.map((entry) => entry.name))],
    parts: parts.map(({ model, ...said }) => said),
    stray: [...stray].map(([name, count]) => `${name} (${count})`),
    rigidParts,
    clips: animations.length,
  });
  const model = {
    generator: 'studio rig intake',
    extensionsUsed: json.extensionsUsed,
    extensionsRequired: json.extensionsRequired,
    sceneExtras: json.scenes?.[json.scene ?? 0]?.extras,
    roots,
    nodes,
    meshes: outMeshes,
    skins: [skin],
    animations,
    materials: json.materials,
    textures: json.textures,
    images: imagesOf(src),
    samplers: json.samplers,
  };
  return { faults: [], report, model, parts, placement: { scale, offset, normalise: rig.normalise } };
}
