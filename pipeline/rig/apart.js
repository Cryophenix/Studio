import { Matrix3, Matrix4, Quaternion, Vector3 } from 'three';
import { USHORT, UINT, data, imagesOf } from './gltf.js';
import { imagesOfTexture, renumberedTexture } from '../export/glb.mjs';
import { normal, skeleton, studioName, uniqueNames } from './contract.js';
import { clipsOf, poseAt, rigid } from './source.js';
import { FINE, HALF_KEY_MISS, clipName, keptKeys, sampleTimes } from './clips.js';

const RIGID_KEY = skeleton.rigid_parts.extras_key;
const SKIN_ATTRIBUTES = /^(JOINTS|WEIGHTS)_\d+$/;
const HELD_RATE = 10;
const HELD_SHARE = 0.03;

export function askedOf(node) {
  const extras = node.extras ?? {};
  if (typeof extras[RIGID_KEY] === 'string') return { bone: extras[RIGID_KEY], key: RIGID_KEY };
  if (typeof extras.slot === 'string' && skeleton.rigid_parts.slots[extras.slot]) return { bone: skeleton.rigid_parts.slots[extras.slot], key: `slot ${extras.slot}` };
  return null;
}

export function itemNamed(studio, { bone }) {
  const items = [...studio.items.values()];
  return items.find((item) => item.name === bone || item.name === studioName(bone)) ?? items.find((item) => item.source && normal(item.source.name) === normal(bone)) ?? null;
}

const isTexture = (key, value) => key.endsWith('Texture') && typeof value?.index === 'number';

function texturesIn(value, found) {
  if (value && typeof value === 'object') for (const [key, inner] of Object.entries(value)) {
    if (isTexture(key, inner)) found.add(inner.index);
    texturesIn(inner, found);
  }
  return found;
}

function remapTextures(value, to) {
  if (Array.isArray(value)) return value.map((inner) => remapTextures(inner, to));
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).filter(([key, inner]) => !isTexture(key, inner) || to.has(inner.index)).map(([key, inner]) => [key, isTexture(key, inner) ? { ...remapTextures(inner, to), index: to.get(inner.index) } : remapTextures(inner, to)]));
}

function lookOf(src, materialIndices) {
  const { json } = src;
  const materials = [...materialIndices].sort((a, b) => a - b);
  const materialTo = new Map(materials.map((m, k) => [m, k]));
  const allImages = imagesOf(src);
  const whole = (t) => json.textures?.[t] && imagesOfTexture(json.textures[t]).every((i) => i < allImages.length);
  const textures = [...texturesIn(materials.map((m) => json.materials[m]), new Set())].filter(whole).sort((a, b) => a - b);
  const textureTo = new Map(textures.map((t, k) => [t, k]));
  const images = [...new Set(textures.flatMap((t) => imagesOfTexture(json.textures[t])))].sort((a, b) => a - b);
  const imageTo = new Map(images.map((i, k) => [i, k]));
  const samplers = [...new Set(textures.map((t) => json.textures[t].sampler).filter((s) => s !== undefined))].sort((a, b) => a - b);
  const samplerTo = new Map(samplers.map((s, k) => [s, k]));
  return {
    materialTo,
    materials: materials.map((m) => remapTextures(json.materials[m], textureTo)),
    textures: textures.map((t) => {
      const { sampler, ...rest } = renumberedTexture(json.textures[t], (i) => imageTo.get(i));
      return { ...rest, ...(sampler !== undefined ? { sampler: samplerTo.get(sampler) } : {}) };
    }),
    images: images.map((i) => allImages[i]),
    samplers: samplers.map((s) => json.samplers[s]),
  };
}

