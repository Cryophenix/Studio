import { facing, reachOf } from './body.js';
import { FPS } from './clip.js';
import { distance, dot, flat, length, median, scale, sub, unit } from './maths.js';

const MAIN = ['Hips', 'Spine', 'Spine1', 'Spine2', 'Neck', 'Head', 'LeftShoulder', 'LeftArm', 'LeftForeArm', 'LeftHand', 'RightShoulder', 'RightArm', 'RightForeArm', 'RightHand', 'LeftUpLeg', 'LeftLeg', 'LeftFoot', 'RightUpLeg', 'RightLeg', 'RightFoot'];

export const LIMITS = {
  plantHeight: 0.06,
  plantSlide: 0.6,
  plantFrames: 3,
  handHeight: 0.14,
  holdMove: 0.015,
  holdFrames: 5,
  holdGap: 5,
  stillMove: 0.0002,
  twosShare: 0.3,
  returned: 0.1,
  loopGap: 0.05,
  inPlace: 0.06,
  strikeSpeed: 7,
  strikeShare: 0.55,
  strikeFront: 0.15,
  footStrikeHeight: 0.7,
  together: 6,
  firstFrames: 4,
  similar: 0.85,
  burstShare: 0.3,
  topSlack: 0.08,
  fastShare: 0.7,
  straighter: 0.04,
  brakeShare: 0.25,
  restShare: 0.04,
  restSpeed: 0.6,
  sureSpeed: 10,
  extended: 0.85,
  restAfter: 0.15,
  movingAtStart: 0.25,
};

export const moment = (frame) => ({ frame, at: Number((frame / FPS).toFixed(3)) });
export const round = (value, places = 2) => Number(value.toFixed(places));

export function seriesOf(body, frames) {
  const last = frames.length - 1;
  const clamp = (f) => Math.max(0, Math.min(last, f));
  const hipsFlat = frames.map((frame) => flat(frame.at[body.hips]));
  const inPlace = (node, f) => sub(frames[f].at[node], hipsFlat[f]);
  const speedOf = (node) => frames.map((_, f) => {
    const a = clamp(f - 1), b = clamp(f + 1);
    return b === a ? 0 : (distance(frames[b].at[node], frames[a].at[node]) * FPS) / (b - a);
  });
  const points = [...new Set([...MAIN.map(body.index), ...body.ends.map((end) => end.point)].filter((k) => k !== undefined))];
  const facings = frames.map((frame) => facing(body, frame));
  const own = frames.map((_, f) => {
    const forward = facings[f], left = [forward[2], 0, -forward[0]];
    return points.map((k) => {
      const offset = inPlace(k, f);
      return [dot(offset, left), offset[1], dot(offset, forward)];
    });
  });
  const poseGap = (a, b) => Math.max(...points.map((_, i) => distance(own[a][i], own[b][i]))) / body.leg;
  const change = frames.map((_, f) => (f === 0 ? 0 : Math.max(...points.map((k) => distance(frames[f].at[k], frames[f - 1].at[k]))) / body.leg));
  return { frames, last, clamp, inPlace, speedOf, poseGap, change, facings };
}

function runs(flags, shortest) {
  const found = [];
  for (let f = 0; f < flags.length;) {
    if (!flags[f]) {
      f++;
      continue;
    }
    let end = f;
    while (end + 1 < flags.length && flags[end + 1]) end++;
    if (end - f + 1 >= shortest) found.push([f, end]);
    f = end + 1;
  }
  return found;
}

