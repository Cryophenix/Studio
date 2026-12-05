import { facing } from './marks/body.js';
import { FPS, play, tipOf } from './marks/clip.js';
import { measureFile } from './marks/marks.js';
import { distance, dot, flat, sub } from './marks/maths.js';
import { LIMITS, round, seriesOf } from './marks/measure.js';
import { characterOf, findClip, framesOn, poseGap } from './pose.js';

const LEAD_FRAMES = 15;
const SOCKET_PEAK_SHARE = 0.5;
const READY_SLACK = 1.25;

const degrees = (radians) => (radians * 180) / Math.PI;
const aroundY = (v) => Math.atan2(v[0], v[2]);
const signedTurn = (from, to) => {
  let d = degrees(to - from);
  while (d > 180) d -= 360;
  while (d < -180) d += 360;
  return d;
};
const spanOf = (series) => (from, to) => ({ from: round(series.numbers[from]), frames: round(series.steps(from, to)), seconds: round(series.steps(from, to) / FPS, 3) });
const indexOf = (series, number) => series.numbers.findIndex((each) => Math.abs(each - number) < 1e-3);
const indexOfBest = (list, from, to, better) => {
  let best = from;
  for (let f = from; f <= to; f++) if (better(list[f], list[best])) best = f;
  return best;
};

function bodyLines(character, frames) {
  const { body } = character;
  const line = (left, right) => frames.map((frame) => sub(frame.at[body.index(left)], frame.at[body.index(right)]));
  const hips = line('LeftUpLeg', 'RightUpLeg'), shoulders = line('LeftArm', 'RightArm');
  const twist = frames.map((_, f) => signedTurn(aroundY(hips[f]), aroundY(shoulders[f])));
  const turnSpeed = (lines) => lines.map((_, f) => (f ? Math.abs(signedTurn(aroundY(lines[f - 1]), aroundY(lines[f]))) : 0));
  return { twist, hipsTurn: turnSpeed(hips), chestTurn: turnSpeed(shoulders) };
}

function weightAt(character, frame, planted) {
  const { body } = character;
  const down = body.feet.filter((foot) => planted(foot.side.toLowerCase()));
  if (!down.length) return { on: 'in the air' };
  if (down.length === 1) return { on: `${down[0].side.toLowerCase()} foot alone`, front: 1 };
  const ahead = facing(body, frame);
  const along = (foot) => dot(flat(frame.at[foot.ankle]), ahead);
  const [back, front] = [...body.feet].sort((a, b) => along(a) - along(b));
  const line = flat(sub(frame.at[front.ankle], frame.at[back.ankle]));
  const size = dot(line, line);
  const share = size < 1e-6 ? 0.5 : Math.max(0, Math.min(1, dot(flat(sub(frame.at[body.hips], frame.at[back.ankle])), line) / size));
  return { on: `${round(share * 100, 0)} % toward the front foot (${front.side.toLowerCase()})`, front: round(share) };
}

function readyOf(character, series, readyFrames, after) {
  const { frames, numbers } = series;
  const gaps = frames.map((frame) => Math.min(...readyFrames.map((ready) => poseGap(character, frame, ready))));
  const best = Math.min(...gaps.slice(after));
  const limit = Math.max(LIMITS.returned, best * READY_SLACK);
  let back = after;
  while (back < frames.length - 1 && gaps[back] > limit) back++;
  return { start_gap: round(gaps[0], 3), back: { frame: round(numbers[back]), at: round(numbers[back] / FPS, 3), gap: round(gaps[back], 3) } };
}

