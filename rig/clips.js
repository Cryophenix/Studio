import { Matrix4, Quaternion, Vector3 } from 'three';
import { studioSkeleton } from './build.js';
import { skeleton } from './contract.js';
import { clipsOf, poseAt, treeOf } from './source.js';

const RATE = skeleton.clips.sample_rate;
const SOCKET = new RegExp(skeleton.sockets.name);
const GROUND = { low: 0.25, ramp: 6, vertices: 3000 };
const ONE = new Vector3(1, 1, 1);

export const clipName = (name) => name.split('|').pop();

export function legLength(at) {
  const side = (s) => at(`${s}UpLeg`).distanceTo(at(`${s}Leg`)) + at(`${s}Leg`).distanceTo(at(`${s}Foot`));
  return (side('Left') + side('Right')) / 2;
}

function positionsOf(target, world, hipsAt, upTo) {
  const chain = [];
  for (let at = upTo; at >= 0; at = target[at].parent) chain.unshift(at);
  const places = new Map([[chain[0], hipsAt.clone()]]);
  for (let k = 1; k < chain.length; k++) places.set(chain[k], target[chain[k]].local.p.clone().applyQuaternion(world[chain[k - 1]]).add(places.get(chain[k - 1])));
  return places;
}

function reachFor(target, world, hipsAt, end, goal) {
  const lower = target[end].parent;
  const upper = target[lower].parent;
  const places = positionsOf(target, world, hipsAt, end);
  const hip = places.get(upper);
  const knee = places.get(lower);
  const ankle = places.get(end);
  const a = knee.distanceTo(hip);
  const b = ankle.distanceTo(knee);
  const want = Math.min(Math.max(goal.distanceTo(hip), Math.abs(a - b) + 1e-4), a + b - 1e-4);
  const now = ankle.distanceTo(hip);
  const cosine = (d) => Math.min(1, Math.max(-1, (a * a + b * b - d * d) / (2 * a * b)));
  const thigh = knee.clone().sub(hip);
  const shin = ankle.clone().sub(knee);
  const axis = thigh.clone().cross(shin);
  if (axis.length() < 1e-6 * a * b) axis.copy(thigh).cross(new Vector3(0, 0, -1).applyQuaternion(world[upper]));
  axis.normalize();
  const bend = new Quaternion().setFromAxisAngle(axis, Math.acos(cosine(now)) - Math.acos(cosine(want)));
  world[lower].premultiply(bend);
  const bent = shin.applyQuaternion(bend).add(knee);
  const swing = new Quaternion().setFromUnitVectors(bent.sub(hip).normalize(), goal.clone().sub(hip).normalize());
  world[upper].premultiply(swing);
  world[lower].premultiply(swing);
}

const isFoot = (name) => /(Foot|ToeBase|Toe_End)$/.test(name);
const isBody = (name) => skeleton.bones.some((bone) => bone.name === name);

function lowest(points) {
  let best = { y: Infinity, name: null };
  for (const [name, p] of points) if (p.y < best.y) best = { y: p.y, name };
  return best;
}

function targetPlaces(target, world, hipsAt) {
  const places = [];
  target.forEach((bone) => {
    places.push(bone.parent < 0 ? hipsAt.clone() : bone.local.p.clone().applyQuaternion(world[bone.parent]).add(places[bone.parent]));
  });
  return places;
}

function meshLowest(probe, places, world) {
  const moved = probe.joints.map((i, k) => new Matrix4().compose(places[i], world[i], ONE).multiply(probe.binds[k]));
  const v = new Vector3();
  let low = Infinity;
  for (const { p, weights } of probe.vertices) {
    let y = 0;
    for (const [k, w] of weights) y += v.copy(p).applyMatrix4(moved[k]).y * w;
    low = Math.min(low, y);
  }
  return low;
}

function meshProbe(character, target, renumber) {
  const { json, read } = character;
  const skin = json.skins?.[0];
  if (!skin) return null;
  const slotOf = new Map(skin.joints.map((node, k) => [node, k]));
  const joints = skin.joints.map((node) => target.findIndex((bone) => bone.node === renumber.get(node)));
  if (joints.some((i) => i < 0)) return null;
  const ibm = skin.inverseBindMatrices === undefined ? null : read(skin.inverseBindMatrices).values;
  const binds = skin.joints.map((_, k) => (ibm ? new Matrix4().fromArray(ibm, k * 16) : new Matrix4()));
  const vertices = [];
  for (const node of json.nodes) {
    if (node.mesh === undefined || node.skin !== 0) continue;
    for (const primitive of json.meshes[node.mesh].primitives) {
      const position = read(primitive.attributes.POSITION);
      const jointSet = read(primitive.attributes.JOINTS_0).values;
      const weightSet = read(primitive.attributes.WEIGHTS_0).values;
      const stride = Math.max(1, Math.ceil(position.count / GROUND.vertices));
      for (let i = 0; i < position.count; i += stride) {
        const weights = [0, 1, 2, 3].filter((c) => weightSet[i * 4 + c] > 0).map((c) => [jointSet[i * 4 + c], weightSet[i * 4 + c]]);
        vertices.push({ p: new Vector3().fromArray(position.values, i * 3), weights });
      }
    }
  }
  return vertices.length && slotOf.size ? { joints, binds, vertices } : null;
}

