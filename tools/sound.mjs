import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { flag, readCommand } from './cli.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const SOUND = join(ROOT, 'design', 'sound');
const CUES = join(SOUND, 'cues.json');
const LOG = join(SOUND, 'log.json');
const API = 'https://api.elevenlabs.io/v1';
const KEY_NAMES = ['ELEVENLABS_API_KEY', 'ELEVENLAB_API_KEY'];
const CREDITS_PER_SECOND = 40;

const SOUND_TOOL = {
  name: 'sound',
  usage: `usage: pnpm sound -- [<id>...] [flags]
  makes the cues of design/sound/cues.json that have no file yet (or only those named) through ElevenLabs, into design/sound/<id>.mp3,
  and logs prompt, seconds and credits in design/sound/log.json`,
  flags: [
    flag('--list', 'prints every cue, its seconds and whether its file exists, and makes nothing'),
    flag('--again', 'remakes the named cues even when their file exists'),
    flag('--credits', 'prints the credits left on the account and makes nothing'),
    flag('--budget <credits>', 'refuses to start when the cues to make would cost more than this', { default: '600', as: Number }),
  ],
  notes: 'reads ELEVENLABS_API_KEY (or ELEVENLAB_API_KEY) from the .env at the root; a cue is { id, prompt, seconds, influence? }',
  check: (options) => {
    if (options.again && !options.args.length) throw new Error('--again takes the ids to remake');
    return options;
  },
};

function apiKey() {
  const env = join(ROOT, '.env');
  const lines = existsSync(env) ? readFileSync(env, 'utf8').split(/\r?\n/) : [];
  const line = lines.find((text) => KEY_NAMES.includes(text.split('=')[0].trim()));
  if (!line) throw new Error(`${KEY_NAMES[0]} is missing from the .env at the root`);
  return line.slice(line.indexOf('=') + 1).trim().replace(/^"|"$/g, '');
}

async function creditsLeft() {
  const response = await fetch(`${API}/user/subscription`, { headers: { 'xi-api-key': apiKey() } });
  if (response.status === 401) return null;
  if (!response.ok) throw new Error(`ElevenLabs answered ${response.status}: ${(await response.text()).slice(0, 300)}`);
  const { character_count: used, character_limit: limit } = await response.json();
  return { used, limit, left: limit - used };
}

async function make(cue) {
  const response = await fetch(`${API}/sound-generation?output_format=mp3_44100_128`, {
    method: 'POST',
    headers: { 'xi-api-key': apiKey(), 'Content-Type': 'application/json' },
    body: JSON.stringify({ text: cue.prompt, duration_seconds: cue.seconds, prompt_influence: cue.influence ?? 0.5 }),
  });
  if (!response.ok) return { said: `HTTP ${response.status}: ${(await response.text()).slice(0, 300)}` };
  return { bytes: Buffer.from(await response.arrayBuffer()) };
}

const fileOf = (cue) => join(SOUND, `${cue.id}.mp3`);
const costOf = (cue) => Math.ceil(cue.seconds * CREDITS_PER_SECOND);

const readLog = () => (existsSync(LOG) ? JSON.parse(readFileSync(LOG, 'utf8')) : []);
const spentInLog = () => readLog().reduce((sum, entry) => sum + (entry.spent ?? 0), 0);

const options = readCommand(SOUND_TOOL);
if (options.credits) {
  const credits = await creditsLeft();
  console.log(credits ? `credits: ${credits.left} left (${credits.used} used of ${credits.limit})` : `this key may not read the account: ${spentInLog()} credits spent by this tool so far, by its own count`);
  process.exit(0);
}
const cues = JSON.parse(readFileSync(CUES, 'utf8'));
const unknown = options.args.filter((id) => !cues.some((cue) => cue.id === id));
if (unknown.length) throw new Error(`no cue named ${unknown.join(', ')} in ${relative(ROOT, CUES)}`);
if (options.list) {
  for (const cue of cues) console.log(`${existsSync(fileOf(cue)) ? 'made  ' : 'wanted'}  ${cue.id.padEnd(24)} ${String(cue.seconds).padStart(4)} s  ${costOf(cue)} credits`);
  console.log(`${cues.length} cues, ${cues.filter((cue) => !existsSync(fileOf(cue))).reduce((sum, cue) => sum + costOf(cue), 0)} credits still to spend`);
  process.exit(0);
}
const wanted = cues.filter((cue) => (options.args.length ? options.args.includes(cue.id) : true) && (options.again || !existsSync(fileOf(cue))));
const estimate = wanted.reduce((sum, cue) => sum + costOf(cue), 0);
if (estimate > options.budget) throw new Error(`${wanted.length} cues would cost about ${estimate} credits, over the budget of ${options.budget}: name fewer cues or raise --budget`);
const before = wanted.length ? await creditsLeft() : null;
const log = readLog();
const made = [];
mkdirSync(SOUND, { recursive: true });
let failed = 0;
for (const cue of wanted) {
  const { bytes, said } = await make(cue);
  if (bytes) {
    writeFileSync(fileOf(cue), bytes);
    made.push(cue);
  } else failed += 1;
  log.push({ at: new Date().toISOString(), id: cue.id, prompt: cue.prompt, seconds: cue.seconds, file: bytes ? relative(ROOT, fileOf(cue)) : null, said: said ?? '' });
  console.log(bytes ? `wrote ${relative(ROOT, fileOf(cue))} (${bytes.length} bytes)` : `failed ${cue.id}: ${said}`);
}
if (wanted.length) {
  const after = before && await creditsLeft();
  const spent = after ? before.left - after.left : made.reduce((sum, cue) => sum + costOf(cue), 0);
  log.push({ at: new Date().toISOString(), spent, counted: after ? 'by the account' : 'by seconds', cues: made.map((cue) => cue.id) });
  writeFileSync(LOG, JSON.stringify(log, null, 1) + '\n');
  console.log(`spent ${spent} credits (${after ? `${after.left} left` : 'counted by seconds'}), ${spentInLog()} by this tool so far`);
} else console.log('nothing to make');
process.exit(failed ? 1 : 0);
