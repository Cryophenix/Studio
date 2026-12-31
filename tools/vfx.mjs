import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { PROJECT, inProject, studioUrl } from '../config.mjs';
import { flag, listOf, need, numberAs, oneOf, readCommand } from './cli.mjs';
import { fileName } from './files.mjs';
import { crop, picturesSheet, readPng, writePng } from './png.mjs';
import { compare } from './same.mjs';
import { shoot } from './shoot.mjs';
import { failureOf, signalsOf } from '../engine/shared/signals.mjs';
import { checkSteps } from './steps.mjs';
import { archivedVfx, budgetFile, liveVfx, loadEntry, vfxFile } from './vfxProject.mjs';
import { entryProblems } from '../engine/vfx/entry.js';
import { leaves } from '../engine/vfx/settings.js';
import { TIMES_AT_MOST } from '../engine/vfx/stage/check.js';

const VIEWS = ['battle', 'close', 'own'];
const FLOOR = 'dark';
const PAGE = 'pages/vfx/';
const PAGE_SIZE = [1280, 800];
const VIDEO_FRAMES_A_SECOND = 30;
const BEAT_WITHIN_SECONDS = 1 / 120;
const JOB_SECONDS = 220;
const MEASURE_SECONDS = 590;
const PEAKS = ['drawCalls', 'triangles', 'particles', 'decals', 'bursts'];
const MEMORY = ['geometries', 'textures', 'programs'];

const among = (choices) => (text) => need(listOf(text), (list) => list.length && list.every((word) => choices.includes(word)), `takes ${choices.join(', ')}, several with commas`);
const hasShots = (entry) => Boolean(entry.stage?.scene?.shots?.length);
const numbers = (words, count) => (text) => need(text.split(/[x,]/).map(Number), (list) => list.length === count && list.every(Number.isFinite), words);
const pair = (text) => {
  const cut = text.indexOf('=');
  if (cut < 1) throw new Error('takes <path>=<value>');
  return [text.slice(0, cut), text.slice(cut + 1)];
};
const sweepOf = (text) => {
  const [path, range] = pair(text);
  const ends = range.split('..').map(Number);
  if (ends.length !== 2 || !ends.every(Number.isFinite)) throw new Error('takes <path>=<from>..<to>');
  return { path, from: ends[0], to: ends[1] };
};

