import { guardLimits, watchFrames } from '../../engine/render/guard.js';
import { addressWithProfile, currentProfile, profiles } from '../../engine/render/switches.js';

const labelOf = (name) => profiles().find((profile) => profile.name === name)?.label ?? name;
const lighterThan = (name) => {
  const at = guardLimits.ladder.indexOf(name);
  return at < 0 ? guardLimits.offLadder : guardLimits.ladder[at + 1] ?? null;
};

export function guardFrames(renderer, { off = false, pause, tell }) {
  if (off) return { begin() {}, end() {} };
  const profile = currentProfile(), lighter = lighterThan(profile);
  const cooled = (text) => tell('Drawing is slowed down', `${text} Raise it again under Effects, Frames a second.`);
  const watch = (mostMB) => watchFrames(renderer.getContext(), { stepDown, cooled, mostMB });
  let watching = watch(guardLimits.graphicsMB);

  function stepDown(why) {
    pause(true);
    tell('Drawing is paused, to spare the computer', `${why} in the look ${labelOf(profile)}.`, [
      ['Draw again', () => {
        watching = watch(Infinity);
        pause(false);
      }],
      ...(lighter ? [[`Open in ${labelOf(lighter)}, a lighter look`, () => location.assign(addressWithProfile(lighter))]] : []),
    ]);
  }

  return { begin: (drawing) => watching.begin(drawing), end: (drew, times) => watching.end(drew, times) };
}