function groundShift(frames, leg) {
  const resting = frames.map((frame) => !isFoot(frame.source.name) && frame.source.height < GROUND.low * leg);
  const shift = frames.map((frame) => frame.shift);
  return frames.map((_, k) => {
    for (let d = 0; d <= GROUND.ramp; d++) {
      const at = [k - d, k + d].find((near) => resting[near]);
      if (at !== undefined) return shift[at] * (1 - d / (GROUND.ramp + 1));
    }
    return 0;
  });
}

export function convertClips(rig, studio, target, scale, { ground = false, probe = null } = {}) {
  const byName = new Map();
  for (const item of studio.items.values()) byName.set(item.kind === 'body' ? item.name : `${item.kind}:${item.name}`, item);
  const hipsSource = studio.items.get('Hips').source;
  const hipsRest = rig.rest.get(hipsSource.index).p;
  const targetHips = target.find((bone) => bone.name === 'Hips');
  const reach = Object.keys(rig.map.parents ?? {})
    .map((child) => rig.map.bones[child])
    .filter((name) => studio.items.get(name)?.source && target.some((bone) => bone.name === name))
    .map((name) => ({ end: target.findIndex((bone) => bone.name === name), source: studio.items.get(name).source }));
  const sourceBody = [...studio.items.values()].filter((item) => item.kind === 'body' && item.source);
  const sourceFloor = Math.min(...sourceBody.map((item) => rig.rest.get(item.source.index).p.y));
  const targetFloor = Math.min(...target.filter((bone) => isBody(bone.name)).map((bone) => bone.rest.p.y));
  const leg = legLength((name) => studio.items.get(name).p) * scale;
  const grounded = [];
  const clips = clipsOf(rig).map((clip) => {
    const steps = Math.max(1, Math.round(clip.duration * RATE));
    const times = Float32Array.from({ length: steps + 1 }, (_, k) => k / RATE);
    const rotations = target.map(() => new Float32Array((steps + 1) * 4));
    const hips = new Float32Array((steps + 1) * 3);
    const previous = target.map(() => null);
    const lows = [];
    for (let k = 0; k <= steps; k++) {
      const pose = poseAt(rig, clip, Math.min(k / RATE, clip.duration));
      const world = [];
      target.forEach((bone) => {
        const item = byName.get(bone.key);
        const parentWorld = bone.parent >= 0 ? world[bone.parent] : null;
        if (item?.driver) world.push(pose.get(item.driver.index).q.clone().multiply(item.driverRest.clone().invert()).multiply(bone.rest.q));
        else world.push(parentWorld ? parentWorld.clone().multiply(bone.local.q) : bone.rest.q.clone());
      });
      const hipsSourceAt = pose.get(hipsSource.index).p;
      const hipsAt = targetHips.rest.p.clone().add(hipsSourceAt.clone().sub(hipsRest).multiplyScalar(scale));
      hips.set([hipsAt.x, hipsAt.y, hipsAt.z], k * 3);
      for (const { end, source } of reach) {
        const goal = hipsAt.clone().add(pose.get(source.index).p.clone().sub(hipsSourceAt).multiplyScalar(scale));
        reachFor(target, world, hipsAt, end, goal);
      }
      if (ground) {
        const source = lowest(sourceBody.map((item) => [item.name, pose.get(item.source.index).p]));
        const places = targetPlaces(target, world, hipsAt);
        const sourceHeight = (source.y - sourceFloor) * scale;
        const height = probe ? meshLowest(probe, places, world) : lowest(target.map((bone, i) => [bone.name, places[i]]).filter(([name]) => isBody(name))).y - targetFloor - sourceHeight;
        lows.push({ source: { name: source.name, height: sourceHeight }, shift: -height });
      }
      target.forEach((bone, i) => {
        const local = bone.parent >= 0 ? world[bone.parent].clone().invert().multiply(world[i]) : world[i].clone();
        local.normalize();
        if (previous[i] && previous[i].dot(local) < 0) local.set(-local.x, -local.y, -local.z, -local.w);
        previous[i] = local;
        rotations[i].set([local.x, local.y, local.z, local.w], k * 4);
      });
    }
    if (ground) {
      const shifts = groundShift(lows, leg);
      shifts.forEach((shift, k) => (hips[k * 3 + 1] += shift));
      const most = shifts.reduce((best, shift) => (Math.abs(shift) > Math.abs(best) ? shift : best), 0);
      if (most) grounded.push({ clip: clipName(clip.name), frames: shifts.filter(Boolean).length, most });
    }
    const channels = target.map((bone, i) => ({ node: bone.node, path: 'rotation', times, values: rotations[i] }));
    channels.push({ node: targetHips.node, path: 'translation', times, values: hips });
    return { name: clipName(clip.name), channels };
  });
  return { clips, grounded };
}