const VFX = {
  name: 'vfx',
  usage: `usage: studio vfx list [--json]
       studio vfx strip <effect> [flags]
       studio vfx budget [<effect>...] [--write]
       studio vfx check [<effect>]
  the VFX of the project (vfx.effects in studio.config.mjs, and the archived ones of vfx.archive), played on the neutral stage of the page pages/vfx/
  list    every effect with its length, clip, beats and settings, the archived ones last
  strip   pictures of one effect over its time on one sheet, and the numbers of each picture (draw calls, triangles, live particles, pool use, CPU and GPU time)
  budget  the peaks of each effect over its whole length against <effects folder>/budget.json; a rise fails; archived effects have none
  check   opens the page as a person has it and uses its controls: it plays, pauses, scrubs back, moves a slider, switches camera and arena; fails on any page error`,
  flags: [
    flag('--frames <n>', 'pictures across the time (default 8), or settings values across a --sweep', { as: numberAs('takes a whole number of pictures', (n) => Number.isInteger(n) && n > 0) }),
    flag('--at <seconds,...>', 'pictures at these times instead of --frames spread evenly; the one time of a --sweep', { as: (text) => need(listOf(text).map(Number), (list) => list.length && list.every((n) => n >= 0), 'takes times in seconds') }),
    flag('--from <seconds>', 'the first time of the strip (default 0)', { as: numberAs('takes seconds', (n) => n >= 0) }),
    flag('--to <seconds>', "the last time of the strip (default the effect's length)", { as: numberAs('takes seconds', (n) => n > 0) }),
    flag('--view <battle|close|own>', "the camera: battle from above, close from the side, own the effect's shots; several with commas (default own for an effect with shots, else battle)", { as: among(VIEWS) }),
    flag('--times <n>', `releases of an effect with stage.repeat, 1 to ${TIMES_AT_MOST} (default 1); the length grows with it`, { as: numberAs(`takes a whole number from 1 to ${TIMES_AT_MOST}`, (n) => Number.isInteger(n) && n >= 1 && n <= TIMES_AT_MOST) }),
    flag('--arena <id>', `the arena it is played in: dark or bright (plain floors), or one of the project's arenas; several with commas (default ${FLOOR})`, { as: listOf }),
    flag('--tile <WxH>', 'pixels of one picture (default 640x400)', { as: numbers('takes a size such as 640x400', 2) }),
    flag('--crop <x,y,w,h>', 'keeps this part of each picture, in its pixels', { as: numbers('takes x,y,w,h in pixels', 4) }),
    flag('--columns <n>', 'pictures per row (default 8)', { as: numberAs('takes a whole number', (n) => Number.isInteger(n) && n > 0) }),
    flag('--set <path=value>', 'one setting of the effect, repeatable', { many: true, as: pair }),
    flag('--sweep <path=from..to>', 'one numeric setting stepped across the strip, at the time of --at', { as: sweepOf }),
    flag('--seed <n>', 'the seed of the random numbers (default 1)', { as: numberAs('takes a whole number', Number.isInteger) }),
    flag('--bloom <off>', 'draws without the bloom pass', { as: oneOf('off') }),
    flag('--soft <on|off>', "with or without the depth pass that fades particles where they meet the scene (default: the project's vfx.picture.soft, else on)", { as: oneOf('on', 'off') }),
    flag('--repeat <n>', 'draws each picture n times and reports the median, lowest and highest CPU and GPU time', { as: numberAs('takes a whole number', (n) => Number.isInteger(n) && n > 0) }),
    flag('--twice', 'the replay proof: the strip in order, then in reverse order, then on a freshly loaded page; fails unless every picture is the same pixel for pixel'),
    flag('--video <file>', `a video of the strip's span at ${VIDEO_FRAMES_A_SECOND} frames a second, joined by ffmpeg`),
    flag('--gpu', "draws on the machine's graphics card: frame times mean something, pictures differ from machine to machine"),
    flag('--out <folder>', 'where the sheets and numbers go (default <out>/shots/vfx/<effect>)'),
    flag('--name <name>', 'the sheet name in front of -<view>-<arena>.png (default strip, or sweep-<path>)'),
    flag('--write', 'budget: writes the measured peaks as the new budget'),
    flag('--json', 'list and budget: as JSON'),
  ],
  check: (options) => {
    const [verb, ...rest] = options.args;
    if (!['list', 'strip', 'budget', 'check'].includes(verb)) throw new Error('takes list, strip, budget or check');
    if (verb === 'check' && rest.length > 1) throw new Error('check takes one effect');
    if (verb === 'strip' && rest.length !== 1) throw new Error('strip takes one effect');
    if (options.sweep && options.at?.length !== 1) throw new Error('--sweep takes one time: --at <seconds>');
    if (options.sweep && (options.twice || options.video)) throw new Error('--sweep goes without --twice and --video');
    return { ...options, verb, ids: rest };
  },
};

const options = readCommand(VFX);
const shown = (file) => (relative(process.cwd(), file).startsWith('..') ? file : relative(process.cwd(), file));
const pagePath = `${studioUrl(PROJECT)}${PAGE}`.replace(/^\/+/, '');
const live = liveVfx(), archived = archivedVfx(), known = [...new Set([...live, ...archived])];
const folders = [PROJECT.vfx, PROJECT.vfxArchive].filter(Boolean).map((folder) => `${inProject(PROJECT, folder)}/<id>.js`).join(', ');

function fail(words) {
  console.error(`vfx: ${words}`);
  process.exit(1);
}

function knownIds(ids) {
  if (!PROJECT.vfx) fail('this project names no VFX: vfx.effects in studio.config.mjs is the folder of its <id>.js files');
  const unknown = ids.filter((id) => !known.includes(id));
  if (unknown.length) fail(`no VFX ${unknown.join(', ')}; there are: ${known.join(', ') || 'none'} (${folders})`);
  return ids.length ? ids : known;
}

function budgetedIds(ids) {
  const unheld = knownIds(ids).filter((id) => !live.includes(id));
  if (ids.length && unheld.length) fail(`the budget holds the live effects only, and ${unheld.join(', ')} ${unheld.length > 1 ? 'are' : 'is'} archived`);
  return ids.length ? ids : live;
}

