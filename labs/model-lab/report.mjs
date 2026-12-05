import { existsSync, readdirSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { openGlb } from '../../pipeline/export/glb.mjs';
import { checkRig } from '../../pipeline/rig/check.js';
import { fitOf, intakeCommand } from '../../pipeline/rig/fit.js';
import { distances } from '../../pipeline/motion/clips.js';
import { measureFile } from '../../pipeline/motion/marks/marks.js';

const partsBeside = (file) => {
  const stem = basename(file).replace(/\.glb$/i, '');
  return readdirSync(dirname(file)).filter((name) => name.startsWith(`${stem}.`) && name.toLowerCase().endsWith('.glb') && name !== basename(file)).map((name) => join(dirname(file), name));
};

export function labReport(file, { shown = file, studio } = {}) {
  if (!existsSync(file)) throw new Error(`no file ${shown}`);
  const glb = openGlb(file);
  const { faults, facts } = checkRig(glb);
  const report = { file: shown, format: 'studio-model-lab/1', ok: !faults.length, faults, facts, fit: null, intake: null, clips: [], distance: null, parts: partsBeside(file).map((part) => basename(part)) };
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
