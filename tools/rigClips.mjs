import { FAMILIES } from '../pipeline/rig/contract.js';
import { openGlb } from '../pipeline/export/glb.mjs';
import { writeModel } from '../pipeline/rig/gltf.js';
import { clipsFor } from '../pipeline/rig/clips.js';
import { checkRig } from '../pipeline/rig/check.js';
import { sourceRig } from '../pipeline/rig/source.js';
import { flag, oneOf, readCommand } from './cli.mjs';

const RIG_CLIPS = {
  name: 'rig clips',
  usage: `usage: node tools/rigClips.mjs <file with clips.glb> --on <character.glb> --out <file.glb> [--family <name>] [--no-ground]
  converts the clips of a source rig, once, into clips on the Studio skeleton fitted to a Studio character, then runs rig check on the result`,
  flags: [
    flag('--on <character.glb>', 'the Studio character the clips are made for (its rest pose and leg length)'),
    flag('--out <file.glb>', 'where the clips are written, on the skeleton of the character, without its mesh'),
    flag('--family <name>', `the source family, when the names do not tell it (${FAMILIES.join(', ')})`, { as: oneOf(...FAMILIES) }),
    flag('--no-ground', "keeps the hips at the source's height where it rests on its floor by something other than its feet (lying, kneeling, a hand down); by default they are lifted or lowered so the character's body skin rests on the floor, frames where the source body is in the air or a foot is lowest left alone", { key: 'ground', set: false }),
  ],
  check: (options) => {
    if (options.args.length !== 1) throw new Error('takes one source .glb');
    if (!options.on || !options.out) throw new Error('needs --on and --out');
    return options;
  },
};

const options = readCommand(RIG_CLIPS);
const source = options.args[0];
const rig = sourceRig(openGlb(source), { family: options.family });
if (rig.faults.length) {
  for (const fault of rig.faults) console.log(`${source}: ${fault}`);
  process.exit(1);
}
if (!(rig.json.animations ?? []).length) {
  console.log(`${source}: has no clips`);
  process.exit(1);
}
const character = openGlb(options.on);
const { model, scale, added, grounded, halfKeys, moving, socketsMoved } = clipsFor(rig, character, { ground: options.ground !== false });
writeModel(options.out, model);
console.log(`family ${rig.family}; ${model.animations.length} clips at 30 a second, each ending on its true end${halfKeys ? `, ${halfKeys} half-step keys where the pose between two samples missed the source by more than 1 cm` : ''}; hips travel scaled by ${scale.toFixed(3)} (leg length of the character over the source's)`);
if (moving.length) console.log(`${moving.length} extra bones the source moves, keyed with translation: ${moving.slice(0, 8).join(', ')}${moving.length > 8 ? ' ...' : ''}`);
if (socketsMoved.length) console.log(`sockets the source moves off their rest place, keyed with translation: ${socketsMoved.map(({ name, most }) => `${name} (up to ${(most * 100).toFixed(1)} cm)`).join(', ')}`);
if (added.length) console.log(`sockets of the source added to the character's skeleton: ${added.join(', ')}`);
if (options.ground !== false) console.log(grounded.length ? `ground fix: ${grounded.map(({ clip, frames, most }) => `${clip} (${frames} frames, hips moved ${most > 0 ? 'up' : 'down'} by up to ${(Math.abs(most) * 100).toFixed(1)} cm)`).join(', ')}` : 'ground fix: no clip rests on the ground other than by its feet');
const checked = checkRig(openGlb(options.out));
for (const fault of checked.faults) console.log(`${options.out}: ${fault}`);
console.log(checked.faults.length ? `rig check: ${checked.faults.length} faults` : `rig check: ok, written ${options.out}`);
process.exit(checked.faults.length ? 1 : 0);
