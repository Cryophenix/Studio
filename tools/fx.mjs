import { FEATURES, NOTE_PROBLEMS, PROFILES, PROFILE_FILES, PROJECT_SOURCE } from '../engine/render/features.js';
import { profileProblems } from '../engine/render/switches.js';
import { flag, readCommand } from './cli.mjs';

const FX = {
  name: 'fx',
  usage: `usage: studio fx list [--json]
  every feature, effect and profile the pages and tools know, the Studio's and the project's (effects, features, profiles in studio.config.mjs), each with its file; then any problem of their notes`,
  flags: [flag('--json', 'as JSON')],
  check: (options) => {
    if (options.args[0] !== 'list' || options.args.length > 1) throw new Error('takes list');
    return options;
  },
};

const options = readCommand(FX);
const whose = (source) => (source === PROJECT_SOURCE ? 'project' : 'studio');
const rows = (list) => list.map((f) => ({ id: f.id, family: f.family, group: f.group, whose: whose(f.source), file: f.file, label: f.label, ...(f.override && { override: true }), ...(f.swap && { swaps: Object.keys(f.swap) }), ...(f.slots.length && { slots: f.slots }) }));
const listed = {
  features: rows(FEATURES.filter((f) => !f.effect)),
  effects: rows(FEATURES.filter((f) => f.effect)),
  profiles: Object.entries(PROFILES).map(([name, profile]) => ({ name, whose: PROFILE_FILES[name].startsWith('engine/render/profiles/') ? 'studio' : 'project', file: PROFILE_FILES[name], label: profile.label ?? name, ...(profile.override && { override: true }) })),
  problems: [...NOTE_PROBLEMS, ...profileProblems()],
};

if (options.json) console.log(JSON.stringify(listed, null, 1));
else {
  const line = (row) => `  ${(row.id ?? row.name).padEnd(22)} ${row.whose.padEnd(8)}${row.family ? ` ${row.family.padEnd(9)}` : ''} ${row.file}${row.override ? ' (overrides the Studio\'s)' : ''}${row.swaps ? ` (swaps ${row.swaps.join(', ')})` : ''}${row.slots ? ` (on slots ${row.slots.join(', ')})` : ''}`;
  for (const [title, list] of [['features', listed.features], ['effects', listed.effects], ['profiles', listed.profiles]]) console.log(`${title} (${list.length}):\n${list.map(line).join('\n')}`);
  if (listed.problems.length) console.log(`problems (${listed.problems.length}):\n${listed.problems.map((problem) => `  ${problem}`).join('\n')}`);
}
process.exitCode = listed.problems.length ? 1 : 0;