function queryOf(id, more = {}) {
  const query = new URLSearchParams({ effect: id, ...more });
  if (options.seed !== undefined) query.set('seed', options.seed);
  if (options.bloom) query.set('bloom', options.bloom);
  if (options.soft) query.set('soft', options.soft);
  if (options.times > 1) query.set('times', options.times);
  for (const [path, value] of options.set ?? []) query.append('set', `${path}=${value}`);
  return query.toString();
}

async function pageJob({ id, views, steps, out, tile = [640, 400], seconds = JOB_SECONDS }) {
  const [width, height] = options.tile ?? tile;
  const reply = await shoot({
    kind: 'page',
    root: PROJECT.root,
    path: pagePath,
    query: '',
    fragment: '',
    views,
    size: { width, height, dpr: 1 },
    ready: signalsOf('window.vfxReady'),
    failed: failureOf({ when: 'window.vfxFailed', why: '#error' }),
    hide: '',
    hooks: {},
    steps: checkSteps(steps),
    frameHook: null,
    clock: null,
    out,
    sheet: fileName(`vfx ${id}`, 'vfx'),
    tolerant: false,
    browser: { gpu: Boolean(options.gpu), headed: false, unpaced: false },
    timeoutMs: seconds * 1000,
  });
  for (const warning of reply.warnings ?? []) console.log(`  page: ${warning}`);
  if (reply.errors?.length) fail(reply.errors.join(' | '));
  return reply;
}

const STILL = { paused: '', bare: '', arena: FLOOR };
const viewsOf = (id, entry) => (options.view ?? [hasShots(entry) ? 'own' : VIEWS[0]]).flatMap((view) => (options.arena ?? [FLOOR]).map((arena) => ({ name: `${view}-${arena}`, query: queryOf(id, { ...STILL, view, arena }) })));

function playable(id, entry) {
  if (options.times > 1 && !entry.stage?.repeat) fail(`${id} has no stage.repeat, so it plays once: drop --times`);
  if (options.view?.includes('own') && !hasShots(entry)) fail(`${id} has no shots: --view own needs stage.scene.shots`);
}
const cropped = (image) => (options.crop ? crop(image, ...options.crop) : image);
const call = (words) => `window.studioVfx.${words}`;
const tag = (n) => String(n).padStart(3, '0');
const ms = (value) => (value === null ? '-' : typeof value === 'number' ? value.toFixed(2) : `${value.median.toFixed(2)} (${value.low.toFixed(2)}..${value.high.toFixed(2)})`);

function frameCalls(entry) {
  const repeat = JSON.stringify({ repeat: options.repeat ?? 1 });
  if (options.sweep) {
    const { path, from, to } = options.sweep;
    if (typeof leaves(entry.settings ?? {}).find((leaf) => leaf.path === path)?.value !== 'number') throw new Error(`--sweep ${path}: no numeric setting of that name; there are: ${leaves(entry.settings ?? {}).filter((leaf) => typeof leaf.value === 'number').map((leaf) => leaf.path).join(', ')}`);
    const count = options.frames ?? 8;
    return Array.from({ length: count }, (_, n) => {
      const value = Number((count === 1 ? from : from + ((to - from) * n) / (count - 1)).toPrecision(6));
      return { show: call(`set(${JSON.stringify(path)}, ${value}).then(() => ${call(`show(${options.at[0]}, ${repeat})`)})`), label: `${path} = ${value}` };
    });
  }
  if (options.at) return options.at.map((t) => ({ show: call(`show(${t}, ${repeat})`) }));
  const count = options.video ? null : options.frames ?? 8;
  const span = [options.from ?? null, options.to ?? null];
  if (count === null) {
    const repeated = ((options.times ?? 1) - 1) * (entry.stage?.repeat?.every ?? 0);
    const length = (options.to ?? entry.stage?.length + repeated) - (options.from ?? 0);
    if (!Number.isFinite(length)) throw new Error("--video needs the span: --to <seconds>, or a length in the effect's stage");
    const frames = Math.round(length * VIDEO_FRAMES_A_SECOND) + 1;
    return Array.from({ length: frames }, (_, n) => ({ show: call(`show(${(options.from ?? 0) + n / VIDEO_FRAMES_A_SECOND})`) }));
  }
  return Array.from({ length: count }, (_, n) => ({ show: call(`showShare(${count === 1 ? 0 : n / (count - 1)}, ${span[0]}, ${span[1]}, ${repeat})`) }));
}

