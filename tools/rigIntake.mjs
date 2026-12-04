import { FAMILIES } from '../rig/contract.js';
import { readGlb, writeGlb } from '../rig/gltf.js';
import { intake } from '../rig/intake.js';
import { checkRig } from '../rig/check.js';
import { flag, numberAs, oneOf, readCommand } from './cli.mjs';

const RIG_INTAKE = {
  name: 'rig intake',
  usage: `usage: node tools/rigIntake.mjs <file.glb> --out <file.glb> [--family <name>] [--height <metres>] [--keep-clips]
  converts a rig of a known family to a character on the Studio skeleton, prints what it did, then runs rig check on the result`,
  flags: [
    flag('--out <file.glb>', 'where the character is written'),
    flag('--family <name>', `the source family, when the names do not tell it (${FAMILIES.join(', ')})`, { as: oneOf(...FAMILIES) }),
    flag('--height <metres>', 'the true standing height, sole to the top of the mesh; required for a family that delivers none (tripo)', { as: numberAs('takes metres', (n) => n > 0.2 && n < 10) }),
    flag('--keep-clips', "converts the file's own clips onto the result"),
  ],
  check: (options) => {
    if (options.args.length !== 1) throw new Error('takes one source .glb');
    if (!options.out) throw new Error('needs --out');
    return options;
  },
};

const options = readCommand(RIG_INTAKE);
const source = options.args[0];
const { faults, report, model } = await intake(await readGlb(source), { family: options.family, height: options.height, keepClips: options.keepClips });
if (faults.length) {
  for (const fault of faults) console.log(`${source}: ${fault}`);
  process.exit(1);
}
writeGlb(options.out, model);
const { bones } = report;
console.log(`family ${report.family}; bones: ${bones.body} body, ${bones.folded} folded, ${bones.dropped} dropped, ${bones.extra} extra, ${bones.sockets} sockets${bones.apart ? `, ${bones.apart} of another rig left out` : ''}`);
console.log(`inserted: ${report.inserted.join(', ') || 'nothing'}; turned to the T-pose: ${report.turned.map(({ bone, degrees }) => `${bone} ${degrees}`).join(', ') || 'nothing'}`);
console.log(`facing ${report.facing}; source unit ${report.unit}; height ${report.height} m${report.heightGiven ? ' (given)' : ''}; leg ${report.legLength} m; clips ${report.clips}`);
if (report.leftOut.length) console.log(`left out (skinned to another rig): ${[...new Set(report.leftOut)].join(', ')}`);
if (report.stray.length) console.log(`stray weights under 10% removed from: ${report.stray.join(', ')}`);
if (report.rigidParts.length) console.log(`rigid parts: ${report.rigidParts.join(', ')}`);
const checked = checkRig(await readGlb(options.out));
for (const fault of checked.faults) console.log(`${options.out}: ${fault}`);
console.log(checked.faults.length ? `rig check: ${checked.faults.length} faults` : `rig check: ok, written ${options.out}`);
process.exit(checked.faults.length ? 1 : 0);
