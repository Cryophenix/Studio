import { EASES, ELBOWS, FPS, JOINS, KNEES, POINTS, WHO } from './keys.js';

export const HANDS = ['empty'];
export const TIMES_AT_MOST = 8;
const SHORTEST_EVERY = 0.1;
const SHOT_WHY_NOT = { mix: 'the stage blends no two shots: use cut or fade', blur: 'the stage draws no blur: draw it with host.screen' };

const isNumber = (value) => typeof value === 'number' && Number.isFinite(value);
const isMap = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const written = (value) => (typeof value === 'function' ? 'a function' : String(JSON.stringify(value)).slice(0, 40));

const is = (passes, wanted) => (value, path, say) => {
  if (!passes(value)) say(`${path} is ${written(value)}; it is ${wanted}`);
};
const number = is(isNumber, 'a number');
const above = is((value) => isNumber(value) && value > 0, 'a number above zero');
const count = is((value) => Number.isInteger(value) && value > 0, 'a whole number of frames above zero');
const flag = is((value) => typeof value === 'boolean', 'true or false');
const colour = is((value) => /^#[0-9a-f]{6}$/i.test(value), "a colour written '#rrggbb'");
const triple = is((value) => Array.isArray(value) && value.length === 3 && value.every(isNumber), 'three numbers [x, y, z]');
const word = (words) => is((value) => words.includes(value), `one of ${words.join(', ')}`);

const fields = (shape, needed = [], refused = {}) => (value, path, say) => {
  if (!isMap(value)) return say(`${path} is ${written(value)}; it is { ${Object.keys(shape).join(', ')} }`);
  for (const name of Object.keys(value)) if (!shape[name]) say(refused[name] ? `${path}.${name}: ${refused[name]}` : `${path}.${name} is unknown; it takes ${Object.keys(shape).join(', ')}`);
  for (const name of needed) if (value[name] === undefined) say(`${path}.${name} is missing`);
  for (const [name, test] of Object.entries(shape)) if (value[name] !== undefined) test(value[name], `${path}.${name}`, say);
};

const listOf = (test) => (value, path, say) => {
  if (!Array.isArray(value)) return say(`${path} is ${written(value)}; it is a list`);
  value.forEach((item, n) => test(item, `${path}[${n}]`, say));
  if (value.some((item, n) => n && item?.f < value[n - 1]?.f)) say(`${path} is written in frame order`);
};

const mapOf = (test) => (value, path, say) => {
  if (!isMap(value)) return say(`${path} is ${written(value)}; it is a map of names`);
  for (const [name, item] of Object.entries(value)) test(item, `${path}.${name}`, say);
};

const turns = { pitch: number, yaw: number, roll: number };
const arm = { at: triple, elbow: word(Object.keys(ELBOWS)), turn: triple };
const leg = { at: triple, knee: word(Object.keys(KNEES)), turn: triple };
const pose = fields({
  hips: fields({ height: number, forward: number, side: number, ...turns }),
  spine: fields(turns),
  head: fields(turns),
  handL: fields(arm),
  handR: fields({ ...arm, grip: is((value) => isNumber(value) && value >= 0 && value <= 1, 'a number from 0 to 1') }),
  footL: fields(leg),
  footR: fields(leg),
  blade: fields({ aim: triple }, ['aim']),
});

function sceneShape(scene, frames) {
  const frame = is((value) => Number.isInteger(value) && value >= 0 && value < frames, `a whole frame from 0 to ${frames - 1}, ${FPS} to a second`);
  const ease = word(Object.keys(EASES));
  const place = (value, path, say) => (Array.isArray(value) ? triple : fields({ who: word(WHO), point: word(POINTS), add: triple }, ['who', 'point']))(value, path, say);
  const poseName = is((value) => Object.hasOwn(scene.poses ?? {}, value), `a name of stage.scene.poses (${Object.keys(scene.poses ?? {}).join(', ') || 'none'})`);
  const bodyKey = fields({ f: frame, pose: poseName, at: triple, ...turns, ease, arc: number, hide: flag, weapon: flag }, ['f']);
  const body = (value, path, say) => {
    listOf(bodyKey)(value, path, say);
    if (Array.isArray(value) && value[0] && value[0].at === undefined) say(`${path}[0].at is missing: a keyed body says where it starts`);
  };
  const shot = fields({
    f: frame,
    join: (value, path, say) => (value === 'mix' ? say(`${path}: ${SHOT_WHY_NOT.mix}`) : word(JOINS)(value, path, say)),
    frames: count,
    colour,
    out: fields({ frames: count, colour }),
    keys: listOf(fields({ f: frame, eye: place, aim: place, lens: above, roll: number, ease }, ['f'])),
    shake: listOf(fields({ f: frame, frames: count, strength: number }, ['f', 'frames', 'strength'])),
  }, ['f'], SHOT_WHY_NOT);
  return fields({ poses: mapOf(pose), bodies: fields({ a: body, b: body }), shots: listOf(shot), sway: flag });
}

export function stageProblems(stage = {}) {
  const problems = [];
  const say = (problem) => problems.push(problem);
  const { repeat, scene, hands, clip, length } = stage;
  if (hands !== undefined && !HANDS.includes(hands)) say(`stage.hands is ${written(hands)}; it is one of ${HANDS.join(', ')}`);
  if (repeat !== undefined) {
    fields({ every: above, release: above, lead: is((value) => isNumber(value) && value >= 0, 'a number from zero') }, ['every', 'release', 'lead'])(repeat, 'stage.repeat', say);
    if (repeat?.every < SHORTEST_EVERY) say(`stage.repeat.every is ${repeat.every} s; releases are at least ${SHORTEST_EVERY} s apart`);
    if (repeat?.lead > repeat?.release) say(`stage.repeat.lead is at most stage.repeat.release (${repeat.release}): the play cannot start before the clip`);
    if (typeof clip !== 'string') say('stage.repeat replays the part of stage.clip around the release: name the clip');
  }
  if (scene !== undefined) {
    if (!(length > 0)) say('stage.scene keys frames of the whole effect: stage.length is missing');
    else {
      const longest = length + (repeat?.every > 0 ? (TIMES_AT_MOST - 1) * repeat.every : 0);
      sceneShape(scene ?? {}, Math.round(longest * FPS))(scene, 'stage.scene', say);
      if (repeat !== undefined && scene?.bodies !== undefined) say('stage.scene.bodies does not go with stage.repeat: the repeat moves the bodies; keep only stage.scene.shots');
    }
  }
  return problems;
}
