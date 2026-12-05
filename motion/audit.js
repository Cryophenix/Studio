import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { distance, length, sub } from './marks/maths.js';
import { GRAPH_FORMAT, caseOf, sequenceOf } from './graph.js';
import { characterOf, clipOn, mixPoses, pointIn, poseAt, worldsOf } from './pose.js';

const AUDIT = {
  step: 1 / 60,
  margin: 0.1,
  inertialSpan: 3,
  finer: 8,
  snapMove: 0.02,
  snapShare: 0.6,
  maxTurnRate: 12,
  maxSlideRate: 3,
  gravity: 9.81,
};
const KINDS = ['fade', 'inertial'];

const multiplyQ = (a, b) => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
  a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
  a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
];
const inverseQ = (q) => [-q[0], -q[1], -q[2], q[3]];

function turnVector(q) {
  const sign = q[3] < 0 ? -1 : 1;
  const sine = Math.hypot(q[0], q[1], q[2]);
  if (sine < 1e-9) return [0, 0, 0];
  const angle = 2 * Math.atan2(sine, q[3] * sign);
  return [q[0], q[1], q[2]].map((v) => (sign * angle * v) / sine);
}

function turnOf(vector) {
  const angle = length(vector);
  if (angle < 1e-9) return [0, 0, 0, 1];
  const s = Math.sin(angle / 2) / angle;
  return [vector[0] * s, vector[1] * s, vector[2] * s, Math.cos(angle / 2)];
}

const clampLength = (vector, top) => {
  const size = length(vector);
  return size > top ? vector.map((v) => (v * top) / size) : vector;
};

export function clipsOf(spec, file) {
  if (!spec.character) throw new Error(`${file}: no character`);
  const folder = dirname(file);
  const character = characterOf(resolve(folder, spec.character));
  const sources = [character, ...(spec.clips ?? []).map((other) => characterOf(resolve(folder, other)))];
  const clipNamed = (name) => {
    const found = sources.flatMap((source) => source.model.clips.filter((clip) => clip.name === name).map((clip) => ({ source, clip })));
    if (!found.length) throw new Error(`${file}: no clip ${name} in ${sources.map((source) => source.file).join(', ')}`);
    if (found.length > 1) throw new Error(`${file}: clip ${name} is in ${found.map(({ source }) => source.file).join(' and ')}`);
    return clipOn(found[0].source, found[0].clip, character);
  };
  return { character, sources, clipNamed };
}

export function readSequence(file, { caseName } = {}) {
  const spec = JSON.parse(readFileSync(file, 'utf8'));
  if (spec.format === GRAPH_FORMAT) {
    if (!caseName) throw new Error(`${file}: a ${GRAPH_FORMAT} file is audited one case at a time (--case <name>)`);
    const { clipNamed } = clipsOf(spec, file);
    return sequenceFrom(sequenceOf(spec, caseOf(spec, caseName).path, (name) => clipNamed(name).seconds), file);
  }
  if (caseName) throw new Error(`${file}: --case is for a ${GRAPH_FORMAT} file`);
  return sequenceFrom(spec, file);
}

