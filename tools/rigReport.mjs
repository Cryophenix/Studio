import { closeSync, globSync, mkdirSync, openSync, readSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { PROJECT, inProject, studioCommand } from '../config.mjs';
import { countRows, hasSkeleton, kindWords, textureRows } from '../pages/models/counts.js';
import { faultGroups } from '../pages/models/faults.js';
import { modelReport } from '../pages/models/report.mjs';
import { HUMANOID_REQUIRED } from '../pipeline/rig/fit.js';
import { flag, readCommand } from './cli.mjs';

const RIG_REPORT = {
  name: 'rig report',
  usage: `usage: node tools/rigReport.mjs <file.glb>... [--json] [--save] [--clip <name>]
       node tools/rigReport.mjs --list [<folder>...]
  what the Models page shows of a file: its counts (triangles, vertices, draws, materials, textures with their sizes, the box in metres, the file's size), and for a file with a skeleton the rig check (its faults grouped by kind), each clip's marks and the distance table, or for a file off the Studio skeleton which family map fits and the rig intake command`,
  flags: [
    flag('--json', 'prints the report as JSON, as the page reads it'),
    flag('--save', 'writes each report to <out>/models/<file>.json, where the page reads it without the dev server'),
    flag('--clip <name>', "one clip as the page's time bar shows it: each mark in seconds and frames, the plants and holds, and its distance to and from every other clip"),
    flag('--list', "the page's list instead: every .glb under the content folder (or the folders given), by folder, rigged first, with how many clips"),
  ],
  check: (options) => {
    if (!options.args.length && !options.list) throw new Error('takes at least one .glb');
    return options;
  },
};

const MAGIC = 0x46546c67;
const HEAD = 20;
const NAMES_SHOWN = 12;
const savedReport = (paths, shown) => join(paths.out, 'models', `${shown}.json`);
const moment = (mark) => (mark ? `${mark.at.toFixed(2)}` : '-');
const timeOf = (mark) => `${mark.at.toFixed(3)} s (frame ${mark.frame})`;
const named = (items) => `${items.slice(0, NAMES_SHOWN).join(', ')}${items.length > NAMES_SHOWN ? ` and ${items.length - NAMES_SHOWN} more` : ''}`;

function rigLines(report) {
  const { facts } = report;
  if (!report.rigged) return [`${report.file}: no skeleton`];
  const lines = [report.ok ? `${report.file}: on the Studio skeleton (${facts.height} m, ${facts.bones} body bones, ${facts.extras.length} extra, ${facts.sockets.length} sockets${facts.sockets.length ? `: ${facts.sockets.join(', ')}` : ''}, ${facts.helpers.length} helper nodes, ${facts.clips} clips)` : `${report.file}: not on the Studio skeleton, ${report.faults.length} fault${report.faults.length === 1 ? '' : 's'}`];
  for (const group of faultGroups(report.faults)) lines.push(`  fault: ${group.head}${group.items.length ? `: ${named(group.items)}` : ''}`);
  if (report.fit) {
    lines.push(`  family: ${report.fit.chosen ? `${report.fit.chosen} (found by its names${report.fit.clean ? ', every bone decided' : ''})` : `none found by its names; closest ${report.fit.closest}`}`);
    for (const one of report.fit.families) lines.push(`    ${one.family.padEnd(10)} ${one.detected && one.generator ? 'found' : 'not found'}  body ${String(one.body).padStart(2)}  required ${one.required}/20  folded ${one.folded}  extra ${one.extra}  sockets ${one.sockets}  refused ${one.refused}  faults ${one.faults}`);
    lines.push(report.intake ? `  convert: ${report.intake}` : `  no family map finds ${HUMANOID_REQUIRED} of the 20 required bones: not a humanoid rig, nothing to convert`);
  }
  return lines;
}

function clipLines(report, name) {
  const marks = report.clips.find((one) => one.clip === name);
  if (!marks) return [`  no clip ${name} measured${report.clips.length ? `; its clips: ${report.clips.map((one) => one.clip).join(', ')}` : ''}`];
  const lines = [`  clip ${name}: ${marks.seconds.toFixed(3)} s, ${marks.frames} frames at ${marks.fps} fps, ${marks.loop ? 'loops' : 'once'}`];
  for (const strike of marks.strikes) {
    lines.push(`    blow ${strike.limb}${strike.main ? ' (main)' : ''}`);
    for (const key of ['anticipation', 'wind_up_top', 'strike', 'contact', 'chain']) if (strike[key]) lines.push(`      ${key.replace(/_/g, ' ').padEnd(12)} ${timeOf(strike[key])}`);
    if (strike.recovery?.to) lines.push(`      ${'recovered'.padEnd(12)} ${timeOf(strike.recovery.to)}`);
  }
  for (const plant of marks.plants) lines.push(`    ${`${plant.foot} foot`.padEnd(11)} planted ${timeOf(plant.start)} to ${timeOf(plant.end)}`);
  for (const plant of marks.hand_plants ?? []) lines.push(`    ${`${plant.hand} hand`.padEnd(11)} planted ${timeOf(plant.start)} to ${timeOf(plant.end)}`);
  for (const [start, seconds] of marks.holds) lines.push(`    ${'hold'.padEnd(11)} ${start.toFixed(3)} s for ${seconds.toFixed(3)} s`);
  const table = report.distance;
  if (table?.rows.includes(name)) {
    const gap = (from, to) => String(Math.round(table.gaps[table.rows.indexOf(from)][table.columns.indexOf(to)] * 100)).padStart(3);
    lines.push('    last pose to first pose, in hundredths of a leg (5 or less joins without a blend):');
    for (const other of table.columns) if (other !== name) lines.push(`      ${other.padEnd(24)} this then it ${gap(name, other)}   it then this ${gap(other, name)}`);
  }
  return lines;
}

function printed(report, clip) {
  const lines = rigLines(report);
  lines.push(`  ${countRows(report.counts).map(([name, value]) => `${name} ${value}`).join('  ')}`);
  for (const [uses, size, name] of textureRows(report.counts)) lines.push(`    texture ${size}  ${uses}  (${name})`);
  if (clip) lines.push(...clipLines(report, clip));
  else for (const marks of report.clips) {
    const main = marks.strikes.find((strike) => strike.main);
    lines.push(`  ${marks.clip.padEnd(24)} ${marks.seconds.toFixed(2)} s  ${marks.loop ? 'loops' : 'once '}  blows ${marks.strikes.length}${main ? ` (${main.limb} contact ${moment(main.contact)} chain ${moment(main.chain)})` : ''}  plants ${marks.plants.length}  holds ${marks.holds.length}`);
  }
  if (report.parts.length) lines.push(`  parts beside it: ${report.parts.join(', ')}`);
  return lines.join('\n');
}

function kindOf(file) {
  const handle = openSync(file, 'r');
  try {
    const head = Buffer.alloc(HEAD);
    if (readSync(handle, head, 0, HEAD, 0) < HEAD || head.readUInt32LE(0) !== MAGIC) return null;
    const text = Buffer.alloc(head.readUInt32LE(12));
    readSync(handle, text, 0, text.length, HEAD);
    const json = JSON.parse(text.toString('utf8'));
    return { rigged: hasSkeleton(json), clips: json.animations?.length ?? 0 };
  } finally {
    closeSync(handle);
  }
}

function listing(folders) {
  const lines = [];
  for (const folder of folders) {
    for (const [inside, names] of Map.groupBy(globSync('**/*.glb', { cwd: folder }).sort(), (file) => dirname(file))) {
      const kinds = names.map((name) => [name.split('/').pop(), kindOf(join(folder, name))]);
      lines.push(`${inProject(PROJECT, join(folder, inside))}/  ${names.length} files, ${kinds.filter(([, kind]) => kind?.rigged).length} rigged`);
      kinds.sort(([a, one], [b, other]) => Number(Boolean(other?.rigged)) - Number(Boolean(one?.rigged)) || a.localeCompare(b));
      for (const [name, kind] of kinds) lines.push(`  ${name.padEnd(40)} ${kind ? kindWords(kind) || 'static' : 'not a binary glTF'}`);
    }
  }
  return lines.join('\n');
}

const options = readCommand(RIG_REPORT);
if (options.list) {
  console.log(listing(options.args.length ? options.args.map((folder) => resolve(folder)) : [PROJECT.content]));
  process.exit(0);
}
let failed = false;
const reports = options.args.map((file) => {
  const shown = inProject(PROJECT, resolve(file));
  try {
    const report = modelReport(resolve(file), { shown, studio: studioCommand('').trim() });
    if (options.save) {
      const out = savedReport(PROJECT, shown);
      mkdirSync(dirname(out), { recursive: true });
      writeFileSync(out, `${JSON.stringify(report)}\n`);
    }
    failed ||= !report.ok;
    return report;
  } catch (error) {
    failed = true;
    return { file: shown, error: error.message };
  }
});
console.log(options.json ? JSON.stringify(reports, null, 1) : reports.map((report) => (report.error ? `${report.file}: ${report.error}` : printed(report, options.clip))).join('\n'));
process.exit(failed ? 1 : 0);
