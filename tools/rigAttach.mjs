import { basename, extname, resolve } from 'node:path';
import { openGlb } from '../pipeline/export/glb.mjs';
import { attach } from '../pipeline/rig/attach.js';
import { checkRig } from '../pipeline/rig/check.js';
import { modelOf, writeModel } from '../pipeline/rig/gltf.js';
import { flag, readCommand } from './cli.mjs';

const triple = (text) => {
  const values = text.split(',').map(Number);
  if (values.length !== 3 || values.some((v) => !Number.isFinite(v))) throw new Error(`${text} is not x,y,z`);
  return values;
};

const RIG_ATTACH = {
  name: 'rig attach',
  usage: `usage: studio rig attach <character.glb> <prop.glb> --socket <name> --out <file.glb> [--offset x,y,z] [--turn x,y,z] [--name <node>]
  the prop's still meshes hung on the socket (made under its bone when it is a standard socket the character lacks), each a rigid part
  naming the socket in its extras, so it follows the socket in every clip; then rig check on the result`,
  flags: [
    flag('--socket <name>', 'the socket, such as socket_weapon_R'),
    flag('--out <file.glb>', 'where the character with the prop is written', { as: resolve }),
    flag('--offset <x,y,z>', 'metres from the socket, in its own axes (default 0,0,0)', { as: triple }),
    flag('--turn <x,y,z>', 'degrees about the socket\'s axes, X then Y then Z (default 0,0,0)', { as: triple }),
    flag('--name <node>', 'the prop node\'s name (default the prop file\'s name)'),
  ],
  check: (options) => {
    if (options.args.length !== 2) throw new Error('give the character and the prop');
    if (!options.socket || !options.out) throw new Error('needs --socket and --out');
    return options;
  },
};

const options = readCommand(RIG_ATTACH);
const [characterFile, propFile] = options.args;
try {
  const character = modelOf(openGlb(characterFile));
  const done = attach(character, modelOf(openGlb(propFile)), { socket: options.socket, offset: options.offset, turn: options.turn, name: options.name ?? basename(propFile, extname(propFile)).toLowerCase() });
  character.generator = 'studio rig attach';
  writeModel(options.out, character);
  const { faults, facts } = checkRig(openGlb(options.out));
  for (const fault of faults) console.log(`${options.out}: ${fault}`);
  console.log(`rig attach: ${done.nodes.join(', ')} on ${done.socket}${done.created ? ' (socket made under its standard bone)' : ''}; ${facts.clips} clips; rig check: ${faults.length ? `${faults.length} faults` : 'ok'}`);
  process.exit(faults.length ? 1 : 0);
} catch (error) {
  console.error(`rig attach: ${error.message}`);
  process.exit(1);
}
