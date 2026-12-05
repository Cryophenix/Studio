import { Matrix4, Quaternion, Vector3 } from 'three';
import { studioSkeleton } from './build.js';
import { skeleton } from './contract.js';
import { clipsOf, poseAt, rigid, treeOf } from './source.js';

const RATE = skeleton.clips.sample_rate;
export const FINE = 2 * RATE;
export const HALF_KEY_MISS = skeleton.clips.half_key_miss_m;
const SOCKET_MOVE = skeleton.clips.socket_move_m;
const END_TOLERANCE = 1e-4;
const MOVED = 1e-5;
const SOCKET = new RegExp(skeleton.sockets.name);
const GROUND = { low: 0.25, ramp: 6, vertices: 3000, body: 0.5, above: 0.02 };
const ONE = new Vector3(1, 1, 1);

export const clipName = (name) => name.split('|').pop();

export function sampleTimes(duration, rate = RATE) {
  if (duration < END_TOLERANCE) return [0, 1 / rate];
  const whole = Math.round(duration * rate);
  if (Math.abs(duration - whole / rate) < END_TOLERANCE) return Array.from({ length: whole + 1 }, (_, k) => k / rate);
  const below = Math.floor((duration - END_TOLERANCE) * rate);
  return [...Array.from({ length: below + 1 }, (_, k) => k / rate), duration];
}

export function keptKeys(fine, missed) {
  const last = fine.length - 1;
  const endOnGrid = Math.abs(fine[last] * RATE - Math.round(fine[last] * RATE)) < 1e-6;
  return fine.map((_, k) => k).filter((k) => k === last || k % 2 === 0 || (k + 1 < last || endOnGrid) && missed(k));
}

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

