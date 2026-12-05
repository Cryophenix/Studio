import { bodyOf } from './marks/body.js';
import { play, readClips, restPose } from './marks/clip.js';
import { compose, multiply, slerp } from './marks/maths.js';
import { seriesOf } from './marks/measure.js';

export function characterOf(file) {
  const model = readClips(file);
  const rest = restPose(model);
  return { file, model, rest, body: bodyOf(model, rest) };
}

export function findClip(character, name) {
  const clip = character.model.clips.find((each) => each.name === name);
  if (!clip) throw new Error(`no clip ${name} in ${character.file}: ${character.model.clips.map((each) => each.name).join(', ')}`);
  return clip;
}

const hipsRestOf = (character) => character.model.nodes[character.body.hips].rest.translation;

export function hipsMove(source, target) {
  const from = hipsRestOf(source), to = hipsRestOf(target);
  const ratio = target.body.leg / source.body.leg;
  return (value) => value.map((v, i) => to[i] + (v - from[i]) * ratio);
}

export function clipOn(source, clip, target) {
  if (source === target) return clip;
  const moveHips = hipsMove(source, target);
  const channels = clip.channels.flatMap((channel) => {
    const node = target.model.byName.get(source.model.nodes[channel.node].name);
    if (node === undefined) return [];
    const hips = node === target.body.hips && channel.path === 'translation';
    return [{ ...channel, node, at: hips ? (time) => moveHips(channel.at(time)) : channel.at }];
  });
  return { ...clip, channels };
}

export function framesOn(source, clip, target) {
  return play(target.model, clipOn(source, clip, target));
}

export function poseGap(character, a, b) {
  return seriesOf(character.body, [a, b]).poseGap(0, 1);
}

export function poseAt(character, clip, time, { inPlace = false } = {}) {
  const { model, body } = character;
  const pose = model.nodes.map((node) => ({ ...node.rest }));
  const at = clip.start + Math.max(0, Math.min(time, clip.seconds));
  for (const channel of clip.channels) pose[channel.node][channel.path] = channel.at(at);
  if (inPlace) {
    const travel = clip.channels.find((channel) => channel.node === body.hips && channel.path === 'translation');
    if (travel) {
      const first = travel.at(clip.start);
      const hips = pose[body.hips].translation;
      pose[body.hips].translation = [first[0], hips[1], first[2]];
    }
  }
  return pose;
}

export function mixPoses(a, b, weight) {
  return a.map((one, k) => ({
    translation: one.translation.map((v, i) => v + (b[k].translation[i] - v) * weight),
    rotation: slerp(one.rotation, b[k].rotation, weight),
    scale: one.scale.map((v, i) => v + (b[k].scale[i] - v) * weight),
  }));
}

export function worldsOf(model, pose) {
  const world = new Array(model.nodes.length);
  const walk = (index, above) => {
    const local = compose(pose[index].translation, pose[index].rotation, pose[index].scale);
    world[index] = above ? multiply(above, local) : local;
    for (const child of model.nodes[index].children) walk(child, world[index]);
  };
  for (const root of model.roots) walk(root, null);
  return world;
}

export const pointIn = (matrix, [x, y, z]) => [0, 1, 2].map((i) => matrix[i] * x + matrix[4 + i] * y + matrix[8 + i] * z + matrix[12 + i]);
