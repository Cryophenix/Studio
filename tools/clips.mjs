import { resolve } from 'node:path';
import { cut, distances, listOf, merge } from '../pipeline/motion/clips.js';
import { LIMITS } from '../pipeline/motion/marks/measure.js';
import { teardown } from '../pipeline/motion/teardown.js';
import { flag, listOf as wordsOf, readCommand } from './cli.mjs';

const SUBVERBS = ['list', 'merge', 'distance', 'teardown', 'cut'];
const USAGE = `usage: node tools/clips.mjs <${SUBVERBS.join('|')}> ... (each takes --help)`;

const filesNeeded = (options) => {
  if (!options.args.length) throw new Error('give at least one glb');
  return { ...options, files: options.args.map((file) => resolve(file)) };
};

const COMMANDS = {
  cut: {
    name: 'clips cut',
    usage: `usage: node tools/clips.mjs cut <clips.glb> --clip <name> --name <new clip> --out <file.glb> [--from <s>] [--to <s>] [--speed <k>]
  a window of one clip, played at a speed, added as a new clip to a copy of the file, resampled on the skeleton's rate; then rig check`,
    flags: [
      flag('--clip <name>', 'the clip to cut from'),
      flag('--name <new clip>', 'the new clip\'s name'),
      flag('--out <file.glb>', 'where the file with the new clip is written', { as: resolve }),
      flag('--from <s>', 'where the window starts (default 0)', { as: Number }),
      flag('--to <s>', 'where it ends (default the clip\'s end)', { as: Number }),
      flag('--speed <k>', 'how fast the window plays (default 1; 0.5 is twice as long)', { as: Number }),
    ],
    check: (options) => {
      if (options.args.length !== 1) throw new Error('give one glb');
      if (!options.clip || !options.name || !options.out) throw new Error('needs --clip, --name and --out');
      return { ...options, file: resolve(options.args[0]) };
    },
  },
  list: {
    name: 'clips list',
    usage: `usage: node tools/clips.mjs list <clips.glb>... [--json]
  every clip of the files on the Studio skeleton, one line each, from its marks (pipeline/motion/marks/marks.js)`,
    flags: [flag('--json', 'prints the rows as JSON')],
    check: filesNeeded,
  },
  distance: {
    name: 'clips distance',
    usage: `usage: node tools/clips.mjs distance <clips.glb>... [--from <clips>] [--to <clips>] [--json]
  how far the last pose of each clip is from the first pose of each other clip, played on the first file's character: which clip can follow which without a pop`,
    flags: [
      flag('--from <clips>', 'only these clips as rows, by name, comma separated', { as: wordsOf }),
      flag('--to <clips>', 'only these clips as columns, by name, comma separated', { as: wordsOf }),
      flag('--json', 'prints the table as JSON'),
    ],
    check: filesNeeded,
  },
  merge: {
    name: 'clips merge',
    usage: `usage: node tools/clips.mjs merge <clips.glb>... --on <character.glb> --out <file.glb> [--clip <name>]...
  the character with its own clips and the clips of the files, matched by bone name, then rig check on the result`,
    flags: [
      flag('--on <character.glb>', 'the character on the Studio skeleton that receives the clips', { as: resolve }),
      flag('--out <file.glb>', 'where the character and all its clips are written', { as: resolve }),
      flag('--clip <name>', 'takes only this clip from the files; repeat for more', { many: true }),
    ],
    check: (options) => {
      if (!options.on || !options.out) throw new Error('needs --on and --out');
      return filesNeeded(options);
    },
  },
  teardown: {
    name: 'clips teardown',
    usage: `usage: node tools/clips.mjs teardown <clips.glb> --clip <name> [--ready <clip>] [--ready-in <clips.glb>] [--json]
  the timing figures of one clip, blow by blow, built on its marks: how long each phase lasts, how the speed builds and stops, where the hips and the weight are, how far the body travels`,
    flags: [
      flag('--clip <name>', 'the clip to take apart'),
      flag('--ready <clip>', 'the ready or idle clip the move starts from and returns to'),
      flag('--ready-in <clips.glb>', 'the file holding the ready clip, when it is not the same file', { as: resolve }),
      flag('--json', 'prints the figures as JSON'),
    ],
    check: (options) => {
      if (options.args.length !== 1) throw new Error('give one glb');
      if (!options.clip) throw new Error('needs --clip');
      return { ...options, file: resolve(options.args[0]) };
    },
  },
};

