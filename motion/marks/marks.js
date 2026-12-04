import { bodyOf, reachOf } from './body.js';
import { FPS, play, readClips, restPose } from './clip.js';
import { LIMITS, loopOf, moment, plantsOf, round, seriesOf, stillnessOf, strikesOf, travelOf } from './measure.js';

const seconds = (frame) => round(frame / FPS, 3);
const words = (list) => (list.length ? list.join('; ') : undefined);

function restsExtended(series, blow) {
  const { frames, last } = series;
  const slow = (f) => blow.speed[f] < LIMITS.restAfter * blow.speed[blow.peak];
  let from = blow.contact;
  while (from < last && !slow(from)) from++;
  let to = from;
  while (to < last && slow(to + 1)) to++;
  const extended = reachOf(blow.end, frames[from]) / blow.end.reach >= LIMITS.extended;
  return to - from >= 4 && from - blow.contact <= 8 && extended ? [from, to] : null;
}

function strikeOf(body, series, blow, main, rivals) {
  const notes = [];
  const speed = (b) => round(b.speed[b.peak], 1);
  for (const rival of rivals) notes.push(`another blow of similar speed: ${rival.end.name} at ${seconds(rival.peak)} s (${speed(rival)} m/s against ${speed(blow)})`);
  const partners = blow.with.filter((other) => other.end.name !== blow.end.name && other.pace >= LIMITS.similar * blow.pace);
  if (partners.length) notes.push(`${partners.map((other) => `${other.end.name} (fastest at ${seconds(other.peak)} s)`).join(', ')} strikes with it: a two-handed or two-limbed blow, the contact is the fastest limb's`);
  if (blow.pace < LIMITS.sureSpeed) notes.push(`a slow blow (${speed(blow)} m/s): it may be a gesture rather than a strike`);
  if (blow.extension < LIMITS.extended) notes.push(`the limb is bent at its fastest (${Math.round(blow.extension * 100)} % of its length): the blow may land a little later, as it straightens`);
  const rest = restsExtended(series, blow);
  if (rest) notes.push(`the limb then rests extended from ${seconds(rest[0])} to ${seconds(rest[1])} s: a release or a held blow may be marked anywhere in that rest`);
  if (blow.start === 0 && blow.speed[0] >= LIMITS.movingAtStart * blow.speed[blow.peak]) notes.push('the wind-up starts on the first frame: the clip may begin inside it');
  if (blow.settled >= series.last) notes.push('the pose is still moving on the last frame: the recovery runs past the clip');
  return {
    ...(main ? { main: true } : {}),
    limb: blow.end.name,
    anticipation: moment(blow.start),
    wind_up_top: moment(blow.top),
    strike: moment(blow.burst),
    contact: moment(blow.contact),
    chain: moment(blow.chain),
    recovery: { from: moment(blow.chain), to: moment(blow.settled) },
    speed_m_s: speed(blow),
    extension: round(blow.extension),
    ...(notes.length ? { note: words(notes) } : {}),
  };
}

function marksOf(model, body, clip) {
  const series = seriesOf(body, play(model, clip));
  const { last } = series;
  const { strikes, passed } = strikesOf(body, series);
  const main = strikes.reduce((best, blow) => (!best || blow.pace > best.pace ? blow : best), null);
  const plants = plantsOf(body, series);
  const travel = travelOf(body, series);
  const loop = loopOf(series);
  const still = stillnessOf(series);
  const notes = {};
  const listed = strikes.map((blow) => strikeOf(body, series, blow, blow === main, blow === main ? strikes.filter((other) => other !== blow && other.pace >= LIMITS.similar * blow.pace) : []));
  if (!strikes.length && passed.length) {
    const fastest = passed.reduce((best, blow) => (blow.pace > best.pace ? blow : best));
    notes.strike = `no blow: the fastest move (${fastest.end.name} at ${seconds(fastest.peak)} s, ${round(fastest.speed[fastest.peak], 1)} m/s) is not aimed in front of the body`;
  }
  const loops = loop.seamless && !main;
  if (loop.seamless && main) notes.loop = 'the last pose is the first, so it can loop, but it holds a blow: set loop by hand if it should';
  else if (!loop.seamless && loop.best.gap < LIMITS.loopGap * 2) notes.loop = `nearly loops: the best pair of frames is ${round(loop.best.gap * 100, 0)} % of a leg apart`;
  if (still.note) notes.twos = still.note;
  if (clip.sourceRate && Math.abs(clip.sourceRate - FPS) > 0.5) notes.rate = `keyed at ${round(clip.sourceRate, 1)} a second, measured at ${FPS}`;
  if (plants.belt) notes.plants = `the feet slide back at ${round(plants.belt, 1)} m/s while down (travel taken out of the clip): plants are measured against that slide`;
  if (!plants.feet.length) notes.plants = 'no foot is planted anywhere: the character is in the air, sliding, or the floor is not at height 0';
  const marks = {};
  if (main) {
    marks.contact = seconds(main.contact);
    marks.chain = seconds(main.chain);
  }
  return {
    format: 'studio-marks/1',
    clip: clip.name,
    fps: FPS,
    frames: last + 1,
    seconds: seconds(last),
    marks,
    strikes: listed,
    plants: plants.feet,
    hand_plants: plants.hands,
    travel,
    loop: loops,
    loop_span: { from: moment(loop.best.from), to: moment(loop.best.to), gap: round(loop.best.gap, 3) },
    holds: still.holds.map(({ from, to }) => [seconds(from), seconds(to - from)]),
    twos: still.twos,
    ...(Object.keys(notes).length ? { notes } : {}),
  };
}

const plain = (value) => value === null || typeof value !== 'object';
const brief = (value) => plain(value) && !(typeof value === 'string' && value.length > 40);
const short = (value) => plain(value) || (Array.isArray(value) ? value.every(brief) : Object.values(value).every((inner) => brief(inner) || (Array.isArray(inner) && inner.every(brief))));
const line = (value) => {
  if (plain(value)) return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(line).join(', ')}]`;
  const entries = Object.entries(value);
  return entries.length ? `{ ${entries.map(([key, inner]) => `${JSON.stringify(key)}: ${line(inner)}`).join(', ')} }` : '{}';
};

export function marksText(value, indent = '') {
  if (short(value) || (Array.isArray(value) && !value.length)) return line(value);
  const inner = `${indent}  `;
  if (Array.isArray(value)) return `[\n${value.map((item) => inner + marksText(item, inner)).join(',\n')}\n${indent}]`;
  return `{\n${Object.entries(value).map(([key, item]) => `${inner}${JSON.stringify(key)}: ${marksText(item, inner)}`).join(',\n')}\n${indent}}`;
}

export function measureFile(file, only) {
  const model = readClips(file);
  const body = bodyOf(model, restPose(model));
  const clips = only ? model.clips.filter((clip) => clip.name === only) : model.clips;
  if (only && !clips.length) throw new Error(`no clip ${only} in ${file}: ${model.clips.map((clip) => clip.name).join(', ')}`);
  return clips.map((clip) => marksOf(model, body, clip));
}
