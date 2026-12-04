import { readGlb } from '../../tools/files.mjs';
import { compose, multiply, origin, slerp } from './maths.js';

export const FPS = 30;
const PREFIX = /^mixamorig\d*:?/;
const COMPONENTS = { 5120: [Int8Array, 127], 5121: [Uint8Array, 255], 5122: [Int16Array, 32767], 5123: [Uint16Array, 65535], 5125: [Uint32Array, 0], 5126: [Float32Array, 0] };
const SIZES = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };

export const boneName = (name = '') => name.replace(PREFIX, '');

function reader(gltf, bin) {
  return (index) => {
    const accessor = gltf.accessors[index], view = gltf.bufferViews[accessor.bufferView];
    const [Kind, top] = COMPONENTS[accessor.componentType], size = SIZES[accessor.type];
    const step = view.byteStride ? view.byteStride / Kind.BYTES_PER_ELEMENT : size;
    const raw = new Kind(bin.buffer, bin.byteOffset + (view.byteOffset ?? 0) + (accessor.byteOffset ?? 0), (accessor.count - 1) * step + size);
    return Array.from({ length: accessor.count }, (_, k) => Array.from({ length: size }, (_, c) => {
      const value = raw[k * step + c];
      return accessor.normalized && top ? Math.max(value / top, -1) : value;
    }));
  };
}

function sampler(times, values, interpolation, path) {
  const cubic = interpolation === 'CUBICSPLINE';
  const key = (k) => (cubic ? values[k * 3 + 1] : values[k]);
  return (time) => {
    if (time <= times[0]) return key(0);
    const last = times.length - 1;
    if (time >= times[last]) return key(last);
    let k = 0;
    while (times[k + 1] < time) k++;
    if (interpolation === 'STEP') return key(k);
    const span = times[k + 1] - times[k], t = (time - times[k]) / span;
    if (cubic) {
      const t2 = t * t, t3 = t2 * t;
      const a = values[k * 3 + 1], out = values[k * 3 + 2], into = values[(k + 1) * 3], b = values[(k + 1) * 3 + 1];
      const value = a.map((v, i) => (2 * t3 - 3 * t2 + 1) * v + (t3 - 2 * t2 + t) * span * out[i] + (-2 * t3 + 3 * t2) * b[i] + (t3 - t2) * span * into[i]);
      if (path !== 'rotation') return value;
      const size = Math.hypot(...value);
      return value.map((v) => v / size);
    }
    return path === 'rotation' ? slerp(key(k), key(k + 1), t) : key(k).map((v, i) => v + (key(k + 1)[i] - v) * t);
  };
}

export const tipOf = (socket) => `tip:${socket}`;

function addTips(nodes, roots) {
  const world = worldOf(nodes, roots, nodes.map((node) => localOf(node)));
  const at = world.map(origin);
  const named = new Map(nodes.map((node) => [node.name, node.index]));
  for (const side of ['Left', 'Right']) {
    const hand = named.get(`${side}Hand`), forearm = named.get(`${side}ForeArm`);
    if (hand === undefined || forearm === undefined) continue;
    const length = Math.hypot(...at[hand].map((v, i) => v - at[forearm][i]));
    const under = (node) => {
      for (let k = nodes[node].parent; k !== undefined; k = nodes[k].parent) if (k === hand) return true;
      return false;
    };
    const socket = nodes.find((node) => node.name.startsWith('socket_') && under(node.index));
    if (!socket) continue;
    const index = nodes.length;
    const stretch = Math.hypot(world[socket.index][4], world[socket.index][5], world[socket.index][6]);
    nodes.push({ index, name: tipOf(socket.name), children: [], parent: socket.index, rest: { translation: [0, length / stretch, 0], rotation: [0, 0, 0, 1], scale: [1, 1, 1] } });
    socket.children = [...socket.children, index];
  }
}

export function readClips(file) {
  const { gltf, bin } = readGlb(file);
  const read = reader(gltf, bin);
  const nodes = gltf.nodes.map((node, index) => ({
    index,
    name: boneName(node.name),
    children: node.children ?? [],
    rest: {
      translation: node.translation ?? [0, 0, 0],
      rotation: node.rotation ?? [0, 0, 0, 1],
      scale: node.scale ?? [1, 1, 1],
    },
    matrix: node.matrix,
  }));
  for (const node of nodes) for (const child of node.children) nodes[child].parent = node.index;
  const roots = gltf.scenes?.[gltf.scene ?? 0]?.nodes ?? nodes.filter((node) => node.parent === undefined).map((node) => node.index);
  addTips(nodes, roots);
  const clips = (gltf.animations ?? []).map((animation, k) => {
    const channels = animation.channels.filter((channel) => channel.target.node !== undefined && channel.target.path !== 'weights').map((channel) => {
      const spec = animation.samplers[channel.sampler];
      const times = read(spec.input).map(([t]) => t);
      return { node: channel.target.node, path: channel.target.path, times, at: sampler(times, read(spec.output), spec.interpolation ?? 'LINEAR', channel.target.path) };
    });
    const start = Math.min(...channels.map((c) => c.times[0])), end = Math.max(...channels.map((c) => c.times[c.times.length - 1]));
    const keyed = Math.max(...channels.map((c) => c.times.length));
    return { name: animation.name ?? `clip-${k}`, channels, start, seconds: end - start, sourceRate: keyed > 1 ? (keyed - 1) / (end - start) : null };
  });
  return { nodes, roots, clips, byName: new Map(nodes.map((node) => [node.name, node.index])) };
}

function worldOf(nodes, roots, local) {
  const world = new Array(nodes.length);
  const walk = (index, above) => {
    world[index] = above ? multiply(above, local[index]) : local[index];
    for (const child of nodes[index].children) walk(child, world[index]);
  };
  for (const root of roots) walk(root, null);
  return world;
}

const localOf = (node, pose) => node.matrix && !pose ? node.matrix : compose(pose?.translation ?? node.rest.translation, pose?.rotation ?? node.rest.rotation, pose?.scale ?? node.rest.scale);

export function restPose(model) {
  const world = worldOf(model.nodes, model.roots, model.nodes.map((node) => localOf(node)));
  return { at: world.map(origin) };
}

export function play(model, clip) {
  const count = Math.max(1, Math.round(clip.seconds * FPS) + 1);
  const frames = [];
  for (let f = 0; f < count; f++) {
    const time = clip.start + Math.min(f / FPS, clip.seconds);
    const pose = model.nodes.map((node) => ({ ...node.rest }));
    for (const channel of clip.channels) pose[channel.node][channel.path] = channel.at(time);
    const world = worldOf(model.nodes, model.roots, model.nodes.map((node, k) => localOf(node, pose[k])));
    frames.push({ at: world.map(origin) });
  }
  return frames;
}
