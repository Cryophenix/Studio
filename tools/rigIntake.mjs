import { FAMILIES } from '../pipeline/rig/contract.js';
import { brokenIndices, glbJsonOf, openGlb } from '../pipeline/export/glb.mjs';
import { writeModel } from '../pipeline/rig/gltf.js';
import { intake } from '../pipeline/rig/intake.js';
import { checkRig } from '../pipeline/rig/check.js';
import { flag, numberAs, oneOf, readCommand } from './cli.mjs';

const RIG_INTAKE = {
  name: 'rig intake',
  usage: `usage: node tools/rigIntake.mjs <file.glb> --out <file.glb> [--family <name>] [--height <metres>] [--keep-clips] [--no-parts]
  converts a rig of a known family to a character on the Studio skeleton, prints what it did, then runs rig check on the result`,
  flags: [
    flag('--out <file.glb>', 'where the character is written'),
    flag('--family <name>', `the source family, when the names do not tell it (${FAMILIES.join(', ')})`, { as: oneOf(...FAMILIES) }),
    flag('--height <metres>', 'the true standing height, sole to the top of the mesh; required for a family that delivers none (tripo)', { as: numberAs('takes metres', (n) => n > 0.2 && n < 10) }),
    flag('--keep-clips', "converts the file's own clips onto the result"),
    flag('--no-parts', 'does not write the separate rigs of the file (a weapon with its own bones) as <out>.<name>.glb'),
  ],
  check: (options) => {
    if (options.args.length !== 1) throw new Error('takes one source .glb');
    if (!options.out) throw new Error('needs --out');
    return options;
  },
};

const options = readCommand(RIG_INTAKE);
const source = options.args[0];
const { faults, report, model, parts } = await intake(openGlb(source), { family: options.family, height: options.height, keepClips: options.keepClips, withParts: !options.noParts });
if (faults.length) {
  for (const fault of faults) console.log(`${source}: ${fault}`);
  process.exit(1);
}
writeModel(options.out, model);
const partFile = (name) => options.out.replace(/(\.glb)?$/i, `.${name}.glb`);
for (const part of parts) writeModel(partFile(part.name), part.model);
const brokenParts = parts.flatMap((part) => brokenIndices(glbJsonOf(partFile(part.name))).map((fault) => `${partFile(part.name)}: ${fault}`));
if (brokenParts.length) {
  for (const fault of brokenParts) console.log(fault);
  process.exit(1);
}
const { bones } = report;
console.log(`family ${report.family}; bones: ${bones.body} body, ${bones.folded} folded, ${bones.dropped} dropped, ${bones.extra} extra, ${bones.sockets} sockets${bones.apart ? `, ${bones.apart} of another rig left out` : ''}; ${report.helpers.length} helper nodes kept`);
if (report.helpers.length) console.log(`helper nodes (no weight, never keyed, on the bone their parent became or the scene): ${report.helpers.slice(0, 12).join(', ')}${report.helpers.length > 12 ? ` and ${report.helpers.length - 12} more` : ''}`);
for (const line of report.renamed) console.log(`renamed: ${line}, the name is a skeleton node's`);
console.log(`inserted: ${report.inserted.join(', ') || 'nothing'}; turned to the T-pose: ${report.turned.map(({ bone, degrees }) => `${bone} ${degrees}`).join(', ') || 'nothing'}`);
console.log(`facing ${report.facing}; source unit ${report.unit}; height ${report.height} m${report.heightGiven ? ' (given)' : ''}; leg ${report.legLength} m; clips ${report.clips}`);
for (const part of report.parts) console.log(`separate rig ${part.name} (${part.bones} bones, ${part.meshes} meshes, ${part.clips ? `${part.clips} clips of the source, named and timed as the body's` : 'rest pose only'}) written to ${partFile(part.name)}, ${part.on ? `hung on ${part.on} (${part.held ?? `named in its extras, placed as at rest`})` : part.asked ? `not hung: its extras name ${part.asked}, which the character lacks` : 'not hung: no socket holds it in the clips and its extras name none, placed as in the source'}`);
const written = new Set(report.parts.flatMap((part) => part.meshNames));
const notWritten = report.leftOut.filter((name) => !written.has(name));
if (notWritten.length) console.log(`left out (skinned to another rig${options.noParts ? ', --no-parts' : ''}): ${notWritten.join(', ')}`);
if (report.stray.length) console.log(`stray weights under 10% removed from: ${report.stray.join(', ')}`);
if (report.rigidParts.length) console.log(`rigid parts: ${report.rigidParts.join(', ')}`);
const checked = checkRig(openGlb(options.out));
for (const fault of checked.faults) console.log(`${options.out}: ${fault}`);
console.log(checked.faults.length ? `rig check: ${checked.faults.length} faults` : `rig check: ok, written ${options.out}`);
process.exit(checked.faults.length ? 1 : 0);
