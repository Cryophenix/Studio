import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { PROJECT, inProject, studioCommand } from '../config.mjs';
import { countRows, textureRows } from '../pages/models/counts.js';
import { modelReport } from '../pages/models/report.mjs';
import { HUMANOID_REQUIRED } from '../pipeline/rig/fit.js';
import { flag, readCommand } from './cli.mjs';

const RIG_REPORT = {
  name: 'rig report',
  usage: `usage: node tools/rigReport.mjs <file.glb>... [--json] [--save]
  what the Models page shows of a file: its counts (triangles, vertices, draws, materials, textures with their sizes, the box in metres, the file's size), and for a file with a skeleton the rig check, each clip's marks and the distance table, or for a file off the Studio skeleton which family map fits and the rig intake command`,
  flags: [
    flag('--json', 'prints the report as JSON, as the page reads it'),
    flag('--save', 'writes each report to <out>/models/<file>.json, where the page reads it without the dev server'),
  ],
  check: (options) => {
    if (!options.args.length) throw new Error('takes at least one .glb');
    return options;
  },
};

const savedReport = (paths, shown) => join(paths.out, 'models', `${shown}.json`);

const moment =(mark) => (mark ? `${mark.at.toFixed(2)}` : '-');

function rigLines(report) {
  const { facts } = report;
  if (!report.rigged) return [`${report.file}: no skeleton`];
  const lines = [report.ok ? `${report.file}: on the Studio skeleton (${facts.height} m, ${facts.bones} body bones, ${facts.extras.length} extra, ${facts.sockets.length} sockets${facts.sockets.length ? `: ${facts.sockets.join(', ')}` : ''}, ${facts.helpers.length} helper nodes, ${facts.clips} clips)` : `${report.file}: not on the Studio skeleton`];
  for (const fault of report.faults.slice(0, 8)) lines.push(`  fault: ${fault}`);
  if (report.faults.length > 8) lines.push(`  and ${report.faults.length - 8} more faults`);
  if (report.fit) {
    lines.push(`  family: ${report.fit.chosen ? `${report.fit.chosen} (found by its names${report.fit.clean ? ', every bone decided' : ''})` : `none found by its names; closest ${report.fit.closest}`}`);
    for (const one of report.fit.families) lines.push(`    ${one.family.padEnd(10)} ${one.detected && one.generator ? 'found' : 'not found'}  body ${String(one.body).padStart(2)}  required ${one.required}/20  folded ${one.folded}  extra ${one.extra}  sockets ${one.sockets}  refused ${one.refused}  faults ${one.faults}`);
    lines.push(report.intake ? `  convert: ${report.intake}` : `  no family map finds ${HUMANOID_REQUIRED} of the 20 required bones: not a humanoid rig, nothing to convert`);
  }
  return lines;
}

function printed(report) {
  const lines = rigLines(report);
  lines.push(`  ${countRows(report.counts).map(([name, value]) => `${name} ${value}`).join('  ')}`);
  for (const [uses, size, name] of textureRows(report.counts)) lines.push(`    texture ${size}  ${uses}  (${name})`);
  for (const marks of report.clips) {
    const main = marks.strikes.find((strike) => strike.main);
    lines.push(`  ${marks.clip.padEnd(24)} ${marks.seconds.toFixed(2)} s  ${marks.loop ? 'loops' : 'once '}  blows ${marks.strikes.length}${main ? ` (${main.limb} contact ${moment(main.contact)} chain ${moment(main.chain)})` : ''}  plants ${marks.plants.length}  holds ${marks.holds.length}`);
  }
  if (report.parts.length) lines.push(`  parts beside it: ${report.parts.join(', ')}`);
  return lines.join('\n');
}

const options = readCommand(RIG_REPORT);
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
console.log(options.json ? JSON.stringify(reports, null, 1) : reports.map((report) => (report.error ? `${report.file}: ${report.error}` : printed(report))).join('\n'));
process.exit(failed ? 1 : 0);
