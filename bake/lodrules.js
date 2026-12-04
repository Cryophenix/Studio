const escaped = (text) => text.replace(/[.+?^${}()|[\]\\]/g, '\\$&');
const patternOf = (glob) => new RegExp(`^${glob.split('*').map(escaped).join('.*')}$`);

export const matches = (id, globs) => [globs ?? []].flat().some((glob) => patternOf(glob).test(id));

const isPlain = (value) => value && typeof value === 'object' && !Array.isArray(value);

function merged(base, extra) {
  if (!isPlain(base) || !isPlain(extra)) return extra === undefined ? base : extra;
  const out = { ...base };
  for (const [key, value] of Object.entries(extra)) out[key] = merged(base[key], value);
  return out;
}

export function rulesFor(settings, id) {
  return (settings.overrides ?? []).filter((override) => matches(id, override.ids)).reduce(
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