export function sequenceFrom(spec, file) {
  if (spec.format !== 'studio-sequence/1') throw new Error(`${file}: format is not studio-sequence/1`);
  if (!spec.steps?.length) throw new Error(`${file}: no steps`);
  const kind = spec.blend ?? 'fade';
  if (!KINDS.includes(kind)) throw new Error(`${file}: blend is ${KINDS.join(' or ')}`);
  const { character, clipNamed } = clipsOf(spec, file);
  let start = 0;
  const steps = spec.steps.map((step, k) => {
    const clip = clipNamed(step.clip);
    const from = step.from ?? 0, rate = step.rate ?? 1;
    const seconds = step.seconds ?? (clip.seconds - from) / rate;
    const placed = { name: step.clip, clip, from, rate, seconds, start, blend: k ? step.blend ?? 0 : 0, loop: !!step.loop, cut: !!step.cut };
    start += seconds;
    return placed;
  });
  const points = [
    ...character.body.hands.map((hand) => ({ name: hand.name, node: hand.point, offset: [0, 0, 0] })),
    ...character.body.feet.map((foot) => ({ name: foot.name, node: foot.point, offset: [0, 0, 0] })),
    { name: 'Hips', node: character.body.hips, offset: [0, 0, 0] },
    ...character.model.nodes.filter((node) => node.name.startsWith('socket_')).map((node) => ({ name: node.name, node: node.index, offset: [0, 0, 0] })),
    ...Object.entries(spec.points ?? {}).map(([name, { on, offset = [0, 0, 0] }]) => {
      const node = character.model.byName.get(on);
      if (node === undefined) throw new Error(`${file}: point ${name} is on ${on}, which the character does not have`);
      return { name, node, offset };
    }),
  ];
  return { file, kind, limits: spec.limits ?? {}, character, steps, points, end: start };
}

function player(sequence) {
  const { character, steps, kind } = sequence;
  const clipTime = (step, t) => {
    const time = step.from + (t - step.start) * step.rate;
    return step.loop ? ((time % step.clip.seconds) + step.clip.seconds) % step.clip.seconds : time;
  };
  const own = (k, t) => poseAt(character, steps[k].clip, clipTime(steps[k], t), { inPlace: true });
  const offsets = new Map();
  const offsetOf = (k) => {
    if (offsets.has(k)) return offsets.get(k);
    const { start, blend } = steps[k], h = AUDIT.step;
    const before = posed(k - 1, start), earlier = posed(k - 1, start - h);
    const now = own(k, start), nowEarlier = own(k, start - h);
    const channels = now.map((pose, n) => {
      const gap = turnVector(multiplyQ(before[n].rotation, inverseQ(pose.rotation)));
      const leaving = turnVector(multiplyQ(before[n].rotation, inverseQ(earlier[n].rotation)));
      const entering = turnVector(multiplyQ(pose.rotation, inverseQ(nowEarlier[n].rotation)));
      const slide = sub(before[n].translation, pose.translation);
      const slideRate = sub(sub(before[n].translation, earlier[n].translation), sub(pose.translation, nowEarlier[n].translation)).map((v) => v / h);
      return {
        turn: gap,
        turnRate: clampLength(sub(leaving, entering).map((v) => v / h), AUDIT.maxTurnRate),
        slide,
        slideRate: clampLength(slideRate, AUDIT.maxSlideRate),
      };
    });
    const found = { channels, stiffness: (2 * Math.LN2) / blend };
    offsets.set(k, found);
    return found;
  };
  const decayed = (value, rate, stiffness, dt) => value.map((v, i) => (v + (rate[i] + v * stiffness) * dt) * Math.exp(-stiffness * dt));
  function posed(k, t) {
    const { start, blend } = steps[k];
    if (k > 0 && t < start) return posed(k - 1, t);
    const pose = own(k, t);
    if (k === 0 || blend <= 0) return pose;
    if (kind === 'fade') return t < start + blend ? mixPoses(posed(k - 1, t), pose, (t - start) / blend) : pose;
    const { channels, stiffness } = offsetOf(k);
    const dt = t - start;
    return pose.map((one, n) => ({
      ...one,
      rotation: multiplyQ(turnOf(decayed(channels[n].turn, channels[n].turnRate, stiffness, dt)), one.rotation),
      translation: one.translation.map((v, i) => v + decayed(channels[n].slide, channels[n].slideRate, stiffness, dt)[i]),
    }));
  }
  const stepAt = (t) => {
    let k = 0;
    while (k + 1 < steps.length && t >= steps[k + 1].start) k++;
    return k;
  };
  const placesOf = (pose) => {
    const worlds = worldsOf(character.model, pose);
    return sequence.points.map((point) => pointIn(worlds[point.node], point.offset));
  };
  return { at: (t) => placesOf(posed(stepAt(t), t)), alone: (k, t) => placesOf(own(k, t)) };
}