const yesNo = (value) => (value ? 'yes' : 'no');

function table(header, rows) {
  const widths = header.map((title, c) => Math.max(title.length, ...rows.map((row) => String(row[c]).length)));
  const line = (cells) => cells.map((cell, c) => (c < 2 ? String(cell).padEnd(widths[c]) : String(cell).padStart(widths[c]))).join('  ').trimEnd();
  return [line(header), ...rows.map(line)].join('\n');
}

function printList(rows) {
  console.log('travel: metres the hips end from their start over the floor (0 in place); loop gap: how far apart the best pair of frames to loop on are, in leg lengths; blow: the main blow\'s limb and contact time');
  console.log(table(
    ['file', 'clip', 'seconds', 'frames', 'travel m', 'turn deg', 'loops', 'loop gap', 'blows', 'blow', 'plants', 'holds', 'twos'],
    rows.map((row) => [row.file, row.clip, row.seconds.toFixed(2), row.frames, row.travel.toFixed(2), row.turn, yesNo(row.loop), row.loopGap.toFixed(2), row.blows, row.contact ? `${row.contact.limb} ${row.contact.at.toFixed(2)} s` : '-', row.plants, row.holds, yesNo(row.twos)]),
  ));
}

function printDistances({ on, rows, columns, gaps }) {
  const limit = Math.round(LIMITS.loopGap * 100);
  console.log(`on ${on}: how far the last pose of the row clip is from the first pose of the column clip, in hundredths of a leg length (the joint that moves most, the hips put on each other and turned the same way); ${limit} or less joins without a blend, as a loop does (marks); more needs a blend, which motion audit checks`);
  const short = columns.map((name, c) => `${c + 1}`);
  console.log(table(['end of', '#', ...short], rows.map((name, r) => [name, `${columns.indexOf(name) + 1 || ''}`, ...gaps[r].map((gap) => {
    const value = Math.round(gap * 100);
    return value <= limit ? `${value}*` : `${value}`;
  })])));
  console.log(`columns, start of: ${columns.map((name, c) => `${c + 1} ${name}`).join(', ')}; * joins without a blend`);
}