function skinnedPart(read, entry, toPart, jointOf) {
  const { primitive, joints } = entry;
  const position = read(primitive.attributes.POSITION);
  const count = position.count;
  const linear = new Matrix3().setFromMatrix4(toPart);
  const normalMatrix = new Matrix3().getNormalMatrix(toPart);
  const sets = [];
  for (let k = 0; primitive.attributes[`JOINTS_${k}`] !== undefined; k++) sets.push([read(primitive.attributes[`JOINTS_${k}`]).values, read(primitive.attributes[`WEIGHTS_${k}`]).values]);
  const positions = new Float32Array(count * 3);
  const jointsOut = new Uint16Array(count * 4);
  const weightsOut = new Float32Array(count * 4);
  const v = new Vector3();
  for (let i = 0; i < count; i++) {
    v.fromArray(position.values, i * 3).applyMatrix4(toPart).toArray(positions, i * 3);
    const total = new Map();
    for (const [jointSet, weightSet] of sets) for (let c = 0; c < 4; c++) {
      const w = weightSet[i * 4 + c];
      const k = jointOf.get(joints[jointSet[i * 4 + c]]);
      if (w > 0 && k !== undefined) total.set(k, (total.get(k) ?? 0) + w);
    }
    const list = [...total].sort((a, b) => b[1] - a[1]).slice(0, 4);
    const sum = list.reduce((s, [, w]) => s + w, 0);
    if (!list.length) weightsOut[i * 4] = 1;
    list.forEach(([k, w], c) => {
      jointsOut[i * 4 + c] = k;
      weightsOut[i * 4 + c] = w / sum;
    });
  }
  const attributes = {};
  for (const [semantic, index] of Object.entries(primitive.attributes)) {
    if (SKIN_ATTRIBUTES.test(semantic) || semantic === 'POSITION') continue;
    const values = read(index);
    if (semantic === 'NORMAL' || semantic === 'TANGENT') {
      const width = semantic === 'NORMAL' ? 3 : 4;
      const out = Float32Array.from(values.values);
      for (let i = 0; i < count; i++) {
        v.set(out[i * width], out[i * width + 1], out[i * width + 2]).applyMatrix3(semantic === 'NORMAL' ? normalMatrix : linear).normalize();
        out.set([v.x, v.y, v.z], i * width);
      }
      attributes[semantic] = data(out, values.type);
    } else attributes[semantic] = data(values.values, values.type);
  }
  attributes.POSITION = data(positions, 'VEC3');
  attributes.JOINTS_0 = data(jointsOut, 'VEC4', USHORT);
  attributes.WEIGHTS_0 = data(weightsOut, 'VEC4');
  return { attributes, ...(primitive.indices !== undefined ? { indices: data(read(primitive.indices).values, 'SCALAR', UINT) } : {}), ...(primitive.mode !== undefined ? { mode: primitive.mode } : {}) };
}

function heldOn(rig, clips, sockets, top) {
  const at = (name) => rig.rest.get(rig.sourceOf.get(name).index).p;
  const leg = at('LeftUpLeg').distanceTo(at('LeftLeg')) + at('LeftLeg').distanceTo(at('LeftFoot'));
  const votes = new Map();
  for (const clip of clips) {
    const steps = Math.max(1, Math.round(clip.duration * HELD_RATE));
    const relations = sockets.map(() => []);
    for (let k = 0; k <= steps; k++) {
      const pose = poseAt(rig, clip, (clip.duration * k) / steps);
      const own = pose.get(top);
      sockets.forEach((socket, s) => {
        const frame = pose.get(socket.source.index);
        const inverse = frame.q.clone().invert();
        relations[s].push({ p: own.p.clone().sub(frame.p).applyQuaternion(inverse), q: inverse.multiply(own.q) });
      });
    }
    const drifts = relations.map((list) => Math.max(...list.map((r) => r.p.distanceTo(list[0].p))));
    const best = drifts.indexOf(Math.min(...drifts));
    if (drifts[best] > HELD_SHARE * leg) continue;
    const vote = votes.get(best) ?? { count: 0, drift: 0, relation: relations[best][0] };
    vote.count++;
    vote.drift += drifts[best];
    votes.set(best, vote);
  }
  const [winner] = [...votes].sort((a, b) => b[1].count - a[1].count || a[1].drift - b[1].drift);
  return winner ? { socket: sockets[winner[0]], relation: winner[1].relation, clips: winner[1].count, of: clips.length } : null;
}

