import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { contentFolder } from '../pbr/run.mjs';

export async function soundFolders() {
  const sound = await contentFolder('sound');
  const candidates = join(sound, 'candidates');
  return { sound, candidates, sources: join(sound, 'sources'), index: join(candidates, 'index.json'), manifest: join(sound, 'manifest.json'), log: join(sound, 'log.json') };
}

export const readJson = (file, empty) => (existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : empty);

export function writeJson(file, value) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
}

export const sorted = (object) => Object.fromEntries(Object.entries(object).sort(([a], [b]) => a.localeCompare(b)));

export function readData(folders, file) {
  const path = join(folders.sound, file);
  if (!existsSync(path)) throw new Error(`no ${path}: the format is in the Studio's tools/README.md, section Audio`);
  return JSON.parse(readFileSync(path, 'utf8'));
}

export function rowOf(code) {
  return code.slice(0, code.lastIndexOf('.'));
}

export function nextCode(index, row) {
  const taken = [...(index[row] ?? []), ...(index.archive?.[row] ?? [])].map((entry) => Number(entry.code.split('.').pop()));
  return `${row}.${Math.max(0, ...taken) + 1}`;
}

export function entryOf(index, code) {
  const entry = (index[rowOf(code)] ?? []).find((each) => each.code === code);
  if (!entry) throw new Error(`no candidate ${code} in the index`);
  return entry;
}

export function logSpending(folders, entry) {
  const log = readJson(folders.log, []);
  log.push({ at: new Date().toISOString(), ...entry });
  writeJson(folders.log, log);
}

function run(args) {
  const done = spawnSync('ffmpeg', ['-hide_banner', ...args], { encoding: 'utf8', maxBuffer: 1 << 26 });
  if (done.error) throw new Error(done.error.code === 'ENOENT' ? 'needs ffmpeg on the PATH (https://ffmpeg.org)' : done.error.message);
  return done;
}

export function ffmpeg(args) {
  const done = run(['-y', '-loglevel', 'error', ...args]);
  if (done.status !== 0) throw new Error(`ffmpeg failed: ${done.stderr.trim().split('\n').pop()}`);
}

export function probe(file) {
  const { stderr } = run(['-i', file]);
  const time = stderr.match(/Duration: (\d+):(\d+):([\d.]+)/);
  const rate = stderr.match(/Audio:.*?(\d+) Hz/);
  if (!time || !rate) throw new Error(`ffmpeg reads no sound in ${file}`);
  return { rate: Number(rate[1]), duration: Number((Number(time[1]) * 3600 + Number(time[2]) * 60 + Number(time[3])).toFixed(2)) };
}

export function encode(wav, file) {
  mkdirSync(dirname(file), { recursive: true });
  ffmpeg(['-i', wav, '-c:a', 'libopus', '-b:a', '128k', file]);
}