export function plantsOf(body, series) {
  const { frames, clamp } = series;
  const height = LIMITS.plantHeight * body.leg, slide = LIMITS.plantSlide * body.leg;
  const velocity = (node, f) => scale(flat(sub(frames[clamp(f + 1)].at[node], frames[clamp(f - 1)].at[node])), FPS / Math.max(1, clamp(f + 1) - clamp(f - 1)));
  const lowToe = (foot, f) => frames[f].at[foot.toe][1] < body.restToe + height;
  const lowHeel = (foot, f) => frames[f].at[foot.ankle][1] < body.restAnkle + height;
  const low = body.feet.flatMap((foot) => frames.flatMap((_, f) => (lowToe(foot, f) ? [velocity(foot.toe, f)] : [])));
  const middle = [median(low.map((v) => v[0])) ?? 0, 0, median(low.map((v) => v[2])) ?? 0];
  const belt = length(middle) > slide / 2 ? middle : [0, 0, 0];
  const groundSpeed = (node, f) => length(sub(velocity(node, f), belt));
  const feet = body.feet.map((foot) => {
    const planted = frames.map((_, f) => (lowToe(foot, f) && groundSpeed(foot.toe, f) < slide) || (lowHeel(foot, f) && groundSpeed(foot.ankle, f) < slide));
    return runs(planted, LIMITS.plantFrames).map(([from, to]) => ({ foot: foot.side.toLowerCase(), start: moment(from), end: moment(to) }));
  });
  const hands = body.hands.map((hand) => {
    const planted = frames.map((frame, f) => hand.low.some((node) => frame.at[node][1] < body.restToe + LIMITS.handHeight * body.leg && groundSpeed(node, f) < slide));
    return runs(planted, LIMITS.plantFrames).map(([from, to]) => ({ hand: hand.side.toLowerCase(), start: moment(from), end: moment(to) }));
  });
  const byStart = (a, b) => a.start.frame - b.start.frame;
  return { feet: feet.flat().sort(byStart), hands: hands.flat().sort(byStart), belt: length(belt) };
}

export function travelOf(body, series) {
  const { frames, last, facings } = series;
  const start = frames[0].at[body.hips], end = frames[last].at[body.hips];
  const moved = flat(sub(end, start));
  const forward = facings[0], left = [forward[2], 0, -forward[0]];
  const farthest = Math.max(...frames.map((frame) => length(flat(sub(frame.at[body.hips], start)))));
  const heights = frames.map((frame) => frame.at[body.hips][1]);
  const along = dot(moved, forward), aside = dot(moved, left);
  const turn = (Math.atan2(dot(facings[last], left), dot(facings[last], forward)) * 180) / Math.PI;
  return {
    distance: round(length(moved)),
    forward: round(along),
    left: round(aside),
    direction_deg: length(moved) >= 0.01 ? Math.round((Math.atan2(aside, along) * 180) / Math.PI) : null,
    farthest: round(farthest),
    turn_deg: Math.round(turn),
    hips_height: { start: round(heights[0]), lowest: round(Math.min(...heights)), highest: round(Math.max(...heights)), end: round(heights[last]) },
    in_place: length(moved) < LIMITS.inPlace * body.leg,
  };
}

export function stillnessOf(series) {
  const { change, frames } = series;
  const still = change.map((move, f) => f > 0 && move < LIMITS.stillMove);
  let flips = 0;
  for (let f = 2; f < still.length; f++) if (still[f] !== still[f - 1]) flips++;
  const twos = flips > frames.length * LIMITS.twosShare;
  const near = (f) => Math.max(change[f], change[Math.min(change.length - 1, f + 1)], f > 1 ? change[f - 1] : 0);
  const slow = change.map((_, f) => f > 0 && near(f) < LIMITS.holdMove);
  const holds = [];
  for (const [from, to] of runs(slow, 2)) {
    const previous = holds[holds.length - 1];
    if (previous && from - previous.to <= LIMITS.holdGap) previous.to = to;
    else holds.push({ from: from - 1, to });
  }
  const note = !twos && flips > (frames.length * LIMITS.twosShare) / 2 ? `${flips} switches between still and moving frames: partly on twos` : undefined;
  return { twos, holds: holds.filter(({ from, to }) => to - from >= LIMITS.holdFrames), note };
}

export function loopOf(series) {
  const { last, poseGap } = series;
  const seam = poseGap(0, last);
  const quarter = Math.max(1, Math.floor(last / 4));
  let best = { from: 0, to: last, cost: Infinity };
  for (let a = 0; a <= quarter; a++)
    for (let b = last; b >= last - quarter && b - a >= last / 2; b--) {
      const cost = poseGap(a, b) + 0.5 * (b < last ? poseGap(a + 1, b + 1) : poseGap(Math.max(0, a - 1), b - 1));
      if (cost < best.cost) best = { from: a, to: b, cost };
    }
  return { seam, seamless: seam < LIMITS.loopGap, best: { from: best.from, to: best.to, gap: poseGap(best.from, best.to) } };
}