export function clipsFor(rig, character, { ground = false } = {}) {
  const studio = studioSkeleton(rig);
  const nodes = character.json.nodes;
  const tree = treeOf(character.json);
  const hips = tree.order.find((index) => nodes[index].name === 'Hips');
  if (hips === undefined) throw new Error('the character has no Hips: it is not on the Studio skeleton (run rig intake on it first)');
  const kept = [];
  const walk = (index) => {
    if (nodes[index].mesh !== undefined) return;
    kept.push(index);
    for (const child of nodes[index].children ?? []) walk(child);
  };
  walk(hips);
  const renumber = new Map(kept.map((index, k) => [index, k]));
  const outNodes = kept.map((index) => {
    const { name, translation, rotation, children } = nodes[index];
    const inside = (children ?? []).filter((child) => renumber.has(child)).map((child) => renumber.get(child));
    return { name, ...(translation ? { translation } : {}), ...(rotation ? { rotation } : {}), ...(inside.length ? { children: inside } : {}) };
  });
  const sourceAt = (name) => studio.items.get(name).p;
  const characterAt = (name) => studioTarget({ nodes: outNodes }).find((bone) => bone.name === name).rest.p;
  const scale = legLength(characterAt) / legLength(sourceAt);
  const added = addSockets(studio, outNodes, scale);
  const target = studioTarget({ nodes: outNodes });
  const probe = ground ? meshProbe(character, target, renumber) : null;
  const { clips: animations, grounded } = convertClips(rig, studio, target, scale, { ground, probe });
  return { model: { generator: 'studio rig clips', roots: [0], nodes: outNodes, meshes: [], skins: [], animations }, scale, studio, added, grounded };
}

function addSockets(studio, outNodes, scale) {
  const index = new Map(outNodes.map((node, k) => [node.name, k]));
  const added = [];
  for (const item of studio.items.values()) {
    if (item.kind !== 'socket' || index.has(item.name)) continue;
    let holder = item.parent;
    while (holder && !index.has(holder.name)) holder = holder.parent;
    if (!holder) continue;
    const frame = holder.frame.clone().invert();
    const p = item.p.clone().sub(holder.p).applyQuaternion(frame).multiplyScalar(scale);
    const q = frame.multiply(item.frame).normalize();
    const at = outNodes.length;
    outNodes.push({ name: item.name, translation: p.toArray().map((x) => +x.toFixed(6)), rotation: q.toArray().map((x) => +x.toFixed(7)) });
    (outNodes[index.get(holder.name)].children ??= []).push(at);
    index.set(item.name, at);
    added.push(`${item.name} on ${holder.name}`);
  }
  return added;
}

export function studioTarget(json) {
  const nodes = json.nodes ?? [];
  const skin = json.skins?.[0];
  const parentOf = new Map();
  nodes.forEach((node, index) => (node.children ?? []).forEach((child) => parentOf.set(child, index)));
  const joints = skin ? skin.joints : nodes.map((_, index) => index);
  const local = (index) => ({ p: new Vector3(...(nodes[index].translation ?? [0, 0, 0])), q: new Quaternion(...(nodes[index].rotation ?? [0, 0, 0, 1])) });
  const worldOf = new Map();
  const world = (index) => {
    if (worldOf.has(index)) return worldOf.get(index);
    const own = local(index);
    const parent = parentOf.get(index);
    const out = parent === undefined ? own : (() => {
      const above = world(parent);
      return { p: own.p.clone().applyQuaternion(above.q).add(above.p), q: above.q.clone().multiply(own.q) };
    })();
    worldOf.set(index, out);
    return out;
  };
  const depth = (index) => (parentOf.has(index) ? depth(parentOf.get(index)) + 1 : 0);
  const ordered = [...joints].sort((a, b) => depth(a) - depth(b));
  const position = new Map(ordered.map((index, k) => [index, k]));
  return ordered.map((index) => {
    const name = nodes[index].name;
    const studioBody = skeleton.bones.some((bone) => bone.name === name);
    return { node: index, name, key: studioBody ? name : `${SOCKET.test(name) ? 'socket' : 'extra'}:${name}`, parent: position.get(parentOf.get(index)) ?? -1, rest: world(index), local: local(index) };
  });
}
