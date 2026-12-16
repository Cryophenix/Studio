import { Quaternion, Vector3 } from 'three';
import { clipTime, momentOf, ofCast } from '../timeline.js';
import { blendInto, pose, snapshot } from './figure.js';
import { clamp, lerp, smooth } from './keys.js';

const HANDS_ALTERNATE_UNDER = 0.7;
const THROW_SHARE_OF_A_REPEAT = 0.55;
const DRAWN_BACK_WITHIN = 0.8;
const DRAWN_BACK_SCAN = 1 / 60;
const FOLLOWS_THROUGH_AT_LEAST = 0.1;
const FOLLOWS_THROUGH_AT_MOST = 0.2;
const BLENDS_BACK_OVER = 0.45;
const MIRRORED_CAST_UNMIRRORS = [0.4, 0.9];
const NEXT_REACTION_BLENDS = 0.1;
const PATH_SAMPLES_PER_SECOND = 120;
const THROW_PACED_BY_TIME = 0.25;
const CATCHES_UP_OVER_FREEZES = 6;

const HANDS = { rightHand: 'RightHand', leftHand: 'LeftHand' };
const other = (hand) => (hand === 'rightHand' ? 'leftHand' : 'rightHand');
const lastBefore = (times, moment) => times.findLastIndex((time) => time <= moment);

function aheadOf(figure, hand) {
  const forward = new Vector3(0, 0, 1).applyQuaternion(figure.stand.getWorldQuaternion(new Quaternion()));
  const at = figure.bones[HANDS[hand]].getWorldPosition(new Vector3()).sub(figure.bones.Hips.getWorldPosition(new Vector3()));
  return at.dot(forward);
}

function throwOf(clip, caster, release) {
  pose(clip, caster, release);
  const hand = aheadOf(caster, 'rightHand') >= aheadOf(caster, 'leftHand') ? 'rightHand' : 'leftHand';
  let drawn = release, least = aheadOf(caster, hand);
  for (let t = Math.max(0, release - DRAWN_BACK_WITHIN); t < release; t += DRAWN_BACK_SCAN) {
    pose(clip, caster, t);
    const ahead = aheadOf(caster, hand);
    if (ahead < least) [drawn, least] = [t, ahead];
  }
  return { hand, drawn, timeAt: pacedByTheHands(clip, caster, drawn, release) };
}

function handsFromHips(caster) {
  const hips = caster.bones.Hips.getWorldPosition(new Vector3());
  return Object.values(HANDS).map((bone) => caster.bones[bone].getWorldPosition(new Vector3()).sub(hips));
}

function pacedByTheHands(clip, caster, from, to) {
  const count = Math.max(1, Math.ceil((to - from) * PATH_SAMPLES_PER_SECOND));
  const times = Array.from({ length: count + 1 }, (_, n) => lerp(from, to, n / count));
  let before = null, travelled = 0;
  const travels = times.map((time) => {
    pose(clip, caster, time);
    const now = handsFromHips(caster);
    if (before) travelled += now.reduce((sum, at, n) => sum + at.distanceTo(before[n]), 0);
    before = now;
    return travelled;
  });
  // the share of the throw done at each sample: mostly the way the hands have travelled, partly plain time, so no part of the clip is skipped
  const byTime = travelled ? THROW_PACED_BY_TIME : 1;
  const shares = travels.map((travel, n) => (travelled ? ((1 - byTime) * travel) / travelled : 0) + (byTime * n) / count);
  return (share) => {
    const n = shares.findIndex((done) => done >= share);
    if (n <= 0) return n ? to : from;
    return lerp(times[n - 1], times[n], (share - shares[n - 1]) / (shares[n] - shares[n - 1]));
  };
}

// starts at rest, ends moving at the pace of the whole throw
const snapping = (share) => share * share * (2 - share);

const heldFor = (age, seconds) => (age <= 0 ? 0 : age <= seconds ? age : seconds * (1 - smooth(seconds, seconds * (1 + CATCHES_UP_OVER_FREEZES), age)));

