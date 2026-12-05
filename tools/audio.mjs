import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, renameSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, extname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PROJECT } from '../config.mjs';
import { flag, listOf, need, numberAs, readCommand } from './cli.mjs';
import { failing, runPython } from '../pipeline/intake/run.mjs';
import { elevenLabsCredits, elevenLabsEffect, elevenLabsSpeech, extensionOf, freesoundSearch, openRouterAudio, send, shown, streamedAudio } from '../pipeline/intake/services.mjs';
import { encode, entryOf, ffmpeg, logSpending, nextCode, probe, readData, readJson, rowOf, soundFolders, sorted, writeJson } from '../pipeline/intake/audio/store.mjs';

const SCRIPT = join(dirname(fileURLToPath(import.meta.url)), '..', 'pipeline', 'intake', 'audio', 'audio.py');
const MODULES = ['numpy', 'scipy'];
const ID = /^[a-z0-9][a-z0-9-]*$/;
const END_FADE = 0.08;
const END_PAD = 0.15;
const PLAYED = ['.ogg', '.mp3', '.wav'];
const CREDITS_PER_SECOND = 40;

const count = numberAs('takes a whole number above 0', (n) => Number.isInteger(n) && n > 0);
const decibels = numberAs('takes decibels');
const hertz = numberAs('takes Hz', (n) => n >= 0);
const pairOf = (text) => {
  const pair = listOf(text).map(Number);
  if (pair.length !== 2 || pair.some((n) => !Number.isFinite(n)) || pair[0] >= pair[1]) throw new Error('takes two seconds, the first smaller: a,b');
  return pair;
};
const tapsOf = (text) => listOf(text).map((tap) => {
  const [delay, gain] = tap.split(':').map(Number);
  if (!(delay > 0 && delay <= 5) || !(gain > 0 && gain <= 1)) throw new Error('takes taps as seconds:gain, the seconds above 0 up to 5, the gain above 0 up to 1, joined by commas');
  return [delay, gain];
});
const dryRunFlag =flag('--dry-run', 'prints each request that would be sent, its key left out, and sends nothing');
const idOf = (id) => need(id, (text) => ID.test(text), `${id}: an id is lower-case words joined by dashes`);
const ids = (options) => {
  options.args.forEach(idOf);
  return options;
};
const exactly = (n, words) => (options) => {
  if (options.args.length !== n) throw new Error(words);
  return options;
};

const shownPath = (file) => relative(PROJECT.root, file);

