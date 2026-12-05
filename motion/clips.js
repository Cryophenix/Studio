import { basename } from 'node:path';
import { checkRig } from '../rig/check.js';
import { openGlb } from '../export/glb.mjs';
import { modelOf, writeModel } from '../rig/gltf.js';
import { measureFile } from './marks/marks.js';
import { characterOf, framesOn, hipsMove, poseGap } from './pose.js';
import { skeleton } from '../rig/contract.js';

const RATE = skeleton.clips.sample_rate;

export function listOf(files) {
  return files.flatMap((file) => measureFile(file).map((marks) => {
    const main = marks.strikes.find((strike) => strike.main);
    return {
      file: basename(file),
      clip: marks.clip,
      seconds: marks.seconds,
      frames: marks.frames,
      travel: marks.travel.in_place ? 0 : marks.travel.distance,
      turn: marks.travel.turn_deg,
      loop: marks.loop,
      loopGap: marks.loop_span.gap,
      blows: marks.strikes.length,
      contact: main ? { at: main.contact.at, limb: main.limb } : null,
      plants: marks.plants.length,
      holds: marks.holds.length,
      twos: marks.twos,
    };
  }));
}

export function distances(files, { from, to } = {}) {
  const characters = files.map(characterOf);
  const on = characters[0];
  const ends = characters.flatMap((character) => character.model.clips.map((clip) => {
    const frames = framesOn(character, clip, on);
    return { name: clip.name, file: basename(character.file), first: frames[0], last: frames[frames.length - 1] };
  }));
  for (const names of [from, to].filter(Boolean)) {
    const missing = names.filter((name) => !ends.some((end) => end.name === name));
    if (missing.length) throw new Error(`no clip ${missing.join(', ')} in ${files.join(', ')}`);
  }
  const pick = (names) => (names ? names.flatMap((name) => ends.filter((end) => end.name === name)) : ends);
  const rows = pick(from), columns = pick(to);
  return {
    on: basename(on.file),
    rows: rows.map((row) => row.name),
    columns: columns.map((column) => column.name),
    gaps: rows.map((row) => columns.map((column) => poseGap(on, row.last, column.first))),
  };
}

export async function merge(characterFile, files, { only, out }) {
  const faults = [];
  const passes = async (file) => {
    const { faults: found } = checkRig(openGlb(file));
    for (const fault of found) faults.push(`${file}: ${fault}`);
    return !found.length;
  };
  if (!(await passes(characterFile))) return { faults };
  const model = modelOf(openGlb(characterFile));
  const target = characterOf(characterFile);
  const nodeOf = new Map(model.nodes.map((node, index) => [node.name, index]));
  const taken = new Set(model.animations.map((animation) => animation.name));
  const joints = (model.skins[0]?.joints ?? []).filter((index) => !model.nodes[index].name.startsWith('socket_'));
  const added = [];
  for (const file of files) {
    if (!(await passes(file))) continue;
    const source = modelOf(openGlb(file));
    const moveHips = hipsMove(characterOf(file), target);
    for (const animation of source.animations) {
      if (only && !only.includes(animation.name)) continue;
      if (taken.has(animation.name)) {
        faults.push(`${file}: clip ${animation.name} is already in the merged file`);
        continue;
      }
      let missing = 0;
      const channels = animation.channels.flatMap((channel) => {
        const node = nodeOf.get(source.nodes[channel.node].name);
        if (node === undefined) {
          missing++;
          return [];
        }
        if (node !== target.body.hips || channel.path !== 'translation') return [{ ...channel, node }];
        const values = new Float32Array(channel.values.length);
        for (let k = 0; k < values.length; k += 3) values.set(moveHips([...channel.values.subarray(k, k + 3)]), k);
        return [{ ...channel, node, values }];
      });
      const turned = new Set(channels.filter((channel) => channel.path === 'rotation').map((channel) => channel.node));
      const { times } = channels.reduce((longest, channel) => (channel.times.length > longest.times.length ? channel : longest));
      for (const joint of joints.filter((index) => !turned.has(index))) {
        const rest = model.nodes[joint].rotation ?? [0, 0, 0, 1];
        channels.push({ node: joint, path: 'rotation', times, values: Float32Array.from({ length: times.length * 4 }, (_, k) => rest[k % 4]) });
      }
      taken.add(animation.name);
      model.animations.push({ name: animation.name, channels });
      added.push({ clip: animation.name, file: basename(file), missing });
    }
  }
  const asked = only?.filter((name) => !added.some((each) => each.clip === name)) ?? [];
  for (const name of asked) faults.push(`no clip ${name} merged from ${files.join(', ')}`);
  if (faults.length) return { faults, added };
  model.generator = 'studio clips merge';
  writeModel(out, model);
  const { faults: after } = checkRig(openGlb(out));
  return { faults: after.map((fault) => `${out}: ${fault}`), added, total: model.animations.length };
}

export function valueAt({ times, values }, width, t) {
  const last = times.length - 1;
  if (t <= times[0] || last === 0) return Array.from(values.subarray(0, width));
  if (t >= times[last]) return Array.from(values.subarray(last * width, last * width + width));
  let k = 1;
  while (times[k] < t) k++;
  const share = (t - times[k - 1]) / (times[k] - times[k - 1]), a = values.subarray((k - 1) * width, k * width), b = values.subarray(k * width, (k + 1) * width);
  if (width !== 4) return Array.from(a, (value, i) => value + (b[i] - value) * share);
  const same = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3] < 0 ? -1 : 1;
  const mixed = Array.from(a, (value, i) => value + (same * b[i] - value) * share), length = Math.hypot(...mixed);
  return mixed.map((value) => value / length);
}

export function cut(file, { clip, from = 0, to = Infinity, speed = 1, name, out }) {
  const model = modelOf(openGlb(file));
  const source = model.animations.find((animation) => animation.name === clip);
  if (!source) throw new Error(`no clip ${clip} in ${basename(file)}: ${model.animations.map((animation) => animation.name).join(', ')}`);
  if (model.animations.some((animation) => animation.name === name)) throw new Error(`${basename(file)} already has a clip ${name}`);
  const length = Math.max(...source.channels.map((channel) => channel.times.at(-1)));
  const end = Math.min(to, length);
  if (!(from >= 0 && end > from && speed > 0)) throw new Error(`the window ${from} to ${to} s at speed ${speed} is empty: ${clip} lasts ${length.toFixed(3)} s`);
  const frames = Math.max(1, Math.round(((end - from) / speed) * RATE));
  const times = Float32Array.from({ length: frames + 1 }, (_, k) => k / RATE);
  const channels = source.channels.map((channel) => {
    const width = channel.path === 'rotation' ? 4 : 3, values = new Float32Array(times.length * width);
    times.forEach((t, k) => values.set(valueAt(channel, width, Math.min(end, from + t * speed)), k * width));
    return { ...channel, times, values };
  });
  model.animations.push({ name, channels });
  model.generator = 'studio clips cut';
  writeModel(out, model);
  const { faults } = checkRig(openGlb(out));
  return { faults: faults.map((fault) => `${out}: ${fault}`), seconds: frames / RATE, frames: frames + 1 };
}
