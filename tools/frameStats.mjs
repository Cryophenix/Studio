const finite = (values) => values.filter((value) => typeof value === 'number' && Number.isFinite(value));

export function percentile(sorted, share) {
  if (!sorted.length) return null;
  const at = Math.min(sorted.length - 1, Math.max(0, Math.ceil(share * sorted.length) - 1));
  return sorted[at];
}

export function median(values) {
  const sorted = finite(values).sort((a, b) => a - b);
  if (!sorted.length) return null;
  const half = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[half] : (sorted[half - 1] + sorted[half]) / 2;
}

export function frameStats(intervals) {
  const sorted = finite(intervals).sort((a, b) => a - b);
  if (!sorted.length) return null;
  const mean = sorted.reduce((sum, ms) => sum + ms, 0) / sorted.length;
  return { frames: sorted.length, mean, p50: percentile(sorted, 0.5), p95: percentile(sorted, 0.95), p99: percentile(sorted, 0.99), worst: sorted.at(-1), fps: 1000 / mean };
}

export function medianPerKey(readings) {
  const keys = [...new Set(readings.flatMap((reading) => Object.keys(reading ?? {})))];
  return Object.fromEntries(keys.map((key) => [key, median(readings.map((reading) => reading?.[key]))]).filter(([, value]) => value !== null));
}

export function pairedDifference(first, second) {
  const pairs = Math.min(first.length, second.length);
  const number = (value) => typeof value === 'number' && Number.isFinite(value);
  const differences = Array.from({ length: pairs }, (_, k) => (number(first[k]) && number(second[k]) ? second[k] - first[k] : null)).filter(number);
  if (!differences.length) return null;
  const base = median(first);
  const difference = median(differences);
  return { difference, least: Math.min(...differences), most: Math.max(...differences), share: base ? difference / base : null, pairs: differences.length };
}

export function flatMeasures(value, prefix = '') {
  if (typeof value === 'number' && Number.isFinite(value)) return { [prefix]: value };
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  return Object.assign({}, ...Object.entries(value).map(([key, inner]) => flatMeasures(inner, prefix ? `${prefix}.${key}` : key)));
}

export function overBudget(measures, limits, view) {
  const lines = [], missing = [];
  let over = 0;
  for (const [key, most] of Object.entries(limits)) {
    const [scope, name] = key.includes('/') ? key.split(/\/(.*)/s) : [null, key];
    if (scope !== null && scope !== view) continue;
    const value = measures[name];
    if (value === undefined) {
      missing.push(name);
      continue;
    }
    const beyond = value > most;
    if (beyond) over++;
    lines.push({ name, value, most, beyond });
  }
  return { lines, missing, over };
}

export function threadBusy(events) {
  const names = new Map();
  for (const event of events) if (event.ph === 'M' && event.name === 'thread_name') names.set(`${event.pid}:${event.tid}`, event.args?.name);
  const spans = new Map();
  for (const event of events) {
    if (event.ph !== 'X' || !event.dur || !String(event.cat ?? '').includes('toplevel')) continue;
    const key = `${event.pid}:${event.tid}`;
    if (!spans.has(key)) spans.set(key, []);
    spans.get(key).push([event.ts, event.ts + event.dur]);
  }
  const busy = {};
  for (const [key, list] of spans) {
    list.sort((a, b) => a[0] - b[0]);
    let total = 0, [start, end] = list[0];
    for (const [from, to] of list) {
      if (from > end) {
        total += end - start;
        [start, end] = [from, to];
      } else if (to > end) end = to;
    }
    const name = names.get(key) ?? key;
    busy[name] = Math.max(busy[name] ?? 0, (total + end - start) / 1000);
  }
  return busy;
}

const IDLE = new Set(['(idle)', '(program)', '(garbage collector)', '(root)']);

export function profileSummary(profile, top = 12) {
  const parentOf = new Map();
  for (const node of profile.nodes) for (const child of node.children ?? []) parentOf.set(child, node.id);
  const own = new Map();
  profile.samples.forEach((id, k) => own.set(id, (own.get(id) ?? 0) + (profile.timeDeltas[k] ?? 0) / 1000));
  const byFunction = new Map(), byFile = new Map();
  let busy = 0, idle = 0;
  for (const node of profile.nodes) {
    const ms = own.get(node.id) ?? 0;
    if (!ms) continue;
    const { functionName, url, lineNumber } = node.callFrame;
    const name = functionName || '(anonymous)';
    if (IDLE.has(name)) {
      if (name === '(idle)') idle += ms;
      continue;
    }
    busy += ms;
    const file = url ? url.replace(/^[a-z]+:\/\/[^/]+\//, '').replace(/\?.*$/, '') : '(native)';
    const key = url ? `${name}  ${file}:${lineNumber + 1}` : name;
    byFunction.set(key, (byFunction.get(key) ?? 0) + ms);
    byFile.set(file, (byFile.get(file) ?? 0) + ms);
  }
  const ranked = (map) => [...map].sort((a, b) => b[1] - a[1]).slice(0, top).map(([key, ms]) => ({ key, ms }));
  return { busyMs: busy, idleMs: idle, functions: ranked(byFunction), files: ranked(byFile) };
}
