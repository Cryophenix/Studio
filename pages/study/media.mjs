import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export const NO_FFMPEG = 'ffmpeg is not on this machine: install it (it reads the takes) and try again';
export const STRIP_HEIGHT = 54;
export const STRIP_COLUMNS = 30;
export const STRIP_ROWS = 40;
export const STRIP_MOST = STRIP_COLUMNS * STRIP_ROWS;
export const PEAKS_PER_SECOND = 100;
export const SOUND_RATE = 8000;
const KNOWN_RATES = [24000 / 1001, 24, 25, 30000 / 1001, 30, 48, 50, 60000 / 1001, 60, 90, 100, 120, 144, 240];
const RATE_CLOSE = 0.02;
const BIG = 1024 * 1024 * 1024;

let found = null;
export function hasFfmpeg() {
  if (found === null) found = spawnSync('ffmpeg', ['-version'], { stdio: 'ignore' }).status === 0;
  return found;
}

export function needFfmpeg() {
  if (!hasFfmpeg()) throw new Error(NO_FFMPEG);
}

function rateOf(text) {
  const rate = Number(text);
  return KNOWN_RATES.find((known) => Math.abs(known - rate) < RATE_CLOSE) ?? rate;
}

export function factsOf(file) {
  needFfmpeg();
  const said = spawnSync('ffmpeg', ['-hide_banner', '-i', file], { encoding: 'utf8' }).stderr;
  const video = /Stream #[^\n]*Video:[^\n]*/.exec(said)?.[0];
  if (!video) throw new Error(`no picture in ${file}`);
  const size = /\b(\d{2,5})x(\d{2,5})\b/.exec(video);
  const fps = /([\d.]+) fps/.exec(video) ?? /([\d.]+) tbr/.exec(video);
  const length = /Duration: (\d+):(\d+):([\d.]+)/.exec(said);
  const rate = fps ? rateOf(fps[1]) : 30;
  const seconds = length ? Number(length[1]) * 3600 + Number(length[2]) * 60 + Number(length[3]) : 0;
  return {
    width: Number(size?.[1] ?? 0),
    height: Number(size?.[2] ?? 0),
    fps: Number(rate.toFixed(4)),
    frames: Math.round(seconds * rate),
    seconds: Number(seconds.toFixed(3)),
    sound: /Stream #[^\n]*Audio:/.test(said),
  };
}

export function streamFrames(file, { width, height, format = 'gray', from = null, onFrame }) {
  needFfmpeg();
  const channels = format === 'gray' ? 1 : 4;
  const size = width * height * channels;
  const args = ['-hide_banner', '-loglevel', 'error', ...(from ? ['-ss', String(from)] : []), '-i', file, '-map', '0:v:0', '-vf', `scale=${width}:${height}:flags=area,format=${format}`, '-fps_mode', 'passthrough', '-f', 'rawvideo', '-'];
  return new Promise((done, fail) => {
    const child = spawn('ffmpeg', args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let held = Buffer.alloc(0), count = 0, stopped = false, said = '';
    child.stdout.on('data', (chunk) => {
      if (stopped) return;
      held = held.length ? Buffer.concat([held, chunk]) : chunk;
      while (held.length >= size) {
        const frame = held.subarray(0, size);
        held = held.subarray(size);
        if (onFrame(frame, count++) === false) {
          stopped = true;
          child.kill();
          return;
        }
      }
    });
    child.stderr.on('data', (chunk) => (said += chunk));
    child.on('error', fail);
    child.on('close', (code) => (code === 0 || stopped ? done(count) : fail(new Error(`ffmpeg could not read ${file}: ${said.trim().split('\n').pop()}`))));
  });
}

export function soundOf(file, rate = SOUND_RATE) {
  needFfmpeg();
  const run = spawnSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-i', file, '-map', '0:a:0', '-ac', '1', '-ar', String(rate), '-f', 's16le', '-'], { maxBuffer: BIG });
  if (run.status !== 0) return null;
  const bytes = run.stdout;
  return new Int16Array(bytes.buffer, bytes.byteOffset, Math.floor(bytes.length / 2));
}

export function peaksOf(samples, rate = SOUND_RATE) {
  const step = rate / PEAKS_PER_SECOND;
  const peaks = [];
  for (let start = 0; start < samples.length; start += step) {
    let most = 0;
    for (let i = Math.floor(start); i < Math.min(samples.length, Math.floor(start + step)); i++) most = Math.max(most, Math.abs(samples[i]));
    peaks.push(Math.round((most / 32768) * 255));
  }
  return peaks;
}

const fresh = (made, source) => existsSync(made) && statSync(made).mtimeMs >= statSync(source).mtimeMs;

export function stripOf(file, facts) {
  const width = Math.max(2, Math.round((STRIP_HEIGHT * facts.width) / Math.max(1, facts.height) / 2) * 2);
  const every = Math.max(1, Math.ceil(facts.frames / STRIP_MOST));
  const count = Math.max(1, Math.ceil(facts.frames / every));
  const columns = Math.min(STRIP_COLUMNS, count);
  return { width, height: STRIP_HEIGHT, every, columns, rows: Math.ceil(count / columns), count, picture: 'strip.jpg' };
}

export function makeMedia(file, folder, facts) {
  needFfmpeg();
  mkdirSync(folder, { recursive: true });
  const about = join(folder, 'media.json');
  if (fresh(about, file)) return JSON.parse(readFileSync(about, 'utf8'));
  const strip = stripOf(file, facts);
  const picture = join(folder, strip.picture);
  rmSync(picture, { force: true });
  const filter = `select='not(mod(n\\,${strip.every}))',scale=${strip.width}:${strip.height}:flags=area,tile=${strip.columns}x${strip.rows}`;
  const made = spawnSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-i', file, '-map', '0:v:0', '-vf', filter, '-fps_mode', 'vfr', '-frames:v', '1', '-q:v', '4', picture], { encoding: 'utf8' });
  if (made.status !== 0) throw new Error(`ffmpeg could not make the filmstrip: ${made.stderr.trim().split('\n').pop()}`);
  const posterAt = (facts.seconds / 3).toFixed(3);
  spawnSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-ss', posterAt, '-i', file, '-map', '0:v:0', '-frames:v', '1', '-vf', 'scale=480:-2', '-q:v', '4', join(folder, 'poster.jpg')]);
  const samples = facts.sound ? soundOf(file) : null;
  const media = { strip, poster: 'poster.jpg', peaks: samples ? peaksOf(samples) : null, peaksPerSecond: PEAKS_PER_SECOND };
  writeFileSync(about, `${JSON.stringify(media)}\n`);
  return media;
}
