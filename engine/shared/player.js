import { AnimationMixer, LoopOnce, LoopRepeat } from 'three';

const HIPS_TRAVEL = 'Hips.position';

export function inPlace(clip) {
  const copy = clip.clone();
  const track = copy.tracks.find((one) => one.name === HIPS_TRAVEL);
  if (!track) return copy;
  const values = track.values, [x, , z] = values;
  for (let i = 0; i < values.length; i += 3) {
    values[i] = x;
    values[i + 2] = z;
  }
  return copy;
}

export function player(root, clips) {
  const mixer = new AnimationMixer(root);
  const byName = new Map(clips.map((clip) => [clip.name, clip]));
  const actions = new Map();
  const actionOf = (name) => {
    if (!actions.has(name)) {
      const clip = byName.get(name);
      if (!clip) throw new Error(`no clip ${name}`);
      const action = mixer.clipAction(clip);
      action.setLoop(LoopOnce, 1);
      action.clampWhenFinished = true;
      actions.set(name, action);
    }
    return actions.get(name);
  };
  return {
    clips: [...byName.keys()],
    has: (name) => byName.has(name),
    length: (name) => byName.get(name)?.duration ?? 0,
    pose(layers) {
      const used = new Set(layers.map((layer) => layer.clip));
      for (const [name, action] of actions) if (!used.has(name)) action.stop();
      for (const { clip, time, weight = 1, loop = false } of layers) {
        const action = actionOf(clip);
        const length = byName.get(clip).duration;
        action.setLoop(loop ? LoopRepeat : LoopOnce, Infinity);
        if (!action.isRunning()) action.play();
        action.paused = true;
        action.time = loop ? ((time % length) + length) % length : Math.min(Math.max(time, 0), length - 1e-4);
        action.setEffectiveWeight(weight);
      }
      mixer.update(0);
      root.updateMatrixWorld(true);
    },
  };
}

export const fadeWeight = (into, blend) => (blend > 0 ? Math.min(1, Math.max(0, into / blend)) : 1);
