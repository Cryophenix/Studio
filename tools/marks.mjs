import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { marksText, measureFile } from '../pipeline/motion/marks/marks.js';
import { flag, readCommand } from './cli.mjs';

const MARKS = {
  name: 'marks',
  usage: `usage: node tools/marks.mjs <clips.glb> [flags]
  measures every clip of a glb on the Studio skeleton and writes <clip>.marks.json beside the glb (studio-marks/1, written by pipeline/motion/marks/marks.js)`,
  flags: [
    flag('--clip <name>', 'measures only this clip'),
    flag('--out <folder>', 'writes the marks files there instead', { as: resolve }),
    flag('--json', 'prints the marks as one JSON list and writes nothing'),
  ],
  check: (options) => {
    if (options.args.length !== 1) throw new Error('give one glb');
    return { ...options, file: resolve(options.args[0]) };
  },
};

const fileOf = (clip) => `${clip.replace(/[^A-Za-z0-9._-]+/g, '-')}.marks.json`;

function summary(marks) {
  const strike = marks.strikes.find((each) => each.main);
  const parts = [
    `${marks.clip}: ${marks.frames} frames`,
    strike ? `contact ${strike.contact.at} s (${strike.limb})` : 'no blow',
    `${marks.plants.length} plants`,
    marks.travel.in_place ? 'in place' : `travels ${marks.travel.distance} m`,
    marks.loop ? 'loops' : 'does not loop',
    marks.twos ? 'on twos' : null,
    marks.holds.length ? `${marks.holds.length} holds` : null,
  ];
  return parts.filter(Boolean).join(', ');
}

const options = readCommand(MARKS);
try {
  const all = measureFile(options.file, options.clip);
  if (options.json) {
    console.log(marksText(all));
  } else {
    const folder = options.out ?? dirname(options.file);
    mkdirSync(folder, { recursive: true });
    for (const marks of all) {
      writeFileSync(join(folder, fileOf(marks.clip)), `${marksText(marks)}\n`);
      console.log(summary(marks));
    }
  }
} catch (error) {
  console.error(`marks: ${error.message}`);
  process.exit(1);
}
