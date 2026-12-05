import { resolve } from 'node:path';
import { flag, numberAs, readCommand } from './cli.mjs';
import { exportUe } from '../pipeline/export/ue/unreal.mjs';

const EXPORT_UE = {
  name: 'export ue',
  usage: `usage: node studio/bin/studio.mjs export ue <model.glb | builder.mjs>... --out <folder> [--flat <m>] [--json] [-- <words for the builder>]
  one GLB per input that Unreal imports cleanly (rules in the Studio's README.md, What a game reads), and its <name>.json beside it;
  a builder is a project module whose default export builds a three.js object (interface in the same section)`,
  flags: [
    flag('--out <folder>', 'where the GLBs and their JSON go'),
    flag('--flat <m>', 'drops triangles less high than this over their longest side', { default: '0.000001', as: numberAs('takes metres, 0 or more', (n) => n >= 0) }),
    flag('--json', 'prints the reports as JSON'),
  ],
  check: (options) => {
    if (!options.args.length) throw new Error('give at least one .glb or builder module');
    if (!options.out) throw new Error('give --out <folder>');
    return options;
  },
};

const megabytes = (bytes) => `${(bytes / 1e6).toFixed(bytes < 1e6 ? 3 : 1)} MB`;
const metres = (value) => value.toFixed(2);

function line({ file, bytes, triangles, dropped, materials, bounds: { min, max } }) {
  const [x, y, z] = [0, 1, 2].map((k) => max[k] - min[k]);
  return [
    file,
    `${triangles} triangles${dropped ? ` (${dropped} flat dropped)` : ''}`,
    `${materials.length} material${materials.length === 1 ? '' : 's'} (${materials.map(({ name, triangles: count }) => `${name} ${count}`).join(', ')})`,
    `${metres(x)} wide, ${metres(y)} high, ${metres(z)} deep m`,
    megabytes(bytes),
  ].join('  ');
}

const split = process.argv.indexOf('--', 2);
const words = split < 0 ? process.argv.slice(2) : process.argv.slice(2, split);
const builderWords = split < 0 ? [] : process.argv.slice(split + 1);
const options = readCommand(EXPORT_UE, words);
const reports = [];
let failed = 0;
for (const input of options.args) {
  try {
    const report = await exportUe(input, { out: resolve(options.out), flat: options.flat, args: builderWords });
    reports.push(report);
    if (!options.json) console.log(line(report));
  } catch (error) {
    failed++;
    console.error(`export ue: ${input}: ${error.message}`);
  }
}
if (options.json) console.log(JSON.stringify(reports, null, 2));
process.exitCode = failed ? 1 : 0;