function motionOf(place, anchor, before, after) {
  const h = AUDIT.step;
  const times = [];
  for (let j = -Math.round(before / h) - 2; j <= Math.round(after / h) + 2; j++) times.push(anchor + j * h);
  const places = times.map(place);
  const velocity = places.map((_, i) => (i === 0 || i === places.length - 1 ? null : places[i + 1].map((p, n) => sub(p, places[i - 1][n]).map((v) => v / (2 * h)))));
  const speeds = [], pushes = [];
  for (let i = 2; i < places.length - 2; i++) {
    speeds.push(velocity[i].map(length));
    pushes.push(velocity[i].map((_, n) => length(sub(velocity[i + 1][n], velocity[i - 1][n])) / (2 * h) / AUDIT.gravity));
  }
  return { times: times.slice(2, -2), places: places.slice(2, -2), speeds, pushes };
}

const topOf = (rows, n, keep = () => true) => Math.max(0, ...rows.filter((_, i) => keep(i)).map((row) => row[n]));

export function audit(sequence) {
  const { steps, points, limits, kind, character } = sequence;
  const play = player(sequence);
  const leg = character.body.leg;
  const changes = steps.slice(1).map((step, j) => {
    const k = j + 1, previous = steps[j];
    const span = kind === 'inertial' ? AUDIT.inertialSpan * step.blend : step.blend;
    const after = span + AUDIT.margin;
    const played = motionOf(play.at, step.start, AUDIT.margin, after);
    const leaving = motionOf((t) => play.alone(j, t), step.start, 0, after);
    const entering = motionOf((t) => play.alone(k, t), step.start, 0, after);
    const ahead = Math.round(AUDIT.margin / AUDIT.step);
    const before = (i) => i < ahead - 1;
    const from = (i) => i >= ahead;
    const rows = points.map((point, n) => {
      let snap = 0;
      for (let i = ahead; i < played.times.length; i++) {
        const whole = distance(played.places[i][n], played.places[i - 1][n]);
        if (whole < AUDIT.snapMove * leg) continue;
        let last = played.places[i - 1][n], most = 0;
        for (let f = 1; f <= AUDIT.finer; f++) {
          const here = play.at(played.times[i - 1] + ((played.times[i] - played.times[i - 1]) * f) / AUDIT.finer)[n];
          most = Math.max(most, distance(here, last));
          last = here;
        }
        if (most > AUDIT.snapShare * whole) snap = Math.max(snap, most);
      }
      return {
        point: point.name,
        speedBefore: topOf(played.speeds, n, before),
        speed: topOf(played.speeds, n, from),
        speedAlone: Math.max(topOf(leaving.speeds, n), topOf(entering.speeds, n)),
        g: topOf(played.pushes, n, from),
        gAlone: Math.max(topOf(leaving.pushes, n), topOf(entering.pushes, n)),
        snap,
      };
    });
    const faults = [];
    if (!step.cut) {
      for (const row of rows) if (row.snap) faults.push(`${row.point} snaps ${row.snap.toFixed(2)} m at once`);
      const most = (key, alone) => rows.reduce((best, row) => (row[key] - row[alone] > best[key] - best[alone] ? row : best));
      const fastest = most('speed', 'speedAlone'), hardest = most('g', 'gAlone');
      const extraSpeed = fastest.speed - fastest.speedAlone, extraG = hardest.g - hardest.gAlone;
      if (limits.speed !== undefined && extraSpeed > limits.speed) faults.push(`${fastest.point} ${extraSpeed.toFixed(1)} m/s faster than the clips alone, over ${limits.speed}`);
      if (limits.g !== undefined && extraG > limits.g) faults.push(`${hardest.point} pushed ${extraG.toFixed(1)} g harder than the clips alone, over ${limits.g}`);
    }
    return { at: step.start, from: previous.name, to: step.name, blend: step.blend, cut: step.cut, entering: step.from, rows, faults };
  });
  return { changes, failed: changes.filter((change) => change.faults.length).length };
}
