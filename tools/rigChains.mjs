import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { openGlb } from '../pipeline/export/glb.mjs';
import { modelOf, writeModel } from '../pipeline/rig/gltf.js';
import { addChains, labelsFromMeshes, labelsFromSegments, segmentsOf } from '../pipeline/rig/chains/chains.js';
import { checkRig } from '../pipeline/rig/check.js';
import { flag, readCommand } from './cli.mjs';

const RIG_CHAINS = {
  name: 'rig chains',
  usage: `usage: node tools/rigChains.mjs <character.glb> --spec <chains.json> --out <file.glb>
  adds tail, hair, coat and sleeve chains (extra bones) to a character on the Studio skeleton, from a short JSON (its keys are read in pipeline/rig/chains/chains.js), then runs rig check on the result`,
  flags: [
    flag('--spec <chains.json>', 'which parts get which chains'),
    flag('--out <file.glb>', 'where the character is written'),
  ],
  check: (options) => {
    if (options.args.length !== 1) throw new Error('takes one character .glb');
    if (!options.spec || !options.out) throw new Error('needs --spec and --out');
    return options;
  },
};

const options = readCommand(RIG_CHAINS);
const character = options.args[0];
const before = checkRig(openGlb(character));
if (before.faults.length) {
  for (const fault of before.faults) console.log(`${character}: ${fault}`);
  console.log('rig chains: the character must pass rig check first (run rig intake)');
  process.exit(1);
}
const spec = JSON.parse(readFileSync(options.spec, 'utf8'));
const model = modelOf(openGlb(character));
const labels = spec.segments ? labelsFromSegments(segmentsOf(openGlb(resolve(dirname(options.spec), spec.segments)))) : labelsFromMeshes;
let report;
try {
  report = addChains(model, spec, labels);
} catch (error) {
  console.log(`rig chains: ${error.message}`);
  process.exit(1);
}
model.generator = 'studio rig chains';
writeModel(options.out, model);
for (const [part, said] of Object.entries(report)) if (part !== 'bones') console.log(`${part}: ${JSON.stringify(said)}`);
console.log(`bones added: ${report.bones.join(' ')}`);
const checked = checkRig(openGlb(options.out));
for (const fault of checked.faults) console.log(`${options.out}: ${fault}`);
console.log(checked.faults.length ? `rig check: ${checked.faults.length} faults` : `rig check: ok, written ${options.out}`);
process.exit(checked.faults.length ? 1 : 0);
