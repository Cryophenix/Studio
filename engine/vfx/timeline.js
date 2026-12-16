const SHAKES_PER_SECOND_ACROSS = 27;
const SHAKES_PER_SECOND_UP = 19;
const TURN = 2 * Math.PI;
const DIM_FADE_SECONDS = 0.1;
const HAPPENINGS = ['freezes', 'shakes', 'flashes', 'dims'];

export function momentOf(settings, at) {
  if (typeof at !== 'string') return at;
  const moment = settings.beats?.[at];
  if (!Number.isFinite(moment)) throw new Error(`no beat named ${at}; the beats are: ${Object.keys(settings.beats ?? {}).join(', ') || 'none'}`);
  return moment;
}

export function ofCast(settings, last) {
  if (last || !HAPPENINGS.some((kind) => settings[kind]?.some((one) => one.last))) return settings;
  return { ...settings, ...Object.fromEntries(HAPPENINGS.map((kind) => [kind, (settings[kind] ?? []).filter((one) => !one.last)])) };
}

export function clipTime(t, settings) {
  const freezes = (settings.freezes ?? []).map((freeze) => ({ from: momentOf(settings, freeze.at), seconds: freeze.seconds })).sort((one, next) => one.from - next.from);
  let held = 0, until = -Infinity;
  for (const { from, seconds } of freezes) {
    held += Math.max(Math.min(t, from + seconds) - Math.max(from, until), 0);
    until = Math.max(until, from + seconds);
  }
  return t - held;
}

export function shakeOffset(t, settings) {
  let x = 0, y = 0;
  for (const shake of settings.shakes ?? []) {
    const age = t - momentOf(settings, shake.at);
    if (age < 0 || age >= shake.seconds) continue;
    const reach = shake.strength * (1 - age / shake.seconds);
    x += reach * Math.sin(age * TURN * SHAKES_PER_SECOND_ACROSS + 1.3);
    y += reach * Math.sin(age * TURN * SHAKES_PER_SECOND_UP + 0.4);
  }
  return { x, y };
}

export function dimAt(t, settings) {
  let level = 0;
  for (const dim of settings.dims ?? []) {
    const age = t - momentOf(settings, dim.at);
    if (age < 0 || age >= dim.seconds) continue;
    const fade = Math.min(DIM_FADE_SECONDS, dim.seconds / 2);
    level = Math.max(level, dim.amount * Math.min(age / fade, (dim.seconds - age) / fade, 1));
  }
  return Math.min(Math.max(level, 0), 1);
}

export function flashAt(t, settings) {
  let level = 0;
  for (const flash of settings.flashes ?? []) {
    const age = t - momentOf(settings, flash.at);
    if (age >= 0 && age < flash.seconds) level += flash.strength * (1 - age / flash.seconds);
  }
  return level;
}

export function timelineProblems(settings) {
  const problems = [];
  for (const [name, moment] of Object.entries(settings.beats ?? {})) if (!Number.isFinite(moment) || moment < 0) problems.push(`beats.${name} is a time in seconds`);
  for (const [kind, needs] of [['freezes', ['seconds']], ['shakes', ['seconds', 'strength']], ['flashes', ['seconds', 'strength']], ['dims', ['seconds', 'amount']]]) {
    for (const [n, one] of (settings[kind] ?? []).entries()) {
      if (typeof one.at === 'string' ? !Number.isFinite(settings.beats?.[one.at]) : !Number.isFinite(one.at)) problems.push(`${kind}[${n}].at is a time in seconds or the name of a beat`);
      if (one.last !== undefined && typeof one.last !== 'boolean') problems.push(`${kind}[${n}].last is true or false`);
      for (const key of needs) if (!(one[key] >= 0)) problems.push(`${kind}[${n}].${key} is a number`);
    }
  }
  return problems;
}
