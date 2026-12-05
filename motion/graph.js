export const GRAPH_FORMAT = 'studio-graph/1';
export const BLENDS = ['fade', 'inertial'];
const NAME = /^[A-Za-z][A-Za-z0-9_.-]*$/;

export const stateOf = (graph, name) => graph.states?.[name];
export const startOf = (graph) => graph.start ?? Object.keys(graph.states ?? {})[0];
export const transitionOf = (graph, from, to) => (graph.transitions ?? []).find((one) => one.from === from && one.to === to);
export const isSignal = (graph, when) => Boolean(when) && (graph.signals ?? []).includes(when);
const stepOf = (entry) => (typeof entry === 'string' ? { state: entry } : entry);

export function graphProblems(graph) {
  const out = [];
  if (graph?.format !== GRAPH_FORMAT) return [`format is not ${GRAPH_FORMAT}`];
  if (!graph.character) out.push('no character');
  if (graph.blend !== undefined && !BLENDS.includes(graph.blend)) out.push(`blend is ${BLENDS.join(' or ')}`);
  const states = Object.entries(graph.states ?? {});
  if (!states.length) out.push('no states');
  for (const [name, state] of states) {
    if (!NAME.test(name)) out.push(`state ${name}: a name starts with a letter and holds letters, digits, _ . -`);
    if (typeof state.clip !== 'string' || !state.clip) out.push(`state ${name}: no clip`);
    if (state.speed !== undefined && !(state.speed > 0)) out.push(`state ${name}: speed is above 0`);
    if (state.from !== undefined && !(state.from >= 0)) out.push(`state ${name}: from is 0 or more`);
  }
  if (graph.start !== undefined && !stateOf(graph, graph.start)) out.push(`start ${graph.start} is no state`);
  const seen = new Set();
  for (const [k, one] of (graph.transitions ?? []).entries()) {
    const words = `transition ${k + 1} (${one.from} -> ${one.to})`;
    if (!stateOf(graph, one.from)) out.push(`${words}: no state ${one.from}`);
    if (!stateOf(graph, one.to)) out.push(`${words}: no state ${one.to}`);
    if (!(one.blend >= 0)) out.push(`${words}: blend is 0 seconds or more`);
    if (seen.has(`${one.from}>${one.to}`)) out.push(`${words}: a second transition between the same states`);
    seen.add(`${one.from}>${one.to}`);
  }
  for (const signal of graph.signals ?? []) if (!NAME.test(signal)) out.push(`signal ${signal}: a name starts with a letter`);
  for (const [name, one] of Object.entries(graph.cases ?? {})) {
    const path = (one.path ?? []).map(stepOf);
    if (!path.length) out.push(`case ${name}: no path`);
    path.forEach((step, k) => {
      if (!stateOf(graph, step.state)) out.push(`case ${name}: step ${k + 1} is no state (${step.state})`);
      else if (k && !transitionOf(graph, path[k - 1].state, step.state)) out.push(`case ${name}: no transition ${path[k - 1].state} -> ${step.state}`);
      if (step.seconds !== undefined && !(step.seconds >= 0)) out.push(`case ${name}: step ${k + 1} seconds is 0 or more`);
    });
  }
  return out;
}

export function unreachable(graph) {
  const start = startOf(graph);
  const reached = new Set([start]);
  for (let queue = [start]; queue.length; ) {
    const from = queue.shift();
    for (const one of graph.transitions ?? []) if (one.from === from && !reached.has(one.to)) {
      reached.add(one.to);
      queue.push(one.to);
    }
  }
  return Object.keys(graph.states ?? {}).filter((name) => !reached.has(name));
}

export function pathSteps(graph, path, lengthOf) {
  const steps = path.map(stepOf);
  return steps.map((step, k) => {
    const state = stateOf(graph, step.state);
    if (!state) throw new Error(`no state ${step.state}`);
    const rate = state.speed ?? 1, from = state.from ?? 0;
    const blend = k ? transitionOf(graph, steps[k - 1].state, step.state)?.blend : 0;
    if (blend === undefined) throw new Error(`no transition ${steps[k - 1].state} -> ${step.state}`);
    const next = k + 1 < steps.length ? transitionOf(graph, step.state, steps[k + 1].state)?.blend ?? 0 : 0;
    const once = Math.max(0, (lengthOf(state.clip) - from) / rate);
    const seconds = step.seconds ?? Math.max(0, once - next);
    return { state: step.state, clip: state.clip, blend, from, seconds, rate, loop: Boolean(state.loop) };
  });
}

export function caseOf(graph, name) {
  const found = graph.cases?.[name];
  if (!found) throw new Error(`no case ${name} (${Object.keys(graph.cases ?? {}).join(', ') || 'the graph has none'})`);
  return found;
}

export function sequenceOf(graph, path, lengthOf) {
  const steps = pathSteps(graph, path, lengthOf).map(({ clip, blend, from, seconds, rate, loop }) => ({ clip, blend, from, seconds, rate, loop }));
  return {
    format: 'studio-sequence/1',
    character: graph.character,
    ...(graph.clips ? { clips: graph.clips } : {}),
    blend: graph.blend ?? 'fade',
    ...(graph.limits ? { limits: graph.limits } : {}),
    ...(graph.points ? { points: graph.points } : {}),
    steps,
  };
}

export function placedSteps(steps) {
  let start = 0;
  return steps.map((step) => {
    const placed = { ...step, start };
    start += step.seconds;
    return placed;
  });
}

export function clipTime(step, time, length) {
  const at = step.from + (time - step.start) * step.rate;
  return step.loop && length > 0 ? ((at % length) + length) % length : Math.min(Math.max(at, 0), length);
}

export function layersAt(steps, time, lengthOf) {
  let k = 0;
  while (k + 1 < steps.length && time >= steps[k + 1].start) k++;
  const layers = [];
  const add = (index, weight) => {
    const step = steps[index];
    const own = { clip: step.clip, time: clipTime(step, time, lengthOf(step.clip)), weight, loop: false };
    if (index === 0 || step.blend <= 0 || time >= step.start + step.blend) return layers.push(own);
    const share = (time - step.start) / step.blend;
    layers.push({ ...own, weight: weight * share });
    add(index - 1, weight * (1 - share));
  };
  if (steps.length) add(k, 1);
  return layers;
}
