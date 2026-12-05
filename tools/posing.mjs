import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { PROJECT, inProject, studioCommand } from '../config.mjs';
import { openGlb } from '../pipeline/export/glb.mjs';
import { checkRig } from '../pipeline/rig/check.js';
import { body } from '../pipeline/rig/contract.js';
import { MOVES, describe, folderOf, moves, readJson, save } from '../pages/posing/store.mjs';
import { flag, readCommand } from './cli.mjs';

const isNumber = (value) => typeof value === 'number' && Number.isFinite(value);

const SUBS = {
  list: {
    help: 'every move of the moves folder: its takes, marks, lifted poses and what was saved',
    command: { name: 'posing list', usage: 'usage: studio posing list [--json]', flags: [flag('--json', 'as JSON')] },
    job: list,
  },
  check: {
    help: "a move's marks against the Studio skeleton: bone names of every fix, turns, roots, takes, and each lifted pose through rig check",
    command: {
      name: 'posing check',
      usage: 'usage: studio posing check <move>... [--json]\n  exit 1 on a problem',
      flags: [flag('--json', 'as JSON')],
      check: (options) => {
        if (!options.args.length) throw new Error('give a move, or several');
        return options;
      },
    },
    job: check,
  },
  save: {
    help: "what the page's Save does, from marks.json: poses.json, poses.glb through the motion tools, the first track.json",
    command: {
      name: 'posing save',
      usage: "usage: studio posing save <move>\n  writes poses.json from the lifted marks, runs the motion tools folder's kimodo/poses.mjs into poses.glb, writes track.json\n  (track.from-page.json when one is there) and prints the command that builds the clip and its motion bench address",
      check: (options) => {
        if (options.args.length !== 1) throw new Error('give one move');
        return options;
      },
    },
    job: saveMove,
  },
  shot: {
    help: 'the look command that shoots a mark of a move as the page draws it (lifted pose and fixes over the frame)',
    command: {
      name: 'posing shot',
      usage: 'usage: studio posing shot <move> [--mark <k>] [--joint <Bone>]\n  prints the command; the page reads the move without the dev server',
      flags: [flag('--mark <k>', 'the k-th mark in time (default 1)', { as: Number }), flag('--joint <Bone>', 'shows that bone\'s rings')],
      check: (options) => {
        if (options.args.length !== 1) throw new Error('give one move');
        return options;
      },
    },
    job: shot,
  },
};

function list({ json }) {
  const found = moves().map((move) => ({ ...move, saved: ['poses.json', 'poses.glb', 'track.json'].filter((file) => existsSync(join(folderOf(move.name), file))) }));
  if (json) console.log(JSON.stringify(found, null, 1));
  else if (!found.length) console.log(MOVES ? `no move in ${inProject(PROJECT, MOVES)} (a move is a folder holding move.json)` : 'the project config names no posing { moves: <folder> }');
  else for (const move of found) console.log(`${move.name}  ${move.takes.length} takes, ${move.marks?.marks?.length ?? 0} marks, ${move.lifted.length} lifted${move.saved.length ? `, saved ${move.saved.join(', ')}` : ''}`);
  return 0;
}

function markProblems(folder, marks, takes) {
  const problems = [], seen = new Set();
  if (marks.take !== undefined && !takes.includes(marks.take)) problems.push(`marks.json: take ${marks.take} is not in takes/`);
  for (const [k, mark] of (marks.marks ?? []).entries()) {
    const where = `mark ${mark?.n ?? k + 1}`;
    if (!Number.isInteger(mark?.n) || mark.n < 1) problems.push(`${where}: n is a whole number from 1`);
    else if (seen.has(mark.n)) problems.push(`${where}: two marks are numbered ${mark.n}`);
    seen.add(mark?.n);
    if (!isNumber(mark?.at) || mark.at < 0) problems.push(`${where}: at is the seconds into the take`);
    if (mark?.root !== undefined && !(Array.isArray(mark.root) && mark.root.length === 2 && mark.root.every(isNumber))) problems.push(`${where}: root is [x, y] over the floor`);
    for (const [bone, turn] of Object.entries(mark?.fix ?? {})) {
      if (!body.has(bone)) problems.push(`${where}: fix names ${bone}, not a bone of the Studio skeleton`);
      if (!(Array.isArray(turn) && turn.length === 3 && turn.every(isNumber))) problems.push(`${where}: fix ${bone} is [x, y, z] degrees`);
    }
    const lift = join(folder, 'lifts', `${mark?.n}.glb`);
    if (existsSync(lift)) {
      try {
        problems.push(...checkRig(openGlb(lift)).faults.map((fault) => `${where}: lifts/${mark.n}.glb: ${fault}`));
      } catch (error) {
        problems.push(`${where}: lifts/${mark.n}.glb: ${error.message}`);
      }
    }
  }
  return problems;
}

function check({ args, json }) {
  const results = args.map((name) => {
    try {
      const move = describe(name), folder = folderOf(name);
      return { move: name, marks: move.marks?.marks?.length ?? 0, lifted: move.lifted.length, problems: move.marks ? markProblems(folder, move.marks, move.takes) : ['no marks.json yet'] };
    } catch (error) {
      return { move: name, marks: 0, lifted: 0, problems: [error.message] };
    }
  });
  if (json) console.log(JSON.stringify(results, null, 1));
  else for (const { move, marks, lifted, problems } of results) console.log([`${move}: ${problems.length ? `${problems.length} problems` : 'ok'} (${marks} marks, ${lifted} lifted)`, ...problems.map((problem) => `  ${problem}`)].join('\n'));
  return results.some((result) => result.problems.length) ? 1 : 0;
}

async function saveMove({ args: [name] }) {
  const folder = folderOf(name), marks = readJson(join(folder, 'marks.json'), null);
  if (!marks?.marks?.length) throw new Error(`${name} has no marks.json with marks: mark frames on the page first`);
  const answer = await save({ move: name, take: marks.take, marks: marks.marks });
  console.log(`${name}: wrote ${answer.written.join(', ')}${answer.note ? `; ${answer.note}` : ''}`);
  if (answer.build) console.log(`  build the clip: ${answer.build}\n  then look at it: ${answer.bench}`);
  return 0;
}

function shot({ args: [name], mark = 1, joint }) {
  folderOf(name);
  const hash = [`mark=${mark}`, ...(joint ? [`joint=${joint}`] : [])].join('&');
  console.log(`${studioCommand('look')} "page:pages/posing/?move=${name}#${hash}"`);
  return 0;
}

function usage() {
  const width = Math.max(...Object.keys(SUBS).map((sub) => sub.length));
  return ['usage: studio posing <sub-verb> [arguments]; studio posing <sub-verb> --help prints its flags', ...Object.entries(SUBS).map(([sub, { help }]) => `  ${sub.padEnd(width)}  ${help}`)].join('\n');
}

const [sub, ...rest] = process.argv.slice(2);
if (!sub || ['help', '--help', '-h'].includes(sub)) console.log(usage());
else if (!SUBS[sub]) {
  console.error(`posing: no sub-verb ${sub}\n${usage()}`);
  process.exitCode = 1;
} else {
  try {
    process.exitCode = await SUBS[sub].job(readCommand(SUBS[sub].command, rest));
  } catch (error) {
    console.error(`posing ${sub}: ${error.message}`);
    process.exitCode = 1;
  }
}