function table(rows) {
  const columns = [...(rows.some((row) => row.label) ? [['', (row) => row.label ?? '']] : []), ['t', (row) => row.t.toFixed(3)], ['draws', (row) => row.drawCalls], ['triangles', (row) => row.triangles], ['particles', (row) => row.particles], ['decals', (row) => row.decals], ['bursts', (row) => row.bursts],
    ['pools', (row) => Object.values(row.pools).map((pool) => `${pool.used}/${pool.size}`).join(' ') || '-'], ['its own facts', (row) => Object.values(row.effects).map((facts) => Object.entries(facts ?? {}).map(([key, value]) => `${key} ${value}`).join(' ')).join(' ') || '-'], ['step ms', (row) => ms(row.ms.step)], ['cpu ms', (row) => ms(row.ms.cpu)], ['gpu ms', (row) => ms(row.ms.gpu)]];
  const cells = [columns.map(([title]) => title), ...rows.map((row) => columns.map(([, read]) => String(read(row))))];
  const widths = columns.map((_, k) => Math.max(...cells.map((line) => line[k].length)));
  return cells.map((line) => `    ${line.map((cell, k) => cell.padStart(widths[k])).join('  ')}`).join('\n');
}

async function strip(id) {
  const entry = await loadEntry(id);
  const problems = entryProblems(entry);
  if (problems.length) fail(`${id}: ${problems.join('; ')}`);
  playable(id, entry);
  const calls = frameCalls(entry);
  const out = options.out ? resolve(options.out) : join(PROJECT.shots, 'vfx', id);
  const name = fileName(options.name ?? (options.sweep ? `sweep ${options.sweep.path}` : options.video ? 'video' : 'strip'), 'strip');
  const frames = join(out, `${name}-frames`);
  rmSync(frames, { recursive: true, force: true });
  const pass = (letter, list) => list.flatMap((one, n) => [{ eval: one.show, save: `${letter}${tag(n)}.json` }, { shoot: `${letter}${tag(n)}` }]);
  const backwards = calls.map((one, n) => ({ ...one, n })).reverse().flatMap((one) => [{ eval: one.show, save: `b${tag(one.n)}.json` }, { shoot: `b${tag(one.n)}` }]);
  const steps = [{ eval: call('sheet()'), save: 'sheet.json' }, ...pass('a', calls), ...(options.twice ? backwards : [])];
  const views = viewsOf(id, entry);
  const reply = await pageJob({ id, views: options.twice ? views.flatMap((view) => [view, { name: `${view.name}-fresh`, query: `${view.query}&fresh` }]) : views, steps, out: frames });
  const read = (view, file) => JSON.parse(readFileSync(join(frames, views.length > 1 || options.twice ? `${view}-${file}` : file), 'utf8'));
  const picture = (view, letter, n) => join(frames, `${views.length > 1 || options.twice ? `${view}-` : ''}${letter}${tag(n)}.png`);
  console.log(`drawn by ${reply.gpu?.renderer ?? 'an unnamed card'}${options.gpu ? '' : ': software, the same picture on every machine, its frame times mean nothing; --gpu for times'}`);
  let differing = 0;
  for (const view of views) {
    const sheet = read(view.name, 'sheet.json');
    const rows = calls.map((_, n) => read(view.name, `a${tag(n)}.json`));
    const images = calls.map((_, n) => cropped(readPng(picture(view.name, 'a', n))));
    const beatAt = (t) => Object.entries(sheet.beats).find(([, at]) => Math.abs(at - t) <= BEAT_WITHIN_SECONDS)?.[0];
    const labels = rows.map((row, n) => calls[n].label ?? `${row.t.toFixed(2)} s${beatAt(row.t) ? ` ${beatAt(row.t)}` : ''}`);
    console.log(`${id} ${view.name}: ${sheet.label}, ${sheet.length.toFixed(3)} s${sheet.clip ? `, clip ${sheet.clip}` : ''}${sheet.repeat ? `, released ${sheet.repeat.times} times, ${sheet.repeat.every} s apart` : ''}, seed ${sheet.seed}`);
    console.log(table(rows.map((row, n) => ({ ...row, label: calls[n].label }))));
    writeFileSync(join(out, `${name}-${view.name}.json`), `${JSON.stringify({ effect: id, view: view.name, sheet, frames: rows.map((row, n) => ({ ...(calls[n].label && { label: calls[n].label }), ...row })) }, null, 1)}\n`);
    if (!options.video) {
      const columns = options.columns ?? Math.min(images.length, 8);
      const file = join(out, `${name}-${view.name}.png`);
      writePng(file, picturesSheet(images, { columns, labels }));
      console.log(`  sheet ${shown(file)}  numbers ${shown(join(out, `${name}-${view.name}.json`))}`);
    }
    if (options.twice) {
      const worst = { back: 0, fresh: 0, pixels: 0 };
      for (const n of calls.keys()) {
        const first = readPng(picture(view.name, 'a', n));
        const back = compare(first, readPng(picture(view.name, 'b', n))), fresh = compare(first, readPng(picture(`${view.name}-fresh`, 'a', n)));
        worst.back = Math.max(worst.back, back.beyond);
        worst.fresh = Math.max(worst.fresh, fresh.beyond);
        worst.pixels = first.width * first.height;
        if (back.beyond || fresh.beyond) console.log(`    ${labels[n]}: ${back.beyond} pixels differ when reached backwards, ${fresh.beyond} on a fresh page (of ${worst.pixels})`);
      }
      differing += worst.back + worst.fresh;
      console.log(worst.back + worst.fresh ? `  replay: NOT the same on ${view.name}` : `  replay: ${calls.length} pictures of ${view.name} the same pixel for pixel in order, in reverse order and on a freshly loaded page`);
    }
    if (options.video) video(view, picture, calls.length, out, name);
  }
  if (!options.video && !options.twice) rmSync(frames, { recursive: true, force: true });
  process.exitCode = differing ? 1 : 0;
}

