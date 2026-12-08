import { existsSync, readdirSync, statSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { openGlb } from '../../pipeline/export/glb.mjs';
import { checkRig } from '../../pipeline/rig/check.js';
import { fitOf, intakeCommand } from '../../pipeline/rig/fit.js';
import { distances } from '../../pipeline/motion/clips.js';
import { measureFile } from '../../pipeline/motion/marks/marks.js';
import { countsOf, hasSkeleton } from './counts.js';

const partsBeside = (file) => {
  const stem = basename(file).replace(/\.glb$/i, '');
  return readdirSync(dirname(file)).filter((name) => name.startsWith(`${stem}.`) && name.toLowerCase().endsWith('.glb') && name !== basename(file)).map((name) => join(dirname(file), name));
};

export function modelReport(file, { shown = file, studio } = {}) {
  if (!existsSync(file)) throw new Error(`no file ${shown}`);
  const glb = openGlb(file);
  const report = { file: shown, format: 'studio-models/1', counts: countsOf(glb, statSync(file).size), rigged: hasSkeleton(glb.json), ok: true, faults: [], facts: null, fit: null, intake: null, clips: [], distance: null, parts: partsBeside(file).map((part) => basename(part)) };
  if (!report.rigged) return report;
  const { faults, facts } = checkRig(glb);
  Object.assign(report, { ok: !faults.length, faults, facts });
  if (faults.length) {
    report.fit = fitOf(glb.json);
    report.intake = intakeCommand(shown, report.fit, { clips: facts.clips > 0, studio });
    return report;
  }
  if (!facts.clips) return report;
  report.clips = measureFile(file);
  report.distance = distances([file]);
  return report;
}
