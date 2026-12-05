import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { PROJECT, inProject, studioCommand } from '../config.mjs';
import { labReport } from '../labs/model-lab/report.mjs';
import { HUMANOID_REQUIRED } from '../pipeline/rig/fit.js';
import { flag, readCommand } from './cli.mjs';

const RIG_REPORT = {
  name: 'rig report',
  usage: `usage: node tools/rigReport.mjs <file.glb>... [--json] [--save]
  what the model lab page shows of a file: rig check, and for a file on the Studio skeleton each clip's marks and the distance table; for a file off it, which family map fits and the rig intake command`,
  flags: [
    flag('--json', 'prints the report as JSON, as the page reads it'),
    flag('--save', 'writes each report to <out>/model-lab/<file>.json, where the page reads it without the dev server'),
  ],
  check: (options) => {
    if (!options.args.length) throw new Error('takes at least one .glb');
    return options;
  },
};

export const savedReport = (paths, shown) => join(paths.out, 'model-lab', `${shown}.json`);

const moment =(mark) => (mark ? `${mark.at.toFixed(2)}` : '-');

function printed(report) {
  const { facts } = report;
  const lines = [report.ok ? `${report.file}: on the Studio skeleton (${facts.height} m, ${facts.bones} body bones, ${facts.extras.length} extra, ${facts.sockets.length} sockets${facts.sockets.length ? `: ${facts.sockets.join(', ')}` : ''}, ${facts.helpers.length} helper nodes, ${facts.clips} clips)` : `${report.file}: not on the Studio skeleton`];
  for (const fault of report.faults.slice(0, 8)) lines.push(`  fault: ${fault}`);
  if (report.faults.length > 8) lines.push(`  and ${report.faults.length - 8} more faults`);
  if (report.fit) {
    lines.push(`  family: ${report.fit.chosen ? `${report.fit.chosen} (found by its names${report.fit.clean ? ', every bone decided' : ''})` : `none found by its names; closest ${report.fit.closest}`}`);
    for (const one of report.fit.families) lines.push(`    ${one.family.padEnd(10)} ${one.detected && one.generator ? 'found' : 'not found'}  body ${String(one.body).padStart(2)}  required ${one.required}/20  folded ${one.folded}  extra ${one.extra}  sockets ${one.sockets}  refused ${one.refused}  faults ${one.faults}`);
    lines.push(report.intake ? `  convert: ${report.intake}` : `  no family map finds ${HUMANOID_REQUIRED} of the 20 required bones: not a humanoid rig, nothing to convert`);
  }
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
    const report = labReport(resolve(file), { shown, studio: studioCommand('').trim() });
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