function targetPlaces(target, world, hipsAt, moved = new Map()) {
  const places = [];
  target.forEach((bone, i) => {
    places.push(bone.parent < 0 ? hipsAt.clone() : (moved.get(i) ?? bone.local.p).clone().applyQuaternion(world[bone.parent]).add(places[bone.parent]));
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
  const onBody = skin.joints.map((joint) => isBody(json.nodes[joint].name));
  for (const node of json.nodes) {
    if (node.mesh === undefined || node.skin !== 0) continue;
    for (const primitive of json.meshes[node.mesh].primitives) {
      const position = read(primitive.attributes.POSITION);
      const jointSet = read(primitive.attributes.JOINTS_0).values;
      const weightSet = read(primitive.attributes.WEIGHTS_0).values;
      const stride = Math.max(1, Math.ceil(position.count / GROUND.vertices));
      for (let i = 0; i < position.count; i += stride) {
        const weights = [0, 1, 2, 3].filter((c) => weightSet[i * 4 + c] > 0).map((c) => [jointSet[i * 4 + c], weightSet[i * 4 + c]]);
        if (bodyShare(weights, (slot) => onBody[slot]) < GROUND.body) continue;
        vertices.push({ p: new Vector3().fromArray(position.values, i * 3), weights });
      }
    }
  }
  return vertices.length && slotOf.size ? { joints, binds, vertices } : null;
}

function bodyShare(weights, isBodyJoint) {
  let body = 0;
  let total = 0;
  for (const [joint, w] of weights) {
    total += w;
    if (isBodyJoint(joint)) body += w;
  }
  return total ? body / total : 0;
}

function sourceProbe(rig, studio) {
  const { json, read } = rig.src;
  const vertices = [];
  const used = new Set();
  const onBody = (node) => {
    const bone = rig.boneAt.get(node);
    return !!bone && studio.weightTo(bone)?.kind === 'body';
  };
  for (const index of rig.tree.order) {
    const node = json.nodes[index];
    if (node.mesh === undefined || node.skin === undefined) continue;
    const joints = json.skins[node.skin].joints;
    const toScene = rig.normalise.clone().multiply(rig.skinSpace.get(node.skin));
    for (const primitive of json.meshes[node.mesh].primitives) {
      const position = read(primitive.attributes.POSITION);
      const sets = [];
      for (let k = 0; primitive.attributes[`JOINTS_${k}`] !== undefined; k++) sets.push([read(primitive.attributes[`JOINTS_${k}`]).values, read(primitive.attributes[`WEIGHTS_${k}`]).values]);
      const stride = Math.max(1, Math.ceil(position.count / GROUND.vertices));
      for (let i = 0; i < position.count; i += stride) {
        const weights = [];
        for (const [jointSet, weightSet] of sets) for (let c = 0; c < 4; c++) if (weightSet[i * 4 + c] > 0) weights.push([joints[jointSet[i * 4 + c]], weightSet[i * 4 + c]]);
        if (bodyShare(weights, onBody) < GROUND.body) continue;
        weights.forEach(([joint]) => used.add(joint));
        vertices.push({ p: new Vector3().fromArray(position.values, i * 3).applyMatrix4(toScene), weights });
      }
    }
  }
  if (!vertices.length) return null;
  const unbind = new Map([...used].map((joint) => {
    const { p, q } = rigid(rig.normalise.clone().multiply(rig.scene.get(joint)));
    return [joint, new Matrix4().compose(p, q, ONE).invert()];
  }));
  return { vertices, unbind, floor: Math.min(...vertices.map((vertex) => vertex.p.y)) };
}

function sourceLowest(probe, pose) {
  const moved = new Map([...probe.unbind].map(([joint, unbind]) => {
    const { p, q } = pose.get(joint);
    return [joint, new Matrix4().compose(p, q, ONE).multiply(unbind).elements];
  }));
  let low = Infinity;
  for (const { p, weights } of probe.vertices) {
    let y = 0;
    let total = 0;
    for (const [joint, w] of weights) {
      const m = moved.get(joint);
      y += (m[1] * p.x + m[5] * p.y + m[9] * p.z + m[13]) * w;
      total += w;
    }
    low = Math.min(low, y / total);
  }
  return low - probe.floor;
}

function groundShift(frames, ramp) {
  return frames.map((frame, k) => {
    for (let d = 0; d <= ramp; d++) {
      const at = [k - d, k + d].find((near) => frames[near]?.resting);
      if (at === undefined) continue;
      const shift = frames[at].shift * (1 - d / (ramp + 1));
      return shift < 0 && !frame.mayLower() ? 0 : shift;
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
  const sourceClips = clipsOf(rig);
  const moving = movingExtras(rig, target, byName, sourceClips);
  const sockets = followers(rig, target, byName, (item) => item.kind === 'socket');
  const socketPeak = sockets.map(() => 0);
  const bodySlots = target.map((bone, i) => i).filter((i) => isBody(target[i].name) || SOCKET.test(target[i].name));
  const lowSource = ground ? sourceProbe(rig, studio) : null;
  let halfKeys = 0;
  const clips = sourceClips.map((clip) => {
    const fine = sampleTimes(clip.duration, FINE);
    const frames = fine.map((time) => {
      const pose = poseAt(rig, clip, Math.min(time, clip.duration));
      const world = [];
      target.forEach((bone) => {
        const item = byName.get(bone.key);
        const parentWorld = bone.parent >= 0 ? world[bone.parent] : null;
        if (item?.driver) world.push(pose.get(item.driver.index).q.clone().multiply(item.driverRest.clone().invert()).multiply(bone.rest.q));
        else world.push(parentWorld ? parentWorld.clone().multiply(bone.local.q) : bone.rest.q.clone());
      });
      const hipsSourceAt = pose.get(hipsSource.index).p;
      const hipsAt = targetHips.rest.p.clone().add(hipsSourceAt.clone().sub(hipsRest).multiplyScalar(scale));
      for (const { end, source } of reach) {
        const goal = hipsAt.clone().add(pose.get(source.index).p.clone().sub(hipsSourceAt).multiplyScalar(scale));
        reachFor(target, world, hipsAt, end, goal);
      }
      const places = targetPlaces(target, world, hipsAt);
      const frame = { hipsAt, world, places, locals: world.map((q, i) => (target[i].parent >= 0 ? world[target[i].parent].clone().invert().multiply(q) : q.clone()).normalize()) };
      const offsetOf = ({ source, driver, restOffset, toTarget }) => {
        const above = pose.get(driver);
        return pose.get(source).p.clone().sub(above.p).applyQuaternion(above.q.clone().invert()).sub(restOffset).applyQuaternion(toTarget).multiplyScalar(scale);
      };
      frame.moved = moving.map((mover) => offsetOf(mover).add(target[mover.i].local.p));
      frame.offsets = sockets.map(offsetOf);
      if (ground) {
        const source = lowest(sourceBody.map((item) => [item.name, pose.get(item.source.index).p]));
        const sourceHeight = (source.y - sourceFloor) * scale;
        const height = probe ? meshLowest(probe, places, world) : lowest(target.map((bone, i) => [bone.name, places[i]]).filter(([name]) => isBody(name))).y - targetFloor - sourceHeight;
        let above;
        const sourceAbove = () => (above ??= lowSource ? sourceLowest(lowSource, pose) * scale > GROUND.above : false);
        frame.ground = { shift: -height, resting: !isFoot(source.name) && sourceHeight < GROUND.low * leg && !sourceAbove(), mayLower: () => !sourceAbove() };
      }
      return frame;
    });
    sockets.forEach((_, s) => frames.forEach((frame) => (socketPeak[s] = Math.max(socketPeak[s], frame.offsets[s].length()))));
    const movers = [...moving.map(({ i }, m) => [i, (frame) => frame.moved[m]]), ...sockets.map(({ i }, s) => [i, (frame) => frame.offsets[s].clone().add(target[i].local.p)])];
    if (movers.length) for (const frame of frames) {
      frame.local = new Map(movers.map(([i, at]) => [i, at(frame)]));
      frame.places = targetPlaces(target, frame.world, frame.hipsAt, frame.local);
    }
    const missed = (k) => {
      const [a, b] = [frames[k - 1], frames[k + 1]];
      const hipsAt = a.hipsAt.clone().lerp(b.hipsAt, 0.5);
      const world = [];
      target.forEach((bone, i) => {
        const local = a.locals[i].clone().slerp(b.locals[i], 0.5);
        world.push(bone.parent >= 0 ? world[bone.parent].clone().multiply(local) : local);
      });
      const between = a.local ? new Map([...a.local].map(([i, p]) => [i, p.clone().lerp(b.local.get(i), 0.5)])) : undefined;
      const places = targetPlaces(target, world, hipsAt, between);
      return bodySlots.some((i) => places[i].distanceTo(frames[k].places[i]) > HALF_KEY_MISS);
    };
    const kept = keptKeys(fine, missed);
    halfKeys += kept.filter((k) => k % 2 && k !== fine.length - 1).length;
    const times = Float32Array.from(kept, (k) => fine[k]);
    const hips = new Float32Array(kept.length * 3);
    const rotations = target.map(() => new Float32Array(kept.length * 4));
    const translations = movers.map(() => new Float32Array(kept.length * 3));
    const shifts = ground ? groundShift(frames.map((frame) => frame.ground), 2 * GROUND.ramp) : null;
    const previous = target.map(() => null);
    kept.forEach((k, n) => {
      const frame = frames[k];
      hips.set([frame.hipsAt.x, frame.hipsAt.y + (shifts ? shifts[k] : 0), frame.hipsAt.z], n * 3);
      frame.locals.forEach((local, i) => {
        if (previous[i] && previous[i].dot(local) < 0) local.set(-local.x, -local.y, -local.z, -local.w);
        previous[i] = local;
        rotations[i].set([local.x, local.y, local.z, local.w], n * 4);
      });
      movers.forEach(([i], m) => {
        const p = frame.local.get(i);
        translations[m].set([p.x, p.y, p.z], n * 3);
      });
    });
    if (shifts) {
      const used = kept.map((k) => shifts[k]);
      const most = used.reduce((best, shift) => (Math.abs(shift) > Math.abs(best) ? shift : best), 0);
      if (most) grounded.push({ clip: clipName(clip.name), frames: used.filter(Boolean).length, most });
    }
    const channels = target.map((bone, i) => ({ node: bone.node, path: 'rotation', times, values: rotations[i] }));
    channels.push({ node: targetHips.node, path: 'translation', times, values: hips });
    const socketChannels = movers.map(([i], m) => ({ node: target[i].node, path: 'translation', times, values: translations[m] }));
    channels.push(...socketChannels.splice(0, moving.length));
    return { name: clipName(clip.name), channels, socketChannels };
  });
  const keyed = sockets.map((_, s) => s).filter((s) => socketPeak[s] > SOCKET_MOVE);
  for (const clip of clips) {
    clip.channels.push(...keyed.map((s) => clip.socketChannels[s]));
    delete clip.socketChannels;
  }
  const socketsMoved = keyed.map((s) => ({ name: target[sockets[s].i].name, most: socketPeak[s] }));
  return { clips, grounded, halfKeys, moving: moving.map(({ i }) => target[i].name), socketsMoved };
}

function followers(rig, target, byName, wanted) {
  return target.flatMap((bone, i) => {
    const item = byName.get(bone.key);
    const parent = bone.parent < 0 ? null : byName.get(target[bone.parent].key);
    if (!item?.source || !wanted(item) || !parent?.driver) return [];
    const above = rig.rest.get(parent.driver.index);
    const restOffset = rig.rest.get(item.source.index).p.clone().sub(above.p).applyQuaternion(above.q.clone().invert());
    const toTarget = target[bone.parent].rest.q.clone().invert().multiply(parent.driverRest);
    return [{ i, item, source: item.source.index, driver: parent.driver.index, restOffset, toTarget }];
  });
}

function movingExtras(rig, target, byName, sourceClips) {
  return followers(rig, target, byName, (item) => item.kind === 'extra').filter(({ item }) => sourceClips.some((clip) => {
    const track = clip.tracks.get(item.source.index)?.translation;
    if (!track) return false;
    const { values } = track;
    for (let k = 3; k < values.length; k++) if (Math.abs(values[k] - values[k % 3]) * rig.unit > MOVED) return true;
    return false;
  }));
}

export function clipsFor(rig, character, { ground = false } = {}) {
  const studio = studioSkeleton(rig);
  const nodes = character.json.nodes;
  const tree = treeOf(character.json);
  const hips = tree.order.find((index) => nodes[index].name === 'Hips');
  if (hips === undefined) throw new Error('the character has no Hips: it is not on the Studio skeleton (run rig intake on it first)');
  const kept = [];
  const joints = new Set(character.json.skins?.[0]?.joints ?? nodes.map((_, index) => index));
  const walk = (index) => {
    if (nodes[index].mesh !== undefined || !joints.has(index) && !SOCKET.test(nodes[index].name ?? '')) return;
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
  const { clips: animations, grounded, halfKeys, moving, socketsMoved } = convertClips(rig, studio, target, scale, { ground, probe });
  return { model: { generator: 'studio rig clips', roots: [0], nodes: outNodes, meshes: [], skins: [], animations }, scale, studio, added, grounded, halfKeys, moving, socketsMoved };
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