function partClips(rig, clips, bones, worldOf) {
  const slot = new Map(bones.map((index, k) => [index, k]));
  const parentOf = bones.map((index) => slot.get(rig.tree.parent.get(index)));
  const chain = (locals) => {
    const worlds = [];
    locals.forEach(({ p, q }, k) => {
      const above = parentOf[k] === undefined ? null : worlds[parentOf[k]];
      worlds.push(above ? { p: p.clone().applyQuaternion(above.q).add(above.p), q: above.q.clone().multiply(q) } : { p: p.clone(), q: q.clone() });
    });
    return worlds;
  };
  return clips.map((clip) => {
    const fine = sampleTimes(clip.duration, FINE);
    const frames = fine.map((time) => {
      const pose = poseAt(rig, clip, Math.min(time, clip.duration));
      const worlds = bones.map((index) => worldOf(pose, index));
      const locals = worlds.map((world, k) => {
        const above = parentOf[k] === undefined ? null : worlds[parentOf[k]];
        const inverse = above ? above.q.clone().invert() : new Quaternion();
        return { p: above ? world.p.clone().sub(above.p).applyQuaternion(inverse) : world.p, q: inverse.multiply(world.q).normalize() };
      });
      return { worlds, locals };
    });
    const missed = (k) => {
      const [a, b] = [frames[k - 1], frames[k + 1]];
      const between = chain(a.locals.map((local, n) => ({ p: local.p.clone().lerp(b.locals[n].p, 0.5), q: local.q.clone().slerp(b.locals[n].q, 0.5) })));
      return between.some((world, n) => world.p.distanceTo(frames[k].worlds[n].p) > HALF_KEY_MISS);
    };
    const kept = keptKeys(fine, missed);
    const times = Float32Array.from(kept, (k) => fine[k]);
    const rotations = bones.map(() => new Float32Array(times.length * 4));
    const translations = bones.map(() => new Float32Array(times.length * 3));
    const previous = bones.map(() => null);
    kept.forEach((frame, n) => {
      frames[frame].locals.forEach(({ p, q }, k) => {
        if (previous[k] && previous[k].dot(q) < 0) q.set(-q.x, -q.y, -q.z, -q.w);
        previous[k] = q;
        rotations[k].set([q.x, q.y, q.z, q.w], n * 4);
        translations[k].set([p.x, p.y, p.z], n * 3);
      });
    });
    const channels = bones.flatMap((_, k) => [
      { node: k, path: 'rotation', times, values: rotations[k] },
      { node: k, path: 'translation', times, values: translations[k] },
    ]);
    return { name: clipName(clip.name), channels };
  });
}

