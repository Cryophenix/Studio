import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { STUDIO } from '../config.mjs';

const HERE = join(STUDIO, 'lab');
const CONTRACT_HEADING = '## The effects contract';
const EXAMPLE = 'example-tint';
export const LAB_NAME = /^[a-z0-9][a-z0-9-]*$/;

export const labsOf = (paths) => join(paths.content, 'labs');

export function contractText() {
  const text = readFileSync(join(HERE, 'README.md'), 'utf8');
  const start = text.indexOf(CONTRACT_HEADING);
  const end = text.indexOf('\n## ', start + CONTRACT_HEADING.length);
  return `# The effects contract\n${text.slice(start + CONTRACT_HEADING.length, end < 0 ? undefined : end).trimEnd()}\n`;
}

export function newLab(paths, name, { topic = 'the look named in the folder name' } = {}) {
  if (!LAB_NAME.test(name)) throw new Error(`a lab's name is lower-case letters, digits and dashes: "${name}"`);
  const folder = join(labsOf(paths), name);
  if (existsSync(folder)) throw new Error(`the lab ${name} is already there`);
  for (const part of ['effects', 'sets', 'reference']) mkdirSync(join(folder, part), { recursive: true });
  const brief = readFileSync(join(HERE, 'brief.md'), 'utf8').replaceAll('{{name}}', name).replaceAll('{{topic}}', topic);
  writeFileSync(join(folder, 'BRIEF.md'), brief);
  writeFileSync(join(folder, 'CONTRACT.md'), contractText());
  writeFileSync(join(folder, 'README.md'), `# Lab ${name}\n\nThe page: \`/studio/lab/?lab=${name}\` on the dev server. The brief: \`BRIEF.md\`; the contract: \`CONTRACT.md\`.\n`);
  for (const ending of ['.js', '.json']) copyFileSync(join(HERE, 'example', `${EXAMPLE}${ending}`), join(folder, 'effects', `${EXAMPLE}${ending}`));
  return folder;
}

const jsonIn = (file) => JSON.parse(readFileSync(file, 'utf8'));

export function listLabs(paths) {
  const labs = labsOf(paths);
  if (!existsSync(labs)) return [];
  return readdirSync(labs, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map(({ name }) => {
    const folder = join(labs, name);
    const effects = existsSync(join(folder, 'effects')) ? readdirSync(join(folder, 'effects')).filter((file) => file.endsWith('.json')).map((file) => jsonIn(join(folder, 'effects', file))) : [];
    const sets = existsSync(join(folder, 'sets')) ? readdirSync(join(folder, 'sets')).filter((file) => file.endsWith('.json')).map((file) => ({ effect: file.slice(0, -5), names: Object.keys(jsonIn(join(folder, 'sets', file))) })) : [];
    const brief = existsSync(join(folder, 'BRIEF.md')) ? readFileSync(join(folder, 'BRIEF.md'), 'utf8').split('\n').find((line) => line.trim() && !line.startsWith('#')) ?? '' : '';
    return { name, folder, effects: effects.map(({ id, family, label }) => ({ id, family, label })), sets, brief, notes: existsSync(join(folder, 'NOTES.md')) };
  });
}

export function keepSet(paths, { lab, effect, name, values }) {
  const file = join(effectsFolder(paths, lab, effect), '..', 'sets', `${effect}.json`);
  if (!LAB_NAME.test(name ?? '')) throw new Error(`a set's name is lower-case letters, digits and dashes: "${name}"`);
  const sets = existsSync(file) ? jsonIn(file) : {};
  sets[name] = values;
  mkdirSync(join(file, '..'), { recursive: true });
  writeFileSync(file, `${JSON.stringify(sets, null, 1)}\n`);
  return file;
}

export function makeDefault(paths, { lab, effect, values }) {
  const file = join(effectsFolder(paths, lab, effect), `${effect}.json`);
  const note = jsonIn(file);
  for (const [name, value] of Object.entries(values)) {
    if (!note.params?.[name]) throw new Error(`${effect} has no parameter ${name}`);
    note.params[name].value = value;
  }
  writeFileSync(file, `${JSON.stringify(note, null, 2)}\n`);
  return file;
}

function effectsFolder(paths, lab, effect) {
  if (!LAB_NAME.test(lab ?? '')) throw new Error(`no lab "${lab}"`);
  const folder = join(labsOf(paths), lab, 'effects');
  if (!existsSync(join(folder, `${effect}.json`))) throw new Error(`the lab ${lab} has no effect ${effect}`);
  return folder;
}
