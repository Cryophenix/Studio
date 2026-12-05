import { resolve } from 'node:path';
import { audit, readSequence } from '../pipeline/motion/audit.js';
import { flag, readCommand } from './cli.mjs';

const MOTION_AUDIT = {
  name: 'motion audit',
  usage: `usage: node tools/motionAudit.mjs <sequence.json | graph.json --case <name>> [--json]
  plays a sequence of clips on a character through the blends between them (studio-sequence/1, defined in pipeline/motion/audit.js) and prints, at each clip change, how fast the hands, feet, hips and sockets move and how hard they are pushed; exit 1 when a change snaps or passes the sequence's limits`,
  flags: [flag('--json', 'prints the changes as JSON'), flag('--case <name>', 'the case of a studio-graph/1 file played as the sequence', { key: 'caseName' })],
  check: (options) => {
    if (options.args.length !== 1) throw new Error('give one sequence file');
    return { ...options, file: resolve(options.args[0]) };
  },
};

const options = readCommand(MOTION_AUDIT);
let sequence, result;
try {
  sequence = readSequence(options.file, { caseName: options.caseName });
  result = audit(sequence);
} catch (error) {
  console.error(`motion audit: ${error.message}`);
  process.exit(1);
}
if (options.json) {
  console.log(JSON.stringify(result, null, 2));
  process.exit(result.failed ? 1 : 0);
}

const { limits } = sequence;
const limitWords = [limits.speed !== undefined ? `${limits.speed} m/s faster` : null, limits.g !== undefined ? `${limits.g} g harder` : null].filter(Boolean).join(', ');
console.log(`${options.args[0]}: ${sequence.steps.length} clips on ${sequence.character.file}, ${sequence.kind} blends, ${sequence.end.toFixed(2)} s; a change fails when a point snaps${limitWords ? ` or moves ${limitWords.replace(', ', ' or ')} than in the clips alone` : ''}`);
console.log('before: the top speed in the 0.1 s before the change (m/s); speed: the top speed from the change to 0.1 s after its blend; push: the largest change of speed in that time, in g (9.81 m/s gained or lost in a second); alone: the same in the two clips played without the change; snap: a jump between two instants 1/480 s apart');
const width = Math.max(5, ...sequence.points.map((point) => point.name.length));
const number = (value) => value.toFixed(1).padStart(7);
for (const change of result.changes) {
  const how = change.cut ? 'cut, not judged' : change.blend ? `blend ${change.blend.toFixed(2)} s` : 'hard cut';
  const entering = change.entering ? ` (from ${change.entering.toFixed(2)} s)` : '';
  console.log(`\n${change.at.toFixed(2)} s  ${change.from} -> ${change.to}${entering}, ${how}: ${change.faults.length ? `FAIL: ${change.faults.join('; ')}` : 'pass'}`);
  console.log(`  ${'point'.padEnd(width)}   before    speed    alone     push    alone   snap`);
  for (const row of change.rows) console.log(`  ${row.point.padEnd(width)} ${[row.speedBefore, row.speed, row.speedAlone, row.g, row.gAlone].map(number).join('  ')}   ${row.snap ? `${row.snap.toFixed(2)} m` : '-'}`);
}
console.log(`\nmotion audit: ${result.failed ? `${result.failed} of ${result.changes.length} changes fail` : `ok, ${result.changes.length} changes`}`);
process.exit(result.failed ? 1 : 0);