function video(view, picture, count, out, name) {
  const file = options.view?.length > 1 || options.arena?.length > 1 ? resolve(options.video).replace(/(\.\w+)?$/, `-${view.name}$1`) : resolve(options.video);
  const pattern = picture(view.name, 'a', 0).replace(/000\.png$/, '%03d.png');
  if (spawnSync('ffmpeg', ['-version'], { stdio: 'ignore' }).status !== 0) {
    console.log(`  no ffmpeg on this machine: the ${count} frames are ${pattern}, ${VIDEO_FRAMES_A_SECOND} a second`);
    return;
  }
  mkdirSync(out, { recursive: true });
  const filters = [...(options.crop ? [`crop=${options.crop[2]}:${options.crop[3]}:${options.crop[0]}:${options.crop[1]}`] : []), 'pad=ceil(iw/2)*2:ceil(ih/2)*2'];
  const run = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', String(VIDEO_FRAMES_A_SECOND), '-i', pattern, '-vf', filters.join(','), '-c:v', 'libx264', '-crf', '16', '-pix_fmt', 'yuv420p', file], { stdio: 'inherit' });
  console.log(run.status === 0 ? `  video ${shown(file)}  (${count} frames, ${VIDEO_FRAMES_A_SECOND} a second)` : `  ffmpeg failed (${run.status}); the frames stay at ${pattern}`);
}

async function list() {
  const rows = [];
  for (const id of knownIds([])) {
    const entry = await loadEntry(id);
    rows.push({ id, label: entry.label ?? id, file: inProject(PROJECT, vfxFile(id)), stage: entry.stage ?? {}, beats: entry.settings?.beats ?? {}, settings: leaves(entry.settings ?? {}), problems: entryProblems(entry) });
  }
  if (options.json) console.log(JSON.stringify(rows, null, 1));
  else {
    for (const row of rows) {
      const beats = Object.entries(row.beats).map(([beat, at]) => `${beat} ${at}`).join(', ');
      const staged = [row.stage.repeat && `repeats every ${row.stage.repeat.every} s`, hasShots(row) && 'own camera', row.stage.scene?.bodies && 'own motion', row.stage.hands && `${row.stage.hands} hands`].filter(Boolean).join(', ');
      console.log(`${row.id.padEnd(16)} ${row.file}  ${row.label}\n    ${row.stage.length ? `${row.stage.length} s` : 'as long as its clip'}${row.stage.clip ? `, clip ${row.stage.clip}` : ''}${row.stage.range ? `, ${row.stage.range} m to the target` : ''}${staged ? `; ${staged}` : ''}${beats ? `; beats: ${beats}` : ''}; ${row.settings.length} settings`);
      for (const problem of row.problems) console.log(`    problem: ${problem}`);
    }
  }
  process.exitCode = rows.some((row) => row.problems.length) ? 1 : 0;
}

