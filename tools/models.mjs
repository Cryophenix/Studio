import { relative, resolve } from 'node:path';
import { PROJECT, inProject } from '../config.mjs';
import { planProblems, readPlan, setPlanStatus } from '../pages/models/plan.mjs';
import { SHOWN_STATUSES, STATUSES } from '../pages/models/statuses.js';
import { flag, readCommand } from './cli.mjs';

const MODELS = {
  name: 'models',
  usage: `usage: studio models list                          the planned models by kind and status
       studio models status <id> ${STATUSES.join('|')}  [--file <glb>]  moves one; submitted and ready need a file
       studio models check                         exit 1 when the plan names a missing file or picture, or a status it does not know`,
  flags: [flag('--file <glb>', 'with status: the model made for it, a path from the project root')],
  notes: 'the plan is the file models.plan names in studio.config.mjs; the Models page shows it, and its Accept and Refuse write the same status',
};

function list(plan) {
  for (const kind of plan.kinds) {
    const ready = kind.items.filter((item) => item.status === 'ready').length;
    console.log(`${kind.title}: ${ready} of ${kind.items.length} ready`);
    for (const status of SHOWN_STATUSES) {
      for (const item of kind.items.filter((one) => one.status === status)) console.log(`  ${status.padEnd(9)}  ${item.id.padEnd(22)}  ${[item.title, item.note, item.group, item.file].filter(Boolean).join(' · ')}`);
    }
  }
}

function run({ args: [verb, id, status], file }) {
  const plan = readPlan(PROJECT);
  if (!plan) throw new Error('no plan: models.plan in studio.config.mjs names its file');
  if (verb === 'list') return list(plan);
  if (verb === 'status') {
    const item = setPlanStatus(PROJECT, { id, status, file: file && inProject(PROJECT, resolve(file)) });
    return console.log(`${item.id}: ${item.status}${item.file ? `, ${item.file}` : ''}`);
  }
  if (verb === 'check') {
    const problems = planProblems(PROJECT);
    if (problems.length) throw new Error(`${relative(PROJECT.root, PROJECT.plan)}\n  ${problems.join('\n  ')}`);
    return console.log(`models: ${plan.kinds.map((kind) => `${kind.items.length} ${kind.title.toLowerCase()}`).join(', ')}, no problem`);
  }
  throw new Error('list, status or check');
}

try {
  run(readCommand(MODELS));
} catch (error) {
  console.error(`models: ${error.message}`);
  process.exit(1);
}
