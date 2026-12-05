import { PROJECT, inProject } from '../config.mjs';
import { labsOf, listLabs, newLab } from '../labs/lab/scaffold.mjs';
import { flag, readCommand } from './cli.mjs';

const LAB = {
  name: 'lab',
  usage: `usage: node tools/lab.mjs new <name> [--topic "<words>"]
       node tools/lab.mjs list [--json]
  new: an isolated look lab in <content>/labs/<name>/: the brief, the effects contract, an example effect, its page's address (contract in labs/lab/contract.md)
  list: every lab, its effects and kept parameter sets`,
  flags: [flag('--topic <words>', 'new: what the lab is for, written into the brief ("frost and snow on stone")'), flag('--json', 'list: as JSON')],
  check: (options) => {
    const [what, name] = options.args;
    if (!['new', 'list'].includes(what)) throw new Error('takes new or list');
    if (what === 'new' && !name) throw new Error('give the lab a name');
    return { ...options, what, name };
  },
};

const options = readCommand(LAB);
if (options.what === 'new') {
  const folder = newLab(PROJECT, options.name, { topic: options.topic });
  console.log(`made ${inProject(PROJECT, folder)}: BRIEF.md, CONTRACT.md, effects/example-tint, sets/, reference/; the page: /studio/labs/lab/?lab=${options.name}`);
} else {
  const labs = listLabs(PROJECT);
  if (options.json) console.log(JSON.stringify(labs.map(({ folder, ...lab }) => ({ ...lab, folder: inProject(PROJECT, folder) })), null, 1));
  else if (!labs.length) console.log(`no lab in ${inProject(PROJECT, labsOf(PROJECT))}: studio lab new <name>`);
  else for (const lab of labs) {
    console.log(`${lab.name}${lab.notes ? ' (handed back: NOTES.md)' : ''}: ${lab.brief}`);
    for (const effect of lab.effects) console.log(`  ${effect.id.padEnd(22)} ${effect.family.padEnd(8)} ${effect.label}${lab.sets.find((set) => set.effect === effect.id) ? `; kept: ${lab.sets.find((set) => set.effect === effect.id).names.join(', ')}` : ''}`);
  }
}