function rises(id, kept, now) {
  if (!kept) return [`${id}: not in the budget yet`];
  const found = [];
  const risen = (name, was = 0, is = 0) => {
    if (is > was) found.push(`${id}: ${name} rose from ${was} to ${is}`);
  };
  for (const key of PEAKS) risen(`peak ${key}`, kept.peak[key], now.peak[key]);
  for (const [name, most] of Object.entries(now.peakSystems)) risen(`live particles of ${name}`, kept.peakSystems[name], most);
  for (const [name, most] of Object.entries(now.peakPools)) risen(`pool use of ${name}`, kept.peakPools[name], most);
  for (const key of MEMORY) risen(`${key} made by a second run`, kept.allocations.again[key], now.allocations.again[key]);
  if (kept.cues.join(' ') !== now.cues.join(' ')) found.push(`${id}: the cues changed from [${kept.cues.join(', ')}] to [${now.cues.join(', ')}]`);
  return found;
}

async function budget(ids) {
  const file = budgetFile();
  const kept = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};
  const out = join(PROJECT.shots, 'vfx', 'budget');
  const measured = {};
  for (const id of ids) {
    await pageJob({ id, views: [{ name: id, query: queryOf(id, STILL) }], steps: [{ eval: call('trace()'), save: `${id}.json` }, { shoot: id }], out, seconds: MEASURE_SECONDS });
    measured[id] = JSON.parse(readFileSync(join(out, `${id}.json`), 'utf8'));
  }
  rmSync(out, { recursive: true, force: true });
  const found = ids.flatMap((id) => rises(id, kept[id], measured[id]));
  if (options.json) console.log(JSON.stringify(measured, null, 1));
  else {
    for (const id of ids) {
      const { peak, idle, allocations, frames, length } = measured[id];
      console.log(`${id.padEnd(16)} ${frames} frames over ${length.toFixed(2)} s: at most ${peak.drawCalls} draw calls and ${peak.triangles} triangles of its own (the stage alone: ${idle.drawCalls} and ${idle.triangles}), ${peak.particles} particles, ${peak.decals} decals, ${peak.bursts} bursts; a second run made ${MEMORY.map((key) => `${allocations.again[key]} ${key}`).join(', ')}`);
    }
  }
  if (options.write) {
    const held = Object.entries({ ...kept, ...measured }).filter(([id]) => live.includes(id));
    writeFileSync(file, `${JSON.stringify(Object.fromEntries(held), null, 1)}\n`);
    console.log(`budget written: ${shown(file)}`);
    return;
  }
  for (const line of found) console.log(`  ${line}`);
  console.log(found.length ? `vfx budget: FAILED, ${found.length} rises against ${shown(file)} (--write to accept them)` : `vfx budget: ok, nothing rose against ${shown(file)}`);
  process.exitCode = found.length ? 1 : 0;
}

