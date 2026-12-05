import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { clipsOf } from '../pipeline/motion/audit.js';
import { GRAPH_FORMAT, caseOf, graphProblems, pathSteps, sequenceOf } from '../pipeline/motion/graph.js';
import { checkGraph } from '../pipeline/motion/graphCheck.mjs';
import { flag, readCommand } from './cli.mjs';

const MOTION_GRAPH = {
  name: 'motion graph',
  usage: `usage: node tools/motionGraph.mjs check <graph.json> [--json]
       node tools/motionGraph.mjs case <graph.json> <case> [--steps]
  check: a ${GRAPH_FORMAT} file (format in pipeline/motion/graph.js): its shape, every clip there, every state reachable from the start, every transition's blend through the pop test of motion audit; exit 1 on a fault
  case: one case of the graph printed as a studio-sequence/1 file (the paths stay those of the graph's folder: save it beside the graph)`,
  flags: [flag('--json', 'check: prints the faults and each transition as JSON'), flag('--steps', 'case: prints one line per step with its state and start instead of the sequence')],
  check: (options) => {
    const [what, file, name] = options.args;
    if (!['check', 'case'].includes(what)) throw new Error('takes check or case');
    if (!file) throw new Error('give a graph file');
    if (what === 'case' && !name) throw new Error('give the case');
    return { ...options, what, file: resolve(file), name };
  },
};

const options = readCommand(MOTION_GRAPH);
const shown = options.args[1];
const graph = JSON.parse(readFileSync(options.file, 'utf8'));

if (options.what === 'case') {
  const shape = graphProblems(graph);
  if (shape.length) {
    console.error(shape.map((line) => `${shown}: ${line}`).join('\n'));
    process.exit(1);
  }
  const { clipNamed } = clipsOf(graph, options.file);
  const lengthOf = (name) => clipNamed(name).seconds;
  const { path } = caseOf(graph, options.name);
  if (options.steps) {
    let start = 0;
    for (const step of pathSteps(graph, path, lengthOf)) {
      console.log(`${start.toFixed(2).padStart(6)} s  ${step.state.padEnd(14)} ${step.clip.padEnd(18)} blend ${step.blend.toFixed(2)}  plays ${step.seconds.toFixed(2)} s at ${step.rate}${step.loop ? ', loops' : ''}`);
      start += step.seconds;
    }
  } else console.log(JSON.stringify(sequenceOf(graph, path, lengthOf), null, 1));
  process.exit(0);
}

const result = checkGraph(graph, options.file);
if (options.json) console.log(JSON.stringify(result, null, 1));
else {
  for (const one of result.transitions) console.log(`${one.pass ? 'pass' : 'FAIL'}  ${one.from} -> ${one.to}  blend ${one.blend.toFixed(2)} s${one.when ? `  when ${one.when}` : ''}`);
  for (const fault of result.faults) console.log(`${shown}: ${fault}`);
  console.log(`motion graph check: ${result.faults.length ? `${result.faults.length} faults` : `ok, ${Object.keys(graph.states).length} states, ${graph.transitions.length} transitions, ${Object.keys(graph.cases ?? {}).length} cases`}`);
}
process.exit(result.faults.length ? 1 : 0);