export function createRepeat({ clip, caster, target, stance, react, repeat: { every, release, lead }, zeros, settings }) {
  const thrown = clip && caster ? throwOf(clip, caster, release) : { hand: 'rightHand', drawn: release };
  const alternating = every < HANDS_ALTERNATE_UNDER;
  const mirrored = (cast) => alternating && cast % 2 === 1;
  const releases = zeros.map((zero) => zero + lead);
  const natural = release - thrown.drawn;
  const isLast = (cast) => cast === zeros.length - 1;
  const throwSeconds = (gap) => Math.min(natural, THROW_SHARE_OF_A_REPEAT * gap);

  const holds = zeros.flatMap((zero, cast) => (ofCast(settings, isLast(cast)).freezes ?? []).map((freeze) => ({ at: zero + momentOf(settings, freeze.at), seconds: freeze.seconds }))).filter(({ at, seconds }) => {
    const next = releases.find((time) => time > at);
    return next === undefined || next - throwSeconds(every) >= at + seconds * (1 + CATCHES_UP_OVER_FREEZES);
  });
  const casterTime = (t) => t - holds.reduce((most, { at, seconds }) => Math.max(most, heldFor(t - at, seconds)), 0);

  function mixed(figure, one, two, weight) {
    if (weight <= 0 || weight >= 1) return void pose(...(weight <= 0 ? one : two));
    pose(...one);
    const from = snapshot(figure);
    pose(...two);
    blendInto(figure, from, snapshot(figure), weight);
  }

  function castingAt(c) {
    const last = releases.length - 1;
    if (c <= releases[0]) return void pose(clip, caster, release - lead + c);
    if (c >= releases[last]) {
      const follow = release + c - releases[last];
      if (!mirrored(last)) return void pose(clip, caster, follow);
      return mixed(caster, [clip, caster, follow, true], [clip, caster, follow, false], smooth(release + MIRRORED_CAST_UNMIRRORS[0], release + MIRRORED_CAST_UNMIRRORS[1], follow));
    }
    const cast = lastBefore(releases, c), since = c - releases[cast], gap = releases[cast + 1] - releases[cast];
    const lasts = throwSeconds(gap), leaves = gap - lasts, left = gap - since;
    const turns = Math.min(Math.max(Math.min(FOLLOWS_THROUGH_AT_LEAST * gap, FOLLOWS_THROUGH_AT_MOST), leaves - BLENDS_BACK_OVER), leaves);
    const wound = lasts < natural ? thrown.timeAt(snapping(clamp(1 - left / lasts, 0, 1))) : Math.max(thrown.drawn, release - left);
    mixed(caster, [clip, caster, release + since, mirrored(cast)], [clip, caster, wound, mirrored(cast + 1)], smooth(turns, leaves, since));
  }

  function reactingAt(t) {
    const since = (cast) => {
      const own = ofCast(settings, isLast(cast));
      return clipTime(t - zeros[cast], own) - clipTime(momentOf(own, react.at), own);
    };
    const reaction = (cast) => {
      const { clip: hit, from } = isLast(cast) ? react.last ?? react : react;
      return [hit, target, since(cast) + from];
    };
    const cast = zeros.findLastIndex((_, n) => since(n) >= 0);
    if (cast < 0) return void (stance ? pose(stance, target, 0) : pose(react.clip, target, 0));
    const own = since(cast);
    if (!cast || own >= NEXT_REACTION_BLENDS) return void pose(...reaction(cast));
    mixed(target, reaction(cast - 1), reaction(cast), own / NEXT_REACTION_BLENDS);
  }

  return {
    handOf: (cast) => (mirrored(cast) ? other(thrown.hand) : thrown.hand),
    pose(t) {
      if (caster && clip) castingAt(casterTime(t));
      else if (caster && stance) pose(stance, caster, 0);
      if (!target) return;
      if (react) reactingAt(t);
      else if (stance) pose(stance, target, 0);
    },
  };
}
