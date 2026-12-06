const COLOUR = /^#[0-9a-f]{6}$/i;
const STEPS_ACROSS_A_RANGE = 100;

export const isColour = (value) => typeof value === 'string' && COLOUR.test(value);
const isLeaf = (value) => typeof value === 'number' || typeof value === 'boolean' || isColour(value);
const isTree = (value) => value !== null && typeof value === 'object';

export function leaves(settings, under = '') {
  return Object.entries(settings).flatMap(([key, value]) => {
    const path = under ? `${under}.${key}` : key;
    if (isLeaf(value)) return [{ path, value }];
    return isTree(value) ? leaves(value, path) : [];
  });
}

function holder(settings, path) {
  const keys = path.split('.');
  let tree = settings;
  for (const key of keys.slice(0, -1)) {
    if (!isTree(tree[key])) throw new Error(`no setting ${path}`);
    tree = tree[key];
  }
  const last = keys.at(-1);
  if (!isLeaf(tree[last])) throw new Error(`no setting ${path}; the settings are: ${leaves(settings).map((leaf) => leaf.path).join(', ')}`);
  return { tree, last };
}

export function read(settings, path) {
  const { tree, last } = holder(settings, path);
  return tree[last];
}

export function write(settings, path, written) {
  const { tree, last } = holder(settings, path);
  const was = tree[last];
  if (typeof was === 'number') {
    const number = Number(written);
    if (!Number.isFinite(number)) throw new Error(`the setting ${path} is a number, not ${written}`);
    tree[last] = number;
  } else if (typeof was === 'boolean') tree[last] = written === true || written === 'true' || written === '1';
  else {
    const colour = `#${String(written).replace(/^#/, '').toLowerCase()}`;
    if (!isColour(colour)) throw new Error(`the setting ${path} is a colour written rrggbb, not ${written}`);
    tree[last] = colour;
  }
  return tree[last];
}

export const copyOf = (settings) => JSON.parse(JSON.stringify(settings));

export function restore(settings, kept) {
  for (const [key, value] of Object.entries(kept)) {
    if (isTree(value) && isTree(settings[key])) restore(settings[key], value);
    else settings[key] = isTree(value) ? copyOf(value) : value;
  }
  return settings;
}

export function rangeOf(ranges, path, value) {
  const given = ranges?.[path] ?? {};
  if (typeof value !== 'number') return { label: given.label ?? path };
  const min = given.min ?? Math.min(0, value * 2);
  const max = given.max ?? (value === 0 ? 1 : Math.max(0, value * 2));
  return { min, max, step: given.step ?? (max - min) / STEPS_ACROSS_A_RANGE, label: given.label ?? path };
}

export function rangeProblems(settings, ranges = {}) {
  const known = new Map(leaves(settings).map((leaf) => [leaf.path, leaf.value]));
  return Object.entries(ranges).flatMap(([path, range]) => {
    if (!known.has(path)) return [`ranges names ${path}, which is no setting`];
    if (typeof known.get(path) === 'number' && range.min !== undefined && range.max !== undefined && !(range.min < range.max)) return [`ranges.${path}: min must be under max`];
    return [];
  });
}
