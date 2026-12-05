import { execFile } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { PROJECT, inProject, studioUrl } from '../../config.mjs';

export const MOVES = PROJECT.moves;
export const TOOLS = PROJECT.posingTools;
const NO_MOVES = 'the project config names no posing { moves: <folder> }';
export const run = promisify(execFile);

export function folderOf(name) {
  if (!/^[a-z0-9][a-z0-9-]*$/.test(name ?? '')) throw new Error(`a move's name is lower-case letters, digits and dashes: "${name}"`);
  if (!MOVES) throw new Error(NO_MOVES);
  const folder = join(MOVES, name);
  if (!existsSync(join(folder, 'move.json'))) throw new Error(`no move "${name}": make ${inProject(PROJECT, folder)}/move.json`);
  return folder;
}

export const readJson = (file, otherwise) => (existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : otherwise);
const writeJson = (file, value) => writeFileSync(file, `${JSON.stringify(value, null, 1)}\n`);

export function moves() {
  if (!MOVES || !existsSync(MOVES)) return [];
  return readdirSync(MOVES, { withFileTypes: true }).filter((entry) => entry.isDirectory() && existsSync(join(MOVES, entry.name, 'move.json'))).map((entry) => describe(entry.name));
}

export function describe(name) {
  const folder = folderOf(name);
  const takes = existsSync(join(folder, 'takes')) ? readdirSync(join(folder, 'takes')).filter((file) => file.endsWith('.mp4')).sort() : [];
  const lifted = existsSync(join(folder, 'lifts')) ? readdirSync(join(folder, 'lifts')).filter((file) => file.endsWith('.glb')).map((file) => Number(file.slice(0, -4))) : [];
  return { name, move: readJson(join(folder, 'move.json')), takes, marks: readJson(join(folder, 'marks.json'), null), lifted };
}

export async function save({ move: name, take, marks }) {
  const folder = folderOf(name);
  const move = readJson(join(folder, 'move.json'));
  const ordered = [...marks].sort((a, b) => a.at - b.at);
  writeJson(join(folder, 'marks.json'), { take, marks: ordered });
  const posed = ordered.filter((mark) => existsSync(join(folder, 'lifts', `${mark.n}.glb`)));
  const written = ['marks.json'];
  if (!posed.length) return { written, note: 'no mark is lifted yet: only the marks are saved' };
  writeJson(join(folder, 'poses.json'), { poses: posed.map((mark) => ({ from: `lifts/${mark.n}.glb`, root: [mark.root?.[0] ?? 0, null, mark.root?.[1] ?? 0], ...(Object.keys(mark.fix ?? {}).length ? { fix: mark.fix } : {}) })) });
  if (!TOOLS || !existsSync(join(TOOLS, 'kimodo', 'poses.mjs'))) throw new Error(`poses.json written; poses.glb needs the motion tools folder's kimodo/poses.mjs (posing { tools } in the project config), not on this machine`);
  await run('node', [join(TOOLS, 'kimodo', 'poses.mjs'), join(folder, 'poses.json'), `--out=${join(folder, 'poses.glb')}`], { cwd: PROJECT.root, maxBuffer: 64 * 1024 * 1024 });
  written.push('poses.json', 'poses.glb');
  const start = ordered[0].at;
  const pose = (mark) => `poses.glb@${posed.indexOf(mark) + 1}`;
  const keys = ordered.map((mark, i) => {
    const edge = i === 0 || i === ordered.length - 1;
    const from = edge && move.anchor ? move.anchor : posed.includes(mark) ? pose(mark) : null;
    return from && { t: Number((mark.at - start).toFixed(3)), from };
  }).filter(Boolean);
  const track = {
    name,
    fps: 60,
    duration: Number((ordered.at(-1).at - start).toFixed(3)),
    path: ordered.map((mark) => [Number((mark.at - start).toFixed(3)), mark.root?.[0] ?? 0, mark.root?.[1] ?? 0]),
    keys,
    plants: {},
  };
  const trackFile = existsSync(join(folder, 'track.json')) ? 'track.from-page.json' : 'track.json';
  writeJson(join(folder, trackFile), track);
  written.push(trackFile);
  const moveFolder = inProject(PROJECT, folder);
  return { written, build: `node ${inProject(PROJECT, join(TOOLS, 'program', 'pose-track.mjs'))} ${moveFolder}/${trackFile} --out=${moveFolder}/${name}.glb`, bench: `/${studioUrl(PROJECT)}labs/motion-bench/?key=${moveFolder}/${name}.glb` };
}
