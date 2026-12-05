import { flag, readCommand } from './cli.mjs';
import { openGlb } from '../pipeline/export/glb.mjs';
import { checkRig } from '../pipeline/rig/check.js';

const RIG_CHECK = {
  name: 'rig check',
  usage: `usage: node tools/rigCheck.mjs <file.glb>... [--json]
  passes only when each file is on the Studio skeleton (pipeline/rig/skeleton.json), or is a part skinned to it: one line per fault and per clip keyed mostly between samples (a warning), exit 1 on any fault`,
  flags: [flag('--json', 'prints the faults and facts of each file as JSON')],
  check: (options) => {
    if (!options.args.length) throw new Error('takes at least one .glb');
    return options;
  },
};

const options = readCommand(RIG_CHECK);
const results = [];
for (const file of options.args) {
  try {
    results.push({ file, ...checkRig(openGlb(file)) });
  } catch (error) {
    results.push({ file, faults: [error.message], warnings: [], facts: {} });
  }
}
if (options.json) console.log(JSON.stringify(results.map(({ file, faults, warnings, facts }) => ({ file, ok: !faults.length, faults, warnings, facts })), null, 2));
else {
  for (const { file, faults, warnings, facts } of results) {
    if (!faults.length && facts.joints !== undefined) console.log(`${file}: ok, a part (${facts.joints} joints, ${facts.bones} of them body bones, ${facts.vertices} vertices)`);
    else if (!faults.length) console.log(`${file}: ok (${facts.height} m, ${facts.bones} body bones, ${facts.extras.length} extra, ${facts.sockets.length} sockets, ${facts.helpers.length ? `${facts.helpers.length} helper nodes, ` : ''}${facts.clips} clips)`);
    for (const fault of faults) console.log(`${file}: ${fault}`);
    for (const warning of warnings) console.log(`${file}: warning: ${warning}`);
  }
  const warned = results.reduce((sum, result) => sum + result.warnings.length, 0);
  if (warned) console.log(`${warned} clips keyed mostly between samples`);
}
process.exit(results.some((result) => result.faults.length) ? 1 : 0);
