import { rangeProblems } from './settings.js';
import { stageProblems } from './stage/check.js';
import { timelineProblems } from './timeline.js';

const CALLS = ['start', 'step', 'clear'];
const STAGE_KEYS = ['clip', 'length', 'range', 'react', 'repeat', 'scene', 'hands'];
const REACT_KEYS = ['clip', 'at', 'from', 'last'];
const LAST_KEYS = ['clip', 'from'];

function reactionProblems(react, path, keys) {
  const problems = Object.keys(react).filter((key) => !keys.includes(key)).map((key) => `${path}.${key} is unknown; it takes ${keys.join(', ')}`);
  if (typeof react.clip !== 'string') problems.push(`${path}.clip is the name of the clip the target plays when hit`);
  if (react.from !== undefined && !(react.from >= 0)) problems.push(`${path}.from is a second of the clip, 0 or more`);
  return problems;
}

export function entryProblems(entry) {
  if (typeof entry?.create !== 'function') return ['its default export must be { create(host) }'];
  const problems = [];
  const settings = entry.settings ?? {};
  if (typeof settings !== 'object') problems.push('settings is an object of plain values');
  else problems.push(...timelineProblems(settings), ...rangeProblems(settings, entry.ranges));
  for (const key of Object.keys(entry.stage ?? {})) if (!STAGE_KEYS.includes(key)) problems.push(`stage.${key} is unknown; stage takes ${STAGE_KEYS.join(', ')}`);
  const react = entry.stage?.react;
  if (react !== undefined) {
    problems.push(...reactionProblems(react, 'stage.react', REACT_KEYS), ...(react.last ? reactionProblems(react.last, 'stage.react.last', LAST_KEYS) : []));
    if (typeof react.at === 'string' ? !Number.isFinite(settings.beats?.[react.at]) : !Number.isFinite(react.at)) problems.push('stage.react.at is a time in seconds or the name of a beat');
  }
  for (const key of ['length', 'range']) if (entry.stage?.[key] !== undefined && !(entry.stage[key] > 0)) problems.push(`stage.${key} is a number above zero`);
  return [...problems, ...stageProblems(entry.stage)];
}

export function effectProblems(effect) {
  return CALLS.filter((call) => typeof effect?.[call] !== 'function').map((call) => `create(host) must return ${call}()`);
}