export function teardown(file, clipName, ready) {
  const character = characterOf(file);
  const { body, rest } = character;
  const clip = findClip(character, clipName);
  const frames = play(character.model, clip);
  const series = seriesOf(body, frames);
  const [marks] = measureFile(file, clipName);
  const last = frames.length - 1;
  const standing = rest.at[body.hips][1];
  const hipsY = frames.map((frame) => frame.at[body.hips][1]);
  const share = (height) => round((height / standing) * 100, 0);
  const lines = bodyLines(character, frames);
  const { numbers, steps } = series;
  const span = spanOf(series);
  const planted = (f) => (side) => marks.plants.some((plant) => plant.foot === side && plant.start.frame <= numbers[f] && numbers[f] <= plant.end.frame);
  const travelled = (a, b) => round(distance(flat(frames[a].at[body.hips]), flat(frames[b].at[body.hips])));
  const blows = marks.strikes.map((strike, k) => {
    const end = body.ends.find((each) => each.name === strike.limb);
    const speed = series.speedOf(end.point);
    const [a, top, burst, contact, chain, settled] = [strike.anticipation, strike.wind_up_top, strike.strike, strike.contact, strike.chain, strike.recovery.to].map((moment) => indexOf(series, moment.frame));
    const fastest = indexOfBest(speed, burst, contact, (x, y) => x > y);
    const peak = speed[fastest] || 1;
    const lowest = indexOfBest(hipsY, contact, chain, (x, y) => x < y);
    const widest = indexOfBest(lines.twist, a, burst, (x, y) => Math.abs(x) > Math.abs(y));
    const leadFrom = Math.max(a, burst - LEAD_FRAMES), leadTo = Math.min(last, contact + 2);
    const hitStop = marks.holds.find(([at]) => Math.abs(at * FPS - numbers[contact]) <= 1);
    const next = marks.strikes[k + 1];
    return {
      limb: strike.limb,
      ...(strike.main ? { main: true } : {}),
      contact: strike.contact,
      phases: {
        wind_up: span(a, top),
        top_hold: span(top, burst),
        strike: span(burst, contact),
        follow: span(contact, chain),
        recovery: span(chain, settled),
      },
      speed: {
        top_m_s: round(peak, 1),
        at_half_strike: round(speed[Math.round((burst + fastest) / 2)] / peak),
        frame_after_contact: round(speed[Math.min(last, contact + 1)] / peak),
        slowest_at_top: round(Math.min(...speed.slice(Math.max(0, top - 1), burst + 1)) / peak),
      },
      hips: {
        highest_before: share(Math.max(...hipsY.slice(a, contact + 1))),
        at_contact: share(hipsY[contact]),
        lowest_after: share(hipsY[lowest]),
        lowest_frames_after_contact: round(steps(contact, lowest)),
      },
      twist_deg: { wind_up: Math.round(lines.twist[widest]), contact: Math.round(lines.twist[contact]), chain: Math.round(lines.twist[chain]) },
      fastest_turn_frames_from_contact: {
        hips: round(steps(contact, indexOfBest(lines.hipsTurn, leadFrom, leadTo, (x, y) => x > y))),
        chest: round(steps(contact, indexOfBest(lines.chestTurn, leadFrom, leadTo, (x, y) => x > y))),
      },
      travel_m: { wind_up: travelled(a, burst), strike: travelled(burst, contact), follow: travelled(contact, chain) },
      weight: { wind_up_top: weightAt(character, frames[top], planted(top)), contact: weightAt(character, frames[contact], planted(contact)) },
      hit_stop_frames: hitStop ? Math.round(hitStop[1] * FPS) : 0,
      next_contact_frames: next ? round(next.contact.frame - numbers[contact]) : null,
      ...(strike.note ? { note: strike.note } : {}),
    };
  });
  const fastest = body.ends.map((end) => {
    const speed = series.speedOf(end.point);
    const top = Math.max(...speed.slice(1, last));
    return { limb: end.name, m_s: round(top, 1), at: round(numbers[speed.indexOf(top)] / FPS, 3) };
  }).reduce((best, each) => (each.m_s > best.m_s ? each : best));
  const sockets = character.model.nodes.filter((node) => node.name.startsWith('socket_')).map((node) => {
    const tip = character.model.nodes.find((each) => each.name === tipOf(node.name));
    const point = (tip ?? node).index;
    const speed = frames.map((_, f) => {
      const a = series.clamp(f - 1), b = series.clamp(f + 1);
      return b === a ? 0 : (distance(series.inPlace(point, b), series.inPlace(point, a)) * FPS) / steps(a, b);
    });
    const top = Math.max(0, ...speed);
    const floor = Math.max(top * SOCKET_PEAK_SHARE, LIMITS.strikeSpeed * body.leg);
    const peaks = speed.flatMap((value, f) => (f > 0 && f < last && value >= floor && value >= speed[f - 1] && value > speed[f + 1] ? [{ at: round(numbers[f] / FPS, 3), m_s: round(value, 1) }] : []));
    return { socket: node.name, timed_on: tip ? 'tip' : 'socket', top_m_s: round(top, 1), at: round(numbers[speed.indexOf(top)] / FPS, 3), peaks };
  });
  const result = {
    clip: clipName,
    frames: last + 1,
    seconds: marks.seconds,
    standing_hips_m: round(standing),
    hips: { lowest: share(Math.min(...hipsY)), highest: share(Math.max(...hipsY)) },
    travel: marks.travel,
    loop: marks.loop,
    holds: marks.holds,
    twos: marks.twos,
    blows,
    sockets,
    ...(blows.length ? {} : { fastest, slowest_stroke_m_s: round(LIMITS.strikeSpeed * body.leg, 1) }),
  };
  if (ready) {
    const source = ready.file === file ? character : characterOf(ready.file);
    const readyFrames = framesOn(source, findClip(source, ready.clip), character);
    const after = blows.length ? indexOf(series, blows[blows.length - 1].contact.frame + blows[blows.length - 1].phases.follow.frames) : 0;
    result.ready = { clip: ready.clip, ...readyOf(character, series, readyFrames, after) };
  }
  return result;
}