function scratch(work) {
  const folder = mkdtempSync(join(tmpdir(), 'studio-audio-'));
  try {
    return work(folder);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

function placeFiles(folders, id, made) {
  for (const file of readdirSync(folders.sound)) if (file.startsWith(`${id}-`) && /^\d+\.ogg$/.test(file.slice(id.length + 1)) && !made.includes(file)) unlinkSync(join(folders.sound, file));
}

function recordSound(folders, id, entry) {
  const manifest = readJson(folders.manifest, {});
  manifest[id] = entry;
  writeJson(folders.manifest, sorted(manifest));
  placeFiles(folders, id, entry.files);
}

async function search({ args, perQuery, perRow, dryRun }) {
  const folders = soundFolders();
  const queries = readData(folders, 'queries.json');
  const unknown = args.filter((row) => !queries[row]);
  if (unknown.length) throw new Error(`no row ${unknown.join(', ')} in queries.json`);
  const index = readJson(folders.index, {});
  for (const [row, spec] of Object.entries(queries)) {
    if (args.length && !args.includes(row)) continue;
    if (dryRun) {
      for (const query of spec.queries) console.log(shown(freesoundSearch(query, spec.duration)));
      console.log(`  then up to ${perRow} previews of the best rated into ${shownPath(join(folders.candidates, row))}/`);
      continue;
    }
    const known = new Set((index[row] ?? []).map((entry) => entry.freesoundId));
    const picked = [];
    for (const query of spec.queries) {
      const { results } = await (await send(freesoundSearch(query, spec.duration))).json();
      const best = results.map((result) => ({ ...result, weight: (result.avg_rating || 2.5) * Math.log10(10 + result.num_downloads), query })).sort((a, b) => b.weight - a.weight).slice(0, perQuery);
      for (const result of best) {
        if (known.has(result.id) || picked.length >= perRow) continue;
        known.add(result.id);
        picked.push(result);
      }
    }
    const entries = (index[row] ??= []);
    for (const result of picked) {
      const code = nextCode(index, row);
      const file = `${row}/${code}.ogg`;
      const response = await fetch(result.previews['preview-hq-ogg']);
      if (!response.ok) throw new Error(`${response.status} for the preview of ${result.url}`);
      mkdirSync(join(folders.candidates, row), { recursive: true });
      writeFileSync(join(folders.candidates, file), Buffer.from(await response.arrayBuffer()));
      entries.push({ code, file, freesoundId: result.id, name: result.name, author: result.username, license: result.license, duration: Number(result.duration.toFixed(2)), rating: result.avg_rating ? Number(result.avg_rating.toFixed(1)) : null, downloads: result.num_downloads, query: result.query, url: result.url });
      writeJson(folders.index, index);
    }
    console.log(`${row.padEnd(20)} ${picked.length} new candidates`);
  }
}

async function music({ args: [name], takes, dryRun }) {
  const folders = soundFolders();
  const briefs = readData(folders, 'music.json');
  const brief = briefs[name];
  if (!brief) throw new Error(`no brief ${name} in music.json; known: ${Object.keys(briefs).join(' ')}`);
  const request = openRouterAudio(brief.model, brief.prompt);
  if (dryRun) {
    for (let take = 0; take < takes; take++) console.log(shown(request));
    return;
  }
  const index = readJson(folders.index, {});
  const entries = (index.music ??= []);
  for (let take = 0; take < takes; take++) {
    const { audio, format, text, cost } = await streamedAudio(await send(request));
    const code = nextCode(index, 'music');
    const file = `music/${code}.${extensionOf(audio, format)}`;
    mkdirSync(join(folders.candidates, 'music'), { recursive: true });
    writeFileSync(join(folders.candidates, file), audio);
    entries.push({ code, file, name, duration: probe(join(folders.candidates, file)).duration, model: brief.model, prompt: brief.prompt, cost, notes: text.trim().slice(0, 300) });
    writeJson(folders.index, index);
    logSpending(folders, { tool: 'audio music', name, model: brief.model, file, cost });
    console.log(`${code}  ${(audio.length / 1024).toFixed(0)} KB  cost ${cost ?? '?'} $`);
  }
}

function softenEnd(file) {
  const raw = `${file}.raw${extname(file)}`;
  renameSync(file, raw);
  const fadeAt = (probe(raw).duration - END_FADE).toFixed(3);
  ffmpeg(['-i', raw, '-af', `afade=t=out:st=${fadeAt}:d=${END_FADE},apad=pad_dur=${END_PAD}`, '-b:a', '128k', file]);
  unlinkSync(raw);
}

async function voice({ args, dryRun }) {
  const folders = soundFolders();
  const spec = readData(folders, 'voice.json');
  const rows = args.length ? args : Object.keys(spec.lines);
  for (const row of rows) if (!spec.lines[row]) throw new Error(`no line ${row} in voice.json; known: ${Object.keys(spec.lines).join(' ')}`);
  const index = readJson(folders.index, {});
  let spent = 0;
  for (const row of rows) {
    const line = spec.lines[row];
    for (const take of line.takes) {
      for (let n = 0; n < (take.count ?? 1); n++) {
        const request = elevenLabsSpeech(spec.voice, take.text, take.stability);
        if (dryRun) {
          console.log(shown(request));
          continue;
        }
        const response = await send(request);
        const cost = Number(response.headers.get('character-cost') ?? 0);
        spent += cost;
        const code = nextCode(index, row);
        const file = `${row}/${code}.mp3`;
        mkdirSync(join(folders.candidates, row), { recursive: true });
        writeFileSync(join(folders.candidates, file), Buffer.from(await response.arrayBuffer()));
        softenEnd(join(folders.candidates, file));
        (index[row] ??= []).push({ code, file, name: take.name ?? take.text, use: line.use, text: take.text, stability: take.stability, voice: spec.voice.name ?? spec.voice.id, model: spec.voice.model, duration: probe(join(folders.candidates, file)).duration });
        writeJson(folders.index, index);
        console.log(`${code}  ${cost} credits  ${take.text}`);
      }
    }
  }
  if (!dryRun) {
    logSpending(folders, { tool: 'audio voice', rows, credits: spent });
    console.log(`spent ${spent} credits`);
  }
}

const cueFile = (folders, cue) => join(folders.sound, `${cue.id}.mp3`);
const cueCost = (cue) => Math.ceil(cue.seconds * CREDITS_PER_SECOND);
const spentOnCues = (folders) => readJson(folders.log, []).reduce((sum, entry) => sum + (entry.tool === 'audio effects' ? entry.credits ?? 0 : 0), 0);

async function creditsLeft() {
  const response = await send(elevenLabsCredits(), { failing: false });
  if (response.status === 401) return null;
  if (!response.ok) throw new Error(`ElevenLabs answered ${response.status}: ${(await response.text()).slice(0, 300)}`);
  const { character_count: used, character_limit: limit } = await response.json();
  return { used, limit, left: limit - used };
}

async function effects({ args, list, again, credits, budget, dryRun }) {
  const folders = soundFolders();
  if (credits) {
    if (dryRun) return console.log(shown(elevenLabsCredits()));
    const account = await creditsLeft();
    return console.log(account ? `credits: ${account.left} left (${account.used} used of ${account.limit})` : `this key may not read the account: ${spentOnCues(folders)} credits spent on cues so far, by this tool's own count`);
  }
  const cues = readData(folders, 'cues.json');
  const unknown = args.filter((id) => !cues.some((cue) => cue.id === id));
  if (unknown.length) throw new Error(`no cue ${unknown.join(', ')} in cues.json`);
  if (list) {
    for (const cue of cues) console.log(`${existsSync(cueFile(folders, cue)) ? 'made  ' : 'wanted'}  ${cue.id.padEnd(24)} ${String(cue.seconds).padStart(4)} s  ${cueCost(cue)} credits`);
    return console.log(`${cues.length} cues, ${cues.filter((cue) => !existsSync(cueFile(folders, cue))).reduce((sum, cue) => sum + cueCost(cue), 0)} credits still to spend`);
  }
  const wanted = cues.filter((cue) => (args.length ? args.includes(cue.id) : true) && (again || !existsSync(cueFile(folders, cue))));
  const estimate = wanted.reduce((sum, cue) => sum + cueCost(cue), 0);
  if (estimate > budget) throw new Error(`${wanted.length} cues would cost about ${estimate} credits, over the budget of ${budget}: name fewer cues or raise --budget`);
  if (!wanted.length) return console.log('nothing to make');
  if (dryRun) {
    for (const cue of wanted) console.log(`${shown(elevenLabsEffect(cue))}\n  into ${shownPath(cueFile(folders, cue))}`);
    return console.log(`${wanted.length} cues, about ${estimate} credits`);
  }
  const before = await creditsLeft();
  const made = [];
  for (const cue of wanted) {
    const response = await send(elevenLabsEffect(cue), { failing: false });
    if (!response.ok) {
      console.log(`failed ${cue.id}: ${response.status} ${(await response.text()).slice(0, 300)}`);
      continue;
    }
    const bytes = Buffer.from(await response.arrayBuffer());
    mkdirSync(folders.sound, { recursive: true });
    writeFileSync(cueFile(folders, cue), bytes);
    made.push(cue);
    console.log(`wrote ${shownPath(cueFile(folders, cue))} (${bytes.length} bytes)`);
  }
  const after = before && (await creditsLeft());
  const spent = after ? before.left - after.left : made.reduce((sum, cue) => sum + cueCost(cue), 0);
  logSpending(folders, { tool: 'audio effects', cues: made.map(({ id, prompt, seconds }) => ({ id, prompt, seconds })), credits: spent, counted: after ? 'by the account' : 'by seconds' });
  console.log(`spent ${spent} credits (${after ? `${after.left} left` : 'counted by seconds'}), ${spentOnCues(folders)} on cues so far`);
  if (made.length < wanted.length) process.exitCode = 1;
}

async function add({ args: [row, ...files], note }) {
  const folders = soundFolders();
  const index = readJson(folders.index, {});
  for (const source of files.map((file) => resolve(file))) {
    if (!existsSync(source)) throw new Error(`no file ${source}`);
    const code = nextCode(index, row);
    const file = `${row}/${code}${extname(source).toLowerCase()}`;
    mkdirSync(join(folders.candidates, row), { recursive: true });
    copyFileSync(source, join(folders.candidates, file));
    (index[row] ??= []).push({ code, file, name: basename(source), ...(note ? { note } : {}), duration: probe(join(folders.candidates, file)).duration });
    writeJson(folders.index, index);
    console.log(`${code}  ${basename(source)}`);
  }
}

function editChain(edit, rate, length) {
  const steps = [];
  if (edit.cut) steps.push(`aselect='not(between(t,${edit.cut[0]},${edit.cut[1]}))',asetpts=N/SR/TB`);
  if (edit.semitones) {
    const ratio = 2 ** (edit.semitones / 12);
    steps.push(`asetrate=${Math.round(rate * ratio)},aresample=${rate},atempo=${(1 / ratio).toFixed(5)}`);
  }
  if (edit.tempo) steps.push(`atempo=${edit.tempo}`);
  if (edit.fade) {
    const left = (length - (edit.cut ? edit.cut[1] - edit.cut[0] : 0)) / (edit.tempo ?? 1);
    steps.push(`afade=t=out:st=${(left - edit.fade).toFixed(3)}:d=${edit.fade},apad=pad_dur=${END_PAD}`);
  }
  return steps.join(',');
}

async function edit({ args: [code, name], cut, semitones, tempo, fade }) {
  const folders = soundFolders();
  const index = readJson(folders.index, {});
  const source = entryOf(index, code);
  const change = { ...(cut && { cut }), ...(semitones && { semitones }), ...(tempo && { tempo }), ...(fade && { fade }) };
  if (!Object.keys(change).length) throw new Error('give at least one of --cut, --semitones, --tempo, --fade');
  const row = rowOf(code);
  const from = join(folders.candidates, source.file);
  const { rate, duration } = probe(from);
  const made = nextCode(index, row);
  const file = `${row}/${made}.ogg`;
  ffmpeg(['-i', from, '-af', editChain(change, rate, duration), '-c:a', 'libopus', '-b:a', '128k', join(folders.candidates, file)]);
  index[row].push({ ...source, code: made, file, name: `${code} ${name}`, edit: change, from: code, duration: probe(join(folders.candidates, file)).duration });
  writeJson(folders.index, index);
  console.log(`${made}  ${index[row].at(-1).duration} s  ${code} ${name}`);
}

async function keep({ args }) {
  const folders = soundFolders();
  const index = readJson(folders.index, {});
  for (const code of args) entryOf(index, code);
  const archive = (index.archive ??= {});
  for (const row of [...new Set(args.map(rowOf))].sort()) {
    const kept = [];
    for (const entry of index[row]) {
      if (args.includes(entry.code)) {
        kept.push(entry);
        continue;
      }
      const target = join(folders.candidates, 'archive', entry.file);
      mkdirSync(dirname(target), { recursive: true });
      renameSync(join(folders.candidates, entry.file), target);
      (archive[row] ??= []).push({ ...entry, file: `archive/${entry.file}` });
    }
    index[row] = kept;
    console.log(`${row}: kept ${kept.map((entry) => entry.code).join(' ')}`);
  }
  writeJson(folders.index, index);
}

async function processRows({ args, loudness, highpass, lowpass, reverb, widen, echo, echoLowpass }) {
  const folders = soundFolders();
  const index = readJson(folders.index, {});
  for (const row of args) if (!index[row]?.length) throw new Error(`no candidates in row ${row}`);
  scratch((folder) => {
    for (const row of args) {
      const files = [];
      for (const [n, entry] of index[row].entries()) {
        const file = `${row}-${n + 1}.ogg`;
        const wav = join(folder, `${row}-${n + 1}.wav`);
        const { seconds } = runPython(SCRIPT, { job: 'process', file: join(folders.candidates, entry.file), out: wav, loudness, highpass, lowpass, reverb, widen, echo, echoLowpass }, MODULES);
        encode(wav, join(folders.sound, file));
        files.push(file);
        console.log(`${file}  ${seconds} s  from ${entry.code}`);
      }
      recordSound(folders, row, { files, made: 'process', from: index[row].map(credit) });
    }
  });
}

const credit = (entry) => ({ code: entry.code, ...(entry.url ? { url: entry.url, author: entry.author, license: entry.license } : {}), ...(entry.model ? { model: entry.model } : {}), ...(entry.note ? { note: entry.note } : {}) });

async function loop({ args: [code, id], start, end, context }) {
  const folders = soundFolders();
  const entry = entryOf(readJson(folders.index, {}), code);
  scratch((folder) => {
    const wav = join(folder, 'loop.wav');
    const found = runPython(SCRIPT, { job: 'loop', file: join(folders.candidates, entry.file), out: wav, start, end, context }, MODULES);
    const file = `${id}-1.ogg`;
    encode(wav, join(folders.sound, file));
    recordSound(folders, id, { files: [file], made: 'loop', loop: { start: found.start, end: found.end }, from: [credit(entry)] });
    console.log(`${file}: loops ${found.start} s -> ${found.end} s of ${found.duration} s (likeness cost ${found.cost}, waveform match ${found.match})`);
  });
}

function keptCredits(written = [], sampled) {
  const named = new Set(written.map((entry) => entry.file));
  return [...written, ...sampled.filter((file) => !named.has(file)).map((file) => ({ file }))];
}

async function synth({ args }) {
  const folders = soundFolders();
  const recipes = readData(folders, 'synth.json');
  const unknown = args.filter((id) => !recipes[id]);
  if (unknown.length) throw new Error(`no recipe ${unknown.join(', ')} in synth.json`);
  scratch((folder) => {
    for (const [id, recipe] of Object.entries(recipes)) {
      if (args.length && !args.includes(id)) continue;
      const made = runPython(SCRIPT, { job: 'synth', id, recipe, sources: folders.sources, out: folder }, MODULES);
      const files = made.map(({ wav }) => basename(wav).replace(/\.wav$/, '.ogg'));
      made.forEach(({ wav, seconds }, k) => {
        encode(wav, join(folders.sound, files[k]));
        console.log(`${files[k]}  ${seconds} s`);
      });
      const from = keptCredits(readJson(folders.manifest, {})[id]?.from, [...new Set(recipe.layers.flatMap((layer) => layer.file ?? []))].map((file) => `sources/${file}`));
      recordSound(folders, id, { files, made: 'synth', ...(from.length ? { from } : {}) });
    }
  });
}

async function check() {
  const folders = soundFolders();
  const manifest = readJson(folders.manifest, {});
  const cues = readJson(join(folders.sound, 'cues.json'), []).map((cue) => `${cue.id}.mp3`);
  const listed = new Set([...Object.values(manifest).flatMap((entry) => entry.files), ...cues]);
  const problems = [];
  for (const [id, entry] of Object.entries(manifest)) for (const file of entry.files) if (!existsSync(join(folders.sound, file))) problems.push(`${id}: ${file} is missing`);
  const present = existsSync(folders.sound) ? readdirSync(folders.sound).filter((file) => PLAYED.includes(extname(file).toLowerCase())) : [];
  for (const file of present) if (!listed.has(file)) problems.push(`${file}: in the sound folder but in no manifest entry or cue`);
  for (const problem of problems) console.log(`problem: ${problem}`);
  console.log(`${Object.keys(manifest).length} sounds in the manifest, ${problems.length ? `${problems.length} problems` : 'audio check: ok'}`);
  if (problems.length) process.exitCode = 1;
}

const SUBS = {
  search: {
    help: 'CC0 candidates from Freesound for the rows of queries.json (keyed: FREESOUND_API_KEY)',
    work: search,
    command: { name: 'audio search', usage: 'usage: studio audio search [<row>...] [flags]\n  downloads previews of the best rated CC0 results into <content>/sound/candidates/<row>/ and lists them in its index.json', flags: [flag('--per-query <n>', 'results kept per query', { default: '4', as: count }), flag('--per-row <n>', 'candidates added per row', { default: '8', as: count }), dryRunFlag] },
  },
  music: {
    help: 'music takes of a brief of music.json through OpenRouter (paid: OPENROUTER_API_KEY)',
    work: music,
    command: { name: 'audio music', usage: 'usage: studio audio music <brief> [flags]\n  writes each take into <content>/sound/candidates/music/ and its cost into <content>/sound/log.json', flags: [flag('--takes <n>', 'how many takes', { default: '1', as: count }), dryRunFlag], check: exactly(1, 'give the name of a brief in music.json') },
  },
  voice: {
    help: 'the takes of voice.json\'s lines through ElevenLabs (paid: ELEVENLABS_API_KEY)',
    work: voice,
    command: { name: 'audio voice', usage: 'usage: studio audio voice [<row>...] [flags]\n  writes each take into <content>/sound/candidates/<row>/, its last 80 ms faded, and the credits spent into <content>/sound/log.json', flags: [dryRunFlag] },
  },
  effects: {
    help: 'the cues of cues.json with no file yet made through ElevenLabs sound effects (paid: ELEVENLABS_API_KEY)',
    work: effects,
    command: {
      name: 'audio effects',
      usage: 'usage: studio audio effects [<id>...] [flags]\n  makes the cues of <content>/sound/cues.json that have no file yet (or only those named) into <content>/sound/<id>.mp3, and the credits spent into <content>/sound/log.json; a cue is { id, prompt, seconds, influence? }',
      flags: [
        flag('--list', 'prints every cue, its seconds and whether its file exists, and makes nothing'),
        flag('--again', 'remakes the named cues even when their file exists'),
        flag('--credits', 'prints the credits left on the account and makes nothing'),
        flag('--budget <credits>', 'refuses to start when the cues to make would cost more than this', { default: '600', as: count }),
        dryRunFlag,
      ],
      check: (options) => {
        if (options.again && !options.args.length) throw new Error('--again takes the ids to remake');
        return options;
      },
    },
  },
  add: {
    help: 'files of your own made candidates of a row',
    work: add,
    command: { name: 'audio add', usage: 'usage: studio audio add <row> <file>... [flags]\n  copies each file into <content>/sound/candidates/<row>/ and lists it in the index', flags: [flag('--note <words>', 'where the files come from (author, licence)')], check: (options) => {
      if (options.args.length < 2) throw new Error('give a row and at least one file');
      idOf(options.args[0]);
      return options;
    } },
  },
  edit: {
    help: 'a new candidate from one: a part cut out, pitch, speed, a fade at the end',
    work: edit,
    command: {
      name: 'audio edit',
      usage: 'usage: studio audio edit <code> "<what changed>" [flags]\n  writes the edit as the row\'s next candidate, which names the one it came from',
      flags: [
        flag('--cut <a,b>', 'removes the seconds from a to b', { as: pairOf }),
        flag('--semitones <n>', 'shifts the pitch, the length kept', { as: numberAs('takes a number') }),
        flag('--tempo <k>', 'plays faster (above 1) or slower, the pitch kept', { as: numberAs('takes a number from 0.5 to 2', (n) => n >= 0.5 && n <= 2) }),
        flag('--fade <s>', 'fades out the last seconds', { as: numberAs('takes seconds', (n) => n > 0) }),
      ],
      check: exactly(2, 'give a candidate code and a few words on the change'),
    },
  },
  keep: {
    help: 'keeps the codes named; every other candidate of their rows goes to candidates/archive/',
    work: keep,
    command: { name: 'audio keep', usage: 'usage: studio audio keep <code>...', check: (options) => {
      if (!options.args.length) throw new Error('give the codes to keep');
      return options;
    } },
  },
  process: {
    help: 'every candidate left in a row made a game sound: trimmed, levelled, room, Ogg Opus',
    work: processRows,
    command: {
      name: 'audio process',
      usage: 'usage: studio audio process <row>... [flags]\n  writes <content>/sound/<row>-<n>.ogg for each candidate left in the row, removes older <row>-<n>.ogg, and sets the row in manifest.json',
      flags: [
        flag('--loudness <dB>', 'the level of the loud parts, so every sound of a kind plays alike', { default: '-20', as: decibels }),
        flag('--highpass <Hz>', 'removes the bass below (110 takes the booth out of a voice)', { default: '0', as: hertz }),
        flag('--lowpass <Hz>', 'removes the treble above', { default: '0', as: hertz }),
        flag('--reverb <wet>', 'a short open-air room, 0 to 1 (0.1 is faint)', { default: '0', as: numberAs('takes a number from 0 to 1', (n) => n >= 0 && n <= 1) }),
        flag('--widen <s>', 'the right side delayed by that much, so the sound spreads (0.0006 is a little)', { default: '0', as: numberAs('takes seconds from 0 to 0.05', (n) => n >= 0 && n <= 0.05) }),
        flag('--echo <s:gain,...>', 'echo taps, each a delay and its loudness (0.038:0.11,0.071:0.07,0.13:0.04 is a valley)', { as: tapsOf }),
        flag('--echo-lowpass <Hz>', 'how dull the echoes are', { default: '3500', as: hertz }),
      ],
      check: (options) => {
        if (!options.args.length) throw new Error('give the rows to process');
        return ids(options);
      },
    },
  },
  loop: {
    help: 'a candidate cut and cross-faded into a seamless loop',
    work: loop,
    command: {
      name: 'audio loop',
      usage: 'usage: studio audio loop <code> <id> [flags]\n  finds where the end matches an earlier moment, writes <content>/sound/<id>-1.ogg ending there, and its loop start and end into manifest.json',
      flags: [
        flag('--start <a,b>', 'seconds where the loop may start', { default: '8,120', as: pairOf }),
        flag('--end <a,b>', 'seconds where it may end, else the last 30 s but 2.5', { as: pairOf }),
        flag('--context <s>', 'seconds compared on each side of the seam', { default: '6', as: numberAs('takes seconds', (n) => n > 0) }),
      ],
      check: (options) => {
        exactly(2, 'give a candidate code and the sound id')(options);
        idOf(options.args[1]);
        return options;
      },
    },
  },
  synth: {
    help: 'the recipes of synth.json made into sounds',
    work: synth,
    command: { name: 'audio synth', usage: 'usage: studio audio synth [<id>...]\n  writes <content>/sound/<id>-<n>.ogg for each variant and sets the id in manifest.json', check: ids },
  },
  check: {
    help: 'the manifest against the sound folder: files missing, files listed nowhere',
    work: check,
    command: { name: 'audio check', usage: 'usage: studio audio check\n  exit 1 on a problem', check: exactly(0, 'takes no arguments') },
  },
};

function usage() {
  const width = Math.max(...Object.keys(SUBS).map((sub) => sub.length));
  return ['usage: studio audio <sub-verb> [arguments]; studio audio <sub-verb> --help prints its flags', ...Object.entries(SUBS).map(([sub, { help }]) => `  ${sub.padEnd(width)}  ${help}`)].join('\n');
}

await failing('audio', async () => {
  const [sub, ...rest] = process.argv.slice(2);
  if (!sub || ['help', '--help', '-h'].includes(sub)) return console.log(usage());
  if (!SUBS[sub]) throw new Error(`no sub-verb ${sub}\n${usage()}`);
  await SUBS[sub].work(readCommand(SUBS[sub].command, rest));
});