const ASSERT = `const sure = (holds, words) => { if (!holds) throw new Error(words); }; const rest = (ms) => new Promise((resume) => setTimeout(resume, ms)); const pressed = (id) => document.getElementById(id).getAttribute('aria-pressed') === 'true'; const vfx = window.studioVfx;`;
const acted = (body) => `(async () => { ${ASSERT} ${body} sure(!window.vfxFailed, 'the page reported: ' + document.getElementById('error').textContent); return true; })()`;
const CHECKS = [
  ['plays', `const from = vfx.time(); await rest(400); sure(vfx.state.playing && vfx.time() !== from, 'the page does not play: the time stays at ' + from);`],
  ['pauses', `document.getElementById('play').click(); const at = vfx.time(); await rest(300); sure(!vfx.state.playing && vfx.time() === at, 'Pause does not hold the time');`],
  ['scrubs-back', `const bar = document.getElementById('bar'), box = bar.getBoundingClientRect(); const point = (share) => ({ bubbles: true, pointerId: 1, clientX: box.left + box.width * share, clientY: box.top + 20 });
    bar.dispatchEvent(new PointerEvent('pointerdown', point(0.8))); const late = vfx.time(); bar.dispatchEvent(new PointerEvent('pointerdown', point(0.3))); const early = vfx.time();
    sure(Math.abs(late - 0.8 * vfx.sheet().length) < 0.02 && Math.abs(early - 0.3 * vfx.sheet().length) < 0.02, 'the time bar went to ' + late + ' then ' + early + ' of ' + vfx.sheet().length);`],
  ['steps-a-frame', `const at = vfx.time(); document.getElementById('on').click(); sure(Math.abs(vfx.time() - at - 1 / 60) < 0.005, '+1 moved the time by ' + (vfx.time() - at)); document.getElementById('back').click(); sure(Math.abs(vfx.time() - at) < 0.005, '-1 did not come back');`],
  ['moves-a-slider', `const slider = [...document.querySelectorAll('#tuning .setting input[type=range]')].find((one) => !one.closest('.setting').dataset.path.startsWith('beats.')); sure(slider, 'the panel shows no slider');
    const path = slider.closest('.setting').dataset.path, at = vfx.time(), began = performance.now(); slider.value = slider.max; slider.dispatchEvent(new Event('input', { bubbles: true }));
    for (let n = 0; n < 200 && !slider.closest('.setting').classList.contains('changed'); n++) await rest(25);
    sure(vfx.sheet().settings.find((one) => one.path === path).value === Number(slider.max), 'the slider of ' + path + ' did not change the setting'); sure(Math.abs(vfx.time() - at) < 0.005, 'the slider moved the time');
    window.vfxSliderMs = Math.round(performance.now() - began);`],
  ['close-camera', `document.querySelector('#views [data-view=close]').click(); sure(vfx.sheet().view === 'close', 'Close did not switch the camera');`],
  ['bright-floor', `const arena = document.querySelector('select#arena'); arena.value = 'bright'; arena.dispatchEvent(new Event('change')); sure(vfx.sheet().arena === 'bright', 'the Arena list did not switch the arena');`],
  ['orbits', `const canvas = document.getElementById('picture'); canvas.dispatchEvent(new WheelEvent('wheel', { deltaY: 300, cancelable: true })); document.getElementById('count').click(); await rest(400); sure(!document.getElementById('numbers').hidden && document.getElementById('numbers').textContent.includes('draw calls'), 'Numbers shows no numbers');`],
  ['plays-again', `document.getElementById('loop').click(); document.getElementById('play').click(); await rest(500); sure(vfx.state.playing || vfx.time() > 0, 'Play does not start again'); document.getElementById('play').click();`],
];

async function check(id) {
  const out = join(PROJECT.shots, 'vfx', id);
  const frames = join(out, 'check-frames');
  rmSync(frames, { recursive: true, force: true });
  const steps = [...CHECKS.flatMap(([name, body]) => [{ eval: acted(body) }, { shoot: name }]), { eval: 'window.vfxSliderMs', save: 'slider.json' }];
  const reply = await pageJob({ id, views: [{ name: 'check', query: queryOf(id) }], steps, out: frames, tile: PAGE_SIZE });
  const file = join(out, 'check.png');
  writePng(file, picturesSheet(reply.pictures.map((picture) => readPng(picture.file)), { columns: 3, labels: CHECKS.map(([name]) => name) }));
  const sliderMs = JSON.parse(readFileSync(join(frames, 'slider.json'), 'utf8'));
  rmSync(frames, { recursive: true, force: true });
  console.log(`vfx check: ok, ${id} ${CHECKS.map(([name]) => name).join(', ')}; a slider change took ${sliderMs} ms; no page error\n  sheet ${shown(file)}`);
}

try {
  if (options.verb === 'list') await list();
  else if (options.verb === 'check') await check(knownIds(options.ids)[0]);
  else if (options.verb === 'strip') await strip(knownIds(options.ids)[0]);
  else await budget(budgetedIds(options.ids));
} catch (error) {
  fail(String(error.message ?? error));
}