function printTeardown(figures) {
  const { travel } = figures;
  console.log(`${figures.clip}: ${figures.seconds.toFixed(2)} s, ${figures.frames} frames at 30 a second`);
  console.log(`  hips: standing ${figures.standing_hips_m} m; from ${figures.hips.lowest} to ${figures.hips.highest} % of standing over the clip`);
  console.log(`  travel: ends ${travel.distance} m from its start (${travel.forward} m forward, ${travel.left} m left), ${travel.farthest} m at the farthest, turns ${travel.turn_deg} degrees`);
  console.log(`  keys: ${figures.twos ? 'on twos' : 'every frame moves'}; ${figures.holds.length ? `holds ${figures.holds.map(([at, seconds]) => `${seconds} s at ${at} s`).join(', ')}` : 'no hold'}; ${figures.loop ? 'loops' : 'does not loop'}`);
  if (figures.ready) {
    const { ready } = figures;
    console.log(`  ready (${ready.clip}): starts ${Math.round(ready.start_gap * 100)} hundredths of a leg from its nearest pose; back in it at ${ready.back.at.toFixed(2)} s (frame ${ready.back.frame}, ${Math.round(ready.back.gap * 100)} hundredths of a leg away)`);
  }
  for (const socket of figures.sockets) console.log(`  ${socket.socket} (${socket.timed_on === 'tip' ? 'its tip' : 'the node'}, against the hips): fastest ${socket.top_m_s} m/s at ${socket.at} s; peaks ${socket.peaks.map((peak) => `${peak.m_s} m/s at ${peak.at} s`).join(', ') || 'none'}`);
  if (!figures.blows.length) {
    const { fastest } = figures;
    console.log(`  no blow in the marks: the fastest end is ${fastest.limb} at ${fastest.m_s} m/s (${fastest.at} s), under the ${figures.slowest_stroke_m_s} m/s a stroke must reach for this body`);
    return;
  }
  figures.blows.forEach((blow, k) => {
    const { phases, speed, hips, twist_deg: twist, travel_m: moved, weight } = blow;
    const turn = blow.fastest_turn_frames_from_contact;
    console.log(`\nblow ${k + 1} of ${figures.blows.length}${blow.main ? ' (main)' : ''}: ${blow.limb}, contact at ${blow.contact.at.toFixed(2)} s (frame ${blow.contact.frame})`);
    console.log(table(['  phase', 'from frame', 'frames', 'seconds'], Object.entries(phases).map(([name, phase]) => [`  ${name.replace('_', ' ')}`, phase.from, phase.frames, phase.seconds.toFixed(2)])));
    console.log(`  speed: top ${speed.top_m_s} m/s; halfway through the strike ${Math.round(speed.at_half_strike * 100)} % of it (low: it speeds up into contact); the frame after contact ${Math.round(speed.frame_after_contact * 100)} % (low: it stops dead, high: it passes through); slowest at the top of the wind-up ${Math.round(speed.slowest_at_top * 100)} % (0: it stops there)`);
    console.log(`  hips, in % of standing: highest before contact ${hips.highest_before}, at contact ${hips.at_contact}, lowest after ${hips.lowest_after} (${hips.lowest_frames_after_contact} frames after contact)`);
    console.log(`  twist, shoulders against hips seen from above (degrees): ${twist.wind_up} at the widest of the wind-up, ${twist.contact} at contact, ${twist.chain} at the chain; fastest turn of the hips ${turn.hips} and of the chest ${turn.chest} frames from contact`);
    console.log(`  hips travel over the floor (m): ${moved.wind_up} in the wind-up, ${moved.strike} in the strike, ${moved.follow} in the follow`);
    console.log(`  weight: ${weight.wind_up_top.on} at the top of the wind-up, ${weight.contact.on} at contact`);
    console.log(`  hit-stop: ${blow.hit_stop_frames ? `${blow.hit_stop_frames} frames held at contact` : 'none baked'}${blow.next_contact_frames ? `; next contact ${blow.next_contact_frames} frames later` : ''}`);
    if (blow.note) console.log(`  note: ${blow.note}`);
  });
}

const [subverb, ...rest] = process.argv.slice(2);
if (!SUBVERBS.includes(subverb)) {
  console.log(USAGE);
  process.exit(['--help', '-h', undefined].includes(subverb) ? 0 : 1);
}
const options = readCommand(COMMANDS[subverb], rest);
try {
  if (subverb === 'list') {
    const rows = listOf(options.files);
    if (options.json) console.log(JSON.stringify(rows, null, 2));
    else printList(rows);
  } else if (subverb === 'distance') {
    const found = distances(options.files, options);
    if (options.json) console.log(JSON.stringify(found, null, 2));
    else printDistances(found);
  } else if (subverb === 'cut') {
    const { faults, seconds, frames } = cut(options.file, options);
    for (const fault of faults) console.log(fault);
    if (faults.length) process.exit(1);
    console.log(`clips cut: ${options.name}, ${seconds.toFixed(3)} s in ${frames} frames, from ${options.clip} ${options.from ?? 0} to ${options.to ?? 'its end'} s at speed ${options.speed ?? 1}, into ${options.out}; rig check: ok`);
  } else if (subverb === 'teardown') {
    const ready = options.ready ? { clip: options.ready, file: options.readyIn ?? options.file } : null;
    const figures = teardown(options.file, options.clip, ready);
    if (options.json) console.log(JSON.stringify(figures, null, 2));
    else printTeardown(figures);
  } else {
    const { faults, added = [], total } = await merge(options.on, options.files, { only: options.clip, out: options.out });
    for (const each of added) console.log(`${each.clip} from ${each.file}${each.missing ? `: ${each.missing} channels on bones the character lacks, left out` : ''}`);
    for (const fault of faults) console.log(fault);
    if (faults.length) process.exit(1);
    console.log(`clips merge: ok, ${added.length} clips added, ${total} in ${options.out}; rig check: ok`);
  }
} catch (error) {
  console.error(`clips ${subverb}: ${error.message}`);
  process.exit(1);
}