function peaksOf(speed, floor) {
  const peaks = [];
  for (let f = LIMITS.firstFrames; f < speed.length - 1; f++) if (speed[f] >= floor && speed[f] >= speed[f - 1] && speed[f] > speed[f + 1]) peaks.push(f);
  return peaks;
}

function blowAt(body, series, end, speed, peak) {
  const { frames, clamp } = series;
  const at = frames[peak].at[end.point];
  const frontAt = (f) => dot(flat(sub(frames[f].at[end.point], frames[f].at[body.hips])), series.facings[f]) / body.leg;
  return {
    end,
    speed,
    peak,
    pace: speed[peak] / body.leg,
    front: Math.max(...[0, 1, 2, 3].map((k) => frontAt(clamp(peak + k)))),
    height: (at[1] - body.restToe) / body.leg,
    extension: reachOf(end, frames[peak]) / end.reach,
  };
}

function phasesOf(body, series, blow, after, before) {
  const { frames, clamp, inPlace, last } = series;
  const { end, speed, peak } = blow;
  const point = (f) => frames[f].at[end.point];
  const toward = unit(sub(point(clamp(peak + 1)), point(clamp(peak - 1))));
  const along = (f) => dot(inPlace(end.point, f), toward);
  let lowest = peak;
  for (let f = peak; f > after; f--) if (along(f) < along(lowest)) lowest = f;
  let top = peak;
  while (top > lowest && along(top) > along(lowest) + LIMITS.topSlack * body.leg) top--;
  let burst = peak;
  while (burst > top + 1 && speed[burst - 1] >= LIMITS.burstShare * speed[peak]) burst--;
  const resting = Math.max(LIMITS.restSpeed * body.leg, LIMITS.restShare * speed[peak]);
  let start = lowest;
  while (start > after && along(start - 1) > along(start) && speed[start - 1] >= resting) start--;
  let contact = peak;
  for (let f = peak + 1; f < before && speed[f] >= LIMITS.fastShare * speed[peak]; f++) if (reachOf(end, frames[f]) > reachOf(end, frames[contact]) + LIMITS.straighter * end.reach) contact = f;
  let chain = contact;
  while (chain < before && speed[chain] > LIMITS.brakeShare * speed[peak] && along(chain + 1) > along(chain)) chain++;
  while (chain < before && speed[chain + 1] < speed[chain]) chain++;
  let settled = last;
  while (settled > chain && series.poseGap(settled - 1, last) < LIMITS.returned) settled--;
  return { start, top, burst, contact, chain, settled: Math.min(settled, before === last ? last : before) };
}

export function strikesOf(body, series) {
  const { last } = series;
  const speeds = new Map(body.ends.map((end) => [end, series.speedOf(end.point)]));
  const fastest = Math.max(...[...speeds.values()].map((speed) => Math.max(...speed.slice(1, last))));
  const floor = Math.max(LIMITS.strikeSpeed * body.leg, LIMITS.strikeShare * fastest);
  const found = [];
  for (const [end, speed] of speeds) for (const peak of peaksOf(speed, floor)) found.push(blowAt(body, series, end, speed, peak));
  const aimed = found.filter((blow) => blow.front >= LIMITS.strikeFront && (blow.end.kind !== 'foot' || blow.height >= LIMITS.footStrikeHeight));
  aimed.sort((a, b) => b.pace - a.pace);
  const kept = [];
  for (const blow of aimed) {
    const near = kept.find((other) => Math.abs(other.peak - blow.peak) <= LIMITS.together);
    if (near) near.with.push(blow);
    else kept.push({ ...blow, with: [] });
  }
  kept.sort((a, b) => a.peak - b.peak);
  kept.forEach((blow) => {
    const same = kept.filter((other) => other.end === blow.end);
    const after = Math.max(0, ...same.filter((other) => other.peak < blow.peak).map((other) => other.peak));
    const before = Math.min(last, ...same.filter((other) => other.peak > blow.peak).map((other) => other.peak));
    Object.assign(blow, phasesOf(body, series, blow, after, before));
  });
  const passed = found.filter((blow) => !aimed.includes(blow));
  return { strikes: kept, passed };
}
