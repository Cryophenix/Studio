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
  strikeSpeed: 2,
  strikeUsual: 3,
  strokeEdge: 0.25,
  strokeBrake: 1.5,
  strokeStraighten: 0.12,
  strokeAway: 0.3,
  strokeLook: 8,
  strikeFront: 0.25,
  strikeRise: 0.5,
  strikeReach: 0.8,
  strikeSnap: 9,
  footStrikeHeight: 0.7,
  twinFrames: 2,
  twinShare: 0.6,
  twinMirror: 0.7,
  twinMargin: 0.3,
  twinParallel: 0.5,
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
  restFrames: 4,
  restWithin: 8,
  movingAtStart: 0.25,
};

export const round = (value, places = 2) => Number(value.toFixed(places));
export const moment = (series, f) => ({ frame: round(series.numbers[f], 2), at: round(series.numbers[f] / FPS, 3) });
export const secondsAt = (series, f) => round(series.numbers[f] / FPS, 3);

export function seriesOf(body, frames) {
  const last = frames.length - 1;
  const clamp = (f) => Math.max(0, Math.min(last, f));
  const numbers = frames.map((frame, f) => frame.number ?? f);
  const steps = (a, b) => numbers[b] - numbers[a];
  const hipsFlat = frames.map((frame) => flat(frame.at[body.hips]));
  const inPlace = (node, f) => sub(frames[f].at[node], hipsFlat[f]);
  const speedOf = (node) => frames.map((_, f) => {
    const a = clamp(f - 1), b = clamp(f + 1);
    return b === a ? 0 : (distance(frames[b].at[node], frames[a].at[node]) * FPS) / steps(a, b);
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
  const change = frames.map((_, f) => (f === 0 ? 0 : Math.max(...points.map((k) => distance(frames[f].at[k], frames[f - 1].at[k]))) / body.leg / steps(f - 1, f)));
  return { frames, numbers, steps, last, clamp, inPlace, speedOf, poseGap, change, facings, hips: body.hips, leg: body.leg };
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
  const { frames, clamp, steps } = series;
  const height = LIMITS.plantHeight * body.leg, slide = LIMITS.plantSlide * body.leg;
  const velocity = (node, f) => scale(flat(sub(frames[clamp(f + 1)].at[node], frames[clamp(f - 1)].at[node])), FPS / (steps(clamp(f - 1), clamp(f + 1)) || 1));
  const lowToe = (foot, f) => frames[f].at[foot.toe][1] < body.restToe + height;
  const lowHeel = (foot, f) => frames[f].at[foot.ankle][1] < body.restAnkle + height;
  const low = body.feet.flatMap((foot) => frames.flatMap((_, f) => (lowToe(foot, f) ? [velocity(foot.toe, f)] : [])));
  const middle = [median(low.map((v) => v[0])) ?? 0, 0, median(low.map((v) => v[2])) ?? 0];
  const belt = length(middle) > slide / 2 ? middle : [0, 0, 0];
  const groundSpeed = (node, f) => length(sub(velocity(node, f), belt));
  const feet = body.feet.map((foot) => {
    const planted = frames.map((_, f) => (lowToe(foot, f) && groundSpeed(foot.toe, f) < slide) || (lowHeel(foot, f) && groundSpeed(foot.ankle, f) < slide));
    return runs(planted, LIMITS.plantFrames).map(([from, to]) => ({ foot: foot.side.toLowerCase(), start: moment(series, from), end: moment(series, to) }));
  });
  const hands = body.hands.map((hand) => {
    const planted = frames.map((frame, f) => hand.low.some((node) => frame.at[node][1] < body.restToe + LIMITS.handHeight * body.leg && groundSpeed(node, f) < slide));
    return runs(planted, LIMITS.plantFrames).map(([from, to]) => ({ hand: hand.side.toLowerCase(), start: moment(series, from), end: moment(series, to) }));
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

function strokesOf(body, series) {
  const { frames, last, clamp, inPlace, facings, steps } = series;
  const local = (point, f) => {
    const offset = inPlace(point, f), forward = facings[f];
    return [dot(offset, [forward[2], 0, -forward[0]]), offset[1], dot(offset, forward)];
  };
  const velocity = (point, f) => {
    const a = clamp(f - 1), b = clamp(f + 1);
    return b === a ? [0, 0, 0] : scale(sub(local(point, b), local(point, a)), FPS / steps(a, b));
  };
  const own = new Map(body.ends.map((end) => [end, frames.map((_, f) => length(velocity(end.point, f)))]));
  const usual = median(body.ends.flatMap((end) => own.get(end).slice(1, last)));
  const strokes = [];
  for (const end of body.ends) {
    const speed = own.get(end);
    const reach = (f) => reachOf(end, frames[f]) / end.reach;
    const away = (f) => Math.hypot(local(end.point, f)[0], local(end.point, f)[2]);
    for (let p = LIMITS.firstFrames; p < last; p++) {
      if (speed[p] < LIMITS.strikeSpeed * body.leg || speed[p] < speed[p - 1] || speed[p] <= speed[p + 1]) continue;
      const edge = LIMITS.strokeEdge * speed[p];
      const dir = unit(velocity(end.point, p));
      let a = p;
      while (a > 0 && speed[a - 1] >= edge) a--;
      let b = p;
      let how = 'end';
      for (; b < last; b++) {
        if (speed[b + 1] < edge) {
          how = 'stop';
          break;
        }
        if (dot(unit(velocity(end.point, b + 1)), dir) < 0) {
          how = 'turn';
          break;
        }
      }
      let bent = p;
      let near = p;
      for (let f = Math.max(a, p - LIMITS.strokeLook); f <= p; f++) {
        if (reach(f) < reach(bent)) bent = f;
        if (away(f) < away(near)) near = f;
      }
      const span = Array.from({ length: b - p + 1 }, (_, k) => p + k);
      const down = (f) => (end.low ?? []).some((node) => frames[f].at[node][1] < body.restToe + LIMITS.handHeight * body.leg && length(velocity(node, f)) < LIMITS.plantSlide * body.leg);
      const settles = (s) => Array.from({ length: LIMITS.plantFrames }, (_, k) => clamp(s + k)).every(down);
      strokes.push({
        planted: Array.from({ length: LIMITS.restWithin + 1 }, (_, k) => b + k).some((s) => s <= last && settles(s)),
        end,
        peak: p,
        from: a,
        to: b,
        how,
        dir,
        own: speed[p],
        usual: speed[p] / Math.max(usual, 1e-9),
        straighten: Math.max(reach(p), reach(b)) - reach(bent),
        outward: (Math.max(away(p), away(b)) - away(near)) / body.leg,
        front: Math.max(local(end.point, p)[2], local(end.point, b)[2]) / body.leg,
        topHeight: Math.max(local(end.point, p)[1], local(end.point, b)[1]) / body.leg,
        reaches: Math.max(...span.map(reach)),
      });
    }
  }
  return strokes;
}

function verdictOf(stroke, strokes) {
  const hand = stroke.end.kind === 'hand';
  if (stroke.from === 0 && stroke.usual < LIMITS.strikeSnap) return 'is already moving on the first frame';
  if (stroke.how === 'end') return 'is still moving at the end of the clip';
  if (stroke.usual < LIMITS.strikeUsual) return "is not well above the clip's usual speed";
  if (stroke.to - stroke.peak > LIMITS.strokeBrake * Math.max(1, stroke.peak - stroke.from)) return 'does not stop or turn back sharply';
  if (stroke.straighten < LIMITS.strokeStraighten && stroke.outward < LIMITS.strokeAway) return 'does not travel out from the body';
  if (!hand) return stroke.topHeight < LIMITS.footStrikeHeight ? 'stays low (a step, not a kick)' : null;
  if (stroke.front < LIMITS.strikeFront) return 'is not in front of the body';
  if (stroke.dir[1] > LIMITS.strikeRise) return 'rises';
  if (stroke.planted) return 'ends with the hand planted on the floor';
  if (stroke.reaches < LIMITS.strikeReach && stroke.usual < LIMITS.strikeSnap) return 'does not reach out';
  const twin = twinOf(stroke, strokes);
  const mirrored = twin ? dot([-twin.dir[0], twin.dir[1], twin.dir[2]], stroke.dir) : 0;
  if (mirrored > LIMITS.twinMirror && dot(twin.dir, stroke.dir) < mirrored - LIMITS.twinMargin) return 'is mirrored by the other hand (a two-hand gesture)';
  return null;
}

const twinOf = (stroke, strokes) => strokes.find((other) => other.end.kind === 'hand' && other.end.side !== stroke.end.side && Math.abs(other.peak - stroke.peak) <= LIMITS.twinFrames && other.own > LIMITS.twinShare * stroke.own);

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
  for (let f = peak + 1; f < before && ((end.kind === 'foot' && f <= blow.until) || speed[f] >= LIMITS.fastShare * speed[peak]); f++) if (reachOf(end, frames[f]) > reachOf(end, frames[contact]) + LIMITS.straighter * end.reach) contact = f;
  let chain = contact;
  const rest = blow.pace < LIMITS.sureSpeed ? restOf(series, blow, contact) : null;
  if (rest) {
    [start, top, burst, contact, chain] = [lowest, rest[0], rest[0], Math.round((rest[0] + rest[1]) / 2), rest[1]];
    while (chain < before && speed[chain + 1] >= speed[chain]) chain++;
    while (chain < before && along(chain) - along(chain + 1) > LIMITS.holdMove * body.leg) chain++;
  } else {
    while (chain < before && speed[chain] > LIMITS.brakeShare * speed[peak] && along(chain + 1) > along(chain)) chain++;
    while (chain < before && speed[chain + 1] < speed[chain]) chain++;
  }
  let settled = last;
  while (settled > chain && series.poseGap(settled - 1, last) < LIMITS.returned) settled--;
  return { start, top, burst, contact, chain, settled: Math.min(settled, before === last ? last : before), rest };
}

export function restOf(series, blow, contact) {
  const { frames, last } = series;
  const slow = (f) => blow.speed[f] < LIMITS.restAfter * blow.speed[blow.peak];
  let from = contact;
  while (from < last && !slow(from)) from++;
  let to = from;
  while (to < last && slow(to + 1)) to++;
  const extended = reachOf(blow.end, frames[from]) / blow.end.reach >= LIMITS.extended;
  const front = dot(flat(sub(frames[from].at[blow.end.point], frames[from].at[series.hips])), series.facings[from]) / series.leg;
  return to - from >= LIMITS.restFrames && from - contact <= LIMITS.restWithin && extended && front >= LIMITS.strikeFront ? [from, to] : null;
}

export function strikesOf(body, series) {
  const { last, frames } = series;
  const speeds = new Map(body.ends.map((end) => [end, series.speedOf(end.point)]));
  const strokes = strokesOf(body, series);
  for (const stroke of strokes) stroke.verdict = verdictOf(stroke, strokes);
  for (const stroke of strokes) {
    const twin = stroke.end.kind === 'hand' && !stroke.verdict ? twinOf(stroke, strokes) : null;
    if (!twin || dot(twin.dir, stroke.dir) >= LIMITS.twinParallel) continue;
    if (twin.dir[1] > LIMITS.strikeRise) stroke.verdict = 'moves with the other hand, which rises (a two-hand gesture)';
    else if (twin.planted) stroke.verdict = 'moves with the other hand, which is planted on the floor (a two-hand gesture)';
  }
  for (const stroke of strokes) {
    const twin = stroke.end.kind === 'hand' && !stroke.verdict ? twinOf(stroke, strokes) : null;
    if (twin?.verdict && dot(twin.dir, stroke.dir) >= LIMITS.twinParallel) twin.verdict = null;
  }
  const found = strokes.map((stroke) => {
    const speed = speeds.get(stroke.end);
    let peak = stroke.from;
    for (let f = stroke.from; f <= stroke.to; f++) if (speed[f] > speed[peak]) peak = f;
    return { end: stroke.end, speed, peak, pace: speed[peak] / body.leg, extension: reachOf(stroke.end, frames[peak]) / stroke.end.reach, why: stroke.verdict, until: stroke.to };
  });
  const aimed = found.filter((blow) => !blow.why);
  aimed.sort((a, b) => (b.end.kind === 'foot') - (a.end.kind === 'foot') || b.pace - a.pace);
  const kept = [];
  for (const blow of aimed) {
    const near = kept.find((other) => Math.abs(other.peak - blow.peak) <= LIMITS.together);
    if (near) near.with.push(blow);
    else kept.push({ ...blow, with: [] });
  }
  kept.sort((a, b) => a.peak - b.peak);
  const bounds = (blow) => {
    const same = kept.filter((other) => other !== blow && other.end === blow.end);
    return [Math.max(0, ...same.filter((other) => other.peak < blow.peak).map((other) => other.peak)), Math.min(last, ...same.filter((other) => other.peak > blow.peak).map((other) => other.peak))];
  };
  kept.forEach((blow) => {
    Object.assign(blow, phasesOf(body, series, blow, ...bounds(blow)));
    if (blow.rest || blow.pace >= LIMITS.sureSpeed) return;
    const resting = blow.with.find((other) => other.end !== blow.end && phasesOf(body, series, other, ...bounds(other)).rest);
    if (!resting) return;
    const { with: others, ...leader } = blow;
    Object.assign(blow, resting, { with: [leader, ...others.filter((other) => other !== resting)] });
    Object.assign(blow, phasesOf(body, series, blow, ...bounds(blow)));
  });
  const passed = found.filter((blow) => blow.why);
  return { strikes: kept, passed };
}
