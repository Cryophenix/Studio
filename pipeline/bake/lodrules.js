import { assetIdOf } from '../../engine/catalogue/piece.js';

const escaped =(text) => text.replace(/[.+?^${}()|[\]\\]/g, '\\$&');
const patternOf = (glob) => new RegExp(`^${glob.split('*').map(escaped).join('.*')}$`);

export const matches = (id, globs) => [globs ?? []].flat().some((glob) => patternOf(glob).test(id));

const isPlain = (value) => value && typeof value === 'object' && !Array.isArray(value);

function merged(base, extra) {
  if (!isPlain(base) || !isPlain(extra)) return extra === undefined ? base : extra;
  const out = { ...base };
  for (const [key, value] of Object.entries(extra)) out[key] = merged(base[key], value);
  return out;
}

const OVERRIDE_KEYS = ['ids', 'families', 'onScreen', 'make'];

export function lodProblems(file, project) {
  if (!isPlain(project) || Object.keys(project).some((key) => key !== 'overrides') || !Array.isArray(project.overrides)) return [`${file}: expected { "overrides": [{ "ids"?, "families"?, "onScreen"?, "make"? }] }`];
  return project.overrides.flatMap((override, n) => {
    if (!isPlain(override)) return [`${file}: overrides[${n}] is not an object`];
    const unknown = Object.keys(override).filter((key) => !OVERRIDE_KEYS.includes(key));
    return [
      ...(unknown.length ? [`${file}: overrides[${n}] has unknown keys ${unknown.join(', ')} (known: ${OVERRIDE_KEYS.join(', ')})`] : []),
      ...(override.ids === undefined && override.families === undefined ? [`${file}: overrides[${n}] names no ids nor families`] : []),
    ];
  });
}

export const withProjectRules = (settings, project) => (project ? { ...settings, overrides: [...(settings.overrides ?? []), ...project.overrides] } : settings);

export function rulesFor(settings, id, family = null) {
  const asset = assetIdOf(id);
  return (settings.overrides ?? []).filter((override) => matches(asset, override.ids) || (family && matches(family, override.families))).reduce(
    (rules, override) => merged(rules, { onScreen: override.onScreen, make: override.make }),
    { onScreen: settings.onScreen, make: settings.make },
  );
}

function plainLevel(size, screen, errors, limit, kept) {
  if (size < screen.hiddenBelow && !kept) return errors.length;
  let level = 0;
  while (level + 1 < errors.length && errors[level + 1] * size <= limit) level++;
  return level;
}

export function chosenLevel(size, current, screen, errors, limit, kept) {
  const level = plainLevel(size, screen, errors, limit, kept);
  if (current < 0 || level === current) return level;
  if (level > current) return Math.max(current, plainLevel(size * (1 + screen.hysteresis), screen, errors, limit, kept));
  return Math.min(current, plainLevel(size * (1 - screen.hysteresis), screen, errors, limit, kept));
}
