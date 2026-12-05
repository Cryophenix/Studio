import { existsSync } from 'node:fs';
import { basename } from 'node:path';
import { readCommand } from './cli.mjs';
import { readModel } from '../pipeline/export/glb.mjs';

const PROBES = {
  floating: { module: '../pipeline/probe/floating.mjs', help: 'parts of a model, or of the props of a node, that touch neither the ground nor a part that does' },
  clash: { module: '../pipeline/probe/clash.mjs', help: "pairs of a node's props whose boxes, or with --meshes whose surfaces, run into each other beyond a tolerance" },
  reach: { module: '../pipeline/probe/reach.mjs', help: "places and props of a node a person cannot walk to from where its cameras stand, and cameras standing inside a prop" },
};

async function inputOf(arg) {
  if (arg.endsWith('.glb') || existsSync(arg)) return { name: basename(arg), model: readModel(arg), ground: null };
  const { nodeModel } = await import('../pipeline/bake/nodes.mjs');
  const found = await nodeModel(arg);
  if (found.skipped.length) console.log(`${found.name}: left out ${found.skipped.join(', ')}`);
  if (found.placeMeshes) console.log(`${found.name}: with ${found.placeMeshes} solid meshes of its places' own geometry`);
  if (!found.model.parts.length) throw new Error(`${found.name} holds no prop with a still model nor solid place geometry`);
  return found;
}

function listing() {
  const width = Math.max(...Object.keys(PROBES).map((name) => name.length));
  return ['usage: node studio/bin/studio.mjs probe <probe> [arguments]; <probe> --help prints its flags; floating takes .glb files or node paths, clash and reach node paths', ...Object.entries(PROBES).map(([name, { help }]) => `  ${name.padEnd(width)}  ${help}`)].join('\n');
}

const [name, ...rest] = process.argv.slice(2);
if (!name || name === '--help' || name === '-h') {
  console.log(listing());
} else if (!PROBES[name]) {
  console.error(`probe: no probe ${name}\n${listing()}`);
  process.exitCode = 1;
} else {
  const probe = await import(PROBES[name].module);
  try {
    const options = readCommand(probe.command, rest);
    process.exitCode = await probe.run(probe.takesNodes ? options : { ...options, inputs: await Promise.all(options.args.map(inputOf)) });
  } catch (error) {
    console.error(`probe ${name}: ${error.message}`);
    process.exitCode = 1;
  }
}