export function separateRigs({ src, rig, studio, leftOut, final, finalWorld, scale }) {
  const { json, read } = src;
  const apart = rig.bones.filter((bone) => rig.kinds.get(bone.index).kind === 'apart');
  const isApart = new Set(apart.map((bone) => bone.index));
  const topOf = (index) => {
    let at = index;
    while (isApart.has(rig.tree.parent.get(at))) at = rig.tree.parent.get(at);
    return at;
  };
  const groups = new Map();
  for (const bone of apart) {
    const top = topOf(bone.index);
    if (!groups.has(top)) groups.set(top, { top, bones: [], primitives: [] });
    groups.get(top).bones.push(bone.index);
  }
  for (const entry of leftOut) {
    const byGroup = new Map();
    for (const [node, w] of entry.onto) byGroup.set(topOf(node), (byGroup.get(topOf(node)) ?? 0) + w);
    const best = [...byGroup].sort((a, b) => b[1] - a[1])[0];
    if (best && groups.has(best[0])) groups.get(best[0]).primitives.push(entry);
  }
  const taken = new Set();
  const sockets = [...studio.items.values()].filter((item) => item.kind === 'socket');
  let sourceClips;
  const allClips = () => (sourceClips ??= clipsOf(rig));
  const clips = sockets.length ? allClips() : [];
  return [...groups.values()].filter((group) => group.primitives.length).map((group) => {
    const [name] = uniqueNames([studioName(json.nodes[group.top].name ?? `rig${group.top}`)], taken);
    taken.add(name);
    const asked = askedOf(json.nodes[group.top]);
    const held = heldOn(rig, clips, sockets, group.top);
    const holder = asked ? itemNamed(studio, asked) : held?.socket ?? null;
    const bindOf = (index) => rig.normalise.clone().multiply(rig.scene.get(index));
    const restRelation = () => {
      const socket = rig.rest.get(holder.source.index);
      return { p: rigid(bindOf(group.top)).p.sub(socket.p).applyQuaternion(socket.q.clone().invert()), q: socket.q.clone().invert().multiply(rigid(bindOf(group.top)).q) };
    };
    const relation = holder ? (held?.socket === holder ? held.relation : restRelation()) : null;
    const top = rigid(bindOf(group.top));
    const toPart = relation
      ? new Matrix4().compose(relation.p.clone().multiplyScalar(scale), relation.q, new Vector3(scale, scale, scale)).multiply(new Matrix4().compose(top.p, top.q, new Vector3(1, 1, 1)).invert())
      : final.clone();
    const bones = group.bones;
    const jointOf = new Map(bones.map((index, k) => [index, k]));
    const names = uniqueNames(bones.map((index) => studioName(json.nodes[index].name ?? `bone${index}`)));
    const worlds = bones.map((index) => rigid(toPart.clone().multiply(bindOf(index))));
    const nodes = bones.map((index, k) => {
      const parent = jointOf.get(rig.tree.parent.get(index));
      const above = parent === undefined ? { p: new Vector3(), q: new Quaternion() } : worlds[parent];
      const inverse = above.q.clone().invert();
      const p = worlds[k].p.clone().sub(above.p).applyQuaternion(inverse);
      const q = inverse.multiply(worlds[k].q).normalize();
      return { name: names[k], translation: p.toArray(), rotation: q.toArray() };
    });
    bones.forEach((index, k) => {
      const parent = jointOf.get(rig.tree.parent.get(index));
      if (parent !== undefined) (nodes[parent].children ??= []).push(k);
    });
    bones.forEach((index, k) => {
      if (json.nodes[index].extras) nodes[k].extras = json.nodes[index].extras;
    });
    if (holder) nodes[0].extras = { ...nodes[0].extras, [RIGID_KEY]: holder.name };
    const partWorld = new Map(bones.map((index, k) => [index, { k, world: worlds[k] }]));
    const named = new Set(names);
    for (const index of rig.tree.order) {
      const above = partWorld.get(rig.tree.parent.get(index));
      if (!above || rig.kinds.get(index)?.kind !== 'helper') continue;
      const world = rigid(toPart.clone().multiply(bindOf(index)));
      const inverse = above.world.q.clone().invert();
      const [helperName] = uniqueNames([studioName(json.nodes[index].name ?? `node${index}`)], named);
      named.add(helperName);
      const k = nodes.length;
      nodes.push({ name: helperName, translation: world.p.clone().sub(above.world.p).applyQuaternion(inverse).toArray(), rotation: inverse.multiply(world.q).normalize().toArray(), ...(json.nodes[index].extras ? { extras: json.nodes[index].extras } : {}) });
      (nodes[above.k].children ??= []).push(k);
      partWorld.set(index, { k, world });
    }
    const toPartSpace = holder
      ? (pose, { p, q }) => {
        const socket = pose.get(holder.source.index);
        const inverse = socket.q.clone().invert();
        return { p: p.clone().sub(socket.p).applyQuaternion(inverse).multiplyScalar(scale), q: inverse.multiply(q) };
      }
      : (pose, { p, q }) => ({ p: p.clone().applyMatrix4(final), q: q.clone() });
    const animations = partClips(rig, allClips(), bones, (pose, index) => toPartSpace(pose, pose.get(index)));
    const inverseBinds = new Float32Array(bones.length * 16);
    worlds.forEach((w, k) => new Matrix4().compose(w.p, w.q, new Vector3(1, 1, 1)).invert().toArray(inverseBinds, k * 16));
    const look = lookOf(src, new Set(group.primitives.map((entry) => entry.primitive.material).filter((m) => m !== undefined)));
    const byMesh = new Map();
    for (const entry of group.primitives) {
      if (!byMesh.has(entry.mesh)) byMesh.set(entry.mesh, { name: entry.name, primitives: [] });
      const primitive = skinnedPart(read, entry, toPart.clone().multiply(entry.toScene), jointOf);
      if (entry.primitive.material !== undefined) primitive.material = look.materialTo.get(entry.primitive.material);
      byMesh.get(entry.mesh).primitives.push(primitive);
    }
    const meshes = [...byMesh.values()].map(({ name: meshName, primitives }) => ({ name: meshName, primitives }));
    const roots = [0];
    meshes.forEach((mesh, k) => {
      roots.push(nodes.length);
      const [meshName] = mesh.name === undefined ? [undefined] : uniqueNames([mesh.name], named);
      named.add(meshName);
      nodes.push({ name: meshName, mesh: k, skin: 0 });
    });
    return {
      name,
      on: holder?.name ?? null,
      asked: asked ? asked.bone : null,
      held: held && held.socket === holder ? `held there in ${held.clips} of ${held.of} clips` : null,
      bones: bones.length,
      meshes: meshes.length,
      clips: animations.length,
      meshNames: [...new Set(group.primitives.map((entry) => entry.name))],
      model: {
        generator: 'studio rig intake',
        extensionsUsed: json.extensionsUsed,
        extensionsRequired: json.extensionsRequired,
        roots,
        nodes,
        meshes,
        skins: [{ name, joints: bones.map((_, k) => k), skeleton: 0, inverseBindMatrices: data(inverseBinds, 'MAT4') }],
        animations,
        materials: look.materials,
        textures: look.textures,
        images: look.images,
        samplers: look.samplers,
      },
    };
  });
}
