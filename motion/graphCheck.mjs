import { audit, clipsOf, sequenceFrom } from './audit.js';
import { graphProblems, sequenceOf, startOf, unreachable } from './graph.js';

export function checkGraph(graph, file) {
  const faults = graphProblems(graph);
  if (faults.length) return { faults, transitions: [] };
  let clips;
  try {
    clips = clipsOf(graph, file);
  } catch (error) {
    return { faults: [error.message], transitions: [] };
  }
  const names = new Set(clips.sources.flatMap((source) => source.model.clips.map((clip) => clip.name)));
  for (const [name, state] of Object.entries(graph.states)) if (!names.has(state.clip)) faults.push(`state ${name}: no clip ${state.clip} in the character or the graph's clips`);
  for (const name of unreachable(graph)) faults.push(`state ${name}: not reachable from ${startOf(graph)}`);
  if (faults.length) return { faults, transitions: [] };
  const lengthOf = (name) => clips.clipNamed(name).seconds;
  const transitions = (graph.transitions ?? []).map((one) => {
    const change = audit(sequenceFrom(sequenceOf(graph, [one.from, one.to], lengthOf), file)).changes[0];
    if (change.faults.length) faults.push(`transition ${one.from} -> ${one.to} (blend ${one.blend} s): ${change.faults.join('; ')}`);
    return { from: one.from, to: one.to, blend: one.blend, when: one.when ?? null, pass: !change.faults.length, faults: change.faults };
  });
  return { faults, transitions };
}
