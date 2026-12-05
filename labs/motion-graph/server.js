import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { PROJECT } from '../../config.mjs';
import { desk, inside, jsonOf, reply } from '../../engine/shared/desk.mjs';
import { graphProblems } from '../../pipeline/motion/graph.js';
import { checkGraph } from '../../pipeline/motion/graphCheck.mjs';

const ROUTE = '/api/motion-graph';
const GRAPHS = join(PROJECT.content, 'graphs');
const fileOf = (name) => {
  if (!/^[a-z0-9][a-z0-9-]*$/.test(name ?? '')) throw new Error(`a graph's name is lower-case letters, digits and dashes: "${name}"`);
  return inside(GRAPHS, `${name}.json`);
};

async function handle(req, res, url) {
  if (req.method !== 'POST') return reply(res, 404, { error: `POST ${ROUTE}/save {name, graph}, POST ${ROUTE}/check {name, graph}` });
  const { name, graph } = await jsonOf(req);
  const file = fileOf(name);
  if (url.pathname === '/check') return reply(res, 200, checkGraph(graph, file));
  if (url.pathname !== '/save') return reply(res, 404, { error: `no ${ROUTE}${url.pathname}` });
  const problems = graphProblems(graph);
  if (problems.length) return reply(res, 400, { error: problems.join('; ') });
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(graph, null, 1)}\n`);
  reply(res, 200, { saved: `${name}.json` });
}

export const motionGraphDesk = desk('studio-motion-graph', ROUTE, handle);
