import { guardLimits, watchFrames } from '../../engine/render/guard.js';

export function guardFrames(gl, { off = false, label, lighter, where, timed, pause, tell }) {
  if (off) return { begin() {}, end() {} };

  function stepDown(why) {
    pause(true);
    tell('Drawing is paused, to spare the computer', `${why} in ${label}.`, [
      ['Draw again', () => {
        watching = watch(Infinity);
        pause(false);
      }],
      ...(lighter ? [[`Open in ${lighter.label}, a lighter drawing`, () => location.assign(lighter.address)]] : []),
    ]);
  }

  const cooled = (text) => tell('Drawing is slowed down', `${text} Raise it again under ${where}, Frames a second.`);
  const watch = (mostMB) => watchFrames(gl, { stepDown, cooled, timed, mostMB });
  let watching = watch(guardLimits.graphicsMB);

  return { begin: (drawing) => watching.begin(drawing), end: (drew, times) => watching.end(drew, times) };
}
